// google-reviews: a company's Google reviews inside FMS, and replies to them from FMS. For every company (all subscribers).
//
// Deploy with JWT checking OFF (Google sends the browser back here without an FMS token); every POST checks the token itself.
// Secrets (Supabase > Edge Functions > Secrets): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (an OAuth client of the Google Cloud
// project that Google approved for the Business Profile APIs). The redirect URI on that client is this function's URL.
//
// POST {op:'status', org}                 linked?, location, last sync           (any member with reviews.view)
// POST {op:'start', org, back}            the Google sign-in address to open    (owner or manager)
// GET  ?code&state                        Google comes back here: keeps the sign-in, picks the location when there is one
// POST {op:'locations', org}              the business locations this Google sign-in manages   (owner or manager)
// POST {op:'pick', org, location, title}  choose one of them                    (owner or manager)
// POST {op:'sync', org}                   copy the reviews into records coll googleReviews     (reviews.view)
// POST {op:'reply', org, id, text, by}    reply on Google, or change the reply  (reviews.reply; by = the staff id shown as 'Replied by')
// POST {op:'unreply', org, id}            take the reply off Google             (reviews.reply)
// POST {op:'unlink', org}                 forget the Google sign-in             (owner or manager)
// The Google sign-in (refresh token) stays in google_links and never leaves this function.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const CID = Deno.env.get('GOOGLE_CLIENT_ID') || '';
const CSECRET = Deno.env.get('GOOGLE_CLIENT_SECRET') || '';
const SELF = URL_ + '/functions/v1/google-reviews';
const SCOPE = 'https://www.googleapis.com/auth/business.manage openid email';
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const enc = new TextEncoder();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
class Say extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
// only FMS addresses may be returned to after the Google sign-in
const BACK_OK = /^https:\/\/([a-z0-9-]+\.)?orbiquefms\.com\/[^\s]*$/;

/* ---------- signed state for the Google round trip ---------- */
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(s: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode('google-reviews:' + SERVICE), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(s))));
}
async function packState(o: Record<string, unknown>) { const p = b64u(enc.encode(JSON.stringify(o))); return p + '.' + await hmac(p); }
async function readState(s: string) {
  const [p, sig] = String(s || '').split('.');
  if (!p || !sig || sig !== await hmac(p)) throw new Say('This Google link is not valid. Start again from Reviews.');
  const o = JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/')));
  if (!(o.exp > Date.now())) throw new Say('The Google sign-in took too long. Start again from Reviews.');
  return o as { org: string; uid: string; back: string; exp: number };
}

/* ---------- who is asking ---------- */
async function caller(req: Request, org: string) {
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth) || !org) throw new Say('Sign in again.', 401);
  const as = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await as.auth.getUser();
  if (!u || !u.user) throw new Say('Sign in again.', 401);
  const [{ data: role }, { data: view }, { data: reply }] = await Promise.all([
    as.rpc('member_role', { p_org: org }), as.rpc('has_code', { p_org: org, p_code: 'reviews.view' }), as.rpc('has_code', { p_org: org, p_code: 'reviews.reply' })]);
  if (!role) throw new Say('You are not in this company.', 403);
  return { uid: u.user.id, role: role as string, view: !!view, reply: !!reply, boss: role === 'owner' || role === 'manager' };
}

/* ---------- Google ---------- */
async function token(body: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: CID, client_secret: CSECRET, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Say(j.error === 'invalid_grant' ? 'Google signed this company out. Link Google again in Reviews.' : 'Google did not accept the sign-in (' + (j.error || r.status) + ').');
  return j as { access_token: string; refresh_token?: string; id_token?: string };
}
async function link(org: string) {
  const { data } = await db.from('google_links').select('*').eq('org_id', org).maybeSingle();
  return data as null | { refresh_token: string; account: string | null; location: string | null; location_title: string | null; review_url: string | null; last_sync: string | null; last_error: string | null; google_email: string | null };
}
async function access(org: string) {
  const l = await link(org);
  if (!l) throw new Say('Google is not linked yet.');
  try { return { l, at: (await token({ grant_type: 'refresh_token', refresh_token: l.refresh_token })).access_token }; }
  catch (e) { await db.from('google_links').update({ last_error: String((e as Error).message) }).eq('org_id', org); throw e; }
}
async function g(at: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = (j && j.error && j.error.message) || String(r.status);
    if (r.status === 403 && /has not been used|disabled|quota/i.test(m)) throw new Say('Google has not switched on the Business Profile API for Orbique yet. Try again once Google approves it.');
    throw new Say('Google said: ' + m);
  }
  return j as Record<string, any>;
}
async function locations(at: string) {
  const acc = await g(at, 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20');
  const list: { account: string; location: string; title: string; address: string; review_url: string }[] = [];
  for (const a of acc.accounts || []) {
    let page = '';
    do {
      const r = await g(at, 'https://mybusinessbusinessinformation.googleapis.com/v1/' + a.name + '/locations?pageSize=100&readMask=name,title,storefrontAddress,metadata' + (page ? '&pageToken=' + page : ''));
      for (const l of r.locations || []) {
        const ad = l.storefrontAddress || {};
        list.push({ account: a.name, location: l.name, title: l.title || '', address: [...(ad.addressLines || []), ad.locality].filter(Boolean).join(', '), review_url: (l.metadata && l.metadata.newReviewUri) || '' });
      }
      page = r.nextPageToken || '';
    } while (page && list.length < 500);
  }
  return list;
}
function toRec(rv: Record<string, any>) {
  const who = rv.reviewer || {};
  return { id: String(rv.reviewId), gname: rv.name, name: who.isAnonymous ? 'A Google user' : (who.displayName || 'A Google user'), photo: who.profilePhotoUrl || null,
    rating: STARS[rv.starRating] || 0, text: rv.comment || '', at: rv.createTime || null, updatedAt: rv.updateTime || null,
    reply: rv.reviewReply ? { text: rv.reviewReply.comment || '', at: rv.reviewReply.updateTime || null } : null, source: 'google' };
}
async function sync(org: string) {
  const { l, at } = await access(org);
  if (!l.account || !l.location) throw new Say('Choose which Google business to use first.');
  const base = 'https://mybusiness.googleapis.com/v4/' + l.account + '/' + l.location + '/reviews';
  const recs: Record<string, unknown>[] = []; let page = '', avg = 0, total = 0;
  do {
    const r = await g(at, base + '?pageSize=50&orderBy=updateTime%20desc' + (page ? '&pageToken=' + page : ''));
    (r.reviews || []).forEach((x: Record<string, any>) => recs.push(toRec(x)));
    avg = r.averageRating || avg; total = r.totalReviewCount || total; page = r.nextPageToken || '';
  } while (page && recs.length < 2000);
  // keep who replied from FMS ('Replied by'); Google does not know it
  const { data: had } = await db.from('records').select('id,by:data->reply->>by,txt:data->reply->>text').eq('org_id', org).eq('coll', 'googleReviews');
  const byOf: Record<string, { by: string; txt: string }> = {}; (had || []).forEach((r: { id: string; by: string; txt: string }) => { if (r.by) byOf[r.id] = r; });
  recs.forEach((d) => { const o = byOf[d.id as string], rp = d.reply as { text: string; by?: string } | null; if (o && rp && rp.text === o.txt) rp.by = o.by; });
  for (let k = 0; k < recs.length; k += 200) {
    const { error } = await db.from('records').upsert(recs.slice(k, k + 200).map((d) => ({ org_id: org, coll: 'googleReviews', id: d.id as string, data: d, deleted: false })));
    if (error) throw new Say('Could not save the reviews: ' + error.message, 500);
  }
  // reviews the customer took down on Google leave FMS too (only after a full read)
  if (!page) {
    const keep = new Set(recs.map((d) => d.id as string));
    const { data: old } = await db.from('records').select('id').eq('org_id', org).eq('coll', 'googleReviews').eq('deleted', false);
    const gone = (old || []).map((r: { id: string }) => r.id).filter((id: string) => !keep.has(id));
    if (gone.length) await db.from('records').update({ deleted: true }).eq('org_id', org).eq('coll', 'googleReviews').in('id', gone);
  }
  const now = new Date().toISOString();
  await db.from('google_links').update({ last_sync: now, last_error: null }).eq('org_id', org);
  return { count: recs.length, total, average: avg, at: now };
}
async function oneRec(org: string, id: string) {
  const { data } = await db.from('records').select('data').eq('org_id', org).eq('coll', 'googleReviews').eq('id', id).eq('deleted', false).maybeSingle();
  if (!data) throw new Say('That review is no longer on Google. Refresh the list.');
  return data.data as Record<string, any>;
}

/* ---------- Google comes back here after the sign-in ---------- */
async function back(u: URL) {
  let to = 'https://app.orbiquefms.com/';
  try {
    const st = await readState(u.searchParams.get('state') || '');
    to = st.back;
    if (u.searchParams.get('error')) return Response.redirect(to + '#page=reviews&google=cancelled', 302);
    const t = await token({ grant_type: 'authorization_code', code: u.searchParams.get('code') || '', redirect_uri: SELF });
    if (!t.refresh_token) throw new Say('Google did not give FMS lasting access. Try again and allow access.');
    let email = '';
    try { email = JSON.parse(atob((t.id_token || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || ''; } catch { /* no email, fine */ }
    const row: Record<string, unknown> = { org_id: st.org, refresh_token: t.refresh_token, google_email: email, linked_by: st.uid, linked_at: new Date().toISOString(), last_error: null, account: null, location: null, location_title: null, review_url: null, last_sync: null };
    let result = 'pick';
    try {
      const list = await locations(t.access_token);
      if (!list.length) result = 'none';
      if (list.length === 1) { Object.assign(row, { account: list[0].account, location: list[0].location, location_title: list[0].title, review_url: list[0].review_url }); result = 'linked'; }
    } catch (e) { row.last_error = String((e as Error).message); result = 'waiting'; }
    await db.from('google_links').upsert(row);
    if (result === 'linked') { try { await sync(st.org); } catch { /* the page syncs again */ } }
    return Response.redirect(to + '#page=reviews&google=' + result, 302);
  } catch (e) {
    return Response.redirect(to + '#page=reviews&google=error&why=' + encodeURIComponent(String((e as Error).message).slice(0, 160)), 302);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const u = new URL(req.url);
  if (req.method === 'GET') return (u.searchParams.has('state') ? back(u) : out(404, { error: 'Nothing here.' }));
  try {
    const b = await req.json().catch(() => ({}));
    const org = String(b.org || ''), op = String(b.op || '');
    const me = await caller(req, org);
    // until Orbique's Google access is approved and the keys are added, the apps show 'waiting for Google'
    if (!CID || !CSECRET) { if (op === 'status') return out(200, { linked: false, setup: false }); throw new Say('Google reviews are not switched on yet.', 503); }
    const boss = () => { if (!me.boss) throw new Say('Only an owner or a manager can link Google.', 403); };
    if (op === 'status') {
      if (!me.view) throw new Say('You cannot see reviews.', 403);
      const l = await link(org);
      return out(200, { linked: !!l, ready: !!(l && l.location), location: l ? l.location_title : null, reviewUrl: l ? l.review_url : null, lastSync: l ? l.last_sync : null, error: l ? l.last_error : null, email: l && me.boss ? l.google_email : null });
    }
    if (op === 'start') {
      boss();
      const backTo = String(b.back || '');
      if (!BACK_OK.test(backTo)) throw new Say('Open FMS from its own address to link Google.');
      const state = await packState({ org, uid: me.uid, back: backTo.split('#')[0], exp: Date.now() + 15 * 60e3 });
      const q = new URLSearchParams({ client_id: CID, redirect_uri: SELF, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
      return out(200, { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q });
    }
    if (op === 'locations') { boss(); const { at } = await access(org); return out(200, { locations: await locations(at) }); }
    if (op === 'pick') {
      boss(); const { at } = await access(org);
      const l = (await locations(at)).filter((x) => x.location === b.location)[0];
      if (!l) throw new Say('That business is not on this Google sign-in.');
      await db.from('google_links').update({ account: l.account, location: l.location, location_title: l.title, review_url: l.review_url, last_sync: null }).eq('org_id', org);
      await db.from('records').update({ deleted: true }).eq('org_id', org).eq('coll', 'googleReviews');
      return out(200, { ok: true, sync: await sync(org) });
    }
    if (op === 'sync') { if (!me.view) throw new Say('You cannot see reviews.', 403); return out(200, await sync(org)); }
    if (op === 'reply' || op === 'unreply') {
      if (!me.reply) throw new Say('You cannot reply to reviews. Ask an owner for "Reply to reviews".', 403);
      const rec = await oneRec(org, String(b.id || ''));
      const { at } = await access(org);
      const text = String(b.text || '').trim();
      if (op === 'reply') {
        if (!text) throw new Say('Type the reply.');
        if (text.length > 4000) throw new Say('Google allows up to 4,000 characters.');
        const r = await g(at, 'https://mybusiness.googleapis.com/v4/' + rec.gname + '/reply', { method: 'PUT', body: JSON.stringify({ comment: text }) });
        rec.reply = { text: r.comment || text, at: r.updateTime || new Date().toISOString(), by: String(b.by || '').slice(0, 60) || null };  // by: the staff id, for 'Replied by'
      } else {
        await g(at, 'https://mybusiness.googleapis.com/v4/' + rec.gname + '/reply', { method: 'DELETE' });
        rec.reply = null;
      }
      await db.from('records').upsert({ org_id: org, coll: 'googleReviews', id: rec.id, data: rec, deleted: false });
      return out(200, { ok: true, review: rec });
    }
    if (op === 'unlink') {
      boss(); const l = await link(org);
      if (l) { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(l.refresh_token), { method: 'POST' }).catch(() => null); }
      await db.from('google_links').delete().eq('org_id', org);
      await db.from('records').update({ deleted: true }).eq('org_id', org).eq('coll', 'googleReviews');
      return out(200, { ok: true });
    }
    throw new Say('Unknown request.');
  } catch (e) {
    const s = e instanceof Say ? e.status : 500;
    return out(s, { error: e instanceof Say ? e.message : 'Something went wrong. Try again.' });
  }
});

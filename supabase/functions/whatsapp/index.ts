// whatsapp: real WhatsApp messages to a company's agents (field staff) about their jobs. For every company (all subscribers).
//
// Each company links its own WhatsApp business number (Meta WhatsApp Cloud API) in Settings > WhatsApp for agents.
// When a job gets an agent, the agent gets the company's approved template ("you have a new job, reply to get the details").
// When the agent replies, the job and booking details are sent as text, then the job's photos and voice notes.
// (WhatsApp lets a business send free text only within 24 hours of the person writing, so the template comes first:
//  the same two steps Ventura's old server used.)
//
// Deploy with JWT checking OFF: Meta calls the webhook without an FMS token; every app call checks the token itself and
// the database's call checks the shared secret (vault fms_push_secret, migration 0018).
//
// POST {op:'status', org}                                  linked?, number, template          (any member)
// POST {op:'save', org, phoneId, token?, appSecret?, wabaId?, template, lang, vars}   link or change (owner / manager)
// POST {op:'test', org, staff}                              send the template to one person now (owner / manager)
// POST {op:'unlink', org}                                   forget the number               (owner / manager)
// POST {op:'resend', org, task, staff:[ids]}                send the template again          (tasks.send_whatsapp or tasks.edit)
// POST {op:'dispatch', org, task}  + header x-fms-secret    from the database when an agent is 'Sending'
// GET  ?hub.mode=subscribe&hub.verify_token&hub.challenge   Meta checks the webhook address
// POST <Meta webhook body>                                  an agent wrote: send the details of their waiting jobs
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const GRAPH = (Deno.env.get('WHATSAPP_GRAPH_BASE') || 'https://graph.facebook.com') + '/' + (Deno.env.get('WHATSAPP_GRAPH_VERSION') || 'v22.0');
const SELF = URL_ + '/functions/v1/whatsapp';
const BUCKET = 'company-files';
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const enc = new TextEncoder();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
class Say extends Error { constructor(msg: string, public status = 400) { super(msg); } }
type Rec = Record<string, any>;
const s = (v: unknown, n = 300) => String(v == null ? '' : v).trim().slice(0, n);
const VAR_KEYS = ['agent', 'agentFull', 'company', 'task', 'when', 'type', 'booking', 'car', 'customer', 'place'];

/* ---------- who is asking ---------- */
async function caller(req: Request, org: string) {
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth) || !org) throw new Say('Sign in again.', 401);
  const as = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await as.auth.getUser();
  if (!u || !u.user) throw new Say('Sign in again.', 401);
  const [{ data: role }, { data: wa }, { data: edit }, { data: set }] = await Promise.all([
    as.rpc('member_role', { p_org: org }), as.rpc('has_code', { p_org: org, p_code: 'tasks.send_whatsapp' }),
    as.rpc('has_code', { p_org: org, p_code: 'tasks.edit' }), as.rpc('has_code', { p_org: org, p_code: 'billing.settings' })]);
  if (!role) throw new Say('You are not in this company.', 403);
  return { uid: u.user.id, role: role as string, send: !!(wa || edit), boss: role === 'owner' || role === 'manager' || !!set };
}

/* ---------- the company's data ---------- */
async function link(org: string) {
  const { data } = await db.from('wa_links').select('*').eq('org_id', org).maybeSingle();
  return data as null | Rec;
}
async function rec(org: string, coll: string, id: string) {
  if (!id) return null;
  const { data } = await db.from('records').select('data').eq('org_id', org).eq('coll', coll).eq('id', id).eq('deleted', false).maybeSingle();
  return data ? data.data as Rec : null;
}
async function company(org: string) {
  const [{ data: o }, { data: b }] = await Promise.all([
    db.from('orgs').select('id, slug, name, identity').eq('id', org).maybeSingle(),
    db.from('blobs').select('data').eq('org_id', org).eq('key', 'settings').maybeSingle()]);
  const st = (b && b.data && b.data.v) || {}, idt = (o && o.identity) || {};
  return { slug: o ? o.slug : '', name: st.name || idt.name || (o ? o.name : ''), short: st.short || idt.short || st.name || (o ? o.name : ''), st, tz: st.timeZone || 'Asia/Kuala_Lumpur', cur: st.currency || 'RM' };
}
type Co = Awaited<ReturnType<typeof company>>;

/* a staff member's WhatsApp number as WhatsApp wants it: country code and digits only */
function numberOf(p: Rec | null, co: Co) {
  if (!p) return '';
  let n = String(p.wa || p.phone || '').replace(/\D/g, '');
  if (!n) return '';
  if (/^0/.test(n) && /Kuala_Lumpur|Kuching/.test(co.tz)) n = '6' + n;   // 012... in Malaysia -> 6012...
  return n.length >= 8 ? n : '';
}
const first = (name: unknown) => String(name || '').trim().split(/\s+/)[0] || '';

/* ---------- wording ---------- */
function when(iso: unknown, co: Co) {
  const d = new Date(String(iso || ''));
  if (!isFinite(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: co.tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(/\b(am|pm)\b/, (m) => m.toUpperCase());
}
function money(n: number, co: Co) { return co.cur + ' ' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
/* the company pricing rule (the same as the apps' calcBooking) */
function calc(b: Rec) {
  const r = b.rates || {}, secs = Math.max(0, (new Date(b.end).getTime() - new Date(b.start).getTime()) / 1000), hours = secs / 3600;
  const daily = +r.daily || 0, part = (h: number) => { const x = (+r.hourly || 0) * h; return daily > 0 ? Math.min(x, daily) : x; };
  let days = 0, rent: number;
  if (secs < 86400) rent = part(hours); else { days = Math.floor(secs / 86400); rent = daily * days + part((secs % 86400) / 3600); }
  rent = Math.round(rent);
  const coverDays = secs < 86400 ? 1 : days + (secs % 86400 > 0 ? 1 : 0);
  const cover = b.cover && +b.cover.daily ? Math.round(+b.cover.daily * coverDays) : 0;
  const deposit = +r.deposit || 0, delivery = +r.delivery || 0, ret = +r['return'] || 0, others = +r.others || 0, discount = +r.discount || 0;
  const payable = Math.round(rent + deposit + cover + delivery + ret + others - discount);
  const kinds = ['Security deposit', 'Rental payment', 'Delivery charge', 'Return charge', 'Damage coverage'];
  const paid = (b.payments || []).filter((p: Rec) => !p.voided).reduce((t: number, p: Rec) => t + (p.items || []).reduce((u: number, it: Rec) => u + (kinds.includes(it.kind) ? +it.amt || 0 : 0), 0), 0);
  return { rent: rent - discount, cover, deposit, delivery, ret, others, payable, paid, due: payable - paid > 0.99 ? payable - paid : 0 };
}
function place(co: Co, b: Rec, end: 'pick' | 'ret') {
  const kind = end === 'ret' ? b.retKind : b.pickKind, id = end === 'ret' ? b.retLoc : b.pickLoc, note = s(end === 'ret' ? b.retNote : b.pickNote, 200);
  if (kind === 'client') return 'Customer\'s address' + (note ? ': ' + note : '');
  const l = (co.st.locations || []).concat(co.st.places || []).find((x: Rec) => x.id === id);
  if (l) return l.name + (l.address ? ', ' + l.address : '');
  return note || '-';
}
async function jobFacts(org: string, t: Rec, co: Co) {
  const b = t.booking ? await rec(org, 'bookings', t.booking) : null;
  const [car, cu] = b ? await Promise.all([rec(org, 'cars', b.car), rec(org, 'customers', b.cust)]) : [null, null];
  return { b, car, cu };
}
function varValue(k: string, p: Rec | null, t: Rec, f: Rec, co: Co) {
  const b = f.b, car = f.car, cu = f.cu, ret = /return|drop/i.test(String(t.type || t.name || ''));
  switch (k) {
    case 'agent': return first(p && p.name) || 'there';
    case 'agentFull': return s(p && p.name, 60) || 'there';
    case 'company': return co.short || co.name || 'us';
    case 'task': return s(t.name, 200) || 'a job';
    case 'when': return when(t.at, co) || '-';
    case 'type': return s(t.type, 80) || 'Job';
    case 'booking': return b ? s(b.code, 30) : '-';
    case 'car': return car ? [car.make, car.model].filter(Boolean).join(' ') + (car.plate ? ' (' + car.plate + ')' : '') : '-';
    case 'customer': return cu ? s(cu.name, 80) || '-' : '-';
    case 'place': return b ? place(co, b, ret ? 'ret' : 'pick') : '-';
  }
  return '-';
}
function detailsText(t: Rec, f: Rec, co: Co) {
  const L: string[] = [];
  L.push('📋 Task: ' + s(t.name, 200), 'Scheduled: ' + (when(t.at, co) || '-'), 'Type: ' + s(t.type || 'General', 80), 'Status: ' + s(t.status || 'Pending', 40));
  if (t.note) L.push('Note: ' + s(t.note, 1000));
  const b = f.b;
  if (b) {
    const car = f.car || {}, cu = f.cu || {}, m = calc(b);
    const ins = b.agentToken && co.slug ? 'https://' + co.slug + '.orbiquefms.com/book/vehicle-inspection/agent/' + b.agentToken : '';
    L.push('', '── Booking Info ──', 'Booking: ' + s(b.code, 30),
      'Car: ' + ([car.make, car.model].filter(Boolean).join(' ') || '-') + (car.plate ? ' (' + car.plate + ')' : ''),
      'Rental: ' + when(b.start, co) + ' to ' + when(b.end, co),
      'Start location: ' + place(co, b, 'pick'), 'End location: ' + place(co, b, 'ret'),
      'Renter: ' + (s(cu.name, 80) || '-'), 'Renter phone: ' + (s(cu.phone, 40) || '-'));
    if (ins) L.push('Inspection link: ' + ins);
    L.push('Total rent: ' + money(m.rent, co), 'Deposit: ' + money(m.deposit, co), 'Delivery charge: ' + money(m.delivery, co), 'Return charge: ' + money(m.ret, co),
      'Others: ' + money(m.others + m.cover, co), 'Total payable amount: ' + money(m.payable, co), 'Paid: ' + money(m.paid, co), 'Due: ' + money(m.due, co),
      'Delivery note: ' + (s(b.pickNote, 300) || '-'), 'Return note: ' + (s(b.retNote, 300) || '-'));
  }
  return L.join('\n').slice(0, 4000);
}

/* ---------- WhatsApp ---------- */
async function graph(l: Rec, path: string, init: RequestInit = {}) {
  const r = await fetch(GRAPH + path, { ...init, headers: { Authorization: 'Bearer ' + l.token, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {}, code = e.code, sub = e.error_data && e.error_data.details;
    const why = code === 190 ? 'The WhatsApp key has expired or is wrong. Link WhatsApp again in Settings.'
      : code === 132001 ? 'WhatsApp does not know the template "' + l.template + '" in language "' + l.lang + '".'
      : code === 132000 ? 'The template needs a different number of values. Check the template values in Settings.'
      : code === 131026 || code === 131030 ? 'This number cannot get WhatsApp messages (not on WhatsApp, or not allowed for a test number).'
      : code === 131047 ? 'More than 24 hours since the agent wrote: send the template again.'
      : code === 100 && /phone/i.test(String(e.message)) ? 'WhatsApp does not know this Phone number ID.'
      : (sub || e.message || 'WhatsApp did not accept it (' + r.status + ').');
    throw new Say(String(why).slice(0, 300));
  }
  return j;
}
async function sendTo(l: Rec, to: string, payload: Rec) {
  const j = await graph(l, '/' + l.phone_id + '/messages', { method: 'POST', body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...payload }) });
  return (j.messages && j.messages[0] && j.messages[0].id) || '';
}
function templatePayload(l: Rec, values: string[]) {
  const tpl: Rec = { name: l.template, language: { code: l.lang || 'en' } };
  if (values.length) tpl.components = [{ type: 'body', parameters: values.map((v) => ({ type: 'text', text: (v || '-').replace(/[\n\t]+/g, ' ').replace(/ {4,}/g, '   ').slice(0, 900) })) }];
  return { type: 'template', template: tpl };
}
async function signed(org: string, ref: unknown, secs = 3 * 86400) {
  if (typeof ref !== 'string' || !/^file:/.test(ref)) return null;
  const { data } = await db.storage.from(BUCKET).createSignedUrl(org + '/' + ref.slice(5), secs);
  return data ? data.signedUrl : null;
}
async function setStatus(org: string, task: string, staff: string, status: string, err?: string | null, msg?: string | null) {
  const { error } = await db.rpc('wa_set_status', { p_org: org, p_task: task, p_staff: staff, p_status: status, p_err: err || null, p_msg: msg || null });
  if (error) console.error('wa_set_status', error.message);
}
async function noteLink(org: string, ok: boolean, err?: string) {
  await db.from('wa_links').update(ok ? { last_ok: new Date().toISOString(), last_error: null } : { last_error: (err || '').slice(0, 300) }).eq('org_id', org);
}

/* send the template of one job to some of its agents */
async function sendTemplate(org: string, taskId: string, ids: string[] | null) {
  const l = await link(org);
  const t = await rec(org, 'tasks', taskId);
  if (!t) return { sent: 0, failed: 0 };
  const want = ids || Object.keys(t.wa || {}).filter((k) => (t.wa || {})[k] === 'Sending');
  if (!want.length) return { sent: 0, failed: 0 };
  const co = await company(org), f = await jobFacts(org, t, co);
  let sent = 0, failed = 0;
  for (const sid of want) {
    if (!l || !l.enabled) { await setStatus(org, taskId, sid, 'Failed', 'WhatsApp is not linked yet (Settings > WhatsApp for agents).'); failed++; continue; }
    const p = await rec(org, 'staff', sid), to = numberOf(p, co);
    if (!p) { await setStatus(org, taskId, sid, 'Failed', 'This person is not in the team any more.'); failed++; continue; }
    if (!to) { await setStatus(org, taskId, sid, 'Failed', 'No WhatsApp number for ' + (p.name || 'this person') + ' (Team page).'); failed++; continue; }
    try {
      const vars = (Array.isArray(l.vars) ? l.vars : []).filter((k: string) => VAR_KEYS.includes(k));
      const id = await sendTo(l, to, templatePayload(l, vars.map((k: string) => varValue(k, p, t, f, co))));
      await setStatus(org, taskId, sid, 'Template sent', null, id); sent++;
    } catch (e) {
      await setStatus(org, taskId, sid, 'Failed', (e as Error).message); failed++;
      await noteLink(org, false, (e as Error).message);
    }
  }
  if (sent) await noteLink(org, true);
  return { sent, failed };
}

/* an agent wrote to the business number: send the details of each job that waits for their reply */
async function onReply(l: Rec, from: string, ctxId: string) {
  const org = l.org_id, co = await company(org);
  const { data: staff } = await db.from('records').select('id, data').eq('org_id', org).eq('coll', 'staff').eq('deleted', false);
  const tail = from.slice(-9);
  const ppl = (staff || []).filter((r: Rec) => { const n = numberOf(r.data, co); return n && (n === from || n.slice(-9) === tail); });
  if (!ppl.length) return;
  for (const pr of ppl) {
    const sid = pr.id;
    const { data: rows } = await db.from('records').select('id, data').eq('org_id', org).eq('coll', 'tasks').eq('deleted', false).in('data->wa->>' + sid, ['Template sent', 'Reply received']);
    let jobs = (rows || []).filter((r: Rec) => !['Completed', 'Cancelled'].includes(r.data.status) && !(new Date(r.data.at).getTime() < Date.now() - 2 * 86400e3));
    if (ctxId) { const one = jobs.filter((r: Rec) => (r.data.waMsg || {})[sid] === ctxId); if (one.length) jobs = one; }
    jobs.sort((a: Rec, b: Rec) => String(a.data.at).localeCompare(String(b.data.at)));
    for (const r of jobs) {
      const t = r.data;
      await setStatus(org, r.id, sid, 'Reply received');
      try {
        const f = await jobFacts(org, t, co);
        await sendTo(l, from, { type: 'text', text: { preview_url: false, body: detailsText(t, f, co) } });
        for (const ph of (t.photos || [])) {
          const u = await signed(org, ph && ph.src); if (!u) continue;
          await sendTo(l, from, { type: 'image', image: { link: u, ...(ph.caption ? { caption: s(ph.caption, 900) } : {}) } }).catch((e) => console.error('photo', e.message));
        }
        for (const v of (t.voice || [])) {
          const u = await signed(org, v && v.src); if (!u) continue;
          // WhatsApp plays aac, mp3, mp4 audio, amr and ogg (opus); a phone's recording in another format goes as a link
          try { await sendTo(l, from, { type: 'audio', audio: { link: u } }); }
          catch (_e) { await sendTo(l, from, { type: 'text', text: { preview_url: false, body: 'Voice note: ' + u } }).catch(() => {}); }
        }
        await setStatus(org, r.id, sid, 'Details sent');
        await noteLink(org, true);
      } catch (e) {
        await setStatus(org, r.id, sid, 'Failed', 'The agent replied but the details could not be sent: ' + (e as Error).message);
        await noteLink(org, false, (e as Error).message);
      }
    }
  }
}

/* ---------- Meta's webhook ---------- */
async function hmacHex(key: string, body: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(body)))).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function webhook(req: Request, raw: string) {
  let j: Rec; try { j = JSON.parse(raw); } catch { return out(200, { ok: true }); }
  const work: Promise<unknown>[] = [];
  for (const en of (j.entry || [])) for (const ch of (en.changes || [])) {
    const v = ch.value || {}, pid = v.metadata && v.metadata.phone_number_id;
    if (!pid || !Array.isArray(v.messages) || !v.messages.length) continue;
    const { data: l } = await db.from('wa_links').select('*').eq('phone_id', String(pid)).maybeSingle();
    if (!l || !l.enabled) continue;
    if (l.app_secret) {
      const sig = (req.headers.get('x-hub-signature-256') || '').replace(/^sha256=/, '');
      if (!sig || sig !== await hmacHex(l.app_secret, raw)) { console.error('whatsapp: bad signature for', pid); continue; }
    }
    for (const m of v.messages) {
      const from = String(m.from || '').replace(/\D/g, '');
      if (from) work.push(onReply(l, from, s(m.context && m.context.id, 200)).catch((e) => console.error('reply', e)));
    }
  }
  // answer Meta at once; the sending carries on
  const all = Promise.all(work);
  // deno-lint-ignore no-explicit-any
  const er = (globalThis as any).EdgeRuntime;
  if (er && er.waitUntil) er.waitUntil(all); else await all;
  return out(200, { ok: true });
}

/* ---------- link / settings ---------- */
function publicView(l: Rec | null, boss: boolean) {
  if (!l) return { linked: false, webhook: SELF };
  return { linked: true, enabled: l.enabled, phone: l.display_phone || '', name: l.verified_name || '', template: l.template, lang: l.lang, vars: l.vars,
    lastOk: l.last_ok, lastError: l.last_error, linkedAt: l.linked_at, webhook: SELF,
    ...(boss ? { phoneId: l.phone_id, wabaId: l.waba_id || '', verifyToken: l.verify_token, hasSecret: !!l.app_secret } : {}) };
}
async function saveLink(org: string, uid: string, b: Rec) {
  const old = await link(org);
  const phoneId = s(b.phoneId, 40).replace(/\D/g, ''), token = s(b.token, 1000) || (old && old.token) || '';
  const template = s(b.template, 512).toLowerCase(), lang = s(b.lang || 'en', 15);
  const vars = (Array.isArray(b.vars) ? b.vars : []).map((x: unknown) => String(x)).filter((x: string) => VAR_KEYS.includes(x)).slice(0, 10);
  if (!phoneId) throw new Say('Type the Phone number ID from Meta (WhatsApp > API setup).');
  if (!token) throw new Say('Paste the access token.');
  if (!/^[a-z0-9_]{1,512}$/.test(template)) throw new Say('Type the template name exactly as in WhatsApp Manager (small letters, numbers and _).');
  if (!/^[a-zA-Z_]{2,15}$/.test(lang)) throw new Say('Type the template language code, for example en or en_US.');
  const probe = { phone_id: phoneId, token, template, lang };
  const info = await graph(probe, '/' + phoneId + '?fields=display_phone_number,verified_name');
  const wabaId = s(b.wabaId, 40).replace(/\D/g, '');
  let warn = '';
  if (wabaId) {
    try {
      const tl = await graph(probe, '/' + wabaId + '/message_templates?name=' + encodeURIComponent(template) + '&fields=name,language,status,components&limit=50');
      const hit = (tl.data || []).find((x: Rec) => x.name === template && x.language === lang) || (tl.data || []).find((x: Rec) => x.name === template);
      if (!hit) warn = 'WhatsApp Manager has no template called "' + template + '".';
      else {
        if (hit.language !== lang) warn = 'The template "' + template + '" is in language "' + hit.language + '", not "' + lang + '".';
        else if (hit.status !== 'APPROVED') warn = 'The template "' + template + '" is ' + String(hit.status).toLowerCase() + ', not approved yet.';
        const body = (hit.components || []).find((c: Rec) => c.type === 'BODY'), n = new Set(String(body && body.text || '').match(/\{\{\d+\}\}/g) || []).size;
        if (!warn && n !== vars.length) warn = 'The template has ' + n + ' value' + (n === 1 ? '' : 's') + ' ({{1}} ...), but ' + vars.length + ' ' + (vars.length === 1 ? 'is' : 'are') + ' chosen here.';
      }
    } catch (e) { warn = 'The template could not be checked: ' + (e as Error).message; }
  }
  const row: Rec = { org_id: org, phone_id: phoneId, waba_id: wabaId || null, token, template, lang, vars, display_phone: info.display_phone_number || null, verified_name: info.verified_name || null,
    enabled: b.enabled !== false, linked_by: uid, last_error: warn || null };
  if (b.appSecret != null && String(b.appSecret).trim() !== '') row.app_secret = s(b.appSecret, 200);
  if (b.clearSecret) row.app_secret = null;
  if (!old) row.linked_at = new Date().toISOString();
  const { error } = await db.from('wa_links').upsert(row, { onConflict: 'org_id' });
  if (error) throw new Say(/wa_links_phone_idx|duplicate/.test(error.message) ? 'This WhatsApp number is already linked to another company.' : error.message);
  return { warn };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const u = new URL(req.url);
    if (req.method === 'GET') {
      const mode = u.searchParams.get('hub.mode'), tok = u.searchParams.get('hub.verify_token') || '', ch = u.searchParams.get('hub.challenge') || '';
      if (mode === 'subscribe' && tok) {
        const { data } = await db.from('wa_links').select('org_id').eq('verify_token', tok).limit(1);
        if (data && data.length) return new Response(ch, { status: 200, headers: { 'Content-Type': 'text/plain' } });
      }
      return new Response('Forbidden', { status: 403 });
    }
    if (req.method !== 'POST') return out(405, { error: 'Not allowed' });
    const raw = await req.text();
    let b: Rec = {}; try { b = JSON.parse(raw || '{}'); } catch { b = {}; }
    if (b.object === 'whatsapp_business_account') return await webhook(req, raw);

    const org = s(b.org, 60);
    if (b.op === 'dispatch') {
      const { data: ok } = await db.rpc('wa_secret_ok', { p: req.headers.get('x-fms-secret') || '' });
      if (ok !== true) return out(403, { error: 'Not allowed' });
      return out(200, await sendTemplate(org, s(b.task, 80), null));
    }

    const me = await caller(req, org);
    if (b.op === 'status') return out(200, publicView(await link(org), me.boss));
    if (b.op === 'resend') {
      if (!me.send) throw new Say('You cannot send WhatsApp messages to staff.', 403);
      const t = await rec(org, 'tasks', s(b.task, 80));
      if (!t) throw new Say('This job is not there any more.');
      const ids = (Array.isArray(b.staff) ? b.staff : t.staff || []).map((x: unknown) => String(x)).filter((x: string) => (t.staff || []).includes(x));
      if (!ids.length) throw new Say('Choose an agent first.');
      return out(200, await sendTemplate(org, t.id || s(b.task, 80), ids));
    }
    if (!me.boss) throw new Say('Only the owner or a manager can change this.', 403);
    if (b.op === 'save') { const r = await saveLink(org, me.uid, b); return out(200, { ...publicView(await link(org), true), warn: r.warn }); }
    if (b.op === 'unlink') { await db.from('wa_links').delete().eq('org_id', org); return out(200, publicView(null, true)); }
    if (b.op === 'test') {
      const l = await link(org); if (!l) throw new Say('Link WhatsApp first.');
      const co = await company(org), p = await rec(org, 'staff', s(b.staff, 60)), to = numberOf(p, co);
      if (!to) throw new Say('This person has no WhatsApp number on the Team page.');
      const t = { name: 'Test job from ' + (co.short || 'FMS'), at: new Date(Date.now() + 3600e3).toISOString(), type: 'General', status: 'Pending' };
      const vars = (Array.isArray(l.vars) ? l.vars : []).filter((k: string) => VAR_KEYS.includes(k));
      try { await sendTo(l, to, templatePayload(l, vars.map((k: string) => varValue(k, p, t, { b: null, car: null, cu: null }, co)))); await noteLink(org, true); }
      catch (e) { await noteLink(org, false, (e as Error).message); throw e; }
      return out(200, { ok: true, to: '+' + to });
    }
    throw new Say('Unknown request.');
  } catch (e) {
    const st = e instanceof Say ? e.status : 500;
    if (!(e instanceof Say)) console.error('whatsapp', e);
    return out(st, { error: e instanceof Say ? e.message : 'Something went wrong. Try again.' });
  }
});

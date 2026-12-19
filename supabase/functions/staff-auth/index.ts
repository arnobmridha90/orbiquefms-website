// staff-auth: staff sign in with a username (or email) and password, and owners set a staff member's username and password.
//
// POST {op:'login', username, password, company?}
//   Finds the login by username (or by the email on the staff record). If the person already signed in to FMS, their FMS
//   password is tried first. Otherwise (or if that fails) the password is checked against the one they used in the system
//   the company came from (staff_logins.legacy_hash, a Django pbkdf2_sha256 hash, never sent to any app). When it matches,
//   the FMS sign-in is made or updated with that same password, so from then on it is an ordinary FMS password.
//   Answers with a session ({access_token, refresh_token, ...}) the app passes to supabase.auth.setSession.
// POST {op:'set', company, staffId, username?, password?, role?, codes?, active?}  (Authorization: Bearer <user token>)
//   Only an owner of that company (or a manager, for staff who are not owners or managers). Makes or changes the person's
//   FMS sign-in and their member row.
// After 8 wrong passwords in 15 minutes a login waits 15 minutes. No secret key leaves this function.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const enc = new TextEncoder();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const NO = 'That username and password do not match. Check them, or use Forgot password.';
const norm = (u: string) => String(u || '').trim().replace(/^@/, '').toLowerCase();

async function djangoOk(hash: string, password: string): Promise<boolean> {
  const p = String(hash || '').split('$');
  if (p.length !== 4 || p[0] !== 'pbkdf2_sha256') return false;
  const iters = Number(p[1]); if (!(iters > 0 && iters < 5_000_000)) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(p[2]), iterations: iters }, key, 256);
  const got = btoa(String.fromCharCode(...new Uint8Array(bits)));
  if (got.length !== p[3].length) return false;
  let d = 0; for (let k = 0; k < got.length; k++) d |= got.charCodeAt(k) ^ p[3].charCodeAt(k);
  return d === 0;
}

async function grant(email: string, password: string) {
  const r = await fetch(URL_ + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  return r.ok ? await r.json() : null;
}
async function admin(method: string, path: string, body?: unknown) {
  const r = await fetch(URL_ + '/auth/v1/admin/' + path, { method, headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j && (j.msg || j.message || j.error_description)) || 'auth ' + r.status);
  return j;
}
async function userByEmail(email: string): Promise<string | null> {
  const { data } = await db.rpc('auth_user_id_by_email', { p_email: email });
  return (data as string) || null;
}

async function staffRec(org: string, staffId: string) {
  const { data } = await db.from('records').select('data,deleted').eq('org_id', org).eq('coll', 'staff').eq('id', staffId).maybeSingle();
  return data && !data.deleted ? data.data as Record<string, unknown> : null;
}

/* the FMS sign-in and member row for one staff member; returns the auth user id */
async function ensureLogin(org: string, slug: string, staffId: string, s: Record<string, unknown>, password: string | null, row: Record<string, unknown> | null) {
  let uid = (row && row.user_id as string) || null;
  if (!uid) {
    const { data: m } = await db.from('members').select('user_id').eq('org_id', org).eq('staff_id', staffId).maybeSingle();
    uid = m ? m.user_id as string : null;
  }
  const real = String(s.email || '').trim().toLowerCase();
  if (!uid && real) uid = await userByEmail(real);
  if (!uid) {
    const email = real || (staffId + '.' + slug + '@staff.orbiquefms.com');
    const u = await admin('POST', 'users', { email, password: password || crypto.randomUUID() + 'Aa1!', email_confirm: true, user_metadata: { name: s.name || '' } });
    uid = u.id;
  } else if (password) {
    await admin('PUT', 'users/' + uid, { password });
  }
  const role = String(s.role || 'readonly'), codes = Array.isArray(s.codes) ? s.codes : null;
  const { data: mem } = await db.from('members').select('status').eq('org_id', org).eq('user_id', uid).maybeSingle();
  if (!mem) await db.from('members').insert({ org_id: org, user_id: uid, staff_id: staffId, role, codes, status: 'active' });
  else await db.from('members').update({ staff_id: staffId, role, codes }).eq('org_id', org).eq('user_id', uid);
  return uid!;
}

async function emailOf(uid: string) { const u = await admin('GET', 'users/' + uid); return u.email as string; }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (req.method !== 'POST') return out(405, { error: 'POST only' });
    const a = await req.json();

    if (a.op === 'login') {
      const name = norm(a.username), pw = String(a.password || '');
      if (!name || !pw) return out(400, { error: 'Type your username and password.' });
      let q = db.from('staff_logins').select('*');
      q = name.includes('@') ? q.eq('email', name) : q.eq('username', name);
      if (a.company) { const { data: o } = await db.from('orgs').select('id').eq('slug', String(a.company)).maybeSingle(); if (o) q = q.eq('org_id', o.id); }
      const { data: rows } = await q.limit(20);
      if (!rows || !rows.length) return out(401, { error: NO });
      /* usernames are per company (19 Dec 2026): the same username in two companies is told apart by the password */
      let row = rows[0], pre: unknown = null;
      if (rows.length > 1) {
        let hit = null;
        for (const r of rows) {
          if (r.locked_until && new Date(r.locked_until) > new Date()) continue;
          if (r.user_id) { const ss = await grant(await emailOf(r.user_id), pw); if (ss) { hit = r; pre = ss; break; } }
          else if (r.legacy_hash && (await djangoOk(r.legacy_hash, pw))) { hit = r; break; }
        }
        if (!hit) return out(401, { error: NO });
        row = hit;
      }
      if (row.locked_until && new Date(row.locked_until) > new Date()) return out(429, { error: 'Too many wrong passwords. Try again in 15 minutes, or use Forgot password.' });
      const { data: o } = await db.from('orgs').select('id,slug,status').eq('id', row.org_id).single();
      const s = await staffRec(row.org_id, row.staff_id);
      if (!o || o.status === 'paused' || !s || s.active === false || s.loginActive === false) return out(403, { error: 'This login is switched off. Ask the owner.' });
      const fail = async () => {
        const n = (row.fails || 0) + 1, lock = n >= 8;
        await db.from('staff_logins').update({ fails: lock ? 0 : n, locked_until: lock ? new Date(Date.now() + 15 * 60e3).toISOString() : null }).eq('org_id', row.org_id).eq('staff_id', row.staff_id);
        return out(401, { error: NO });
      };
      let session = pre as Awaited<ReturnType<typeof grant>> | null;
      if (!session && row.user_id) session = await grant(await emailOf(row.user_id), pw);
      if (!session) {
        if (!row.legacy_hash || !(await djangoOk(row.legacy_hash, pw))) return await fail();
        const uid = await ensureLogin(row.org_id, o.slug, row.staff_id, s, pw, row);
        await db.from('staff_logins').update({ user_id: uid, legacy_hash: null, moved_at: new Date().toISOString() }).eq('org_id', row.org_id).eq('staff_id', row.staff_id);
        session = await grant(await emailOf(uid), pw);
        if (!session) return out(500, { error: 'Could not sign you in. Try again.' });
      }
      await db.from('staff_logins').update({ fails: 0, locked_until: null, last_login: new Date().toISOString() }).eq('org_id', row.org_id).eq('staff_id', row.staff_id);
      return out(200, session);
    }

    if (a.op === 'set') {
      const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: me } = await db.auth.getUser(tok);
      if (!me || !me.user) return out(401, { error: 'Sign in again.' });
      const { data: o } = await db.from('orgs').select('id,slug').eq('slug', String(a.company || '')).maybeSingle();
      if (!o) return out(404, { error: 'No such company.' });
      const { data: mine } = await db.from('members').select('role,status,staff_id').eq('org_id', o.id).eq('user_id', me.user.id).maybeSingle();
      if (!mine || mine.status !== 'active' || !['owner', 'manager'].includes(mine.role)) return out(403, { error: 'Only the owner or a manager can change logins.' });
      const staffId = String(a.staffId || ''), s = await staffRec(o.id, staffId);
      if (!s) return out(404, { error: 'No such staff member.' });
      if (mine.role === 'manager' && (['owner', 'manager'].includes(String(s.role)) || ['owner', 'manager'].includes(String(a.role || '')))) return out(403, { error: 'Only the owner can change an owner or a manager.' });
      if (a.role === 'owner' && mine.role !== 'owner') return out(403, { error: 'Only the owner can make someone an owner.' });
      if (a.role) s.role = a.role;
      if ('codes' in a) s.codes = a.codes;
      const { data: row } = await db.from('staff_logins').select('*').eq('org_id', o.id).eq('staff_id', staffId).maybeSingle();
      const uname = a.username != null ? norm(a.username) : row ? row.username : norm(String(s.username || ''));
      if (!uname || !/^[a-z0-9._-]{3,40}$/.test(uname)) return out(400, { error: 'A username is 3 to 40 letters, numbers, dots, dashes or underscores.' });
      const { data: taken } = await db.from('staff_logins').select('staff_id,org_id').eq('org_id', o.id).eq('username', uname);
      if ((taken || []).some((t) => t.org_id !== o.id || t.staff_id !== staffId)) return out(409, { error: 'Someone in your company already has that username. Pick another.' });
      const pw = a.password ? String(a.password) : null;
      if (pw && pw.length < 8) return out(400, { error: 'A password is at least 8 characters.' });
      if (!pw && !row?.user_id && !row?.legacy_hash) return out(400, { error: 'Give this person a password.' });
      const uid = await ensureLogin(o.id, o.slug, staffId, s, pw, row);
      if (a.active === false) await db.from('members').update({ status: 'suspended' }).eq('org_id', o.id).eq('user_id', uid);
      else if (a.active === true) await db.from('members').update({ status: 'active' }).eq('org_id', o.id).eq('user_id', uid);
      await db.from('staff_logins').upsert({ org_id: o.id, staff_id: staffId, username: uname, email: String(s.email || '').toLowerCase() || null, user_id: uid, ...(pw ? { legacy_hash: null } : {}) }, { onConflict: 'org_id,staff_id' });
      return out(200, { ok: true, username: uname });
    }
    return out(400, { error: 'unknown op' });
  } catch (e) {
    return out(500, { error: String((e as Error).message || e).slice(0, 200) });
  }
});

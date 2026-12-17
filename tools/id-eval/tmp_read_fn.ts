// TEMPORARY read-only function for the real-photo test (README "Real photos"). Deploy with verify_jwt off and HASH = sha256 of a
// one-time random token kept only in the test workspace; DELETE the function when the test is done.
//   ?what=list -> bookings (cust, docs) and customers (name, ic, passport, nationality, licenceNo, licenceExp)
//   ?what=file&path=<org>/<slug>/media_private/documents/... -> that file of the company-files bucket
import { createClient } from 'jsr:@supabase/supabase-js@2';
const HASH = '<sha256 of the token>';
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
async function sha(s: string) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
Deno.serve(async (req) => {
  const tok = req.headers.get('x-eval-token') || '';
  if (!tok || await sha(tok) !== HASH) return new Response('no', { status: 403 });
  const u = new URL(req.url), what = u.searchParams.get('what');
  if (what === 'list') {
    const out: any = {};
    for (const coll of ['bookings', 'customers']) {
      let rows: any[] = [], from = 0;
      for (;;) {
        const { data, error } = await sb.from('records').select('org_id,id,data').eq('coll', coll).eq('deleted', false).range(from, from + 999);
        if (error) return new Response(error.message, { status: 500 });
        rows = rows.concat(data); if (data.length < 1000) break; from += 1000;
      }
      out[coll] = rows.map((r: any) => coll === 'bookings'
        ? { org: r.org_id, id: r.id, cust: r.data?.cust, docs: r.data?.docs }
        : { org: r.org_id, id: r.id, name: r.data?.name, ic: r.data?.ic, passport: r.data?.passport, nationality: r.data?.nationality, licenceNo: r.data?.licenceNo, licenceExp: r.data?.licenceExp });
    }
    return Response.json(out);
  }
  if (what === 'file') {
    const p = u.searchParams.get('path') || '';
    if (!/\/media_private\/documents\//.test(p)) return new Response('bad path', { status: 400 });
    const { data, error } = await sb.storage.from('company-files').download(p);
    if (error) return new Response(error.message, { status: 404 });
    return new Response(data, { headers: { 'content-type': data.type || 'application/octet-stream' } });
  }
  return new Response('?', { status: 400 });
});

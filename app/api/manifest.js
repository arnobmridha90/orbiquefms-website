// The phone app's install card for one company. At <slug>.orbiquefms.com/s/ the page points its manifest here, so
// "Add to Home Screen" names the app after the company and uses its colours. Unknown address: the plain Orbique card.
const SUPABASE_URL = process.env.FMS_SUPABASE_URL || 'https://sxrbrmdbaczhluwlbupn.supabase.co';
/* the public anon key (also in app/s/config.js); company_face only ever returns a name and colours */
const ANON = process.env.FMS_SUPABASE_ANON || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN4cmJybWRiYWN6aGx1d2xidXBuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4MTk2OTMsImV4cCI6MjEwNzM5NTY5M30.kiDRaaX10zxWu_8eRgPfPr-CKRFsY9iqatjOF-H_5Lk';
const RESERVED = ['app', 'www', 'staff-preview'];
const colour = (c, d) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : d);

function slugOf(host) {
  const m = /^([a-z0-9][a-z0-9-]{1,40})\.orbiquefms\.com$/i.exec(String(host || '').split(':')[0]);
  return m && RESERVED.indexOf(m[1].toLowerCase()) < 0 ? m[1].toLowerCase() : null;
}

async function face(slug) {
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/company_face', {
      method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(4000)
    });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

module.exports = async (req, res) => {
  const slug = slugOf(req.headers['x-forwarded-host'] || req.headers.host);
  const f = slug ? await face(slug) : null;
  const name = (f && f.name) || 'Orbique FMS';
  res.setHeader('Content-Type', 'application/manifest+json');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.status(200).send(JSON.stringify({
    name: name,
    short_name: String((f && f.short) || (f ? name : 'FMS Staff')).slice(0, 20),
    id: '/s/', start_url: '/s/', scope: '/s/', display: 'standalone',
    background_color: '#ffffff', theme_color: colour(f && (f.dark || f.primary), '#244060'),
    icons: [
      { src: '/s/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/s/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }
    ]
  }));
};
module.exports.slugOf = slugOf;

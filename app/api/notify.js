// Real phone notifications for subscriber companies. Called only by the database (trigger records_push, see
// supabase/migrations/0002_push.sql) with the shared secret FMS_PUSH_SECRET; sends one message to each phone listed
// and tells the database which phones are gone so they are not tried again. Browsers and Home Screen apps get web
// push (VAPID keys); the phone app (mobile/, endpoint "fcm:<token>") gets Firebase Cloud Messaging (api/_fcm.js).
const webpush = require('web-push');
const { isFcm, sendFcm, fcmReady } = require('./_fcm');
const crypto = require('crypto');

const ALLOWED = /^https:\/\/([a-z0-9-]+\.)*(push\.services\.mozilla\.com|fcm\.googleapis\.com|android\.googleapis\.com|notify\.windows\.com|push\.apple\.com|web\.push\.apple\.com)\//i;
const SUPABASE_URL = process.env.FMS_SUPABASE_URL || 'https://sxrbrmdbaczhluwlbupn.supabase.co';
/* the public anon key (also in app/s/config.js); push_gone checks the secret itself */
const ANON = process.env.FMS_SUPABASE_ANON || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN4cmJybWRiYWN6aGx1d2xidXBuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4MTk2OTMsImV4cCI6MjEwNzM5NTY5M30.kiDRaaX10zxWu_8eRgPfPr-CKRFsY9iqatjOF-H_5Lk';
const clip = (s, n) => String(s || '').slice(0, n);
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  const secret = process.env.FMS_PUSH_SECRET, pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!secret || (!(pub && priv) && !fcmReady())) { res.status(503).json({ error: 'push not set up' }); return; }
  if (!same(req.headers['x-fms-secret'], secret)) { res.status(403).json({ error: 'no' }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const m = (body && body.msg) || {};
  const subs = Array.isArray(body && body.subs) ? body.subs.slice(0, 200) : [];
  const payload = JSON.stringify({ title: clip(m.title, 80), body: clip(m.body, 200), url: clip(m.url, 200), tag: clip(m.tag, 60), icon: '/s/icon-192.png' });
  if (pub && priv) webpush.setVapidDetails('mailto:noreply@orbiquefms.com', pub, priv);
  const gone = [];
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    if (s && isFcm(s.endpoint)) {
      const r = await sendFcm(s.endpoint, { title: clip(m.title, 80), body: clip(m.body, 200), url: clip(m.url, 200), tag: clip(m.tag, 60), kind: clip(m.kind, 20) }, 3600);
      if (r === 'sent') sent++; else if (r === 'gone') gone.push(s.endpoint);
      return;
    }
    if (!pub || !priv || !s || !s.endpoint || !ALLOWED.test(s.endpoint) || !s.keys) return;
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 3600, urgency: 'high', topic: clip(m.tag, 32).replace(/[^A-Za-z0-9_-]/g, '') || undefined }); sent++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) gone.push(s.endpoint); }
  }));
  if (gone.length) {
    try {
      await fetch(SUPABASE_URL + '/rest/v1/rpc/push_gone', { method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON },
        body: JSON.stringify({ p_secret: secret, p_endpoints: gone }) });
    } catch (e) { /* tried again next time */ }
  }
  res.status(200).json({ ok: true, sent, gone: gone.length });
};

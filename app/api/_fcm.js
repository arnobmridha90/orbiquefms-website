// Phone app notifications through Firebase Cloud Messaging (FCM HTTP v1), for the Orbique FMS phone app (mobile/).
// The app saves its Firebase token in push_subs as endpoint "fcm:<token>" (app/s/native/bridge.js); /api/notify and
// /api/push send those here and everything else as web push. Needs the Vercel environment variable
// FIREBASE_SERVICE_ACCOUNT: the Firebase project's service account key file (JSON, or the same base64-encoded), from
// console.firebase.google.com > Project settings > Service accounts > Generate new private key. No extra package: the
// sign-in token is a JWT signed with Node's crypto.
const crypto = require('crypto');

let account;          // parsed service account, or null when not set up
let cached = null;    // { token, until } Google access token, reused for its hour
const b64url = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function serviceAccount() {
  if (account !== undefined) return account;
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  account = null;
  if (!raw) return account;
  try {
    const j = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
    if (j.client_email && j.private_key && j.project_id) account = j;
  } catch (e) { /* not set up */ }
  return account;
}

async function accessToken(sa) {
  if (cached && cached.until > Date.now() + 60e3) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = b64url(crypto.createSign('RSA-SHA256').update(head + '.' + claims).sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claims + '.' + sig }) });
  if (!r.ok) throw new Error('google sign-in ' + r.status);
  const j = await r.json();
  cached = { token: j.access_token, until: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

const isFcm = (endpoint) => /^fcm:[A-Za-z0-9_:.\-]{20,4096}$/.test(String(endpoint || ''));

/* msg: {title, body, url, tag, kind}. Resolves 'sent', 'gone' (the phone uninstalled the app or the token expired:
   forget it) or 'failed' */
async function sendFcm(endpoint, msg, ttlSec) {
  const sa = serviceAccount();
  if (!sa || !isFcm(endpoint)) return 'failed';
  const token = String(endpoint).slice(4);
  const data = { url: String(msg.url || ''), tag: String(msg.tag || ''), kind: String(msg.kind || '') };
  const body = { message: { token, notification: { title: String(msg.title || ''), body: String(msg.body || '') }, data,
    android: { priority: 'HIGH', ttl: (ttlSec || 3600) + 's', notification: { channel_id: 'fms_alerts', tag: data.tag || undefined, default_sound: true } },
    apns: { payload: { aps: { sound: 'default' } } } } };
  try {
    const r = await fetch('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) + '/messages:send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await accessToken(sa) }, body: JSON.stringify(body) });
    if (r.ok) return 'sent';
    const t = await r.text();
    if (r.status === 404 || /UNREGISTERED|registration-token-not-registered/i.test(t) || (r.status === 400 && /INVALID_ARGUMENT/.test(t) && /token/i.test(t))) return 'gone';
    return 'failed';
  } catch (e) { return 'failed'; }
}

module.exports = { isFcm, sendFcm, fcmReady: () => !!serviceAccount() };

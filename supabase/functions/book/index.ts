// book: the customer-facing pages of every subscriber, served at <slug>.orbiquefms.com/book/...
//   /book/<formId>                              booking form (check, rules, details, documents, agree and sign)
//   /book/<formId>/download                     signed agreement (PDF made in the browser)
//   /book/vehicle-inspection/customer/<formId>  customer's photo check of the car
//   /book/vehicle-inspection/agent/<token>      agent's handover check (odometer, handover photo, ID and licence)
// The link itself is the key: a booking is found only by its own form id or agent token, inside the company named by the
// address. Nobody signs in. Only what that booking's page needs is sent back.
//
// POST {op:'get',   slug, kind:'form'|'customer'|'agent'|'pdf', key}
// POST {op:'file',  slug, kind, key, what, data:<data URL>}          -> {ref:'file:app/forms/<booking>/<name>'}
// POST {op:'submit',slug, kind, key, ...}                             -> {ok:true}
import { createClient } from 'jsr:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
// saves made for the customer or the agent say so, so the booking's history (booking_changes, migration 0009) names them
const dbAs: Record<string, ReturnType<typeof createClient>> = {};
function dbFor(actor?: string) {
  if (!actor) return db;
  return dbAs[actor] = dbAs[actor] || createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false }, global: { headers: { 'x-fms-actor': actor } } });
}
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-region', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const BUCKET = 'company-files';
const EARLY = ['Pending', 'Confirmed', 'Agreement Sent'];
const PAID = ['Deposit Received', 'Full Payment Received', 'Refund Pending', 'Deposit Refunded'];
const s = (v: unknown, n = 300) => String(v == null ? '' : v).trim().slice(0, n);
type Rec = Record<string, any>;

function nowMy(): string { // ISO time in Malaysia, like the rest of the data
  const d = new Date(Date.now() + 8 * 3600e3);
  return d.toISOString().slice(0, 19) + '+08:00';
}

async function findOrg(slug: string) {
  const { data } = await db.from('orgs').select('id, slug, name, status, identity').eq('slug', s(slug, 60).toLowerCase()).maybeSingle();
  if (!data || data.status === 'suspended' || data.status === 'deleted') return null;
  return data;
}
async function rec(org: string, coll: string, id: string) {
  if (!id) return null;
  const { data } = await db.from('records').select('id, data').eq('org_id', org).eq('coll', coll).eq('id', id).eq('deleted', false).maybeSingle();
  return data ? data.data as Rec : null;
}
async function findBooking(org: string, kind: string, key: string) {
  key = s(key, 80);
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(key)) return null;
  const field = kind === 'agent' ? 'agentToken' : 'formId';
  const { data } = await db.from('records').select('id, data').eq('org_id', org).eq('coll', 'bookings').eq('deleted', false).eq('data->>' + field, key).limit(1);
  return data && data[0] ? data[0].data as Rec : null;
}
async function save(org: string, coll: string, data: Rec, actor?: 'customer' | 'agent') {
  const { error } = await dbFor(actor).from('records').update({ data }).eq('org_id', org).eq('coll', coll).eq('id', data.id);
  if (error) throw error;
}
async function sign(org: string, ref: unknown, secs = 3600): Promise<string | null> {
  if (typeof ref !== 'string' || !ref) return null;
  if (/^data:image\//.test(ref)) return ref;
  if (!/^file:/.test(ref)) return null;
  const { data } = await db.storage.from(BUCKET).createSignedUrl(org + '/' + ref.slice(5), secs);
  return data ? data.signedUrl : null;
}
// a small copy for the page (Supabase image resizing); the page falls back to the original if resizing is not available
async function thumb(org: string, ref: unknown, width: number): Promise<string | null> {
  if (typeof ref !== 'string' || !/^file:/.test(ref) || /\.(svg|gif)$/i.test(ref)) return null;
  const { data } = await db.storage.from(BUCKET).createSignedUrl(org + '/' + ref.slice(5), 86400, { transform: { width, quality: 70, resize: 'contain' } });
  return data ? data.signedUrl : null;
}
async function settingsOf(org: string): Promise<Rec> {
  const { data } = await db.from('blobs').select('data').eq('org_id', org).eq('key', 'settings').maybeSingle();
  return (data && data.data && data.data.v) || {};
}
// has this customer rented before (an earlier booking that was not cancelled)?
async function returning(org: string, b: Rec): Promise<boolean> {
  if (!b.cust) return false;
  const { data } = await db.from('records').select('id, st:data->>bookingStatus, start:data->>start').eq('org_id', org).eq('coll', 'bookings').eq('deleted', false).eq('data->>cust', b.cust).limit(200);
  return (data || []).some((r: Rec) => r.id !== b.id && r.st !== 'Cancelled' && new Date(r.start) < new Date(b.start));
}

/* the company pricing rule (the same as the apps' calcBooking) */
function money(b: Rec) {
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
  const due = payable - paid > 0.99 ? payable - paid : 0;
  return { secs, days, coverDays, rent, cover, coverName: b.cover ? b.cover.name || '' : '', deposit, delivery, return: ret, others, discount, payable, paid, due, daily, hourly: +r.hourly || 0 };
}

function placeOf(st: Rec, kind: string, loc: string, note: string) {
  if (kind === 'client') return note || 'Your address';
  const l = (st.locations || []).concat(st.places || []).find((x: Rec) => x.id === loc);
  return l ? l.name : (loc === 'KLIA' ? 'KLIA' : (note || ''));
}

/* what the customer signed for: dates, car and total. If any of these change after signing, the same link asks them to sign again. */
function terms(b: Rec, car: Rec) {
  return { start: b.start, end: b.end, car: b.car || '', carName: [car.make, car.model].filter(Boolean).join(' '), plate: car.plate || '', payable: money(b).payable };
}
const sameTime = (a: unknown, b: unknown) => { const x = new Date(String(a)).getTime(), y = new Date(String(b)).getTime(); return isFinite(x) && isFinite(y) ? x === y : String(a) === String(b); };
// null: nothing to sign again; else what was signed (to show what changed)
function resignOf(b: Rec, car: Rec): Rec | null {
  const was = b.signedTerms;
  if (!b.submitted || !was || b.bookingStatus === 'Cancelled') return null;
  const now = terms(b, car), ch: string[] = [];
  if (!sameTime(was.start, now.start) || !sameTime(was.end, now.end)) ch.push('dates');
  if (was.car && was.car !== now.car) ch.push('car');
  if (was.payable != null && Math.abs(+was.payable - now.payable) > 0.5) ch.push('price');
  return ch.length ? { changed: ch, was: { start: was.start, end: was.end, carName: was.carName || '', plate: was.plate || '', payable: was.payable } } : null;
}

// a booking sent as a blank form: staff chose only the car and the dates, and the customer record waits for the customer.
// Its name is 'Waiting for customer (<booking code>)' (unique, so the sync with a company's previous system never mixes two).
const PENDING = /^Waiting for customer \(/;
const isPending = (cu: Rec | null) => !!cu && (cu.formPending === true || PENDING.test(String(cu.name || '')));
const idKey = (v: unknown) => String(v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
const phoneKey = (v: unknown) => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : ''; };
// a customer already on file with the same IC / passport (first) or phone as the one typed on a blank form
async function sameCustomer(org: string, skip: string, ic: string, passport: string, phone: string): Promise<Rec | null> {
  const ik = [idKey(ic), idKey(passport)].filter((k) => k.length >= 6), pk = phoneKey(phone);
  if (!ik.length && !pk) return null;
  const { data } = await db.from('records').select('id, name:data->>name, phone:data->>phone, ic:data->>ic, passport:data->>passport').eq('org_id', org).eq('coll', 'customers').eq('deleted', false).limit(20000);
  const rows = (data || []).filter((r: Rec) => r.id !== skip && !PENDING.test(String(r.name || '')));
  const byId = rows.find((r: Rec) => ik.length && (ik.includes(idKey(r.ic)) || ik.includes(idKey(r.passport))));
  const hit = byId || (pk ? rows.find((r: Rec) => phoneKey(r.phone) === pk) : null);
  return hit ? { id: hit.id, by: byId ? 'IC / passport' : 'phone' } : null;
}

async function view(org: Rec, b: Rec, kind: string) {
  const idt = org.identity || {};
  // everything at once: the page waits for the slowest, not the sum
  const [st, cu0, car0, back] = await Promise.all([settingsOf(org.id), rec(org.id, 'customers', b.cust), rec(org.id, 'cars', b.car), returning(org.id, b)]);
  const blank = isPending(cu0), cu = blank ? { nationality: '' } as Rec : cu0 || {}, car = car0 || {};
  // signed before this check existed: what it is now becomes what was signed
  if (b.submitted && (!b.signedTerms || b.signedTerms.payable == null)) { b.signedTerms = Object.assign(terms(b, car), b.signedTerms || {}, { payable: money(b).payable }); await save(org.id, 'bookings', b); }
  const resign = resignOf(b, car);
  const [logo, carImg, logoSm, carSm] = await Promise.all([sign(org.id, st.logo || idt.logo, 86400), sign(org.id, car.image, 86400), thumb(org.id, st.logo || idt.logo, 160), thumb(org.id, car.image, 900)]);
  const ins = b.inspection || {};
  const out: Rec = {
    company: {
      name: st.name || idt.name || org.name, short: st.short || idt.short || org.name, legal: st.legalName || st.name || org.name, regNo: st.regNo || '',
      phone: st.phone || '', email: st.email || '', address: String(st.address || '').replace(/\r/g, ''), site: st.site || '',
      primary: idt.primary || '#0F4C81', dark: idt.dark || '#0B1F33', accent: idt.accent || '#C8A444',
      logo, logoSm, terms: st.terms || null, fines: st.fines || null, refundHours: st.refundHours || 24, extendHours: st.extendHours || 12,
      country: st.country || '60', tz: st.timeZone || 'Asia/Kuala_Lumpur'
    },
    booking: {
      code: b.code, start: b.start, end: b.end, status: b.bookingStatus, payStatus: b.paymentStatus || '', cancelled: b.bookingStatus === 'Cancelled',
      pickup: placeOf(st, b.pickKind, b.pickLoc, b.pickNote), dropoff: placeOf(st, b.retKind, b.retLoc, b.retNote),
      money: money(b), submitted: !!b.submitted && !resign, resign, submittedAt: b.submittedAt || null,
      customerDone: !!(ins.customer && ins.customer.at), agentDone: !!(ins.agent && ins.agent.at), blank
    },
    car: { name: [car.make, car.model].filter(Boolean).join(' '), plate: car.plate || '', color: car.color || '', seats: car.seats || null, year: car.year || null, gear: car.gear || '', type: car.type || '',
      image: carImg, imageSm: carSm, roadTax: car.roadTax || car.tax || null },
    customer: { name: cu.name || '', phone: cu.phone || '', email: cu.email || '', address: cu.address || '', nationality: cu.nationality || '',
      ic: cu.ic || '', passport: cu.passport || '', licenceNo: cu.licenceNo || '', licenceExp: cu.licenceExp || '',
      emergency: cu.emergency || { name: '', phone: '', relation: '' } },
    docs: { icFront: !!(b.docs && b.docs.icFront) || !!(cu.docs && cu.docs.icFront), icBack: !!(b.docs && b.docs.icBack) || !!(cu.docs && cu.docs.icBack),
      licence: !!(b.docs && b.docs.licence) || !!(cu.docs && cu.docs.licence), poa: !!(b.docs && b.docs.poa) || !!(cu.docs && cu.docs.poa),
      visa: !!(b.docs && b.docs.visa) },
    returning: back
  };
  if (kind === 'pdf') {
    if (!b.submitted || resign) return out;
    // road tax: the car's latest road tax paper (Cars > papers), when the car record has none of its own
    if (!out.car.roadTax && b.car) {
      const { data: rt } = await db.from('records').select('until:data->>until').eq('org_id', org.id).eq('coll', 'papers').eq('deleted', false)
        .eq('data->>car', b.car).eq('data->>type', 'Road tax').order('data->>until', { ascending: false }).limit(1);
      if (rt && rt[0] && rt[0].until) out.car.roadTax = rt[0].until;
    }
    const sig0 = (st.signatures || []).find((x: Rec) => x.id === b.authoritySignature) || (st.signatures || [])[0];
    out.pdf = {
      signature: await sign(org.id, b.signature), signatureTyped: b.signatureTyped || '', signIp: b.signIp || '',
      companySignature: await sign(org.id, (sig0 && sig0.image) || st.signature), companySigner: sig0 ? sig0.name : '',
      customerPhotos: await Promise.all(((ins.customer && ins.customer.photos) || []).slice(0, 24).map((p: string) => sign(org.id, p))),
      customerNotes: (ins.customer && ins.customer.notes) || [], customerAt: (ins.customer && ins.customer.at) || null,
      agent: ins.agent ? { km: ins.agent.km, note: ins.agent.note || '', at: ins.agent.at || null,
        handover: await sign(org.id, ((ins.agent.photos || {}).handover || [])[0]), id: await sign(org.id, (ins.agent.photos || {}).id),
        licence: await sign(org.id, (ins.agent.photos || {}).licence), odometer: await sign(org.id, (ins.agent.photos || {}).odometer) } : null
    };
  }
  return out;
}

const TYPES: Rec = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
async function putFile(org: string, b: Rec, what: string, dataUrl: string) {
  const m = /^data:([a-z/+.-]+);base64,(.+)$/i.exec(String(dataUrl || ''));
  if (!m || !TYPES[m[1].toLowerCase()]) throw new Error('Only photos (JPG, PNG, WEBP) or a PDF can be added.');
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  if (bytes.length > 8 * 1024 * 1024) throw new Error('That file is too big. Please pick one under 8 MB.');
  const name = s(what, 30).replace(/[^a-z0-9-]/gi, '') || 'file';
  const path = 'app/forms/' + b.id + '/' + name + '-' + crypto.randomUUID().slice(0, 12) + '.' + TYPES[m[1].toLowerCase()];
  const { error } = await db.storage.from(BUCKET).upload(org + '/' + path, bytes, { contentType: m[1], upsert: false });
  if (error) throw error;
  return 'file:' + path;
}
const mine = (b: Rec, ref: unknown) => typeof ref === 'string' && ref.indexOf('file:app/forms/' + b.id + '/') === 0 ? ref : null;

async function submitForm(org: Rec, b: Rec, x: Rec, ip: string) {
  const car = (await rec(org.id, 'cars', b.car)) || {};
  if (b.submitted && !resignOf(b, car)) return { ok: true, already: true };
  if (b.bookingStatus === 'Cancelled') throw new Error('This booking was cancelled.');
  const d = x.details || {};
  const name = s(d.name, 120), phone = s(d.phone, 40);
  if (!name || !phone) throw new Error('Please fill in your full name and phone number.');
  if (x.agree !== true) throw new Error('Please tick that you agree to the rental terms.');
  const sigImg = typeof x.signature === 'string' && /^data:image\/png;base64,/.test(x.signature) && x.signature.length < 400000 ? x.signature : null;
  const typed = s(x.typed, 120);
  if (!sigImg && !typed) throw new Error('Please sign first.');
  const docs = x.docs || {};
  const at = nowMy();
  // the customer
  let cu = (await rec(org.id, 'customers', b.cust)) || null, moved = '';
  if (isPending(cu)) {
    // a blank form: the customer typed everything. Someone already on file (same IC / passport or phone) gets this
    // booking, so their history, notes and blacklist stay in one place; otherwise the waiting record becomes them.
    const hit = await sameCustomer(org.id, cu!.id, s(d.ic, 40), s(d.passport, 40), phone);
    const known = hit ? await rec(org.id, 'customers', hit.id) : null;
    if (known) {
      await db.from('records').update({ deleted: true }).eq('org_id', org.id).eq('coll', 'customers').eq('id', cu!.id);
      b.cust = known.id; b.custFixed = at;
      moved = 'Same ' + hit!.by + ' as ' + (known.name || 'a customer on file') + ', so the booking is now on their record' +
        (known.blacklist ? '. BLACKLISTED' + (known.blacklist.reason ? ': ' + known.blacklist.reason : '') : '');
      cu = known;
    } else {
      cu!.name = ''; delete cu!.formPending;
    }
  }
  if (cu) {
    const em = d.emergency || {};
    const set = (k: string, v: string) => { if (v) cu[k] = v; };
    set('name', name); set('phone', phone); set('email', s(d.email, 120)); set('address', s(d.address, 400)); set('nationality', s(d.nationality, 60));
    set('ic', s(d.ic, 40)); set('passport', s(d.passport, 40)); set('licenceNo', s(d.licenceNo, 40)); set('licenceExp', /^\d{4}-\d{2}-\d{2}$/.test(s(d.licenceExp)) ? s(d.licenceExp) : '');
    if (s(em.name) || s(em.phone)) cu.emergency = { name: s(em.name, 120), phone: s(em.phone, 40), relation: s(em.relation, 40) };
    cu.docs = cu.docs || {};
    for (const k of ['icFront', 'icBack', 'licence', 'poa']) { const r = mine(b, docs[k]); if (r) cu.docs[k] = r; }
    const visa = mine(b, docs.visa); // visa or entry stamp: kept with the customer's other papers
    if (visa) cu.docs.other = (Array.isArray(cu.docs.other) ? cu.docs.other : []).filter((o: unknown) => o !== visa).concat([visa]);
    await save(org.id, 'customers', cu, 'customer');
  }
  b.docs = b.docs || {};
  for (const k of ['icFront', 'icBack', 'licence', 'poa', 'visa']) { const r = mine(b, docs[k]); if (r) b.docs[k] = r; }
  const resigned = !!b.submitted;
  if (b.submitted) { // signing again after a change: the earlier signature is kept with what it was for
    b.signHistory = [{ submittedAt: b.submittedAt || null, signature: b.signature || null, signatureTyped: b.signatureTyped || null, signIp: b.signIp || null, terms: b.signedTerms || null }].concat(b.signHistory || []).slice(0, 10);
  }
  b.signedTerms = terms(b, car);
  b.submitted = true; b.submittedAt = at; b.signature = sigImg; b.signatureTyped = sigImg ? null : typed; b.signIp = ip || null;
  if (EARLY.includes(b.bookingStatus)) {
    b.bookingStatus = 'Agreement Signed';
    if (!PAID.includes(b.paymentStatus)) b.paymentStatus = 'Deposit due';
  }
  (b.log = Array.isArray(b.log) ? b.log : []).push({ at, by: null, byName: 'Customer', text: resigned ? 'Customer signed the booking form again after changes' : 'Customer signed the booking form' });
  if (moved) b.log.push({ at, by: null, byName: 'Customer', text: moved });
  await save(org.id, 'bookings', b, 'customer');
  return { ok: true };
}

async function submitCustomer(org: Rec, b: Rec, x: Rec) {
  const ins = b.inspection = b.inspection || { agent: null, customer: null };
  if (ins.customer && ins.customer.at) return { ok: true, already: true };
  const photos = (Array.isArray(x.photos) ? x.photos : []).slice(0, 30).map((p: Rec) => ({ ref: mine(b, p && p.ref), note: s(p && p.note, 300) })).filter((p: Rec) => p.ref);
  if (photos.length < 4) throw new Error('Please add at least 4 photos of the car.');
  ins.customer = { photos: photos.map((p: Rec) => p.ref), notes: photos.map((p: Rec) => p.note), at: nowMy() };
  (b.log = Array.isArray(b.log) ? b.log : []).push({ at: ins.customer.at, by: null, byName: 'Customer', text: 'Customer sent ' + photos.length + ' photos of the car' });
  await save(org.id, 'bookings', b, 'customer');
  return { ok: true };
}

async function submitAgent(org: Rec, b: Rec, x: Rec) {
  const ins = b.inspection = b.inspection || { agent: null, customer: null };
  if (ins.agent && ins.agent.at) return { ok: true, already: true };
  const p = x.photos || {}, km = Math.round(+x.km);
  const odo = mine(b, p.odometer), hand = mine(b, p.handover), id = mine(b, p.id), lic = mine(b, p.licence);
  if (!(km > 0)) throw new Error('Please type the odometer reading.');
  if (!odo) throw new Error('Please add the odometer photo.');
  if (!hand) throw new Error('Please add the handover photo.');
  if ((!id || !lic) && !(await returning(org.id, b))) throw new Error('Please add the photos of the customer’s IC or passport and driving licence.');
  const g = x.gps && isFinite(+x.gps.lat) && isFinite(+x.gps.lng) ? { lat: +x.gps.lat, lng: +x.gps.lng } : null;
  ins.agent = { photos: { handover: [hand], id, licence: lic, odometer: odo }, km, note: s(x.note, 1000), at: nowMy(), gps: g, by: null };
  (b.log = Array.isArray(b.log) ? b.log : []).push({ at: ins.agent.at, by: null, byName: 'Agent', text: 'Agent handover check done (odometer ' + km + ' km)' });
  await save(org.id, 'bookings', b, 'agent');
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return out(405, { error: 'POST only' });
  let x: Rec;
  try { x = await req.json(); } catch { return out(400, { error: 'Bad request' }); }
  const kind = ['form', 'customer', 'agent', 'pdf'].includes(x.kind) ? x.kind : '';
  if (!kind) return out(400, { error: 'Unknown page' });
  try {
    const org = await findOrg(x.slug);
    if (!org) return out(404, { error: 'This company was not found.' });
    const b = await findBooking(org.id, kind, x.key);
    if (!b) return out(404, { error: 'This link is not valid any more. Please ask the company for a new one.' });
    if (x.op === 'get') return out(200, await view(org, b, kind));
    if (x.op === 'file') {
      if (kind === 'form' && b.submitted && !resignOf(b, (await rec(org.id, 'cars', b.car)) || {})) return out(409, { error: 'This form is already signed.' });
      return out(200, { ref: await putFile(org.id, b, x.what, x.data) });
    }
    if (x.op === 'submit') {
      const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
      if (kind === 'form') return out(200, await submitForm(org, b, x, ip));
      if (kind === 'customer') return out(200, await submitCustomer(org, b, x));
      if (kind === 'agent') return out(200, await submitAgent(org, b, x));
    }
    return out(400, { error: 'Unknown request' });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return out(400, { error: /^[A-Z]/.test(msg) && msg.length < 200 ? msg : 'Something went wrong. Please try again.' });
  }
});

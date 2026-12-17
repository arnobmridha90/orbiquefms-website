/* Orbique FMS customer pages, for every subscriber at <slug>.orbiquefms.com/book/...
     /book/<formId>                               booking form: check, must know rules, details, documents, agree and sign
     /book/<formId>/download                      the signed agreement as a PDF
     /book/vehicle-inspection/customer/<formId>   the customer's photos of the car
     /book/vehicle-inspection/agent/<token>       the agent's handover check
   Everything goes through the 'book' function (supabase/functions/book), which finds the booking by the link only. */
(function () {
  'use strict';
  var CFG = window.FMS_CONFIG || {}, TZ = 'Asia/Kuala_Lumpur';   /* replaced by the company's time zone when the booking arrives */
  var app = document.getElementById('app');
  /* phones that open the link as a desktop site (some in-app browsers) lay the page out 980 px wide: scale it back up */
  (function () {
    try {
      var sw = Math.min(screen.width, screen.height) || 0, coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
      if (coarse && sw && sw < 700 && innerWidth > sw * 1.3) { document.documentElement.classList.add('bk-wide'); document.documentElement.style.zoom = (innerWidth / sw).toFixed(3); }
    } catch (e) { /* keep the normal layout */ }
  })();
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var rm = function (v) { return 'RM ' + (Math.round((+v || 0) * 100) / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var fmt = function (iso, o) { try { return new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: TZ }, o)).format(new Date(iso)); } catch (e) { return ''; } };
  var dShort = function (iso) { return fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' }); };
  var dFull = function (iso) { return fmt(iso, { day: 'numeric', month: 'long', year: 'numeric' }); };
  var tm = function (iso) { return fmt(iso, { hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '').toLowerCase(); };
  var dt = function (iso) { return dFull(iso) + ', ' + tm(iso); };
  var plural = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };
  var first = function (n) { return String(n || '').trim().split(/\s+/)[0] || ''; };
  var TICK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
  var BACK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#201F1E" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
  var WA = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#1FA855" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2z"/></svg>';
  var CAM = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
  var CAR = '<svg viewBox="0 0 220 90" width="80%"><path d="M20 62c0-10 6-14 16-16l26-18c6-4 12-6 20-6h50c8 0 14 2 20 7l20 17c16 2 28 6 28 16v8H20z" fill="#C9D3E0"/><circle cx="62" cy="70" r="13" fill="#4B5154"/><circle cx="162" cy="70" r="13" fill="#4B5154"/><path d="M72 30h30v16H58zM110 30h28l16 16h-44z" fill="#EEF2F6"/></svg>';

  /* ---------- where am I ---------- */
  var path = location.pathname.replace(/^\/book\/?/, '').replace(/\/+$/, '').split('/').map(decodeURIComponent);
  var KIND = '', KEY = '';
  if (path[0] === 'vehicle-inspection' && (path[1] === 'agent' || path[1] === 'customer')) { KIND = path[1]; KEY = path[2] || ''; }
  else if (path[1] === 'download') { KIND = 'pdf'; KEY = path[0]; }
  else if (path[0]) { KIND = 'form'; KEY = path[0]; }
  var qs = new URLSearchParams(location.search);
  var host = location.hostname.toLowerCase(), m = /^([a-z0-9][a-z0-9-]{1,40})\.orbiquefms\.com$/.exec(host);
  var SLUG = qs.get('co') || (m && ['app', 'www', 'staff-preview'].indexOf(m[1]) < 0 ? m[1] : '');

  function api(body) {
    body.slug = SLUG; body.kind = KIND; body.key = KEY;
    return fetch(CFG.url + '/functions/v1/book', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', apikey: CFG.key, Authorization: 'Bearer ' + CFG.key }, CFG.region ? { 'x-region': CFG.region } : {}), body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.'); return j; }); },
        function () { throw new Error('No internet connection. Check it and try again.'); });
  }

  var D = null; /* what the server sent */
  var S = { screen: 0, idType: 'ic', docs: {}, agreed: false, sig: null, sigMode: 'draw', typed: '', termsOpen: false, busy: false, err: '', shots: [], aShots: {}, km: '', note: '', gps: null };

  /* the small copy first; the original if resizing is not available */
  function img(sm, full, alt) { return '<img src="' + esc(sm || full) + '" data-full="' + esc(full) + '" alt="' + esc(alt) + '" decoding="async" onerror="if(this.dataset.full&&this.src!==this.dataset.full)this.src=this.dataset.full">'; }
  function center(h) { app.innerHTML = '<div class="bk-center">' + h + '</div>'; }
  function brand(size) {
    var c = D.company;
    return '<div class="bf-brand" style="font-size:' + (size || 20) + 'px">' + (c.logo ? img(c.logoSm, c.logo, '') : '') + '<span>' + esc(c.short || c.name) + '</span></div>';
  }
  function waLink(text) { var n = String(D.company.phone || '').replace(/\D/g, ''); if (/^0/.test(n)) n = (D.company.country || '60') + n.slice(1); return 'https://wa.me/' + n + (text ? '?text=' + encodeURIComponent(text) : ''); }
  function waBtn(label, text) { return D.company.phone ? '<a class="bf-s" style="text-decoration:none" target="_blank" rel="noopener" href="' + esc(waLink(text)) + '">' + WA + esc(label) + '</a>' : ''; }
  function colours() {
    var c = D.company, hex = function (h) { h = String(h || '').replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); var n = parseInt(h, 16); return isNaN(n) ? null : [n >> 16 & 255, n >> 8 & 255, n & 255]; };
    var p = hex(c.primary) || [15, 76, 129], r = document.documentElement.style;
    r.setProperty('--primary', c.primary); r.setProperty('--primary-dark', c.dark || c.primary); r.setProperty('--secondary', c.dark || '#16181D'); r.setProperty('--primary-rgb', p.join(' '));
    var lum = (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255; r.setProperty('--on-primary', lum > 0.62 ? '#16181D' : '#fff');
    document.title = { form: 'Booking form', pdf: 'Rental agreement', customer: 'Car photos', agent: 'Handover check' }[KIND] + ' · ' + (c.short || c.name);
  }
  function errBox() { return S.err ? '<div class="bk-err" role="alert">' + esc(S.err) + '</div>' : ''; }

  /* ---------- rules and terms ---------- */
  function fines() { var f = D.company.fines || {}, mo = D.booking.money; return { smoking: f.smoking || 200, dashcam: f.dashcam || 200, key: f.key || 600, toll: f.toll || 10, late: f.late || mo.hourly || 20 }; }
  function ruleList() {
    var f = fines(), co = D.company.short || D.company.name, sv = (window.RULE_SVGS || []).slice();
    if (sv.length === 12) {
      sv[2] = sv[2].replace('>RM 200<', '>RM ' + f.smoking + '<'); sv[3] = sv[3].replace('>RM 200<', '>RM ' + f.dashcam + '<');
      sv[4] = sv[4].replace('>RM 600<', '>RM ' + f.key + '<'); sv[6] = sv[6].replace('>RM 20 / HOUR<', '>RM ' + f.late + ' / HOUR<'); sv[10] = sv[10].replace('>LOST CARD RM 10<', '>LOST CARD RM ' + f.toll + '<');
    }
    return [
      ['Only you drive', 'Only you may drive the car, unless ' + co + ' agrees in writing.'],
      ['Unapproved drivers', 'If someone ' + co + ' didn’t approve drives, you pay for all loss, damage and fines, even if insurance refuses.'],
      ['Smoking is strictly prohibited', 'Smoking inside the car results in an **RM ' + f.smoking + ' fine**.'],
      ['Don’t touch the dashcam', 'Touching the dashcam results in an **RM ' + f.dashcam + ' fine**.'],
      ['Car key', 'Losing the car key costs **RM ' + f.key + '**.'],
      ['Not allowed', 'No racing, drifting, towing, off-road driving, e-hailing, delivery or sub-renting.'],
      ['Return on time', 'Late return costs **RM ' + f.late + ' for every started hour**. Need to extend your booking? Ask at least ' + D.company.extendHours + ' hours before your return time.'],
      ['Stay in Malaysia', 'Private use within Malaysia only, unless ' + co + ' agrees in writing.'],
      ['Tell us immediately', 'Accident, breakdown, warning light or police stop? Tell ' + co + ' immediately.'],
      ['Return with the same fuel level', 'Missing fuel is charged at the **current fuel price**. Extra fuel cannot be paid back in cash.'],
      ['Toll card', 'If a Touch ’n Go card is provided, any balance left when you return it cannot be cashed out. A lost card costs **RM ' + f.toll + '**.'],
      ['Fines and tolls', 'Traffic fines, summonses, tolls and parking during your rental are yours to pay.']
    ].map(function (r, k) { return { title: r[0], text: r[1], svg: sv[k] || '' }; });
  }
  function termList() {
    var t = D.company.terms;
    if (Array.isArray(t) && t.length) return t.map(function (x) { return Array.isArray(x) ? x : typeof x === 'object' ? [x.title || '', x.text || ''] : ['', String(x)]; });
    if (typeof t === 'string' && t.trim()) return t.split(/\n+/).map(function (x) { return ['', x.trim()]; }).filter(function (x) { return x[1]; });
    var co = D.company.short || D.company.name, f = fines();
    return [
      ['Your details', 'Everything you give us, including personal details, documents, licence and contacts, is true, valid and complete.'],
      ['Licence', 'You hold a driving licence recognised in Malaysia and may legally drive this car.'],
      ['Who drives', 'Only you may drive the car, unless ' + co + ' agrees in writing.'],
      ['Unapproved drivers', 'You are fully liable for any loss, damage, fine or claim caused by a driver ' + co + ' did not approve, including when insurance refuses to pay.'],
      ['Return time', 'Return the car by the agreed date and time. A late return costs RM ' + f.late + ' for every started hour. To extend, ask at least ' + D.company.extendHours + ' hours before your return time; an extension counts only once ' + co + ' approves it.'],
      ['Deposit is not payment', 'The deposit cannot be used to pay rent, extensions, fines or damage, unless ' + co + ' agrees in writing.'],
      ['Deductions and refund', co + ' may deduct from the deposit any unpaid rent, extension, damage, excess, fine, toll, cleaning fee, missing item, recovery cost or other amount you owe. The rest of the deposit is refunded within ' + D.company.refundHours + ' hours of the car’s return.'],
      ['Use', 'Drive carefully and lawfully, for private use within Malaysia only, unless ' + co + ' agrees in writing.'],
      ['Not allowed', 'No illegal activity, racing, drifting, towing, off-road driving, e-hailing, delivery, courier work, sub-renting or other commercial use without approval.'],
      ['Smoking', 'Smoking inside the car is strictly prohibited and costs an RM ' + f.smoking + ' fine. Pets, illegal substances and strong odours are also not allowed.'],
      ['Fuel and cleanliness', 'Return the car clean and with the same fuel level. Missing fuel is charged at the current fuel price. Extra fuel is not paid back.'],
      ['Fines and tolls', 'You pay all traffic fines, summonses, tolls, parking charges and penalties from your rental period.'],
      ['Photo check', 'Complete ' + co + '’s digital inspection within 15 minutes of handover, with clear, unedited photos of every required area.'],
      ['Unrecorded damage', 'Damage not shown in your handover photos is treated as damage that happened during your rental.'],
      ['Accidents and problems', 'Tell ' + co + ' immediately about any accident, damage, theft, breakdown, warning light, tyre problem, police stop or third-party claim, and cooperate fully.'],
      ['Evidence and law', 'Malaysian law governs this agreement. Signatures, inspection photos, timestamps, booking and payment records, WhatsApp messages and system logs may be used as evidence.'],
      ['Dashcam', 'Do not touch, move, cover or unplug the dashcam. Doing so costs an RM ' + f.dashcam + ' fine.'],
      ['Toll card', 'If a Touch ’n Go card is provided, any balance left when you return it cannot be cashed out. A lost card costs RM ' + f.toll + '.'],
      ['Damage and insurance', 'The rent does not automatically cover any damage and does not include insurance.'],
      ['Car key', 'Losing the car key costs RM ' + f.key + '.'],
      ['Early return', 'Returning the car early does not give a refund for the unused time, unless ' + co + ' agrees in writing.'],
      ['Cancellation', 'Cancel 72 hours or more before pick-up for a full refund of the rent. Inside 72 hours, one day’s rent is kept. No-shows are not refunded.']
    ];
  }
  var ruleText = function (t) { return esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'); };

  /* ---------- photos: shrink on the phone, then send ---------- */
  function shrink(file, max) {
    return new Promise(function (res, rej) {
      if (file.type === 'application/pdf') { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(file); return; }
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var w = im.naturalWidth, h = im.naturalHeight, k = Math.min(1, (max || 1800) / Math.max(w, h)), cv = document.createElement('canvas');
        cv.width = Math.round(w * k); cv.height = Math.round(h * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
        res(cv.toDataURL('image/jpeg', 0.82));
      };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('That file is not a photo we can read. Try another one.')); };
      im.src = url;
    });
  }
  /* opens the camera or gallery; cb(err, {ref, preview}) */
  function pickPhoto(what, cb, opts) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = (opts && opts.pdf) ? 'image/*,application/pdf' : 'image/*';
    if (opts && opts.camera) inp.setAttribute('capture', 'environment');
    inp.style.display = 'none'; document.body.appendChild(inp);
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
      cb(null, { busy: true });
      shrink(f).then(function (data) { return api({ op: 'file', what: what, data: data }).then(function (r) { cb(null, { ref: r.ref, preview: /^data:image/.test(data) ? data : '', name: f.name }); }); })
        .catch(function (e) { cb(e); });
    };
    inp.click();
  }
  function shot(o) { /* {id, title, hint, val:{ref,preview,busy}, need, optional, note} */
    var v = o.val || {}, cls = v.ref ? 'done' : o.need ? 'need' : '';
    var sub = v.busy ? '<small>Uploading…</small>' : v.ref ? '<small class="ok">' + TICK + ' Added</small>' : o.onFile ? '<small class="ok">' + TICK + ' Already on file. Add a new one only if it changed.</small>' : o.optional ? '<small class="opt">' + esc(o.optional) + '</small>' : o.hint ? '<small>' + esc(o.hint) + '</small>' : '';
    return '<div class="bk-shot ' + cls + '"><div class="th">' + (v.busy ? '<div class="bk-spin"></div>' : v.preview ? '<img src="' + esc(v.preview) + '" alt="">' : v.ref ? TICK : CAM) + '</div>' +
      '<div class="tx"><b>' + esc(o.title) + '</b>' + sub + (o.note != null && v.ref ? '<input type="text" data-note="' + esc(o.id) + '" placeholder="Note (optional), e.g. scratch on bumper" value="' + esc(o.note) + '" maxlength="300">' : '') +
      (o.remove && v.ref ? '<button type="button" class="bk-x" data-rm="' + esc(o.id) + '">Remove</button>' : '') + '</div>' +
      '<button type="button" class="bk-pick" data-shot="' + esc(o.id) + '"' + (v.busy ? ' disabled' : '') + '>' + (v.ref ? 'Change' : 'Add photo') + '</button></div>';
  }

  /* =================== booking form =================== */
  var STEPS = 4;
  function bars(step) { return '<div class="bf-bars" aria-hidden="true">' + [1, 2, 3, 4].map(function (n) { return '<i class="' + (n < step ? 'done' : n === step ? 'cur' : '') + '"></i>'; }).join('') + '</div>'; }
  function hdBack(to) { return '<header class="bf-hdb"><button type="button" class="bf-back" data-go="' + to + '" aria-label="Back">' + BACK + '</button><div style="flex:1;min-width:0">' + brand(18) + '</div><div class="bf-id">' + esc(D.booking.code) + '</div></header>'; }
  function intro(step, label, next, title, lead) {
    return '<div class="bf-intro"><div style="display:flex;align-items:baseline;justify-content:space-between"><div class="bf-step">Step ' + step + ' of ' + STEPS + (label ? ' · ' + label : '') + '</div>' + (next ? '<div class="bf-id">Then: ' + next + '</div>' : '') + '</div>' +
      bars(step) + '<h1 class="bf-h1" style="margin-top:4px">' + title + '</h1>' + (lead ? '<p class="bf-lead">' + lead + '</p>' : '') + '</div>';
  }
  function moneyRows() {
    var mo = D.booking.money, rows = [['Rent (' + (mo.days ? plural(mo.days, 'day') : 'by the hour') + ')', mo.rent]];
    if (mo.cover) rows.push(['Damage coverage' + (mo.coverName ? ' (' + mo.coverName + ')' : ''), mo.cover]);
    if (mo.delivery) rows.push(['Delivery', mo.delivery]); if (mo['return']) rows.push(['Return', mo['return']]); if (mo.others) rows.push(['Other charges', mo.others]);
    return rows;
  }
  /* the booking changed after the customer signed: show what changed, then the usual steps sign it again */
  function resignNote() {
    var r = D.booking.resign; if (!r) return '';
    var b = D.booking, c = D.car, w = r.was || {}, rows = [];
    if (r.changed.indexOf('dates') >= 0) rows.push(['Dates', dShort(w.start) + ' ' + tm(w.start) + ' to ' + dShort(w.end) + ' ' + tm(w.end), dShort(b.start) + ' ' + tm(b.start) + ' to ' + dShort(b.end) + ' ' + tm(b.end)]);
    if (r.changed.indexOf('car') >= 0) rows.push(['Car', [w.carName, w.plate].filter(Boolean).join(' · ') || 'Another car', [c.name, c.plate].filter(Boolean).join(' · ')]);
    if (r.changed.indexOf('price') >= 0 && w.payable != null) rows.push(['Total', rm(w.payable), rm(b.money.payable)]);
    return '<div class="bk-resign" role="status"><b>Your booking was changed after you signed</b><p>Please check the new details below and sign again. Your earlier signature is kept on file.</p>' +
      rows.map(function (x) { return '<div class="r"><span>' + esc(x[0]) + '</span><s>' + esc(x[1]) + '</s><b>' + esc(x[2]) + '</b></div>'; }).join('') + '</div>';
  }
  function formScreen() {
    var b = D.booking, c = D.car, sc = S.screen, mo = b.money;
    if (b.cancelled) return '<div class="bk-center"><h1>This booking was cancelled</h1><p>Booking ' + esc(b.code) + ' is no longer active. Please contact ' + esc(D.company.name) + ' if this is a mistake.</p>' + waBtn('WhatsApp ' + (D.company.short || D.company.name), 'Hi, about booking ' + b.code) + '</div>';
    if (b.submitted && sc < 6) sc = S.screen = 6;
    if (sc === 0) {
      return '<div class="bf-scroll"><header class="bf-hd"><div>' + brand() + '<small>Booking ' + esc(b.code) + '</small></div></header>' +
        '<div class="bf-pic">' + (c.image ? '<img class="bg" src="' + esc(c.imageSm || c.image) + '" alt="" aria-hidden="true">' + img(c.imageSm, c.image, c.name) : CAR) + '</div>' + resignNote() +
        '<div style="display:flex;flex-direction:column;gap:6px;padding:20px 20px 0"><div class="bf-step">Step 1 of ' + STEPS + ' · Check your booking</div><div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><h1 class="bf-h1">' + esc(c.name || 'Your car') + '</h1>' + (c.plate ? '<span class="bf-plate">' + esc(c.plate) + '</span>' : '') + '</div>' +
        '<div class="bf-chips">' + [c.color, c.seats ? c.seats + ' seats' : '', c.gear === 'Auto' ? 'Automatic' : c.gear === 'Manual' ? 'Manual' : '', c.year].filter(Boolean).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div></div>' +
        '<div class="bf-dates"><div class="bf-date"><span>Pick-up</span><b>' + dShort(b.start) + '</b><small>' + tm(b.start) + (b.pickup ? ' · ' + esc(b.pickup) : '') + '</small></div><div class="bf-date"><span>Return</span><b>' + dShort(b.end) + '</b><small>' + tm(b.end) + (b.dropoff ? ' · ' + esc(b.dropoff) : '') + '</small></div></div>' +
        '<section class="bf-sum">' + moneyRows().map(function (r) { return '<div class="r"><span>' + esc(r[0]) + '</span><b>' + rm(r[1]) + '</b></div>'; }).join('') + (mo.discount ? '<div class="r"><span>Discount</span><b>- ' + rm(mo.discount) + '</b></div>' : '') +
        '<div class="r"><span>Deposit<em>refundable</em></span><b>' + rm(mo.deposit) + '</b></div><hr><div class="tot"><span>Total payable</span><b>' + rm(mo.payable) + '</b></div>' +
        (mo.paid ? '<div class="bk-pay ' + (mo.due ? 'due' : 'paid') + '"><span>Paid ' + rm(mo.paid) + '</span><span>' + (mo.due ? 'Still due ' + rm(mo.due) : 'Paid in full') + '</span></div>' : '') + '</section><div style="height:16px"></div></div>' +
        '<div class="bf-act"><button type="button" class="bf-p" data-go="1">Yes, this is correct</button>' + waBtn('Something’s wrong? WhatsApp us', 'Hi, about booking ' + b.code + ': ') + '</div>';
    }
    if (sc === 1 || sc === 2) {
      var page = sc - 1, rules = ruleList().slice(page * 6, page * 6 + 6);
      return '<div class="bf-scroll"><header class="bf-hd" style="padding-bottom:6px">' + brand(18) + '<div class="bf-id" style="font-weight:700;color:#4B5154">Step 2 of ' + STEPS + '</div></header>' +
        '<div style="display:flex;align-items:baseline;justify-content:space-between;padding:4px 20px 0"><h1 class="bf-h1" style="font-weight:900;line-height:1.2">Some must know rules</h1><div style="font-size:13px;font-weight:700;color:#4B5154;white-space:nowrap;padding-left:8px">' + (page + 1) + ' of 2</div></div>' +
        '<div class="bf-rules">' + rules.map(function (r) { return '<article class="bf-rule">' + (r.svg ? '<div class="pic">' + r.svg + '</div>' : '') + '<h2>' + esc(r.title) + '</h2><p>' + ruleText(r.text) + '</p></article>'; }).join('') + '</div></div>' +
        '<div class="bf-act nb"><div class="bf-dots" aria-hidden="true"><i class="' + (page === 0 ? 'on' : '') + '"></i><i class="' + (page === 1 ? 'on' : '') + '"></i></div><div style="display:flex;gap:10px"><button type="button" class="bf-s" style="width:auto;height:54px;padding:0 20px;font-weight:800;font-size:15px" data-go="' + (sc - 1) + '">Back</button><button type="button" class="bf-p" style="flex:1" data-go="' + (sc + 1) + '">' + (page === 1 ? 'I understand, continue' : 'Got it, next') + '</button></div></div>';
    }
    if (sc === 3) {
      var cu = D.customer, em = cu.emergency || {}, foreign = cu.nationality && !/malaysia/i.test(cu.nationality);
      var fl = function (k, label, val, extra, req) { return '<div class="bf-f"><label for="f_' + k + '">' + label + (req ? ' <em class="bk-req">*</em>' : '') + '</label>' + (extra === 'area' ? '<textarea id="f_' + k + '" data-k="' + k + '" autocomplete="street-address">' + esc(val) + '</textarea>' : '<input id="f_' + k + '" data-k="' + k + '" value="' + esc(val) + '"' + (extra || '') + '>') + '</div>'; };
      return '<div class="bf-scroll">' + hdBack(2) + intro(3, 'Your details', 'documents', 'Your details', 'Type them exactly as on your IC or passport.') +
        '<div class="bf-form">' + errBox() + fl('name', 'Full name', cu.name, ' autocomplete="name"', 1) + fl('phone', 'Phone number', cu.phone, ' type="tel" inputmode="tel" autocomplete="tel"', 1) + fl('email', 'Email <em>(optional, for your copy)</em>', cu.email, ' type="email" autocomplete="email"') + fl('address', 'Home address', cu.address, 'area', 1) +
        '<div class="bf-two"><div class="bf-f"><label for="f_nationality">Nationality</label><input id="f_nationality" data-k="nationality" list="natlist" value="' + esc(cu.nationality || 'Malaysian') + '"><datalist id="natlist"><option>Malaysian</option><option>Singaporean</option><option>Indonesian</option><option>Bangladeshi</option><option>Indian</option><option>Chinese</option><option>British</option></datalist></div>' +
        fl('idno', foreign ? 'Passport no.' : 'IC / Passport no.', foreign ? (cu.passport || cu.ic) : (cu.ic || cu.passport), '', 1) + '</div>' +
        '<div class="bf-two">' + fl('licenceNo', 'Driving licence no.', cu.licenceNo, '', 1) + fl('licenceExp', 'Licence expiry', cu.licenceExp, ' type="date"') + '</div>' +
        '<div class="bf-sub">Emergency contact</div><p class="bf-lead" style="margin:0">Someone we can call if we can’t reach you.</p><div class="bf-two">' + fl('emName', 'Name', em.name, '', 1) + fl('emPhone', 'Phone', em.phone, ' type="tel" inputmode="tel"', 1) + '</div>' +
        '<div class="bf-f"><label for="f_emRel">Relationship</label><select id="f_emRel" data-k="emRel">' + ['Family', 'Spouse', 'Parent', 'Sibling', 'Friend', 'Colleague', 'Other'].map(function (o) { return '<option' + (o === em.relation ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></div></div></div>' +
        '<div class="bf-act"><button type="button" class="bf-p" data-a="details">Continue to documents</button></div>';
    }
    if (sc === 4) {
      var dd = D.docs, ic = S.idType === 'ic', need = docsMissing();
      return '<div class="bf-scroll">' + hdBack(3) + intro(3, 'Documents', 'agree and sign', 'Photos of your documents', 'Take a photo with your phone or pick one from your gallery. Any size is fine, we shrink it for you.') +
        '<div class="bf-form">' + errBox() + '<div class="bf-segs"><button type="button" class="' + (ic ? 'on' : '') + '" data-id="ic">MyKad (IC)</button><button type="button" class="' + (!ic ? 'on' : '') + '" data-id="pp">Passport</button></div>' +
        (ic ? shot({ id: 'icFront', title: 'IC front', val: S.docs.icFront, need: !dd.icFront, onFile: dd.icFront }) + shot({ id: 'icBack', title: 'IC back', val: S.docs.icBack, need: !dd.icBack, onFile: dd.icBack })
          : shot({ id: 'icFront', title: 'Passport photo page', val: S.docs.icFront, need: !dd.icFront, onFile: dd.icFront })) +
        shot({ id: 'licence', title: 'Driving licence', val: S.docs.licence, need: !dd.licence, onFile: dd.licence, hint: 'Front of the card, no glare' }) +
        '<div class="bf-lock"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4B5154" stroke-width="2" style="flex:none;margin-top:1px"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span>Your documents are only seen by ' + esc(D.company.name) + ' staff and are used for this rental agreement.</span></div></div></div>' +
        '<div class="bf-act"><button type="button" class="bf-p" data-go="5"' + (need ? ' disabled' : '') + '>Continue to agree and sign</button>' + (need ? '<div style="text-align:center;font-size:12px;font-weight:600;color:#4B5154">Add ' + esc(need) + ' to continue</div>' : '') + '</div>';
    }
    if (sc === 5) {
      var terms = termList(), shown = S.termsOpen ? terms : terms.slice(0, 5);
      return '<div class="bf-scroll">' + hdBack(4) + intro(4, '', '', 'Agree and sign', esc(c.name) + ' · ' + dShort(b.start) + ' to ' + dShort(b.end) + '. You already checked the price on the first page.') +
        '<div class="bf-terms"><div class="hd"><span>Rental terms</span><small>' + terms.length + ' terms</small></div><ol>' + shown.map(function (t) { return '<li>' + (t[0] ? '<b>' + esc(t[0]) + '.</b> ' : '') + esc(t[1]) + '</li>'; }).join('') + '</ol>' +
        (terms.length > 5 ? '<button type="button" class="bf-more" data-a="terms">' + (S.termsOpen ? 'Show fewer' : 'Show all ' + terms.length + ' terms') + '</button>' : '') +
        '<div class="bf-agree' + (S.agreed ? ' on' : '') + '" data-a="agree" role="checkbox" aria-checked="' + S.agreed + '" tabindex="0"><span class="bx">' + (S.agreed ? TICK : '') + '</span><span>I have read and agree to all ' + terms.length + ' rental terms, including the must know rules.</span></div></div>' +
        '<div class="bf-sig"><div class="tp"><b>Your signature</b><div class="bf-segs sm" style="width:130px"><button type="button" class="' + (S.sigMode === 'draw' ? 'on' : '') + '" data-sm="draw">Draw</button><button type="button" class="' + (S.sigMode === 'type' ? 'on' : '') + '" data-sm="type">Type</button></div></div>' +
        (S.sigMode === 'draw' ? '<div class="bf-pad"><canvas id="sigpad" aria-label="Sign here with your finger"></canvas><div class="ln"></div><div class="ft"><span>Sign with your finger</span><u data-a="clear">Clear</u></div></div>'
          : '<div class="bf-pad"><input class="bk-typed" id="typed" placeholder="Type your full name" value="' + esc(S.typed || D.customer.name) + '" autocomplete="name"></div>') +
        '</div><div style="padding:12px 20px 0">' + errBox() + '</div><div style="height:16px"></div></div>' +
        '<div class="bf-act"><button type="button" class="bf-p" data-a="sign"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Sending…' : 'Sign and submit') + '</button><div style="text-align:center;font-size:12px;font-weight:600;color:#4B5154">You’ll get the signed agreement as a PDF.</div></div>';
    }
    /* done */
    var pdf = location.pathname.replace(/\/+$/, '') + '/download' + location.search;
    return '<div class="bf-scroll"><header class="bf-hd" style="justify-content:center">' + brand() + '</header><div class="bf-done"><div class="bf-tick"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div><h1 class="bf-h1">You’re all set' + (first(D.customer.name) ? ', ' + esc(first(D.customer.name)) : '') + '</h1><p class="bf-lead">Your rental agreement for booking ' + esc(b.code) + ' is signed' + (b.submittedAt ? ' (' + dt(b.submittedAt) + ')' : '') + '. A copy is ready below.</p></div>' +
      '<div class="bf-next"><h3>What happens next</h3><div class="it"><span class="n">1</span><div><b>Pick-up, ' + dShort(b.start) + ' at ' + tm(b.start) + '</b>Bring your IC or passport and driving licence.</div></div><div class="it"><span class="n">2</span><div><b>Photo check within 15 minutes</b>We’ll send you the inspection link at handover.</div></div><div class="it"><span class="n">3</span><div><b>Return ' + dShort(b.end) + ' at ' + tm(b.end) + '</b>Same fuel level. Your deposit is refunded within ' + D.company.refundHours + ' hours after the car is checked.</div></div></div><div style="height:16px"></div></div>' +
      '<div class="bf-act nb"><a class="bf-p" style="text-decoration:none" href="' + esc(pdf) + '"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>Download agreement (PDF)</a>' + waBtn('WhatsApp ' + (D.company.short || D.company.name), 'Hi, about booking ' + b.code + ': ') + '</div>';
  }
  function docsMissing() {
    var dd = D.docs, has = function (k) { return (S.docs[k] && S.docs[k].ref) || dd[k]; };
    if (!has('icFront')) return S.idType === 'ic' ? 'the IC front' : 'the passport photo page';
    if (S.idType === 'ic' && !has('icBack')) return 'the IC back';
    if (!has('licence')) return 'the driving licence';
    return '';
  }
  function readDetails() {
    var v = {}; Array.prototype.forEach.call(app.querySelectorAll('[data-k]'), function (el) { v[el.dataset.k] = el.value.trim(); });
    S.details = v; var cu = D.customer, foreign = v.nationality && !/malaysia/i.test(v.nationality);
    cu.name = v.name; cu.phone = v.phone; cu.email = v.email; cu.address = v.address; cu.nationality = v.nationality; cu.licenceNo = v.licenceNo; cu.licenceExp = v.licenceExp;
    if (foreign) { cu.passport = v.idno; } else { cu.ic = v.idno; }
    cu.emergency = { name: v.emName, phone: v.emPhone, relation: v.emRel };
    if (foreign) S.idType = 'pp';
    var miss = ['name', 'phone', 'address', 'idno', 'licenceNo', 'emName', 'emPhone'].filter(function (k) { return !v[k]; });
    Array.prototype.forEach.call(app.querySelectorAll('[data-k]'), function (el) { el.classList.toggle('bad', miss.indexOf(el.dataset.k) >= 0); });
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return 'That email address does not look right.';
    return miss.length ? 'Please fill in the boxes marked in red.' : '';
  }
  function bindPad() {
    var cv = document.getElementById('sigpad'); if (!cv) return;
    var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; cv.width = r.width * dpr; cv.height = r.height * dpr;
    var cx = cv.getContext('2d'); cx.scale(dpr, dpr); cx.lineWidth = 2.4; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.strokeStyle = '#1a2a6c';
    if (S.sig) { var im = new Image(); im.onload = function () { cx.drawImage(im, 0, 0, r.width, r.height); }; im.src = S.sig; }
    var down = false, last = null, pt = function (e) { var q = cv.getBoundingClientRect(); return [e.clientX - q.left, e.clientY - q.top]; };
    cv.addEventListener('pointerdown', function (e) { down = true; last = pt(e); cv.setPointerCapture(e.pointerId); cx.beginPath(); cx.arc(last[0], last[1], 1, 0, 7); cx.fill(); });
    cv.addEventListener('pointermove', function (e) { if (!down) return; var p = pt(e); cx.beginPath(); cx.moveTo(last[0], last[1]); cx.lineTo(p[0], p[1]); cx.stroke(); last = p; });
    var up = function () { if (!down) return; down = false; S.sig = cv.toDataURL('image/png'); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  function submitForm() {
    if (!S.agreed) { S.err = 'Tick “I have read and agree” first.'; return draw(); }
    if (S.sigMode === 'draw' && !S.sig) { S.err = 'Sign in the box first, with your finger.'; return draw(); }
    if (S.sigMode === 'type' && !(S.typed || '').trim()) { S.err = 'Type your full name to sign.'; return draw(); }
    var cu = D.customer, docs = {};
    Object.keys(S.docs).forEach(function (k) { if (S.docs[k] && S.docs[k].ref) docs[k] = S.docs[k].ref; });
    S.busy = true; S.err = ''; draw();
    api({ op: 'submit', agree: true, signature: S.sigMode === 'draw' ? S.sig : null, typed: S.sigMode === 'type' ? S.typed : '', docs: docs,
      details: { name: cu.name, phone: cu.phone, email: cu.email, address: cu.address, nationality: cu.nationality, ic: S.idType === 'ic' ? cu.ic : '', passport: S.idType === 'pp' ? (cu.passport || cu.ic) : '', licenceNo: cu.licenceNo, licenceExp: cu.licenceExp, emergency: cu.emergency } })
      .then(function () { S.busy = false; D.booking.submitted = true; D.booking.resign = null; D.booking.submittedAt = new Date().toISOString(); S.screen = 6; draw(true); })
      .catch(function (e) { S.busy = false; S.err = e.message; draw(); });
  }

  /* =================== customer inspection =================== */
  var CUST_SHOTS = [['front', 'Front of the car'], ['back', 'Back of the car'], ['left', 'Left side'], ['right', 'Right side'], ['dash', 'Dashboard (fuel and mileage)'], ['inside', 'Inside, seats']];
  function customerScreen() {
    var b = D.booking, c = D.car;
    if (b.customerDone || S.sent) return doneScreen('Thank you' + (first(D.customer.name) ? ', ' + first(D.customer.name) : ''), 'Your photos of ' + (c.plate || 'the car') + ' are saved with booking ' + b.code + '. Keep them safe: they show the car as you received it.');
    if (!S.shots.length) S.shots = CUST_SHOTS.map(function (s) { return { id: s[0], title: s[1], val: null, note: '' }; });
    var n = S.shots.filter(function (s) { return s.val && s.val.ref; }).length;
    return '<div class="bf-scroll"><header class="bf-hd"><div>' + brand() + '<small>Booking ' + esc(b.code) + '</small></div></header>' +
      '<div class="bf-intro"><div class="bf-step">Car photo check</div><h1 class="bf-h1">Photos of ' + esc(c.name || 'your car') + (c.plate ? ' <span class="bf-plate" style="font-size:12px;vertical-align:middle">' + esc(c.plate) + '</span>' : '') + '</h1>' +
      '<p class="bf-lead">Please take clear photos of the car within 15 minutes of getting it. Show every scratch or dent you see and add a note. Damage not in these photos is treated as damage during your rental.</p></div>' +
      '<div class="bf-form">' + errBox() + S.shots.map(function (s) { return shot({ id: s.id, title: s.title, val: s.val, need: n < 4 && !(s.val && s.val.ref), note: s.note, remove: /^x/.test(s.id) }); }).join('') +
      '<button type="button" class="bf-s" data-a="more">+ Add another photo</button></div><div style="height:12px"></div></div>' +
      '<div class="bf-act"><button type="button" class="bf-p" data-a="sendphotos"' + (n < 4 || S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Sending…' : 'Send ' + plural(n, 'photo')) + '</button>' + (n < 4 ? '<div style="text-align:center;font-size:12px;font-weight:600;color:#4B5154">Add at least 4 photos to send</div>' : '') + '</div>';
  }
  /* =================== agent inspection =================== */
  function agentScreen() {
    var b = D.booking, c = D.car, ret = D.returning, sh = S.aShots;
    if (b.agentDone || S.sent) return doneScreen('Handover saved', 'The handover check for ' + b.code + ' (' + (c.plate || '') + ') is saved. The office can see it now.');
    var opt = ret ? 'Optional: returning customer' : '';
    return '<div class="bf-scroll"><header class="bf-hd"><div>' + brand() + '<small>Agent handover · ' + esc(b.code) + '</small></div></header>' +
      '<div class="bf-intro"><div class="bf-step">Handover check</div><h1 class="bf-h1">' + esc(c.name || 'Car') + (c.plate ? ' <span class="bf-plate" style="font-size:12px;vertical-align:middle">' + esc(c.plate) + '</span>' : '') + '</h1>' +
      '<p class="bf-lead">Customer: <b>' + esc(D.customer.name) + '</b>' + (D.customer.phone ? ' · ' + esc(D.customer.phone) : '') + '<br>Pick-up ' + dShort(b.start) + ', ' + tm(b.start) + (b.pickup ? ' · ' + esc(b.pickup) : '') + '</p>' +
      (ret ? '<div class="bk-note bk-ok"><b>Returning customer.</b> IC and licence photos are optional this time. The odometer and handover photos are still needed.</div>' : '') + '</div>' +
      '<div class="bf-form">' + errBox() +
      '<div class="bf-f"><label for="km">Odometer reading (km) <em class="bk-req">*</em></label><input id="km" inputmode="numeric" pattern="[0-9]*" value="' + esc(S.km) + '" placeholder="e.g. 24350"></div>' +
      shot({ id: 'odometer', title: 'Odometer photo', val: sh.odometer, need: true, hint: 'The dashboard with the km clearly visible' }) +
      shot({ id: 'handover', title: 'Handover photo', val: sh.handover, need: true, hint: 'The customer with the car and key' }) +
      shot({ id: 'id', title: 'Customer IC or passport', val: sh.id, need: !ret, optional: opt }) +
      shot({ id: 'licence', title: 'Customer driving licence', val: sh.licence, need: !ret, optional: opt }) +
      '<div class="bf-f"><label for="anote">Note <em>(optional)</em></label><textarea id="anote" placeholder="Fuel level, existing damage, anything the office should know">' + esc(S.note) + '</textarea></div>' +
      '<div class="bk-note">' + (S.gps ? TICK + ' Location added to the check.' : 'Your location is added to the check when your phone allows it.') + '</div></div><div style="height:12px"></div></div>' +
      '<div class="bf-act"><button type="button" class="bf-p" data-a="sendagent"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Saving…' : 'Save handover check') + '</button></div>';
  }
  function doneScreen(title, text) {
    return '<div class="bf-scroll"><header class="bf-hd" style="justify-content:center">' + brand() + '</header><div class="bf-done"><div class="bf-tick"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div><h1 class="bf-h1">' + esc(title) + '</h1><p class="bf-lead">' + esc(text) + '</p></div></div>' +
      '<div class="bf-act nb">' + waBtn('WhatsApp ' + (D.company.short || D.company.name), 'Hi, about booking ' + D.booking.code + ': ') + '</div>';
  }

  /* =================== the agreement PDF =================== */
  function loadImg(url) {
    if (!url) return Promise.resolve(null);
    return (/^data:/.test(url) ? Promise.resolve(url) : fetch(url).then(function (r) { if (!r.ok) throw new Error('photo'); return r.blob(); }).then(function (b) { return URL.createObjectURL(b); })).then(function (u) {
      return new Promise(function (res) { var im = new Image(); im.onload = function () { var k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k); var x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u); res({ data: cv.toDataURL('image/jpeg', 0.85), w: cv.width, h: cv.height }); }; im.onerror = function () { res(null); }; im.src = u; });
    }).catch(function () { return null; });
  }
  function makePdf() {
    var P = D.pdf, b = D.booking, c = D.car, cu = D.customer, co = D.company, mo = b.money;
    var photos = [co.logoSm || co.logo, P.companySignature, P.signature].concat(P.customerPhotos || []).concat(P.agent ? [P.agent.handover, P.agent.id, P.agent.licence, P.agent.odometer] : []);
    return Promise.all(photos.map(function (u, k) { return k === 0 ? loadImg(u).then(function (r) { return r || (co.logo !== u ? loadImg(co.logo) : null); }) : loadImg(u); })).then(function (im) {
      var logo = im[0], csig = im[1], sig = im[2], cph = im.slice(3, 3 + (P.customerPhotos || []).length), ag = P.agent ? im.slice(3 + (P.customerPhotos || []).length) : [];
      var J = window.jspdf.jsPDF, pdf = new J({ unit: 'mm', format: 'a4' }), W = 210, H = 297, M = 14, y = 0;
      var hex = function (h) { h = String(h || '#0F4C81').replace('#', ''); var n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }, pri = hex(co.primary), dark = hex(co.dark);
      var font = function (s, st, col) { pdf.setFont('helvetica', st || 'normal'); pdf.setFontSize(s); var k = col || [30, 30, 35]; pdf.setTextColor(k[0], k[1], k[2]); };
      var ensure = function (h) { if (y + h > H - 18) { pdf.addPage(); y = 18; } };
      var wrap = function (t, x, yy, w, lh) { var lines = pdf.splitTextToSize(String(t || ''), w); pdf.text(lines, x, yy); return yy + lines.length * (lh || 4.4); };
      var band = function (t) { ensure(14); pdf.setFillColor(dark[0], dark[1], dark[2]); pdf.rect(M, y, W - 2 * M, 6.5, 'F'); font(9, 'bold', [255, 255, 255]); pdf.text(t, M + 2, y + 4.6); y += 9; };
      var pairs = function (rows) { rows.forEach(function (r) { ensure(6); font(8.5, 'normal', [110, 110, 120]); pdf.text(r[0], M + 2, y + 3.5); font(9, 'bold'); var y2 = wrap(r[1] == null || r[1] === '' ? '-' : r[1], M + 52, y + 3.5, W - 2 * M - 54, 4.2); y = Math.max(y + 5.4, y2 - 2); }); y += 3; };
      var signedAt = b.submittedAt, idno = cu.passport && !/malaysia/i.test(cu.nationality || '') ? cu.passport : (cu.ic || cu.passport);
      /* header */
      y = 14; if (logo) { var lh = 16, lw = Math.min(40, lh * logo.w / logo.h); pdf.addImage(logo.data, 'JPEG', M, y, lw, lh); }
      font(13, 'bold', dark); pdf.text(co.legal || co.name, logo ? M + 44 : M, y + 5); font(8.5, 'normal', [90, 90, 100]);
      var hy = wrap([co.regNo ? 'Reg. no. ' + co.regNo : '', co.address, [co.phone, co.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n'), logo ? M + 44 : M, y + 10, 90, 3.8);
      font(15, 'bold', pri); pdf.text('RENTAL AGREEMENT', W - M, y + 5, { align: 'right' }); font(9, 'normal', [70, 70, 80]); pdf.text('Booking ID: ' + b.code, W - M, y + 11, { align: 'right' }); pdf.text('Signed ' + dt(signedAt), W - M, y + 16, { align: 'right' });
      y = Math.max(hy, y + 20) + 2; pdf.setDrawColor(pri[0], pri[1], pri[2]); pdf.setLineWidth(0.6); pdf.line(M, y, W - M, y); y += 6;
      font(9.5); y = wrap('This car rental agreement is made between ' + (co.legal || co.name) + (co.regNo ? ' (registration no. ' + co.regNo + ')' : '') + ', trading as ' + co.name + ' ("the Company"), and ' + cu.name + ', IC / passport no. ' + (idno || '-') + (cu.address ? ', of ' + cu.address.replace(/\s*\n\s*/g, ', ') : '') + ' ("the Renter").', M, y, W - 2 * M, 4.6) + 4;
      band('RENTER INFORMATION');
      pairs([['Full name', cu.name], ['Address', (cu.address || '').replace(/\s*\n\s*/g, ', ')], ['Phone', cu.phone], ['Email', cu.email], ['Nationality', cu.nationality], ['IC / passport no.', idno], ['Licence no.', cu.licenceNo], ['Licence expiry', cu.licenceExp ? dFull(cu.licenceExp + 'T12:00:00+08:00') : ''], ['Emergency contact', [(cu.emergency || {}).name, (cu.emergency || {}).relation ? '(' + cu.emergency.relation + ')' : ''].filter(Boolean).join(' ')], ['Emergency phone', (cu.emergency || {}).phone]]);
      band('VEHICLE');
      pairs([['Make and model', c.name], ['Year', c.year], ['Plate', c.plate], ['Colour', c.color], ['Seats', c.seats]]);
      band('RENTAL PERIOD AND FEES');
      pairs([['Pick-up', dt(b.start) + (b.pickup ? ' · ' + b.pickup : '')], ['Return', dt(b.end) + (b.dropoff ? ' · ' + b.dropoff : '')], ['Rent per day', rm(mo.daily)], ['Rent per hour', rm(mo.hourly)]]);
      var rows = moneyRows(); if (mo.discount) rows.push(['Discount', -mo.discount]); rows.push(['Security deposit (refundable)', mo.deposit]);
      rows.forEach(function (r) { ensure(6); font(9); pdf.text(r[0], M + 2, y + 4); pdf.text((r[1] < 0 ? '- ' : '') + rm(Math.abs(r[1])), W - M - 2, y + 4, { align: 'right' }); pdf.setDrawColor(230, 230, 235); pdf.setLineWidth(0.2); pdf.line(M, y + 6, W - M, y + 6); y += 6.5; });
      ensure(8); font(10.5, 'bold', pri); pdf.text('Total payable', M + 2, y + 5); pdf.text(rm(mo.payable), W - M - 2, y + 5, { align: 'right' }); y += 10;
      /* inspection */
      pdf.addPage(); y = 18; band('VEHICLE INSPECTION AND HANDOVER REPORT');
      font(9, 'bold'); pdf.text('Customer inspection photos' + (P.customerAt ? ' (' + dt(P.customerAt) + ')' : ''), M, y + 2); y += 6;
      var cw = (W - 2 * M - 8) / 3;
      if (!cph.length) { font(9, 'normal', [120, 120, 130]); pdf.text('No photos yet.', M, y + 2); y += 8; }
      cph.forEach(function (p, n) { var col = n % 3; if (col === 0 && n) y += 48; if (col === 0) ensure(48); var x0 = M + col * (cw + 4); pdf.setFillColor(236, 237, 241); pdf.rect(x0, y, cw, 36, 'F'); if (p) { var k = Math.min(cw / p.w, 36 / p.h), w = p.w * k, h = p.h * k; pdf.addImage(p.data, 'JPEG', x0 + (cw - w) / 2, y + (36 - h) / 2, w, h); } font(7.5, 'normal', [90, 90, 100]); wrap('Photo ' + (n + 1) + ((P.customerNotes || [])[n] ? ': ' + P.customerNotes[n] : ''), x0, y + 40, cw, 3.2); });
      if (cph.length) y += 50;
      ensure(60); font(9, 'bold'); pdf.text('Agent handover' + (P.agent && P.agent.at ? ' (' + dt(P.agent.at) + ')' : ''), M, y + 2); y += 6;
      if (!P.agent) { font(9, 'normal', [120, 120, 130]); pdf.text('Not done yet.', M, y + 2); y += 8; }
      else {
        var aw = (W - 2 * M - 12) / 4;
        [['Handover', ag[0]], ['Customer ID', ag[1]], ['Driving licence', ag[2]], ['Odometer', ag[3]]].forEach(function (a, n) { var x0 = M + n * (aw + 4); pdf.setFillColor(236, 237, 241); pdf.rect(x0, y, aw, 30, 'F'); if (a[1]) { var k = Math.min(aw / a[1].w, 30 / a[1].h), w = a[1].w * k, h = a[1].h * k; pdf.addImage(a[1].data, 'JPEG', x0 + (aw - w) / 2, y + (30 - h) / 2, w, h); } font(8, 'bold'); pdf.text(a[0], x0, y + 34); });
        y += 40; font(9); pdf.text('Odometer: ' + (P.agent.km != null ? Number(P.agent.km).toLocaleString('en-MY') + ' km' : '-'), M, y); y += 5;
        if (P.agent.note) { y = wrap('Agent notes: ' + P.agent.note, M, y, W - 2 * M) + 2; }
      }
      /* terms and signatures */
      pdf.addPage(); y = 18; var terms = termList(); band('TERMS AND CONDITIONS (' + terms.length + ' terms)');
      var tw = (W - 2 * M - 8) / 2, cy = [y, y], ci = 0, maxY = H - 84;
      terms.forEach(function (t, n) { font(7.4, 'normal', [50, 50, 60]); var lines = pdf.splitTextToSize((n + 1) + '. ' + (t[0] ? t[0] + '. ' : '') + t[1], tw); if (cy[ci] + lines.length * 3.3 > maxY) { if (ci === 0) ci = 1; else { pdf.addPage(); cy = [18, 18]; ci = 0; } } pdf.text(lines, M + ci * (tw + 8), cy[ci]); cy[ci] += lines.length * 3.3 + 1.4; });
      y = Math.max(cy[0], cy[1], H - 80) + 4;
      var by = y; font(9, 'bold'); pdf.text('For ' + (co.legal || co.name), M, by); pdf.text('Renter: ' + cu.name, W / 2 + 4, by);
      if (csig) { var k1 = Math.min(60 / csig.w, 18 / csig.h); pdf.addImage(csig.data, 'JPEG', M, by + 3, csig.w * k1, csig.h * k1); }
      if (sig) { var k2 = Math.min(60 / sig.w, 18 / sig.h); pdf.addImage(sig.data, 'JPEG', W / 2 + 4, by + 3, sig.w * k2, sig.h * k2); }
      else { pdf.setFont('times', 'italic'); pdf.setFontSize(20); pdf.setTextColor(25, 35, 90); pdf.text(P.signatureTyped || cu.name, W / 2 + 4, by + 15); }
      font(8.5, 'normal', [80, 80, 90]); pdf.text(P.companySigner || co.legal || co.name, M, by + 25); pdf.text('Date: ' + dFull(signedAt), M, by + 29.5);
      pdf.text('Signed electronically on ' + dt(signedAt) + ' (Malaysia time)', W / 2 + 4, by + 25); pdf.text('IP address: ' + (P.signIp || 'not recorded'), W / 2 + 4, by + 29.5);
      font(8.5, 'italic', [80, 80, 90]); wrap('By signing, the Renter agrees to the terms of this agreement, and the Company agrees to rent the car described above to the Renter on these terms.', M, by + 38, W - 2 * M);
      var n = pdf.getNumberOfPages();
      for (var pg = 1; pg <= n; pg++) { pdf.setPage(pg); if (pg > 1) { font(8, 'bold', [90, 90, 100]); pdf.text('Booking ID: ' + b.code, W - M, 10, { align: 'right' }); } font(7.5, 'normal', [120, 120, 130]); pdf.text('Signed electronically by ' + cu.name + ' on ' + dt(signedAt) + ' · ' + b.code + ' · Page ' + pg + ' of ' + n, M, H - 10); }
      return pdf.output('blob');
    });
  }
  function pdfScreen() {
    var b = D.booking;
    if (b.resign) return '<div class="bk-center">' + brand() + '<h1>Please sign again</h1><p>Booking ' + esc(b.code) + ' was changed after you signed. Check the new details and sign again, then you can download the new agreement.</p><a class="bf-p" style="text-decoration:none" href="' + esc(location.pathname.replace(/\/download\/?$/, '') + location.search) + '">Open the booking form</a></div>';
    if (!b.submitted) return '<div class="bk-center">' + brand() + '<h1>Not signed yet</h1><p>The agreement for booking ' + esc(b.code) + ' can be downloaded once the booking form is signed.</p><a class="bf-p" style="text-decoration:none" href="' + esc(location.pathname.replace(/\/download\/?$/, '') + location.search) + '">Open the booking form</a></div>';
    if (S.pdfErr) return '<div class="bk-center">' + brand() + '<h1>Could not make the PDF</h1><div class="bk-err">' + esc(S.pdfErr) + '</div><button type="button" class="bf-p" data-a="pdfagain">Try again</button></div>';
    if (!S.pdfUrl) return '<div class="bk-center">' + brand() + '<div class="bk-spin"></div><p>Preparing your agreement…</p></div>';
    return '<div class="bk-center">' + brand() + '<div class="bf-tick" style="width:64px;height:64px;border-radius:50%;background:#1E8E46;display:grid;place-items:center"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div><h1>Rental agreement ' + esc(b.code) + '</h1><p>Signed ' + esc(dt(b.submittedAt)) + '.</p>' +
      '<a class="bf-p" style="text-decoration:none" href="' + S.pdfUrl + '" download="rental-agreement-' + esc(b.code) + '.pdf">Download PDF</a><a class="bf-s" style="text-decoration:none" href="' + S.pdfUrl + '" target="_blank" rel="noopener">Open it</a></div>';
  }
  function buildPdf() {
    S.pdfErr = ''; S.pdfUrl = ''; draw();
    var go = function () { makePdf().then(function (blob) { S.pdfUrl = URL.createObjectURL(blob); draw(); }).catch(function (e) { S.pdfErr = (e && e.message) || 'Please try again.'; draw(); }); };
    if (window.jspdf) return go();
    var sc = document.createElement('script'); sc.src = '/m/js/vendor/jspdf-2.5.1.umd.min.js'; sc.onload = go; sc.onerror = function () { S.pdfErr = 'No internet connection.'; draw(); }; document.head.appendChild(sc);
  }

  /* =================== drawing and taps =================== */
  function draw(top) {
    var h = KIND === 'form' ? formScreen() : KIND === 'customer' ? customerScreen() : KIND === 'agent' ? agentScreen() : pdfScreen();
    app.innerHTML = '<div class="bf">' + h + '<div class="bk-foot">' + esc(D.company.name) + ' · powered by Orbique FMS</div></div>';
    if (KIND === 'form' && S.screen === 5 && S.sigMode === 'draw') bindPad();
    var ty = document.getElementById('typed'); if (ty) ty.oninput = function () { S.typed = ty.value; };
    var km = document.getElementById('km'); if (km) km.oninput = function () { S.km = km.value.replace(/[^\d]/g, ''); };
    var an = document.getElementById('anote'); if (an) an.oninput = function () { S.note = an.value; };
    Array.prototype.forEach.call(app.querySelectorAll('[data-note]'), function (el) { el.oninput = function () { var s = S.shots.filter(function (x) { return x.id === el.dataset.note; })[0]; if (s) s.note = el.value; }; });
    if (top) window.scrollTo(0, 0);
    var e = app.querySelector('.bk-err'); if (e && !top) e.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  app.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-go],[data-a],[data-id],[data-sm],[data-shot],[data-rm]'); if (!t) return;
    if (t.dataset.go != null) { S.err = ''; if (S.screen === 3) readDetails(); S.screen = +t.dataset.go; return draw(true); }
    if (t.dataset.id) { S.idType = t.dataset.id; S.err = ''; return draw(); }
    if (t.dataset.sm) { S.sigMode = t.dataset.sm; S.err = ''; return draw(); }
    if (t.dataset.rm) { S.shots = S.shots.filter(function (s) { return s.id !== t.dataset.rm; }); return draw(); }
    if (t.dataset.shot) {
      var id = t.dataset.shot, set = function (v) {
        if (KIND === 'form') S.docs[id] = v; else if (KIND === 'agent') S.aShots[id] = v;
        else { var s = S.shots.filter(function (x) { return x.id === id; })[0]; if (s) s.val = v; }
      }, old = KIND === 'form' ? S.docs[id] : KIND === 'agent' ? S.aShots[id] : (S.shots.filter(function (x) { return x.id === id; })[0] || {}).val;
      return pickPhoto(KIND === 'form' ? id : KIND === 'agent' ? 'agent-' + id : 'car-' + id, function (err, v) { if (err) { set(old); S.err = err.message; } else { set(v); if (!v.busy) S.err = ''; } draw(); }, { pdf: KIND === 'form', camera: KIND !== 'form' });
    }
    var a = t.dataset.a;
    if (a === 'details') { var er = readDetails(); S.err = er; if (!er) S.screen = 4; return draw(!er); }
    if (a === 'terms') { S.termsOpen = !S.termsOpen; return draw(); }
    if (a === 'agree') { S.agreed = !S.agreed; S.err = ''; return draw(); }
    if (a === 'clear') { S.sig = null; return draw(); }
    if (a === 'sign') return submitForm();
    if (a === 'more') { S.shots.push({ id: 'x' + Date.now(), title: 'Extra photo', val: null, note: '' }); return draw(); }
    if (a === 'pdfagain') return buildPdf();
    if (a === 'sendphotos') {
      S.busy = true; S.err = ''; draw();
      return api({ op: 'submit', photos: S.shots.filter(function (s) { return s.val && s.val.ref; }).map(function (s) { return { ref: s.val.ref, note: (s.note || '').trim() ? s.title + ': ' + s.note.trim() : s.title }; }) })
        .then(function () { S.busy = false; S.sent = true; draw(true); }).catch(function (e) { S.busy = false; S.err = e.message; draw(); });
    }
    if (a === 'sendagent') {
      var sh = S.aShots, ref = function (k) { return sh[k] && sh[k].ref || null; };
      if (!(+S.km > 0)) { S.err = 'Type the odometer reading.'; return draw(); }
      if (!ref('odometer') || !ref('handover')) { S.err = 'Add the odometer photo and the handover photo.'; return draw(); }
      if (!D.returning && (!ref('id') || !ref('licence'))) { S.err = 'Add the photos of the customer’s IC or passport and driving licence.'; return draw(); }
      S.busy = true; S.err = ''; draw();
      return api({ op: 'submit', km: +S.km, note: S.note, gps: S.gps, photos: { odometer: ref('odometer'), handover: ref('handover'), id: ref('id'), licence: ref('licence') } })
        .then(function () { S.busy = false; S.sent = true; draw(true); }).catch(function (e) { S.busy = false; S.err = e.message; draw(); });
    }
  });
  app.addEventListener('keydown', function (ev) { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.dataset && ev.target.dataset.a === 'agree') { ev.preventDefault(); ev.target.click(); } });

  /* =================== start =================== */
  if (!KIND || !KEY) { center('<h1>Link not complete</h1><p>Please open the full link the company sent you.</p>'); return; }
  if (!SLUG) { center('<h1>Link not complete</h1><p>This link is missing the company. Please open the full link the company sent you.</p>'); return; }
  if (!CFG.url) { center('<h1>Something went wrong</h1><p>Please try again in a minute.</p>'); return; }
  center('<div class="bk-spin"></div><p>Opening…</p>');
  api({ op: 'get' }).then(function (d) {
    D = d; if (d.company && d.company.tz) { try { new Intl.DateTimeFormat('en-GB', { timeZone: d.company.tz }); TZ = d.company.tz; } catch (e) { } } colours();   /* times in the company's own time zone */
    if (KIND === 'form' && D.customer.nationality && !/malaysia/i.test(D.customer.nationality)) S.idType = 'pp';
    if (KIND === 'agent' && navigator.geolocation) navigator.geolocation.getCurrentPosition(function (p) { S.gps = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }; if (!S.busy) draw(); }, function () {}, { enableHighAccuracy: true, timeout: 15000 });
    draw();
    if (KIND === 'pdf' && D.booking.submitted) buildPdf();
  }).catch(function (e) { center('<h1>We could not open this page</h1><p>' + esc(e.message) + '</p>'); });
})();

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
    body.slug = SLUG; body.kind = body.kind || KIND; body.key = KEY;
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
  function fines() { var f = D.company.fines || {}, mo = D.booking.money; return { smoking: f.smoking || 200, dashcam: f.dashcam || 200, key: f.key || 600, toll: f.toll || 10, late: f.late || 20 }; }
  function ruleList() {
    var f = fines(), co = D.company.short || D.company.name, sv = (window.RULE_SVGS || []).slice();
    /* the same rules in fewer words, for the small boxes on the signed agreement */
    /* ~ marks where a long word may be split with a hyphen (the agreement's narrow boxes are justified) */
    var SHORT = [
      'Only you may drive, un~less ' + co + ' agrees in writ~ing.',
      'You pay all loss, dam~age and fines, even if in~sur~ance re~fuses.',
      'Smok~ing in the car: **RM ' + f.smoking + ' fine**.',
      'Touch~ing the dash~cam: **RM ' + f.dashcam + ' fine**.',
      'A lost car key costs **RM ' + f.key + '**.',
      'No rac~ing, drift~ing, tow~ing, off-road, e-hail~ing, de~liv~ery or sub-rent~ing.',
      'Late re~turn: **RM ' + f.late + ' per start~ed hour**. Ex~tend ' + D.company.extendHours + ' hours ahead.',
      'Pri~vate use in Ma~lay~sia only, un~less ' + co + ' agrees in writ~ing.',
      'Ac~ci~dent, break~down, warn~ing light or po~lice stop? Tell us at once.',
      'Miss~ing fuel is charged at the **cur~rent fuel price**.',
      'Card bal~ance is not re~fund~ed. A lost card costs **RM ' + f.toll + '**.',
      'Fines, sum~mons~es, tolls and park~ing are yours to pay.'
    ];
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
    ].map(function (r, k) { return { title: r[0], text: r[1], short: SHORT[k], svg: sv[k] || '' }; });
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
  var NATIONALITIES = ['Malaysian', 'Singaporean', 'Indonesian', 'Bruneian', 'Thai', 'Filipino', 'Vietnamese', 'Cambodian', 'Myanmar', 'Lao', 'Bangladeshi', 'Indian', 'Pakistani', 'Sri Lankan', 'Nepali', 'Chinese', 'Hong Konger', 'Taiwanese', 'Japanese', 'Korean', 'Australian', 'New Zealander', 'British', 'Irish', 'French', 'German', 'Dutch', 'Italian', 'Spanish', 'Swedish', 'Norwegian', 'Danish', 'Swiss', 'Russian', 'American', 'Canadian', 'Saudi', 'Emirati', 'Omani', 'Qatari', 'Kuwaiti', 'Egyptian', 'Turkish', 'Iranian', 'Iraqi', 'Yemeni', 'Nigerian', 'South African', 'Other'];
  var RELATIONS = ['Spouse', 'Father', 'Mother', 'Sibling', 'Child', 'Relative', 'Friend', 'Colleague', 'Other'];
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
  /* how long, in words: "1 day 7 hours", "5 hours 30 min" */
  function hoursText(h) { var m = Math.round(h * 60), H = Math.floor(m / 60), mm = m % 60; return [H ? plural(H, 'hour') : '', mm ? mm + ' min' : ''].filter(Boolean).join(' '); }
  function durationText(mo) { var h = Math.max(0, (mo.secs - mo.days * 86400) / 3600); return [mo.days ? plural(mo.days, 'day') : '', h > 0.01 ? hoursText(h) : ''].filter(Boolean).join(' ') || '0 hours'; }
  /* the rent as the company prices it: full days at the day rate, then the hours left at the hour rate, never more than one more day */
  function moneyRows() {
    var mo = D.booking.money, rows = [], h = Math.max(0, (mo.secs - mo.days * 86400) / 3600), dayPart = mo.days ? (+mo.daily || 0) * mo.days : 0, part = Math.round((mo.rent - dayPart) * 100) / 100;
    var capped = h > 0.01 && +mo.daily > 0 && (+mo.hourly || 0) * h > +mo.daily + 0.005;
    if (mo.days) rows.push(['Rent (' + plural(mo.days, 'day') + ' at ' + rm(mo.daily) + ' a day)', dayPart]);
    if (h > 0.01) rows.push([(mo.days ? 'Extra ' + hoursText(h) : 'Rent (' + hoursText(h)) + (capped ? (mo.days ? ' (charged as one more day)' : ', charged as one day)') : (mo.days ? ' at ' + rm(mo.hourly) + ' an hour' : ' at ' + rm(mo.hourly) + ' an hour)')), part]);
    if (!rows.length) rows.push(['Rent', mo.rent]);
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
        '<div class="bf-chips">' + [c.color, c.seats ? c.seats + ' seats' : '', c.type || (c.gear === 'Auto' ? 'Automatic' : c.gear === 'Manual' ? 'Manual' : ''), c.roadTax && String(c.roadTax).slice(0, 10) >= fmt(new Date().toISOString(), { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-') ? 'Road tax valid' : ''].filter(Boolean).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div></div>' +
        '<div class="bf-dates"><div class="bf-date"><span>Pick-up</span><b>' + dShort(b.start) + '</b><small>' + tm(b.start) + '</small>' + (b.pickup ? '<small class="pl">' + esc(b.pickup) + '</small>' : '') + '</div><div class="bf-date"><span>Return</span><b>' + dShort(b.end) + '</b><small>' + tm(b.end) + ' · ' + durationText(mo) + '</small>' + (b.dropoff ? '<small class="pl">' + esc(b.dropoff) + '</small>' : '') + '</div></div>' +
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
      var cu = D.customer, em = cu.emergency || {}, foreign = cu.nationality && !/malaysia/i.test(cu.nationality), fe = S.fieldErr || {};
      var msg = function (k) { return fe[k] ? '<div class="bf-fe">' + esc(fe[k]) + '</div>' : ''; };
      var fl = function (k, label, val, extra, ph) { return '<div class="bf-f"><label for="f_' + k + '">' + label + '</label>' + (extra === 'area' ? '<textarea id="f_' + k + '" data-k="' + k + '" autocomplete="street-address" placeholder="' + esc(ph || '') + '"' + (fe[k] ? ' class="bad"' : '') + '>' + esc(val) + '</textarea>' : '<input id="f_' + k + '" data-k="' + k + '" value="' + esc(val) + '" placeholder="' + esc(ph || '') + '"' + (fe[k] ? ' class="bad"' : '') + (extra || '') + '>') + msg(k) + '</div>'; };
      var sel = function (k, label, val, opts, ph) { return '<div class="bf-f"><label for="f_' + k + '">' + label + '</label><select id="f_' + k + '" data-k="' + k + '"' + (fe[k] ? ' class="bad"' : '') + '>' + (ph ? '<option value="">' + esc(ph) + '</option>' : '') + opts.map(function (o) { return '<option' + (o === val ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>' + msg(k) + '</div>'; };
      var nat = cu.nationality || 'Malaysian', nats = NATIONALITIES.indexOf(nat) < 0 ? [nat].concat(NATIONALITIES) : NATIONALITIES;
      var rels = RELATIONS.indexOf(em.relation) < 0 && em.relation ? RELATIONS.concat([em.relation]) : RELATIONS;
      return '<div class="bf-scroll">' + hdBack(2) + intro(3, 'Your details', 'documents', 'Your details', 'Type them exactly as on your IC or passport.') +
        '<div class="bf-form">' + fl('name', 'Full name', cu.name, ' autocomplete="name"', 'As shown on your IC') + fl('phone', 'Phone number', cu.phone, ' type="tel" inputmode="tel" autocomplete="tel"', '+60 12 345 6789') + fl('email', 'Email <em>(optional, for your copy)</em>', cu.email, ' type="email" autocomplete="email"', 'you@example.com') + fl('address', 'Home address', cu.address, 'area', 'House no., street, postcode, city') +
        sel('nationality', 'Nationality', nat, nats) +
        fl('idno', 'IC / Passport no.', foreign ? (cu.passport || cu.ic) : (cu.ic || cu.passport), '', foreign ? 'Passport no.' : '900101-14-5678') +
        '<div class="bf-two">' + fl('licenceNo', 'Licence no.', cu.licenceNo, '') + fl('licenceExp', 'Licence expiry', cu.licenceExp, ' type="date"') + '</div>' +
        '<div class="bf-sub">Emergency contact</div><p class="bf-lead" style="margin:-8px 0 0">Someone we can call if we can’t reach you.</p>' + fl('emName', 'Name', em.name, '') + '<div class="bf-two">' + fl('emPhone', 'Phone', em.phone, ' type="tel" inputmode="tel"') +
        sel('emRel', 'Relationship', em.relation || '', rels, 'Pick one') + '</div>' + errBox() + '</div></div>' +
        '<div class="bf-act"><button type="button" class="bf-p" data-a="details">Continue to documents</button></div>';
    }
    if (sc === 4) {
      var ic = S.idType === 'ic', miss = docsMissing(true);
      return '<div class="bf-scroll">' + hdBack(3) + intro(3, 'Documents', 'agree and sign', 'Photos of your documents', 'Take a photo with your phone or pick one from your gallery. Any size is fine, we shrink it for you.') +
        '<div class="bf-form">' + errBox() + '<div class="bf-segs"><button type="button" class="' + (ic ? 'on' : '') + '" data-id="ic">MyKad (IC)</button><button type="button" class="' + (!ic ? 'on' : '') + '" data-id="pp">Passport</button></div>' +
        docSlots().map(docSlot).join('') +
        '<div class="bf-lock"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4B5154" stroke-width="2" style="flex:none;margin-top:1px"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span>Your documents are only seen by ' + esc(D.company.short || D.company.name) + ' staff and are used for this rental agreement.</span></div></div></div>' +
        '<div class="bf-act">' + (miss.length ? '<div style="text-align:center;font-size:12px;font-weight:600;color:#4B5154">Add ' + esc(listText(miss)) + ' to continue</div>' : '') + '<button type="button" class="bf-p" data-a="todocs">Continue to agree and sign</button></div>';
    }
    if (sc === 5) {
      var terms = termList(), shown = S.termsOpen ? terms : terms.slice(0, 3);
      return '<div class="bf-scroll">' + hdBack(4) + intro(4, 'Agree and sign', '', 'Agree and sign', esc(c.name) + ' · ' + dShort(b.start) + ' to ' + dShort(b.end) + '. You already checked the price on the first page.') +
        '<div class="bf-terms"><div class="hd"><span>Rental terms</span><small>' + terms.length + ' terms</small></div><ol>' + shown.map(function (t) { return '<li>' + (t[0] ? '<b>' + esc(t[0]) + '.</b> ' : '') + esc(t[1]) + '</li>'; }).join('') + '</ol>' +
        (terms.length > 3 ? '<button type="button" class="bf-more" data-a="terms">' + (S.termsOpen ? 'Show fewer' : 'Read all ' + terms.length + ' terms') + '</button>' : '') +
        '<div class="bf-agree' + (S.agreed ? ' on' : '') + '" data-a="agree" role="checkbox" aria-checked="' + S.agreed + '" tabindex="0"><span class="bx">' + (S.agreed ? TICK : '') + '</span><span>I have read and agree to all ' + terms.length + ' rental terms, including the must know rules.</span></div></div>' +
        '<div class="bf-sig"><div class="tp"><b>Your signature</b><div class="bf-segs sm" style="width:130px"><button type="button" class="' + (S.sigMode === 'draw' ? 'on' : '') + '" data-sm="draw">Draw</button><button type="button" class="' + (S.sigMode === 'type' ? 'on' : '') + '" data-sm="type">Type</button></div></div>' +
        (S.sigMode === 'draw' ? '<div class="bf-pad"><canvas id="sigpad" aria-label="Sign here with your finger"></canvas><div class="ln"></div><div class="ft"><span>Sign with your finger</span><u data-a="clear">Clear</u></div></div>'
          : '<div class="bf-f" style="margin-bottom:10px"><input id="typed" placeholder="Type your full name" value="' + esc(S.typed) + '" autocomplete="name"></div><div class="bf-pad"><div class="bk-typed" id="typedpv">' + (S.typed.trim() ? esc(S.typed) : '<span>Your signature appears here</span>') + '</div></div>') +
        '</div><div style="padding:12px 20px 0">' + errBox() + '</div><div style="height:16px"></div></div>' +
        '<div class="bf-act"><button type="button" class="bf-p" data-a="sign"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Submitting…' : 'Sign and submit') + '</button><div style="text-align:center;font-size:12px;font-weight:600;color:#4B5154">You’ll get the signed agreement as a PDF.</div></div>';
    }
    /* done */
    var pdf = location.pathname.replace(/\/+$/, '') + '/download' + location.search;
    return '<div class="bf-scroll"><header class="bf-hd" style="justify-content:center">' + brand() + '</header><div class="bf-done"><div class="bf-tick"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div><h1 class="bf-h1">You’re all set' + (first(D.customer.name) ? ', ' + esc(first(D.customer.name)) : '') + '</h1><p class="bf-lead">Your rental agreement for booking ' + esc(b.code) + ' is signed' + (b.submittedAt ? ' (' + dt(b.submittedAt) + ')' : '') + '. A copy is ready below.</p></div>' +
      '<div class="bf-next"><h3>What happens next</h3><div class="it"><span class="n">1</span><div><b>Pick-up, ' + dShort(b.start) + ' at ' + tm(b.start) + '</b>Bring your IC or passport and driving licence.</div></div><div class="it"><span class="n">2</span><div><b>Photo check within 15 minutes</b>We’ll send you the inspection link at handover.</div></div><div class="it"><span class="n">3</span><div><b>Return ' + dShort(b.end) + ' at ' + tm(b.end) + '</b>Same fuel level. Your deposit is refunded within ' + D.company.refundHours + ' hours after the car is checked.</div></div></div><div style="height:16px"></div></div>' +
      (S.pdfState === 'err' ? '<div class="bk-err" role="alert" style="margin:0 20px 12px">The PDF didn’t download. Try again.</div>' : '') + '<div class="bf-act nb"><a class="bf-p" style="text-decoration:none' + (S.pdfState === 'making' ? ';opacity:.7;pointer-events:none' : '') + '" href="' + esc(S.pdfState === 'done' && S.pdfUrl ? S.pdfUrl : pdf) + '"' + (S.pdfState === 'done' && S.pdfUrl ? ' download="rental-agreement-' + esc(b.code) + '.pdf"' : '') + '><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg' + (S.pdfState === 'making' ? '>Preparing PDF…</a>' : '>Download agreement (PDF)</a>') + '' + waBtn('WhatsApp ' + (D.company.short || D.company.name), 'Hi, about booking ' + b.code + ': ') + '</div>';
  }
  /* the document slots, as on the original form: MyKad = IC front, IC back, licence, proof of address; passport = photo page, visa or entry stamp, licence, proof of address */
  function docSlots() {
    var ic = S.idType === 'ic';
    return (ic ? [{ id: 'icFront', title: 'IC front', hint: 'The side with your photo', card: true }, { id: 'icBack', title: 'IC back', hint: 'The side with the chip', card: true }]
      : [{ id: 'icFront', title: 'Passport photo page', hint: 'The page with your photo', card: false }, { id: 'visa', title: 'Visa or entry stamp', hint: 'Your latest entry stamp or visa', card: false }])
      .concat([{ id: 'licence', title: 'Driving licence', hint: 'The front of your licence', card: true }, { id: 'poa', title: 'Proof of address', hint: 'Optional · a recent utility bill', card: false, optional: true }]);
  }
  function hasDoc(k) { return !!((S.docs[k] && S.docs[k].ref) || D.docs[k]); }
  function docsMissing(all) {
    var m = docSlots().filter(function (o) { return !o.optional && !hasDoc(o.id); }).map(function (o) { return o.title.replace(/^IC/, 'IC').replace(/^Driving/, 'driving').replace(/^Passport/, 'passport').replace(/^Visa/, 'visa'); });
    return all ? m : m[0] || '';
  }
  function listText(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function docSlot(o) {
    var v = S.docs[o.id] || {}, onFile = !v.ref && D.docs[o.id], open = S.slot === o.id && !v.busy, needed = S.docsTried && !o.optional && !hasDoc(o.id);
    var CHK = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>';
    var IDI = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.4 1.7-2 3-2s2.4.6 3 2M14 10h4M14 13h3"/></svg>';
    var head = '<div class="bk-doc-h"><div class="ic">' + (v.busy ? '<div class="bk-spin sm"></div>' : v.preview ? '<img src="' + esc(v.preview) + '" alt="">' : (v.ref || onFile) ? CHK : IDI) + '</div><div class="tx"><b>' + esc(o.title) + '</b>' +
      (v.busy ? '<small>Preparing…</small>' : v.ref ? '<small class="ok">Uploaded</small>' : onFile ? '<small class="ok">Already on file</small>' : needed ? '<small class="bad">Needed</small>' : '<small>' + esc(o.hint) + '</small>') + '</div>' +
      (v.busy ? '' : open ? '<button type="button" class="bk-doc-b" data-slot="">Close</button>' : '<button type="button" class="bk-doc-b' + (v.ref || onFile ? ' rep' : '') + '" data-slot="' + o.id + '">' + (v.ref || onFile ? 'Replace' : 'Add') + '</button>') + '</div>';
    var body = open ? '<div class="bk-doc-o"><div class="fr' + (o.card ? ' card' : '') + '"><span>' + (o.card ? 'Fit the card inside the frame, no glare' : 'Whole page in view, no glare') + '</span></div><div class="bt"><button type="button" class="bf-p" data-shot="' + o.id + '" data-cam="1">' + CAM + 'Take photo</button><button type="button" class="bf-s" data-shot="' + o.id + '">Gallery</button></div></div>' : '';
    return '<div class="bk-doc' + (v.ref || onFile ? ' done' : needed ? ' need' : '') + (open ? ' open' : '') + '">' + head + body + '</div>';
  }
  function readDetails() {
    var v = {}; Array.prototype.forEach.call(app.querySelectorAll('[data-k]'), function (el) { v[el.dataset.k] = el.value.trim(); });
    S.details = v; var cu = D.customer, foreign = v.nationality && !/malaysia/i.test(v.nationality);
    cu.name = v.name; cu.phone = v.phone; cu.email = v.email; cu.address = v.address; cu.nationality = v.nationality; cu.licenceNo = v.licenceNo; cu.licenceExp = v.licenceExp;
    if (foreign) { cu.passport = v.idno; } else { cu.ic = v.idno; }
    cu.emergency = { name: v.emName, phone: v.emPhone, relation: v.emRel };
    if (foreign) S.idType = 'pp';
    var need = { name: 'Enter your full name', phone: 'Enter a phone number we can reach', address: 'Enter your home address', nationality: 'Pick your nationality', idno: 'Enter your IC or passport number', licenceNo: 'Enter your licence number', licenceExp: 'Pick the expiry date', emName: 'Enter a name', emPhone: 'Enter a phone number', emRel: 'Pick one' }, fe = {};
    Object.keys(need).forEach(function (k) { if (!v[k]) fe[k] = need[k]; });
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) fe.email = 'Check the email address';
    S.fieldErr = fe;
    return Object.keys(fe).length ? 'Some details are missing. They’re marked in red above.' : '';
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
    if (!S.agreed) { S.err = 'Tick the box to agree to the rental terms.'; return draw(); }
    if (S.sigMode === 'draw' && !S.sig) { S.err = 'Sign in the box with your finger.'; return draw(); }
    if (S.sigMode === 'type' && !(S.typed || '').trim()) { S.err = 'Type your full name to sign.'; return draw(); }
    var cu = D.customer, docs = {};
    Object.keys(S.docs).forEach(function (k) { if (S.docs[k] && S.docs[k].ref) docs[k] = S.docs[k].ref; });
    S.busy = true; S.err = ''; draw();
    api({ op: 'submit', agree: true, signature: S.sigMode === 'draw' ? S.sig : null, typed: S.sigMode === 'type' ? S.typed : '', docs: docs,
      details: { name: cu.name, phone: cu.phone, email: cu.email, address: cu.address, nationality: cu.nationality, ic: S.idType === 'ic' ? cu.ic : '', passport: S.idType === 'pp' ? (cu.passport || cu.ic) : '', licenceNo: cu.licenceNo, licenceExp: cu.licenceExp, emergency: cu.emergency } })
      .then(function () { S.busy = false; D.booking.submitted = true; D.booking.resign = null; D.booking.submittedAt = new Date().toISOString(); S.screen = 6; draw(true); autoPdf(); })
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

  /* =================== the agreement PDF ===================
     The same layout as the original rental agreement this app replaced (3 pages: renter, car and fees; inspection and
     handover photos; terms and both signatures), in the company's own logo, colours, details and time zone. */
  function loadEl(url) {
    if (!url) return Promise.resolve(null);
    return (/^data:/.test(url) ? Promise.resolve({ u: url, own: false }) : fetch(url).then(function (r) { if (!r.ok) throw new Error('photo'); return r.blob(); }).then(function (b) { return { u: URL.createObjectURL(b), own: true }; })).then(function (s) {
      return new Promise(function (res) { var im = new Image(); im.onload = function () { if (s.own) setTimeout(function () { URL.revokeObjectURL(s.u); }, 0); res(im.naturalWidth ? im : null); }; im.onerror = function () { res(null); }; im.src = s.u; });
    }).catch(function () { return null; });
  }
  function canvasOf(w, h) { var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h)); return cv; }
  /* a signature as it is (clear background kept), as a PNG */
  function pngOf(im, max) {
    if (!im) return null;
    var k = Math.min(1, (max || 1200) / Math.max(im.naturalWidth, im.naturalHeight)), cv = canvasOf(im.naturalWidth * k, im.naturalHeight * k);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
    return { data: cv.toDataURL('image/png'), w: cv.width, h: cv.height };
  }
  /* a photo cut to fill a box of w x h (the middle kept), as the original agreement shows them */
  function coverOf(im, w, h) {
    if (!im) return null;
    var ar = w / h, iw = im.naturalWidth, ih = im.naturalHeight, sw = iw, sh = ih;
    if (iw / ih > ar) sw = ih * ar; else sh = iw / ar;
    var ow = Math.min(900, sw), cv = canvasOf(ow, ow / ar), x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, cv.width, cv.height);
    return { data: cv.toDataURL('image/jpeg', 0.84), w: cv.width, h: cv.height };
  }
  /* the logo for the dark band at the top: a dark logo on a clear background has its black and grey parts turned
     white (colours kept), as the original agreement shows the logo; a light logo or one on its own background stays as it is */
  /* the band's company name, as on the original agreement: the name in heavy italic capitals with "Car rental agreement"
     under it, in the form's own font (Raleway), drawn as a picture because the PDF's built-in fonts are only Helvetica / Times */
  function wordmark(name) {
    try {
      if (!document.fonts || !document.fonts.check('italic 800 60px Raleway')) return null;
      var nm = String(name || '').toUpperCase(), sub = 'Car rental agreement', cv = document.createElement('canvas'), cx = cv.getContext('2d');
      var big = 'italic 800 120px Raleway', small = '500 66px Raleway';
      cx.font = big; var w1 = cx.measureText(nm).width; cx.font = small; var w2 = cx.measureText(sub).width;
      cv.width = Math.ceil(Math.max(w1 * 1.06, w2) + 16); cv.height = 236;
      cx.fillStyle = '#fff'; cx.textBaseline = 'alphabetic';
      cx.font = big; cx.save(); cx.translate(4, 110); cx.scale(1.06, 1); cx.fillText(nm, 0, 0); cx.restore();
      cx.font = small; cx.fillText(sub, 6, 210);
      return { data: cv.toDataURL('image/png'), w: cv.width, h: cv.height };
    } catch (e) { return null; }
  }
  /* a must know rule picture as a PNG tile in the brand colour, as on the booking form (the pictures are drawn still) */
  function rulePng(svg, bg) {
    return new Promise(function (res) {
      if (!svg) return res(null);
      var im = new Image(), src = svg.replace(/width="100%" height="100%"/, 'width="480" height="480"').replace(/^<svg(?![^>]*xmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg"');
      im.onload = function () {
        try {
          var cv = document.createElement('canvas'); cv.width = cv.height = 480; var cx = cv.getContext('2d');
          cx.fillStyle = bg; if (cx.roundRect) { cx.beginPath(); cx.roundRect(0, 0, 480, 480, 48); cx.fill(); } else cx.fillRect(0, 0, 480, 480);
          cx.drawImage(im, 24, 24, 432, 432); res(cv.toDataURL('image/png'));
        } catch (e) { res(null); }
      };
      im.onerror = function () { res(null); };
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
    });
  }
  function logoOnDark(im) {
    if (!im) return null;
    var k = Math.min(1, 420 / Math.max(im.naturalWidth, im.naturalHeight)), cv = canvasOf(im.naturalWidth * k, im.naturalHeight * k), x = cv.getContext('2d');
    x.drawImage(im, 0, 0, cv.width, cv.height);
    try {
      var d = x.getImageData(0, 0, cv.width, cv.height), p = d.data, lum = 0, n = 0, clear = 0;
      for (var i = 0; i < p.length; i += 4) { if (p[i + 3] < 40) { clear++; continue; } lum += 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; n++; }
      if (n && clear > p.length / 40 && lum / n < 110) {
        for (var j = 0; j < p.length; j += 4) {
          if (!p[j + 3]) continue;
          var mx = Math.max(p[j], p[j + 1], p[j + 2]), mn = Math.min(p[j], p[j + 1], p[j + 2]);
          if (mx - mn < 48) { var v = 255 - (0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2]); v = Math.max(v, 200); p[j] = p[j + 1] = p[j + 2] = v; }
        }
        x.putImageData(d, 0, 0);
      }
    } catch (e) { /* keep the logo as it is */ }
    return { data: cv.toDataURL('image/png'), w: cv.width, h: cv.height };
  }
  var COUNTRY = { '60': 'Malaysia', '65': 'Singapore', '62': 'Indonesia', '66': 'Thailand', '63': 'the Philippines', '673': 'Brunei', '84': 'Vietnam', '91': 'India', '94': 'Sri Lanka', '880': 'Bangladesh', '61': 'Australia', '64': 'New Zealand', '44': 'the United Kingdom', '971': 'the United Arab Emirates', '966': 'Saudi Arabia', '1': 'the United States' };
  function tzShort() {
    var fixed = { 'Asia/Kuala_Lumpur': 'MYT', 'Asia/Kuching': 'MYT', 'Asia/Singapore': 'SGT', 'Asia/Jakarta': 'WIB', 'Asia/Bangkok': 'ICT', 'Asia/Manila': 'PHT', 'Asia/Brunei': 'BNT', 'Asia/Kolkata': 'IST', 'Asia/Dubai': 'GST' };
    if (fixed[TZ]) return fixed[TZ];
    try { var p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, timeZoneName: 'short' }).formatToParts(new Date()).filter(function (x) { return x.type === 'timeZoneName'; })[0]; return p ? p.value : ''; } catch (e) { return ''; }
  }
  /* "17/10/2026" and "17/10/2026, 09:00 am MYT", as the original agreement writes them */
  var dmy = function (iso) { return iso ? fmt(iso, { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''; };
  var when = function (iso) { return iso ? dmy(iso) + ', ' + fmt(iso, { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase() + (tzShort() ? ' ' + tzShort() : '') : ''; };
  /* the middle of an IC / passport number hidden, as on the original agreement: 900203-02-5106 -> 900XXX-XX-X106 */
  function maskId(v) {
    var s = String(v || ''), n = s.replace(/[^0-9A-Za-z]/g, '').length, seen = 0;
    if (n < 7) return s;
    return s.replace(/[0-9A-Za-z]/g, function (c) { seen++; return seen <= 3 || seen > n - 3 ? c : 'X'; });
  }
  function makePdf() {
    var P = D.pdf, b = D.booking, c = D.car, cu = D.customer, co = D.company, mo = b.money;
    var cphotos = P.customerPhotos || [], ag = P.agent;
    var urls = [co.logo || co.logoSm, P.companySignature, P.signature].concat(cphotos).concat(ag ? [ag.handover, ag.id, ag.licence, ag.odometer] : []);
    var fonts = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('italic 800 60px Raleway'), document.fonts.load('500 30px Raleway')]).catch(function () {}) : Promise.resolve();
    var rules = ruleList(), rulePics = Promise.all(rules.map(function (r) { return rulePng(r.svg, co.dark || co.primary || '#16181D'); }));
    return fonts.then(function () { return rulePics; }).then(function (rp) { rules.forEach(function (r, k) { r.png = rp[k]; }); }).then(function () { return Promise.all(urls.map(function (u, k) { return k === 0 ? loadEl(u).then(function (r) { return r || (co.logoSm && co.logoSm !== u ? loadEl(co.logoSm) : null); }) : loadEl(u); })); }).then(function (im) {
      var J = window.jspdf.jsPDF, pdf = new J({ unit: 'mm', format: 'a4' }), W = 210, H = 297, M = 7.5, CW = W - 2 * M;
      var hex = function (h, d) { h = String(h || d).replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); var n = parseInt(h, 16); if (isNaN(n)) return hex(d, d); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
      var pri = hex(co.primary, '#0F4C81'), dark = hex(co.dark, '#111111'), INK = [34, 34, 34], MUTE = [102, 102, 102], BODY = [68, 68, 68], RULE = [226, 226, 226];
      var lum = (0.299 * pri[0] + 0.587 * pri[1] + 0.114 * pri[2]) / 255; if (lum > 0.62) pri = dark;   /* a very light brand colour cannot be read on white */
      var font = function (s, st, col) { pdf.setFont('helvetica', st || 'normal'); pdf.setFontSize(s); var k = col || INK; pdf.setTextColor(k[0], k[1], k[2]); };
      var lines = function (t, w) { return pdf.splitTextToSize(String(t == null ? '' : t), w); };
      var trading = co.name || co.short || co.legal, short = co.short || co.name || '', country = COUNTRY[String(co.country || '60')] || 'Malaysia';
      var logo = logoOnDark(im[0]), mark = wordmark(short), csig = pngOf(im[1], 700), sig = pngOf(im[2], 700);
      var cimg = im.slice(3, 3 + cphotos.length), aimg = ag ? im.slice(3 + cphotos.length) : [];
      var idno = cu.passport && !/malaysia/i.test(cu.nationality || '') ? cu.passport : (cu.ic || cu.passport), idShown = maskId(idno);
      var signedAt = b.submittedAt, addr = String(cu.address || '').replace(/\s*\n\s*/g, ', ');
      var dash = function (v) { return v == null || v === '' ? '-' : String(v); };

      /* every page: the dark band with the company name and logo, then the booking ID */
      var header = function () {
        pdf.setFillColor(dark[0], dark[1], dark[2]); pdf.roundedRect(M, 5.3, CW, 19, 2.6, 2.6, 'F');
        var maxW = CW - (logo ? 58 : 12);
        if (mark) { var mh = 11.4, mw = mh * mark.w / mark.h; if (mw > maxW) { mw = maxW; mh = mw * mark.h / mark.w; } pdf.addImage(mark.data, 'PNG', M + 4.5, 5.3 + (19 - mh) / 2, mw, mh, 'comark', 'FAST'); }
        else {
          var fs = 18; font(fs, 'bolditalic', [255, 255, 255]);
          var nm = String(short).toUpperCase(); while (fs > 10 && pdf.getTextWidth(nm) > maxW) { fs -= 1; pdf.setFontSize(fs); }
          pdf.text(nm, M + 4.5, 13.8, { charSpace: 0.25 });
          font(9.5, 'normal', [232, 232, 232]); pdf.text('Car rental agreement', M + 4.5, 20);
        }
        if (logo) { var lh = 14, lw = lh * logo.w / logo.h; if (lw > 44) { lw = 44; lh = lw * logo.h / logo.w; } pdf.addImage(logo.data, 'PNG', W - M - 4.5 - lw, 5.3 + (19 - lh) / 2, lw, lh, 'cologo', 'FAST'); }
        font(10, 'bold', INK); pdf.text('Booking ID: ' + b.code, W / 2, 30.8, { align: 'center' });
      };
      var heading = function (t, y, rule) {
        font(10, 'bold', pri); pdf.text(t.toUpperCase(), M, y, { charSpace: 0.35 });
        if (rule !== false) { pdf.setDrawColor(pri[0], pri[1], pri[2]); pdf.setLineWidth(0.5); pdf.line(M, y + 2.4, W - M, y + 2.4); }
        return y + 2.4;
      };
      /* a row of label / value cells, each with a thin line under it; returns where the next row starts */
      var cellRow = function (cells, y) {
        var bottom = y + 9.4;
        cells.forEach(function (cl) { var ls = lines(dash(cl.v), cl.w - 1); bottom = Math.max(bottom, y + 9.4 + (ls.length - 1) * 4.4); });
        cells.forEach(function (cl) {
          font(8, 'normal', MUTE); pdf.text(cl.l, cl.x, y + 4.8);
          font(10, 'normal', INK); pdf.text(lines(dash(cl.v), cl.w - 1), cl.x, y + 9.4, { lineHeightFactor: 1.25 });
          pdf.setDrawColor(RULE[0], RULE[1], RULE[2]); pdf.setLineWidth(0.25); pdf.line(cl.x, bottom + 2.8, cl.x + cl.w, bottom + 2.8);
        });
        return bottom + 2.2;
      };
      var cw3 = (CW - 8) / 3, x3 = function (i) { return M + i * (cw3 + 4); };
      var grid3 = function (rows, y) { rows.forEach(function (r) { var cells = [], i = 0; r.forEach(function (cl) { var span = cl[2] || 1; cells.push({ l: cl[0], v: cl[1], x: x3(i), w: span * cw3 + (span - 1) * 4 }); i += span; }); y = cellRow(cells, y); }); return y; };

      /* ---------- page 1: renter, car, period and fees ---------- */
      header();
      font(9, 'normal', BODY);
      var intro = 'This Rental Agreement is made between ' + (co.legal || trading) + (co.regNo ? ' (Company Registration No. ' + co.regNo + ')' : '') + ', a company incorporated and operating in ' + country + ', trading as ' + trading +
        ' (“the Company”), and ' + (cu.name || '-') + ', holder of IC/Passport No. ' + dash(idShown) + (addr ? ', residing at ' + addr : '') + ' (“the Renter”).';
      var il = lines(intro, CW); pdf.text(il, M, 36.6, { lineHeightFactor: 1.5 }); var y = 36.6 + (il.length - 1) * 4.9;
      var em = cu.emergency || {};
      y = heading('Renter information', y + 11.2);
      y = grid3([[['Full name', cu.name], ['Address', addr, 2]], [['Phone number', cu.phone], ['Email', cu.email], ['Nationality', cu.nationality]],
        [['IC / Passport no.', idShown], ['Driving licence no.', cu.licenceNo], ['Licence expiry', cu.licenceExp ? dmy(cu.licenceExp + 'T12:00:00+08:00') : '']],
        [['Emergency contact', em.name], ['Emergency contact phone', em.phone], ['Relationship', em.relation]]], y);
      y = heading('Vehicle', y + 7.6);
      y = grid3([[['Make and model', c.name], ['Year', c.year], ['Plate number', c.plate]], [['Colour', c.color], ['Seats', c.seats], ['Road tax valid until', c.roadTax ? dmy(String(c.roadTax).slice(0, 10) + 'T12:00:00+08:00') : '']]], y);
      y = heading('Rental period and fees', y + 7.6);
      var px = [0, 48.9, 97.9, 135.1, 166.5].map(function (v) { return M + v; }), pw = [45, 45, 33.5, 27.5, CW - 166.5];
      y = cellRow([['Pick-up', when(b.start)], ['Return', when(b.end)], ['Duration', durationText(mo)], ['Rent per day', rm(mo.daily)], ['Rent per hour', rm(mo.hourly)]].map(function (cl, i) { return { l: cl[0], v: cl[1], x: px[i], w: pw[i] }; }), y);
      var rows = moneyRows(); if (mo.discount) rows.push(['Discount', -mo.discount]); rows.push(['Security deposit', mo.deposit, 'refundable']);
      y += 2.2;
      rows.forEach(function (r) {
        y += 5.66; font(10, 'normal', BODY); pdf.text(r[0], M, y);
        if (r[2]) { var lw = pdf.getTextWidth(r[0] + ' '); font(7.5, 'normal', [22, 128, 61]); pdf.text(r[2], M + lw, y); }
        font(10, 'bold', INK); pdf.text((r[1] < 0 ? '- ' : '') + rm(Math.abs(r[1])), W - M, y, { align: 'right' });
        pdf.setDrawColor(RULE[0], RULE[1], RULE[2]); pdf.setLineWidth(0.25); pdf.line(M, y + 1.8, W - M, y + 1.8);
      });
      y += 7.8; font(10.5, 'bold', INK); pdf.text('Total payable', M, y); font(15, 'bold', pri); pdf.text(rm(mo.payable), W - M, y + 0.4, { align: 'right' });

      /* the must know rules under the total: 4 columns x 3 rows (a new page only if page 1 is too full).
         Each cell is a picture with a text box beside it. The box is the same for all 12: it starts at the picture's
         top, ends at the picture's bottom and runs to the column's right edge. Title and rule stay inside it, the
         rule justified to both sides of the box (last line set left). One picture size and one text size for all 12. */
      (function () {
        var gap = 4, colW = (CW - 3 * gap) / 4, top = y + 8.5, bottom = 276.5, PT = 0.3528, pad = 2.4, rowGap = 3.6;
        if (bottom - top < 62) { pdf.addPage(); header(); top = 38.6; }
        top = heading('Some must know rules', top) + 3.6;
        var rowH = Math.min(26, (bottom - top - 2 * rowGap) / 3);
        var tSize = function (fs) { return fs + 1; }, lead = function (fs) { return fs * PT * 1.25; }, tLead = function (fs) { return tSize(fs) * PT * 1.15; };
        /* width as printed, letter by letter: a whole word measured at once assumes kerning (Yo, Ve, Te) that the
           printed text does not have, so lines came out wider than measured and crossed the box */
        var wordW = function (w) { var n = 0; for (var i = 0; i < w.length; i++) n += pdf.getTextWidth(w[i]); return n; };
        /* each rule as words, each word as pieces: a piece may end where the word can be split
           (~ in the text: split with a hyphen; after a real hyphen: split as it is). Amounts are bold. */
        var words = rules.map(function (r) {
          var out = [];
          String(r.short || r.text).split(/(\*\*.+?\*\*)/).forEach(function (part) {
            if (!part) return;
            var bold = /^\*\*/.test(part); part = part.replace(/\*\*/g, '');
            part.split(/(\s+)/).forEach(function (t, i) {
              if (!t) return;
              if (/^\s+$/.test(t)) { out.push(null); return; }
              var pcs = [], cur = '';
              for (var c = 0; c < t.length; c++) {
                if (t[c] === '~') { pcs.push({ t: cur, b: bold, cut: 'soft' }); cur = ''; }
                else { cur += t[c]; if (t[c] === '-' && c > 1 && c < t.length - 2) { pcs.push({ t: cur, b: bold, cut: 'hard' }); cur = ''; } }
              }
              pcs.push({ t: cur, b: bold, cut: null });
              /* text straight after the previous word (like the full stop after a bold amount) joins that word */
              if (i === 0 && out.length && out[out.length - 1]) { var pv = out[out.length - 1]; pv[pv.length - 1].cut = null; out[out.length - 1] = pv.concat(pcs); }
              else out.push(pcs);
            });
          });
          return out.filter(Boolean);
        });
        /* best line breaks for one rule in a box of width bw: every line fits the box; among the ways to break,
           the one whose justified lines open up least, with as few hyphens as possible */
        var bodyLines = function (k, fs, bw) {
          var W = words[k], pos = [{ w: 0, p: 0 }];
          W.forEach(function (pcs, wi) {
            pcs.forEach(function (pc, pi) { if (pc.cut && pi < pcs.length - 1) pos.push({ w: wi, p: pi + 1 }); });
            pos.push({ w: wi + 1, p: 0 });
          });
          font(fs, 'normal', BODY); var sp = wordW(' ');
          var pw = function (pc) { font(fs, pc.b ? 'bold' : 'normal', BODY); return pc.ww != null && pc.fs === fs ? pc.ww : (pc.fs = fs, pc.ww = wordW(pc.t)); };
          var line = function (a, b) {
            var segs = [], wi = a.w, pi = a.p;
            while (wi < b.w || (wi === b.w && pi < b.p)) {
              var pcs = W[wi], end = wi < b.w ? pcs.length : b.p, txt = [];
              for (var j = pi; j < end; j++) txt.push(pcs[j]);
              var hy = end < pcs.length && pcs[end - 1].cut === 'soft';
              segs.push({ pcs: txt, hy: hy, w: txt.reduce(function (n, pc) { return n + pw(pc); }, 0) + (hy ? (font(fs, txt[txt.length - 1].b ? 'bold' : 'normal', BODY), wordW('-')) : 0) });
              wi++; pi = 0;
            }
            var nat = segs.reduce(function (n, sg) { return n + sg.w; }, 0) + (segs.length - 1) * sp;
            return { segs: segs, nat: nat, hy: segs.length && segs[segs.length - 1].hy };
          };
          var n = pos.length, best = [{ c: 0, from: -1 }];
          for (var j = 1; j < n; j++) {
            best[j] = { c: Infinity, from: -1 };
            for (var i = j - 1; i >= 0; i--) {
              if (best[i].c === Infinity) continue;
              var L = line(pos[i], pos[j]);
              if (L.nat > bw + 0.01) { if (j - i > 1) break; L.nat = bw; }
              var lastLine = j === n - 1, gaps = L.segs.length - 1, r = gaps ? (bw - L.nat) / (gaps * sp) : (bw - L.nat) / sp * 1.5;   /* a lone word on a line is the worst case */
              var c = best[i].c + 10 + (lastLine ? 0 : 100 * Math.pow(r, 3)) + (L.hy ? 45 : 0);
              if (c < best[j].c) best[j] = { c: c, from: i };
            }
          }
          var out = [], j2 = n - 1;
          while (j2 > 0) { var i2 = best[j2].from; out.unshift(line(pos[i2], pos[j2])); j2 = i2; }
          return { lines: out, sp: sp };
        };
        var titleLines = function (r, fs, bw) { font(tSize(fs), 'bold', INK); return pdf.splitTextToSize(r.title, bw); };
        /* height the text needs, from the cap top of the title to the bottom of the last line */
        var need = function (k, fs, bw) {
          var tl = titleLines(rules[k], fs, bw), b = bodyLines(k, fs, bw);
          font(tSize(fs), 'bold', INK);
          if (tl.some(function (s) { return wordW(s) > bw + 0.01; }) || b.lines.some(function (L) { return L.nat > bw + 0.01; })) return 1e9;
          return tSize(fs) * PT * 0.72 + (tl.length - 1) * tLead(fs) + 1.1 + fs * PT * 0.95 + (b.lines.length - 1) * lead(fs);
        };
        /* the picture is 20 mm (less only when the rows are shorter); the text is the largest size at which every
           title and rule fits its box */
        var TL0 = Math.min(20, rowH), BW0 = colW - TL0 - pad, best = { fs: 5.5, T: TL0, bw: BW0 };
        for (var fs = 8.5; fs >= 5.5; fs = Math.round((fs - 0.1) * 10) / 10) {
          var ok = true; for (var k = 0; k < rules.length && ok; k++) ok = need(k, fs, BW0) <= TL0;
          if (ok) { best.fs = fs; break; }
        }
        var FS = best.fs, TL = best.T, BW = best.bw, step = (bottom - top - TL) / 2;   /* rows spread evenly down to the bottom guide */
        rules.forEach(function (r, k) {
          var ci = k % 4, ri = Math.floor(k / 4), cx0 = M + ci * (colW + gap), cy0 = top + ri * step, bx = cx0 + TL + pad;
          if (r.png) pdf.addImage(r.png, 'PNG', cx0, cy0, TL, TL, 'rule' + k, 'FAST');
          else { pdf.setFillColor(dark[0], dark[1], dark[2]); pdf.roundedRect(cx0, cy0, TL, TL, 2, 2, 'F'); }
          /* title: its cap top level with the picture's top */
          var T1 = titleLines(r, FS, BW), base = cy0 + tSize(FS) * PT * 0.72;
          font(tSize(FS), 'bold', INK); T1.forEach(function (s, i) { pdf.text(s, bx, base + i * tLead(FS)); });
          /* the rule, justified across the box: the extra room goes into the word gaps */
          var B = bodyLines(k, FS, BW), b0 = base + (T1.length - 1) * tLead(FS) + 1.1 + FS * PT * 0.95;
          B.lines.forEach(function (L, li) {
            var gaps = L.segs.length - 1, last = li === B.lines.length - 1, sp = B.sp, cs = 0, x = bx, by = b0 + li * lead(FS);
            if (!last && gaps > 0) {
              var chars = L.segs.reduce(function (n, sg) { return n + sg.pcs.reduce(function (m, pc) { return m + pc.t.length; }, 0) + (sg.hy ? 1 : 0); }, 0);
              var extra = BW - L.nat, add = Math.min(extra / gaps, B.sp); sp += add; extra -= add * gaps;
              if (extra > 0) { cs = Math.min(0.05, extra / chars); extra -= cs * chars; }
              if (extra > 0) sp += extra / gaps;
            }
            var put = function (t, b) { font(FS, b ? 'bold' : 'normal', b ? pri : BODY); pdf.text(t, x, by, cs ? { charSpace: cs } : undefined); x += wordW(t) + cs * t.length; };
            L.segs.forEach(function (sg, si) {
              sg.pcs.forEach(function (pc) { put(pc.t, pc.b); });
              if (sg.hy) put('-', sg.pcs[sg.pcs.length - 1].b);
              if (si < gaps) x += sp;
            });
          });
        });
      })();

      /* ---------- page 2: inspection and handover ---------- */
      pdf.addPage(); header();
      y = heading('Vehicle inspection and handover report', 38.6);
      font(9, 'bold', INK); pdf.text('Customer inspection photos' + (P.customerAt ? '  ' : ''), M, 46.3);
      if (P.customerAt) { var tw = pdf.getTextWidth('Customer inspection photos  '); font(8, 'normal', MUTE); pdf.text('sent ' + when(P.customerAt), M + tw, 46.3); }
      var gap = 3.9, cwid = (CW - 3 * gap) / 4;
      var card = function (x, yy, h, pic, cap, sub) {
        pdf.setDrawColor(208, 208, 208); pdf.setLineWidth(0.3); pdf.setFillColor(255, 255, 255); pdf.roundedRect(x, yy, cwid, h, 1.5, 1.5, 'FD');
        var ih = h - (sub ? 11 : 8.4), iw = cwid - 3.4; pdf.setFillColor(236, 236, 236); pdf.rect(x + 1.7, yy + 1.7, iw, ih, 'F');
        var pc = coverOf(pic, iw, ih);
        if (pc) pdf.addImage(pc.data, 'JPEG', x + 1.7, yy + 1.7, iw, ih); else { font(7.5, 'bold', [150, 150, 150]); pdf.text('No photo', x + cwid / 2, yy + 1.7 + ih / 2 + 1, { align: 'center' }); }
        font(7.5, 'normal', [80, 80, 80]); pdf.text(cap, x + cwid / 2, yy + h - (sub ? 5.3 : 2.6), { align: 'center' });
        if (sub) { font(6.8, 'normal', MUTE); var sl = lines(sub, cwid - 3); pdf.text(sl[0] + (sl.length > 1 ? '…' : ''), x + cwid / 2, yy + h - 2.2, { align: 'center' }); }
      };
      var slots = Math.max(8, Math.ceil(cimg.length / 4) * 4), crow = slots / 4, ch = Math.min(59, (122.5 - (crow - 1) * 4.5) / crow);
      for (var s = 0; s < slots; s++) {
        var note = (P.customerNotes || [])[s];
        card(M + (s % 4) * (cwid + gap), 49.8 + Math.floor(s / 4) * (ch + 4.5), ch, cimg[s] || null, s < cimg.length ? 'Photo #' + (s + 1) : '', s < cimg.length && note ? note : '');
      }
      y = 49.8 + crow * ch + (crow - 1) * 4.5 + 8.4;
      font(9, 'bold', INK); pdf.text('Agent handover verification', M, y);
      if (ag && ag.at) { var tw2 = pdf.getTextWidth('Agent handover verification  '); font(8, 'normal', MUTE); pdf.text('done ' + when(ag.at), M + tw2, y); }
      var ay = y + 3.8, ah = Math.min(59, 249.9 - 4 - ay), km = ag && ag.km != null && ag.km !== '' ? Number(ag.km).toLocaleString('en-MY') + ' km' : '';
      [['Car handover', aimg[0]], ['Customer ID', aimg[1]], ['Driving licence', aimg[2]], ['Odometer', aimg[3], km]].forEach(function (a, n) { card(M + n * (cwid + gap), ay, ah, a[1] || null, a[0], a[2] || ''); });
      var ny = ay + ah + 5;
      var nt = ag ? (ag.note || 'No notes.') : 'The handover check is not done yet. This page fills in when it is done: download the agreement again then.';
      var nl = lines(nt, CW - 8), nh = Math.max(21, 12 + nl.length * 3.9);
      pdf.setFillColor(244, 245, 246); pdf.roundedRect(M, ny, CW, nh, 1.5, 1.5, 'F');
      font(8.5, 'bold', INK); pdf.text('Agent notes', M + 4, ny + 5.2); font(8.5, 'normal', BODY); pdf.text(nl, M + 4, ny + 10.4, { lineHeightFactor: 1.3 });

      /* ---------- page 3: terms (two columns, in a box) and both signatures ---------- */
      var terms = termList(), half = Math.ceil(terms.length / 2), TW = 84, LH = 3.2;
      var colX = [M + 10.5, M + 108], numX = [M + 9.6, M + 107.1];
      var item = function (n) { var t = terms[n]; if (!t) return null; var head = t[0] ? t[0] + '. ' : ''; font(7, 'normal', BODY); return { n: n + 1, head: head, ls: lines(head + t[1], TW - 2) }; };
      var drawItem = function (it, col, yy) {
        font(8.5, 'bold', pri); pdf.text(it.n + '.', numX[col], yy + 0.3, { align: 'right' });
        it.ls.forEach(function (l, k) {
          var ly = yy + k * LH;
          if (k === 0 && it.head && l.indexOf(it.head.trim()) === 0) { font(7, 'bold', INK); pdf.text(it.head.trim(), colX[col], ly); var hw = pdf.getTextWidth(it.head.trim()) + 0.9; font(7, 'normal', BODY); pdf.text(l.slice(it.head.length), colX[col] + hw, ly); }
          else { font(7, 'normal', BODY); pdf.text(l, colX[col], ly); }
        });
      };
      var newTermsPage = function (more) { pdf.addPage(); header(); heading(more ? 'Terms and conditions (continued)' : 'Terms and conditions', 38.6, false); return 41.4; };
      var boxTop = newTermsPage(false), ty = boxTop + 6.2, limit = 270;
      var closeBox = function (bottom) { pdf.setDrawColor(215, 215, 215); pdf.setLineWidth(0.3); pdf.roundedRect(M, boxTop, CW, bottom - boxTop, 2, 2, 'S'); };
      for (var r = 0; r < half; r++) {
        var L = item(r), R = item(r + half), rh = Math.max(L ? L.ls.length : 0, R ? R.ls.length : 0) * LH;
        if (ty + rh > limit) { closeBox(ty - 1.6); boxTop = newTermsPage(true); ty = boxTop + 6.2; }
        if (L) drawItem(L, 0, ty); if (R) drawItem(R, 1, ty);
        var sep = ty + rh - LH + 2.4;
        if (r < half - 1) { pdf.setDrawColor(235, 235, 235); pdf.setLineWidth(0.25); if (L) pdf.line(M + 5, sep, M + 96, sep); if (R) pdf.line(M + 102, sep, W - M - 4, sep); }
        ty = sep + 4.3;
      }
      var boxBottom = ty - 1; closeBox(boxBottom);
      var sy = boxBottom + 16;
      if (sy + 52 > 276) { pdf.addPage(); header(); sy = 44; }
      var halfW = 81.5, lx = [M, W - M - halfW], mid = function (i) { return lx[i] + halfW / 2; };
      var put = function (img, i) { if (!img) return false; var h = 15, w = h * img.w / img.h; if (w > halfW - 6) { w = halfW - 6; h = w * img.h / img.w; } pdf.addImage(img.data, 'PNG', mid(i) - w / 2, sy + 17 - h, w, h, 'sig' + i, 'FAST'); return true; };
      put(csig, 0);
      if (!put(sig, 1)) { pdf.setFont('times', 'italic'); pdf.setFontSize(22); pdf.setTextColor(25, 35, 90); pdf.text(P.signatureTyped || cu.name || '', mid(1), sy + 14, { align: 'center' }); }
      pdf.setDrawColor(170, 170, 170); pdf.setLineWidth(0.3); pdf.line(lx[0], sy + 19.5, lx[0] + halfW, sy + 19.5); pdf.line(lx[1], sy + 19.5, lx[1] + halfW, sy + 19.5);
      font(10, 'bold', INK); pdf.text('For ' + trading, mid(0), sy + 24, { align: 'center' }); pdf.text('Renter: ' + (cu.name || ''), mid(1), sy + 24, { align: 'center' });
      font(8, 'normal', BODY);
      if (P.companySigner) pdf.text(/\(/.test(P.companySigner) ? P.companySigner : P.companySigner + ' (Director)', mid(0), sy + 28, { align: 'center' });
      pdf.text(dmy(signedAt), mid(0), P.companySigner ? sy + 31.4 : sy + 28, { align: 'center' });
      pdf.text('Signed electronically on ' + when(signedAt), mid(1), sy + 28, { align: 'center' });
      pdf.text('IP address: ' + (P.signIp || 'not recorded'), mid(1), sy + 31.4, { align: 'center' });
      font(8, 'normal', BODY); pdf.text(lines('By signing, the Renter agrees to the terms of this agreement, and the Company agrees to rent the car described above to the Renter on these terms.', CW), M, sy + 44);

      /* ---------- every page: who signed and when, page number, governing law and contact ---------- */
      var n = pdf.getNumberOfPages(), contact = [co.phone, String(co.site || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, ''), co.email].filter(Boolean).join('   ·   ');
      for (var pg = 1; pg <= n; pg++) {
        pdf.setPage(pg);
        pdf.setDrawColor(70, 70, 70); pdf.setLineWidth(0.3); pdf.line(M, 279.6, W - M, 279.6);
        pdf.setFillColor(dark[0], dark[1], dark[2]); pdf.circle(M + 1.5, 282.1, 1.45, 'F');
        pdf.setDrawColor(255, 255, 255); pdf.setLineWidth(0.35); pdf.line(M + 0.85, 282.15, M + 1.35, 282.65); pdf.line(M + 1.35, 282.65, M + 2.2, 281.6);
        var fx = M + 4.4; font(8, 'normal', INK); pdf.text('Signed electronically by ', fx, 283); fx += pdf.getTextWidth('Signed electronically by') + 1.1;
        font(8, 'bold', INK); pdf.text(cu.name || '', fx, 283); fx += pdf.getTextWidth(cu.name || '') + 1.3;
        font(8, 'normal', INK); pdf.text('on ' + when(signedAt), fx, 283);
        font(8, 'bold', INK); pdf.text(b.code + ' · Page ' + pg + ' of ' + n, W - M, 283, { align: 'right' });
        pdf.setDrawColor(200, 200, 200); pdf.setLineWidth(0.25); pdf.line(M, 285.6, W - M, 285.6);
        font(7, 'normal', MUTE); pdf.text('Governing law: ' + country.replace(/^the /, 'The '), M, 289.4); if (contact) pdf.text(contact, W - M, 289.4, { align: 'right' });
      }
      return pdf.output('blob');
    });
  }
  function pdfScreen() {
    var b = D.booking;
    if (b.resign) return '<div class="bk-center">' + brand() + '<h1>Please sign again</h1><p>Booking ' + esc(b.code) + ' was changed after you signed. Check the new details and sign again, then you can download the new agreement.</p><a class="bf-p" style="text-decoration:none" href="' + esc(location.pathname.replace(/\/download\/?$/, '') + location.search) + '">Open the booking form</a></div>';
    if (!b.submitted) return '<div class="bk-center">' + brand() + '<h1>Form Not Submitted</h1><p>This booking form has not been submitted yet. PDF download is only available after the form is completed.</p><a class="bf-p" style="text-decoration:none" href="' + esc(location.pathname.replace(/\/download\/?$/, '') + location.search) + '">Complete Booking Form</a></div>';
    if (S.pdfErr) return '<div class="bk-center">' + brand() + '<h1>Could not make the PDF</h1><div class="bk-err">' + esc(S.pdfErr) + '</div><button type="button" class="bf-p" data-a="pdfagain">Try again</button></div>';
    if (!S.pdfUrl) return '<div class="bk-center">' + brand() + '<div class="bk-spin"></div><h1>Car rental agreement</h1><p>Preparing your PDF…</p></div>';
    return '<div class="bk-center">' + brand() + '<div class="bf-tick" style="width:64px;height:64px;border-radius:50%;background:#1E8E46;display:grid;place-items:center"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div><h1>Download Complete!</h1><p>Your rental agreement PDF has been downloaded.</p>' +
      '<a class="bf-p" style="text-decoration:none" href="' + S.pdfUrl + '" download="rental-agreement-' + esc(b.code) + '.pdf">Download again</a><a class="bf-s" style="text-decoration:none" href="' + esc(location.pathname.replace(/\/download\/?$/, '') + location.search) + '">View Booking Details</a></div>';
  }
  function loadJsPdf() {
    return window.jspdf ? Promise.resolve() : new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = '/m/js/vendor/jspdf-2.5.1.umd.min.js'; sc.onload = res; sc.onerror = function () { rej(new Error('No internet connection.')); }; document.head.appendChild(sc); });
  }
  function saveBlob(blob) { S.pdfUrl = URL.createObjectURL(blob); var a = document.createElement('a'); a.href = S.pdfUrl; a.download = 'rental-agreement-' + D.booking.code + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); }
  function buildPdf() {
    S.pdfErr = ''; S.pdfUrl = ''; draw();
    loadJsPdf().then(makePdf).then(function (blob) { saveBlob(blob); draw(); }).catch(function (e) { S.pdfErr = (e && e.message) || 'Please try again.'; draw(); });
  }
  /* right after signing: the signed agreement downloads by itself, as on the original form (the button stays for phones that block it) */
  function autoPdf() {
    S.pdfState = 'making'; S.pdfUrl = ''; draw();
    Promise.all([api({ op: 'get', kind: 'pdf' }), loadJsPdf()]).then(function (r) {
      var d = r[0]; if (!d.pdf) throw new Error('not ready');
      D.pdf = d.pdf; if (d.car && d.car.roadTax) D.car.roadTax = d.car.roadTax; if (d.booking) D.booking.submittedAt = d.booking.submittedAt || D.booking.submittedAt;
      return makePdf();
    }).then(function (blob) { saveBlob(blob); S.pdfState = 'done'; if (S.screen === 6) draw(); })
      .catch(function () { S.pdfState = 'err'; if (S.screen === 6) draw(); });
  }

  /* =================== drawing and taps =================== */
  function draw(top) {
    var h = KIND === 'form' ? formScreen() : KIND === 'customer' ? customerScreen() : KIND === 'agent' ? agentScreen() : pdfScreen();
    app.innerHTML = '<div class="bf">' + h + '<div class="bk-foot">' + esc(D.company.name) + ' · powered by Orbique FMS</div></div>';
    if (KIND === 'form' && S.screen === 5 && S.sigMode === 'draw') bindPad();
    var ty = document.getElementById('typed'); if (ty) ty.oninput = function () { S.typed = ty.value; var pv = document.getElementById('typedpv'); if (pv) pv.innerHTML = ty.value.trim() ? esc(ty.value) : '<span>Your signature appears here</span>'; };
    var km = document.getElementById('km'); if (km) km.oninput = function () { S.km = km.value.replace(/[^\d]/g, ''); };
    var an = document.getElementById('anote'); if (an) an.oninput = function () { S.note = an.value; };
    Array.prototype.forEach.call(app.querySelectorAll('[data-note]'), function (el) { el.oninput = function () { var s = S.shots.filter(function (x) { return x.id === el.dataset.note; })[0]; if (s) s.note = el.value; }; });
    if (top) window.scrollTo(0, 0);
    var e = app.querySelector('.bf-f .bad') || app.querySelector('.bk-err'); if (e && !top) e.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  app.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-go],[data-a],[data-id],[data-sm],[data-shot],[data-rm],[data-slot]'); if (!t) return;
    if (t.dataset.slot != null) { S.slot = t.dataset.slot || null; S.err = ''; return draw(); }
    if (t.dataset.go != null) { S.err = ''; if (S.screen === 3) { readDetails(); S.fieldErr = null; } S.screen = +t.dataset.go; return draw(true); }
    if (t.dataset.id) { S.idType = t.dataset.id; S.slot = null; S.err = ''; return draw(); }
    if (t.dataset.sm) { S.sigMode = t.dataset.sm; if (S.sigMode === 'type' && !S.typed) S.typed = D.customer.name || ''; S.err = ''; return draw(); }
    if (t.dataset.rm) { S.shots = S.shots.filter(function (s) { return s.id !== t.dataset.rm; }); return draw(); }
    if (t.dataset.shot) {
      var id = t.dataset.shot, set = function (v) {
        if (KIND === 'form') S.docs[id] = v; else if (KIND === 'agent') S.aShots[id] = v;
        else { var s = S.shots.filter(function (x) { return x.id === id; })[0]; if (s) s.val = v; }
      }, old = KIND === 'form' ? S.docs[id] : KIND === 'agent' ? S.aShots[id] : (S.shots.filter(function (x) { return x.id === id; })[0] || {}).val;
      return pickPhoto(KIND === 'form' ? id : KIND === 'agent' ? 'agent-' + id : 'car-' + id, function (err, v) { if (err) { set(old); S.err = /too big|too large|413/i.test(err.message) ? 'That PDF is too large. Take a photo of the document instead.' : err.message; } else { set(v); if (!v.busy) { S.err = ''; if (S.slot === id) S.slot = null; } } draw(); }, { pdf: KIND === 'form' && !t.dataset.cam, camera: KIND !== 'form' || !!t.dataset.cam });
    }
    var a = t.dataset.a;
    if (a === 'details') { var er = readDetails(); S.err = er; if (!er) S.screen = 4; return draw(!er); }
    if (a === 'todocs') { S.docsTried = true; if (docsMissing()) return draw(); S.screen = 5; return draw(true); }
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
  center('<div class="bk-spin"></div><p>' + (KIND === 'form' ? 'Loading your booking…' : 'Opening…') + '</p>');
  api({ op: 'get' }).then(function (d) {
    D = d; if (d.company && d.company.tz) { try { new Intl.DateTimeFormat('en-GB', { timeZone: d.company.tz }); TZ = d.company.tz; } catch (e) { } } colours();   /* times in the company's own time zone */
    if (KIND === 'form' && D.customer.nationality && !/malaysia/i.test(D.customer.nationality)) S.idType = 'pp';
    if (KIND === 'agent' && navigator.geolocation) navigator.geolocation.getCurrentPosition(function (p) { S.gps = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }; if (!S.busy) draw(); }, function () {}, { enableHighAccuracy: true, timeout: 15000 });
    draw();
    if (KIND === 'pdf' && D.booking.submitted) buildPdf();
  }).catch(function (e) { center(KIND === 'form' && !/internet/i.test(e.message) ? '<h1>We couldn’t open this booking</h1><p>Check the link you were sent, or message us and we’ll help.</p>' : '<h1>We could not open this page</h1><p>' + esc(e.message) + '</p>'); });
})();

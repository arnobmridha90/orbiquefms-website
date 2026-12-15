/* ---------------- ID PHOTO: place it in the frame, then read it (shared by the phone app and the computer app) ----------------
   IdCrop.open({src (data URL or URL), kind: 'ic' | 'passport' | 'licence', title, read: true, onDone(result), onCancel()})
     A full-screen editor: drag the photo with one finger (or the mouse), pinch to zoom and turn it with two fingers
     (mouse wheel zooms, Shift + wheel turns), buttons turn it 90 degrees, sliders zoom and straighten it. The card must
     fill the frame so its writing can be read. Done crops it and (read: true) reads the writing in this browser.
     result = {dataUrl (the cropped JPEG), kind, fields: {name, ic, passport, nationality, licenceNo, licenceExp (YYYY-MM-DD),
       dob, expiry, sex}, found: ['name', ...], text (everything read), note}
   IdRead.read(canvasOrDataUrl, kind, onProgress(0..1)) -> Promise<{fields, found, text}>  (Tesseract, loaded on first use from
     /m/js/vendor/tesseract/, nothing is sent anywhere)
   IdRead.parse(text, kind) -> {fields, found}  (only the reading of the words, for tests)
   No other file is needed: no globals of either app are used. */
var IdRead = (function () {
  var BASE = (window.FMS_VENDOR || '/m/js/vendor/') + 'tesseract/';
  var worker = null, loading = null, progressFn = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (window.Tesseract) { res(); return; }
      var s = document.createElement('script'); s.src = src; s.onload = function () { res(); }; s.onerror = function () { rej(new Error('Could not load the reader. Check the internet connection.')); };
      document.head.appendChild(s);
    });
  }
  function getWorker() {
    if (worker) return Promise.resolve(worker);
    if (loading) return loading;
    loading = loadScript(BASE + 'tesseract.min.js').then(function () {
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: BASE + 'worker.min.js', corePath: BASE, langPath: BASE, gzip: true, cacheMethod: 'write',
        logger: function (m) { if (progressFn && m && typeof m.progress === 'number') progressFn(m.status === 'recognizing text' ? .35 + m.progress * .65 : m.progress * .35, m.status); }
      });
    }).then(function (w) { worker = w; loading = null; return w; }, function (e) { loading = null; throw e; });
    return loading;
  }

  var NAT = { MYS: 'Malaysian', SGP: 'Singaporean', IDN: 'Indonesian', BRN: 'Bruneian', THA: 'Thai', PHL: 'Filipino', VNM: 'Vietnamese', CHN: 'Chinese', IND: 'Indian', BGD: 'Bangladeshi', PAK: 'Pakistani',
    JPN: 'Japanese', KOR: 'South Korean', AUS: 'Australian', GBR: 'British', USA: 'American', NZL: 'New Zealander', CAN: 'Canadian', FRA: 'French', DEU: 'German', D: 'German', NLD: 'Dutch', ITA: 'Italian', ESP: 'Spanish',
    RUS: 'Russian', SAU: 'Saudi', ARE: 'Emirati', EGY: 'Egyptian', NPL: 'Nepalese', LKA: 'Sri Lankan', MMR: 'Burmese', KHM: 'Cambodian', LAO: 'Laotian', TWN: 'Taiwanese', HKG: 'Chinese', IRN: 'Iranian', IRQ: 'Iraqi',
    TUR: 'Turkish', YEM: 'Yemenite', JOR: 'Jordanian', NGA: 'Nigerian', KEN: 'Kenyan', ZAF: 'South African', BRA: 'Brazilian', MEX: 'Mexican', IRL: 'Irish', SWE: 'Swedish', NOR: 'Norwegian', DNK: 'Danish', FIN: 'Finnish',
    CHE: 'Swiss', AUT: 'Austrian', BEL: 'Belgian', POL: 'Polish', PRT: 'Portuguese', UKR: 'Ukrainian', KAZ: 'Kazakhstani', UZB: 'Uzbekistani', AFG: 'Afghan', MDV: 'Maldivian', OMN: 'Omani', QAT: 'Qatari', KWT: 'Kuwaiti', BHR: 'Bahraini' };
  var NOT_NAME = /\b(MALAYSIA|KAD|PENGENALAN|IDENTITY|IDENTITI|CARD|MYKAD|WARGANEGARA|WARGA|LELAKI|PEREMPUAN|ISLAM|BUDDHA|KRISTIAN|HINDU|JALAN|JLN|TAMAN|TMN|LORONG|LRG|KAMPUNG|KG|PERSIARAN|LEBUH|BANDAR|NO|BLOK|LOT|APARTMENT|KUALA|LUMPUR|SELANGOR|JOHOR|PERAK|PAHANG|KEDAH|SABAH|SARAWAK|MELAKA|PENANG|PULAU|PINANG|NEGERI|SEMBILAN|TERENGGANU|KELANTAN|PERLIS|PUTRAJAYA|LABUAN|LESEN|MEMANDU|DRIVING|LICEN[CS]E|KELAS|CLASS|TEMPOH|VALIDITY|NAMA|NAME|ALAMAT|ADDRESS|NEGARA|KEWARGANEGARAAN|NATIONALITY|JPJ|PASSPORT|PASPORT|REPUBLIC|ROAD|TRANSPORT|DEPARTMENT|JABATAN|PENGANGKUTAN|JALAN|GDL|PSV|CDL|TARIKH|DATE|SAH|HINGGA|KENDERAAN)\b/;
  function cleanLine(l) { return String(l || '').replace(/[|_~`"“”‘’]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function nameLike(l) {
    var t = cleanLine(l).replace(/[^A-Za-z@\/' .-]/g, '').trim(); if (t.length < 4) return '';
    if (/\d/.test(l)) return ''; if (l.replace(/[^A-Z]/g, '').length < l.replace(/[^A-Za-z]/g, '').length * .8) return '';
    if (NOT_NAME.test(t.toUpperCase())) return ''; if (t.split(/\s+/).length < 2 && !/^(BIN|BINTI|A\/L|A\/P)\b/.test(t)) return t.length >= 5 ? t : '';
    return t;
  }
  function title(n) { return String(n || '').toLowerCase().split(/\s+/).filter(Boolean).map(function (w) { if (w === 'a/l' || w === 'a/p') return w.toUpperCase(); if (w === 'bin' || w === 'binti' || w === 'binte') return w; if (w === '@') return w; return w.charAt(0).toUpperCase() + w.slice(1); }).join(' '); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function dates(text) {
    var out = [], re = /\b(\d{1,2})\s?[\/.-]\s?(\d{1,2})\s?[\/.-]\s?(\d{4}|\d{2})\b/g, m;
    while ((m = re.exec(text))) { var y = +m[3]; if (y < 100) y += 2000; var mo = +m[2], d = +m[1]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 1930 && y < 2100) out.push(ymd(y, mo, d)); }
    var MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, MEI: 5, JUN: 6, JUL: 7, AUG: 8, OGO: 8, SEP: 9, OCT: 10, OKT: 10, NOV: 11, DEC: 12, DIS: 12 };
    var re2 = /\b(\d{1,2})\s?(JAN|FEB|MAR|APR|MAY|MEI|JUN|JUL|AUG|OGO|SEP|OCT|OKT|NOV|DEC|DIS)[A-Z]*\s?(\d{4})\b/gi;
    while ((m = re2.exec(text))) out.push(ymd(+m[3], MON[m[2].toUpperCase()], +m[1]));
    return out;
  }
  /* passport machine-readable lines (the two lines of <<<< at the bottom) */
  function mrz(text) {
    var lines = text.split(/\n/).map(function (l) { return l.toUpperCase().replace(/[«‹]/g, '<').replace(/\s+/g, '').replace(/[^A-Z0-9<]/g, ''); }).filter(function (l) { return l.length >= 30 && (l.match(/</g) || []).length >= 3; });
    var l1 = null, l2 = null;
    for (var i = 0; i < lines.length; i++) { if (/^P[A-Z<]/.test(lines[i]) && lines[i].indexOf('<<') > 0) { l1 = lines[i]; l2 = lines[i + 1] || null; break; } }
    if (!l1) { l2 = lines.filter(function (l) { return /^[A-Z0-9<]{9}\d[A-Z<]{3}\d{6}/.test(l); })[0] || null; }
    if (!l1 && !l2) return null;
    var f = {};
    if (l1) {
      var nat1 = l1.slice(2, 5).replace(/</g, ''), names = l1.slice(5).split('<<'), sur = (names[0] || '').replace(/</g, ' ').trim(), giv = (names[1] || '').replace(/</g, ' ').replace(/\s+/g, ' ').trim();
      giv = giv.replace(/\s*[KC]{3,}.*$/, '').trim(); /* a misread run of '<' */
      if (sur || giv) f.name = title((giv ? giv + ' ' : '') + sur);
      if (NAT[nat1]) f.nationality = NAT[nat1];
    }
    if (l2) {
      var no = l2.slice(0, 9).replace(/</g, ''), nat2 = l2.slice(10, 13).replace(/</g, ''), dob = l2.slice(13, 19), sex = l2.charAt(20), exp = l2.slice(21, 27);
      if (/^[A-Z0-9]{6,9}$/.test(no)) f.passport = no.replace(/O(?=\d)/g, '0');
      if (NAT[nat2]) f.nationality = NAT[nat2];
      var yy = function (s, future) { if (!/^\d{6}$/.test(s)) return ''; var y = +s.slice(0, 2), m = +s.slice(2, 4), d = +s.slice(4, 6); if (m < 1 || m > 12 || d < 1 || d > 31) return ''; var now = new Date().getFullYear() % 100; y += future ? 2000 : (y > now ? 1900 : 2000); return ymd(y, m, d); };
      f.dob = yy(dob, false); f.expiry = yy(exp, true); if (sex === 'M' || sex === 'F') f.sex = sex;
    }
    return f;
  }
  function parse(text, kind) {
    text = String(text || ''); var up = text.toUpperCase(), lines = up.split(/\n/).map(cleanLine).filter(Boolean), f = {};
    var mz = mrz(text); if (mz && (mz.passport || mz.name)) { kind = 'passport'; Object.assign(f, mz); }
    /* a Malaysian IC number: 900101-14-5521 (the dashes are often misread) */
    var icm = up.replace(/[OQ](?=\d)/g, '0').match(/\b(\d{6})\s?[-–—~.]?\s?(\d{2})\s?[-–—~.]?\s?(\d{4})\b/);
    if (icm && kind !== 'passport') { var mm = +icm[1].slice(2, 4), dd = +icm[1].slice(4, 6); if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) f.ic = icm[1] + '-' + icm[2] + '-' + icm[3]; }
    if (kind === 'ic' && f.ic) f.nationality = 'Malaysian';
    if (!f.name) {
      /* the name: after a NAMA / NAME label, or the first name-like line after the IC number */
      var at = -1;
      lines.forEach(function (l, k) { if (at < 0 && /\b(NAMA|NAME)\b/.test(l)) at = k; });
      var start = at >= 0 ? at : (function () { var k0 = -1; lines.forEach(function (l, k) { if (k0 < 0 && /\d{6}\s?[-–—~.]?\s?\d{2}\s?[-–—~.]?\s?\d{4}/.test(l)) k0 = k; }); return k0; })();
      var labelRest = at >= 0 ? nameLike(lines[at].replace(/^.*\b(NAMA|NAME)\b\s*[\/:]?\s*(NAME\b)?\s*[:.]?/, '')) : '';
      var nm = labelRest ? [labelRest] : [];
      for (var k = Math.max(0, start + 1); k < lines.length && nm.length < 2; k++) {
        var n1 = nameLike(lines[k]);
        if (n1) { nm.push(n1); continue; }
        if (nm.length) break;
        if (k - start > 3) break;
      }
      if (!nm.length) { for (var j = 0; j < lines.length; j++) { var n2 = nameLike(lines[j]); if (n2 && n2.split(' ').length >= 2) { nm.push(n2); break; } } }
      if (nm.length) f.name = title(nm.join(' '));
    }
    if (kind === 'licence') {
      var ds = dates(up).sort(); if (ds.length) f.licenceExp = ds[ds.length - 1];
      var lm = up.match(/\b(?:NO\.?\s*LESEN|LICEN[CS]E\s*NO\.?|NO\.?\s*LICEN[CS]E)\s*[:.]?\s*([A-Z0-9-]{6,14})/);
      if (lm) f.licenceNo = lm[1].replace(/-/g, '');
      else if (f.ic) f.licenceNo = f.ic.replace(/-/g, ''); /* a Malaysian licence carries the IC number */
      else { var any = up.match(/\b([A-Z]?\d{7,12})\b/); if (any) f.licenceNo = any[1]; }
    }
    if (kind === 'passport' && !f.expiry) { var pd = dates(up).sort(); if (pd.length) f.expiry = pd[pd.length - 1]; }
    var found = []; ['name', 'ic', 'passport', 'nationality', 'licenceNo', 'licenceExp'].forEach(function (k) { if (f[k]) found.push(k); });
    return { fields: f, found: found, kind: kind };
  }
  function read(src, kind, onProgress) {
    progressFn = onProgress || null;
    return getWorker().then(function (w) {
      if (onProgress) onProgress(.35, 'reading');
      return w.recognize(src);
    }).then(function (r) {
      progressFn = null;
      var text = r && r.data ? r.data.text : '';
      var out = parse(text, kind); out.text = text; out.confidence = r && r.data ? r.data.confidence : 0;
      return out;
    }, function (e) { progressFn = null; throw e; });
  }
  return { read: read, parse: parse, warm: function () { getWorker().catch(function () {}); } };
})();

var IdCrop = (function () {
  var RATIO = { ic: 85.6 / 54, licence: 85.6 / 54, passport: 125 / 88 };
  var KINDS = [['ic', 'IC / MyKad'], ['passport', 'Passport'], ['licence', 'Driving licence']];
  var LABEL = { name: 'name', ic: 'IC number', passport: 'passport number', nationality: 'nationality', licenceNo: 'licence number', licenceExp: 'licence expiry' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var SV = function (p, w) { return '<svg viewBox="0 0 24 24" width="' + (w || 22) + '" height="' + (w || 22) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>'; };
  var IC = {
    x: SV('<path d="M6 6l12 12M18 6L6 18"/>'), rl: SV('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'), rr: SV('<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
    fit: SV('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/>'), zi: SV('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6M11 8v6"/>', 18),
    zo: SV('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/>', 18), tilt: SV('<path d="M4 18L20 6"/><path d="M4 18h16"/>', 18), ok: SV('<path d="M5 12l5 5L20 7"/>'), cam: SV('<path d="M5 7h1a2 2 0 0 0 2-2 1 1 0 0 1 1-1h6a1 1 0 0 1 1 1 2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/>', 18)
  };

  function open(o) {
    o = o || {};
    var kind = RATIO[o.kind] ? o.kind : 'ic';
    var root = document.createElement('div'); root.className = 'idc2'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
    root.innerHTML =
      '<div class="idc2-top"><button type="button" class="idc2-ib" data-a="cancel" aria-label="Close">' + IC.x + '</button><div class="idc2-tt"><b>' + esc(o.title || 'Place the card in the frame') + '</b><small>Drag to move, pinch or scroll to zoom, two fingers to turn</small></div></div>' +
      '<div class="idc2-kinds">' + KINDS.map(function (k) { return '<button type="button" class="idc2-kind' + (k[0] === kind ? ' on' : '') + '" data-kind="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>' +
      '<div class="idc2-stage"><img class="idc2-img" alt="" draggable="false"><div class="idc2-frame"><i></i><i></i><i></i><i></i><span class="idc2-g1"></span><span class="idc2-g2"></span></div><div class="idc2-tip">Fill the frame with the card, writing the right way up</div></div>' +
      '<div class="idc2-tools">' +
        '<button type="button" class="idc2-tool" data-a="rl" aria-label="Turn left">' + IC.rl + '<span>Turn left</span></button>' +
        '<button type="button" class="idc2-tool" data-a="rr" aria-label="Turn right">' + IC.rr + '<span>Turn right</span></button>' +
        '<button type="button" class="idc2-tool" data-a="fit" aria-label="Fill the frame">' + IC.fit + '<span>Fill frame</span></button>' +
        (o.retake ? '<button type="button" class="idc2-tool" data-a="retake" aria-label="Another photo">' + IC.cam + '<span>Other photo</span></button>' : '') +
      '</div>' +
      '<div class="idc2-sl"><label>' + IC.zo + '<input type="range" min="0" max="1000" value="500" data-sl="zoom" aria-label="Zoom">' + IC.zi + '</label>' +
        '<label>' + IC.tilt + '<input type="range" min="-450" max="450" value="0" data-sl="tilt" aria-label="Straighten"><span class="idc2-deg">0°</span></label></div>' +
      '<div class="idc2-read" hidden></div>' +
      '<div class="idc2-foot"><button type="button" class="idc2-btn o" data-a="cancel">Cancel</button><button type="button" class="idc2-btn c" data-a="done">' + IC.ok + (o.read === false ? 'Use this' : 'Use and read it') + '</button></div>';
    document.body.appendChild(root);
    requestAnimationFrame(function () { root.classList.add('in'); });
    var stage = root.querySelector('.idc2-stage'), img = root.querySelector('.idc2-img'), frame = root.querySelector('.idc2-frame'), zoomSl = root.querySelector('[data-sl="zoom"]'), tiltSl = root.querySelector('[data-sl="tilt"]'), deg = root.querySelector('.idc2-deg');
    var st = { s: 1, rot: 0, tx: 0, ty: 0, iw: 1, ih: 1, W: 1, H: 1, fw: 1, fh: 1, minS: .05, maxS: 8, base: 0, fine: 0, busy: false };
    function layout() {
      st.W = stage.clientWidth; st.H = stage.clientHeight;
      var r = RATIO[kind], fw = Math.min(st.W - 28, (st.H - 28) * r); st.fw = fw; st.fh = fw / r;
      frame.style.width = fw + 'px'; frame.style.height = st.fh + 'px'; frame.style.left = (st.W - fw) / 2 + 'px'; frame.style.top = (st.H - st.fh) / 2 + 'px';
      img.style.left = (st.W / 2 - st.iw / 2) + 'px'; img.style.top = (st.H / 2 - st.ih / 2) + 'px';
    }
    function cover() {
      var turned = Math.abs(Math.round(st.rot / 90)) % 2 === 1, w = turned ? st.ih : st.iw, h = turned ? st.iw : st.ih;
      return Math.max(st.fw / w, st.fh / h);
    }
    function paint() {
      img.style.transform = 'translate(' + st.tx + 'px,' + st.ty + 'px) rotate(' + st.rot + 'deg) scale(' + st.s + ')';
      var c = cover(); st.minS = c * .25; st.maxS = c * 6;
      zoomSl.value = Math.round(1000 * Math.log(st.s / st.minS) / Math.log(st.maxS / st.minS));
      var f = st.rot - st.base; deg.textContent = (Math.round(f * 10) / 10) + '°'; tiltSl.value = Math.round(Math.max(-45, Math.min(45, f)) * 10);
    }
    function fill() { st.s = cover(); st.tx = 0; st.ty = 0; paint(); }
    function loadSrc(src) {
      img.onload = function () {
        st.iw = img.naturalWidth; st.ih = img.naturalHeight; img.style.width = st.iw + 'px'; img.style.height = st.ih + 'px';
        layout();
        /* a tall photo of a wide card: start turned, so the card lies the way the frame does */
        st.base = 0; st.rot = 0; if (st.ih > st.iw * 1.15 && RATIO[kind] > 1) { st.base = -90; st.rot = -90; }
        fill();
      };
      img.src = src;
    }
    loadSrc(o.src);
    var onResize = function () { layout(); paint(); };
    window.addEventListener('resize', onResize);

    /* ----- gestures ----- */
    var pts = {}, g = null;
    function snap() { var ids = Object.keys(pts); if (ids.length === 1) { var p = pts[ids[0]]; g = { n: 1, x: p.x, y: p.y, tx: st.tx, ty: st.ty }; } else if (ids.length >= 2) { var a = pts[ids[0]], b = pts[ids[1]]; g = { n: 2, d: Math.hypot(b.x - a.x, b.y - a.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, s: st.s, rot: st.rot, tx: st.tx, ty: st.ty }; } else g = null; }
    stage.addEventListener('pointerdown', function (e) { if (st.busy) return; pts[e.pointerId] = { x: e.clientX, y: e.clientY }; try { stage.setPointerCapture(e.pointerId); } catch (x) {} snap(); e.preventDefault(); });
    stage.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !g) return; pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (g.n === 1 && ids.length === 1) { st.tx = g.tx + (e.clientX - g.x); st.ty = g.ty + (e.clientY - g.y); }
      else if (ids.length >= 2) {
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, ang = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        st.s = Math.max(st.minS, Math.min(st.maxS, g.s * d / g.d)); st.rot = g.rot + (ang - g.ang) * 180 / Math.PI; st.tx = g.tx + (mx - g.mx); st.ty = g.ty + (my - g.my);
      }
      paint(); e.preventDefault();
    });
    var up = function (e) { delete pts[e.pointerId]; snap(); };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', function (e) {
      e.preventDefault(); if (st.busy) return;
      if (e.shiftKey) { st.rot += (e.deltaY > 0 ? 1 : -1) * .5; paint(); return; }
      var k = Math.exp(-e.deltaY * .0015), r = stage.getBoundingClientRect(), px = e.clientX - r.left - st.W / 2, py = e.clientY - r.top - st.H / 2;
      var ns = Math.max(st.minS, Math.min(st.maxS, st.s * k)); k = ns / st.s;
      /* zoom around the mouse */
      st.tx = px - (px - st.tx) * k; st.ty = py - (py - st.ty) * k; st.s = ns; paint();
    }, { passive: false });
    zoomSl.addEventListener('input', function () { var t = +zoomSl.value / 1000; st.s = st.minS * Math.pow(st.maxS / st.minS, t); paint(); });
    tiltSl.addEventListener('input', function () { st.rot = st.base + (+tiltSl.value / 10); paint(); });
    /* arrow keys move, + and - zoom */
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
      if (e.target.tagName === 'INPUT') return;
      var step = e.shiftKey ? 20 : 6;
      if (e.key === 'ArrowLeft') st.tx -= step; else if (e.key === 'ArrowRight') st.tx += step; else if (e.key === 'ArrowUp') st.ty -= step; else if (e.key === 'ArrowDown') st.ty += step;
      else if (e.key === '+' || e.key === '=') st.s = Math.min(st.maxS, st.s * 1.08); else if (e.key === '-') st.s = Math.max(st.minS, st.s / 1.08); else return;
      e.preventDefault(); paint();
    });

    function crop(outW) {
      var r = RATIO[kind], cw = outW || 1400, ch = Math.round(cw / r), k = cw / st.fw;
      var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch);
      cx.imageSmoothingQuality = 'high';
      cx.translate(cw / 2 + st.tx * k, ch / 2 + st.ty * k); cx.rotate(st.rot * Math.PI / 180); cx.scale(st.s * k, st.s * k);
      cx.drawImage(img, -st.iw / 2, -st.ih / 2);
      return cv;
    }
    var readBox = root.querySelector('.idc2-read'), doneBtn = root.querySelector('[data-a="done"]');
    function finish(res) { close(); if (o.onDone) o.onDone(res); }
    function done() {
      if (st.busy) return;
      var cv = crop(1400), dataUrl = cv.toDataURL('image/jpeg', .86);
      if (o.read === false) { finish({ dataUrl: dataUrl, kind: kind, fields: {}, found: [], text: '' }); return; }
      st.busy = true; root.classList.add('busy'); doneBtn.disabled = true;
      readBox.hidden = false; readBox.innerHTML = '<div class="idc2-bar"><i style="width:4%"></i></div><span>Reading the card… the first time takes a few seconds</span>';
      var bar = readBox.querySelector('i');
      IdRead.read(cv, kind, function (p) { bar.style.width = Math.max(4, Math.round(p * 100)) + '%'; }).then(function (r) {
        var res = { dataUrl: dataUrl, kind: r.kind || kind, fields: r.fields, found: r.found, text: r.text, confidence: r.confidence };
        if (!r.found.length) {
          st.busy = false; root.classList.remove('busy'); doneBtn.disabled = false;
          readBox.innerHTML = '<b>Nothing could be read.</b><span>Zoom in so the card fills the frame and the writing is sharp, then try again. Or keep the photo and type the details.</span><div class="idc2-ra"><button type="button" class="idc2-btn o sm" data-a="keep">Keep the photo only</button></div>';
          readBox.querySelector('[data-a="keep"]').onclick = function () { res.note = 'Nothing could be read'; finish(res); };
          return;
        }
        res.note = 'Read: ' + r.found.map(function (k) { return LABEL[k]; }).join(', ');
        finish(res);
      }, function (e) {
        st.busy = false; root.classList.remove('busy'); doneBtn.disabled = false;
        readBox.innerHTML = '<b>' + esc(e && e.message || 'Could not read the card.') + '</b><div class="idc2-ra"><button type="button" class="idc2-btn o sm" data-a="keep">Keep the photo only</button></div>';
        readBox.querySelector('[data-a="keep"]').onclick = function () { finish({ dataUrl: dataUrl, kind: kind, fields: {}, found: [], text: '', note: 'Not read' }); };
      });
    }
    function close() { window.removeEventListener('resize', onResize); root.classList.remove('in'); setTimeout(function () { root.remove(); }, 200); }
    function cancel() { if (st.busy) return; close(); if (o.onCancel) o.onCancel(); }
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a],[data-kind]'); if (!b || st.busy) return;
      if (b.hasAttribute('data-kind')) { kind = b.getAttribute('data-kind'); [].forEach.call(root.querySelectorAll('[data-kind]'), function (x) { x.classList.toggle('on', x === b); }); layout(); fill(); return; }
      var a = b.getAttribute('data-a');
      if (a === 'cancel') cancel();
      else if (a === 'done') done();
      else if (a === 'rl' || a === 'rr') { st.rot += a === 'rl' ? -90 : 90; st.base += a === 'rl' ? -90 : 90; st.s = Math.max(st.s, cover() * .5); paint(); }
      else if (a === 'fit') { st.rot = st.base; fill(); }
      else if (a === 'retake' && o.retake) { o.retake().then(function (src) { if (src) loadSrc(src); }, function () {}); }
    });
    root.tabIndex = -1; setTimeout(function () { try { root.focus({ preventScroll: true }); } catch (e) {} }, 50);
    /* start loading the reader while they line up the card */
    if (o.read !== false) setTimeout(function () { IdRead.warm(); }, 400);
    return { close: close };
  }
  return { open: open, RATIO: RATIO };
})();

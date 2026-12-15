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
      if (nm.length) f.name = title(fixName(nm.join(' ')));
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
  /* ---------- better pictures for the reader ---------- */
  /* a part of the card (fractions of its width and height), made bigger, grey, with the contrast stretched;
     bin: black and white (Otsu), which removes the patterned background of a MyKad */
  function prep(src, box, outW, bin) {
    box = box || [0, 0, 1, 1];
    var sw = src.width * (box[2] - box[0]), sh = src.height * (box[3] - box[1]), w = Math.round(outW || Math.max(1600, sw)), h = Math.max(1, Math.round(w * sh / sw));
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
    cx.drawImage(src, src.width * box[0], src.height * box[1], sw, sh, 0, 0, w, h);
    var im = cx.getImageData(0, 0, w, h), d = im.data, n = w * h, g = new Uint8ClampedArray(n), hist = new Array(256).fill(0), i;
    for (i = 0; i < n; i++) { var v = Math.round(d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114); g[i] = v; hist[v]++; }
    /* stretch: the darkest 1% to black, the lightest 1% to white */
    var lo = 0, hi = 255, acc = 0; for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * .01) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * .01) { hi = i; break; } }
    var span = Math.max(1, hi - lo), hist2 = new Array(256).fill(0);
    for (i = 0; i < n; i++) { var s = Math.max(0, Math.min(255, Math.round((g[i] - lo) * 255 / span))); g[i] = s; hist2[s]++; }
    var t = -1;
    if (bin) { /* Otsu's threshold */
      var sum = 0, sumB = 0, wB = 0, best = 0; for (i = 0; i < 256; i++) sum += i * hist2[i];
      for (i = 0; i < 256; i++) { wB += hist2[i]; if (!wB) continue; var wF = n - wB; if (!wF) break; sumB += i * hist2[i]; var mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) * (mB - mF); if (between > best) { best = between; t = i; } }
    }
    for (i = 0; i < n; i++) { var o = t >= 0 ? (g[i] > t ? 255 : 0) : g[i]; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = o; d[i * 4 + 3] = 255; }
    cx.putImageData(im, 0, 0);
    return cv;
  }
  function toCanvas(src) {
    if (src && src.getContext) return Promise.resolve(src);
    return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); res(c); }; im.onerror = function () { rej(new Error('The picture could not be opened')); }; im.src = src; });
  }
  /* one pass of the reader. psm: 3 whole page, 4 one column, 6 one block, 7 one line. allow: the only characters it may see */
  function pass(w, cv, psm, allow) {
    return w.setParameters({ tessedit_pageseg_mode: String(psm || 3), tessedit_char_whitelist: allow || '', preserve_interword_spaces: '1' })
      .then(function () { return w.recognize(cv); })
      .then(function (r) { var d = r && r.data || {}; return { text: d.text || '', conf: d.confidence || 0, lines: (d.lines || []).map(function (l) { return { text: l.text || '', conf: l.confidence || 0 }; }) }; });
  }

  /* ---------- passport lines, checked with their check digits ---------- */
  var MRZ_W = [7, 3, 1];
  function mrzVal(c) { return c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55; }
  function mrzCheck(s, d) { var t = 0; for (var i = 0; i < s.length; i++) t += mrzVal(s[i]) * MRZ_W[i % 3]; return String(t % 10) === d; }
  function digitsOnly(s) { return s.replace(/O|Q|D/g, '0').replace(/[IL|]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8').replace(/G/g, '6'); }
  function lettersOnly(s) { return s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/2/g, 'Z').replace(/5/g, 'S').replace(/8/g, 'B'); }
  function mrzLines(text) {
    return text.split(/\n/).map(function (l) { return l.toUpperCase().replace(/[«‹(\[{]/g, '<').replace(/\s+/g, '').replace(/[^A-Z0-9<]/g, ''); })
      .filter(function (l) { return l.length >= 28 && (l.match(/</g) || []).length >= 2; });
  }
  /* -> {fields, ok: how many check digits passed} from the MRZ lines, fixing O/0, I/1 where a check digit says so */
  function mrzStrict(text) {
    var ls = mrzLines(text), l1 = null, l2 = null, i;
    for (i = 0; i < ls.length; i++) if (/^P[A-Z<]/.test(ls[i]) && ls[i].indexOf('<<') > 0) { l1 = ls[i]; if (ls[i + 1]) l2 = ls[i + 1]; break; }
    if (!l2) for (i = ls.length - 1; i >= 0; i--) if (ls[i] !== l1 && /\d/.test(ls[i]) && /^[A-Z0-9<]{9}[0-9OIL<]/.test(ls[i])) { l2 = ls[i]; break; }
    if (!l1 && !l2) return null;
    var f = {}, ok = 0;
    if (l1) {
      var nat1 = lettersOnly(l1.slice(2, 5)).replace(/</g, ''), body = l1.slice(5).replace(/<+$/, ''), parts = body.split(/<<+/), sur = lettersOnly(parts[0] || '').replace(/</g, ' ').trim(), giv = lettersOnly(parts.slice(1).join(' ')).replace(/</g, ' ').replace(/\s+/g, ' ').trim();
      giv = giv.replace(/(\s|^)[KCLE]{3,}.*$/, '').trim(); /* a misread run of '<' */
      if (sur || giv) f.name = title((giv ? giv + ' ' : '') + sur);
      if (NAT[nat1]) f.nationality = NAT[nat1];
    }
    if (l2) {
      while (l2.length < 44) l2 += '<';
      var no = l2.slice(0, 9), noC = digitsOnly(l2[9]), nat2 = lettersOnly(l2.slice(10, 13)), dob = digitsOnly(l2.slice(13, 19)), dobC = digitsOnly(l2[19]), sex = l2[20], exp = digitsOnly(l2.slice(21, 27)), expC = digitsOnly(l2[27]), opt = l2.slice(28, 42);
      /* the number may hold letters and digits: try the usual mix-ups until its check digit agrees */
      var tries = [no, no.replace(/O/g, '0'), no.replace(/0/g, 'O'), no.replace(/I/g, '1'), no.replace(/O/g, '0').replace(/I/g, '1'), no.slice(0, 1) + digitsOnly(no.slice(1)), no.slice(0, 2) + digitsOnly(no.slice(2))];
      var good = tries.filter(function (x) { return mrzCheck(x, noC); })[0];
      if (good) { ok++; f.passport = good.replace(/</g, ''); } else if (/^[A-Z0-9<]{6,9}$/.test(no)) f.passport = no.replace(/</g, '');
      if (NAT[nat2.replace(/</g, '')]) f.nationality = NAT[nat2.replace(/</g, '')];
      var yy = function (s, future) { if (!/^\d{6}$/.test(s)) return ''; var y = +s.slice(0, 2), m = +s.slice(2, 4), d = +s.slice(4, 6); if (m < 1 || m > 12 || d < 1 || d > 31) return ''; var now = new Date().getFullYear() % 100; y += future ? 2000 : (y > now ? 1900 : 2000); return ymd(y, m, d); };
      if (mrzCheck(dob, dobC)) ok++; f.dob = yy(dob, false);
      if (mrzCheck(exp, expC)) ok++; f.expiry = yy(exp, true);
      if (sex === 'M' || sex === 'F') f.sex = sex;
      /* a Malaysian passport carries the IC number in its last part */
      var icd = digitsOnly(opt.replace(/</g, ''));
      if (nat2 === 'MYS' && /^\d{12}$/.test(icd)) f.ic = icd.slice(0, 6) + '-' + icd.slice(6, 8) + '-' + icd.slice(8);
    }
    return { fields: f, ok: ok };
  }

  /* ---------- an IC number, checked: a real birth date and a known state code ---------- */
  function icFrom(text) {
    var up = String(text || '').toUpperCase(), MAP = { O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1', S: '5', B: '8', Z: '2' };
    /* letters read inside a run of digits are digits (no look-behind: older iPhones do not know it) */
    for (var k = 0; k < 2; k++) up = up.replace(/(\d)([OQDIL|SBZ])/g, function (x, a, b) { return a + MAP[b]; }).replace(/([OQD])(\d)/g, function (x, a, b) { return '0' + b; });
    var re = /(\d{6})\s?[-–—~._=]?\s?(\d{2})\s?[-–—~._=]?\s?(\d{4})/g, m, best = null;
    while ((m = re.exec(up))) {
      var mm = +m[1].slice(2, 4), dd = +m[1].slice(4, 6), st = +m[2], score = 0;
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) score += 2; else continue;
      if ((st >= 1 && st <= 16) || (st >= 21 && st <= 59) || (st >= 60 && st <= 99)) score++;
      if (/[-–—]/.test(m[0])) score++;
      if (!best || score > best.score) best = { ic: m[1] + '-' + m[2] + '-' + m[3], score: score };
    }
    return best ? best.ic : '';
  }
  /* the name on a MyKad: the first one or two name-like lines of the lower-left part (name, then address) */
  /* common words in Malaysian names: a word read one letter off (two for long words) is put right */
  var NAME_WORDS = ('MUHAMMAD MUHAMAD MOHAMMAD MOHAMAD MOHAMED MOHD AHMAD ABDUL ABDULLAH RAHMAN RAHIM RAHMAT HAFIZ HAFIZUDDIN HAKIM HASSAN HUSSAIN HUSIN ISMAIL IBRAHIM IDRIS ISKANDAR KAMAL KAMARUDDIN ' +
    'KHAIRUL AZMAN AZIZ AZLAN AMIRUL AIMAN ARIFF ARIF FAIZ FAIZAL FARHAN FIRDAUS HAMZAH HARIS HAZIQ IRFAN IZZAT JAMAL KHALID MAHMUD MANSOR MUSTAFA NAJIB NASIR NAZRI OMAR OTHMAN RASHID RIDZUAN ROSLAN ' +
    'SAIFUL SALLEH SAMAD SHAHRUL SHAFIQ SULAIMAN SYAFIQ SYAHMI YUSOF YUSOFF YUSUF ZAINAL ZAKARIA ZULKIFLI ZAINUDDIN AISYAH AISHAH AMIRAH ATIQAH FARAH FARIDAH FATIMAH HALIMAH HANIS HAWA KHADIJAH MARIAM ' +
    'NABILAH NADIA NAJWA NORAINI NORHAYATI NURUL NURHIDAYAH NURAIN ROSLINA ROSNAH SALMAH SARAH SITI SHAHIDA SUHAILA SYAZWANI ZAINAB ZALEHA ZURAIDAH BINTI ' +
    'CHONG CHUNG CHEONG CHEAH KHOO WONG YEOH LEONG LIANG CHAN CHEN CHIN CHUA GOH KOH LIEW LOW NGAN TEOH TIONG YAP SEOW ' +
    'KUMAR KRISHNAN MUNIANDY MUTHU RAJAN RAMASAMY SUBRAMANIAM GOVINDASAMY SELVARAJ SIVA SUPPIAH ARUMUGAM MURUGAN GANESAN PERUMAL').split(' ');
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var p = [], c, i, j; for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) { c = [i]; var lo = i; for (j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (c[j] < lo) lo = c[j]; } if (lo > max) return max + 1; p = c; }
    return p[b.length];
  }
  function fixName(n) {
    return String(n || '').split(' ').map(function (w) {
      var W = w.toUpperCase(); if (W.length < 5 || NAME_WORDS.indexOf(W) >= 0) return w;
      var max = W.length >= 8 ? 2 : 1, best = null, bd = max + 1, ties = 0;
      NAME_WORDS.forEach(function (x) { var d = lev(W, x, max); if (d < bd) { bd = d; best = x; ties = 0; } else if (d === bd) ties++; });
      if (!best || bd > max || ties) return w;
      return w === W ? best : best.charAt(0) + best.slice(1).toLowerCase();
    }).join(' ');
  }
  /* -> {name, conf}: conf is how sure the reader was of those lines (0-100) */
  function nameFromBlock(p) {
    var ls = (p.lines && p.lines.length ? p.lines : String(p.text || '').split(/\n/).map(function (t) { return { text: t, conf: p.conf || 0 }; }))
      .map(function (l) { return { text: cleanLine(String(l.text).toUpperCase()), conf: l.conf }; }).filter(function (l) { return l.text.replace(/[^A-Z]/g, '').length >= 2; }), nm = [], cf = [];
    for (var i = 0; i < ls.length && nm.length < 2; i++) { var n = nameLike(ls[i].text); if (n) { nm.push(n); cf.push(ls[i].conf); } else if (nm.length) break; else if (i > 2) break; }
    return nm.length ? { name: title(fixName(nm.join(' '))), conf: cf.reduce(function (a, b) { return a + b; }, 0) / cf.length } : { name: '', conf: 0 };
  }
  var UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', DIG = '0123456789';
  /* the passes for each kind of card, on the cropped card (the frame has the card's own shape) */
  function readCard(w, cv, kind, step) {
    var full = prep(cv, null, 2000, false), out = { text: '', conf: 0 }, f = {};
    var all = [];
    function add(p) { all.push(p.text); out.conf = Math.max(out.conf, p.conf); return p; }
    var chain = pass(w, full, 3).then(add).then(function (p) { step(.55); return p; });
    if (kind === 'passport') {
      chain = chain.then(function () { return pass(w, prep(cv, [0, .66, 1, 1], 2200, false), 6, UPPER + DIG + '<').then(add); })
        .then(function (p) { step(.8); var a = mrzStrict(p.text); if (a && a.ok >= 2) return a; return pass(w, prep(cv, [0, .66, 1, 1], 2200, true), 6, UPPER + DIG + '<').then(add).then(function (q) { var b = mrzStrict(q.text); return !a || (b && b.ok > a.ok) ? b : a; }); })
        .then(function (best) { if (best) Object.assign(f, best.fields); f.mrzOk = best ? best.ok : 0; });
    } else if (kind === 'ic') {
      chain = chain.then(function () { return pass(w, prep(cv, [0, .1, .62, .42], 1600, true), 6, DIG + '-').then(add); })
        .then(function (p) { step(.7); f.ic = icFrom(p.text) || ''; return pass(w, prep(cv, [0, .5, .66, 1], 1800, true), 6, UPPER + DIG + " /@'.-,").then(add); })
        .then(function (p) { step(.82); var a = nameFromBlock(p); return pass(w, prep(cv, [0, .5, .66, 1], 1800, false), 6, UPPER + DIG + " /@'.-,").then(add).then(function (q) { var b2 = nameFromBlock(q); return b2.conf > a.conf ? b2 : a; }); })
        .then(function (best) { f.name = best.name; f.nameConf = best.conf; });
    } else {
      chain = chain.then(function () { return pass(w, prep(cv, null, 2000, true), 3).then(add); });
    }
    return chain.then(function () { return pass(w, full, 3, '').catch(function () {}); }).then(function () { /* leave the reader in its plain setting */
      var text = all.join('\n'), base = parse(text, kind).fields;
      /* what the special passes found wins over the whole-card reading */
      Object.keys(f).forEach(function (k) { if (f[k]) base[k] = f[k]; });
      if (kind === 'passport') { var m2 = mrzStrict(all.slice(1).join('\n')); if (m2 && !f.mrzOk) Object.keys(m2.fields).forEach(function (k) { if (m2.fields[k] && !base[k]) base[k] = m2.fields[k]; }); }
      if (kind === 'ic' && !base.ic) base.ic = icFrom(text);
      if (kind === 'ic' && base.ic) base.nationality = 'Malaysian';
      if (kind === 'licence' && !base.ic) { var i2 = icFrom(text); if (i2) base.ic = i2; }
      delete base.mrzOk; delete base.nameConf;
      var found = []; ['name', 'ic', 'passport', 'nationality', 'licenceNo', 'licenceExp'].forEach(function (k) { if (base[k]) found.push(k); });
      return { fields: base, found: found, kind: kind, text: text, confidence: out.conf, checked: f.mrzOk || 0 };
    });
  }
  function read(src, kind, onProgress) {
    progressFn = onProgress ? function (p) { onProgress(Math.min(.3, p * .3)); } : null;
    var step = function (p) { if (onProgress) onProgress(p); };
    return Promise.all([getWorker(), toCanvas(src)]).then(function (a) {
      progressFn = null; step(.32);
      return readCard(a[0], a[1], kind, step);
    }).then(function (r) { step(1); return r; }, function (e) { progressFn = null; throw e; });
  }
  return { read: read, parse: parse, mrz: mrzStrict, ic: icFrom, prep: prep, pass: pass, worker: getWorker, toCanvas: toCanvas, warm: function () { getWorker().catch(function () {}); } };
})();

/* ---------------- PAYMENT SLIPS: read the amount, day, time, reference and bank from a slip or a banking app screenshot ----------------
   SlipRead.read(canvas | dataUrl, {onProgress}) -> Promise<{amount (number or null), date 'YYYY-MM-DD', time 'HH:MM', ref, bank, from,
     found: ['amount', 'date', ...], confidence, text}>   SlipRead.parse(text) -> the same without reading (for tests)
   Read in this browser with the same reader as the ID cards; nothing is sent anywhere. */
var SlipRead = (function () {
  var BANKS = [['Maybank', /MAYBANK|MAE\b|M2U|MALAYAN BANKING/], ['CIMB', /CIMB/], ['Public Bank', /PUBLIC ?BANK|PBE(NGAGE)?\b/], ['RHB', /\bRHB/], ['Hong Leong', /HONG ?LEONG|HLB/],
    ['AmBank', /AM ?BANK|AMONLINE/], ['Bank Islam', /BANK ?ISLAM|\bBIMB\b|GO ?BIZ/], ['BSN', /\bBSN\b|SIMPANAN NASIONAL/], ['Affin', /AFFIN/], ['Alliance', /ALLIANCE/], ['UOB', /\bUOB\b/], ['OCBC', /OCBC/],
    ['HSBC', /HSBC/], ['Standard Chartered', /STANDARD ?CHARTERED/], ['Bank Rakyat', /BANK ?RAKYAT|I-RAKYAT/], ['Bank Muamalat', /MUAMALAT/], ['Agrobank', /AGRO ?BANK/], ['MBSB', /MBSB/], ['Al Rajhi', /RAJHI/],
    ["Touch 'n Go", /TOUCH ?'?N ?GO|TNG ?E?WALLET/], ['GrabPay', /GRAB ?PAY/], ['Boost', /\bBOOST\b/], ['ShopeePay', /SHOPEE ?PAY/], ['BigPay', /BIG ?PAY/], ['DuitNow', /DUIT ?NOW/]];
  var MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, MEI: 5, JUN: 6, JUL: 7, AUG: 8, OGO: 8, SEP: 9, OCT: 10, OKT: 10, NOV: 11, DEC: 12, DIS: 12 };
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ok(y, m, d) { return y > 2015 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31; }
  function num(s) { return parseFloat(String(s).replace(/[,\s]/g, '').replace(/[Oo]/g, '0')); }
  function parse(text) {
    var T = String(text || ''), up = T.toUpperCase().replace(/[‘’`]/g, "'"), lines = up.split(/\n/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean), r = { amount: null, date: '', time: '', ref: '', bank: '', from: '', found: [] }, m, i;
    /* amount: "RM 1,234.50", "MYR1234.50", "Amount 1,234.50"; a line about the amount or total wins, then the biggest */
    var cands = [];
    lines.forEach(function (l, k) {
      var re = /(?:RM|MYR|RN|R M)\s?:?\s?([0-9][0-9,]{0,9}(?:[.,]\s?[0-9O]{2}))(?![0-9])/g;
      while ((m = re.exec(l))) cands.push({ v: num(m[1].replace(/,(\d{2})$/, '.$1')), k: k, label: /AMOUNT|TOTAL|JUMLAH|AMAUN|PAID|TRANSFER(RED)?\b|SENT/.test(l) || (k > 0 && /^(AMOUNT|TOTAL|JUMLAH|AMAUN)/.test(lines[k - 1])) ? 2 : 1 });
      if (/AMOUNT|JUMLAH|AMAUN|TOTAL/.test(l) && !/RM|MYR/.test(l)) { var m2 = l.match(/([0-9][0-9,]{0,9}\.[0-9]{2})\b/); if (m2) cands.push({ v: num(m2[1]), k: k, label: 2 }); }
      if (/^(AMOUNT|JUMLAH|AMAUN|TOTAL( AMOUNT)?)\s*:?$/.test(l) && lines[k + 1]) { var m3 = lines[k + 1].match(/^(?:RM|MYR)?\s?([0-9][0-9,]{0,9}\.[0-9]{2})\b/); if (m3) cands.push({ v: num(m3[1]), k: k + 1, label: 2 }); }
    });
    cands = cands.filter(function (c) { return c.v > 0 && c.v < 1e7 && !/FEE|CHARGE|CAJ|BALANCE|BAKI/.test(lines[c.k]); });
    cands.sort(function (a, b) { return b.label - a.label || b.v - a.v; });
    if (cands.length) { r.amount = Math.round(cands[0].v * 100) / 100; r.found.push('amount'); }
    /* day */
    var dd = null;
    if ((m = up.match(/\b(\d{1,2})\s?(JAN|FEB|MAR|APR|MAY|MEI|JUN|JUL|AUG|OGO|SEP|OCT|OKT|NOV|DEC|DIS)[A-Z]*\.?,?\s?(\d{4})\b/)) && ok(+m[3], MON[m[2]], +m[1])) dd = [+m[3], MON[m[2]], +m[1]];
    else if ((m = up.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s(\d{1,2}),?\s(\d{4})\b/)) && ok(+m[3], MON[m[1]], +m[2])) dd = [+m[3], MON[m[1]], +m[2]];
    else if ((m = up.match(/\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/)) && ok(+m[1], +m[2], +m[3])) dd = [+m[1], +m[2], +m[3]];
    else if ((m = up.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](20\d{2}|\d{2})\b/))) { var y = +m[3]; if (y < 100) y += 2000; if (ok(y, +m[2], +m[1])) dd = [y, +m[2], +m[1]]; }
    if (dd) { r.date = dd[0] + '-' + pad(dd[1]) + '-' + pad(dd[2]); r.found.push('date'); }
    /* time: 14:35, 14:35:22, 2:35 PM */
    if ((m = up.match(/\b(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s?(AM|PM|A\.M\.|P\.M\.)?(?![\d.,])/))) {
      var h = +m[1], mi = +m[2], ap = (m[4] || '').charAt(0);
      if (ap === 'P' && h < 12) h += 12; if (ap === 'A' && h === 12) h = 0;
      if (h < 24 && mi < 60) { r.time = pad(h) + ':' + pad(mi); r.found.push('time'); }
    }
    /* reference: the value after a reference / transaction label (on the same line or the next) */
    var REF = /(REFERENCE|REF\.?|TRANSACTION|TXN|TRX|RUJUKAN|NO\.? RUJUKAN|INVOICE)\s*(NO\.?|NUMBER|ID|NUM)?\b/;
    for (i = 0; i < lines.length && !r.ref; i++) {
      var l = lines[i]; if (!REF.test(l) || /RECIPIENT REF|PAYMENT DETAILS|OTHER PAYMENT/.test(l) && !/ID|NO/.test(l.replace(/RECIPIENT REF[A-Z]*/, ''))) continue;
      var rest = l.replace(/^.*?(REFERENCE|REF\.?|TRANSACTION|TXN|TRX|RUJUKAN|INVOICE)\s*(NO\.?|NUMBER|ID|NUM)?\s*[:.#]?\s*/, ''), pick = function (s) { var t = (s.match(/\b([A-Z0-9][A-Z0-9-]{5,40})\b/g) || []).filter(function (x) { return /\d/.test(x) && x.replace(/\D/g, '').length >= 4; }); return t[0] || ''; };
      r.ref = pick(rest) || (lines[i + 1] ? pick(lines[i + 1]) : '');
    }
    if (!r.ref) { var lg = up.match(/\b(?=[A-Z0-9]*\d{6})[A-Z0-9]{10,32}\b/); if (lg && !/^\d{10,11}$/.test(lg[0])) r.ref = lg[0]; } /* a long code (not a phone number) */
    if (r.ref) r.found.push('ref');
    for (i = 0; i < BANKS.length; i++) if (BANKS[i][1].test(up)) { r.bank = BANKS[i][0]; r.found.push('bank'); break; }
    /* who paid: "From", "Sender", "Pengirim" */
    for (i = 0; i < lines.length && !r.from; i++) {
      var fm = lines[i].match(/^(FROM|SENDER( NAME)?|PENGIRIM|PAYER|FROM ACCOUNT NAME)\s*:?\s*([A-Z][A-Z @'\/.-]{3,60})$/);
      if (fm && !/\d/.test(fm[3]) && !/ACCOUNT|SAVINGS|CURRENT|BANK/.test(fm[3])) r.from = fm[3].trim();
    }
    return r;
  }
  function read(src, o) {
    o = o || {}; var step = function (p) { if (o.onProgress) o.onProgress(p); };
    return Promise.all([IdRead.worker(), IdRead.toCanvas(src)]).then(function (a) {
      var w = a[0], cv = a[1], scale = Math.max(1, Math.min(2.2, 1800 / Math.max(cv.width, 1))), texts = [], conf = 0;
      step(.3);
      return IdRead.pass(w, IdRead.prep(cv, null, Math.round(cv.width * scale), false), 4).then(function (p) {
        texts.push(p.text); conf = p.conf; step(.7);
        var r = parse(p.text);
        if (r.amount != null && r.date) return r;
        /* not everything: once more in black and white, then take what each found */
        return IdRead.pass(w, IdRead.prep(cv, null, Math.round(cv.width * scale), true), 6).then(function (q) {
          texts.push(q.text); conf = Math.max(conf, q.conf); var r2 = parse(q.text);
          ['amount', 'date', 'time', 'ref', 'bank', 'from'].forEach(function (k) { if ((r[k] == null || r[k] === '') && r2[k] != null && r2[k] !== '') { r[k] = r2[k]; if (r.found.indexOf(k) < 0 && k !== 'from') r.found.push(k); } });
          return r;
        });
      }).then(function (r) { return IdRead.pass(w, cv, 3).catch(function () {}).then(function () { r.text = texts.join('\n'); r.confidence = Math.round(conf); step(1); return r; }); });
    });
  }
  return { read: read, parse: parse };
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
      var cv = crop(2000), small = document.createElement('canvas'); small.width = 1400; small.height = Math.round(cv.height * 1400 / cv.width); small.getContext('2d').drawImage(cv, 0, 0, small.width, small.height); var dataUrl = small.toDataURL('image/jpeg', .86);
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

/* ---------------- ID PHOTO: place it in the frame, then read it (shared by the phone app and the computer app) ----------------
   IdCrop.open({src (data URL or URL), kind: 'ic' | 'passport' | 'licence', title, read: true, known: [people] or function, onDone(result), onCancel()})
     A full-screen editor: drag the photo with one finger (or the mouse), pinch to zoom and turn it with two fingers
     (mouse wheel zooms, Shift + wheel turns), buttons turn it 90 degrees, sliders zoom and straighten it. The card must
     fill the frame so its writing can be read. IC and licence frames lie flat (card shape); the passport frame stands up
     (the open booklet, photo page at the bottom). Done crops it and (read: true) reads the writing in this browser.
     result = {dataUrl (the cropped JPEG), kind, fields: {name, ic, passport, nationality, licenceNo, licenceExp (YYYY-MM-DD),
       dob, expiry, sex}, found: ['name', ...], match: {id, name, by: 'ic'|'passport'|'licence'|'name', score} or null, text, note}
   IdRead.read(canvasOrDataUrl, kind, onProgress(0..1), {known}) -> Promise<{fields, found, match, text, confidence, checked, ms}>
     (PaddleOCR first (js/paddle.js, /m/js/vendor/paddle/), then Tesseract from /m/js/vendor/tesseract/ when needed; loaded on first use,
     nothing is sent anywhere)
   known: the company's people [{id, name, ic, passport, licenceNo}] (customers, names on bookings). The name and number read
     are matched against them: a number that agrees, or a name close enough to one person only, gives result.match, and the
     name is then spelt as it is on that person's record. Their name words also teach the reader how names are spelt.
   IdRead.match(fields, known) -> match or null; IdRead.learn(names) adds name words; IdRead.parse(text, kind) for tests.
   No other file is needed: no globals of either app are used. */
var IdRead = (function () {
  var BASE = (window.FMS_VENDOR || '/m/js/vendor/') + 'tesseract/';
  /* ---------- the readers: up to two plain ones (phones with little memory get one) and one for passport lines ---------- */
  var pools = {}, progressFn = null;
  function maxWorkers(lang) {
    if (lang !== 'eng') return 1;
    var cores = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4;
    return cores >= 4 && mem >= 3 ? 2 : 1;
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (window.Tesseract) { res(); return; }
      var s = document.createElement('script'); s.src = src; s.onload = function () { res(); }; s.onerror = function () { rej(new Error('Could not load the reader. Check the internet connection.')); };
      document.head.appendChild(s);
    });
  }
  function newWorker(lang) {
    return loadScript(BASE + 'tesseract.min.js').then(function () {
      return window.Tesseract.createWorker(lang, 1, {
        workerPath: BASE + 'worker.min.js', corePath: BASE, langPath: BASE, gzip: true, cacheMethod: 'write',
        logger: function (m) { if (progressFn && m && typeof m.progress === 'number' && m.status !== 'recognizing text') progressFn(m.progress); }
      });
    });
  }
  function pool(lang) {
    var p = pools[lang]; if (p) return p;
    p = pools[lang] = { list: [], starting: 0, wait: [] };
    return p;
  }
  /* a reader of that language that is free (started when needed); release() hands it to the next job */
  function take(lang) {
    var p = pool(lang);
    for (var i = 0; i < p.list.length; i++) if (!p.list[i].busy) { p.list[i].busy = true; return Promise.resolve(p.list[i]); }
    if (p.list.length + p.starting < maxWorkers(lang)) {
      p.starting++;
      return newWorker(lang).then(function (w) { p.starting--; var it = { w: w, busy: true }; p.list.push(it); return it; }, function (e) { p.starting--; throw e; });
    }
    return new Promise(function (res) { p.wait.push(res); });
  }
  function release(lang, it) { var p = pool(lang), next = p.wait.shift(); if (next) next(it); else it.busy = false; }
  function getWorker() { return take('eng').then(function (it) { release('eng', it); return it.w; }); }
  /* one pass of the reader. psm: 3 whole page, 4 one column, 6 one block, 7 one line. allow: the only characters it may see */
  function pass(w, cv, psm, allow) {
    return w.setParameters({ tessedit_pageseg_mode: String(psm || 3), tessedit_char_whitelist: allow || '', preserve_interword_spaces: '1' })
      .then(function () { return w.recognize(cv); })
      .then(function (r) { var d = r && r.data || {}; return { text: d.text || '', conf: d.confidence || 0, lines: (d.lines || []).map(function (l) { return { text: l.text || '', conf: l.confidence || 0, words: (l.words || []).map(function (w) { return { text: w.text || '', conf: w.confidence || 0 }; }) }; }) }; });
  }
  /* a pass on whichever reader of that language is free */
  function job(lang, cv, psm, allow) {
    return take(lang).then(function (it) {
      return pass(it.w, cv, psm, allow).then(function (r) { release(lang, it); return r; }, function (e) { release(lang, it); throw e; });
    });
  }

  var NAT = { MYS: 'Malaysian', SGP: 'Singaporean', IDN: 'Indonesian', BRN: 'Bruneian', THA: 'Thai', PHL: 'Filipino', VNM: 'Vietnamese', CHN: 'Chinese', IND: 'Indian', BGD: 'Bangladeshi', PAK: 'Pakistani',
    JPN: 'Japanese', KOR: 'South Korean', AUS: 'Australian', GBR: 'British', USA: 'American', NZL: 'New Zealander', CAN: 'Canadian', FRA: 'French', DEU: 'German', D: 'German', NLD: 'Dutch', ITA: 'Italian', ESP: 'Spanish',
    RUS: 'Russian', SAU: 'Saudi', ARE: 'Emirati', EGY: 'Egyptian', NPL: 'Nepalese', LKA: 'Sri Lankan', MMR: 'Burmese', KHM: 'Cambodian', LAO: 'Laotian', TWN: 'Taiwanese', HKG: 'Chinese', IRN: 'Iranian', IRQ: 'Iraqi',
    TUR: 'Turkish', YEM: 'Yemenite', JOR: 'Jordanian', NGA: 'Nigerian', KEN: 'Kenyan', ZAF: 'South African', BRA: 'Brazilian', MEX: 'Mexican', IRL: 'Irish', SWE: 'Swedish', NOR: 'Norwegian', DNK: 'Danish', FIN: 'Finnish',
    CHE: 'Swiss', AUT: 'Austrian', BEL: 'Belgian', POL: 'Polish', PRT: 'Portuguese', UKR: 'Ukrainian', KAZ: 'Kazakhstani', UZB: 'Uzbekistani', AFG: 'Afghan', MDV: 'Maldivian', OMN: 'Omani', QAT: 'Qatari', KWT: 'Kuwaiti', BHR: 'Bahraini',
    ROU: 'Romanian', SYR: 'Syrian', SDN: 'Sudanese', MAR: 'Moroccan', DZA: 'Algerian', TUN: 'Tunisian', LBY: 'Libyan', LBN: 'Lebanese', PSE: 'Palestinian', KGZ: 'Kyrgyz', TJK: 'Tajikistani', TKM: 'Turkmen', AZE: 'Azerbaijani',
    MUS: 'Mauritian', ETH: 'Ethiopian', SOM: 'Somali', GHA: 'Ghanaian', TZA: 'Tanzanian', UGA: 'Ugandan', CMR: 'Cameroonian', SEN: 'Senegalese', ZWE: 'Zimbabwean', ARG: 'Argentinian', CHL: 'Chilean', COL: 'Colombian', PER: 'Peruvian',
    GRC: 'Greek', CZE: 'Czech', HUN: 'Hungarian', BGR: 'Bulgarian', SRB: 'Serbian', HRV: 'Croatian', ISR: 'Israeli', BTN: 'Bhutanese', TLS: 'Timorese', MNG: 'Mongolian', PNG: 'Papua New Guinean', FJI: 'Fijian' };
  var LABELS = 'MALAYSIA KAD PENGENALAN IDENTITY IDENTITI CARD MYKAD WARGANEGARA KEWARGANEGARAAN NATIONALITY LELAKI PEREMPUAN ISLAM BUDDHA KRISTIAN HINDU LESEN MEMANDU DRIVING LICENCE LICENSE KELAS CLASS TEMPOH VALIDITY ' +
    'NAMA NAME ALAMAT ADDRESS PASSPORT PASPORT REPUBLIC SURNAME GIVEN NAMES BIRTH EXPIRY ISSUE AUTHORITY PLACE DATE TARIKH LAHIR TAMAT JABATAN PENGANGKUTAN JALAN ROAD TRANSPORT DEPARTMENT HINGGA KENDERAAN ' +
    'PENGENALAN SIGNATURE OBSERVATIONS HOLDER PEMEGANG JANTINA SEX TYPE JENIS CODE KOD PANGSAPURI KONDOMINIUM APARTMENT RESIDENSI TAMAN LORONG KAMPUNG PERSIARAN SEKSYEN BLOOD GROUP CATEGORY PERMIT INTERNATIONAL ISSUED VALID ONLY YEAR';
  var LABEL_WORDS = LABELS.split(' ');
  var NOT_NAME = /\b(MALAYSIA|KAD|PENGENALAN|IDENTITY|IDENTITI|CARD|MYKAD|WARGANEGARA|WARGA|LELAKI|PEREMPUAN|ISLAM|BUDDHA|KRISTIAN|HINDU|JALAN|JLN|TAMAN|TMN|LORONG|LRG|KAMPUNG|KG|PERSIARAN|LEBUH|BANDAR|NO|BLOK|LOT|APARTMENT|KUALA|LUMPUR|SELANGOR|JOHOR|PERAK|PAHANG|KEDAH|SABAH|SARAWAK|MELAKA|PENANG|PULAU|PINANG|NEGERI|SEMBILAN|TERENGGANU|KELANTAN|PERLIS|PUTRAJAYA|LABUAN|LESEN|MEMANDU|DRIVING|LICEN[CS]E|KELAS|CLASS|TEMPOH|VALIDITY|NAMA|NAME|ALAMAT|ADDRESS|NEGARA|KEWARGANEGARAAN|NATIONALITY|JPJ|PASSPORT|PASPORT|REPUBLIC|ROAD|TRANSPORT|DEPARTMENT|JABATAN|PENGANGKUTAN|GDL|PSV|CDL|TARIKH|DATE|SAH|HINGGA|KENDERAAN|SURNAME|GIVEN|OBSERVATIONS|PANGSAPURI|KONDOMINIUM|CONDOMINIUM|RESIDENSI|FLAT|BATU|SEKSYEN|PEKAN)\b/;
  function cleanLine(l) { return String(l || '').replace(/[|_~`"“”‘’]/g, ' ').replace(/\s+/g, ' ').trim(); }
  /* the Malaysian name joiners, put right when misread: A/L, A/P (son / daughter of), BINTI, @ */
  function fixJoiners(t) {
    return String(t || '').replace(/\bA\s?[\/JIL1|\\]{1,2}\s?L\b/g, 'A/L').replace(/\bA\s?[\/JIL1|\\]{1,2}\s?P\b/g, 'A/P').replace(/\bAL\b(?=\s+[A-Z]{3,})/g, 'A/L')
      .replace(/\bBINT[IL1|]?\b(?=\s+[A-Z])/g, 'BINTI').replace(/\bB[IL1]N\b(?=\s+[A-Z])/g, 'BIN');
  }
  /* label words (even misread by a letter or two) make a line not a name */
  function labelish(l) {
    var ws = String(l || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(function (w) { return w.length >= 4; });
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i], max = w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0;
      for (var j = 0; j < LABEL_WORDS.length; j++) { var x = LABEL_WORDS[j]; if (x.length >= 4 && (w === x || (max && Math.abs(x.length - w.length) <= max && lev(w, x, max) <= max))) return true; }
    }
    return /\s\/\s|\/\s?[A-Z][a-z]/.test(l) && !/A\/[LP]\b/.test(String(l).toUpperCase());
  }
  function nameLike(l) {
    var u = fixJoiners(cleanLine(l).toUpperCase());
    var t = u.replace(/[^A-Za-z@\/' .-]/g, '').replace(/\s+/g, ' ').trim(); if (t.length < 4) return '';
    if (/\d/.test(l)) return ''; if (cleanLine(l).replace(/[^A-Z]/g, '').length < cleanLine(l).replace(/[^A-Za-z]/g, '').length * .8) return '';
    if (NOT_NAME.test(t) || labelish(t)) return '';
    /* each word needs a vowel or y, and at most one stray one-letter word */
    var ws = t.split(' ').filter(function (w) { return w !== '@' && w !== '-'; });
    var odd = ws.filter(function (w) { return w.replace(/[^A-Z]/g, '').length && !/[AEIOUY]/.test(w) && !/^(A\/L|A\/P|MD|MHD|MOHD|MUHD|SH|B|BT|K\.)$/.test(w); }).length;
    if (odd > Math.max(0, ws.length / 3)) return '';
    if (ws.filter(function (w) { return w.replace(/[^A-Z]/g, '').length === 1; }).length > 1) return '';
    if (ws.length < 2 && !/^(BIN|BINTI|A\/L|A\/P)\b/.test(t)) return t.length >= 5 ? t : '';
    return t;
  }
  function title(n) { return String(n || '').toLowerCase().split(/\s+/).filter(Boolean).map(function (w) { if (w === 'a/l' || w === 'a/p') return w.toUpperCase(); if (w === 'bin' || w === 'binti' || w === 'binte') return w; if (w === '@') return w; return w.replace(/(^|[-'.])([a-z])/g, function (x, a, b) { return a + b.toUpperCase(); }); }).join(' '); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  var MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, MEI: 5, JUN: 6, JUL: 7, AUG: 8, OGO: 8, SEP: 9, OCT: 10, OKT: 10, NOV: 11, DEC: 12, DIS: 12 };
  function dates(text) {
    var out = [], t = String(text).replace(/(\d)[OQD]/g, '$10').replace(/[OQD](\d)/g, '0$1'), re = /\b(\d{1,2})\s?[\/.-]\s?(\d{1,2})\s?[\/.-]\s?(\d{4}|\d{2})\b/g, m;
    while ((m = re.exec(t))) { var y = +m[3]; if (y < 100) y += 2000; var mo = +m[2], d = +m[1]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 1930 && y < 2100) out.push({ d: ymd(y, mo, d), at: m.index }); }
    var re2 = /\b(\d{1,2})\s?(JAN|FEB|MAR|APR|MAY|MEI|JUN|JUL|AUG|OGO|SEP|OCT|OKT|NOV|DEC|DIS)[A-Z]*\s?(\d{4})\b/gi;
    while ((m = re2.exec(t))) out.push({ d: ymd(+m[3], MON[m[2].toUpperCase()], +m[1]), at: m.index });
    return out;
  }

  /* ---------- passport lines, put right with their check digits ---------- */
  var MRZ_W = [7, 3, 1];
  function mrzVal(c) { return c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55; }
  function mrzSum(s) { var t = 0; for (var i = 0; i < s.length; i++) t += mrzVal(s[i]) * MRZ_W[i % 3]; return String(t % 10); }
  function mrzCheck(s, d) { return mrzSum(s) === d; }
  var TO_D = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6', A: '4' }, TO_L = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '8': 'B', '6': 'G', '4': 'A' };
  function digitsOnly(s) { return String(s).replace(/[OQDUILTZSBGA|]/g, function (c) { return TO_D[c] || '1'; }); }
  function lettersOnly(s) { return String(s).replace(/[0-9]/g, function (c) { return TO_L[c] || c; }); }
  function mrzNorm(l) { return String(l).toUpperCase().replace(/[«‹(\[{]/g, '<').replace(/\s+/g, '').replace(/[^A-Z0-9<]/g, ''); }
  function mrzLines(text) { return String(text || '').split(/\n/).map(mrzNorm).filter(function (l) { return l.length >= 20; }); }
  /* where the second line's fields sit: the offset with the most sense (digits where digits go, check digits that agree) */
  function line2At(s) {
    var best = null;
    s = '<<' + s;
    for (var off = 0; off + 28 <= s.length; off++) {
      var sc = 0, dob = digitsOnly(s.substr(off + 13, 6)), exp = digitsOnly(s.substr(off + 21, 6));
      for (var k = 13; k <= 27; k++) if (k !== 20 && /\d/.test(s[off + k])) sc++;
      if (/[MF<]/.test(s[off + 20])) sc += 2;
      if (/^[A-Z<]{3}$/.test(lettersOnly(s.substr(off + 10, 3)))) sc++;
      if (/^\d{6}$/.test(dob) && mrzCheck(dob, digitsOnly(s[off + 19]))) sc += 5;
      if (/^\d{6}$/.test(exp) && mrzCheck(exp, digitsOnly(s[off + 27]))) sc += 5;
      if (!best || sc > best.sc) best = { sc: sc, off: off };
    }
    return best ? { sc: best.sc, s: s.slice(best.off) } : null;
  }
  var SWAP = { '0': 'OD', O: '0Q', D: '0', Q: '0O', '1': 'I', I: '1', L: '1', '2': 'Z', Z: '2', '5': 'S', S: '5', '8': 'B', B: '8', '6': 'G', G: '6', K: '<', C: '<', F: 'RE', R: 'F', E: 'F', P: 'R', '<': '' };
  /* the passport number: the reading, or the fewest swaps of look-alike characters that make its check digit agree */
  function mrzNumber(raw, chk) {
    raw = raw.slice(0, 9); while (raw.length < 9) raw += '<';
    var opts = raw.split('').map(function (c) { return [c].concat((SWAP[c] || '').split('').filter(Boolean)); });
    var amb = 0; opts.forEach(function (o) { if (o.length > 1) amb++; });
    var best = null;
    if (amb <= 9) {
      (function walk(i, cur, n) {
        if (n > 2) return;
        if (i === 9) {
          if (!mrzCheck(cur, chk)) return;
          var v = cur.replace(/<+$/, ''); if (v.indexOf('<') >= 0 || v.length < 6) return;
          var shape = /^[A-Z]{0,3}\d{5,9}[A-Z]?$/.test(v) ? 0 : 1; if (shape && n) return;
          if (!best || n + shape < best.n + best.shape) best = { v: v, n: n, shape: shape };
          return;
        }
        for (var j = 0; j < opts[i].length; j++) walk(i + 1, cur + opts[i][j], n + (j ? 1 : 0));
      })(0, '', 0);
    }
    return best ? { v: best.v, ok: true } : { v: raw.replace(/<+$/, '').replace(/</g, ''), ok: false };
  }
  function yy6(s, future) { if (!/^\d{6}$/.test(s)) return ''; var y = +s.slice(0, 2), m = +s.slice(2, 4), d = +s.slice(4, 6); if (m < 1 || m > 12 || d < 1 || d > 31) return ''; var now = new Date().getFullYear() % 100; y += future ? 2000 : (y > now ? 1900 : 2000); return ymd(y, m, d); }
  /* the name field of the first line: SURNAME<<GIVEN<NAMES<<<<, where a run of < is often read as K, C, L, S or E */
  function mrzName(field) {
    var f = lettersOnly(field).replace(/<+$/, '');
    var parts = f.split('<<'), surRaw = parts[0], givRaw = parts.slice(1).join('<');
    var clean = function (s) {
      var toks = s.split('<').filter(Boolean);
      /* filler read as letters: one-letter words of look-alikes, and runs of one repeated look-alike */
      while (toks.length > 1 && /^([KCLSEIZ]|[KCLSEIZ]{2}|([KCLSEIZ])\2+)$/.test(toks[toks.length - 1])) toks.pop();
      return toks.filter(function (t) { return !/^([KCLSEIZ])\1{2,}$/.test(t); });
    };
    var sur = clean(surRaw), giv = clean(givRaw);
    /* a filler run read into the end of the last name */
    var lastFix = function (arr) { if (!arr.length) return arr; var l = arr[arr.length - 1], m = l.match(/^(.{2,}?)([KCLSE<])\2{2,}.*$/); if (m) arr[arr.length - 1] = m[1]; return arr; };
    giv = lastFix(giv); if (!giv.length) sur = lastFix(sur);
    return { sur: sur, giv: giv };
  }
  /* -> {fields, ok: how many check digits agreed (0-4)} */
  function mrzStrict(text) {
    var ls = mrzLines(text), i, l2 = null, l2i = -1, best = -1;
    for (i = 0; i < ls.length; i++) {
      if ((ls[i].match(/\d/g) || []).length < 8) continue;
      var a = line2At(ls[i]); if (a && a.sc > best && a.sc >= 9) { best = a.sc; l2 = a.s; l2i = i; }
    }
    var l1 = null;
    for (i = 0; i < ls.length; i++) if (i !== l2i && /^P[A-Z0-9<]/.test(ls[i]) && ls[i].indexOf('<') > 0 && (ls[i].match(/[A-Z]/g) || []).length >= 6) { l1 = ls[i]; if (i === l2i - 1) break; }
    if (!l1 && l2i > 0 && (ls[l2i - 1].match(/[A-Z]/g) || []).length >= 6) l1 = ls[l2i - 1];
    if (!l1 && !l2) return null;
    var f = {}, ok = 0;
    if (l1) {
      var st = 5, n2 = l2 ? lettersOnly(l2.slice(10, 13)).replace(/</g, '') : '', at = n2.length === 3 ? lettersOnly(l1.slice(0, 8)).indexOf(n2) : -1;
      if (at >= 0) st = at + 3; else if (/^[<K]/.test(l1) && !/^P/.test(l1)) st = 4;
      var nat1 = lettersOnly(l1.slice(st - 3, st)).replace(/</g, ''), nm = mrzName(l1.slice(st)); f.l1ok = l1.indexOf('<<') > 0 && !!NAT[nat1];
      if (nm.sur.length || nm.giv.length) { f.name = title(nm.giv.concat(nm.sur).join(' ')); f.nameParts = nm; }
      if (NAT[nat1]) f.nationality = NAT[nat1];
    }
    if (l2) {
      while (l2.length < 44) l2 += '<';
      var noC = digitsOnly(l2[9]), nat2 = lettersOnly(l2.slice(10, 13)).replace(/</g, ''), dob = digitsOnly(l2.slice(13, 19)), dobC = digitsOnly(l2[19]), sex = l2[20], exp = digitsOnly(l2.slice(21, 27)), expC = digitsOnly(l2[27]), opt = l2.slice(28, 42);
      var no = mrzNumber(l2.slice(0, 9), noC); if (no.ok) ok++; if (/^[A-Z0-9]{6,9}$/.test(no.v)) f.passport = no.v; f.noOk = no.ok;
      if (NAT[nat2]) f.nationality = NAT[nat2];
      f.dobOk = mrzCheck(dob, dobC); if (f.dobOk) ok++; f.dob = yy6(dob, false);
      f.expOk = mrzCheck(exp, expC); if (f.expOk) ok++; f.expiry = yy6(exp, true);
      if (sex === 'M' || sex === 'F') f.sex = sex;
      /* the whole line's check digit */
      if (no.ok && /^\d$/.test(digitsOnly(l2[43]))) { var comp = (no.v + '<<<<<<<<<').slice(0, 9) + noC + dob + dobC + exp + expC + opt + digitsOnly(l2[42]); if (mrzCheck(comp, digitsOnly(l2[43]))) ok++; }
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
  /* ---------- name words: common Malaysian ones plus the words in the company's own customer names ---------- */
  var NAME_WORDS = ('MUHAMMAD MUHAMAD MOHAMMAD MOHAMAD MOHAMED MOHAMMED MOHD AHMAD ABDUL ABDULLAH RAHMAN RAHIM RAHMAT HAFIZ HAFIZUDDIN HAKIM HASSAN HUSSAIN HUSIN ISMAIL IBRAHIM IDRIS ISKANDAR KAMAL KAMARUDDIN ' +
    'KHAIRUL AZMAN AZIZ AZLAN AMIRUL AIMAN ARIFF ARIF FAIZ FAIZAL FARHAN FIRDAUS HAMZAH HARIS HAZIQ IRFAN IZZAT JAMAL KHALID MAHMUD MANSOR MUSTAFA NAJIB NASIR NAZRI OMAR OTHMAN RASHID RIDZUAN ROSLAN ' +
    'SAIFUL SALLEH SAMAD SHAHRUL SHAFIQ SULAIMAN SYAFIQ SYAHMI YUSOF YUSOFF YUSUF ZAINAL ZAKARIA ZULKIFLI ZAINUDDIN AISYAH AISHAH AMIRAH ATIQAH FARAH FARIDAH FATIMAH HALIMAH HANIS HAWA KHADIJAH MARIAM ' +
    'NABILAH NADIA NAJWA NORAINI NORHAYATI NURUL NURHIDAYAH NURAIN ROSLINA ROSNAH SALMAH SARAH SITI SHAHIDA SUHAILA SYAZWANI ZAINAB ZALEHA ZURAIDAH BINTI PUTERI SYED SHARIFAH ' +
    'CHONG CHUNG CHEONG CHEAH KHOO WONG YEOH LEONG LIANG CHAN CHEN CHIN CHUA GOH KOH LIEW LOW NGAN TEOH TIONG YAP SEOW ' +
    'KUMAR KRISHNAN MUNIANDY MUTHU RAJAN RAMASAMY SUBRAMANIAM GOVINDASAMY SELVARAJ SIVA SUPPIAH ARUMUGAM MURUGAN GANESAN PERUMAL').split(' ');
  var learned = {};
  function learn(names) {
    (names || []).forEach(function (n) { String(n || '').toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).forEach(function (w) { if (w.length >= 3) learned[w] = (learned[w] || 0) + 1; }); });
  }
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var p = [], c, i, j; for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) { c = [i]; var lo = i; for (j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (c[j] < lo) lo = c[j]; } if (lo > max) return max + 1; p = c; }
    return p[b.length];
  }
  /* a word read a letter off (two for long words) is put right, only when one known word is that close */
  function fixName(n) {
    return String(n || '').split(' ').map(function (w) {
      var W = w.toUpperCase(); if (W.length < 6 || learned[W] || NAME_WORDS.indexOf(W) >= 0) return w;
      var max = W.length >= 9 ? 2 : 1, best = null, bd = max + 1, ties = 0;
      var tryW = function (x) { var d = lev(W, x, max); if (d < bd) { bd = d; best = x; ties = 0; } else if (d === bd && x !== best) ties++; };
      Object.keys(learned).forEach(tryW); if (!best) NAME_WORDS.forEach(tryW);
      if (!best || bd > max || ties) return w;
      return w === W ? best : best.charAt(0) + best.slice(1).toLowerCase();
    }).join(' ');
  }
  /* -> {name, conf}: the first one or two name-like lines (conf: how sure the reader was of those lines, 0-100) */
  function nameFromLines(ls, maxLines) {
    var nm = [], cf = [];
    for (var i = 0; i < ls.length && nm.length < (maxLines || 3); i++) {
      /* stray marks read before the name: "NE . SITI HAWA" */
      var tx = ls[i].text.replace(/^([A-Z]{1,2}\s?[.,:;'-]\s+)+(?=[A-Z]{2,}\s+[A-Z])/, '');
      var n = nameLike(tx);
      /* a name runs on to the next line only when it fills its line */
      if (n && nm.length && nm[nm.length - 1].length + 1 + n.split(' ')[0].length < 21) break;
      /* a doubtful line just before a sure one is a mark on the card, not the name */
      if (n && !nm.length && ls[i].conf < 55 && n.split(' ').filter(function (w) { return w.length >= 3; }).length < 2 && ls[i + 1] && nameLike(ls[i + 1].text) && ls[i + 1].conf >= 70) continue;
      if (n) { nm.push(n); cf.push(ls[i].conf); } else if (nm.length) break; else if (i > 3) break;
    }
    return nm.length ? { name: title(fixName(fixJoiners(nm.join(' ')))), conf: cf.reduce(function (a, b) { return a + b; }, 0) / cf.length } : { name: '', conf: 0 };
  }
  function linesOf(p) {
    return (p.lines && p.lines.length ? p.lines : String(p.text || '').split(/\n/).map(function (t) { return { text: t, conf: p.conf || 0 }; }))
      .map(function (l) {
        var ws = l.words && l.words.length > 2 ? l.words.slice() : null;
        /* a doubtful short word at either end of a line is a mark on the card */
        if (ws) { while (ws.length > 2 && ws[0].conf < 45 && ws[0].text.replace(/[^A-Za-z]/g, '').length <= 3) ws.shift(); while (ws.length > 2 && ws[ws.length - 1].conf < 45 && ws[ws.length - 1].text.replace(/[^A-Za-z]/g, '').length <= 3) ws.pop(); }
        return { text: cleanLine(String(ws ? ws.map(function (w) { return w.text; }).join(' ') : l.text).toUpperCase()).replace(/^[-.,:;'\s]+/, ''), conf: l.conf };
      }).filter(function (l) { return l.text.replace(/[^A-Z0-9]/g, '').length >= 2; });
  }
  /* the name under a NAMA / NAME label (licences, other cards), up to the next label */
  function nameAfterLabel(ls) {
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i].text;
      if (!/\b(NAMA|NAME|NAMES|N[A4]M[A4])\b/.test(l) || /SURNAME|GIVEN/.test(l)) continue;
      var rest = l.replace(/^.*\b(NAMA|NAME|N[A4]M[A4])\b\s*[\/:]?\s*(NAME\b)?\s*[:.]?/, '').trim();
      var nm = [], cf = [];
      if (rest && nameLike(rest)) { nm.push(nameLike(rest)); cf.push(ls[i].conf); }
      for (var k = i + 1; k < ls.length && nm.length < 3; k++) { var n = nameLike(ls[k].text); if (n) { nm.push(n); cf.push(ls[k].conf); } else break; }
      if (nm.length) return { name: title(fixName(fixJoiners(nm.join(' ')))), conf: cf.reduce(function (a, b) { return a + b; }, 0) / cf.length };
    }
    return { name: '', conf: 0 };
  }

  /* ---------- matching what was read with the company's people ---------- */
  var JOIN = /^(BIN|BINTI|BINTE|BT|B|A\/L|A\/P|AL|AP|ANAK|AK|S\/O|D\/O|@|MD|MOHD|MUHD|MHD|SYED|SHARIFAH|HAJI|HJ|HAJAH|HJH)$/;
  function nameToks(n) { return String(n || '').toUpperCase().replace(/[^A-Z\/@\s]/g, ' ').split(/\s+/).filter(function (w) { return w && !JOIN.test(w) && w.replace(/[^A-Z]/g, '').length >= 2; }).map(function (w) { return w.replace(/[^A-Z]/g, ''); }); }
  function wsim(a, b) { if (a === b) return 1; var m = Math.max(a.length, b.length), d = lev(a, b, Math.ceil(m / 2)); var s = 1 - d / m; if (s < .7 && Math.min(a.length, b.length) >= 4 && (a.indexOf(b) === 0 || b.indexOf(a) === 0 || a.slice(-b.length) === b || b.slice(-a.length) === a)) s = .8; return s; }
  /* 0..1: how much of both names agrees, word by word in any order */
  function nameScore(a, b) {
    var A = nameToks(a), B = nameToks(b); if (!A.length || !B.length) return 0;
    var used = {}, hit = 0, totA = 0, totB = 0;
    A.forEach(function (w) { totA += w.length; });
    B.forEach(function (w) { totB += w.length; });
    A.forEach(function (w) {
      var bi = -1, bs = 0; B.forEach(function (x, j) { if (used[j]) return; var s = wsim(w, x); if (s > bs) { bs = s; bi = j; } });
      if (bi >= 0 && bs >= .7) { used[bi] = 1; hit += bs * (w.length + B[bi].length) / 2; }
    });
    return hit / Math.max(totA, totB);
  }
  function alnum(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function people(known) { var k = typeof known === 'function' ? known() : known; return Array.isArray(k) ? k : []; }
  /* every run of 12 digits in a text (dashes and spaces between them allowed), the date in it right or not: misread numbers
     still find a customer whose number is one or two digits away */
  function icRaw(text) {
    var out = {};
    String(text || '').toUpperCase().replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').split(/\n/).forEach(function (l) {
      (l.match(/\d[\d\- ]{10,20}\d/g) || []).forEach(function (r) { var d = r.replace(/\D/g, ''); for (var i = 0; i + 12 <= d.length && i < 3; i++) out[d.slice(i, i + 12)] = 1; });
    });
    return Object.keys(out);
  }
  /* the customer whose number is written anywhere in the texts, or whose whole name is one of the lines (or two lines together):
     for cards of other countries, screenshots and pictures where the usual places hold nothing */
  function textMatch(text, known) {
    var list = people(known); if (!list.length || !text) return null;
    var flat = alnum(text), hit = null, n = 0;
    list.forEach(function (p) {
      if (!p || !p.name) return;
      [alnum(p.passport), alnum(p.licenceNo), alnum(p.ic)].forEach(function (x, i) {
        if (x.length >= 7 && /\d/.test(x) && flat.indexOf(x) >= 0 && (!hit || hit.id !== p.id)) { if (!hit || nameKey(hit.name) !== nameKey(p.name)) n++; hit = { id: p.id, name: p.name, by: ['passport', 'licence', 'ic'][i], score: 1, nameScore: 0 }; }
      });
    });
    if (hit && n === 1) return hit;
    var ls = String(text).toUpperCase().split(/\n/).map(function (l) { return l.replace(/[^A-Z\/@' -]/g, ' ').replace(/\s+/g, ' ').trim(); }).map(function (l) { return l.replace(/^.*\b(NAME|NAMA|NOM)\b[^A-Z]*/, ''); }).filter(function (l) { return l.length >= 5; });
    var best = null;
    ls.forEach(function (l, i) {
      [l, ls[i + 1] && !labelish(ls[i + 1]) ? l + ' ' + ls[i + 1] : ''].forEach(function (c) {
        if (!c || nameToks(c).length < 2) return;
        var m = match({ name: c }, list);
        if (m && m.score >= .85 && (!best || m.score > best.score)) best = m;
      });
    });
    if (best) return best;
    /* names read with the spaces lost (PETHINAIDUAL GENGANAIDU): letters only, whole name or the customer's name inside the line */
    var sq = []; ls.forEach(function (l, i) { var a = l.replace(/[^A-Z]/g, ''); if (a.length >= 6) sq.push(a); if (ls[i + 1]) { var b2 = a + ls[i + 1].replace(/[^A-Z]/g, ''); if (b2.length >= 8) sq.push(b2); } });
    if (!sq.length) return null;
    var hits = [];
    list.forEach(function (p) {
      if (!p || !p.name) return; var c = String(p.name).toUpperCase().replace(/[^A-Z]/g, ''); if (c.length < 8) return;
      var bs = 0;
      sq.forEach(function (x) {
        var v = 0, mx = Math.max(x.length, c.length);
        if (Math.abs(x.length - c.length) <= mx * .2) { var d = lev(x, c, Math.ceil(mx * .15)); if (d <= mx * .15) v = 1 - d / mx; }
        if (!v && x.length > c.length && x.indexOf(c) >= 0) v = .88;
        if (v > bs) bs = v;
      });
      if (bs >= .85) hits.push({ id: p.id, name: p.name, by: 'name', score: bs, nameScore: bs, key: nameKey(p.name) });
    });
    if (!hits.length) return null;
    hits.sort(function (a, b) { return b.score - a.score; });
    var top = hits[0], rival = hits.filter(function (h) { return h.key !== top.key; })[0];
    if (rival && rival.score > top.score - .05) return null;
    delete top.key; return top;
  }
  function ham(a, b) { if (a.length !== b.length) return 99; var d = 0; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) d++; return d; }
  function nameKey(n) { return nameToks(n).sort().join(' '); }
  /* the known customer this card belongs to: a number first (one or two misread digits of a 12-digit IC are forgiven,
     with the name agreeing for two), then the name alone when it is clearly one person (the same name twice is one person) */
  function match(fields, known) {
    var list = people(known); if (!list.length || !fields) return null;
    var ic = alnum(fields.ic), pp = alnum(fields.passport), ln = alnum(fields.licenceNo), nm = fields.name || '';
    var byNum = null, byName = null, nh = [];
    list.forEach(function (p) {
      if (!p || !p.name) return;
      var nums = [alnum(p.ic), alnum(p.passport), alnum(p.licenceNo)].filter(function (x) { return x.length >= 6; });
      var ns = nm ? nameScore(nm, p.name) : 0, s = 0, by = '';
      (fields.icAlt || []).forEach(function (r) {
        if (!p.ic) return; var x = alnum(p.ic); if (!/^\d{12}$/.test(x)) return;
        var d = ham(x, r), v = d === 0 ? .95 : d === 1 ? .85 : d === 2 ? .8 : 0;
        if (v > s) { s = v; by = 'ic'; }
      });
      [[ic, 'ic'], [pp, 'passport'], [ln, 'licence']].forEach(function (r) {
        if (r[0].length < 6) return;
        nums.forEach(function (x) {
          var d = x === r[0] ? 0 : ham(x, r[0]), v = 0;
          if (d === 0) v = 1;
          else if (d === 1 && x.length >= 8 && (/^\d{12}$/.test(x) || ns >= .5)) v = .9;
          else if (d === 2 && /^\d{12}$/.test(x) && ns >= .4) v = .8;
          if (v > s) { s = v; by = r[1]; }
        });
      });
      if (s) nh.push({ id: p.id, name: p.name, by: by, score: s, nameScore: ns, key: nameKey(p.name) });
      if (s && (!byNum || s + ns * .05 > byNum.score + byNum.nameScore * .05)) byNum = { id: p.id, name: p.name, by: by, score: s, nameScore: ns };
      if (ns && (!byName || ns > byName.score || ns === byName.score && nums.length > byName.n)) byName = { id: p.id, name: p.name, by: 'name', score: ns, nameScore: ns, n: nums.length, key: nameKey(p.name) };
    });
    if (byNum && byNum.score < 1) {
      /* a near number: only when no other person (another name) is as near, unless the name decides */
      var k = nameKey(byNum.name), rival = nh.filter(function (h) { return h.key !== k && h.score >= byNum.score - .05; })[0];
      if (rival && !(byNum.nameScore >= .5 && byNum.nameScore > rival.nameScore + .2)) byNum = null;
    }
    if (byNum) return byNum;
    if (!byName) return null;
    var second = 0;
    list.forEach(function (p) { if (p && p.name && nameKey(p.name) !== byName.key) { var x = nameScore(nm, p.name); if (x > second) second = x; } });
    delete byName.n; delete byName.key;
    return byName.score >= .8 && byName.score - second >= .08 && nameToks(nm).length >= 2 ? byName : null;
  }

  /* ---------- better pictures for the reader ---------- */
  /* a part of the card (fractions of its width and height), resized, grey, with the contrast stretched;
     bin: black and white (Otsu), which removes the patterned background of a MyKad */
  function prep(src, box, outW, bin) {
    box = box || [0, 0, 1, 1];
    var sw = src.width * (box[2] - box[0]), sh = src.height * (box[3] - box[1]), w = Math.round(outW || Math.max(1600, sw)), h = Math.max(1, Math.round(w * sh / sw));
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
    cx.drawImage(src, src.width * box[0], src.height * box[1], sw, sh, 0, 0, w, h);
    var im = cx.getImageData(0, 0, w, h), d = im.data, n = w * h, g = new Uint8ClampedArray(n), hist = new Array(256).fill(0), i;
    /* grey from the darkest channel: coloured patterns fade, black writing stays black */
    for (i = 0; i < n; i++) { var r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], v = Math.round((Math.min(r, gg, b) * 2 + (r * .299 + gg * .587 + b * .114)) / 3); g[i] = v; hist[v]++; }
    var lo = 0, hi = 255, acc = 0; for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * .01) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * .01) { hi = i; break; } }
    var span = Math.max(1, hi - lo);
    for (i = 0; i < n; i++) g[i] = Math.max(0, Math.min(255, Math.round((g[i] - lo) * 255 / span)));
    if (bin === 'ink') {
      /* only the dark printing: the card's fine background lines (lighter than the ink) go white. Otsu's split, then well below it */
      var h2 = new Array(256).fill(0), tot = 0, sB = 0, wB = 0, best = 0, T = 128;
      for (i = 0; i < n; i++) h2[g[i]]++;
      for (i = 0; i < 256; i++) tot += i * h2[i];
      for (i = 0; i < 256; i++) { wB += h2[i]; if (!wB) continue; var wF = n - wB; if (!wF) break; sB += i * h2[i]; var mB = sB / wB, mF = (tot - sB) / wF, v2 = wB * wF * (mB - mF) * (mB - mF); if (v2 > best) { best = v2; T = i; } }
      T = T * (INK || .6);
      for (i = 0; i < n; i++) g[i] = g[i] < T ? 0 : 255;
    } else if (bin) {
      /* local threshold (Bradley): each pixel against the mean of its neighbourhood, so shadows and glare do not black out parts */
      var S = Math.max(8, Math.round(w / 16)), I2 = new Float64Array((w + 1) * (h + 1)), x, y;
      for (y = 0; y < h; y++) { var row = 0; for (x = 0; x < w; x++) { row += g[y * w + x]; I2[(y + 1) * (w + 1) + x + 1] = I2[y * (w + 1) + x + 1] + row; } }
      var out = new Uint8ClampedArray(n);
      for (y = 0; y < h; y++) {
        var y0 = Math.max(0, y - S), y1 = Math.min(h - 1, y + S);
        for (x = 0; x < w; x++) {
          var x0 = Math.max(0, x - S), x1 = Math.min(w - 1, x + S), cnt = (x1 - x0 + 1) * (y1 - y0 + 1);
          var sum = I2[(y1 + 1) * (w + 1) + x1 + 1] - I2[y0 * (w + 1) + x1 + 1] - I2[(y1 + 1) * (w + 1) + x0] + I2[y0 * (w + 1) + x0];
          out[y * w + x] = g[y * w + x] * cnt < sum * .82 ? 0 : 255;
        }
      }
      g = out;
    }
    for (i = 0; i < n; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g[i]; d[i * 4 + 3] = 255; }
    cx.putImageData(im, 0, 0);
    return cv;
  }
  function turn(src, deg) {
    var q = ((deg % 360) + 360) % 360, cv = document.createElement('canvas'), sw = q === 90 || q === 270;
    cv.width = sw ? src.height : src.width; cv.height = sw ? src.width : src.height;
    var cx = cv.getContext('2d'); cx.translate(cv.width / 2, cv.height / 2); cx.rotate(q * Math.PI / 180); cx.drawImage(src, -src.width / 2, -src.height / 2);
    return cv;
  }
  function toCanvas(src) {
    if (src && src.getContext) return Promise.resolve(src);
    return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); res(c); }; im.onerror = function () { rej(new Error('The picture could not be opened')); }; im.src = src; });
  }
  var INK = .6, OPT = { first: 'ink', lic: ['ink', true], loc: 'ink' };
  var UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', DIG = '0123456789', NAMECH = UPPER + " /@'.-";

  /* ---------- MyKad: the number (top left), the name (lower left); the whole card only when those fail ---------- */
  function readIC(cv, tick, all, alt) {
    var f = {};
    var num = function (bin) { return job('eng', prep(cv, [0, .12, .62, .42], 1000, bin), 6, DIG + '-').then(function (p) { tick(); all.push(p.text); return icFrom(p.text); }); };
    var nameP = function (bin) { return job('eng', prep(cv, [0, .5, .68, 1], 1100, bin), 6, NAMECH).then(function (p) { tick(); all.push(p.text); return nameFromLines(linesOf(p)); }); };
    var A = alt ? (OPT.first === 'ink' ? false : 'ink') : OPT.first, B = alt ? true : A === 'ink' ? true : 'ink';
    return Promise.all([num(A), nameP(A)]).then(function (a) {
      f.ic = a[0]; var nm = a[1];
      var more = [];
      if (!f.ic) more.push(num(B).then(function (x) { if (x) f.ic = x; }));
      if (!nm.name || nm.conf < 82) more.push(nameP(B).then(function (b) { if (b.name && b.conf > nm.conf) nm = b; }));
      return Promise.all(more).then(function () {
        f.name = nm.name; f.nameConf = nm.conf;
        if (f.ic && f.name) return f;
        return job('eng', prep(cv, null, 1400, 'ink'), 3).then(function (p) { tick(); all.push(p.text); if (!f.ic) f.ic = icFrom(p.text); if (!f.name) { var ls = linesOf(p), at = -1; ls.forEach(function (l, k) { if (at < 0 && icFrom(l.text)) at = k; }); f.name = nameFromLines(ls.slice(at + 1)).name; } return f; });
      });
    });
  }
  /* ---------- driving licence: the whole card, black-and-white and grey at the same time ---------- */
  function readLicence(cv, tick, all, alt) {
    var V = alt ? [false, 'ink'] : OPT.lic, PS = alt ? 11 : 3;
    return Promise.all([job('eng', prep(cv, null, 1500, V[0]), PS), job('eng', prep(cv, null, 1500, V[1]), PS)]).then(function (ps) {
      tick(); tick(); ps.forEach(function (p) { all.push(p.text); });
      var f = {}, nm = { name: '', conf: 0 };
      ps.forEach(function (p) { var ls = linesOf(p), a = nameAfterLabel(ls); if (!a.name) { var at = -1; ls.forEach(function (l, k) { if (at < 0 && icFrom(l.text)) at = k; }); a = { name: '', conf: 0 }; if (at > 0) { var k0 = at - 1; while (k0 >= 0 && !nameLike(ls[k0].text)) k0--; var k1 = k0; while (k1 > 0 && at - k1 < 3 && nameLike(ls[k1 - 1].text)) k1--; if (k0 >= 0) a = nameFromLines(ls.slice(k1, k0 + 1)); } if (!a.name) a = nameFromLines(at >= 0 ? ls.slice(at + 1) : ls); a.conf -= 10; } if (a.name && (a.conf > nm.conf || nameToks(a.name).length > nameToks(nm.name).length && a.conf > nm.conf - 15)) nm = a; });
      /* other countries' licences and international permits: "Surname RATHORE", "Name WAQAS YOUSUF" */
      var lv = {}; ps.forEach(function (p) { var o = labelValues(linesOf(p)); Object.keys(o).forEach(function (k) { if (!lv[k] || o[k].length > lv[k].length) lv[k] = o[k]; }); });
      if (lv.sur || lv.giv) { var ln2 = title(fixName([lv.giv, lv.sur].filter(Boolean).join(' '))); if (!nm.name || nameToks(ln2).length >= nameToks(nm.name).length) nm = { name: ln2, conf: 80 }; }
      f.name = nm.name;
      var text = ps.map(function (p) { return p.text; }).join('\n').toUpperCase();
      f.ic = icFrom(text);
      /* the validity runs from - to: the later date; an expiry far in the past is the issue date */
      var ds = dates(text).map(function (x) { return x.d; }).filter(function (d) { return d >= '1995'; }).sort();
      if (ds.length) f.licenceExp = ds[ds.length - 1];
      var lm = text.match(/\b(?:NO\.?\s*LESEN|LICEN[CS]E\s*NO\.?|NO\.?\s*LICEN[CS]E|D\.?L\.?\s*NO)\s*[:.]?\s*([A-Z0-9-]{6,16})/);
      if (lm) f.licenceNo = lm[1].replace(/-/g, '');
      else if (lv.no) f.licenceNo = lv.no;
      else if (f.ic) f.licenceNo = f.ic.replace(/-/g, ''); /* a Malaysian licence carries the IC number */
      if (lv.exp) { var de = dates(lv.exp); if (de.length) f.licenceExp = de[0].d; }
      else if (lv.issue && /VALID FOR (\d|ONE) YEAR/.test(text)) { var di = dates(lv.issue); if (di.length) { var yv = text.match(/VALID FOR (\d|ONE) YEAR/)[1]; f.licenceExp = (+di[0].d.slice(0, 4) + (yv === 'ONE' ? 1 : +yv)) + di[0].d.slice(4); } }
      if (lv.passport) f.passport = lv.passport;
      if (lv.nat) { var nt = lv.nat.replace(/[^A-Z ]/g, '').trim(); if (nt.length >= 4) f.nationality = title(nt.replace(/I$/, 'I')); }
      if (f.ic && /MALAYSIA/.test(text)) f.nationality = 'Malaysian';
      return f;
    });
  }
  /* "LABEL value" lines of licences from other countries -> {sur, giv, no, passport, nat, exp, issue} */
  function labelValues(ls) {
    var o = {}, R = [['sur', /^(SURNAME|FAMILY NAME|LAST NAME)\b\s*[:.]?\s*/], ['giv', /^(GIVEN NAMES?|FIRST NAMES?|NAME)\b\s*[:.]?\s*/], ['no', /^(PERMIT|LICEN[CS]E|DL|DRIVING LICEN[CS]E)\s*(NO|NUMBER|#)\.?\s*[:.]?\s*/],
      ['passport', /^PASSPORT\s*(NO|NUMBER)\.?\s*[:.]?\s*/], ['nat', /^NATIONALITY\b\s*[:.]?\s*/], ['exp', /^(DATE OF EXPIRY|EXPIRY( DATE)?|VALID (UNTIL|TILL|TO)|EXPIRES)\b\s*[:.]?\s*/], ['issue', /^(DATE OF ISSUE|ISSUE DATE|ISSUED( ON)?)\b\s*[:.]?\s*/]];
    ls.forEach(function (l, i) {
      R.forEach(function (r) {
        if (o[r[0]] || !r[1].test(l.text)) return;
        var v = l.text.replace(r[1], '').trim(); if (!v && ls[i + 1] && !labelish(ls[i + 1].text)) v = ls[i + 1].text;
        if (r[0] === 'sur' || r[0] === 'giv') v = nameLike(v.length >= 4 ? v : v + '    ') ? v.replace(/[^A-Z' -]/g, ' ').replace(/\s+/g, ' ').trim() : (/^[A-Z][A-Z' -]{2,}$/.test(v) ? v : '');
        if (r[0] === 'no' || r[0] === 'passport') { var m = v.replace(/\s/g, '').match(/[A-Z0-9-]{5,20}/); v = m ? m[0].replace(/-/g, '') : ''; }
        if (v) o[r[0]] = v;
      });
    });
    return o;
  }
  /* ---------- passport: the two lines of <<< (bottom of the open booklet) with a reader made for them, and the printed names ---------- */
  function readPassport(cv, tick, all) {
    var portrait = cv.height > cv.width * 1.1;
    var mrzBox = portrait ? [0, .74, 1, 1] : [0, .6, 1, 1], visBox = portrait ? [.2, .5, 1, .86] : [.2, .08, 1, .72];
    var vis = null, got = [];
    var tryMrz = function (src, box, lang, bin) {
      return job(lang, prep(src, box, 1500, bin), 6, UPPER + DIG + '<').then(function (p) { tick(); all.push(p.text); var m = mrzStrict(p.text); if (m) got.push(m); return m; }, function () { return null; });
    };
    /* each field from a reading whose check digit agreed */
    var merged = function () {
      var f = {}, by = got.slice().sort(function (a, b) { return b.ok - a.ok; }), pick = function (k, okKey) { for (var i = 0; i < by.length; i++) if (by[i].fields[k] && (!okKey || by[i].fields[okKey])) return by[i].fields[k]; return ''; };
      f.passport = pick('passport', 'noOk'); f.noOk = !!f.passport; if (!f.passport) f.passport = pick('passport');
      f.expiry = pick('expiry', 'expOk'); f.expOk = !!f.expiry; if (!f.expiry) f.expiry = pick('expiry');
      f.dob = pick('dob', 'dobOk') || pick('dob'); f.nationality = pick('nationality'); f.sex = pick('sex'); f.ic = pick('ic');
      /* the name most readings agree on, then the one with the fewest stray letters */
      var cands = {}, best = null;
      by.forEach(function (r) { var np = r.fields.nameParts; if (!np) return; var key = np.giv.join(' ') + '|' + np.sur.join(' '), c = cands[key] = cands[key] || { np: np, n: 0, l1: false, odd: np.giv.concat(np.sur).filter(function (t) { return t.length < 2; }).length }; c.n++; c.l1 = c.l1 || !!r.fields.l1ok; });
      /* rank: a sure first line, surname and given names apart (a << was read), most readings, fewest stray letters */
      var rank = function (c) { return (c.l1 ? 1000 : 0) + (c.np.giv.length ? 100 : 0) + c.n * 10 - c.odd; };
      Object.keys(cands).forEach(function (k) { var c = cands[k]; if (!best || rank(c) > rank(best)) best = c; });
      if (best) { f.nameParts = best.np; f.l1ok = best.l1; }
      return f;
    };
    var good = function () { var m = merged(); return m.noOk && m.expOk && m.l1ok; };
    var visP = job('eng', prep(cv, visBox, 1300, false), 4).then(function (p) { tick(); all.push(p.text); vis = p; }, function () {});
    var chain = Promise.all([tryMrz(cv, mrzBox, 'ocrb_int', false), tryMrz(cv, mrzBox, 'eng', false)])
      .then(function () { if (!good()) return Promise.all([tryMrz(cv, mrzBox, 'ocrb_int', true), tryMrz(cv, mrzBox, 'eng', true)]); })
      .then(function () {
        var m = merged(); if (m.noOk || m.expOk) return;
        /* the booklet put in sideways or upside down, or the lines outside the usual place: the whole picture, turned */
        var found = function () { var x = merged(); return x.noOk || x.expOk; };
        /* only the passport-line reader here: the plain one is slow on a whole picture with no lines in it */
        return tryMrz(cv, null, 'ocrb_int', false)
          .then(function () { if (!found()) return tryMrz(turn(cv, 90), null, 'ocrb_int', false); })
          .then(function () { if (!found()) return tryMrz(turn(cv, -90), null, 'ocrb_int', false); })
          .then(function () { if (!found()) return tryMrz(turn(cv, 180), null, 'ocrb_int', false); });
      });
    return Promise.all([chain, visP]).then(function () {
      var f = merged(), vt = vis ? vis.text.toUpperCase() : '', vn = vis ? visualName(linesOf(vis)) : '';
      var mn = f.nameParts ? title(f.nameParts.giv.concat(f.nameParts.sur).join(' ')) : '';
      var fixed = f.nameParts ? mrzWithVisual(f.nameParts, vt) : '';
      if (vn && (!mn || (!f.l1ok && nameScore(mn, vn) < .6))) f.name = vn; else f.name = fixed || mn;
      if (!f.expiry) { var ds = dates(vt).map(function (x) { return x.d; }).sort(); if (ds.length) f.expiry = ds[ds.length - 1]; }
      if (!f.passport) { var pm = vt.match(/\b([A-Z]{1,2}\d{6,8}[A-Z]?)\b/); if (pm) f.passport = pm[1]; }
      f.mrzOk = (f.noOk ? 1 : 0) + (f.expOk ? 1 : 0) + (f.l1ok ? 1 : 0);
      delete f.nameParts; delete f.noOk; delete f.expOk; delete f.l1ok;
      return f;
    });
  }
  /* the printed SURNAME and GIVEN NAMES of a passport photo page */
  function visualName(ls) {
    var sur = '', giv = '';
    for (var i = 0; i < ls.length - 1; i++) {
      var l = ls[i].text, nx = nameLike(ls[i + 1].text) || (/^[A-Z' -]{2,}$/.test(ls[i + 1].text) && !labelish(ls[i + 1].text) ? ls[i + 1].text : '');
      if (!nx) continue;
      if (/SURNAME|NOM\b|APELLIDO/.test(l) && !sur) sur = nx; else if (/GIVEN|PRENOM|FORENAME|NOMBRE/.test(l) && !giv) giv = nx;
    }
    return sur || giv ? title(fixName([giv, sur].filter(Boolean).join(' '))) : '';
  }
  /* the passport lines cut long names short and misread a filler now and then: the printed names put them right */
  function mrzWithVisual(parts, vt) {
    var words = {}; String(vt || '').replace(/[^A-Z\s]/g, ' ').split(/\s+/).forEach(function (w) { if (w.length >= 2 && !NOT_NAME.test(w) && !labelish(w)) words[w] = 1; });
    var vw = Object.keys(words);
    var fix = function (t, last) {
      if (words[t] || !vw.length) return [t];
      var best = null, bs = 0;
      vw.forEach(function (w) { var s = wsim(t, w); if (last && w.indexOf(t) === 0 && w.length > t.length) s = Math.max(s, .9); if (s > bs) { bs = s; best = w; } });
      if (best && bs >= .75) return [best];
      /* two names run together through a misread filler: DANKCRISTIAN */
      for (var i = 2; i < t.length - 2; i++) { var a = t.slice(0, i), b = t.slice(i + 1); if (words[a] && words[b]) return [a, b]; if (words[a] && words[t.slice(i)]) return [a, t.slice(i)]; }
      return [t];
    };
    var giv = [], sur = [];
    parts.giv.forEach(function (t, i) { giv = giv.concat(fix(t, i === parts.giv.length - 1)); });
    parts.sur.forEach(function (t, i) { sur = sur.concat(fix(t, i === parts.sur.length - 1 && !parts.giv.length)); });
    /* the last given name cut short by the line's length, and printed in full */
    if (giv.length && vw.length) { var lastG = giv[giv.length - 1]; vw.forEach(function (w) { if (w !== lastG && w.indexOf(lastG) === 0 && w.length > lastG.length && lastG.length >= 3) giv[giv.length - 1] = w; }); }
    var all = giv.concat(sur); if (!all.length) return '';
    return title(all.join(' '));
  }

  /* ---------- the plain reading of a text (kept for tests and other cards) ---------- */
  function parse(text, kind) {
    text = String(text || ''); var up = text.toUpperCase(), ls = linesOf({ text: up }), f = {};
    var mz = mrzStrict(text); if (mz && mz.ok >= 1 && (mz.fields.passport || mz.fields.name)) { kind = 'passport'; Object.assign(f, mz.fields); ['nameParts', 'noOk', 'dobOk', 'expOk', 'l1ok'].forEach(function (k) { delete f[k]; }); }
    var ic = icFrom(up); if (ic && kind !== 'passport') f.ic = ic;
    if (kind === 'ic' && f.ic) f.nationality = 'Malaysian';
    if (!f.name) { var a = nameAfterLabel(ls); if (!a.name) { var at = -1; ls.forEach(function (l, k) { if (at < 0 && icFrom(l.text)) at = k; }); a = nameFromLines(at >= 0 ? ls.slice(at + 1) : ls); } if (a.name) f.name = a.name; }
    if (kind === 'licence') {
      var ds = dates(up).map(function (x) { return x.d; }).sort(); if (ds.length) f.licenceExp = ds[ds.length - 1];
      var lm = up.match(/\b(?:NO\.?\s*LESEN|LICEN[CS]E\s*NO\.?|NO\.?\s*LICEN[CS]E)\s*[:.]?\s*([A-Z0-9-]{6,14})/);
      if (lm) f.licenceNo = lm[1].replace(/-/g, ''); else if (f.ic) f.licenceNo = f.ic.replace(/-/g, '');
    }
    if (kind === 'passport' && !f.expiry) { var pd = dates(up).map(function (x) { return x.d; }).sort(); if (pd.length) f.expiry = pd[pd.length - 1]; }
    return { fields: f, found: foundOf(f), kind: kind };
  }
  function foundOf(f) { var found = []; ['name', 'ic', 'passport', 'nationality', 'licenceNo', 'licenceExp'].forEach(function (k) { if (f[k]) found.push(k); }); return found; }

  /* ---------- find the card in a photo that was not put in the frame: small on a table, held in a hand, turned on its side,
     a screenshot of an app ---------- one quick reading of a small copy, turned until the writing reads; the card is placed
     from what is written on it (the IC number of a MyKad, the <<< lines of a passport, the writing of a licence) */
  function wordsOf(cv, psm) {
    return take('eng').then(function (it) {
      return it.w.setParameters({ tessedit_pageseg_mode: String(psm || 11), tessedit_char_whitelist: '', preserve_interword_spaces: '1' })
        .then(function () { return it.w.recognize(cv); })
        .then(function (r) { release('eng', it); var d = r && r.data || {}; return (d.words || []).map(function (w) { return { t: String(w.text || '').toUpperCase(), c: w.confidence || 0, b: w.bbox }; }); },
          function (e) { release('eng', it); throw e; });
    });
  }
  var CARD_WORDS = /^(MALAYSIA|KAD|PENGENALAN|IDENTITY|CARD|MYKAD|WARGANEGARA|LELAKI|PEREMPUAN|LESEN|MEMANDU|DRIVING|LICEN[CS]E|PASSPORT|PASPORT|NATIONALITY|SURNAME|GIVEN|NAMES?|BIRTH|EXPIRY|REPUBLIC|KINGDOM|VALIDITY|TEMPOH|ADDRESS|ALAMAT|ISLAM|NO)$/;
  function goodWord(w) { var t = w.t.replace(/[^A-Z0-9<-]/g, ''); return w.c >= 70 && t.length >= 3 && /[A-Z0-9]/.test(t) && (/[AEIOU]/.test(t) || /\d{3}/.test(t) || /<{3}/.test(t)); }
  function scoreWords(ws) { var s = 0; ws.forEach(function (w) { if (goodWord(w)) s += CARD_WORDS.test(w.t.replace(/[^A-Z]/g, '')) ? 3 : 1; }); return s; }
  function locate(cv, kind) {
    var k = Math.min(1, 1100 / Math.max(cv.width, cv.height)), sw = Math.round(cv.width * k);
    var small = prep(cv, null, sw, OPT.loc), best = null;
    var tryDeg = function (deg) {
      var im = deg ? turn(small, deg) : small;
      return wordsOf(im, 11).then(function (ws) { var s = scoreWords(ws); if (!best || s > best.s) best = { deg: deg, s: s, ws: ws, w: im.width, h: im.height }; return s; });
    };
    var order = cv.height > cv.width * 1.15 && kind !== 'passport' ? [90, 270, 0, 180] : [0, 90, 270, 180];
    var i = 0;
    var next = function () {
      if (i >= order.length || (best && best.s >= 14)) return Promise.resolve(best);
      return tryDeg(order[i++]).then(next);
    };
    return next().then(function (b) {
      if (!b || b.s < 3) return null;
      var ws = b.ws, W = b.w, H = b.h, box = null;
      var mrz = ws.filter(function (w) { var t = w.t.replace(/\s/g, ''); return t.length >= 18 && (t.match(/</g) || []).length >= 3; });
      var icw = ws.filter(function (w) { return /^\d{6}-?\d{2}-?\d{4}$/.test(w.t.replace(/[^0-9-]/g, '')) && w.t.replace(/\D/g, '').length === 12; })[0];
      if (kind === 'passport' && mrz.length) {
        var x0 = Math.min.apply(null, mrz.map(function (w) { return w.b.x0; })), x1 = Math.max.apply(null, mrz.map(function (w) { return w.b.x1; })), y1 = Math.max.apply(null, mrz.map(function (w) { return w.b.y1; }));
        var pw = (x1 - x0) / .9, ph = pw * 176 / 125, bottom = y1 + pw * .05;
        box = [x0 - pw * .05, bottom - ph, x0 - pw * .05 + pw, bottom];
      } else if (kind === 'ic' && icw) {
        var nw = icw.b.x1 - icw.b.x0, cw = nw / .33, ch = cw / 1.585;
        box = [icw.b.x0 - cw * .05, icw.b.y0 - ch * .26, icw.b.x0 - cw * .05 + cw, icw.b.y0 - ch * .26 + ch];
      } else {
        /* the writing that reads well, the outliers left out, with a margin */
        var g = ws.filter(goodWord); if (g.length < 3) return null;
        var xs = g.map(function (w) { return (w.b.x0 + w.b.x1) / 2; }).sort(function (a, b) { return a - b; }), ys = g.map(function (w) { return (w.b.y0 + w.b.y1) / 2; }).sort(function (a, b) { return a - b; });
        var q = function (a, p) { return a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * p)))]; };
        var mx = q(xs, .5), my = q(ys, .5), spanX = (q(xs, .9) - q(xs, .1)) * 1.25, spanY = (q(ys, .9) - q(ys, .1)) * 1.25;
        var near = g.filter(function (w) { var cx = (w.b.x0 + w.b.x1) / 2, cy = (w.b.y0 + w.b.y1) / 2; return Math.abs(cx - mx) <= spanX && Math.abs(cy - my) <= spanY; });
        var bx0 = Math.min.apply(null, near.map(function (w) { return w.b.x0; })), bx1 = Math.max.apply(null, near.map(function (w) { return w.b.x1; })), by0 = Math.min.apply(null, near.map(function (w) { return w.b.y0; })), by1 = Math.max.apply(null, near.map(function (w) { return w.b.y1; }));
        var m = Math.max(bx1 - bx0, by1 - by0) * .12;
        box = [bx0 - m, by0 - m, bx1 + m, by1 + m];
      }
      /* back to the full picture: turned the same way, the box cut out at full size */
      var big = b.deg ? turn(cv, b.deg) : cv, f = big.width / W;
      var bx = box.map(function (v) { return v * f; });
      var area = ((bx[2] - bx[0]) * (bx[3] - bx[1])) / (big.width * big.height);
      if (!b.deg && area > .7) return null; /* already a card filling the picture: leave it as it is */
      var out = document.createElement('canvas'); out.width = Math.max(1, Math.round(bx[2] - bx[0])); out.height = Math.max(1, Math.round(bx[3] - bx[1]));
      var cx = out.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, out.width, out.height); cx.drawImage(big, -bx[0], -bx[1]);
      return { cv: out, deg: b.deg, score: b.s };
    });
  }
  function readKind(cv, kind, tick, all, alt) { return kind === 'passport' ? readPassport(cv, tick, all) : kind === 'licence' ? readLicence(cv, tick, all, alt) : readIC(cv, tick, all, alt); }
  /* how good a reading is: the checked passport lines, the numbers, a name with two or more words */
  function worth(f, kind) { return (f.ic ? 2 : 0) + (f.passport ? 2 : 0) + (f.mrzOk || 0) + (f.name ? Math.min(2, nameToks(f.name).length) : 0) + (f.licenceExp ? 1 : 0); }

  function read(src, kind, onProgress, opts) {
    opts = opts || {};
    var t0 = Date.now(), steps = kind === 'passport' ? 3 : 3, done = 0;
    var step = function (p) { if (onProgress) onProgress(Math.min(1, p)); };
    progressFn = function (p) { step(Math.min(.3, p * .3)); };
    var tick = function () { done++; step(.32 + .66 * Math.min(1, done / steps)); };
    var list = people(opts.known); if (list.length) learn(list.map(function (p) { return p.name; }));
    var langs = kind === 'passport' ? [take('ocrb_int').then(function (it) { release('ocrb_int', it); })] : [];
    return Promise.all([getWorker(), toCanvas(src)].concat(langs)).then(function (a) {
      progressFn = null; step(.32);
      var cv = a[1], all = [];
      var p;
      /* a poor reading (no number, no whole name, nobody matched): find the card in the picture and read that, then read again
         another way; every reading is kept, and the customer is looked for in all of them (the number of one, the name of another) */
      var got = [], texts = [];
      var best = function () {
        var m = null, pick = null;
        if (list.length) {
          var alt = kind === 'passport' ? [] : icRaw(texts.join('\n')), names = got.map(function (f) { return f.name; }).filter(Boolean);
          var tries = got.slice();
          if (alt.length) { tries.push({ icAlt: alt }); names.forEach(function (n) { tries.push({ icAlt: alt, name: n }); }); }
          got.forEach(function (a) { got.forEach(function (b) { if (a !== b && (a.ic || a.passport) && b.name) tries.push({ ic: a.ic, passport: a.passport, licenceNo: a.licenceNo, name: b.name }); }); });
          tries.forEach(function (f, i) { var x = match(f, list); if (x && (!m || (x.by !== 'name') > (m.by !== 'name') || ((x.by !== 'name') === (m.by !== 'name') && x.score > m.score))) { m = x; pick = f; } });
        }
        if (!m && list.length && texts.length) m = textMatch(texts.join('\n'), list);
        var top = null; got.forEach(function (f) { if (!top || worth(f, kind) > worth(top, kind)) top = f; });
        /* a match by name only, while the card's own number (checked) is not that person's number: another person with a similar name */
        if (m && m.by === 'name') {
          var rec = list.filter(function (x) { return x && x.id === m.id; })[0] || {}, clash = false;
          got.forEach(function (f) {
            if (f.passport && f.mrzOk >= 1 && alnum(rec.passport).length >= 6 && ham(alnum(rec.passport), alnum(f.passport)) > 1) clash = true;
            if (f.ic && alnum(rec.ic).length === 12 && ham(alnum(rec.ic), alnum(f.ic)) > 2) clash = true;
          });
          if (clash) m = null;
        }
        if (!pick) pick = top; else if (got.indexOf(pick) < 0) pick = Object.assign({}, top, pick);
        return { f: pick || {}, m: m };
      };
      var enough = function () {
        var b = best(), f = b.f;
        if (list.length && b.m && b.m.by !== 'name') return true;
        if (kind === 'passport') return f.mrzOk >= 2 || !!(f.passport && b.m);
        /* a new customer: a clear, whole reading is enough, no need to look further */
        var whole = kind === 'ic' ? !!(f.ic && nameToks(f.name).length >= 2 && (f.nameConf || 0) >= 75) : !!(f.name && nameToks(f.name).length >= 2 && f.ic && f.licenceExp);
        if (list.length) return !!b.m || whole;
        return kind === 'ic' ? !!(f.ic && f.name) : !!(f.name && (f.ic || f.licenceExp));
      };
      var run = function (c, alt) { var a2 = []; return readKind(c, kind, tick, a2, alt).then(function (f) { got.push(f); texts.push(a2.join('\n')); }, function () {}); };
      var located = null;
      /* first PaddleOCR on the whole picture (it finds the writing itself, turned or small); Tesseract only when that is not enough */
      var paddle = function () {
        if (!window.PaddleRead || opts.paddle === false) return Promise.resolve();
        var go = function (c, turns) {
          return window.PaddleRead.lines(c).then(function (ls) {
            if (!ls) return;
            if (ls.tall > ls.n && turns.length) return go(turn(c, turns[0]), turns.slice(1)).then(function (r) { return r || ls; });
            return ls;
          });
        };
        return go(cv, [90]).then(function (ls) {
          if (!ls || !ls.length) return;
          var text = ls.map(function (l) { return l.text; }).join('\n').replace(/[くく〈＜‹«]/g, '<').replace(/（/g, '(').replace(/）/g, ')').replace(/[：]/g, ':').replace(/[，]/g, ',');
          tick(); texts.push(text);
          var r = parse(text, kind), f = r.fields;
          if (kind === 'passport') { var mz = mrzStrict(text); if (mz) { f.mrzOk = mz.ok; if (mz.fields.nameParts) f.name = title(mz.fields.nameParts.giv.concat(mz.fields.nameParts.sur).join(' ')); } }
          got.push(f);
        }, function () {});
      };
      p = paddle().then(function () { if (!got.length || !enough()) return run(cv, false); }).then(function () {
        if (enough() || opts.locate === false) return;
        return locate(cv, kind).then(function (L) { located = L; if (L) return run(L.cv, false); }, function () {});
      }).then(function () {
        if (enough() || opts.more === false) return;
        if (kind === 'passport') { var a3 = []; return readLicence(located ? located.cv : cv, tick, a3, false).then(function (g) { texts.push(a3.join('\n')); if (!got.some(function (f) { return f.name; }) && g.name) got.push({ name: g.name }); }, function () {}); }
        return run(located ? located.cv : cv, true);
      }).then(function () {
        var b = best(); all.length = 0; Array.prototype.push.apply(all, texts); return b;
      });
      return p.then(function (b) {
        var f = Object.assign({}, b.f); delete f.icAlt;
        var text = all.join('\n');
        /* a passport photo given as an IC (or the other way round) */
        if (kind !== 'passport' && !f.ic && !f.name) { var mz = mrzStrict(text); if (mz && mz.ok >= 2) { f = mz.fields; if (f.nameParts) f.name = title(f.nameParts.giv.concat(f.nameParts.sur).join(' ')); ['nameParts', 'noOk', 'dobOk', 'expOk', 'l1ok'].forEach(function (k) { delete f[k]; }); kind = 'passport'; } }
        if (kind === 'ic' && f.ic) f.nationality = 'Malaysian';
        var checked = f.mrzOk || 0; delete f.mrzOk; delete f.nameConf;
        Object.keys(f).forEach(function (k) { if (!f[k]) delete f[k]; });
        var m = b.m || match(f, list);
        if (m) { f.nameRead = f.name; f.name = m.name; }
        step(1);
        return { fields: f, found: foundOf(f), kind: kind, match: m, text: text, confidence: 0, checked: checked, ms: Date.now() - t0 };
      });
    }, function (e) { progressFn = null; throw e; });
  }
  return { read: read, locate: locate, textMatch: textMatch, icRaw: icRaw, parse: parse, match: match, learn: learn, nameScore: nameScore, mrz: mrzStrict, ic: icFrom, prep: prep, pass: pass, setInk: function (v) { INK = v; }, opts: OPT, worker: getWorker, toCanvas: toCanvas,
    warm: function (kind) { if (window.PaddleRead) window.PaddleRead.ready(); getWorker().catch(function () {}); if (kind === 'passport') take('ocrb_int').then(function (it) { release('ocrb_int', it); }, function () {}); } };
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
    var T = String(text || ''), up = T.toUpperCase().replace(/[‘’`]/g, "'"), lines = up.split(/\n/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean), r = { amount: null, date: '', time: '', ref: '', bank: '', from: '', to: '', found: [] }, m, i;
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
    /* who got it: "To", "Recipient", "Beneficiary", "Penerima" (a refund slip names the customer here); the name may be on the next line */
    var TOL = /^(?:TO|RECIPIENT(?: NAME)?|BENEFICIARY(?: NAME)?|PENERIMA|NAMA PENERIMA|PAYEE|TRANSFER TO|RECEIVER)\s*:?\s*/;
    for (i = 0; i < lines.length && !r.to; i++) {
      if (!TOL.test(lines[i])) continue;
      var tv = lines[i].replace(TOL, '').trim(); if (!tv && lines[i + 1]) tv = lines[i + 1];
      if (/^[A-Z][A-Z @'\/.-]{3,60}$/.test(tv) && !/ACCOUNT|SAVINGS|CURRENT|BANK|REFERENCE/.test(tv)) r.to = tv.trim();
    }
    return r;
  }
  /* ---------- PDF slips: the text inside the PDF is read directly; a scanned PDF (only a picture) is drawn and read like a photo ---------- */
  var PDFBASE = (window.FMS_VENDOR || '/m/js/vendor/') + 'pdfjs/', pdfP = null;
  function pdfLib() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return pdfP || (pdfP = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = PDFBASE + 'pdf.min.js';
      s.onload = function () { if (!window.pdfjsLib) { pdfP = null; rej(new Error('pdf')); return; } window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFBASE + 'pdf.worker.min.js'; res(window.pdfjsLib); };
      s.onerror = function () { pdfP = null; rej(new Error('Could not load the PDF reader. Check the internet connection.')); };
      document.head.appendChild(s);
    }));
  }
  function pdfBytes(src) { var b = atob(String(src).split(',')[1] || ''), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  /* the PDF's words put back into lines, top to bottom, left to right */
  function pdfLines(items) {
    var rows = [];
    items.forEach(function (it) {
      var t = String(it.str || ''); if (!t.trim()) return;
      var y = it.transform[5], x = it.transform[4], h = Math.abs(it.transform[3]) || 8, row = null;
      for (var i = 0; i < rows.length; i++) if (Math.abs(rows[i].y - y) < h * .5) { row = rows[i]; break; }
      if (!row) { row = { y: y, parts: [] }; rows.push(row); }
      row.parts.push({ x: x, t: t });
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    return rows.map(function (r) { r.parts.sort(function (a, b) { return a.x - b.x; }); return r.parts.map(function (p) { return p.t; }).join(' '); }).join('\n');
  }
  function readPdf(src, o) {
    return pdfLib().then(function (lib) { return lib.getDocument({ data: pdfBytes(src), isEvalSupported: false }).promise; }).then(function (doc) {
      return doc.getPage(1).then(function (pg) {
        return pg.getTextContent().then(function (tc) {
          var text = pdfLines(tc.items), r = parse(text);
          if (r.amount != null || r.ref) { r.text = text; r.confidence = 95; r.pdf = 'text'; return r; }
          var vp = pg.getViewport({ scale: Math.min(3, 1800 / Math.max(1, pg.getViewport({ scale: 1 }).width)) }), cv = document.createElement('canvas');
          cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
          return pg.render({ canvasContext: cx, viewport: vp }).promise.then(function () { return read(cv, o); }).then(function (r2) { r2.pdf = 'picture'; return r2; });
        });
      });
    });
  }
  function read(src, o) {
    o = o || {}; var step = function (p) { if (o.onProgress) o.onProgress(p); };
    if (/^data:application\/pdf/i.test(src || '')) return readPdf(src, o);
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
          ['amount', 'date', 'time', 'ref', 'bank', 'from', 'to'].forEach(function (k) { if ((r[k] == null || r[k] === '') && r2[k] != null && r2[k] !== '') { r[k] = r2[k]; if (r.found.indexOf(k) < 0 && k !== 'from' && k !== 'to') r.found.push(k); } });
          return r;
        });
      }).then(function (r) { r.text = texts.join('\n'); r.confidence = Math.round(conf); step(1); return r; });
    });
  }
  return { read: read, parse: parse };
})();

var IdCrop = (function () {
  /* cards lie flat; a passport stands up: the open booklet, its photo page (with the two lines of <<<) at the bottom */
  var RATIO = { ic: 85.6 / 54, licence: 85.6 / 54, passport: 125 / 176 };
  var TIP = { ic: 'Fill the frame with the card, writing the right way up', licence: 'Fill the frame with the licence, writing the right way up', passport: 'Photo page at the bottom, its <<< lines in the box' };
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
      '<div class="idc2-stage"><img class="idc2-img" alt="" draggable="false"><div class="idc2-frame' + (kind === 'passport' ? ' pp' : '') + '"><i></i><i></i><i></i><i></i><span class="idc2-g1"></span><span class="idc2-g2"></span><span class="idc2-mrz"></span></div><div class="idc2-tip">' + TIP[kind] + '</div></div>' +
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
    var tipEl = root.querySelector('.idc2-tip');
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
      var cv = crop(kind === 'passport' ? 1500 : 2000), small = document.createElement('canvas'); small.width = kind === 'passport' ? 1100 : 1400; small.height = Math.round(cv.height * small.width / cv.width); small.getContext('2d').drawImage(cv, 0, 0, small.width, small.height); var dataUrl = small.toDataURL('image/jpeg', .86);
      if (o.read === false) { finish({ dataUrl: dataUrl, kind: kind, fields: {}, found: [], text: '' }); return; }
      st.busy = true; root.classList.add('busy'); doneBtn.disabled = true;
      readBox.hidden = false; readBox.innerHTML = '<div class="idc2-bar"><i style="width:4%"></i></div><span>Reading the ' + (kind === 'passport' ? 'passport' : kind === 'licence' ? 'licence' : 'card') + '… the first time takes a few seconds</span>';
      var bar = readBox.querySelector('i');
      IdRead.read(cv, kind, function (p) { bar.style.width = Math.max(4, Math.round(p * 100)) + '%'; }, { known: o.known }).then(function (r) {
        var res = { dataUrl: dataUrl, kind: r.kind || kind, fields: r.fields, found: r.found, match: r.match || null, text: r.text, confidence: r.confidence };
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
      if (b.hasAttribute('data-kind')) { kind = b.getAttribute('data-kind'); [].forEach.call(root.querySelectorAll('[data-kind]'), function (x) { x.classList.toggle('on', x === b); }); frame.classList.toggle('pp', kind === 'passport'); tipEl.textContent = TIP[kind]; if (o.read !== false) IdRead.warm(kind); layout(); fill(); return; }
      var a = b.getAttribute('data-a');
      if (a === 'cancel') cancel();
      else if (a === 'done') done();
      else if (a === 'rl' || a === 'rr') { st.rot += a === 'rl' ? -90 : 90; st.base += a === 'rl' ? -90 : 90; st.s = Math.max(st.s, cover() * .5); paint(); }
      else if (a === 'fit') { st.rot = st.base; fill(); }
      else if (a === 'retake' && o.retake) { o.retake().then(function (src) { if (src) loadSrc(src); }, function () {}); }
    });
    root.tabIndex = -1; setTimeout(function () { try { root.focus({ preventScroll: true }); } catch (e) {} }, 50);
    /* start loading the reader while they line up the card */
    if (o.read !== false) setTimeout(function () { IdRead.warm(kind); }, 400);
    return { close: close };
  }
  return { open: open, RATIO: RATIO };
})();

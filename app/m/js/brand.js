/* ---------------- BRAND IDENTITY (#brand) ----------------
   The company's logo and colours, as on the computer app's Brand identity page: upload the logo, the colours are picked
   from it, or chosen by hand. The app, invoices, receipts and the website use them. The owner saves them for everyone
   (cloud.js FMS_SAVE_BRAND: orgs.identity and the logo in the company's files); the demo keeps them on this phone. */
var BRAND = { found: {}, draft: null };
function brHsl(h) { var c = C.rgb(h).map(function (v) { return v / 255; }), mx = Math.max.apply(0, c), mn = Math.min.apply(0, c), l = (mx + mn) / 2, d = mx - mn, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0; return [C.hue(h), s, l]; }
function brDist(a, b) { var x = C.rgb(a), y = C.rgb(b); return Math.sqrt(Math.pow(x[0] - y[0], 2) + Math.pow(x[1] - y[1], 2) + Math.pow(x[2] - y[2], 2)); }
/* the logo's colours, most used first, and the colour for each job picked from them */
function brRead(img) {
  var cv = document.createElement('canvas'), N = 80; cv.width = N; cv.height = N;
  var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, N, N);
  var px = cx.getImageData(0, 0, N, N).data, bins = {};
  for (var k = 0; k < px.length; k += 4) {
    if (px[k + 3] < 140) continue;
    var key = (px[k] >> 5) + ',' + (px[k + 1] >> 5) + ',' + (px[k + 2] >> 5), e = bins[key] || (bins[key] = { n: 0, r: 0, g: 0, b: 0 });
    e.n++; e.r += px[k]; e.g += px[k + 1]; e.b += px[k + 2];
  }
  var list = Object.keys(bins).map(function (key) { var e = bins[key]; return { hex: C.hex([e.r / e.n, e.g / e.n, e.b / e.n]).toUpperCase(), n: e.n }; })
    .filter(function (c) { return C.lum(c.hex) < .85 && c.n > 6; }).sort(function (a, b) { return b.n - a.n; });
  var sw = []; list.forEach(function (c) { if (sw.length < 8 && !sw.some(function (o) { return brDist(o, c.hex) < 60; })) sw.push(c.hex); });
  var vivid = sw.filter(function (h) { var x = brHsl(h); return x[1] > .28 && x[2] > .16 && x[2] < .82; }), darks = sw.filter(function (h) { return brHsl(h)[2] < .3; });
  var primary = vivid[0] || (darks[0] ? C.mix(darks[0], '#3366FF', .5).toUpperCase() : '#3366FF');
  var accent = vivid.filter(function (h) { return Math.abs(C.hue(h) - C.hue(primary)) > 30; })[0] || primary;
  var dark = darks[0] || C.mix(primary, '#000000', .78).toUpperCase();
  return { found: sw, primary: primary, dark: dark, accent: accent };
}
function brImg(src) { return new Promise(function (res) { if (!src) return res(null); var im = new Image(); im.crossOrigin = 'anonymous'; im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = src; }); }
function brOwner() { var p = staff(S.me); return window.FMS_CLOUD ? !!(p && p.role === 'owner') : can('users.manage'); }
function brLogoSrc() { var c = COMPANIES[CO] || {}; if (BRAND.draft && BRAND.draft.logo) return BRAND.draft.logo; if (!c.logo) return null; var u = imgSrc(c.logo); return /^data:image\/gif/.test(u || '') ? null : u; }
/* show the colours at once (the app's theme), save them for everyone */
function brApply(o, logo) {
  var c = COMPANIES[CO];
  c.primary = o.primary; c.dark = o.dark; c.accent = o.accent; c.colours = o.label;
  if (S.settings) { delete S.settings.primary; delete S.settings.dark; delete S.settings.accent; }
  applyTheme();
  if (window.FMS_SAVE_BRAND) {
    return window.FMS_SAVE_BRAND({ primary: o.primary, dark: o.dark, accent: o.accent, label: o.label, logo: logo || null }).then(function () { BRAND.draft = null; say(logo ? 'Logo and colours saved for everyone' : 'Colours saved for everyone'); render(false, true); },
      function (e) { say('Not saved: ' + (e.message || e)); });
  }
  if (logo) { c.logo = logo; MARKS[CO] = '<img alt="" src="' + logo + '" style="width:100%;height:100%;object-fit:contain;border-radius:inherit;background:#fff">'; BRAND.draft = null; }
  audit('Changed the brand ' + (logo ? 'logo and colours' : 'colours')); save(); say('Demo: shown on this phone'); render(false, true);
  return Promise.resolve();
}
VIEWS.brand = function () {
  var c = COMPANIES[CO] || {}, edit = brOwner(), src = brLogoSrc(), found = BRAND.found[CO] || [];
  var role = function (k, label, help) {
    var v = String(c[k] || '#000000').toUpperCase();
    return '<div class="card br-role"><div class="br-chip" style="background:' + v + ';color:' + (C.contrast(v, '#ffffff') >= 3 ? '#fff' : '#111') + '">' + v + '</div><div class="b">' + label + '</div><div class="small muted">' + help + '</div>' +
      (edit ? '<div class="br-pick">' + found.map(function (h) { return '<button type="button" class="' + (h === v ? 'on' : '') + '" style="background:' + h + '" data-role="' + k + '" data-hex="' + h + '" aria-label="Use ' + h + '"></button>'; }).join('') +
        '<label class="br-own" aria-label="Choose your own colour">' + I('paint') + '<input type="color" value="' + v.toLowerCase() + '" data-own="' + k + '"></label></div>' : '') + '</div>';
  };
  var html = topbar('Brand identity', { back: '#more' }) + '<main class="br-main">' +
    '<p class="small muted br-lead">Your logo and colours. The app, invoices, receipts and the website use them.' + (edit ? '' : ' Only the owner can change them.') + '</p>' +
    '<div class="card br-logo"><div class="br-stage">' + (src ? '<img alt="Logo" src="' + esc(src) + '">' : '<div class="br-mk">' + MARKS[CO] + '</div>') + '</div>' +
    (edit ? '<label class="btn"><input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden id="brFile">' + I('image') + (src ? 'Upload a new logo' : 'Upload your logo') + '</label>' : '') + '</div>' +
    (found.length ? '<div class="sec"><h2>Found in your logo</h2>' + (edit && src ? '<button type="button" class="st-edit" id="brAuto">Pick again</button>' : '') + '</div><div class="br-found">' + found.map(function (h) { return '<span><i style="background:' + h + '"></i>' + h + '</span>'; }).join('') + '</div>' : '') +
    '<div class="sec"><h2>Colours</h2></div>' +
    role('primary', 'Main colour', 'Buttons, links, the lines and headings on invoices and receipts') +
    role('dark', 'Dark colour', 'The top band of invoices and receipts, table headings') +
    role('accent', 'Second colour', 'Small highlights and some website designs') +
    '<div class="sec"><h2>Your receipt</h2></div><div class="qt-paper bill-paper" id="brDoc"><div class="bill-wait">' + I('file') + 'Making the preview…</div></div>' +
    '</main>';
  return { html: html, after: function () {
    if (src && !BRAND.found[CO]) brImg(src).then(function (im) { if (!im) return; try { BRAND.found[CO] = brRead(im).found; } catch (e) { BRAND.found[CO] = []; } if (route().name === 'brand') render(false, true); });
    var rc = (S.receipts || []).filter(function (r) { return !r.voided && r.kind !== 'summons'; })[0], inv = (S.invoices || []).filter(function (r) { return !r.voided; })[0], el = $('#brDoc');
    var doc = rc || inv;
    if (el && doc && window.BillDoc) {
      BillDoc.ready({ name: c.name, primary: c.primary, dark: c.dark, logo: BRAND.draft && BRAND.draft.logo || c.logo || null, own: (S.settings || {}).logo || null,
        url: window.FMS_FILE_URL || function (x) { var u = imgSrc(x); return Promise.resolve(/^data:image\/gif/.test(u || '') ? null : u); } }, false, '/m/js/').then(function (k) {
        var b = bk(doc.booking) || {}, st = B();
        var inp = BillDoc.fromRecord(rc ? 'receipt' : 'invoice', doc, { brand: k.brand, company: BillDoc.snapshot(st), bookingRef: b.code || '', receiptFooter: st.receiptFooter || '', invoiceFooter: st.invoiceFooter || '', payments: rc ? null : BillDoc.invoicePayments(b.payments || []) });
        if (document.body.contains(el)) el.innerHTML = BillDoc.svg(inp).split('</svg>')[0] + '</svg>';
      }).catch(function () { if (document.body.contains(el)) el.innerHTML = '<div class="bill-wait">The preview could not be made.</div>'; });
    } else if (el) el.innerHTML = '<div class="bill-wait">Your receipts show here once you have one.</div>';
    if (!edit) return;
    var f = $('#brFile');
    if (f) f.onchange = function () {
      var file = f.files[0]; if (!file) return;
      if (!/^image\//.test(file.type)) { say('Choose a picture (PNG, JPG or SVG)'); return; }
      var rd = new FileReader();
      rd.onload = function () {
        var url = rd.result;
        brImg(url).then(function (im) {
          if (!im) { say('That picture could not be read'); return; }
          /* big pictures are made smaller (kept as PNG so a see-through background stays) */
          var k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight));
          if (k < 1 || file.size > 900000) { var cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); url = cv.toDataURL('image/png'); }
          var r = brRead(im); BRAND.found[CO] = r.found; BRAND.draft = { logo: url };
          brApply({ primary: r.primary, dark: r.dark, accent: r.accent, label: 'Picked from your logo' }, url);
        });
      };
      rd.readAsDataURL(file);
    };
    var cur = function () { return { primary: c.primary, dark: c.dark, accent: c.accent, label: c.colours || '' }; };
    $$('[data-role]').forEach(function (b) { b.onclick = function () { var o = cur(); o[b.dataset.role] = b.dataset.hex; o.label = 'Picked from your logo'; brApply(o); }; });
    $$('[data-own]').forEach(function (x) { x.onchange = function () { var o = cur(); o[x.dataset.own] = x.value.toUpperCase(); o.label = 'Your own colours'; brApply(o); }; });
    var a = $('#brAuto'); if (a) a.onclick = function () { brImg(src).then(function (im) { if (!im) return; var r = brRead(im); BRAND.found[CO] = r.found; brApply({ primary: r.primary, dark: r.dark, accent: r.accent, label: 'Picked from your logo' }); }); };
  } };
};

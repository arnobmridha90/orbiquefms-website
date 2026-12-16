/* ===================================================================
   Page: Brand identity (#page=brand)
   Each company's own look: upload the logo, the colours are picked from it (or chosen by hand), and the whole app,
   the phone app, invoices, receipts and the website use them. Saved for the company through window.fmsSaveBrand
   (real app: orgs.identity + the logo in the company's files); the sample keeps it on this screen.
   =================================================================== */
var BRAND_PG = { found: {}, docs: null, saveT: null };

/* the distinct colours of a logo, most used first (white, near-white and see-through parts left out) */
function brandSwatches(img) {
  var cv = document.createElement('canvas'), N = 80; cv.width = N; cv.height = N;
  var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, N, N);
  var px = cx.getImageData(0, 0, N, N).data, bins = {};
  for (var k = 0; k < px.length; k += 4) {
    if (px[k + 3] < 140) continue;
    var key = (px[k] >> 5) + ',' + (px[k + 1] >> 5) + ',' + (px[k + 2] >> 5);
    var e = bins[key] || (bins[key] = { n: 0, r: 0, g: 0, b: 0 }); e.n++; e.r += px[k]; e.g += px[k + 1]; e.b += px[k + 2];
  }
  var list = Object.keys(bins).map(function (key) { var e = bins[key]; return { hex: C.hex([e.r / e.n, e.g / e.n, e.b / e.n]).toUpperCase(), n: e.n }; })
    .filter(function (c) { return C.lum(c.hex) < .85 && c.n > 6; }).sort(function (a, b) { return b.n - a.n; });
  var out = [];
  list.forEach(function (c) { if (out.length < 8 && !out.some(function (o) { return brandDist(o, c.hex) < 60; })) out.push(c.hex); });
  return out;
}
/* the colours for each job (core.js colorsFromImage), each moved onto the logo's own colour when it is that colour */
function brandPicked(img, sw) {
  var c = colorsFromImage(img), snap = function (h) { h = String(h).toUpperCase(); var best = null; (sw || []).forEach(function (x) { var dd = brandDist(x, h); if (dd < 40 && (!best || dd < best.d)) best = { h: x, d: dd }; }); return best ? best.h : h; };
  return { primary: snap(c.primary), secondary: snap(c.secondary), accent: snap(c.accent) };
}
function brandDist(a, b) { var x = C.rgb(a), y = C.rgb(b); return Math.sqrt(Math.pow(x[0] - y[0], 2) + Math.pow(x[1] - y[1], 2) + Math.pow(x[2] - y[2], 2)); }
function brandLoadImg(src) { return new Promise(function (res) { if (!src) return res(null); var im = new Image(); im.crossOrigin = 'anonymous'; im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = src; }); }
function brandCanEdit() { var b = B(); return b.real ? b.memberRole === 'owner' : can('billing.settings'); }
function brandSave(logo) {
  var b = B();
  clearTimeout(BRAND_PG.saveT);
  BRAND_PG.saveT = setTimeout(function () {
    if (!window.fmsSaveBrand) return;
    window.fmsSaveBrand({ primary: b.primary, dark: b.secondary, accent: b.accent, label: b.colorsLabel || '', logo: logo || null }).then(function (ok) { if (ok) UI.toast(logo ? 'Logo and colours saved for everyone. Phones pick them up the next time the app opens.' : 'Colours saved for everyone.'); });
  }, logo ? 0 : 700);
}

PAGES['brand'] = {
  title: 'Brand identity',
  render: function (root, ctx) {
    var b = B(), edit = brandCanEdit(), found = BRAND_PG.found[b.id] || [];
    var logoBox = function (bg, ink) { return '<div class="bi-stage" style="background:' + bg + ';color:' + ink + '">' + (b.logoImg ? '<img src="' + esc(b.logoImg) + '" alt="' + esc(b.name) + ' logo">' : '<span class="bi-mk">' + mark(b) + '</span><b>' + esc(b.short || b.name) + '</b>') + '</div>'; };
    var dark = b.secondary;
    var role = function (k, label, help) {
      return '<div class="bi-role"><div class="bi-chip" style="background:' + b[k] + ';color:' + C.onColor(b[k]) + '">' + esc(b[k]) + '</div><div class="t1c fw5">' + label + '</div><div class="b2">' + help + '</div>' +
        (edit ? '<div class="bi-pick">' + found.map(function (h) { return '<button type="button" title="' + h + '" aria-label="Use ' + h + '" data-role="' + k + '" data-hex="' + h + '" class="' + (h === String(b[k]).toUpperCase() ? 'on' : '') + '" style="background:' + h + '"></button>'; }).join('') +
          '<label class="bi-own" title="Choose your own colour"><input type="color" value="' + String(b[k]).toLowerCase() + '" data-own="' + k + '" aria-label="Choose your own ' + label.toLowerCase() + '">' + i('color-picker') + '</label></div>' : '') + '</div>';
    };
    root.innerHTML = '<div class="pg-h"><div><h1>Brand identity</h1><p>Your logo and colours. The app on computers and phones, invoices, receipts, the booking form and the website all use them.</p></div></div>' +
      (edit ? '' : UI.alert('Only the owner can change the logo and colours.', 'info')) +
      '<div class="bi-grid">' +
      '<div class="card"><div class="card-h"><div><h3>Your logo</h3><p>PNG, SVG or JPG. A see-through background works best.</p></div></div><div class="card-b col gap16">' +
      '<div class="bi-stages">' + logoBox('#FFFFFF', '#1a1a1a') + logoBox(dark, C.onColor(dark)) + '</div>' +
      (edit ? '<label class="bi-drop" data-drop>' + i('upload') + '<div><b>Upload your logo</b> or drop it here. The colours are picked from it straight away.</div><input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden data-bi-file></label>' : '') +
      '</div></div>' +
      '<div class="card"><div class="card-h"><div><h3>Live preview</h3><p>How the colours look in the app</p></div></div><div class="card-b">' +
      '<div class="bi-mini"><div class="bi-side"><div class="bi-ml">' + mark(b) + '<b>' + esc(b.short || b.name) + '</b></div><div class="bi-mi on">' + i('layout-dashboard') + 'Dashboard</div><div class="bi-mi">' + i('calendar-event') + 'Bookings</div><div class="bi-mi">' + i('car') + 'Cars</div></div>' +
      '<div class="bi-main"><div class="row gap8 wrap">' + UI.btn('Add Booking', { icon: 'plus', size: 'sm' }) + UI.chip('Selected', 'pri') + '<span class="bi-badge">5</span></div>' +
      '<div class="bi-hero"><span>Income</span><b>RM 12,480.00</b></div><a class="bi-link">View report</a></div></div></div></div>' +
      '</div>' +
      '<div class="card"><div class="card-h"><div><h3>Colours</h3><p>' + (found.length ? 'Picked from your logo. Tap a colour from the logo for each job, or choose your own.' : b.logoImg ? 'Reading your logo…' : 'Upload your logo to have the colours picked from it, or choose them yourself.') + '</p></div>' +
      (edit && b.logoImg ? UI.btn('Pick from the logo again', { kind: 'o', size: 'sm', icon: 'sparkles', attrs: { 'data-auto': '1' } }) : '') + '</div><div class="card-b col gap16">' +
      (found.length ? '<div><div class="b2 fw5" style="margin-bottom:6px">Found in your logo</div><div class="bi-found">' + found.map(function (h) { return '<span><i style="background:' + h + '"></i>' + h + '</span>'; }).join('') + '</div></div>' : '') +
      '<div class="bi-roles">' + role('primary', 'Main colour', 'Buttons, the selected menu item, links, the lines and headings on invoices and receipts.') +
      role('secondary', 'Dark colour', 'The top band of invoices and receipts, table headings, the big income card.') +
      role('accent', 'Second colour', 'Small highlights and some website designs.') + '</div>' +
      UI.alert('Text on a coloured fill is white on dark colours and black on light ones, so every brand stays readable. Pages, layout and documents stay the same for every company: only the logo and colours change.', 'pri') +
      '</div></div>' +
      '<div class="card"><div class="card-h"><div><h3>Your documents</h3><p>Your latest invoice and receipt with these colours and logo</p></div></div><div class="card-b"><div class="bi-docs" data-docs><p class="b2">Making the preview…</p></div></div></div>';

    var drawDocs = function () {
      var el = root.querySelector('[data-docs]'); if (!el || typeof invModel !== 'function') return;
      var d = D(), iv = (d.invoices || []).filter(function (x) { return x.status !== 'Void'; }).slice(-1)[0], rc = (d.receipts || []).filter(function (x) { return x.status !== 'Void'; }).slice(-1)[0];
      var ms = [iv && invModel(iv.no), rc && invModel(rc.no)].filter(Boolean);
      if (!ms.length) { el.innerHTML = '<p class="b2">Your invoices and receipts show here once you have one.</p>'; return; }
      Promise.all(ms.map(function (m) { return invBillInput(m, false); })).then(function (rs) {
        if (!document.body.contains(el)) return;
        el.innerHTML = rs.map(function (r) { return '<div class="bi-doc">' + BillDoc.svg(r.inp).split('</svg>')[0] + '</svg></div>'; }).join('');
      }, function (e) { console.error(e); el.innerHTML = '<p class="b2">The preview could not be made.</p>'; });
    };
    drawDocs();

    var useLogo = function (src, fresh) {
      brandLoadImg(src).then(function (img) {
        if (!img) { if (fresh) UI.toast('That picture could not be read. Try a PNG or JPG.', { tone: 'warn' }); return; }
        var sw = []; try { sw = brandSwatches(img); } catch (e) { sw = []; }
        BRAND_PG.found[b.id] = sw;
        if (fresh) {
          var c = brandPicked(img, sw); b.primary = c.primary; b.secondary = c.secondary; b.accent = c.accent; b.colorsLabel = 'Picked from your logo';
          b.logoImg = src; b.brandRef = null; b.mark = '<img src="' + src + '" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:inherit;background:#fff">';
          applyTheme(b); setLog(me().name + ' uploaded a new logo'); brandSave(src);
        }
        render();
      });
    };
    if (b.logoImg && !BRAND_PG.found[b.id]) useLogo(b.logoImg, false);

    if (!edit) return;
    var file = root.querySelector('[data-bi-file]'), drop = root.querySelector('[data-drop]');
    var take = function (f) {
      if (!f) return;
      if (!/^image\//.test(f.type)) { UI.toast('Choose an image file (PNG, JPG or SVG).', { tone: 'warn' }); return; }
      if (f.size > 8 * 1048576) { UI.toast('That file is bigger than 8 MB.', { tone: 'warn' }); return; }
      UI.readImage(f, { max: 1200, png: true }).then(function (r) { useLogo(r.dataUrl, true); });
    };
    if (file) file.addEventListener('change', function () { take(file.files[0]); });
    if (drop) {
      drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
      drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); });
    }
    var set = function (k, hex, label) { b[k] = hex.toUpperCase(); b.colorsLabel = label; applyTheme(b); brandSave(null); };
    root.querySelectorAll('[data-role]').forEach(function (x) { x.addEventListener('click', function () { set(x.getAttribute('data-role'), x.getAttribute('data-hex'), 'Picked from your logo'); setLog(me().name + ' changed the brand colours'); render(); }); });
    root.querySelectorAll('[data-own]').forEach(function (x) {
      x.addEventListener('input', function () { b[x.getAttribute('data-own')] = x.value.toUpperCase(); applyTheme(b); });
      x.addEventListener('change', function () { set(x.getAttribute('data-own'), x.value, 'Your own colours'); setLog(me().name + ' changed the brand colours'); render(); });
    });
    var auto = root.querySelector('[data-auto]');
    if (auto) auto.addEventListener('click', function () {
      brandLoadImg(b.logoImg).then(function (img) { if (!img) return; var c = brandPicked(img, BRAND_PG.found[b.id] || []); b.primary = c.primary.toUpperCase(); b.secondary = c.secondary.toUpperCase(); b.accent = c.accent.toUpperCase(); b.colorsLabel = 'Picked from your logo'; applyTheme(b); brandSave(null); render(); UI.toast('Colours picked from your logo again.'); });
    });
  },
  search: [{ label: 'Upload the logo', icon: 'upload', keywords: 'logo brand colours colors theme identity', run: function (ctx) { ctx.go('brand'); } }]
};

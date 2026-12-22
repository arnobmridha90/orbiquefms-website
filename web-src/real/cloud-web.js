/* ===================================================================
   Real web app: signs in with Supabase, opens the company named by the address (<slug>.orbiquefms.com, or ?co=<slug>),
   reads its records and turns them into the shapes the web pages use (see CONTRACT.md and data.js), then starts the app.
   Records are stored in the shape the phone app uses (app/m), so this file is the bridge between the two.
   Changes to bookings, payments, customers and tasks are saved back (see setupSaving); a company fed by another system
   (identity.mirror) saves only the kinds in identity.mirror.writable, the rest stays on this screen.
   =================================================================== */
(function () {
  var cfg = window.FMS_CONFIG || {};
  var RECOVERY = /type=recovery/.test(location.hash);
  var sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'fms.auth' } });
  var host = document.getElementById('app');
  var esc0 = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  /* call one of the company's server functions (google-reviews and others) as the signed-in person; answers the JSON, or fails with its error */
  var callFn = function (name, body) {
    return sb.auth.getSession().then(function (r) {
      var tok = r.data && r.data.session ? r.data.session.access_token : '';
      return fetch(cfg.url + '/functions/v1/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key, Authorization: 'Bearer ' + tok }, body: JSON.stringify(Object.assign({ org: ORG }, body || {})) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'No answer from the server. Try again.'); return j; }); },
      function (e) { throw e && e.message && !/fetch/i.test(e.message) ? e : new Error('No connection. Try again.'); });
  };
  window.FMS_CLOUD = { sb: sb, fn: callFn };

  /* ---------- which company: the first part of the address, or ?co= ---------- */
  var RESERVED = ['app', 'www', 'staff-preview'];
  function hostSlug() {
    var m = /^([a-z0-9][a-z0-9-]{1,40})\.orbiquefms\.com$/i.exec(location.hostname);
    return m && RESERVED.indexOf(m[1].toLowerCase()) < 0 ? m[1].toLowerCase() : null;
  }
  function wantedSlug() {
    var q = (location.search.match(/[?&]co=([\w-]+)/) || [])[1];
    return q ? q.toLowerCase() : hostSlug();
  }
  /* each company's own address; off orbiquefms.com (test copies) the same page with ?co= */
  function addressOf(slug) {
    return /(^|\.)orbiquefms\.com$/i.test(location.hostname) ? 'https://' + slug + '.orbiquefms.com/' : location.pathname + '?co=' + encodeURIComponent(slug);
  }
  /* the company named by the address, before sign-in: its name and colours only (public.company_face) */
  var FACE = null;
  function colourOk(c) { return /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : null; }
  function faceMark(f) {
    var ini = String(f.short || f.name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase();
    return '<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true"><rect width="64" height="64" rx="14" fill="' + (colourOk(f.dark) || colourOk(f.primary) || '#244060') + '"/><text x="32" y="41" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="24" fill="' + (colourOk(f.accent) || '#C8A444') + '">' + esc0(ini) + '</text></svg>';
  }

  /* ---------- our own small screens (before the app starts) ---------- */
  var CSS = '<style>.cw{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F4F5F8;font-family:Inter,system-ui,sans-serif;padding:16px}' +
    '.cw-card{background:#fff;border-radius:16px;box-shadow:0 8px 30px rgba(20,30,50,.08);padding:28px;width:100%;max-width:380px}' +
    '.cw h1{font-size:20px;margin:12px 0 4px;color:#16171B}.cw p{color:#5b6070;font-size:14px;margin:0 0 16px;line-height:1.5}' +
    '.cw label{display:block;font-size:13px;font-weight:600;color:#33384a;margin:12px 0 6px}.cw input{width:100%;box-sizing:border-box;border:1px solid #d5d8e0;border-radius:10px;padding:11px 12px;font-size:15px}' +
    '.cw button{width:100%;margin-top:16px;border:0;border-radius:10px;padding:12px;font-size:15px;font-weight:600;background:#244060;color:#fff;cursor:pointer}.cw button[disabled]{opacity:.6}' +
    '.cw .lnk{background:none;color:#244060;margin-top:10px;font-weight:500}.cw .msg{border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:8px}.cw .err{background:#fdecec;color:#9b1c1c}.cw .ok{background:#e8f1fb;color:#1d4f86}' +
    '.cw-spin{width:28px;height:28px;border:3px solid #dfe3ea;border-top-color:#244060;border-radius:50%;animation:cwspin 1s linear infinite;margin:0 auto 12px}@keyframes cwspin{to{transform:rotate(360deg)}}</style>';
  var LOGO = '<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#244060"/><circle cx="32" cy="32" r="15" fill="none" stroke="#C8A444" stroke-width="5"/><circle cx="32" cy="32" r="5" fill="#C8A444"/></svg>';
  function screen(inner) {
    var brand = FACE ? '<style>.cw button{background:' + (colourOk(FACE.dark) || colourOk(FACE.primary) || '#244060') + '}.cw .lnk{background:none;color:' + (colourOk(FACE.dark) || colourOk(FACE.primary) || '#244060') + '}</style>' : '';
    host.innerHTML = CSS + brand + '<div class="cw"><div class="cw-card">' + (FACE ? faceMark(FACE) : LOGO) + inner + '</div></div>';
  }
  function loading(text) { screen('<div style="text-align:center;padding:12px 0"><div class="cw-spin"></div><p>' + esc0(text) + '</p></div>'); }

  /* sign in with a username or an email: an email tries the normal FMS sign-in first; a username (or an email that did not
     work) goes to the staff-auth function, which also accepts the password from the system the company came from */
  function staffSignIn(name, pass, company) {
    name = String(name || '').trim();
    var viaFn = function () {
      return fetch(cfg.url + '/functions/v1/staff-auth', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key }, body: JSON.stringify({ op: 'login', username: name, password: pass, company: company || undefined }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (x) {
          if (!x.ok || !x.j.access_token) return { error: (x.j && x.j.error) || 'That username and password do not match.' };
          return sb.auth.setSession({ access_token: x.j.access_token, refresh_token: x.j.refresh_token }).then(function (r) { return r.error ? { error: r.error.message } : {}; });
        }, function () { return { error: 'No connection. Check the internet and try again.' }; });
    };
    if (name.indexOf('@') > 0) return sb.auth.signInWithPassword({ email: name, password: pass }).then(function (r) { return r.error ? viaFn() : {}; });
    return viaFn();
  }
  function signIn(msg, isErr) {
    screen('<h1>Sign in</h1><p>' + (FACE ? esc0(FACE.name) + ' · Orbique FMS' : 'Orbique FMS') + '</p>' + (msg ? '<div class="msg ' + (isErr ? 'err' : 'ok') + '">' + esc0(msg) + '</div>' : '') +
      '<form id="cwF"><label>Username or email</label><input id="cwE" type="text" autocomplete="username" autocapitalize="none" spellcheck="false"><label>Password</label><input id="cwP" type="password" autocomplete="current-password">' +
      '<button id="cwGo">Sign in</button><button type="button" class="lnk" id="cwForgot">Forgot password, or first time here?</button></form>');
    var em = document.getElementById('cwE'), pw = document.getElementById('cwP');
    try { em.value = localStorage.getItem('fms.lastEmail') || ''; } catch (x) { /* private window */ }
    (em.value ? pw : em).focus();
    document.getElementById('cwF').onsubmit = function (ev) {
      ev.preventDefault();
      var b = document.getElementById('cwGo'); b.disabled = true; b.textContent = 'Signing in…';
      staffSignIn(em.value, pw.value, wantedSlug()).then(function (r) {
        if (r.error) return signIn(r.error, true);
        try { localStorage.setItem('fms.lastEmail', em.value.trim()); } catch (x) { /* private window */ }
        afterSignIn();
      });
    };
    document.getElementById('cwForgot').onclick = function () {
      var a = em.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(a)) return signIn('Type your email first, then tap this again. No email? Ask the owner to set a new password for you in Team.', true);
      sb.auth.resetPasswordForEmail(a, { redirectTo: location.origin + location.pathname }).then(function (r) {
        signIn(r.error ? r.error.message : 'We sent a link to ' + a + '. Open it to set your password.', !!r.error);
      });
    };
  }
  function setPassword() {
    screen('<h1>Choose a password</h1><p>At least 8 characters.</p><form id="cwN"><label>New password</label><input id="cwNP" type="password" autocomplete="new-password"><button id="cwNB">Save password</button></form>');
    document.getElementById('cwN').onsubmit = function (ev) {
      ev.preventDefault();
      var v = document.getElementById('cwNP').value, b = document.getElementById('cwNB');
      if (v.length < 8) return;
      b.disabled = true; b.textContent = 'Saving…';
      sb.auth.updateUser({ password: v }).then(function (r) {
        if (r.error) { b.disabled = false; b.textContent = 'Save password'; alert(r.error.message); return; }
        history.replaceState(null, '', location.pathname + location.search); afterSignIn();
      });
    };
  }
  window.cloudSignOut = function () {
    loading('Signing out…');
    var out = function () { location.replace(location.pathname); };
    /* forget this browser's session even if the server cannot be reached */
    sb.auth.signOut({ scope: 'local' }).then(out, out);
  };

  function boot() {
    loading('Opening…');
    var slug = wantedSlug();
    if (!slug) return boot2();
    sb.rpc('company_face', { p_slug: slug }).then(function (r) {
      if (!r.error && !r.data && hostSlug()) return screen('<h1>No company here</h1><p><b>' + esc0(location.hostname) + '</b> is not a company on Orbique FMS. Check the address, or ask your company for its link.</p><button onclick="location.href=\'https://orbiquefms.com\'">Go to orbiquefms.com</button>');
      if (r.data) { FACE = r.data; document.title = FACE.name + ' · Orbique FMS'; }
      boot2();
    }, boot2);
  }
  function boot2() {
    if (RECOVERY) { sb.auth.getSession().then(function (s) { if (s.data.session) setPassword(); else signIn('That link has expired or was already used. Tap "Forgot password" for a new one.', true); }); return; }
    sb.auth.getSession().then(function (s) { if (s.data.session) afterSignIn(); else signIn(); });
  }
  function afterSignIn() {
    loading('Loading your company…');
    sb.rpc('my_context').then(function (r) {
      if (r.error) return signIn('Could not open your account: ' + r.error.message, true);
      var list = (r.data.workspaces || []).filter(function (w) { return w.memberStatus === 'active'; });
      var slug = wantedSlug(), ws = list.filter(function (w) { return w.slug === slug; })[0] || (!slug && list.length === 1 ? list[0] : null);
      if (!ws) {
        var go = function (w) { return '<button onclick="location.href=\'' + esc0(addressOf(w.slug)) + '\'">' + esc0(w.name) + '</button>'; };
        if (slug) return screen('<h1>Not your company</h1><p>Your account (' + esc0(r.data.email) + ') is not part of ' + esc0(FACE ? FACE.name : slug) + '.' +
          (list.length ? ' Open your own company instead:</p>' + list.map(go).join('') : ' Ask its owner to add you.</p>') + '<button class="lnk" onclick="cloudSignOut()">Sign in with another account</button>');
        if (!list.length) return screen('<h1>No company yet</h1><p>Your account (' + esc0(r.data.email) + ') is not part of a company. Ask your company’s owner to add you.</p><button onclick="cloudSignOut()">Sign out</button>');
        return screen('<h1>Choose a company</h1>' + list.map(go).join('') + '<button class="lnk" onclick="cloudSignOut()">Sign out</button>');
      }
      load(ws, r.data);
    });
  }
  function pageAll(q, wide) {
    /* pages of 1,000 rows; 'wide' asks for that many pages at once (then more if the last one was full), which is much quicker than one after another */
    var out = [], size = 1000, n = wide || 1;
    function batch(from) {
      var jobs = []; for (var k = 0; k < n; k++) jobs.push(q().range(from + k * size, from + (k + 1) * size - 1));
      return Promise.all(jobs).then(function (rs) {
        var full = true;
        rs.forEach(function (r) { if (r.error) throw r.error; if (full) out = out.concat(r.data); if (r.data.length < size) full = false; });
        return full ? batch(from + n * size) : out;
      });
    }
    return batch(0);
  }
  function load(ws, ctx) {
    Promise.all([
      sb.from('orgs').select('id,slug,name,identity,next_no,status').eq('id', ws.id).single(),
      /* records_light = records with each booking's drawn signature left out (fetched when an agreement is made); see supabase/migrations/0006 */
      pageAll(function () { return sb.from('records_light').select('coll,id,data,deleted').eq('org_id', ws.id).eq('deleted', false).order('coll').order('id'); }, 6)
        .catch(function () { return pageAll(function () { return sb.from('records').select('coll,id,data,deleted').eq('org_id', ws.id).eq('deleted', false).order('coll').order('id'); }, 6); }),
      pageAll(function () { return sb.from('blobs').select('key,data').eq('org_id', ws.id).order('key'); })
    ]).then(function (res) {
      if (res[0].error) throw res[0].error;
      var org = res[0].data, colls = {}, blobs = {};
      res[1].forEach(function (r) { (colls[r.coll] = colls[r.coll] || []).push(r.data); });
      /* a blob is saved as { v: value } (the phone app reads it the same way) */
      res[2].forEach(function (b) { blobs[b.key] = b.data && typeof b.data === 'object' && 'v' in b.data ? b.data.v : b.data; });
      start(org, colls, blobs, ws, ctx);
    }).catch(function (e) { console.error(e); signIn('Could not load the company: ' + (e.message || e), true); });
  }

  /* ---------- files: 'file:<path>' references become signed links when shown ---------- */
  var ORG = null, urlCache = {}, FILES = [], TRIED = {}, WANT = {}, wantT = null, drawT = null;
  var MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf' };
  function fileObj(ref, name) {
    if (!ref) return null;
    if (typeof ref === 'object') return ref;
    var path = String(ref).replace(/^file:/, ''), nm = name || path.split('/').pop(), ext = (nm.split('.').pop() || '').toLowerCase();
    var f = { name: nm, size: 0, path: path, ref: ref, type: MIME[ext] || '' }, own;
    /* f.dataUrl is the file's signed link. It is fetched the first time a page asks for it (a few hundred at a time) and the page
       redraws when the links arrive. Signing every file up front cost ~5 MB of links per sign-in. A picture picked on this
       computer replaces it (the setter). */
    Object.defineProperty(f, 'dataUrl', { enumerable: true, configurable: true,
      get: function () { if (own !== undefined) return own; var u = urlCache[path]; if (u) return u; if (ORG && !TRIED[path]) wantFile(path); return undefined; },
      set: function (v) { own = v; } });
    FILES.push(f);
    return f;
  }
  function wantFile(path) { WANT[path] = 1; if (!wantT) wantT = setTimeout(signWanted, 30); }
  function signWanted() {
    wantT = null;
    var list = Object.keys(WANT); WANT = {}; if (!list.length) return;
    list.forEach(function (p) { TRIED[p] = 1; });
    var chunks = []; for (var k = 0; k < list.length; k += 300) chunks.push(list.slice(k, k + 300));
    Promise.all(chunks.map(function (ch) {
      return sb.storage.from('company-files').createSignedUrls(ch.map(function (p) { return ORG + '/' + p; }), 86400).then(function (r) {
        (r.data || []).forEach(function (x, n) { if (x && x.signedUrl) urlCache[ch[n]] = x.signedUrl; });
      }).catch(function (e) { console.warn('signed links', e); });
    })).then(redrawSoon);
  }
  /* redraw the open page once new links (or small car pictures) arrive; never over something half-typed */
  function redrawSoon() {
    clearTimeout(drawT);
    drawT = setTimeout(function () {
      if (!window.FMS_SAVE) return;
      if (window.UI && UI.isDirty && UI.isDirty()) { drawT = setTimeout(redrawSoon, 3000); return; }
      try { emit('data', { coll: 'refresh', op: 'files' }); } catch (e) { console.warn('redraw after links', e); }
    }, 60);
  }
  /* small pictures (cars on lists and calendars): a resized copy made by storage, ~20 KB instead of ~2.5 MB */
  var THUMB = {}, THUMB_TRIED = {};
  function thumbUrl(path, w) {
    var key = w + ':' + path; if (THUMB[key]) return THUMB[key];
    if (!ORG || THUMB_TRIED[key]) return null;
    THUMB_TRIED[key] = 1;
    sb.storage.from('company-files').createSignedUrl(ORG + '/' + path, 86400, { transform: { width: w, quality: 70, resize: 'contain' } }).then(function (r) {
      if (r && r.data && r.data.signedUrl) { THUMB[key] = r.data.signedUrl; redrawSoon(); }
    }).catch(function (e) { console.warn('car picture', e); });
    return null;
  }
  window.fmsThumbUrl = thumbUrl;
  function carPhotoPath(c) {
    var f = c && (c.image || (c.gallery || [])[0]);
    return f && f.path && !f.del ? f.path : null;
  }
  /* the car's picture on cards, lists, schedules and the calendar */
  if (typeof carsThumb === 'function') {
    var demoThumb = carsThumb;
    window.carsThumb = carsThumb = function (c, cls) {
      var p = c && !c.thumb && carPhotoPath(c), u = p && thumbUrl(p, 240);
      return u ? '<span class="cr-thumb ' + (cls || '') + '"><img src="' + u + '" alt="' + esc(carName(c)) + '" loading="lazy"></span>' : demoThumb(c, cls);
    };
  }
  /* links come when a page asks (see fileObj); this only waits for nothing, kept so the callers stay simple */
  function signAll(done) { done(); }
  /* a booking's drawn signature (left out when signing in): fetched when an agreement is made */
  window.fmsBookingSignature = function (id) {
    if (!ORG || !id) return Promise.resolve(null);
    return sb.from('records').select('sig:data->>signature').eq('org_id', ORG).eq('coll', 'bookings').eq('id', id).maybeSingle()
      .then(function (r) { var v = r && r.data && r.data.sig; return v && v !== 'lazy:sig' ? v : null; }, function () { return null; });
  };
  window.fmsFileUrl = function (f) {
    var path = f && (f.path || (typeof f === 'string' ? f.replace(/^file:/, '') : null));
    if (!path || !ORG) return Promise.resolve(null);
    if (urlCache[path]) return Promise.resolve(urlCache[path]);
    return sb.storage.from('company-files').createSignedUrl(ORG + '/' + path, 3600).then(function (r) { if (r.error) return null; urlCache[path] = r.data.signedUrl; return urlCache[path]; });
  };

  /* ---------- the bridge: phone-app records -> web-app data ---------- */
  /* a day with no time is midnight in the company's time zone (tz.js reads 'T00:00:00' as company time) */
  var DT = function (v) { if (!v) return null; var d = new Date(v.length === 10 ? v + 'T00:00:00' : v); return isNaN(d) ? null : d; };
  var NUM = function (v) { return +v || 0; };
  var PAY_FIX = { 'deposit due': 'Deposit due', 'deposit received': 'Deposit Received', 'full payment received': 'Full Payment Received', 'extension due': 'Extension due', 'extension paid': 'Extension paid', 'refund pending': 'Refund Pending', 'deposit refunded': 'Deposit Refunded' };
  var ROLE = { owner: 'role-owner', manager: 'role-manager', frontdesk: 'role-front', accountant: 'role-accountant', fleet: 'role-fleet', readonly: 'role-readonly', agent: 'role-none' };

  function makeBrand(org, colls, blobs, ws) {
    var idt = org.identity || {}, st = blobs.settings || {}, staff = colls.staff || [];
    var owner = staff.filter(function (s) { return s.role === 'owner' && s.active; })[0] || staff[0] || { name: '' };
    var short = idt.short || st.short || org.name, letter = (short || 'F').charAt(0).toUpperCase();
    var prim = idt.primary || '#244060', dark = idt.dark || '#16233A', acc = idt.accent || prim;
    return {
      id: org.slug, name: idt.name || org.name, short: short, sub: '', legal: st.legalName || idt.name || org.name, reg: st.regNo || '', code: idt.code || st.codePrefix || 'BKG',
      startNo: 1, primary: prim, secondary: dark, accent: acc, colorsLabel: idt.colours || '', mark: initialMark(letter, prim, '#FFFFFF'),
      owner: owner.name, staff: staff.filter(function (s) { return s.active; }).map(function (s) { return s.name.split(' ')[0]; }), city: idt.city || '',
      address: String(st.address || '').replace(/\r/g, ''), phone: st.phone || '', email: st.email || '', slug: org.slug, plan: 'pro',
      fines: { smoking: 200, dashcam: 200, key: 600, late: 20, toll: 10 }, deposit: 200, extendHours: 12, refundHours: 24,
      locations: (st.locations || []).filter(function (l) { return l.active !== false; }).map(function (l) { return { id: l.id, n: l.name, p: l.pickup !== false, d: l.dropoff !== false, agents: l.agents || [] }; }),
      places: (st.places || []).map(function (p) { return { id: p.id, name: p.name, deliveryFee: NUM(p.deliveryFee), returnFee: NUM(p.returnFee) }; }),
      fleet: [], tag: '', mirror: idt.mirror || null, real: true, orgId: org.id, memberStaff: ws.staffId, memberRole: ws.role,
      logoRef: idt.logo || st.logo || null, brandRef: idt.logo || null, ownRef: st.logo || null, lat: idt.lat, lng: idt.lng
    };
  }

  var SKEL = null;
  function convert(B, colls, blobs) {
    var st = blobs.settings || {};
    /* start from a full company so every list a page expects exists, then replace each one with the real records */
    SKEL = SKEL || BRANDS[0];   /* a sample company, kept for later reloads (BRANDS then holds only the real one) */
    var skel = Object.assign({}, SKEL, { locations: SKEL.locations.map(function (l) { return Object.assign({}, l); }) }), d = buildAll(skel, 4242);
    var now = new Date();
    var staff = colls.staff || [], staffBy = {}; staff.forEach(function (s) { staffBy[s.id] = s; });
    var nameOf = function (id) { return id && staffBy[id] ? staffBy[id].name : (id || ''); };

    /* company settings */
    var co = d.company;
    co.legal = B.legal; co.trading = st.name || B.name; co.reg = B.reg; co.phone = B.phone; co.address = B.address; co.email = B.email; co.website = st.site || '';
    co.logo = B.logoRef ? fileObj(B.logoRef) : null;
    co.bank = { bank: (st.bank || {}).name || '', name: (st.bank || {}).name || '', accNo: (st.bank || {}).accNo || '', accName: (st.bank || {}).accName || '', duitnow: '', note: st.paymentNote || '' };
    co.numbering = { invPrefix: (st.invoicePrefix || 'INV') + '-', rcpPrefix: (st.receiptPrefix || 'RCP') + '-', digits: st.numberPadding || 5, resetYearly: st.resetYearly !== false };
    co.tax = { on: !!(st.tax && st.tax.on), name: (st.tax && st.tax.name) || 'SST', rate: (st.tax && st.tax.rate) || 0, regNo: st.taxId || '' };
    co.footers = { invoice: st.invoiceFooter || '', receipt: st.receiptFooter || '' };
    co.countryCode = '+' + (st.country || '60');
    co.timeZone = st.timeZone || ''; co.locationCountry = st.locationCountry || '';
    co.cardFee = { localPct: (st.cardFee || {}).pct || 0, foreignPct: (st.cardFee || {}).pct || 0, fixed: (st.cardFee || {}).fixed || 0 };
    co.fleet.overspeed = st.speedLimit || co.fleet.overspeed;
    co.expenseEditDays = st.expenseEditHours ? Math.max(1, Math.round(st.expenseEditHours / 24)) : null;
    co.refundLockDate = DT(st.depositRefundLockFrom) || co.refundLockDate;
    co.carsNotCounted = [];
    co.trackerPlatforms = co.trackerPlatforms.filter(function (x) { return !/Sample/.test(x); });
    co.dashcamPlatforms = co.dashcamPlatforms.filter(function (x) { return !/Sample/.test(x); });

    /* damage packages and signatures */
    d.damagePackages = (st.packages || []).map(function (p) { return { id: p.id, name: p.name, daily: NUM(p.daily), max: NUM(p.max) }; });
    var defPkg = (st.packages || []).filter(function (p) { return p.default; })[0]; co.packageDefault = defPkg ? defPkg.id : '';
    d.signatures = (st.signatures || []).map(function (s) { return { id: s.id, name: s.name, img: s.image }; });

    /* team: logins and field agents keep the record ids (u4, e2), so tasks and payments find them */
    d.users = staff.filter(function (s) { return s.hasLogin; }).map(function (s) {
      var rid = ROLE[s.role] || 'role-none', tpl = ((d.roles || []).filter(function (r) { return r.id === rid; })[0] || {}).codes || [], cs = Array.isArray(s.codes) ? s.codes : null;
      return { id: s.id, name: s.name, username: String(s.username || '').replace(/^@/, '').toLowerCase(), email: s.email || '', role: rid, extra: cs ? cs.filter(function (c) { return tpl.indexOf(c) < 0; }) : [], removed: cs ? tpl.filter(function (c) { return cs.indexOf(c) < 0; }) : [], active: !!(s.active && s.loginActive !== false),
        superAdmin: s.role === 'owner', agent: s.isAgent ? s.id : null, lastSignIn: DT(s.lastSeen), created: null, phone: s.phone || '' };
    });
    d.employees = staff.filter(function (s) { return s.isAgent; }).map(function (s) {
      var em = s.emergency || {};
      return { id: s.id, name: s.name, wa: s.phone || s.wa || '', email: s.email || '', blood: s.blood || '', emergency: { name: em.name || '', rel: em.relation || '', phone: em.phone || '' },
        docs: { idCard: s.docs && (s.docs.ic || s.docs.id) ? fileObj(s.docs.ic || s.docs.id) : null, poa: s.docs && s.docs.poa ? fileObj(s.docs.poa) : null }, active: !!s.active, login: s.hasLogin ? s.id : null };
    });
    (B.locations || []).forEach(function (l) { l.agents = (l.agents || []).filter(function (a) { return staffBy[a]; }); });
    co.fleet.reminderRecipients = d.users.filter(function (u) { return u.superAdmin && u.active; }).map(function (u) { return u.id; });

    /* cars */
    var papers = colls.papers || [];
    var paperOf = function (car, type) { return papers.filter(function (p) { return p.car === car && p.type === type && p.until; }).sort(function (a, b) { return a.until < b.until ? 1 : -1; })[0]; };
    var instByCar = {}; (colls.instalments || []).forEach(function (x) { (instByCar[x.car] = instByCar[x.car] || []).push(x); });
    d.cars = (colls.cars || []).sort(function (a, b) { return String(a.plate).localeCompare(String(b.plate)); }).map(function (c, k) {
      var rt = paperOf(c.id, 'Road tax'), ins = paperOf(c.id, 'Insurance'), inst = c.instalment, of = {};
      (c.ownerFiles || []).forEach(function (x) { if (!of[x.kind]) { var f = fileObj(x.file, x.name); f.added = DT(x.at); of[x.kind] = f; } });
      if (c.inReports === false) co.carsNotCounted.push(c.id);
      var fleet = c.status === 'sold' ? 'Sold' : c.status === 'inactive' || c.status === 'not_in_use' ? 'Not in use' : 'Active';
      return { i: k, key: String(c.model || '').toLowerCase().replace(/[^a-z0-9]/g, ''), make: c.make || '', model: c.model || '', type: c.type || 'Other', seats: c.seats || 5, cc: c.cc || 0, shape: c.shape || 'sedan',
        fuel: c.fuel || 'Petrol', trans: c.gear || 'Auto', plate: c.plate || '', color: c.color || '', year: c.year || null, rate: NUM(c.rate), odo: NUM(c.km), tax: rt ? DT(rt.until) : null,
        status: c.status === 'workshop' ? 'workshop' : 'active', web: c.showOnWebsite !== false, insurer: ins ? ins.insurer || '' : '', insExp: ins ? DT(ins.until) : null, chassis: c.serial || '', engine: c.engineNo || '',
        id: c.id, serial: k + 1, fleet: fleet, inWorkshop: c.status === 'workshop', hourly: NUM(c.hourly), deposit: NUM(c.deposit), vin: c.serial || '', spec: c.spec || '',
        boughtOn: DT((c.purchase || {}).date), boughtFor: NUM((c.purchase || {}).price), owner: c.owner ? { name: c.owner.name || '', mobile: c.owner.phone || c.owner.mobile || '', ic: c.owner.ic || '' } : { name: '', mobile: '', ic: '' },
        instalment: inst ? { day: inst.day, amount: NUM(inst.monthly) } : null, tracker: c.tracker || null, dashcam: c.dashcam || null, odoAt: null, sort: c.sort,
        papers: { roadtax: rt && rt.photo ? fileObj(rt.photo) : of.road_tax || null, insurance: ins && ins.photo ? fileObj(ins.photo) : of.insurance || null, grant: of.grant || null },
        ownerDocs: { ic: of.owner_ic || null, licence: of.owner_dl || null, agreement: of.agreement || null }, ownerFiles: (c.ownerFiles || []).map(function (x) { var f = fileObj(x.file, x.name); f.kind = x.kind; f.added = DT(x.at); return f; }),
        gallery: [c.image].concat(c.gallery || []).filter(Boolean).map(function (g, n) { return Object.assign(fileObj(g), { id: 'img-' + c.id + '-' + n, order: n + 1, angle: n === 0 ? 'side' : '' }); }),
        image: c.image ? fileObj(c.image) : null, waItem: '' };
    });
    var carBy = {}; d.cars.forEach(function (c) { carBy[c.id] = c; });

    /* customers */
    var bookingsRaw = colls.bookings || [];
    var firstSeen = {}; bookingsRaw.forEach(function (b) { var t = DT(b.created); if (b.cust && t && (!firstSeen[b.cust] || t < firstSeen[b.cust])) firstSeen[b.cust] = t; });
    var notesBy = {}; (colls.notes || []).forEach(function (n) { (notesBy[n.customer || n.cust] = notesBy[n.customer || n.cust] || []).push({ id: n.id, flag: n.flag || 'Info', text: n.text || '', pinned: !!n.pinned, by: nameOf(n.by), at: DT(n.at) }); });
    d.people = (colls.customers || []).map(function (p, k) {
      var em = p.emergency || {}, docs = p.docs || {}, notes = notesBy[p.id] || [];
      var flag = p.blacklist ? 'Blacklisted' : notes.some(function (n) { return n.flag === 'Be careful'; }) ? 'Be careful' : notes.some(function (n) { return n.flag === 'VIP'; }) ? 'VIP' : '';
      return { i: k, name: p.name || '', nat: p.nationality || '', phone: p.phone || '', email: p.email || '', ic: p.ic || p.passport || '', flag: flag, since: firstSeen[p.id] || DT(p.created), id: p.id,
        address: String(p.address || '').replace(/\r/g, ''), licenceNo: p.licenceNo || '', licenceExp: DT(p.licenceExp), emergency: { name: em.name || '', phone: em.phone || '', rel: em.relation || '' },
        docs: { icFront: fileObj(docs.icFront), icBack: fileObj(docs.icBack), dl: fileObj(docs.licence), poa: fileObj(docs.poa), other: null },
        blacklist: p.blacklist ? { since: DT(p.blacklist.at), reason: p.blacklist.reason || '' } : null, notes: notes, icCheck: null, passport: p.passport || '', formPending: p.formPending === true };
    });
    d.customers = d.people;
    var custBy = {}; d.people.forEach(function (p) { custBy[p.id] = p; });
    var unknownCust = function (id) { id = id || 'cu-none'; if (custBy[id]) return custBy[id]; var p = { i: d.people.length, name: 'Unknown customer', nat: '', phone: '', email: '', ic: '', flag: '', since: null, id: id, address: '', licenceNo: '', licenceExp: null, emergency: { name: '', phone: '', rel: '' }, docs: {}, blacklist: null, notes: [], icCheck: null }; d.people.push(p); custBy[p.id] = p; return p; };
    var unknownCar = function (id) { id = id || 'car-none'; if (carBy[id]) return carBy[id]; var c = { i: d.cars.length, key: '', make: '', model: 'No car chosen', type: 'Other', seats: 5, cc: 0, shape: 'sedan', fuel: '', trans: '', plate: '-', color: '', year: null, rate: 0, odo: 0, tax: null, status: 'active', web: false, insurer: '', insExp: null, chassis: '', engine: '', id: id, serial: d.cars.length + 1, fleet: 'Not in use', inWorkshop: false, hourly: 0, deposit: 0, vin: '', spec: '', owner: { name: '', mobile: '', ic: '' }, instalment: null, tracker: null, dashcam: null, papers: {}, ownerDocs: {}, gallery: [] }; d.cars.push(c); carBy[c.id] = c; co.carsNotCounted.push(c.id); return c; };

    /* bookings and their payments */
    var locName = function (id) { var l = (st.locations || []).filter(function (x) { return x.id === id; })[0]; return l ? l.name : ((st.locations || [])[0] || {}).name || ''; };
    var placeName = function (id) { var p = (st.places || []).filter(function (x) { return x.id === id; })[0]; return p ? p.name : ''; };
    var codeOf = {}; bookingsRaw.forEach(function (b) { codeOf[b.id] = b.code; });
    d.payments = []; d.inspections = [];
    d.bookings = bookingsRaw.slice().sort(function (a, b) { return a.no - b.no; }).map(function (b) {
      var r = b.rates || {}, s = DT(b.start), e = DT(b.end), secs = Math.max(0, (e - s) / 1000), daily = NUM(r.daily), hourly = NUM(r.hourly);
      var part = function (h) { var x = hourly * h; return daily > 0 ? Math.min(x, daily) : x; }, days, rent;
      if (secs < 86400) { days = 1; rent = part(secs / 3600); } else { days = Math.floor(secs / 86400); rent = daily * days + part((secs % 86400) / 3600); if (secs % 86400) days += 0; }
      rent = Math.round(rent);
      var coverDays = secs < 86400 ? 1 : Math.floor(secs / 86400) + (secs % 86400 > 0 ? 1 : 0);
      var dmg = b.cover && NUM(b.cover.daily) ? Math.round(NUM(b.cover.daily) * coverDays) : 0;
      var dep = NUM(r.deposit), deliv = NUM(r.delivery), ret = NUM(r['return']), others = NUM(r.others), disc = NUM(r.discount);
      var startOpt = b.pickKind === 'client' ? 'Delivery to client location' : b.pickKind === 'place' ? 'Delivery to ' + placeName(b.pickLoc) : 'Pick-up from our location';
      var endOpt = b.retKind === 'client' ? 'Return from client location' : b.retKind === 'place' ? 'Return from ' + placeName(b.retLoc) : 'Drop-off at our location';
      var car = carBy[b.car] || unknownCar(b.car), cust = custBy[b.cust] || unknownCust(b.cust);
      var received = 0;
      (b.payments || []).forEach(function (p) {
        var items = (p.items || []).map(function (it) { return { kind: it.kind, amount: NUM(it.amt) }; }), amt = items.reduce(function (a, it) { return a + it.amount; }, 0);
        var who = nameOf(p.by), cashName = p.cashToName || nameOf(p.cashTo);
        var row = { id: p.id, booking: b.code, kind: items[0] ? items[0].kind : 'Other payment', amount: amt, method: p.method || '', at: DT(p.at), by: who,
          depositedTo: p.depositedTo === 'bank' ? 'Bank' : p.depositedTo === 'stripe' ? 'Stripe' : p.depositedTo === 'staff' ? 'Cash to ' + (cashName || who) : '', heldBy: p.method === 'Cash' ? (cashName || who) : null,
          afterCharge: p.afterCharge == null ? null : NUM(p.afterCharge), ref: p.ref || '', note: p.note || '', receipt: p.receiptNo || null,
          void: p.voided ? { at: DT(p.voidedAt), by: '', reason: p.voidReason || '' } : null, banked: p.bankedAt ? { at: DT(p.bankedAt), by: nameOf(p.bankedBy) } : null,
          slips: [p.slip].concat(p.slips || []).filter(Boolean).map(function (x) { var f = fileObj(x); return { name: f.name, size: 0, at: DT(p.at), path: f.path }; }),
          items: items, depositOf: p.depositOf ? codeOf[p.depositOf] || p.depositOf : null, createdAt: DT(p.at),
          editedAt: p.editedAt ? DT(p.editedAt) : null, editedBy: p.editedBy ? nameOf(p.editedBy) : null, editReason: p.editReason || '', edits: p.edits || [] };
        if (!p.voided) received += amt;
        d.payments.push(row);
      });
      var ins = b.inspection || {}, ag = ins.agent || {}, cu = ins.customer || {}, ap = ag.photos || {};
      if (ins.agent || ins.customer) {
        d.inspections.push({ id: 'ins-' + b.id, booking: b.code, gps: ag.gps || '', agentAt: DT(ag.at), custAt: DT(cu.at),
          photos: (cu.photos || []).map(function (x, n) { var f = fileObj(x); return { name: f.name, path: f.path, at: DT(cu.at), note: (cu.notes || [])[n] || '' }; }),
          agent: { handover: (ap.handover || []).map(function (x) { return fileObj(x); })[0] || null, handoverAll: (ap.handover || []).map(function (x) { return fileObj(x); }), idCard: fileObj(ap.id), licence: fileObj(ap.licence), odometer: fileObj(ap.odometer) }, note: ag.note || '' });
      }
      var docs = b.docs || {};
      return { n: b.no, code: b.code, car: car, cust: cust, start: s, end: e, days: days, rent: rent, dep: dep, deliv: deliv, ret: ret, dmg: dmg, disc: disc, others: others,
        payable: rent + deliv + ret + dmg + others - disc + dep, received: received, status: b.bookingStatus || 'Pending', pay: PAY_FIX[String(b.paymentStatus || '').toLowerCase()] || '',
        agent: '', pickup: locName(b.pickLoc), drop: locName(b.retLoc), created: DT(b.created), inspected: !!(ins.agent || ins.customer), id: b.code, formId: b.formId || '', agentToken: b.agentToken || '',
        hourly: hourly, rate: daily, pkg: b.cover ? b.cover.packageId || null : null, pkgName: b.cover ? b.cover.name || '' : '',
        /* a cover set by hand (no package): the booking opens with it, so it is not lost on the next save */
        cov: b.cover && !b.cover.packageId ? { name: b.cover.name || '', daily: +b.cover.daily || 0, max: +b.cover.max || 0 } : null, method: b.method || '', startPlace: b.pickKind === 'place' ? b.pickLoc : null, endPlace: b.retKind === 'place' ? b.retLoc : null,
        startOpt: startOpt, endOpt: endOpt, delNote: b.deliveryNote || b.pickNote || '', retNote: b.retNote || '', signature: b.authoritySignature || null, filledByAdmin: b.source === 'Staff',
        submitted: !!b.submitted, submittedAt: DT(b.submittedAt), ip: '', updated: DT(b.updated || b.created), agentIds: (b.assigned || []).filter(function (a) { return staffBy[a]; }),
        docs: { icFront: fileObj(docs.icFront), icBack: fileObj(docs.icBack), dl: fileObj(docs.licence), poa: fileObj(docs.poa), other: (docs.other || []).map(function (x) { return fileObj(x); })[0] || null, others: (docs.other || []).map(function (x) { return fileObj(x); }) },
        custSig: b.signature === 'lazy:sig' ? { img: null, lazy: b.id } : b.signature ? { img: b.signature } : b.signatureTyped ? { typed: b.signatureTyped } : null, source: b.source || '', note: b.note || '', refundNote: b.refundNote || '', returnKm: b.returnKm, returnFuel: b.returnFuel, createdBy: b.createdBy || '' };
    });
    d.payments.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var bookBy = {}; d.bookings.forEach(function (x) { bookBy[x.code] = x; });

    /* invoices and receipts */
    d.invoices = (colls.invoices || []).map(function (iv) {
      return { no: iv.no, id: iv.no, booking: iv.bookingRef || codeOf[iv.booking] || '', issued: DT(iv.at), lines: (iv.lines || []).map(function (l) { return { desc: l.text, qty: l.qty, unit: NUM(l.unit), amount: NUM(l.amt) }; }),
        charges: NUM(iv.subtotal != null ? iv.subtotal : iv.charges), deposit: NUM(iv.deposit), tax: iv.tax ? NUM(iv.tax.amt) : 0, note: iv.notes || '', status: iv.voided ? 'Void' : 'Issued', voidReason: iv.voidReason || '', sent: [], raw: iv };
    }).sort(function (a, b) { return (a.issued || 0) - (b.issued || 0); });
    d.receipts = (colls.receipts || []).map(function (rc) {
      var pays = (rc.lines || []).map(function (l) { return l.payment_id ? 'p' + l.payment_id : null; }).filter(Boolean);
      return { no: rc.no, id: rc.no, payment: rc.payment || pays[0] || null, booking: rc.bookingRef || codeOf[rc.booking] || '', issued: DT(rc.at), amount: NUM(rc.amt), kind: rc.text || '', method: rc.method || '',
        status: rc.voided ? 'Void' : 'Issued', voidReason: rc.voidReason || '', sent: [], payments: pays.length ? pays : rc.payment ? [rc.payment] : [], raw: rc };
    }).sort(function (a, b) { return (a.issued || 0) - (b.issued || 0); });

    /* deposits: every booking waiting for or past its refund */
    var refundBy = {}; (colls.refunds || []).forEach(function (r) { if (!r.voided) refundBy[codeOf[r.booking]] = r; });
    var dedBy = {}; (colls.deductions || []).forEach(function (x) { var c = codeOf[x.booking]; (dedBy[c] = dedBy[c] || []).push({ kind: x.paymentId ? 'Used for a payment' : x.kind || 'Other', amount: NUM(x.amt), note: x.note || '', fromPayment: x.paymentId || null }); });
    d.deposits = d.bookings.filter(function (x) { return x.pay === 'Refund Pending' || x.pay === 'Deposit Refunded'; }).map(function (x) {
      var r = refundBy[x.code];
      return { id: 'dep-' + x.code, booking: x.code, deductions: dedBy[x.code] || [], message: '', saved: true,
        refund: r ? { method: r.method || '', amount: NUM(r.amt), by: nameOf(r.by), at: DT(r.at), ref: r.ref || '', slip: r.slip ? fileObj(r.slip) : null, toBank: '', toAcct: '' } : null,
        markedByHand: !r && x.pay === 'Deposit Refunded', statementSent: null };
    });
    d.bankIns = (colls.bankIns || []).map(function (x) {
      return { id: x.id, staff: x.staff || null, amount: NUM(x.amt), at: DT(x.at), slip: x.slip ? fileObj(x.slip) : null, ref: x.ref || '', note: x.note || '', by: x.by || null, recordedAt: DT(x.created),
        voided: !!x.voided, voidReason: x.voidReason || '', payments: [] };
    });

    /* expenses and their kinds */
    var known = {}; EXPENSE_CATS.forEach(function (c) { known[c[0].toLowerCase()] = c; });
    d.expenseCats = (st.expenseKinds || []).map(function (k, n) {
      var kc = known[String(k.name).toLowerCase()];
      return { id: 'cat-' + k.id, name: k.name, group: k.everyday ? 'Everyday' : 'Office and admin', icon: kc ? kc[2] : 'receipt', alsoKept: !!(kc && kc[3]), hidden: k.active === false, order: n, key: k.id,
        needsBooking: !!k.needsBooking, needsCar: !!k.needsCar, fixedAmount: k.fixed == null ? null : NUM(k.fixed), locked: false, agentFee: !!k.agentFee, feeGroup: k.group || null, oncePerPerson: false, noBooking: false, paysStaff: !!k.paysStaff, loc: null, place: null };
    });
    /* handover fees (staff income) are kept in settings.handoverFees, not with the expense kinds: each becomes a kind of its own,
       locked to its amount. Like the phone: a person's own rate wins, field agents get the amount, anyone else only a set rate. */
    var feeRates = [];
    (st.handoverFees || []).forEach(function (f, n) {
      if (!f || !f.kind) return;
      var key = f.key || 'hf:' + String(f.kind).toLowerCase().replace(/[^a-z0-9]+/g, '_'), amount = NUM(f.amount), rates = f.rates || {};
      var c = { id: 'cat-' + key, name: f.kind, group: 'Handover fees', icon: f.group === 'companion' ? 'users' : 'truck-delivery', alsoKept: false,
        hidden: f.active === false, order: d.expenseCats.length + n, key: f.key || '', needsBooking: f.needsBooking !== false, needsCar: false, fixedAmount: amount > 0 ? amount : null, locked: true,
        agentFee: true, feeGroup: f.group || 'delivery', oncePerPerson: f.group === 'companion', noBooking: f.needsBooking === false, paysStaff: false, loc: null, place: null };
      d.expenseCats = d.expenseCats.filter(function (x) { return !(f.key && x.key === f.key) && x.name.toLowerCase() !== String(f.kind).toLowerCase(); });
      d.expenseCats.push(c);
      staff.forEach(function (s) {
        var r = rates[s.id];
        if (r != null && r !== '') feeRates.push({ id: 'afr-' + key + '-' + s.id, cat: c.id, user: s.id, amount: NUM(r) > 0 ? NUM(r) : null });
        else if (!s.isAgent) feeRates.push({ id: 'afr-' + key + '-' + s.id, cat: c.id, user: s.id, amount: null });
      });
    });
    var catBy = {}; d.expenseCats.forEach(function (c) { catBy[c.key] = c; catBy[c.name.toLowerCase()] = c; });
    d.expenses = (colls.expenses || []).filter(function (x) { return !x.voided; }).map(function (x) {
      var cat = catBy[x.kindId] || catBy[String(x.kind || '').toLowerCase()];
      if (!cat) { cat = { id: 'cat-' + (x.kindId || String(x.kind || 'other').toLowerCase().replace(/[^a-z0-9]+/g, '_')), name: x.kind || 'Other', group: 'Office and admin', icon: 'receipt', alsoKept: false, hidden: false, order: d.expenseCats.length, key: x.kindId || '', needsBooking: false, needsCar: false, fixedAmount: null, locked: false, agentFee: !!x.agentFee, feeGroup: x.group || null, oncePerPerson: false, noBooking: false, paysStaff: !!x.toStaff, loc: null, place: null }; d.expenseCats.push(cat); catBy[cat.key || cat.name.toLowerCase()] = cat; }
      return { id: x.id, day: DT(x.at), amount: NUM(x.amt), cat: cat.id, car: x.car || null, booking: codeOf[x.booking] || null, method: x.paidWith || '', paidTo: x.paidTo || '', note: x.note || '',
        receipt: fileObj(x.receipt), by: x.by || null, at: DT(x.created) || DT(x.at), source: 'recorded', ref: null, staff: x.staff || null };
    }).sort(function (a, b) { return (b.day || 0) - (a.day || 0); });
    d.agentFeeRates = feeRates;

    /* fleet records */
    d.papers = papers.map(function (p) { return { id: p.id, car: p.car, kind: p.type || 'Other', name: p.title || p.type || 'Paper', until: DT(p.until), issued: DT(p.issued), provider: p.insurer || '', cost: NUM(p.cost), ref: p.ref || '', warnDays: p.warnDays || 30, note: p.note || '', file: fileObj(p.photo) }; });
    d.instalments = (colls.instalments || []).map(function (x) { return { id: x.id, car: x.car, month: String(x.due || '').slice(0, 7), due: DT(x.due), amount: NUM(x.amt), paid: x.paidAt ? { on: DT(x.paidAt), amount: NUM(x.paidAmt || x.amt), method: '', expense: x.expenseId || null, by: '' } : null }; });
    d.jobs = (colls.jobs || []).map(function (j) {
      var total = NUM(j.cost) || (NUM(j.parts) + NUM(j.labour) + NUM(j.tax));
      return { id: j.id, car: j.car, type: j.type || 'Other', title: j.note || j.type || 'Service', status: j.status === 'done' ? 'Done' : j.status === 'cancelled' ? 'Cancelled' : j.status === 'in' ? 'In the workshop' : 'Planned',
        date: DT(j.at), plannedFor: null, vendor: j.vendor || null, odo: j.km || null, lines: (j.items && j.items.length ? j.items : [{ what: j.note || j.type, type: j.type, qty: 1, price: total, partNo: '' }]).map(function (l) { return { what: l.what || l.name || '', type: l.type || j.type, qty: l.qty || 1, price: NUM(l.price || l.amount), partNo: l.partNo || '' }; }),
        tax: NUM(j.tax), invoiceNo: j.vendorInvoiceNo || '', paid: j.paidStatus === 'paid', paidOn: DT(j.paidOn), warranty: DT(j.warrantyUntil), booking: codeOf[j.booking] || null, charge: NUM(j.recoverable), note: j.note || '', files: (j.files || []).map(function (f) { return fileObj(f && f.file ? f.file : f); }).filter(Boolean),
        by: nameOf(j.by), at: DT(j.created), inAt: DT(j.startedAt), backAt: DT(j.backAt), block: false, doneAt: j.status === 'done' ? DT(j.at) : null, total: total };
    });
    d.downtime = (colls.downtime || []).map(function (x) { return { id: x.id, car: x.car, reason: x.reason || 'Other', from: DT(x.from), to: DT(x.to), job: x.job || null, note: x.note || '', back: !!x.back }; });
    d.vendors = (colls.vendors || []).map(function (v) { return { id: v.id, name: v.name || '', kind: v.kind || 'Other', phone: v.phone || '', wa: v.wa || '', email: v.email || '', address: v.address || '', notes: v.notes || '', active: v.active !== false }; });
    d.odometer = (colls.odometer || []).map(function (o) { return { id: o.id, car: o.car, km: NUM(o.km), at: DT(o.at), by: nameOf(o.by), source: o.source === 'typed' ? 'manual' : o.source || '', doubt: o.doubt || (o.trusted === false ? o.note || 'Not trusted' : '') }; });
    /* service reminders: each car's service plan (the phone app keeps the same list on the car). An older car that only has
       'service every so many km' from before the plan shows it as its Oil change reminder. */
    d.reminders = [];
    (colls.cars || []).forEach(function (c) {
      var plan = Array.isArray(c.servicePlan) ? c.servicePlan : [];
      plan.forEach(function (p) { if (p && p.type) d.reminders.push({ id: 'svc:' + c.id + ':' + p.type, car: c.id, service: p.type, km: NUM(p.km), days: NUM(p.days), lastKm: p.lastKm == null || p.lastKm === '' ? null : NUM(p.lastKm), lastAt: DT(p.lastAt), on: p.on !== false, snoozedUntil: null }); });
      if (!plan.length && (c.lastServiceKm || c.lastServiceAt) && (+c.serviceEveryKm || +c.serviceEveryDays))
        d.reminders.push({ id: 'svc:' + c.id + ':Oil change', car: c.id, service: 'Oil change', km: NUM(c.serviceEveryKm), days: NUM(c.serviceEveryDays), lastKm: c.lastServiceKm == null ? null : NUM(c.lastServiceKm), lastAt: DT(c.lastServiceAt), on: true, snoozedUntil: null, legacy: true });
    });
    co.serviceSoonKm = +st.serviceSoonKm > 0 ? +st.serviceSoonKm : 1000;
    co.returnedStep = st.returnedStep !== false;   /* Settings, Car return: the Car Returned status step on or off */
    d.trackerAccounts = []; d.trackers = []; d.alarms = [];

    /* summons */
    d.summons = (colls.summons || []).map(function (x) {
      var sp = x.speed || {};
      return { id: x.id, authority: x.authority || 'Other', council: '', notice: x.notice || '', plate: x.plate || '', car: x.car || null, at: DT(x.at), offence: x.offence || '', speed: sp.actual || null, limit: sp.limit || null,
        place: x.place || '', fine: NUM(x.amount), fee: NUM(x.adminFee), asked: NUM(x.chargedAmt), booking: codeOf[x.booking] || null, candidates: [], chosenByHand: false, fromPicture: false, reviewed: true,
        picture: x.photo ? fileObj(x.photo) : null, status: x.status || 'Needs a booking', paidOn: DT(x.paidAt), receipt: null, reason: x.reason || '', addedAt: DT(x.created), addedBy: nameOf(x.by), chargedAt: DT(x.chargedAt), check: [], note: x.note || '', payment: x.paymentId || null };
    });

    /* tasks */
    d.tasks = (colls.tasks || []).map(function (t) {
      var wa = {}; Object.keys(t.wa || {}).forEach(function (k) { var v = String(t.wa[k] || ''); wa[k] = v.replace(/\b\w/g, function (c) { return c.toUpperCase(); }); });
      return { id: t.id, name: t.name || '', type: t.type || 'General', at: DT(t.at), status: t.status || 'Pending', agents: (t.staff || []).filter(function (a) { return staffBy[a]; }), wa: wa, waErr: Object.assign({}, t.waErr || {}), booking: codeOf[t.booking] || null,
        note: t.note || '', voice: (t.voice || []).map(function (x) { return fileObj(x); }), photos: (t.photos || []).map(function (p) { return fileObj(p); }), created: DT(t.created), by: nameOf(t.by) };
    });
    /* to-do list (22 Dec 2026): the phone's own records, used as they are (times stay ISO strings) */
    d.todos = (colls.todos || []).map(function (t) { return JSON.parse(JSON.stringify(t)); });
    d.autoRules = (colls.autoRules || []).map(function (r) { return { id: r.id, kind: r.kind, car: r.car || null, loc: r.loc || null, on: r.on !== false, staff: r.staff || [] }; });

    /* activity log (newest first) */
    var verb = function (t) { return /^Login\b/.test(t) ? 'Signed in' : /^Logout\b/.test(t) ? 'Signed out' : /^Create\b/.test(t) ? 'Created' : /^Update\b/.test(t) ? 'Changed' : /^Delete\b/.test(t) ? 'Deleted' : 'Other'; };
    d.activity = (colls.audit || []).map(function (a) {
      var ch = []; Object.keys(a.changes || {}).forEach(function (f) { var v = a.changes[f]; if (Array.isArray(v) && v.length === 2 && typeof v[1] !== 'object') ch.push({ f: f, from: v[0] == null ? '' : String(v[0]), to: v[1] == null ? '' : String(v[1]) }); });
      return { id: a.id, at: DT(a.at), who: nameOf(a.by) || a.source || '', action: verb(a.text || ''), where: '', ref: '', text: a.text || '', changes: ch, ip: '' };
    }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    d.notifications = []; d.staffMsgLog = [];

    /* booking assistant: answers only (no sample chats) */
    d.leads = []; d.leadSuggestions = []; d.catalogueItems = [];
    d.leadAnswers = (colls.answers || []).map(function (q) { return { id: q.id, q: q.question || '', kw: String(q.keywords || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean), a: q.answer || '', on: q.active !== false, used: q.used || 0, media: [] }; });
    if (d.leadSettings) { d.leadSettings.on = !!(blobs.assistant && blobs.assistant.on); d.leadSettings.testNumbers = []; }

    /* dashboard history and sample-only lists */
    d.dashHist = []; d.dashHistExp = [];
    d.reviews = []; d.faqs = d.faqs || [];
    /* Google reviews: copied in by the google-reviews function (coll googleReviews); replies go through that function too */
    d.googleReviews = (colls.googleReviews || []).map(function (r) { return { id: r.id, name: r.name || 'A Google user', rating: +r.rating || 0, text: r.text || '', at: DT(r.at), photo: r.photo || null, source: 'google',
      reply: r.reply ? { text: r.reply.text || '', at: DT(r.reply.at), by: r.reply.by ? nameOf(r.reply.by) || null : null } : null }; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });

    /* old dashboard strip: this month by day, from the real bookings and expenses */
    var Y = now.getFullYear(), M = now.getMonth(), dim = now.getDate();
    var incomeOn = function (day) { var s = 0; d.bookings.forEach(function (x) { if (x.status !== 'Cancelled' && x.start && x.start.getFullYear() === day.getFullYear() && x.start.getMonth() === day.getMonth() && x.start.getDate() === day.getDate()) s += x.payable - x.dep; }); return s; };
    var expOn = function (day) { var s = 0; d.expenses.forEach(function (x) { if (x.day && x.day.toDateString() === day.toDateString()) s += x.amount; }); return s; };
    d.days = []; d.prev = []; d.exp = []; d.cnt = []; d.util = [];
    for (var k = 1; k <= dim; k++) {
      var dt = new Date(Y, M, k), pd = new Date(Y, M - 1, k);
      d.days.push(incomeOn(dt)); d.prev.push(incomeOn(pd)); d.exp.push(expOn(dt));
      d.cnt.push(d.bookings.filter(function (x) { return x.status !== 'Cancelled' && x.start && x.start.toDateString() === dt.toDateString(); }).length);
      d.util.push(d.cars.length ? Math.round(100 * d.bookings.filter(function (x) { return x.status !== 'Cancelled' && x.start <= new Date(dt.getTime() + 864e5) && x.end >= dt; }).length / d.cars.length) : 0);
    }
    /* quotations (made in this app; the phone keeps pick/ret ids, this page the pick-up and return wording) */
    co.quotePrefix = st.quotePrefix || co.quotePrefix || ''; co.quoteNotes = st.quoteNotes || '';
    var locName = function (id) { var l = (st.locations || []).filter(function (z) { return z.id === id; })[0]; return l ? l.name : ''; };
    d.quotes = (colls.quotes || []).map(function (q) {
      var w = Object.assign({}, q, { at: DT(q.at), start: DT(q.start), end: DT(q.end), by: nameOf(q.by), booking: q.bookingId ? codeOf[q.bookingId] || null : q.booking || null,
        sent: q.sent ? { ch: q.sent.ch, at: DT(q.sent.at), by: nameOf(q.sent.by) } : null, updatedAt: DT(q.updatedAt) });
      if (w.startOpt == null) w.startOpt = q.pick === 'client' ? 'Delivery to client location' : q.pick ? locName(q.pick) : '';
      if (w.endOpt == null) w.endOpt = q.ret === 'client' ? 'Return from client location' : q.ret ? locName(q.ret) : '';
      return w;
    }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });

    d.months = [];
    for (var m = 0; m <= M; m++) {
      var inc = 0, ex = 0;
      d.bookings.forEach(function (x) { if (x.status !== 'Cancelled' && x.start && x.start.getFullYear() === Y && x.start.getMonth() === m) inc += x.payable - x.dep; });
      d.expenses.forEach(function (x) { if (x.day && x.day.getFullYear() === Y && x.day.getMonth() === m) ex += x.amount; });
      d.months.push({ income: inc, expense: ex });
    }
    return d;
  }

  /* ---------- saving: changes made on the computer go back into the phone-shaped records ----------
     Bookings (with their payments), customers and tasks are saved; a company fed by another system (identity.mirror)
     saves only the kinds listed in identity.mirror.writable; its sync writes them into that system.
     Everything else stays on this screen with a message. Other people's changes come in live and redraw the page. */
  var SV = null;
  var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  function isoMY(v) {
    if (!v) return null; var d = v instanceof Date ? v : new Date(v); if (isNaN(d)) return null;
    if (window.fmsTz) return fmsTz.iso(d);   /* the company's wall clock with its zone (the name is older than time zones) */
    var t = new Date(d.getTime() + 8 * 3600e3);
    return t.getUTCFullYear() + '-' + p2(t.getUTCMonth() + 1) + '-' + p2(t.getUTCDate()) + 'T' + p2(t.getUTCHours()) + ':' + p2(t.getUTCMinutes()) + ':' + p2(t.getUTCSeconds()) + '+08:00';
  }
  var dayMY = function (v) { var s = isoMY(v); return s ? s.slice(0, 10) : null; };
  var WEB_TO_RAW = { todos: 'todos', bookings: 'bookings', payments: 'bookings', people: 'customers', customers: 'customers', tasks: 'tasks', quotes: 'quotes', cars: 'cars', expenses: 'expenses', bankIns: 'bankIns', deposits: 'deductions', invoices: 'invoices', receipts: 'receipts', papers: 'papers', summons: 'summons', jobs: 'jobs', instalments: 'instalments', vendors: 'vendors', downtime: 'downtime', users: 'staff', employees: 'staff', company: 'settings', damagePackages: 'settings', settings: 'settings', locations: 'settings' };
  var QT_WEB = ['at', 'start', 'end', 'by', 'booking', 'sent', 'updatedAt'];
  var fpath = function (f) { return !f ? '' : f.path ? f.path : f.dataUrl ? f.dataUrl.length + ':' + (f.name || '') : f.url || ''; };
  function vCar(c) {
    return JSON.stringify({ make: c.make || '', model: c.model || '', type: c.type || '', seats: +c.seats || null, cc: +c.cc || null, shape: c.shape || '', fuel: c.fuel || '', trans: c.trans || '',
      plate: c.plate || '', color: c.color || '', year: +c.year || null, rate: +c.rate || 0, hourly: +c.hourly || 0, deposit: +c.deposit || 0, web: c.web !== false, fleet: c.fleet || '',
      vin: c.vin || c.chassis || '', engine: c.engine || '', spec: c.spec || '', boughtOn: dayMY(c.boughtOn), boughtFor: c.boughtFor == null ? null : +c.boughtFor,
      owner: c.owner ? [c.owner.name || '', c.owner.mobile || '', c.owner.ic || ''] : null, inst: c.instalment ? [c.instalment.day, +c.instalment.amount || 0] : null,
      tracker: c.tracker || null, dashcam: c.dashcam || null, image: fpath(c.image || (c.gallery || [])[0]), odo: +c.odo || 0, svc: svcOf(c.id) });
  }
  /* the service plan of a car as the computer holds it (Maintenance > Service reminders), compared and saved with the car */
  var SVC_D = null;   /* the company data being saved (setupSaving) */
  function svcOf(carId) {
    var src = SVC_D || (typeof D === 'function' ? D() : null), all = src ? src.reminders || [] : [];
    return all.filter(function (r) { return r.car === carId; }).map(function (r) { return [r.service, +r.km || 0, +r.days || 0, r.lastKm == null || r.lastKm === '' ? null : +r.lastKm, dayMY(r.lastAt), r.on !== false]; });
  }
  function vSettings(d, B) {
    var co = d.company || {}, bk = co.bank || {}, nb = co.numbering || {}, tx = co.tax || {}, ft = co.footers || {};
    return JSON.stringify({ name: co.trading || B.name || '', legal: co.legal || '', reg: co.reg || '', phone: co.phone || '', address: co.address || '', email: co.email || '', site: co.website || '',
      bank: [bk.bank || bk.name || '', bk.accName || '', bk.accNo || '', bk.note || ''], num: [nb.invPrefix || '', nb.rcpPrefix || '', nb.digits || 5, nb.resetYearly !== false],
      tax: [!!tx.on, tx.name || '', +tx.rate || 0, tx.regNo || ''], foot: [ft.invoice || '', ft.receipt || ''], cc: co.countryCode || '',
      quote: [co.quotePrefix || '', co.quoteNotes || ''], tz: [co.timeZone || '', co.locationCountry || ''], soon: +co.serviceSoonKm || 1000, ret: co.returnedStep !== false,
      packages: (d.damagePackages || []).map(function (p) { return [p.id, p.name || '', +p.daily || 0, +p.max || 0]; }),
      locations: (B.locations || []).map(function (l) { return [l.id, l.n || '', l.p !== false, l.d !== false, (l.agents || []).join(',')]; }) });
  }
  function vExp(e) {
    return JSON.stringify({ day: isoMY(e.day), amount: +e.amount || 0, cat: e.cat || '', car: e.car || null, booking: e.booking || null, method: e.method || '', paidTo: e.paidTo || '', note: e.note || '',
      receipt: fpath(e.receipt), staff: e.staff || null });
  }
  function vBankIn(b) { return JSON.stringify({ staff: b.staff, amount: +b.amount || 0, at: isoMY(b.at), slip: fpath(b.slip), ref: b.ref || '', note: b.note || '', voided: !!(b.voided || b.void), why: b.voidReason || '' }); }
  function vDep(z) {
    var r = z.refund;
    return JSON.stringify({ ded: (z.deductions || []).filter(function (k) { return !k.fromPayment; }).map(function (k) { return [k.kind || 'Other', +k.amount || 0, k.note || '']; }),
      refund: r ? [r.method || '', +r.amount || 0, isoMY(r.at), r.ref || '', fpath(r.slip), r.by || ''] : null });
  }
  /* fleet kinds saved one record at a time: what is compared, and how the web record is put back into the stored one */
  var FL = {
    papers: { v: function (p) { return JSON.stringify([p.car, p.kind || '', p.name || '', dayMY(p.until), dayMY(p.issued), p.provider || '', +p.cost || 0, p.ref || '', +p.warnDays || 30, p.note || '', fpath(p.file)]); },
      a: function (p, r, c) { r.car = p.car; r.type = p.kind || 'Other'; r.title = p.name || r.type; r.until = dayMY(p.until); r.issued = dayMY(p.issued); r.insurer = p.provider || ''; r.cost = +p.cost || 0;
        r.ref = p.ref || ''; r.warnDays = +p.warnDays || 30; r.note = p.note || ''; r.photo = c.fileRef(p.file) || null; return r; } },
    summons: { v: function (x) { return JSON.stringify([x.authority, x.notice, x.plate, x.car, isoMY(x.at), x.offence, x.speed, x.limit, x.place, +x.fine || 0, +x.fee || 0, +x.asked || 0, x.booking, fpath(x.picture), x.status, isoMY(x.paidOn), x.reason || '', isoMY(x.chargedAt), x.note || '', x.payment || null]); },
      a: function (x, r, c) { r.authority = x.authority || 'Other'; r.notice = x.notice || ''; r.plate = x.plate || ''; r.car = x.car || null; r.at = isoMY(x.at); r.offence = x.offence || '';
        r.speed = x.speed || x.limit ? { actual: +x.speed || null, limit: +x.limit || null } : null; r.place = x.place || ''; r.amount = +x.fine || 0; r.adminFee = +x.fee || 0; r.chargedAmt = +x.asked || 0;
        r.booking = x.booking ? c.idOfCode(x.booking) : null; r.photo = c.fileRef(x.picture) || null; r.status = x.status || 'Needs a booking'; r.paidAt = isoMY(x.paidOn); r.reason = x.reason || '';
        r.chargedAt = isoMY(x.chargedAt); r.note = x.note || ''; r.paymentId = x.payment || null; r.created = r.created || isoMY(x.addedAt || new Date()); r.by = r.by || c.meId; return r; } },
    jobs: { v: function (j) { return JSON.stringify([j.car, j.type, j.title, j.status, isoMY(j.date), j.vendor, j.odo, j.lines, +j.tax || 0, j.invoiceNo || '', !!j.paid, dayMY(j.paidOn), dayMY(j.warranty), j.booking, +j.charge || 0, j.note || '', (j.files || []).map(fpath), isoMY(j.inAt), isoMY(j.backAt)]); },
      a: function (j, r, c, old) {
        var lines = j.lines || [], sum = lines.reduce(function (t, l) { return t + (+l.qty || 1) * (+l.price || 0); }, 0);
        r.car = j.car; r.type = j.type || 'Other'; r.note = j.note || (j.title !== j.type ? j.title : '') || ''; r.status = { Done: 'done', Cancelled: 'cancelled', 'In the workshop': 'in' }[j.status] || 'planned';
        r.at = isoMY(j.date) || r.at; r.vendor = j.vendor || null; r.km = j.odo ? +j.odo : null;
        /* the cost lines and files are only rewritten when they changed here, so Ventura's parts/labour split stays as it was */
        if (!old || JSON.stringify(old[7]) !== JSON.stringify(lines) || old[8] !== (+j.tax || 0)) {
          r.items = lines.map(function (l) { return { what: l.what || '', type: l.type || j.type, qty: +l.qty || 1, price: +l.price || 0, partNo: l.partNo || '' }; });
          r.tax = +j.tax || 0; r.parts = Math.round(sum * 100) / 100; r.labour = 0; r.cost = Math.round((sum + r.tax) * 100) / 100;
        }
        if (!old || JSON.stringify(old[16]) !== JSON.stringify((j.files || []).map(fpath))) {
          var had = {}; (r.files || []).forEach(function (f) { if (f && f.file) had[String(f.file).replace(/^file:/, '')] = f; });
          r.files = (j.files || []).map(function (f) { return f.path && had[f.path] ? had[f.path] : { kind: 'other', file: c.fileRef(f), caption: f.name || '' }; }).filter(function (f) { return f.file; });
        }
        r.vendorInvoiceNo = j.invoiceNo || ''; r.paidStatus = j.paid ? 'paid' : 'unpaid'; r.paidOn = dayMY(j.paidOn); r.warrantyUntil = dayMY(j.warranty);
        r.booking = j.booking ? c.idOfCode(j.booking) : null; r.recoverable = +j.charge || 0; r.startedAt = isoMY(j.inAt); r.backAt = isoMY(j.backAt);
        r.created = r.created || isoMY(j.at || new Date()); r.by = r.by || c.meId; return r; } },
    instalments: { v: function (x) { return JSON.stringify([x.car, dayMY(x.due), +x.amount || 0, x.paid ? [dayMY(x.paid.on), +x.paid.amount || 0, x.paid.expense || null] : null]); },
      a: function (x, r) { r.car = x.car; r.due = dayMY(x.due); r.amt = +x.amount || 0; r.paidAt = x.paid ? dayMY(x.paid.on) : null; r.paidAmt = x.paid ? +x.paid.amount || 0 : null; r.expenseId = x.paid ? x.paid.expense || null : null; return r; } },
    vendors: { v: function (x) { return JSON.stringify([x.name, x.kind, x.phone, x.wa, x.email, x.address, x.notes, x.active !== false]); },
      a: function (x, r) { r.name = x.name || ''; r.kind = x.kind || 'Other'; r.phone = x.phone || ''; r.wa = x.wa || ''; r.email = x.email || ''; r.address = x.address || ''; r.notes = x.notes || ''; r.active = x.active !== false; return r; } },
    /* invoices and receipts keep one standard record (bill-doc.js draws it): a changed invoice is made again from the
       booking, a receipt lists the booking's payments (one receipt per booking). A copied company (mirror) gets its receipts from its
       own system: only voiding is saved here, the lines it made are never touched. */
    invoices: { v: function (x) { return JSON.stringify([x.no, x.booking, isoMY(x.issued), x.lines, +x.charges || 0, +x.deposit || 0, +x.tax || 0, x.note || '', x.status, x.voidReason || '']); },
      a: function (x, r, c, old) { r.no = x.no; r.booking = c.idOfCode(x.booking) || r.booking || null; r.bookingRef = x.booking || r.bookingRef || ''; r.at = r.at || BillDoc.myIso(x.issued || new Date());
        if (!old || JSON.stringify(old[3]) !== JSON.stringify(x.lines) || Math.abs((old[5] || 0) - (+x.deposit || 0)) >= 0.005) {
          var rb = c.raw('bookings', r.booking) || {};
          BillDoc.invoiceRecord(r, { id: r.booking, code: r.bookingRef, cust: c.raw('customers', rb.cust), car: c.raw('cars', rb.car), start: rb.start, end: rb.end, deposit: +x.deposit || 0 },
            (x.lines || []).map(function (l) { var one = /^(Car rental|Damage cover)/.test(l.desc || ''); return { text: l.desc || '', qty: one || l.qty == null ? 1 : +l.qty, unit: one ? +l.amount || 0 : +l.unit || 0, amt: +l.amount || 0 }; }), c.settings());
          if (old) r.updatedAt = BillDoc.myIso(new Date());
        }
        r.notes = x.note || ''; r.voided = x.status === 'Void'; r.voidReason = x.voidReason || ''; if (r.voided) { r.status = 'void'; r.voidedAt = r.voidedAt || BillDoc.myIso(new Date()); } return r; } },
    receipts: { v: function (x) { return JSON.stringify([x.no, x.booking, isoMY(x.issued), +x.amount || 0, x.kind || '', x.method || '', x.status, x.voidReason || '', (x.payments || []).slice().sort()]); },
      a: function (x, r, c, old) {
        r.voided = x.status === 'Void'; r.voidReason = x.voidReason || ''; if (r.voided) r.voidedAt = r.voidedAt || BillDoc.myIso(new Date());
        if (c.mirror && r.lines && r.lines.length) return r;
        r.no = x.no; r.booking = c.idOfCode(x.booking) || r.booking || null; r.bookingRef = x.booking || r.bookingRef || ''; r.at = r.at || BillDoc.myIso(x.issued || new Date());
        if (!old || JSON.stringify(old[8]) !== JSON.stringify((x.payments || []).slice().sort()) || !(r.lines || []).length) {
          var rb = c.raw('bookings', r.booking) || {}, ids = (x.payments || []).map(String);
          BillDoc.fillReceipt(r, { id: r.booking, code: r.bookingRef, cust: c.raw('customers', rb.cust), car: c.raw('cars', rb.car), start: rb.start, end: rb.end,
            pays: (rb.payments || []).filter(function (p) { return ids.indexOf(String(p.id)) >= 0; }) }, c.settings());
          r.booking = rb.id || r.booking;
        }
        return r; } },
    /* odometer readings typed on the computer (Update odometer, a finished service); the phone's readings come back the same */
    odometer: { v: function (x) { return JSON.stringify([x.car, +x.km || 0, isoMY(x.at), x.source || '', x.doubt || '']); },
      a: function (x, r, c) { r.car = x.car; r.km = +x.km || 0; r.at = isoMY(x.at) || r.at; r.source = x.source === 'manual' ? 'typed' : x.source || r.source || 'typed';
        r.trusted = !x.doubt; if (x.doubt) r.note = x.doubt; r.by = r.by || c.meId; r.booking = r.booking || null; return r; } },
    downtime: { v: function (x) { return JSON.stringify([x.car, x.reason, isoMY(x.from), isoMY(x.to), x.job || null, x.note || '', !!x.back]); },
      a: function (x, r) { r.car = x.car; r.reason = x.reason || 'Other'; r.from = isoMY(x.from); r.to = isoMY(x.to); r.job = x.job || null; r.note = x.note || ''; r.back = !!x.back; return r; } }
  };
  /* to-do list: the web keeps the stored shape, so it is saved field for field (alerts and who has seen them included) */
  var TODO_KEYS = ['title', 'note', 'staff', 'due', 'important', 'done', 'doneAt', 'doneBy', 'by', 'created', 'alerts', 'dueAlerted'];
  FL.todos = { v: function (x) { return JSON.stringify(TODO_KEYS.map(function (k) { return x[k] === undefined ? null : x[k]; })); },
    a: function (x, r, c) { TODO_KEYS.forEach(function (k) { if (x[k] !== undefined) r[k] = x[k]; }); r.by = r.by || c.meId; r.created = r.created || isoMY(new Date()); return r; } };
  var FL_KINDS = Object.keys(FL);
  function vQuote(q) { var o = {}; Object.keys(q).sort().forEach(function (k) { var v = q[k]; o[k] = v instanceof Date ? isoMY(v) : v; }); return JSON.stringify(o); }

  /* what of each web record we save: a plain picture, compared before and after */
  function vBooking(x) {
    return { status: x.status || '', pay: x.pay || '', start: isoMY(x.start), end: isoMY(x.end), car: x.car ? x.car.id : null, cust: x.cust ? x.cust.id : null,
      rate: +x.rate || 0, hourly: +x.hourly || 0, dep: +x.dep || 0, deliv: +x.deliv || 0, ret: +x.ret || 0, others: +x.others || 0, disc: +x.disc || 0,
      pkg: x.pkg || null, cov: x.cov ? JSON.stringify(x.cov) : '', method: x.method || '', note: x.note || '', delNote: x.delNote || '', retNote: x.retNote || '',
      refundNote: x.refundNote || '', returnKm: x.returnKm == null ? null : x.returnKm, returnFuel: x.returnFuel == null ? null : x.returnFuel,
      agents: (x.agentIds || []).join(','), start2: [x.startOpt || '', x.pickup || '', x.startPlace || ''].join('|'), end2: [x.endOpt || '', x.drop || '', x.endPlace || ''].join('|') };
  }
  function vPay(p) {
    return JSON.stringify({ at: isoMY(p.at), items: (p.items || []).map(function (i) { return [i.kind, +i.amount || 0]; }), kind: p.kind, amount: +p.amount || 0, method: p.method || '', to: p.depositedTo || '', held: p.heldBy || '',
      after: p.afterCharge, ref: p.ref || '', note: p.note || '', receipt: p.receipt || '', void: p.void ? [isoMY(p.void.at), p.void.reason || ''] : null, edited: p.editedAt ? isoMY(p.editedAt) : null,
      slips: (p.slips || []).map(function (s) { return s.path || (s.dataUrl ? s.dataUrl.length + ':' + s.name : s.name); }), depOf: p.depositOf || null, booking: p.booking });
  }
  function vPerson(c) {
    return JSON.stringify({ name: c.name || '', nat: c.nat || '', phone: c.phone || '', email: c.email || '', ic: c.ic || '', address: c.address || '', licenceNo: c.licenceNo || '',
      licenceExp: dayMY(c.licenceExp), em: [(c.emergency || {}).name || '', (c.emergency || {}).phone || '', (c.emergency || {}).rel || ''], bl: c.blacklist ? [dayMY(c.blacklist.since), c.blacklist.reason || ''] : null });
  }
  function vTask(t) { return JSON.stringify({ name: t.name || '', type: t.type || '', at: isoMY(t.at), status: t.status || '', agents: (t.agents || []).join(','), booking: t.booking || null, note: t.note || '' }); }

  function setupSaving(B, d, org, ws, colls, blobs) {
    SVC_D = d;
    var writable = B.mirror ? (B.mirror.writable || []) : ['bookings', 'customers', 'tasks', 'quotes', 'cars', 'settings', 'expenses', 'bankIns', 'deductions', 'refunds', 'staff'].concat(FL_KINDS);
    var st = blobs.settings || {}, staff = colls.staff || [];
    var RAW = {}; ['bookings', 'customers', 'tasks', 'quotes', 'cars', 'expenses', 'bankIns', 'deductions', 'refunds', 'staff'].concat(FL_KINDS).forEach(function (c) { RAW[c] = {}; (colls[c] || []).forEach(function (r) { RAW[c][r.id] = r; }); });
    var idOfCode = function (code) { for (var id in RAW.bookings) if (RAW.bookings[id].code === code) return id; return null; };
    var staffId = function (name) { var s = staff.filter(function (x) { return x.name === name || x.id === name; })[0]; return s ? s.id : null; };
    var meId = (S.user || {})[B.id] || ws.staffId;
    var meName = function () { var s = staff.filter(function (x) { return x.id === meId; })[0]; return s ? s.name : ''; };
    var snap = { b: {}, p: {}, c: {}, t: {}, q: {}, car: {}, e: {}, bi: {}, dep: {}, fl: {}, tm: {}, set: null }, busy = false, again = false, timer = null, quiet = false, said = {};
    SV = { d: d, B: B };

    /* ---- team: a login (d.users) and a field profile (d.employees) are one staff record; the sign-in itself (username,
       password, role, access, on/off) is set through the staff-auth function, which keeps the member row in step ---- */
    var REV_ROLE = {}; Object.keys(ROLE).forEach(function (k) { if (!REV_ROLE[ROLE[k]]) REV_ROLE[ROLE[k]] = k; });
    var PW = {};   /* passwords typed on the team page, waiting to be sent with the next save */
    window.FMS_PW = function (u, pw) { if (u && pw) { PW[u.agent || u.id] = pw; clearTimeout(timer); timer = setTimeout(flush, 300); } };
    var userOf = function (sid) { return (d.users || []).filter(function (u) { return (u.agent || u.id) === sid; })[0] || null; };
    var empOf = function (sid) { return (d.employees || []).filter(function (e) { return e.id === sid; })[0] || null; };
    var codesOf = function (u) {
      if (!(u.extra || []).length && !(u.removed || []).length) return null;
      var tpl = ((d.roles || []).filter(function (r) { return r.id === u.role; })[0] || {}).codes || [];
      return tpl.concat(u.extra || []).filter(function (c, k, a) { return a.indexOf(c) === k && (u.removed || []).indexOf(c) < 0; }).sort();
    };
    var vUser = function (u) { return u ? [u.name, u.username, u.email || '', u.superAdmin ? 'owner' : u.role, (u.extra || []).slice().sort(), (u.removed || []).slice().sort(), !!u.active] : null; };
    var vEmp = function (e) { return e ? [e.name, e.wa || '', e.email || '', e.blood || '', e.emergency || null, !!e.active, fpath(e.docs && e.docs.idCard), fpath(e.docs && e.docs.poa)] : null; };
    function teamViews() {
      var o = {};
      (d.users || []).forEach(function (u) { var sid = u.agent || u.id; o[sid] = JSON.stringify([vUser(u), vEmp(empOf(sid))]); });
      (d.employees || []).forEach(function (e) { if (!o[e.id]) o[e.id] = JSON.stringify([vUser(userOf(e.id)), vEmp(e)]); });
      return o;
    }
    function applyStaff(sid, r) {
      var u = userOf(sid), e = empOf(sid);
      if (u) {
        r.name = u.name; r.username = u.username; r.email = u.email || r.email || ''; r.hasLogin = true; r.loginActive = !!u.active;
        r.role = u.superAdmin ? 'owner' : REV_ROLE[u.role] || r.role || 'readonly'; r.codes = codesOf(u);
        if (!e) r.active = !!u.active;
      }
      if (e) {
        r.name = u ? u.name : e.name; r.phone = e.wa || ''; r.wa = String(e.wa || '').replace(/\D/g, ''); if (!u) r.email = e.email || ''; r.blood = e.blood || '';
        r.emergency = { name: (e.emergency || {}).name || '', phone: (e.emergency || {}).phone || '', relation: (e.emergency || {}).rel || '' };
        r.active = !!e.active; r.isAgent = true;
        r.docs = Object.assign({}, r.docs || {}, { ic: fileRef(e.docs && e.docs.idCard) || null, poa: fileRef(e.docs && e.docs.poa) || null });
        if (!u) { r.hasLogin = !!r.hasLogin; if (!r.role) r.role = 'agent'; }
      }
      return r;
    }
    function setLogin(sid, rec) {
      var u = userOf(sid); if (!u) return Promise.resolve();
      if (['owner', 'manager'].indexOf(B.memberRole) < 0) return Promise.resolve();
      var body = { op: 'set', company: B.slug || org.slug, staffId: sid, username: u.username, role: rec.role, codes: rec.codes, active: !!u.active };
      if (PW[sid]) body.password = PW[sid];
      return sb.auth.getSession().then(function (r) {
        var tok = r.data && r.data.session ? r.data.session.access_token : '';
        return fetch(cfg.url + '/functions/v1/staff-auth', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key, Authorization: 'Bearer ' + tok }, body: JSON.stringify(body) });
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); }).then(function (x) {
        if (x.ok) { if (body.password) { delete PW[sid]; toast('pw:' + sid, u.name + ' can now sign in as ' + x.j.username + ' with the new password.', 'info'); } return; }
        if (x.j && /Give this person a password/.test(x.j.error || '')) return;   /* a new login waits for its password */
        toast('lg:' + sid, 'The sign-in of ' + u.name + ' was not changed: ' + ((x.j && x.j.error) || 'try again'), 'bad');
      }, function () { toast('lg:' + sid, 'The sign-in of ' + u.name + ' was not changed: no connection.', 'bad'); });
    }

    function takeSnap() {
      snap = { b: {}, p: {}, c: {}, t: {}, q: {}, car: {}, e: {}, bi: {}, dep: {}, fl: {}, tm: teamViews(), set: vSettings(d, B) };
      FL_KINDS.forEach(function (k) { snap.fl[k] = {}; (d[k] || []).forEach(function (x) { snap.fl[k][x.id] = FL[k].v(x); }); });
      d.cars.forEach(function (c) { snap.car[c.id] = vCar(c); });
      (d.expenses || []).forEach(function (e) { snap.e[e.id] = vExp(e); });
      (d.bankIns || []).forEach(function (b) { snap.bi[b.id] = vBankIn(b); });
      (d.deposits || []).forEach(function (z) { snap.dep[z.booking] = vDep(z); });
      (d.quotes || []).forEach(function (q) { snap.q[q.id] = vQuote(q); });
      d.bookings.forEach(function (x) { snap.b[x.code] = JSON.stringify(vBooking(x)); });
      d.payments.forEach(function (p) { snap.p[p.id] = vPay(p); });
      d.people.forEach(function (c) { if (c.name !== 'Unknown customer' || RAW.customers[c.id]) snap.c[c.id] = vPerson(c); });
      (d.tasks || []).forEach(function (t) { snap.t[t.id] = vTask(t); });
    }
    takeSnap();
    var toast = function (k, text, tone) { if (said[k] && Date.now() - said[k] < 5000) return; said[k] = Date.now(); if (window.UI && UI.toast) UI.toast(text, { tone: tone || 'warn', ms: 6000 }); };

    /* changes to kinds this screen cannot save */
    on('data', function (e) {
      if (quiet || !e || !e.coll || e.coll === 'refresh') return;
      var raw = WEB_TO_RAW[e.coll];
      if (!raw || writable.indexOf(raw) < 0) {
        if (['activity', 'notifications', 'staffMsgLog', 'receipts', 'invoices'].indexOf(e.coll) >= 0) {
          /* a settings page often only writes the log line: look for changes all the same */
          if (writable.indexOf('settings') >= 0 || writable.indexOf('cars') >= 0) { clearTimeout(timer); timer = setTimeout(flush, 400); }
          return;
        }
        toast('ro:' + e.coll, B.mirror ? 'Not saved: ' + noun(e.coll) + ' changes are not saved here yet.' : 'Not saved: this kind of change cannot be saved from the computer yet.');
        return;
      }
      if (e.coll === 'bookings' && e.op === 'remove') { toast('del', 'Deleting a booking is not saved. Set it to Cancelled instead.'); return; }
      clearTimeout(timer); timer = setTimeout(flush, 400);
    });

    function applyBooking(x, r, was) {
      var now = vBooking(x), ch = function (k) { return !was || was[k] !== now[k]; }, rates = r.rates = Object.assign({}, r.rates || {});
      /* a car swapped while the rental is out: keep the swap on record, like the phone app does */
      if (was && ch('car') && r.car && r.car !== now.car && r.bookingStatus === 'Car Delivered') {
        var at = new Date().toISOString(), plate = function (id) { var c0 = (d.cars || []).filter(function (c) { return c.id === id; })[0]; return c0 ? c0.plate : 'another car'; };
        r.carSwaps = (r.carSwaps || []).concat([{ from: r.car, to: now.car, at: at, by: meId }]);
        r.log = (r.log || []).concat([{ at: at, by: meId, text: 'Changed car (swapped during the rental) from ' + plate(r.car) + ' to ' + plate(now.car), changes: { car: [r.car, now.car] } }]);
      }
      if (ch('status')) r.bookingStatus = x.status || 'Pending';
      if (ch('pay')) r.paymentStatus = x.pay || '';
      if (ch('start')) r.start = now.start;
      if (ch('end')) r.end = now.end;
      if (ch('car')) r.car = now.car;
      if (ch('cust')) r.cust = now.cust;
      [['rate', 'daily'], ['hourly', 'hourly'], ['dep', 'deposit'], ['deliv', 'delivery'], ['ret', 'return'], ['others', 'others'], ['disc', 'discount']].forEach(function (k) { if (ch(k[0])) rates[k[1]] = now[k[0]]; });
      if (ch('pkg') || ch('cov')) {
        var pk = x.pkg ? (d.damagePackages || []).filter(function (p) { return p.id === x.pkg; })[0] : null;
        r.cover = pk ? { packageId: pk.id, name: pk.name, daily: pk.daily, max: pk.max } : x.cov ? { packageId: null, name: x.cov.name || '', daily: +x.cov.daily || 0, max: +x.cov.max || 0 } : null;
      }
      if (ch('method')) r.method = x.method || null;
      if (ch('note')) r.note = x.note || null;
      if (ch('delNote')) { r.deliveryNote = x.delNote || null; r.pickNote = x.delNote || null; }
      if (ch('retNote')) r.retNote = x.retNote || null;
      if (ch('refundNote')) r.refundNote = x.refundNote || null;
      if (ch('returnKm')) r.returnKm = now.returnKm;
      if (ch('returnFuel')) r.returnFuel = now.returnFuel;
      if (ch('agents')) r.assigned = (x.agentIds || []).slice();
      var side = function (opt, name, place) {
        if (/client/i.test(opt || '')) return ['client', null];
        if (place || /^Delivery to |^Return from /.test(opt || '')) return ['place', place || null];
        var l = (st.locations || []).filter(function (z) { return z.name === name; })[0] || (st.locations || [])[0];
        return ['our', l ? l.id : null];
      };
      if (ch('start2')) { var s1 = side(x.startOpt, x.pickup, x.startPlace); r.pickKind = s1[0]; r.pickLoc = s1[1]; r.placeUnknown = false; }
      if (ch('end2')) { var e1 = side(x.endOpt, x.drop, x.endPlace); r.retKind = e1[0]; r.retLoc = e1[1]; r.placeUnknown = false; }
      return r;
    }
    function rawPay(p, old) {
      var o = Object.assign({ slip: null, slipHash: null, bankedAt: null, bankedBy: null, receiptNo: null }, old || {});
      var items = (p.items && p.items.length ? p.items : [{ kind: p.kind, amount: p.amount }]).map(function (i) { return { kind: i.kind, amt: +i.amount || 0 }; });
      var to = String(p.depositedTo || ''), cashName = /^Cash to /.test(to) ? to.slice(8) : p.method === 'Cash' ? p.heldBy || p.by : null;
      o.id = p.id; o.at = isoMY(p.at); o.by = old ? old.by : staffId(p.by) || meId; o.items = items; o.method = p.method || null; o.ref = p.ref || null; o.note = p.note || null;
      o.depositedTo = /^Bank/i.test(to) ? 'bank' : /^Stripe/i.test(to) ? 'stripe' : cashName ? 'staff' : old ? old.depositedTo : null;
      o.cashTo = o.depositedTo === 'staff' ? staffId(cashName) || (old && old.cashTo) || meId : null; o.cashToName = o.depositedTo === 'staff' ? cashName : null;
      o.afterCharge = p.afterCharge == null ? null : +p.afterCharge; o.receiptNo = p.receipt || o.receiptNo || null;
      o.voided = !!p.void; o.voidedAt = p.void ? isoMY(p.void.at) : null; o.voidReason = p.void ? p.void.reason || '' : null;
      o.depositOf = p.depositOf ? idOfCode(p.depositOf) || p.depositOf : null;
      /* changed on the computer (Edit payment): keep what it was, like the phone does */
      if (p.editedAt && (!old || !old.editedAt || Math.abs(new Date(old.editedAt) - new Date(p.editedAt)) > 1000)) {
        var w = old ? { items: old.items, method: old.method, at: old.at, ref: old.ref || '', note: old.note || '', cashTo: old.cashTo || null, afterCharge: old.afterCharge == null ? null : old.afterCharge } : null;
        o.editedAt = isoMY(p.editedAt); o.editedBy = staffId(p.editedBy) || meId; o.editReason = p.editReason || '';
        o.edits = ((old && old.edits) || []).concat([{ at: o.editedAt, by: o.editedBy, reason: o.editReason, was: w }]);
      }
      var single = o.slip ? String(o.slip).replace(/^file:/, '') : null;
      o.slips = (p.slips || []).filter(function (s) { return !(single && s.path === single); }).map(function (s) { return s.path ? 'file:' + s.path : s.dataUrl || null; }).filter(Boolean);
      return o;
    }
    function applyPerson(c, r) {
      var em = c.emergency || {};
      r.name = c.name || ''; r.nationality = c.nat || null; r.phone = c.phone || null; r.email = c.email || null;
      if (r.passport && !r.ic && c.ic === r.passport) { /* same passport */ } else if (r.passport && c.ic !== r.passport && !r.ic) { r.passport = c.ic || null; } else r.ic = c.ic || null;
      r.address = c.address || null; r.licenceNo = c.licenceNo || null; r.licenceExp = dayMY(c.licenceExp);
      r.emergency = { name: em.name || '', phone: em.phone || '', relation: em.rel || '' };
      r.blacklist = c.blacklist ? { at: dayMY(c.blacklist.since) || dayMY(new Date()), reason: c.blacklist.reason || '' } : null;
      if (c.formPending && !RAW.customers[c.id]) r.formPending = true;   /* a blank booking form: the customer fills this record in */
      return r;
    }
    function applyTask(t, r) {
      r.name = t.name || ''; r.type = t.type || 'General'; r.at = isoMY(t.at); r.status = t.status || 'Pending'; r.staff = (t.agents || []).slice();
      r.booking = t.booking ? idOfCode(t.booking) : null; r.note = t.note || null; return r;
    }

    function applyQuote(q, r) {
      Object.keys(q).forEach(function (k) { if (QT_WEB.indexOf(k) < 0) r[k] = q[k] instanceof Date ? isoMY(q[k]) : q[k]; });
      r.at = isoMY(q.at) || r.at || isoMY(new Date()); r.start = isoMY(q.start); r.end = isoMY(q.end); r.updatedAt = isoMY(q.updatedAt);
      if (!r.by || q.by !== (staff.filter(function (x) { return x.id === r.by; })[0] || {}).name) r.by = staffId(q.by) || r.by || meId;
      r.bookingId = q.booking ? idOfCode(q.booking) || r.bookingId || null : null;
      r.sent = q.sent ? { ch: q.sent.ch, at: isoMY(q.sent.at), by: staffId(q.sent.by) || meId } : null;
      if (q.status === 'Cancelled' && !r.cancelledAt) { r.cancelledAt = isoMY(new Date()); r.cancelledBy = meId; }
      if (r.updatedAt) r.updatedBy = meId;
      return r;
    }
    function applyCar(c, r) {
      var v = JSON.parse(vCar(c));
      r.make = v.make; r.model = v.model; r.type = v.type; r.seats = v.seats; r.cc = v.cc; r.shape = v.shape || r.shape; r.fuel = v.fuel; r.gear = v.trans;
      r.plate = String(v.plate).trim().toUpperCase(); r.color = v.color; r.year = v.year; r.rate = v.rate; r.hourly = v.hourly; r.deposit = v.deposit; r.showOnWebsite = v.web;
      if (v.fleet === 'Sold') r.status = 'sold'; else if (v.fleet === 'Not in use') r.status = 'inactive'; else if (r.status === 'sold' || r.status === 'inactive' || r.status === 'not_in_use' || !r.status) r.status = 'active';
      r.serial = v.vin; r.engineNo = v.engine; r.spec = v.spec; r.purchase = { date: v.boughtOn, price: v.boughtFor };
      r.owner = v.owner && v.owner[0] ? { name: v.owner[0], phone: v.owner[1], ic: v.owner[2] } : null;
      r.instalment = v.inst && v.inst[1] ? { monthly: v.inst[1], day: v.inst[0] } : null;
      r.tracker = v.tracker; r.dashcam = v.dashcam;
      /* km only goes up from here (the phone keeps the readings); the service plan is the computer's reminders list */
      if (v.odo > (+r.km || 0)) r.km = v.odo;
      var keep = {}; (r.servicePlan || []).forEach(function (p) { if (p && p.type) keep[p.type] = p; });
      var plan = (v.svc || []).map(function (x) { var o = keep[x[0]] || {}; return { type: x[0], km: x[1], days: x[2], lastKm: x[3], lastAt: x[4] && o.lastAt && String(o.lastAt).slice(0, 10) === x[4] ? o.lastAt : x[4] ? x[4] + 'T12:00:00+08:00' : null, on: x[5] }; });
      if (plan.length || (r.servicePlan || []).length) r.servicePlan = plan;
      var img = c.image || (c.gallery || [])[0];
      var nd = img && img.dataUrl && /^data:/.test(img.dataUrl) ? img.dataUrl : null;   /* a picture picked on this computer */
      if (nd) r.image = nd; else if (img && img.path) r.image = 'file:' + img.path;
      return r;
    }
    var catOf = function (id) { return (d.expenseCats || []).filter(function (c) { return c.id === id; })[0] || {}; };
    var nid = function (p) { return p + Date.now().toString(36) + Math.floor(Math.random() * 1e4); };
    var fileRef = function (f) { if (!f) return null; var u = f.dataUrl; return u && /^data:/.test(u) ? u : f.path ? 'file:' + f.path : u || null; };
    function applyExp(e, r) {
      var c = catOf(e.cat);
      r.kind = c.name || r.kind || 'Other'; r.kindId = c.key || r.kindId || null; r.agentFee = !!c.agentFee; r.group = c.feeGroup || null;
      r.amt = +e.amount || 0; r.at = isoMY(e.day) || r.at; r.car = e.car || null; r.booking = e.booking ? idOfCode(e.booking) : null;
      r.paidWith = e.method || null; r.paidTo = e.paidTo || ''; r.note = e.note || ''; r.receipt = fileRef(e.receipt); r.staff = e.staff || null;
      r.by = r.by || staffId(e.by) || e.by || meId; r.created = r.created || isoMY(e.at || new Date()); r.voided = false;
      return r;
    }
    function applyBankIn(b, r) {
      r.staff = b.staff || meId; r.amt = +b.amount || 0; r.at = isoMY(b.at) || r.at; r.ref = b.ref || ''; r.note = b.note || ''; r.slip = fileRef(b.slip) || r.slip || null;
      r.by = r.by || meId; r.created = r.created || isoMY(b.recordedAt || new Date());
      var v = !!(b.voided || b.void); if (v && !r.voided) { r.voidedAt = isoMY(new Date()); r.voidedBy = meId; r.voidReason = b.voidReason || (b.void && b.void.reason) || ''; } r.voided = v;
      return r;
    }
    /* a deposit on this page is one booking's deductions and refund; FMS keeps each line and the refund as records */
    function depUps(z, was) {
      var out = [], bid = idOfCode(z.booking); if (!bid) return out;
      var w = was ? JSON.parse(was) : { ded: [], refund: null }, now = JSON.parse(vDep(z));
      var rawRf = Object.keys(RAW.refunds).map(function (k) { return RAW.refunds[k]; }).filter(function (x) { return x.booking === bid && !x.voided; })[0];
      var typed = Object.keys(RAW.deductions).map(function (k) { return RAW.deductions[k]; }).filter(function (x) { return x.booking === bid && !x.paymentId && !x.refundId && !x.voided; })
        .sort(function (a, b) { return String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id)); });
      var lines = now.ded.slice(), kept = null;
      if (now.refund && !w.refund && lines.length > w.ded.length) kept = lines.pop();     /* the part not returned, kept with the refund */
      lines.forEach(function (l, i) {
        var r = typed[i] ? JSON.parse(JSON.stringify(typed[i])) : { id: nid('ddw'), booking: bid, photo: null, by: meId, at: isoMY(new Date()), paymentId: null };
        if (typed[i] && typed[i].kind === l[0] && +typed[i].amt === l[1] && (typed[i].note || '') === l[2]) return;
        r.kind = l[0]; r.amt = l[1]; r.note = l[2]; out.push({ coll: 'deductions', rec: r });
      });
      typed.slice(lines.length).forEach(function (x) { var r = JSON.parse(JSON.stringify(x)); r.voided = true; out.push({ coll: 'deductions', rec: r }); });
      if (now.refund && !w.refund) {
        var R = z.refund, rid = nid('rfw');
        out.push({ coll: 'refunds', rec: { id: rid, booking: bid, amt: +R.amount || 0, method: R.amount > 0 ? R.method : '', slip: fileRef(R.slip), slipHash: R.slip ? R.slip.hash || null : null, ref: R.ref || '',
          at: isoMY(R.at) || isoMY(new Date()), by: staffId(R.recordedBy) || meId, refundBy: R.method === 'Cash' ? staffId(R.by) : null, note: R.note || '', voided: false,
          received: R.depositGiven || null, notRecorded: R.depositGiven ? true : undefined } });
        if (kept) out.push({ coll: 'deductions', rec: { id: nid('ddw'), booking: bid, kind: kept[0], amt: kept[1], note: kept[2] || 'Kept when the refund was recorded', photo: null, by: meId, at: isoMY(R.at) || isoMY(new Date()), paymentId: null, refundId: rid } });
      } else if (!now.refund && w.refund && rawRf) {
        var v = JSON.parse(JSON.stringify(rawRf)); v.voided = true; v.voidReason = 'Reopened in Orbique FMS'; out.push({ coll: 'refunds', rec: v });
        Object.keys(RAW.deductions).forEach(function (k) { var x = RAW.deductions[k]; if (x.refundId === rawRf.id && !x.voided) { var y = JSON.parse(JSON.stringify(x)); y.voided = true; out.push({ coll: 'deductions', rec: y }); } });
      }
      return out;
    }
    function settingsBlob() {
      var v = JSON.parse(vSettings(d, B)), o = JSON.parse(JSON.stringify(blobs.settings || {}));
      o.name = v.name; o.legalName = v.legal; o.regNo = v.reg; o.phone = v.phone; o.address = v.address; o.email = v.email; o.site = v.site;
      o.bank = { name: v.bank[0], accName: v.bank[1], accNo: v.bank[2] }; o.paymentNote = v.bank[3];
      o.invoicePrefix = String(v.num[0]).replace(/-$/, '') || 'INV'; o.receiptPrefix = String(v.num[1]).replace(/-$/, '') || 'RCP'; o.numberPadding = v.num[2]; o.resetYearly = v.num[3];
      o.tax = { on: v.tax[0], name: v.tax[1], rate: v.tax[2] }; o.taxId = v.tax[3]; o.invoiceFooter = v.foot[0]; o.receiptFooter = v.foot[1];
      if (v.cc) o.country = String(v.cc).replace(/^\+/, '');
      o.quotePrefix = v.quote[0]; o.quoteNotes = v.quote[1];
      if (v.tz[0]) { o.timeZone = v.tz[0]; o.locationCountry = v.tz[1]; }
      if (v.soon && (v.soon !== 1000 || o.serviceSoonKm)) o.serviceSoonKm = v.soon;
      if (v.ret === false) o.returnedStep = false; else delete o.returnedStep;
      var oldPk = {}; (o.packages || []).forEach(function (p) { oldPk[p.id] = p; });
      o.packages = v.packages.map(function (p, k) { return Object.assign({}, oldPk[p[0]] || {}, { id: p[0], name: p[1], daily: p[2], max: p[3], default: oldPk[p[0]] ? !!oldPk[p[0]].default : k === 0 }); });
      var oldL = {}; (o.locations || []).forEach(function (l) { oldL[l.id] = l; });
      var shown = v.locations.map(function (l) { return Object.assign({}, oldL[l[0]] || { short: String(l[1]).split(',')[0].slice(0, 24) }, { id: l[0], name: l[1], pickup: l[2], dropoff: l[3], active: true, agents: l[4] ? l[4].split(',') : [] }); });
      var hidden = (o.locations || []).filter(function (l) { return !v.locations.some(function (x) { return x[0] === l.id; }); }).map(function (l) { return Object.assign({}, l, { active: false }); });
      o.locations = shown.concat(hidden);
      return o;
    }
    /* the customer's booking-form link and the agent's handover link: made once with the booking and never changed after,
       so a link already sent keeps working whatever is changed later (the page shows the latest details on refresh) */
    function linkId(n) { var a = new Uint8Array(n), c = 'abcdefghijkmnopqrstuvwxyz23456789', o = ''; crypto.getRandomValues(a); for (var i = 0; i < n; i++) o += c[a[i] % c.length]; return o; }
    var netT = null; window.addEventListener('online', function () { setTimeout(flush, 500); });
    function flush() {
      timer = null;
      if (busy) { again = true; return; }
      busy = true;
      try { flushNow(); } catch (e) { busy = false; console.error('FMS save', e); toast('err', 'Could not save that change (' + (e.message || e) + '). Reload the page and try again.', 'bad'); }
    }
    function flushNow() {
      var ups = [], seenP = {}, seenT = {};
      var cp = function (o) { return JSON.parse(JSON.stringify(o)); };
      if (writable.indexOf('bookings') >= 0) {
        var paysBy = {}; d.payments.forEach(function (p) { (paysBy[p.booking] = paysBy[p.booking] || []).push(p); seenP[p.id] = 1; });
        d.bookings.forEach(function (x) {
          var vb = JSON.stringify(vBooking(x)), was = snap.b[x.code], pays = paysBy[x.code] || [];
          var payCh = pays.some(function (p) { return snap.p[p.id] !== vPay(p); });
          if (was === vb && !payCh) return;
          var id = idOfCode(x.code), old = id ? RAW.bookings[id] : null, r = old ? cp(old) : null;
          if (!r) {
            id = 'bw' + Date.now().toString(36) + Math.floor(Math.random() * 1e3);
            r = { id: id, no: x.n, code: x.code, created: isoMY(x.created || new Date()), source: 'Staff', createdBy: meName(), formId: x.formId || linkId(16), agentToken: x.agentToken || linkId(24), log: [], payments: [], assigned: [], summonsIds: [],
              placeUnknown: false, submitted: !!x.submitted, submittedAt: isoMY(x.submittedAt), bookingStatus: 'Pending', paymentStatus: '', rates: {}, cover: null, isNew: true };
          }
          if (was !== vb) applyBooking(x, r, was ? JSON.parse(was) : null);
          if (payCh) {
            var oldPays = {}; (r.payments || []).forEach(function (q) { oldPays[q.id] = q; });
            pays.forEach(function (p) { if (snap.p[p.id] !== vPay(p)) oldPays[p.id] = rawPay(p, oldPays[p.id]); });
            r.payments = Object.keys(oldPays).map(function (k) { return oldPays[k]; }).sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
          }
          ups.push({ coll: 'bookings', rec: r, web: x, pays: pays });
        });
      }
      if (writable.indexOf('customers') >= 0) d.people.forEach(function (c) {
        if (c.name === 'Unknown customer' && !RAW.customers[c.id]) return;
        var vc = vPerson(c); if (snap.c[c.id] === vc) return;
        var r = RAW.customers[c.id] ? cp(RAW.customers[c.id]) : { id: c.id, created: isoMY(c.since || new Date()), docs: {} };
        ups.push({ coll: 'customers', rec: applyPerson(c, r), web: c });
      });
      if (writable.indexOf('tasks') >= 0) {
        (d.tasks || []).forEach(function (t) {
          seenT[t.id] = 1; var vt = vTask(t); if (snap.t[t.id] === vt) return;
          var r = RAW.tasks[t.id] ? cp(RAW.tasks[t.id]) : { id: t.id, created: isoMY(t.created || new Date()), by: meId, wa: {}, voice: [], photos: [] };
          ups.push({ coll: 'tasks', rec: applyTask(t, r), web: t });
        });
        Object.keys(snap.t).forEach(function (id) { if (!seenT[id] && RAW.tasks[id]) ups.push({ coll: 'tasks', rec: cp(RAW.tasks[id]), del: true, id: id }); });
      }
      if (writable.indexOf('quotes') >= 0) (d.quotes || []).forEach(function (q) {
        var vq = vQuote(q); if (snap.q[q.id] === vq) return;
        var r = RAW.quotes[q.id] ? cp(RAW.quotes[q.id]) : { id: q.id };
        ups.push({ coll: 'quotes', rec: applyQuote(q, r), web: q });
      });
      if (writable.indexOf('cars') >= 0) d.cars.forEach(function (c) {
        var vc = vCar(c); if (snap.car[c.id] === vc) return;
        var r = RAW.cars[c.id] ? cp(RAW.cars[c.id]) : { id: c.id, km: +c.odo || 0, kmBase: +c.odo || 0, gallery: [], ownerFiles: [], inReports: true };
        ups.push({ coll: 'cars', rec: applyCar(c, r), web: c });
      });
      if (writable.indexOf('expenses') >= 0) {
        var seenE = {};
        (d.expenses || []).forEach(function (e) {
          seenE[e.id] = 1; var ve = vExp(e); if (snap.e[e.id] === ve) return;
          ups.push({ coll: 'expenses', rec: applyExp(e, RAW.expenses[e.id] ? cp(RAW.expenses[e.id]) : { id: e.id }), web: e });
        });
        Object.keys(snap.e).forEach(function (id) { if (!seenE[id] && RAW.expenses[id]) { var r = cp(RAW.expenses[id]); r.voided = true; r.voidedAt = isoMY(new Date()); r.voidedBy = meId; ups.push({ coll: 'expenses', rec: r, gone: id }); } });
      }
      if (writable.indexOf('bankIns') >= 0) (d.bankIns || []).forEach(function (b) {
        var vb = vBankIn(b); if (snap.bi[b.id] === vb) return;
        ups.push({ coll: 'bankIns', rec: applyBankIn(b, RAW.bankIns[b.id] ? cp(RAW.bankIns[b.id]) : { id: b.id }), web: b });
      });
      if (writable.indexOf('deductions') >= 0 && writable.indexOf('refunds') >= 0) (d.deposits || []).forEach(function (z) {
        var vd = vDep(z); if (snap.dep[z.booking] === vd) return;
        var list = depUps(z, snap.dep[z.booking]); snap.dep[z.booking] = vd;
        list.forEach(function (u) { ups.push(u); });
      });
      if (writable.indexOf('staff') >= 0) {
        var tv = teamViews();
        Object.keys(tv).forEach(function (sid) {
          if (tv[sid] === snap.tm[sid] && !PW[sid]) return;
          var was = snap.tm[sid] ? JSON.parse(snap.tm[sid]) : [null, null], now = JSON.parse(tv[sid]);
          var r = applyStaff(sid, RAW.staff[sid] ? cp(RAW.staff[sid]) : { id: sid, hasLogin: false, isAgent: false, active: true });
          ups.push({ coll: 'staff', rec: r, sid: sid, view: tv[sid], login: !!now[0] && (JSON.stringify(now[0]) !== JSON.stringify(was[0]) || !!PW[sid]) });
        });
      }
      var ctx = { idOfCode: idOfCode, fileRef: fileRef, meId: meId, mirror: !!(B.mirror), raw: function (c, id) { return id != null && RAW[c] ? RAW[c][id] || null : null; }, settings: function () { return blobs.settings || {}; } };
      FL_KINDS.forEach(function (k) {
        if (writable.indexOf(k) < 0) return;
        var seen = {};
        (d[k] || []).forEach(function (x) {
          if (!x.id) { if (k !== 'odometer') return; x.id = nid('od'); }
          seen[x.id] = 1; var v = FL[k].v(x); if (snap.fl[k][x.id] === v) return;
          var rid = x.id; if (k === 'invoices' || k === 'receipts') { rid = null; for (var q in RAW[k]) if (RAW[k][q].no === x.no) { rid = q; break; } rid = rid || x.id; }
          ups.push({ coll: k, fl: true, rec: FL[k].a(x, RAW[k][rid] ? cp(RAW[k][rid]) : { id: rid }, ctx, snap.fl[k][x.id] ? JSON.parse(snap.fl[k][x.id]) : null), web: x });
        });
        Object.keys(snap.fl[k]).forEach(function (id) { if (!seen[id] && RAW[k][id]) ups.push({ coll: k, fl: true, rec: cp(RAW[k][id]), del: true, id: id }); });
      });
      if (writable.indexOf('settings') >= 0 && vSettings(d, B) !== snap.set && ['owner', 'manager'].indexOf(B.memberRole) >= 0) ups.push({ coll: 'settings', blob: true, rec: settingsBlob() });
      if (!ups.length) { busy = false; return; }
      /* customers first, so a new booking's customer is there before it */
      ups.sort(function (a, b) { return (a.coll === 'customers' ? 0 : 1) - (b.coll === 'customers' ? 0 : 1); });
      if (window.FmsUpload) FmsUpload.onRetry(function () { clearTimeout(netT); flush(); });
      ups.reduce(function (pr, u) { return pr.then(function () { return save(u); }); }, Promise.resolve())
        .then(function () { if (window.FmsUpload) FmsUpload.clear(); })
        .catch(function (e) {
          console.error('FMS save', e);
          /* no connection: keep the change on this screen and try again by itself (every 10 s, and when back online) */
          var net = navigator.onLine === false || /failed to fetch|networkerror|load failed|timed? ?out|aborted|fetch failed/i.test(String(e && (e.message || e)));
          toast('err', net ? 'No connection. Your change is kept on this screen and will be sent by itself when the connection is back. Do not close this tab.' : 'Could not save to the server (' + (e.message || e) + '). It will try again on your next change.', 'bad');
          if (net) { clearTimeout(netT); netT = setTimeout(flush, 10000); }
        })
        .then(function () { busy = false; if (again) { again = false; flush(); } });
    }
    function save(u) {
      if (u.blob) return uploadData(u.rec, 'settings').then(function () {
        return sb.from('blobs').upsert({ org_id: org.id, key: 'settings', data: { v: u.rec } });
      }).then(function (res) {
        if (res.error) toast('e:settings', 'Could not save the settings (' + res.error.message + ').', 'bad');
        else { blobs.settings = u.rec; SELF['blob:settings'] = JSON.stringify(u.rec); }
        snap.set = vSettings(d, B);
      });
      var r = u.rec, isNew = !!r.isNew; delete r.isNew;
      var pre = isNew ? sb.rpc('take_booking_no', { p_org: org.id }).then(function (n) {
        if (n.error) throw n.error;
        var code = (B.code || 'BKG') + '-' + String(n.data).padStart(5, '0'); r.no = n.data;
        if (code !== r.code) renameBooking(u.web, r.code, code, n.data); r.code = code;
      }) : Promise.resolve();
      /* a record already on the server gets only what this computer changed, applied to the record as it is now
         (app/m/js/recpatch.js + fms_patch_records): a screen that missed live updates never puts back old values */
      var base = !isNew && RAW[u.coll] && RAW[u.coll][r.id] && window.RecPatch ? RAW[u.coll][r.id] : null;
      return pre.then(function () { return uploadData(r, u.coll); }).then(function () {
        if (!base) return sb.from('records').upsert({ org_id: org.id, coll: u.coll, id: r.id, data: r, deleted: !!u.del });
        var p = RecPatch.diff(base, r);
        if (!p && !u.del) return { data: [{ id: r.id, data: r }] };
        return sb.rpc('fms_patch_records', { p_org: org.id, p_coll: u.coll, p_rows: [{ id: r.id, deleted: !!u.del, patch: p || {} }] }).then(function (res) {
          if (res.error && (res.error.code === 'PGRST202' || res.error.code === '42883')) return sb.from('records').upsert({ org_id: org.id, coll: u.coll, id: r.id, data: r, deleted: !!u.del });
          if (res.error) return res;
          var d = ((res.data || [])[0] || {}).data;
          if (d) {
            if (r.signature === 'lazy:sig' && typeof d.signature === 'string' && d.signature.indexOf('data:') === 0) d.signature = 'lazy:sig';
            if (JSON.stringify(d) !== JSON.stringify(r)) { r = u.rec = d; if (!pending) { pending = true; clearTimeout(rtimer); rtimer = setTimeout(refresh, 1500); } }
          }
          return res;
        });
      }).then(function (res) {
        if (res.error && u.coll === 'bookings' && res.error.code === '23505') { r.isNew = true; return save(u); }
        if (res.error && (navigator.onLine === false || /failed to fetch|networkerror|load failed|timed? ?out|aborted|fetch failed/i.test(String(res.error.message || '')))) throw new Error('Failed to fetch');
        if (res.error) {
          var denied = res.error.code === '42501' || /row-level security|permission/i.test(res.error.message || '');
          u.login = false;
          toast('e:' + u.coll, denied ? 'Your role cannot change ' + noun(u.coll === 'customers' ? 'people' : u.coll) + '. It is kept on this screen only.' : 'Could not save (' + res.error.message + ').', 'bad');
          markDone(u); return;
        }
        SELF[u.coll + ':' + r.id] = JSON.stringify(r);
        if (u.del) delete RAW[u.coll][r.id]; else RAW[u.coll][r.id] = r;
        markDone(u);
      });
    }
    function markDone(u) {
      if (u.coll === 'bookings') { snap.b[u.web.code] = JSON.stringify(vBooking(u.web)); u.pays.forEach(function (p) { snap.p[p.id] = vPay(p); }); }
      else if (u.coll === 'customers') snap.c[u.web.id] = vPerson(u.web);
      else if (u.coll === 'quotes') snap.q[u.web.id] = vQuote(u.web);
      else if (u.coll === 'cars') snap.car[u.web.id] = vCar(u.web);
      else if (u.coll === 'expenses') { if (u.gone) delete snap.e[u.gone]; else snap.e[u.web.id] = vExp(u.web); }
      else if (u.coll === 'bankIns') snap.bi[u.web.id] = vBankIn(u.web);
      else if (u.coll === 'staff') { snap.tm[u.sid] = u.view; if (u.login) setLogin(u.sid, u.rec); }
      else if (u.fl) { if (u.del) delete snap.fl[u.coll][u.id]; else snap.fl[u.coll][u.web.id] = FL[u.coll].v(u.web); }
      else if (u.coll === 'deductions' || u.coll === 'refunds') { /* the deposit snapshot was taken when the change was read */ }
      else if (u.del) delete snap.t[u.id]; else snap.t[u.web.id] = vTask(u.web);
    }
    function renameBooking(x, from, to, n) {
      quiet = true;
      x.code = to; x.id = to; x.n = n;
      d.payments.forEach(function (p) { if (p.booking === from) p.booking = to; if (p.depositOf === from) p.depositOf = to; });
      (d.tasks || []).forEach(function (t) { if (t.booking === from) t.booking = to; });
      (d.inspections || []).forEach(function (i) { if (i.booking === from) i.booking = to; });
      (d.invoices || []).concat(d.receipts || []).forEach(function (i) { if (i.booking === from) i.booking = to; });
      delete snap.b[from];
      emit('data', { coll: 'refresh', op: 'rename' }); quiet = false;
      toast('ren:' + to, 'Booking ' + from + ' was saved as ' + to + '.', 'info');
    }
    /* photos picked on this computer (data: links) go to storage first and are kept as 'file:' references */
    function uploadData(obj, coll) {
      var jobs = [];
      (function walk(o) {
        if (!o || typeof o !== 'object') return;
        Object.keys(o).forEach(function (k) {
          var v = o[k];
          if (typeof v === 'string' && /^data:(image|application)\//.test(v) && v.length > 200) {
            jobs.push(fetch(v).then(function (x) { return x.blob(); }).then(function (b) {
              return b.arrayBuffer().then(function (buf) { return crypto.subtle.digest('SHA-256', buf); }).then(function (h) {
                var hex = Array.prototype.map.call(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
                var ext = (b.type.split('/')[1] || 'bin').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '').slice(0, 5), path = 'app/' + coll + '/' + hex.slice(0, 40) + '.' + ext;
                return (window.FmsUpload ? FmsUpload.put(sb, cfg, org.id + '/' + path, b) : sb.storage.from('company-files').upload(org.id + '/' + path, b, { contentType: b.type, upsert: true })).then(function (res) {
                  if (res.error && !/exists/i.test(res.error.message)) throw res.error;
                  urlCache[path] = v; o[k] = 'file:' + path;
                });
              });
            }));
          } else if (v && typeof v === 'object') walk(v);
        });
      })(obj);
      return Promise.all(jobs);
    }

    /* other people's changes (phones, the other system's sync): keep the records and redraw when nothing is half-typed */
    var SELF = {}, pending = false, rtimer = null;
    function keyOf(x) { return x && typeof x === 'object' ? (x.id != null ? 'i:' + x.id : x.code != null ? 'c:' + x.code : x.booking != null ? 'b:' + x.booking : null) : null; }
    function keepSame(was, now, swap) {
      if (!Array.isArray(was) || !Array.isArray(now)) return now;
      var by = {}; was.forEach(function (x) { var k = keyOf(x); if (k) by[k] = x; });
      var out = now.map(function (x) {
        var k = keyOf(x), o = k && by[k]; if (!o || o === x) return x;
        if (swap) swap.set(x, o);
        Object.keys(o).forEach(function (f) { if (!(f in x)) delete o[f]; });
        Object.keys(x).forEach(function (f) { o[f] = x[f]; });
        return o;
      });
      was.length = 0; out.forEach(function (x) { was.push(x); });
      return was;
    }
    /* records point at each other (a booking's car and customer, a payment's booking). After keepSame they still point at
       the fresh copies, which no list holds any more, so a page that matches by object (the calendar's booking.car === car)
       found nothing: the calendar went blank after anyone else's change. Point them back at the objects the lists keep. */
    function relink(d, swap) {
      if (!swap.size) return;
      var fix = function (v) { return v && typeof v === 'object' && swap.has(v) ? swap.get(v) : v; };
      Object.keys(d).forEach(function (k) {
        if (k === 'company' || !Array.isArray(d[k])) return;
        d[k].forEach(function (x) {
          if (!x || typeof x !== 'object') return;
          Object.keys(x).forEach(function (f) {
            var v = x[f];
            if (!v || typeof v !== 'object') return;
            if (swap.has(v)) x[f] = swap.get(v);
            else if (Array.isArray(v)) for (var n = 0; n < v.length; n++) v[n] = fix(v[n]);
          });
        });
      });
    }
    function refresh() {
      if (busy || timer || (window.UI && UI.isDirty && UI.isDirty())) { rtimer = setTimeout(refresh, 4000); return; }
      pending = false;
      var all = {}; Object.keys(colls).forEach(function (c) { all[c] = colls[c]; });
      /* every kind this screen saves is kept up to date in RAW; the rest in OTHER */
      Object.keys(RAW).forEach(function (c) { all[c] = Object.keys(RAW[c]).map(function (id) { return RAW[c][id]; }); });
      Object.keys(OTHER).forEach(function (c) { all[c] = Object.keys(OTHER[c]).map(function (id) { return OTHER[c][id]; }); });
      FILES = [];
      var nd = convert(B, all, blobs);
      signAll(function () {
        if (busy || timer) { rtimer = setTimeout(refresh, 2000); pending = true; return; }
        quiet = true;
        /* keep the same objects: an open page or drawer holds on to them, and its next change must still be seen */
        var swap = new Map();
        Object.keys(nd).forEach(function (k) { if (k !== 'company') d[k] = keepSame(d[k], nd[k], swap); });
        relink(d, swap);
        takeSnap();
        emit('data', { coll: 'refresh', op: 'remote' });
        quiet = false;
      });
    }
    var OTHER = {};
    sb.channel('web-' + org.id).on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: 'org_id=eq.' + org.id }, function (m) {
      var row = m.new; if (!row || !row.coll) return;
      var j = JSON.stringify(row.data);
      if (SELF[row.coll + ':' + row.id] === j) return;
      if (RAW[row.coll]) { if (row.deleted) delete RAW[row.coll][row.id]; else RAW[row.coll][row.id] = row.data; }
      else {
        if (!OTHER[row.coll]) { OTHER[row.coll] = {}; (colls[row.coll] || []).forEach(function (r) { OTHER[row.coll][r.id] = r; }); }
        if (row.deleted) delete OTHER[row.coll][row.id]; else OTHER[row.coll][row.id] = row.data;
      }
      if (!pending) { pending = true; clearTimeout(rtimer); rtimer = setTimeout(refresh, 1500); }
    }).subscribe();
    /* the company's time zone changed: times are written with the new zone's offset, but nothing moved, so the bookings,
       payments and the rest are not saved again; only the settings change is (the snapshot keeps the old settings) */
    var retz = function () { var keep = snap.set; takeSnap(); snap.set = keep; };
    window.FMS_SAVE = { flush: flush, snap: function () { return snap; }, raw: RAW, refresh: refresh, retz: retz };
    /* booking history (app/m/js/bkhist.js): the booking's record id and log, and names for the ids its changes hold */
    window.FMS_BKREF = function (code) {
      var id = idOfCode(code), b = id ? RAW.bookings[id] : null; if (!b) return null;
      var st = blobs.settings && blobs.settings.v !== undefined ? blobs.settings.v || {} : blobs.settings || {};
      var pl = function (id2) { return ((st.locations || []).concat(st.places || []).filter(function (z) { return z.id === id2; })[0] || {}).name || 'another place'; };
      return { id: id, log: b.log || [], car: function (c) { return (RAW.cars[c] || {}).plate || 'another car'; }, cust: function (c) { return (RAW.customers[c] || {}).name || 'another customer'; },
        staff: function (s2) { return (RAW.staff[s2] || {}).name || s2 || 'Someone'; }, place: pl };
    };
  }

  function start(org, colls, blobs, ws, ctx) {
    ORG = org.id;
    if (window.BkHist) BkHist.useSupabase(sb, function () { return ORG; });
    /* the company's time zone first: every date and time below follows it, wherever this computer is (tz.js) */
    if (window.fmsTz) fmsTz.set((blobs.settings || {}).timeZone || null);
    TODAY = new Date(); T0 = Date.now();
    var B = makeBrand(org, colls, blobs, ws);
    var d = convert(B, colls, blobs);
    B.data = d; B.custom = true;
    /* the company's car order on the calendar (blob 'carOrder'): everyone sees it, the owner or a manager changes it */
    window.FMS_CAR_ORDER = { ids: (function (x) { x = x && !Array.isArray(x) ? x.v : x; return Array.isArray(x) ? x : []; })(blobs.carOrder), canEdit: ['owner', 'manager'].indexOf(B.memberRole) >= 0,
      save: function (ids) {
        if (['owner', 'manager'].indexOf(B.memberRole) < 0) return Promise.reject(new Error('only the owner or a manager can change it'));
        return sb.from('blobs').upsert({ org_id: org.id, key: 'carOrder', data: { v: ids } }).then(function (r) { if (r.error) throw r.error; blobs.carOrder = { v: ids }; window.FMS_CAR_ORDER.ids = ids; return true; });
      } };
    /* Settings > Brand colours: the owner's logo and colours are kept on the company (orgs.identity), so the phone app, the
       computer app, invoices, receipts and the website all use them. The logo goes to the company's private files. */
    var brandBusy = Promise.resolve();
    window.fmsSaveBrand = function (o) {
      if (B.memberRole !== 'owner') { UI.toast('Only the owner can change the logo and colours for everyone. This change shows on this screen only.', { tone: 'warn', ms: 6000 }); return Promise.resolve(false); }
      var ok = function (c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c.toUpperCase() : null; };
      brandBusy = brandBusy.then(function () {
        var up = o.logo && /^data:image\//.test(o.logo) ? fetch(o.logo).then(function (x) { return x.blob(); }).then(function (b) {
          return b.arrayBuffer().then(function (buf) { return crypto.subtle.digest('SHA-256', buf); }).then(function (h) {
            var hex = Array.prototype.map.call(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('').slice(0, 24);
            var ext = (b.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg').replace(/[^a-z0-9]/gi, '').slice(0, 4), path = 'brand/logo-' + hex + '.' + ext;
            return sb.storage.from('company-files').upload(org.id + '/' + path, b, { contentType: b.type, upsert: true }).then(function (r) {
              if (r.error && !/exists/i.test(r.error.message)) throw r.error;
              urlCache[path] = o.logo; return 'file:' + path;
            });
          });
        }) : Promise.resolve(null);
        return up.then(function (logoRef) {
          return sb.from('orgs').select('identity').eq('id', org.id).single().then(function (r) {
            if (r.error) throw r.error;
            var idt = Object.assign({}, (r.data && r.data.identity) || org.identity || {});
            if (ok(o.primary)) idt.primary = ok(o.primary); if (ok(o.dark)) idt.dark = ok(o.dark); if (ok(o.accent)) idt.accent = ok(o.accent);
            if (o.label) idt.colours = o.label;
            if (logoRef) idt.logo = logoRef;
            return sb.from('orgs').update({ identity: idt }).eq('id', org.id).then(function (u) {
              if (u.error) throw u.error;
              org.identity = idt; if (logoRef) { B.brandRef = logoRef; B.logoRef = logoRef; }
              return true;
            });
          });
        });
      }).catch(function (e) { console.error('brand', e); UI.toast('Could not save the logo and colours (' + (e.message || e) + '). Try again.', { tone: 'bad', ms: 6000 }); return false; });
      return brandBusy;
    };
    /* the left menu in this person's own order (dragged in the menu, 17 Dec 2026): kept in their own preferences
       (prefs:<staff id>, only they can read or change it), next to what the phone app keeps there */
    var myPrefs = blobs['prefs:' + ws.staffId], menuBusy = Promise.resolve();
    B.myMenu = myPrefs && myPrefs.v && Array.isArray(myPrefs.v.webMenu) ? myPrefs.v.webMenu : null;
    window.fmsSaveMenu = function (groups) {
      if (!ws.staffId) return;
      var key = 'prefs:' + ws.staffId;
      menuBusy = menuBusy.then(function () {
        return sb.from('blobs').select('data').eq('org_id', org.id).eq('key', key).maybeSingle().then(function (r) {
          if (r.error) throw r.error;
          var v = Object.assign({}, (r.data && r.data.data && r.data.data.v) || {});
          if (groups) v.webMenu = groups; else delete v.webMenu;
          return sb.from('blobs').upsert({ org_id: org.id, key: key, data: { v: v } }).then(function (u) { if (u.error) throw u.error; });
        });
      }).catch(function (e) { console.error('menu', e); UI.toast('Could not save your menu order (' + (e.message || e) + '). It stays on this computer.', { tone: 'warn', ms: 6000 }); });
    };
    var logo = d.company.logo; d.company.logo = null;
    /* open the app straight away; photo and document links are fetched in the background and the screen redraws once they arrive */
    run(B, d, org, ws, ctx, colls, blobs);
    /* the logo: a small copy, then the whole app redraws once with it */
    var lp = logo && logo.path, lu = null;
    if (lp) sb.storage.from('company-files').createSignedUrl(ORG + '/' + lp, 86400, { transform: { width: 256, quality: 80, resize: 'contain' } })
      .then(function (r) { lu = r && r.data && r.data.signedUrl; if (!lu) return window.fmsFileUrl(logo).then(function (u) { lu = u; }); })
      .catch(function () { return window.fmsFileUrl(logo).then(function (u) { lu = u; }); })
      .then(function () {
        if (!lu) return;
        B.logoImg = lu; B.mark = '<img src="' + lu + '" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:inherit;background:#fff">';
        (function draw() { if (window.UI && UI.isDirty && UI.isDirty()) return setTimeout(draw, 3000); try { render(); } catch (e) { console.warn('redraw with logo', e); } })();
      });
  }
  function run(B, d, org, ws, ctx, colls, blobs) {
    BRANDS.length = 0; BRANDS.push(B);
    OTHER_COMPANIES.length = 0; if (typeof REQUESTS !== 'undefined') REQUESTS.length = 0;
    DATA_INIT.forEach(function (f) { f.done = [B.id]; });
    S.b = 0;
    /* you are the person who signed in, never anyone else (no falling back to the first login on the list) */
    var meId = ws.staffId;
    if (!meId || !d.users.some(function (u) { return u.id === meId; })) {
      meId = meId || 'me';
      d.users.push({ id: meId, name: (ctx && ctx.email) || 'You', username: '', email: (ctx && ctx.email) || '', role: ROLE[ws.role] || 'role-none', extra: [], removed: [], active: true, superAdmin: ws.role === 'owner', agent: null, lastSignIn: null, created: null, phone: '' });
    }
    S.user = S.user || {}; S.user[B.id] = meId; window.FMS_REAL_ME = meId; window.FMS_REAL_USER = d.users.filter(function (u) { return u.id === meId; })[0];
    window.FMS_REAL_INFO = { org: org, ctx: ctx, workspace: ws };
    host.innerHTML = '';
    document.documentElement.style.setProperty('--sx-h', '0px');
    document.title = B.name + ' · Orbique FMS';
    fmsMain();
    setupSaving(B, d, org, ws, colls, blobs);
    if (B.mirror && !(B.mirror.writable || []).length) setTimeout(function () { if (UI && UI.toast) UI.toast('View only for now: ' + B.name + ' is still run from ' + (B.mirror.from || 'its own system') + '. Data here updates every few minutes.', { tone: 'info', ms: 8000 }); }, 800);
  }

  if (window.FMS_TEST_LOAD) window.FMS_TEST_LOAD(start); else boot();
})();

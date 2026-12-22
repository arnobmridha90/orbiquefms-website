/* ---------------- CLOUD: the real app (Supabase) ----------------
   Loaded only by the real app's page (app/s/index.html), never by the demo. It signs the person in, loads their
   company's data into S from the database, and writes every change back: the screens and modules stay exactly as
   in the demo (CONTRACT.md), only where S comes from and goes to changes.
   - window.FMS_CONFIG = { url, key } (the public Supabase address and publishable key; row level security decides
     what each person may read and write).
   - Records: one row per record of a collection (public.records). Settings, the assistant switch and a person's
     preferences: public.blobs. Booking numbers come from the database so two phones never hand out the same one.
   - Files: 'file:<path>' in a record is a file in the private bucket company-files under <company id>/<path>; photos
     taken in the app (data: URLs) are uploaded on save and replaced by their 'file:' reference.
   - Other phones' changes arrive through Realtime and show on the next quiet moment (never under an open sheet). */
var FMS_CLOUD = (function () {
  var cfg = window.FMS_CONFIG || {};
  /* read before the client starts: it takes the sign-in tokens out of the address once it has read them */
  var RECOVERY = /type=recovery/.test(location.hash);
  var sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'fms.auth' } });
  var COLLS = ['staff', 'quotes', 'cars', 'customers', 'bookings', 'notes', 'downtime', 'jobs', 'vendors', 'papers', 'odometer', 'summons', 'tasks', 'autoRules',
    'deductions', 'refunds', 'bankIns', 'expenses', 'instalments', 'tracker', 'alarms', 'wa', 'staffChat', 'invoices', 'receipts', 'audit', 'schedules', 'answers', 'googleReviews', 'todos'];
  var READ_ONLY = { googleReviews: 1 };                   /* written only by a server function (google-reviews); the app never saves them */
  var APPEND_ONLY = { audit: 1, staffChat: 1 };          /* the app trims these lists in memory; trimming never deletes rows */
  var LOCAL_ONLY = ['notifs', 'recentCars', 'recentBookings', 'dueSeen'];
  var ws = null, user = null, snap = {}, blobSnap = {}, timer = null, flushing = false, again = false, dirtyRemote = false, failedOnce = {}, netDown = false, retryMs = 0, retryT = null;
  var host = function () { return document.getElementById('app'); };

  /* ---------- small screens of our own (before the app starts) ---------- */
  function shell(inner) {
    host().innerHTML = '<main class="no-nav si-main"><div class="si-brand"><div class="si-logo cl-logo">' + (FACE ? markFor(FACE) : orbiqueMark()) + '</div>' +
      (FACE ? '<h1>' + e(FACE.name) + '</h1><p class="muted">Orbique FMS</p>' : '<h1>Orbique FMS</h1>') + '</div>' + inner + '</main>';
  }
  /* ---------- which company: <slug>.orbiquefms.com/s/ opens only that company; app.orbiquefms.com/s/ any of yours ---------- */
  var RESERVED = ['app', 'www', 'staff-preview'], FACE = null;
  function hostSlug() {
    var m = /^([a-z0-9][a-z0-9-]{1,40})\.orbiquefms\.com$/i.exec(location.hostname);
    return m && RESERVED.indexOf(m[1].toLowerCase()) < 0 ? m[1].toLowerCase() : null;
  }
  function orbiqueMark() {
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#244060"/><circle cx="32" cy="32" r="15" fill="none" stroke="#C8A444" stroke-width="5"/><circle cx="32" cy="32" r="5" fill="#C8A444"/></svg>';
  }
  function e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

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
  function signInScreen(start, msg, isErr) {
    shell('<form class="card si-form" id="clForm" novalidate>' +
      (msg ? '<div class="banner ' + (isErr ? 'red' : 'blue') + '" role="alert"><div>' + e(msg) + '</div></div>' : '') +
      '<label class="field"><span>Username or email</span><input class="inp" id="clEmail" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Your username or email"></label>' +
      '<label class="field"><span>Password</span><input class="inp" id="clPass" type="password" autocomplete="current-password" placeholder="Your password"></label>' +
      '<button class="btn big" type="submit" id="clGo">Sign in</button>' +
      '<button class="btn link" type="button" id="clForgot">Forgot password, or first time here?</button></form>' +
      '<p class="demo-note">Your company’s data is private to your company’s staff.</p>');
    var em = document.getElementById('clEmail'), pw = document.getElementById('clPass');
    try { em.value = localStorage.getItem('fms.lastEmail') || ''; } catch (x) {}
    (em.value ? pw : em).focus();
    document.getElementById('clForm').onsubmit = function (ev) {
      ev.preventDefault();
      var btn = document.getElementById('clGo'); btn.disabled = true; btn.textContent = 'Signing in…';
      staffSignIn(em.value, pw.value).then(function (r) {
        if (r.error) { signInScreen(start, r.error, true); return; }
        try { localStorage.setItem('fms.lastEmail', em.value.trim()); } catch (x) {}
        afterSignIn(start);
      });
    };
    document.getElementById('clForgot').onclick = function () {
      var addr = em.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(addr)) { signInScreen(start, 'Type your email first, then tap this again. No email? Ask the owner to set a new password for you in Team.', true); return; }
      sb.auth.resetPasswordForEmail(addr, { redirectTo: location.origin + location.pathname }).then(function (r) {
        signInScreen(start, r.error ? r.error.message : 'We sent a link to ' + addr + '. Open it on this phone to set your password.', !!r.error);
      });
    };
  }
  function setPasswordScreen(start) {
    shell('<form class="card si-form" id="clPw"><div class="banner blue"><div>Choose a password for your account.</div></div>' +
      '<label class="field"><span>New password</span><input class="inp" id="clNew" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters"></label>' +
      '<button class="btn big" type="submit">Save password</button></form>');
    document.getElementById('clPw').onsubmit = function (ev) {
      ev.preventDefault();
      var v = document.getElementById('clNew').value;
      if (v.length < 8) { alertIn('clPw', 'Use at least 8 characters.'); return; }
      var btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
      sb.auth.updateUser({ password: v }).then(function (r) {
        if (r.error) { btn.disabled = false; btn.textContent = 'Save password'; alertIn('clPw', r.error.message); }
        else { history.replaceState(null, '', location.pathname); afterSignIn(start); }
      }, function (x) { btn.disabled = false; btn.textContent = 'Save password'; alertIn('clPw', 'Could not save. Check your internet and try again.'); });
    };
  }
  function alertIn(id, text) { var f = document.getElementById(id), b = f.querySelector('.banner'); if (b) b.outerHTML = ''; f.insertAdjacentHTML('afterbegin', '<div class="banner red" role="alert"><div>' + e(text) + '</div></div>'); }
  function loadingScreen(text) { shell('<div class="card cl-loading"><div class="cl-spin"></div><div>' + e(text) + '</div></div>'); }

  /* ---------- sign in, pick the company, load its data ---------- */
  function boot(start) {
    loadingScreen('Opening…');
    var slug = hostSlug();
    if (!slug) return boot2(start);
    sb.rpc('company_face', { p_slug: slug }).then(function (r) {
      if (!r.error && !r.data) return shell('<div class="card" style="padding:16px"><p style="margin-top:0"><b>' + e(location.hostname) + '</b> is not a company on Orbique FMS. Check the address, or ask your company for its link.</p><a class="btn" href="https://app.orbiquefms.com/s/">Open the Orbique FMS app</a></div>');
      if (r.data) { FACE = r.data; document.title = FACE.name; }
      boot2(start);
    }, function () { boot2(start); });
  }
  function boot2(start) {
    sb.auth.onAuthStateChange(function (ev) { if (ev === 'PASSWORD_RECOVERY') setPasswordScreen(start); });
    if (RECOVERY) { sb.auth.getSession().then(function (s) { if (s.data.session) setPasswordScreen(start); else signInScreen(start, 'That link has expired or was already used. Tap "Forgot password" for a new one.', true); }); return; }
    sb.auth.getSession().then(function (s) { if (s.data.session) afterSignIn(start); else signInScreen(start); });
  }
  function afterSignIn(start) {
    loadingScreen('Loading your company…');
    sb.rpc('my_context').then(function (r) {
      if (r.error) { signInScreen(start, 'Could not open your account: ' + r.error.message, true); return; }
      user = r.data;
      var list = (user.workspaces || []).filter(function (w) { return w.memberStatus === 'active'; });
      if (!list.length) { shell('<div class="card"><p>Your account (' + e(user.email) + ') is not part of a company yet. Ask your company’s owner to add you.</p><button class="btn" id="clOut">Sign out</button></div>'); document.getElementById('clOut').onclick = cloudSignOut; return; }
      var here = hostSlug();
      if (here) {
        var mine = list.filter(function (w) { return w.slug === here; })[0];
        if (mine) return open(mine, start);
        shell('<div class="card" style="padding:16px"><p style="margin:0">Your account (' + e(user.email) + ') is not part of ' + e(FACE ? FACE.name : here) + '.' + (list.length ? ' Open your own company instead:' : ' Ask its owner to add you.') + '</p></div>' +
          (list.length ? '<div class="list">' + list.map(function (w) { return '<a class="row" href="https://' + e(w.slug) + '.orbiquefms.com/s/"><div class="grow"><div class="t1">' + e(w.name) + '</div><div class="t2">' + e(w.slug) + '.orbiquefms.com</div></div></a>'; }).join('') + '</div>' : '') +
          '<button class="btn link" id="clOut">Sign in with another account</button>');
        document.getElementById('clOut').onclick = cloudSignOut; return;
      }
      var want = (location.search.match(/[?&]co=([\w-]+)/) || [])[1]; try { want = want || localStorage.getItem('fms.ws'); } catch (x) {}
      var pick = list.filter(function (w) { return w.slug === want; })[0] || (list.length === 1 ? list[0] : null);
      if (pick) return open(pick, start);
      shell('<div class="list">' + list.map(function (w) { return '<button class="row" data-s="' + e(w.slug) + '"><div class="grow"><div class="t1">' + e(w.name) + '</div><div class="t2">' + e(roleName(w.role)) + '</div></div></button>'; }).join('') + '</div>');
      Array.prototype.forEach.call(host().querySelectorAll('[data-s]'), function (b) { b.onclick = function () { open(list.filter(function (w) { return w.slug === b.dataset.s; })[0], start); }; });
    });
  }
  /* every row, in pages of 1,000 asked for several at a time (in a fixed order, so no page skips or repeats a row).
     Records come from records_light: each booking's drawn signature is left out (supabase/migrations/0006); this app never shows it. */
  function fetchAll(table, org) {
    var out = [], size = 1000, n = table === 'blobs' ? 1 : 6, from = table === 'records' ? 'records_light' : table;
    function q(a) {
      var x = sb.from(from).select(table === 'records' ? 'coll,id,data,deleted' : 'key,data').eq('org_id', org);
      return (table === 'records' ? x.order('coll').order('id') : x.order('key')).range(a, a + size - 1);
    }
    function batch(a) {
      var jobs = []; for (var k = 0; k < n; k++) jobs.push(q(a + k * size));
      return Promise.all(jobs).then(function (rs) {
        var full = true;
        rs.forEach(function (r) { if (r.error) throw r.error; if (full) out = out.concat(r.data); if (r.data.length < size) full = false; });
        return full ? batch(a + n * size) : out;
      });
    }
    return batch(0).catch(function (e) {
      if (from === table) throw e;
      from = table; out = []; return batch(0);   /* the lighter view is not there yet: read the table itself */
    });
  }
  function open(w, start) {
    ws = w; try { localStorage.setItem('fms.ws', w.slug); } catch (x) {}
    if (window.BkHist) BkHist.useSupabase(sb, function () { return ws.id; });
    loadingScreen('Loading ' + w.name + '…');
    Promise.all([fetchAll('records', w.id), fetchAll('blobs', w.id), sb.from('orgs').select('next_no,identity,name').eq('id', w.id).single()]).then(function (res) {
      var d = { v: DATA_VERSION, co: w.slug, settings: {}, me: w.staffId, signedIn: w.staffId, prefsBy: {}, notifs: [], recentCars: [], recentBookings: [] };
      COLLS.forEach(function (c) { d[c] = []; snap[c] = {}; });
      res[0].forEach(function (row) { if (row.deleted || !d[row.coll]) return; d[row.coll].push(row.data); snap[row.coll][row.id] = JSON.stringify(row.data); });
      res[1].forEach(function (b) { blobSnap[b.key] = JSON.stringify(b.data.v); if (b.key === 'settings') d.settings = b.data.v || {}; else if (b.key === 'assistant') d.assistant = b.data.v; else if (b.key.indexOf('prefs:') === 0) d.prefsBy[b.key.slice(6)] = b.data.v; });
      /* the company's car order (calendar rows): readable by everyone, changed by the owner or a manager */
      var co0 = res[1].filter(function (b) { return b.key === 'carOrder'; })[0];
      window.FMS_CAR_ORDER = { ids: co0 && Array.isArray(co0.data.v) ? co0.data.v : [], canEdit: w.role === 'owner' || w.role === 'manager', save: saveCarOrderCloud };
      /* the company's time zone: every date and time follows it, wherever this phone is (tz.js) */
      if (window.fmsTz) fmsTz.set(d.settings.timeZone || null);
      restorePending(w.slug, d);
      sortLists(d);
      var org = res[2].data || {}, idt = Object.assign({}, org.identity || w.identity || {});
      d.nextNo = org.next_no || 1;
      try { var keep = JSON.parse(localStorage.getItem('fms.local.' + w.slug) || '{}'); LOCAL_ONLY.forEach(function (k) { if (keep[k]) d[k] = keep[k]; }); } catch (x) {}
      COMPANIES = {}; COMPANIES[w.slug] = Object.assign({ id: w.slug, no: d.nextNo }, idt, { name: idt.name || org.name || w.name, short: idt.short || w.name, code: idt.code || 'FMS' });
      MARKS = {}; MARKS[w.slug] = markFor(idt);
      CO = w.slug; window.__CO = w.slug;
      if (!byId(d.staff, w.staffId)) d.staff.push({ id: w.staffId, name: user.email, username: user.email, role: w.role, hasLogin: true, loginActive: true, active: false });
      var meRow = byId(d.staff, w.staffId); meRow.loginActive = true; meRow.hasLogin = true; meRow.role = w.role; if (w.role !== 'owner' && w.codes) meRow.codes = meRow.codes || null;
      d.dueSeen = d.dueSeen || {};
      MIRROR = idt.mirror || null; window.FMS_MIRROR = MIRROR;
      READY = d;
      load = cloudLoad; save = cloudSave; signOut = cloudSignOut; imgSrc = cloudImg; imgThumb = cloudThumb; switchCo = function () {};
      /* you are the person who signed in: the demo's "tap a person to sign in as them" never works here */
      var _signIn = signIn;
      signIn = function (id, o) { if (id !== w.staffId) return; _signIn(id, o); };
      VIEWS.signin = function () {
        if (S.me !== w.staffId) { S.me = w.staffId; S.signedIn = w.staffId; save(); }
        setTimeout(function () { replaceHash('#' + ((S.prefs || {}).startTab || 'home')); }, 0); return { html: '', noNav: true };
      };
      document.title = (d.settings.appName || (idt.short || w.name) + ' Staff');
      start();
      if (!logoMark()) signQueued();
      subscribe(w.id);
      savePush();
      if (pendingCount()) setTimeout(flush, 1500);
      window.addEventListener('online', function () { retryMs = 0; flush(); });
      if (window.FmsUpload) FmsUpload.onRetry(function () { retryMs = 0; flush(); });
      if (window.FMSNative && FMSNative.onSignedIn) FMSNative.onSignedIn(); /* the phone app (app/s/native/bridge.js) */
      if (MIRROR && !(MIRROR.writable || []).length) setTimeout(function () { say(mirrorText()); }, 800);
      syncProblems((res[1].filter(function (b) { return b.key === 'syncProblems'; })[0] || { data: {} }).data.v);
      /* colleagues' changes are drawn when this person is not in the middle of something: never while typing, within 3 s
         of a tap, or on the New booking pages (19 Dec 2026: the form redrew under the finger and taps were lost) */
      var lastTouch = 0; ['pointerdown', 'keydown', 'input', 'scroll'].forEach(function (ev) { window.addEventListener(ev, function () { lastTouch = Date.now(); }, { passive: true, capture: true }); });
      var busyNow = function () { var a = document.activeElement; return Date.now() - lastTouch < 3000 || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || /^#new\b/.test(location.hash); };
      setInterval(function () { if (dirtyRemote && !SHEETS.length && !busyNow()) { dirtyRemote = false; render(false, true); } }, 1500);
    }).catch(function (err) { signInScreen(start, 'Could not load your company: ' + (err.message || err), true); });
  }
  var READY = null;
  function sortLists(d) {
    var by = function (k, desc) { return function (a, b) { var x = a[k] || '', y = b[k] || ''; return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); }; };
    d.bookings.sort(by('start', true)); d.audit.sort(by('at', true)); d.expenses.sort(by('at', true)); d.staffChat.sort(by('at'));
    d.cars.sort(function (a, b) { return (a.sort || 0) - (b.sort || 0) || String(a.plate).localeCompare(b.plate); });
  }
  /* the company's mark: its initials in its colours, replaced by its logo once the logo's private link is ready */
  function logoMark() {
    var idt = COMPANIES[CO] || {}, p = idt.logo && /^file:/.test(idt.logo) ? idt.logo.slice(5) : null;
    if (p && urls[p]) { MARKS[CO] = '<img alt="" src="' + urls[p].u + '" style="width:100%;height:100%;object-fit:contain;border-radius:inherit;background:#fff">'; return true; }
    if (p) queue[p] = 1;
    return false;
  }
  function markFor(idt) {
    var ini = String(idt.short || idt.name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase();
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="' + (idt.dark || '#244060') + '"/><text x="32" y="41" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="24" fill="' + (idt.accent || '#C8A444') + '">' + e(ini) + '</text></svg>';
  }
  function cloudLoad() { var d = READY; S = d; usePrefs(d); return d; }

  /* ---------- writing changes back ---------- */
  /* A company copied from another system (identity.mirror, e.g. Ventura's own app) is refreshed from that system every few
     minutes. With two-way sync (mirror.writable, a list of collections) changes to those collections are saved here and
     written into the other system by the sync; everything else stays view-only. Without it the whole company is view-only.
     The database enforces the same (can_write_coll); this explains it and puts the screen back as it was. */
  var MIRROR = null, mirrorWarned = 0;
  function mirrorText() {
    return 'View only: this data is copied from ' + (MIRROR.from || 'the company\u2019s own app') + ' every ' + (MIRROR.every || 'few minutes') + '. Make changes there.';
  }
  function canEdit(c) { return !MIRROR || (MIRROR.writable || []).indexOf(c) >= 0; }
  function collChanged(c) {
    if (READ_ONLY[c]) return false;
    var ids = {}; (S[c] || []).forEach(function (r) { ids[r.id] = 1; });
    return (S[c] || []).some(function (r) { return snap[c][r.id] !== JSON.stringify(r); }) || Object.keys(snap[c]).some(function (id) { return !ids[id]; });
  }
  function undoLocal(only) {
    COLLS.forEach(function (c) { if (!only || only.indexOf(c) >= 0) S[c] = Object.keys(snap[c]).map(function (id) { return JSON.parse(snap[c][id]); }); });
    if (blobSnap.settings) S.settings = JSON.parse(blobSnap.settings);
    sortLists(S);
  }
  function cloudSave() {
    if (MIRROR) {
      try { var keep0 = {}; LOCAL_ONLY.forEach(function (k) { keep0[k] = S[k]; }); localStorage.setItem('fms.local.' + CO, JSON.stringify(keep0)); } catch (x) {}
      clearTimeout(timer); timer = setTimeout(function () {
        var moved = COLLS.filter(collChanged), settingsMoved = !!(blobSnap.settings && JSON.stringify(S.settings) !== blobSnap.settings) && !canEdit('settings');
        var bad = moved.filter(function (c) { return !canEdit(c); }), good = moved.filter(canEdit);
        if (bad.length || settingsMoved) {
          undoLocal(bad);
          /* side effects of an allowed change (a receipt, a log line) come back from the other system: only a change that
             was all view-only gets the message */
          if (!good.length && Date.now() - mirrorWarned > 4000) { mirrorWarned = Date.now(); say(mirrorText() + ' Your change was not kept.'); }
          if (typeof render === 'function') render(false, true);
        }
        if (good.length || (blobSnap.settings && JSON.stringify(S.settings) !== blobSnap.settings && canEdit('settings'))) flush();
      }, 350);
      return;
    }
    try { var keep = {}; LOCAL_ONLY.forEach(function (k) { keep[k] = S[k]; }); localStorage.setItem('fms.local.' + CO, JSON.stringify(keep)); } catch (x) {}
    clearTimeout(timer); timer = setTimeout(flush, 350);
  }
  function flush() {
    if (!ws || !S) return;
    if (flushing) { again = true; return; }
    flushing = true;
    var ups = [], prefsKey = 'prefs:' + S.me;
    COLLS.forEach(function (c) {
      if (READ_ONLY[c]) return;
      var list = S[c] || [], seen = {};
      list.forEach(function (r) {
        if (!r || !r.id) return; seen[r.id] = 1;
        var j = JSON.stringify(r);
        if (snap[c][r.id] !== j) ups.push({ coll: c, rec: r, json: j, base: snap[c][r.id] });
      });
      if (!APPEND_ONLY[c]) Object.keys(snap[c]).forEach(function (id) { if (!seen[id]) ups.push({ coll: c, rec: JSON.parse(snap[c][id]), json: null, del: true, base: snap[c][id] }); });
    });
    var blobs = [];
    if (JSON.stringify(S.settings) !== blobSnap.settings && (ws.role === 'owner' || ws.role === 'manager')) blobs.push({ key: 'settings', v: S.settings });
    if (S.assistant && JSON.stringify(S.assistant) !== blobSnap.assistant && (ws.role === 'owner' || ws.role === 'manager')) blobs.push({ key: 'assistant', v: S.assistant });
    if (S.prefs && JSON.stringify(S.prefs) !== blobSnap[prefsKey]) blobs.push({ key: prefsKey, v: S.prefs });
    if (!ups.length && !blobs.length) { flushing = false; afterFlush(); return; }
    netDown = false; keepPending(ups);
    Promise.all(ups.map(function (u) { return u.del ? Promise.resolve() : uploadPhotos(u.rec, u.coll).then(function () { u.json = JSON.stringify(u.rec); }); }))
      .then(function () {
        var byColl = {};
        ups.forEach(function (u) { (byColl[u.coll] = byColl[u.coll] || []).push(u); });
        var jobs = Object.keys(byColl).map(function (c) { return writeRows(c, byColl[c]); });
        blobs.forEach(function (b) {
          jobs.push(sb.from('blobs').upsert({ org_id: ws.id, key: b.key, data: { v: b.v } }).then(function (r) { if (r.error && isNet(r.error)) netDown = true; else if (r.error) problem('settings', r.error); else blobSnap[b.key] = JSON.stringify(b.v); }));
        });
        return Promise.all(jobs);
      })
      .catch(function (err) { if (isNet(err)) netDown = true; else problem('save', err); })
      .then(function () { flushing = false; afterFlush(); if (again) { again = false; flush(); } });
  }
  /* Records already on the server get only what this phone changed (app/m/js/recpatch.js + fms_patch_records,
     migration 0014), applied to the record as it is now: a phone that missed live updates can never put back old values
     (VEN-00745, 19 Dec 2026). New records are saved whole. */
  function writeRows(coll, list) {
    var olds = window.RecPatch ? list.filter(function (u) { return u.base; }) : [], news = list.filter(function (u) { return olds.indexOf(u) < 0; });
    return Promise.all([olds.length ? patchRows(coll, olds) : null, news.length ? upsertRows(coll, news) : null]);
  }
  function patchRows(coll, list) {
    var send = [];
    list.forEach(function (u) {
      var p = RecPatch.diff(JSON.parse(u.base), u.rec);
      if (!p && !u.del) { snap[coll][u.rec.id] = u.json; return; }
      send.push({ u: u, row: { id: u.rec.id, deleted: !!u.del, patch: p || {} } });
    });
    if (!send.length) return Promise.resolve();
    return sb.rpc('fms_patch_records', { p_org: ws.id, p_coll: coll, p_rows: send.map(function (x) { return x.row; }) }).then(function (r) {
      if (r.error && (r.error.code === 'PGRST202' || r.error.code === '42883')) return upsertRows(coll, send.map(function (x) { return x.u; }));   /* the database is not updated yet */
      if (r.error && isNet(r.error)) { netDown = true; return; }   /* no signal: keep it waiting on this phone, try again by itself */
      if (r.error) { send.forEach(function (x) { var u = x.u; if (u.del) delete snap[coll][u.rec.id]; else snap[coll][u.rec.id] = u.json; }); problem(coll, r.error); return; }
      var got = {}; (r.data || []).forEach(function (x) { got[x.id] = x.data; });
      send.forEach(function (x) {
        var u = x.u, d = got[u.rec.id];
        if (u.del) { delete snap[coll][u.rec.id]; return; }
        if (!d) { snap[coll][u.rec.id] = u.json; return; }
        /* this phone keeps the light copy of a drawn signature */
        if (u.rec.signature === 'lazy:sig' && typeof d.signature === 'string' && d.signature.indexOf('data:') === 0) d.signature = 'lazy:sig';
        var dj = JSON.stringify(d); snap[coll][u.rec.id] = dj;
        if (dj === u.json) return;
        /* the record holds more than this phone knew (someone else's changes): show it, unless it was changed here again */
        var arr = S[coll] || [], i = arr.findIndex(function (z) { return z.id === u.rec.id; });
        if (i >= 0 && JSON.stringify(arr[i]) === u.json) { arr[i] = d; dirtyRemote = true; }
      });
    });
  }
  function upsertRows(coll, list) {
    var rows = list.map(function (u) { return { org_id: ws.id, coll: coll, id: u.rec.id, data: u.rec, deleted: !!u.del }; });
    /* log lines and chat messages are only ever added: "add unless it is there" needs no right to read them, so every
       role's actions reach the activity log (19 Dec 2026: only managers could read it, so everyone else's were refused;
       fms_add_records, migration 0017, adds them with plain inserts, which need no right to read) */
    var q = APPEND_ONLY[coll]
      ? sb.rpc('fms_add_records', { p_org: ws.id, p_coll: coll, p_rows: rows.map(function (x) { return { id: x.id, data: x.data, deleted: x.deleted }; }) })
          .then(function (r) { return r.error && (r.error.code === 'PGRST202' || r.error.code === '42883') ? sb.from('records').upsert(rows) : r; })   /* database not updated yet (migration 0017) */
      : sb.from('records').upsert(rows);
    return q.then(function (r) {
      if (!r.error) { list.forEach(function (u) { if (u.del) delete snap[coll][u.rec.id]; else snap[coll][u.rec.id] = u.json; }); return; }
      if (isNet(r.error)) { netDown = true; return; }
      if (coll === 'bookings' && r.error.code === '23505') return renumber(list);
      /* not allowed (row level security) or another problem: keep what is on this phone, say it once, do not try the same rows again */
      list.forEach(function (u) { if (u.del) delete snap[coll][u.rec.id]; else snap[coll][u.rec.id] = u.json; });
      problem(coll, r.error);
    });
  }
  /* another phone took this booking number first: take the next free one from the database and save again */
  function renumber(list) {
    return list.reduce(function (p, u) {
      return p.then(function () {
        return sb.from('records').upsert({ org_id: ws.id, coll: 'bookings', id: u.rec.id, data: u.rec, deleted: !!u.del }).then(function (r) {
          if (!r.error) { snap.bookings[u.rec.id] = JSON.stringify(u.rec); return; }
          if (isNet(r.error)) { netDown = true; return; }
          if (r.error.code !== '23505') { problem('bookings', r.error); return; }
          return sb.rpc('take_booking_no', { p_org: ws.id }).then(function (n) {
            if (n.error) { problem('bookings', n.error); return; }
            var old = u.rec.code; u.rec.no = n.data; u.rec.code = bookingCode(n.data); S.nextNo = Math.max(S.nextNo || 0, n.data + 1);
            say('Booking number ' + old + ' was just taken on another phone. This booking is now ' + u.rec.code + '.');
            /* the confirmation card and anything else on screen show the new number at once (19 Dec 2026: cards kept the old one) */
            try { var tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), tn; while ((tn = tw.nextNode())) if (tn.nodeValue.indexOf(old) >= 0) tn.nodeValue = tn.nodeValue.split(old).join(u.rec.code); } catch (x) {}
            return renumber([u]);
          });
        });
      });
    }, Promise.resolve()).then(function () { dirtyRemote = true; });
  }
  /* ---------- no signal: nothing recorded is lost ----------
     A change that could not reach the server (no signal, weak signal, server busy) waits on this phone in localStorage
     (fms.pending.<company>) as {base, rec}: the record as last saved and as changed here. It is sent again by itself
     (5 s, then up to every minute, and as soon as the phone is back online), also after the app was closed: on the next
     start only this phone's changes are put on top of the record as it is on the server. A badge says how many are
     still waiting. (19 Dec 2026: two payments recorded with no signal were lost.) */
  function isNet(err) {
    if (!err) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    var m = String(err.message || err.details || err || '');
    return /failed to fetch|networkerror|network request|load failed|timed? ?out|aborted|ECONN|ENOTFOUND|fetch failed|internet/i.test(m) || err.status === 0 || err.status >= 500 || err.code === 'PGRST000' || err.code === 'PGRST001' || err.code === 'PGRST002';
  }
  function pendKey() { return 'fms.pending.' + (ws ? ws.slug : CO); }
  function readPending() { try { return JSON.parse(localStorage.getItem(pendKey()) || '{}') || {}; } catch (x) { return {}; } }
  function writePending(p) { try { if (Object.keys(p).length) localStorage.setItem(pendKey(), JSON.stringify(p)); else localStorage.removeItem(pendKey()); } catch (x) { /* phone storage full: the change still waits in memory */ } }
  function keepPending(ups) {
    var p = readPending();
    ups.forEach(function (u) { var k = u.coll + '/' + u.rec.id; if (!p[k] || p[k].json !== u.json) p[k] = { coll: u.coll, base: p[k] ? p[k].base : (u.base || null), rec: u.del ? null : JSON.parse(u.json), del: !!u.del, json: u.json }; });
    writePending(p);
  }
  function pendingCount() { return Object.keys(readPending()).length; }
  function afterFlush() {
    var p = readPending(), left = {};
    /* the server answered every row (saved, renumbered or refused with a message): nothing waits. Otherwise keep the rows
       whose last saved copy is still not what this phone has */
    if (netDown) Object.keys(p).forEach(function (k) {
      var x = p[k], s0 = snap[x.coll] ? snap[x.coll][k.slice(x.coll.length + 1)] : undefined;
      if (x.del ? s0 !== undefined : s0 !== x.json) left[k] = x;
    });
    writePending(left);
    var n = Object.keys(left).length;
    badge(n);
    clearTimeout(retryT);
    if (n || netDown) {
      if (!retryMs) say('No signal. Your change is kept on this phone and will be sent by itself when the signal is back.');
      retryMs = Math.min(retryMs ? retryMs * 2 : 5000, 60000);
      retryT = setTimeout(flush, retryMs);
    } else {
      if (window.FmsUpload) FmsUpload.clear();
      if (retryMs) say('Back online. Everything is saved.');
      retryMs = 0;
    }
  }
  function badge(n) {
    var el = document.getElementById('fmsPend');
    if (!n) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('button'); el.id = 'fmsPend'; el.type = 'button'; el.className = 'pend-badge'; el.onclick = function () { retryMs = 0; flush(); }; document.body.appendChild(el); }
    el.textContent = n + (n === 1 ? ' change' : ' changes') + ' not sent yet · tap to try now';
  }
  function applyPatch(rec, p) {
    if (!p) return rec;
    var o = JSON.parse(JSON.stringify(rec || {}));
    Object.keys(p.set || {}).forEach(function (k) { o[k] = p.set[k]; });
    (p.unset || []).forEach(function (k) { delete o[k]; });
    Object.keys(p.items || {}).forEach(function (k) {
      var arr = Array.isArray(o[k]) ? o[k].slice() : [], it = p.items[k];
      (it.up || []).forEach(function (x) { var i = arr.findIndex(function (z) { return z && z.id === x.id; }); if (i >= 0) arr[i] = x; else arr.push(x); });
      arr = arr.filter(function (z) { return !z || (it.del || []).indexOf(z.id) < 0; });
      o[k] = arr;
    });
    Object.keys(p.append || {}).forEach(function (k) { o[k] = (Array.isArray(o[k]) ? o[k] : []).concat(p.append[k]); });
    return o;
  }
  /* on start: put this phone's waiting changes on top of what the server has now */
  function restorePending(slug, d) {
    var p; try { p = JSON.parse(localStorage.getItem('fms.pending.' + slug) || '{}') || {}; } catch (x) { p = {}; }
    Object.keys(p).forEach(function (k) {
      var x = p[k], c = x.coll, id = k.slice(c.length + 1); if (!d[c]) return;
      var i = d[c].findIndex(function (r) { return r && r.id === id; });
      if (x.del) { if (i >= 0) d[c].splice(i, 1); return; }
      if (i < 0) { d[c].push(x.rec); return; }
      var mine = window.RecPatch && x.base ? RecPatch.diff(JSON.parse(x.base), x.rec) : null;
      d[c][i] = mine ? applyPatch(d[c][i], mine) : x.rec;
    });
    if (Object.keys(p).length) setTimeout(function () { badge(Object.keys(p).length); }, 500);
  }
  function problem(what, err) {
    var k = what + ':' + (err && (err.code || err.message));
    console.error('FMS save', what, err);
    if (failedOnce[k]) return; failedOnce[k] = 1;
    var denied = err && (err.code === '42501' || /row-level security|permission/i.test(err.message || ''));
    say(denied ? 'Your role cannot change ' + what + '. It is kept on this phone only.' : 'Could not save to the server (' + (err.message || err) + '). It will try again on your next change.');
    if (!denied) failedOnce[k] = 0;
  }

  /* ---------- photos and documents ---------- */
  function uploadPhotos(obj, coll) {
    var jobs = [];
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      Object.keys(o).forEach(function (k) {
        var v = o[k];
        if (typeof v === 'string' && v.length > 1500 && /^data:(image|application)\//.test(v)) {
          jobs.push(dataToBlob(v).then(function (b) {
            return sha256(b).then(function (h) {
              var ext = (b.type.split('/')[1] || 'bin').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '').slice(0, 5), path = 'app/' + coll + '/' + h.slice(0, 40) + '.' + ext;
              return (window.FmsUpload ? FmsUpload.put(sb, cfg, ws.id + '/' + path, b) : sb.storage.from('company-files').upload(ws.id + '/' + path, b, { contentType: b.type, upsert: true })).then(function (r) {
                if (r.error && !/exists/i.test(r.error.message)) throw r.error;
                urls[path] = { u: v, t: Date.now() + 864e5 }; o[k] = 'file:' + path;
              });
            });
          }));
        } else if (v && typeof v === 'object') walk(v);
      });
    })(obj);
    return Promise.all(jobs);
  }
  function sha256(blob) {
    return blob.arrayBuffer().then(function (buf) { return crypto.subtle.digest('SHA-256', buf); })
      .then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); });
  }
  function dataToBlob(d) { return fetch(d).then(function (r) { return r.blob(); }); }
  var urls = {}, queue = {}, qTimer = null, BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  var baseImg = imgSrc;
  function cloudImg(x) {
    if (typeof x === 'string' && x.indexOf('file:') === 0) {
      var p = x.slice(5), hit = urls[p];
      if (hit && hit.t > Date.now()) return hit.u;
      queue[p] = 1; clearTimeout(qTimer); qTimer = setTimeout(signQueued, 60);
      return BLANK;
    }
    return baseImg(x);
  }
  /* Brand identity (brand.js): the owner's logo goes to the company's private files, the logo and colours to orgs.identity,
     which every app and document reads. o = {primary, dark, accent, label, logo (data URL, optional)} -> Promise<boolean> */
  window.FMS_SAVE_BRAND = function (o) {
    if (!ws || ws.role !== 'owner') return Promise.reject(new Error('Only the owner can change the logo and colours'));
    var ok = function (c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c.toUpperCase() : null; };
    var up = o.logo && /^data:image\//.test(o.logo) ? dataToBlob(o.logo).then(function (b) {
      return sha256(b).then(function (hex) {
        var ext = (b.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg').replace(/[^a-z0-9]/gi, '').slice(0, 4), path = 'brand/logo-' + hex.slice(0, 24) + '.' + ext;
        return sb.storage.from('company-files').upload(ws.id + '/' + path, b, { contentType: b.type, upsert: true }).then(function (r) {
          if (r.error && !/exists/i.test(r.error.message)) throw r.error;
          urls[path] = { u: o.logo, t: Date.now() + 42000e3 }; return 'file:' + path;
        });
      });
    }) : Promise.resolve(null);
    return up.then(function (logoRef) {
      return sb.from('orgs').select('identity').eq('id', ws.id).single().then(function (r) {
        if (r.error) throw r.error;
        var idt = Object.assign({}, (r.data && r.data.identity) || {});
        if (ok(o.primary)) idt.primary = ok(o.primary); if (ok(o.dark)) idt.dark = ok(o.dark); if (ok(o.accent)) idt.accent = ok(o.accent);
        if (o.label) idt.colours = o.label; if (logoRef) idt.logo = logoRef;
        return sb.from('orgs').update({ identity: idt }).eq('id', ws.id).then(function (u) {
          if (u.error) throw u.error;
          Object.assign(COMPANIES[CO], { primary: idt.primary, dark: idt.dark, accent: idt.accent, colours: idt.colours, logo: idt.logo });
          logoMark(); return true;
        });
      });
    });
  };
  /* a private file ('file:<path>') as a link that works for a while, for code that needs the picture itself (invoice logos) */
  window.FMS_FILE_URL = function (x) {
    if (typeof x !== 'string' || x.indexOf('file:') !== 0) return Promise.resolve(x || null);
    var p = x.slice(5), hit = urls[p];
    if (hit && hit.t > Date.now()) return Promise.resolve(hit.u);
    return sign([p]).then(function () { return urls[p] ? urls[p].u : null; }, function () { return null; });
  };
  function sign(paths) {
    var full = paths.map(function (p) { return ws.id + '/' + p; });
    return sb.storage.from('company-files').createSignedUrls(full, 43200).then(function (r) {
      (r.data || []).forEach(function (it, i) { if (it.signedUrl) urls[paths[i]] = { u: it.signedUrl, t: Date.now() + 42000e3 }; });
    });
  }
  function signQueued() {
    var ps = Object.keys(queue); queue = {}; if (!ps.length || !ws) return;
    var chunks = []; for (var i = 0; i < ps.length; i += 500) chunks.push(ps.slice(i, i + 500));
    Promise.all(chunks.map(sign)).then(function () { logoMark(); if (!SHEETS.length) render(false, true); else dirtyRemote = true; });
  }
  /* Files are signed when a screen shows them (cloudImg). Signing all ~6,000 up front cost ~5 MB of links per sign-in. */
  /* a small copy of a stored picture, made by storage (car photos on lists: ~20 KB instead of ~2.5 MB); '' until it is ready */
  var thumbs = {}, thumbTried = {};
  function cloudThumb(x, w) {
    if (!(typeof x === 'string' && x.indexOf('file:') === 0)) return x ? baseImg(x) : '';
    var p = x.slice(5), key = w + ':' + p, hit = thumbs[key];
    if (hit && hit.t > Date.now()) return hit.u;
    if (thumbTried[key] && thumbTried[key] > Date.now() - 60000) return '';
    thumbTried[key] = Date.now();
    sb.storage.from('company-files').createSignedUrl(ws.id + '/' + p, 43200, { transform: { width: w, quality: 70, resize: 'contain' } }).then(function (r) {
      if (!r || !r.data || !r.data.signedUrl) return;
      thumbs[key] = { u: r.data.signedUrl, t: Date.now() + 42000e3 };
      clearTimeout(cloudThumb.t); cloudThumb.t = setTimeout(function () { if (!SHEETS.length) render(false, true); else dirtyRemote = true; }, 80);
    }).catch(function () {});
    return '';
  }

  /* ---------- phone notifications: tell the database where this phone gets pushes (supabase/migrations/0002_push.sql) ---------- */
  function savePush() {
    if (!ws || typeof PUSH === 'undefined') return;
    var go = function (s) {
      if (!s) return; var j = s.toJSON ? s.toJSON() : s;
      sb.rpc('save_push_sub', { p_org: ws.id, p_endpoint: j.endpoint, p_keys: j.keys, p_ua: navigator.userAgent }).then(function (r) { if (r.error) console.warn('push', r.error.message); });
    };
    if (PUSH.sub) go(PUSH.sub);
    else if (navigator.serviceWorker) navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager && reg.pushManager.getSubscription(); }).then(function (s) { if (s) { PUSH.sub = s; go(s); } }).catch(function () {});
  }
  if (typeof enablePush === 'function') {
    var _enablePush = enablePush;
    window.enablePush = function () { return Promise.resolve(_enablePush()).then(savePush); };
  }

  /* ---------- two-way sync: a change the other system refused comes back as a notification for whoever made it ---------- */
  function syncProblems(list) {
    if (!list || !list.length || !S) return;
    var seen = {}; try { seen = JSON.parse(localStorage.getItem('fms.syncSeen') || '{}'); } catch (x) {}
    list.forEach(function (p) {
      var key = p.at + p.id; if (seen[key] || (p.by && p.by !== S.me) || Date.now() - new Date(p.at).getTime() > 3 * 864e5) return;
      seen[key] = 1;
      notify('change', 'Not saved in ' + (MIRROR && MIRROR.from || 'the other system') + ': ' + p.what, String(p.error || '').replace(/^\d+ \S+: /, '').slice(0, 160),
        p.coll === 'bookings' ? '#booking/' + p.id : p.coll === 'tasks' ? '#task/' + p.id : '#inbox', { to: S.me });
    });
    try { localStorage.setItem('fms.syncSeen', JSON.stringify(seen)); } catch (x) {}
  }

  function saveCarOrderCloud(ids) {
    if (!ws || (ws.role !== 'owner' && ws.role !== 'manager')) return Promise.reject(new Error('only the owner or a manager can change it'));
    return sb.from('blobs').upsert({ org_id: ws.id, key: 'carOrder', data: { v: ids } }).then(function (r) {
      if (r.error) throw r.error;
      blobSnap.carOrder = JSON.stringify(ids); window.FMS_CAR_ORDER.ids = ids; return true;
    });
  }
  /* ---------- other phones' changes ---------- */
  function subscribe(org) {
    sb.channel('blobs-' + org).on('postgres_changes', { event: '*', schema: 'public', table: 'blobs', filter: 'org_id=eq.' + org }, function (m) {
      if (m.new && m.new.key === 'syncProblems') syncProblems((m.new.data || {}).v);
      if (m.new && m.new.key === 'carOrder' && window.FMS_CAR_ORDER && Array.isArray((m.new.data || {}).v)) {
        FMS_CAR_ORDER.ids = m.new.data.v;
        if (typeof route === 'function' && route().name === 'calendar' && typeof calDraw === 'function') { var w0 = document.getElementById('calwrap'), x0 = w0 ? w0.scrollLeft : 0; calDraw(); if (w0) w0.scrollLeft = x0; }
      }
      if (m.new && m.new.key === 'settings' && window.fmsTz && fmsTz.set(((m.new.data || {}).v || {}).timeZone || null)) dirtyRemote = true;   /* time zone changed on another device */
    }).subscribe();
    /* a phone asleep or in the background misses live updates: when the app comes back, read what changed meanwhile */
    var seenAt = Date.now(), hiddenAt = 0;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (!hiddenAt || Date.now() - hiddenAt < 15000) return;
      var since = new Date(Math.min(seenAt, hiddenAt) - 120000).toISOString(); seenAt = Date.now();
      sb.from('records_light').select('coll,id,data,deleted,updated_at').eq('org_id', org).gte('updated_at', since).order('updated_at').limit(2000).then(function (r) {
        if (r.error || !r.data || !r.data.length) return;
        var moved = false;
        r.data.forEach(function (row) {
          if (!S[row.coll] || !snap[row.coll]) return;
          var j = JSON.stringify(row.data); if (snap[row.coll][row.id] === j) return;
          var list = S[row.coll], i = list.findIndex(function (z) { return z.id === row.id; });
          /* changed on this phone and not saved yet: leave it, the save keeps both */
          if (i >= 0 && snap[row.coll][row.id] !== undefined && JSON.stringify(list[i]) !== snap[row.coll][row.id]) return;
          if (row.deleted) { if (i >= 0) list.splice(i, 1); delete snap[row.coll][row.id]; }
          else { if (i >= 0) list[i] = row.data; else list.unshift(row.data); snap[row.coll][row.id] = j; }
          if (row.coll === 'bookings' && row.data.no >= (S.nextNo || 0)) S.nextNo = row.data.no + 1;
          moved = true;
        });
        if (moved) dirtyRemote = true;
      });
    });
    sb.channel('org-' + org).on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: 'org_id=eq.' + org }, function (m) {
      var row = m.new; if (!row || !row.coll || !S[row.coll]) return;
      var j = JSON.stringify(row.data);
      if (snap[row.coll][row.id] === j) return;           /* my own change coming back */
      var list = S[row.coll], i = list.findIndex(function (r) { return r.id === row.id; });
      if (row.deleted) { if (i >= 0) list.splice(i, 1); delete snap[row.coll][row.id]; }
      else { if (i >= 0) list[i] = row.data; else list.unshift(row.data); snap[row.coll][row.id] = j; }
      if (row.coll === 'bookings' && row.data.no >= (S.nextNo || 0)) S.nextNo = row.data.no + 1;
      dirtyRemote = true;
    }).subscribe();
  }

  function cloudSignOut() {
    /* the phone app: this phone stops getting the person's notifications first */
    var out = function () { try { localStorage.removeItem('fms.ws'); } catch (x) {} location.replace(location.pathname); };
    var before = window.FMSNative && FMSNative.forget ? FMSNative.forget() : Promise.resolve();
    var leave = function () { return sb.auth.signOut({ scope: 'local' }).then(out, out); };
    before.then(leave, leave);
  }

  /* call one of the company's server functions (google-reviews and others) as the signed-in person; answers the JSON, or fails with its error */
  function fn(name, body) {
    return sb.auth.getSession().then(function (r) {
      var tok = r.data && r.data.session ? r.data.session.access_token : '';
      return fetch(cfg.url + '/functions/v1/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key, Authorization: 'Bearer ' + tok }, body: JSON.stringify(Object.assign({ org: ws && ws.id }, body || {})) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'No answer from the server. Try again.'); return j; }); },
      function (e) { throw e && e.message && !/fetch/i.test(e.message) ? e : new Error('No connection. Try again.'); });
  }
  return { boot: boot, client: sb, ws: function () { return ws; }, flush: flush, fn: fn, on: true };
})();

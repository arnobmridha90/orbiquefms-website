/* ===================================================================
   Orbique FMS phone app bridge (see mobile/README.md).
   The phone app (Android and iPhone, built from mobile/) opens this same page, https://app.orbiquefms.com/s/, inside
   Capacitor. app/s/index.html loads native/capacitor.js and this file only there (never in a browser), after
   cloud.js and before start.js. It swaps the few browser features a phone's app view lacks for the phone's own:
   - the app counts as installed (no "Install the app" banner or steps)
   - Share (invoices, receipts, statements, booking links): the phone's share sheet, files included
   - Download / print of A4 documents: Android's print screen, where "Save as PDF" makes the PDF
   - links that leave FMS open in the in-app browser; WhatsApp, phone calls and email go to those apps
   - phone notifications through Firebase Cloud Messaging (when the build has Firebase): asked once after sign-in,
     the phone's token is saved like a browser's push address (push_subs, endpoint "fcm:<token>"), so the database
     sends it the same notifications; tapping one opens the booking, chat or page it is about
   - in-app updates on Android: a newer APK on the android-app release is offered, downloaded and installed
   - the splash screen stays until the first screen is drawn
   =================================================================== */
(function () {
  'use strict';
  var Cap = window.Capacitor;
  if (!Cap || typeof Cap.isNativePlatform !== 'function' || !Cap.isNativePlatform()) return;
  var platform = Cap.getPlatform ? Cap.getPlatform() : 'native';
  function plugin(globalName, name) { var g = window[globalName]; return g && g[name] ? g[name] : null; }
  var App = plugin('capacitorApp', 'App'), Browser = plugin('capacitorBrowser', 'Browser'), CapShare = plugin('capacitorShare', 'Share'),
    Splash = plugin('capacitorSplashScreen', 'SplashScreen'), Push = plugin('capacitorPushNotifications', 'PushNotifications'),
    FS = plugin('capacitorFilesystemPluginCapacitor', 'Filesystem'), FSDir = plugin('capacitorFilesystemPluginCapacitor', 'Directory');
  var has = function (n) { return !!(Cap.isPluginAvailable && Cap.isPluginAvailable(n)); };
  var FmsApp = has('FmsApp') ? Cap.registerPlugin('FmsApp') : null;
  var Updater = has('AppUpdater') ? Cap.registerPlugin('AppUpdater') : null;
  var tell = function (t) { try { say(t); } catch (e) { if (window.console) console.log(t); } };
  var redraw = function () { try { if (S) render(false, true); } catch (e) { /* not started yet */ } };

  document.documentElement.classList.add('native', 'native-' + platform);
  /* the phone app is the installed app: no install banner, More > Install app says Installed */
  window.standalone = function () { return true; };

  var N = window.FMSNative = { platform: platform, push: { available: false, perm: null, token: null, registered: false } };

  /* ---------------- share sheet (navigator.share is missing in the app view) ---------------- */
  function safeName(name) {
    var n = String(name || 'Orbique-FMS-file').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '-').replace(/\s+/g, ' ').trim();
    return n.slice(0, 120) || 'Orbique-FMS-file';
  }
  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result || ''); resolve(s.slice(s.indexOf(',') + 1)); };
      r.onerror = function () { reject(r.error || new Error('read failed')); };
      r.readAsDataURL(blob);
    });
  }
  function cacheFile(file) {
    var name = safeName(file.name);
    return toBase64(file).then(function (b64) {
      return FS.writeFile({ path: 'share/' + name, data: b64, directory: FSDir.Cache, recursive: true });
    }).then(function (r) { return r.uri; });
  }
  if (CapShare) {
    var share = function (d) {
      d = d || {};
      var files = Array.prototype.slice.call(d.files || []);
      if (files.length && !(FS && FSDir)) files = [];
      return Promise.all(files.map(cacheFile)).then(function (uris) {
        var o = { dialogTitle: 'Share' };
        if (d.title) o.title = String(d.title);
        if (d.text) o.text = String(d.text);
        if (d.url) o.url = String(d.url);
        if (uris.length) o.files = uris;
        return CapShare.share(o);
      }).then(function () { return undefined; }, function (err) {
        var m = String((err && (err.message || err.errorMessage)) || err || '');
        /* the page treats a rejected share as "cancelled" (like the browser's AbortError) */
        if (!/cancel/i.test(m) && window.console) console.error('share failed', m);
        throw err;
      });
    };
    try {
      Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true });
      Object.defineProperty(navigator, 'canShare', { value: function (d) { return !d || !d.files || !!(FS && FSDir); }, configurable: true, writable: true });
    } catch (e) { if (window.console) console.error('share sheet not set up', e); }
  }

  /* ---------------- Download / print of A4 documents ---------------- */
  if (typeof pdfDoc === 'function') {
    var webPrint = pdfDoc.print;
    pdfDoc.print = function (html) {
      var m = /<title>([^<]*)<\/title>/i.exec(html || ''), name = safeName(m ? m[1].replace(/&amp;/g, '&') : 'Orbique FMS');
      if (FmsApp) { FmsApp.print({ html: String(html), name: name }).catch(function () { tell('Printing is not available on this phone'); }); return; }
      /* iPhone: share the document (the share sheet has Print and Save to Files) */
      if (navigator.share && typeof File === 'function') { navigator.share({ title: name, files: [new File([html], name + '.html', { type: 'text/html' })] }).catch(function () {}); return; }
      webPrint(html);
    };
  }

  /* ---------------- links that leave FMS ---------------- */
  function external(url) {
    var u; try { u = new URL(url, location.href); } catch (e) { return null; }
    if (/^(tel|mailto|sms|whatsapp|geo|intent):$/.test(u.protocol)) return { kind: 'hand-over', url: u.href };
    if (!/^https?:$/.test(u.protocol) || u.origin === location.origin) return null;
    if (/^(wa\.me|api\.whatsapp\.com|maps\.app\.goo\.gl|waze\.com|www\.waze\.com)$/i.test(u.hostname) || /^(www\.)?google\.[a-z.]+$/i.test(u.hostname) && /^\/maps/.test(u.pathname)) return { kind: 'hand-over', url: u.href };
    return { kind: 'browser', url: u.href };
  }
  function openOut(x) {
    if (x.kind === 'browser' && Browser) return Browser.open({ url: x.url }).catch(function () { location.href = x.url; });
    location.href = x.url; /* Capacitor hands addresses outside the app to the phone (dialer, mail, WhatsApp, maps) */
  }
  var winOpen = window.open;
  window.open = function (url) {
    var x = url ? external(String(url)) : null;
    if (x) { openOut(x); return null; }
    return winOpen.apply(window, arguments);
  };
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var x = external(a.getAttribute('href'));
    if (!x) return;
    e.preventDefault();
    openOut(x);
  }, false);

  /* ---------------- splash screen: hide once the first screen is drawn ---------------- */
  var t0 = Date.now();
  (function waitForFirstScreen() {
    var app = document.getElementById('app');
    if (!(app && app.children.length) && Date.now() - t0 < 8000) { setTimeout(waitForFirstScreen, 80); return; }
    if (Splash) Splash.hide({ fadeOutDuration: 200 }).catch(function () {});
  })();

  /* ---------------- phone notifications (Firebase Cloud Messaging) ---------------- */
  var P = N.push, waiting = [], ASKED = 'fms.pushAsked';
  /* one channel for all FMS notifications (api/notify.js sends to it): high importance, so they pop up and ring */
  var CHANNEL = { id: 'fms_alerts', name: 'Bookings, chat and reminders', description: 'New bookings, changes, payments, Team chat, WhatsApp and reminders',
    importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#C8A444' };
  var cloud = function () { return window.FMS_CLOUD && FMS_CLOUD.ws && FMS_CLOUD.ws() ? FMS_CLOUD : null; };
  var settle = function (r) { var w = waiting; waiting = []; w.forEach(function (fn) { fn(r); }); };
  function saveToken() {
    var c = cloud();
    if (!c || !P.token) return Promise.resolve({ ok: false, message: 'Sign in first.' });
    return c.client.rpc('save_push_sub', { p_org: c.ws().id, p_endpoint: 'fcm:' + P.token, p_keys: { fcm: true, platform: platform }, p_ua: 'Orbique FMS app (' + platform + ')' })
      .then(function (r) {
        if (r.error) return { ok: false, message: 'This phone could not be signed up for notifications: ' + r.error.message };
        P.registered = true; redraw(); return { ok: true };
      });
  }
  /* ask = true: show Android's question if it was not answered yet. Resolves {ok, message} */
  N.enablePush = function (ask) {
    if (!P.available || !Push) return Promise.resolve({ ok: false, message: 'Notifications need the newest version of the app.' });
    return Push.checkPermissions().then(function (p) {
      P.perm = p.receive;
      if (p.receive === 'granted' || !ask || p.receive === 'denied') return p;
      return Push.requestPermissions();
    }).then(function (p) {
      P.perm = p.receive; redraw();
      if (p.receive !== 'granted') return { ok: false, message: 'Notifications are off for Orbique FMS. Turn them on in the phone\'s Settings › Apps › Orbique FMS › Notifications.' };
      var channel = platform === 'android' && Push.createChannel ? Push.createChannel(CHANNEL).catch(function () {}) : Promise.resolve();
      return channel.then(function () {
        return new Promise(function (resolve) {
          waiting.push(resolve);
          Push.register().catch(function (e) { settle({ ok: false, message: (e && e.message) || 'The phone could not sign up for notifications.' }); });
        });
      });
    });
  };
  if (Push) {
    Push.addListener('registration', function (t) { P.token = t && t.value; saveToken().then(settle); });
    Push.addListener('registrationError', function (e) { settle({ ok: false, message: 'The phone could not sign up for notifications' + (e && e.error ? ': ' + e.error : '.') }); });
    /* the app is open: the change already shows in the app (live updates), so nothing more is needed */
    Push.addListener('pushNotificationReceived', function () { /* shown by the app itself */ });
    Push.addListener('pushNotificationActionPerformed', function (a) {
      var d = (a && a.notification && a.notification.data) || {}, url = String(d.url || ''), i = url.indexOf('#');
      if (i < 0) return;
      var hash = url.slice(i);
      (function open(tries) {
        if (window.S && S.me) { location.hash = hash; return; }
        if (tries > 0) setTimeout(function () { open(tries - 1); }, 500);
      })(30);
    });
  }
  /* the Notifications page's button */
  window.enablePush = function () {
    return N.enablePush(true).then(function (r) { tell(r.ok ? 'Phone notifications are on' : r.message); redraw(); return r; });
  };
  /* after sign-in (cloud.js): keep the token fresh, and ask once on this phone */
  N.onSignedIn = function () {
    if (!P.available) return;
    var asked = false; try { asked = localStorage.getItem(ASKED) === '1'; } catch (e) {}
    Push.checkPermissions().then(function (p) {
      P.perm = p.receive;
      if (p.receive === 'granted') return N.enablePush(false);
      if (p.receive === 'denied' || asked) return null;
      try { localStorage.setItem(ASKED, '1'); } catch (e) {}
      return N.enablePush(true).then(function (r) { if (r && r.ok) tell('Phone notifications are on'); });
    }).catch(function () {});
  };
  /* before signing out (cloud.js): this phone stops getting the person's notifications */
  N.forget = function () {
    var c = cloud();
    if (!c || !P.token) return Promise.resolve();
    return c.client.from('push_subs').delete().eq('endpoint', 'fcm:' + P.token).then(function () { P.registered = false; }, function () {});
  };
  if (FmsApp) FmsApp.info().then(function (i) { P.available = !!(i && i.push) && !!Push; redraw(); if (P.available && cloud()) N.onSignedIn(); }).catch(function () {});

  /* ---------------- in-app updates (Android APK) ----------------
     The app's screens come from the website, so most changes need nothing. A change to the app itself (rare) is a new
     APK on the "android-app" release; its title "Android app build N" is compared with this app's build number. */
  var REL = 'https://api.github.com/repos/arnobmridha90/orbiquefms-website/releases/tags/android-app';
  var APK = 'https://github.com/arnobmridha90/orbiquefms-website/releases/download/android-app/Orbique-FMS.apk';
  var LAST = 'fms.updateCheck', LATER = 'fms.updateLater', busy = false;
  function checkUpdate() {
    if (platform !== 'android' || !App || !App.getInfo || busy) return;
    var last = 0; try { last = +localStorage.getItem(LAST) || 0; } catch (e) {}
    if (Date.now() - last < 6 * 3600e3) return;
    try { localStorage.setItem(LAST, String(Date.now())); } catch (e) {}
    App.getInfo().then(function (info) {
      var mine = parseInt(info && info.build, 10) || 0;
      if (mine <= 2) return; /* a local build: never asks */
      return fetch(REL, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (rel) {
        var m = rel && /build (\d+)/i.exec(rel.name || ''), newest = m ? +m[1] : 0, later = '';
        try { later = localStorage.getItem(LATER) || ''; } catch (e) {}
        if (newest > mine && later !== String(newest) && typeof confirm === 'function' && window.S && S.me) offer(newest);
      });
    }).catch(function () { /* no update check this time */ });
  }
  function offer(newest) {
    confirm({ icon: 'info', title: 'A new version of the app is ready', text: 'It takes a minute. Your data stays as it is.', ok: 'Update', cancel: 'Later' }).then(function (yes) {
      if (!yes) { try { localStorage.setItem(LATER, String(newest)); } catch (e) {} return; }
      update();
    });
  }
  function update() {
    if (!Updater) { location.href = APK; return; }
    busy = true;
    Updater.canInstall().then(function (c) {
      if (!c.supported) { busy = false; location.href = APK; return; }
      if (!c.allowed) {
        tell('Allow Orbique FMS to install updates, then come back and tap Update again');
        busy = false; try { localStorage.removeItem(LAST); } catch (e) {}
        return Updater.openInstallSettings();
      }
      var shown = -10, h = Updater.addListener('downloadProgress', function (p) { if (p.percent >= shown + 10) { shown = p.percent; tell('Downloading the update: ' + p.percent + '%'); } });
      return Updater.download({ url: APK }).then(function () { return Updater.install(); }).then(function () { busy = false; }, function (e) {
        busy = false; tell('The update could not be installed' + (e && e.message ? ': ' + e.message : '') + '. Try again later.');
      }).then(function () { Promise.resolve(h).then(function (x) { if (x && x.remove) x.remove(); }); });
    }).catch(function () { busy = false; });
  }
  setTimeout(checkUpdate, 6000);
  if (App) App.addListener('resume', function () { setTimeout(checkUpdate, 1500); });
})();

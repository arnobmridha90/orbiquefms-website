/* Photo and file uploads with a real progress bar (22 Dec 2026, design audit fix 4).
   FmsUpload.put(sb, cfg, path, blob) sends one file to the company's private files ('company-files' bucket) with
   XMLHttpRequest, so the bytes sent are known: a small tray at the bottom shows "Sending 3 photos · 64%". When a file
   cannot be sent the tray says so with a Try again button, which runs the function given to FmsUpload.onRetry (the
   phone and computer apps pass their own "send what is waiting" step). Answers {error} like supabase-js storage.
   Used by app/m/js/cloud.js (phone) and web-src/real/cloud-web.js (computer). Works without the tray too (no DOM). */
(function () {
  var jobs = {}, seq = 0, bad = {}, retryFn = null, hideT = null, showT = null, el = null;
  var isNet = function (m) { return navigator.onLine === false || /failed to fetch|timed out|\(5\d\d\)/i.test(m || ''); };

  function tray() {
    if (el && document.body.contains(el)) return el;
    if (!document.body) return null;
    if (!document.getElementById('fmsUpCss')) {
      var st = document.createElement('style'); st.id = 'fmsUpCss';
      st.textContent = '.fms-up{position:fixed;left:50%;bottom:calc(136px + env(safe-area-inset-bottom,0px));transform:translate(-50%,16px);z-index:9000;display:flex;align-items:center;gap:10px;min-width:240px;max-width:calc(100vw - 32px);padding:10px 14px;border-radius:14px;background:#0f172a;color:#fff;font:600 13.5px/1.3 Inter,system-ui,sans-serif;box-shadow:0 12px 32px -10px rgba(15,23,42,.55);opacity:0;pointer-events:none;transition:opacity .2s,transform .2s}' +
        '.fms-up.show{opacity:1;transform:translate(-50%,0)}' +
        '.fms-up-t{flex:1;min-width:0}.fms-up-t small{display:block;font-weight:500;opacity:.7;font-size:12px}' +
        '.fms-up-b{height:4px;border-radius:2px;background:rgba(255,255,255,.18);margin-top:6px;overflow:hidden}.fms-up-b i{display:block;height:100%;width:0;background:#34d399;border-radius:2px;transition:width .25s}' +
        '.fms-up.bad{background:#7f1d1d}.fms-up.bad .fms-up-b{display:none}' +
        '.fms-up button{pointer-events:auto;flex:none;min-height:36px;padding:0 14px;border:0;border-radius:10px;background:#fff;color:#7f1d1d;font:700 13px Inter,system-ui,sans-serif;cursor:pointer}' +
        '.fms-up.done{background:#065f46}.fms-up.done .fms-up-b{display:none}' +
        '@media (min-width:900px){.fms-up{left:auto;right:24px;bottom:96px;transform:translateY(16px)}.fms-up.show{transform:none}}' +
        '@media (prefers-reduced-motion:reduce){.fms-up,.fms-up-b i{transition:none}}';
      document.head.appendChild(st);
    }
    el = document.createElement('div'); el.className = 'fms-up'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
    return el;
  }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function noun(list) { var img = list.every(function (j) { return /^image\//.test(j.type); }); return img ? 'photo' : 'file'; }
  function draw() {
    var t = tray(); if (!t) return;
    var list = Object.keys(jobs).map(function (k) { return jobs[k]; }), failed = Object.keys(bad);
    clearTimeout(hideT);
    if (list.length) {
      /* a small file is gone in a moment: the tray only comes up when sending takes longer than that */
      if (!t.classList.contains('show') && list.every(function (j) { return Date.now() - j.t0 < 400; })) { clearTimeout(showT); showT = setTimeout(draw, 420); return; }
      var tot = 0, sent = 0; list.forEach(function (j) { tot += j.size; sent += j.sent; });
      var pct = tot ? Math.min(99, Math.floor(sent / tot * 100)) : 0;
      t.className = 'fms-up show';
      t.innerHTML = '<div class="fms-up-t">Sending ' + plural(list.length, noun(list)) + ' · ' + pct + '%<small>' + mb(sent) + ' of ' + mb(tot) + '. Keep the app open.</small><div class="fms-up-b"><i style="width:' + pct + '%"></i></div></div>';
      return;
    }
    if (failed.length) {
      var net = failed.some(function (k) { return isNet(bad[k]); });
      t.className = 'fms-up show bad';
      t.innerHTML = '<div class="fms-up-t">' + plural(failed.length, 'file') + ' not sent<small>' + (net ? 'Kept here. It is sent by itself when the signal is back.' : 'The server did not take it. Tap to try again.') + '</small></div>' + (retryFn ? '<button type="button">Try again</button>' : '');
      var b = t.querySelector('button'); if (b) b.onclick = function () { bad = {}; t.className = 'fms-up'; try { retryFn(); } catch (e) {} };
      return;
    }
    if (t.classList.contains('show') && !t.classList.contains('bad')) {
      t.className = 'fms-up show done'; t.innerHTML = '<div class="fms-up-t">Sent</div>';
      hideT = setTimeout(function () { t.className = 'fms-up'; }, 1600);
    } else t.className = 'fms-up';
  }
  function mb(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

  function viaXhr(url, headers, blob, job) {
    return new Promise(function (res) {
      /* no fixed time limit, because a big photo on a weak signal can take minutes: it only stops after a minute in
         which nothing at all was sent */
      var x = new XMLHttpRequest(), idle = null, stalled = false;
      var alive = function () { clearTimeout(idle); idle = setTimeout(function () { stalled = true; x.abort(); }, 60000); };
      x.open('POST', url, true);
      Object.keys(headers).forEach(function (h) { x.setRequestHeader(h, headers[h]); });
      x.upload.onprogress = function (e) { alive(); if (e.lengthComputable) { job.sent = e.loaded; job.size = e.total || job.size; draw(); } };
      x.onload = function () {
        clearTimeout(idle);
        if (x.status >= 200 && x.status < 300) return res({ error: null });
        var msg = 'Upload failed (' + x.status + ')';
        try { var j = JSON.parse(x.responseText); msg = j.message || j.error ? (j.message || j.error) + (x.status >= 500 ? ' (' + x.status + ')' : '') : msg; } catch (e) {}
        res({ error: { message: msg, status: x.status } });
      };
      x.onerror = function () { clearTimeout(idle); res({ error: { message: 'Failed to fetch' } }); };
      x.onabort = function () { clearTimeout(idle); res({ error: { message: stalled ? 'Timed out' : 'Failed to fetch' } }); };
      alive(); x.send(blob);
    });
  }

  window.FmsUpload = {
    put: function (sb, cfg, path, blob) {
      var id = ++seq, job = jobs[id] = { size: blob.size || 1, sent: 0, type: blob.type || '', t0: Date.now() };
      draw();
      var go = (typeof XMLHttpRequest !== 'undefined' && cfg && cfg.url && cfg.key && sb && sb.auth) ? sb.auth.getSession().then(function (r) {
        var tok = r && r.data && r.data.session ? r.data.session.access_token : '';
        if (!tok) return sb.storage.from('company-files').upload(path, blob, { contentType: blob.type, upsert: true });
        var url = cfg.url.replace(/\/$/, '') + '/storage/v1/object/company-files/' + path.split('/').map(encodeURIComponent).join('/');
        return viaXhr(url, { Authorization: 'Bearer ' + tok, apikey: cfg.key, 'x-upsert': 'true', 'Content-Type': blob.type || 'application/octet-stream', 'cache-control': 'max-age=3600' }, blob, job).then(function (r) {
          /* the server refused it this way: let supabase-js try before calling it failed (no percentage then) */
          return r.error && !isNet(r.error.message) && !/exists/i.test(r.error.message) ? sb.storage.from('company-files').upload(path, blob, { contentType: blob.type, upsert: true }) : r;
        });
      }) : sb.storage.from('company-files').upload(path, blob, { contentType: blob.type, upsert: true });
      return go.then(function (r) {
        delete jobs[id];
        if (r && r.error && !/exists/i.test(r.error.message || '')) bad[path] = r.error.message || 'Upload failed';
        else delete bad[path];
        draw(); return r;
      }, function (e) { delete jobs[id]; bad[path] = String(e && e.message || e); draw(); throw e; });
    },
    onRetry: function (fn) { retryFn = fn; },
    /* the save step ran again and everything went through */
    clear: function () { if (Object.keys(bad).length) { bad = {}; draw(); } }
  };
})();

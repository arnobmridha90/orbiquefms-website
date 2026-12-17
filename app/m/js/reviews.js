/* ---------------- REVIEWS (17 Dec 2026, all companies) ----------------
   #reviews  The company's Google reviews and replies to them. The google-reviews server function copies the reviews into
   S.googleReviews (coll googleReviews, read-only here) and posts replies to Google. Linking Google is done once on the computer
   (Reviews > Link Google) by an owner or manager. Reply needs 'reviews.reply'. The sample answers from made-up data. */
var RVS = { f: 'need', st: null, loading: false, synced: 0 };
VIEW_STATE.push(function () { RVS.f = 'need'; });

var GRev = (function () {
  function real() { return !!(window.FMS_CLOUD && FMS_CLOUD.fn && window.FMS_CONFIG); }
  function call(op, body) {
    if (real()) return FMS_CLOUD.fn('google-reviews', Object.assign({ op: op }, body || {}));
    var wait = function (x) { return new Promise(function (ok) { setTimeout(function () { ok(x); }, 400); }); };
    S.googleLink = S.googleLink || { linked: true, ready: true, location: B().name, reviewUrl: 'https://g.page/r/sample/review', lastSync: new Date().toISOString() };
    if (op === 'status') return wait(Object.assign({}, S.googleLink));
    if (op === 'sync') { S.googleLink.lastSync = new Date().toISOString(); return wait({ at: S.googleLink.lastSync }); }
    var r = (S.googleReviews || []).filter(function (x) { return x.id === body.id; })[0];
    if (!r) return Promise.reject(new Error('That review is no longer on Google. Refresh the list.'));
    if (op === 'reply') { r.reply = { text: body.text, at: new Date().toISOString(), by: S.me }; save(); return wait({ review: r }); }
    if (op === 'unreply') { r.reply = null; save(); return wait({ review: r }); }
    return Promise.reject(new Error('Unknown request.'));
  }
  function load(force) {
    if (RVS.loading) return; RVS.loading = true;
    call('status').then(function (st) {
      RVS.st = st;
      var old = !st.lastSync || Date.now() - new Date(st.lastSync).getTime() > 10 * 60000;
      if (st.ready && (force || (old && Date.now() - RVS.synced > 60000))) { RVS.synced = Date.now(); return call('sync').then(function (x) { RVS.st.lastSync = x.at || new Date().toISOString(); RVS.st.error = null; }, function (e) { RVS.st.error = e.message; }); }
    }, function (e) { RVS.st = { linked: false, failed: e.message }; }).then(function () { RVS.loading = false; if (route().name === 'reviews') render(false, true); });
  }
  function stars(n) { var s = ''; for (var k = 1; k <= 5; k++) s += '<span class="' + (k <= n ? 'on' : '') + '">★</span>'; return '<span class="rv-st" aria-label="' + n + ' out of 5 stars">' + s + '</span>'; }
  function starters(r) {
    var n = String(r.name || '').split(' ')[0], hi = n && !/google/i.test(r.name) ? ' ' + n : '', co = B().name;
    if (r.rating >= 4) return ['Thank you' + hi + '! We are glad you enjoyed the car. See you on your next trip.', 'Thank you for choosing ' + co + hi + '. Your review means a lot to the team.'];
    if (r.rating === 3) return ['Thank you for the honest review' + hi + '. We are looking at what you said so the next rental is better.'];
    return ['We are sorry' + hi + '. This is not the service we want to give. Please message us on WhatsApp so we can put it right.', 'Thank you for telling us' + hi + '. We have spoken to the team about this.'];
  }
  function byName(id) { var p = id ? staff(id) : null; return p ? p.name : ''; }
  function card(r) {
    var rp = r.reply;
    return '<div class="card rv-card' + (rp ? '' : ' rv-need') + '"><div class="rv-h"><span class="av">' + esc(initials(r.name)) + '</span><div class="grow"><b>' + esc(r.name) + '</b><div class="rv-sub">' + stars(r.rating) + '<span class="muted small">' + (r.at ? esc(ago(r.at)) : '') + '</span></div></div>' +
      (rp ? '' : chip('Needs a reply', r.rating <= 2 ? 'red' : 'amber')) + '</div>' +
      (r.text ? '<p class="rv-t">' + esc(r.text) + '</p>' : '<p class="rv-t muted small"><i>Stars only, no words.</i></p>') +
      (rp ? '<div class="rv-rep"><div class="small"><b>' + esc(B().name) + '</b> <span class="muted">replied ' + (rp.at ? esc(ago(rp.at)) : '') + (byName(rp.by) ? ' · ' + esc(byName(rp.by)) : '') + '</span></div><p>' + esc(rp.text) + '</p>' +
        (can('reviews.reply') ? '<div class="rv-acts"><button type="button" class="btn ghost sm" data-rv-edit="' + esc(r.id) + '">' + I('edit') + 'Edit</button><button type="button" class="btn link red sm" data-rv-del="' + esc(r.id) + '">Delete reply</button></div>' : '') + '</div>'
        : can('reviews.reply') ? '<button type="button" class="btn sm rv-btn" data-rv-edit="' + esc(r.id) + '">' + I('send') + 'Reply</button>' : '') + '</div>';
  }
  function compose(r) {
    var sh = sheet(sheetHead(r.reply ? 'Edit your reply' : 'Reply to ' + r.name, stars(r.rating).replace(/<[^>]+>/g, '') + ' ' + (r.text ? r.text.slice(0, 80) + (r.text.length > 80 ? '...' : '') : '')) +
      '<div class="rv-starters">' + starters(r).map(function (t, k) { return '<button type="button" class="fchip" data-k="' + k + '">' + esc(t.length > 42 ? t.slice(0, 40) + '...' : t) + '</button>'; }).join('') + '</div>' +
      '<label class="field"><span>Your reply</span><textarea class="inp rv-ta" id="rvTxt" maxlength="4000" placeholder="Thank the customer, and answer what they raised.">' + esc(r.reply ? r.reply.text : '') + '</textarea><small class="err" id="rvErr"></small></label>' +
      '<p class="small muted rv-pub">Shows publicly on Google under ' + esc(B().name) + '.</p>' +
      '<div class="sheet-foot stack"><button type="button" class="btn" id="rvGo">' + (r.reply ? 'Update reply on Google' : 'Post reply on Google') + '</button><button type="button" class="btn link" onclick="closeSheet()">Cancel</button></div>', null, { stack: true });
    var ta = $('#rvTxt', sh), go = $('#rvGo', sh), er = $('#rvErr', sh);
    $$('.rv-starters [data-k]', sh).forEach(function (b) { b.onclick = function () { ta.value = starters(r)[+b.dataset.k]; ta.focus(); }; });
    go.onclick = function () {
      var t = ta.value.trim(); if (!t) { er.textContent = 'Type the reply first.'; return; }
      go.disabled = true; go.textContent = 'Posting...'; er.textContent = '';
      call('reply', { id: r.id, text: t, by: S.me }).then(function () {
        r.reply = { text: t, at: new Date().toISOString(), by: S.me }; closeSheet(); say('Reply posted on Google'); render(false, true);
      }, function (e) { go.disabled = false; go.textContent = r.reply ? 'Update reply on Google' : 'Post reply on Google'; er.textContent = e.message; });
    };
    setTimeout(function () { ta.focus(); }, 300);
  }
  function view() {
    if (!can('reviews.view')) return { html: topbar('Reviews', { back: '#more' }) + '<main>' + noAccess('reviews.view') + '</main>' };
    var st = RVS.st;
    if (!st) { load(); return { html: topbar('Reviews', { back: '#more' }) + '<main><div class="empty card">' + I('star') + '<div>Checking Google...</div></div></main>' }; }
    if (st.setup === false) return { html: topbar('Reviews', { back: '#more' }) + '<main><div class="empty card">' + I('star') + '<div><b>Google reviews are coming</b></div><div class="small muted" style="white-space:normal">Orbique is waiting for Google to approve access to business reviews. Then an owner or manager links Google on the computer and you can reply here.</div></div></main>' };
    if (!st.linked || !st.ready) return { html: topbar('Reviews', { back: '#more' }) + '<main><div class="empty card">' + I('star') + '<div><b>' + (st.linked ? 'Choose your business on Google' : 'Google is not linked yet') + '</b></div><div class="small muted" style="white-space:normal">' +
      esc(st.failed || st.error || 'An owner or manager links Google once on the computer: Reviews, then Link Google. The reviews then show here and you can reply from the phone.') + '</div></div></main>' };
    var all = (S.googleReviews || []).slice().sort(function (a, b) { return new Date(b.at || 0) - new Date(a.at || 0); }), n = all.length, need = all.filter(function (r) { return !r.reply; }).length;
    var avg = n ? all.reduce(function (s, r) { return s + (+r.rating || 0); }, 0) / n : 0;
    var F = [['need', 'Needs a reply', need], ['replied', 'Replied', n - need], ['all', 'All', n]];
    var list = all.filter(function (r) { return RVS.f === 'all' || (RVS.f === 'need' ? !r.reply : !!r.reply); });
    var html = topbar('Reviews', { back: '#more', sub: esc(st.location || 'Google') }) + '<main class="rv-main">' +
      '<div class="card rv-sum"><div class="rv-avg">' + (n ? avg.toFixed(1) : '-') + '</div><div class="grow">' + stars(Math.round(avg)) + '<div class="small muted">' + n + ' review' + (n === 1 ? '' : 's') + ' on Google · ' +
      (RVS.loading ? 'updating...' : st.lastSync ? 'updated ' + esc(ago(st.lastSync)) : 'not updated yet') + '</div>' + (st.error ? '<div class="small err">' + esc(st.error) + '</div>' : '') + '</div>' +
      '<button type="button" class="iconbtn" id="rvSync" aria-label="Refresh from Google">' + I('reset') + '</button></div>' +
      (st.reviewUrl ? '<button type="button" class="btn ghost sm rv-ask" id="rvAsk">' + I('link') + 'Copy the link to ask for a review</button>' : '') +
      '<div class="chiprow">' + F.map(function (f) { return '<button type="button" class="fchip' + (f[0] === RVS.f ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + ' <span class="n">' + f[2] + '</span></button>'; }).join('') + '</div>' +
      (list.length ? '<div class="rv-list">' + list.map(card).join('') + '</div>' : '<div class="empty card">' + I(RVS.f === 'need' && n ? 'check' : 'star') + '<div>' + (!n ? 'No Google reviews yet.' : RVS.f === 'need' ? 'Every review has a reply.' : 'Nothing here.') + '</div></div>') + '</main>';
    return { html: html, after: function () {
      $$('.chiprow [data-f]').forEach(function (b) { b.onclick = function () { RVS.f = b.dataset.f; render(false, true); }; });
      $('#rvSync').onclick = function () { load(true); render(false, true); };
      var ask = $('#rvAsk'); if (ask) ask.onclick = function () { try { navigator.clipboard.writeText(st.reviewUrl).then(function () { say('Review link copied'); }, function () { say(st.reviewUrl); }); } catch (e) { say(st.reviewUrl); } };
      $$('[data-rv-edit]').forEach(function (b) { b.onclick = function () { var r = all.filter(function (x) { return x.id === b.dataset.rvEdit; })[0]; if (r) compose(r); }; });
      $$('[data-rv-del]').forEach(function (b) { b.onclick = function () {
        var r = all.filter(function (x) { return x.id === b.dataset.rvDel; })[0]; if (!r) return;
        confirm({ title: 'Delete the reply?', text: 'It comes off Google. The review stays.', ok: 'Delete reply', danger: true }).then(function (y) {
          if (!y) return;
          call('unreply', { id: r.id }).then(function () { r.reply = null; say('Reply deleted from Google'); render(false, true); }, function (e) { say(e.message); });
        });
      }; });
    } };
  }
  VIEWS.reviews = view;
  return { load: load, call: call };
})();

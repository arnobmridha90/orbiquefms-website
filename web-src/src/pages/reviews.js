/* ===================================================================
   Page: Reviews (#page=reviews&tab=google|website&review=rev-2&action=add)   Owner: builder 5
   Google tab (17 Dec 2026, all companies): the company's Google reviews, copied in by the google-reviews server function,
   and replies to them from FMS (code reviews.reply). An owner or manager links the Google Business Profile once.
   Website tab: customer testimonials shown on the public website (every website design shows them, in order).
   =================================================================== */
function revStars(n, o) { o = o || {}; var s = ''; for (var k = 1; k <= 5; k++) s += '<span class="rv-star' + (k <= n ? ' on' : '') + '">' + i(k <= n ? 'star-filled' : 'star') + '</span>'; return '<span class="rv-stars" role="img" aria-label="' + n + ' out of 5 stars">' + s + '</span>'; }
function revPhoto(r) { return r.photo ? '<img class="rv-ph" src="' + r.photo + '" alt="">' : UI.avatar(r.name); }
function revForm(r) {
  r = r || {};
  var d = D(), next = Math.max.apply(0, [0].concat(d.reviews.map(function (x) { return x.order; }))) + 1;
  var st = { photo: r.photo || null, rating: r.rating || 0 };
  var dr = UI.drawer({ title: r.id ? 'Edit Review' : 'New Review', subtitle: 'Shown on your website', width: 560,
    dirty: function (x) { var v = UI.form(x.body); return v.name !== (r.name || '') || v.text !== (r.text || '') || st.rating !== (r.rating || 0) || st.photo !== (r.photo || null); },
    body: function (el) {
      el.innerHTML = '<div class="col gap16"><div class="row wrap gap12 rv-photo"><span class="rv-big">' + (st.photo ? '<img src="' + st.photo + '" alt="Photo">' : i('user')) + '</span><div class="col gap6"><div class="t1c">Photo</div><div class="row wrap gap8"><label class="btn o sm">' + i('upload') + (st.photo ? 'Replace' : 'Upload') + '<input type="file" accept="image/*" data-rv-up hidden></label>' + (st.photo ? UI.btn('Remove', { kind: 't', size: 'sm', icon: 'trash', attrs: { 'data-rv-rm': '1' } }) : '') + '</div><span class="b2">Optional. A square picture works best.</span></div></div>' +
        UI.input({ key: 'name', label: 'Name', required: true, value: r.name || '', maxlength: 80 }) + UI.textarea({ key: 'text', label: 'Review', required: true, value: r.text || '', rows: 5, maxlength: 1000 }) +
        '<div class="grid g2">' + UI.dateField({ key: 'date', label: 'Date', required: true, value: r.date || NOW(), chips: false }) + UI.input({ key: 'order', label: 'Serial / Order', type: 'number', min: 1, value: r.order || next }) + '</div>' +
        '<div class="inp"><label>Rating <span class="ui-req">*</span></label><div class="rv-pick" role="radiogroup" aria-label="Rating">' + [1, 2, 3, 4, 5].map(function (k) { return '<button type="button" role="radio" aria-checked="' + (st.rating === k) + '" aria-label="' + k + ' star' + (k > 1 ? 's' : '') + '" data-rv-star="' + k + '" class="' + (k <= st.rating ? 'on' : '') + '">' + i(k <= st.rating ? 'star-filled' : 'star') + '</button>'; }).join('') + '<span class="b2">' + (st.rating ? st.rating + ' of 5' : 'Tap a star') + '</span></div></div><p class="ui-err rv-err" hidden></p></div>';
      var keep = function () { var v = UI.form(el); r = Object.assign({}, r, { name: v.name, text: v.text, order: v.order, date: UI.parseDate(v.date) }); };
      el.querySelector('[data-rv-up]').addEventListener('change', function (ev) { var f = ev.target.files[0]; if (!f) return; keep(); UI.readImage(f, { max: 400 }).then(function (x) { st.photo = x.dataUrl; dr.refresh(); }); });
      var rm = el.querySelector('[data-rv-rm]'); if (rm) rm.addEventListener('click', function () { keep(); st.photo = null; dr.refresh(); });
      el.querySelectorAll('[data-rv-star]').forEach(function (b) { b.addEventListener('click', function () { keep(); st.rating = +b.getAttribute('data-rv-star'); dr.refresh(); }); });
    },
    foot: r.id && !can('reviews.edit') ? [{ label: 'Close' }] : [{ label: 'Cancel', kind: 'o' }, { label: r.id ? 'Update' : 'Create', icon: 'check', onClick: function (x) {
      var v = UI.form(x.body), er = x.body.querySelector('.rv-err'), bad = !v.name.trim() ? 'Type the name.' : !v.text.trim() ? 'Type the review.' : !v.date ? 'Choose the date.' : !st.rating ? 'Choose the rating.' : '';
      if (bad) { er.textContent = bad; er.hidden = false; return false; }
      var rec = { name: v.name.trim(), text: v.text.trim(), date: UI.parseDate(v.date), order: Math.max(1, Math.round(v.order || next)), rating: st.rating, photo: st.photo };
      var orig = r.id ? byId(D().reviews, r.id) : null;
      if (orig) { DB.update('reviews', orig, rec, { label: 'review', text: me().name + ' changed the review by ' + rec.name }); UI.toast('Review updated.'); }
      else { DB.add('reviews', rec, { label: 'review', text: me().name + ' added a review by ' + rec.name }); UI.toast('Review added. It shows on the website.'); }
    } }],
    onClose: function () { if (CUR && CUR.ctx && S.page === 'reviews') CUR.ctx.setParams({ review: '', action: '' }); } });
  return dr;
}
function revDelete(r) { UI.confirm({ title: 'Delete review?', text: 'This action cannot be undone.', ok: 'Yes, Delete', danger: true }).then(function (y) { if (!y) return; DB.remove('reviews', r, { label: 'review', text: me().name + ' deleted the review by ' + r.name }); UI.toast('Review deleted.'); }); }
function revWebsite(root, ctx) {
    var st = ctx.state, d = ctx.data, canE = ctx.can('reviews.edit'), canD = ctx.can('reviews.delete');
    st.f = st.f || {};
    var avg = d.reviews.length ? d.reviews.reduce(function (s, r) { return s + r.rating; }, 0) / d.reviews.length : 0;
    root.innerHTML = '<div class="pg-h rv-wh"><div><p class="b2">Customer reviews shown on your website. ' + plural(d.reviews.length, 'review') + (d.reviews.length ? ', ' + avg.toFixed(1) + ' stars on average.' : '.') + '</p></div><div class="acts">' +
      (ctx.can('home_settings.view') ? UI.btn('See on the website', { kind: 'o', icon: 'world', attrs: { 'data-act': 'web' } }) : '') + (ctx.can('reviews.create') ? UI.btn('New Review', { icon: 'plus', attrs: { 'data-act': 'add' } }) : '') + '</div></div>' +
      '<div class="card"><div class="card-b tight" id="rv-f"></div><div id="rv-t"></div></div>';
    var rows = function () { var q = (st.f.q || '').toLowerCase(); return d.reviews.filter(function (r) { return !q || (r.name + ' ' + r.text).toLowerCase().indexOf(q) >= 0; }).sort(function (a, b) { return a.order - b.order; }); };
    var acts = function (r) { return '<div class="row gap4" data-stop>' + UI.iconBtn(canE ? 'edit' : 'eye', canE ? 'Edit' : 'See', { size: 'sm', attrs: { 'data-rv-ed': r.id } }) + (canD ? UI.iconBtn('trash', 'Delete', { size: 'sm', attrs: { 'data-rv-del': r.id } }) : '') + '</div>'; };
    var t = UI.table(root.querySelector('#rv-t'), { rows: rows(), density: 'compact', pageSize: 10, pageSizes: [10, 25, 50], minWidth: 900,
      columns: [{ key: 'photo', label: 'Photo', width: 70, render: revPhoto }, { key: 'name', label: 'Name', sort: true, nowrap: true }, { key: 'text', label: 'Review', render: function (r) { return '<span class="rv-txt">' + esc(r.text) + '</span>'; } }, { key: 'rating', label: 'Rating', sort: true, render: function (r) { return revStars(r.rating); } }, { key: 'date', label: 'Date', sort: true, nowrap: true, render: function (r) { return UI.fmt.date(r.date); } }, { key: 'order', label: '#', sort: true, width: 50 }, { key: 'x', label: 'Actions', width: 100, render: acts }],
      card: function (r) { return '<div class="row gap8" style="align-items:flex-start">' + revPhoto(r) + '<div class="grow"><b>' + esc(r.name) + '</b><div>' + revStars(r.rating) + '</div></div>' + acts(r) + '</div><div class="b2 mt8 rv-txt">' + esc(r.text) + '</div><div class="b2 mt8">' + UI.fmt.date(r.date) + ' · #' + r.order + '</div>'; },
      onRowClick: function (r) { revForm(r); ctx.setParams({ review: r.id }); },
      empty: { icon: 'star', title: d.reviews.length ? 'No review matches' : 'No reviews yet', text: d.reviews.length ? 'Clear the search.' : 'Add what happy customers said.' } });
    UI.filters(root.querySelector('#rv-f'), { values: st.f, fields: [{ type: 'search', key: 'q', placeholder: 'Search...' }], onChange: function () { t.setRows(rows()); } });
    UI.on(root, 'click', '[data-act="add"]', function () { revForm(); });
    UI.on(root, 'click', '[data-act="web"]', function () { ctx.go('website'); });
    UI.on(root, 'click', '[data-rv-ed]', function (ev, el) { revForm(byId(d.reviews, el.getAttribute('data-rv-ed'))); });
    UI.on(root, 'click', '[data-rv-del]', function (ev, el) { revDelete(byId(d.reviews, el.getAttribute('data-rv-del'))); });
    if (!UI.top()) { if (ctx.params.review && byId(d.reviews, ctx.params.review)) setTimeout(function () { revForm(byId(d.reviews, ctx.params.review)); }, 0); else if (ctx.params.action === 'add' && ctx.can('reviews.create') && !st.added) { st.added = 1; setTimeout(function () { revForm(); }, 0); } }
}
/* ---------------- Google reviews ---------------- */
/* GREV.call(op, body) talks to the google-reviews server function in the real app; the sample answers the same way from made-up data */
var GREV = { st: null, loading: false, synced: 0, open: null, draft: {} };
GREV.real = function () { return !!(window.FMS_REAL && window.FMS_CLOUD && window.FMS_CLOUD.fn); };
GREV.boss = function () { var r = B().memberRole; if (r) return r === 'owner' || r === 'manager'; var u = me(); return !!u && (u.superAdmin || /owner|manager/.test(u.role || '')); };
GREV.call = function (op, body) {
  if (GREV.real()) return window.FMS_CLOUD.fn('google-reviews', Object.assign({ op: op }, body || {}));
  var d = D(), l = d.googleLink || (d.googleLink = { linked: false }), wait = function (x) { return new Promise(function (ok) { setTimeout(function () { ok(x); }, 450); }); };
  if (op === 'status') return wait(Object.assign({}, l));
  if (op === 'start') { Object.assign(l, { linked: true, ready: true, location: B().name, reviewUrl: 'https://g.page/r/sample/review', lastSync: NOW(), error: null }); return wait({ url: '' }); }
  if (op === 'sync') { l.lastSync = NOW(); return wait({ count: (d.googleReviews || []).length }); }
  if (op === 'locations') return wait({ locations: [{ location: 'locations/1', title: B().name, address: CO().address || '' }, { location: 'locations/2', title: B().name + ' (airport counter)', address: 'KLIA' }] });
  if (op === 'pick') { l.ready = true; l.location = body.title; return wait({ ok: true }); }
  if (op === 'unlink') { d.googleLink = { linked: false }; d.googleReviews = []; return wait({ ok: true }); }
  var r = byId(d.googleReviews || [], body.id);
  if (!r) return Promise.reject(new Error('That review is no longer on Google. Refresh the list.'));
  if (op === 'reply') { r.reply = { text: body.text, at: NOW(), by: me() ? me().name : null }; return wait({ ok: true }); }
  if (op === 'unreply') { r.reply = null; return wait({ ok: true }); }
  return Promise.reject(new Error('Unknown request.'));
};
GREV.load = function (ctx, force) {
  if (GREV.loading) return; GREV.loading = true;
  GREV.call('status').then(function (st) {
    GREV.st = st;
    var old = !st.lastSync || Date.now() - new Date(st.lastSync).getTime() > 10 * 6e4;
    if (st.ready && (force || (old && Date.now() - GREV.synced > 6e4))) { GREV.synced = Date.now(); return GREV.call('sync').then(function (x) { GREV.st.lastSync = x.at || NOW(); GREV.st.error = null; }, function (e) { GREV.st.error = e.message; }); }
  }, function (e) { GREV.st = { linked: false, failed: e.message }; }).then(function () { GREV.loading = false; if (S.page === 'reviews') ctx.refresh(); });
};
GREV.link = function () {
  GREV.call('start', { back: location.href.split('#')[0] }).then(function (x) {
    if (x.url) { location.href = x.url; return; }
    GREV.st = null; UI.toast('Sample: Google linked. In the real app you sign in with the Google account that manages your business.', { tone: 'ok' }); render();
  }, function (e) { UI.toast(e.message, { tone: 'bad' }); });
};
GREV.choose = function (ctx) {
  var dl = UI.dialog({ title: 'Which business on Google?', subtitle: 'Reviews and replies are for this one', width: 'md', body: '<div class="rv-locs"><p class="b2">Finding your businesses on Google...</p></div>', buttons: [{ label: 'Cancel' }] });
  GREV.call('locations').then(function (x) {
    var el = dl.el ? dl.el.querySelector('.rv-locs') : document.querySelector('.rv-locs'); if (!el) return;
    if (!x.locations.length) { el.innerHTML = UI.empty({ icon: 'building-store', title: 'No business found', text: 'This Google account does not manage a business profile. Unlink Google and sign in with the account that does.' }); return; }
    el.innerHTML = x.locations.map(function (l) { return '<button type="button" class="rv-loc" data-loc="' + esc(l.location) + '" data-t="' + esc(l.title) + '">' + i('building-store') + '<span><b>' + esc(l.title) + '</b><small>' + esc(l.address || '') + '</small></span></button>'; }).join('');
    el.querySelectorAll('[data-loc]').forEach(function (b) { b.addEventListener('click', function () {
      b.disabled = true; b.querySelector('small').textContent = 'Bringing in the reviews...';
      GREV.call('pick', { location: b.getAttribute('data-loc'), title: b.getAttribute('data-t') }).then(function () { UI.closeAll(); UI.toast('Linked to ' + b.getAttribute('data-t') + '.', { tone: 'ok' }); GREV.st = null; ctx.refresh(); }, function (e) { b.disabled = false; UI.toast(e.message, { tone: 'bad' }); });
    }); });
  }, function (e) { var el = document.querySelector('.rv-locs'); if (el) el.innerHTML = '<p class="ui-err">' + esc(e.message) + '</p>'; });
};
GREV.unlink = function (ctx) {
  UI.confirm({ title: 'Unlink Google?', text: 'The Google reviews leave FMS and nobody can reply from here until Google is linked again. Nothing changes on Google.', ok: 'Unlink', danger: true }).then(function (y) {
    if (!y) return;
    GREV.call('unlink').then(function () { GREV.st = null; UI.toast('Google unlinked.'); ctx.refresh(); }, function (e) { UI.toast(e.message, { tone: 'bad' }); });
  });
};
/* short starting points for a reply, by stars; staff change them before posting */
GREV.starters = function (r) {
  var n = String(r.name || '').split(' ')[0], hi = n && !/google/i.test(r.name) ? ' ' + n : '', co = B().name;
  if (r.rating >= 4) return ['Thank you' + hi + '! We are glad you enjoyed the car. See you on your next trip.', 'Thank you for choosing ' + co + hi + '. Your review means a lot to the team.'];
  if (r.rating === 3) return ['Thank you for the honest review' + hi + '. We are looking at what you said so the next rental is better.'];
  return ['We are sorry' + hi + '. This is not the service we want to give. Please message us on WhatsApp so we can put it right.', 'Thank you for telling us' + hi + '. We have spoken to the team about this.'];
};
function revStarsBig(avg) { var s = ''; for (var k = 1; k <= 5; k++) s += '<span class="rv-star' + (avg >= k - .25 ? ' on' : '') + '">' + i(avg >= k - .25 ? 'star-filled' : avg >= k - .75 ? 'star-half-filled' : 'star') + '</span>'; return '<span class="rv-stars rv-stars-lg" role="img" aria-label="' + avg.toFixed(1) + ' out of 5 stars">' + s + '</span>'; }
function revGoogleCard(r, ctx) {
  var canR = ctx.can('reviews.reply'), open = GREV.open === r.id, draft = GREV.draft[r.id] != null ? GREV.draft[r.id] : r.reply ? r.reply.text : '';
  var web = !window.FMS_REAL && ctx.can('reviews.create') && r.text && r.rating >= 4 && !(D().reviews || []).some(function (w) { return w.gid === r.id; }) ? UI.iconBtn('world-upload', 'Show this review on your website', { size: 'sm', attrs: { 'data-rv-web': r.id } }) : '';
  var head = '<div class="rv-gh">' + (r.photo ? '<img class="rv-ph" src="' + esc(r.photo) + '" alt="" referrerpolicy="no-referrer">' : UI.avatar(r.name)) + '<div class="grow"><b>' + esc(r.name) + '</b><div class="row gap8 wrap">' + revStars(r.rating) + '<span class="b2" title="' + esc(r.at ? UI.fmt.dateTime(r.at) : '') + '">' + (r.at ? UI.fmt.ago(r.at) : '') + '</span></div></div>' +
    (!r.reply ? UI.chip('Needs a reply', r.rating <= 2 ? 'bad' : 'warn') : '') + web + '</div>';
  var text = r.text ? '<p class="rv-gtxt">' + esc(r.text) + '</p>' : '<p class="b2 rv-gtxt"><i>Stars only, no words.</i></p>';
  var reply = '';
  if (open) {
    reply = '<div class="rv-compose" data-rv-for="' + esc(r.id) + '">' +
      '<div class="row wrap gap6 rv-starters">' + GREV.starters(r).map(function (t, k) { return '<button type="button" class="chip grey rv-starter" data-rv-start="' + k + '">' + esc(t.length > 48 ? t.slice(0, 46) + '...' : t) + '</button>'; }).join('') + '</div>' +
      UI.textarea({ key: 'reply', label: 'Your reply', value: draft, rows: 4, maxlength: 4000, placeholder: 'Thank the customer, and answer what they raised.', attrs: { 'data-rv-txt': r.id } }) +
      '<p class="b2 rv-pub">' + i('world') + 'Shows publicly on Google under ' + esc(B().name) + '.</p>' +
      '<div class="row gap8 wrap">' + UI.btn(r.reply ? 'Update reply on Google' : 'Post reply on Google', { icon: 'brand-google', attrs: { 'data-rv-post': r.id } }) + UI.btn('Cancel', { kind: 'o', attrs: { 'data-rv-cancel': r.id } }) + '</div></div>';
  } else if (r.reply) {
    reply = '<div class="rv-reply"><div class="row gap8 wrap rv-rh"><b>' + i('corner-down-right') + esc(B().name) + '</b><span class="b2">replied ' + (r.reply.at ? UI.fmt.ago(r.reply.at) : '') + (r.reply.by ? ' · ' + esc(r.reply.by) : '') + '</span></div><p>' + esc(r.reply.text) + '</p>' +
      (canR ? '<div class="row gap8">' + UI.btn('Edit', { kind: 't', size: 'sm', icon: 'edit', attrs: { 'data-rv-reply': r.id } }) + UI.btn('Delete reply', { kind: 't', size: 'sm', icon: 'trash', attrs: { 'data-rv-unreply': r.id } }) + '</div>' : '') + '</div>';
  } else if (canR) reply = '<div>' + UI.btn('Reply', { kind: 'tonal', size: 'sm', icon: 'message-reply', attrs: { 'data-rv-reply': r.id } }) + '</div>';
  return '<article class="card rv-g' + (r.reply ? '' : ' rv-open') + '" data-rv-id="' + esc(r.id) + '"><div class="card-b">' + head + text + reply + '</div></article>';
}
function revGoogle(root, ctx) {
  var st = ctx.state, d = ctx.data, gs = GREV.st, boss = GREV.boss();
  if (!gs) { root.innerHTML = '<div class="card"><div class="card-b">' + UI.empty({ icon: 'brand-google', title: 'Checking Google...', text: '' }) + '</div></div>'; GREV.load(ctx); return; }
  if (gs.setup === false) {
    root.innerHTML = '<div class="card rv-link"><div class="card-b">' + UI.empty({ icon: 'brand-google', title: 'Google reviews are coming', text: 'Orbique is waiting for Google to approve access to business reviews. Once it does, an owner or manager links your Google Business Profile here and everyone with access can reply from FMS.' }) + '</div></div>';
    return;
  }
  if (!gs.linked) {
    root.innerHTML = '<div class="card rv-link"><div class="card-b">' + UI.empty({ icon: 'brand-google', title: 'Link your Google Business Profile', text: gs.failed ? gs.failed : 'See every Google review here and reply without leaving FMS. An owner or manager signs in once with the Google account that manages your business on Google.',
      action: boss ? UI.btn('Link Google', { icon: 'brand-google', attrs: { 'data-act': 'glink' } }) : '<p class="b2">Ask an owner or a manager to link Google.</p>' }) + '</div></div>';
    UI.on(root, 'click', '[data-act="glink"]', function () { GREV.link(); });
    return;
  }
  if (!gs.ready) {
    root.innerHTML = '<div class="card rv-link"><div class="card-b">' + UI.empty({ icon: 'building-store', title: 'Choose your business', text: gs.error || 'Google is linked' + (gs.email ? ' with ' + gs.email : '') + '. Choose which business on Google to show here.',
      action: boss ? '<div class="row gap8 wrap" style="justify-content:center">' + UI.btn('Choose the business', { icon: 'building-store', attrs: { 'data-act': 'gpick' } }) + UI.btn('Unlink Google', { kind: 'o', attrs: { 'data-act': 'gunlink' } }) + '</div>' : '<p class="b2">Ask an owner or a manager to finish linking Google.</p>' }) + '</div></div>';
    UI.on(root, 'click', '[data-act="gpick"]', function () { GREV.choose(ctx); });
    UI.on(root, 'click', '[data-act="gunlink"]', function () { GREV.unlink(ctx); });
    return;
  }
  var all = d.googleReviews || [], n = all.length, avg = n ? all.reduce(function (s, r) { return s + (r.rating || 0); }, 0) / n : 0, need = all.filter(function (r) { return !r.reply; }).length;
  st.gf = st.gf || { show: need ? 'need' : 'all', stars: '', q: '' };
  if (!st.gf.show) st.gf.show = 'need';
  var rows = function () { var f = st.gf, q = (f.q || '').toLowerCase(); return all.filter(function (r) { return (f.show === 'all' || (f.show === 'need' ? !r.reply : !!r.reply)) && (!f.stars || String(r.rating) === f.stars) && (!q || (r.name + ' ' + r.text + ' ' + (r.reply ? r.reply.text : '')).toLowerCase().indexOf(q) >= 0); }); };
  var counts = [5, 4, 3, 2, 1].map(function (k) { return all.filter(function (r) { return r.rating === k; }).length; });
  root.innerHTML = '<div class="card rv-sum"><div class="card-b"><div class="rv-sum-in">' +
    '<div class="rv-avg"><b class="num">' + (n ? avg.toFixed(1) : '-') + '</b>' + revStarsBig(avg) + '<span class="b2">' + plural(n, 'review') + ' on Google</span></div>' +
    '<div class="rv-bars">' + counts.map(function (c, k) { return '<div class="rv-bar"><span>' + (5 - k) + '</span>' + i('star-filled') + '<i><em style="width:' + (n ? Math.round(100 * c / n) : 0) + '%"></em></i><span class="num">' + c + '</span></div>'; }).join('') + '</div>' +
    '<div class="rv-meta"><div class="row gap6">' + i('brand-google') + '<b>' + esc(gs.location || 'Google') + '</b></div><div class="b2">' + (GREV.loading ? 'Updating from Google...' : gs.lastSync ? 'Updated from Google ' + UI.fmt.ago(new Date(gs.lastSync)) : 'Not updated yet') + '</div>' +
    (gs.error ? '<div class="ui-err">' + esc(gs.error) + '</div>' : '') +
    '<div class="row gap8 wrap mt8">' + UI.btn('Refresh', { kind: 'o', size: 'sm', icon: 'refresh', attrs: { 'data-act': 'gsync' } }) + (gs.reviewUrl ? UI.btn('Ask for a review', { kind: 'o', size: 'sm', icon: 'link', attrs: { 'data-act': 'gask' } }) : '') + (boss ? UI.iconBtn('dots-vertical', 'More', { size: 'sm', attrs: { 'data-act': 'gmore' } }) : '') + '</div></div>' +
    '</div></div></div>' +
    '<div class="card"><div class="card-b tight" id="rv-gf"></div></div><div class="rv-glist" id="rv-gl"></div>';
  var list = root.querySelector('#rv-gl');
  var draw = function () {
    var rs = rows();
    list.innerHTML = rs.length ? rs.map(function (r) { return revGoogleCard(r, ctx); }).join('') : '<div class="card"><div class="card-b">' + UI.empty({ icon: st.gf.show === 'need' && n ? 'circle-check' : 'star', title: !n ? 'No Google reviews yet' : st.gf.show === 'need' && !st.gf.q && !st.gf.stars ? 'Every review has a reply' : 'No review matches', text: !n ? 'Share your review link with happy customers.' : st.gf.show === 'need' ? 'Nice work. New reviews show here first.' : 'Clear the search or pick other stars.' }) + '</div></div>';
    var ta = list.querySelector('[data-rv-txt]'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  };
  UI.filters(root.querySelector('#rv-gf'), { values: st.gf, fields: [{ type: 'search', key: 'q', placeholder: 'Search the reviews...' },
    { type: 'select', key: 'stars', label: 'Stars', all: 'Any stars', width: 150, options: [5, 4, 3, 2, 1].map(function (k) { return [String(k), k + ' star' + (k > 1 ? 's' : '')]; }) },
    { type: 'chips', key: 'show', label: 'Show', default: 'need', options: [['need', 'Needs a reply', need, need ? 'warn' : null], ['replied', 'Replied', n - need], ['all', 'All', n]] }], onChange: function () { draw(); } });
  draw();
  var keep = function () { var ta = list.querySelector('[data-rv-txt]'); if (ta) GREV.draft[ta.getAttribute('data-rv-txt')] = ta.value; };
  UI.on(root, 'click', '[data-act="gsync"]', function () { GREV.load(ctx, true); ctx.refresh(); });
  UI.on(root, 'click', '[data-act="gask"]', function () { UI.copy(gs.reviewUrl, { label: 'Review link copied. Send it to happy customers' }); });
  UI.on(root, 'click', '[data-act="gmore"]', function (ev, el) { UI.menu(el, [{ label: 'Choose another business', icon: 'building-store', onClick: function () { GREV.choose(ctx); } }, { label: 'Unlink Google', icon: 'unlink', danger: true, onClick: function () { GREV.unlink(ctx); } }]); });
  UI.on(list, 'click', '[data-rv-reply]', function (ev, el) { keep(); GREV.open = el.getAttribute('data-rv-reply'); draw(); });
  UI.on(list, 'click', '[data-rv-cancel]', function (ev, el) { delete GREV.draft[el.getAttribute('data-rv-cancel')]; GREV.open = null; draw(); });
  UI.on(list, 'input', '[data-rv-txt]', function (ev, el) { GREV.draft[el.getAttribute('data-rv-txt')] = el.value; });
  UI.on(list, 'click', '[data-rv-start]', function (ev, el) { var r = byId(all, GREV.open); if (!r) return; GREV.draft[r.id] = GREV.starters(r)[+el.getAttribute('data-rv-start')]; draw(); });
  UI.on(list, 'click', '[data-rv-post]', function (ev, el) {
    var id = el.getAttribute('data-rv-post'), r = byId(all, id), txt = String(GREV.draft[id] != null ? GREV.draft[id] : (list.querySelector('[data-rv-txt]') || {}).value || '').trim();
    if (!txt) { UI.toast('Type the reply first.', { tone: 'warn' }); return; }
    el.disabled = true; el.lastChild.textContent = 'Posting...';
    GREV.call('reply', { id: id, text: txt, by: me() ? me().id : null }).then(function (x) {
      if (r) r.reply = { text: (x.review && x.review.reply && x.review.reply.text) || txt, at: NOW(), by: me() ? me().name : null };
      delete GREV.draft[id]; GREV.open = null; UI.toast('Reply posted on Google.', { tone: 'ok' }); draw();
    }, function (e) { el.disabled = false; el.lastChild.textContent = 'Post reply on Google'; UI.toast(e.message, { tone: 'bad' }); });
  });
  UI.on(list, 'click', '[data-rv-unreply]', function (ev, el) {
    var id = el.getAttribute('data-rv-unreply'), r = byId(all, id);
    UI.confirm({ title: 'Delete the reply?', text: 'It comes off Google. The review stays.', ok: 'Delete reply', danger: true }).then(function (y) {
      if (!y) return;
      GREV.call('unreply', { id: id }).then(function () { if (r) r.reply = null; UI.toast('Reply deleted from Google.'); draw(); }, function (e) { UI.toast(e.message, { tone: 'bad' }); });
    });
  });
  UI.on(list, 'click', '[data-rv-web]', function (ev, el) {
    var r = byId(all, el.getAttribute('data-rv-web')); if (!r) return;
    var next = Math.max.apply(0, [0].concat((D().reviews || []).map(function (x) { return x.order; }))) + 1;
    DB.add('reviews', { name: r.name, text: r.text, rating: r.rating, date: r.at || NOW(), order: next, photo: null, gid: r.id }, { label: 'review', text: me().name + ' put the Google review by ' + r.name + ' on the website' });
    UI.toast('Added to the reviews on your website.', { tone: 'ok' }); draw();
  });
}
PAGES['reviews'] = {
  title: 'Reviews',
  render: function (root, ctx) {
    var tab = ctx.params.tab === 'website' ? 'website' : 'google', d = ctx.data, need = (d.googleReviews || []).filter(function (r) { return !r.reply; }).length;
    var g = ctx.params.google;
    if (g) {
      var msg = { linked: ['Google linked. Your reviews are here.', 'ok'], pick: ['Google linked. Choose which business to show.', 'ok'], none: ['That Google account does not manage a business profile.', 'warn'], waiting: ['Google linked, but Google has not switched on reviews for Orbique yet.', 'warn'], cancelled: ['Google was not linked.', 'info'], error: [ctx.params.why || 'Google could not be linked. Try again.', 'bad'] }[g];
      if (msg) UI.toast(msg[0], { tone: msg[1] });
      GREV.st = null; ctx.setParams({ google: '', why: '' }, true);
      if (g === 'pick') setTimeout(function () { GREV.choose(ctx); }, 300);
    }
    root.innerHTML = '<div class="pg-h"><div><h1>Reviews</h1><p>' + (tab === 'google' ? 'What customers say about you on Google. Reply here and it shows on Google.' : 'The reviews your website shows.') + '</p></div></div>' +
      '<div id="rv-tabs"></div><div id="rv-body" class="mt16"></div>';
    UI.tabs(root.querySelector('#rv-tabs'), { value: tab, items: [{ id: 'google', label: 'Google reviews', icon: 'brand-google', count: need || null, tone: 'warn' }, { id: 'website', label: 'On your website', icon: 'world', count: (d.reviews || []).length, tone: 'grey' }],
      onChange: function (id) { ctx.setParams({ tab: id === 'google' ? null : id }); ctx.refresh(); } });
    var body = root.querySelector('#rv-body');
    if (tab === 'google') revGoogle(body, ctx); else revWebsite(body, ctx);
  },
  search: [{ label: 'Reply to Google reviews', icon: 'brand-google', keywords: 'google review reply answer rating stars', run: function (ctx) { go('reviews'); } },
    { label: 'New Review', icon: 'star', keywords: 'testimonial website', run: function () { if (can('reviews.create')) revForm(); } }]
};

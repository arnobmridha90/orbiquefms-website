/* ---------------- MORE (M9) ----------------
   Every section as grouped tiles, hidden when the person cannot open it. Badges: Maintenance (overdue now), Deposits (waiting).
   The old Schedule / Cars / Customers / Money screens that lived here now belong to their own modules. */
function moreBadges() {
  var out = { maint: 0, dep: 0, tasks: 0 };
  try { if (can('maintenance.view') && typeof Maint !== 'undefined') out.maint = Maint.dueItems().filter(function (i) { return i.level === 'overdue'; }).length; } catch (e) {}
  if (can('deposits.view')) out.dep = S.bookings.filter(function (b) { return b.paymentStatus === 'Refund Pending'; }).length;
  if (can('tasks.view')) out.tasks = openTasksOf(S.me);
  return out;
}
/* Transactions (Arnob, 16 Dec 2026): cash and bank-ins, staff money, instalments, expenses and deposits in one place.
   [href, icon, label, line under it, shown, badge, badge tone] */
var TX_ROWS = function (bd) {
  return [
    ['#cash', 'bank', 'Cash and bank-ins', 'Who holds cash, bank in cash', can('billing.manage_cash') || can('expenses.add') || can('expenses.staff_reports_all')],
    ['#mymoney', 'cash', can('expenses.staff_reports_all') ? 'Staff money' : 'My money', 'Balance at hand, income and expenses', can('expenses.view') || can('expenses.add')],
    ['#instalments', 'cal', 'Instalments', 'Car loans due and paid', can('cars.see_instalment')],
    ['#expenses', 'tag', 'Expenses', can('expenses.view_all') ? 'Everything the business spent' : 'What you recorded', can('expenses.view') || can('expenses.add')],
    ['#deposits', 'shield', 'Deposits', 'Adjustments and refunds', can('deposits.view'), bd.dep, 'amber'],
    ['#summons', 'file', 'Summons', 'Traffic fines and who pays them', can('summons.view')]];
};
/* Documents (Arnob, 16 Dec 2026): quotations, reports and invoices in one place. Same shape as TX_ROWS. */
var DOC_ROWS = function () {
  return [
    ['#quotes', 'file', 'Quotations', 'Price quotes to send to customers', can('bookings.view') && (can('bookings.create') || can('bookings.see_amounts'))],
    ['#reports', 'activity', 'Reports', 'Bookings, income, expenses, cars and staff', can('reports.view')],
    ['#invoices', 'receipt', 'Invoices and receipts', 'Invoices, receipts and payments', can('billing.view')]];
};
var MORE_GROUPS = function (bd) {
  return [
    ['Daily', [
      ['#schedule', 'cal', 'Schedule', can('bookings.view')],
      ['#tasks', 'task', 'Tasks', can('tasks.view'), bd.tasks, 'blue'],
      ['#availability', 'search', 'Availability', can('bookings.view')],
      ['#calendar', 'grid', 'Calendar', can('bookings.view')]]],
    ['Money', [
      ['#money', 'chart', 'Money', can('bookings.see_revenue') || can('billing.view')],
      ['#transactions', 'swap', 'Transactions', TX_ROWS(bd).some(function (x) { return x[4]; }) || (typeof txKinds === 'function' && txKinds().length > 0), bd.dep, 'amber'],
      ['#documents', 'file', 'Documents', DOC_ROWS().some(function (x) { return x[4]; })]]],
    ['Fleet', [
      ['#cars', 'car', 'Cars', can('cars.view')],
      ['#maintenance', 'wrench', 'Maintenance', can('maintenance.view'), bd.maint, 'red']]],
    ['People', [
      ['#customers', 'users', 'Customers', can('customers.view')],
      ['#reviews', 'star', 'Google reviews', can('reviews.view'), (S.googleReviews || []).filter(function (r) { return !r.reply; }).length || null, 'amber'],
      ['#team', 'user', 'Team', can('users.view') || can('employees.view')]]]
  ];
};
/* a first page of choices: Transactions or Documents (rows as TX_ROWS) */
function hubList(title, rows, empty, top) {
  var html = topbar(title, { back: '#more' }) + '<main>' +
    (rows.length || top ? '<div class="list mo-hub">' + (top || '') + rows.map(function (x) {
      return '<a class="row" href="' + x[0] + '">' + I(x[1]) + '<div class="grow"><div class="t1">' + esc(x[2]) + '</div><div class="t2">' + esc(x[3]) + '</div></div>' +
        (x[5] ? '<span class="chip tone-' + (x[6] || 'red') + '">' + (x[5] > 99 ? '99+' : x[5]) + '</span>' : '') + CHEV + '</a>';
    }).join('') + '</div>' : '<div class="list"><div class="empty">' + empty + '</div></div>') + '</main>';
  return { html: html };
}
VIEWS.transactions = function () {
  var rows = TX_ROWS(moreBadges()).filter(function (x) { return x[4]; });
  /* Record money in or out: the same steps as the + button on this page */
  var rec = typeof txKinds === 'function' && txKinds().length ? '<button class="row" type="button" onclick="Transactions()">' + I('swap') + '<div class="grow"><div class="t1">Record money in or out</div><div class="t2">Payment, staff income, expense, deposit refund or bank-in</div></div>' + CHEV + '</button>' : '';
  return hubList('Transactions', rows, 'You have no access to money pages. Ask an owner to switch it on in Team.', rec);
};
VIEWS.documents = function () {
  return hubList('Documents', DOC_ROWS().filter(function (x) { return x[4]; }), 'You have no access to documents. Ask an owner to switch it on in Team.');
};
VIEWS.more = function () {
  var b = B(), p = me(), bd = moreBadges();
  var t = function (x) { return '<a class="gtile mo-tile" href="' + x[0] + '"><span class="gi">' + I(x[1]) + (x[4] ? '<i class="mo-badge tone-' + (x[5] || 'red') + '">' + (x[4] > 99 ? '99+' : x[4]) + '</i>' : '') + '</span>' + esc(x[2]) + '</a>'; };
  var row = function (href, icon, label, sub, extra) { return '<a class="row" href="' + href + '"' + (extra || '') + '>' + I(icon) + '<div class="grow"><div class="t1">' + label + '</div>' + (sub ? '<div class="t2">' + sub + '</div>' : '') + '</div>' + CHEV + '</a>'; };
  var groups = MORE_GROUPS(bd).map(function (g) {
    var items = g[1].filter(function (x) { return x[3]; });
    return items.length ? '<div class="sec"><h2>' + g[0] + '</h2></div><div class="grid4 mo-grid">' + items.map(t).join('') + '</div>' : '';
  }).join('');
  var html = topbar('More') + '<main>' +
    '<a class="card mo-me" href="#person/' + esc(p.id) + '"><div class="av" style="background:' + avColor(p.name) + '">' + initials(p.name) + '</div><div class="grow"><div class="b">' + esc(p.name) + '</div><div class="small muted">' + esc(roleName(p.role)) + (p.codes && p.codes.length ? ' (own access)' : '') + ' · ' + esc(b.short) + '</div></div><span class="chip tone-green">Signed in</span></a>' +
    groups +
    '<div class="sec"><h2>Set-up</h2></div><div class="list mo-set">' +
    row('#settings', 'gear', 'Settings', can('users.manage') ? 'Company, places, fees, signature' : 'Company details and my start tab') +
    row('#brand', 'paint', 'Brand identity', 'Your logo and colours') +
    row('#notifs', 'bell', 'Notifications', PUSH.sub ? 'Phone notifications on' : 'Choose what you get') +
    (can('users.view_audit') ? row('#activity', 'activity', 'Activity', 'Who did what, and when') : '') +
    row('#install', 'install', 'Install app', standalone() ? 'Installed' : 'Add to Home Screen') +
    (window.FMS_CLOUD ? '' : row('#company', 'paint', 'Switch company', 'Demo: try another company and brand')) +
    '<button class="row" type="button" onclick="moreSignOut()">' + I('signout') + '<div class="grow"><div class="t1">Sign out</div><div class="t2">' + (window.FMS_CLOUD ? 'You will need your password to come back' : 'Sign in as someone else to try their role') + '</div></div></button>' +
    (window.FMS_CLOUD ? '</div><p class="demo-note">Orbique FMS</p></main>' :
    '<button class="row" type="button" onclick="resetDemo()">' + I('reset') + '<div class="grow"><div class="t1">Reset demo data</div><div class="t2">Start again with fresh made-up bookings</div></div></button></div>' +
    '<p class="demo-note">Orbique FMS · staff app demo<br>All names, numbers and amounts are made up.</p></main>');
  return { html: html };
};
function moreSignOut() {
  var dr = typeof HANDOVER_DRAFTS === 'function' ? HANDOVER_DRAFTS() : [];
  var hoLine = dr.length ? '<div class="banner amber">' + I('key') + '<div><b>You have ' + (dr.length === 1 ? 'a handover in progress for ' + esc(dr[0].plate) + ' (' + esc(dr[0].code) + ')' : dr.length + ' handovers in progress (' + esc(dr.map(function (d) { return d.plate; }).join(', ')) + ')') + '.</b> It stays on this phone for you, and nobody else who signs in here can carry it on.</div></div>' : '';
  confirm({ icon: dr.length ? 'warn' : '', title: 'Sign out?', text: 'You will need your username and password to sign in again on this phone.', html: hoLine, ok: 'Sign out', cancel: 'Stay signed in', primary: dr.length ? 'cancel' : 'ok' }).then(function (ok) { if (ok) signOut(); });
}
function resetDemo() {
  confirm({ icon: 'warn', title: 'Reset the demo?', text: 'Your dummy bookings, payments and chats for ' + B().short + ' will be replaced by fresh made-up data.', ok: 'Reset', cancel: 'Keep my data', danger: true }).then(function (ok) { if (ok) doResetDemo(); });
}
function doResetDemo() {
  /* the New booking drafts (one per person) and the handover drafts point at the old data: start clean */
  try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('fms.nbdraft.' + CO + '.') === 0 || k === 'fms.hodraft.' + CO) localStorage.removeItem(k); }); } catch (e) {}
  var keepMe = S.me, keepSigned = S.signedIn; resetViewState(); S = seed(CO); runSeeders(S); if (keepMe && staff(keepMe)) { S.me = keepMe; S.signedIn = keepSigned; } usePrefs(); save(); closeAllSheets(); applyTheme();
  history.replaceState(null, '', location.pathname + location.search + '#home'); render(true); say('Fresh demo data loaded');
}

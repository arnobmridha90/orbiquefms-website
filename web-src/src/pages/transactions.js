/* ===================================================================
   Page: Transactions (#page=transactions)
   One place to record money in or out (Arnob, 15 Dec 2026, as in Ventura's dashboard): step 1 asks what is being
   recorded, step 2 opens only that form. The forms are the existing ones (Record payment, Upload payment slips,
   Add expense filtered to handover fees or to expense kinds, the deposit refund, Bank in cash), so their rules apply.
   Params: type (payment | income | expense | refund | bankin).
   A company still run from another system (B().mirror) can only save the kinds that system takes back; the others say so.
   =================================================================== */
var TX_KINDS = [
  { kind: 'payment', label: 'Booking payment', hint: 'Money from a customer', icon: 'cash', tone: 'success', booking: true, coll: 'bookings' },
  { kind: 'income', label: 'Staff income', hint: 'Handover fees you earned', icon: 'coins', tone: 'info', coll: 'expenses' },
  { kind: 'expense', label: 'Expense', hint: 'Fuel, toll, wash, repairs...', icon: 'receipt-2', tone: 'error', coll: 'expenses' },
  { kind: 'refund', label: 'Deposit refund', hint: 'Refund or adjust a deposit', icon: 'cash-banknote', tone: 'warning', booking: true, coll: 'refunds' },
  { kind: 'bankin', label: 'Bank in cash', hint: 'Cash you put in the bank', icon: 'building-bank', tone: 'grey', coll: 'bankIns' }
];
function txKind(k) { return TX_KINDS.filter(function (x) { return x.kind === k; })[0] || null; }
/* the kinds this person may use (as Ventura: income and expense both need the expense rights; income only with a fee of their own) */
function txAllowed() {
  var out = [], cats = D().expenseCats || [];
  var usable = function (c) { return typeof expUsable === 'function' ? expUsable(c) : !c.hidden; };
  var exp = can('expenses.view') && (can('expenses.add') || can('expenses.add_business'));
  if (can('bookings.view') && (can('billing.record_payment') || can('bookings.billing'))) out.push('payment');
  if (exp && cats.some(function (c) { return c.agentFee && usable(c); })) out.push('income');
  if (exp && cats.some(function (c) { return !c.agentFee && usable(c); })) out.push('expense');
  if (can('deposits.view') && can('bookings.view')) out.push('refund');
  if (can('billing.manage_cash') || can('billing.record_payment') || can('expenses.view')) out.push('bankin');
  return out;
}
/* saved here, or still recorded in the other system */
function txSavedHere(k) {
  var m = B().mirror; if (!m) return true;
  return (m.writable || []).indexOf(txKind(k).coll) >= 0;
}

PAGES['transactions'] = {
  title: 'Transactions',
  search: [{ label: 'Transactions: record payment, staff income, expense, deposit refund, bank in', icon: 'arrows-exchange', run: function () { go('transactions'); } }],
  render: function (root, ctx) {
    var P = ctx.params, st = ctx.state, allowed = txAllowed(), m = B().mirror;
    var kind = txKind(P.type) ? P.type : null, info = kind ? txKind(kind) : null, notAllowed = kind && allowed.indexOf(kind) < 0;
    var tile = function (k) {
      var here = txSavedHere(k.kind), on = kind === k.kind;
      return '<button type="button" class="card tx-tile' + (on ? ' on' : '') + (here ? '' : ' away') + '" data-kind="' + k.kind + '" style="--c:var(--' + k.tone + '-rgb)"' + (on ? ' aria-pressed="true"' : '') + '>' +
        '<span class="tx-ic">' + i(k.icon) + '</span><span class="tx-t"><b>' + esc(k.label) + '</b><small>' + esc(here ? k.hint : 'Recorded in ' + (m.from || 'the other system') + ' for now') + '</small></span></button>';
    };
    var html = '<div class="pg-h"><div><h1>Transactions</h1><p>Record money in or out, all in one place.</p></div></div>';
    if (st.saved) html += UI.alert(st.saved, 'ok');
    if (!allowed.length) html += UI.alert('You have no access to record transactions. Ask an owner to switch it on in Team & access.', 'info');
    if ((!kind || !info.booking) && allowed.length) {
      html += '<div class="tx-step"><h4 class="tx-q">WHAT DO YOU WANT TO RECORD?</h4><div class="tx-grid">' + TX_KINDS.filter(function (k) { return allowed.indexOf(k.kind) >= 0; }).map(tile).join('') + '</div></div>';
    }
    if (notAllowed) html += UI.alert('You may not record ' + info.label.toLowerCase() + '. Pick another kind above.', 'warn');
    if (kind && info.booking && !notAllowed) {
      html += '<div class="tx-step"><div class="row between gap8"><button type="button" class="inv-link tx-back" data-kind="">' + i('arrow-left') + esc(info.label) + '</button>' +
        (kind === 'payment' ? UI.btn('Slips for several bookings', { kind: 'tonal', size: 'sm', icon: 'receipt-2', attrs: { 'data-several': '1' } }) : '') + '</div>' +
        '<h4 class="tx-q">WHICH BOOKING?</h4><div class="card tx-find"><div data-bkp="tx"></div><div class="tx-go" data-go></div></div></div>';
    }
    root.innerHTML = '<div class="tx">' + html + '</div>';
    var goBox = root.querySelector('[data-go]');
    var drawGo = function () {
      if (!goBox) return;
      var code = st.code;
      goBox.innerHTML = !code ? '' : kind === 'payment'
        ? '<div class="tx-two">' + UI.btn('Record payment', { icon: 'cash', attrs: { 'data-rec': code } }) + UI.btn('Upload slip', { kind: 'tonal', icon: 'upload', attrs: { 'data-slip': code } }) + '</div>'
        : UI.btn('Refund or adjust deposit', { icon: 'cash-banknote', attrs: { 'data-dep': code } });
    };
    var picker = root.querySelector('[data-bkp="tx"]');
    if (picker && typeof invBookingPicker === 'function') {
      st.code = st.kindOf === kind ? st.code : ''; st.kindOf = kind;
      invBookingPicker(picker, { label: 'Booking', dueToggle: kind === 'payment', value: st.code || '',
        emptyText: 'No booking found.',
        badge: kind === 'refund' && typeof depReceived === 'function' ? function (b) { var g = depReceived(b.code); return g > 0 ? { text: UI.fmt.money(g) + ' deposit', tone: 'info' } : { text: 'Deposit not recorded', tone: 'grey' }; } : undefined,
        onChange: function (c) { st.code = c; drawGo(); if (c && kind === 'refund') API.openDeposit(c); } });
      drawGo();
    }
    var open = function (k) {
      if (!txSavedHere(k)) { UI.toast(txKind(k).label + ' is still recorded in ' + (m.from || 'the other system') + ' for now. Bookings, payments, customers and tasks are saved here.', { tone: 'warn', ms: 7000 }); return; }
      st.saved = '';
      if (k === 'income' || k === 'expense') { API.addExpense({ only: k }); return; }
      if (k === 'bankin') { API.bankIn(); return; }
      st.code = ''; ctx.setParams({ type: k }); ctx.refresh();
    };
    UI.on(root, 'click', '[data-kind]', function (ev, el) { var k = el.getAttribute('data-kind'); if (!k) { st.code = ''; ctx.setParams({ type: null }); ctx.refresh(); return; } open(k); });
    UI.on(root, 'click', '[data-several]', function () { API.uploadSlips(); });
    UI.on(root, 'click', '[data-rec]', function (ev, el) { API.recordPayment(el.getAttribute('data-rec')); });
    UI.on(root, 'click', '[data-slip]', function (ev, el) { API.uploadSlips(); });
    UI.on(root, 'click', '[data-dep]', function (ev, el) { API.openDeposit(el.getAttribute('data-dep')); });
    /* opened with ?type=expense / income / bankin: that form opens once */
    if (kind && !info.booking && !notAllowed && !st.opened) { st.opened = kind; ctx.setParams({ type: null }); setTimeout(function () { open(kind); }, 30); }
  },
  onData: function (root, ctx, ev) { if (ev && (ev.coll === 'expenses' || ev.coll === 'payments' || ev.coll === 'bankIns')) { ctx.state.saved = ev.coll === 'expenses' ? 'Saved.' : ev.coll === 'payments' ? 'Payment recorded.' : 'Bank-in recorded.'; } }
};

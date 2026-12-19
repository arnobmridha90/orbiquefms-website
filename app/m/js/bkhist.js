/* Booking history (who changed what, when) for the phone app and the computer app, every company.
   The database writes one row per save of a booking (table booking_changes, migration 0009): who (staff member, the
   customer or the agent through the booking page, the sync with the company's previous system), when, the lines the app
   wrote in the booking's log, and each field before and after. This file loads a booking's rows when its history is shown
   (never at sign-in) and turns them into plain sentences. Older bookings also show their log lines from before the history
   existed. Without a cloud (the sample apps) it shows the booking's log only.
   BkHist.mount(el, opts): opts = { id: record id, log: booking.log, ctx }, ctx = {
     car(id) -> 'ABC 123', cust(id) -> name, staff(id) -> name, place(id) -> name, when(iso) -> text,
     money(n) -> 'RM 1.00', seeAmounts: bool, limit: number of items before "Show all" } */
(function (w) {
  var LOADERS = [];
  var BkHist = w.BkHist = {
    /* the signed-in app gives the loader: fn(recordId) -> Promise of rows (newest first) */
    setLoader: function (fn) { LOADERS = [fn]; },
    load: function (id) { return LOADERS[0] ? LOADERS[0](id) : Promise.resolve(null); },
    /* both signed-in apps: read the booking's rows (newest first); a problem shows the booking's log instead */
    useSupabase: function (sb, org) {
      BkHist.setLoader(function (id) {
        return sb.from('booking_changes').select('at,by_staff,by_name,by_kind,what,notes,changes').eq('org_id', org()).eq('booking_id', id)
          .order('at', { ascending: false }).order('id', { ascending: false }).limit(300)
          .then(function (r) { if (r.error) throw r.error; return r.data || []; });
      });
    }
  };

  var css = '.bh{padding:2px 0}.bh-it{position:relative;padding:8px 0 10px 18px;border-left:2px solid var(--line,#e3e6ea);margin-left:4px;font-size:13.5px;line-height:1.4}' +
    '.bh-it::before{content:"";position:absolute;left:-6px;top:12px;width:10px;height:10px;border-radius:50%;background:var(--card,#fff);border:2px solid var(--brand,#2563eb)}' +
    '.bh-it.bh-customer::before,.bh-it.bh-agent::before{border-color:#16a34a}.bh-it.bh-sync::before,.bh-it.bh-system::before,.bh-it.bh-old::before{border-color:#94a3b8}' +
    '.bh-t{font-weight:600}.bh-who{font-size:12px;color:var(--muted,#6b7280);margin-top:1px}.bh-who b{font-weight:600;color:inherit}' +
    '.bh-ch{list-style:none;margin:5px 0 0;padding:0;display:grid;gap:3px}.bh-ch li{font-size:12.5px;padding:4px 8px;border-radius:6px;background:var(--bh-bg,rgba(100,116,139,.08));overflow-wrap:anywhere}' +
    '.bh-k{color:var(--muted,#6b7280);margin-right:4px}.bh-o{text-decoration:line-through;opacity:.7}.bh-ar{margin:0 4px;opacity:.6}.bh-n{font-weight:600}' +
    '.bh-more{display:block;margin:6px 0 2px 4px;background:none;border:0;padding:6px 0;color:var(--brand,#2563eb);font:inherit;font-size:13px;font-weight:600;cursor:pointer}' +
    '.bh-wait,.bh-none{font-size:13px;color:var(--muted,#6b7280);padding:8px 0 8px 4px}.bh-tag{display:inline-block;font-size:11px;font-weight:600;padding:0 6px;border-radius:9px;margin-left:6px;vertical-align:1px;background:rgba(22,163,74,.12);color:#15803d}' +
    '.bh-tag.sync{background:rgba(100,116,139,.14);color:#475569}';
  function addCss() { if (document.getElementById('bh-css')) return; var s = document.createElement('style'); s.id = 'bh-css'; s.textContent = css; document.head.appendChild(s); }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  var LABEL = {
    start: 'Pick-up', end: 'Return', car: 'Car', cust: 'Customer', bookingStatus: 'Booking status', paymentStatus: 'Payment status',
    method: 'Payment method', note: 'Note', deliveryNote: 'Delivery note', pickKind: 'Pick-up', pickLoc: 'Pick-up place', pickNote: 'Pick-up note',
    retKind: 'Return', retLoc: 'Return place', retNote: 'Return note', submitted: 'Booking form signed', submittedAt: 'Signed at',
    signatureTyped: 'Typed signature', authoritySignature: 'Authority signature', actualEnd: 'Car came back', returnKm: 'Mileage at return',
    returnFuel: 'Fuel at return', refundNote: 'Refund note', refundPendingAt: 'Deposit refund waiting since', source: 'Booked through',
    placeUnknown: 'Place not known yet', assigned: 'Agents', summonsIds: 'Summons', cover: 'Damage cover', rates: 'Prices', docs: 'Customer papers',
    inspection: 'Inspection', code: 'Booking no.', otherFile: 'Other file', icCheck: 'ID check', cancelReason: 'Reason for cancelling',
    payments: 'Payments', filledByAdmin: 'Filled by staff', signature: 'Customer signature', leadId: 'From WhatsApp lead', quoteId: 'From quotation'
  };
  var RATE = { daily: 'Daily rate', hourly: 'Hourly rate', deposit: 'Deposit', delivery: 'Delivery charge', 'return': 'Return charge', discount: 'Discount', others: 'Others' };
  var DOCS = { icFront: 'IC or passport (front)', icBack: 'IC (back)', passport: 'Passport', licence: 'Driving licence', poa: 'Proof of address', other: 'Other papers' };
  var KIND = { our: 'At our location', place: 'At a set place', client: 'At the customer’s place' };
  var DATES = { start: 1, end: 1, actualEnd: 1, submittedAt: 1, refundPendingAt: 1 };

  function label(k) { return LABEL[k] || String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, function (c) { return c.toUpperCase(); }); }
  function fmt(k, v, c) {
    if (v == null || v === '' || v === false) return '';
    if (v === true) return 'Yes';
    if (DATES[k]) return c.when(v);
    if (k === 'car') return c.car(v);
    if (k === 'cust') return c.cust(v);
    if (k === 'pickLoc' || k === 'retLoc') return c.place(v);
    if (k === 'pickKind' || k === 'retKind') return KIND[v] || v;
    if (k === 'returnKm') return v + ' km';
    if (k === 'assigned' && Array.isArray(v)) return v.map(function (s) { return c.staff(s); }).join(', ');
    if (Array.isArray(v)) return v.length + (v.length === 1 ? ' item' : ' items');
    if (isObj(v)) return '';
    return String(v);
  }
  function line(lbl, o, n) {
    var oo = o ? '<span class="bh-o">' + esc(o) + '</span>' : '<span class="bh-o" style="text-decoration:none">empty</span>';
    return '<li><span class="bh-k">' + esc(lbl) + '</span>' + oo + '<span class="bh-ar">→</span><span class="bh-n">' + (n ? esc(n) : 'empty') + '</span></li>';
  }
  function said(txt) { return '<li>' + esc(txt) + '</li>'; }
  function payTotal(p) { return (p.items || []).reduce(function (a, i) { return a + (+i.amt || 0); }, 0); }
  function payText(p, c) { return (p.items || []).map(function (i) { return i.kind; }).filter(Boolean).join(', ') + ' ' + c.money(payTotal(p)) + (p.method ? ' · ' + p.method : ''); }
  function filesOf(v) { return Array.isArray(v) ? v.filter(Boolean).length : v ? 1 : 0; }

  /* one change -> list items */
  function describe(ch, c) {
    var k = ch.k, o = ch.o, n = ch.n, out = [];
    if (ch.big) return [said(label(k) + ' changed')];
    if (k === 'signature') return [said(!n ? 'Signature cleared: the customer must sign again' : o ? 'Customer signed again (new signature)' : 'Customer signed the booking form')];
    if (k === 'payments' && ch.items) {
      ch.items.forEach(function (it) {
        var a = it.o, b = it.n;
        if (!a && b && b.voided && /-r\d+$/.test(String(it.id || ''))) out.push(said('Old copy of a changed payment kept as void: ' + payText(b, c)));
        else if (!a && b) out.push(said('Payment added: ' + payText(b, c)));
        else if (a && !b) out.push(said('Payment removed: ' + payText(a, c)));
        else if (b.voided && !a.voided) out.push(said('Payment voided: ' + payText(a, c) + (b.voidReason ? ' (' + b.voidReason + ')' : '')));
        else if (!b.voided && a.voided) out.push(said('Payment brought back: ' + payText(b, c)));
        else if (b.editedAt && b.editedAt !== a.editedAt) {
          out.push(said('Payment changed' + (b.editReason ? ' (' + b.editReason + ')' : '') + ':'));
          if (payText(a, c) !== payText(b, c)) out.push(line('Payment', payText(a, c), payText(b, c)));
          if (a.at !== b.at && Math.abs(new Date(a.at) - new Date(b.at)) >= 60000) out.push(line('Received on', c.when(a.at), c.when(b.at)));
          if ((a.ref || '') !== (b.ref || '')) out.push(line('Reference', a.ref || '', b.ref || ''));
          if ((a.note || '') !== (b.note || '')) out.push(line('Payment note', a.note || '', b.note || ''));
          if (a.method === 'Cash' && b.method === 'Cash' && (a.cashTo || '') !== (b.cashTo || '')) out.push(line('Cash to', a.cashTo ? c.staff(a.cashTo) : '', b.cashTo ? c.staff(b.cashTo) : ''));
        }
        else if (payTotal(a) !== payTotal(b) || a.method !== b.method) out.push(line('Payment', payText(a, c), payText(b, c)));
        else if ((b.slips || []).length + (b.slip ? 1 : 0) > (a.slips || []).length + (a.slip ? 1 : 0)) out.push(said('Slip added to the payment of ' + c.money(payTotal(b))));
        else if (b.bankedAt && !a.bankedAt) out.push(said('Payment of ' + c.money(payTotal(b)) + ' marked as banked in'));
        else out.push(said('Payment of ' + c.money(payTotal(b)) + ' updated'));
      });
      return out;
    }
    if (ch.items) return [said(label(k) + ' changed')];
    if (k === 'rates') {
      if (!c.seeAmounts) return [said('Prices changed')];
      o = o || {}; n = n || {};
      Object.keys(RATE).forEach(function (r) { if ((+o[r] || 0) !== (+n[r] || 0)) out.push(line(RATE[r], c.money(+o[r] || 0), c.money(+n[r] || 0))); });
      return out.length ? out : [said('Prices changed')];
    }
    if (k === 'cover') {
      var cv = function (x) { return x ? (x.name || 'Cover') + (c.seeAmounts && +x.daily ? ' · ' + c.money(+x.daily) + ' a day' : '') : 'None'; };
      return [line('Damage cover', cv(o), cv(n))];
    }
    if (k === 'docs') {
      o = o || {}; n = n || {};
      Object.keys(DOCS).forEach(function (d) {
        var a = filesOf(o[d]), b = filesOf(n[d]);
        if (JSON.stringify(o[d] || null) === JSON.stringify(n[d] || null)) return;
        out.push(said(DOCS[d] + (b > a ? (a ? ' added (' + b + ' now)' : ' added') : b < a ? ' removed' : ' replaced')));
      });
      return out.length ? out : [said('Customer papers changed')];
    }
    if (k === 'inspection') {
      o = o || {}; n = n || {};
      var oa = o.agent || {}, na = n.agent || {}, oc = o.customer || {}, nc = n.customer || {};
      if (na.at && !oa.at) out.push(said('Agent handover check done' + (na.km ? ', odometer ' + na.km + ' km' : '')));
      if (nc.at && !oc.at) out.push(said('Customer sent ' + filesOf(nc.photos) + ' car photos'));
      if (!na.at && oa.at) out.push(said('Agent handover check cleared'));
      if (!nc.at && oc.at) out.push(said('Customer car photos cleared'));
      return out.length ? out : [said('Inspection updated')];
    }
    if (k === 'icCheck') return [said(n ? 'ID checked' + (n.label ? ': ' + n.label : '') : 'ID check removed')];
    if (k === 'summonsIds') { var sa = (o || []).length, sb = (n || []).length; return [said(sb > sa ? 'Summons linked to this booking' : 'Summons unlinked from this booking')]; }
    if (k === 'otherFile' || k === 'authoritySignature') return [said(label(k) + (n ? (o ? ' changed' : ' added') : ' removed'))];
    if (isObj(o) || isObj(n)) return [said(label(k) + ' changed')];
    return [line(label(k), fmt(k, o, c), fmt(k, n, c))];
  }

  function whoOf(r, c) {
    if (r.by_kind === 'staff') return '<b>' + esc(r.by_name || (r.by_staff && c.staff(r.by_staff)) || 'A team member') + '</b>';
    if (r.by_kind === 'customer') return '<b>Customer</b> on the booking link<span class="bh-tag">Customer</span>';
    if (r.by_kind === 'agent') return '<b>Agent</b> on the handover link<span class="bh-tag">Link</span>';
    if (r.by_kind === 'sync') return '<b>Synced</b> from ' + esc(r.by_name || 'the previous system') + '<span class="bh-tag sync">Sync</span>';
    return '<b>FMS</b>';
  }
  var ORDER = ['bookingStatus', 'paymentStatus', 'start', 'end', 'car', 'cust', 'payments', 'rates', 'cover'];
  function rowHtml(r, c) {
    var chs = (r.changes || []).slice().sort(function (a, b) { var x = ORDER.indexOf(a.k), y = ORDER.indexOf(b.k); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y); });
    var notes = (r.notes || []).filter(Boolean);
    var title = r.what === 'created' ? (notes.shift() || 'Booking made') : r.what === 'deleted' ? 'Booking deleted' : r.what === 'restored' ? 'Booking brought back' :
      notes.length ? notes.shift() : chs.length === 1 && chs[0].k === 'signature' ? 'Signature' : 'Changed ' + chs.map(function (x) { return label(x.k).toLowerCase(); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 3).join(', ') + (chs.length > 3 ? ' and more' : '');
    var items = notes.map(said);
    /* the booking page already wrote what the customer or agent did (title): its signature/photos lines would repeat it */
    var said0 = (r.notes || []).length && (r.by_kind === 'customer' || r.by_kind === 'agent');
    chs.forEach(function (ch) { if (said0 && (ch.k === 'signature' || ch.k === 'inspection')) return; items = items.concat(describe(ch, c)); });
    return '<div class="bh-it bh-' + esc(r.by_kind) + '"><div class="bh-t">' + esc(title) + '</div><div class="bh-who">' + whoOf(r, c) + ' · ' + esc(c.when(r.at)) + '</div>' +
      (items.length ? '<ul class="bh-ch">' + items.join('') + '</ul>' : '') + '</div>';
  }
  function oldHtml(l, c) {
    return '<div class="bh-it bh-old"><div class="bh-t">' + esc(l.text) + '</div><div class="bh-who"><b>' + esc((l.by && c.staff(l.by)) || l.byName || 'System') + '</b> · ' + esc(c.when(l.at)) + '</div></div>';
  }

  /* rows (newest first) + the booking's log lines from before the first row */
  function html(rows, log, c, all) {
    var first = rows && rows.length ? rows[rows.length - 1].at : null, t0 = first ? new Date(first).getTime() - 1000 : Infinity;
    var old = (log || []).filter(function (l) { return l && l.text && (!rows || !l.at || new Date(l.at).getTime() < t0); }).slice().reverse();
    var list = (rows || []).map(function (r) { return rowHtml(r, c); }).concat(old.map(function (l) { return oldHtml(l, c); }));
    if (!list.length) return '<div class="bh-none">Nothing yet</div>';
    var lim = c.limit || 6;
    return '<div class="bh">' + (all || list.length <= lim ? list.join('') : list.slice(0, lim).join('') + '<button type="button" class="bh-more" data-bh-all>Show all ' + list.length + ' changes</button>') + '</div>';
  }

  BkHist.html = html;
  BkHist.mount = function (el, o) {
    if (!el) return; addCss();
    var c = o.ctx, rows = null, all = false;
    function draw() { el.innerHTML = html(rows, o.log, c, all); var b = el.querySelector('[data-bh-all]'); if (b) b.onclick = function () { all = true; draw(); }; }
    el.innerHTML = LOADERS[0] ? '<div class="bh-wait">Loading the history…</div>' : '';
    if (!LOADERS[0]) { draw(); return; }
    BkHist.load(o.id).then(function (r) { rows = r || null; draw(); }).catch(function () { rows = null; draw(); });
  };
})(window);

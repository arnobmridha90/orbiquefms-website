/* ---------------- INVOICES AND RECEIPTS (M3 builder owns this file) ----------------
   Data: the records Ventura's own system keeps (see the comment at the top of Docs below). bill-doc.js draws them.
   API: Docs.open(bookingId), Docs.addToReceipt(b, p), Docs.dropPayment(b, p), Docs.receiptOf(b), Docs.invoiceOf(b), Docs.previewReceipt(r), Docs.previewInvoice(inv),
        Docs.sendWa(kind, id). Route #invoices (Invoices / Receipts / Payments). */

/* ---------- small shared helpers (payments.js uses them too) ---------- */
function billNo(list, prefix, at) {
  var y = new Date(at || Date.now()).getFullYear(), head = prefix + '-' + y + '-', top = 0;
  (list || []).forEach(function (r) { if (r.no && r.no.indexOf(head) === 0) { var n = parseInt(r.no.slice(head.length), 10); if (n > top) top = n; } });
  return head + pad(top + 1, 5);
}
function billLink(doc) { return (B().site || '') + '/doc/' + (doc.token || doc.id); }
function kindShort(k) { return { 'Security deposit': 'Deposit', 'Rental payment': 'Rent', 'Delivery charge': 'Delivery', 'Return charge': 'Return', 'Damage coverage': 'Damage cover', 'Extension payment': 'Extension', 'Other payment': 'Other' }[k] || k; }
function payMethodText(p) {
  if (!p) return '';
  if (p.method === 'Deposit adjustment') { var o = p.depositOf && bk(p.depositOf); return 'From the deposit' + (o ? ' of ' + o.code : ''); }
  if (p.method === 'Cash') return p.cdm ? 'Cash deposit (bank machine)' : 'Cash' + (p.cashTo ? ' to ' + who(p.cashTo) : '');
  if (p.method === 'Card') return 'Card' + (p.afterCharge != null ? ', ' + rm(p.afterCharge) + ' after charge' : '');
  return 'Transfer';
}
function slipsOf(p) { if (!p) return []; if (p.slips && p.slips.length) return p.slips; return p.slip ? [{ src: p.slip, hash: p.slipHash, at: p.at, by: p.by }] : []; }
function sentText(s) { return s ? 'Last sent: ' + s.ch + ', ' + dShort(s.at) + ' ' + hm(s.at) + (s.by ? ' by ' + firstName(who(s.by)) : '') : 'Not sent yet'; }

var Docs = (function () {
  /* Invoices and receipts are the records Ventura's own system keeps (billing/models.py), drawn by bill-doc.js exactly as Ventura
     prints them; only the logo and the brand colours are the company's own (Settings > Brand colours).
     receipt: {id, no, at, by, booking, bookingRef, to, car, start, end, company, footer, lines [{kind, amount, method, paid_at, reference,
              payment_id, description, position}], text, amt, method, paidAt, ref, payment, sent, voided...}. One booking, one receipt.
     invoice: {id, no, at, by, booking, bookingRef, to, car, start, end, lines [{text, qty, unit, amt}], subtotal, tax {amt, name, rate},
              charges, deposit, payable, notes, company, footer, status, sent, updatedAt, voided...}. One live invoice per booking.
     A company copied from another system (Ventura while its sync runs) gets its receipts from that system: every payment saved here is
     written there with "issue receipt" and the receipt comes back in a few minutes, so this app does not make receipts for it.
     Older records of the demo (receipt lines = payment ids, invoice lines {text, sub, amt}) are still read. */
  function elsewhere() { return !!window.FMS_MIRROR; }
  function elsewhereName() { return (window.FMS_MIRROR && window.FMS_MIRROR.from) || 'the company’s own system'; }
  function legacyR(r) { return (r.lines || []).some(function (l) { return !l || typeof l !== 'object'; }); }
  function legacyI(inv) { return inv.payable == null && inv.subtotal == null; }
  function invoiceOf(b) { return (S.invoices || []).filter(function (x) { return x.booking === b.id && !x.voided; })[0] || null; }
  function receiptOf(b) { return (S.receipts || []).filter(function (x) { return x.booking === b.id && !x.voided && x.kind !== 'summons'; })[0] || null; }
  function invTotal(inv) { return inv.payable != null ? +inv.payable : +inv.total || 0; }
  function invCharges(inv) { return +inv.charges || 0; }
  /* does receipt r list payment p? By its id (Ventura's own payments are 'p' + their number here), else by the time and amount
     (a payment made in this app has another number in the other system) */
  function covers(r, p) {
    if (!r || !p) return false;
    if (legacyR(r)) return r.lines.indexOf(p.id) >= 0;
    var amts = (p.items || []).map(function (i) { return Math.round((+i.amt || 0) * 100); }), t = new Date(p.at).getTime();
    return (r.lines || []).some(function (l) {
      var id = l.payment_id == null ? '' : String(l.payment_id);
      if (id && (id === String(p.id) || 'p' + id === String(p.id))) return true;
      return Math.abs(new Date(l.paid_at).getTime() - t) < 120000 && amts.indexOf(Math.round((+l.amount || 0) * 100)) >= 0;
    });
  }
  function paysOfReceipt(r) { var b = bk(r.booking); if (!b) return []; return (b.payments || []).filter(function (p) { return covers(r, p); }); }
  function receiptOfPayment(b, p) {
    var all = (S.receipts || []).filter(function (r) { return r.booking === b.id && covers(r, p); }).sort(function (x, y) { return (x.voided ? 1 : 0) - (y.voided ? 1 : 0); });
    return all[0] || null;
  }
  function fromDep(p) { return p.method === 'Deposit adjustment'; }
  function receiptTotal(r) {
    if (!legacyR(r)) return +r.amt || 0;
    return paysOfReceipt(r).filter(function (p) { return !p.voided && !fromDep(p); }).reduce(function (s, p) { return s + payTotal(p); }, 0);
  }
  /* a receipt the customer already has whose amount changed after it was sent: {was, now} or null */
  function receiptChanged(r) {
    if (!r || r.voided || !r.sent || !r.sent.at || r.sent.total == null) return null;
    var now = receiptTotal(r);
    return Math.abs(+r.sent.total - now) >= 0.005 ? { was: +r.sent.total, now: now } : null;
  }
  function noReceipt(b) {
    if (elsewhere()) return [];
    var live = (S.receipts || []).filter(function (r) { return r.booking === b.id && !r.voided && r.kind !== 'summons'; });
    return activePays(b).filter(function (p) { return !live.some(function (r) { return covers(r, p); }); });
  }
  function xOf(b) { return { id: b.id, code: b.code, cust: cust(b.cust), car: car(b.car), start: b.start, end: b.end, pays: b.payments || [], deposit: calcBooking(b).deposit }; }

  /* receipt bookkeeping, called by payments.js: the booking's one receipt lists every live payment (Ventura's _fill_receipt) */
  function addToReceipt(b, p) {
    if (elsewhere()) return null;
    S.receipts = S.receipts || [];
    var r = receiptOf(b), made = false;
    if (!r) { r = { id: uid(), no: billNo(S.receipts, B().receiptPrefix || 'RCP', p.at), at: BillDoc.myIso(new Date()), by: S.me }; S.receipts.unshift(r); made = true; }
    BillDoc.fillReceipt(r, xOf(b), B());
    activePays(b).forEach(function (q) { if (covers(r, q)) q.receiptNo = r.no; });
    return { receipt: r, made: made };
  }
  function dropPayment(b, p) {
    if (elsewhere()) return null;
    var r = (S.receipts || []).filter(function (x) { return !x.voided && x.booking === b.id && x.kind !== 'summons' && covers(x, p); })[0];
    if (!r) return null;
    BillDoc.fillReceipt(r, xOf(b), B());
    if (!(r.lines || []).length) { r.voided = true; r.voidReason = 'All its payments were voided'; r.voidedAt = BillDoc.myIso(new Date()); r.voidedBy = S.me; return { receipt: r, voided: true }; }
    return { receipt: r, voided: false };
  }

  /* ---------- the invoice lines of the booking as it is now, in Ventura's words (billing/builders.py) ---------- */
  function invoiceDraft(b) {
    var m = calcBooking(b), r = b.rates || {}, lines = [], secs = Math.max(0, (new Date(b.end) - new Date(b.start)) / 1000), days = 0, hours = secs / 3600;
    if (secs >= 86400) { days = Math.floor(secs / 86400); hours = (secs % 86400) / 3600; }
    var parts = [];
    if (days) parts.push(BillDoc.countText(days, 'day') + ' x ' + rm(r.daily));
    if (hours > 0) parts.push(BillDoc.countText(Math.round(hours * 100) / 100, 'hour') + ' x ' + rm(r.hourly));
    var text = parts.length ? 'Car rental: ' + parts.join(' + ') : 'Car rental', exact = (+r.daily || 0) * days + (+r.hourly || 0) * hours;
    if (parts.length && Math.abs(exact - m.rent) >= 0.005) text += ' (rounded to the nearest RM)';
    lines.push({ text: text, amt: m.rent });
    if (m.coverTotal > 0) lines.push({ text: 'Damage cover: ' + ((b.cover && b.cover.name) || 'Damage cover') + ' (' + BillDoc.countText(m.coverDays, 'day') + ' x ' + rm(b.cover.daily) + ')', amt: m.coverTotal });
    if (m.delivery > 0) lines.push({ text: 'Delivery charge', amt: m.delivery });
    if (m['return'] > 0) lines.push({ text: 'Return charge', amt: m['return'] });
    if (m.others > 0) lines.push({ text: 'Other charges', amt: m.others });
    if (m.discount > 0) lines.push({ text: 'Discount', amt: -m.discount });
    var rec = BillDoc.invoiceRecord({}, xOf(b), lines, B());
    return { lines: rec.lines, subtotal: rec.subtotal, tax: rec.tax, charges: rec.charges, deposit: rec.deposit, total: rec.payable, payable: rec.payable };
  }
  function changedSince(inv, b) { var d = invoiceDraft(b); return Math.abs(invCharges(inv) - d.charges) >= 0.005 || Math.abs((+inv.deposit || 0) - d.deposit) >= 0.005 ? d : null; }

  /* ---------- drawing (bill-doc.js) ---------- */
  function rawOf(kind, doc) {
    var b = bk(doc.booking) || {};
    if (kind === 'invoice' && legacyI(doc)) {
      var x = Object.assign({}, doc);
      BillDoc.invoiceRecord(x, xOf(b), (doc.lines || []).map(function (l) { return { text: l.text + (l.sub ? ': ' + l.sub : ''), amt: l.amt }; }), B());
      x.at = doc.updatedAt || doc.at; x.notes = doc.note || ''; return x;
    }
    if (kind === 'receipt' && legacyR(doc)) {
      var y = Object.assign({}, doc), xb = xOf(b); xb.pays = paysOfReceipt(doc);
      return BillDoc.fillReceipt(y, xb, B());
    }
    return doc;
  }
  function brandOpts() {
    var idt = (typeof COMPANIES !== 'undefined' && COMPANIES[CO]) || {}, st = S.settings || {}, b = B();
    return { name: idt.name || b.name, primary: idt.primary || b.primary, dark: idt.dark || b.dark, logo: idt.logo || null, own: st.logo || null,
      url: window.FMS_FILE_URL || function (x) { var u = typeof imgSrc === 'function' ? imgSrc(x) : x; return Promise.resolve(/^data:image\/gif/.test(u || '') ? null : u); } };
  }
  function input(kind, doc, brand) {
    var b = bk(doc.booking) || {}, st = B();
    return BillDoc.fromRecord(kind, rawOf(kind, doc), { brand: brand, company: BillDoc.snapshot(st), bookingRef: b.code || '', invoiceFooter: st.invoiceFooter || '', receiptFooter: st.receiptFooter || '',
      payments: kind === 'invoice' ? BillDoc.invoicePayments(b.payments || []) : null });
  }
  function prep(wantPdf) { return BillDoc.ready(brandOpts(), wantPdf, '/m/js/'); }
  function fileName(doc) { return String(doc.no || 'document').replace(/[^\w\-]+/g, '_') + '.pdf'; }
  function pdfFile(kind, doc) {
    return prep(true).then(function (k) {
      var bytes = BillDoc.pdf(input(kind, doc, k.brand), k.jsPDF, k.fonts), blob = new Blob([bytes], { type: 'application/pdf' }), file = null;
      try { file = new File([blob], fileName(doc), { type: 'application/pdf' }); } catch (e) {}
      return { blob: blob, file: file };
    });
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function shareText(kind, doc) {
    var b = bk(doc.booking) || {}, cu = cust(b.cust), word = kind === 'invoice' ? 'your invoice' : 'your payment receipt';
    return 'Hi ' + callName(cu.name) + ', here is ' + word + ' ' + doc.no + ' from ' + B().name + '.';
  }
  function docBy(kind, id) { return byId(kind === 'invoice' ? S.invoices : S.receipts, id); }
  function kindOf(doc) { return (S.invoices || []).indexOf(doc) >= 0 ? 'invoice' : 'receipt'; }
  function markSent(doc, ch) {
    var kind = kindOf(doc);
    doc.sent = { ch: ch, at: new Date().toISOString(), by: S.me, total: kind === 'invoice' ? invTotal(doc) : receiptTotal(doc) };
    var b = bk(doc.booking); if (b) bLog(b, (kind === 'invoice' ? 'Invoice ' : 'Receipt ') + doc.no + ' sent (' + ch + ')'); save();
  }
  /* share the PDF (WhatsApp, email... from the phone's share sheet); where files cannot be shared (most computers) the PDF is
     saved and WhatsApp opens with the message, to attach it there */
  function sharePdf(kind, doc, p, viaWa) {
    var b = bk(doc.booking) || {}, cu = cust(b.cust), text = shareText(kind, doc);
    if (p.file && navigator.canShare && navigator.canShare({ files: [p.file] })) {
      return navigator.share({ files: [p.file], title: doc.no, text: text }).then(function () { markSent(doc, viaWa ? 'WhatsApp' : 'Shared PDF'); }, function () {});
    }
    saveBlob(p.blob, fileName(doc));
    if (viaWa && cu.phone) { Share.wa(cu.phone, text + '\n\n(The PDF is attached.)'); markSent(doc, 'WhatsApp'); say('The PDF is saved. Attach it in WhatsApp.'); }
    else say('The PDF is saved');
    return Promise.resolve();
  }
  function blocked(doc) {
    if (doc.voided) { say('This document is void and cannot be sent'); return true; }
    if (!can('billing.send')) { say('Ask the owner for Send invoices access'); return true; }
    return false;
  }
  /* the preview: the document as it prints, with Send on WhatsApp, Share PDF and Download PDF. The PDF is made while it is shown, so
     sharing starts at once from the tap (phones only share straight after a tap) */
  function preview(kind, doc) {
    if (!doc) return;
    var b = bk(doc.booking) || {}, cu = cust(b.cust), pdf = null, ok = !doc.voided && can('billing.send');
    var sh = sheet(sheetHead((kind === 'invoice' ? 'Invoice ' : 'Receipt ') + doc.no, (b.code ? b.code + ' · ' : '') + (cu.name || '')) +
      '<div class="qt-paper bill-paper noswipe" id="bdPaper"><div class="bill-wait">' + I('file') + 'Making the document…</div></div><p class="hint qt-hint">Tap the page to zoom in. Tap again to fit.</p>' +
      '<div class="sheet-foot">' + (ok && cu.phone ? '<button type="button" class="btn big" id="bdWa" disabled>' + I('wa') + 'Send on WhatsApp</button>' : '') +
      '<div class="btnrow"><button type="button" class="btn ghost" id="bdDl" disabled>' + I('install') + 'Download PDF</button>' + (ok ? '<button type="button" class="btn ghost" id="bdSh" disabled>' + I('share') + 'Share PDF</button>' : '') + '</div>' +
      '<div class="tiny muted dc-sent">' + esc(doc.voided ? 'Void: ' + (doc.voidReason || '') : sentText(doc.sent)) + '</div></div>', null, { full: true, stack: true, cls: 'bill-sheet' });
    var paper = $('#bdPaper', sh);
    prep(true).then(function (k) {
      if (!document.body.contains(paper)) return;
      var inp = input(kind, doc, k.brand);
      paper.innerHTML = BillDoc.svg(inp);
      var bytes = BillDoc.pdf(inp, k.jsPDF, k.fonts), blob = new Blob([bytes], { type: 'application/pdf' }), file = null;
      try { file = new File([blob], fileName(doc), { type: 'application/pdf' }); } catch (e) {}
      pdf = { blob: blob, file: file };
      $$('#bdWa,#bdDl,#bdSh', sh).forEach(function (x) { x.disabled = false; });
    }).catch(function (e) { console.error(e); paper.innerHTML = '<div class="bill-wait">The document could not be made. Check the connection and try again.</div>'; });
    paper.onclick = function (e) { var r = paper.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top + paper.scrollTop) / paper.scrollHeight; paper.classList.toggle('zoom'); if (paper.classList.contains('zoom')) { paper.scrollLeft = Math.max(0, fx * paper.scrollWidth - paper.clientWidth / 2); paper.scrollTop = Math.max(0, fy * paper.scrollHeight - paper.clientHeight / 2); } };
    var wa = $('#bdWa', sh); if (wa) wa.onclick = function () { if (pdf && !blocked(doc)) sharePdf(kind, doc, pdf, true).then(redrawSent); };
    var shb = $('#bdSh', sh); if (shb) shb.onclick = function () { if (pdf && !blocked(doc)) sharePdf(kind, doc, pdf, false).then(redrawSent); };
    $('#bdDl', sh).onclick = function () { if (!pdf) return; saveBlob(pdf.blob, fileName(doc)); if (b.id) audit('Downloaded ' + doc.no, { booking: b.id }); save(); };
    function redrawSent() { var t = $('.dc-sent', sh); if (t) t.textContent = sentText(doc.sent); }
    return sh;
  }
  function previewInvoice(inv) { return preview('invoice', inv); }
  function previewReceipt(r) { return preview('receipt', r); }
  function sendWa(kind, id) { var doc = docBy(kind, id); if (!doc || blocked(doc)) return; preview(kind, doc); }
  function shareDoc(kind, id) { var doc = docBy(kind, id); if (!doc || blocked(doc)) return; pdfFile(kind, doc).then(function (p) { return sharePdf(kind, doc, p, false); }, function () { say('The PDF could not be made. Check the connection and try again.'); }); }
  function downloadDoc(kind, id) {
    var doc = docBy(kind, id); if (!doc) return;
    say('Making ' + fileName(doc) + '…');
    pdfFile(kind, doc).then(function (p) { saveBlob(p.blob, fileName(doc)); var b = bk(doc.booking); if (b) audit('Downloaded ' + doc.no, { booking: b.id }); save(); }, function () { say('The PDF could not be made. Check the connection and try again.'); });
  }

  /* ---------- the sheet of one booking ---------- */
  function sendRow(kind, doc) {
    if (doc.voided) return '';
    return '<div class="dc-send">' + (can('billing.send') ? '<button type="button" class="btn sm" data-act="wa" data-k="' + kind + '" data-id="' + doc.id + '">' + I('wa') + 'Send on WhatsApp</button>' : '') +
      '<button type="button" class="btn sm ghost" data-act="share" data-k="' + kind + '" data-id="' + doc.id + '" aria-label="Share">' + I('share') + 'Share</button>' +
      '<button type="button" class="btn sm ghost" data-act="dl" data-k="' + kind + '" data-id="' + doc.id + '" aria-label="Download">' + I('install') + '</button></div>' +
      '<div class="tiny muted dc-sent">' + esc(sentText(doc.sent)) + '</div>';
  }
  function body(b) {
    var inv = invoiceOf(b), oldInv = (S.invoices || []).filter(function (x) { return x.booking === b.id && x.voided; }), h = '';
    h += '<div class="sec"><h2>Invoice</h2></div><div class="card dc-card">';
    if (inv) {
      var ch = changedSince(inv, b);
      h += '<button type="button" class="dc-doc" data-act="view" data-k="invoice" data-id="' + inv.id + '">' + I('file') + '<span class="grow"><b>Preview ' + esc(inv.no) + '</b><small>Made ' + esc(dFull(inv.at)) + (inv.updatedAt ? ', updated ' + esc(dShort(inv.updatedAt)) : '') + (inv.by ? ' by ' + esc(firstName(who(inv.by))) : '') + (+inv.deposit ? ' · includes ' + rm(inv.deposit) + ' deposit' : '') + '</small></span><span class="money">' + rm(invTotal(inv)) + '</span></button>';
      if (ch) h += '<div class="banner amber dc-changed">' + I('warn') + '<div class="grow">The booking changed since ' + esc(inv.no) + ': <b class="nowrap">' + rm(invCharges(inv)) + '</b> to <b class="nowrap">' + rm(ch.charges) + '</b>' +
        (can('billing.issue_invoice') ? '<button type="button" class="btn sm" data-act="regen" data-id="' + inv.id + '">Update the invoice</button>' : '') + '</div></div>';
      h += sendRow('invoice', inv);
      if (can('billing.void')) h += '<button type="button" class="btn link red dc-void" data-act="void" data-k="invoice" data-id="' + inv.id + '">Void invoice</button>';
    } else {
      h += '<div class="dc-none">' + I('file') + '<div class="grow"><b>No invoice yet</b><small>It lists the rent and charges of this booking</small></div></div>' +
        (b.bookingStatus === 'Cancelled' ? '' : can('billing.issue_invoice') ? '<button type="button" class="btn" data-act="gen">' + I('plus', 2.2) + 'Generate invoice</button>' : '<div class="small muted dc-pad">Ask the owner for Make invoices access</div>');
    }
    if (oldInv.length) h += '<div class="dc-old">' + oldInv.map(function (x) { return '<button type="button" data-act="view" data-k="invoice" data-id="' + x.id + '"><s>' + esc(x.no) + '</s> voided: ' + esc(x.voidReason || '') + '</button>'; }).join('') + '</div>';
    h += '</div>';
    var recs = (S.receipts || []).filter(function (x) { return x.booking === b.id; }).sort(function (x, y) { return (x.voided ? 1 : 0) - (y.voided ? 1 : 0) || new Date(y.at) - new Date(x.at); }), missing = noReceipt(b);
    var waiting = elsewhere() && !receiptOf(b) && activePays(b).length;
    h += '<div class="sec"><h2>Receipts</h2></div><div class="card dc-card">';
    if (!recs.length) h += '<div class="dc-none">' + I('receipt') + '<div class="grow"><b>No receipts yet</b><small>' + (waiting ? 'The receipt is being made in ' + esc(elsewhereName()) + ' and shows here in a few minutes' : 'The first payment recorded makes the receipt') + '</small></div></div>';
    recs.forEach(function (r) {
      var n = legacyR(r) ? paysOfReceipt(r).filter(function (p) { return !p.voided; }).length : (r.lines || []).length;
      h += '<button type="button" class="dc-doc' + (r.voided ? ' void' : '') + '" data-act="view" data-k="receipt" data-id="' + r.id + '">' + I('receipt') + '<span class="grow"><b>' + esc(r.no) + (r.voided ? ' · voided' : '') + '</b><small>' + (r.voided ? esc(r.voidReason || '') : n + ' line' + (n === 1 ? '' : 's') + ' · made ' + esc(dShort(r.at))) + '</small></span><span class="money">' + rm(receiptTotal(r)) + '</span></button>';
      var rch = receiptChanged(r);
      if (rch) h += '<div class="banner amber dc-changed">' + I('warn') + '<div class="grow"><b>Changed since it was sent:</b> <b class="nowrap">' + rm(rch.was) + '</b> to <b class="nowrap">' + rm(rch.now) + '</b>. The customer has the old one.' +
        (can('billing.send') ? '<button type="button" class="btn sm" data-act="wa" data-k="receipt" data-id="' + r.id + '">' + I('wa') + 'Send the new receipt</button>' : '') + '</div></div>';
      if (!r.voided) h += sendRow('receipt', r) + (can('billing.void') && !elsewhere() ? '<button type="button" class="btn link red dc-void" data-act="void" data-k="receipt" data-id="' + r.id + '">Void receipt</button>' : '');
    });
    if (missing.length) {
      h += '<div class="banner blue dc-miss">' + I('info') + '<div class="grow">' + missing.length + ' payment' + (missing.length === 1 ? ' is' : 's are') + ' not on the receipt yet (' + rm(missing.reduce(function (s, p) { return s + payTotal(p); }, 0)) + ')' +
        (can('billing.issue_receipt') ? '<button type="button" class="btn sm" data-act="mkrcp">' + (receiptOf(b) ? 'Update the receipt' : 'Create receipt') + '</button>' : '') + '</div></div>';
    }
    h += '</div>';
    if (b.paymentStatus === 'Deposit Refunded') h += '<div class="sec"><h2>Deposit</h2></div><div class="card dc-card"><button type="button" class="dc-doc" data-act="dep">' + I('shield') + '<span class="grow"><b>Deposit statement</b><small>What was received, kept and returned</small></span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 5l7 7-7 7"/></svg></button></div>';
    return h;
  }
  function open(bookingId) {
    var b = bk(bookingId); if (!b) { say('This booking is not here any more'); return; }
    if (!can('billing.view')) { sheet(sheetHead('Invoice and receipts', b.code) + noAccess('billing.view')); return; }
    var sh = sheet(sheetHead('Invoice and receipts', b.code + ' · ' + cust(b.cust).name) + '<div class="dc-body"></div>', null, { cls: 'dc-sheet' });
    prep(false).catch(function () {}); /* fonts and logo ready before a preview is opened */
    var draw = function () { $('.dc-body', sh).innerHTML = body(b); wire(); };
    var wire = function () {
      $$('[data-act]', sh).forEach(function (el) {
        el.onclick = function () {
          var a = el.dataset.act, k = el.dataset.k, id = el.dataset.id;
          if (a === 'view') preview(k, docBy(k, id));
          else if (a === 'wa') sendWa(k, id);
          else if (a === 'share') { shareDoc(k, id); setTimeout(draw, 600); }
          else if (a === 'dl') downloadDoc(k, id);
          else if (a === 'gen') generate(b, null, draw);
          else if (a === 'regen') generate(b, byId(S.invoices, id), draw);
          else if (a === 'void') voidDoc(k, id, draw);
          else if (a === 'mkrcp') { var miss = noReceipt(b), res = miss.length ? addToReceipt(b, miss[0]) : null; if (res) { bLog(b, 'Receipt ' + res.receipt.no + (res.made ? ' created' : ' updated') + ' for ' + miss.length + ' payment' + (miss.length === 1 ? '' : 's')); save(); say('Receipt ' + res.receipt.no + ' is ready'); } draw(); rerender(); }
          else if (a === 'dep') depositStatement(b);
        };
      });
    };
    draw();
    return sh;
  }
  function rerender() { if (route().name === 'booking' || route().name === 'invoices') render(false, true); }

  /* generate or update the invoice: the lines first, then the record (Ventura's issue_invoice; an update keeps the number) */
  function generate(b, existing, done) {
    if (!can('billing.issue_invoice')) { say('Ask the owner for Make invoices access'); return; }
    var cu = cust(b.cust), d = invoiceDraft(b), c = car(b.car) || {};
    if (!cu.name || cu.name === 'Unknown customer') { say('Add the customer’s name to the booking before making an invoice'); return; }
    if (d.subtotal < 0) { say('The discount is larger than the charges. Check the booking’s amounts.'); return; }
    var no = existing ? existing.no : billNo(S.invoices, B().invoicePrefix || 'INV');
    var rows = d.lines.map(function (l) { return '<div class="iv-line"><div class="grow">' + esc(l.text) + '</div><div class="money">' + rm(l.amt) + '</div></div>'; }).join('');
    sheet(sheetHead(existing ? 'Update the invoice' : 'Generate invoice', no + ' · ' + cu.name) +
      (existing ? '<div class="banner amber">' + I('info') + '<div>' + esc(existing.no) + ' says <b>' + rm(invCharges(existing)) + '</b>, but the booking now comes to <b>' + rm(d.charges) + '</b>. The number stays ' + esc(existing.no) + '.</div></div>' : '') +
      '<div class="small muted iv-for">' + esc((c.make || '') + ' ' + (c.model || '') + ' (' + (c.plate || '') + ') · ' + dShort(b.start) + ' to ' + dShort(b.end)) + '</div>' +
      '<div class="card iv-lines">' + rows +
      (d.tax.amt ? '<div class="iv-line"><div class="grow">' + esc(d.tax.name) + ' (' + d.tax.rate + '%)</div><div class="money">' + rm(d.tax.amt) + '</div></div>' : '') +
      '<div class="iv-line tot"><div class="grow">Total charges</div><div class="money">' + rm(d.charges) + '</div></div>' +
      (d.deposit ? '<div class="iv-line"><div class="grow">Security deposit (refundable)<small>Not a rental charge</small></div><div class="money">' + rm(d.deposit) + '</div></div>' : '') +
      '<div class="iv-line big"><div class="grow">Total payable</div><div class="money">' + rm(d.payable) + '</div></div></div>' +
      '<label class="field"><span>Notes on the invoice (optional)</span><textarea class="inp" id="ivnote" rows="2" maxlength="500" placeholder="For example: thank you for renting with us">' + esc(existing ? existing.notes || existing.note || '' : '') + '</textarea></label>' +
      '<div class="sheet-foot"><button type="button" class="btn" id="ivgo">' + I('check', 2.4) + (existing ? 'Update ' + esc(existing.no) : 'Create invoice') + '</button></div>', function (sh) {
        $('#ivgo', sh).onclick = function () {
          var note = $('#ivnote', sh).value.trim(), inv;
          S.invoices = S.invoices || [];
          if (existing) { inv = existing; inv.updatedAt = BillDoc.myIso(new Date()); bLog(b, 'Invoice ' + inv.no + ' updated: ' + rm(invCharges(inv)) + ' to ' + rm(d.charges)); }
          else { if (invoiceOf(b)) { say('This booking already has an invoice'); closeSheet(); return; } inv = { id: uid(), no: no, at: BillDoc.myIso(new Date()), by: S.me }; S.invoices.unshift(inv); bLog(b, 'Invoice ' + inv.no + ' created (' + rm(d.charges) + ')'); }
          delete inv.total; delete inv.note;
          BillDoc.invoiceRecord(inv, xOf(b), d.lines, B()); inv.notes = note;
          save(); closeSheet(); say('Invoice ' + inv.no + (existing ? ' now shows the booking as it is today' : ' is ready')); if (done) done(); rerender();
          later(function () { previewInvoice(inv); }, 320);
        };
      }, { stack: true, full: true });
  }

  function voidDoc(kind, id, done) {
    var doc = docBy(kind, id); if (!doc) return;
    if (!can('billing.void')) { say('Ask the owner for Void payments access'); return; }
    var word = kind === 'invoice' ? 'invoice' : 'receipt';
    sheet('<div class="confirm"><div class="confirm-ic danger">' + I('warn', 2) + '</div><h3>Void ' + esc(doc.no) + '?</h3><p class="lead">It stays on record, marked VOID, and cannot be sent again. ' +
      (kind === 'invoice' ? 'You can make a new invoice for the booking afterwards.' : 'The payments stay recorded. You can make a fresh receipt for them afterwards.') + '</p>' +
      '<label class="field"><span>Reason</span><textarea class="inp" id="dvr" rows="2" maxlength="300" placeholder="For example: wrong customer name"></textarea><span class="err" id="dvre" hidden>Type why it is being voided</span></label>' +
      '<div class="sheet-foot stack"><button type="button" class="btn danger solid" id="dvgo">Void ' + word + '</button><button type="button" class="btn link" onclick="closeSheet()">Keep it</button></div></div>', function (sh) {
        $('#dvgo', sh).onclick = function () {
          var why = $('#dvr', sh).value.trim();
          if (!why) { $('#dvre', sh).hidden = false; $('#dvr', sh).classList.add('bad'); return; }
          doc.voided = true; doc.voidReason = why; doc.voidedAt = BillDoc.myIso(new Date()); doc.voidedBy = S.me; if (kind === 'invoice' && !legacyI(doc)) doc.status = 'void';
          var b = bk(doc.booking); if (b) bLog(b, (kind === 'invoice' ? 'Invoice ' : 'Receipt ') + doc.no + ' voided: ' + why);
          save(); closeSheet(); say(doc.no + ' voided'); if (done) done(); rerender();
        };
      }, { stack: true });
  }

  /* the deposit statement: deposits.js may have its own; otherwise a plain one from the records */
  function depositStatement(b) {
    if (window.Deposit && typeof Deposit.statement === 'function') { Deposit.statement(b.id); return; }
    var cu = cust(b.cust), got = paidOf(b, 'Security deposit'), lines = [{ text: 'Security deposit received', sub: activePays(b).filter(function (p) { return (p.items || []).some(function (i) { return i.kind === 'Security deposit'; }); }).map(function (p) { return dShort(p.at) + ' · ' + payMethodText(p); }).join('; '), amt: got }];
    (S.deductions || []).filter(function (d) { return d.booking === b.id; }).forEach(function (d) { lines.push({ text: 'Kept: ' + d.kind, sub: d.note || '', amt: -(+d.amt || 0) }); });
    var ret = (S.refunds || []).filter(function (r) { return r.booking === b.id && !r.voided; }), back = ret.reduce(function (s, r) { return s + (+r.amt || 0); }, 0);
    ret.forEach(function (r) { lines.push({ text: 'Returned to the customer', sub: (r.method || '') + ' · ' + dFull(r.at) + (r.ref ? ' · Ref ' + r.ref : ''), amt: null }); });
    pdfDoc('deposit', { no: 'DEP-' + b.code, date: ret[0] ? ret[0].at : new Date(), booking: b.code, to: { name: cu.name, phone: cu.phone }, lines: lines,
      totals: [{ label: 'Deposit received', amt: got }, { label: 'Returned', amt: back, big: true }], notes: 'Deposit statement for booking ' + b.code + '.', stack: true,
      shareText: 'Hi ' + callName(cu.name) + ', here is the deposit statement for ' + b.code + ' from ' + B().name + '.' });
  }

  return { receiptChanged: receiptChanged, open: open, addToReceipt: addToReceipt, dropPayment: dropPayment, receiptOf: receiptOf, invoiceOf: invoiceOf, receiptTotal: receiptTotal, paysOfReceipt: paysOfReceipt, noReceipt: noReceipt,
    receiptOfPayment: receiptOfPayment, elsewhere: elsewhere, elsewhereName: elsewhereName, invTotal: invTotal, covers: covers,
    invoiceDraft: invoiceDraft, changedSince: changedSince, previewInvoice: previewInvoice, previewReceipt: previewReceipt, preview: preview, sendWa: sendWa, share: shareDoc, download: downloadDoc, generate: generate, voidDoc: voidDoc };
})();

/* ---------- made-up invoices and receipts for the seeded payments ---------- */
SEEDERS.push({ key: 'billingSeeded', fn: function (d, x) {
  var st = Object.assign({}, COMPANIES[d.co], d.settings || {}), rp = st.receiptPrefix || 'RCP', ip = st.invoicePrefix || 'INV', now = Date.now();
  d.receipts = d.receipts || []; d.invoices = d.invoices || [];
  /* a few payments voided by staff, so the lists show what that looks like */
  var withPays = d.bookings.filter(function (b) { return (b.payments || []).length && b.bookingStatus !== 'Cancelled'; });
  [3, 17, 41].forEach(function (i, n) {
    var b = withPays[i]; if (!b) return; var p = b.payments[0];
    b.payments.push(Object.assign({}, p, { items: p.items.map(function (i) { return { kind: i.kind, amt: i.amt }; }), id: uid(), at: new Date(new Date(p.at).getTime() + 4 * MIN).toISOString(), voided: true, voidReason: ['Recorded twice by mistake', 'Wrong amount, recorded again', 'Wrong booking'][n], voidedAt: new Date(new Date(p.at).getTime() + 30 * MIN).toISOString(), voidedBy: p.by, receiptNo: null, slip: null, slipHash: null }));
  });
  /* receipts: one per booking, numbered in the order the first payment came in */
  var list = d.bookings.filter(function (b) { return (b.payments || []).some(function (p) { return !p.voided; }); }).map(function (b) {
    var act = b.payments.filter(function (p) { return !p.voided; }).sort(function (p, q) { return new Date(p.at) - new Date(q.at); });
    return { b: b, act: act, t: new Date(act[0].at).getTime() };
  }).sort(function (a, c) { return a.t - c.t; });
  var seq = {};
  list.forEach(function (o, i) {
    var last = new Date(o.act[o.act.length - 1].at).getTime();
    if (i >= list.length - 4 && now - last < 3 * DAY) return; /* the newest few wait for a receipt, to show 'Create receipt' */
    var y = new Date(o.t).getFullYear(); seq[y] = (seq[y] || 0) + 1;
    var r = { id: uid(), no: rp + '-' + y + '-' + pad(seq[y], 5), at: BillDoc.myIso(o.act[0].at), by: staff0(o.act[0].by) };
    BillDoc.fillReceipt(r, { id: o.b.id, code: o.b.code, cust: byId(d.customers, o.b.cust), car: byId(d.cars, o.b.car), start: o.b.start, end: o.b.end, pays: o.b.payments }, st);
    if (x.R() < .35) r.sent = { ch: 'WhatsApp', at: new Date(Math.min(now, new Date(o.act[o.act.length - 1].at).getTime() + 20 * MIN)).toISOString(), by: r.by, total: r.amt };
    o.act.forEach(function (p) { p.receiptNo = r.no; });
    d.receipts.push(r);
  });
  function staff0(by) { return /^s\d+$/.test(by || '') ? by : 's3'; }
  d.receipts.reverse();
  /* invoices for about half of the bookings made in the last 40 days */
  var iseq = {}, recent = d.bookings.filter(function (b) { return b.bookingStatus !== 'Cancelled' && now - new Date(b.created).getTime() < 30 * DAY; }).sort(function (a, c) { return new Date(a.created) - new Date(c.created); });
  var made = 0;
  recent.forEach(function (b) {
    if (x.R() > .22) return;
    var t = Math.min(now - 10 * MIN, new Date(b.created).getTime() + 90 * MIN), y = new Date(t).getFullYear(); iseq[y] = (iseq[y] || 0) + 1;
    var save0 = S; S = d; var dr = Docs.invoiceDraft(b); S = save0;
    var inv = { id: uid(), no: ip + '-' + y + '-' + pad(iseq[y], 5), at: BillDoc.myIso(new Date(t)), by: /^s\d+$/.test(b.createdBy || '') ? b.createdBy : 's3' }, ln = dr.lines.map(function (l) { return { text: l.text, amt: l.amt }; });
    made++;
    if (made % 9 === 4) ln[0].amt -= 50; /* the booking changed after the invoice */
    BillDoc.invoiceRecord(inv, { id: b.id, code: b.code, cust: byId(d.customers, b.cust), car: byId(d.cars, b.car), start: b.start, end: b.end, deposit: dr.deposit }, ln, st);
    if (made % 13 === 7) { var old = Object.assign({}, inv, { id: uid(), voided: true, voidReason: 'Wrong return date', voidedAt: BillDoc.myIso(new Date(t + 40 * MIN)), voidedBy: inv.by, status: 'void' }); d.invoices.push(old); iseq[y]++; inv.no = ip + '-' + y + '-' + pad(iseq[y], 5); inv.at = BillDoc.myIso(new Date(t + 41 * MIN)); }
    if (made % 4 === 1) inv.sent = { ch: 'WhatsApp', at: new Date(Math.min(now, new Date(inv.at).getTime() + 15 * MIN)).toISOString(), by: inv.by, total: inv.payable };
    d.invoices.push(inv);
  });
  d.invoices.reverse();
  d.billingSeeded = 1;
} });

/* ---------------- #invoices: Invoices / Receipts / Payments ---------------- */
var IVL = { tab: 'invoices', q: '', st: 'active', slip: '', n: 40 };
VIEW_STATE.push(function () { IVL = { tab: 'invoices', q: '', st: 'active', slip: '', n: 40 }; });
function ivMatch(b, q, extra) {
  if (!q) return true;
  if (b && Pickers.bookingMatches(b, q)) return true;
  return wordsMatch(q, extra || '') || (normPlate(q).length >= 3 && normPlate(extra).indexOf(normPlate(q)) >= 0);
}
function ivRows() {
  var q = IVL.q.trim(), out = [];
  if (IVL.tab === 'invoices' || IVL.tab === 'receipts') {
    var inv = IVL.tab === 'invoices';
    ((inv ? S.invoices : S.receipts) || []).forEach(function (d) {
      if (IVL.st === 'active' && d.voided || IVL.st === 'void' && !d.voided) return;
      var b = bk(d.booking); if (!b) return;
      if (!ivMatch(b, q, d.no)) return;
      out.push({ t: new Date(d.updatedAt || d.at).getTime(), html: '<button type="button" class="card2' + (d.voided ? ' muted' : '') + '" data-doc="' + d.id + '"><div class="c2-main"><div class="c2-t1">' + esc(d.no) + ' <span class="muted iv-d">· ' + dShort(d.at) + '</span></div><div class="c2-t2">' + esc(cust(b.cust).name) + ' · ' + esc(b.code) + '</div></div>' +
        '<div class="c2-end"><span class="money">' + rm(inv ? Docs.invTotal(d) : Docs.receiptTotal(d)) + '</span><small>' + (d.voided ? chip('Void', 'grey') : inv && Docs.changedSince(d, b) ? chip('Booking changed', 'amber') : !inv && Docs.receiptChanged(d) ? chip('Changed since sent', 'amber') : d.sent ? chip('Sent', 'green') : chip(inv ? 'Not sent' : 'Ready', inv ? 'grey' : 'blue')) + '</small></div></button>' });
    });
  } else {
    var liveRc = {}; (S.receipts || []).forEach(function (r) { if (!r.voided) liveRc[r.no] = 1; });
    S.bookings.forEach(function (b) {
      (b.payments || []).forEach(function (p) {
        if (IVL.st === 'active' && p.voided || IVL.st === 'void' && !p.voided) return;
        var sl = slipsOf(p).length;
        if (IVL.slip === 'with' && !sl || IVL.slip === 'without' && sl) return;
        if (q && !(Pickers.bookingMatches(b, q) || (p.ref && normRef(p.ref).indexOf(normRef(q)) >= 0) || (p.receiptNo && wordsMatch(q, p.receiptNo)))) return;
        out.push({ t: new Date(p.at).getTime(), html: '<button type="button" class="card2' + (p.voided ? ' muted' : '') + '" data-pay="' + p.id + '" data-b="' + b.id + '"><div class="c2-main"><div class="c2-t1">' + esc(cust(b.cust).name) + ' <span class="muted iv-d">· ' + esc(b.code) + '</span></div><div class="c2-t2">' +
          (sl ? '<span class="iv-slip" title="Has a slip">' + I('image') + '</span>' : '') + dShort(p.at) + ', ' + hm(p.at) + ' · ' + esc((p.items || []).map(function (i) { return kindShort(i.kind); }).join(', ')) + ' · ' + esc(payMethodText(p).replace(/, RM [\d,.]+ after charge/, '')) + '</div></div>' +
          '<div class="c2-end"><span class="money"' + (p.voided ? ' style="text-decoration:line-through"' : '') + '>' + rm(payTotal(p)) + '</span><small>' + (p.voided ? chip('Void', 'grey') : p.receiptNo && liveRc[p.receiptNo] ? esc(p.receiptNo.replace(/^.*-(\d{4})-0*/, '#')) : chip('No receipt', 'amber')) + '</small></div></button>' });
      });
    });
  }
  out.sort(function (a, c) { return c.t - a.t; });
  return out;
}
function ivDrawList() {
  var el = $('#ivlist'); if (!el) return;
  var rows = ivRows(), shown = rows.slice(0, IVL.n);
  var word = { invoices: 'invoice', receipts: 'receipt', payments: 'payment' }[IVL.tab];
  el.innerHTML = '<div class="small muted iv-count">' + rows.length + ' ' + word + (rows.length === 1 ? '' : 's') + (IVL.q ? ' match' + (rows.length === 1 ? 'es' : '') : '') + '</div>' +
    (shown.length ? '<div class="list">' + shown.map(function (r) { return r.html; }).join('') + '</div>' : '<div class="empty">' + (IVL.q ? 'Nothing matches “' + esc(IVL.q) + '”.' : 'Nothing here yet.') + '</div>') +
    (rows.length > shown.length ? '<button type="button" class="btn ghost iv-more" id="ivmore">Show more (' + (rows.length - shown.length) + ' left)</button>' : '');
  $$('[data-doc]', el).forEach(function (b) { b.onclick = function () { var d = byId(IVL.tab === 'invoices' ? S.invoices : S.receipts, b.dataset.doc); if (d) (IVL.tab === 'invoices' ? Docs.previewInvoice : Docs.previewReceipt)(d); }; });
  $$('[data-pay]', el).forEach(function (b) { b.onclick = function () { Pay.open(b.dataset.b, { voidId: b.dataset.pay }); }; });
  var m = $('#ivmore'); if (m) m.onclick = function () { IVL.n += 60; ivDrawList(); };
}
VIEWS.invoices = function () {
  if (!can('billing.view')) return { html: topbar('Invoices and receipts', { back: '#documents' }) + '<main>' + noAccess('billing.view') + '</main>' };
  var tab = function (k, l) { return '<button type="button" class="' + (IVL.tab === k ? 'on' : '') + '" data-tab="' + k + '">' + l + '</button>'; };
  var fc = function (grp, v, l) { return '<button type="button" class="fchip' + (IVL[grp] === v ? ' on' : '') + '" data-f="' + grp + '" data-v="' + v + '">' + l + '</button>'; };
  var ph = { invoices: 'Number, customer, booking or plate', receipts: 'Number, customer, booking or plate', payments: 'Customer, booking, plate or reference' }[IVL.tab];
  var html = topbar('Invoices and receipts', { back: '#documents', right: can('billing.record_payment') ? '<button class="iconbtn" onclick="Pay.slip(null)" aria-label="Upload payment slip">' + I('camera') + '</button>' : '' }) + '<main class="ivl">' +
    '<div class="iv-tabs">' + tab('invoices', 'Invoices') + tab('receipts', 'Receipts') + tab('payments', 'Payments') + '</div>' +
    '<label class="search">' + I('search') + '<input id="ivq" type="search" autocomplete="off" placeholder="' + ph + '" value="' + esc(IVL.q) + '" enterkeyhint="search"></label>' +
    '<div class="chiprow">' + fc('st', 'active', 'Active') + fc('st', 'void', 'Void') + fc('st', '', 'All') + (IVL.tab === 'payments' ? '<span class="iv-sep"></span>' + fc('slip', 'with', 'With slip') + fc('slip', 'without', 'Without slip') : '') + '</div>' +
    '<div id="ivlist"></div></main>';
  return { html: html, after: function () {
    ivDrawList();
    $$('[data-tab]').forEach(function (b) { b.onclick = function () { IVL.tab = b.dataset.tab; IVL.n = 40; if (IVL.tab !== 'payments') IVL.slip = ''; render(false, true); }; });
    $$('[data-f]').forEach(function (b) { b.onclick = function () { var g = b.dataset.f, v = b.dataset.v; IVL[g] = g === 'slip' && IVL[g] === v ? '' : v; IVL.n = 40; render(false, true); }; });
    var q = $('#ivq'), t = null; q.oninput = function () { clearTimeout(t); t = setTimeout(function () { IVL.q = q.value; IVL.n = 40; ivDrawList(); }, 120); };
  } };
};

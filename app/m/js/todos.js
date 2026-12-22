/* ---------------- TO-DO LIST WITH ALERTS (22 Dec 2026, every company) ----------------
   #todos            My to-dos (given to me), Everyone (people who may give to-dos to anyone: code todos.manage) and Done.
   A to-do (coll todos): { id, title, note, staff: [staff ids], due: ISO or null, important, done, doneAt, doneBy, by, created,
     alerts: [{ id, at, by (staff id, or null for the automatic "past due" alert), to: [staff ids], msg, auto, seen: {staffId: ISO} }] }
   - Anyone signed in keeps their own list: they add to-dos for themselves and tick them done.
   - todos.manage (the owner always, managers by default) gives to-dos to anyone and sends an alert about an unfinished
     to-do to any member of staff, or one alert to a person about everything they still have open.
   - The person alerted gets a phone notification (database trigger todo push, supabase/migrations/0019) and, when the app is
     open, a sheet they must answer; the sender sees "Seen" with the time. A to-do past its due time alerts its people once
     by itself (the server's every-5-minutes check adds an alert with auto 'due').
   The computer app has the same page (web-src/src/pages/todos.js) on the same records. */
var TD = { tab: '', q: '', who: '', showDone: 30 };
VIEW_STATE.push(function () { TD = { tab: '', q: '', who: '', showDone: 30 }; });

function tdAll() { return S.todos = S.todos || []; }
function tdBoss() { return can('todos.manage'); }
function tdMine(t) { return (t.staff || []).indexOf(S.me) >= 0; }
function tdOpen(t) { return !t.done; }
function tdLate(t) { return !t.done && t.due && new Date(t.due) < new Date(); }
function tdCanEdit(t) { return tdBoss() || t.by === S.me || (!t.by && tdMine(t)); }
function tdCanTick(t) { return tdBoss() || tdMine(t) || t.by === S.me; }
/* only people who sign in can see a to-do list (field agents without a login cannot) */
function tdCanGet(p) { return p.hasLogin !== false && p.loginActive !== false; }
function tdMyOpen() { return tdAll().filter(function (t) { return tdOpen(t) && tdMine(t); }).length; }
function tdNames(ids, meWord) { return (ids || []).map(function (s) { return s === S.me && meWord ? 'Me' : firstName(who(s) || 'Someone'); }).join(', '); }
function tdDueText(t) {
  if (!t.due) return '';
  var d = new Date(t.due), late = tdLate(t), mins = Math.round((Date.now() - d) / MIN);
  if (late) return mins < 60 ? 'Late by ' + mins + ' min' : mins < 1440 ? 'Late by ' + Math.round(mins / 60) + ' h' : 'Late since ' + dayWord(d);
  return 'Due ' + when(d);
}
/* the alerts on this to-do that I have not answered yet (never my own) */
function tdUnseen(t) { return (t.alerts || []).filter(function (a) { return (a.to || []).indexOf(S.me) >= 0 && a.by !== S.me && !(a.seen && a.seen[S.me]); }); }
function tdLastAlert(t) { var a = (t.alerts || []).slice(-1)[0]; return a || null; }

/* ---------- the list ---------- */
function tdCard(t, showWho) {
  var late = tdLate(t), un = !t.done && tdMine(t) ? tdUnseen(t) : [], last = tdLastAlert(t), boss = tdBoss();
  var people = (t.staff || []).map(staff).filter(Boolean);
  var alertLine = '';
  if (un.length) { var a = un[un.length - 1]; alertLine = '<div class="td-al red">' + I('bell', 2.2) + '<span><b>' + esc(a.auto ? 'Past its due time' : 'Alert from ' + firstName(who(a.by) || 'the owner')) + '</b>' + (a.msg ? ': ' + esc(a.msg) : '') + '</span></div>'; }
  else if (last && !t.done && (boss || last.by === S.me)) {
    var seenBy = (last.to || []).filter(function (s) { return last.seen && last.seen[s]; });
    alertLine = '<div class="td-al">' + I('bell', 2.2) + '<span>' + esc(last.auto ? 'Alerted when it went past due' : 'Alert sent ' + ago(last.at)) + ' · ' +
      (seenBy.length === (last.to || []).length ? 'Seen by ' + esc(tdNames(last.to, true)) : seenBy.length ? 'Seen by ' + esc(tdNames(seenBy, true)) + ', not yet ' + esc(tdNames((last.to || []).filter(function (s) { return seenBy.indexOf(s) < 0; }), true)) : 'Not seen yet') + '</span></div>';
  }
  return '<div class="td-card' + (late ? ' late' : '') + (t.done ? ' done' : '') + (un.length ? ' alerted' : '') + '">' +
    (tdCanTick(t) ? '<button type="button" class="td-tick" data-tick="' + esc(t.id) + '" aria-label="' + (t.done ? 'Mark as not done' : 'Mark as done') + '" aria-pressed="' + !!t.done + '">' + I('check', 2.8) + '</button>' : '<span class="td-tick off">' + I('check', 2.8) + '</span>') +
    '<button type="button" class="td-main" data-open="' + esc(t.id) + '"><div class="td-t">' + (t.important ? '<span class="td-imp" title="Important">!</span>' : '') + esc(t.title) + '</div>' +
    (t.note ? '<div class="td-n">' + esc(t.note) + '</div>' : '') +
    '<div class="td-m">' + (t.done ? '<span>' + I('check', 2.4) + 'Done ' + esc(t.doneAt ? ago(t.doneAt) : '') + (t.doneBy && t.doneBy !== S.me ? ' by ' + esc(firstName(who(t.doneBy))) : '') + '</span>' :
      t.due ? '<span class="' + (late ? 'red' : '') + '">' + I('clock', 2.2) + esc(tdDueText(t)) + '</span>' : '') +
      (showWho ? '<span class="td-who">' + people.slice(0, 3).map(function (p) { return '<span class="av xs" style="background:' + avColor(p.name) + '">' + initials(p.name) + '</span>'; }).join('') + esc(tdNames(t.staff, true) || 'Nobody') + '</span>' : '') +
      (t.by && t.by !== S.me && !showWho ? '<span>From ' + esc(firstName(who(t.by))) + '</span>' : '') + '</div>' + alertLine + '</button>' +
    (boss && !t.done && (t.staff || []).length ? '<button type="button" class="td-bell" data-alert="' + esc(t.id) + '" aria-label="Send an alert">' + I('bell', 2.2) + '</button>' : '') + '</div>';
}
function tdSort(a, b) {
  var ua = tdUnseen(a).length ? 0 : 1, ub = tdUnseen(b).length ? 0 : 1; if (ua !== ub) return ua - ub;
  var la = tdLate(a) ? 0 : 1, lb = tdLate(b) ? 0 : 1; if (la !== lb) return la - lb;
  if (!!a.important !== !!b.important) return a.important ? -1 : 1;
  var da = a.due ? new Date(a.due).getTime() : Infinity, db = b.due ? new Date(b.due).getTime() : Infinity;
  return da - db || new Date(b.created || 0) - new Date(a.created || 0);
}
function tdMatch(t) { var q = TD.q.trim(); return !q || wordsMatch(q, [t.title, t.note, tdNames(t.staff)].join(' ')); }
VIEWS.todos = function () {
  var boss = tdBoss(), all = tdAll(), tab = TD.tab || 'mine', body = '';
  if (tab === 'all' && !boss) tab = 'mine';
  var sec = function (title, list, cls, who_) { return list.length ? '<div class="sc-sec' + (cls ? ' ' + cls : '') + '">' + title + '<span>' + list.length + '</span></div>' + list.map(function (t) { return tdCard(t, who_); }).join('') : ''; };
  if (tab === 'mine') {
    var mine = all.filter(function (t) { return tdOpen(t) && tdMine(t) && tdMatch(t); }).sort(tdSort), t0 = sod(new Date()).getTime();
    var g = { alert: [], late: [], today: [], later: [], none: [] };
    mine.forEach(function (t) { if (tdUnseen(t).length) g.alert.push(t); else if (tdLate(t)) g.late.push(t); else if (!t.due) g.none.push(t); else if (new Date(t.due).getTime() < t0 + DAY) g.today.push(t); else g.later.push(t); });
    body = sec('Alerts for you', g.alert, 'red') + sec('Late', g.late, 'red') + sec('Today', g.today) + sec('Coming up', g.later) + sec('No due time', g.none);
    if (!mine.length) body = '<div class="empty td-empty">' + I('task') + '<div><b>' + (TD.q ? 'Nothing matches.' : 'Nothing on your list.') + '</b><br>' + (TD.q ? 'Clear the search.' : 'Tap + To-do to add something you need to do.') + '</div></div>';
  } else if (tab === 'all') {
    var open = all.filter(function (t) { return tdOpen(t) && tdMatch(t) && (!TD.who || (t.staff || []).indexOf(TD.who) >= 0); });
    var byP = {}; open.forEach(function (t) { (t.staff && t.staff.length ? t.staff : ['']).forEach(function (s) { (byP[s] = byP[s] || []).push(t); }); });
    var ids = Object.keys(byP).sort(function (a, b) { var la = byP[a].filter(tdLate).length, lb = byP[b].filter(tdLate).length; return lb - la || byP[b].length - byP[a].length; });
    body = '<div class="chiprow td-filt"><button type="button" class="fchip' + (TD.who ? ' on' : '') + '" id="tdWho">' + esc(TD.who ? who(TD.who) : 'Person') + ' ' + I(TD.who ? 'x' : 'down', 2.4) + '</button></div>' +
      (ids.length ? ids.map(function (sid) {
        var list = byP[sid].sort(tdSort), late = list.filter(tdLate).length, p = staff(sid);
        return '<div class="td-person"><div class="td-ph">' + (p ? '<span class="av sm" style="background:' + avColor(p.name) + '">' + initials(p.name) + '</span>' : '<span class="av sm">?</span>') +
          '<div class="grow"><b>' + esc(p ? (p.id === S.me ? p.name + ' (me)' : p.name) : 'Nobody given yet') + '</b><small>' + list.length + ' open' + (late ? ' · <span class="red">' + late + ' late</span>' : '') + '</small></div>' +
          (p && p.id !== S.me ? '<button type="button" class="btn sm ghost td-alp" data-alertp="' + esc(sid) + '">' + I('bell', 2.2) + 'Alert</button>' : '') + '</div>' +
          list.map(function (t) { return tdCard(t, (t.staff || []).length > 1); }).join('') + '</div>';
      }).join('') : '<div class="empty td-empty">' + I('task') + '<div><b>No open to-dos.</b><br>Everything given out is done.</div></div>');
  } else {
    var since = Date.now() - TD.showDone * DAY;
    var done = all.filter(function (t) { return t.done && (boss || tdMine(t) || t.by === S.me) && tdMatch(t) && new Date(t.doneAt || t.created || 0).getTime() >= since; })
      .sort(function (a, b) { return new Date(b.doneAt || 0) - new Date(a.doneAt || 0); });
    body = done.length ? done.map(function (t) { return tdCard(t, boss); }).join('') + '<p class="small muted td-foot">Done in the last ' + TD.showDone + ' days</p>' : '<div class="empty td-empty">' + I('check') + '<div><b>Nothing done in the last ' + TD.showDone + ' days.</b></div></div>';
  }
  var mineN = tdMyOpen(), allN = all.filter(tdOpen).length;
  var tabs = '<div class="seg2 td-tabs"><a href="javascript:void 0" role="button" data-tdtab="mine" class="' + (tab === 'mine' ? 'on' : '') + '">My list' + (mineN ? ' (' + mineN + ')' : '') + '</a>' +
    (boss ? '<a href="javascript:void 0" role="button" data-tdtab="all" class="' + (tab === 'all' ? 'on' : '') + '">Everyone' + (allN ? ' (' + allN + ')' : '') + '</a>' : '') +
    '<a href="javascript:void 0" role="button" data-tdtab="done" class="' + (tab === 'done' ? 'on' : '') + '">Done</a></div>';
  var html = topbar('To-do list', { back: '#more', sub: tab === 'all' ? 'Everyone' : tab === 'done' ? 'Done' : 'My list' }) + '<main class="td">' + tabs +
    '<label class="search">' + I('search') + '<input id="tdQ" type="search" autocomplete="off" placeholder="Search to-dos" value="' + esc(TD.q) + '"></label>' + body + '</main>' +
    '<button type="button" class="fab fab-x" id="tdAdd" aria-label="New to-do">' + I('plus', 2.4) + '<span>To-do</span></button>';
  return { html: html, after: tdWire };
};
function tdWire() {
  $$('[data-tdtab]').forEach(function (el) { el.onclick = function () { TD.tab = el.dataset.tdtab; render(); }; });
  $$('[data-tick]').forEach(function (el) { el.onclick = function () { tdTick(el.dataset.tick); }; });
  $$('[data-open]').forEach(function (el) { el.onclick = function () { tdEdit(byId(tdAll(), el.dataset.open)); }; });
  $$('[data-alert]').forEach(function (el) { el.onclick = function () { tdAlertSheet([byId(tdAll(), el.dataset.alert)]); }; });
  $$('[data-alertp]').forEach(function (el) { el.onclick = function () { tdAlertPerson(el.dataset.alertp); }; });
  var add = $('#tdAdd'); if (add) add.onclick = function () { tdEdit(null); };
  var w = $('#tdWho'); if (w) w.onclick = function () { if (TD.who) { TD.who = ''; render(); return; } Pickers.staff({ title: 'To-dos of', only: tdCanGet, onPick: function (p) { if (p) { TD.who = p.id; render(); } } }); };
  var q = $('#tdQ'), tm; if (q) q.oninput = function () { clearTimeout(tm); tm = setTimeout(function () { TD.q = q.value; render(); var j = $('#tdQ'); if (j) { j.focus(); j.setSelectionRange(j.value.length, j.value.length); } }, 160); };
}
function tdLog(t, text) { audit(text, { link: '#todos' }); }
function tdTick(id) {
  var t = byId(tdAll(), id); if (!t || !tdCanTick(t)) return;
  var was = { done: !!t.done, doneAt: t.doneAt || null, doneBy: t.doneBy || null };
  t.done = !t.done; t.doneAt = t.done ? new Date().toISOString() : null; t.doneBy = t.done ? S.me : null;
  /* ticking it off answers its alerts too */
  if (t.done) tdUnseen(t).forEach(function (a) { a.seen = a.seen || {}; a.seen[S.me] = t.doneAt; });
  tdLog(t, 'To-do "' + t.title + '" ' + (t.done ? 'done' : 'opened again') + ' by ' + myName());
  if (t.done && t.by && t.by !== S.me) notify('todo', 'To-do done: ' + t.title, myName() + ' ticked it off', '#todos', { to: t.by, from: S.me, silentToast: true });
  save(); render(false, true);
  undoSnack(t.done ? 'Done' : 'Opened again', function () { Object.assign(t, was); save(); render(false, true); });
}

/* ---------- add or change a to-do ---------- */
function tdEdit(o) {
  if (o && !tdCanEdit(o)) { tdView(o); return; }
  var boss = tdBoss(), isNew = !o, t = o ? JSON.parse(JSON.stringify(o)) : { id: uid(), title: '', note: '', staff: [S.me], due: null, important: false, done: false, alerts: [], by: S.me, created: new Date().toISOString() };
  if (isNew && TD.tab === 'all' && TD.who) t.staff = [TD.who];
  var d = t.due ? new Date(t.due) : null;
  var peopleHtml = function () { return (t.staff || []).length ? t.staff.map(function (s) { var p = staff(s) || { name: s }; return '<span class="tk-person"><span class="av xs" style="background:' + avColor(p.name) + '">' + initials(p.name) + '</span>' + esc(s === S.me ? p.name + ' (me)' : p.name) + '</span>'; }).join('') : '<span class="muted small">Nobody chosen</span>'; };
  var quick = [['Today 6 PM', function () { var x = new Date(); x.setHours(18, 0, 0, 0); return x; }], ['Tomorrow 10 AM', function () { var x = new Date(Date.now() + DAY); x.setHours(10, 0, 0, 0); return x; }], ['In 2 hours', function () { return new Date(Math.ceil((Date.now() + 2 * HOUR) / (15 * MIN)) * 15 * MIN); }]];
  var sh = sheet(sheetHead(isNew ? 'New to-do' : 'Change to-do') +
    '<label class="field"><span>What needs doing</span><input class="inp" id="tdTitle" maxlength="200" placeholder="For example: Wash the Myvi before 3 PM" value="' + esc(t.title) + '"><small class="err" id="tdErr"></small></label>' +
    '<label class="field"><span>Details (optional)</span><textarea class="inp td-ta" id="tdNote" maxlength="1000" placeholder="Anything that helps">' + esc(t.note || '') + '</textarea></label>' +
    (boss ? '<div class="field"><span>Who does it</span><div class="tk-people" id="tdPeople">' + peopleHtml() + '</div><button type="button" class="btn ghost sm" id="tdPick">' + I('users') + 'Choose people</button></div>' : '') +
    '<div class="field"><span>Due (optional)</span><div class="ho-two"><input class="inp" type="date" id="tdDate" value="' + (d ? toLocalInput(d) : '') + '"><input class="inp" type="time" id="tdTime" step="900" value="' + (d ? toTimeInput(d) : '') + '"></div>' +
    '<div class="tk-quick">' + quick.map(function (x, k) { return '<button type="button" class="fchip" data-q="' + k + '">' + x[0] + '</button>'; }).join('') + '<button type="button" class="fchip" data-q="x">No due time</button></div></div>' +
    '<label class="td-impr"><span class="grow"><b>Important</b><small>Shows first, with a red mark</small></span><span class="sw"><input type="checkbox" id="tdImp"' + (t.important ? ' checked' : '') + '><i></i></span></label>' +
    '<div class="sheet-foot stack"><button type="button" class="btn" id="tdSave">' + I('check', 2.4) + (isNew ? 'Add to-do' : 'Save changes') + '</button>' +
    (!isNew ? '<button type="button" class="btn link red" id="tdDel">' + I('trash') + 'Delete</button>' : '<button type="button" class="btn link" onclick="closeSheet()">Cancel</button>') + '</div>', null, { stack: true });
  if (typeof dtfEnhance === 'function') dtfEnhance(sh);
  var setDue = function (x) { var di = $('#tdDate', sh), ti = $('#tdTime', sh); di.value = x ? toLocalInput(x) : ''; ti.value = x ? toTimeInput(x) : ''; if (typeof dtfSync === 'function') { dtfSync(di); dtfSync(ti); } };
  $$('[data-q]', sh).forEach(function (b) { b.onclick = function () { setDue(b.dataset.q === 'x' ? null : quick[+b.dataset.q][1]()); }; });
  var pk = $('#tdPick', sh); if (pk) pk.onclick = function () { Pickers.staff({ multi: true, title: 'Who does it?', only: tdCanGet, selected: t.staff || [], onPick: function (list) { t.staff = list.map(function (p) { return p.id; }); $('#tdPeople', sh).innerHTML = peopleHtml(); } }); };
  $('#tdSave', sh).onclick = function () {
    var title = $('#tdTitle', sh).value.trim(); if (!title) { $('#tdErr', sh).textContent = 'Type what needs doing.'; $('#tdTitle', sh).focus(); return; }
    if (!(t.staff || []).length) t.staff = [S.me];
    var ds = $('#tdDate', sh).value, ts = $('#tdTime', sh).value;
    t.title = title; t.note = $('#tdNote', sh).value.trim(); t.important = $('#tdImp', sh).checked;
    t.due = ds ? fromInputs(ds, ts || '18:00').toISOString() : null;
    /* a new due time in the future can alert again when it passes */
    if (!o || o.due !== t.due) t.dueAlerted = false;
    if (isNew) { tdAll().unshift(t); tdLog(t, myName() + ' added the to-do "' + t.title + '" for ' + tdNames(t.staff)); }
    else { Object.assign(o, t); tdLog(o, myName() + ' changed the to-do "' + t.title + '"'); }
    save(); closeSheet(true); render(false, true);
    say(isNew ? ((t.staff.length === 1 && t.staff[0] === S.me) ? 'Added to your list' : 'Added. ' + tdNames(t.staff) + ' will get a notification.') : 'Saved');
  };
  var del = $('#tdDel', sh); if (del) del.onclick = function () {
    var list = tdAll(), i = list.indexOf(o); if (i < 0) return;
    list.splice(i, 1); tdLog(o, myName() + ' deleted the to-do "' + o.title + '"'); save(); closeSheet(true); render(false, true);
    undoSnack('To-do deleted', function () { list.splice(i, 0, o); save(); render(false, true); });
  };
  if (isNew) setTimeout(function () { var x = $('#tdTitle', sh); if (x) x.focus(); }, 250);
}
/* someone who may only tick it: the details and its alerts */
function tdView(t) {
  var sh = sheet(sheetHead(t.title, t.by ? 'From ' + who(t.by) : '') + (t.note ? '<p class="td-vnote">' + esc(t.note) + '</p>' : '') +
    (t.due ? '<p class="small ' + (tdLate(t) ? 'red' : 'muted') + '">' + esc(tdDueText(t)) + '</p>' : '') +
    ((t.alerts || []).length ? '<div class="sec"><h2>Alerts</h2></div>' + t.alerts.slice().reverse().map(function (a) { return '<div class="td-alrow">' + I('bell', 2.2) + '<div><b>' + esc(a.auto ? 'Past its due time' : who(a.by) || 'Owner') + '</b> · <span class="muted small">' + esc(ago(a.at)) + '</span>' + (a.msg ? '<div>' + esc(a.msg) + '</div>' : '') + '</div></div>'; }).join('') : '') +
    '<div class="sheet-foot stack">' + (tdCanTick(t) ? '<button type="button" class="btn" id="tdVDone">' + I('check', 2.4) + (t.done ? 'Mark as not done' : 'Mark as done') + '</button>' : '') + '<button type="button" class="btn link" onclick="closeSheet()">Close</button></div>', null, { stack: true });
  var b = $('#tdVDone', sh); if (b) b.onclick = function () { closeSheet(true); tdTick(t.id); };
}

/* ---------- send an alert ---------- */
var TD_MSGS = ['Please finish this today', 'This is late. Please do it now', 'Please update me on this', 'Call me about this'];
/* one or more unfinished to-dos; to: who gets it (default: everyone on the to-do), any member of staff can be added */
function tdAlertSheet(list, to) {
  list = (list || []).filter(function (t) { return t && !t.done; }); if (!list.length || !tdBoss()) return;
  var rec = (to || list.reduce(function (a, t) { (t.staff || []).forEach(function (s) { if (a.indexOf(s) < 0) a.push(s); }); return a; }, [])).filter(function (s) { return s !== S.me; });
  var head = list.length === 1 ? list[0].title : list.length + ' unfinished to-dos';
  var recHtml = function () { return rec.length ? rec.map(function (s) { var p = staff(s) || { name: s }; return '<span class="tk-person"><span class="av xs" style="background:' + avColor(p.name) + '">' + initials(p.name) + '</span>' + esc(p.name) + '</span>'; }).join('') : '<span class="muted small">Choose who gets it</span>'; };
  var sh = sheet(sheetHead('Send an alert', head) +
    (list.length > 1 ? '<div class="td-allist">' + list.map(function (t) { return '<div>' + I('task', 2) + esc(t.title) + (tdLate(t) ? ' <span class="red small">late</span>' : '') + '</div>'; }).join('') + '</div>' : '') +
    '<div class="field"><span>Send to</span><div class="tk-people" id="tdRec">' + recHtml() + '</div><button type="button" class="btn ghost sm" id="tdRecPick">' + I('users') + 'Change who gets it</button><small class="err" id="tdRecErr"></small></div>' +
    '<div class="rv-starters">' + TD_MSGS.map(function (m, k) { return '<button type="button" class="fchip" data-m="' + k + '">' + esc(m) + '</button>'; }).join('') + '</div>' +
    '<label class="field"><span>Message (optional)</span><textarea class="inp td-ta" id="tdMsg" maxlength="300" placeholder="For example: The customer arrives at 3 PM"></textarea></label>' +
    '<p class="small muted">They get a phone notification now, and the app shows it until they answer. You see when they have seen it.</p>' +
    '<div class="sheet-foot stack"><button type="button" class="btn" id="tdSend">' + I('bell', 2.2) + 'Send alert</button><button type="button" class="btn link" onclick="closeSheet()">Cancel</button></div>', null, { stack: true });
  $$('[data-m]', sh).forEach(function (b) { b.onclick = function () { $('#tdMsg', sh).value = TD_MSGS[+b.dataset.m]; }; });
  $('#tdRecPick', sh).onclick = function () { Pickers.staff({ multi: true, title: 'Who gets the alert?', only: tdCanGet, selected: rec, onPick: function (ps) { rec = ps.map(function (p) { return p.id; }).filter(function (s) { return s !== S.me; }); $('#tdRec', sh).innerHTML = recHtml(); } }); };
  $('#tdSend', sh).onclick = function () {
    if (!rec.length) { $('#tdRecErr', sh).textContent = 'Choose who gets the alert.'; return; }
    var msg = $('#tdMsg', sh).value.trim(), at = new Date().toISOString();
    list.forEach(function (t) {
      var o = byId(tdAll(), t.id); if (!o) return;
      o.alerts = (o.alerts || []).concat([{ id: uid(), at: at, by: S.me, to: rec.slice(), msg: msg, seen: {} }]).slice(-20);
      tdLog(o, myName() + ' sent an alert about "' + o.title + '" to ' + tdNames(rec));
    });
    save(); closeSheet(true); render(false, true); say('Alert sent to ' + tdNames(rec));
  };
}
function tdAlertPerson(sid) {
  var list = tdAll().filter(function (t) { return tdOpen(t) && (t.staff || []).indexOf(sid) >= 0; }).sort(tdSort);
  if (!list.length) { say(firstName(who(sid)) + ' has nothing open'); return; }
  tdAlertSheet(list, [sid]);
}

/* ---------- an alert for me: a sheet I must answer, once per alert ---------- */
var TD_SHOWING = false;
function tdCheckAlerts() {
  if (!S || !S.me || (!window.FMS_CLOUD && !S.signedIn)) return;
  var mine = tdAll().filter(function (t) { return !t.done && tdMine(t) && tdUnseen(t).length; });
  /* also into the inbox, once per alert on this phone */
  var told = S.tdTold = S.tdTold || {}, changed = false;
  mine.forEach(function (t) { tdUnseen(t).forEach(function (a) { if (told[a.id]) return; told[a.id] = 1; changed = true;
    notify('todo', a.auto ? 'To-do past due: ' + t.title : 'Alert from ' + firstName(who(a.by) || 'the owner') + ': ' + t.title, a.msg || 'Please finish it and tick it off', '#todos', { to: S.me, silentToast: true }); }); });
  var ks = Object.keys(told); if (ks.length > 200) ks.slice(0, ks.length - 200).forEach(function (k) { delete told[k]; });
  if (changed) save();
  if (!mine.length || TD_SHOWING || (typeof SHEETS !== 'undefined' && SHEETS.length) || /^#(new|handover|signin)\b/.test(location.hash)) return;
  var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
  TD_SHOWING = true;
  if (navigator.vibrate) try { navigator.vibrate([60, 60, 60]); } catch (e) {}
  var items = mine.map(function (t) { var a = tdUnseen(t).slice(-1)[0]; return { t: t, a: a }; });
  var sh = sheet('<div class="td-alhead">' + I('bell', 2.2) + '<div><h3>' + (items.length === 1 ? (items[0].a.auto ? 'A to-do is past its due time' : 'Alert from ' + esc(who(items[0].a.by) || 'the owner')) : items.length + ' alerts for you') + '</h3><p class="lead">Please finish ' + (items.length === 1 ? 'it' : 'these') + ' and tick ' + (items.length === 1 ? 'it' : 'them') + ' off.</p></div></div>' +
    items.map(function (x) { return '<div class="td-alitem" data-id="' + esc(x.t.id) + '"><div class="grow"><b>' + esc(x.t.title) + '</b>' + (x.a.msg ? '<div class="td-almsg">“' + esc(x.a.msg) + '”' + (items.length > 1 && !x.a.auto ? ' · ' + esc(firstName(who(x.a.by))) : '') + '</div>' : '') +
      (x.t.due ? '<small class="' + (tdLate(x.t) ? 'red' : 'muted') + '">' + esc(tdDueText(x.t)) + '</small>' : '') + '</div><button type="button" class="btn sm" data-aldone="' + esc(x.t.id) + '">' + I('check', 2.4) + 'Done</button></div>'; }).join('') +
    '<div class="sheet-foot stack"><button type="button" class="btn ghost" id="tdSeen">OK, I have seen it</button><button type="button" class="btn link" id="tdGo">Open my to-do list</button></div>', null, { stack: true });
  var seenAll = function () { var at = new Date().toISOString(); items.forEach(function (x) { tdUnseen(x.t).forEach(function (a) { a.seen = a.seen || {}; a.seen[S.me] = at; }); }); save(); };
  $$('[data-aldone]', sh).forEach(function (b) { b.onclick = function () {
    var t = byId(tdAll(), b.dataset.aldone); if (!t) return; var at = new Date().toISOString();
    tdUnseen(t).forEach(function (a) { a.seen = a.seen || {}; a.seen[S.me] = at; });
    t.done = true; t.doneAt = at; t.doneBy = S.me; tdLog(t, 'To-do "' + t.title + '" done by ' + myName());
    save(); var row = b.closest('.td-alitem'); row.classList.add('ok'); b.outerHTML = '<span class="chip tone-green">' + I('check', 2.6) + 'Done</span>';
    if (!$$('[data-aldone]', sh).length) setTimeout(function () { closeSheet(true); TD_SHOWING = false; render(false, true); say('Thank you. The owner can see it is done.'); }, 600);
  }; });
  $('#tdSeen', sh).onclick = function () { seenAll(); closeSheet(true); TD_SHOWING = false; render(false, true); };
  $('#tdGo', sh).onclick = function () { seenAll(); closeSheet(true); TD_SHOWING = false; TD.tab = 'mine'; location.hash = '#todos'; };
  /* closed some other way (scrim, back): it comes back on the next check until answered */
  var gone = setInterval(function () { if (!document.body.contains(sh)) { clearInterval(gone); TD_SHOWING = false; } }, 1000);
}
setTimeout(tdCheckAlerts, 3000); setInterval(tdCheckAlerts, 8000);

/* the demo only (the real app never runs seeders): a few made-up to-dos so the page is not empty */
SEEDERS.push({ key: 'todos', fn: function (d, x) {
  var ids = x.staffIds(), ownr = x.staffIds('owner')[0] || ids[0], others = ids.filter(function (s) { return s !== ownr; }), now = Date.now(), iso = function (ms) { return new Date(ms).toISOString(); };
  var p = function (k) { return others[k % Math.max(1, others.length)] || ownr; };
  d.todos = [
    { id: 'td1', title: 'Wash the Myvi before the 3 PM pick-up', note: 'Inside and out, and fill the tank.', staff: [p(0)], due: iso(now - 50 * MIN), important: true, done: false, by: ownr, created: iso(now - 5 * HOUR), alerts: [] },
    { id: 'td2', title: 'Renew road tax for the Axia', note: '', staff: [p(1)], due: iso(now + 26 * HOUR), important: false, done: false, by: ownr, created: iso(now - DAY), alerts: [{ id: 'tda1', at: iso(now - 2 * HOUR), by: ownr, to: [p(1)], msg: 'Please update me on this', seen: {} }] },
    { id: 'td3', title: 'Collect the spare key from the workshop', note: 'Ask for Ah Seng.', staff: [p(2)], due: null, important: false, done: false, by: ownr, created: iso(now - 3 * HOUR), alerts: [] },
    { id: 'td4', title: 'Call the insurance about the claim', note: '', staff: [ownr], due: iso(now + 4 * HOUR), important: false, done: false, by: ownr, created: iso(now - HOUR), alerts: [] },
    { id: 'td5', title: 'Top up the office printer paper', note: '', staff: [p(0)], due: null, important: false, done: true, doneAt: iso(now - 3 * HOUR), doneBy: p(0), by: ownr, created: iso(now - 2 * DAY), alerts: [] }
  ];
} });

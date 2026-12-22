/* ===================================================================
   Page: To-do list (#page=todos, &tab=mine|all|done, &todo=<id>, &action=add)   22 Dec 2026, every company
   Each person's to-do list, and for people with todos.manage (the owner always, managers by default) everyone's list,
   giving to-dos to anyone and sending an alert about unfinished ones to any member of staff. The records are the phone
   app's own (coll todos, see app/m/js/todos.js for the shape): ids are staff record ids and times are ISO strings.
   Someone who gets an alert sees a dialog until they answer it (todoAlertCheck below); the phone gets a notification.
   =================================================================== */
var TODO_MSGS = ['Please finish this today', 'This is late. Please do it now', 'Please update me on this', 'Call me about this'];
function todoList() { var d = D(); return d.todos = d.todos || []; }
function todoMe() { var u = me(); return u ? u.id : null; }
function todoBoss() { return can('todos.manage'); }
function todoMine(t) { return (t.staff || []).indexOf(todoMe()) >= 0; }
function todoLate(t) { return !t.done && t.due && new Date(t.due) < NOW(); }
function todoCanEdit(t) { return todoBoss() || t.by === todoMe(); }
function todoCanTick(t) { return todoBoss() || todoMine(t) || t.by === todoMe(); }
function todoName(id) { var u = byId(D().users, id) || byId(D().employees, id); return u ? u.name : 'Someone'; }
function todoFirst(id) { return id === todoMe() ? 'Me' : String(todoName(id)).split(' ')[0]; }
function todoNames(ids) { return (ids || []).map(todoFirst).join(', '); }
function todoUnseen(t) { var m = todoMe(); return (t.alerts || []).filter(function (a) { return (a.to || []).indexOf(m) >= 0 && a.by !== m && !(a.seen && a.seen[m]); }); }
function todoMyOpen() { return todoList().filter(function (t) { return !t.done && todoMine(t); }).length; }
function todoAgo(iso) { var s = (NOW() - new Date(iso)) / 1000; if (s < 50) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return UI.fmt.date(new Date(iso)); }
function todoDue(t) {
  if (!t.due) return '';
  var d = new Date(t.due), mins = Math.round((NOW() - d) / 60000);
  if (todoLate(t)) return mins < 60 ? 'Late by ' + mins + ' min' : mins < 1440 ? 'Late by ' + Math.round(mins / 60) + ' h' : 'Late since ' + UI.fmt.date(d);
  return 'Due ' + UI.fmt.dateTime(d);
}
function todoSort(a, b) {
  var ua = todoUnseen(a).length ? 0 : 1, ub = todoUnseen(b).length ? 0 : 1; if (ua !== ub) return ua - ub;
  var la = todoLate(a) ? 0 : 1, lb = todoLate(b) ? 0 : 1; if (la !== lb) return la - lb;
  if (!!a.important !== !!b.important) return a.important ? -1 : 1;
  var da = a.due ? new Date(a.due).getTime() : Infinity, db = b.due ? new Date(b.due).getTime() : Infinity;
  return da - db || new Date(b.created || 0) - new Date(a.created || 0);
}
function todoUid() { return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); }
/* the people a to-do can go to: everyone who signs in */
function todoPeople() { return D().users.filter(function (u) { return u.active; }); }
function todoLog(text) { DB.log('Changed', 'To-do', '', text); }
function todoSave(t, isNew, text) {
  if (isNew) DB.add('todos', t, { first: true, text: text, label: 'to-do' });
  else DB.update('todos', t, {}, { text: text, label: 'to-do' });
}

/* ---------- one row ---------- */
function todoRow(t, showWho) {
  var late = todoLate(t), un = !t.done && todoMine(t) ? todoUnseen(t) : [], last = (t.alerts || []).slice(-1)[0], boss = todoBoss(), m = todoMe(), al = '';
  if (un.length) { var a = un[un.length - 1]; al = '<div class="td-al bad">' + i('bell-ringing') + '<span><b>' + esc(a.auto ? 'Past its due time' : 'Alert from ' + todoName(a.by).split(' ')[0]) + '</b>' + (a.msg ? ': ' + esc(a.msg) : '') + '</span></div>'; }
  else if (last && !t.done && (boss || last.by === m)) {
    var seen = (last.to || []).filter(function (s) { return last.seen && last.seen[s]; }), not = (last.to || []).filter(function (s) { return seen.indexOf(s) < 0; });
    al = '<div class="td-al">' + i('bell') + '<span>' + esc(last.auto ? 'Alerted when it went past due' : 'Alert sent ' + todoAgo(last.at)) + ' · ' + (not.length ? (seen.length ? 'Seen by ' + esc(todoNames(seen)) + ', not yet ' + esc(todoNames(not)) : 'Not seen yet') : 'Seen by ' + esc(todoNames(seen))) + '</span></div>';
  }
  var who = showWho ? '<span class="td-who">' + (t.staff || []).slice(0, 3).map(function (s) { return UI.avatar(todoName(s)); }).join('') + esc(todoNames(t.staff) || 'Nobody') + '</span>' : '';
  return '<div class="td-row' + (late ? ' late' : '') + (t.done ? ' done' : '') + (un.length ? ' alerted' : '') + '">' +
    '<button type="button" class="td-tick" data-td="tick" data-v="' + esc(t.id) + '" aria-pressed="' + !!t.done + '" aria-label="' + (t.done ? 'Mark as not done' : 'Mark as done') + '"' + (todoCanTick(t) ? '' : ' disabled') + '><span class="td-c">' + i('check') + '</span></button>' +
    '<button type="button" class="td-main" data-td="open" data-v="' + esc(t.id) + '"><span class="td-t">' + (t.important ? '<span class="td-imp" title="Important">!</span>' : '') + esc(t.title) + '</span>' + (t.note ? '<span class="td-n">' + esc(t.note) + '</span>' : '') +
    '<span class="td-m">' + (t.done ? '<span>' + i('check') + 'Done ' + esc(t.doneAt ? todoAgo(t.doneAt) : '') + (t.doneBy && t.doneBy !== m ? ' by ' + esc(todoFirst(t.doneBy)) : '') + '</span>' : t.due ? '<span class="' + (late ? 'bad' : '') + '">' + i('clock') + esc(todoDue(t)) + '</span>' : '') + who +
    (t.by && t.by !== m && !showWho ? '<span>From ' + esc(todoFirst(t.by)) + '</span>' : '') + '</span>' + al + '</button>' +
    (boss && !t.done && (t.staff || []).length ? UI.iconBtn('bell', 'Send an alert', { cls: 'td-bell', attrs: { 'data-td': 'alert', 'data-v': t.id } }) : '') + '</div>';
}

/* ---------- add or change ---------- */
function todoForm(o, pre) {
  if (o && !todoCanEdit(o)) return todoView(o);
  var boss = todoBoss(), isNew = !o, m = todoMe();
  var t = o ? JSON.parse(JSON.stringify(o)) : Object.assign({ id: 'td-' + todoUid(), title: '', note: '', staff: [m], due: null, important: false, done: false, alerts: [], by: m, created: NOW().toISOString() }, pre || {});
  var picker = null;
  var dr = UI.drawer({ title: isNew ? 'New to-do' : 'Change to-do', subtitle: isNew ? 'It goes on their list, and they get a notification' : (t.by ? 'Added by ' + todoName(t.by) : ''), width: 520,
    dirty: function (x) { var v = UI.form(x.body); return v.title !== (o ? o.title : '') || v.note !== (o ? o.note || '' : ''); },
    body: function (el) {
      var due = t.due ? new Date(t.due) : null;
      el.innerHTML = '<div class="col gap16">' + UI.input({ key: 'title', label: 'What needs doing', required: true, value: t.title, maxlength: 200, placeholder: 'For example: Wash the Myvi before 3 PM' }) +
        UI.textarea({ key: 'note', label: 'Details', value: t.note || '', rows: 3, maxlength: 1000, placeholder: 'Anything that helps (optional)' }) +
        (boss ? '<div class="td-pick"></div>' : '') +
        UI.dateTimeField({ key: 'due', label: 'Due (optional)', value: due, step: 15, chips: [{ label: 'Today 6 PM', run: function () { var x = NOW(); x.setHours(18, 0, 0, 0); return x; } }, { label: 'Tomorrow 10 AM', run: function () { var x = new Date(NOW().getTime() + DAY); x.setHours(10, 0, 0, 0); return x; } }] }) +
        UI.check({ key: 'important', label: 'Important (shows first, with a red mark)', checked: !!t.important }) + '<p class="ui-err td-err" hidden></p></div>';
      if (boss) picker = UI.staffPicker(el.querySelector('.td-pick'), { key: 'staff', label: 'Who does it', multi: true, values: (t.staff || []).slice(), source: 'users', onChange: function (v) { t.staff = v; } });
    },
    foot: [isNew ? { label: 'Cancel', kind: 'o' } : { label: 'Delete', kind: 't', icon: 'trash', onClick: function () { todoDelete(o); } }, { label: isNew ? 'Add to-do' : 'Save', icon: 'check', onClick: function (x) {
      var v = UI.form(x.body), er = x.body.querySelector('.td-err');
      if (!String(v.title || '').trim()) { er.textContent = 'Type what needs doing.'; er.hidden = false; return false; }
      if (!(t.staff || []).length) t.staff = [m];
      var due = v.due ? UI.parseDate(v.due) : null;
      if (due && !/T/.test(v.due)) due.setHours(18, 0, 0, 0);
      var rec = { title: v.title.trim(), note: String(v.note || '').trim(), staff: t.staff.slice(), due: due ? due.toISOString() : null, important: !!v.important };
      if (!o || o.due !== rec.due) rec.dueAlerted = false;
      if (isNew) { Object.assign(t, rec); todoSave(t, true, me().name + ' added the to-do "' + t.title + '" for ' + todoNames(t.staff)); UI.toast(t.staff.length === 1 && t.staff[0] === m ? 'Added to your list.' : 'Added. ' + todoNames(t.staff) + ' will get a notification.'); }
      else { Object.assign(o, rec); todoSave(o, false, me().name + ' changed the to-do "' + o.title + '"'); UI.toast('Saved.'); }
    } }],
    onClose: function () { if (CUR && CUR.ctx && S.page === 'todos') CUR.ctx.setParams({ todo: '', action: '' }); } });
  return dr;
}
function todoView(t) {
  var d = UI.dialog({ title: t.title, width: 'sm', body: function (el) {
    el.innerHTML = '<div class="col gap12">' + (t.by ? '<p class="b2">From ' + esc(todoName(t.by)) + '</p>' : '') + (t.note ? '<p style="white-space:pre-wrap">' + esc(t.note) + '</p>' : '') + (t.due ? '<p class="b2' + (todoLate(t) ? ' bad' : '') + '">' + esc(todoDue(t)) + '</p>' : '') +
      ((t.alerts || []).length ? '<div class="td-alhist">' + t.alerts.slice().reverse().map(function (a) { return '<div>' + i('bell') + '<span><b>' + esc(a.auto ? 'Past its due time' : todoName(a.by)) + '</b> · ' + esc(todoAgo(a.at)) + (a.msg ? '<br>' + esc(a.msg) : '') + '</span></div>'; }).join('') + '</div>' : '') + '</div>';
  }, foot: [{ label: 'Close', kind: 'o' }].concat(todoCanTick(t) ? [{ label: t.done ? 'Mark as not done' : 'Mark as done', icon: 'check', onClick: function () { todoTick(t); } }] : []) });
  return d;
}
function todoDelete(o) {
  UI.confirm({ title: 'Delete this to-do?', text: '"' + o.title + '" comes off everyone\'s list.', ok: 'Delete', danger: true }).then(function (y) {
    if (!y) return; UI.closeAll(); DB.remove('todos', o, { text: me().name + ' deleted the to-do "' + o.title + '"', label: 'to-do' }); UI.toast('To-do deleted.');
  });
}
function todoTick(t) {
  if (!todoCanTick(t)) return;
  var m = todoMe(), at = NOW().toISOString(), was = { done: !!t.done, doneAt: t.doneAt || null, doneBy: t.doneBy || null };
  var patch = { done: !t.done, doneAt: !t.done ? at : null, doneBy: !t.done ? m : null };
  if (patch.done) todoUnseen(t).forEach(function (a) { a.seen = a.seen || {}; a.seen[m] = at; });
  DB.update('todos', t, patch, { text: 'To-do "' + t.title + '" ' + (patch.done ? 'done' : 'opened again') + ' by ' + me().name, label: 'to-do' });
  UI.toast(patch.done ? 'Done.' : 'Opened again.', { action: { label: 'Undo', run: function () { DB.update('todos', t, was, { silent: true }); } } });
}

/* ---------- send an alert: one or more unfinished to-dos, to anyone ---------- */
function todoAlert(list, to) {
  list = (list || []).filter(function (t) { return t && !t.done; }); if (!list.length || !todoBoss()) return;
  var m = todoMe(), rec = (to || list.reduce(function (a, t) { (t.staff || []).forEach(function (s) { if (a.indexOf(s) < 0) a.push(s); }); return a; }, [])).filter(function (s) { return s !== m; });
  UI.dialog({ title: 'Send an alert', subtitle: list.length === 1 ? list[0].title : list.length + ' unfinished to-dos', width: 'md', body: function (el) {
    el.innerHTML = '<div class="col gap16">' + (list.length > 1 ? '<div class="td-allist">' + list.map(function (t) { return '<div>' + i('checkbox') + esc(t.title) + (todoLate(t) ? ' <span class="bad b2">late</span>' : '') + '</div>'; }).join('') + '</div>' : '') +
      '<div class="td-rec"></div><div><div class="b2" style="margin-bottom:6px">Quick message</div><div class="row wrap gap6">' + TODO_MSGS.map(function (x, k) { return '<button type="button" class="chip td-qm" data-m="' + k + '">' + esc(x) + '</button>'; }).join('') + '</div></div>' +
      UI.textarea({ key: 'msg', label: 'Message (optional)', rows: 3, maxlength: 300, placeholder: 'For example: The customer arrives at 3 PM' }) +
      '<p class="b2">They get a phone notification now, and FMS shows it until they answer. You see when they have seen it.</p><p class="ui-err td-err" hidden></p></div>';
    UI.staffPicker(el.querySelector('.td-rec'), { key: 'to', label: 'Send to', multi: true, values: rec.slice(), source: 'users', exclude: [m], onChange: function (v) { rec = v; } });
    el.querySelectorAll('[data-m]').forEach(function (b) { b.addEventListener('click', function () { el.querySelector('[data-key="msg"]').value = TODO_MSGS[+b.getAttribute('data-m')]; }); });
  }, foot: [{ label: 'Cancel', kind: 'o' }, { label: 'Send alert', icon: 'bell-ringing', onClick: function (x) {
    var er = x.body.querySelector('.td-err'); if (!rec.length) { er.textContent = 'Choose who gets the alert.'; er.hidden = false; return false; }
    var msg = String(UI.form(x.body).msg || '').trim(), at = NOW().toISOString();
    list.forEach(function (t) { DB.update('todos', t, { alerts: (t.alerts || []).concat([{ id: todoUid(), at: at, by: m, to: rec.slice(), msg: msg, seen: {} }]).slice(-20) }, { text: me().name + ' sent an alert about "' + t.title + '" to ' + todoNames(rec), label: 'to-do' }); });
    UI.toast('Alert sent to ' + todoNames(rec) + '.');
  } }] });
}

/* ---------- an alert for me: a dialog until I answer it ---------- */
var TODO_ALERT_OPEN = false;
function todoAlertCheck() {
  if (!window.FMS_REAL && !(S && S.sec === 'dash')) return;
  if (typeof D !== 'function' || !D() || !me() || TODO_ALERT_OPEN || (UI.top && UI.top())) return;
  var m = todoMe(), items = todoList().filter(function (t) { return !t.done && todoMine(t) && todoUnseen(t).length; }).map(function (t) { return { t: t, a: todoUnseen(t).slice(-1)[0] }; });
  if (!items.length) return;
  TODO_ALERT_OPEN = true;
  var seenAll = function () { var at = NOW().toISOString(); items.forEach(function (x) { todoUnseen(x.t).forEach(function (a) { a.seen = a.seen || {}; a.seen[m] = at; }); DB.update('todos', x.t, {}, { silent: true }); }); };
  UI.dialog({ title: items.length === 1 ? (items[0].a.auto ? 'A to-do is past its due time' : 'Alert from ' + todoName(items[0].a.by)) : items.length + ' alerts for you', width: 'md', alert: true,
    body: function (el) {
      el.innerHTML = '<div class="td-alert"><div class="td-ring">' + i('bell-ringing') + '</div><p>Please finish ' + (items.length === 1 ? 'it' : 'these') + ' and tick ' + (items.length === 1 ? 'it' : 'them') + ' off.</p>' +
        items.map(function (x) { return '<div class="td-alitem" data-id="' + esc(x.t.id) + '"><div class="grow"><b>' + esc(x.t.title) + '</b>' + (x.a.msg ? '<div class="td-almsg">"' + esc(x.a.msg) + '"' + (items.length > 1 && !x.a.auto ? ' · ' + esc(todoFirst(x.a.by)) : '') + '</div>' : '') + (x.t.due ? '<small class="' + (todoLate(x.t) ? 'bad' : 'b2') + '">' + esc(todoDue(x.t)) + '</small>' : '') + '</div>' +
          UI.btn('Done', { size: 'sm', icon: 'check', attrs: { 'data-aldone': x.t.id } }) + '</div>'; }).join('') + '</div>';
      UI.on(el, 'click', '[data-aldone]', function (ev, b) {
        var t = byId(todoList(), b.getAttribute('data-aldone')); if (!t) return; var at = NOW().toISOString();
        todoUnseen(t).forEach(function (a) { a.seen = a.seen || {}; a.seen[m] = at; });
        DB.update('todos', t, { done: true, doneAt: at, doneBy: m }, { text: 'To-do "' + t.title + '" done by ' + me().name, label: 'to-do' });
        var row = b.closest('.td-alitem'); row.classList.add('ok'); b.outerHTML = '<span class="chip ok">' + i('check') + 'Done</span>';
      });
    },
    foot: [{ label: 'Open my to-do list', kind: 'o', onClick: function () { seenAll(); setTimeout(function () { go('todos', { tab: 'mine' }); }, 0); } }, { label: 'OK, I have seen it', icon: 'check', onClick: function () { seenAll(); } }],
    onClose: function () { TODO_ALERT_OPEN = false; } });
}
setInterval(function () { try { todoAlertCheck(); } catch (e) { console.warn(e); } }, 6000);

/* ---------- the page ---------- */
PAGES['todos'] = {
  title: 'To-do list',
  search: [{ label: 'New to-do', icon: 'list-check', hint: 'To-do list', run: function () { todoForm(null); } }],
  render: function (root, ctx) {
    var st = ctx.state, p = ctx.params || {}, boss = todoBoss(), m = todoMe();
    var tab = p.tab || st.tab || 'mine'; if (tab === 'all' && !boss) tab = 'mine'; st.tab = tab; st.q = st.q || '';
    function draw() {
      var all = todoList(), q = st.q.trim(), match = function (t) { return !q || UI.wordsMatch([t.title, t.note, todoNames(t.staff)].join(' ').toLowerCase(), q.toLowerCase()); };
      var mineN = todoMyOpen(), allN = all.filter(function (t) { return !t.done; }).length, body = '';
      var sec = function (title, list, bad, who) { return list.length ? '<div class="td-sec' + (bad ? ' bad' : '') + '">' + esc(title) + '<span>' + list.length + '</span></div>' + list.map(function (t) { return todoRow(t, who); }).join('') : ''; };
      if (tab === 'mine') {
        var mine = all.filter(function (t) { return !t.done && todoMine(t) && match(t); }).sort(todoSort), t0 = new Date(NOW()).setHours(0, 0, 0, 0), g = { al: [], late: [], today: [], later: [], none: [] };
        mine.forEach(function (t) { if (todoUnseen(t).length) g.al.push(t); else if (todoLate(t)) g.late.push(t); else if (!t.due) g.none.push(t); else if (new Date(t.due) < t0 + DAY) g.today.push(t); else g.later.push(t); });
        body = sec('Alerts for you', g.al, 1) + sec('Late', g.late, 1) + sec('Today', g.today) + sec('Coming up', g.later) + sec('No due time', g.none);
        if (!mine.length) body = UI.empty({ icon: 'list-check', title: q ? 'Nothing matches' : 'Nothing on your list', text: q ? 'Clear the search.' : 'Add something you need to do.' });
      } else if (tab === 'all') {
        var open = all.filter(function (t) { return !t.done && match(t); }), byP = {};
        open.forEach(function (t) { (t.staff && t.staff.length ? t.staff : ['']).forEach(function (s) { (byP[s] = byP[s] || []).push(t); }); });
        var ids = Object.keys(byP).sort(function (a, b) { return byP[b].filter(todoLate).length - byP[a].filter(todoLate).length || byP[b].length - byP[a].length; });
        body = ids.length ? '<div class="td-grid">' + ids.map(function (sid) {
          var list = byP[sid].sort(todoSort), late = list.filter(todoLate).length;
          return '<div class="card td-pcard"><div class="td-ph">' + UI.avatar(sid ? todoName(sid) : '?') + '<div class="grow"><b>' + esc(sid ? todoName(sid) + (sid === m ? ' (me)' : '') : 'Nobody given yet') + '</b><small>' + list.length + ' open' + (late ? ' · <span class="bad">' + late + ' late</span>' : '') + '</small></div>' +
            (sid && sid !== m ? UI.btn('Alert', { kind: 'o', size: 'sm', icon: 'bell-ringing', attrs: { 'data-td': 'alertp', 'data-v': sid } }) : '') + '</div>' + list.map(function (t) { return todoRow(t, (t.staff || []).length > 1); }).join('') + '</div>';
        }).join('') + '</div>' : UI.empty({ icon: 'list-check', title: 'No open to-dos', text: 'Everything given out is done.' });
      } else {
        var since = NOW().getTime() - 30 * DAY, done = all.filter(function (t) { return t.done && (boss || todoMine(t) || t.by === m) && match(t) && new Date(t.doneAt || t.created || 0).getTime() >= since; }).sort(function (a, b) { return new Date(b.doneAt || 0) - new Date(a.doneAt || 0); });
        body = done.length ? done.map(function (t) { return todoRow(t, boss); }).join('') + '<p class="b2 td-foot">Done in the last 30 days</p>' : UI.empty({ icon: 'check', title: 'Nothing done in the last 30 days' });
      }
      root.querySelector('.td-tabs').innerHTML = [['mine', 'My list', mineN], boss ? ['all', 'Everyone', allN] : null, ['done', 'Done', 0]].filter(Boolean).map(function (x) { return '<button type="button" role="tab" aria-selected="' + (tab === x[0]) + '" class="td-tab' + (tab === x[0] ? ' on' : '') + '" data-td="tab" data-v="' + x[0] + '">' + x[1] + (x[2] ? ' <span class="td-cnt">' + x[2] + '</span>' : '') + '</button>'; }).join('');
      root.querySelector('.td-body').innerHTML = body;
    }
    root.innerHTML = '<div class="pg-h"><div><h1>To-do list</h1><p>' + (boss ? 'Your own list, and everyone\'s. Give a to-do to anyone, and send an alert when something is not done.' : 'What you need to do. Tick each one off when it is done.') + '</p></div><div class="acts">' + UI.btn('New to-do', { icon: 'plus', attrs: { 'data-td': 'new' } }) + '</div></div>' +
      '<div class="card td-card"><div class="td-bar"><div class="td-tabs" role="tablist"></div><label class="td-q">' + i('search') + '<input type="search" placeholder="Search to-dos" aria-label="Search to-dos" value="' + esc(st.q) + '"></label></div><div class="td-body"></div></div>';
    draw();
    var qi = root.querySelector('.td-q input'), qt; qi.addEventListener('input', function () { clearTimeout(qt); qt = setTimeout(function () { st.q = qi.value; draw(); }, 150); });
    UI.on(root, 'click', '[data-td]', function (ev, el) {
      var a = el.getAttribute('data-td'), v = el.getAttribute('data-v'), t = v ? byId(todoList(), v) : null;
      if (a === 'tab') { tab = st.tab = v; ctx.setParams({ tab: v }, true); draw(); }
      else if (a === 'new') todoForm(null, tab === 'all' ? {} : null);
      else if (a === 'tick' && t) todoTick(t);
      else if (a === 'open' && t) { todoForm(t); if (todoCanEdit(t)) ctx.setParams({ todo: t.id }, true); }
      else if (a === 'alert' && t) todoAlert([t]);
      else if (a === 'alertp') todoAlert(todoList().filter(function (x) { return !x.done && (x.staff || []).indexOf(v) >= 0; }).sort(todoSort), [v]);
    });
    ctx.on('data', function () { if (document.contains(root)) draw(); });
    if (!UI.top()) {
      if (p.todo && byId(todoList(), p.todo)) setTimeout(function () { todoForm(byId(todoList(), p.todo)); }, 0);
      else if (p.action === 'add' && !st.added) { st.added = 1; setTimeout(function () { todoForm(null); }, 0); }
    }
  },
  onData: function () {}
};

/* the sample (not the real app): a few made-up to-dos for each company */
DATA_INIT.push(function (d) {
  if (d.todos) return;
  var us = d.users.filter(function (u) { return u.active; }), own = (us.filter(function (u) { return u.superAdmin; })[0] || us[0] || {}).id, oth = us.filter(function (u) { return u.id !== own; }).map(function (u) { return u.id; });
  var p = function (k) { return oth[k % Math.max(1, oth.length)] || own; }, now = NOW().getTime(), iso = function (ms) { return new Date(ms).toISOString(); };
  d.todos = [
    { id: 'td1', title: 'Wash the Myvi before the 3 PM pick-up', note: 'Inside and out, and fill the tank.', staff: [p(0)], due: iso(now - 50 * 60000), important: true, done: false, by: own, created: iso(now - 5 * 36e5), alerts: [] },
    { id: 'td2', title: 'Renew road tax for the Axia', note: '', staff: [p(1)], due: iso(now + 26 * 36e5), important: false, done: false, by: own, created: iso(now - DAY), alerts: [{ id: 'tda1', at: iso(now - 2 * 36e5), by: own, to: [p(1)], msg: 'Please update me on this', seen: {} }] },
    { id: 'td3', title: 'Collect the spare key from the workshop', note: 'Ask for Ah Seng.', staff: [p(2)], due: null, important: false, done: false, by: own, created: iso(now - 3 * 36e5), alerts: [] },
    { id: 'td4', title: 'Call the insurance about the claim', note: '', staff: [own], due: iso(now + 4 * 36e5), important: false, done: false, by: own, created: iso(now - 36e5), alerts: [] },
    { id: 'td5', title: 'Top up the office printer paper', note: '', staff: [p(0)], due: null, important: false, done: true, doneAt: iso(now - 3 * 36e5), doneBy: p(0), by: own, created: iso(now - 2 * DAY), alerts: [] }
  ];
});

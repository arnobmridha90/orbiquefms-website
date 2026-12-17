/* ===================================================================
   Pages: Transactions (#page=tx-menu) and Documents (#page=documents)
   Arnob, 16 Dec 2026: clicking Transactions or Documents in the left menu shows its choices here, in the main pane
   (the phone shows them as a first page); choosing one opens that page, which has a link back to this one.
   The choices come from HUBS in shell.js (txMenuItems, docMenuItems), so the menu, the search and this page agree.
   Transactions shows its three groups (txGroups, 17 Dec 2026); each opens its first page, which has tabs for the rest.
   =================================================================== */
function hubPage(key) {
  return {
    title: HUBS[key].title,
    render: function (root) {
      var hb = HUBS[key], kids = hb.groups ? hb.groups().map(function (g) { var f = g.kids[0]; return [g.label, g.icon, f[2], f[3], true, g.line]; }) : hb.kids();
      var html = '<div class="pg-h"><div><h1>' + esc(hb.title) + '</h1><p>' + esc(hb.intro) + '</p></div></div>';
      if (!kids.length) html += UI.alert('You have no access to anything under ' + hb.title + '. Ask an owner to switch it on in Team & access.', 'info');
      else html += '<div class="hub-list">' + kids.map(function (x, k) {
        return '<button type="button" class="card hub-row" data-k="' + k + '">' + '<span class="hub-ic">' + i(x[1]) + '</span><span class="hub-t"><b>' + esc(x[0]) + '</b>' + (x[5] ? '<small>' + esc(x[5]) + '</small>' : '') + '</span>' + i('chevron-right', 'hub-chev') + '</button>';
      }).join('') + '</div>';
      root.innerHTML = html;
      root.addEventListener('click', function (ev) {
        var b = ev.target.closest('.hub-row'); if (!b) return;
        var x = kids[+b.getAttribute('data-k')]; if (x) go(x[2], Object.assign({}, x[3] || {}));
      });
    }
  };
}
PAGES['tx-menu'] = hubPage('transactions');
PAGES['documents'] = hubPage('documents');

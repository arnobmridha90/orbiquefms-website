/* RecPatch: save only what this phone or computer changed, never its whole copy of a record.
   A copy can be old (the app was open for hours and missed live updates). Saving it whole put back what the record
   looked like hours before (VEN-00745, 19 Dec 2026: a payment recorded on an old copy un-signed the booking).
   RecPatch.diff(base, next) compares the copy as it was last read or saved (base) with the copy now (next) and returns
   only the changes; the database function fms_patch_records (migration 0014) applies them to the record as it is now:
     set:    {key: value}            keys whose value changed
     unset:  [key]                   keys removed here
     items:  {key: {up: [], del: []}} lists of things with an id (payments, photos...): only the items changed here
     append: {key: [lines]}          lists without ids that only grew here (the booking log): only the new lines
   null when nothing changed. */
(function (w) {
  'use strict';
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }
  function idList(a) { return Array.isArray(a) && a.every(function (x) { return x && typeof x === 'object' && !Array.isArray(x) && typeof x.id === 'string' && x.id; }); }
  function diff(base, next) {
    base = base || {}; next = next || {};
    var p = { set: {}, unset: [], items: {}, append: {} }, any = false;
    Object.keys(base).forEach(function (k) { if (!(k in next) || next[k] === undefined) { p.unset.push(k); any = true; } });
    Object.keys(next).forEach(function (k) {
      var a = base[k], b = next[k];
      if (b === undefined || stable(a) === stable(b)) return;
      any = true;
      if (Array.isArray(b) && idList(b) && (a == null || idList(a))) {
        var was = {}; (a || []).forEach(function (x) { was[x.id] = stable(x); });
        var now = {}, up = [];
        b.forEach(function (x) { now[x.id] = 1; if (was[x.id] !== stable(x)) up.push(x); });
        var del = Object.keys(was).filter(function (id) { return !now[id]; });
        p.items[k] = { up: up, del: del };
      } else if (Array.isArray(b) && Array.isArray(a) && b.length > a.length && a.every(function (x, i) { return stable(x) === stable(b[i]); })) {
        p.append[k] = b.slice(a.length);
      } else p.set[k] = b;
    });
    return any ? p : null;
  }
  w.RecPatch = { diff: diff, stable: stable };
})(typeof window !== 'undefined' ? window : globalThis);

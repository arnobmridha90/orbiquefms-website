// Practice-card test of the ID reader (app/m/js/idcrop.js) in a real browser.
//   python3 -m http.server 8765 -d <www>   where <www> has m -> app/m, h.html (loads /m/js/idcrop.js) and <set> -> the cards folder
//   python3 gen.py <www>/<set> [seed];  KNOWN=known.json node run.js <set> [kind] [limit]
// known.json: [{id, name, ic, passport}] the people to match with. Prints accuracy and seconds per card.
const { chromium } = require('playwright');
const fs = require('fs');
const set = process.argv[2] || 's1', only = process.argv[3] || '', lim = +process.argv[4] || 999;
const norm = s => String(s || '').toUpperCase().replace(/\b(BINTI|BINTE|BIN|BT|B|A\/L|A\/P|AL|AP|ANAK)\b/g, ' ').replace(/[^A-Z]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
(async () => {
  const cases = JSON.parse(fs.readFileSync(`${process.env.WWW || '/tmp/idtest/www'}/${set}/cases.json`)).filter(c => !only || c.kind === only).slice(0, lim);
  const known = JSON.parse(fs.readFileSync(process.env.KNOWN || 'known.json', 'utf8'));
  const b = await chromium.launch(); const p = await b.newPage();
  p.on('console', m => { if (m.type() === 'error') console.log('console:', m.text()); });
  await p.goto('http://localhost:8765/h.html');
  await p.evaluate(() => IdRead.worker());
  const stat = {}; const fails = [];
  for (const c of cases) {
    const r = await p.evaluate(async ([c, known]) => { const t = performance.now(); const r = await IdRead.read('/' + c.set + '/' + c.file, c.kind, null, { known }); return { f: r.fields, match: r.match, ms: performance.now() - t }; }, [{ ...c, set }, known]);
    const s = stat[c.kind] = stat[c.kind] || { n: 0, ms: 0 }; s.n++; s.ms += r.ms;
    const f = r.f, chk = { name: norm(f.name) === norm(c.name), raw: norm(f.nameRead || f.name) === norm(c.name) };
    if (c.kind !== 'passport') chk.ic = (f.ic || '') === c.ic; else { chk.passport = f.passport === c.passport; chk.expiry = f.expiry === c.expiry; }
    if (c.kind === 'licence') chk.exp = f.licenceExp === c.licenceExp;
    if (r.match) chk.match = norm(r.match.name) === norm(c.name);
    for (const k in chk) { s[k] = (s[k] || 0) + (chk[k] ? 1 : 0); if (!chk[k]) fails.push(`${c.file} ${k}: got ${JSON.stringify(k === 'match' ? r.match.name : k === 'raw' ? (f.nameRead || f.name) : f[k === 'exp' ? 'licenceExp' : k])} want ${JSON.stringify(c[k === 'exp' ? 'licenceExp' : (k === 'match' || k === 'raw') ? 'name' : k])}`); }
    s.matched = (s.matched || 0) + (r.match && norm(r.match.name) === norm(c.name) ? 1 : 0);
  }
  for (const k in stat) { const s = stat[k]; console.log(k, 'n=' + s.n, 'avg ' + (s.ms / s.n / 1000).toFixed(2) + 's', Object.keys(s).filter(x => !['n', 'ms'].includes(x)).map(x => x + ' ' + Math.round(100 * s[x] / s.n) + '%').join('  ')); }
  fs.writeFileSync('fails.txt', fails.join('\n')); console.log(fails.length, 'misses -> fails.txt');
  await b.close();
})();

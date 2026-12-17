// Real-photo test of the ID reader: per-photo results, matching against the company customers. See README "Real photos".
// WWW=<www> KNOWN=<known.json> [PAR=3] [NEW=1 (each person left out: must match nobody)] [LOG=results.jsonl (saves each, resumes)] node real.js <set> [kind] [limit] [out.json]
const { chromium } = require('playwright');
const fs = require('fs');
const set = process.argv[2], only = process.argv[3] || '', lim = +process.argv[4] || 9999, outF = process.argv[5] || 'res.json';
const norm = s => String(s || '').toUpperCase().replace(/\b(BINTI|BINTE|BIN|BT|B|A\/L|A\/P|AL|AP|ANAK)\b/g, ' ').replace(/[^A-Z]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
const dig = s => String(s || '').replace(/\D/g, '');
(async () => {
  const done = new Set(process.env.LOG && fs.existsSync(process.env.LOG) ? fs.readFileSync(process.env.LOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).file) : []);
  const cases = JSON.parse(fs.readFileSync(`${process.env.WWW}/${set}/cases.json`)).filter(c => !only || c.kind === only).filter(c => !done.has(c.file)).slice(0, lim);
  const known = JSON.parse(fs.readFileSync(process.env.KNOWN, 'utf8'));
  const N = +process.env.PAR || 1;
  const b = await chromium.launch();
  const res = []; let idx = 0;
  async function lane() {
    const p = await b.newPage(); await p.goto('http://localhost:8765/h.html'); await p.evaluate(o => { if (o) Object.assign(IdRead.opts, o); return IdRead.worker(); }, process.env.OPT ? JSON.parse(process.env.OPT) : null);
    while (idx < cases.length) {
      const c = cases[idx++]; const kn = process.env.NEW ? known.filter(k => k.id !== c.cust && norm(k.name) !== norm(c.name)) : known;
      let r;
      try { r = await p.evaluate(async ([c, known]) => { const t = performance.now(); const r = await IdRead.read('/' + c.set + '/' + c.file, c.kind, null, { known }); return { f: r.fields, match: r.match ? { id: r.match.id, name: r.match.name, by: r.match.by } : null, ms: performance.now() - t }; }, [{ ...c, set }, kn]); }
      catch (e) { r = { f: {}, match: null, ms: 0, err: String(e).slice(0, 200) }; }
      const f = r.f || {};
      const o = { file: c.file, kind: c.kind, ms: Math.round(r.ms), match: r.match, right: !!(r.match && (r.match.id === c.cust || norm(r.match.name) === norm(c.name))), wrong: !!(r.match && r.match.id !== c.cust && norm(r.match.name) !== norm(c.name)),
        name: norm(f.name) === norm(c.name), gotName: f.nameRead || f.name || '', err: r.err };
      if (c.kind === 'passport') { o.num = !!c.passport && (f.passport || '') === c.passport; o.gotNum = f.passport; }
      else if (dig(c.ic).length === 12) { o.num = dig(f.ic) === dig(c.ic); o.gotNum = f.ic; }
      res.push(o); if (process.env.LOG) fs.appendFileSync(process.env.LOG, JSON.stringify(o) + '\n');
    }
    await p.close();
  }
  await Promise.all(Array.from({ length: N }, lane));
  fs.writeFileSync(outF, JSON.stringify(res));
  const by = {}; res.forEach(o => { const s = by[o.kind] = by[o.kind] || { n: 0, ms: 0, right: 0, wrong: 0, name: 0, num: 0, numN: 0 }; s.n++; s.ms += o.ms; s.right += o.right; s.wrong += o.wrong; s.name += o.name; if ('num' in o) { s.numN++; s.num += o.num; } });
  for (const k in by) { const s = by[k]; console.log(k.padEnd(9), 'n=' + s.n, 'avg ' + (s.ms / s.n / 1000).toFixed(2) + 's', 'right ' + Math.round(100 * s.right / s.n) + '%', 'wrong ' + s.wrong, 'name ' + Math.round(100 * s.name / s.n) + '%', 'number ' + Math.round(100 * s.num / (s.numN || 1)) + '% of ' + s.numN); }
  await b.close();
})();

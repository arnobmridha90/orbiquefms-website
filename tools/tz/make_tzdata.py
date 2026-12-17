"""Writes app/m/js/tzdata.js: every country with its time zones (from the system tz database), for the
Location and Time zone pickers. Run again only to refresh the list: python3 tools/tz/make_tzdata.py"""
import json, os, subprocess
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
names = {}
for line in open('/usr/share/zoneinfo/iso3166.tab'):
    if line.startswith('#') or not line.strip(): continue
    cc, name = line.rstrip('\n').split('\t')[:2]; names[cc] = name
known = set(json.loads(subprocess.check_output(['node', '-e', "console.log(JSON.stringify(Intl.supportedValuesOf('timeZone')))"])))
zones = {}
for line in open('/usr/share/zoneinfo/zone.tab'):
    if line.startswith('#') or not line.strip(): continue
    p = line.rstrip('\n').split('\t'); cc, z = p[0], p[2]
    zones.setdefault(cc, []).append(z)   # every zone, also ones a browser lists under an older name (Asia/Kolkata = Asia/Calcutta)
rows = sorted(([cc, names.get(cc, cc), zs] for cc, zs in zones.items()), key=lambda r: r[1])
js = ('/* Countries and their time zones, for the Location and Time zone pickers (made by tools/tz/make_tzdata.py). */\n'
      'window.FMS_TZDATA = ' + json.dumps(rows, separators=(',', ':')) + ';\n')
open(os.path.join(ROOT, 'app', 'm', 'js', 'tzdata.js'), 'w').write(js)
print(len(rows), 'countries', sum(len(r[2]) for r in rows), 'zones', len(js), 'bytes')

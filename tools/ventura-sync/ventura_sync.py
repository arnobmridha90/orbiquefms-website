"""One-way sync: Ventura's database -> Orbique FMS, every few minutes.

Runs on Ventura's server (cron). It only READS Ventura's database (a MySQL login that can do nothing but SELECT) and the
upload folders, and only WRITES to the FMS company in Supabase. Ventura's app is never changed.

Each run:
  1. Exports the whole database into FMS records with ventura_export.export() (same mapping as the first import).
  2. Compares every record with what the last run sent (fingerprints in STATE_DIR/state.json).
  3. Sends only new or changed records; records that disappeared from Ventura are marked deleted in FMS (never removed).
  4. Uploads photos and documents that FMS does not have yet (at most FILE_BUDGET_MB per run, so the first big copy is
     spread over many runs and never loads the server).
A lock file stops two runs overlapping. Nothing is printed that holds a secret.

    python3 ventura_sync.py --config /etc/ventura-sync/env            normal run (cron)
    python3 ventura_sync.py --config /etc/ventura-sync/env --dry-run  shows what would be sent, sends nothing

Config file (KEY=VALUE lines, root/sync-user only, chmod 600):
    MYSQL_DEFAULTS=/etc/ventura-sync/my.cnf   [client] user/password of the read-only MySQL login
    MYSQL_DB=ventura
    FMS_URL=https://<project>.supabase.co
    FMS_SERVICE_KEY=<service role key: paste it yourself, never in a chat>
    FMS_SLUG=ventura
    MEDIA_ROOT=/var/www/ventura-api/media
    PRIVATE_MEDIA_ROOT=/var/www/ventura-api/media_private
    STATE_DIR=/var/lib/ventura-sync
    FILE_BUDGET_MB=300
"""
import argparse
from collections import defaultdict
import base64
import fcntl
import hashlib
import json
import mimetypes
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'ventura-import'))
sys.path.insert(0, os.path.join(HERE, 'vendor', 'PyMySQL-1.1.1-py3-none-any.whl'))   # pure Python, so no pip needed on the server
import ventura_export  # noqa: E402
import ventura_writeback  # noqa: E402

BATCH = 100


def read_config(path):
    cfg = {}
    for line in open(path):
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            k, v = line.split('=', 1)
            cfg[k.strip()] = v.strip().strip('"').strip("'")
    for k in ('MYSQL_DEFAULTS', 'MYSQL_DB', 'FMS_URL', 'FMS_SLUG', 'STATE_DIR'):
        if not cfg.get(k):
            sys.exit('config: %s is missing' % k)
    if not cfg.get('FMS_SERVICE_KEY') and not (cfg.get('SYNC_CLIENT_ID') and cfg.get('SYNC_KEY')):
        sys.exit('config: set SYNC_CLIENT_ID and SYNC_KEY (key pair), or FMS_SERVICE_KEY')
    cfg.setdefault('MEDIA_ROOT', '/var/www/ventura-api/media')
    cfg.setdefault('PRIVATE_MEDIA_ROOT', '/var/www/ventura-api/media_private')
    cfg['FILE_BUDGET_MB'] = int(cfg.get('FILE_BUDGET_MB') or 300)
    return cfg


def fp(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(',', ':'), default=str).encode()).hexdigest()[:24]


class FMS:
    """Service-key mode (FMS_SERVICE_KEY): talks to Supabase REST and Storage directly."""
    def __init__(self, cfg):
        self.url = cfg['FMS_URL'].rstrip('/')
        self.key = cfg['FMS_SERVICE_KEY']
        self.slug = cfg['FMS_SLUG']
        self.org = None

    def call(self, method, path, body=None, headers=None, raw=None, ctype='application/json'):
        h = {'apikey': self.key}
        if self.key.startswith('eyJ'):           # legacy service_role key (a JWT); new sb_secret_ keys go in apikey only
            h['Authorization'] = 'Bearer ' + self.key
        data = None
        if raw is not None:
            data, h['Content-Type'] = raw, ctype
        elif body is not None:
            data, h['Content-Type'] = json.dumps(body, ensure_ascii=False, default=str).encode(), 'application/json'
        h.update(headers or {})
        return http(self.url + path, method, data, h)

    def hello(self):
        org = self.call('GET', '/rest/v1/orgs?slug=eq.%s&select=id,next_no' % urllib.parse.quote(self.slug))
        if not org:
            sys.exit('FMS has no company "%s" yet.' % self.slug)
        self.org = org[0]['id']
        return org[0]

    def upsert(self, table, rows):
        conflict = {'records': 'org_id,coll,id', 'blobs': 'org_id,key', 'import_map': 'org_id,source,source_table,source_id', 'staff_logins': 'org_id,staff_id'}[table]
        for r in rows:
            r['org_id'] = self.org
        for i in range(0, len(rows), BATCH):
            self.call('POST', '/rest/v1/%s?on_conflict=%s' % (table, conflict), rows[i:i + BATCH],
                      {'Prefer': 'resolution=merge-duplicates,return=minimal'})

    def mark_deleted(self, coll, ids):
        q = ','.join('"%s"' % x.replace('"', '') for x in ids)
        self.call('PATCH', '/rest/v1/records?org_id=eq.%s&coll=eq.%s&id=in.(%s)' % (self.org, urllib.parse.quote(coll), urllib.parse.quote(q)),
                  {'deleted': True}, {'Prefer': 'return=minimal'})

    def next_no(self, n):
        self.call('PATCH', '/rest/v1/orgs?id=eq.%s&next_no=lt.%d' % (self.org, n), {'next_no': n}, {'Prefer': 'return=minimal'})

    def upload(self, path, body, ctype):
        self.call('POST', '/storage/v1/object/company-files/%s/%s' % (self.org, urllib.parse.quote(path)), raw=body, ctype=ctype,
                  headers={'x-upsert': 'true'})

    # ---- two-way sync (ventura_writeback.py): what people changed in FMS
    def changes(self, colls, since, ids_only=False):
        out, step = [], 1000
        sel = 'coll,id,updated_at' if ids_only else 'coll,id,data,deleted,updated_at,updated_by'
        while True:
            q = ('/rest/v1/records?org_id=eq.%s&coll=in.(%s)&updated_by=not.is.null&select=%s&order=updated_at.asc,id.asc&limit=%d&offset=%d'
                 % (self.org, ','.join(colls), sel, step, len(out)))
            if since:
                q += '&updated_at=gt.' + urllib.parse.quote(since)
            part = self.call('GET', q) or []
            out += part
            if len(part) < step:
                return out

    def members(self):
        return self.call('GET', '/rest/v1/members?org_id=eq.%s&select=user_id,staff_id' % self.org) or []

    def record(self, coll, rid):
        r = self.call('GET', '/rest/v1/records?org_id=eq.%s&coll=eq.%s&id=eq.%s&select=data' % (self.org, coll, urllib.parse.quote(rid)))
        return r[0]['data'] if r else None

    def bookings_of(self, cust):
        q = '/rest/v1/records?org_id=eq.%s&coll=eq.bookings&deleted=eq.false&data->>cust=eq.%s&select=id' % (self.org, urllib.parse.quote(cust))
        return self.call('GET', q) or []

    def of(self, coll, field, value):
        """The records of one collection whose data.<field> is value (deductions of a booking and the like)."""
        q = '/rest/v1/records?org_id=eq.%s&coll=eq.%s&deleted=eq.false&data->>%s=eq.%s&select=id,data' % (self.org, coll, field, urllib.parse.quote(str(value)))
        return [r['data'] for r in self.call('GET', q) or []]

    def patch_record(self, coll, rid, data):
        self.call('PATCH', '/rest/v1/records?org_id=eq.%s&coll=eq.%s&id=eq.%s' % (self.org, coll, urllib.parse.quote(rid)),
                  {'data': data, 'updated_by': None}, {'Prefer': 'return=minimal'})

    def download(self, path):
        h = {'apikey': self.key}
        if self.key.startswith('eyJ'):
            h['Authorization'] = 'Bearer ' + self.key
        req = urllib.request.Request(self.url + '/storage/v1/object/company-files/%s/%s' % (self.org, urllib.parse.quote(path)), headers=h)
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read(), r.headers.get('Content-Type')

    def blob(self, key):
        r = self.call('GET', '/rest/v1/blobs?org_id=eq.%s&key=eq.%s&select=data' % (self.org, urllib.parse.quote(key))) or []
        return ((r[0]['data'] or {}).get('v')) if r else None

    def put_problems(self, items):
        old = self.call('GET', '/rest/v1/blobs?org_id=eq.%s&key=eq.syncProblems&select=data' % self.org) or []
        keep = ((old[0]['data'] or {}).get('v') or []) if old else []
        self.upsert('blobs', [{'org_id': self.org, 'key': 'syncProblems', 'data': {'v': (items + keep)[:50]}}])


class SignedFMS(FMS):
    """Key-pair mode (SYNC_CLIENT_ID + SYNC_KEY): every request is signed with this server's Ed25519 private key and goes
    through the ventura-sync function, which only lets it write into its own company. No FMS secret is kept here."""
    def __init__(self, cfg):
        self.fn = cfg['FMS_URL'].rstrip('/') + '/functions/v1/ventura-sync'
        self.client = cfg['SYNC_CLIENT_ID']
        self.keyfile = cfg['SYNC_KEY']
        self.org = None

    def op(self, op, args=None, body=b'', ctype='application/json'):
        a = json.dumps(args or {}, separators=(',', ':'))
        t = str(int(time.time()))
        msg = '\n'.join([t, self.client, op, a, hashlib.sha256(body).hexdigest()]).encode()
        sig = subprocess.run(['openssl', 'pkeyutl', '-sign', '-inkey', self.keyfile, '-rawin'], input=msg, capture_output=True)
        if sig.returncode != 0:
            raise RuntimeError('openssl could not sign: ' + sig.stderr.decode()[:200])
        h = {'X-Sync-Client': self.client, 'X-Sync-Op': op, 'X-Sync-Args': a, 'X-Sync-Time': t,
             'X-Sync-Sig': base64.b64encode(sig.stdout).decode(), 'Content-Type': ctype}
        return http(self.fn, 'POST', body, h)

    def hello(self):
        r = self.op('hello')
        self.org = r['id']
        return r

    def upsert(self, table, rows):
        for i in range(0, len(rows), BATCH):
            self.op('upsert', {'table': table}, json.dumps(rows[i:i + BATCH], ensure_ascii=False, default=str).encode())

    def mark_deleted(self, coll, ids):
        self.op('mark_deleted', {'coll': coll}, json.dumps(ids).encode())

    def next_no(self, n):
        self.op('next_no', {'n': n})

    def upload(self, path, body, ctype):
        self.op('upload', {'path': path}, body, ctype)


def http(url, method, data, h):
    for attempt in range(4):
        req = urllib.request.Request(url, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                txt = r.read()
                return json.loads(txt) if txt and r.headers.get('Content-Type', '').startswith('application/json') else None
        except urllib.error.HTTPError as e:
            msg = e.read()[:300].decode('utf-8', 'replace')
            if e.code < 500 or attempt == 3:
                raise RuntimeError('FMS said %s on %s %s: %s' % (e.code, method, url.split('?')[0].split('/v1/')[-1], msg))
        except urllib.error.URLError as e:
            if attempt == 3:
                raise RuntimeError('cannot reach FMS: %s' % e.reason)
        time.sleep(2 ** attempt)


def load_state(d):
    try:
        return json.load(open(os.path.join(d, 'state.json')))
    except (OSError, ValueError):
        return {'h': {}, 'files': {}, 'src': [], 'missing': {}}


def save_state(d, st):
    tmp = os.path.join(d, 'state.json.tmp')
    with open(tmp, 'w') as f:
        json.dump(st, f, separators=(',', ':'))
    os.replace(tmp, os.path.join(d, 'state.json'))


def connect(cfg):
    import pymysql
    conn = pymysql.connect(read_default_file=cfg['MYSQL_DEFAULTS'], database=cfg['MYSQL_DB'], charset='utf8mb4',
                           cursorclass=pymysql.cursors.DictCursor, autocommit=True)
    with conn.cursor() as c:
        c.execute('set session transaction read only')
    return conn


def staff_logins(conn):
    """Ventura logins that can sign in: FMS staff id, username, email and the Django password hash."""
    out, used = [], set()
    with conn.cursor() as c:
        c.execute('select id, username, password, email, is_active from auth_user')
        for r in c.fetchall():
            name = str(r['username'] or '').strip().lstrip('@').lower()
            pw = str(r['password'] or '')
            if not name or name in used or not pw.startswith('pbkdf2_sha256$') or not r['is_active']:
                continue
            used.add(name)
            out.append({'staff_id': 'u%d' % r['id'], 'username': name, 'email': (str(r['email'] or '').strip().lower() or None), 'legacy_hash': pw})
    return out


def staff_employees(conn):
    """FMS staff id -> Ventura employee id (tasks are given to employees)."""
    out = {}
    with conn.cursor() as c:
        c.execute('select id from employee_employee')
        for r in c.fetchall():
            out['e%d' % r['id']] = r['id']
        c.execute('select user_id, employee_id from access_staffaccess where user_id is not null and employee_id is not null')
        for r in c.fetchall():
            out['u%d' % r['user_id']] = r['employee_id']
    return out


def run(cfg, dry):
    t0 = time.time()
    st = load_state(cfg['STATE_DIR'])
    two_way = cfg.get('TWO_WAY') == '1'
    fms = SignedFMS(cfg) if cfg.get('SYNC_CLIENT_ID') else FMS(cfg)
    org = fms.hello()
    org_id, next_no = org['id'], org['next_no']
    conn = connect(cfg)
    wrote = 0
    try:
        # ---- FMS -> Ventura first (two-way only), so the copy taken below already holds what staff did in FMS
        if two_way and 'last' in st:
            if isinstance(fms, SignedFMS):
                sys.exit('two-way sync needs FMS_SERVICE_KEY mode')
            v = ventura_writeback.Ventura(cfg['VENTURA_API'], cfg['VENTURA_USER'], cfg['VENTURA_PASSWORD'])
            wb = ventura_writeback.WriteBack(fms, v, st, staff_employees(conn), dry=dry, act_as=cfg.get('VENTURA_ACT_AS') == '1')
            since = wb.run(st.get('wb_since'))
            wrote = wb.done
            if not dry:
                st['wb_since'] = since
                if wb.problems:
                    fms.put_problems(wb.problems)
                save_state(cfg['STATE_DIR'], st)
        elif two_way:
            st['wb_since'] = time.strftime('%Y-%m-%dT%H:%M:%S+00:00', time.gmtime())
        d = ventura_export.export(conn, 'VEN')
        logins = staff_logins(conn)
    finally:
        conn.close()
    t_export = time.time() - t0
    if two_way:
        d['collections'] = ventura_writeback.rename_ids(d['collections'], st.get('idmap', {}))
    # records people changed in FMS while this run was busy wait for the next run (their change goes to Ventura first)
    busy = set()
    if two_way and st.get('wb_since') and not dry:
        busy = set((r['coll'], r['id']) for r in fms.changes(ventura_writeback.WRITABLE, st['wb_since'], ids_only=True))

    # ---- records
    sent, gone = 0, 0
    for coll, rows in d['collections'].items():
        old = st['h'].get(coll, {})
        new = {r['id']: fp(r) for r in rows}
        for r in rows:
            if (coll, r['id']) in busy:
                new[r['id']] = old.get(r['id'])
        changed = [r for r in rows if old.get(r['id']) != new[r['id']]]
        removed = [i for i in old if i not in new]
        if two_way and coll in ventura_writeback.WRITABLE and not dry:
            prev = st.setdefault('last', {}).get(coll, {})
            st['last'][coll] = {r['id']: (prev.get(r['id']) if (coll, r['id']) in busy else ventura_writeback.slim(r)) for r in rows}
        if dry:
            if changed or removed:
                print('%-14s %5d to send, %4d to mark deleted' % (coll, len(changed), len(removed)))
            sent += len(changed); gone += len(removed)
            continue
        if changed:
            fms.upsert('records', [dict({'org_id': org_id, 'coll': coll, 'id': r['id'], 'data': r, 'deleted': False}, **({'updated_by': None} if two_way else {}))
                                   for r in changed])
            sent += len(changed)
        for i in range(0, len(removed), 100):
            part = removed[i:i + 100]
            fms.mark_deleted(coll, part)
            gone += len(part)
        st['h'][coll] = new
        save_state(cfg['STATE_DIR'], st)

    # ---- company settings, assistant switch, next booking number
    for key, val in (('settings', d['settings']), ('assistant', d['assistant'])):
        h = fp(val)
        if st['h'].get('blob:' + key) != h:
            if dry:
                print('blob %s changed' % key)
            else:
                out = val
                if key == 'settings':
                    # settings that only FMS has (quotation set-up and the like) stay as staff left them
                    try:
                        have = fms.blob('settings') or {}
                    except Exception:
                        have = {}
                    out = dict({k: v for k, v in have.items() if k not in val}, **val)
                fms.upsert('blobs', [{'org_id': org_id, 'key': key, 'data': {'v': out}}])
                st['h']['blob:' + key] = h
        if key == 'settings' and two_way and not dry:
            st['settingsLast'] = ventura_writeback.settings_view(val)     # what FMS holds from Ventura: FMS edits are compared to it
    if d['nextNo'] > (next_no or 0) and not dry:
        fms.next_no(d['nextNo'])

    # ---- sign-ins: each login's username and Ventura password hash, so staff sign in to FMS with what they already use.
    # Sent only when it changed; FMS drops the hash once the person has signed in there (their FMS password takes over).
    if not dry and not isinstance(fms, SignedFMS):
        seen = st.setdefault('pw', {})
        fresh_l = [l for l in logins if seen.get(l['staff_id']) != fp(l)]
        try:
            if fresh_l:
                fms.upsert('staff_logins', [dict(l) for l in fresh_l])
                for l in fresh_l:
                    seen[l['staff_id']] = fp(l)
        except Exception as e:  # an older FMS without the table: try again next run
            print('sign-ins not sent: %s' % str(e)[:200])

    # ---- import map (only new pairs)
    have = set(tuple(x) for x in st.get('src', []))
    fresh = [s for s in d['sources'] if tuple(s) not in have]
    if fresh and not dry:
        fms.upsert('import_map', [{'org_id': org_id, 'source': 'ventura', 'source_table': t, 'source_id': s, 'coll': c, 'id': f}
                                  for c, f, t, s in fresh])
        st['src'] = [list(x) for x in have | set(tuple(s) for s in fresh)]
    if not dry:
        save_state(cfg['STATE_DIR'], st)

    # ---- files
    budget = cfg['FILE_BUDGET_MB'] * 1024 * 1024
    up, up_bytes, missing = 0, 0, 0
    todo = [f for f in d['files'] if f['path'] not in st['files']]
    for f in todo:
        # Older uploads (inspection photos, ID documents) may sit in the public folder even when Ventura now files
        # them as private, and the other way round: look in both, the expected one first.
        rel = f['src'].split('/', 1)[1]
        roots = [cfg['PRIVATE_MEDIA_ROOT'], cfg['MEDIA_ROOT']] if f['private'] else [cfg['MEDIA_ROOT'], cfg['PRIVATE_MEDIA_ROOT']]
        local = next((os.path.join(r, rel) for r in roots if os.path.isfile(os.path.join(r, rel))), None)
        if not local:
            missing += 1
            st['missing'][f['path']] = int(time.time())
            continue
        size, mtime = os.path.getsize(local), int(os.path.getmtime(local))
        if up_bytes + size > budget and up:
            break
        if dry:
            up += 1; up_bytes += size
            continue
        with open(local, 'rb') as fh:
            body = fh.read()
        ctype = mimetypes.guess_type(local)[0] or 'application/octet-stream'
        fms.upload(f['path'], body, ctype)
        st['files'][f['path']] = mtime
        st['missing'].pop(f['path'], None)
        up += 1; up_bytes += size
        if up % 50 == 0:
            save_state(cfg['STATE_DIR'], st)
    if not dry:
        save_state(cfg['STATE_DIR'], st)
        with open(os.path.join(cfg['STATE_DIR'], 'last-ok'), 'w') as fh:
            fh.write(time.strftime('%Y-%m-%d %H:%M:%S %z') + '\n')
    left = len(todo) - up - missing
    if two_way:
        print('two-way: %d FMS changes written to Ventura' % wrote)
    print('%s %s: export %.1fs, %d records sent, %d marked deleted, %d files (%.1f MB) uploaded, %d files waiting, %d missing on disk, %.1fs total'
          % (time.strftime('%Y-%m-%d %H:%M:%S'), 'DRY RUN' if dry else 'SYNC OK', t_export, sent, gone, up, up_bytes / 1048576, max(left, 0),
             missing, time.time() - t0))


def verify(cfg):
    """--verify: reads Ventura (read-only) and FMS and says whether anything in Ventura is missing from FMS.
    Changes nothing on either side."""
    import decimal, random
    st = load_state(cfg['STATE_DIR'])
    fms = FMS(cfg)
    fms.hello()
    conn = connect(cfg)
    try:
        d = ventura_export.export(conn, 'VEN')
    finally:
        conn.close()
    C = ventura_writeback.rename_ids(d['collections'], st.get('idmap', {})) if cfg.get('TWO_WAY') == '1' else d['collections']
    have, step = {}, 1000
    while True:
        part = fms.call('GET', '/rest/v1/records?org_id=eq.%s&select=coll,id,deleted,data&order=coll.asc,id.asc&limit=%d&offset=%d'
                        % (fms.org, step, sum(len(v) for v in have.values()))) or []
        for r in part:
            have.setdefault(r['coll'], {})[r['id']] = r
        if len(part) < step:
            break
    lost, bad = 0, []
    print('%-18s %8s %8s %8s %8s' % ('kind', 'Ventura', 'FMS', 'missing', 'differs'))
    for coll in sorted(C):
        rows, f = C[coll], have.get(coll, {})
        miss = [r['id'] for r in rows if r['id'] not in f or f[r['id']]['deleted']]
        diff = [r['id'] for r in rows if r['id'] in f and not f[r['id']]['deleted'] and fp(f[r['id']]['data']) != fp(r)]
        live = sum(1 for x in f.values() if not x['deleted'])
        print('%-18s %8d %8d %8d %8d' % (coll, len(rows), live, len(miss), len(diff)))
        lost += len(miss)
        if miss:
            bad.append('%s missing in FMS: %s' % (coll, ', '.join(miss[:8])))
    # money: every payment line and every expense, Ventura against what FMS holds
    def pay_total(bookings, get):
        t = defaultdict(decimal.Decimal)
        for b in bookings:
            for p in get(b).get('payments') or []:
                if not p.get('voided'):
                    for it in p.get('items') or []:
                        t[it.get('kind')] += decimal.Decimal(str(it.get('amt') or 0))
        return t
    vb = pay_total(C.get('bookings', []), lambda b: b)
    fb = pay_total([x for x in have.get('bookings', {}).values() if not x['deleted']], lambda b: b['data'])
    money_ok = True
    print('\n%-18s %14s %14s' % ('Money (RM)', 'Ventura', 'FMS'))
    for k in sorted(set(vb) | set(fb), key=str):
        flag = '' if vb[k] == fb[k] else '   <- not the same'
        money_ok = money_ok and not flag
        print('%-18s %14s %14s%s' % (k, '{:,.2f}'.format(vb[k]), '{:,.2f}'.format(fb[k]), flag))
    ve = sum(decimal.Decimal(str(e.get('amt') or 0)) for e in C.get('expenses', []) if not e.get('voided'))
    fe = sum(decimal.Decimal(str(x['data'].get('amt') or 0)) for x in have.get('expenses', {}).values() if not x['deleted'] and not x['data'].get('voided'))
    flag = '' if ve == fe else '   <- not the same'
    money_ok = money_ok and not flag
    print('%-18s %14s %14s%s' % ('expenses', '{:,.2f}'.format(ve), '{:,.2f}'.format(fe), flag))
    # files: every file Ventura has must have been uploaded; a sample is fetched back from FMS storage to prove it is there
    files = d['files']
    not_up = [f['path'] for f in files if f['path'] not in st.get('files', {})]
    on_disk_missing = [p for p in not_up if p in st.get('missing', {})]
    sample = random.sample([f['path'] for f in files if f['path'] in st.get('files', {})], min(40, len(files) - len(not_up)))
    gone = []
    for path in sample:
        try:
            fms.call('GET', '/storage/v1/object/company-files/%s/%s' % (fms.org, urllib.parse.quote(path)), headers={'Range': 'bytes=0-0'})
        except Exception:
            gone.append(path)
    print('\nFiles: %d in Ventura, %d uploaded to FMS, %d still waiting, %d missing on Ventura\'s own disk; %d of %d checked in FMS storage are there'
          % (len(files), len(files) - len(not_up), len(not_up) - len(on_disk_missing), len(on_disk_missing), len(sample) - len(gone), len(sample)))
    for b in bad:
        print(' - ' + b)
    for g in gone[:10]:
        print(' - file not found in FMS storage: ' + g)
    ok = not lost and money_ok and not gone and len(not_up) == len(on_disk_missing)
    print('\n' + ('NOTHING LOST: everything in Ventura is in FMS.' if ok else 'CHECK NEEDED: see the lines above (send them to Claude).'))
    return ok


def catch_up(cfg):
    """--catch-up: after FMS stopped taking the sync (orgs.identity.syncPaused), bring in what was made in Ventura since.
    Records FMS does not have at all (new bookings, customers, expenses...) are added to FMS. Records both have but that
    differ are NOT changed in FMS: they go to the table sync_held for Claude to look at and merge by hand, so nothing
    staff did in FMS is overwritten. Reads Ventura only; never writes to Ventura."""
    st = load_state(cfg['STATE_DIR'])
    fms = FMS(cfg)
    org = fms.hello()
    conn = connect(cfg)
    try:
        d = ventura_export.export(conn, 'VEN')
    finally:
        conn.close()
    C = ventura_writeback.rename_ids(d['collections'], st.get('idmap', {})) if cfg.get('TWO_WAY') == '1' else d['collections']
    have, step = {}, 1000
    while True:
        part = fms.call('GET', '/rest/v1/records?org_id=eq.%s&select=coll,id,deleted,data&order=coll.asc,id.asc&limit=%d&offset=%d'
                        % (fms.org, step, sum(len(v) for v in have.values()))) or []
        for r in part:
            have.setdefault(r['coll'], {})[r['id']] = r
        if len(part) < step:
            break
    hdr = {'x-fms-catchup': '1', 'Prefer': 'resolution=merge-duplicates,return=minimal'}
    added, held = 0, 0
    for coll in sorted(C):
        f = have.get(coll, {})
        miss = [r for r in C[coll] if r['id'] not in f or f[r['id']]['deleted']]
        diff = [r for r in C[coll] if r['id'] in f and not f[r['id']]['deleted'] and fp(f[r['id']]['data']) != fp(r)]
        for i in range(0, len(miss), BATCH):
            fms.call('POST', '/rest/v1/records?on_conflict=org_id,coll,id',
                     [{'org_id': fms.org, 'coll': coll, 'id': r['id'], 'data': r, 'deleted': False} for r in miss[i:i + BATCH]], hdr)
        for i in range(0, len(diff), BATCH):
            fms.call('POST', '/rest/v1/sync_held?on_conflict=org_id,coll,id',
                     [{'org_id': fms.org, 'coll': coll, 'id': r['id'], 'data': r} for r in diff[i:i + BATCH]], hdr)
        if miss or diff:
            print('%-14s %4d added to FMS: %s%s' % (coll, len(miss), ', '.join((r.get('code') or r['id']) for r in miss[:12]), ' ...' if len(miss) > 12 else ''))
            print('%-14s %4d differ, kept for Claude to check' % ('', len(diff)))
        added += len(miss); held += len(diff)
    if d['nextNo'] > (org['next_no'] or 0):
        fms.next_no(d['nextNo'])
    print('CATCH-UP DONE: %d records added to FMS, %d kept for checking. Ventura was only read.' % (added, held))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--config', default='/etc/ventura-sync/env')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verify', action='store_true', help='compare Ventura with FMS and say whether anything is missing; changes nothing')
    ap.add_argument('--catch-up', action='store_true', help='add to FMS what Ventura has and FMS does not (made while FMS was not taking the sync)')
    a = ap.parse_args()
    cfg = read_config(a.config)
    os.makedirs(cfg['STATE_DIR'], exist_ok=True)
    lock = open(os.path.join(cfg['STATE_DIR'], 'lock'), 'w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print('another sync is still running; skipped')
        return
    try:
        os.nice(19)
    except OSError:
        pass
    if a.verify:
        sys.exit(0 if verify(cfg) else 1)
    if a.catch_up:
        catch_up(cfg)
        return
    try:
        run(cfg, a.dry_run)
    except Exception as e:  # one clear line for the log; the next run tries again
        print('%s SYNC FAILED: %s' % (time.strftime('%Y-%m-%d %H:%M:%S'), str(e)[:400]))
        sys.exit(1)


if __name__ == '__main__':
    main()

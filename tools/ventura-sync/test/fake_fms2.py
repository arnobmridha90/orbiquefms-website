"""A stand-in for FMS's Supabase REST API, enough for ventura_sync.py in two-way mode (test only, port 8799).
POST /edit {coll, id, data} plays a staff member saving a record in the FMS app (updated_by set)."""
import datetime as dt
import json
import os
import http.server
import urllib.parse

ORG = '00000000-0000-0000-0000-000000000001'
DB = {'records': {}, 'blobs': {}, 'files': {}, 'next_no': 1}
USER = '11111111-1111-1111-1111-111111111111'


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, obj=None, raw=None, ctype='application/json'):
        b = raw if raw is not None else (json.dumps(obj).encode() if obj is not None else b'')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def body(self):
        return self.rfile.read(int(self.headers.get('Content-Length') or 0))

    def q(self):
        u = urllib.parse.urlsplit(self.path)
        return u.path, urllib.parse.parse_qs(u.query)

    def do_GET(self):
        path, q = self.q()
        if path == '/rest/v1/orgs':
            return self.send(200, [{'id': ORG, 'next_no': DB['next_no']}])
        if path == '/rest/v1/members':
            return self.send(200, [{'user_id': USER, 'staff_id': os.environ.get('FAKE_STAFF', 'u1')}])
        if path == '/rest/v1/blobs':
            k = q.get('key', ['eq.'])[0][3:]
            return self.send(200, [{'data': DB['blobs'][k]['data']}] if k in DB['blobs'] else [])
        if path == '/rest/v1/records':
            rows = list(DB['records'].values())
            for k, vs in q.items():
                v = vs[0]
                if k == 'coll' and v.startswith('in.('):
                    s = v[4:-1].split(','); rows = [r for r in rows if r['coll'] in s]
                elif k == 'coll':
                    rows = [r for r in rows if r['coll'] == v[3:]]
                elif k == 'id':
                    rows = [r for r in rows if r['id'] == v[3:]]
                elif k == 'updated_by' and v == 'not.is.null':
                    rows = [r for r in rows if r.get('updated_by')]
                elif k == 'updated_at':
                    rows = [r for r in rows if r['updated_at'] > v[3:]]
                elif k == 'deleted':
                    rows = [r for r in rows if not r.get('deleted')]
                elif k.startswith('data->>'):
                    rows = [r for r in rows if str(r['data'].get(k[7:])) == v[3:]]
            rows.sort(key=lambda r: (r['updated_at'], r['id']))
            off, lim = int(q.get('offset', ['0'])[0]), int(q.get('limit', ['100000'])[0])
            return self.send(200, rows[off:off + lim])
        if path.startswith('/storage/v1/object/company-files/'):
            return self.send(200, raw=open(__file__.rsplit('/', 1)[0] + '/slip.jpg', 'rb').read(), ctype='image/jpeg')
        if path == '/dump':
            return self.send(200, {'records': len(DB['records']), 'problems': DB['blobs'].get('syncProblems', {}).get('data')})
        if path == '/rec':
            r = DB['records'].get((q['coll'][0], q['id'][0]))
            return self.send(200, r)
        self.send(404, {})

    def do_POST(self):
        path, q = self.q()
        raw = self.body()
        if path.startswith('/storage/'):
            DB['files'][path] = len(raw)
            return self.send(201)
        b = json.loads(raw or b'null')
        if path == '/edit':
            k = (b['coll'], b['id'])
            DB['records'][k] = {'coll': b['coll'], 'id': b['id'], 'data': b['data'], 'deleted': False, 'updated_at': now(), 'updated_by': USER}
            return self.send(201)
        if path == '/rest/v1/records':
            for r in b:
                k = (r['coll'], r['id'])
                old = DB['records'].get(k, {})
                nr = dict(old, **r)
                nr['updated_at'] = now()
                if 'updated_by' not in r:
                    nr.setdefault('updated_by', None)
                DB['records'][k] = nr
        elif path == '/rest/v1/blobs':
            for r in b:
                DB['blobs'][r['key']] = r
        self.send(201)

    def do_PATCH(self):
        path, q = self.q()
        b = json.loads(self.body())
        if path == '/rest/v1/orgs':
            DB['next_no'] = b['next_no']
        elif 'id' in q and q['id'][0].startswith('eq.'):
            k = (q['coll'][0][3:], q['id'][0][3:])
            DB['records'][k].update(b)
            DB['records'][k]['updated_at'] = now()
        else:
            coll = q['coll'][0][3:]
            for i in q['id'][0][4:-1].replace('"', '').split(','):
                DB['records'][(coll, i)]['deleted'] = True
        self.send(204)


http.server.ThreadingHTTPServer(('127.0.0.1', 8799), H).serve_forever()

"""Two-way sync, the FMS -> Ventura half: changes staff make in Orbique FMS are written into Ventura's own app.

Runs inside ventura_sync.py, BEFORE each pull (Ventura -> FMS), on Ventura's server. It writes through Ventura's own
admin API (the same calls the Ventura dashboard makes), signed in as one Ventura staff login kept for the sync, so
Ventura's rules, booking numbers, receipts and WhatsApp messages all keep working. It never touches Ventura's database
directly.

What goes back (everything else stays view-only in FMS, see WRITABLE):
    bookings   new booking, status, dates, car, places, prices, cover, payment method/status, notes;
               payments recorded in FMS (with their slips), payments voided in FMS
    customers  name, phone, e-mail, IC/passport, licence, address, emergency contact (on the customer's newest booking,
               which is where Ventura keeps them)
    tasks      new task, name, note, time, type, status, staff, booking

How a change is found: a record whose FMS row was saved by a person (updated_by set) after the last run, and whose data
differs from what the sync itself last sent (state 'last'). The difference between those two versions is what is
written, field by field, so a change made in Ventura at the same time to another field is kept.

Records born in FMS get a Ventura number when they are written; their FMS id stays and is remembered in state
'idmap' (Ventura id such as 'b812' -> FMS id), so the pull keeps using the FMS id.
If Ventura refuses a change, the pull puts Ventura's version back in FMS and the refusal is listed in the company's
'syncProblems' (FMS shows it) and in the log.
"""
import datetime as dt
import http.cookiejar
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

WRITABLE = ('bookings', 'customers', 'tasks')
# fields never kept in state 'last' (big, and never written back)
HEAVY = ('signature', 'inspection', 'log', 'docs', 'signatureTyped')

V_STATUS = {'Pending': 'Pending', 'Confirmed': 'Confirmed', 'Agreement Sent': 'Aggreement Sent', 'Agreement Signed': 'Aggreement Signed',
            'Car Delivered': 'Car Delivered', 'Car Returned': 'Car Returned', 'Completed': 'Completed', 'Cancelled': 'Cancelled'}
V_PAY_STATUS = {'Deposit Due': 'Deposit Due', 'Deposit Received': 'Deposit Received', 'Full Payment Received': 'Full Payment Received',
                'Extension Due': 'Extension Due', 'Extension Paid': 'Extension Paid', 'Refund Pending': 'Refund Pending',
                'Deposit Refunded': 'Deposit Refunded'}
V_KIND = {'Security deposit': 'deposit', 'Rental payment': 'rent', 'Extension payment': 'extension', 'Delivery charge': 'delivery',
          'Return charge': 'return', 'Damage coverage': 'coverage', 'Other payment': 'other'}
V_PLACE = {'our': 'our_location', 'client': 'client_location', 'place': 'klia'}
V_DEPOSITED = {'Card': 'stripe', 'Online Transfer': 'bank', 'Cash': 'staff'}
MYT = dt.timezone(dt.timedelta(hours=8))


class Refused(Exception):
    """Ventura said no (validation, permission): reported, not retried."""


def num(v, prefix):
    m = re.fullmatch(re.escape(prefix) + r'(\d+)', str(v or ''))
    return int(m.group(1)) if m else None


def local(v):
    """FMS ISO time -> Ventura's Malaysia time without a zone ('2026-12-15T09:00:00')."""
    if not v:
        return None
    t = dt.datetime.fromisoformat(str(v).replace('Z', '+00:00'))
    if t.tzinfo:
        t = t.astimezone(MYT).replace(tzinfo=None)
    return t.replace(microsecond=0).isoformat()


def amt(v):
    return '%.2f' % float(v or 0)


def slim(r):
    return {k: v for k, v in r.items() if k not in HEAVY}


class Ventura:
    """Ventura's admin API, signed in with the sync's own staff login (JWT cookies, like the dashboard)."""

    def __init__(self, base, user, password):
        self.base = base.rstrip('/')
        self.user, self.password = user, password
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.signed = False

    def _send(self, method, path, body=None, raw=None, ctype=None):
        h = {'Accept': 'application/json', 'Origin': self.base}
        data = None
        if raw is not None:
            data, h['Content-Type'] = raw, ctype
        elif body is not None:
            data, h['Content-Type'] = json.dumps(body, default=str).encode(), 'application/json'
        csrf = next((c.value for c in self.jar if c.name == 'csrftoken'), None)
        if csrf:
            h['X-CSRFToken'] = csrf
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=h)
        with self.op.open(req, timeout=60) as r:
            t = r.read()
            return json.loads(t) if t else None

    def login(self):
        self._send('POST', '/api/auth/token/', {'username': self.user, 'password': self.password})
        self.signed = True

    def call(self, method, path, body=None, raw=None, ctype=None):
        if not self.signed:
            self.login()
        for attempt in range(3):
            try:
                return self._send(method, path, body, raw, ctype)
            except urllib.error.HTTPError as e:
                msg = e.read()[:600].decode('utf-8', 'replace')
                if e.code == 401 and attempt == 0:
                    self.login()
                    continue
                if 400 <= e.code < 500:
                    raise Refused('%s %s: %s' % (e.code, path.split('?')[0], msg))
                if attempt == 2:
                    raise RuntimeError('Ventura said %s on %s %s: %s' % (e.code, method, path, msg))
            except urllib.error.URLError as e:
                if attempt == 2:
                    raise RuntimeError('cannot reach Ventura: %s' % e.reason)
            time.sleep(2 ** attempt)


# ---------------------------------------------------------------- FMS record -> Ventura fields
def booking_fields(b):
    cover = b.get('cover') or {}
    pick, ret = b.get('pickKind') or 'our', b.get('retKind') or 'our'
    rates = b.get('rates') or {}
    f = {
        'booking_status': V_STATUS.get(b.get('bookingStatus')),
        'payment_status': V_PAY_STATUS.get(b.get('paymentStatus')),
        'rental_start': local(b.get('start')), 'rental_end': local(b.get('end')),
        'car': num(b.get('car'), 'car'),
        'daily_rate': amt(rates.get('daily')), 'hourly_rate': amt(rates.get('hourly')), 'security_payment': amt(rates.get('deposit')),
        'discount': amt(rates.get('discount')), 'delivery_charge': amt(rates.get('delivery')), 'return_charge': amt(rates.get('return')),
        'others_charge': amt(rates.get('others')),
        'damage_coverage': num(cover.get('packageId'), 'K'),
        'damage_coverage_name': cover.get('name') or None,
        'damage_coverage_daily_rate': amt(cover.get('daily')) if cover else None,
        'damage_coverage_maximum_coverage': amt(cover.get('max')) if cover else None,
        'payment_method': b.get('method') if b.get('method') in ('Cash', 'Card', 'Online Transfer') else None,
        'refund_note': b.get('refundNote') or None,
        'delivery_note': b.get('deliveryNote') or b.get('pickNote') or None,
    }
    if not b.get('placeUnknown'):
        f['pickup_place'], f['return_place'] = V_PLACE.get(pick, ''), V_PLACE.get(ret, '')
        f['pickup_location'] = num(b.get('pickLoc'), 'L') if pick == 'our' else None
        f['return_location'] = num(b.get('retLoc'), 'L') if ret == 'our' else None
    return f


def customer_fields(c):
    em = c.get('emergency') or {}
    return {
        'full_name': c.get('name') or None, 'phone_number': c.get('phone') or None, 'email': c.get('email') or None,
        'ic_or_passport_no': c.get('ic') or c.get('passport') or None, 'nationality': c.get('nationality') or None,
        'driver_license_no': c.get('licenceNo') or None, 'driver_license_expiry': c.get('licenceExp') or None,
        'residential_address': c.get('address') or None, 'emergency_contact_name': em.get('name') or None,
        'emergency_contact_phone': em.get('phone') or None, 'emergency_contact_relationship': em.get('relation') or None,
    }


def changed(new, old):
    return {k: v for k, v in new.items() if old is None or old.get(k) != v}


class WriteBack:
    def __init__(self, fms, ventura, st, staff_emp, log=print, dry=False):
        self.fms, self.v, self.st, self.dry, self.log = fms, ventura, st, dry, log
        self.staff_emp = staff_emp            # FMS staff id ('u6') -> Ventura employee id (task agents)
        self.st.setdefault('idmap', {})       # coll -> {'b812': '<fms id>'}
        self.st.setdefault('last', {})
        self.problems, self.done = [], 0
        self.who = {}

    # ids
    def vid(self, coll, fid, prefix):
        n = num(fid, prefix)
        if n is not None:
            return n
        for k, f in self.st['idmap'].get(coll, {}).items():
            if f == fid:
                return num(k, prefix)
        return None

    def remember(self, coll, prefix, vid, fid):
        if num(fid, prefix) != vid:
            self.st['idmap'].setdefault(coll, {})['%s%d' % (prefix, vid)] = fid

    def bvid(self, fid):
        return self.vid('bookings', fid, 'b')

    # main
    def run(self, since):
        rows = self.fms.changes(WRITABLE, since)
        members = self.fms.members()
        self.who = {m['user_id']: m['staff_id'] for m in members}
        newest = since
        order = {'customers': 0, 'bookings': 1, 'tasks': 2}
        rows.sort(key=lambda r: (order[r['coll']], r['updated_at']))
        for r in rows:
            newest = max(newest or '', r['updated_at'])
            if r.get('deleted'):
                continue                       # deleting in FMS is not written back (Ventura keeps its record)
            last = self.st['last'].get(r['coll'], {}).get(r['id'])
            if last is not None and last == slim(r['data']):
                continue                       # what the sync itself sent: nothing new
            try:
                getattr(self, 'w_' + r['coll'])(r, r['data'], last)
                self.done += 1
                self.st['last'].setdefault(r['coll'], {})[r['id']] = slim(r['data'])
            except Refused as e:
                self.problem(r, str(e))
        return newest

    def problem(self, r, msg):
        d = r['data']
        msg = readable(msg)
        self.problems.append({'at': dt.datetime.now(MYT).replace(microsecond=0).isoformat(), 'coll': r['coll'], 'id': r['id'],
                              'what': d.get('code') or d.get('name') or r['id'], 'by': self.who.get(r.get('updated_by')),
                              'error': msg[:300]})
        self.log('WRITE-BACK REFUSED %s %s: %s' % (r['coll'], r['id'], msg[:300]))

    def by_note(self, r):
        sid = self.who.get(r.get('updated_by'))
        return 'Recorded in Orbique FMS' + (' by ' + sid if sid else '')

    # bookings
    def w_bookings(self, r, b, last):
        vid = self.bvid(b['id'])
        cust = self.fms.record('customers', b.get('cust')) if b.get('cust') else None
        if vid is None:
            body = {k: v for k, v in booking_fields(b).items() if v is not None}
            body.update({k: v for k, v in customer_fields(cust or {}).items() if v is not None})
            body['form_id'] = 'fms-' + uuid.uuid4().hex[:8]
            body.setdefault('booking_status', 'Confirmed')
            body['filled_by_admin'] = True
            if self.dry:
                self.log('would create booking %s' % b.get('code'))
                return
            try:
                made = self.v.call('POST', '/api/admin/bookings/', body)
            except Refused:
                # keep its number out of Ventura's way so the next Ventura booking can still be copied in
                if b.get('no', 0) > 0:
                    self.fms.patch_record('bookings', b['id'], {**b, 'no': -b['no'], 'code': (b.get('code') or '') + ' (not in Ventura yet)'})
                raise
            vid = made['id']
            self.remember('bookings', 'b', vid, b['id'])
            if cust:
                self.remember('customers', 'cb', vid, cust['id'])
            # the FMS record takes Ventura's number at once (booking numbers are unique in a company)
            self.fms.patch_record('bookings', b['id'], {**b, 'no': vid, 'code': made.get('booking_code') or b.get('code')})
            self.log('created Ventura booking %s for FMS %s' % (made.get('booking_code'), b['id']))
            errors = self.payments(r, vid, b, {'payments': []})
            if errors:
                raise Refused(' | '.join(errors))
            return
        if last is None:
            raise Refused('no earlier copy of this booking to compare with; change it again after the next sync')
        # money first (each payment on its own), then the booking itself: one refusal does not stop the rest
        errors = self.payments(r, vid, b, last)
        diff = changed(booking_fields(b), booking_fields(last))
        if diff and not self.dry:
            try:
                self.v.call('PATCH', '/api/admin/bookings/%d/' % vid, diff)
            except Refused as e:
                errors.append(str(e))
        if errors:
            raise Refused(' | '.join(errors))

    def payments(self, r, vid, b, last):
        errors = []
        for p in b.get('payments') or []:
            try:
                self.payment(r, vid, p, last)
            except Refused as e:
                errors.append('payment %s: %s' % (p.get('id'), e))
        return errors

    def payment(self, r, vid, p, last):
        old = {q['id']: q for q in (last.get('payments') or [])}
        pv = num(p['id'], 'p') or num(next((k for k, f in self.st['idmap'].get('payments', {}).items() if f == p['id']), None), 'p')
        if pv is not None or p['id'] in old:
            if p.get('voided') and not (old.get(p['id']) or {}).get('voided') and pv is not None and not self.dry:
                self.v.call('POST', '/api/billing/admin/payments/%d/void/' % pv, {'reason': p.get('voidReason') or 'Voided in Orbique FMS'})
            return
        if p.get('voided'):
            return
        lines = [{'kind': V_KIND.get(i.get('kind'), 'other'), 'amount': amt(i.get('amt'))} for i in p.get('items') or [] if float(i.get('amt') or 0) > 0]
        if not lines:
            return
        m = p.get('method') or 'Cash'
        body = {'booking': vid, 'lines': lines, 'method': m, 'paid_at': local(p.get('at')), 'reference': p.get('ref') or '',
                'note': ' · '.join(x for x in [p.get('note'), self.by_note(r)] if x), 'issue_receipt': True,
                'update_payment_status': False}
        if m == 'Card' and p.get('afterCharge') is not None:
            body['amount_after_charge'] = amt(p['afterCharge'])
        if m == 'Deposit adjustment':
            body['from_deposit_of'] = self.bvid(p.get('depositOf')) or vid
        elif m == 'Cash' and p.get('cashTo') and num(p['cashTo'], 'u'):
            body['deposited_to'], body['deposited_staff'] = 'staff', num(p['cashTo'], 'u')
        elif m == 'Cash' and p.get('cdm'):
            body['deposited_to'] = ''
        elif m in V_DEPOSITED and m != 'Cash':
            body['deposited_to'] = V_DEPOSITED[m]
        if self.dry:
            self.log('would record payment %s on booking %d' % (lines, vid))
            return
        res = self.v.call('POST', '/api/billing/admin/payments/split/', body)
        made = (res or {}).get('payments') or []
        if made:
            self.remember('payments', 'p', made[0]['id'], p['id'])
            for path in [s for s in [p.get('slip')] + list(p.get('slips') or []) if isinstance(s, str) and s.startswith('file:')][:5]:
                try:
                    data, ctype = self.fms.download(path[5:])
                    self.v.call('POST', '/api/billing/admin/payments/%d/slips/' % made[0]['id'],
                                raw=multipart('file', path.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART)
                except (Refused, RuntimeError) as e:
                    self.log('slip not attached to Ventura payment %s: %s' % (made[0]['id'], str(e)[:200]))

    # customers: Ventura keeps them on the booking, so the newest booking of the customer carries the change
    def w_customers(self, r, c, last):
        if last is None:
            return                              # a customer made in FMS goes to Ventura with its first booking
        diff = changed(customer_fields(c), customer_fields(last))
        if not diff:
            return
        nums = [self.bvid(b['id']) for b in self.fms.bookings_of(c['id'])]
        nums = [n for n in nums if n]
        if not nums:
            return
        if not self.dry:
            self.v.call('PATCH', '/api/admin/bookings/%d/' % max(nums), diff)

    # tasks
    def task_fields(self, t):
        typ = t.get('type') or 'General'
        return {'name': t.get('name') or 'Task', 'note': t.get('note') or '', 'scheduled_at': local(t.get('at')),
                'task_type': typ.replace("'", '’') if 'client' in typ else typ, 'status': t.get('status') or 'Pending',
                'agents': sorted(e for e in (self.staff_emp.get(s) for s in t.get('staff') or []) if e),
                'booking': self.bvid(t.get('booking')) if t.get('booking') else None}

    def w_tasks(self, r, t, last):
        tv = self.vid('tasks', t['id'], 't')
        if tv is None:
            if self.dry:
                self.log('would create task %s' % t.get('name'))
                return
            made = self.v.call('POST', '/api/task/admin/tasks/', self.task_fields(t))
            self.remember('tasks', 't', made['id'], t['id'])
            return
        if last is None:
            raise Refused('no earlier copy of this task to compare with')
        diff = changed(self.task_fields(t), self.task_fields(last))
        if diff and not self.dry:
            self.v.call('PATCH', '/api/task/admin/tasks/%d/' % tv, diff)


def readable(msg):
    """'400 /api/admin/bookings/: {"car": ["This car is ..."]}' -> 'This car is ...' (several refusals joined with ' | ')."""
    out = []
    for part in str(msg).split(' | '):
        m = re.search(r'(\{.*\}|\[.*\])\s*$', part)
        try:
            j = json.loads(m.group(1)) if m else None
        except ValueError:
            j = None
        if j is None:
            out.append(part)
            continue
        texts = []

        def walk(o):
            if isinstance(o, str):
                texts.append(o)
            elif isinstance(o, list):
                for x in o:
                    walk(x)
            elif isinstance(o, dict):
                for k, v in o.items():
                    if k not in ('code',):
                        walk(v)
        walk(j)
        out.append(' '.join(texts) or part)
    return ' | '.join(out)


MULTIPART = 'multipart/form-data; boundary=fmsSyncBoundary7MA4YWxk'


def multipart(field, name, data, ctype):
    b = b'fmsSyncBoundary7MA4YWxk'
    return (b'--' + b + b'\r\nContent-Disposition: form-data; name="' + field.encode() + b'"; filename="' + name.encode() + b'"\r\n'
            + b'Content-Type: ' + (ctype or 'application/octet-stream').encode() + b'\r\n\r\n' + data + b'\r\n--' + b + b'--\r\n')


def rename_ids(collections, idmap):
    """The pull uses the FMS id of records born in FMS: every value equal to a mapped Ventura id becomes the FMS id."""
    flat = {}
    for m in idmap.values():
        flat.update(m)
    if not flat:
        return collections

    def walk(o):
        if isinstance(o, str):
            return flat.get(o, o)
        if isinstance(o, list):
            return [walk(x) for x in o]
        if isinstance(o, dict):
            return {k: walk(v) for k, v in o.items()}
        return o
    return {c: [walk(r) for r in rows] for c, rows in collections.items()}

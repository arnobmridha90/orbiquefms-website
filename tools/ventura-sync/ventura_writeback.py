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
    expenses   new expense or staff income (handover fee) with its receipt, changes, deletes   } only with VENTURA_ACT_AS=1:
    bankIns    new bank-in with its slip, voids                                             } written as the staff
    deductions what is kept from a deposit; refunds: the refund with its slip, reopen       }
                                                                                            } member who did it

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

WRITABLE = ('bookings', 'customers', 'tasks', 'cars', 'papers', 'expenses', 'bankIns', 'deductions', 'refunds')
BASIC = WRITABLE[:5]            # written as the sync login; the rest only with act-as (Ventura credits them to a person)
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
V_PAPER = {'Road tax': 'road_tax', 'Insurance': 'insurance', 'PUSPAKOM': 'puspakom', 'Permit': 'rental_permit', 'Grant': 'grant'}
V_DED = {'Damage': 'damage', 'Fuel': 'fuel', 'Cleaning': 'cleaning', 'Summons': 'summons', 'Late return fee': 'late_fee', 'Other': 'other'}
V_RF_METHOD = {'Bank transfer': 'Online Transfer', 'Online Transfer': 'Online Transfer', 'Cash': 'Cash', 'Card': 'Card'}
V_PAID_WITH = {'Cash': 'cash', 'Card': 'card', 'Bank transfer': 'bank_transfer', 'E-wallet': 'e_wallet', 'Other': 'other'}
MYT = dt.timezone(dt.timedelta(hours=8))
FMS_ID = re.compile(r'^(?!b\d+$)')   # a booking made in FMS (Ventura's own are b<number>)


def v_task_type(typ):
    """FMS phone names for handover jobs -> Ventura's task types ("Delivery from our location, Midtown" -> "Car delivery from our location")."""
    t = (typ or 'General').strip().replace('’', "'")
    if t.startswith('Car ') or t == 'General':
        out = t
    elif t.startswith('Delivery from our location'):
        out = 'Car delivery from our location'
    elif t.startswith('Return to our location'):
        out = 'Car return to our location'
    elif t.startswith('Delivery to client'):
        out = "Car delivery to client's location"
    elif t.startswith(('Return from client', 'Collect from client')):
        out = "Car return from client's location"
    elif t.startswith('Delivery to '):
        out = 'Car delivery to ' + t[len('Delivery to '):]
    elif t.startswith('Return from '):
        out = 'Car return from ' + t[len('Return from '):]
    else:
        out = t
    return out.replace("'", '’') if 'client' in out else out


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


def pay_view(p):
    """What Ventura holds of a payment: when one of these differs from the last copy, the payment was changed in FMS."""
    at = p.get('at')
    try:
        at = dt.datetime.fromisoformat(str(at).replace('Z', '+00:00')).astimezone(dt.timezone.utc).replace(second=0, microsecond=0).isoformat() if at else None
    except ValueError:
        pass
    return ([(i.get('kind'), round(float(i.get('amt') or 0) * 100)) for i in p.get('items') or []], p.get('method') or None, at,
            (p.get('ref') or '').strip(), (p.get('note') or '').strip(), p.get('cashTo') if p.get('method') == 'Cash' else None,
            None if p.get('afterCharge') is None else round(float(p['afterCharge']) * 100))


def amt(v):
    return '%.2f' % float(v or 0)


def settings_view(s):
    """The parts of FMS company settings that are written back into Ventura, in Ventura's words."""
    s = s or {}
    tax, bank = s.get('tax') or {}, s.get('bank') or {}
    return {'profile': {'trading_name': s.get('name') or '', 'legal_name': s.get('legalName') or '', 'registration_no': s.get('regNo') or '',
                        'tax_id': s.get('taxId') or '', 'phone': s.get('phone') or '', 'email': s.get('email') or '', 'address': s.get('address') or '',
                        'website': s.get('site') or '', 'default_country_code': str(s.get('country') or '60'),
                        'invoice_prefix': s.get('invoicePrefix') or 'INV', 'receipt_prefix': s.get('receiptPrefix') or 'RCP',
                        'number_padding': s.get('numberPadding') or 5, 'reset_yearly': bool(s.get('resetYearly')),
                        'tax_enabled': bool(tax.get('on')), 'tax_name': tax.get('name') or 'SST', 'tax_rate': amt(tax.get('rate')),
                        'bank_name': bank.get('name') or '', 'bank_account_name': bank.get('accName') or '', 'bank_account_no': bank.get('accNo') or '',
                        'payment_note': s.get('paymentNote') or '', 'invoice_footer': s.get('invoiceFooter') or '', 'receipt_footer': s.get('receiptFooter') or ''},
            'locations': [{'id': l.get('id'), 'name': l.get('name') or '', 'for_pickup': bool(l.get('pickup', True)), 'for_dropoff': bool(l.get('dropoff', True)),
                           'is_active': bool(l.get('active', True))} for l in s.get('locations') or []],
            'packages': [{'id': p.get('id'), 'name': p.get('name') or '', 'daily_rate': amt(p.get('daily')), 'maximum_coverage': amt(p.get('max'))}
                         for p in s.get('packages') or []]}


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

    def _send(self, method, path, body=None, raw=None, ctype=None, act_as=None):
        h = {'Accept': 'application/json', 'Origin': self.base}
        if act_as:
            h['X-Act-As'] = str(act_as)        # Ventura's integration login acting as this staff member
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

    def call(self, method, path, body=None, raw=None, ctype=None, act_as=None):
        if not self.signed:
            self.login()
        for attempt in range(3):
            try:
                return self._send(method, path, body, raw, ctype, act_as)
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
    def __init__(self, fms, ventura, st, staff_emp, log=print, dry=False, act_as=False):
        self.fms, self.v, self.st, self.dry, self.log = fms, ventura, st, dry, log
        self.act_as = act_as                  # Ventura takes X-Act-As (expenses and bank-ins are written as the person)
        self.cats = None
        self.ded_done = set()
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
        rows = self.fms.changes(WRITABLE if self.act_as else BASIC, since)
        members = self.fms.members()
        self.who = {m['user_id']: m['staff_id'] for m in members}
        newest = since
        order = {'cars': -2, 'papers': -1, 'customers': 0, 'bookings': 1, 'tasks': 2, 'expenses': 3, 'bankIns': 4, 'deductions': 5, 'refunds': 6}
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
        self.settings()
        return newest

    # company settings (one blob in FMS): company details, pick-up places, damage packages
    def settings(self):
        last = self.st.get('settingsLast')
        cur = self.fms.blob('settings')
        if last is None or not cur:
            return
        now = settings_view(cur)
        if now == last:
            return
        r = {'coll': 'settings', 'id': 'settings', 'data': {'name': 'Company settings'}, 'updated_by': None}
        try:
            diff = changed(now['profile'], last['profile'])
            if diff and not self.dry:
                self.v.call('PATCH', '/api/billing/admin/billing-settings/', diff)
            for kind, path, prefix in (('locations', '/api/admin/locations/', 'L'), ('packages', '/api/admin/damage-packages/', 'K')):
                old = {x['id']: x for x in last[kind]}
                for x in now[kind]:
                    body = {k: v for k, v in x.items() if k != 'id'}
                    n = num(x['id'], prefix)
                    if self.dry:
                        continue
                    if n is None:
                        made = self.v.call('POST', path, body)
                        self.remember('settings', prefix, made['id'], x['id'])
                    elif old.get(x['id']) != x:
                        self.v.call('PATCH', '%s%d/' % (path, n), changed(body, {k: v for k, v in (old.get(x['id']) or {}).items() if k != 'id'} or None))
            self.done += 1
        except Refused as e:
            self.problem(r, str(e))
        self.st['settingsLast'] = now          # tried once; the next copy from Ventura shows what it kept

    def problem(self, r, msg):
        d = r['data']
        msg = readable(msg)
        self.problems.append({'at': dt.datetime.now(MYT).replace(microsecond=0).isoformat(), 'coll': r['coll'], 'id': r['id'],
                              'what': d.get('code') or d.get('name') or d.get('plate') or ('%s, RM %.2f' % (d.get('kind') or {'bankIns': 'Bank-in', 'refunds': 'Deposit refund', 'deductions': 'Deposit deduction'}.get(r['coll'], 'Expense'), float(d.get('amt') or 0)) if 'amt' in d else r['id']), 'by': self.who.get(r.get('updated_by')),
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
            # the same form id as in FMS, so the booking-form and inspection links FMS sends work on the website
            body['form_id'] = b.get('formId') or 'fms-' + uuid.uuid4().hex[:8]
            if b.get('agentToken'):
                body['inspection_agent_token'] = b['agentToken']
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
            # the FMS record takes Ventura's number at once (booking numbers are unique in a company),
            # and Ventura's form id and agent token when it chose its own, so every link FMS sends opens on the website
            upd = {**b, 'no': vid, 'code': made.get('booking_code') or b.get('code')}
            # FMS's own links never change once made (customers may already have them); only a booking without one takes Ventura's
            if made.get('form_id') and not b.get('formId'):
                upd['formId'] = made['form_id']
            if made.get('inspection_agent_token') and not b.get('agentToken'):
                upd['agentToken'] = made['inspection_agent_token']
            self.fms.patch_record('bookings', b['id'], upd)
            self.st.setdefault('formIdSet', []).append(b['id'])
            self.log('created Ventura booking %s for FMS %s' % (made.get('booking_code'), b['id']))
            errors = self.payments(r, vid, b, {'payments': []})
            if errors:
                raise Refused(' | '.join(errors))
            return
        self.fix_form_id(vid, b)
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

    def fix_form_id(self, vid, b):
        # bookings made in FMS before 16 Dec 2026 got another form id in Ventura: give Ventura FMS's (once per booking)
        done = self.st.setdefault('formIdSet', [])
        if self.dry or not b.get('formId') or b['id'] in done or not FMS_ID.match(b['id']):
            return
        body = {'form_id': b['formId']}
        if b.get('agentToken'):
            body['inspection_agent_token'] = b['agentToken']
        try:
            self.v.call('PATCH', '/api/admin/bookings/%d/' % vid, body)
            self.log('form id of %s set to %s' % (b.get('code'), b['formId']))
        except Refused as e:
            self.log('form id of %s not changed: %s' % (b.get('code'), e))
        done.append(b['id'])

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
        # a payment that was changed before is known by its newest Ventura number (idmap), so look there first
        pv = num(next((k for k, f in self.st['idmap'].get('payments', {}).items() if f == p['id']), None), 'p') or num(p['id'], 'p')
        if pv is not None or p['id'] in old:
            was = old.get(p['id']) or {}
            if p.get('voided') and not was.get('voided') and pv is not None and not self.dry:
                self.v.call('POST', '/api/billing/admin/payments/%d/void/' % pv, {'reason': p.get('voidReason') or 'Voided in Orbique FMS'})
            elif pv is not None and was and not p.get('voided') and not was.get('voided') and pay_view(p) != pay_view(was):
                self.replace_payment(r, vid, p, pv)
            return
        self.record_payment(r, vid, p)

    def replace_payment(self, r, vid, p, pv):
        """A payment changed in FMS (amount, type, method, day, reference, note). Ventura's admin API cannot change a payment,
        so the old one is voided there and the corrected one recorded in its place; the FMS payment keeps its id
        (idmap: new Ventura number -> FMS id) and Ventura's voided copy comes back as '<FMS id>-r<old number>'."""
        if self.dry:
            self.log('would replace payment %s (Ventura %d) on booking %d' % (p['id'], pv, vid))
            return
        made = self.record_payment(r, vid, p, why='Corrected copy of payment %d' % pv)
        if not made:
            raise Refused('the corrected payment was not recorded, so the old one is kept')
        self.v.call('POST', '/api/billing/admin/payments/%d/void/' % pv,
                    {'reason': 'Changed in Orbique FMS' + (': ' + p['editReason'] if p.get('editReason') else '') + ' (replaced by payment %d)' % made})
        maps = self.st['idmap'].setdefault('payments', {})
        maps['p%d' % pv] = '%s-r%d' % (p['id'], pv)
        maps['p%d' % made] = p['id']
        self.log('payment %s changed in FMS: Ventura payment %d voided, %d recorded in its place' % (p['id'], pv, made))

    def record_payment(self, r, vid, p, why=None):
        if p.get('voided'):
            return
        lines = [{'kind': V_KIND.get(i.get('kind'), 'other'), 'amount': amt(i.get('amt'))} for i in p.get('items') or [] if float(i.get('amt') or 0) > 0]
        if not lines:
            return
        m = p.get('method') or 'Cash'
        body = {'booking': vid, 'lines': lines, 'method': m, 'paid_at': local(p.get('at')), 'reference': p.get('ref') or '',
                'note': ' · '.join(x for x in [p.get('note'), self.by_note(r), why] if x), 'issue_receipt': True,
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
        if made and not why:
            self.remember('payments', 'p', made[0]['id'], p['id'])
        if made:
            for path in [s for s in [p.get('slip')] + list(p.get('slips') or []) if isinstance(s, str) and s.startswith('file:')][:5]:
                try:
                    data, ctype = self.fms.download(path[5:])
                    self.v.call('POST', '/api/billing/admin/payments/%d/slips/' % made[0]['id'],
                                raw=multipart('file', path.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART)
                except (Refused, RuntimeError) as e:
                    self.log('slip not attached to Ventura payment %s: %s' % (made[0]['id'], str(e)[:200]))
            return made[0]['id']
        return None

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
        typ = v_task_type(t.get('type'))
        return {'name': t.get('name') or 'Task', 'note': t.get('note') or '', 'scheduled_at': local(t.get('at')),
                'task_type': typ, 'status': t.get('status') or 'Pending',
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

    # cars
    def car_fields(self, c):
        o, ins, tr, dc, pu = c.get('owner') or {}, c.get('instalment') or {}, c.get('tracker') or {}, c.get('dashcam') or {}, c.get('purchase') or {}
        f = {'plate_number': (c.get('plate') or '').strip().upper(), 'manufacturer': c.get('make') or '', 'model': c.get('model') or '',
             'manfacture_year': c.get('year'), 'color': c.get('color') or '', 'type': c.get('type') or (c.get('shape') or 'sedan').title(),
             'seat_capacity': c.get('seats'), 'engine_capacity_cc': c.get('cc'), 'fuel_type': c.get('fuel'), 'transmission_type': c.get('gear'),
             'status': c.get('status') or 'active', 'show_on_website': bool(c.get('showOnWebsite', True)),
             'vin': c.get('serial') or '', 'engine_no': c.get('engineNo') or '', 'spec': c.get('spec') or '',
             'daily_rate': amt(c.get('rate')), 'hourly_rate': amt(c.get('hourly')), 'deposit': amt(c.get('deposit')),
             'purchase_date': (pu.get('date') or '')[:10] or None, 'purchase_price': amt(pu['price']) if pu.get('price') else None,
             'owner_name': o.get('name') or None, 'owner_phone': o.get('phone') or None, 'owner_ic_no': o.get('ic') or None,
             'installment_amount': amt(ins['monthly']) if ins.get('monthly') else None, 'installment_day': ins.get('day') if ins.get('monthly') else None,
             'tracker_imei': tr.get('imei') or None, 'tracker_platform': tr.get('platform') or None, 'tracker_sim': tr.get('sim') or None,
             'dashcam_imei': dc.get('imei') or None, 'dashcam_platform': dc.get('platform') or None, 'dashcam_sim': dc.get('sim') or None}
        if c.get('sort') is not None:
            f['serial'] = c['sort']
        return f

    def car_image(self, cv, c, last):
        img = c.get('image')
        if not (isinstance(img, str) and img.startswith('file:')) or (last or {}).get('image') == img or self.dry:
            return
        data, ctype = self.fms.download(img[5:])
        self.v.call('PATCH', '/api/admin/cars/%d/' % cv, raw=multipart('image', img.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART)

    def w_cars(self, r, c, last):
        cv = self.vid('cars', c['id'], 'car')
        if cv is None:
            if self.dry:
                self.log('would add car %s' % c.get('plate'))
                return
            body = {k: v for k, v in self.car_fields(c).items() if v is not None}
            rt = [p for p in self.fms.of('papers', 'car', c['id']) if p.get('type') == 'Road tax' and p.get('until')]
            if not rt:
                raise Refused('Ventura needs the road tax date of a new car: add it under the car\'s papers in FMS')
            body['road_tax_valid_until'] = max(p['until'] for p in rt)[:10]
            made = self.v.call('POST', '/api/admin/cars/', body)
            self.remember('cars', 'car', made['id'], c['id'])
            self.car_image(made['id'], c, None)
            return
        if last is None:
            raise Refused('no earlier copy of this car to compare with')
        diff = changed(self.car_fields(c), self.car_fields(last))
        if diff and not self.dry:
            self.v.call('PATCH', '/api/admin/cars/%d/' % cv, diff)
        self.car_image(cv, c, last)

    # car papers (road tax, insurance, ...)
    def paper_fields(self, p):
        return {'doc_type': V_PAPER.get(p.get('type'), 'other'), 'title': p.get('title') or '', 'reference_no': p.get('ref') or '',
                'provider': p.get('insurer') or '', 'issue_date': (p.get('issued') or '')[:10] or None, 'expiry_date': (p.get('until') or '')[:10] or None,
                'cost': amt(p['cost']) if p.get('cost') not in (None, '') else None, 'remind_days': p.get('warnDays') or 30, 'note': p.get('note') or ''}

    def w_papers(self, r, p, last):
        cv = self.vid('cars', p.get('car'), 'car')
        if cv is None:
            raise Refused('the car of this paper is not in Ventura yet')
        f = self.paper_fields(p)
        if not f['expiry_date']:
            raise Refused('Ventura needs the date this paper runs until')
        pv = self.vid('papers', p['id'], 'pp')
        photo = p.get('photo') if isinstance(p.get('photo'), str) and p['photo'].startswith('file:') else None
        if self.dry:
            self.log('would save paper %s' % p['id'])
            return
        if pv is None:
            body = dict({k: v for k, v in f.items() if v is not None}, car=cv)
            if photo:
                data, ctype = self.fms.download(photo[5:])
                made = self.v.call('POST', '/api/maintenance/admin/documents/', raw=multipart_fields(body, 'file', photo.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART)
            else:
                made = self.v.call('POST', '/api/maintenance/admin/documents/', body)
            self.remember('papers', 'pp', made['id'], p['id'])
            return
        diff = changed(f, self.paper_fields(last) if last else None)
        if diff:
            self.v.call('PATCH', '/api/maintenance/admin/documents/%d/' % pv, diff)
        if photo and (last or {}).get('photo') != photo:
            data, ctype = self.fms.download(photo[5:])
            self.v.call('PATCH', '/api/maintenance/admin/documents/%d/' % pv, raw=multipart('file', photo.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART)

    # expenses and staff income: written as the person who recorded them (Ventura credits fees and cash to them)
    def person(self, sid):
        n = num(sid, 'u')
        return n if n and self.act_as else None

    def category(self, e):
        if self.cats is None:
            res = self.v.call('GET', '/api/admin/expenses/categories/?include_hidden=1')
            self.cats = (res or {}).get('results') or []
        k, name = e.get('kindId'), (e.get('kind') or '').strip().lower()
        hit = next((c for c in self.cats if k and c.get('key') == k), None) or next((c for c in self.cats if (c.get('name') or '').strip().lower() == name), None)
        if not hit:
            raise Refused('Ventura has no expense kind called "%s"' % e.get('kind'))
        return hit['id']

    def expense_fields(self, e):
        f = {'expense_date': (local(e.get('at')) or '')[:10] or None, 'amount': amt(e.get('amt')), 'category': self.category(e),
             'car': num(e.get('car'), 'car'), 'booking': self.bvid(e.get('booking')) if e.get('booking') else None,
             'paid_with': V_PAID_WITH.get(e.get('paidWith') or 'Cash', 'other'), 'payee': e.get('paidTo') or '',
             'staff': num(e.get('staff'), 'u') if e.get('toStaff') else None, 'note': e.get('note') or ''}
        return f

    def editor(self, r):
        """The staff member who saved this change in FMS (a change or a void is theirs, not the first recorder's)."""
        return self.person(self.who.get(r.get('updated_by')))

    def w_expenses(self, r, e, last):
        xv = self.vid('expenses', e['id'], 'x')
        who = self.person(e.get('by')) if xv is None else self.editor(r)
        if xv is None:
            if e.get('voided'):
                return
            f = {k: v for k, v in self.expense_fields(e).items() if v not in (None, '')}
            if not who:
                f['note'] = ' · '.join(x for x in [f.get('note'), self.by_note(r)] if x)
            f['client_key'] = 'fms-' + e['id'][:59]
            if self.dry:
                self.log('would record expense %s %s' % (e.get('kind'), f['amount']))
                return
            rc = e.get('receipt') if isinstance(e.get('receipt'), str) and e['receipt'].startswith('file:') else None
            if rc:
                data, ctype = self.fms.download(rc[5:])
                made = self.v.call('POST', '/api/admin/expenses/', raw=multipart_fields(f, 'receipt', rc.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART, act_as=who)
            else:
                made = self.v.call('POST', '/api/admin/expenses/', f, act_as=who)
            self.remember('expenses', 'x', made['id'], e['id'])
            return
        if last is None:
            raise Refused('no earlier copy of this expense to compare with; change it again after the next sync')
        if e.get('voided'):
            if not last.get('voided') and not self.dry:
                self.v.call('DELETE', '/api/admin/expenses/%d/' % xv, act_as=who)
            return
        diff = changed(self.expense_fields(e), self.expense_fields(last))
        if diff and not self.dry:
            self.v.call('PATCH', '/api/admin/expenses/%d/' % xv, diff, act_as=who)

    # bank-ins: cash a staff member paid into the bank, with the slip (never edited; voided with a reason)
    def w_bankIns(self, r, x, last):
        bv = self.vid('bankIns', x['id'], 'bi')
        who = self.person(x.get('by')) if bv is None else self.editor(r)
        if bv is None:
            if x.get('voided'):
                return
            slip = next((s for s in [x.get('slip')] + list(x.get('slips') or []) if isinstance(s, str) and s.startswith('file:')), None)
            if not slip:
                raise Refused('Ventura needs the bank slip to record a bank-in')
            f = {'amount': amt(x.get('amt')), 'banked_at': local(x.get('at')), 'staff': num(x.get('staff'), 'u'),
                 'reference': x.get('ref') or '', 'note': x.get('note') or ''}
            f = {k: v for k, v in f.items() if v not in (None, '')}
            if self.dry:
                self.log('would record bank-in %s' % f['amount'])
                return
            data, ctype = self.fms.download(slip[5:])
            made = self.v.call('POST', '/api/admin/expenses/bank-ins/', raw=multipart_fields(f, 'slip', slip.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART, act_as=who)
            self.remember('bankIns', 'bi', made['id'], x['id'])
            return
        if x.get('voided') and not (last or {}).get('voided') and not self.dry:
            self.v.call('POST', '/api/admin/expenses/bank-ins/%d/void/' % bv, {'reason': x.get('voidReason') or 'Voided in Orbique FMS'}, act_as=who)

    # deposits: what is kept (typed deductions) and the refund. Ventura keeps one settlement per booking and saves the
    # typed deductions as a whole list, so the list sent is the booking's whole list in FMS, and each line Ventura
    # makes is mapped back to its FMS record.
    def typed(self, bid):
        rows = [x for x in self.fms.of('deductions', 'booking', bid) if not x.get('paymentId') and not x.get('refundId') and not x.get('voided')]
        return sorted(rows, key=lambda x: (x.get('at') or '', x['id']))

    def map_lines(self, detail, fms_rows):
        lines = [x for x in (detail or {}).get('deductions') or [] if x.get('kind') != 'used']
        for vd, fd in zip(lines, fms_rows):
            self.remember('deductions', 'dd', vd['id'], fd['id'])
        return lines

    def put_deductions(self, bid, vb, who):
        if bid in self.ded_done:
            return
        rows = self.typed(bid)
        body = {'lines': [{'kind': V_DED.get(x.get('kind'), 'other'), 'amount': amt(x.get('amt')), 'note': (x.get('note') or '')[:200]} for x in rows]}
        if self.dry:
            self.log('would save %d deductions on booking %d' % (len(rows), vb))
            return
        detail = self.v.call('PUT', '/api/deposits/admin/rows/%d/deductions/' % vb, body, act_as=who)
        self.map_lines(detail, rows)
        self.ded_done.add(bid)

    def w_deductions(self, r, d, last):
        if d.get('paymentId') or d.get('refundId'):
            return                              # written by Ventura itself (a payment from the deposit, or with the refund)
        vb = self.bvid(d.get('booking'))
        if vb is None:
            raise Refused('the booking of this deduction is not in Ventura yet')
        self.put_deductions(d['booking'], vb, self.editor(r))

    def w_refunds(self, r, rf, last):
        vb = self.bvid(rf.get('booking'))
        if vb is None:
            raise Refused('the booking of this refund is not in Ventura yet')
        sv = self.vid('refunds', rf['id'], 'rf')
        if sv is not None:
            if rf.get('voided') and not (last or {}).get('voided') and not self.dry:
                self.v.call('POST', '/api/deposits/admin/rows/%d/reopen/' % vb, {'reason': rf.get('voidReason') or 'Undone in Orbique FMS'}, act_as=self.editor(r))
            return
        if rf.get('voided'):
            return
        who = self.person(rf.get('by'))
        self.put_deductions(rf['booking'], vb, who)
        kept = next((x for x in self.fms.of('deductions', 'refundId', rf['id'])), None)
        method = V_RF_METHOD.get(rf.get('method') or '', '') if float(rf.get('amt') or 0) > 0 else ''
        f = {'method': method, 'reference': rf.get('ref') or '', 'refunded_at': local(rf.get('at')),
             'note': ' · '.join(x for x in [rf.get('note'), None if who else self.by_note(r)] if x),
             'refund_staff': num(rf.get('refundBy'), 'u') if method == 'Cash' else None,
             'amount': amt(rf['amt']) if float(rf.get('amt') or 0) > 0 else None,
             'deposit': amt(rf['received']) if rf.get('notRecorded') and rf.get('received') else None,
             'kept_kind': V_DED.get(kept.get('kind'), 'other') if kept else '', 'kept_note': (kept.get('note') or '')[:200] if kept else '',
             'confirm_duplicate': 'true', 'confirm_booking': 'true'}
        f = {k: v for k, v in f.items() if v not in (None, '')}
        if self.dry:
            self.log('would record the refund of booking %d' % vb)
            return
        slip = rf.get('slip') if isinstance(rf.get('slip'), str) and rf['slip'].startswith('file:') else None
        if slip:
            data, ctype = self.fms.download(slip[5:])
            detail = self.v.call('POST', '/api/deposits/admin/rows/%d/refund/' % vb, raw=multipart_fields(f, 'file', slip.rsplit('/', 1)[-1], data, ctype), ctype=MULTIPART, act_as=who)
        else:
            detail = self.v.call('POST', '/api/deposits/admin/rows/%d/refund/' % vb, f, act_as=who)
        sid = ((detail or {}).get('settlement') or {}).get('id')
        if sid:
            self.remember('refunds', 'rf', sid, rf['id'])
        lines = self.map_lines(detail, self.typed(rf['booking']))
        if kept and len(lines) > len(self.typed(rf['booking'])):
            self.remember('deductions', 'dd', lines[-1]['id'], kept['id'])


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


def multipart_fields(fields, field, name, data, ctype):
    """A form with plain fields and one file."""
    b = b'fmsSyncBoundary7MA4YWxk'
    out = b''
    for k, v in fields.items():
        out += b'--' + b + b'\r\nContent-Disposition: form-data; name="' + k.encode() + b'"\r\n\r\n' + str(v).encode() + b'\r\n'
    return out + multipart(field, name, data, ctype)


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

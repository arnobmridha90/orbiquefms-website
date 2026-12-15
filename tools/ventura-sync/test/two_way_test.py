"""End-to-end test of the two-way sync against a LOCAL Ventura copy (runserver on :8765, made-up data) and fake_fms2.py.
Plays staff working in FMS, runs ventura_sync.py, then checks Ventura's API and the FMS copy."""
import copy
import datetime as _dt
import json
import subprocess
import sys
import urllib.request
import urllib.error
import http.cookiejar

FMS = 'http://127.0.0.1:8799'
V = 'http://127.0.0.1:8765'
CFG = sys.argv[1]
HERE = sys.argv[2]


def get(url):
    return json.loads(urllib.request.urlopen(url).read() or b'null')


def post(url, body):
    urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode(), {'Content-Type': 'application/json'}, method='POST'))


jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
op.open(urllib.request.Request(V + '/api/auth/token/', json.dumps({'username': 'admin', 'password': 'DemoPass!2026'}).encode(),
                               {'Content-Type': 'application/json'}))


def vget(path):
    return json.loads(op.open(V + path).read())


def rec(coll, rid):
    return get(FMS + '/rec?coll=%s&id=%s' % (coll, rid))


def sync():
    out = subprocess.run([sys.executable, HERE + '/../ventura_sync.py', '--config', CFG], capture_output=True, text=True)
    print(out.stdout.strip(), out.stderr.strip()[-2000:])


ok = True


def check(what, cond):
    global ok
    print(('PASS ' if cond else 'FAIL ') + what)
    ok = ok and cond


# pick a Confirmed booking with an active payment and a customer
bookings = get(FMS + '/rest/v1/records?coll=eq.bookings')
def free(d):
    try:   # Ventura checks the car on every save: use a booking whose car is not in the workshop
        op.open(urllib.request.Request(V + '/api/admin/bookings/%d/' % d['no'], json.dumps({'booking_status': 'Car Delivered', 'rental_end': (_dt.datetime.fromisoformat(d['end']) - _dt.timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M:%S')}).encode(),
                                       {'Content-Type': 'application/json'}, method='PATCH'))
        op.open(urllib.request.Request(V + '/api/admin/bookings/%d/' % d['no'], json.dumps({'booking_status': 'Confirmed', 'rental_end': d['end'][:19]}).encode(),
                                       {'Content-Type': 'application/json'}, method='PATCH'))
        return True
    except urllib.error.HTTPError as e:
        print('not', d['code'], e.read()[:150])
        return False


b = next(r['data'] for r in bookings if r['data']['bookingStatus'] in ('Confirmed', 'Aggreement Signed', 'Agreement Signed') and r['data']['payments'] and r['data'].get('cust')
         and any(not p['voided'] for p in r['data']['payments']) and free(r['data']))
vid = b['no']
before = vget('/api/admin/bookings/%d/' % vid)
print('testing on', b['code'], 'payments', len(b['payments']))

# 1. existing booking: status, return time, a new cash payment with a slip, one payment voided
nb = copy.deepcopy(b)
nb['bookingStatus'] = 'Car Delivered'
import datetime as _dt
_e = _dt.datetime.fromisoformat(nb['end']) - _dt.timedelta(hours=1)
nb['end'] = _e.isoformat()
NEW_END = _e.strftime('%H:%M:%S')
nb['payments'].append({'id': 'fmsPay1', 'at': '2026-12-15T10:00:00+08:00', 'items': [{'kind': 'Rental payment', 'amt': 55}, {'kind': 'Delivery charge', 'amt': 20}],
                       'method': 'Cash', 'cashTo': 'u1', 'ref': '', 'note': 'paid at handover', 'slip': 'file:fms/slips/x.jpg', 'voided': False, 'by': 'u1'})
victim = next(p for p in nb['payments'] if not p['voided'] and p['id'].startswith('p'))
victim['voided'], victim['voidReason'] = True, 'Recorded twice'
post(FMS + '/edit', {'coll': 'bookings', 'id': b['id'], 'data': nb})

# 2. customer phone
cu = rec('customers', b['cust'])['data']
ncu = dict(cu, phone='012-345 6789')
post(FMS + '/edit', {'coll': 'customers', 'id': cu['id'], 'data': ncu})

# 3. a new booking made in FMS, new customer, paid by transfer
newc = {'id': 'fmsCust1', 'name': 'Test Customer FMS', 'phone': '019-888 7777', 'email': 'fms@test.test', 'ic': '900101-10-1234', 'passport': '',
        'nationality': 'Malaysian', 'licenceNo': 'L123', 'licenceExp': '2030-01-01', 'address': 'Somewhere', 'emergency': {'name': 'Mum', 'phone': '012-111 2222', 'relation': 'Mother'}}
post(FMS + '/edit', {'coll': 'customers', 'id': newc['id'], 'data': newc})
newb = {'id': 'fmsBook1', 'no': 99999, 'code': 'VEN-99999', 'cust': 'fmsCust1', 'car': 'car2', 'start': '2027-03-20T09:00:00+08:00', 'end': '2027-03-22T09:00:00+08:00',
        'bookingStatus': 'Confirmed', 'paymentStatus': 'Deposit Received', 'source': 'Staff', 'method': 'Online Transfer',
        'rates': {'daily': 100, 'hourly': 10, 'deposit': 150, 'discount': 0, 'delivery': 0, 'return': 0, 'others': 0}, 'cover': None,
        'pickKind': 'our', 'retKind': 'our', 'pickLoc': 'L1', 'retLoc': 'L1',
        'payments': [{'id': 'fmsPay2', 'at': '2026-12-15T11:00:00+08:00', 'items': [{'kind': 'Security deposit', 'amt': 150}], 'method': 'Online Transfer',
                      'ref': 'TRX123456', 'note': '', 'voided': False, 'by': 'u1'}]}
post(FMS + '/edit', {'coll': 'bookings', 'id': newb['id'], 'data': newb})

# 4. a new task for that booking
emp_staff = next(r['data']['id'] for r in get(FMS + '/rest/v1/records?coll=eq.staff') if r['data'].get('isAgent') and r['data']['active'])
post(FMS + '/edit', {'coll': 'tasks', 'id': 'fmsTask1', 'data': {'id': 'fmsTask1', 'name': 'Deliver car', 'type': 'Car Delivery', 'booking': 'fmsBook1',
                                                                  'staff': [emp_staff], 'at': '2026-12-20T08:30:00+08:00', 'status': 'Pending', 'note': 'from FMS'}})

sync()

after = vget('/api/admin/bookings/%d/' % vid)
check('status written', after['booking_status'] == 'Car Delivered')
check('return time written', after['rental_end'].endswith(NEW_END))
check('other fields kept', after['rental_start'] == before['rental_start'] and after['daily_rate'] == before['daily_rate'])
pays = vget('/api/billing/admin/payments/?booking=%d&page_size=100' % vid)
pays = pays.get('results', pays)
mine = [p for p in pays if 'Orbique FMS' in (p.get('note') or '')]
check('new payment recorded as 2 lines', len(mine) == 2 and sorted(float(p['amount']) for p in mine) == [20.0, 55.0])
check('cash to staff', all(p.get('deposited_to') == 'staff' for p in mine))
check('slip attached', any(p.get('slips') for p in mine))
vv = next((p for p in pays if p['id'] == int(victim['id'][1:])), {})
check('payment voided', vv.get('status') == 'void')
newest = max(n for n in [vid] + [r['data']['no'] for r in get(FMS + '/rest/v1/records?coll=eq.bookings') if r['data'].get('cust') == cu['id']] if n > 0)
check('customer phone on newest booking', '345' in (vget('/api/admin/bookings/%d/' % newest)['phone_number'] or ''))

nbf = rec('bookings', 'fmsBook1')['data']
check('FMS booking keeps its id and takes the Ventura number', nbf['no'] < 99999 and nbf['code'] == 'VEN-%05d' % nbf['no'])
vb = vget('/api/admin/bookings/%d/' % nbf['no'])
check('new booking in Ventura with customer', vb['full_name'] == 'Test Customer FMS' and vb['car'] == 2)
vp = vget('/api/billing/admin/payments/?booking=%d' % nbf['no'])
vp = vp.get('results', vp)
check('deposit payment in Ventura', any(float(p['amount']) == 150 and p['kind'] == 'deposit' for p in vp))
check('FMS copy shows the payment from Ventura', any(i['amt'] == 150 for p in nbf['payments'] for i in p['items']))
tk = rec('tasks', 'fmsTask1')['data']
check('task kept its id, linked to the FMS booking id', tk['booking'] == 'fmsBook1')
check('no duplicate bookings', not any(r['data']['no'] == nbf['no'] and r['id'] != 'fmsBook1' and not r.get('deleted') for r in get(FMS + '/rest/v1/records?coll=eq.bookings')))
check('updated booking in FMS shows Ventura version', rec('bookings', b['id'])['data']['bookingStatus'] == 'Car Delivered')

# 5. second run with no change writes nothing; then change the task status
sync()
t2 = dict(tk, status='Completed')
post(FMS + '/edit', {'coll': 'tasks', 'id': 'fmsTask1', 'data': t2})
sync()
vt = [t for t in vget('/api/task/admin/tasks/?page_size=200').get('results', []) if t['name'] == 'Deliver car' and (t.get('note') or '') == 'from FMS']
check('task created and completed in Ventura', len(vt) == 1 and vt[0]['status'] == 'Completed')

# 6. Ventura refuses: a booking with an unknown car
bad = dict(newb, id='fmsBad', no=99998, code='VEN-99998', car='car999', payments=[])
post(FMS + '/edit', {'coll': 'bookings', 'id': 'fmsBad', 'data': bad})
sync()
pr = get(FMS + '/dump')['problems'] or {}
check('refusal reported', any(p['id'] == 'fmsBad' for p in pr.get('v', [])))
check('refused booking number moved aside', rec('bookings', 'fmsBad')['data']['no'] < 0)
print('ALL PASS' if ok else 'SOME FAILED')

-- 18 Dec 2026: put back what the sync with Ventura's old app wiped on 17-18 Dec, before 0010 stopped it.
-- Every value comes from the booking history (booking_changes, by_kind 'sync', value before -> empty).
-- Only fills a value that is still empty now, so nothing staff changed since is touched. Company: ventura.
with v as (select id from orgs where slug = 'ventura'),
fix(code, patch) as (values
  ('VEN-00733', '{"actualEnd":"2026-12-18T12:38:00.000Z","returnKm":27454,"returnFuel":"1/8","overCharge":0}'::jsonb),
  ('VEN-00740', '{"assigned":["u6","u3"],"retNote":"Residensi Sentulmas","source":"WhatsApp"}'::jsonb),
  ('VEN-00741', '{"assigned":["u3","u6"]}'::jsonb),
  ('VEN-00742', '{"paymentStatus":"Deposit due"}'::jsonb),
  ('VEN-00743', '{"assigned":["u6","u3"],"paymentStatus":"Deposit due","source":"WhatsApp"}'::jsonb),
  ('VEN-00745', '{"assigned":["u6","u3"],"source":"WhatsApp"}'::jsonb))
update records r set data = r.data || (
    select coalesce(jsonb_object_agg(k, val), '{}'::jsonb) from jsonb_each(f.patch) p(k, val)
    where public.bh_val(r.data->k) is null or (k = 'source' and r.data->>k = 'Staff'))
from fix f, v
where r.org_id = v.id and r.coll = 'bookings' and r.data->>'code' = f.code;

-- VEN-00733: the return check (mileage, fuel, odometer photo, damage, deposit kept) inside inspection.ret
update records r set data = jsonb_set(r.data, '{inspection,ret}', (
    select c->'o'->'ret' from booking_changes bc, jsonb_array_elements(bc.changes) c
    where bc.org_id = r.org_id and bc.booking_id = r.id and bc.by_kind = 'sync' and c->>'k' = 'inspection' and c->'o' ? 'ret'
    order by bc.at limit 1))
where r.org_id = (select id from orgs where slug = 'ventura') and r.coll = 'bookings' and r.data->>'code' = 'VEN-00733'
  and not (r.data->'inspection' ? 'ret');

-- VEN-00743: the passport photo added with the booking
update records r set data = jsonb_set(r.data, '{docs,passport}', to_jsonb('file:app/bookings/37cdfa9741b63fbeb693f05f289b78cdbe44f6c9.jpg'::text))
where r.org_id = (select id from orgs where slug = 'ventura') and r.coll = 'bookings' and r.data->>'code' = 'VEN-00743'
  and public.bh_val(r.data->'docs'->'passport') is null;

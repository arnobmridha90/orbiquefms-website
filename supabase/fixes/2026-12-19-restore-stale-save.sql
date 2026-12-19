-- 19 Dec 2026: a phone that had been open for hours (it missed the live updates) saved its old copy of a booking when a
-- payment was recorded, which put back what the booking looked like before the customer signed. Put back what was lost.
-- Lost values come from booking_changes (the booking history); VEN-00745's drawn signature comes from the signed agreement PDF.
do $$
declare org uuid := (select id from orgs where slug = 'ventura'); r record; lg jsonb;
begin
  for r in select id, data from records where org_id = org and coll = 'bookings' and data->>'code' in ('VEN-00741', 'VEN-00745') loop
    -- the booking log, rebuilt from every line the history recorded (each line once, in time order)
    select coalesce(jsonb_agg(jsonb_build_object('at', at, 'by', by_staff, 'byName', case when by_kind = 'customer' then 'Customer' when by_kind = 'agent' then 'Agent' else null end, 'text', t) order by at), '[]')
      into lg
      from (select distinct on (t) c.at, c.by_staff, c.by_kind, t from booking_changes c, jsonb_array_elements_text(c.notes) t
            where c.org_id = org and c.booking_id = r.id order by t, c.at) x;
    if r.data->>'code' = 'VEN-00745' then
      update records set data = (data - 'log') || jsonb_build_object(
        'bookingStatus', case when data->>'bookingStatus' = 'Pending' then 'Agreement Signed' else data->>'bookingStatus' end,
        'submitted', true, 'submittedAt', '2026-12-19T09:38:43+08:00', 'signIp', '27.125.249.181',
        'signature', 'file:app/forms/adpgz66yem/signature-37051d99-367.png',  -- taken from the signed agreement PDF, stored through the book fn
        'source', 'WhatsApp', 'assigned', '["u6","u3"]'::jsonb,
        'docs', coalesce(data->'docs', '{}'::jsonb) || jsonb_build_object('icFront', 'file:app/forms/adpgz66yem/icFront-efe1d56f-837.jpg', 'icBack', 'file:app/forms/adpgz66yem/icBack-f157587d-3bd.jpg'),
        'log', lg)
      where org_id = org and coll = 'bookings' and id = r.id;
    else
      update records set data = (data - 'log') || jsonb_build_object(
        'bookingStatus', case when data->>'bookingStatus' = 'Pending' then 'Agreement Signed' else data->>'bookingStatus' end,
        'submitted', true, 'submittedAt', '2026-12-18T14:42:14+08:00', 'signatureTyped', 'Kwok Woei Jie', 'log', lg)
      where org_id = org and coll = 'bookings' and id = r.id;
    end if;
  end loop;
end $$;

-- Run live 19 Dec 2026 ~02:45 UTC. Afterwards VEN-00745's log had two lines twice (kept by trigger 0013); they were
-- removed once with that trigger switched off for one statement (each line once, in time order).

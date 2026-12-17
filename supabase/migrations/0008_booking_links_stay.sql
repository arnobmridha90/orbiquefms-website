-- 0008: a booking's customer link (/book/<formId>, its /download and customer inspection) and the agent's handover link
-- (/book/vehicle-inspection/agent/<agentToken>) never stop working. Every booking gets both ids when it is saved without them,
-- and once a booking has an id, no later save (the apps, the sync from a company's previous system, the write-back) can change
-- or clear it. Changing dates, price, car or anything else keeps the same link: the customer refreshes it to see the latest.
-- It also keeps what the customer signed for (signedTerms: dates, car, total) and earlier signatures (signHistory) when a save
-- (e.g. the sync) arrives without them: the booking page compares signedTerms with the booking and asks the customer to sign
-- again when dates, car or total changed after signing.
-- For every company (all subscribers).
create or replace function keep_booking_links() returns trigger language plpgsql as $$
declare n jsonb := new.data; k text; len int;
begin
  foreach k in array array['formId', 'agentToken'] loop
    if tg_op = 'UPDATE' and coalesce(old.data->>k, '') <> '' and coalesce(n->>k, '') is distinct from old.data->>k then
      n := n || jsonb_build_object(k, old.data->k);
    elsif coalesce(n->>k, '') = '' then
      len := case when k = 'formId' then 16 else 24 end;
      n := n || jsonb_build_object(k, left(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), len));
    end if;
  end loop;
  if tg_op = 'UPDATE' then
    foreach k in array array['signedTerms', 'signHistory'] loop
      if jsonb_typeof(old.data->k) in ('object', 'array') and jsonb_typeof(n->k) is distinct from jsonb_typeof(old.data->k) then
        n := n || jsonb_build_object(k, old.data->k);
      end if;
    end loop;
  end if;
  new.data := n;
  return new;
end $$;

drop trigger if exists records_keep_booking_links on public.records;
create trigger records_keep_booking_links before insert or update on public.records
  for each row when (new.coll = 'bookings') execute function keep_booking_links();

-- bookings saved without a link so far (e.g. made on the computer app before this fix) get one now
update public.records set data = data where coll = 'bookings' and (coalesce(data->>'formId', '') = '' or coalesce(data->>'agentToken', '') = '');

-- bookings already signed: what they are now counts as what was signed (the booking page adds the total on first open)
update public.records set data = data || jsonb_build_object('signedTerms', jsonb_build_object('start', data->'start', 'end', data->'end', 'car', coalesce(data->>'car', '')))
  where coll = 'bookings' and coalesce((data->>'submitted')::boolean, false) and jsonb_typeof(data->'signedTerms') is distinct from 'object';

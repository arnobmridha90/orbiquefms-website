-- 0008: a booking's customer link (/book/<formId>, its /download and customer inspection) and the agent's handover link
-- (/book/vehicle-inspection/agent/<agentToken>) never stop working. Every booking gets both ids when it is saved without them,
-- and once a booking has an id, no later save (the apps, the sync from a company's previous system, the write-back) can change
-- or clear it. Changing dates, price, car or anything else keeps the same link: the customer refreshes it to see the latest.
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
  new.data := n;
  return new;
end $$;

drop trigger if exists records_keep_booking_links on public.records;
create trigger records_keep_booking_links before insert or update on public.records
  for each row when (new.coll = 'bookings') execute function keep_booking_links();

-- bookings saved without a link so far (e.g. made on the computer app before this fix) get one now
update public.records set data = data where coll = 'bookings' and (coalesce(data->>'formId', '') = '' or coalesce(data->>'agentToken', '') = '');

-- Phone notifications show times in the company's own time zone (Settings > Location and time zone), not always
-- Malaysia time (19 Dec 2026 test: push_when was fixed to Asia/Kuala_Lumpur for every subscriber).
-- A trigger that fires just before records_push (same timing; triggers run in name order) puts the company's time
-- zone in a setting for this transaction; push_when reads it. Companies with no time zone chosen keep Malaysia time.
-- Add-only: no drop of anything that exists.

create or replace function public.push_when(p text) returns text language sql stable set search_path = '' as $$
  select case when p is null or p = '' then '' else
    to_char((p::timestamptz) at time zone coalesce(nullif(current_setting('fms.push_tz', true), ''), 'Asia/Kuala_Lumpur'), 'Dy DD Mon, HH12:MI AM') end;
$$;

create or replace function public.push_set_tz() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_tz text;
begin
  select b.data->'v'->>'timeZone' into v_tz from public.blobs b where b.org_id = new.org_id and b.key = 'settings';
  if v_tz is not null and exists (select 1 from pg_timezone_names where name = v_tz) then
    perform set_config('fms.push_tz', v_tz, true);
  else
    perform set_config('fms.push_tz', '', true);
  end if;
  return null;
exception when others then
  return null;   -- never stop a save because of a notification
end $$;

create or replace trigger records_p_push_tz after insert or update on public.records
  for each row when (new.coll in ('bookings', 'receipts', 'tasks', 'staffChat'))
  execute function public.push_set_tz();

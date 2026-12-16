-- 0006: lighter sign-in (16 Dec 2026).
-- Each booking carries the customer's drawn signature as a picture (data:image/png, ~10 KB each, ~4.3 MB for Ventura),
-- and both apps downloaded all of them at every sign-in although they are only needed when an agreement is made.
-- records_light is the same table with that one field replaced by the marker 'lazy:sig'. It reads through the same
-- rules as records (security_invoker). The apps sign in from records_light and fetch one signature when needed.
-- If a screen saves a booking that still holds the marker, the trigger below puts the real signature back, so the
-- marker never replaces a signature. Clearing a signature (null) still works.

create or replace view public.records_light with (security_invoker = true) as
  select org_id, coll, id, deleted, updated_at,
         case when coll = 'bookings' and left(data->>'signature', 5) = 'data:'
              then jsonb_set(data, '{signature}', '"lazy:sig"') else data end as data
  from public.records;

grant select on public.records_light to authenticated;

create or replace function public.keep_lazy_signature() returns trigger
  language plpgsql set search_path = public as $$
begin
  if new.coll = 'bookings' and new.data->>'signature' = 'lazy:sig' then
    new.data := jsonb_set(new.data, '{signature}', coalesce(
      case when tg_op = 'UPDATE' then old.data->'signature'
           else (select r.data->'signature' from records r where r.org_id = new.org_id and r.coll = new.coll and r.id = new.id) end,
      'null'::jsonb));
  end if;
  return new;
end $$;

-- runs before records_keep_form_answers and records_stamp (triggers run in name order)
drop trigger if exists records_a_keep_lazy_signature on public.records;
create trigger records_a_keep_lazy_signature before insert or update on public.records
  for each row when (new.coll = 'bookings') execute function public.keep_lazy_signature();

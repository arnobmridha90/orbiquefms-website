-- 0010: the sync with a company's previous system never wipes what staff saved in FMS (all subscribers with a sync).
-- The sync builds each booking from the previous system and saves the whole record. Details that system does not hold
-- (agents on the booking, return mileage/fuel/time, damage-free return notes, papers, the booking source, inspection
-- photos, FMS payment statuses) arrived empty and wiped what staff had saved (found with the booking history, 18 Dec 2026).
-- Now, on a save by the sync only (service key, no x-fms-actor, company has identity.mirror):
--   - a value the sync sends empty while the booking has one keeps the booking's value;
--   - papers (docs) and inspection keep each part the sync sends empty;
--   - the source of the booking (Walk-in, WhatsApp, ...) is never changed by the sync;
--   - a time that is the same moment written another way ('...02:00:00.000Z' vs '...10:00:00+08:00') keeps FMS's writing.
-- Changes the sync really brings (a new status, new dates, a new payment) still come through.

create or replace function public.sync_keeps_fms_details() returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb := old.data; n jsonb := new.data; k text; ov jsonb; nv jsonb; sk text; rl text; hdr jsonb;
begin
  if auth.uid() is not null then return new; end if;
  rl := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb)->>'role', '');
  if rl <> 'service_role' then return new; end if;
  begin hdr := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then hdr := null; end;
  if coalesce(hdr->>'x-fms-actor', '') <> '' then return new; end if;
  if not exists (select 1 from orgs where id = new.org_id and identity ? 'mirror') then return new; end if;

  for k in select jsonb_object_keys(o) loop
    ov := o->k; nv := n->k;
    continue when public.bh_val(ov) is null;
    if public.bh_val(nv) is null then
      n := n || jsonb_build_object(k, ov);                                   -- sent empty: keep FMS's value
    elsif k = 'source' then
      n := n || jsonb_build_object(k, ov);                                   -- how it was booked never changes
    elsif k in ('docs', 'inspection') and jsonb_typeof(ov) = 'object' and jsonb_typeof(nv) = 'object' then
      for sk in select jsonb_object_keys(ov) loop                            -- keep each part sent empty
        if public.bh_val(ov->sk) is not null and public.bh_val(nv->sk) is null then nv := nv || jsonb_build_object(sk, ov->sk); end if;
      end loop;
      n := n || jsonb_build_object(k, nv);
    elsif jsonb_typeof(ov) = 'string' and jsonb_typeof(nv) = 'string' and ov <> nv
          and (ov #>> '{}') ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d' and (nv #>> '{}') ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d' then
      begin
        if (ov #>> '{}')::timestamptz = (nv #>> '{}')::timestamptz then n := n || jsonb_build_object(k, ov); end if;
      exception when others then null;
      end;
    end if;
  end loop;
  new.data := n;
  return new;
exception when others then
  raise warning 'sync_keeps_fms_details: %', sqlerrm;
  return new;
end $$;

drop trigger if exists records_keep_fms_details on public.records;
create trigger records_keep_fms_details before update on public.records
  for each row when (new.coll = 'bookings') execute function public.sync_keeps_fms_details();

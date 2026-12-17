-- 0009: a clear history of who changed what on each booking, for every company (all subscribers).
-- Every save of a booking, from any path (the phone app, the computer app, the customer's booking link, the agent's
-- handover link, the sync from a company's previous system), is compared with what was there before, inside the database.
-- What changed (field, before, after), who did it and when go into booking_changes. The apps read a booking's rows only
-- when its history is opened, so sign-in and loading stay as fast as before.
-- Who: a signed-in member (their staff record), the customer or the agent through the booking page (the `book` function
-- sends x-fms-actor), the sync with a company's previous system (service key, company has identity.mirror), or the system.
-- A problem here never stops a booking from saving.

create table if not exists public.booking_changes (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  booking_id text not null,
  at timestamptz not null default now(),
  by_user uuid,
  by_staff text,
  by_name text,
  by_kind text not null,          -- staff | customer | agent | sync | system
  what text not null,             -- created | changed | deleted | restored
  notes jsonb not null default '[]'::jsonb,     -- lines the app wrote in the booking's log with this save
  changes jsonb not null default '[]'::jsonb    -- [{k, o, n}] or [{k, items:[{id, o, n}]}] or [{k, big:true}]
);
create index if not exists booking_changes_booking_idx on public.booking_changes (org_id, booking_id, at desc);

alter table public.booking_changes enable row level security;
-- same people who can read the company's bookings (one lookup per query, never per row: see 0005)
drop policy if exists booking_changes_read on public.booking_changes;
create policy booking_changes_read on public.booking_changes for select to authenticated using (
  org_id = any ((select public.my_member_orgs())::uuid[])
  and ('bookings' <> all ((select public.coded_read_colls())::text[])
       or (org_id::text || ':bookings') = any ((select public.my_coded_reads())::text[])));
-- no insert/update/delete policies: only the trigger below writes, and nobody can edit or remove the history

-- empty values count as the same: null, "", [], {}, false
create or replace function public.bh_val(v jsonb) returns jsonb language sql immutable as $$
  select case when v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb or v = '{}'::jsonb or v = 'false'::jsonb then null else v end
$$;

create or replace function public.booking_history() returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  n jsonb := new.data;
  skip text[] := array['log', 'signHistory', 'signedTerms', 'formId', 'agentToken', 'id', 'no', 'created', 'createdBy', 'updated', 'updatedAt', 'signIp'];
  k text; ov jsonb; nv jsonb; ch jsonb := '[]'::jsonb; notes jsonb := '[]'::jsonb; items jsonb;
  what text; kind text := 'system'; uid uuid := auth.uid(); sid text; nm text; hdr jsonb; rl text; ol int; i int;
begin
  -- lines the app added to the booking's own log with this save (they name the action: "Payment received", ...)
  if jsonb_typeof(n->'log') = 'array' then
    ol := case when jsonb_typeof(o->'log') = 'array' then jsonb_array_length(o->'log') else 0 end;
    for i in ol .. jsonb_array_length(n->'log') - 1 loop
      if coalesce(n->'log'->i->>'text', '') <> '' then notes := notes || to_jsonb(n->'log'->i->>'text'); end if;
    end loop;
  end if;

  if tg_op = 'INSERT' then what := case when new.deleted then 'deleted' else 'created' end;
  elsif new.deleted and not old.deleted then what := 'deleted';
  elsif old.deleted and not new.deleted then what := 'restored';
  else what := 'changed';
  end if;

  if tg_op = 'UPDATE' then
    for k in select x from (select jsonb_object_keys(o) x union select jsonb_object_keys(n)) s order by 1 loop
      continue when k = any (skip);
      ov := public.bh_val(o->k); nv := public.bh_val(n->k);
      continue when ov is not distinct from nv;
      if k = 'signature' then
        -- the picture itself stays on the booking; the history only says it was added, replaced or cleared
        ch := ch || jsonb_build_object('k', k, 'o', ov is not null, 'n', nv is not null);
      elsif coalesce(jsonb_typeof(ov), jsonb_typeof(nv)) = 'array'
            and coalesce(jsonb_typeof(coalesce(ov, nv)->0), '') = 'object' and (coalesce(ov, nv)->0) ? 'id' then
        -- lists of things with an id (payments): only the entries that were added, changed or removed
        select coalesce(jsonb_agg(jsonb_build_object('id', coalesce(a.id, b.id), 'o', a.e, 'n', b.e)), '[]'::jsonb) into items
        from (select e->>'id' id, e from jsonb_array_elements(coalesce(ov, '[]'::jsonb)) e) a
        full join (select e->>'id' id, e from jsonb_array_elements(coalesce(nv, '[]'::jsonb)) e) b on a.id = b.id
        where a.e is distinct from b.e;
        if items <> '[]'::jsonb then ch := ch || jsonb_build_object('k', k, 'items', items); end if;
      elsif coalesce(pg_column_size(ov), 0) + coalesce(pg_column_size(nv), 0) > 6000 then
        ch := ch || jsonb_build_object('k', k, 'big', true);
      else
        ch := ch || jsonb_build_object('k', k, 'o', ov, 'n', nv);
      end if;
    end loop;
    if what = 'changed' and ch = '[]'::jsonb and notes = '[]'::jsonb then return null; end if;   -- saved, nothing changed
  end if;

  -- who
  if uid is not null then
    kind := 'staff';
    select m.staff_id into sid from members m where m.org_id = new.org_id and m.user_id = uid limit 1;
    if sid is not null then select r.data->>'name' into nm from records r where r.org_id = new.org_id and r.coll = 'staff' and r.id = sid; end if;
  else
    begin hdr := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then hdr := null; end;
    rl := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb)->>'role', '');
    if rl = 'service_role' and coalesce(hdr->>'x-fms-actor', '') in ('customer', 'agent') then
      kind := hdr->>'x-fms-actor';
    elsif rl = 'service_role' then
      select o2.identity->'mirror'->>'from' into nm from orgs o2 where o2.id = new.org_id and o2.identity ? 'mirror';
      kind := case when nm is not null then 'sync' else 'system' end;
    end if;
  end if;

  insert into booking_changes (org_id, booking_id, by_user, by_staff, by_name, by_kind, what, notes, changes)
  values (new.org_id, new.id, uid, sid, nm, kind, what, notes, ch);
  return null;
exception when others then
  raise warning 'booking_history: %', sqlerrm;
  return null;
end $$;

drop trigger if exists records_booking_history on public.records;
create trigger records_booking_history after insert or update on public.records
  for each row when (new.coll = 'bookings') execute function public.booking_history();

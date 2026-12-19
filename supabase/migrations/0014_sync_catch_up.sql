-- 0014: bring in what was made in the old system while FMS was not taking its sync (19 Dec 2026, Ventura VEN-00746..748).
-- install.sh --catch-up sends records FMS does not have with header x-fms-catchup (let through by skip_paused_sync), and
-- records both have that differ into sync_held, for checking by hand: they never overwrite what staff did in FMS.
-- From now on, what a paused sync sends is also kept in sync_held instead of being dropped.
create table if not exists public.sync_held (
  org_id uuid not null references public.orgs on delete cascade,
  coll text not null,
  id text not null,
  data jsonb not null,
  held_at timestamptz not null default now(),
  merged_at timestamptz,
  primary key (org_id, coll, id)
);
alter table public.sync_held enable row level security;   -- no policies: service key and SQL only

create or replace function public.skip_paused_sync() returns trigger language plpgsql security definer set search_path = public as $$
declare rl text; hdr jsonb; org uuid;
begin
  if auth.uid() is not null then return coalesce(new, old); end if;
  rl := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb)->>'role', '');
  if rl <> 'service_role' then return coalesce(new, old); end if;
  begin hdr := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then hdr := null; end;
  if hdr is null or coalesce(hdr->>'x-fms-actor', '') <> '' or coalesce(hdr->>'x-fms-catchup', '') <> '' or coalesce(hdr->>'user-agent', '') not ilike 'python-urllib%' then return coalesce(new, old); end if;
  org := coalesce(new.org_id, old.org_id);
  if exists (select 1 from orgs where id = org and coalesce((identity->>'syncPaused')::boolean, false)) then
    -- never lost: what the old system sent waits in sync_held (newest copy) until it is checked and merged
    if tg_table_name = 'records' and tg_op <> 'DELETE' then
      begin
        insert into sync_held (org_id, coll, id, data) values (new.org_id, new.coll, new.id, new.data)
          on conflict (org_id, coll, id) do update set data = excluded.data, held_at = now(), merged_at = null;
      exception when others then raise warning 'skip_paused_sync hold: %', sqlerrm;
      end;
    end if;
    return null;
  end if;
  return coalesce(new, old);
exception when others then
  raise warning 'skip_paused_sync: %', sqlerrm;
  return coalesce(new, old);
end $$;

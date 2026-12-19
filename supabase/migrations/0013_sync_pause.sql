-- 0013: pause the sync with a company's previous system from FMS's side (19 Dec 2026, Ventura moved to FMS only).
-- While orgs.identity.syncPaused is true, saves made by the sync program (service key, no x-fms-actor header, sent by
-- Python's urllib like tools/ventura-sync) are skipped without an error, so nothing from the old system lands in FMS.
-- Edge functions (supabase-js) and people are never affected. Turn the sync back on: remove syncPaused and put
-- identity.mirrorPaused back as identity.mirror (then rerun the installer and --start on the old server).
create or replace function public.skip_paused_sync() returns trigger language plpgsql security definer set search_path = public as $$
declare rl text; hdr jsonb; org uuid;
begin
  if auth.uid() is not null then return coalesce(new, old); end if;
  rl := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb)->>'role', '');
  if rl <> 'service_role' then return coalesce(new, old); end if;
  begin hdr := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then hdr := null; end;
  if hdr is null or coalesce(hdr->>'x-fms-actor', '') <> '' or coalesce(hdr->>'user-agent', '') not ilike 'python-urllib%' then return coalesce(new, old); end if;
  org := coalesce(new.org_id, old.org_id);
  if exists (select 1 from orgs where id = org and coalesce((identity->>'syncPaused')::boolean, false)) then return null; end if;
  return coalesce(new, old);
exception when others then
  raise warning 'skip_paused_sync: %', sqlerrm;
  return coalesce(new, old);
end $$;

drop trigger if exists records_skip_paused_sync on public.records;
create trigger records_skip_paused_sync before insert or update or delete on public.records
  for each row execute function public.skip_paused_sync();
drop trigger if exists blobs_skip_paused_sync on public.blobs;
create trigger blobs_skip_paused_sync before insert or update or delete on public.blobs
  for each row execute function public.skip_paused_sync();

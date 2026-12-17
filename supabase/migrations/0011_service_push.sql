-- 0009: phone notification when a car's km reaches a service (every subscriber, settings-driven, add-only).
-- A car record's km goes up (a hand-over, a return, a typed reading or a finished service). For each service on the car's
-- plan (data.servicePlan = [{type, km, days, lastKm, lastAt, on}]) the next service is due at
--   (km at the last service) + (every so many km),
-- where the last service is the plan's own record or the newest finished job of that service, whichever is newer (the same
-- rule as the apps). When the km passes (due - warning km) the staff who look after the cars hear "due soon"; when it passes
-- the due km they hear "due now". The warning km is the company setting serviceSoonKm (1,000 km unless set).
-- Who hears it: active members whose codes (their own, or their role's) include maintenance.create or maintenance.edit,
-- unless they switched off "Service or paper due" (prefs kind 'service').
-- Nothing here changes push_on_record or its trigger.

create or replace function public.push_on_service() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d jsonb := new.data; o jsonb := old.data; v_org orgs%rowtype;
  km_new numeric; km_old numeric; soon numeric := 1000; p jsonb; plan jsonb;
  last_km numeric; last_at timestamptz; j_km numeric; j_at timestamptz; due numeric;
  v_lines text[] := '{}'; v_over boolean := false; v_to text[]; v_items jsonb; v_secret text; v_title text; v_body text;
begin
  if new.deleted then return null; end if;
  km_new := coalesce(nullif(d->>'km', '')::numeric, 0);
  km_old := coalesce(nullif(o->>'km', '')::numeric, 0);
  if km_new <= km_old or km_old <= 0 then return null; end if;   -- only a real move up (not the first km ever typed)
  if coalesce(d->>'status', 'active') <> 'active' then return null; end if;
  select * into v_org from orgs where id = new.org_id;
  if not found or (v_org.status = 'paused' and v_org.identity->'mirror' is null) then return null; end if;

  select coalesce(nullif(b.data->'v'->>'serviceSoonKm', '')::numeric, nullif(b.data->>'serviceSoonKm', '')::numeric) into soon
    from blobs b where b.org_id = new.org_id and b.key = 'settings';
  if soon is null or soon <= 0 then soon := 1000; end if;

  plan := case when jsonb_typeof(d->'servicePlan') = 'array' then d->'servicePlan' else '[]'::jsonb end;
  -- a car from before the plan: its 'service every so many km' counts as its Oil change
  if jsonb_array_length(plan) = 0 and coalesce(nullif(d->>'serviceEveryKm', '')::numeric, 0) > 0 and nullif(d->>'lastServiceKm', '') is not null then
    plan := jsonb_build_array(jsonb_build_object('type', 'Oil change', 'km', d->'serviceEveryKm', 'lastKm', d->'lastServiceKm', 'lastAt', d->'lastServiceAt', 'on', true));
  end if;

  for p in select x from jsonb_array_elements(plan) x loop
    if p->>'type' is null or coalesce((p->>'on')::boolean, true) = false or coalesce(nullif(p->>'km', '')::numeric, 0) <= 0 then continue; end if;
    last_km := nullif(p->>'lastKm', '')::numeric;
    last_at := nullif(p->>'lastAt', '')::timestamptz;
    select nullif(j.data->>'km', '')::numeric, coalesce(nullif(j.data->>'doneAt', ''), nullif(j.data->>'at', ''))::timestamptz into j_km, j_at
      from records j
      where j.org_id = new.org_id and j.coll = 'jobs' and not j.deleted and j.data->>'car' = new.id and j.data->>'status' = 'done' and j.data->>'type' = p->>'type'
      order by coalesce(nullif(j.data->>'doneAt', ''), nullif(j.data->>'at', '')) desc nulls last limit 1;
    if found then
      if last_at is null and last_km is not null then
        if j_km is not null and j_km > last_km then last_km := j_km; end if;
      elsif last_at is null or (j_at is not null and j_at > last_at) then
        last_km := coalesce(j_km, last_km);
      end if;
    end if;
    if last_km is null then continue; end if;
    due := last_km + (p->>'km')::numeric;
    if km_old < due and km_new >= due then
      v_over := true;
      v_lines := v_lines || ((p->>'type') || ' due now (' || to_char(km_new - due, 'FM999,999,990') || ' km over)');
    elsif km_old < due - soon and km_new >= due - soon then
      v_lines := v_lines || ((p->>'type') || ' in ' || to_char(due - km_new, 'FM999,999,990') || ' km');
    end if;
  end loop;
  if coalesce(array_length(v_lines, 1), 0) = 0 then return null; end if;

  v_title := case when v_over then 'Service due now: ' else 'Service due soon: ' end || coalesce(nullif(d->>'plate', ''), 'a car');
  v_body := array_to_string(v_lines, ' · ') || ' · now ' || to_char(km_new, 'FM999,999,990') || ' km';

  select array_agg(m.staff_id) into v_to
  from members m left join role_codes r on r.role = m.role
  where m.org_id = new.org_id and m.status = 'active'
    and coalesce(m.codes, r.codes) && array['*', 'maintenance.*', 'maintenance.create', 'maintenance.edit'];
  if v_to is null then return null; end if;

  select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', s.keys)) into v_items
  from push_subs s
  join members m on m.org_id = s.org_id and m.user_id = s.user_id and m.status = 'active'
  left join blobs b on b.org_id = s.org_id and b.key = 'prefs:' || s.staff_id
  where s.org_id = new.org_id and s.staff_id = any(v_to)
    and coalesce(b.data->'v'->>'service', '') <> 'false';
  if v_items is null then return null; end if;

  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'fms_push_secret';
  if v_secret is null then return null; end if;
  perform net.http_post(
    url := coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'fms_push_url'), 'https://app.orbiquefms.com/api/notify'),
    body := jsonb_build_object('subs', v_items, 'msg', jsonb_build_object(
      'title', left(v_title, 80), 'body', left(v_body, 200), 'url', '/s/#car/' || new.id,
      'tag', 'svc-' || new.id, 'kind', 'service')),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-fms-secret', v_secret),
    timeout_milliseconds := 10000);
  return null;
exception when others then
  -- a notification problem must never stop a car from saving
  raise warning 'push_on_service: %', sqlerrm;
  return null;
end $$;

create or replace trigger records_service_push after update on public.records
  for each row when (new.coll = 'cars' and new.data->'km' is distinct from old.data->'km')
  execute function public.push_on_service();

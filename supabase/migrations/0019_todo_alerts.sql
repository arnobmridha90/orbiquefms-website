-- 0019: to-do list with alerts (22 Dec 2026, every subscriber company). Add-only: nothing that exists is dropped or changed.
-- To-dos are ordinary records (coll 'todos', see app/m/js/todos.js for the shape). There is no coll_rules line for them,
-- so every active member of the company can read and write them (the apps decide who may give to-dos to others).
--
-- 1. push_on_todo (trigger records_todo_push): a phone notification
--    - to the people a to-do is newly given to (not the person who gave it), unless they switched off "To-dos";
--    - for every new alert on an unfinished to-do, to the people the alert is for. Alerts always ring: the owner sent them.
-- 2. todo_due_sweep(), every 5 minutes (pg_cron job 'fms-todo-due'): an unfinished to-do whose due time passed in the last
--    2 days gets one automatic alert (auto 'due') for its people, and dueAlerted = true. That update rings through (1).
-- Times in the text are in the company's time zone (Settings > Location and time zone), Malaysia time when none is set.

create or replace function public.todo_push_send(p_org uuid, p_to text[], p_kind text, p_title text, p_body text, p_tag text, p_respect_prefs boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_items jsonb; v_secret text;
begin
  if p_to is null or coalesce(array_length(p_to, 1), 0) = 0 then return; end if;
  select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', s.keys)) into v_items
  from push_subs s
  join members m on m.org_id = s.org_id and m.user_id = s.user_id and m.status = 'active'
  left join blobs b on b.org_id = s.org_id and b.key = 'prefs:' || s.staff_id
  where s.org_id = p_org and s.staff_id = any(p_to)
    and (not p_respect_prefs or coalesce(b.data->'v'->>p_kind, b.data->>p_kind, '') <> 'false');
  if v_items is null then return; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'fms_push_secret';
  if v_secret is null then return; end if;
  perform net.http_post(
    url := coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'fms_push_url'), 'https://app.orbiquefms.com/api/notify'),
    body := jsonb_build_object('subs', v_items, 'msg', jsonb_build_object(
      'title', left(p_title, 80), 'body', left(coalesce(p_body, ''), 200), 'url', '/s/#todos', 'tag', p_tag, 'kind', p_kind)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-fms-secret', v_secret),
    timeout_milliseconds := 10000);
end $$;
revoke all on function public.todo_push_send(uuid, text[], text, text, text, text, boolean) from public, anon, authenticated;

create or replace function public.push_on_todo() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d jsonb := new.data; o jsonb := case when tg_op = 'UPDATE' and not old.deleted then old.data else '{}'::jsonb end;
  v_org orgs%rowtype; v_tz text; v_from text; v_new text[]; v_title text := coalesce(nullif(new.data->>'title', ''), 'A to-do');
  v_old_ids text[]; a jsonb; v_to text[]; v_by text; v_due text;
begin
  if new.deleted or coalesce((d->>'done')::boolean, false) then return null; end if;
  select * into v_org from orgs where id = new.org_id;
  if not found or v_org.status <> 'active' then return null; end if;
  select b.data->'v'->>'timeZone' into v_tz from blobs b where b.org_id = new.org_id and b.key = 'settings';
  if v_tz is not null and exists (select 1 from pg_timezone_names where name = v_tz) then perform set_config('fms.push_tz', v_tz, true);
  else perform set_config('fms.push_tz', '', true); end if;
  v_due := nullif(push_when(nullif(d->>'due', '')), '');

  -- 1. newly given to someone (a first copy of old data does not ring: only to-dos made in the last day)
  if tg_op = 'INSERT' and coalesce(nullif(d->>'created', '')::timestamptz, now()) < now() - interval '1 day' then null;
  else
    select array_agg(x) into v_new from jsonb_array_elements_text(case when jsonb_typeof(d->'staff') = 'array' then d->'staff' else '[]' end) x
      where not (case when jsonb_typeof(o->'staff') = 'array' then o->'staff' else '[]' end) ? x;
    if new.updated_by is not null then
      v_from := (select m.staff_id from members m where m.org_id = new.org_id and m.user_id = new.updated_by);
    end if;
    v_from := coalesce(v_from, d->>'by');
    if v_new is not null then v_new := array_remove(v_new, v_from); end if;
    if coalesce(array_length(v_new, 1), 0) > 0 then
      select split_part(s.data->>'name', ' ', 1) into v_by from records s where s.org_id = new.org_id and s.coll = 'staff' and s.id = v_from;
      perform todo_push_send(new.org_id, v_new, 'todo', 'New to-do for you: ' || v_title,
        concat_ws(' · ', case when v_due is not null then 'Due ' || v_due end, case when v_by is not null then 'From ' || v_by end, nullif(left(d->>'note', 100), '')),
        'td-' || new.id, true);
    end if;
  end if;

  -- 2. new alerts (ids not on the old record)
  select coalesce(array_agg(x->>'id'), '{}') into v_old_ids from jsonb_array_elements(case when jsonb_typeof(o->'alerts') = 'array' then o->'alerts' else '[]' end) x;
  for a in select x from jsonb_array_elements(case when jsonb_typeof(d->'alerts') = 'array' then d->'alerts' else '[]' end) x loop
    if a->>'id' is null or a->>'id' = any(v_old_ids) then continue; end if;
    if coalesce(nullif(a->>'at', '')::timestamptz, now()) < now() - interval '1 day' then continue; end if;
    select array_agg(x) into v_to from jsonb_array_elements_text(case when jsonb_typeof(a->'to') = 'array' then a->'to' else '[]' end) x
      where x is distinct from a->>'by';
    v_by := null;
    if a->>'by' is not null then select s.data->>'name' into v_by from records s where s.org_id = new.org_id and s.coll = 'staff' and s.id = a->>'by'; end if;
    perform todo_push_send(new.org_id, v_to, 'todo',
      case when a->>'auto' is not null then 'To-do past its due time: ' else 'Alert from ' || coalesce(split_part(v_by, ' ', 1), 'the owner') || ': ' end || v_title,
      coalesce(nullif(a->>'msg', ''), 'Please finish it and tick it off') || case when v_due is not null then ' · Due ' || v_due else '' end,
      'tdal-' || new.id, false);
  end loop;
  return null;
exception when others then
  -- a notification problem must never stop a to-do from saving
  raise warning 'push_on_todo: %', sqlerrm;
  return null;
end $$;

create or replace trigger records_todo_push after insert or update on public.records
  for each row when (new.coll = 'todos')
  execute function public.push_on_todo();

-- the automatic alert when a to-do goes past its due time (once; a new due time can alert again)
create or replace function public.todo_due_sweep() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update records r set data = jsonb_set(
      jsonb_set(r.data, '{alerts}', coalesce(case when jsonb_typeof(r.data->'alerts') = 'array' then r.data->'alerts' end, '[]'::jsonb) ||
        jsonb_build_array(jsonb_build_object('id', 'due-' || to_char(now(), 'YYMMDDHH24MI') || '-' || r.id, 'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'by', null, 'auto', 'due', 'to', r.data->'staff', 'msg', 'This to-do is past its due time', 'seen', '{}'::jsonb))),
      '{dueAlerted}', 'true'::jsonb)
  from orgs g
  where g.id = r.org_id and g.status = 'active' and r.coll = 'todos' and not r.deleted
    and not coalesce((r.data->>'done')::boolean, false)
    and not coalesce((r.data->>'dueAlerted')::boolean, false)
    and jsonb_typeof(r.data->'staff') = 'array' and jsonb_array_length(r.data->'staff') > 0
    and nullif(r.data->>'due', '') is not null
    and (r.data->>'due')::timestamptz < now() and (r.data->>'due')::timestamptz > now() - interval '2 days';
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.todo_due_sweep() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('fms-todo-due', '*/5 * * * *', 'select public.todo_due_sweep()');

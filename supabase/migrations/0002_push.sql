-- Orbique FMS: real phone notifications (web push) for every subscriber company.
-- Add-only. Each phone that turns on notifications saves its push address in push_subs. When a record changes
-- (from a phone, the web app or a sync from another system), a trigger works out who should hear about it and
-- hands the messages to the app's /api/notify (Vercel), which sends them with the VAPID key. The link between the
-- two is a shared secret kept in Supabase Vault ('fms_push_secret') and in Vercel (FMS_PUSH_SECRET).

create extension if not exists pg_net;

create table if not exists public.push_subs (
  endpoint   text primary key,
  org_id     uuid not null references public.orgs(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  staff_id   text,
  keys       jsonb not null,
  ua         text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subs_org on public.push_subs(org_id);
alter table public.push_subs enable row level security;

do $$ begin
  create policy push_subs_own_read on public.push_subs for select to authenticated using (user_id = auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy push_subs_own_insert on public.push_subs for insert to authenticated
    with check (user_id = auth.uid() and public.is_member(org_id));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy push_subs_own_update on public.push_subs for update to authenticated
    using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(org_id));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy push_subs_own_delete on public.push_subs for delete to authenticated using (user_id = auth.uid());
exception when duplicate_object then null; end $$;

-- the phone saves (or moves) its push address; staff id comes from the membership, never from the phone
create or replace function public.save_push_sub(p_org uuid, p_endpoint text, p_keys jsonb, p_ua text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_staff text;
begin
  select m.staff_id into v_staff from members m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active';
  if not found then raise exception 'not a member'; end if;
  insert into push_subs(endpoint, org_id, user_id, staff_id, keys, ua) values (p_endpoint, p_org, auth.uid(), v_staff, p_keys, left(p_ua, 200))
  on conflict (endpoint) do update set org_id = excluded.org_id, user_id = excluded.user_id, staff_id = excluded.staff_id,
    keys = excluded.keys, ua = excluded.ua, updated_at = now();
end $$;
grant execute on function public.save_push_sub(uuid, text, jsonb, text) to authenticated;

-- /api/notify reports addresses the push service says are gone (phone uninstalled the app, turned it off)
create or replace function public.push_gone(p_secret text, p_endpoints text[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if p_secret is null or p_secret <> (select decrypted_secret from vault.decrypted_secrets where name = 'fms_push_secret') then
    raise exception 'bad secret';
  end if;
  delete from push_subs where endpoint = any(p_endpoints);
  get diagnostics n = row_count; return n;
end $$;
grant execute on function public.push_gone(text, text[]) to anon, authenticated;

create or replace function public.push_when(p text) returns text language sql immutable set search_path = '' as $$
  select case when p is null or p = '' then '' else
    to_char((p::timestamptz) at time zone 'Asia/Kuala_Lumpur', 'Dy DD Mon, HH12:MI AM') end;
$$;

create or replace function public.push_rm(p numeric) returns text language sql immutable set search_path = '' as $$
  select 'RM ' || to_char(coalesce(p, 0), 'FM999,999,990.00');
$$;

-- who hears about a record change, and what they read
create or replace function public.push_on_record() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d jsonb := new.data; o jsonb := case when tg_op = 'UPDATE' then old.data else null end;
  v_kind text; v_title text; v_body text; v_link text; v_to text[]; v_from text;
  v_cust text; v_plate text; v_secret text; v_items jsonb; v_org orgs%rowtype; v_tag text;
begin
  if new.deleted then return null; end if;
  select * into v_org from orgs where id = new.org_id;
  if not found or (v_org.status = 'paused' and v_org.identity->'mirror' is null) then return null; end if;

  if new.coll = 'bookings' then
    select c.data->>'name' into v_cust from records c where c.org_id = new.org_id and c.coll = 'customers' and c.id = d->>'cust';
    select c.data->>'plate' into v_plate from records c where c.org_id = new.org_id and c.coll = 'cars' and c.id = d->>'car';
    v_link := '#booking/' || new.id; v_tag := 'bk-' || new.id;
    if tg_op = 'INSERT' or o is null then
      -- only bookings made in the last 2 days (a first copy of old data must not ring every phone)
      if coalesce((d->>'created')::timestamptz, now()) < now() - interval '2 days' then return null; end if;
      v_kind := 'new';
      v_title := 'New booking ' || coalesce(d->>'code', '') || coalesce(' · ' || nullif(d->>'source', ''), '');
      v_body := concat_ws(' · ', v_cust, v_plate, nullif(push_when(d->>'start'), ''));
    elsif coalesce(d->>'bookingStatus', '') <> coalesce(o->>'bookingStatus', '') then
      v_kind := 'change';
      v_title := coalesce(d->>'code', 'Booking') || ': ' || coalesce(d->>'bookingStatus', 'changed');
      v_body := concat_ws(' · ', v_cust, v_plate);
    elsif d->>'start' is distinct from o->>'start' or d->>'end' is distinct from o->>'end' or d->>'car' is distinct from o->>'car' then
      v_kind := 'change';
      v_title := coalesce(d->>'code', 'Booking') || ' changed';
      v_body := concat_ws(' · ', v_cust, v_plate, nullif(push_when(d->>'start'), '') || ' to ' || push_when(d->>'end'));
    else return null; end if;
  elsif new.coll = 'receipts' then
    if tg_op <> 'INSERT' or coalesce((d->>'at')::timestamptz, now()) < now() - interval '1 day' then return null; end if;
    v_kind := 'pay'; v_tag := 'rc-' || new.id;
    v_title := 'Payment received: ' || push_rm((d->>'amt')::numeric);
    v_body := concat_ws(' · ', d->>'no', d->'to'->>'name', d->'car'->>'plate');
    v_link := '#money'; v_from := d->>'by';
  elsif new.coll = 'tasks' then
    if tg_op <> 'INSERT' or coalesce((d->>'created')::timestamptz, now()) < now() - interval '1 day' then return null; end if;
    v_kind := 'job'; v_tag := 'tk-' || new.id;
    v_title := 'New task for you: ' || coalesce(d->>'name', 'Task');
    v_body := concat_ws(' · ', nullif(d->>'type', ''), nullif(push_when(d->>'at'), ''), nullif(d->>'note', ''));
    v_link := '#task/' || new.id;
    select array_agg(x) into v_to from jsonb_array_elements_text(case when jsonb_typeof(d->'staff') = 'array' then d->'staff' else '[]' end) x;
    if v_to is null then return null; end if;
  elsif new.coll = 'staffChat' then
    if tg_op <> 'INSERT' then return null; end if;
    v_kind := 'staff'; v_tag := 'chat'; v_from := d->>'from';
    select split_part(s.data->>'name', ' ', 1) into v_title from records s where s.org_id = new.org_id and s.coll = 'staff' and s.id = v_from;
    v_title := coalesce(v_title, 'Team') || ' in Team chat';
    v_body := left(coalesce(d->>'text', 'Sent a photo'), 160);
    v_link := '#chat/staff';
  else
    return null;
  end if;

  -- whoever made the change does not hear about it
  if new.updated_by is not null then
    v_from := coalesce(v_from, (select m.staff_id from members m where m.org_id = new.org_id and m.user_id = new.updated_by));
  end if;

  select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'keys', p.keys)) into v_items
  from push_subs p
  join members m on m.org_id = p.org_id and m.user_id = p.user_id and m.status = 'active'
  left join blobs b on b.org_id = p.org_id and b.key = 'prefs:' || p.staff_id
  where p.org_id = new.org_id
    and (v_from is null or p.staff_id is distinct from v_from)
    and (v_to is null or p.staff_id = any(v_to))
    and coalesce(b.data->'v'->>v_kind, '') <> 'false';
  if v_items is null then return null; end if;

  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'fms_push_secret';
  if v_secret is null then return null; end if;
  perform net.http_post(
    url := coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'fms_push_url'), 'https://app.orbiquefms.com/api/notify'),
    body := jsonb_build_object('subs', v_items, 'msg', jsonb_build_object(
      'title', left(v_title, 80), 'body', left(coalesce(v_body, ''), 200), 'url', '/s/' || coalesce(v_link, ''),
      'tag', v_tag, 'kind', v_kind)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-fms-secret', v_secret),
    timeout_milliseconds := 10000);
  return null;
exception when others then
  -- a notification problem must never stop a booking from saving
  raise warning 'push_on_record: %', sqlerrm;
  return null;
end $$;

drop trigger if exists records_push on public.records;
create trigger records_push after insert or update on public.records
  for each row when (new.coll in ('bookings', 'receipts', 'tasks', 'staffChat'))
  execute function public.push_on_record();

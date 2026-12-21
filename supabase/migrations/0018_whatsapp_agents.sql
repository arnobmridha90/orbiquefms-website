-- 0018: real WhatsApp messages to agents, for every company (21 Dec 2026).
-- Until 19 Dec Ventura's old server sent these (FMS jobs were copied there); FMS itself only showed made-up statuses.
-- Now: a company links its own WhatsApp business number (Settings > WhatsApp for agents). When a job (task) gets an agent,
-- the whatsapp function sends that agent the company's approved template; when the agent replies, it sends the job and
-- booking details, the job's photos and voice notes (the same two steps Ventura used, as WhatsApp only allows free text
-- after the person has written in the last 24 hours).
-- task.data.wa = {staffId: 'Sending' | 'Template sent' | 'Reply received' | 'Details sent' | 'Failed'}, waErr = {staffId: why},
-- waMsg = {staffId: WhatsApp message id of the template}. Only the whatsapp function changes these: what a phone or computer
-- sends for them is put back as it was (an old copy can never show a made-up 'Details sent' again).
-- Add-only: no drop or revoke statements.

-- one row per company: the WhatsApp business number and its key (never readable by the apps)
create table if not exists public.wa_links (
  org_id uuid primary key references public.orgs on delete cascade,
  phone_id text not null,               -- Meta's "Phone number ID"
  waba_id text,                         -- WhatsApp Business Account ID (optional, shown only)
  token text not null,                  -- a permanent access token (system user) with whatsapp_business_messaging
  app_secret text,                      -- the Meta app secret: incoming messages are checked with it when set
  verify_token text not null default replace(gen_random_uuid()::text, '-', ''),
  template text not null,               -- approved template name
  lang text not null default 'en',      -- its language code (en, en_US, ms ...)
  vars jsonb not null default '["agent","company","task","when"]',  -- what goes in {{1}}, {{2}} ... of the template
  display_phone text,
  verified_name text,
  enabled boolean not null default true,
  linked_by uuid,
  linked_at timestamptz not null default now(),
  last_ok timestamptz,
  last_error text
);
alter table public.wa_links enable row level security;
-- no policies on purpose: only the whatsapp function (service role) reads or writes this table.
create unique index if not exists wa_links_phone_idx on public.wa_links (phone_id);

-- is a call from the database (pg_net) really ours? only the whatsapp function (service key) may ask, never the public key
create or replace function public.wa_secret_ok(p text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null or coalesce(auth.role(), '') <> 'service_role' then return false; end if;
  return p is not null and p <> '' and p = (select decrypted_secret from vault.decrypted_secrets where name = 'fms_push_secret');
end $$;

-- change one agent's WhatsApp status on a job, without touching anything else of the job (only the whatsapp function)
create or replace function public.wa_set_status(p_org uuid, p_task text, p_staff text, p_status text, p_err text default null, p_msg text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null or coalesce(auth.role(), '') <> 'service_role' then raise exception 'not allowed'; end if;
  update records set data = data
      || jsonb_build_object('wa', coalesce(case when jsonb_typeof(data->'wa') = 'object' then data->'wa' end, '{}') || jsonb_build_object(p_staff, p_status))
      || jsonb_build_object('waErr', (coalesce(case when jsonb_typeof(data->'waErr') = 'object' then data->'waErr' end, '{}') - p_staff)
                                      || case when p_err is not null then jsonb_build_object(p_staff, left(p_err, 300)) else '{}' end)
      || case when p_msg is not null then jsonb_build_object('waMsg', coalesce(case when jsonb_typeof(data->'waMsg') = 'object' then data->'waMsg' end, '{}') || jsonb_build_object(p_staff, p_msg)) else '{}' end
   where org_id = p_org and coll = 'tasks' and id = p_task;
end $$;

-- before a job is saved by a person: the WhatsApp fields stay as the function left them, and each agent with no
-- WhatsApp status yet is marked 'Sending' (when the company has linked WhatsApp and the job is still to come)
create or replace function public.wa_task_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  wa jsonb; d jsonb := new.data; sid text; due timestamptz; changed boolean := false;
begin
  if auth.uid() is null then return new; end if;   -- the whatsapp function, the booking pages: saved as sent
  if tg_op = 'UPDATE' then
    wa := coalesce(case when jsonb_typeof(old.data->'wa') = 'object' then old.data->'wa' end, '{}');
    d := d || jsonb_build_object('waErr', coalesce(old.data->'waErr', '{}'), 'waMsg', coalesce(old.data->'waMsg', '{}'));
  else
    wa := '{}'; d := d || jsonb_build_object('waErr', '{}'::jsonb, 'waMsg', '{}'::jsonb);
  end if;
  begin due := (d->>'at')::timestamptz; exception when others then due := null; end;
  if not new.deleted and coalesce(d->>'status', 'Pending') not in ('Completed', 'Cancelled')
     and (due is null or due > now() - interval '12 hours')
     and exists (select 1 from wa_links l where l.org_id = new.org_id and l.enabled) then
    for sid in select jsonb_array_elements_text(case when jsonb_typeof(d->'staff') = 'array' then d->'staff' else '[]' end) loop
      if wa->>sid is null then wa := wa || jsonb_build_object(sid, 'Sending'); end if;
    end loop;
  end if;
  new.data := d || jsonb_build_object('wa', wa);
  return new;
exception when others then
  raise warning 'wa_task_guard: %', sqlerrm;   -- a WhatsApp problem must never stop a job from saving
  return new;
end $$;

create or replace trigger records_wa_task_guard before insert or update on public.records
  for each row when (new.coll = 'tasks') execute function public.wa_task_guard();

-- after a save: if an agent has just become 'Sending', ask the whatsapp function to send
create or replace function public.wa_task_send() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; v text; go boolean := false; v_secret text;
begin
  for k, v in select key, value #>> '{}' from jsonb_each(case when jsonb_typeof(new.data->'wa') = 'object' then new.data->'wa' else '{}' end) loop
    if v = 'Sending' and (tg_op = 'INSERT' or coalesce(old.data->'wa'->>k, '') <> 'Sending') then go := true; end if;
  end loop;
  if not go then return null; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'fms_push_secret';
  if v_secret is null then return null; end if;
  perform net.http_post(
    url := coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'fms_whatsapp_url'),
                    'https://sxrbrmdbaczhluwlbupn.supabase.co/functions/v1/whatsapp'),
    body := jsonb_build_object('op', 'dispatch', 'org', new.org_id, 'task', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-fms-secret', v_secret),
    timeout_milliseconds := 15000);
  return null;
exception when others then
  raise warning 'wa_task_send: %', sqlerrm;
  return null;
end $$;

create or replace trigger records_wa_task_send after insert or update on public.records
  for each row when (new.coll = 'tasks') execute function public.wa_task_send();

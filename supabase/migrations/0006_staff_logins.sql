-- 0006: staff sign in with a username (or email) and password.
-- staff_logins holds each staff member's username, and until their first FMS sign-in the password hash from the system the
-- company came from (Ventura: Django pbkdf2_sha256). Only the staff-auth function (service role) reads or writes it: RLS is on
-- and there is no policy, so apps cannot see it.
create table if not exists public.staff_logins (
  org_id uuid not null references public.orgs(id) on delete cascade,
  staff_id text not null,
  username text not null,
  email text,
  user_id uuid,
  legacy_hash text,
  fails integer not null default 0,
  locked_until timestamptz,
  last_login timestamptz,
  moved_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (org_id, staff_id)
);
create unique index if not exists staff_logins_username on public.staff_logins (username);
create index if not exists staff_logins_email on public.staff_logins (email);
alter table public.staff_logins enable row level security;

-- the auth user id for an email; answers only the service role (the staff-auth function)
create or replace function public.auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u
  where lower(u.email) = lower(p_email)
    and coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
  limit 1
$$;

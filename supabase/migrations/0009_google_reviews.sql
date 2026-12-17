-- 0009: Google reviews in FMS (17 Dec 2026). For every company (all subscribers).
-- A company links its Google Business Profile once (Reviews page > Link Google). The google-reviews function keeps the
-- Google sign-in here and copies the reviews into records (coll 'googleReviews'), so the apps load them like any other list.
-- Replies go to Google through the same function, which needs the 'reviews.reply' access code.
-- Add-only: no drop or revoke statements.

-- one row per company: the Google sign-in (never readable by the apps) and the chosen business location
create table if not exists public.google_links (
  org_id uuid primary key references public.orgs on delete cascade,
  refresh_token text not null,
  google_email text,
  account text,               -- accounts/123
  location text,              -- locations/456
  location_title text,
  review_url text,            -- where customers write a review (shown in the app)
  linked_by uuid,
  linked_at timestamptz not null default now(),
  last_sync timestamptz,
  last_error text
);
alter table public.google_links enable row level security;
-- no policies on purpose: only the google-reviews function (service role) reads or writes this table.

-- staff read the copied Google reviews with the Reviews access; only the function writes them
insert into public.coll_rules (coll, read_code, write_code) values
  ('googleReviews', 'reviews.view', 'reviews.google_only')
on conflict (coll) do update set read_code = excluded.read_code, write_code = excluded.write_code;

-- managers see and answer reviews too (owners already have every code)
update public.role_codes set codes = array_append(codes, 'reviews.*')
 where role = 'manager' and not ('reviews.*' = any(codes));

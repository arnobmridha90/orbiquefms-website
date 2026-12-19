-- Staff usernames are unique within a company, not across every subscriber (19 Dec 2026 test: Bara could not have a
-- "ravi" because Kilat had one). Signing in with a username two companies use is told apart by the password
-- (staff-auth function), or by the company address the app was opened from.
create unique index if not exists staff_logins_org_username on public.staff_logins (org_id, username);
drop index if exists public.staff_logins_username;
create index if not exists staff_logins_username_any on public.staff_logins (username);

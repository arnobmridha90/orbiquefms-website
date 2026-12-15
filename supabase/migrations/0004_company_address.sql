-- Every company opens at its own address: <slug>.orbiquefms.com (web app) and <slug>.orbiquefms.com/s/ (phone app).
-- Add-only: one read-only function and one check. Nothing is dropped or revoked.

-- What the sign-in page may show before anyone signs in: the company's name and brand colours, nothing else.
-- A paused company still shows its name (its staff can sign in and see why); an unknown address returns null.
create or replace function public.company_face(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', o.slug,
    'name', coalesce(nullif(o.identity->>'name', ''), o.name),
    'short', coalesce(nullif(o.identity->>'short', ''), o.identity->>'name', o.name),
    'primary', o.identity->>'primary',
    'dark', o.identity->>'dark',
    'accent', o.identity->>'accent')
  from public.orgs o
  where o.slug = lower(p_slug)
$$;
grant execute on function public.company_face(text) to anon, authenticated;

-- Addresses that belong to Orbique itself can never be a company's slug.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orgs_slug_not_reserved') then
    alter table public.orgs add constraint orgs_slug_not_reserved check (slug not in
      ('app', 'www', 'api', 'admin', 'platform', 'staff-preview', 'mail', 'send', 'rsend', 'help', 'status', 'docs', 'blog', 'demo'));
  end if;
end $$;

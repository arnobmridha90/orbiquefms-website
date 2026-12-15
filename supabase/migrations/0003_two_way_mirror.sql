-- Two-way sync with a company's own system (Ventura): while identity.mirror is set, only the collections listed in
-- identity.mirror.writable can be changed in FMS (the sync writes those into the other system); the rest stays
-- view-only because the next copy from the other system would overwrite it.
create or replace function public.can_write_coll(p_org uuid, p_coll text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_write(p_org)
    and coalesce((select o.identity->'mirror' is null or coalesce(o.identity->'mirror'->'writable', '[]'::jsonb) ? p_coll
                   from orgs o where o.id = p_org), false)
    and (
    select case when w = '-any' then true
                when w is null then public.member_role(p_org) <> 'readonly'
                else public.has_code(p_org, w) end
    from (select (select write_code from coll_rules where coll = p_coll) as w) x);
$$;

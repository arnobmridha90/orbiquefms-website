-- 0005: fast reads (15 Dec 2026).
-- The old read rules called can_read_coll() / is_member() once for EVERY row. Each call is a few nested
-- lookups (~0.8 ms), so loading Ventura's ~4,800 records in pages of 1,000 took 10+ seconds on the database
-- alone, and checking ~6,000 stored files took ~1.5 s. The new rules ask "which companies and which coded
-- collections can I read?" ONCE per query (the (select ...) wrappers make Postgres run them a single time)
-- and then compare each row against that answer. Who can read what does not change.

create or replace function public.my_member_orgs() returns uuid[]
  language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(m.org_id), '{}'::uuid[]) from members m where m.user_id = auth.uid() and m.status = 'active';
$$;

-- collections that need a read code (others are readable by every member)
create or replace function public.coded_read_colls() returns text[]
  language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(c.coll), '{}'::text[]) from coll_rules c where c.read_code is not null;
$$;

-- '<org id>:<coll>' for every coded collection this person may read
create or replace function public.my_coded_reads() returns text[]
  language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(m.org_id::text || ':' || c.coll), '{}'::text[])
  from members m cross join coll_rules c
  where m.user_id = auth.uid() and m.status = 'active' and c.read_code is not null and public.has_code(m.org_id, c.read_code);
$$;

grant execute on function public.my_member_orgs(), public.coded_read_colls(), public.my_coded_reads() to authenticated;

alter policy records_read on public.records using (
  org_id = any ((select public.my_member_orgs())::uuid[])
  and (coll <> all ((select public.coded_read_colls())::text[])
       or (org_id::text || ':' || coll) = any ((select public.my_coded_reads())::text[]))
);

alter policy company_files_read on storage.objects using (
  bucket_id = 'company-files' and public.path_org(name) = any ((select public.my_member_orgs())::uuid[])
);

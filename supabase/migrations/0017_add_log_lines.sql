-- 0017: activity log lines and staff chat messages are only ever added. The apps add them with this function:
-- "add unless it is there", so a role that may write the log but not read it (only managers read it) is no longer
-- refused (all subscribers; test report 19 Dec 2026). An upsert, even ON CONFLICT DO NOTHING, needs the right to read
-- the row; a plain insert does not, so each line is a plain insert and one that is there already is skipped. Runs as the person (security invoker): the same row level security for
-- adding as any save.
create or replace function public.fms_add_records(p_org uuid, p_coll text, p_rows jsonb)
returns integer language plpgsql security invoker set search_path = public as $$
declare n integer := 0; r jsonb;
begin
  for r in select value from jsonb_array_elements(p_rows) loop
    if coalesce(r->>'id', '') = '' or r->'data' is null then continue; end if;
    begin
      insert into records (org_id, coll, id, data, deleted)
        values (p_org, p_coll, r->>'id', r->'data', coalesce((r->>'deleted')::boolean, false));
      n := n + 1;
    exception when unique_violation then null;   -- added before (a retry): keep the one that is there
    end;
  end loop;
  return n;
end $$;

grant execute on function public.fms_add_records(uuid, text, jsonb) to authenticated;

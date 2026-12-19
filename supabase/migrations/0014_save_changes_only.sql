-- 0014: the apps save only what they changed (app/m/js/recpatch.js), applied here to the record as it is now, so an old
-- copy on a phone or computer can never put back old values (all subscribers; VEN-00745, 19 Dec 2026).
-- fms_patch_records(org, coll, rows): rows = [{id, deleted?, data?, patch?}]
--   patch = {set: {k: v}, unset: [k], items: {k: {up: [obj with id], del: [id]}}, append: {k: [v]}}
--   a row with a patch changes the record that is there now; without one (or when there is none yet) data is saved whole.
-- Runs as the person (security invoker): the same row level security as any save. Returns [{id, data}] as saved, so the
-- app can show what the record really holds now.

create or replace function public.fms_patch_records(p_org uuid, p_coll text, p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  r jsonb; p jsonb; cur jsonb; nd jsonb; k text; v jsonb; arr jsonb; dels text[]; del boolean; out jsonb := '[]';
begin
  for r in select value from jsonb_array_elements(p_rows) loop
    del := coalesce((r->>'deleted')::boolean, false);
    p := r->'patch';
    cur := null;
    if p is not null then
      select data into cur from records where org_id = p_org and coll = p_coll and id = r->>'id' for update;
    end if;
    if cur is null then
      if r->'data' is null then continue; end if;
      insert into records (org_id, coll, id, data, deleted) values (p_org, p_coll, r->>'id', r->'data', del)
        on conflict (org_id, coll, id) do update set data = excluded.data, deleted = excluded.deleted
        returning data into nd;
    else
      nd := cur || coalesce(p->'set', '{}');
      for k in select jsonb_array_elements_text(coalesce(p->'unset', '[]')) loop nd := nd - k; end loop;
      for k, v in select * from jsonb_each(coalesce(p->'items', '{}')) loop
        arr := case when jsonb_typeof(cur->k) = 'array' then cur->k else '[]' end;
        dels := array(select jsonb_array_elements_text(coalesce(v->'del', '[]')));
        -- items there now: changed ones replaced in place, removed ones left out; new ones added at the end
        select coalesce(jsonb_agg(coalesce(u.x, e) order by o), '[]') into arr
          from jsonb_array_elements(arr) with ordinality t(e, o)
          left join lateral (select x from jsonb_array_elements(coalesce(v->'up', '[]')) x where x->>'id' = e->>'id' limit 1) u on true
          where coalesce(e->>'id', '') <> all (dels);
        arr := arr || coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(v->'up', '[]')) x
                                where not exists (select 1 from jsonb_array_elements(arr) e where e->>'id' = x->>'id')), '[]');
        nd := nd || jsonb_build_object(k, arr);
      end loop;
      for k, v in select * from jsonb_each(coalesce(p->'append', '{}')) loop
        arr := case when jsonb_typeof(cur->k) = 'array' then cur->k else '[]' end;
        arr := arr || coalesce((select jsonb_agg(x) from jsonb_array_elements(v) x where not (arr @> jsonb_build_array(x))), '[]');
        nd := nd || jsonb_build_object(k, arr);
      end loop;
      update records set data = nd, deleted = del where org_id = p_org and coll = p_coll and id = r->>'id' returning data into nd;
      if not found then raise exception 'new row violates row-level security policy for table "records"' using errcode = '42501'; end if;
    end if;
    out := out || jsonb_build_array(jsonb_build_object('id', r->>'id', 'data', nd));
  end loop;
  return out;
end $$;

grant execute on function public.fms_patch_records(uuid, text, jsonb) to authenticated;

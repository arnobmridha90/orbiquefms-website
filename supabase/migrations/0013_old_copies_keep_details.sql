-- 0013: a phone or computer that missed live updates never puts back an old copy of a booking (all subscribers).
-- Found 19 Dec 2026 with the booking history: a phone open for hours recorded a payment on VEN-00745 and saved its whole
-- old copy, from before the customer signed. That set the booking back to Pending, cleared the signature, the agents,
-- the source and the customer's ID photos, and dropped the booking log. (The apps now save only what changed; this is
-- the database's own safety net for copies of the apps that are still open with the old code.)
-- On every save of a booking:
--   - the booking log never loses lines: lines the save leaves out are kept, new lines are added after them;
--   - a save that would un-sign a signed booking without saying so (no new "sign again" / "signature cleared" log line)
--     is an old copy: the signing (signed, time, signature, IP) stays, an earlier status does not replace the current
--     one, values it sends empty keep what the booking has, and the source and the customer's own form photos stay.

create or replace function public.keep_details_from_old_copies() returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb := old.data; n jsonb := new.data; ol jsonb; nl jsonb; added jsonb := '[]'; k text; sk text; ov jsonb; nv jsonb;
begin
  -- the log keeps every line
  ol := case when jsonb_typeof(o->'log') = 'array' then o->'log' else '[]' end;
  nl := case when jsonb_typeof(n->'log') = 'array' then n->'log' else '[]' end;
  select coalesce(jsonb_agg(e order by i), '[]') into added from jsonb_array_elements(nl) with ordinality t(e, i) where not (ol @> jsonb_build_array(e));
  if jsonb_array_length(ol) > 0 then n := n || jsonb_build_object('log', ol || added); end if;

  -- an old copy that would un-sign the booking
  if o->'submitted' = 'true'::jsonb and coalesce(n->'submitted', 'null'::jsonb) <> 'true'::jsonb
     and not exists (select 1 from jsonb_array_elements(added) a where (a->>'text') ~* '(sign(ed)? again|signature cleared|must be signed again)') then
    for k in select jsonb_object_keys(o) loop
      ov := o->k; nv := n->k;
      continue when public.bh_val(ov) is null or k = 'log';
      if k in ('submitted', 'submittedAt', 'signature', 'signatureTyped', 'signIp', 'source') then
        n := n || jsonb_build_object(k, ov);
      elsif k = 'bookingStatus' then
        if (nv #>> '{}') in ('Pending', 'Confirmed', 'Agreement Sent') then n := n || jsonb_build_object(k, ov); end if;
      elsif public.bh_val(nv) is null then
        n := n || jsonb_build_object(k, ov);
      elsif k = 'docs' and jsonb_typeof(ov) = 'object' and jsonb_typeof(nv) = 'object' then
        for sk in select jsonb_object_keys(ov) loop            -- the customer's photos from the booking form stay
          if (ov->>sk) like 'file:app/forms/%' then nv := nv || jsonb_build_object(sk, ov->sk); end if;
        end loop;
        n := n || jsonb_build_object(k, nv);
      end if;
    end loop;
  end if;
  new.data := n;
  return new;
exception when others then
  raise warning 'keep_details_from_old_copies: %', sqlerrm;
  return new;
end $$;

create trigger records_b_keep_old_copy_details before update on public.records
  for each row when (new.coll = 'bookings') execute function public.keep_details_from_old_copies();

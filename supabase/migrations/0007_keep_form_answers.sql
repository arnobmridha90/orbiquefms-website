-- 0007: what customers and agents send through the FMS booking pages (/book/...) is kept when the copy from the
-- company's previous system arrives without it. Only changes made without a signed-in person (the sync, the book function)
-- are touched, and only empty values are filled back in: a person in the app can still change or clear anything.
create or replace function keep_form_answers() returns trigger language plpgsql as $$
declare o jsonb := old.data; n jsonb := new.data; k text;
begin
  if auth.uid() is not null or tg_op <> 'UPDATE' then return new; end if;
  if new.coll = 'bookings' then
    if coalesce((o->>'submitted')::boolean, false) and not coalesce((n->>'submitted')::boolean, false) then
      n := n || jsonb_build_object('submitted', true, 'submittedAt', o->'submittedAt', 'signature', o->'signature',
                                   'signatureTyped', o->'signatureTyped', 'signIp', o->'signIp');
      if coalesce(n->>'bookingStatus', '') in ('Pending', 'Confirmed', 'Agreement Sent') then
        n := n || jsonb_build_object('bookingStatus', o->'bookingStatus');
      end if;
    end if;
    foreach k in array array['agent', 'customer'] loop
      if jsonb_typeof(o->'inspection'->k) = 'object' and jsonb_typeof(n->'inspection'->k) is distinct from 'object' then
        n := jsonb_set(n, '{inspection}', coalesce(case when jsonb_typeof(n->'inspection') = 'object' then n->'inspection' end, '{}'::jsonb) || jsonb_build_object(k, o->'inspection'->k));
      end if;
    end loop;
    foreach k in array array['icFront', 'icBack', 'licence'] loop
      if coalesce(o->'docs'->>k, '') <> '' and coalesce(n->'docs'->>k, '') = '' then
        n := jsonb_set(n, '{docs}', coalesce(case when jsonb_typeof(n->'docs') = 'object' then n->'docs' end, '{}'::jsonb) || jsonb_build_object(k, o->'docs'->k));
      end if;
    end loop;
  elsif new.coll = 'customers' then
    foreach k in array array['email', 'address', 'passport', 'licenceNo', 'licenceExp', 'nationality'] loop
      if coalesce(o->>k, '') <> '' and coalesce(n->>k, '') = '' then n := n || jsonb_build_object(k, o->k); end if;
    end loop;
    if coalesce(o->'emergency'->>'phone', '') <> '' and coalesce(n->'emergency'->>'phone', '') = '' then
      n := n || jsonb_build_object('emergency', o->'emergency');
    end if;
    foreach k in array array['icFront', 'icBack', 'licence'] loop
      if coalesce(o->'docs'->>k, '') <> '' and coalesce(n->'docs'->>k, '') = '' then
        n := jsonb_set(n, '{docs}', coalesce(case when jsonb_typeof(n->'docs') = 'object' then n->'docs' end, '{}'::jsonb) || jsonb_build_object(k, o->'docs'->k));
      end if;
    end loop;
  else
    return new;
  end if;
  new.data := n;
  return new;
end $$;

create trigger records_keep_form_answers before update on public.records
  for each row when (new.coll in ('bookings', 'customers')) execute function keep_form_answers();

-- 0012: bookings sent to the customer as a blank form (staff chose only the car and the dates).
-- The booking's customer record starts as 'Waiting for customer (<booking code>)' until the customer fills in the form
-- (the book function). Two things the sync with a company's previous system must not undo afterwards:
--   1. customers: the waiting name (and the empty phone / IC) coming back over the details the customer typed;
--   2. bookings: when the customer turned out to be someone already on file, the book function moved the booking to
--      them (data.custFixed); the sync must not move it back to the waiting record.
-- Only changes made without a signed-in person are touched: staff in the apps can still change anything.
create or replace function keep_form_customer() returns trigger language plpgsql as $$
declare o jsonb := old.data; n jsonb := new.data; k text;
begin
  if auth.uid() is not null or tg_op <> 'UPDATE' then return new; end if;
  if new.coll = 'customers' then
    if coalesce(n->>'name', '') like 'Waiting for customer (%' and coalesce(o->>'name', '') <> '' and coalesce(o->>'name', '') not like 'Waiting for customer (%' then
      n := n || jsonb_build_object('name', o->'name');
      foreach k in array array['phone', 'ic', 'passport'] loop
        if coalesce(o->>k, '') <> '' and coalesce(n->>k, '') = '' then n := n || jsonb_build_object(k, o->k); end if;
      end loop;
      n := n - 'formPending';
    end if;
  elsif new.coll = 'bookings' then
    if coalesce(o->>'custFixed', '') <> '' and (n->>'cust' is distinct from o->>'cust' or coalesce(n->>'custFixed', '') = '') then
      n := n || jsonb_build_object('cust', o->'cust', 'custFixed', o->'custFixed');
    end if;
  else
    return new;
  end if;
  new.data := n;
  return new;
end $$;

drop trigger if exists records_keep_form_customer on public.records;
create trigger records_keep_form_customer before update on public.records
  for each row when (new.coll in ('bookings', 'customers')) execute function keep_form_customer();

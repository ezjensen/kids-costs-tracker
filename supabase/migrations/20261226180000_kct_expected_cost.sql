-- Optional "expected vs actual" amounts, switched on per tracker in Settings.
-- kct_expenses.cost stays the actual amount; it is null while only the expected amount is known.
-- Balances ignore those rows: cost * share_pct is null, which sum() skips, and nothing is recorded as paid.
alter table public.kct_households add column track_expected boolean not null default false;

alter table public.kct_expenses add column expected_cost numeric(12,2) check (expected_cost >= 0);
alter table public.kct_expenses alter column cost drop not null;
alter table public.kct_expenses add constraint kct_expenses_has_amount
  check (cost is not null or expected_cost is not null);

-- Same as before plus expected_cost. When the key is missing, an edit keeps the stored value.
create or replace function public.kct_save_expense(p_expense jsonb, p_splits jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare eid uuid := nullif(p_expense->>'id','')::uuid; hh uuid := (p_expense->>'household_id')::uuid;
begin
  if eid is null then
    insert into public.kct_expenses(household_id, child_id, category_id, expense_date, item, cost, expected_cost, notes)
    values (hh, nullif(p_expense->>'child_id','')::uuid, nullif(p_expense->>'category_id','')::uuid,
            nullif(p_expense->>'expense_date','')::date, p_expense->>'item', (p_expense->>'cost')::numeric,
            (p_expense->>'expected_cost')::numeric, nullif(p_expense->>'notes',''))
    returning id into eid;
  else
    update public.kct_expenses set child_id = nullif(p_expense->>'child_id','')::uuid,
      category_id = nullif(p_expense->>'category_id','')::uuid,
      expense_date = nullif(p_expense->>'expense_date','')::date, item = p_expense->>'item',
      cost = (p_expense->>'cost')::numeric,
      expected_cost = case when p_expense ? 'expected_cost' then (p_expense->>'expected_cost')::numeric else expected_cost end,
      notes = nullif(p_expense->>'notes','')
    where id = eid and household_id = hh;
    if not found then raise exception 'expense not found'; end if;
    delete from public.kct_expense_splits where expense_id = eid;
  end if;
  insert into public.kct_expense_splits(expense_id, parent_id, household_id, share_pct, paid)
  select eid, (s->>'parent_id')::uuid, hh, coalesce((s->>'share_pct')::numeric, 0), coalesce((s->>'paid')::numeric, 0)
  from jsonb_array_elements(p_splits) s;
  return eid;
end $$;

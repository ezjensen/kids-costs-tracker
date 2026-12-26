-- Recurring expenses, switched on per tracker in Settings.
-- kct_recurring holds the schedule; each due date becomes a normal kct_expenses row, so balances need no changes.
-- There is no cron job: the app calls kct_generate_recurring() when it loads, which catches up on every due date.
alter table public.kct_households add column track_recurring boolean not null default false;

create table public.kct_recurring (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.kct_households(id) on delete cascade,
  child_id uuid references public.kct_children(id) on delete set null,
  category_id uuid references public.kct_categories(id) on delete set null,
  item text not null,
  cost numeric(12,2) check (cost >= 0),
  expected_cost numeric(12,2) check (expected_cost >= 0),
  notes text,
  frequency text not null check (frequency in ('weekly','biweekly','monthly','quarterly','yearly')),
  start_date date not null,
  end_date date,
  -- The next due date is always start_date plus next_n periods, so a schedule on the 31st
  -- falls on Feb 28 and then returns to Mar 31.
  next_n int not null default 0,
  next_date date not null,
  paused boolean not null default false,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (cost is not null or expected_cost is not null),
  check (end_date is null or end_date >= start_date)
);
create index kct_recurring_household_idx on public.kct_recurring(household_id, next_date);
create index kct_recurring_child_idx on public.kct_recurring(child_id);
create index kct_recurring_category_idx on public.kct_recurring(category_id);

create table public.kct_recurring_splits (
  recurring_id uuid not null references public.kct_recurring(id) on delete cascade,
  parent_id uuid not null references public.kct_parents(id) on delete cascade,
  household_id uuid not null references public.kct_households(id) on delete cascade,
  share_pct numeric(5,2) not null default 50 check (share_pct between 0 and 100),
  paid numeric(12,2) not null default 0 check (paid >= 0),
  primary key (recurring_id, parent_id)
);
create index kct_recurring_splits_parent_idx on public.kct_recurring_splits(parent_id);
create index kct_recurring_splits_household_idx on public.kct_recurring_splits(household_id);

-- Deleting a schedule keeps the expenses it already added.
alter table public.kct_expenses add column recurring_id uuid references public.kct_recurring(id) on delete set null;
alter table public.kct_expenses add column recurring_date date;
create unique index kct_expenses_recurring_idx on public.kct_expenses(recurring_id, recurring_date);

alter table public.kct_recurring enable row level security;
alter table public.kct_recurring_splits enable row level security;
create policy kct_recurring_all on public.kct_recurring for all to authenticated
  using ((select public.kct_is_member(household_id))) with check ((select public.kct_is_member(household_id)));
create policy kct_recurring_splits_all on public.kct_recurring_splits for all to authenticated
  using ((select public.kct_is_member(household_id))) with check ((select public.kct_is_member(household_id)));

create function public.kct_recurring_date(p_start date, p_frequency text, p_n int) returns date
language sql immutable set search_path = '' as $$
  select case p_frequency
    when 'weekly' then p_start + 7 * p_n
    when 'biweekly' then p_start + 14 * p_n
    when 'monthly' then (p_start + make_interval(months => p_n))::date
    when 'quarterly' then (p_start + make_interval(months => 3 * p_n))::date
    when 'yearly' then (p_start + make_interval(years => p_n))::date
  end;
$$;

-- Add an expense for every due date up to p_today (the user's local date). Safe to call repeatedly.
create function public.kct_generate_recurring(hh uuid, p_today date) returns int
language plpgsql security invoker set search_path = '' as $$
declare r public.kct_recurring; eid uuid; added int := 0;
begin
  if not exists (select 1 from public.kct_households where id = hh and track_recurring) then return 0; end if;
  -- The row lock stops two open apps from adding the same date twice.
  for r in select * from public.kct_recurring
            where household_id = hh and not paused and next_date <= p_today
              and (end_date is null or next_date <= end_date)
            for update loop
    while r.next_date <= p_today and (r.end_date is null or r.next_date <= r.end_date) loop
      insert into public.kct_expenses(household_id, child_id, category_id, expense_date, item, cost, expected_cost, notes,
                                      created_by, recurring_id, recurring_date)
      values (hh, r.child_id, r.category_id, r.next_date, r.item, r.cost, r.expected_cost, r.notes,
              r.created_by, r.id, r.next_date)
      on conflict (recurring_id, recurring_date) do nothing
      returning id into eid;
      if eid is not null then
        insert into public.kct_expense_splits(expense_id, parent_id, household_id, share_pct, paid)
        select eid, s.parent_id, hh, s.share_pct, s.paid from public.kct_recurring_splits s where s.recurring_id = r.id;
        added := added + 1;
      end if;
      r.next_n := r.next_n + 1;
      r.next_date := public.kct_recurring_date(r.start_date, r.frequency, r.next_n);
    end loop;
    update public.kct_recurring set next_n = r.next_n, next_date = r.next_date where id = r.id;
  end loop;
  return added;
end $$;

-- Create or edit a schedule, then add whatever is already due.
-- On create, p_expense_id turns that existing expense into the first one of the schedule.
-- On edit, start_date is the next due date; past expenses are left alone.
create function public.kct_save_recurring(p_recurring jsonb, p_splits jsonb, p_today date, p_expense_id uuid default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  rid uuid := nullif(p_recurring->>'id','')::uuid;
  hh uuid := (p_recurring->>'household_id')::uuid;
  d date := (p_recurring->>'start_date')::date;
  freq text := p_recurring->>'frequency';
  n int := case when p_expense_id is null then 0 else 1 end;
begin
  if rid is null then
    insert into public.kct_recurring(household_id, child_id, category_id, item, cost, expected_cost, notes,
                                     frequency, start_date, end_date, next_n, next_date)
    values (hh, nullif(p_recurring->>'child_id','')::uuid, nullif(p_recurring->>'category_id','')::uuid,
            p_recurring->>'item', (p_recurring->>'cost')::numeric, (p_recurring->>'expected_cost')::numeric,
            nullif(p_recurring->>'notes',''), freq, d, nullif(p_recurring->>'end_date','')::date,
            n, public.kct_recurring_date(d, freq, n))
    returning id into rid;
    if p_expense_id is not null then
      perform public.kct_save_expense(p_recurring || jsonb_build_object('id', p_expense_id, 'expense_date', d), p_splits);
      update public.kct_expenses set recurring_id = rid, recurring_date = d where id = p_expense_id and household_id = hh;
    end if;
  else
    -- Restart the date count only when the dates changed, so a schedule on the 31st stays on the 31st.
    update public.kct_recurring set child_id = nullif(p_recurring->>'child_id','')::uuid,
      category_id = nullif(p_recurring->>'category_id','')::uuid, item = p_recurring->>'item',
      cost = (p_recurring->>'cost')::numeric,
      expected_cost = case when p_recurring ? 'expected_cost' then (p_recurring->>'expected_cost')::numeric else expected_cost end,
      notes = nullif(p_recurring->>'notes',''), end_date = nullif(p_recurring->>'end_date','')::date,
      frequency = freq, next_date = d,
      start_date = case when frequency = freq and next_date = d then start_date else d end,
      next_n = case when frequency = freq and next_date = d then next_n else 0 end
    where id = rid and household_id = hh;
    if not found then raise exception 'recurring expense not found'; end if;
    delete from public.kct_recurring_splits where recurring_id = rid;
  end if;
  insert into public.kct_recurring_splits(recurring_id, parent_id, household_id, share_pct, paid)
  select rid, (s->>'parent_id')::uuid, hh, coalesce((s->>'share_pct')::numeric, 0), coalesce((s->>'paid')::numeric, 0)
  from jsonb_array_elements(p_splits) s;
  perform public.kct_generate_recurring(hh, p_today);
  return rid;
end $$;

-- Move a schedule past the dates it missed while it was off.
create function public.kct_skip_missed_recurring(rid uuid, p_today date) returns void
language plpgsql security invoker set search_path = '' as $$
declare r public.kct_recurring;
begin
  select * into r from public.kct_recurring where id = rid for update;
  while r.next_date < p_today loop
    r.next_n := r.next_n + 1;
    r.next_date := public.kct_recurring_date(r.start_date, r.frequency, r.next_n);
  end loop;
  update public.kct_recurring set next_n = r.next_n, next_date = r.next_date where id = r.id;
end $$;

create function public.kct_pause_recurring(rid uuid, p_paused boolean, p_today date) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not p_paused then
    perform public.kct_skip_missed_recurring(id, p_today) from public.kct_recurring where id = rid and paused;
  end if;
  update public.kct_recurring set paused = p_paused where id = rid;
  if not found then raise exception 'recurring expense not found'; end if;
end $$;

-- Owners only, through the kct_households update policy. Dates missed while the feature was off are skipped.
create function public.kct_set_track_recurring(hh uuid, p_on boolean, p_today date) returns void
language plpgsql security invoker set search_path = '' as $$
declare was_on boolean;
begin
  select track_recurring into was_on from public.kct_households where id = hh;
  update public.kct_households set track_recurring = p_on where id = hh;
  if not found then raise exception 'only owners can change this'; end if;
  if p_on and not was_on then
    perform public.kct_skip_missed_recurring(id, p_today) from public.kct_recurring where household_id = hh and not paused;
  end if;
end $$;

revoke all on function public.kct_recurring_date(date, text, int), public.kct_generate_recurring(uuid, date),
  public.kct_save_recurring(jsonb, jsonb, date, uuid), public.kct_skip_missed_recurring(uuid, date),
  public.kct_pause_recurring(uuid, boolean, date), public.kct_set_track_recurring(uuid, boolean, date) from public, anon;
grant execute on function public.kct_recurring_date(date, text, int), public.kct_generate_recurring(uuid, date),
  public.kct_save_recurring(jsonb, jsonb, date, uuid), public.kct_skip_missed_recurring(uuid, date),
  public.kct_pause_recurring(uuid, boolean, date), public.kct_set_track_recurring(uuid, boolean, date) to authenticated;
revoke all on public.kct_recurring, public.kct_recurring_splits from anon;

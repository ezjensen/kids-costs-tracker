-- Kids Costs Tracker schema. Every object is prefixed kct_ (shared Supabase project).

create table public.kct_households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.kct_members (
  household_id uuid not null references public.kct_households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index kct_members_user_idx on public.kct_members(user_id);

create table public.kct_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.kct_households(id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('owner','member')),
  invited_by uuid references auth.users(id) on delete set null default auth.uid(),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (household_id, email)
);
create index kct_invites_email_idx on public.kct_invites(lower(email));

create table public.kct_parents (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.kct_households(id) on delete cascade,
  name text not null,
  user_id uuid references auth.users(id) on delete set null,
  default_share_pct numeric(5,2) not null default 50 check (default_share_pct between 0 and 100),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index kct_parents_household_idx on public.kct_parents(household_id);

create table public.kct_children (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.kct_households(id) on delete cascade,
  name text not null,
  birthdate date,
  color text,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index kct_children_household_idx on public.kct_children(household_id);

create table public.kct_categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.kct_households(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (household_id, name)
);

-- child_id null = shared by all children ("Both" in the original spreadsheet)
create table public.kct_expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.kct_households(id) on delete cascade,
  child_id uuid references public.kct_children(id) on delete set null,
  category_id uuid references public.kct_categories(id) on delete set null,
  expense_date date,
  item text not null,
  cost numeric(12,2) not null check (cost >= 0),
  notes text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index kct_expenses_household_idx on public.kct_expenses(household_id, expense_date desc);
create index kct_expenses_child_idx on public.kct_expenses(child_id);
create index kct_expenses_category_idx on public.kct_expenses(category_id);

-- One row per parent per expense: their share of the cost and what they actually paid.
create table public.kct_expense_splits (
  expense_id uuid not null references public.kct_expenses(id) on delete cascade,
  parent_id uuid not null references public.kct_parents(id) on delete cascade,
  household_id uuid not null references public.kct_households(id) on delete cascade,
  share_pct numeric(5,2) not null default 50 check (share_pct between 0 and 100),
  paid numeric(12,2) not null default 0 check (paid >= 0),
  primary key (expense_id, parent_id)
);
create index kct_expense_splits_parent_idx on public.kct_expense_splits(parent_id);
create index kct_expense_splits_household_idx on public.kct_expense_splits(household_id);

-- Reimbursements between parents (e.g. Lauren pays Eric back $40).
create table public.kct_settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.kct_households(id) on delete cascade,
  from_parent_id uuid not null references public.kct_parents(id) on delete cascade,
  to_parent_id uuid not null references public.kct_parents(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  note text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (from_parent_id <> to_parent_id)
);
create index kct_settlements_household_idx on public.kct_settlements(household_id);
create index kct_settlements_from_idx on public.kct_settlements(from_parent_id);
create index kct_settlements_to_idx on public.kct_settlements(to_parent_id);

-- updated_at trigger
create function public.kct_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger kct_expenses_touch before update on public.kct_expenses
  for each row execute function public.kct_touch_updated_at();

-- Membership helpers (security definer so RLS policies don't recurse)
create function public.kct_is_member(hh uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kct_members m where m.household_id = hh and m.user_id = auth.uid());
$$;
create function public.kct_is_owner(hh uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kct_members m where m.household_id = hh and m.user_id = auth.uid() and m.role = 'owner');
$$;

-- RLS
alter table public.kct_households enable row level security;
alter table public.kct_members enable row level security;
alter table public.kct_invites enable row level security;
alter table public.kct_parents enable row level security;
alter table public.kct_children enable row level security;
alter table public.kct_categories enable row level security;
alter table public.kct_expenses enable row level security;
alter table public.kct_expense_splits enable row level security;
alter table public.kct_settlements enable row level security;

create policy kct_households_select on public.kct_households for select to authenticated
  using ((select public.kct_is_member(id)));
create policy kct_households_update on public.kct_households for update to authenticated
  using ((select public.kct_is_owner(id))) with check ((select public.kct_is_owner(id)));
create policy kct_households_delete on public.kct_households for delete to authenticated
  using ((select public.kct_is_owner(id)));
-- inserts go through kct_create_household()

create policy kct_members_select on public.kct_members for select to authenticated
  using ((select public.kct_is_member(household_id)));
create policy kct_members_delete on public.kct_members for delete to authenticated
  using ((select public.kct_is_owner(household_id)) or user_id = (select auth.uid()));

create policy kct_invites_all on public.kct_invites for all to authenticated
  using ((select public.kct_is_owner(household_id))) with check ((select public.kct_is_owner(household_id)));

do $$
declare t text;
begin
  foreach t in array array['kct_parents','kct_children','kct_categories','kct_expenses','kct_expense_splits','kct_settlements'] loop
    execute format('create policy %1$s_all on public.%1$s for all to authenticated
      using ((select public.kct_is_member(household_id))) with check ((select public.kct_is_member(household_id)))', t);
  end loop;
end $$;

-- Create a household with its parents, children and default categories; caller becomes owner.
create function public.kct_create_household(p_name text, p_parents text[], p_children text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare hh uuid; i int; c text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.kct_households(name, created_by) values (p_name, auth.uid()) returning id into hh;
  insert into public.kct_members(household_id, user_id, role) values (hh, auth.uid(), 'owner');
  for i in 1 .. coalesce(array_length(p_parents,1),0) loop
    insert into public.kct_parents(household_id, name, sort_order, default_share_pct, user_id)
      values (hh, p_parents[i], i, round(100.0 / array_length(p_parents,1), 2), case when i = 1 then auth.uid() end);
  end loop;
  foreach c in array coalesce(p_children, '{}') loop
    insert into public.kct_children(household_id, name) values (hh, c);
  end loop;
  insert into public.kct_categories(household_id, name)
    select hh, unnest(array['Medical','Dental & Vision','School','Sports & Activities','Clothing','Childcare','Other']);
  return hh;
end $$;

-- Accept any pending invites addressed to the signed-in user's email.
create function public.kct_accept_invites() returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; em text;
begin
  select lower(email) into em from auth.users where id = auth.uid();
  if em is null then return 0; end if;
  with acc as (
    update public.kct_invites set accepted_at = now()
     where lower(email) = em and accepted_at is null
     returning household_id, role
  ), ins as (
    insert into public.kct_members(household_id, user_id, role)
    select household_id, auth.uid(), role from acc
    on conflict do nothing returning 1
  ) select count(*) into n from ins;
  return n;
end $$;

-- Save an expense and its splits atomically.
create function public.kct_save_expense(p_expense jsonb, p_splits jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare eid uuid := nullif(p_expense->>'id','')::uuid; hh uuid := (p_expense->>'household_id')::uuid;
begin
  if eid is null then
    insert into public.kct_expenses(household_id, child_id, category_id, expense_date, item, cost, notes)
    values (hh, nullif(p_expense->>'child_id','')::uuid, nullif(p_expense->>'category_id','')::uuid,
            nullif(p_expense->>'expense_date','')::date, p_expense->>'item', (p_expense->>'cost')::numeric,
            nullif(p_expense->>'notes',''))
    returning id into eid;
  else
    update public.kct_expenses set child_id = nullif(p_expense->>'child_id','')::uuid,
      category_id = nullif(p_expense->>'category_id','')::uuid,
      expense_date = nullif(p_expense->>'expense_date','')::date, item = p_expense->>'item',
      cost = (p_expense->>'cost')::numeric, notes = nullif(p_expense->>'notes','')
    where id = eid and household_id = hh;
    if not found then raise exception 'expense not found'; end if;
    delete from public.kct_expense_splits where expense_id = eid;
  end if;
  insert into public.kct_expense_splits(expense_id, parent_id, household_id, share_pct, paid)
  select eid, (s->>'parent_id')::uuid, hh, coalesce((s->>'share_pct')::numeric, 0), coalesce((s->>'paid')::numeric, 0)
  from jsonb_array_elements(p_splits) s;
  return eid;
end $$;

-- Per-parent running balance. net > 0 means the others owe this parent.
create view public.kct_parent_balances with (security_invoker = true) as
select p.household_id, p.id as parent_id, p.name,
  coalesce(s.owed, 0) as owed,
  coalesce(s.paid, 0) as paid,
  coalesce(so.amt, 0) as settlements_sent,
  coalesce(si.amt, 0) as settlements_received,
  round(coalesce(s.paid,0) - coalesce(s.owed,0) + coalesce(so.amt,0) - coalesce(si.amt,0), 2) as net
from public.kct_parents p
left join (
  select sp.parent_id, sum(round(e.cost * sp.share_pct / 100, 2)) as owed, sum(sp.paid) as paid
  from public.kct_expense_splits sp join public.kct_expenses e on e.id = sp.expense_id
  group by sp.parent_id
) s on s.parent_id = p.id
left join (select from_parent_id, sum(amount) amt from public.kct_settlements group by 1) so on so.from_parent_id = p.id
left join (select to_parent_id, sum(amount) amt from public.kct_settlements group by 1) si on si.to_parent_id = p.id;

revoke all on function public.kct_is_member(uuid), public.kct_is_owner(uuid),
  public.kct_create_household(text, text[], text[]), public.kct_accept_invites(),
  public.kct_save_expense(jsonb, jsonb) from public, anon;
grant execute on function public.kct_is_member(uuid), public.kct_is_owner(uuid),
  public.kct_create_household(text, text[], text[]), public.kct_accept_invites(),
  public.kct_save_expense(jsonb, jsonb) to authenticated;
revoke all on public.kct_parent_balances from anon;

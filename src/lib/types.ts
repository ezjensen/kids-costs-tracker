export type Household = { id: string; name: string; created_by: string | null; track_expected: boolean; track_recurring: boolean };
export type Member = { household_id: string; user_id: string; role: 'owner' | 'member' };
export type Invite = { id: string; household_id: string; email: string; role: 'owner' | 'member'; accepted_at: string | null; created_at: string };
export type Parent = { id: string; household_id: string; name: string; user_id: string | null; default_share_pct: number; sort_order: number };
export type Child = { id: string; household_id: string; name: string; birthdate: string | null; color: string | null; archived: boolean };
export type Category = { id: string; household_id: string; name: string };
export type Split = { expense_id: string; parent_id: string; household_id: string; share_pct: number; paid: number };
export type Expense = {
  id: string; household_id: string; child_id: string | null; category_id: string | null;
  expense_date: string | null; item: string; notes: string | null;
  cost: number; // actual amount; 0 while pending
  expected_cost: number | null;
  pending: boolean; // only the expected amount is known so far
  recurring_id: string | null; // schedule that added this expense
  created_at: string; updated_at: string;
  kct_expense_splits: Split[];
};
export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
export type RecurringSplit = { recurring_id: string; parent_id: string; household_id: string; share_pct: number; paid: number };
/** A schedule. The amounts and splits are copied onto each expense it adds. */
export type Recurring = {
  id: string; household_id: string; child_id: string | null; category_id: string | null;
  item: string; notes: string | null; cost: number; expected_cost: number | null; pending: boolean;
  frequency: Frequency; start_date: string; end_date: string | null; next_date: string; paused: boolean;
  kct_recurring_splits: RecurringSplit[];
};
export type Settlement = {
  id: string; household_id: string; from_parent_id: string; to_parent_id: string;
  amount: number; paid_on: string; note: string | null; created_at: string;
};

export type HouseholdData = {
  household: Household;
  role: 'owner' | 'member';
  parents: Parent[];
  children: Child[];
  categories: Category[];
  expenses: Expense[];
  recurring: Recurring[];
  settlements: Settlement[];
  warning?: string; // loaded, but something the user should know about failed
};

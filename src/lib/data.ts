import { supabase } from './supabase';
import { today } from './format';
import type { Frequency, HouseholdData, Household, Member } from './types';

export async function listHouseholds(userId: string): Promise<{ household: Household; role: Member['role'] }[]> {
  await supabase.rpc('kct_accept_invites');
  const { data, error } = await supabase
    .from('kct_members')
    .select('role, kct_households(*)')
    .eq('user_id', userId);
  if (error) throw error;
  return (data ?? [])
    .filter((r: any) => r.kct_households)
    .map((r: any) => ({ household: r.kct_households as Household, role: r.role }));
}

export async function loadHousehold(household: Household, role: Member['role']): Promise<HouseholdData> {
  const hh = household.id;
  let warning: string | undefined;
  if (household.track_recurring) {
    const { error } = await supabase.rpc('kct_generate_recurring', { hh, p_today: today() });
    if (error) warning = `Recurring expenses that are due couldn't be added: ${error.message}`;
  }
  const [parents, children, categories, expenses, recurring, settlements] = await Promise.all([
    supabase.from('kct_parents').select('*').eq('household_id', hh).order('sort_order'),
    supabase.from('kct_children').select('*').eq('household_id', hh).order('name'),
    supabase.from('kct_categories').select('*').eq('household_id', hh).order('name'),
    supabase.from('kct_expenses').select('*, kct_expense_splits(*)').eq('household_id', hh)
      .order('expense_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
    supabase.from('kct_recurring').select('*, kct_recurring_splits(*)').eq('household_id', hh).order('next_date').order('created_at'),
    supabase.from('kct_settlements').select('*').eq('household_id', hh).order('paid_on', { ascending: false }),
  ]);
  for (const r of [parents, children, categories, expenses, recurring, settlements]) if (r.error) throw r.error;
  const amounts = (e: any) => ({
    ...e, cost: Number(e.cost ?? 0), pending: e.cost == null,
    expected_cost: e.expected_cost == null ? null : Number(e.expected_cost),
  });
  return {
    household, role, warning,
    parents: parents.data ?? [],
    children: children.data ?? [],
    categories: categories.data ?? [],
    expenses: (expenses.data ?? []).map(amounts),
    recurring: (recurring.data ?? []).map(amounts),
    settlements: (settlements.data ?? []).map((s: any) => ({ ...s, amount: Number(s.amount) })),
  };
}

export type SplitInput = { parent_id: string; share_pct: number; paid: number };
export type ExpenseInput = {
  id?: string; household_id: string; child_id: string | null; category_id: string | null;
  expense_date: string | null; item: string; notes: string | null;
  cost: number | null; // null = actual amount not known yet
  expected_cost?: number | null; // leave out to keep the stored value
};

export async function saveExpense(e: ExpenseInput, splits: SplitInput[]): Promise<string> {
  const { data, error } = await supabase.rpc('kct_save_expense', { p_expense: e, p_splits: splits });
  if (error) throw error;
  return data as string;
}

export async function deleteExpense(id: string) {
  const { error } = await supabase.from('kct_expenses').delete().eq('id', id);
  if (error) throw error;
}

export type RecurringInput = Omit<ExpenseInput, 'expense_date'> & {
  frequency: Frequency;
  start_date: string; // when editing a schedule, its next due date
  end_date: string | null;
};

/** Also adds the expenses that are already due. fromExpenseId makes that expense the first one of a new schedule. */
export async function saveRecurring(r: RecurringInput, splits: SplitInput[], fromExpenseId?: string) {
  const { error } = await supabase.rpc('kct_save_recurring', {
    p_recurring: r, p_splits: splits, p_today: today(), p_expense_id: fromExpenseId ?? null,
  });
  if (error) throw error;
}

export async function pauseRecurring(id: string, paused: boolean) {
  const { error } = await supabase.rpc('kct_pause_recurring', { rid: id, p_paused: paused, p_today: today() });
  if (error) throw error;
}

export async function deleteRecurring(id: string) {
  const { error } = await supabase.from('kct_recurring').delete().eq('id', id);
  if (error) throw error;
}

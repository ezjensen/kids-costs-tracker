import type { Frequency, Recurring } from './types';

export const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Every 3 months' },
  { value: 'yearly', label: 'Yearly' },
];
export const frequencyLabel = (f: Frequency) => FREQUENCIES.find((x) => x.value === f)?.label ?? f;

/** The nth due date after start. Same math as kct_recurring_date() in the database. */
export function recurringDate(start: string, frequency: Frequency, n: number): string {
  const [y, m, d] = start.split('-').map(Number);
  if (frequency === 'weekly' || frequency === 'biweekly')
    return new Date(Date.UTC(y, m - 1, d + n * (frequency === 'weekly' ? 7 : 14))).toISOString().slice(0, 10);
  const months = n * { monthly: 1, quarterly: 3, yearly: 12 }[frequency];
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** More due dates than this at once is almost certainly a mistyped start date. */
export const MAX_DUE = 260;

/** How many due dates have already arrived, counted up to MAX_DUE + 1. */
export function countDue(start: string, frequency: Frequency, end: string, today: string): number {
  let n = 0;
  while (n <= MAX_DUE) {
    const d = recurringDate(start, frequency, n);
    if (d > today || (end && d > end)) break;
    n++;
  }
  return n;
}

export const hasEnded = (r: Recurring) => !!r.end_date && r.next_date > r.end_date;

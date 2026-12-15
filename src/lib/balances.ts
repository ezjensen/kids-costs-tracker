import { round2 } from './format';
import type { Expense, Parent, Settlement } from './types';

export type ParentBalance = { parent: Parent; owed: number; paid: number; sent: number; received: number; net: number };

/** net > 0: the others owe this parent. Same math as the kct_parent_balances view. */
export function computeBalances(parents: Parent[], expenses: Expense[], settlements: Settlement[]): ParentBalance[] {
  const map = new Map<string, ParentBalance>();
  for (const p of parents) map.set(p.id, { parent: p, owed: 0, paid: 0, sent: 0, received: 0, net: 0 });
  for (const e of expenses) {
    for (const s of e.kct_expense_splits) {
      const b = map.get(s.parent_id);
      if (!b) continue;
      b.owed += round2((Number(e.cost) * Number(s.share_pct)) / 100);
      b.paid += Number(s.paid);
    }
  }
  for (const s of settlements) {
    const from = map.get(s.from_parent_id);
    const to = map.get(s.to_parent_id);
    if (from) from.sent += Number(s.amount);
    if (to) to.received += Number(s.amount);
  }
  for (const b of map.values()) b.net = round2(b.paid - b.owed + b.sent - b.received);
  return [...map.values()];
}

export type Transfer = { from: Parent; to: Parent; amount: number };

/** Minimal set of payments that zero everyone's balance (greedy). */
export function suggestTransfers(balances: ParentBalance[]): Transfer[] {
  const debtors = balances.filter((b) => b.net < -0.005).map((b) => ({ p: b.parent, amt: -b.net }));
  const creditors = balances.filter((b) => b.net > 0.005).map((b) => ({ p: b.parent, amt: b.net }));
  const out: Transfer[] = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = round2(Math.min(debtors[i].amt, creditors[j].amt));
    if (amt > 0) out.push({ from: debtors[i].p, to: creditors[j].p, amount: amt });
    debtors[i].amt = round2(debtors[i].amt - amt);
    creditors[j].amt = round2(creditors[j].amt - amt);
    if (debtors[i].amt <= 0.005) i++;
    if (creditors[j].amt <= 0.005) j++;
  }
  return out;
}

/** Amount this expense still leaves unbalanced for each parent (paid - share). */
export function expenseDiff(e: Expense, parentId: string): number {
  const s = e.kct_expense_splits.find((x) => x.parent_id === parentId);
  if (!s) return 0;
  return round2(Number(s.paid) - (Number(e.cost) * Number(s.share_pct)) / 100);
}

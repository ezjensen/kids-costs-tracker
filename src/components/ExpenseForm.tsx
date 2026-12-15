import { useState } from 'react';
import type { Expense, HouseholdData } from '../lib/types';
import { deleteExpense, saveExpense } from '../lib/data';
import { money, round2, today } from '../lib/format';
import { guessCategory, matchByName } from '../lib/importSheet';

type Props = { data: HouseholdData; expense: Expense | null; onClose: () => void; onSaved: () => void };
type SplitState = { parent_id: string; share_pct: string; paid: string };

export default function ExpenseForm({ data, expense, onClose, onSaved }: Props) {
  const { parents, children, categories, household } = data;
  const [childId, setChildId] = useState(expense?.child_id ?? '');
  const [date, setDate] = useState(expense ? expense.expense_date ?? '' : today());
  const [item, setItem] = useState(expense?.item ?? '');
  const [categoryId, setCategoryId] = useState(expense?.category_id ?? '');
  const [cost, setCost] = useState(expense ? String(expense.cost) : '');
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [splits, setSplits] = useState<SplitState[]>(() => parents.map((p) => {
    const s = expense?.kct_expense_splits.find((x) => x.parent_id === p.id);
    return { parent_id: p.id, share_pct: String(s ? Number(s.share_pct) : Number(p.default_share_pct)), paid: s ? String(Number(s.paid)) : '0' };
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const costNum = Number(cost) || 0;
  const shareTotal = splits.reduce((s, x) => s + (Number(x.share_pct) || 0), 0);
  const paidTotal = splits.reduce((s, x) => s + (Number(x.paid) || 0), 0);
  const setSplit = (i: number, patch: Partial<SplitState>) => setSplits(splits.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const eachPaidShare = () => setSplits(splits.map((s) => ({ ...s, paid: String(round2((costNum * (Number(s.share_pct) || 0)) / 100)) })));
  const onePaidAll = (pid: string) => setSplits(splits.map((s) => ({ ...s, paid: s.parent_id === pid ? String(costNum) : '0' })));

  function onItemBlur() {
    if (!categoryId && item) {
      const g = guessCategory(item);
      const c = g ? matchByName(categories, g) : undefined;
      if (c) setCategoryId(c.id);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (Math.abs(shareTotal - 100) > 0.05) { setError(`Shares must add up to 100% (now ${shareTotal}%).`); return; }
    setBusy(true);
    try {
      await saveExpense({
        id: expense?.id, household_id: household.id, child_id: childId || null, category_id: categoryId || null,
        expense_date: date || null, item: item.trim(), cost: round2(costNum), notes: notes.trim() || null,
      }, splits.map((s) => ({ parent_id: s.parent_id, share_pct: Number(s.share_pct) || 0, paid: round2(Number(s.paid) || 0) })));
      onSaved();
    } catch (err: any) { setError(err.message ?? String(err)); setBusy(false); }
  }

  async function remove() {
    if (!expense || !window.confirm(`Delete "${expense.item}"?`)) return;
    setBusy(true);
    try { await deleteExpense(expense.id); onSaved(); } catch (err: any) { setError(err.message); setBusy(false); }
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>{expense ? 'Edit expense' : 'Add expense'}</h2>
        {error && <div className="notice error">{error}</div>}
        <div className="form-grid">
          <label style={{ gridColumn: '1 / -1' }}>Item<input required autoFocus value={item} onChange={(e) => setItem(e.target.value)} onBlur={onItemBlur} placeholder="e.g. OrthoIllinois Co-Pay" /></label>
          <label>Child<select value={childId} onChange={(e) => setChildId(e.target.value)}>
            <option value="">Shared (all kids)</option>
            {children.filter((c) => !c.archived || c.id === childId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label>Cost<input required type="number" inputMode="decimal" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
          <label>Category<select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Uncategorized</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        </div>

        <h3 style={{ marginTop: '1.25rem', fontSize: '1rem' }}>Split and payments</h3>
        <div className="row small" style={{ marginBottom: '.5rem' }}>
          <span className="muted">Quick fill:</span>
          <button type="button" className="chip" onClick={eachPaidShare} disabled={!costNum}>Each paid their share</button>
          {parents.map((p) => <button key={p.id} type="button" className="chip" onClick={() => onePaidAll(p.id)} disabled={!costNum}>{p.name} paid all</button>)}
        </div>
        <table>
          <thead><tr><th>Parent</th><th className="num">Share %</th><th className="num">Share $</th><th className="num">Paid $</th></tr></thead>
          <tbody>
            {splits.map((s, i) => (
              <tr key={s.parent_id}>
                <td>{parents.find((p) => p.id === s.parent_id)?.name}</td>
                <td className="num"><input style={{ width: 80, textAlign: 'right' }} type="number" min="0" max="100" step="0.01" value={s.share_pct} onChange={(e) => setSplit(i, { share_pct: e.target.value })} /></td>
                <td className="num">{money((costNum * (Number(s.share_pct) || 0)) / 100)}</td>
                <td className="num"><input style={{ width: 110, textAlign: 'right' }} type="number" min="0" step="0.01" value={s.paid} onChange={(e) => setSplit(i, { paid: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>Total</td><td className={`num ${Math.abs(shareTotal - 100) > 0.05 ? 'neg' : ''}`}>{shareTotal}%</td><td className="num">{money(costNum)}</td>
            <td className={`num ${Math.abs(paidTotal - costNum) > 0.005 ? 'neg' : ''}`}>{money(paidTotal)}</td></tr></tfoot>
        </table>
        {costNum > 0 && Math.abs(paidTotal - costNum) > 0.005 && (
          <p className="small muted">Payments ({money(paidTotal)}) don't match the cost ({money(costNum)}). That's fine if it hasn't all been paid yet.</p>
        )}

        <label style={{ marginTop: '1rem' }}>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>

        <div className="actions">
          {expense && <button type="button" className="danger" onClick={remove} disabled={busy}>Delete</button>}
          <span className="spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}

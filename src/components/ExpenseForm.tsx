import { useState } from 'react';
import type { Expense, Frequency, HouseholdData, Recurring } from '../lib/types';
import { deleteExpense, deleteRecurring, pauseRecurring, saveExpense, saveRecurring } from '../lib/data';
import { FREQUENCIES, MAX_DUE, countDue, frequencyLabel, hasEnded } from '../lib/recurring';
import { fmtDate, money, round2, today } from '../lib/format';
import { guessCategory, matchByName } from '../lib/importSheet';

type Props = {
  data: HouseholdData;
  expense: Expense | null;
  recurring?: Recurring; // edit this schedule instead of an expense
  onEditRecurring?: (r: Recurring) => void;
  onClose: () => void; onSaved: () => void;
};
type SplitState = { parent_id: string; share_pct: string; paid: string };

export default function ExpenseForm({ data, expense, recurring, onEditRecurring, onClose, onSaved }: Props) {
  const { parents, children, categories, household } = data;
  const source = expense ?? recurring;
  const sourceSplits = expense?.kct_expense_splits ?? recurring?.kct_recurring_splits;
  // The schedule that added this expense, if it still exists.
  const series = household.track_recurring && expense ? data.recurring.find((r) => r.id === expense.recurring_id) : undefined;
  const [repeats, setRepeats] = useState(!!recurring);
  const [frequency, setFrequency] = useState<Frequency>(recurring?.frequency ?? 'monthly');
  const [endDate, setEndDate] = useState(recurring?.end_date ?? '');
  const [childId, setChildId] = useState(source?.child_id ?? '');
  const [date, setDate] = useState(recurring ? recurring.next_date : expense ? expense.expense_date ?? '' : today());
  const [item, setItem] = useState(source?.item ?? '');
  const [categoryId, setCategoryId] = useState(source?.category_id ?? '');
  const [cost, setCost] = useState(source && !source.pending ? String(source.cost) : '');
  const [expected, setExpected] = useState(source?.expected_cost != null ? String(source.expected_cost) : '');
  const [notes, setNotes] = useState(source?.notes ?? '');
  const [splits, setSplits] = useState<SplitState[]>(() => parents.map((p) => {
    const s = sourceSplits?.find((x) => x.parent_id === p.id);
    return { parent_id: p.id, share_pct: String(s ? Number(s.share_pct) : Number(p.default_share_pct)), paid: s ? String(Number(s.paid)) : '0' };
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A pending expense keeps its expected field even if the setting has since been turned off.
  const showExpected = household.track_expected || !!source?.pending;
  const costNum = Number(cost) || 0;
  const pending = showExpected && cost === '';
  const shareBase = pending ? Number(expected) || 0 : costNum;
  const shareTotal = splits.reduce((s, x) => s + (Number(x.share_pct) || 0), 0);
  const paidTotal = splits.reduce((s, x) => s + (Number(x.paid) || 0), 0);
  // An existing expense counts as the first one, so it isn't added again.
  const due = repeats && date ? countDue(date, frequency, endDate, today()) - (expense && date <= today() ? 1 : 0) : 0;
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
    if (pending && expected === '') { setError('Enter an expected amount, an actual amount, or both.'); return; }
    if (repeats && endDate && endDate < date) { setError(`The end date is before the ${recurring ? 'next' : 'start'} date.`); return; }
    if (repeats && due > MAX_DUE) { setError(`That would add more than ${MAX_DUE} past expenses at once. Pick a later ${recurring ? 'next' : 'start'} date.`); return; }
    setBusy(true);
    try {
      const fields = {
        household_id: household.id, child_id: childId || null, category_id: categoryId || null,
        item: item.trim(), notes: notes.trim() || null,
        cost: pending ? null : round2(costNum),
        ...(showExpected && { expected_cost: expected === '' ? null : round2(Number(expected)) }),
      };
      const splitInput = splits.map((s) => ({ parent_id: s.parent_id, share_pct: Number(s.share_pct) || 0, paid: pending ? 0 : round2(Number(s.paid) || 0) }));
      if (repeats) await saveRecurring({ ...fields, id: recurring?.id, frequency, start_date: date, end_date: endDate || null }, splitInput, expense?.id);
      else await saveExpense({ ...fields, id: expense?.id, expense_date: date || null }, splitInput);
      onSaved();
    } catch (err: any) { setError(err.message ?? String(err)); setBusy(false); }
  }

  async function remove() {
    if (!source || !window.confirm(recurring ? `Stop "${source.item}" from repeating? Expenses already added are kept.` : `Delete "${source.item}"?`)) return;
    setBusy(true);
    try { await (recurring ? deleteRecurring(source.id) : deleteExpense(source.id)); onSaved(); } catch (err: any) { setError(err.message); setBusy(false); }
  }

  async function togglePause() {
    if (!recurring) return;
    setBusy(true);
    try { await pauseRecurring(recurring.id, !recurring.paused); onSaved(); } catch (err: any) { setError(err.message); setBusy(false); }
  }

  function repeatHint() {
    if (!date) return 'Pick a date to start from.';
    if (recurring?.paused) return 'Paused. Nothing is added until you resume it.';
    if (due > MAX_DUE) return `That's more than ${MAX_DUE} past expenses. Pick a later date.`;
    const copies = 'Each one copies the amounts, split and payments below.';
    if (due > 0) return `Saving adds ${due}${expense ? ' more' : ''} expense${due === 1 ? '' : 's'} already due, then one on each due date. ${copies}`;
    if (!expense && date > today()) return `The first one is added on ${fmtDate(date)}. ${copies}`;
    return `A new expense is added on each due date. ${copies}`;
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>{recurring ? 'Edit recurring expense' : expense ? 'Edit expense' : 'Add expense'}</h2>
        {error && <div className="notice error">{error}</div>}
        {recurring && <p className="small muted">Changes apply to expenses added from now on. Ones already added stay as they are.</p>}
        {series && (
          <div className="notice small">Repeats {frequencyLabel(series.frequency).toLowerCase()}. Changes here only affect this expense.{' '}
            {onEditRecurring && <button type="button" className="link" onClick={() => onEditRecurring(series)}>Edit all future ones</button>}
          </div>
        )}
        <div className="form-grid">
          <label style={{ gridColumn: '1 / -1' }}>Item<input required autoFocus value={item} onChange={(e) => setItem(e.target.value)} onBlur={onItemBlur} placeholder="e.g. OrthoIllinois Co-Pay" /></label>
          <label>Child<select value={childId} onChange={(e) => setChildId(e.target.value)}>
            <option value="">Shared (all kids)</option>
            {children.filter((c) => !c.archived || c.id === childId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          {!repeats && <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
          {showExpected && <label>Expected amount<input type="number" inputMode="decimal" min="0" step="0.01" value={expected} onChange={(e) => setExpected(e.target.value)} /></label>}
          <label>{showExpected ? 'Actual amount' : 'Cost'}<input required={!showExpected} placeholder={showExpected ? 'Leave blank until known' : undefined} type="number" inputMode="decimal" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
          <label>Category<select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Uncategorized</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        </div>

        {household.track_recurring && !series && (
          <div className="repeat-box">
            {!recurring && (
              <label className="check">
                <input type="checkbox" checked={repeats} onChange={(e) => { setRepeats(e.target.checked); if (e.target.checked && !date) setDate(today()); }} />
                <span>Recurring expense</span>
              </label>
            )}
            {repeats && (
              <>
                <div className="form-grid">
                  <label>Frequency<select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
                    {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select></label>
                  <label>{recurring ? 'Next date' : 'Start date'}<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
                  <label>End date (optional)<input type="date" min={date} value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label>
                </div>
                <p className="small muted">{repeatHint()}</p>
              </>
            )}
          </div>
        )}

        {pending && <p className="small muted">Until you enter the actual amount, this expense won't count toward spending or balances, and payments can't be recorded.</p>}

        <h3 style={{ marginTop: '1.25rem', fontSize: '1rem' }}>Split and payments</h3>
        <div className="row small" style={{ marginBottom: '.5rem' }}>
          <span className="muted">Quick fill:</span>
          <button type="button" className="chip" onClick={eachPaidShare} disabled={!costNum}>Each paid their share</button>
          {parents.map((p) => <button key={p.id} type="button" className="chip" onClick={() => onePaidAll(p.id)} disabled={!costNum}>{p.name} paid all</button>)}
        </div>
        <table>
          <thead><tr><th>Parent</th><th className="num">Share %</th><th className="num">{pending ? 'Expected share $' : 'Share $'}</th><th className="num">Paid $</th></tr></thead>
          <tbody>
            {splits.map((s, i) => (
              <tr key={s.parent_id}>
                <td>{parents.find((p) => p.id === s.parent_id)?.name}</td>
                <td className="num"><input style={{ width: 80, textAlign: 'right' }} type="number" min="0" max="100" step="0.01" value={s.share_pct} onChange={(e) => setSplit(i, { share_pct: e.target.value })} /></td>
                <td className="num">{money((shareBase * (Number(s.share_pct) || 0)) / 100)}</td>
                <td className="num"><input style={{ width: 110, textAlign: 'right' }} type="number" min="0" step="0.01" disabled={pending} value={pending ? '0' : s.paid} onChange={(e) => setSplit(i, { paid: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>Total</td><td className={`num ${Math.abs(shareTotal - 100) > 0.05 ? 'neg' : ''}`}>{shareTotal}%</td><td className="num">{money(shareBase)}</td>
            <td className={`num ${!pending && Math.abs(paidTotal - costNum) > 0.005 ? 'neg' : ''}`}>{money(pending ? 0 : paidTotal)}</td></tr></tfoot>
        </table>
        {costNum > 0 && Math.abs(paidTotal - costNum) > 0.005 && (
          <p className="small muted">Payments ({money(paidTotal)}) don't match the cost ({money(costNum)}). That's fine if it hasn't all been paid yet.</p>
        )}

        <label style={{ marginTop: '1rem' }}>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>

        <div className="actions">
          {source && <button type="button" className="danger" onClick={remove} disabled={busy}>{recurring ? 'Stop repeating' : 'Delete'}</button>}
          {recurring && !hasEnded(recurring) && <button type="button" onClick={togglePause} disabled={busy}>{recurring.paused ? 'Resume' : 'Pause'}</button>}
          <span className="spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}

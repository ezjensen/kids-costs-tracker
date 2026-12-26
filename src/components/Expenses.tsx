import { useMemo, useState } from 'react';
import type { Expense, HouseholdData, Recurring } from '../lib/types';
import { expenseDiff } from '../lib/balances';
import { fmtDate, money, yearOf } from '../lib/format';
import { frequencyLabel, hasEnded } from '../lib/recurring';
import ExpenseForm from './ExpenseForm';

export default function Expenses({ data, reload }: { data: HouseholdData; reload: () => Promise<void> }) {
  const { parents, children, categories, expenses, household } = data;
  // Pending expenses only have an expected amount, so keep the column while any exist.
  const showExpected = household.track_expected || expenses.some((e) => e.pending);
  const [q, setQ] = useState('');
  const [child, setChild] = useState('all');
  const [year, setYear] = useState('all');
  const [cat, setCat] = useState('all');
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [editingRecurring, setEditingRecurring] = useState<Recurring | null>(null);
  const [view, setView] = useState<'all' | 'recurring'>('all');
  const recurring = household.track_recurring ? data.recurring : [];
  const showRecurring = household.track_recurring && view === 'recurring';

  const years = useMemo(() => [...new Set(expenses.map((e) => yearOf(e.expense_date)))].sort().reverse(), [expenses]);
  const childName = (id: string | null) => (id ? children.find((c) => c.id === id)?.name ?? 'Unknown' : 'Shared');
  const catName = (id: string | null) => (id ? categories.find((c) => c.id === id)?.name ?? '' : '');

  const rows = expenses.filter((e) =>
    (child === 'all' || (child === 'shared' ? !e.child_id : e.child_id === child)) &&
    (year === 'all' || yearOf(e.expense_date) === year) &&
    (cat === 'all' || (cat === 'none' ? !e.category_id : e.category_id === cat)) &&
    (!q || `${e.item} ${e.notes ?? ''}`.toLowerCase().includes(q.toLowerCase())));

  const paidOf = (e: Expense, pid: string) => Number(e.kct_expense_splits.find((s) => s.parent_id === pid)?.paid ?? 0);
  const totals = { expected: rows.reduce((s, e) => s + (e.expected_cost ?? 0), 0), cost: rows.reduce((s, e) => s + e.cost, 0), paid: parents.map((p) => rows.reduce((s, e) => s + paidOf(e, p.id), 0)) };

  function status(e: Expense) {
    if (e.pending) return <span className="badge gray" title="Waiting for the actual amount">Pending</span>;
    const diffs = parents.map((p) => ({ p, d: expenseDiff(e, p.id) }));
    const owes = diffs.find((x) => x.d < -0.005);
    const owed = diffs.find((x) => x.d > 0.005);
    if (!owes) return <span className="badge gray">Even</span>;
    return <span className="badge warn" title={owed ? `${owes.p.name} owes ${owed.p.name}` : 'Not fully paid'}>{owes.p.name} owes {money(-owes.d)}</span>;
  }

  function schedule(r: Recurring) {
    if (hasEnded(r)) return <span className="badge gray">Ended</span>;
    if (r.paused) return <span className="badge warn">Paused</span>;
    return fmtDate(r.next_date);
  }

  function exportCsv() {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const head = ['Child', 'Date', 'Item', 'Category', ...(showExpected ? ['Expected'] : []), showExpected ? 'Actual' : 'Cost', ...parents.map((p) => `${p.name} Paid`), 'Notes'];
    const lines = rows.map((e) => [childName(e.child_id), e.expense_date ?? '', e.item, catName(e.category_id),
      ...(showExpected ? [e.expected_cost?.toFixed(2) ?? ''] : []), e.pending ? '' : e.cost.toFixed(2),
      ...parents.map((p) => paidOf(e, p.id).toFixed(2)), e.notes ?? ''].map(esc).join(','));
    const blob = new Blob([[head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kids-costs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <div className="row between" style={{ marginBottom: '1rem' }}>
        <h1 style={{ fontSize: '1.4rem', margin: 0 }}>Expenses</h1>
        <div className="row">
          {!showRecurring && <button onClick={exportCsv} disabled={!rows.length}>Export CSV</button>}
          <button className="primary" onClick={() => setEditing('new')}>+ Add expense</button>
        </div>
      </div>

      {household.track_recurring && (
        <div className="row" style={{ marginBottom: '1rem' }}>
          <button className={`tab ${showRecurring ? '' : 'active'}`} aria-pressed={!showRecurring} onClick={() => setView('all')}>All expenses</button>
          <button className={`tab ${showRecurring ? 'active' : ''}`} aria-pressed={showRecurring} onClick={() => setView('recurring')}>Recurring ({recurring.length})</button>
        </div>
      )}

      {showRecurring && (
        <div className="card table-wrap">
          {recurring.length === 0 ? <div className="empty">Nothing repeats yet. Add an expense and tick "Recurring expense".</div> : (
            <table>
              <thead><tr><th>Item</th><th className="num">Amount</th><th>Repeats</th><th>Next</th></tr></thead>
              <tbody>
                {recurring.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => setEditingRecurring(r)}>
                    <td>{r.item}<div><span className={`badge ${r.child_id ? '' : 'gray'}`}>{childName(r.child_id)}</span></div>{r.notes && <div className="muted small">{r.notes}</div>}</td>
                    <td className="num">{r.pending ? <span className="muted">{money(r.expected_cost ?? 0)} expected</span> : money(r.cost)}</td>
                    <td className="small">{frequencyLabel(r.frequency)}{r.end_date && !hasEnded(r) && <div className="muted">until {fmtDate(r.end_date)}</div>}</td>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>{schedule(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {!showRecurring && <><div className="card">
        <div className="filters">
          <input placeholder="Search items…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={child} onChange={(e) => setChild(e.target.value)}>
            <option value="all">All kids</option><option value="shared">Shared</option>
            {children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="all">All years</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="all">All categories</option><option value="none">Uncategorized</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      <div className="card table-wrap">
        {rows.length === 0 ? <div className="empty">No expenses match.</div> : (
          <table>
            <thead><tr>
              <th>Date</th><th>Child</th><th>Item</th><th>Category</th>{showExpected && <th className="num">Expected</th>}<th className="num">{showExpected ? 'Actual' : 'Cost'}</th>
              {parents.map((p) => <th key={p.id} className="num">{p.name} paid</th>)}<th>Status</th>
            </tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="clickable" onClick={() => setEditing(e)}>
                  <td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtDate(e.expense_date)}</td>
                  <td><span className={`badge ${e.child_id ? '' : 'gray'}`}>{childName(e.child_id)}</span></td>
                  <td>{e.item}{recurring.some((r) => r.id === e.recurring_id) && <span className="muted" title="Recurring" aria-label="Recurring"> ↻</span>}{e.notes && <div className="muted small">{e.notes}</div>}</td>
                  <td className="small muted">{catName(e.category_id)}</td>
                  {showExpected && <td className="num">{e.expected_cost == null ? '—' : money(e.expected_cost)}</td>}
                  <td className="num">{e.pending ? '—' : money(e.cost)}</td>
                  {parents.map((p) => <td key={p.id} className="num">{money(paidOf(e, p.id))}</td>)}
                  <td>{status(e)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <td colSpan={4}>Total ({rows.length})</td>{showExpected && <td className="num">{money(totals.expected)}</td>}<td className="num">{money(totals.cost)}</td>
              {totals.paid.map((v, i) => <td key={i} className="num">{money(v)}</td>)}<td />
            </tr></tfoot>
          </table>
        )}
      </div></>}

      {editingRecurring && <ExpenseForm key={editingRecurring.id} data={data} expense={null} recurring={editingRecurring}
        onClose={() => setEditingRecurring(null)} onSaved={async () => { setEditingRecurring(null); await reload(); }} />}
      {editing && <ExpenseForm data={data} expense={editing === 'new' ? null : editing}
        onEditRecurring={(r) => { setEditing(null); setEditingRecurring(r); }}
        onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />}
    </>
  );
}

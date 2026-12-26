import { useMemo, useState } from 'react';
import type { HouseholdData } from '../lib/types';
import { computeBalances, suggestTransfers } from '../lib/balances';
import { fmtDate, money, yearOf } from '../lib/format';

type Props = { data: HouseholdData; onNavigate: (t: 'expenses' | 'settle') => void };

export default function Dashboard({ data, onNavigate }: Props) {
  const { parents, children, categories, expenses, settlements } = data;
  const years = useMemo(() => [...new Set(expenses.map((e) => yearOf(e.expense_date)))].sort().reverse(), [expenses]);
  const [year, setYear] = useState<string>('all');
  const filtered = year === 'all' ? expenses : expenses.filter((e) => yearOf(e.expense_date) === year);

  const balances = computeBalances(parents, expenses, settlements);
  const transfers = suggestTransfers(balances);
  const total = filtered.reduce((s, e) => s + e.cost, 0);
  const childName = (id: string | null) => (id ? children.find((c) => c.id === id)?.name ?? 'Unknown' : 'Shared');
  const catName = (id: string | null) => (id ? categories.find((c) => c.id === id)?.name ?? 'Other' : 'Uncategorized');

  const sumBy = (key: (e: (typeof filtered)[number]) => string) => {
    const m = new Map<string, number>();
    for (const e of filtered) m.set(key(e), (m.get(key(e)) ?? 0) + e.cost);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const byChild = sumBy((e) => childName(e.child_id));
  const byCat = sumBy((e) => catName(e.category_id));

  // Pivot: year x child (mirrors the spreadsheet's pivot table)
  const childCols = [...children.map((c) => c.name), 'Shared'].filter((n) => expenses.some((e) => childName(e.child_id) === n));
  const pivot = years.map((y) => {
    const ex = expenses.filter((e) => yearOf(e.expense_date) === y);
    const cells = childCols.map((c) => ex.filter((e) => childName(e.child_id) === c).reduce((s, e) => s + e.cost, 0));
    return { y, cells, total: cells.reduce((a, b) => a + b, 0) };
  });
  const paidBy = parents.map((p) => ({
    p, paid: filtered.reduce((s, e) => s + Number(e.kct_expense_splits.find((x) => x.parent_id === p.id)?.paid ?? 0), 0),
  }));

  return (
    <>
      <div className="row between" style={{ marginBottom: '1rem' }}>
        <h1 style={{ fontSize: '1.4rem', margin: 0 }}>{data.household.name}</h1>
        <select style={{ width: 'auto' }} value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="all">All time</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      <div className="grid cols-3">
        <div className="card stat hero">
          <div className="label">Outstanding balance (all time)</div>
          {transfers.length === 0 ? (
            <div className="value pos">All square</div>
          ) : transfers.map((t, i) => (
            <div key={i}>
              <div className="value">{money(t.amount)}</div>
              <div className="muted">{t.from.name} owes {t.to.name}</div>
            </div>
          ))}
          {transfers.length > 0 && <button className="link small" style={{ marginTop: '.5rem' }} onClick={() => onNavigate('settle')}>Record a payment →</button>}
        </div>
        <div className="card stat">
          <div className="label">Total spent{year !== 'all' ? ` in ${year}` : ''}</div>
          <div className="value">{money(total)}</div>
          <div className="muted small">{filtered.length} expense{filtered.length === 1 ? '' : 's'}</div>
        </div>
        <div className="card stat">
          <div className="label">Paid by each parent{year !== 'all' ? ` in ${year}` : ''}</div>
          {paidBy.map(({ p, paid }) => (
            <div key={p.id} className="row between"><span>{p.name}</span><span className="num">{money(paid)}</span></div>
          ))}
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h2>By child</h2>
          <Bars rows={byChild} total={total} />
        </div>
        <div className="card">
          <h2>By category</h2>
          <Bars rows={byCat} total={total} />
        </div>
      </div>

      {pivot.length > 0 && (
        <div className="card table-wrap">
          <h2>Spending by year</h2>
          <table>
            <thead><tr><th>Year</th>{childCols.map((c) => <th key={c} className="num">{c}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>
              {pivot.map((r) => (
                <tr key={r.y}><td>{r.y}</td>{r.cells.map((v, i) => <td key={i} className="num">{v ? money(v) : '—'}</td>)}<td className="num"><b>{money(r.total)}</b></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <div className="row between"><h2>Recent expenses</h2><button className="link small" onClick={() => onNavigate('expenses')}>See all →</button></div>
        {expenses.length === 0 ? <div className="empty">No expenses yet. Add one on the Expenses tab, or import your spreadsheet in Settings.</div> : (
          <div className="table-wrap"><table>
            <tbody>
              {expenses.slice(0, 6).map((e) => (
                <tr key={e.id}>
                  <td className="muted small" style={{ width: 110 }}>{fmtDate(e.expense_date)}</td>
                  <td>{e.item}</td>
                  <td><span className={`badge ${e.child_id ? '' : 'gray'}`}>{childName(e.child_id)}</span></td>
                  <td className="num">{e.pending ? <span className="muted">{money(e.expected_cost ?? 0)} expected</span> : money(e.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}

function Bars({ rows, total }: { rows: [string, number][]; total: number }) {
  if (rows.length === 0) return <div className="muted small">Nothing yet.</div>;
  return (
    <div className="bars">
      {rows.map(([name, v]) => (
        <div key={name} className="bar-row">
          <span className="small">{name}</span>
          <div className="bar"><span style={{ width: `${total ? (v / total) * 100 : 0}%` }} /></div>
          <span className="num small">{money(v)}</span>
        </div>
      ))}
    </div>
  );
}

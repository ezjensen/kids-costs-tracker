import { useState } from 'react';
import type { HouseholdData } from '../lib/types';
import { matchByName, parseSpreadsheet, type ImportResult } from '../lib/importSheet';
import { saveExpense } from '../lib/data';
import { supabase } from '../lib/supabase';
import { fmtDate, money, round2 } from '../lib/format';

export default function ImportDialog({ data, onClose, onDone }: { data: HouseholdData; onClose: () => void; onDone: () => void }) {
  const [result, setResult] = useState<ImportResult | null>(null);
  const [parentMap, setParentMap] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    try {
      const r = await parseSpreadsheet(f);
      setResult(r);
      const m: Record<string, string> = {};
      r.parentNames.forEach((n, i) => { m[n] = matchByName(data.parents, n)?.id ?? data.parents[i]?.id ?? ''; });
      setParentMap(m);
    } catch (e: any) { setError(e.message ?? String(e)); }
  }

  async function run() {
    if (!result) return;
    setBusy(true); setError(null);
    try {
      const hh = data.household.id;
      // Create any missing children / categories
      const children = [...data.children];
      for (const n of result.childNames) {
        if (!matchByName(children, n)) {
          const { data: c, error } = await supabase.from('kct_children').insert({ household_id: hh, name: n }).select().single();
          if (error) throw error;
          children.push(c);
        }
      }
      const categories = [...data.categories];
      for (const n of new Set(result.rows.map((r) => r.category).filter(Boolean) as string[])) {
        if (!matchByName(categories, n)) {
          const { data: c, error } = await supabase.from('kct_categories').insert({ household_id: hh, name: n }).select().single();
          if (error) throw error;
          categories.push(c);
        }
      }
      let i = 0;
      for (const r of result.rows) {
        const splits = data.parents.map((p) => {
          const sheetName = Object.keys(parentMap).find((k) => parentMap[k] === p.id);
          return { parent_id: p.id, share_pct: Number(p.default_share_pct), paid: sheetName ? round2(r.paid[sheetName] ?? 0) : 0 };
        });
        await saveExpense({
          household_id: hh,
          child_id: r.childName ? matchByName(children, r.childName)?.id ?? null : null,
          category_id: r.category ? matchByName(categories, r.category)?.id ?? null : null,
          expense_date: r.date, item: r.item, cost: r.cost, notes: null,
        }, splits);
        setProgress(++i);
      }
      onDone();
    } catch (e: any) { setError(e.message ?? String(e)); setBusy(false); }
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal">
        <h2>Import spreadsheet</h2>
        <p className="small muted">Upload an .xlsx laid out like the original Kids Cost Tracker: columns <b>Child, Date, Item, Cost</b> and one <b>"Name Paid"</b> column per parent. "Both" means shared. Each row becomes a new expense, so import a file only once.</p>
        {error && <div className="notice error">{error}</div>}
        <input type="file" accept=".xlsx" onChange={(e) => onFile(e.target.files?.[0])} disabled={busy} />
        {result && (
          <>
            {result.warnings.map((w, i) => <div key={i} className="notice small">{w}</div>)}
            <h3 style={{ fontSize: '1rem', marginTop: '1rem' }}>Match the "Paid" columns to parents</h3>
            <div className="form-grid">
              {result.parentNames.map((n) => (
                <label key={n}>"{n} Paid" →
                  <select value={parentMap[n] ?? ''} onChange={(e) => setParentMap({ ...parentMap, [n]: e.target.value })}>
                    <option value="">(ignore)</option>
                    {data.parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <p className="small">{result.rows.length} expenses, total {money(result.rows.reduce((s, r) => s + r.cost, 0))}.
              {result.childNames.filter((n) => !matchByName(data.children, n)).length > 0 &&
                ` New children will be added: ${result.childNames.filter((n) => !matchByName(data.children, n)).join(', ')}.`}</p>
            <div className="table-wrap" style={{ maxHeight: 240, overflow: 'auto' }}>
              <table className="small">
                <thead><tr><th>Date</th><th>Child</th><th>Item</th><th>Category</th><th className="num">Cost</th></tr></thead>
                <tbody>{result.rows.map((r, i) => (
                  <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.childName ?? 'Shared'}</td><td>{r.item}</td><td className="muted">{r.category}</td><td className="num">{money(r.cost)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
        <div className="actions">
          {busy && <span className="muted small">Imported {progress} of {result?.rows.length}…</span>}
          <span className="spacer" />
          <button onClick={onClose} disabled={busy}>Cancel</button>
          <button className="primary" onClick={run} disabled={!result || busy || result.rows.length === 0}>Import {result?.rows.length ?? ''} expenses</button>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import type { HouseholdData } from '../lib/types';
import { computeBalances, suggestTransfers } from '../lib/balances';
import { fmtDate, money, round2, today } from '../lib/format';
import { supabase } from '../lib/supabase';

export default function SettleUp({ data, reload }: { data: HouseholdData; reload: () => Promise<void> }) {
  const { parents, expenses, settlements, household } = data;
  const balances = computeBalances(parents, expenses, settlements);
  const transfers = suggestTransfers(balances);
  const [from, setFrom] = useState(transfers[0]?.from.id ?? parents[1]?.id ?? '');
  const [to, setTo] = useState(transfers[0]?.to.id ?? parents[0]?.id ?? '');
  const [amount, setAmount] = useState(transfers[0] ? String(transfers[0].amount) : '');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = (id: string) => parents.find((p) => p.id === id)?.name ?? '?';

  async function record(e: React.FormEvent) {
    e.preventDefault();
    if (from === to) { setError('Pick two different parents.'); return; }
    setBusy(true); setError(null);
    const { error } = await supabase.from('kct_settlements').insert({
      household_id: household.id, from_parent_id: from, to_parent_id: to, amount: round2(Number(amount)), paid_on: date, note: note.trim() || null,
    });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setAmount(''); setNote('');
    await reload();
  }

  async function remove(id: string) {
    if (!window.confirm('Delete this payment?')) return;
    const { error } = await supabase.from('kct_settlements').delete().eq('id', id);
    if (error) setError(error.message); else await reload();
  }

  return (
    <>
      <h1 style={{ fontSize: '1.4rem' }}>Settle up</h1>
      {error && <div className="notice error">{error}</div>}
      <div className="grid cols-2">
        <div className="card">
          <h2>Balances</h2>
          <table>
            <thead><tr><th>Parent</th><th className="num">Share</th><th className="num">Paid</th><th className="num">Net</th></tr></thead>
            <tbody>
              {balances.map((b) => (
                <tr key={b.parent.id}>
                  <td>{b.parent.name}</td>
                  <td className="num">{money(b.owed)}</td>
                  <td className="num">{money(b.paid + b.sent - b.received)}</td>
                  <td className={`num ${b.net > 0.005 ? 'pos' : b.net < -0.005 ? 'neg' : ''}`}>{b.net > 0 ? '+' : ''}{money(b.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">"Paid" includes reimbursements. Positive net means that parent is owed money.</p>
          {transfers.length === 0 ? <div className="notice ok">Everyone is square.</div> : transfers.map((t, i) => (
            <div key={i} className="row between notice">
              <span><b>{t.from.name}</b> owes <b>{t.to.name}</b> {money(t.amount)}</span>
              <button className="chip" onClick={() => { setFrom(t.from.id); setTo(t.to.id); setAmount(String(t.amount)); }}>Fill form</button>
            </div>
          ))}
        </div>

        <form className="card" onSubmit={record}>
          <h2>Record a payment</h2>
          <div className="form-grid">
            <label>From<select value={from} onChange={(e) => setFrom(e.target.value)}>{parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>To<select value={to} onChange={(e) => setTo(e.target.value)}>{parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Amount<input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label>Date<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label style={{ gridColumn: '1 / -1' }}>Note<input placeholder="e.g. Venmo" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </div>
          <div className="actions" style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
            <button className="primary" disabled={busy}>Record payment</button>
          </div>
        </form>
      </div>

      <div className="card table-wrap">
        <h2>Payment history</h2>
        {settlements.length === 0 ? <div className="empty">No reimbursements recorded yet.</div> : (
          <table>
            <thead><tr><th>Date</th><th>From</th><th>To</th><th>Note</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {settlements.map((s) => (
                <tr key={s.id}>
                  <td>{fmtDate(s.paid_on)}</td><td>{name(s.from_parent_id)}</td><td>{name(s.to_parent_id)}</td>
                  <td className="muted small">{s.note}</td><td className="num">{money(s.amount)}</td>
                  <td className="num"><button className="link danger small" onClick={() => remove(s.id)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

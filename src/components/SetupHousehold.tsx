import { useState } from 'react';
import { supabase } from '../lib/supabase';

export default function SetupHousehold({ email, onCreated, onCancel }: { email: string; onCreated: (id: string) => void; onCancel?: () => void }) {
  const [name, setName] = useState('Our kids');
  const [parents, setParents] = useState(['', '']);
  const [children, setChildren] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const ps = parents.map((p) => p.trim()).filter(Boolean);
    const cs = children.split(',').map((c) => c.trim()).filter(Boolean);
    const { data, error } = await supabase.rpc('kct_create_household', { p_name: name.trim() || 'Our kids', p_parents: ps, p_children: cs });
    setBusy(false);
    if (error) { setError(error.message); return; }
    onCreated(data as string);
  }

  return (
    <div className="center-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1 style={{ fontSize: '1.3rem' }}>Set up your tracker</h1>
        <p className="muted small">Signed in as {email}. If someone invited you, ask them to add this email under Settings, then reload.</p>
        {error && <div className="notice error">{error}</div>}
        <div className="list-edit">
          <label>Tracker name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>You (parent 1)<input required placeholder="e.g. Eric" value={parents[0]} onChange={(e) => setParents([e.target.value, parents[1]])} /></label>
          <label>Co-parent (parent 2)<input required placeholder="e.g. Lauren" value={parents[1]} onChange={(e) => setParents([parents[0], e.target.value])} /></label>
          <label>Children (comma separated)<input placeholder="e.g. Olivia, Logan" value={children} onChange={(e) => setChildren(e.target.value)} /></label>
          <p className="muted small" style={{ margin: 0 }}>Costs are split 50/50 by default. You can change that and import your spreadsheet later in Settings.</p>
          <div className="row">
            {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
            <span className="spacer" />
            <button className="primary" disabled={busy}>Create tracker</button>
          </div>
        </div>
      </form>
    </div>
  );
}

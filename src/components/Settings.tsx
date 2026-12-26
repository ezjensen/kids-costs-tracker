import { useEffect, useState } from 'react';
import type { HouseholdData, Invite } from '../lib/types';
import { supabase } from '../lib/supabase';
import { today } from '../lib/format';
import ImportDialog from './ImportDialog';

type Props = { data: HouseholdData; reload: () => Promise<void>; refreshHouseholds: () => Promise<void>; userId: string; onNewHousehold: () => void };
type MemberRow = { user_id: string; email: string; role: string };

export default function Settings({ data, reload, refreshHouseholds, userId, onNewHousehold }: Props) {
  const { household, parents, children, categories, role } = data;
  const isOwner = role === 'owner';
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [hhName, setHhName] = useState(household.name);
  const [newChild, setNewChild] = useState('');
  const [newCat, setNewCat] = useState('');
  const [newParent, setNewParent] = useState('');
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');

  const run = async (fn: () => PromiseLike<{ error: any }>, okMsg?: string) => {
    setError(null); setOk(null);
    const { error } = await fn();
    if (error) { setError(error.message); return false; }
    if (okMsg) setOk(okMsg);
    await reload();
    return true;
  };

  const loadPeople = async () => {
    const m = await supabase.rpc('kct_list_members', { hh: household.id });
    if (!m.error) setMembers(m.data ?? []);
    if (isOwner) {
      const i = await supabase.from('kct_invites').select('*').eq('household_id', household.id).is('accepted_at', null).order('created_at');
      if (!i.error) setInvites(i.data ?? []);
    }
  };
  useEffect(() => { loadPeople(); setHhName(household.name); }, [household.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shareTotal = parents.reduce((s, p) => s + Number(p.default_share_pct), 0);

  return (
    <>
      <h1 style={{ fontSize: '1.4rem' }}>Settings</h1>
      {error && <div className="notice error">{error}</div>}
      {ok && <div className="notice ok">{ok}</div>}

      <div className="grid cols-2">
        <div className="card">
          <h2>Tracker</h2>
          <div className="row">
            <input value={hhName} onChange={(e) => setHhName(e.target.value)} disabled={!isOwner} style={{ flex: 1, width: 'auto' }} />
            {isOwner && <button onClick={() => run(() => supabase.from('kct_households').update({ name: hhName.trim() }).eq('id', household.id), 'Saved.').then(refreshHouseholds)}
              disabled={!hhName.trim() || hhName === household.name}>Save</button>}
          </div>
          <label className="check" style={{ marginTop: '1rem' }}>
            <input type="checkbox" checked={household.track_expected} disabled={!isOwner}
              onChange={(e) => { const on = e.target.checked; run(() => supabase.from('kct_households').update({ track_expected: on }).eq('id', household.id), 'Saved.').then((o) => { if (o) refreshHouseholds(); }); }} />
            <span>Track expected and actual amounts
              <span className="muted small" style={{ display: 'block' }}>Adds an expected amount to each expense. You can save an expense before you know the actual amount.{!isOwner && ' Only owners can change this.'}</span>
            </span>
          </label>
          <label className="check" style={{ marginTop: '1rem' }}>
            <input type="checkbox" checked={household.track_recurring} disabled={!isOwner}
              onChange={(e) => { const on = e.target.checked; run(() => supabase.rpc('kct_set_track_recurring', { hh: household.id, p_on: on, p_today: today() }), 'Saved.').then((o) => { if (o) refreshHouseholds(); }); }} />
            <span>Allow recurring expenses
              <span className="muted small" style={{ display: 'block' }}>Lets you mark an expense as recurring, so it's added again on each due date. Turning this off stops new ones and keeps the expenses already added.{!isOwner && ' Only owners can change this.'}</span>
            </span>
          </label>
          <div className="row" style={{ marginTop: '1rem' }}>
            <button className="primary" onClick={() => setImporting(true)}>Import spreadsheet…</button>
            <button onClick={onNewHousehold}>New tracker</button>
          </div>
        </div>

        <div className="card">
          <h2>Parents and default split</h2>
          <div className="list-edit">
            {parents.map((p) => (
              <ParentRow key={p.id} name={p.name} share={Number(p.default_share_pct)}
                onSave={(name, share) => run(() => supabase.from('kct_parents').update({ name, default_share_pct: share }).eq('id', p.id), 'Saved.')}
                onDelete={() => window.confirm(`Remove ${p.name}? Their splits and payments will be deleted too.`) && run(() => supabase.from('kct_parents').delete().eq('id', p.id))} />
            ))}
          </div>
          {Math.abs(shareTotal - 100) > 0.05 && <div className="notice small" style={{ marginTop: '.5rem' }}>Default shares add up to {shareTotal}%, not 100%.</div>}
          <form className="row" style={{ marginTop: '.75rem' }} onSubmit={(e) => { e.preventDefault(); run(() => supabase.from('kct_parents').insert({ household_id: household.id, name: newParent.trim(), default_share_pct: 0, sort_order: parents.length + 1 })).then((o) => o && setNewParent('')); }}>
            <input placeholder="Add parent" value={newParent} onChange={(e) => setNewParent(e.target.value)} style={{ flex: 1, width: 'auto' }} />
            <button disabled={!newParent.trim()}>Add</button>
          </form>
          <p className="small muted">Default split applies to new expenses. You can override it on each expense.</p>
        </div>

        <div className="card">
          <h2>Children</h2>
          <div className="list-edit">
            {children.map((c) => (
              <NameRow key={c.id} name={c.name} archived={c.archived}
                onSave={(name) => run(() => supabase.from('kct_children').update({ name }).eq('id', c.id), 'Saved.')}
                onArchive={() => run(() => supabase.from('kct_children').update({ archived: !c.archived }).eq('id', c.id))} />
            ))}
          </div>
          <form className="row" style={{ marginTop: '.75rem' }} onSubmit={(e) => { e.preventDefault(); run(() => supabase.from('kct_children').insert({ household_id: household.id, name: newChild.trim() })).then((o) => o && setNewChild('')); }}>
            <input placeholder="Add child" value={newChild} onChange={(e) => setNewChild(e.target.value)} style={{ flex: 1, width: 'auto' }} />
            <button disabled={!newChild.trim()}>Add</button>
          </form>
        </div>

        <div className="card">
          <h2>Categories</h2>
          <div className="row">
            {categories.map((c) => (
              <span key={c.id} className="badge">{c.name}{' '}
                <button className="link small" title="Delete" onClick={() => window.confirm(`Delete category "${c.name}"? Expenses keep their data but become uncategorized.`) && run(() => supabase.from('kct_categories').delete().eq('id', c.id))}>×</button>
              </span>
            ))}
          </div>
          <form className="row" style={{ marginTop: '.75rem' }} onSubmit={(e) => { e.preventDefault(); run(() => supabase.from('kct_categories').insert({ household_id: household.id, name: newCat.trim() })).then((o) => o && setNewCat('')); }}>
            <input placeholder="Add category" value={newCat} onChange={(e) => setNewCat(e.target.value)} style={{ flex: 1, width: 'auto' }} />
            <button disabled={!newCat.trim()}>Add</button>
          </form>
        </div>

        <div className="card">
          <h2>Who can access this tracker</h2>
          <table className="small"><tbody>
            {members.map((m) => (
              <tr key={m.user_id}>
                <td>{m.email}{m.user_id === userId && <span className="muted"> (you)</span>}</td>
                <td><span className="badge gray">{m.role}</span></td>
                <td className="num">{(isOwner || m.user_id === userId) && members.length > 1 &&
                  <button className="link danger" onClick={() => window.confirm(m.user_id === userId ? 'Leave this tracker?' : `Remove ${m.email}?`) &&
                    run(() => supabase.from('kct_members').delete().eq('household_id', household.id).eq('user_id', m.user_id))
                      .then(() => (m.user_id === userId ? refreshHouseholds() : loadPeople()))}>{m.user_id === userId ? 'Leave' : 'Remove'}</button>}</td>
              </tr>
            ))}
            {invites.map((i) => (
              <tr key={i.id}>
                <td>{i.email}</td><td><span className="badge warn">invited</span></td>
                <td className="num"><button className="link danger" onClick={() => run(() => supabase.from('kct_invites').delete().eq('id', i.id)).then(loadPeople)}>Cancel</button></td>
              </tr>
            ))}
          </tbody></table>
          {isOwner ? (
            <form className="row" style={{ marginTop: '.75rem' }} onSubmit={(e) => {
              e.preventDefault();
              run(() => supabase.from('kct_invites').insert({ household_id: household.id, email: inviteEmail.trim().toLowerCase() }),
                `Invited ${inviteEmail.trim()}. Send them the app link; they get access when they sign in with that email.`)
                .then((o) => { if (o) { setInviteEmail(''); loadPeople(); } });
            }}>
              <input type="email" placeholder="co-parent@email.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} style={{ flex: 1, width: 'auto' }} />
              <button disabled={!inviteEmail.trim()}>Invite</button>
            </form>
          ) : <p className="small muted">Only owners can invite people.</p>}
        </div>
      </div>

      {importing && <ImportDialog data={data} onClose={() => setImporting(false)}
        onDone={async () => { setImporting(false); setOk('Import complete.'); await reload(); }} />}
    </>
  );
}

function ParentRow({ name, share, onSave, onDelete }: { name: string; share: number; onSave: (n: string, s: number) => void; onDelete: () => void }) {
  const [n, setN] = useState(name);
  const [s, setS] = useState(String(share));
  useEffect(() => { setN(name); setS(String(share)); }, [name, share]);
  const dirty = n !== name || Number(s) !== share;
  return (
    <div className="row">
      <input value={n} onChange={(e) => setN(e.target.value)} style={{ flex: 1, width: 'auto' }} />
      <input type="number" min="0" max="100" step="0.01" value={s} onChange={(e) => setS(e.target.value)} style={{ width: 80 }} /><span className="muted">%</span>
      <button disabled={!dirty || !n.trim()} onClick={() => onSave(n.trim(), Number(s) || 0)}>Save</button>
      <button className="link danger small" onClick={onDelete}>Remove</button>
    </div>
  );
}

function NameRow({ name, archived, onSave, onArchive }: { name: string; archived: boolean; onSave: (n: string) => void; onArchive: () => void }) {
  const [n, setN] = useState(name);
  useEffect(() => setN(name), [name]);
  return (
    <div className="item">
      <input value={n} onChange={(e) => setN(e.target.value)} style={archived ? { opacity: .6 } : undefined} />
      <button disabled={n === name || !n.trim()} onClick={() => onSave(n.trim())}>Save</button>
      <button className="link small" onClick={onArchive}>{archived ? 'Unarchive' : 'Archive'}</button>
    </div>
  );
}

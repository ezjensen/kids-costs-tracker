import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { configError, supabase } from './lib/supabase';
import { listHouseholds, loadHousehold } from './lib/data';
import type { Household, HouseholdData, Member } from './lib/types';
import AuthScreen from './components/AuthScreen';
import SetupHousehold from './components/SetupHousehold';
import Dashboard from './components/Dashboard';
import Expenses from './components/Expenses';
import SettleUp from './components/SettleUp';
import Settings from './components/Settings';

const TABS = ['dashboard', 'expenses', 'settle', 'settings'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = { dashboard: 'Dashboard', expenses: 'Expenses', settle: 'Settle up', settings: 'Settings' };
const tabFromHash = (): Tab => {
  const h = window.location.hash.replace('#', '') as Tab;
  return TABS.includes(h) ? h : 'dashboard';
};
const LAST_HH = 'kct:lastHousehold';

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [households, setHouseholds] = useState<{ household: Household; role: Member['role'] }[] | null>(null);
  const [current, setCurrent] = useState<string | null>(localStorage.getItem(LAST_HH));
  const [data, setData] = useState<HouseholdData | null>(null);
  const [tab, setTab] = useState<Tab>(tabFromHash());
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => { sub.subscription.unsubscribe(); window.removeEventListener('hashchange', onHash); };
  }, []);

  const userId = session?.user.id;
  const refreshHouseholds = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await listHouseholds(userId);
      setHouseholds(list);
      setCurrent((c) => (c && list.some((h) => h.household.id === c) ? c : list[0]?.household.id ?? null));
    } catch (e: any) { setError(e.message ?? String(e)); }
  }, [userId]);

  useEffect(() => { if (userId) refreshHouseholds(); else { setHouseholds(null); setData(null); } }, [userId, refreshHouseholds]);

  const reload = useCallback(async () => {
    const entry = households?.find((h) => h.household.id === current);
    if (!entry) { setData(null); return; }
    try {
      const loaded = await loadHousehold(entry.household, entry.role);
      setData(loaded);
      setError(loaded.warning ?? null);
    } catch (e: any) { setError(e.message ?? String(e)); }
  }, [households, current]);

  useEffect(() => { if (current) localStorage.setItem(LAST_HH, current); reload(); }, [current, reload]);

  const go = (t: Tab) => { window.location.hash = t; setTab(t); };

  if (configError) return <div className="center-page"><div className="card notice error">{configError}</div></div>;
  if (session === undefined) return <div className="center-page muted">Loading…</div>;
  if (!session) return <AuthScreen />;
  if (households === null) return <div className="center-page muted">{error ?? 'Loading…'}</div>;
  if (households.length === 0 || creating)
    return <SetupHousehold
      email={session.user.email ?? ''}
      onCancel={households.length ? () => setCreating(false) : undefined}
      onCreated={async (id) => { setCreating(false); setCurrent(id); await refreshHouseholds(); }} />;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand"><span className="logo">$</span><span>Kids Costs</span></div>
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => go(t)}>{TAB_LABELS[t]}</button>
            ))}
          </nav>
          {households.length > 1 && (
            <select style={{ width: 'auto' }} value={current ?? ''} onChange={(e) => setCurrent(e.target.value)}>
              {households.map((h) => <option key={h.household.id} value={h.household.id}>{h.household.name}</option>)}
            </select>
          )}
          <button className="link small" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </header>
      <main>
        {error && <div className="notice error">{error}</div>}
        {!data ? <div className="muted">Loading…</div> : (
          <>
            {tab === 'dashboard' && <Dashboard data={data} onNavigate={go} />}
            {tab === 'expenses' && <Expenses data={data} reload={reload} />}
            {tab === 'settle' && <SettleUp data={data} reload={reload} />}
            {tab === 'settings' && <Settings data={data} reload={reload} refreshHouseholds={refreshHouseholds}
              userId={session.user.id} onNewHousehold={() => setCreating(true)} />}
          </>
        )}
      </main>
    </>
  );
}

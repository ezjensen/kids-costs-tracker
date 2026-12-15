import { useState } from 'react';
import { supabase } from '../lib/supabase';

export default function AuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'magic' | 'password' | 'signup'>('magic');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const redirect = window.location.origin + window.location.pathname;
    try {
      if (mode === 'magic') {
        const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        setMsg({ kind: 'ok', text: 'Check your email for a sign-in link.' });
      } else if (mode === 'password') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        if (!data.session) setMsg({ kind: 'ok', text: 'Account created. Check your email to confirm it.' });
      }
    } catch (err: any) {
      setMsg({ kind: 'error', text: err.message ?? String(err) });
    } finally { setBusy(false); }
  }

  return (
    <div className="center-page">
      <form className="card auth-card" onSubmit={submit}>
        <div className="brand" style={{ marginBottom: '1rem' }}><span className="logo">$</span><h1 style={{ margin: 0, fontSize: '1.3rem' }}>Kids Costs Tracker</h1></div>
        <p className="muted small">Track shared kids' expenses and who owes what.</p>
        {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}
        <div className="list-edit">
          <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {mode !== 'magic' && (
            <label>Password<input type="password" required minLength={8} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          )}
          <button className="primary" disabled={busy}>
            {mode === 'magic' ? 'Email me a sign-in link' : mode === 'password' ? 'Sign in' : 'Create account'}
          </button>
        </div>
        <div className="row small" style={{ marginTop: '1rem', justifyContent: 'center' }}>
          {mode !== 'magic' && <button type="button" className="link" onClick={() => setMode('magic')}>Use a magic link</button>}
          {mode !== 'password' && <button type="button" className="link" onClick={() => setMode('password')}>Sign in with password</button>}
          {mode !== 'signup' && <button type="button" className="link" onClick={() => setMode('signup')}>Create account</button>}
        </div>
      </form>
    </div>
  );
}

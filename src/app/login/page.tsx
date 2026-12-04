'use client';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';

/** Accesso senza password: link via email (una volta sola sul telefono, poi la sessione resta). */
export default function Login() {
  const [email, setEmail] = useState(''); const [msg, setMsg] = useState('');
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) { setMsg('Versione di prova: non serve accedere.'); return; }
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin, shouldCreateUser: false } });
    setMsg(error ? 'Accesso non riuscito: controlla l\'indirizzo.' : 'Ti ho mandato un link: aprilo da questo telefono.');
  }
  return (
    <main><form className="card" onSubmit={go}>
      <h1 style={{ fontSize: '1.2rem', marginTop: 0 }}>Accedi</h1>
      <label>Email <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" style={{ width: '100%', padding: 10 }} /></label>
      <button className="btn primary" style={{ marginTop: 12, width: '100%' }}>Mandami il link</button>
      <p className="muted" role="status">{msg}</p>
    </form></main>
  );
}

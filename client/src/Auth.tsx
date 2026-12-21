import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { Me } from './api';
import { Hero } from './Hero';

export function Auth({ onLogin }: { onLogin: (m: Me) => void }) {
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try {
      const me = await api<Me>('POST', signup ? '/api/register' : '/api/login', { email: f.get('email'), password: f.get('password'), name: f.get('name') });
      onLogin(me);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="parchment-page">
      <Hero />
      <form className="auth card-light" onSubmit={submit}>
        <div className="tabs2">
          <button type="button" className={!signup ? 'on' : ''} onClick={() => setSignup(false)}>Anmelden</button>
          <button type="button" className={signup ? 'on' : ''} onClick={() => setSignup(true)}>Konto erstellen</button>
        </div>
        {signup && <label>Spielername<input name="name" required minLength={2} maxLength={40} autoComplete="nickname" placeholder="So sehen dich deine Freunde" /></label>}
        <label>E-Mail<input name="email" type="email" required autoComplete="email" placeholder="name@beispiel.ch" /></label>
        <label>Passwort<input name="password" type="password" required minLength={10} autoComplete={signup ? 'new-password' : 'current-password'} placeholder="Mindestens 10 Zeichen" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn-brown" disabled={busy}>{busy ? 'Einen Moment …' : signup ? 'Konto erstellen' : 'Anmelden'}</button>
        <p className="fine">Mit dem Konto gibst du nur E-Mail und Spielernamen an. Die E-Mail sieht niemand ausser dir.</p>
      </form>
    </div>
  );
}

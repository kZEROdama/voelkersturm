import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { FriendsData } from './api';

/** Friend list with requests and the player's own friend code. */
export function Friends({ data, reload, onJoin }: { data: FriendsData | null; reload: () => void; onJoin: (w: { id: number; name: string }) => void }) {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  async function call(url: string, body: unknown, after?: (r: { text?: string }) => void) {
    setBusy(true); setMsg(null);
    try { const r = await api<{ text?: string }>('POST', url, body); after?.(r); if (r.text) setMsg({ text: r.text }); reload(); }
    catch (e) { setMsg({ text: (e as Error).message, bad: true }); } finally { setBusy(false); }
  }
  const add = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget; const code = new FormData(form).get('code'); call('/api/friends', { code }, () => form.reset()); };
  if (!data) return null;
  const incoming = data.friends.filter(f => f.status === 'anfrage');
  const sent = data.friends.filter(f => f.status === 'gesendet');
  const friends = data.friends.filter(f => f.status === 'freund');
  return (
    <>
      {data.invites.length > 0 && (
        <section className="card-light">
          <h2 className="serif">Einladungen</h2>
          {data.invites.map(i => (
            <div key={i.worldId} className="world-item">
              <div><b>{i.worldName}</b></div>
              <div className="fine">{i.fromName} lädt dich ein.</div>
              <div className="row-end">
                <button className="btn-ghost small" disabled={busy} onClick={() => call(`/api/invites/${i.worldId}/decline`, {})}>Ablehnen</button>
                <button className="btn-brown small" onClick={() => onJoin({ id: i.worldId, name: i.worldName })}>Beitreten</button>
              </div>
            </div>
          ))}
        </section>
      )}
      <section className="card-light">
        <h2 className="serif">Freunde</h2>
        <p className="fine">Dein Freundescode: <b className="code">{data.code}</b>. Gib ihn Freunden, damit sie dich hinzufügen können.</p>
        <form onSubmit={add} className="recruit">
          <input name="code" required maxLength={190} placeholder="Freundescode oder E-Mail" aria-label="Freundescode oder E-Mail" autoComplete="off" />
          <button className="btn-brown small" disabled={busy}>Hinzufügen</button>
        </form>
        {msg && <p className={msg.bad ? 'error' : 'fine'} role="status">{msg.text}</p>}
        {incoming.map(f => (
          <div key={f.id} className="friend-row"><span><b>{f.name}</b> möchte dein Freund sein</span>
            <span><button className="btn-ghost small" disabled={busy} onClick={() => call('/api/friends/remove', { id: f.id })}>Ablehnen</button> <button className="btn-brown small" disabled={busy} onClick={() => call('/api/friends', { code: `${f.name}#${f.id}` })}>Annehmen</button></span></div>
        ))}
        {friends.map(f => (
          <div key={f.id} className="friend-row"><span>👤 {f.name}</span><button className="btn-ghost small" disabled={busy} onClick={() => { if (confirm(`${f.name} aus der Freundesliste entfernen?`)) call('/api/friends/remove', { id: f.id }); }}>Entfernen</button></div>
        ))}
        {sent.map(f => (
          <div key={f.id} className="friend-row"><span className="fine">{f.name} · Anfrage gesendet</span><button className="btn-ghost small" disabled={busy} onClick={() => call('/api/friends/remove', { id: f.id })}>Zurückziehen</button></div>
        ))}
        {!data.friends.length && <p className="fine">Noch keine Freunde. Füge jemanden mit seinem Freundescode hinzu.</p>}
      </section>
    </>
  );
}

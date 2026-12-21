import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { ChatMsg, View } from './api';
import { MAX_ALLIANCE } from '../../shared/rules';
import { clock } from './util';

export function AllianceChat({ view, worldId, post }: { view: View; worldId: number; post: (url: string, body?: unknown) => Promise<boolean> }) {
  const me = view.me;
  const mine = view.alliances.find(a => a.id === me?.alliance) ?? null;
  const invites = view.alliances.filter(a => me && a.invites.includes(me.id));
  const name = (pid: string) => view.players.find(p => p.id === pid)?.realm ?? '?';
  const locked = view.world.allianceLocked;
  return (
    <div className="realm">
      <section className="panel">
        <h2 className="serif">{mine ? `Allianz ${mine.name}` : 'Allianz'}</h2>
        <p className={locked ? 'banner small' : 'fine'}>{locked ? '🔒 Die Allianzen sind fest: kein Austritt, kein Wechsel, keine Einladungen.' : `Bis Runde ${view.world.lockRound} muss jeder einer Allianz beitreten. Wer dann allein ist, kommt in die kleinste Allianz. Höchstens ${MAX_ALLIANCE} Reiche pro Allianz.`}</p>
        {mine ? (
          <>
            <ul>{mine.members.map(m => <li key={m}>{name(m)}{m === me?.id ? ' (du)' : ''}</li>)}</ul>
            {mine.invites.length > 0 && <p className="fine">Eingeladen: {mine.invites.map(name).join(', ')}</p>}
            {!locked && <>
              <h3>Einladen</h3>
              <div className="pills">{view.players.filter(p => !p.alliance && !p.out && p.id !== me?.id && !mine.invites.includes(p.id)).map(p => <button key={p.id} onClick={() => post('alliance', { type: 'invite', target: p.id })}>+ {p.realm}</button>)}</div>
              <button className="btn-ghost-dark" onClick={() => post('alliance', { type: 'leave' })}>Allianz verlassen</button>
            </>}
          </>
        ) : me && !locked ? (
          <>
            {invites.map(a => <div key={a.id} className="armyrow"><span>Einladung von {a.name} ({a.members.map(name).join(', ')})</span><button className="btn-gold" onClick={() => post('alliance', { type: 'accept', alliance: a.id })}>Annehmen</button></div>)}
            <form onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); post('alliance', { type: 'create', name: new FormData(e.currentTarget).get('name') }); }} className="recruit">
              <input name="name" required minLength={3} maxLength={30} placeholder="Name der neuen Allianz" />
              <button className="btn-gold">Gründen</button>
            </form>
          </>
        ) : null}
        <p className="fine">Eine Allianz schützt nicht: Jeder kann jeden angreifen, auch Mitglieder. Vorteile sind der Allianz-Chat, die gemeinsame Sicht auf die Karte und die Allianz-Missionen.</p>
        <h3>Alle Allianzen</h3>
        <ul>{view.alliances.map(a => <li key={a.id}><b>{a.name}</b>: {a.members.map(name).join(', ')}</li>)}</ul>
      </section>
      <Chat view={view} worldId={worldId} channels={[['welt', 'Welt'], ...(mine ? [[mine.id, mine.name] as [string, string]] : [])]} />
    </div>
  );
}

function Chat({ view, worldId, channels }: { view: View; worldId: number; channels: [string, string][] }) {
  const [ch, setCh] = useState(channels[0][0]);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  useEffect(() => {
    setMsgs([]); last.current = 0;
    const load = () => api<ChatMsg[]>('GET', `/api/worlds/${worldId}/chat?channel=${encodeURIComponent(ch)}&since=${last.current}`).then(m => { if (m.length) { last.current = m[m.length - 1].id; setMsgs(o => [...o, ...m].slice(-200)); } }).catch(() => {});
    load(); const t = setInterval(load, 4000); return () => clearInterval(t);
  }, [ch, worldId]);
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [msgs]);
  const color = (pid: string) => view.players.find(p => p.id === pid)?.color ?? '#9fb0c0';
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = e.currentTarget; const text = String(new FormData(f).get('text') || '').trim(); if (!text) return;
    try { const m = await api<ChatMsg>('POST', `/api/worlds/${worldId}/chat`, { channel: ch, text }); f.reset(); setError(''); last.current = Math.max(last.current, m.id); setMsgs(o => [...o, m]); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <section className="panel chat">
      <div className="tabs small">{channels.map(([id, label]) => <button key={id} className={ch === id ? 'on' : ''} onClick={() => setCh(id)}>{label}</button>)}</div>
      <div className="msgs" ref={box}>
        {!msgs.length && <p className="fine">Noch keine Nachrichten.</p>}
        {msgs.map(m => <div key={m.id} className={'msg' + (m.playerId === view.me?.id ? ' mine' : '')}><b style={{ color: color(m.playerId) }}>{m.realm}</b> <span className="fine">{clock(m.at)}</span><div>{m.text}</div></div>)}
      </div>
      <form onSubmit={send} className="recruit"><input name="text" maxLength={500} placeholder={ch === 'welt' ? 'Nachricht an die ganze Welt …' : 'Nachricht an deine Allianz …'} autoComplete="off" /><button className="btn-gold">Senden</button></form>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

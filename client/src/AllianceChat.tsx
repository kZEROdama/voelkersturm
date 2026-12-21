import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { ChatMsg, View } from './api';
import { CART_BONUS, CART_MAX_ROUND, CART_ROUNDS, CART_SIZE, MAX_ALLIANCE, RES, RES_ICON, RES_LABEL } from '../../shared/rules';
import type { Res } from '../../shared/rules';
import { clock, fmt } from './util';

export function AllianceChat({ view, worldId, post }: { view: View; worldId: number; post: (url: string, body?: unknown) => Promise<boolean> }) {
  const me = view.me;
  const mine = view.alliances.find(a => a.id === me?.alliance) ?? null;
  const invites = view.alliances.filter(a => me && a.invites.includes(me.id));
  const name = (pid: string) => view.players.find(p => p.id === pid)?.realm ?? '?';
  const locked = view.world.allianceLocked;
  return (
    <div className="realm">
      <section className="panel">
        <h2 className="serif">{mine ? `Allianz ${mine.name}` : 'Keine Allianz'}{locked ? ' · 🔒' : ''}</h2>
        <p className={locked ? 'banner small' : 'fine'}>{locked ? `🔒 Allianzphase vorbei: Seit Runde ${view.world.lockRound} sind alle Allianzen fest. Kein Austritt, kein Wechsel, keine Einladungen.` : `Allianzphase läuft noch bis Runde ${view.world.lockRound}. Wer dann allein ist, kommt automatisch in die kleinste Allianz. Höchstens ${MAX_ALLIANCE} Reiche pro Allianz.`}</p>
        {mine ? (
          <>
            <ul>{mine.members.map(m => <li key={m}>{name(m)}{m === me?.id ? ' (du)' : ''}</li>)}</ul>
            {mine.invites.length > 0 && <p className="fine">Eingeladen, wartet auf Annahme: {mine.invites.map(name).join(', ')}</p>}
            {!locked && <>
              <h3>Spieler einladen</h3>
              <div className="pills">{view.players.filter(p => !p.alliance && !p.out && p.id !== me?.id && !mine.invites.includes(p.id)).map(p => <button key={p.id} onClick={() => post('alliance', { type: 'invite', target: p.id })}>+ {p.realm}{p.cpu ? ' 🤖' : ''}</button>)}</div>
              {mine.members.length + mine.invites.length >= MAX_ALLIANCE && <p className="fine">Die Allianz ist voll.</p>}
              <button className="btn-ghost-dark" onClick={() => post('alliance', { type: 'leave' })}>Allianz verlassen</button>
            </>}
          </>
        ) : me && !locked ? (
          <>
            {invites.map(a => <div key={a.id} className="armyrow"><span>Einladung: <b>{a.name}</b> ({a.members.map(name).join(', ')})</span><span><button className="btn-ghost-dark" onClick={() => post('alliance', { type: 'decline', alliance: a.id })}>Ablehnen</button> <button className="btn-gold" onClick={() => post('alliance', { type: 'accept', alliance: a.id })}>Annehmen</button></span></div>)}
            <p className="fine">Gründe eine eigene Allianz und lade andere ein. Computergegner nehmen Einladungen in der nächsten Runde an, solange Platz ist.</p>
            <form onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); post('alliance', { type: 'create', name: new FormData(e.currentTarget).get('name') }); }} className="recruit">
              <input name="name" required minLength={3} maxLength={30} placeholder="Name der neuen Allianz" />
              <button className="btn-gold">Allianz gründen</button>
            </form>
          </>
        ) : null}
        <p className="fine"><b>So einfach ist eine Allianz:</b> Gründen, einladen, die Eingeladenen nehmen an. Eine Allianz schützt nicht: Jeder kann jederzeit jeden angreifen, auch Mitglieder. Verrat ist erlaubt, wird aber in der Weltchronik festgehalten. Karten werden nicht geteilt. Die Vorteile sind der Allianz-Chat, Handelskarren und die Allianz-Missionen.</p>
        <h3>Andere Allianzen</h3>
        {view.alliances.filter(a => a.id !== mine?.id).length ? <ul>{view.alliances.filter(a => a.id !== mine?.id).map(a => <li key={a.id}><b>{a.name}</b>: {a.members.map(name).join(', ')}</li>)}</ul> : <p className="fine">Noch keine.</p>}
      </section>
      {mine && me && <Carts view={view} post={post} members={mine.members.filter(m => m !== me.id)} name={name} />}
      <Chat view={view} worldId={worldId} />
    </div>
  );
}

/** Trade carts: own resources to an alliance member, +15 % on arrival. */
function Carts({ view, post, members, name }: { view: View; post: (url: string, body?: unknown) => Promise<boolean>; members: string[]; name: (pid: string) => string }) {
  const me = view.me!;
  const [to, setTo] = useState(members[0] ?? '');
  const [res, setRes] = useState<Res>('holz');
  const [n, setN] = useState(500);
  const send = () => post('order', { type: 'cart', to, res, n });
  return (
    <section className="panel">
      <h2 className="serif">Handelskarren · Allianz-Handel</h2>
      <p className="fine">Schick Rohstoffe direkt an ein Allianzmitglied. Keine Marktgebühr, beim Empfänger kommen {CART_BONUS * 100} % mehr an, nach {CART_ROUNDS} Runden. Höchstens {fmt(CART_MAX_ROUND)} Einheiten pro Runde, jeder Karren trägt {CART_SIZE}.</p>
      {!members.length ? <p className="fine">Lade zuerst jemanden in die Allianz ein.</p> : <>
        <h3>An wen?</h3>
        <div className="pills">{members.map(m => <button key={m} className={to === m ? 'on' : ''} onClick={() => setTo(m)}>{name(m)}</button>)}</div>
        <h3>Welche Ware?</h3>
        <div className="pills">{RES.map(k => <button key={k} className={res === k ? 'on' : ''} onClick={() => setRes(k)}>{RES_ICON[k]} {RES_LABEL[k]} · {fmt(me.stock[k])}</button>)}</div>
        <h3>Menge</h3>
        <div className="pills">{[250, 500, 1000, 2000].map(v => <button key={v} className={n === v ? 'on' : ''} onClick={() => setN(v)}>{fmt(v)}</button>)}</div>
        <button className="btn-gold" disabled={!to} onClick={send}>{Math.ceil(n / CART_SIZE)} {Math.ceil(n / CART_SIZE) === 1 ? 'Karren' : 'Karren'} losschicken · kommt mit {fmt(Math.round(n * (1 + CART_BONUS)))} an</button>
      </>}
      {view.carts.length > 0 && <><h3>Karren unterwegs</h3>{view.carts.map(c => <div key={c.id} className="fine">🛒 {fmt(c.n)} {RES_LABEL[c.res]} · {name(c.from)} → {name(c.to)} · noch {c.left} {c.left === 1 ? 'Runde' : 'Runden'}</div>)}</>}
    </section>
  );
}

/** Chat with tabs: world, own alliance and private chats with single realms. */
export function Chat({ view, worldId, compact }: { view: View; worldId: number; compact?: boolean }) {
  const me = view.me;
  const mine = view.alliances.find(a => a.id === me?.alliance) ?? null;
  const others = view.players.filter(p => p.id !== me?.id && !p.cpu);
  const [ch, setCh] = useState('welt');
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  const dm = (pid: string) => 'dm:' + [me!.id, pid].sort().join(':');
  useEffect(() => {
    setMsgs([]); last.current = 0;
    const load = () => api<ChatMsg[]>('GET', `/api/worlds/${worldId}/chat?channel=${encodeURIComponent(ch)}&since=${last.current}`).then(m => { if (m.length) { last.current = m[m.length - 1].id; setMsgs(o => [...o, ...m].slice(-200)); } }).catch(() => {});
    load(); const t = setInterval(load, 4000); return () => clearInterval(t);
  }, [ch, worldId]);
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [msgs]);
  const color = (pid: string) => view.players.find(p => p.id === pid)?.color ?? '#9fb0c0';
  const partner = ch.startsWith('dm:') ? view.players.find(p => p.id !== me?.id && ch.split(':').includes(p.id)) : null;
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = e.currentTarget; const text = String(new FormData(f).get('text') || '').trim(); if (!text) return;
    try { const m = await api<ChatMsg>('POST', `/api/worlds/${worldId}/chat`, { channel: ch, text }); f.reset(); setError(''); last.current = Math.max(last.current, m.id); setMsgs(o => [...o, m]); }
    catch (err) { setError((err as Error).message); }
  }
  if (!me) return null;
  return (
    <section className={compact ? 'chat compact' : 'panel chat'}>
      <div className="tabs small">
        <button className={ch === 'welt' ? 'on' : ''} onClick={() => setCh('welt')}>Welt</button>
        {mine && <button className={ch === mine.id ? 'on' : ''} onClick={() => setCh(mine.id)}>{mine.name}</button>}
        {others.length > 0 && <select value={partner?.id ?? ''} onChange={e => e.target.value && setCh(dm(e.target.value))} aria-label="Privat-Chat">
          <option value="">Privat …</option>
          {others.map(p => <option key={p.id} value={p.id}>{p.realm}</option>)}
        </select>}
      </div>
      {!compact && <p className="fine">{ch === 'welt' ? 'Alle Spieler dieser Welt lesen mit.' : partner ? `Nur du und ${partner.realm}.` : `Nur für Mitglieder von ${mine?.name}.`}</p>}
      <div className="msgs" ref={box}>
        {!msgs.length && <p className="fine">Noch keine Nachrichten.</p>}
        {msgs.map(m => <div key={m.id} className={'msg' + (m.playerId === me.id ? ' mine' : '')}><b style={{ color: color(m.playerId) }}>{m.realm}</b> <span className="fine">{clock(m.at)}</span><div>{m.text}</div></div>)}
      </div>
      <form onSubmit={send} className="recruit"><input name="text" maxLength={500} placeholder={ch === 'welt' ? 'Nachricht an die ganze Welt …' : partner ? `Nachricht an ${partner.realm} …` : `Nachricht an ${mine?.name} …`} autoComplete="off" /><button className="btn-gold">Senden</button></form>
      {error && <p className="error">{error}</p>}
      {!compact && <p className="fine">Spamschutz: höchstens 1 Nachricht alle 5 Sekunden.</p>}
    </section>
  );
}

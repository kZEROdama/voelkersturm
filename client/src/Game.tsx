import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { FriendsData, Me, View } from './api';
import { MapView } from './MapView';
import { TerritoryPanel } from './TerritoryPanel';
import { Realm } from './Realm';
import { Market } from './Market';
import { CityActions, CityStrip } from './CityStrip';
import { HarbourPanel } from './Harbour';
import { KingDrop } from './KingDrop';
import { AllianceChat, Chat } from './AllianceChat';
import { MAP } from '../../shared/map';
import { CPU_LEVEL, MISSIONS, MODE, RES, RES_ICON, RES_LABEL, ROMAN, STAGE_NAMES, WONDERS, WONDER_GOAL } from '../../shared/rules';
import type { CpuLevel, MissionType } from '../../shared/rules';
import type { Order } from '../../shared/types';
import { clock, countdown, fmt } from './util';

type Tab = 'karte' | 'reich' | 'markt' | 'allianz' | 'chronik' | 'rangliste';

export function Game({ id, me, onBack }: { id: number; me: Me; onBack: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [tab, setTab] = useState<Tab>('karte');
  const [sel, setSel] = useState<string | null>(null);
  const [harbour, setHarbour] = useState<string | null>(null);
  // the draw shows once per world and browser, for a fresh start (or a late join)
  const [dropDone, setDropDone] = useState(() => localStorage.getItem('vs-drop-' + id) === '1');
  const endDrop = () => { localStorage.setItem('vs-drop-' + id, '1'); setDropDone(true); };
  const [moveFrom, setMoveFrom] = useState<string | null>(null);
  const [rankOpen, setRankOpen] = useState(true);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const show = (tid: string) => { setSel(tid); setTab('karte'); setFocus(f => ({ id: tid, n: (f?.n ?? 0) + 1 })); };
  const [chatOpen, setChatOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [numbers, setNumbersRaw] = useState(() => localStorage.getItem('vs-map-numbers') !== '0');
  const [troopsOn, setTroopsRaw] = useState(() => localStorage.getItem('vs-map-troops') !== '0');
  const setNumbers = (on: boolean) => { setNumbersRaw(on); localStorage.setItem('vs-map-numbers', on ? '1' : '0'); };
  const setTroopsOn = (on: boolean) => { setTroopsRaw(on); localStorage.setItem('vs-map-troops', on ? '1' : '0'); };
  const [now, setNow] = useState(Date.now());
  const skew = useRef(0);

  const load = useCallback(() => api<View>('GET', `/api/worlds/${id}`).then(v => { skew.current = v.serverTime - Date.now(); setView(v); setError(''); }).catch(e => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const fast = view?.world.mode !== 'normal' || view?.world.status === 'lobby';
    const t = setInterval(load, view?.world.mode === 'live' ? 4000 : fast ? 5000 : 20000);
    return () => clearInterval(t);
  }, [load, view?.world.mode, view?.world.status]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (view && view.world.status === 'running' && (view.world.roundEndsAt - (now + skew.current) < -1500 || (view.world.payoutAt && view.world.payoutAt - (now + skew.current) < -1500))) load(); }, [now]); // round over: fetch the new one
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); }, [toast]);

  const post = async (url: string, body?: unknown) => {
    try { const r = await api<{ text?: string; view: View }>('POST', `/api/worlds/${id}/${url}`, body); setView(r.view); if (r.text) setToast({ text: r.text }); return true; }
    catch (e) { setToast({ text: (e as Error).message, bad: true }); return false; }
  };
  const send = (o: Order) => post('order', o);
  const surrender = () => { if (confirm('Wirklich aufgeben? Dein Land wird neutral und du scheidest aus. Du kannst danach weiter zuschauen. Das lässt sich nicht rückgängig machen.')) post('surrender'); };
  const removeWorld = async () => {
    const others = view ? view.players.filter(p => !p.cpu && !p.out && p.id !== view.me?.id).length : 0;
    if (!confirm(`Diese Welt endgültig löschen?${others && view?.world.status === 'running' ? ` ${others === 1 ? 'Ein Mitspieler spielt' : `${others} Mitspieler spielen`} noch, das Spiel endet dann für alle.` : ''} Das lässt sich nicht rückgängig machen.`)) return;
    try { await api('POST', `/api/worlds/${id}/delete`); onBack(); } catch (e) { setToast({ text: (e as Error).message, bad: true }); }
  };

  if (error && !view) return <div className="loading"><p>{error}</p><button className="btn-gold" onClick={onBack}>Zurück</button></div>;
  if (!view) return <div className="loading">Lade Welt …</div>;
  if (view.world.status === 'lobby') return <WorldLobby view={view} id={id} onBack={onBack} reload={load} />;

  const w = view.world, my = view.me;
  const left = w.roundEndsAt - (now + skew.current);
  const select = (tid: string) => { setHarbour(null); setSel(tid); if (moveFrom && tid === moveFrom) setMoveFrom(null); setTab('karte'); };
  const ranking = [...view.players].sort((a, b) => b.territories - a.territories);

  return (
    <div className="game">
      <header className="top">
        <div className="brand" onClick={onBack} role="button" tabIndex={0}><b>VÖLKERSTURM</b><small>Aufstieg der Imperien I</small></div>
        <div className="worldinfo">{w.name} · {MODE[w.mode].label} · Runde {w.round}{w.status === 'running' && <> · endet {w.mode === 'normal' ? `um ${clock(w.roundEndsAt)}, in ` : 'in '}<b className="gold">{countdown(left)}</b></>}{w.status === 'running' && w.payoutAt && <> · Rohstoffe in <b className="gold">{countdown(w.payoutAt - (now + skew.current))}</b></>}</div>
        <div className="spacer" />
        {w.dice && <div className="dice" title="Gezogene Zahlen dieser Runde: Gebiete mit diesen Zahlen ernten voll">🎲 {w.dice[0]} · {w.dice[1]}</div>}
        {my && w.status === 'running' && !my.out && w.mode !== 'live' && <button className={my.ready ? 'btn-teal' : 'btn-gold'} onClick={() => post('ready', { ready: !my.ready })}>{my.ready ? '✓ Bereit' : 'Runde fertig'}</button>}
        {w.mode !== 'live' && <span className="fine">{view.players.filter(p => p.ready && !p.out).length} von {view.players.filter(p => !p.out).length} bereit</span>}
        <button className="btn-ghost-dark" onClick={onBack}>Welten</button>
      </header>
      {my && (
        <div className="resbar">
          <span className="chip" style={{ borderColor: my.color }}>{my.realm}</span>
          {RES.map(k => <span key={k} className="res inc" title={`${RES_LABEL[k]}: im Schnitt +${fmt(my.income[k])} pro ${w.mode === 'live' ? 'Minute' : 'Runde'} (je nach gezogenen Losnummern)`}>{RES_ICON[k]} {fmt(my.stock[k])}<small>+{fmt(my.income[k])}/{w.mode === 'live' ? 'min' : 'Runde'}</small></span>)}
          <span className="res">Rathaus {ROMAN[my.stage - 1]} · {STAGE_NAMES[my.stage - 1]}</span>
          <span className="res" title={`Weltwunder: Wer ${WONDER_GOAL} besitzt, gewinnt das Spiel, egal welche Mission.`}>🏛️ Weltwunder {view.players.find(p => p.id === my.id)?.wonders ?? 0} / {WONDER_GOAL}</span>
          <span className="res">Mission {MISSIONS[my.mission].icon} {my.missionText}</span>
        </div>
      )}
      {w.status === 'ended' && w.winner && <div className="banner">🏆 Spielende in Runde {w.winner.round}: {w.winner.players.map(p => view.players.find(x => x.id === p)?.realm).join(', ')} {w.winner.players.length > 1 ? 'gewinnen' : 'gewinnt'} {w.winner.wonders ? `mit ${WONDER_GOAL} Weltwundern` : `mit der Mission «${MISSIONS[w.winner.mission].title}»`}.</div>}
      {!my && w.status === 'running' && <JoinRunning id={id} name={w.name} round={w.round} reload={load} />}
      {inviteOpen && my && w.status === 'running' && <div className="panel wide invitepanel"><button className="btn-ghost-dark small closer" onClick={() => setInviteOpen(false)}>Schliessen</button><InviteFriends id={id} worldName={w.name} running /></div>}
      {my?.out && <div className="banner bad">Dein Reich ist ausgeschieden ({my && view.players.find(p => p.id === my.id)?.outReason}). Du kannst weiter zuschauen.</div>}
      <nav className="tabs">
        {([['karte', 'Weltkarte'], ['reich', 'Mein Reich'], ['markt', 'Marktplatz'], ['allianz', 'Allianz & Chat'], ['chronik', 'Chronik'], ['rangliste', 'Rangliste']] as [Tab, string][]).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        <span className="spacer" />
        {my && w.status === 'running' && <button className={'tabaction' + (inviteOpen ? ' on' : '')} onClick={() => setInviteOpen(o => !o)}>+ Freunde einladen</button>}
        {my && w.status === 'running' && !my.out && <button className="tabaction" onClick={surrender}>⚑ Aufgeben</button>}
        {view.creator && w.status === 'running' && view.players.some(p => p.cpu && !p.out) && <select className="tabaction" aria-label="Stärke der Computergegner" title="Stärke der Computergegner" value={w.cpuLevel} onChange={async e => { try { const r = await api<{ text: string }>('POST', `/api/worlds/${id}/cpu-level`, { level: e.target.value }); setToast({ text: r.text }); load(); } catch (err) { setToast({ text: (err as Error).message, bad: true }); } }}>
          {(Object.keys(CPU_LEVEL) as CpuLevel[]).map(k => <option key={k} value={k}>🤖 Computer: {CPU_LEVEL[k].label}</option>)}
        </select>}
        {view.creator && <button className="tabaction danger" onClick={removeWorld}>Welt löschen</button>}
      </nav>
      {tab === 'karte' && (
        <div className="mapgrid">
          <div>
            <div className="maptools">
              <label className="check dark"><input type="checkbox" checked={numbers} onChange={e => setNumbers(e.target.checked)} /> Losnummern</label>
              <label className="check dark"><input type="checkbox" checked={troopsOn} onChange={e => setTroopsOn(e.target.checked)} /> Truppen</label>
              {numbers && <span className="reslegend" title="Das Symbol an der Losnummer zeigt die Spezialität des Gebiets">{RES.map(k => <span key={k}>{RES_ICON[k]} {RES_LABEL[k]}</span>)}</span>}
              {moveFrom && <span className="hint">Ziel wählen: Klicke ein hell umrandetes Gebiet an. Mit Hafen in {MAP[moveFrom].name} auch Küsten übers Meer. <button className="link" onClick={() => setMoveFrom(null)}>Abbrechen</button></span>}
              {!moveFrom && <span className="fine">Ziehen dreht die Weltkugel, Mausrad oder Doppelklick zoomt. Je näher du zoomst, desto grösser werden Städte, Truppen und Losnummern. Das Symbol an der Losnummer zeigt die Spezialität.</span>}
            </div>
            <div className="mapbox">
              {!dropDone && w.status === 'running' && my?.capital && !my.out && Object.values(view.territories).filter(t => t.owner === my.id).length <= w.startCities + 1 && tab === 'karte' &&
                <KingDrop kings={[
                  ...view.players.filter(p => !p.out && p.id !== my.id).map(p => ({ p, cap: Object.entries(view.territories).find(([, t]) => t.owner === p.id && t.city === 'hauptstadt')?.[0] })).filter(x => x.cap).map(({ p, cap }) => ({ capital: cap!, realm: p.realm, color: p.color, me: false, cpu: p.cpu })),
                  { capital: my.capital, realm: my.realm, color: my.color, me: true, cpu: false }
                ]} onFocus={cid => setFocus(f => ({ id: cid, n: (f?.n ?? 0) + 1 }))} onDone={() => { endDrop(); show(my.capital!); }} />}
              <MapView view={view} selected={sel} onSelect={select} moveFrom={moveFrom} showNumbers={numbers} showTroops={troopsOn} focus={focus} onHarbour={hid => { setMoveFrom(null); setSel(hid); setHarbour(hid); }} />
              <div className="mapside">
                <div className="mapcard">
                  <button className="mapcard-head" onClick={() => setRankOpen(o => !o)} aria-expanded={rankOpen}><span>Rangliste · Anteil der Welt</span><span>{rankOpen ? '▾' : '▴'}</span></button>
                  {rankOpen && <div className="minirank">{ranking.map((p, i) => (
                    <div key={p.id} className={'minirank-row' + (p.id === my?.id ? ' me' : '') + (p.out ? ' out' : '')}>
                      <span>{i + 1}</span><span className="dot" style={{ background: p.color }} /><span className="nm">{p.realm}{p.cpu || p.auto ? ' 🤖' : ''}</span>
                      <span className="bar"><i style={{ width: Math.round((p.territories / w.totalTerritories) * 100) + '%', background: p.color }} /></span><b>{Math.round((p.territories / w.totalTerritories) * 100)} %</b>
                    </div>))}</div>}
                </div>
                {my && <div className="mapcard">
                  <button className="mapcard-head" onClick={() => setChatOpen(o => !o)} aria-expanded={chatOpen}><span>💬 Chat</span><span>{chatOpen ? '▾' : '▴'}</span></button>
                  {chatOpen && <Chat view={view} worldId={id} compact />}
                </div>}
              </div>
            </div>
            <CityStrip view={view} selected={sel} onShow={show} send={send} />
          </div>
          <aside>{harbour && sel === harbour && !moveFrom && view.territories[harbour]?.owner === view.me?.id && view.territories[harbour].buildings.hafen ? <div className="panel"><div className="row-between"><h2 className="serif">⚓ {MAP[harbour].name}</h2><button className="link" onClick={() => setHarbour(null)}>Zum Gebiet</button></div><HarbourPanel view={view} id={harbour} send={send} /></div>
            : sel ? <>{!moveFrom && <CityActions view={view} id={sel} send={send} />}<TerritoryPanel key={sel + (moveFrom ?? '')} view={view} id={sel} send={send} moveFrom={moveFrom} setMoveFrom={f => { setMoveFrom(f); }} /></> : <div className="panel"><p className="fine">Klicke ein Gebiet auf der Karte an.</p>{my?.capital && <button className="btn-gold" onClick={() => show(my.capital!)}>Zu meiner Hauptstadt</button>}</div>}</aside>
        </div>
      )}
      {tab === 'reich' && <Realm view={view} send={send} post={post} onShow={show} />}
      {tab === 'markt' && <Market view={view} post={post} />}
      {tab === 'allianz' && <AllianceChat view={view} worldId={id} post={post} />}
      {tab === 'chronik' && (
        <div className="panel wide">
          <h2 className="serif">Chronik</h2>
          {[...view.log].reverse().map((e, i) => <div key={i} className={'logline ' + e.kind}><span className="fine">Runde {e.round}</span> {e.text}</div>)}
        </div>
      )}
      {tab === 'rangliste' && (
        <div className="panel wide">
          <h2 className="serif">Rangliste · Anteil der Welt</h2>
          <table className="table"><thead><tr><th>#</th><th>Reich</th><th>Allianz</th><th>Gebiete</th><th>Städte</th><th>Rathaus</th><th>Wunder</th><th>Anteil</th></tr></thead>
            <tbody>{ranking.map((p, i) => <tr key={p.id} className={p.out ? 'out' : ''}><td>{i + 1}</td><td><span className="dot" style={{ background: p.color }} />{p.realm}{p.cpu || p.auto ? ' (Computer)' : ''}{p.out ? ` · ${p.outReason}` : ''}</td><td>{view.alliances.find(a => a.id === p.alliance)?.name ?? '–'}</td><td>{p.territories}</td><td>{p.cities}</td><td>{ROMAN[p.stage - 1]}</td><td>{p.wonders ? `🏛️ ${p.wonders}` : "–"}</td><td>{Math.round((p.territories / w.totalTerritories) * 100)} %</td></tr>)}</tbody></table>
          <h3 className="serif">🏛️ Weltwunder · {WONDER_GOAL} besitzen gewinnt</h3>
          <div className="wonderlist">{Object.entries(WONDERS).map(([tid, wd]) => {
            const tv = view.territories[tid], o = view.players.find(p => p.id === tv?.owner);
            return <button key={tid} className={'wonderrow' + (tv?.wonder === 2 ? ' lit' : '')} onClick={() => show(tid)}>
              <span className="wi">{wd.icon}</span><span><b>{wd.name}</b><small>{MAP[tid].name} · {tv?.wonder === 2 ? 'erbaut' : tv?.wonder === 1 ? 'im Bau' : 'frei'}{o ? ' · ' + o.realm : ''}</small></span>
            </button>;
          })}</div>
          <p className="fine">Missionen bleiben geheim bis zum Spielende.{w.status === 'ended' ? ' ' + view.players.map(p => `${p.realm}: ${p.mission ? MISSIONS[p.mission as MissionType].title : '?'}`).join(' · ') : ''}</p>
        </div>
      )}
      {toast && <div className={'toast' + (toast.bad ? ' bad' : '')} role="status">{toast.text}</div>}
    </div>
  );
}

function WorldLobby({ view, id, onBack, reload }: { view: View; id: number; onBack: () => void; reload: () => void }) {
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [mission, setMission] = useState<MissionType>('land');
  const [cpuMission, setCpuMission] = useState<MissionType | 'zufall'>('zufall');
  const leave = async (how: 'leave' | 'delete') => {
    if (!confirm(how === 'delete' ? 'Diese Welt endgültig löschen?' : 'Diese Welt verlassen?')) return;
    setError('');
    try { await api('POST', `/api/worlds/${id}/${how}`); onBack(); } catch (e) { setError((e as Error).message); }
  };
  const call = async (url: string, body?: unknown) => { setError(''); setNote(''); try { const r = await api<{ text?: string }>('POST', url, body); if (r?.text) setNote(r.text); reload(); return true; } catch (e) { setError((e as Error).message); return false; } };
  const join = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); await call(`/api/worlds/${id}/join`, { realm: f.get('realm'), mission }); };
  return (
    <div className="parchment-page">
      <div className="card-light lobbyworld">
        <h2 className="serif">{view.world.name}</h2>
        <p className="fine">{MODE[view.world.mode].label} · {view.world.startCities} Startstädte · wartet auf den Start</p>
        <h3>Reiche ({view.players.length} von 10)</h3>
        <ul>{view.players.map(p => <li key={p.id}><span className="dot" style={{ background: p.color }} />{p.realm}{p.cpu ? ' · Computer' : ''}
          {view.creator && p.cpu && <button className="btn-ghost small" onClick={() => call(`/api/worlds/${id}/computer/remove`, { player: p.id })}>Entfernen</button>}</li>)}</ul>
        {view.creator && view.players.length < 10 && (
          <div className="cpu-add">
            <h3>Computergegner hinzufügen</h3>
            <div className="pills">
              <button type="button" className={cpuMission === 'zufall' ? 'on' : ''} onClick={() => setCpuMission('zufall')}>🎲 Zufällige Mission</button>
              {(Object.keys(MISSIONS) as MissionType[]).map(m => <button type="button" key={m} className={cpuMission === m ? 'on' : ''} onClick={() => setCpuMission(m)}>{MISSIONS[m].icon} {MISSIONS[m].title}</button>)}
            </div>
            <button className="btn-brown small" onClick={() => call(`/api/worlds/${id}/computer`, { mission: cpuMission })}>Computer hinzufügen</button>
            <h3>Stärke der Computergegner</h3>
            <div className="pills">{(Object.keys(CPU_LEVEL) as CpuLevel[]).map(k => <button type="button" key={k} className={view.world.cpuLevel === k ? 'on' : ''} aria-pressed={view.world.cpuLevel === k} onClick={() => call(`/api/worlds/${id}/cpu-level`, { level: k })}>{k === 'leicht' ? '🟢' : k === 'mittel' ? '🟡' : '🔴'} {CPU_LEVEL[k].label}</button>)}</div>
            <p className="fine">{CPU_LEVEL[view.world.cpuLevel].text} Lässt sich auch während des Spiels ändern.</p>
          </div>
        )}
        {view.me && <InviteFriends id={id} worldName={view.world.name} />}
        {!view.me && (
          <form onSubmit={join}>
            <label>Name deines Reichs<input name="realm" required minLength={3} maxLength={30} /></label>
            <div className="pills">{(Object.keys(MISSIONS) as MissionType[]).map(m => <button type="button" key={m} className={mission === m ? 'on' : ''} onClick={() => setMission(m)}>{MISSIONS[m].icon} {MISSIONS[m].title}</button>)}</div>
            <button className="btn-brown">Beitreten</button>
          </form>
        )}
        {view.creator && <button className="btn-brown" onClick={() => call(`/api/worlds/${id}/start`)} disabled={view.players.length < 2}>Welt starten</button>}
        {view.creator && view.players.length < 2 && <p className="fine">Es braucht mindestens 2 Reiche. Lade Freunde ein oder füge einen Computergegner hinzu.</p>}
        {!view.creator && view.me && <p className="fine">Warte, bis die Welt gestartet wird. Die Seite aktualisiert sich selbst.</p>}
        {note && <p className="fine" role="status">{note}</p>}
        {error && <p className="error">{error}</p>}
        <div className="row-between">
          <button className="btn-ghost" onClick={onBack}>Zurück</button>
          {view.creator ? <button className="btn-ghost danger" onClick={() => leave('delete')}>Welt löschen</button> : view.me && <button className="btn-ghost danger" onClick={() => leave('leave')}>Welt verlassen</button>}
        </div>
      </div>
    </div>
  );
}

/** Invite friends by list or e-mail, before the start and while the world runs. */
export function InviteFriends({ id, worldName, running }: { id: number; worldName: string; running?: boolean }) {
  const [friends, setFriends] = useState<FriendsData | null>(null);
  const [invited, setInvited] = useState<number[]>([]);
  const [mailto, setMailto] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api<FriendsData>('GET', '/api/friends').then(setFriends).catch(() => {}); }, []);
  const link = `${location.origin}/#/welt/${id}`;
  const pals = friends?.friends.filter(f => f.status === 'freund') ?? [];
  const call = async (url: string, body?: unknown) => { setError(''); setNote(''); try { const r = await api<{ text?: string }>('POST', url, body); if (r?.text) setNote(r.text); return true; } catch (e) { setError((e as Error).message); return false; } };
  const view = { world: { name: worldName } };
  return (
    <div className="invite">
            <h3>Freunde einladen</h3>
      {friends && !pals.length && <p className="fine">Gib die E-Mail-Adresse eines Freundes ein. Hat er schon ein Konto, bekommt er die Einladung direkt im Spiel, sonst schreibst du ihm mit deinem Mailprogramm.</p>}
      {pals.map(f => (
        <div key={f.id} className="friend-row"><span>👤 {f.name}</span>
          {invited.includes(f.id) ? <span className="fine">eingeladen ✓</span> : <button className="btn-brown small" onClick={async () => { if (await call(`/api/worlds/${id}/invite`, { userId: f.id })) setInvited(v => [...v, f.id]); }}>Einladen</button>}
        </div>
      ))}
      <form className="recruit" onSubmit={async e => {
        e.preventDefault(); const form = e.currentTarget; const email = String(new FormData(form).get('email') || '').trim();
        setError(''); setNote(''); setMailto('');
        try {
          const r = await api<{ text?: string; noAccount?: boolean }>('POST', `/api/worlds/${id}/invite-email`, { email });
          setNote(r.text || '');
          if (r.noAccount) setMailto(`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Einladung zu Völkersturm')}&body=${encodeURIComponent(`Hallo!\n\nSpiel mit mir Völkersturm in der Welt «${view.world.name}». Leg auf ${location.origin} ein Konto an und öffne dann diesen Link:\n${link}\n\nBis gleich!`)}`);
          else form.reset();
        } catch (err) { setError((err as Error).message); }
      }}>
        <input name="email" type="email" required placeholder="E-Mail-Adresse eines Freundes" aria-label="E-Mail-Adresse eines Freundes" />
        <button className="btn-brown small">Einladen</button>
      </form>
      {mailto && <p><a className="btn-brown small" href={mailto}>Einladung per E-Mail schreiben</a></p>}
      <p className="fine">Oder schick diesen Link: <input readOnly value={link} onFocus={e => e.target.select()} /></p>
      {running && <p className="fine">Die Welt läuft schon. Wer jetzt beitritt, wird zufällig auf freiem Land platziert.</p>}
      {note && <p className="fine" role="status">{note}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Joining a world that is already running: the realm is placed at random on free land. */
function JoinRunning({ id, name, round, reload }: { id: number; name: string; round: number; reload: () => void }) {
  const [mission, setMission] = useState<MissionType>('land');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const join = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setError('');
    try { await api('POST', `/api/worlds/${id}/join`, { realm: f.get('realm'), mission }); reload(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="panel wide joinrun" onSubmit={join}>
      <h2 className="serif">In «{name}» einsteigen</h2>
      <p className="fine">Die Welt läuft schon (Runde {round}). Dein Reich wird zufällig auf freiem Land platziert, weit weg von den anderen, mit Hauptstadt und Startstädten. Du startest mit der Rathausstufe des schwächsten Reichs.</p>
      <label>Name deines Reichs <input name="realm" required minLength={3} maxLength={30} placeholder="z. B. Haus Nordwind" /></label>
      <div className="pills">{(Object.keys(MISSIONS) as MissionType[]).map(m => <button type="button" key={m} className={mission === m ? 'on' : ''} onClick={() => setMission(m)}>{MISSIONS[m].icon} {MISSIONS[m].title}</button>)}</div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn-gold" disabled={busy}>Jetzt einsteigen</button>
    </form>
  );
}

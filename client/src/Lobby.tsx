import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { FriendsData, Me, WorldItem } from './api';
import { Friends } from './Friends';
import { Hero } from './Hero';
import { CPU_LEVEL, MISSIONS, MODE } from '../../shared/rules';
import type { CpuLevel, MissionType, Mode } from '../../shared/rules';
import { countdown } from './util';

function MissionPicker({ value, onChange }: { value: MissionType; onChange: (m: MissionType) => void }) {
  return (
    <div className="missions">
      {(Object.keys(MISSIONS) as MissionType[]).map(id => {
        const m = MISSIONS[id];
        return (
          <button type="button" key={id} className={'mcard' + (value === id ? ' on' : '')} aria-pressed={value === id} onClick={() => onChange(id)}>
            <span className="mtitle">{m.icon} {m.title}</span>
            <b>{m.goal}</b>
            <span>{m.text}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Lobby({ me, onOpen, onLogout }: { me: Me; onOpen: (id: number) => void; onLogout: () => void }) {
  const [worlds, setWorlds] = useState<WorldItem[] | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('normal');
  const [mission, setMission] = useState<MissionType>('land');
  const [cities, setCities] = useState(3);
  const [joining, setJoining] = useState<{ id: number; name: string; status?: string } | null>(null);
  const [computers, setComputers] = useState(0);
  const [cpuLevel, setCpuLevel] = useState<CpuLevel>('mittel');
  const [friends, setFriends] = useState<FriendsData | null>(null);
  const [busy, setBusy] = useState(false);
  const loadFriends = () => api<FriendsData>('GET', '/api/friends').then(setFriends).catch(() => {});
  const load = () => { loadFriends(); return api<WorldItem[]>('GET', '/api/worlds').then(setWorlds).catch(e => setError(e.message)); };
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setError('');
    try {
      const r = await api<{ id: number }>('POST', '/api/worlds', { name: f.get('name'), realm: f.get('realm'), mode, mission, startCities: cities, computers, cpuLevel, isPrivate: f.get('private') === 'on' });
      onOpen(r.id);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!joining) return; const f = new FormData(e.currentTarget); setBusy(true); setError('');
    try { await api('POST', `/api/worlds/${joining.id}/join`, { realm: f.get('realm'), mission }); onOpen(joining.id); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  async function remove(w: WorldItem, how: 'leave' | 'delete') {
    const q = how === 'delete'
      ? `Die Welt «${w.name}» endgültig löschen?${w.others ? ` ${w.others === 1 ? 'Ein weiterer Mitspieler spielt' : `${w.others} weitere Mitspieler spielen`} noch mit, das Spiel endet auch für sie.` : ''} Das lässt sich nicht rückgängig machen.`
      : w.status === 'running' ? `«${w.name}» verlassen? Du gibst auf, dein Land wird neutral. Das lässt sich nicht rückgängig machen.` : `«${w.name}» aus deiner Liste entfernen?`;
    if (!confirm(q)) return;
    setError('');
    try { await api('POST', `/api/worlds/${w.id}/${how}`); load(); } catch (e) { setError((e as Error).message); }
  }
  const mine = worlds?.filter(w => w.me) ?? [];
  const open = worlds?.filter(w => !w.me && w.status !== 'ended' && w.players.length < 10) ?? [];
  return (
    <div className="parchment-page">
      <Hero small />
      <div className="lobby">
        <aside>
          <section className="card-light">
            <div className="row-between"><h2 className="serif">{me.name}</h2><button className="btn-ghost" onClick={onLogout}>Abmelden</button></div>
            <p className="fine">{me.email}</p>
          </section>
          <Friends data={friends} reload={loadFriends} onJoin={w => setJoining(w)} />
          <section className="card-light">
            <h2 className="serif">Deine Welten</h2>
            {!worlds && <p className="fine">Lade …</p>}
            {worlds && !mine.length && <p className="fine">Noch keine. Gründe rechts eine Welt oder tritt einer offenen bei.</p>}
            {mine.map(w => (
              <div key={w.id} className="world-item">
                <div className="row-between"><b>{w.name}</b><span className="fine">{MODE[w.mode].label}</span></div>
                <div className="fine">{w.status === 'lobby' ? `Wartet auf Start · ${w.players.length} von 10` : w.status === 'running' ? `Runde ${w.round} · nächste in ${countdown(w.roundEndsAt - Date.now())}` : 'Beendet'} · {w.me?.realm}</div>
                <div className="row-end">
                  {w.canDelete
                    ? <button className="btn-ghost small" onClick={() => remove(w, 'delete')}>Löschen</button>
                    : <button className="btn-ghost small" onClick={() => remove(w, 'leave')}>{w.status === 'ended' ? 'Entfernen' : 'Verlassen'}</button>}
                  <button className="btn-brown small" onClick={() => onOpen(w.id)}>{w.status === 'lobby' ? 'Öffnen' : w.status === 'ended' ? 'Ansehen' : 'Weiterspielen'}</button>
                </div>
              </div>
            ))}
          </section>
          <section className="card-light">
            <h2 className="serif">Offene Welten</h2>
            {worlds && !open.length && <p className="fine">Gerade keine. Gründe selbst eine und lade Freunde ein.</p>}
            {open.map(w => (
              <div key={w.id} className="world-item">
                <div className="row-between"><b>{w.name}</b><span className="fine">{MODE[w.mode].label}</span></div>
                <div className="fine">{w.status === 'running' ? `läuft · Runde ${w.round} · ` : ''}{w.players.length} von 10 · {w.players.join(', ')}</div>
                <button className="btn-brown small" onClick={() => setJoining(w)}>{w.status === 'running' ? 'Einsteigen' : 'Beitreten'}</button>
              </div>
            ))}
          </section>
        </aside>
        <main className="card-light">
          {joining ? (
            <form onSubmit={join}>
              <h2 className="serif">«{joining.name}» beitreten</h2>
              {joining.status === 'running' && <p className="banner small">Diese Welt läuft schon. Dein Reich wird zufällig auf freiem Land platziert, weit weg von den anderen.</p>}
              <label>Name deines Reichs<input name="realm" required minLength={3} maxLength={30} placeholder="z. B. Haus Nordwind" /></label>
              <h3>Deine Mission</h3>
              <p className="fine">Wer seine Mission zuerst erfüllt, gewinnt. Sie ist geheim und lässt sich nach dem Start nicht mehr wechseln.</p>
              <MissionPicker value={mission} onChange={setMission} />
              {error && <p className="error" role="alert">{error}</p>}
              <div className="row-end"><button type="button" className="btn-ghost" onClick={() => setJoining(null)}>Zurück</button><button className="btn-brown" disabled={busy}>Beitreten</button></div>
            </form>
          ) : (
            <form onSubmit={create}>
              <h2 className="serif">Neue Welt gründen</h2>
              <div className="grid2">
                <label>Name der Welt<input name="name" maxLength={40} placeholder={`Welt von ${me.name}`} /></label>
                <label>Name deines Reichs<input name="realm" required minLength={3} maxLength={30} placeholder="z. B. Königreich Aurelia" /></label>
              </div>
              <h3>Wie schnell?</h3>
              <div className="grid2">
                <button type="button" className={'mcard' + (mode === 'normal' ? ' on' : '')} aria-pressed={mode === 'normal'} onClick={() => setMode('normal')}><span className="mtitle">⏳ Normalwelt</span><span>Eine Runde alle 12 Stunden, Rundenende um 8:00 und 20:00. Dauer meist 6 bis 8 Wochen.</span></button>
                <button type="button" className={'mcard' + (mode === 'fast' ? ' on' : '')} aria-pressed={mode === 'fast'} onClick={() => setMode('fast')}><span className="mtitle">⚡ Schnellwelt</span><span>Eine Runde alle 5 Minuten. Für einen Abend mit Freunden, meist 2 bis 3 Stunden.</span></button>
                <button type="button" className={'mcard' + (mode === 'live' ? ' on' : '')} aria-pressed={mode === 'live'} onClick={() => setMode('live')}><span className="mtitle">🔴 Livewelt</span><span>Rohstoffe jede Minute, Runden von 5 Minuten zum Bauen und Ausbilden. Angriffe starten sofort und marschieren in Echtzeit.</span></button>
              </div>
              <p className="fine">Haben alle ihre Befehle abgegeben («Bereit»), endet die Runde sofort. Allianzen sind ab Runde {MODE[mode].allianceLockRound} fest.</p>
              <h3>Startstädte</h3>
              <div className="pills">{[1, 2, 3, 4, 5, 6, 7].map(n => <button type="button" key={n} className={cities === n ? 'on' : ''} aria-pressed={cities === n} onClick={() => setCities(n)}>{n}</button>)}</div>
              <p className="fine">Hauptstadt plus {cities - 1} {cities === 2 ? 'Stadt' : 'Städte'} in der Nähe.</p>
              <h3>Computergegner</h3>
              <div className="pills">{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <button type="button" key={n} className={computers === n ? 'on' : ''} aria-pressed={computers === n} onClick={() => setComputers(n)}>{n === 0 ? 'Keine' : n}</button>)}</div>
              {computers > 0 && <><div className="pills">{(Object.keys(CPU_LEVEL) as CpuLevel[]).map(k => <button type="button" key={k} className={cpuLevel === k ? 'on' : ''} aria-pressed={cpuLevel === k} onClick={() => setCpuLevel(k)}>{k === 'leicht' ? '🟢' : k === 'mittel' ? '🟡' : '🔴'} {CPU_LEVEL[k].label}</button>)}</div>
              <p className="fine">{CPU_LEVEL[cpuLevel].text}</p></>}
              <p className="fine">{computers ? `${computers} Computer-${computers === 1 ? 'Reich spielt' : 'Reiche spielen'} mit, ihre Missionen werden zufällig verteilt. Im Warteraum kannst du Computer hinzufügen, entfernen oder ihre Mission selbst festlegen.` : 'Für ein Spiel allein gegen den Computer wähle hier mindestens 1. Freunde kannst du trotzdem dazu einladen.'}</p>
              <h3>Deine Mission</h3>
              <MissionPicker value={mission} onChange={setMission} />
              <label className="check"><input type="checkbox" name="private" /> Private Welt: nur wer den Link hat, kann beitreten</label>
              {error && <p className="error" role="alert">{error}</p>}
              <div className="row-end"><button className="btn-brown" disabled={busy}>Welt gründen</button></div>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}

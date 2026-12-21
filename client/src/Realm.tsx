import type { View } from './api';
import { MAP } from '../../shared/map';
import { BUILDINGS, CITY_LABEL, MISSIONS, RETREAT_OPTIONS, ROMAN, STAGE_NAMES, UNITS, UNIT_ICON } from '../../shared/rules';
import { costText } from '../../shared/engine';
import { stageCost } from '../../shared/rules';
import type { Order } from '../../shared/types';
import { fmt } from './util';

export function Realm({ view, send, post, onShow }: { view: View; send: (o: Order) => Promise<boolean>; post: (url: string, body?: unknown) => Promise<boolean>; onShow: (id: string) => void }) {
  const me = view.me;
  if (!me) return <div className="panel wide"><p>Du spielst in dieser Welt nicht mit.</p></div>;
  const mine = Object.entries(view.territories).filter(([, t]) => t.owner === me.id).sort((a, b) => (b[1].city === 'hauptstadt' ? 2 : b[1].city === 'stadt' ? 1 : 0) - (a[1].city === 'hauptstadt' ? 2 : a[1].city === 'stadt' ? 1 : 0));
  const next = me.stage < 12 ? stageCost(me.stage + 1) : null;
  const building = me.capital ? view.territories[me.capital].jobs.find(j => j.kind === 'stage') : null;
  const myArmies = view.armies.filter(a => a.own);
  return (
    <div className="realm">
      <section className="panel">
        <h2 className="serif">Rathaus · Stufe {ROMAN[me.stage - 1]} {STAGE_NAMES[me.stage - 1]}</h2>
        <div className="stages">{ROMAN.map((r, i) => <span key={r} className={i < me.stage ? 'done' : i === me.stage ? 'next' : ''} title={STAGE_NAMES[i]}>{r}</span>)}</div>
        {building ? <p>Stufe {ROMAN[building.level - 1]} · {STAGE_NAMES[building.level - 1]} ist im Bau, fertig in {building.left} {building.left === 1 ? 'Runde' : 'Runden'}.</p>
          : next ? <><p className="fine">Nächste Stufe {ROMAN[me.stage]} · {STAGE_NAMES[me.stage]}: {costText(next.cost)} · {next.rounds} {next.rounds === 1 ? 'Runde' : 'Runden'}. Jede Stufe bringt bessere Truppen (+15 % Kraft) und neue Gebäude.</p><button className="btn-gold" onClick={() => send({ type: 'stage' })}>Rathaus ausbauen</button></> : <p>Höchste Stufe erreicht.</p>}
      </section>
      <section className="panel">
        <h2 className="serif">Mission · {MISSIONS[me.mission].icon} {MISSIONS[me.mission].title}</h2>
        <p>{MISSIONS[me.mission].goal}</p>
        <div className="bar"><div style={{ width: Math.min(100, (me.missionValue / Math.max(1, me.missionGoal)) * 100) + '%' }} /></div>
        <p className="fine">{me.missionText}. Geheim: Die anderen sehen nur, dass du eine Mission hast.</p>
        <h3>Automatischer Rückzug</h3>
        <div className="pills">{RETREAT_OPTIONS.map(v => <button key={v} className={me.retreat === v ? 'on' : ''} onClick={() => post('retreat', { value: v })}>{v ? v + ' %' : 'Aus'}</button>)}</div>
        <p className="fine">Ein Angriff bricht ab, sobald er so viel verloren hat. Nach 3 Kampfrunden ohne Entscheidung hält der Verteidiger.</p>
      </section>
      <section className="panel">
        <h2 className="serif">Heer unterwegs · {me.generals - me.generalsFree} von {me.generals} Heerführern</h2>
        {!myArmies.length && <p className="fine">Keine Truppen unterwegs.</p>}
        {view.voyages.map((v, i) => <div key={i} className="fine">⛵ {v.trans} Transporter{v.war ? `, ${v.war} Kriegsschiffe` : ''} segeln leer zurück nach {MAP[v.port].name}, noch {v.left} {v.left === 1 ? 'Runde' : 'Runden'}</div>)}
        {myArmies.map(a => (
          <div key={a.id} className="armyrow">
            <span>{a.sea ? '⛵' : a.attack ? '⚔' : '➜'} {fmt(a.size ?? 0)} Soldaten · {MAP[a.from].name} → {MAP[a.target].name}{a.sea ? ` · auf See, noch ${a.sea.left} ${a.sea.left === 1 ? 'Runde' : 'Runden'}${a.attack ? ' bis zur Landung' : ''}` : a.battleRounds ? ` · Kampfrunde ${a.battleRounds} von 3` : ` · jetzt in ${MAP[a.at].name}`}{a.eta && !a.battleRounds ? ` · Ankunft in ${Math.max(0, Math.ceil((a.eta - Date.now()) / 1000))} s` : ''}</span>
            <button className="btn-ghost-dark" onClick={() => post('cancel', { army: a.id })}>{a.at === a.from && !a.battleRounds ? 'Zurücknehmen' : 'Umkehren'}</button>
          </div>
        ))}
      </section>
      <section className="panel wide">
        <h2 className="serif">Meine Gebiete ({mine.length})</h2>
        <table className="table"><thead><tr><th>Gebiet</th><th>Art</th><th>Truppen</th><th>Gebäude</th><th>Im Bau</th><th>Los</th><th></th></tr></thead>
          <tbody>{mine.map(([id, t]) => (
            <tr key={id}><td>{MAP[id].name}</td><td>{CITY_LABEL[t.city]}{t.ruin ? ' (Ruine)' : ''}</td>
              <td>{t.troops ? UNITS.filter(u => t.troops![u]).map(u => `${UNIT_ICON[u]} ${t.troops![u]}`).join('  ') || '–' : '?'}{t.troops && <span className="fine"> · {fmt(UNITS.reduce((s, u) => s + t.troops![u], 0))} / {fmt(t.capacity)}</span>}</td>
              <td>{Object.keys(t.buildings).map(b => BUILDINGS[b as keyof typeof BUILDINGS].label + (BUILDINGS[b as keyof typeof BUILDINGS].max > 1 ? ' ' + t.buildings[b as keyof typeof BUILDINGS] : '')).join(', ') || '–'}{t.fleet && t.fleet.trans + t.fleet.war > 0 ? ` · ⛵ ${t.fleet.trans}/${t.fleet.war}` : ''}</td>
              <td>{t.jobs.map(j => (j.kind === 'stage' ? 'Rathaus' : j.kind === 'ship' ? (j.ship === 'war' ? 'Kriegsschiff' : 'Transporter') : BUILDINGS[j.building!].label) + ` (${j.left})`).join(', ') || '–'}</td>
              <td>{t.number}</td><td><button className="link" onClick={() => onShow(id)}>Auf Karte</button></td></tr>
          ))}</tbody></table>
      </section>
    </div>
  );
}

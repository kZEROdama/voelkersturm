import { useMemo, useState } from 'react';
import type { View } from './api';
import { MAP } from '../../shared/map';
import { PERK_DISCOUNT, BERTHS_PER_LEVEL, BUILDINGS, FISH_FOOD, MAX_SEA_ROUNDS, ROMAN, SHIPS, SOLDIERS_PER_TRANSPORT, UNITS, UNIT_ICON, UNIT_LABEL, shipClass, shipKm } from '../../shared/rules';
import type { Ship, Troops } from '../../shared/rules';
import { combatRound, costText, seaKm, seaRounds, stageMult } from '../../shared/engine';
import { FORTRESS_BONUS, SIEGE_BREAK, TERRAIN_BONUS, WALL_BONUS } from '../../shared/rules';
import type { Order } from '../../shared/types';
import { fmt } from './util';

const sum = (t: Partial<Troops> | null) => (t ? UNITS.reduce((s, u) => s + (t[u] || 0), 0) : 0);

/** Harbour of an own coastal territory: berths, ships, fishing, upgrade. Rules from the mockup. */
export function HarbourPanel({ view, id, send, onSail }: { view: View; id: string; send: (o: Order) => Promise<boolean>; onSail: () => void }) {
  const t = view.territories[id], me = view.me!;
  const lvl = t.buildings.hafen || 0;
  const fleet = t.fleet ?? { trans: 0, war: 0, fishing: true };
  const queued = t.jobs.filter(j => j.kind === 'ship');
  const cap = lvl * BERTHS_PER_LEVEL, docked = fleet.trans + fleet.war, used = docked + queued.length, full = used >= cap;
  const fish = t.buildings.fischerei || 0;
  const upJob = t.jobs.find(j => j.building === 'hafen'), fishJob = t.jobs.find(j => j.building === 'fischerei');
  const next = lvl + 1, fnext = fish + 1;
  return (
    <section className="harbour">
      <div className="row-between"><h3>⚓ Hafen · Stufe {lvl}</h3><span className="fine">{shipClass(me.stage)} · {fmt(shipKm(me.stage))} km pro Runde</span></div>
      <div className="row-between fine"><b>Liegeplätze</b><span>{docked} belegt{queued.length ? ` + ${queued.length} im Bau` : ''} · {used} von {cap}</span></div>
      <div className="berths">{Array.from({ length: Math.max(cap, BERTHS_PER_LEVEL) }, (_, i) => <span key={i} className={i < docked ? 'b-docked' : i < used ? 'b-queued' : i < cap ? '' : 'b-none'} />)}</div>
      <p className="fine">{BERTHS_PER_LEVEL} Plätze pro Hafenstufe, höchstens Stufe 5 (25 Schiffe). Schiffe auf See zählen nicht.</p>
      <div className="row-between">
        <span className="fine">{lvl >= 5 ? 'Höchststufe erreicht' : `Stufe ${next}: ${costText(BUILDINGS.hafen.cost(next))} · ${BUILDINGS.hafen.rounds(next)} Runden · +5 Plätze`}</span>
        <button className="btn-ghost-dark" disabled={lvl >= 5 || !!upJob} onClick={() => send({ type: 'build', at: id, building: 'hafen' })}>{upJob ? 'Wird ausgebaut' : 'Hafen ausbauen'}</button>
      </div>
      <div className="fleetgrid">
        <div><small>Fischerboote</small><b>{fish}</b> <small>von 5</small></div>
        <div><small>Transporter</small><b>{fleet.trans}</b></div>
        <div><small>Kriegsschiffe</small><b>{fleet.war}</b></div>
      </div>
      <h3>Schiffe bauen</h3>
      {(Object.keys(SHIPS) as Ship[]).map(s => {
        const d = SHIPS[s], locked = me.stage < d.minStage;
        const cheap = Object.entries(view.territories).some(([tid, x]) => x.owner === me.id && MAP[tid].perk === 'schiffe');
        return (
          <div key={s} className="build">
            <div><b>{d.label}</b><span className="fine">{d.text}</span><span className="fine">{costText(cheap ? Object.fromEntries(Object.entries(d.cost).map(([k, v]) => [k, Math.round((v || 0) * PERK_DISCOUNT)])) : d.cost)}{cheap ? ' (−10 %)' : ''} · 1 Runde</span></div>
            <button className="btn-ghost-dark" disabled={locked || full} onClick={() => send({ type: 'ship', at: id, ship: s })}>{locked ? `ab Stufe ${ROMAN[d.minStage - 1]}` : 'Bauen'}</button>
          </div>
        );
      })}
      {full && <p className="warn">Hafen voll: erst ausbauen oder Schiffe auslaufen lassen.</p>}
      <div className="build">
        <div><b>Fischerei{fish < 5 ? ` · Stufe ${fnext} (+1 Boot)` : ''}</b><span className="fine">{fish >= 5 ? 'Höchststufe: 5 Boote' : `${costText(BUILDINGS.fischerei.cost(fnext))} · ${BUILDINGS.fischerei.rounds(fnext)} ${fnext === 1 ? 'Runde' : 'Runden'}`}</span></div>
        <button className="btn-ghost-dark" disabled={fish >= 5 || !!fishJob} onClick={() => send({ type: 'build', at: id, building: 'fischerei' })}>{fishJob ? 'Wird ausgebaut' : 'Ausbauen'}</button>
      </div>
      <div className="row-between fishing">
        <div><b>Fischen</b><div className="fine">{!fish ? 'Erst eine Fischerei bauen.' : fleet.fishing ? `${fish} ${fish === 1 ? 'Boot' : 'Boote'} draußen · +${fish * FISH_FOOD} Nahrung pro Runde` : 'Die Boote liegen im Hafen.'}</div></div>
        <button className={fleet.fishing ? 'btn-ghost-dark' : 'btn-gold'} disabled={!fish} aria-pressed={fleet.fishing} onClick={() => send({ type: 'fishing', at: id, on: !fleet.fishing })}>{fleet.fishing ? 'Einholen' : 'Auslaufen'}</button>
      </div>
      <button className="btn-gold wide" disabled={!fleet.trans || me.generalsFree <= 0} onClick={onSail}>⛵ Seetransport{!fleet.trans ? ' · erst Transporter bauen' : ''}</button>
    </section>
  );
}

/** Sea transport: pick a coast, troops (100 per transporter) and escorts. */
export function SailDialog({ view, from, send, close, target, onTarget }: { view: View; from: string; send: (o: Order) => Promise<boolean>; close: () => void; target: string | null; onTarget: (id: string) => void }) {
  const me = view.me!, src = view.territories[from];
  const fleet = src.fleet ?? { trans: 0, war: 0, fishing: true };
  const [pick, setPick] = useState<Troops>(() => {
    const max = fleet.trans * SOLDIERS_PER_TRANSPORT, all = src.troops as Troops, n = sum(all), k = n > max ? max / n : 1;
    return Object.fromEntries(UNITS.map(u => [u, Math.floor(all[u] * k)])) as Troops;
  });
  const [escort, setEscort] = useState(0);
  const [trans, setTrans] = useState(() => Math.max(1, Math.min(fleet.trans, Math.ceil(sum(src.troops as Troops) / SOLDIERS_PER_TRANSPORT))));
  const cap = trans * SOLDIERS_PER_TRANSPORT;
  /** Fewer ships: shrink the chosen troops so they still fit on board. */
  const fit = (p: Troops, c: number): Troops => { const t = sum(p); if (t <= c) return p; const k = c / t; const q = Object.fromEntries(UNITS.map(u => [u, Math.floor(p[u] * k)])) as Troops; let rest = c - sum(q); for (const u of UNITS) { const add = Math.min(rest, p[u] - q[u]); q[u] += add; rest -= add; } return q; };
  const setShips = (k: number) => { setTrans(k); setPick(fit(pick, k * SOLDIERS_PER_TRANSPORT)); };
  const maxAll = () => { const all = src.troops as Troops; setPick(fit({ ...all }, cap)); };
  const coasts = useMemo(() => Object.values(MAP).filter(m => m.port && m.id !== from).map(m => ({ id: m.id, name: m.name, rounds: seaRounds(MAP, from, m.id, me.stage), km: seaKm(MAP, from, m.id) }))
    .filter(c => c.rounds <= MAX_SEA_ROUNDS).sort((a, b) => a.km - b.km), [from, me.stage]);
  const [filter, setFilter] = useState('');
  const n = sum(pick), need = Math.ceil(n / SOLDIERS_PER_TRANSPORT);
  const dst = target ? view.territories[target] : null;
  const hostile = !!dst && dst.owner !== me.id;
  const ally = !!dst?.owner && hostile && view.alliances.find(a => a.id === me.alliance)?.members.includes(dst.owner);
  let fc: null | { pa: number; pd: number } = null;
  if (target && dst && hostile && dst.troops) {
    let bonus = TERRAIN_BONUS[MAP[target].terrain];
    if (pick.bel < SIEGE_BREAK) bonus += (dst.buildings.mauer ? WALL_BONUS : 0) + (dst.buildings.festung ? FORTRESS_BONUS : 0);
    const defStage = view.players.find(p => p.id === dst.owner)?.stage ?? 1;
    fc = combatRound({ troops: pick, mult: stageMult(me.stage) }, { troops: dst.troops, mult: (dst.owner ? stageMult(defStage) : 1) * (1 + bonus) });
  }
  const rounds = target ? seaRounds(MAP, from, target, me.stage) : 0;
  const go = async () => { if (target && await send({ type: 'sail', from, to: target, troops: pick, escort, trans })) close(); };
  const shown = coasts.filter(c => !filter || c.name.toLowerCase().includes(filter.toLowerCase())).slice(0, 40);
  return (
    <div className="panel">
      <h2 className="serif">⛵ Seetransport ab {MAP[from].name}</h2>
      <p className="fine">Ziel auf der Karte anklicken oder hier wählen. Eigene Küste: verschieben. Fremde Küste: Angriff mit Landung.</p>
      <input placeholder="Küste suchen …" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Küste suchen" />
      <div className="coastlist">
        {shown.map(c => {
          const o = view.territories[c.id].owner, op = view.players.find(p => p.id === o);
          return <button key={c.id} className={target === c.id ? 'on' : ''} onClick={() => onTarget(c.id)}>
            <span>{c.name}{op ? <small style={{ color: op.color }}> · {o === me.id ? 'eigen' : op.realm}</small> : <small> · neutral</small>}</span>
            <small>{fmt(c.km)} km · {c.rounds} {c.rounds === 1 ? 'Runde' : 'Runden'}</small>
          </button>;
        })}
      </div>
      <h3>Schiffe mitsenden</h3>
      <label className="slider"><span>⛵ Transporter</span><input type="range" min={fleet.trans ? 1 : 0} max={fleet.trans} value={trans} onChange={e => setShips(Number(e.target.value))} /><b>{trans} / {fleet.trans}</b></label>
      <label className="slider"><span>⚔ Kriegsschiffe</span><input type="range" min={0} max={fleet.war} value={escort} disabled={!fleet.war} onChange={e => setEscort(Number(e.target.value))} /><b>{escort} / {fleet.war}</b></label>
      <h3>Truppen an Bord <span className="fine">· {fmt(n)} / {fmt(cap)} (je Transporter {SOLDIERS_PER_TRANSPORT})</span> <button className="link" onClick={maxAll}>Max</button></h3>
      <div className="cc-bar"><i style={{ width: Math.min(100, n / Math.max(1, cap) * 100) + '%' }} className={n >= cap ? 'full' : ''} /></div>
      {UNITS.map(u => {
        const room = Math.min(src.troops![u], pick[u] + Math.max(0, cap - n));
        return (
          <label key={u} className="slider">
            <span>{UNIT_ICON[u]} {UNIT_LABEL[u]}</span>
            <input type="range" min={0} max={room} value={Math.min(pick[u], room)} disabled={!room} onChange={e => setPick({ ...pick, [u]: Math.min(room, Number(e.target.value)) })} />
            <b>{pick[u]} / {room}</b>
          </label>
        );
      })}
      {target && <div className="forecast">
        <div><b>{hostile ? 'Landung bei' : 'Übersetzen nach'} {MAP[target].name}</b> · {rounds} {rounds === 1 ? 'Runde' : 'Runden'} auf See</div>
        {fc && <div>Kraft <b>{fmt(fc.pa)}</b> gegen <b>{fmt(fc.pd)}</b> <span className={fc.pa > fc.pd * 1.2 ? 'good' : fc.pa < fc.pd / 1.2 ? 'bad' : 'even'}>{fc.pa > fc.pd * 1.2 ? 'Klarer Vorteil.' : fc.pa < fc.pd / 1.2 ? 'Gegner klar stärker.' : 'Knapp.'}</span></div>}
        {hostile && !dst?.troops && <div className="fine">Die Truppen dort sind unbekannt.</div>}
        {hostile && dst?.fleet?.war ? <div className="warn">Dort liegen {dst.fleet.war} Kriegsschiffe: Jedes versenkt einen Transporter, wenn dein Begleitschutz es nicht bindet.</div> : null}
        {ally && <div className="warn">Das ist ein Mitglied deiner Allianz. Ein Angriff ist erlaubt, steht aber als Verrat in der Chronik.</div>}
      </div>}
      <p className="fine">Fahrzeit nach Seeweg (Luftlinie × 1,3). Truppen auf See können nicht kämpfen, bis sie landen. Nach der Landung segeln die Schiffe leer zurück.</p>
      <div className="row-end"><button className="btn-ghost-dark" onClick={close}>Abbrechen</button><button className="btn-gold" disabled={!target || !n || need > trans || trans > fleet.trans} onClick={go}>{!target ? 'Ziel wählen' : hostile ? 'Landung befehlen' : 'Übersetzen'}</button></div>
    </div>
  );
}

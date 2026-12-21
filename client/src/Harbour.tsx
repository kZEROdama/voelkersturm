import type { View } from './api';
import { MAP } from '../../shared/map';
import { PERK_DISCOUNT, BERTHS_PER_LEVEL, BUILDINGS, FISH_FOOD, ROMAN, SHIPS, shipClass, shipKm } from '../../shared/rules';
import type { Ship } from '../../shared/rules';
import { costText } from '../../shared/engine';
import type { Order } from '../../shared/types';
import { fmt } from './util';

/** Harbour of an own coastal territory: berths, ships, fishing, upgrade. Rules from the mockup. */
export function HarbourPanel({ view, id, send }: { view: View; id: string; send: (o: Order) => Promise<boolean> }) {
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
      <p className="fine">Übers Meer: Gebiet wählen, «Truppen bewegen» und eine Küste anklicken. Die Schiffe wählst du im Angriffsfenster.</p>
    </section>
  );
}

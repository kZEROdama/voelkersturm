import { useState } from 'react';
import type { View } from './api';
import { MAP } from '../../shared/map';
import { BUILDINGS, CITY_LABEL, CONTINENTS, FORTRESS_BONUS, RES, RES_ICON, SIEGE_BREAK, TERRAIN_BONUS, TERRAIN_LABEL, UNITS, UNIT_COST, UNIT_ICON, UNIT_LABEL, UNIT_NAMES, WALL_BONUS, ROMAN, HARVEST_BASE, HARVEST_MISS, CITY_PROD, RES_BUILDING, RES_LABEL, PERK_TEXT, PERK_DISCOUNT, WERK_BONUS } from '../../shared/rules';
import type { Perk } from '../../shared/rules';
import type { Building, Troops, Unit } from '../../shared/rules';
import { combatRound, costText, specialityBoost, stageMult } from '../../shared/engine';
import type { Order } from '../../shared/types';
import { fmt } from './util';
import { HarbourPanel } from './Harbour';
import { landReach, seaReach } from './reach';
import { MAX_SEA_ROUNDS, SOLDIERS_PER_TRANSPORT } from '../../shared/rules';
import { seaKm, seaRounds } from '../../shared/engine';

const sum = (t: Partial<Troops> | null) => (t ? UNITS.reduce((s, u) => s + (t[u] || 0), 0) : 0);

export function TerritoryPanel({ view, id, send, moveFrom, setMoveFrom }: { view: View; id: string; send: (o: Order) => Promise<boolean>; moveFrom: string | null; setMoveFrom: (id: string | null) => void }) {
  const m = MAP[id], t = view.territories[id], me = view.me;
  const owner = view.players.find(p => p.id === t.owner);
  const mine = !!me && t.owner === me.id;
  const [unit, setUnit] = useState<Unit>('nah');
  const [n, setN] = useState(20);
  const free = t.capacity - sum(t.troops) - sum(t.training);
  const trainLeft = t.trainLimit - sum(t.training);
  const werk = t.buildings.werk || 0;
  const hitHarvest = (k: string, hit: boolean) => Math.round(HARVEST_BASE * (hit ? 1 : HARVEST_MISS) * CITY_PROD[t.ruin ? 'dorf' : t.city] * (m.weights[k] || 0) / 100 * (k === m.res ? specialityBoost(m, werk) : 1));
  const perk = (p: Perk) => !!me && Object.entries(view.territories).some(([tid, x]) => x.owner === me.id && MAP[tid].perk === p);
  const cheaper = (c: Partial<Record<string, number>>, on: boolean) => on ? Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round((v || 0) * PERK_DISCOUNT)])) : c;

  if (moveFrom && moveFrom !== id) return <MoveDialog view={view} from={moveFrom} to={id} send={send} close={() => setMoveFrom(null)} />;

  return (
    <div className="panel">
      <div className="row-between"><h2 className="serif">{m.name}</h2>{owner && <span className="chip" style={{ borderColor: owner.color }}>{owner.realm}</span>}</div>
      <p className="fine">{CITY_LABEL[t.city]}{t.ruin ? ' (Ruine)' : ''} · {TERRAIN_LABEL[m.terrain]}{TERRAIN_BONUS[m.terrain] ? ` (+${TERRAIN_BONUS[m.terrain] * 100} % Verteidigung)` : ''} · {CONTINENTS[m.continent]}{m.port ? (t.buildings.hafen ? ` · ⚓ Hafen ${t.buildings.hafen}` : ' · Küste') : ''} · Losnummer <b>{t.number}</b></p>
      <p className="speciality">Spezialität <b>{RES_ICON[m.res]} {RES_LABEL[m.res]}</b> (40 %) · daneben {RES_ICON[m.res2]} {RES_LABEL[m.res2]} (20 %)</p>
      {m.perk && <p className="perk">★ Regionaler Vorteil: {PERK_TEXT[m.perk]}{m.perk !== 'minen' ? ', für dein ganzes Reich, solange du das Gebiet hältst' : ''}</p>}
      <div className="harvest">
        {RES.map(k => <div key={k} className={k === m.res ? 'main' : ''} title={`${k}: ${hitHarvest(k, false)} pro Runde, ${hitHarvest(k, true)} wenn die ${t.number} gezogen wird`}><span>{RES_ICON[k]}</span><b>{hitHarvest(k, false)}</b><small>/{hitHarvest(k, true)}</small></div>)}
      </div>
      <h3>Truppen{t.troops && <span className="fine"> · {fmt(sum(t.troops))} / {fmt(t.capacity)} (höchstens)</span>}</h3>
      {t.troops ? (
        <div className="troops">{UNITS.map(u => <div key={u}><span>{UNIT_ICON[u]} {UNIT_LABEL[u]}</span><b>{fmt(t.troops![u])}</b>{t.training[u] ? <small> +{t.training[u]}</small> : null}</div>)}</div>
      ) : <p className="fine">Unbekannt: Hier hast du keine Späher in der Nähe.</p>}
      {Object.keys(t.buildings).length > 0 && <p className="fine">Gebäude: {(Object.keys(t.buildings) as Building[]).map(b => BUILDINGS[b].label + (BUILDINGS[b].max > 1 ? ' ' + t.buildings[b] : '')).join(', ')}</p>}
      {!mine && t.fleet && (t.fleet.trans + t.fleet.war > 0) && <p className="fine">Im Hafen: {t.fleet.trans} Transporter, {t.fleet.war} Kriegsschiffe</p>}
      {mine && t.jobs.length > 0 && <p className="fine">Im Bau: {t.jobs.map(j => (j.kind === 'stage' ? `Rathaus ${ROMAN[j.level - 1]}` : j.kind === 'ship' ? (j.ship === 'war' ? 'Kriegsschiff' : 'Transportschiff') : BUILDINGS[j.building!].label + (BUILDINGS[j.building!].max > 1 ? ' ' + j.level : '')) + ` (noch ${j.left} ${j.left === 1 ? 'Runde' : 'Runden'})`).join(', ')}</p>}

      {mine && me && (
        <>
          <div className="actions">
            <button className="btn-gold" onClick={() => setMoveFrom(id)} disabled={me.generalsFree <= 0}>Truppen bewegen</button>
            {t.taken && t.city !== 'dorf' && <button className="btn-red" onClick={() => send({ type: 'raze', at: id })}>Stadt schleifen</button>}
          </div>
          {me.generalsFree <= 0 && <p className="fine">Alle {me.generals} Heerführer sind unterwegs. Einer wird frei, sobald sein Heer ankommt.</p>}
          <h3>Ausbilden</h3>
          <p className="fine">Plätze frei: {fmt(Math.max(0, free))} von {fmt(t.capacity)} · diese Runde noch {Math.max(0, trainLeft)} von {t.trainLimit}</p>
          <div className="pills">{UNITS.map(u => <button key={u} className={unit === u ? 'on' : ''} aria-pressed={unit === u} onClick={() => setUnit(u)}>{UNIT_ICON[u]} {UNIT_NAMES[u][me.stage - 1]}</button>)}</div>
          <div className="recruit">
            <input type="number" min={1} max={Math.max(1, Math.min(free, trainLeft))} value={n} onChange={e => setN(Math.max(1, Number(e.target.value) || 1))} aria-label="Anzahl" />
            <span className="fine">{costText(cheaper(UNIT_COST[unit], unit === 'reit' && perk('reiterei')), n)}{unit === 'reit' && perk('reiterei') ? ' (−10 %)' : ''}</span>
            <button className="btn-gold" onClick={() => send({ type: 'recruit', at: id, unit, n })}>Ausbilden</button>
          </div>
          <WerkCard id={id} lvl={werk} stage={me.stage} building={t.jobs.some(j => j.building === 'werk')} send={send} />
          <h3>Bauen</h3>
          <div className="builds">
            {(Object.keys(BUILDINGS) as Building[]).map(b => {
              const def = BUILDINGS[b], lvl = (t.buildings[b] || 0) + 1;
              if (b === 'stadtrechte' && t.city !== 'dorf') return null;
              if (lvl > def.max) return null;
              if (def.needs && !def.needs.includes(t.city)) return null;
              if (b === 'werk' || b === 'fischerei' || (b === 'hafen' && (!m.port || t.buildings.hafen))) return null;
              const locked = me.stage < def.minStage;
              return (
                <div key={b} className="build">
                  <div><b>{def.label}{def.max > 1 ? ` ${lvl}` : ''}</b><span className="fine">{def.text}</span><span className="fine">{costText(cheaper(def.cost(lvl), b === 'festung' && perk('festung')))}{b === 'festung' && perk('festung') ? ' (−10 %)' : ''} · {def.rounds(lvl)} {def.rounds(lvl) === 1 ? 'Runde' : 'Runden'}</span></div>
                  <button className="btn-ghost-dark" disabled={locked} onClick={() => send({ type: 'build', at: id, building: b })}>{locked ? `ab Stufe ${ROMAN[def.minStage - 1]}` : 'Bauen'}</button>
                </div>
              );
            })}
          </div>
          {!!t.buildings.hafen && <HarbourPanel view={view} id={id} send={send} />}
        </>
      )}
      {!mine && me && <p className="fine">Um hier anzugreifen: Wähle eines deiner Gebiete, klicke «Truppen bewegen» und dann dieses Gebiet.</p>}
    </div>
  );
}

function MoveDialog({ view, from, to, send, close }: { view: View; from: string; to: string; send: (o: Order) => Promise<boolean>; close: () => void }) {
  const src = view.territories[from], dst = view.territories[to], me = view.me!;
  const byLand = landReach(view, from).has(to);
  const bySea = !byLand && seaReach(view, from).has(to);
  const fleet = src.fleet ?? { trans: 0, war: 0, fishing: true };
  const all = src.troops as Troops;
  const [trans, setTrans] = useState(() => Math.max(fleet.trans ? 1 : 0, Math.min(fleet.trans, Math.ceil(sum(all) / SOLDIERS_PER_TRANSPORT))));
  const [escort, setEscort] = useState(0);
  const cap = bySea ? trans * SOLDIERS_PER_TRANSPORT : sum(all);
  /** Shrink the chosen troops so they fit on board, filling up to the limit. */
  const fit = (p: Troops, c: number): Troops => { const t = sum(p); if (t <= c) return p; const k = c / t; const q = Object.fromEntries(UNITS.map(u => [u, Math.floor(p[u] * k)])) as Troops; let rest = c - sum(q); for (const u of UNITS) { const add = Math.min(rest, p[u] - q[u]); q[u] += add; rest -= add; } return q; };
  const [pick, setPick] = useState<Troops>(() => bySea ? fit({ ...all }, trans * SOLDIERS_PER_TRANSPORT) : { ...all });
  const n = sum(pick);
  const setShips = (k: number) => { setTrans(k); setPick(fit(pick, k * SOLDIERS_PER_TRANSPORT)); };
  const rounds = bySea ? seaRounds(MAP, from, to, me.stage) : 0;
  const attack = dst.owner !== me.id;
  const allied = !!dst.owner && dst.owner !== me.id && !!view.alliances.find(a => a.id === me.alliance)?.members.includes(dst.owner);
  let forecast: null | { pa: number; pd: number; att: number; def: number } = null;
  if (attack && dst.troops) {
    const defStage = view.players.find(p => p.id === dst.owner)?.stage ?? 1;
    let bonus = TERRAIN_BONUS[MAP[to].terrain];
    if (pick.bel < SIEGE_BREAK) bonus += (dst.buildings.mauer ? WALL_BONUS : 0) + (dst.buildings.festung ? FORTRESS_BONUS : 0);
    const r = combatRound({ troops: pick, mult: stageMult(me.stage) }, { troops: dst.troops, mult: (dst.owner ? stageMult(defStage) : 1) * (1 + bonus) });
    forecast = { pa: r.pa, pd: r.pd, att: sum(r.attLoss), def: sum(r.defLoss) };
  }
  const go = async () => { if (await send(bySea ? { type: 'sail', from, to, troops: pick, escort, trans } : { type: 'move', from, to, troops: pick })) close(); };
  const noWay = !byLand && !bySea;
  return (
    <div className="panel">
      <h2 className="serif">{attack ? 'Angriff' : 'Verlegen'}: {MAP[from].name} → {MAP[to].name}</h2>
      {allied && <p className="warn">Das ist ein Mitglied deiner Allianz. Ein Angriff ist erlaubt, steht aber als Verrat in der Chronik.</p>}
      {noWay && <p className="warn">{MAP[to].name} ist von hier nicht erreichbar. Über Land geht es nur durch eigenes Gebiet{MAP[from].port && MAP[to].port ? (src.buildings.hafen ? `, übers Meer ist es zu weit (höchstens ${MAX_SEA_ROUNDS} Runden).` : `. Übers Meer braucht ${MAP[from].name} einen Hafen.`) : '.'}</p>}
      {bySea && <>
        <p className="fine">⛵ Übers Meer ab dem Hafen {MAP[from].name} · {fmt(seaKm(MAP, from, to))} km Seeweg · {rounds} {rounds === 1 ? 'Runde' : 'Runden'} auf See.{attack ? ' Landung an der Küste.' : ''}</p>
        {!fleet.trans && <p className="warn">Im Hafen liegt kein Transporter. Bau zuerst Transportschiffe im Hafen.</p>}
        <label className="slider"><span>⛵ Transporter</span><input type="range" min={fleet.trans ? 1 : 0} max={fleet.trans} value={trans} disabled={!fleet.trans} onChange={e => setShips(Number(e.target.value))} /><b>{trans} / {fleet.trans}</b></label>
        <label className="slider"><span>⚔ Kriegsschiffe</span><input type="range" min={0} max={fleet.war} value={escort} disabled={!fleet.war} onChange={e => setEscort(Number(e.target.value))} /><b>{escort} / {fleet.war}</b></label>
        {attack && dst.fleet?.war ? <p className="warn">Dort liegen {dst.fleet.war} Kriegsschiffe: Jedes versenkt einen Transporter, wenn dein Begleitschutz es nicht bindet.</p> : null}
      </>}
      {!noWay && <>
        <div className="row-between"><span className="fine">Truppen {fmt(n)} / {fmt(cap)}{bySea ? ` (je Transporter ${SOLDIERS_PER_TRANSPORT})` : ''}</span><button className="link" onClick={() => setPick(fit({ ...all }, cap))}>Max</button></div>
        <div className="cc-bar"><i style={{ width: Math.min(100, n / Math.max(1, cap) * 100) + '%' }} className={n >= cap ? 'full' : ''} /></div>
        {UNITS.map(u => {
          const room = Math.min(all[u], pick[u] + Math.max(0, cap - n));
          return (
            <label key={u} className="slider">
              <span>{UNIT_ICON[u]} {UNIT_LABEL[u]}</span>
              <input type="range" min={0} max={room} value={Math.min(pick[u], room)} disabled={!room} onChange={e => setPick({ ...pick, [u]: Math.min(room, Number(e.target.value)) })} />
              <b>{pick[u]} / {room}</b>
            </label>
          );
        })}
      </>}
      {forecast && (
        <div className="forecast">
          <div>Kraft <b>{fmt(forecast.pa)}</b> gegen <b>{fmt(forecast.pd)}</b></div>
          <div>Erwartet in der ersten Kampfrunde: du −{fmt(forecast.att)}, Gegner −{fmt(forecast.def)}</div>
          <div className={forecast.pa > forecast.pd * 1.2 ? 'good' : forecast.pa < forecast.pd / 1.2 ? 'bad' : 'even'}>{forecast.pa > forecast.pd * 1.2 ? 'Klarer Vorteil.' : forecast.pa < forecast.pd / 1.2 ? 'Gegner klar stärker.' : 'Knapp.'}</div>
        </div>
      )}
      {attack && !dst.troops && <p className="fine">Die Truppen dort sind unbekannt.</p>}
      <p className="fine">Fremdes Land kann man nicht durchqueren, auch nicht das von Verbündeten. Übers Meer geht es nur mit Transportern aus einem eigenen Hafen. Unterwegs kostet jeder Soldat 1 Nahrung pro Runde.</p>
      <div className="row-end"><button className="btn-ghost-dark" onClick={close}>Abbrechen</button><button className="btn-gold" disabled={noWay || n === 0 || (bySea && (!trans || Math.ceil(n / SOLDIERS_PER_TRANSPORT) > trans))} onClick={go}>{bySea ? (attack ? 'Landung befehlen' : 'Übersetzen') : attack ? (view.world.mode === 'live' ? 'Sofort angreifen' : 'Angreifen') : 'Verlegen'}</button></div>
    </div>
  );
}

/** The resource building of a territory: one per territory, levels 1 to 5, +25 % on the speciality each. */
function WerkCard({ id, lvl, stage, building, send }: { id: string; lvl: number; stage: number; building: boolean; send: (o: Order) => Promise<boolean> }) {
  const m = MAP[id], def = BUILDINGS.werk, name = RES_BUILDING[m.res], next = lvl + 1;
  const maxed = lvl >= def.max, need = maxed ? 0 : def.stageFor!(next), locked = !maxed && stage < need;
  return (
    <div className="werk">
      <div className="row-between"><b>{RES_ICON[m.res]} {name}</b><span className="fine">{lvl ? `Stufe ${lvl} · +${Math.round(lvl * WERK_BONUS * 100)} % ${RES_LABEL[m.res]}` : 'noch nicht gebaut'}</span></div>
      <div className="pips">{Array.from({ length: def.max }, (_, i) => <span key={i} className={i < lvl ? 'on' : ''} />)}</div>
      <p className="fine">{maxed ? 'Höchste Stufe erreicht. Mehr Ertrag gibt es jetzt nur über Handel oder neue Gebiete.' : `Stufe ${next}: ${costText(def.cost(next))} · ${def.rounds(next)} ${next === 1 ? 'Runde' : 'Runden'} · braucht Rathaus ${ROMAN[need - 1]}`}</p>
      <button className="btn-ghost-dark wide" disabled={maxed || locked || building} onClick={() => send({ type: 'build', at: id, building: 'werk' })}>
        {maxed ? 'Maximum erreicht (Stufe 5)' : building ? 'Wird gebaut …' : locked ? `Erst ab Rathaus ${ROMAN[need - 1]} (du hast ${ROMAN[stage - 1]})` : `${lvl ? `Ausbauen auf Stufe ${next}` : `${name} bauen`} (+25 %)`}
      </button>
      <p className="fine">Ein Rohstoffgebäude pro Gebiet, höchstens Stufe 5. Wird das Gebiet erobert, sinkt es um eine Stufe.</p>
    </div>
  );
}

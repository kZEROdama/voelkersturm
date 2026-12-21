import { useState } from 'react';
import type { View } from './api';
import { MAP } from '../../shared/map';
import { BUILDINGS, PERK_DISCOUNT, RES, RES_BUILDING, RES_ICON, ROMAN, UNITS, UNIT_COST, UNIT_ICON, UNIT_LABEL, UNIT_NAMES } from '../../shared/rules';
import type { Building, Unit } from '../../shared/rules';
import type { Order } from '../../shared/types';
import type { TerritoryView } from '../../shared/view';
import { fmt } from './util';

const ORDER: Record<string, number> = { hauptstadt: 0, stadt: 1, dorf: 2 };

/** Overview below the world map: all own cities with building levels and troop strength. */
export function CityStrip({ view, selected, onShow, send }: { view: View; selected: string | null; onShow: (id: string) => void; send: (o: Order) => Promise<boolean> }) {
  const me = view.me;
  const [villages, setVillages] = useState(false);
  if (!me) return null;
  const own = Object.entries(view.territories).filter(([, t]) => t.owner === me.id)
    .sort(([a, x], [b, y]) => ORDER[x.city] - ORDER[y.city] || MAP[a].name.localeCompare(MAP[b].name, 'de'));
  const cities = own.filter(([, t]) => t.city !== 'dorf');
  const shown = villages ? own : cities;
  const total = (t: (typeof own)[number][1]) => t.troops ? UNITS.reduce((s, u) => s + t.troops![u], 0) : 0;
  const all = own.reduce((s, [, t]) => s + total(t), 0);
  const mine = view.armies.filter(a => a.own).reduce((s, a) => s + (a.size ?? 0), 0);
  return (
    <section className="citystrip">
      <div className="row-between">
        <h3>Meine Städte <span className="fine">· {cities.length} {cities.length === 1 ? 'Stadt' : 'Städte'}, {own.length - cities.length} {own.length - cities.length === 1 ? 'Dorf' : 'Dörfer'} · {fmt(all)} Soldaten in Gebieten{mine ? `, ${fmt(mine)} unterwegs` : ''}</span></h3>
        <label className="check dark"><input type="checkbox" checked={villages} onChange={e => setVillages(e.target.checked)} /> Dörfer auch zeigen</label>
      </div>
      <div className="citycards">
        {shown.map(([id, t]) => {
          const m = MAP[id], n = total(t), fill = Math.min(100, (n / Math.max(1, t.capacity)) * 100);
          const blds = (Object.keys(t.buildings) as Building[]).filter(b => b !== 'stadtrechte' && t.buildings[b]);
          const training = UNITS.reduce((s, u) => s + (t.training[u] || 0), 0);
          return (
            <div key={id} className={'citycard' + (id === selected ? ' on' : '')}>
            <button className="cc-show" onClick={() => onShow(id)} title={`${m.name} auf der Karte zeigen`}>
              <span className="cc-head"><b>{t.city === 'hauptstadt' ? '👑' : t.city === 'stadt' ? '🏰' : '🏠'} {m.name}</b><span className="fine">{RES_ICON[m.res]} · Los {t.number}</span></span>
              <span className="cc-troops"><b title="Truppen / höchstmögliche Anzahl" style={{ whiteSpace: 'nowrap' }}>⚔️ {fmt(n)} / {fmt(t.capacity)}</b>{training ? <span className="fine">+{training} in Ausbildung</span> : null}</span>
              <span className="cc-bar"><i style={{ width: fill + '%' }} className={fill >= 90 ? 'full' : ''} /></span>
              {t.troops && <span className="cc-units">{UNITS.map(u => <span key={u} title={UNIT_LABEL[u]}>{UNIT_ICON[u]} {fmt(t.troops![u])}</span>)}</span>}
              <span className="cc-blds">
                {blds.length === 0 && <span className="fine">Noch keine Gebäude</span>}
                {blds.map(b => <span key={b} className="pill">{b === 'werk' ? RES_BUILDING[m.res] : BUILDINGS[b].label}{BUILDINGS[b].max > 1 ? ' ' + ROMAN[t.buildings[b]! - 1] : ''}</span>)}
              </span>
              {t.jobs.length > 0 && <span className="fine cc-jobs">🔨 {t.jobs.map(j => (j.kind === 'stage' ? `Rathaus ${ROMAN[j.level - 1]}` : j.kind === 'ship' ? 'Schiff' : (j.building === 'werk' ? RES_BUILDING[m.res] : BUILDINGS[j.building!].label) + (BUILDINGS[j.building!]?.max > 1 ? ' ' + ROMAN[j.level - 1] : '')) + ` (${j.left} R)`).join(', ')}</span>}
            </button>
            <QuickBuild view={view} id={id} t={t} send={send} />
            <Recruit view={view} id={id} t={t} send={send} />
            </div>
          );
        })}
        {shown.length === 0 && <p className="fine">Du hast gerade keine Städte.</p>}
      </div>
    </section>
  );
}

/** Train troops right from the city card: unit, number, Max and go. */
function Recruit({ view, id, t, send }: { view: View; id: string; t: TerritoryView; send: (o: Order) => Promise<boolean> }) {
  const me = view.me!;
  const [unit, setUnit] = useState<Unit>('nah');
  const [n, setN] = useState(10);
  const sum = (x: Partial<Record<Unit, number>> | null) => (x ? UNITS.reduce((s, u) => s + (x[u] || 0), 0) : 0);
  const free = Math.max(0, t.capacity - sum(t.troops) - sum(t.training));
  const left = Math.max(0, t.trainLimit - sum(t.training));
  const cheap = unit === 'reit' && Object.entries(view.territories).some(([tid, x]) => x.owner === me.id && MAP[tid].perk === 'reiterei');
  const cost = Object.fromEntries(Object.entries(UNIT_COST[unit]).map(([k, v]) => [k, Math.round((v || 0) * (cheap ? PERK_DISCOUNT : 1))])) as Partial<Record<string, number>>;
  const afford = Math.min(...RES.filter(k => cost[k]).map(k => Math.floor(me.stock[k] / cost[k]!)));
  const max = Math.max(0, Math.min(free, left, afford));
  const why = max === 0 ? (free === 0 ? 'Kein Platz mehr' : left === 0 ? 'Diese Runde schon voll ausgebildet' : 'Zu wenig Rohstoffe') : '';
  return (
    <div className="cc-recruit">
      <div className="cc-units-pick">{UNITS.map(u => <button key={u} className={unit === u ? 'on' : ''} aria-pressed={unit === u} title={`${UNIT_NAMES[u][me.stage - 1]} (${UNIT_LABEL[u]})`} onClick={() => setUnit(u)}>{UNIT_ICON[u]}</button>)}</div>
      <div className="cc-recruit-row">
        <input type="number" min={1} value={n} aria-label="Anzahl ausbilden" onChange={e => setN(Math.max(1, Math.floor(Number(e.target.value)) || 1))} />
        <button className="btn-ghost-dark" disabled={!max} onClick={() => setN(max)} title={`Höchstens ${max}`}>Max</button>
        <button className="btn-gold" disabled={!max || n > max} title={why || (n > max ? `Höchstens ${max}` : '')} onClick={() => send({ type: 'recruit', at: id, unit, n })}>Ausbilden</button>
      </div>
      <span className="fine">{UNIT_NAMES[unit][me.stage - 1]} · {RES.filter(k => cost[k]).map(k => `${RES_ICON[k]} ${fmt(cost[k]! * n)}`).join(' ')}{why ? ` · ${why}` : ` · max ${fmt(max)}`}</span>
    </div>
  );
}

const QUICK: { b: Building; icon: string }[] = [{ b: 'mauer', icon: '🧱' }, { b: 'festung', icon: '🏯' }, { b: 'hafen', icon: '⚓' }];
/** Build walls, fortress and harbour right from the city card. */
function QuickBuild({ view, id, t, send }: { view: View; id: string; t: TerritoryView; send: (o: Order) => Promise<boolean> }) {
  const me = view.me!, m = MAP[id];
  const perk = Object.entries(view.territories).some(([tid, x]) => x.owner === me.id && MAP[tid].perk === 'festung');
  const items = QUICK.filter(({ b }) => b !== 'hafen' || m.port).filter(({ b }) => !BUILDINGS[b].needs || BUILDINGS[b].needs!.includes(t.city));
  if (!items.length) return null;
  return (
    <div className="cc-build">
      {items.map(({ b, icon }) => {
        const def = BUILDINGS[b], have = t.buildings[b] || 0, lvl = have + 1;
        const job = t.jobs.find(j => j.building === b);
        const done = have >= def.max;
        const locked = me.stage < def.minStage;
        const raw = def.cost(lvl), cost = b === 'festung' && perk ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.round((v || 0) * PERK_DISCOUNT)])) : raw;
        const poor = RES.some(k => (cost[k] || 0) > me.stock[k]);
        const name = def.label + (def.max > 1 ? ' ' + ROMAN[(done ? have : lvl) - 1] : '');
        const costText = RES.filter(k => cost[k]).map(k => `${RES_ICON[k]} ${fmt(cost[k]!)}`).join(' ');
        const title = done ? `${name}: gebaut` : job ? `${name}: im Bau, noch ${job.left} ${job.left === 1 ? 'Runde' : 'Runden'}` : locked ? `${name}: ab Rathaus Stufe ${ROMAN[def.minStage - 1]}` : `${name} bauen: ${costText} · ${def.rounds(lvl)} ${def.rounds(lvl) === 1 ? 'Runde' : 'Runden'}${poor ? ' · zu wenig Rohstoffe' : ''}`;
        return (
          <button key={b} className={'cc-bbtn' + (done ? ' done' : job ? ' busy' : '')} disabled={done || !!job || locked || poor} title={title} onClick={() => send({ type: 'build', at: id, building: b })}>
            <span>{icon} {name}</span>
            <small>{done ? '✓ gebaut' : job ? `🔨 noch ${job.left} R` : locked ? `ab Stufe ${ROMAN[def.minStage - 1]}` : costText}</small>
          </button>
        );
      })}
    </div>
  );
}

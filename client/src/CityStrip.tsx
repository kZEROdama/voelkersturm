import { useState } from 'react';
import type { View } from './api';
import { MAP } from '../../shared/map';
import { BERTHS_PER_LEVEL, FISH_FOOD, SHIPS, BUILDINGS, PERK_DISCOUNT, RES, RES_BUILDING, RES_ICON, ROMAN, WONDERS, UNITS, UNIT_COST, UNIT_ICON, UNIT_LABEL, UNIT_NAMES } from '../../shared/rules';
import type { Building, Ship, Unit } from '../../shared/rules';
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
  const shown = villages ? own : own.filter(([id, t]) => t.city !== 'dorf' || id === selected);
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

/** The selected own territory, shown at the top right next to the map: build and train without scrolling down. */
export function CityActions({ view, id, send }: { view: View; id: string; send: (o: Order) => Promise<boolean> }) {
  const t = view.territories[id], m = MAP[id];
  if (!view.me || !t || t.owner !== view.me.id) return null;
  const n = t.troops ? UNITS.reduce((s, u) => s + t.troops![u], 0) : 0;
  return (
    <div className="panel cityactions">
      <div className="row-between"><h3>{t.city === 'hauptstadt' ? '👑' : t.city === 'stadt' ? '🏰' : '🏠'} {m.name} · Bauen & Ausbilden</h3><span className="fine" style={{ whiteSpace: 'nowrap' }}>⚔️ {fmt(n)} / {fmt(t.capacity)}</span></div>
      {t.jobs.length > 0 && <p className="fine cc-jobs">🔨 {t.jobs.map(j => (j.kind === 'stage' ? `Rathaus ${ROMAN[j.level - 1]}` : j.kind === 'ship' ? 'Schiff' : (j.building === 'werk' ? RES_BUILDING[m.res] : BUILDINGS[j.building!].label) + (BUILDINGS[j.building!]?.max > 1 ? ' ' + ROMAN[j.level - 1] : '')) + ` (${j.left} R)`).join(', ')}</p>}
      <QuickBuild view={view} id={id} t={t} send={send} />
      <Recruit key={id} view={view} id={id} t={t} send={send} />
    </div>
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

/** Build everything right from the city card: resource building (Gutshof …), barracks, town rights, walls, fortress, harbour, fishery and ships. */
function QuickBuild({ view, id, t, send }: { view: View; id: string; t: TerritoryView; send: (o: Order) => Promise<boolean> }) {
  const me = view.me!, m = MAP[id];
  const hasPerk = (p: string) => Object.entries(view.territories).some(([tid, x]) => x.owner === me.id && MAP[tid].perk === p);
  const disc = (c: Partial<Record<string, number>>, on: boolean) => on ? Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round((v || 0) * PERK_DISCOUNT)])) : c;
  const costLine = (c: Partial<Record<string, number>>) => RES.filter(k => c[k]).map(k => `${RES_ICON[k]} ${fmt(c[k]!)}`).join(' ');
  const poor = (c: Partial<Record<string, number>>) => RES.some(k => (c[k] || 0) > me.stock[k]);
  const items: { b: Building; icon: string; label: string }[] = [
    { b: 'werk' as Building, icon: RES_ICON[m.res], label: RES_BUILDING[m.res] },
    { b: 'stadtrechte' as Building, icon: '📜', label: 'Stadtrechte' },
    { b: 'kaserne' as Building, icon: '⚔️', label: 'Kaserne' },
    { b: 'mauer' as Building, icon: '🧱', label: 'Stadtmauer' },
    { b: 'festung' as Building, icon: '🏯', label: 'Festung' },
    ...(m.port ? [{ b: 'hafen' as Building, icon: '⚓', label: 'Hafen' }] : []),
    ...(t.buildings.hafen ? [{ b: 'fischerei' as Building, icon: '🎣', label: 'Fischerei' }] : []),
    ...(WONDERS[id] ? [{ b: 'wunder' as Building, icon: WONDERS[id].icon, label: WONDERS[id].name }] : []),
  ].filter(({ b }) => !BUILDINGS[b].needs || BUILDINGS[b].needs!.includes(t.city));
  const lvlName = (b: Building, l: number) => BUILDINGS[b].max > 1 ? ' ' + ROMAN[l - 1] : '';
  const fleet = t.fleet ?? { trans: 0, war: 0, fishing: true };
  const berths = (t.buildings.hafen || 0) * BERTHS_PER_LEVEL, used = fleet.trans + fleet.war + t.jobs.filter(j => j.kind === 'ship').length;
  return (
    <>
      <div className="cc-build">
        {items.map(({ b, icon, label }) => {
          const def = BUILDINGS[b], have = t.buildings[b] || 0, lvl = have + 1;
          const job = t.jobs.find(j => j.building === b);
          const done = have >= def.max;
          const need = done ? 0 : def.stageFor ? def.stageFor(lvl) : def.minStage;
          const locked = !done && me.stage < need;
          const cost = disc(def.cost(lvl), b === 'festung' && hasPerk('festung'));
          const name = label + lvlName(b, done ? have : lvl);
          const title = done ? `${label}${lvlName(b, have)}: fertig` : job ? `${name}: im Bau, noch ${job.left} ${job.left === 1 ? 'Runde' : 'Runden'}` : locked ? `${name}: ab Rathaus Stufe ${ROMAN[need - 1]}` : `${name} bauen: ${costLine(cost)} · ${def.rounds(lvl)} ${def.rounds(lvl) === 1 ? 'Runde' : 'Runden'} · ${def.text}${poor(cost) ? ' · zu wenig Rohstoffe' : ''}`;
          return (
            <button key={b} className={'cc-bbtn' + (b === 'wunder' ? ' wonderbtn' : '') + (done ? ' done' : job ? ' busy' : '')} disabled={done || !!job || locked || poor(cost)} title={title} onClick={() => send({ type: 'build', at: id, building: b })}>
              <span>{icon} {name}</span>
              <small>{done ? '✓ fertig' : job ? `🔨 noch ${job.left} R` : locked ? `ab Stufe ${ROMAN[need - 1]}` : costLine(cost)}</small>
            </button>
          );
        })}
      </div>
      {!!t.buildings.hafen && <div className="cc-build">
        {(Object.keys(SHIPS) as Ship[]).map(s => {
          const d = SHIPS[s], locked = me.stage < d.minStage, cost = disc(d.cost, hasPerk('schiffe')), full = used >= berths;
          const have = s === 'war' ? fleet.war : fleet.trans;
          return (
            <button key={s} className="cc-bbtn" disabled={locked || full || poor(cost)} title={locked ? `ab Rathaus Stufe ${ROMAN[d.minStage - 1]}` : full ? `Hafen voll (${used} von ${berths} Plätzen)` : `${d.label} bauen: ${costLine(cost)} · 1 Runde · ${d.text}`} onClick={() => send({ type: 'ship', at: id, ship: s })}>
              <span>{s === 'war' ? '⚔ Kriegsschiff' : '⛵ Transporter'} <b>{have}</b></span>
              <small>{locked ? `ab Stufe ${ROMAN[d.minStage - 1]}` : full ? 'Hafen voll' : costLine(cost)}</small>
            </button>
          );
        })}
        {!!t.buildings.fischerei && <button className="cc-bbtn" onClick={() => send({ type: 'fishing', at: id, on: !fleet.fishing })} title={fleet.fishing ? 'Fischerboote einholen' : 'Fischerboote auslaufen lassen'}>
          <span>🎣 {fleet.fishing ? 'Boote draussen' : 'Boote im Hafen'}</span>
          <small>{fleet.fishing ? `+${t.buildings.fischerei * FISH_FOOD} Nahrung · einholen` : 'auslaufen lassen'}</small>
        </button>}
      </div>}
    </>
  );
}

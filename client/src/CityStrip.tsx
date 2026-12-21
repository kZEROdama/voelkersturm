import { useState } from 'react';
import type { View } from './api';
import { MAP } from '../../shared/map';
import { BUILDINGS, RES_BUILDING, RES_ICON, ROMAN, UNITS, UNIT_ICON, UNIT_LABEL } from '../../shared/rules';
import type { Building } from '../../shared/rules';
import { fmt } from './util';

const ORDER: Record<string, number> = { hauptstadt: 0, stadt: 1, dorf: 2 };

/** Overview below the world map: all own cities with building levels and troop strength. */
export function CityStrip({ view, selected, onShow }: { view: View; selected: string | null; onShow: (id: string) => void }) {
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
            <button key={id} className={'citycard' + (id === selected ? ' on' : '')} onClick={() => onShow(id)} title={`${m.name} auf der Karte zeigen`}>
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
          );
        })}
        {shown.length === 0 && <p className="fine">Du hast gerade keine Städte.</p>}
      </div>
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent, WheelEvent as RWheelEvent } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import type { View } from './api';
import { MAP } from '../../shared/map';
import { RES_COLOR } from '../../shared/rules';

type Geo = { features: { id: string; geometry: GeoPermissibleObjects }[] };
const W = 1000, H = 520;
let geoCache: Promise<Geo> | null = null;
const loadGeo = () => (geoCache ??= fetch('/map.geo.json').then(r => r.json()));

export function MapView({ view, selected, onSelect, moveFrom, sailFrom, showNumbers, focus }: { view: View; selected: string | null; onSelect: (id: string) => void; moveFrom: string | null; sailFrom?: string | null; showNumbers: boolean; focus?: { id: string; n: number } | null }) {
  const [geo, setGeo] = useState<Geo | null>(null);
  const [t, setT] = useState({ k: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => { loadGeo().then(setGeo); }, []);

  const projection = useMemo(() => geoNaturalEarth1().fitExtent([[8, 8], [W - 8, H - 8]], { type: 'Sphere' }), []);
  const path = useMemo(() => geoPath(projection), [projection]);
  const shapes = useMemo(() => geo?.features.map(f => ({ id: f.id, d: path(f.geometry) || '' })) ?? [], [geo, path]);
  const centers = useMemo(() => Object.fromEntries(Object.values(MAP).map(m => [m.id, projection(m.center) ?? [0, 0]])), [projection]);
  // harbour site on the coast and a point a little out at sea for the ships
  const ports = useMemo(() => Object.fromEntries(Object.values(MAP).filter(m => m.port).map(m => {
    const [px, py] = projection(m.port!) ?? [0, 0], [cx, cy] = centers[m.id];
    const dx = px - cx, dy = py - cy, l = Math.hypot(dx, dy) || 1;
    return [m.id, { x: px, y: py, sx: px + (dx / l) * 6, sy: py + (dy / l) * 6, ang: Math.atan2(dy, dx) }];
  })), [projection, centers]);
  const color = Object.fromEntries(view.players.map(p => [p.id, p.color]));
  const friends = new Set(view.me ? [view.me.id, ...(view.alliances.find(a => a.id === view.me!.alliance)?.members ?? [])] : []);

  // centre on own capital once
  const centred = useRef(false);
  useEffect(() => {
    if (centred.current || !view.me?.capital) return; centred.current = true;
    const [cx, cy] = centers[view.me.capital]; const k = 2.4;
    setT({ k, x: W / 2 - cx * k, y: H / 2 - cy * k });
  }, [view.me?.capital, centers]);

  // jump to a territory chosen outside the map (realm table, capital button)
  useEffect(() => {
    if (!focus) return;
    const [cx, cy] = centers[focus.id];
    setT(o => { const k = Math.max(o.k, 3); return { k, x: W / 2 - cx * k, y: H / 2 - cy * k }; });
  }, [focus, centers]);

  const zoom = (f: number, px = W / 2, py = H / 2) => setT(o => { const k = Math.min(12, Math.max(1, o.k * f)); const r = k / o.k; return { k, x: px - (px - o.x) * r, y: py - (py - o.y) * r }; });
  const toSvg = (cx: number, cy: number) => { const m = svg.current!.getScreenCTM(); if (!m) return [cx, cy]; const p = new DOMPoint(cx, cy).matrixTransform(m.inverse()); return [p.x, p.y]; };
  const onWheel = (e: RWheelEvent) => { const [px, py] = toSvg(e.clientX, e.clientY); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, px, py); };
  const down = (e: RPointerEvent) => { drag.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y, moved: false }; };
  const move = (e: RPointerEvent) => {
    const d = drag.current; if (!d) return;
    const [ax, ay] = toSvg(d.x, d.y), [bx, by] = toSvg(e.clientX, e.clientY); const dx = bx - ax, dy = by - ay;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved) setT(o => ({ ...o, x: d.tx + dx, y: d.ty + dy }));
  };
  const up = () => { setTimeout(() => (drag.current = null), 0); };
  const click = (id: string) => { if (drag.current?.moved) return; onSelect(id); };

  const s = 1 / t.k; // keep labels the same size on screen
  const reachable = moveFrom ? new Set(MAP[moveFrom].land) : sailFrom ? new Set(Object.values(MAP).filter(m => m.port && m.id !== sailFrom).map(m => m.id)) : null;
  const boat = (fill: string, sail: string) => <g><path d="M7 0 Q3 -3.2 -6 -2.8 L-7 0 L-6 2.8 Q3 3.2 7 0 Z" fill={fill} stroke="#0f1720" strokeWidth="0.9" /><path d="M1.5 -4 L-2 -4 L-2 4 L1.5 4 Z" fill={sail} stroke="#0f1720" strokeWidth="0.6" /></g>;

  return (
    <div className="mapwrap">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="map" onWheel={onWheel} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} role="img" aria-label="Weltkarte">
        <rect width={W} height={H} fill="#16324a" />
        <g transform={`translate(${t.x} ${t.y}) scale(${t.k})`}>
          <path d={path({ type: 'Sphere' }) || ''} fill="#1d4363" />
          {shapes.map(sh => {
            const tv = view.territories[sh.id]; if (!tv) return null;
            const own = tv.owner ? color[tv.owner] : null;
            const fill = own ? own : tv.visible ? '#59646c' : '#3b464f';
            const sel = sh.id === selected, target = reachable?.has(sh.id);
            return <path key={sh.id} d={sh.d} fill={fill} fillOpacity={own ? (tv.visible ? 0.85 : 0.55) : 1} stroke={sel ? '#f3d48a' : target ? '#ffffff' : '#10202e'} strokeWidth={(sel ? 2.2 : target ? 1.4 : 0.5) * s} onClick={() => click(sh.id)} className="land"><title>{MAP[sh.id].name}</title></path>;
          })}
          {view.armies.map(a => {
            if (a.sea && ports[a.sea.port] && ports[a.target]) {
              const A = ports[a.sea.port], B = ports[a.target], k = 1 - a.sea.left / Math.max(1, a.sea.total);
              const mx = (A.sx + B.sx) / 2, my = (A.sy + B.sy) / 2 - Math.hypot(B.sx - A.sx, B.sy - A.sy) * 0.15;
              const bx = (1 - k) ** 2 * A.sx + 2 * (1 - k) * k * mx + k * k * B.sx, by = (1 - k) ** 2 * A.sy + 2 * (1 - k) * k * my + k * k * B.sy;
              return <g key={a.id} pointerEvents="none">
                <path d={`M${A.sx} ${A.sy} Q${mx} ${my} ${B.sx} ${B.sy}`} fill="none" stroke={color[a.owner]} strokeWidth={1.6 * s} strokeDasharray={`${4 * s} ${3 * s}`} opacity={0.9} />
                <g transform={`translate(${bx} ${by}) scale(${1.3 * s})`}>{boat('#6b4a2b', color[a.owner])}</g>
                <text x={bx} y={by - 9 * s} fontSize={8 * s} textAnchor="middle" className="maplabel">{a.size ?? '?'}{a.attack ? ' ⚔' : ''} · {a.sea.left} R</text>
              </g>;
            }
            const [x1, y1] = centers[a.at], [x2, y2] = centers[a.target];
            return <g key={a.id} pointerEvents="none"><line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color[a.owner]} strokeWidth={2.2 * s} strokeDasharray={`${5 * s} ${3 * s}`} markerEnd="url(#arrow)" />
              <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4 * s} fontSize={9 * s} textAnchor="middle" className="maplabel">{a.size ?? '?'}{a.attack ? ' ⚔' : ''}</text></g>;
          })}
          {Object.entries(ports).map(([id, P]) => {
            const tv = view.territories[id]; const lvl = tv?.buildings.hafen; if (!lvl) return null;
            const own = color[tv.owner ?? ''] ?? '#9fb0c0', f = tv.fleet, fish = tv.buildings.fischerei || 0;
            const ships = f ? [...Array(Math.min(f.trans, 5)).fill('t'), ...Array(Math.min(f.war, 5)).fill('w')] : [];
            return <g key={'h' + id} pointerEvents="none">
              <circle cx={P.x} cy={P.y} r={6 * s} fill="#0f1720" stroke={own} strokeWidth={1.2 * s} /><text x={P.x} y={P.y + 3.2 * s} fontSize={8 * s} textAnchor="middle">⚓</text>
              {t.k >= 1.8 && ships.map((k, i) => {
                const a = P.ang + (i - (ships.length - 1) / 2) * 0.38, r = 15;
                return <g key={i} transform={`translate(${P.x + Math.cos(a) * r * s} ${P.y + Math.sin(a) * r * s}) scale(${1.5 * s}) rotate(${(a * 180) / Math.PI + 90})`}>{k === 'w' ? boat('#5a3f26', own) : boat('#6b4a2b', '#d9c9a3')}</g>;
              })}
              {f?.fishing && fish > 0 && Array.from({ length: fish }, (_, i) => {
                const a = P.ang + (i - (fish - 1) / 2) * 0.6, r = 28 + (i % 2) * 7;
                return <g key={'f' + i} transform={`translate(${P.x + Math.cos(a) * r * s} ${P.y + Math.sin(a) * r * s}) scale(${1.2 * s})`}><g className="fishboat" style={{ animationDelay: `${i * 0.7}s` }}><path d="M5 0 Q2 -2.4 -4 -2 L-5 0 L-4 2 Q2 2.4 5 0 Z" fill="#8a6a44" stroke="#0f1720" strokeWidth="0.8" /><path d="M1 -3.6 L-2.5 0 L1 3.6 Z" fill="#f3e3bf" stroke="#0f1720" strokeWidth="0.5" /></g></g>;
              })}
            </g>;
          })}
          {Object.values(MAP).map(m => {
            const tv = view.territories[m.id]; const [x, y] = centers[m.id];
            const showDetail = t.k >= 1.8;
            return <g key={m.id} transform={`translate(${x} ${y})`} pointerEvents="none">
              {tv.city !== 'dorf' && <text y={-6 * s} fontSize={(tv.city === 'hauptstadt' ? 13 : 10) * s} textAnchor="middle">{tv.city === 'hauptstadt' ? '👑' : '🏰'}</text>}
              {showNumbers && showDetail && <g><circle r={7.4 * s} fill="#2a1d10" /><circle r={6.2 * s} fill="#f3e3bf" stroke={RES_COLOR[m.res]} strokeWidth={1.8 * s} /><text y={2.6 * s} fontSize={7.5 * s} textAnchor="middle" fill={tv.number === 6 || tv.number === 8 ? '#b3261e' : '#2a1d10'} fontWeight="700">{tv.number}</text></g>}
              {showDetail && tv.troops && <text y={14 * s} fontSize={8 * s} textAnchor="middle" className="maplabel">{friends.has(tv.owner ?? '') ? '' : '~'}{tv.troops.nah + tv.troops.fern + tv.troops.reit + tv.troops.bel}</text>}
              {t.k >= 3.2 && <text y={22 * s} fontSize={7 * s} textAnchor="middle" className="mapname">{m.name}</text>}
            </g>;
          })}
        </g>
        <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#f3d48a" /></marker></defs>
      </svg>
      <div className="mapctl">
        <button onClick={() => zoom(1.4)} aria-label="Hineinzoomen">+</button>
        <button onClick={() => zoom(1 / 1.4)} aria-label="Herauszoomen">−</button>
        <button onClick={() => setT({ k: 1, x: 0, y: 0 })} aria-label="Ganze Welt">🌍</button>
      </div>
      {!geo && <div className="mapload">Karte lädt …</div>}
    </div>
  );
}

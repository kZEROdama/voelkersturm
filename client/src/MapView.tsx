import { landReach, seaReach } from './reach';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as RMouseEvent, PointerEvent as RPointerEvent, WheelEvent as RWheelEvent } from 'react';
import { geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import type { View } from './api';
import { MAP } from '../../shared/map';
import { MODE, RES_ICON, WONDERS } from '../../shared/rules';

type Geo = { features: { id: string; geometry: GeoPermissibleObjects }[] };
type LL = [number, number];
// a globe like in the mockup: orthographic projection, drag turns it, zoom makes everything bigger
const W = 1400, H = 760, R0 = 370, ZMIN = 0.8, ZMAX = 24;
let geoCache: Promise<Geo> | null = null;
let routeCache: Promise<Record<string, LL[]>> | null = null;
/** Sea routes between harbours (they go around land), drawn for fleets at sea. */
const loadRoutes = () => (routeCache ??= fetch('/sea-routes.json').then(r => r.json()).catch(() => ({})));
/** Point at share k (0 … 1) of the way along a route, and a point slightly ahead for the heading. */
function along(route: LL[], k: number): [LL, LL] {
  const seg = route.slice(1).map((p, i) => geoDistance(route[i], p)), total = seg.reduce((a, b) => a + b, 0) || 1;
  const at = (t: number): LL => { let d = Math.max(0, Math.min(1, t)) * total; for (let i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) return geoInterpolate(route[i], route[i + 1])(seg[i] ? Math.min(1, d / seg[i]) : 0) as LL; d -= seg[i]; } return route[route.length - 1]; };
  return [at(k), at(Math.min(1, k + 0.01))];
}
const loadGeo = () => (geoCache ??= fetch('/map.geo.json').then(r => r.json()));
const clampLat = (v: number) => Math.max(-80, Math.min(80, v));
const clampZ = (z: number) => Math.max(ZMIN, Math.min(ZMAX, z));
/** 0 … 100: how far we zoomed in, on a log scale */
const zoomPct = (z: number) => Math.max(0, Math.min(100, Math.log(z / ZMIN) / Math.log(17.5) * 100));

export function MapView({ view, selected, onSelect, moveFrom, sailFrom, showNumbers, showTroops = true, focus, onHarbour }: { onHarbour?: (id: string) => void; view: View; selected: string | null; onSelect: (id: string) => void; moveFrom: string | null; sailFrom?: string | null; showNumbers: boolean; showTroops?: boolean; focus?: { id: string; n: number } | null }) {
  const [geo, setGeo] = useState<Geo | null>(null);
  const [cam, setCam] = useState({ lon: 10, lat: 30, z: 1 });
  const drag = useRef<{ x: number; y: number; lon: number; lat: number; moved: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => { loadGeo().then(setGeo); }, []);
  const [routes, setRoutes] = useState<Record<string, LL[]> | null>(null);
  useEffect(() => { if (view.armies.some(a => a.sea)) loadRoutes().then(setRoutes); }, [view.armies]);
  const seaRoute = (a: string, b: string): LL[] => routes?.[a + '|' + b] ?? routes?.[b + '|' + a]?.slice().reverse() ?? [MAP[a].port!, MAP[b].port!];
  // ships at sea glide on slowly: redraw every second while a fleet is under way
  const [clock, setClock] = useState(() => Date.now());
  const sailing = view.armies.some(a => a.sea);
  useEffect(() => { if (!sailing) return; const t = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(t); }, [sailing]);
  const roundMs = MODE[view.world.mode].roundMs;
  /** Part of the current round already gone (0 … 1), so ships move between round ends. */
  const roundPart = Math.max(0, Math.min(1, 1 - (view.world.roundEndsAt - clock) / roundMs));

  const projection = useMemo(() => geoOrthographic().scale(R0 * cam.z).translate([W / 2, H / 2]).rotate([-cam.lon, -cam.lat]).clipAngle(90).precision(0.4), [cam]);
  const path = useMemo(() => geoPath(projection), [projection]);
  const shapes = useMemo(() => geo?.features.map(f => ({ id: f.id, d: path(f.geometry) || '' })).filter(s => s.d) ?? [], [geo, path]);
  const grat = useMemo(() => path(geoGraticule10()) || '', [path]);
  const center: LL = [cam.lon, cam.lat];
  const onFront = (p: LL) => geoDistance(p, center) < 1.5;
  const xy = (p: LL) => projection(p) ?? [0, 0];

  const pct = zoomPct(cam.z);
  const detail = pct >= 35;                         // numbers, troops and ships from here on
  // markers grow with the zoom: close in, cities and troops become really big
  const u = Math.max(1.1, Math.min(6, 1.35 * Math.pow(cam.z / 2, 0.7)));
  const us = Math.min(u, 3); // ships and harbours

  const color = Object.fromEntries(view.players.map(p => [p.id, p.color]));
  const friends = new Set(view.me ? [view.me.id, ...(view.alliances.find(a => a.id === view.me!.alliance)?.members ?? [])] : []);

  // turn the globe to the own capital once
  const centred = useRef(false);
  useEffect(() => {
    if (centred.current || !view.me?.capital) return; centred.current = true;
    const [lon, lat] = MAP[view.me.capital].center; setCam({ lon, lat: clampLat(lat), z: 3.2 });
  }, [view.me?.capital]);
  // jump to a territory chosen outside the map (realm table, capital button)
  useEffect(() => {
    if (!focus) return;
    const [lon, lat] = MAP[focus.id].center; setCam(c => ({ lon, lat: clampLat(lat), z: Math.max(c.z, 4) }));
  }, [focus]);

  const toSvg = (cx: number, cy: number): [number, number] => { const m = svg.current?.getScreenCTM(); if (!m) return [cx, cy]; const p = new DOMPoint(cx, cy).matrixTransform(m.inverse()); return [p.x, p.y]; };
  const zoom = (f: number) => setCam(c => ({ ...c, z: clampZ(c.z * f) }));
  const onWheel = (e: RWheelEvent) => zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  const onDbl = (e: RMouseEvent) => {
    const ll = projection.invert?.(toSvg(e.clientX, e.clientY));
    if (ll) setCam(c => ({ lon: ll[0], lat: clampLat(ll[1]), z: clampZ(c.z * 1.6) }));
  };
  const down = (e: RPointerEvent) => { drag.current = { x: e.clientX, y: e.clientY, lon: cam.lon, lat: cam.lat, moved: false }; };
  const move = (e: RPointerEvent) => {
    const d = drag.current; if (!d) return;
    const [ax, ay] = toSvg(d.x, d.y), [bx, by] = toSvg(e.clientX, e.clientY); const dx = bx - ax, dy = by - ay;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (!d.moved) return;
    const k = 180 / Math.PI / (R0 * cam.z); // degrees per pixel: the land follows the pointer
    setCam(c => ({ ...c, lon: d.lon - dx * k, lat: clampLat(d.lat + dy * k) }));
  };
  const up = () => { setTimeout(() => (drag.current = null), 0); };
  const click = (id: string) => { if (drag.current?.moved) return; onSelect(id); };

  const reachable = moveFrom ? new Set([...landReach(view, moveFrom), ...seaReach(view, moveFrom)]) : null;
  const boat = (fill: string, sail: string) => <g><path d="M7 0 Q3 -3.2 -6 -2.8 L-7 0 L-6 2.8 Q3 3.2 7 0 Z" fill={fill} stroke="#0f1720" strokeWidth="0.9" /><path d="M1.5 -4 L-2 -4 L-2 4 L1.5 4 Z" fill={sail} stroke="#0f1720" strokeWidth="0.6" /></g>;
  const line = (a: LL, b: LL) => path({ type: 'LineString', coordinates: [a, b] }) || '';

  // harbours: the site on the coast, and the direction out to sea (away from the centre of the country)
  const ports = Object.values(MAP).filter(m => m.port && onFront(m.port)).map(m => {
    const [px, py] = xy(m.port!), [cx, cy] = xy(m.center);
    const dx = px - cx, dy = py - cy, l = Math.hypot(dx, dy) || 1;
    return { id: m.id, x: px, y: py, ang: Math.atan2(dy / l, dx / l) };
  });

  return (
    <div className="mapwrap">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="map globe" onWheel={onWheel} onDoubleClick={onDbl} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} role="img" aria-label="Weltkugel">
        <defs>
          <radialGradient id="ocean" cx="42%" cy="38%" r="70%"><stop offset="0" stopColor="#2a5d86" /><stop offset="0.65" stopColor="#1b4466" /><stop offset="1" stopColor="#10293f" /></radialGradient>
          <radialGradient id="shade" cx="40%" cy="35%" r="68%"><stop offset="0.55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.35" /></radialGradient>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#f3d48a" /></marker>
          {view.players.map(p => <marker key={p.id} id={'arrow-' + p.id} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill={p.color} stroke="#0f1720" strokeWidth="1" /></marker>)}
          <radialGradient id="wonderglow"><stop offset="0" stopColor="#fff3b0" stopOpacity="0.95" /><stop offset="0.45" stopColor="#f3c74a" stopOpacity="0.55" /><stop offset="1" stopColor="#f3c74a" stopOpacity="0" /></radialGradient>
        </defs>
        <rect width={W} height={H} fill="#0a1118" />
        <path d={path({ type: 'Sphere' }) || ''} fill="url(#ocean)" />
        <path d={grat} fill="none" stroke="#ffffff" strokeOpacity="0.06" strokeWidth="0.8" />
        {shapes.map(sh => {
          const tv = view.territories[sh.id]; if (!tv) return null;
          const own = tv.owner ? color[tv.owner] : null;
          const fill = own ? own : tv.visible ? '#4b5a4c' : '#3a4654';
          const sel = sh.id === selected, target = reachable?.has(sh.id);
          return <path key={sh.id} d={sh.d} fill={fill} fillOpacity={own ? (tv.visible ? 0.9 : 0.6) : 1} stroke={sel ? '#f5e6b8' : target ? '#ffffff' : own && friends.has(tv.owner!) ? '#bff3ea' : '#0d1a26'} strokeWidth={sel ? 2.5 : target ? 1.8 : own && friends.has(tv.owner!) ? 1.1 : 0.6} onClick={() => click(sh.id)} className="land"><title>{MAP[sh.id].name}</title></path>;
        })}
        {shapes.map(sh => {
          // walls around the land: the look follows the owner's age (palisade, stone, bastion), a fortress adds towers
          const tv = view.territories[sh.id]; if (!tv?.wall || !tv.owner) return null;
          const stage = view.players.find(p => p.id === tv.owner)?.stage ?? 1;
          const col = stage <= 3 ? '#9a6a3a' : stage <= 7 ? '#d8d0bc' : '#aab4c0';
          const wv = (stage <= 3 ? 2.2 : stage <= 7 ? 2.8 : 3.4) * Math.min(us, 2.2);
          return <g key={'w' + sh.id} pointerEvents="none">
            <path d={sh.d} fill="none" stroke="#1a1208" strokeWidth={wv + 2} strokeLinejoin="round" />
            <path d={sh.d} fill="none" stroke={col} strokeWidth={wv} strokeLinejoin="round" strokeDasharray={stage <= 3 ? `${1.6 * wv} ${0.6 * wv}` : `${2.4 * wv} ${0.9 * wv}`} />
            {tv.wall >= 2 && <path d={sh.d} fill="none" stroke={col} strokeWidth={wv * 2.6} strokeLinecap="square" strokeDasharray={`0.01 ${16 * wv}`} />}
            {tv.wall >= 2 && <path d={sh.d} fill="none" stroke="#1a1208" strokeWidth={wv * 0.9} strokeLinecap="square" strokeDasharray={`0.01 ${16 * wv}`} />}
          </g>;
        })}
        <path d={path({ type: 'Sphere' }) || ''} fill="url(#shade)" pointerEvents="none" />


        {ports.map(P => {
          const tv = view.territories[P.id]; const lvl = tv?.harbour || tv?.buildings.hafen; if (!lvl) return null;
          const own = color[tv.owner ?? ''] ?? '#9fb0c0', f = tv.fleet, fish = tv.buildings.fischerei || 0;
          const ships = f ? [...Array(Math.min(f.trans, 5)).fill('t'), ...Array(Math.min(f.war, 5)).fill('w')] : [];
          return <g key={'h' + P.id} pointerEvents="none">
            <g pointerEvents="all" style={{ cursor: 'pointer' }} onClick={e => { e.stopPropagation(); if (drag.current?.moved) return; if (!moveFrom && tv.owner && tv.owner === view.me?.id && onHarbour) onHarbour(P.id); else onSelect(P.id); }}>
              <title>{`Hafen ${MAP[P.id].name}${tv.owner === view.me?.id ? ' · klicken zum Ausbauen und Schiffe bauen' : ''}`}</title>
              <circle cx={P.x} cy={P.y} r={7 * us} fill="#0f1720" stroke={own} strokeWidth={1.5 * us} /><text x={P.x} y={P.y + 3.6 * us} fontSize={9.5 * us} textAnchor="middle">⚓</text>
            </g>
            {detail && ships.map((k, i) => {
              const a = P.ang + (i - (ships.length - 1) / 2) * 0.38, r = 17 * us;
              return <g key={i} transform={`translate(${P.x + Math.cos(a) * r} ${P.y + Math.sin(a) * r}) scale(${1.5 * us}) rotate(${(a * 180) / Math.PI + 90})`}>{k === 'w' ? boat('#5a3f26', own) : boat('#6b4a2b', '#d9c9a3')}</g>;
            })}
            {detail && f?.fishing && fish > 0 && Array.from({ length: fish }, (_, i) => {
              const a = P.ang + (i - (fish - 1) / 2) * 0.6, r = (32 + (i % 2) * 8) * us;
              return <g key={'f' + i} transform={`translate(${P.x + Math.cos(a) * r} ${P.y + Math.sin(a) * r}) scale(${1.2 * us})`}><g className="fishboat" style={{ animationDelay: `${i * 0.7}s` }}><path d="M5 0 Q2 -2.4 -4 -2 L-5 0 L-4 2 Q2 2.4 5 0 Z" fill="#8a6a44" stroke="#0f1720" strokeWidth="0.8" /><path d="M1 -3.6 L-2.5 0 L1 3.6 Z" fill="#f3e3bf" stroke="#0f1720" strokeWidth="0.5" /></g></g>;
            })}
          </g>;
        })}

        {Object.values(MAP).map(m => {
          if (!onFront(m.center)) return null;
          const tv = view.territories[m.id]; const [x, y] = xy(m.center);
          const big = m.size >= 3 || m.id === selected || tv.owner === view.me?.id;
          const showNum = showNumbers && detail && (big || pct >= 55);
          const troops = tv.troops ? tv.troops.nah + tv.troops.fern + tv.troops.reit + tv.troops.bel : null;
          const known = friends.has(tv.owner ?? '');
          const tlabel = troops === null ? '' : known ? `${troops.toLocaleString('de-CH')} / ${tv.capacity.toLocaleString('de-CH')}` : '~' + troops.toLocaleString('de-CH');
          const city = tv.city !== 'dorf';
          return <g key={m.id} transform={`translate(${x} ${y})`} pointerEvents="none">
            {city && <text y={(showNum ? -12 : -4) * u} fontSize={(tv.city === 'hauptstadt' ? 20 : 16) * u} textAnchor="middle">{tv.city === 'hauptstadt' ? '👑' : '🏰'}</text>}
            {showNum && <g>
              <circle r={8.6 * u} fill="#f3e3bf" stroke="#2a1d10" strokeWidth={1.2 * u} />
              <text y={3 * u} fontSize={8.6 * u} textAnchor="middle" fill={tv.number === 6 || tv.number === 8 ? '#b3261e' : '#2a1d10'} fontWeight="700">{tv.number}</text>
              <g transform={`translate(${12 * u} ${-2 * u})`}><circle r={6 * u} fill="#0f1720" stroke="#f3e3bf" strokeWidth={0.8 * u} /><text y={2.6 * u} fontSize={7 * u} textAnchor="middle">{RES_ICON[m.res]}</text></g>
            </g>}
            {showTroops && detail && troops !== null && (big || pct >= 55) && <g transform={`translate(0 ${(showNum ? 18 : 10) * u})`}>
              <rect x={-(tlabel.length * 3.4 + 13) * u} y={-7.5 * u} width={(tlabel.length * 6.8 + 26) * u} height={15 * u} rx={7.5 * u} fill="#f3e3bf" stroke={tv.owner ? color[tv.owner] : '#5a6878'} strokeWidth={2 * u} />
              <text x={-(tlabel.length * 3.4 + 4) * u} y={3.6 * u} fontSize={9 * u} textAnchor="middle">⚔️</text>
              <text x={5 * u} y={3.6 * u} fontSize={10 * u} textAnchor="middle" fill="#2a1d10" fontWeight="700">{tlabel}</text>
            </g>}
            {pct >= 62 && <text y={36 * u} fontSize={8 * u} textAnchor="middle" className="mapname">{m.name}</text>}
          </g>;
        })}
        {Object.entries(WONDERS).map(([id, wd]) => {
          // world wonders: grey site until built, a turning ring while it is being built, glowing gold when finished
          const m = MAP[id], tv = view.territories[id]; if (!m || !tv || !onFront(m.center)) return null;
          const [x0, y0] = xy(m.center), x = x0 - 30 * us, y = y0 - 10 * us, own = tv.owner ? color[tv.owner] : '#8a96a3';
          const who = tv.owner ? view.players.find(p => p.id === tv.owner)?.realm : null;
          return <g key={'w' + id} transform={`translate(${x} ${y})`} className={'wonder' + (tv.wonder === 2 ? ' lit' : tv.wonder === 1 ? ' building' : '')} onClick={() => click(id)} style={{ cursor: 'pointer' }}>
            <title>{`Weltwunder: ${wd.name} (${m.name}) · ${tv.wonder === 2 ? 'erbaut' + (who ? ' von ' + who : '') : tv.wonder === 1 ? 'im Bau' + (who ? ' von ' + who : '') : 'noch nicht gebaut'}`}</title>
            {tv.wonder === 2 && <circle className="wonder-halo" r={30 * us} fill="url(#wonderglow)" />}
            <circle r={12.5 * us} fill={tv.wonder === 2 ? '#2a1d08' : '#0f1720'} fillOpacity={tv.wonder === 2 ? 1 : 0.8} stroke={tv.wonder === 2 ? '#f3c74a' : own} strokeWidth={(tv.wonder === 2 ? 2.2 : 1.4) * us} strokeDasharray={tv.wonder === 2 ? undefined : `${3 * us} ${2.5 * us}`} className={tv.wonder === 1 ? 'wonder-ring' : undefined} />
            <text y={5.4 * us} fontSize={15 * us} textAnchor="middle" opacity={tv.wonder === 2 ? 1 : tv.wonder === 1 ? 0.8 : 0.45}>{wd.icon}</text>
            {pct >= 62 && <text y={-17 * us} fontSize={8 * us} textAnchor="middle" className="mapname" opacity={0.9}>{wd.name}</text>}
          </g>;
        })}
        {view.armies.map(a => {
          if (a.sea && MAP[a.sea.port]?.port && MAP[a.target]?.port) {
            const k = Math.min(1, (a.sea.total - a.sea.left + roundPart) / Math.max(1, a.sea.total));
            const route = seaRoute(a.sea.port, a.target);
            const [at, ahead] = along(route, k);
            const [bx, by] = xy(at), [nx, ny] = xy(ahead), show = onFront(at);
            return <g key={a.id} pointerEvents="none">
              <path d={path({ type: 'LineString', coordinates: route }) || ''} fill="none" stroke={color[a.owner]} strokeWidth={2.5} strokeDasharray={a.attack ? '9 5' : '4 4'} opacity={0.95} markerEnd={`url(#arrow-${a.owner})`} />
              {show && <g transform={`translate(${bx} ${by}) rotate(${Math.atan2(ny - by, nx - bx) * 180 / Math.PI}) scale(${1.6 * u})`}>{boat('#6b4a2b', color[a.owner])}</g>}
              {show && <text x={bx} y={by - 14 * u} fontSize={10 * u} textAnchor="middle" className="maplabel">{a.attack ? '⚔️' : '🛡️'} {(a.size ?? 0).toLocaleString('de-CH')} · {a.sea.left} R</text>}
            </g>;
          }
          // where it came from (faded), where it marches (dashed arrow in the owner's colour) and a badge: 🛡️ move, ⚔️ attack, number marching
          const route = [a.at, ...a.path.filter((id, k) => !(k === 0 && id === a.at))].filter(id => MAP[id]).map(id => MAP[id].center);
          if (route.length < 2) route.push(MAP[a.target].center);
          const trail = a.from !== a.at && MAP[a.from] ? line(MAP[a.from].center, MAP[a.at].center) : '';
          const ahead = path({ type: 'LineString', coordinates: route }) || '';
          const bpos = geoInterpolate(route[0], route[1])(a.battleRounds > 0 ? 0.25 : 0.5) as LL;
          const [mx, my] = xy(bpos);
          const c = color[a.owner] ?? '#9fb0c0';
          const label = `${(a.size ?? 0).toLocaleString('de-CH')}${a.eta ? ` · ${a.battleRounds > 0 ? 'Kampf ' : ''}${Math.max(0, Math.ceil((a.eta - Date.now()) / 1000))} s` : ''}`;
          const bw = (label.length * 6.2 + 26) * u;
          const who = view.players.find(p => p.id === a.owner)?.realm ?? '';
          return <g key={a.id} pointerEvents="none">
            {trail && <path d={trail} fill="none" stroke={c} strokeWidth={1.5 + 1.5 * us} strokeOpacity={0.45} strokeLinecap="round" />}
            <path d={ahead} fill="none" stroke="#0f1720" strokeWidth={3 + 2 * us} strokeOpacity={0.55} strokeLinecap="round" />
            <path d={ahead} fill="none" stroke={c} strokeWidth={1.5 + 2 * us} strokeDasharray={a.attack ? `${6 * us} ${4 * us}` : `${3 * us} ${3 * us}`} markerEnd={`url(#arrow-${a.owner})`} />
            {onFront(bpos) && <g transform={`translate(${mx} ${my})`}>
              <title>{`${who}: ${a.attack ? 'Angriff' : 'Verlegung'} mit ${label}`}</title>
              <rect x={-bw / 2} y={-8 * u} width={bw} height={16 * u} rx={8 * u} fill={a.attack ? '#3a1210' : '#0f1720'} stroke={c} strokeWidth={2 * u} />
              <text x={-bw / 2 + 10 * u} y={3.8 * u} fontSize={10 * u} textAnchor="middle">{a.attack ? '⚔️' : '🛡️'}</text>
              <text x={8 * u} y={3.8 * u} fontSize={10 * u} textAnchor="middle" fill="#fff" fontWeight="700">{label}</text>
            </g>}
          </g>;
        })}
      </svg>
      <div className="mapctl">
        <button onClick={() => zoom(1.4)} aria-label="Hineinzoomen">+</button>
        <button onClick={() => zoom(1 / 1.4)} aria-label="Herauszoomen">−</button>
        <button onClick={() => setCam(c => ({ ...c, z: 1 }))} aria-label="Ganze Weltkugel">🌍</button>
        <input type="range" min={0} max={100} step={1} value={Math.round(pct)} aria-label="Zoomstufe" onChange={e => setCam(c => ({ ...c, z: clampZ(ZMIN * Math.pow(17.5, Number(e.target.value) / 100)) }))} />
      </div>
      {!geo && <div className="mapload">Weltkugel lädt …</div>}
    </div>
  );
}

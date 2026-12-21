// Computer opponents: one simple, readable plan per round. Uses only the normal orders, so the computer follows the same rules as people.
import { BUILDINGS, RES, STORAGE_CAP, UNITS, UNIT_COST, stageCost } from './rules';
import type { Stock, Troops, Unit } from './rules';
import type { World } from './types';
import { applyOrder, capacity, forecast, friendly, generalsFree, neighbours, ownedBy, total, trainLimit } from './engine';
import type { GameMap } from './engine';

/** Attack only when the own power is clearly higher than the defence. */
const ATTACK_RATIO = 1.5;
/** Soldiers that stay home: at least this many, more on a border with other players. */
const GARRISON_MIN = 10;
const GARRISON_BORDER = 0.35;

const canPay = (s: Stock, cost: Partial<Stock>, times = 1) => RES.every(k => s[k] >= (cost[k] || 0) * times);

export function aiTurn(w: World, map: GameMap, pid: string) {
  const p = w.players[pid];
  if (!p || p.out || w.status !== 'running') return;
  const own = () => ownedBy(w, pid);
  const harbourAt = (id: string) => !!w.territories[id].buildings.hafen;
  const foreignNeighbours = (id: string) => neighbours(map, id, harbourAt(id)).filter(n => !friendly(w, pid, w.territories[n].owner));
  const enemyNeighbours = (id: string) => foreignNeighbours(id).filter(n => w.territories[n].owner !== null);
  const targeted = new Set(w.armies.filter(a => a.owner === pid && a.attack).map(a => a.path[a.path.length - 1]));
  const incoming = (id: string) => w.armies.filter(a => a.owner === pid && !a.attack && a.path[a.path.length - 1] === id).reduce((s, a) => s + total(a.troops), 0);

  // 1. Mission Städtezerstörer: raze conquered cities
  if (p.mission === 'staedte') for (const id of own()) { const t = w.territories[id]; if (t.taken && !t.ruin && t.city === 'stadt') applyOrder(w, map, pid, { type: 'raze', at: id }); }

  // 2. Rathaus: next stage when the resources are there
  if (p.capital && p.stage < 12 && !w.territories[p.capital].jobs.some(j => j.kind === 'stage') && canPay(p.stock, stageCost(p.stage + 1).cost)) {
    applyOrder(w, map, pid, { type: 'stage' });
  }

  // 3. Buildings: barracks in the capital, a harbour when there is no land to conquer, walls on the border
  if (p.capital) {
    const cap = w.territories[p.capital];
    const lvl = (cap.buildings.kaserne || 0) + 1;
    if (lvl <= BUILDINGS.kaserne.max && canPay(p.stock, BUILDINGS.kaserne.cost(lvl), 2)) applyOrder(w, map, pid, { type: 'build', at: p.capital, building: 'kaserne' });
  }
  const mine = own();
  // harbours open the sea routes: one at a time, the strongest coastal territory first
  if (p.stage >= 2 && !mine.some(id => w.territories[id].jobs.some(j => j.building === 'hafen'))) {
    const landTargets = mine.some(id => map[id].land.some(n => !friendly(w, pid, w.territories[n].owner)));
    const coast = mine.filter(id => map[id].coastal && !harbourAt(id)).sort((a, b) => total(w.territories[b].troops) - total(w.territories[a].troops))[0];
    if (coast && (!landTargets || canPay(p.stock, BUILDINGS.hafen.cost(1), 3))) applyOrder(w, map, pid, { type: 'build', at: coast, building: 'hafen' });
  }
  // town rights for border villages: villages hold only 50 soldiers
  for (const id of mine) {
    const t = w.territories[id];
    if (t.city === 'dorf' && !t.jobs.length && foreignNeighbours(id).length && canPay(p.stock, BUILDINGS.stadtrechte.cost(1), 2)) applyOrder(w, map, pid, { type: 'build', at: id, building: 'stadtrechte' });
  }
  if (p.stage >= 2) for (const id of mine) {
    const t = w.territories[id];
    if (t.city !== 'dorf' && !t.buildings.mauer && enemyNeighbours(id).length && canPay(p.stock, BUILDINGS.mauer.cost(1), 3)) applyOrder(w, map, pid, { type: 'build', at: id, building: 'mauer' });
  }

  // 4. Attacks: all own neighbours of a target may join in, each army needs a general
  const sendable = (from: string): Troops | null => {
    const t = w.territories[from];
    const n = total(t.troops);
    if (n <= GARRISON_MIN) return null;
    const keep = Math.max(GARRISON_MIN, enemyNeighbours(from).length ? Math.round(n * GARRISON_BORDER) : 0);
    const share = Math.max(0, n - keep) / n;
    const troops = Object.fromEntries(UNITS.map(u => [u, Math.floor(t.troops[u] * share)])) as Troops;
    return total(troops) > 0 ? troops : null;
  };
  const used = new Set<string>();
  const plan = () => {
    const options: { to: string; parts: { from: string; troops: Troops }[]; score: number }[] = [];
    const targets = new Set(own().flatMap(foreignNeighbours));
    for (const to of targets) {
      if (targeted.has(to)) continue;
      const parts = own().filter(f => !used.has(f) && neighbours(map, f, harbourAt(f)).includes(to)).map(from => ({ from, troops: sendable(from) })).filter((x): x is { from: string; troops: Troops } => !!x.troops)
        .sort((a, b) => total(b.troops) - total(a.troops)).slice(0, Math.max(1, generalsFree(w, pid)));
      if (!parts.length) continue;
      const sum = Object.fromEntries(UNITS.map(u => [u, parts.reduce((s, x) => s + x.troops[u], 0)])) as Troops;
      const f = forecast(w, map, pid, sum, to);
      const ratio = f.pd <= 0 ? 99 : f.pa / f.pd;
      if (ratio < ATTACK_RATIO) continue;
      // use as few armies as needed
      const need: typeof parts = []; const acc = Object.fromEntries(UNITS.map(u => [u, 0])) as Troops;
      for (const x of parts) { need.push(x); for (const u of UNITS) acc[u] += x.troops[u]; const g = forecast(w, map, pid, acc, to); if (g.pd <= 0 || g.pa / g.pd >= ATTACK_RATIO) break; }
      options.push({ to, parts: need, score: ratio / need.length + missionBonus(w, map, pid, to) });
    }
    return options.sort((a, b) => b.score - a.score);
  };
  for (const o of plan()) {
    if (generalsFree(w, pid) < o.parts.length || targeted.has(o.to) || o.parts.some(x => used.has(x.from))) continue;
    for (const x of o.parts) if (applyOrder(w, map, pid, { type: 'move', from: x.from, to: o.to, troops: x.troops }).ok) used.add(x.from);
    targeted.add(o.to);
  }

  // 4b. Bring soldiers from the interior towards the border
  const front = new Set(own().filter(id => foreignNeighbours(id).length));
  if (front.size) {
    const dist: Record<string, number> = {}; const q = [...front]; for (const f of front) dist[f] = 0;
    while (q.length) { const x = q.shift()!; for (const y of neighbours(map, x, harbourAt(x))) if (w.territories[y].owner === pid && dist[y] === undefined) { dist[y] = dist[x] + 1; q.push(y); } }
    for (const from of own()) {
      if (generalsFree(w, pid) <= 0) break;
      if (used.has(from) || front.has(from) || dist[from] === undefined) continue;
      const t = w.territories[from]; const n = total(t.troops) - GARRISON_MIN;
      if (n < 20) continue;
      const to = neighbours(map, from, harbourAt(from)).filter(y => w.territories[y].owner === pid && dist[y] !== undefined && dist[y] < dist[from])
        .map(y => ({ y, free: capacity(w, y) - total(w.territories[y].troops) - total(w.territories[y].training) - incoming(y) })).sort((a, b) => b.free - a.free)[0];
      if (!to || to.free < 20) continue;
      const k = Math.min(n, to.free) / total(t.troops);
      const troops = Object.fromEntries(UNITS.map(u => [u, Math.floor(t.troops[u] * k)])) as Troops;
      if (total(troops) > 0 && applyOrder(w, map, pid, { type: 'move', from, to: to.y, troops }).ok) used.add(from);
    }
  }

  // 5. Recruit: border territories first, spend what is left but keep food for armies on the move
  const marching = w.armies.filter(a => a.owner === pid).reduce((s, a) => s + total(a.troops), 0);
  const places = own().sort((a, b) => foreignNeighbours(b).length - foreignNeighbours(a).length || total(w.territories[b].troops) - total(w.territories[a].troops));
  for (const id of places) {
    const t = w.territories[id];
    let room = Math.min(trainLimit(t) - total(t.training), capacity(w, id) - total(t.troops) - total(t.training));
    if (room <= 0) continue;
    const mix: [Unit, number][] = p.stage >= 2 ? [['nah', 0.5], ['fern', 0.3], ['reit', 0.2]] : [['nah', 0.6], ['fern', 0.4]];
    for (const [unit, part] of mix) {
      const cost = UNIT_COST[unit];
      let n = Math.floor(room * part);
      const reserve = { ...noStock(), nahrung: marching * 2 };
      while (n > 0 && !RES.every(k => p.stock[k] - reserve[k] >= (cost[k] || 0) * n)) n = Math.floor(n / 2);
      if (n > 0 && applyOrder(w, map, pid, { type: 'recruit', at: id, unit, n }).ok) room -= n;
    }
  }

  // 6. Never waste resources at the storage cap: build town rights in villages when rich
  if (RES.some(k => p.stock[k] > STORAGE_CAP * 0.8)) {
    const village = own().find(id => w.territories[id].city === 'dorf' && !w.territories[id].ruin && !w.territories[id].jobs.length);
    if (village) applyOrder(w, map, pid, { type: 'build', at: village, building: 'stadtrechte' });
  }
}

const noStock = (): Stock => Object.fromEntries(RES.map(k => [k, 0])) as Stock;

/** Extra preference for targets that help the computer's own mission. */
function missionBonus(w: World, map: GameMap, pid: string, to: string) {
  const p = w.players[pid], t = w.territories[to];
  if (p.mission === 'staedte') return t.owner && t.city !== 'dorf' ? 1.5 : 0;
  if (p.mission === 'kontinente') {
    const cont = map[to].continent;
    const all = Object.values(map).filter(x => x.continent === cont);
    const held = all.filter(x => w.territories[x.id].owner === pid).length;
    return held / all.length; // finish continents that are already started
  }
  if (p.mission === 'allianz') return t.owner && p.alliance && w.players[t.owner].alliance && w.players[t.owner].alliance !== p.alliance ? 1 : 0;
  return t.owner ? 0 : 0.3; // land: neutral land is cheap
}

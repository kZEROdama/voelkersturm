// Pure game engine: no I/O. The server loads a World, calls these functions and stores it again.
import {
  BARRACKS_TRAIN_BONUS, BUILDINGS, CITY_CAP, CITY_GOAL, CITY_PROD, COUNTER_BONUS, FORTRESS_BONUS, FORTRESS_CAP, HARVEST_BASE, HARVEST_MISS,
  KRAFT, LAND_GOAL, LOSS_FACTOR, MAX_ALLIANCE, MAX_BATTLE_ROUNDS, MAX_PLAYERS, MODE, NEUTRAL_PER_SIZE, NORMAL_ROUND_HOURS, PLAYER_COLORS,
  RES, SIEGE_BREAK, SPEED, STAGE_POWER, START_STOCK, STORAGE_CAP, STRONG_VS, TERRAIN_BONUS, TIMEZONE, TRAIN_PER_ROUND, UNITS, UNIT_COST, UNIT_LABEL,
  WALL_BONUS, generals, stageCost, CITY_LABEL, ROMAN, STAGE_NAMES, MISSIONS,
  SHIPS, BERTHS_PER_LEVEL, SOLDIERS_PER_TRANSPORT, FISH_FOOD, SEA_FACTOR, MAX_SEA_ROUNDS, shipKm, CART_SIZE, CART_MAX_ROUND, CART_BONUS, CART_ROUNDS, RES_LABEL,
  RES_BUILDING, WERK_BONUS, MINE_PERK, PERK_DISCOUNT, LIVE_STEP_MS, LIVE_BATTLE_MS, LIVE_PAYOUT_MS, WONDERS, WONDER_GOAL
} from './rules';
import seaData from './sea-routes.json';
import type { Building, MissionType, Mode, Perk, Res, Ship, Stock, Troops, Unit } from './rules';
import type { Alliance, Army, Fleet, LogEntry, MapTerritory, Order, Player, Territory, World } from './types';
import { aiTurn } from './ai';
import { aiMarket, marketTick } from './market';

export type GameMap = Record<string, MapTerritory>;
export const noTroops = (): Troops => ({ nah: 0, fern: 0, reit: 0, bel: 0 });
export const total = (t: Partial<Troops>) => UNITS.reduce((s, u) => s + (t[u] || 0), 0);
const fmt = (n: number) => Math.round(n).toLocaleString('de-CH');

// ---------- random ----------
export function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const d6 = (r: () => number) => 1 + Math.floor(r() * 6);

// ---------- time ----------
function zurichParts(ms: number) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
/** Next round end: normal worlds at 08:00 and 20:00 Swiss time, fast worlds 5 minutes later. */
export function nextRoundEnd(mode: Mode, now: number): number {
  if (mode !== 'normal') return now + MODE[mode].roundMs;
  const p = zurichParts(now);
  const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(now / 1000) * 1000; // local minus UTC
  for (let add = 0; add < 3; add++) for (const h of NORMAL_ROUND_HOURS) {
    const local = Date.UTC(p.y, p.m - 1, p.d + add, h, 0, 0);
    const t = local - offset;
    if (t > now + 60 * 60_000) return t; // at least one hour to give orders
  }
  return now + MODE.normal.roundMs;
}

// ---------- map helpers ----------
export function neighbours(map: GameMap, id: string, withSea: boolean): string[] {
  const t = map[id];
  return withSea ? [...t.land, ...t.sea] : t.land;
}
const SEA_INDEX = new Map(seaData.ids.map((id, i) => [id, i]));
export const isNeighbour = (map: GameMap, a: string, b: string) => map[a].land.includes(b) || map[a].sea.includes(b);

// ---------- world setup ----------
export function createWorld(id: number, name: string, mode: Mode, seed: number, startCities: number, map: GameMap): World {
  const territories: Record<string, Territory> = {};
  for (const t of Object.values(map)) {
    territories[t.id] = { owner: null, city: 'dorf', ruin: false, troops: { ...noTroops(), nah: NEUTRAL_PER_SIZE * t.size }, buildings: {}, jobs: [], training: {}, taken: false };
  }
  const w: World = { id, name, mode, seed, status: 'lobby', round: 0, roundEndsAt: 0, startCities, dice: null, numbers: {}, territories, armies: [], players: {}, alliances: {}, allianceLocked: false, log: [], winner: null, nextId: 1 };
  seedHarbours(w, map);
  return w;
}

/** Share of the remaining coasts that start with a harbour. */
export const HARBOUR_SHARE = 0.12;
/**
 * Put some harbours on the map from the start: every landmass with a coast gets at least one,
 * so nobody gets stuck on an island, and about 12 % of the other coasts get one at random.
 * Returns true when it placed harbours (only once per world).
 */
export function seedHarbours(w: World, map: GameMap): boolean {
  if (w.harboursSeeded) return false;
  w.harboursSeeded = true;
  const r = rand(w.seed + 31337);
  const done = new Set<string>();
  const ids = Object.keys(map).sort();
  for (const start of ids) {
    if (done.has(start)) continue;
    const comp: string[] = [], stack = [start];
    done.add(start);
    while (stack.length) { const id = stack.pop()!; comp.push(id); for (const n of map[id].land) if (map[n] && !done.has(n)) { done.add(n); stack.push(n); } }
    const coasts = comp.filter(id => map[id].port).sort();
    if (coasts.length && !coasts.some(id => w.territories[id].buildings.hafen)) w.territories[coasts[Math.floor(r() * coasts.length)]].buildings.hafen = 1;
  }
  for (const id of ids) if (map[id].port && !w.territories[id].buildings.hafen && r() < HARBOUR_SHARE) w.territories[id].buildings.hafen = 1;
  return true;
}

export function addPlayer(w: World, userId: number, realm: string, mission: MissionType, late = false): Player | string {
  if (w.status !== 'lobby' && !late) return 'Die Welt läuft schon.';
  const ps = Object.values(w.players);
  if (ps.length >= MAX_PLAYERS) return 'Die Welt ist voll.';
  if (ps.some(p => p.userId === userId)) return 'Du spielst schon in dieser Welt.';
  if (ps.some(p => p.realm.toLowerCase() === realm.toLowerCase())) return 'Dieser Reichsname ist in der Welt schon vergeben.';
  const id = 'p' + w.nextId++;
  const p: Player = { id, userId, realm, color: PLAYER_COLORS[ps.length % PLAYER_COLORS.length], stock: { ...START_STOCK }, stage: 1, capital: null, mission, alliance: null, retreat: 50, ready: false, lastSeen: Date.now(), out: false, razed: 0, auto: false };
  w.players[id] = p;
  return p;
}

/** Adds a computer opponent to a world that has not started yet. */
export function addComputer(w: World, realm: string, mission: MissionType): Player | string {
  const p = addPlayer(w, -w.nextId, realm, mission);
  if (typeof p === 'string') return p;
  p.cpu = true; p.ready = true;
  return p;
}
export function removeComputer(w: World, pid: string): Result {
  const p = w.players[pid];
  if (w.status !== 'lobby') return fail('Die Welt läuft schon.');
  if (!p || !p.cpu) return fail('Diesen Computergegner gibt es nicht.');
  delete w.players[pid];
  // keep the colours in order
  Object.values(w.players).forEach((q, i) => { q.color = PLAYER_COLORS[i % PLAYER_COLORS.length]; });
  return { ok: true, text: `${p.realm} ist entfernt.` };
}
/** A player leaves: before the start the realm disappears, later it gives up and its land becomes neutral. */
export function leaveWorld(w: World, map: GameMap, pid: string): Result {
  const p = w.players[pid];
  if (!p) return fail('Du spielst in dieser Welt nicht mit.');
  if (w.status === 'lobby') {
    delete w.players[pid];
    Object.values(w.players).forEach((q, i) => { q.color = PLAYER_COLORS[i % PLAYER_COLORS.length]; });
    return { ok: true, text: 'Du hast die Welt verlassen.' };
  }
  if (w.status === 'running' && !p.out) {
    for (const t of Object.values(w.territories)) if (t.owner === pid) { t.owner = null; t.taken = false; t.jobs = []; t.training = {}; if (t.city === 'hauptstadt') t.city = 'stadt'; }
    p.capital = null;
    const log = (e: Omit<LogEntry, 'round'>) => w.log.push({ round: w.round, ...e });
    eliminate(w, p, 'aufgegeben', log);
    checkWinner(w, map, log);
  }
  return { ok: true, text: 'Du hast die Welt verlassen.' };
}
const runComputers = (w: World, map: GameMap) => {
  for (const p of Object.values(w.players)) if (!p.out && (p.cpu || p.auto)) { aiMarket(w, p.id); aiTurn(w, map, p.id); p.ready = true; }
};

/** Places every player with a capital and (startCities-1) cities, with distance between players. */
export function startWorld(w: World, map: GameMap, now: number) {
  const r = rand(w.seed);
  const ids = Object.keys(map);
  // dice numbers like the board game: 2..12 without 7, weighted towards the middle
  const pool = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  for (const id of ids) w.numbers[id] = pool[Math.floor(r() * pool.length)];
  const dist = bfsAll(map);
  const blocked = new Set<string>();
  const capitals: string[] = [];
  const players = Object.values(w.players);
  for (const p of players) if (!placeRealm(w, map, p, r, dist, blocked, capitals)) placeRealm(w, map, p, r, dist, new Set(ownedIds(w)), capitals);
  w.status = 'running';
  w.islandsFixed = true; w.islandShips = true; // placement already avoids islands
  w.round = 1;
  w.roundEndsAt = nextRoundEnd(w.mode, now);
  if (w.mode === 'live') { w.payoutAt = now + LIVE_PAYOUT_MS; w.payouts = 0; }
  w.log.push({ round: 1, kind: 'welt', text: `Die Welt «${w.name}» beginnt mit ${players.length} Reichen.` });
  runComputers(w, map);
}

/** Capital far from the given capitals plus (startCities-1) cities nearby. Returns false when there is no free spot. */
/** Landmasses with fewer territories count as islands: nobody should start stuck there. */
export const ISLAND_MAX = 5;
const massCache = new WeakMap<GameMap, Record<string, number>>();
/** Size of the landmass (territories connected over land) each territory belongs to. */
export function landmassSize(map: GameMap): Record<string, number> {
  const hit = massCache.get(map); if (hit) return hit;
  const size: Record<string, number> = {}, seen = new Set<string>();
  for (const id of Object.keys(map)) {
    if (seen.has(id)) continue;
    const comp = [id], q = [id]; seen.add(id);
    while (q.length) { const x = q.pop()!; for (const y of map[x].land) if (map[y] && !seen.has(y)) { seen.add(y); comp.push(y); q.push(y); } }
    for (const x of comp) size[x] = comp.length;
  }
  massCache.set(map, size);
  return size;
}

/**
 * Once per world: realms that live only on islands and have no harbour get one with two transporters
 * (worlds started before islands were avoided at the start).
 */
export function fixIslandRealms(w: World, map: GameMap): boolean {
  if (w.islandShips || w.status !== 'running') return false;
  w.islandsFixed = true; w.islandShips = true;
  const mass = landmassSize(map);
  for (const p of Object.values(w.players)) {
    if (p.out) continue;
    const own = ownedBy(w, p.id);
    if (!own.length || own.some(id => mass[id] > ISLAND_MAX)) continue;
    const harbour = own.filter(id => w.territories[id].buildings.hafen).sort((a, b) => cityOrder(w, b) - cityOrder(w, a))[0];
    if (harbour) {
      // a harbour without transporters (none docked, none at sea) still keeps the realm stuck
      const ships = own.reduce((s, id) => s + (w.territories[id].fleet?.trans ?? 0), 0) + w.armies.filter(a => a.owner === p.id && a.sea).length;
      if (!ships) { const f = fleetOf(w.territories[harbour]); f.trans += 2; w.log.push({ round: w.round, kind: 'bau', text: `${p.realm} erhält zwei Transporter in ${map[harbour].name}, um die Insel verlassen zu können.`, who: [p.id], at: harbour }); }
      continue;
    }
    const port = own.filter(id => map[id].port).sort((a, b) => cityOrder(w, b) - cityOrder(w, a))[0];
    if (!port) continue;
    const t = w.territories[port]; t.buildings.hafen = 1; t.fleet = { trans: Math.max(2, t.fleet?.trans ?? 0), war: t.fleet?.war ?? 0, fishing: t.fleet?.fishing ?? true };
    w.log.push({ round: w.round, kind: 'bau', text: `${p.realm} erhält einen Hafen mit zwei Transportern in ${map[port].name}, um die Insel verlassen zu können.`, who: [p.id], at: port });
  }
  return true;
}
const cityOrder = (w: World, id: string) => ({ dorf: 0, stadt: 1, hauptstadt: 2 })[w.territories[id].city];

function placeRealm(w: World, map: GameMap, p: Player, r: () => number, dist: Record<string, Record<string, number>>, blocked: Set<string>, capitals: string[]) {
  const mass = landmassSize(map);
  const free = Object.keys(map).filter(id => map[id].land.length + map[id].sea.length >= 2 && !blocked.has(id));
  // start on a continent, not on an island (islands only when nothing else is free)
  const mainland = free.filter(id => mass[id] > ISLAND_MAX);
  const candidates = mainland.length ? mainland : free;
  if (!candidates.length) return false;
  // capital: far away from the other capitals, with some randomness
  let best = '', bestScore = -1;
  for (let k = 0; k < 60; k++) {
    const c = candidates[Math.floor(r() * candidates.length)];
    const score = capitals.length ? Math.min(...capitals.map(t => dist[c][t] ?? 99)) + r() : 99;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  const placed = [best];
  // further cities nearby, preferably 2 steps away so the realm has room
  const ring = Object.entries(dist[best]).filter(([id, d]) => d >= 1 && d <= 4 && !blocked.has(id))
    .sort((a, b) => Number(mass[b[0]] > ISLAND_MAX) - Number(mass[a[0]] > ISLAND_MAX) || Math.abs(a[1] - 2) - Math.abs(b[1] - 2) || r() - 0.5).map(([id]) => id);
  for (const id of ring) { if (placed.length >= w.startCities) break; if (!placed.includes(id)) placed.push(id); }
  placed.forEach((id, i) => {
    const t = w.territories[id];
    t.owner = p.id; t.city = i === 0 ? 'hauptstadt' : 'stadt'; t.ruin = false; t.taken = false; t.jobs = []; t.training = {};
    t.troops = { nah: i === 0 ? 150 : 60, fern: i === 0 ? 60 : 30, reit: i === 0 ? 20 : 0, bel: 0 };
    t.buildings = i === 0 ? { kaserne: 1 } : {};
  });
  // a city on an island gets a harbour with two transporters, so the realm is never stuck there
  for (const id of placed) if (mass[id] <= ISLAND_MAX && map[id].port) { const t = w.territories[id]; t.buildings.hafen = Math.max(1, t.buildings.hafen || 0); t.fleet = { trans: 2, war: 0, fishing: true }; }
  for (const id of placed) { blocked.add(id); for (const n of neighbours(map, id, true)) blocked.add(n); }
  p.capital = best; capitals.push(best);
  return true;
}

/**
 * Joining a running world: the new realm is placed at random on free land, away from everyone else,
 * starts at the lowest Rathaus stage of the realms still in play and, once alliances are fixed, joins the smallest alliance.
 */
export function joinRunning(w: World, map: GameMap, userId: number, realm: string, mission: MissionType): Player | string {
  if (w.status !== 'running') return 'Die Welt läuft nicht.';
  const r = rand(w.seed + w.round * 7919 + w.nextId * 104729);
  const dist = bfsAll(map);
  const blocked = new Set<string>();
  const capitals: string[] = [];
  for (const [id, t] of Object.entries(w.territories)) {
    if (t.owner) { blocked.add(id); capitals.push(id); for (const n of neighbours(map, id, true)) blocked.add(n); }
    if (t.ruin) blocked.add(id);
  }
  for (const a of w.armies) { blocked.add(a.at); for (const id of a.path) blocked.add(id); }
  const active = Object.values(w.players).filter(q => !q.out);
  const p = addPlayer(w, userId, realm, mission, true);
  if (typeof p === 'string') return p;
  if (!placeRealm(w, map, p, r, dist, blocked, capitals)) { delete w.players[p.id]; return 'Auf dieser Welt ist kein freies Land mehr. Beitreten geht nicht mehr.'; }
  p.stage = active.length ? Math.min(...active.map(q => q.stage)) : 1;
  w.log.push({ round: w.round, kind: 'welt', text: `${p.realm} stösst in Runde ${w.round} zur Welt dazu.` });
  if (w.allianceLocked) {
    const open = Object.values(w.alliances).filter(a => a.members.length < MAX_ALLIANCE).sort((x, y) => x.members.length - y.members.length);
    let a = open[0];
    if (!a) { a = { id: 'al' + w.nextId++, name: 'Bund von ' + p.realm, members: [], invites: [] }; w.alliances[a.id] = a; }
    a.members.push(p.id); p.alliance = a.id;
    w.log.push({ round: w.round, kind: 'allianz', text: `${p.realm} kommt automatisch in die Allianz ${a.name}.`, who: [p.id] });
  }
  return p;
}

function bfsAll(map: GameMap): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const s of Object.keys(map)) {
    const d: Record<string, number> = { [s]: 0 }; const q = [s];
    while (q.length) { const x = q.shift()!; for (const y of neighbours(map, x, true)) if (d[y] === undefined) { d[y] = d[x] + 1; q.push(y); } }
    out[s] = d;
  }
  return out;
}

// ---------- queries ----------
const ownedIds = (w: World) => Object.keys(w.territories).filter(id => w.territories[id].owner);
export const ownedBy = (w: World, pid: string) => Object.entries(w.territories).filter(([, t]) => t.owner === pid).map(([id]) => id);
export const citiesOf = (w: World, pid: string) => ownedBy(w, pid).filter(id => w.territories[id].city !== 'dorf');
export const allies = (w: World, pid: string): string[] => {
  const a = w.players[pid]?.alliance; return a ? w.alliances[a]?.members.filter(m => m !== pid) ?? [] : [];
};
/** Only own land is passable. An alliance does not protect: members can attack each other (betrayal is logged). */
export const friendly = (_w: World, pid: string, owner: string | null) => owner === pid;
export const fleetOf = (t: Territory): Fleet => (t.fleet ??= { trans: 0, war: 0, fishing: true });
export const berths = (t: Territory) => (t.buildings.hafen || 0) * BERTHS_PER_LEVEL;
export const berthsUsed = (t: Territory) => (t.fleet ? t.fleet.trans + t.fleet.war : 0) + t.jobs.filter(j => j.kind === 'ship').length;
/** Great-circle distance in km between two harbour sites. */
/** Length of the sea route between two harbours: it stays on the water and goes around land (scripts/build-sea.mjs). */
export function seaKm(map: GameMap, a: string, b: string) {
  const p = map[a].port, q = map[b].port; if (!p || !q) return Infinity;
  if (a === b) return 0;
  const i = SEA_INDEX.get(a), j = SEA_INDEX.get(b);
  if (i !== undefined && j !== undefined) { const km = seaData.km[i][j]; return km > 0 ? km : Infinity; }
  // harbours outside the precomputed table (test maps): straight line with a detour factor
  const r = Math.PI / 180, [l1, f1] = [p[0] * r, p[1] * r], [l2, f2] = [q[0] * r, q[1] * r];
  const h = Math.sin((f2 - f1) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin((l2 - l1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))) * SEA_FACTOR;
}
export const seaRounds = (map: GameMap, a: string, b: string, stage: number) => Math.max(1, Math.ceil(seaKm(map, a, b) / shipKm(stage)));
export function capacity(w: World, id: string) {
  const t = w.territories[id];
  return CITY_CAP[t.city] + (t.buildings.festung ? FORTRESS_CAP : 0);
}
export const trainLimit = (t: Territory) => Math.round(TRAIN_PER_ROUND[t.city] * (1 + BARRACKS_TRAIN_BONUS * Math.max(0, (t.buildings.kaserne || 1) - 1)));
export const generalsFree = (w: World, pid: string) => generals(citiesOf(w, pid).length) - w.armies.filter(a => a.owner === pid).length;
export const missionGoal = (w: World, map: GameMap, type: MissionType) => {
  const others = Object.values(w.players).length - 1;
  if (type === 'land') return Math.ceil(Object.keys(map).length * LAND_GOAL);
  if (type === 'staedte') return Math.min(CITY_GOAL, Math.max(2, 2 * others));
  if (type === 'kontinente') return 3;
  return 1;
};

function canPay(stock: Stock, cost: Partial<Stock>, times = 1) { return RES.every(k => stock[k] >= (cost[k] || 0) * times); }
function pay(stock: Stock, cost: Partial<Stock>, times = 1) { for (const k of RES) stock[k] -= (cost[k] || 0) * times; }
function refund(stock: Stock, cost: Partial<Stock>, times = 1) { for (const k of RES) stock[k] += (cost[k] || 0) * times; }
export function costText(cost: Partial<Stock>, times = 1) {
  return RES.filter(k => cost[k]).map(k => fmt((cost[k] || 0) * times) + ' ' + ({ holz: 'Holz', stein: 'Stein', eisen: 'Eisen', getreide: 'Getreide', nahrung: 'Nahrung', pferde: 'Pferde', gold: 'Gold' } as Record<string, string>)[k]).join(' · ');
}

/** Shortest path over land from `from` to `to`: every step before the target must be own land. */
export function findPath(w: World, map: GameMap, pid: string, from: string, to: string): string[] | null {
  const prev: Record<string, string | null> = { [from]: null };
  const q = [from];
  while (q.length) {
    const x = q.shift()!;
    if (x === to) break;
    if (x !== from && !friendly(w, pid, w.territories[x].owner)) continue; // cannot pass through foreign land
    for (const y of neighbours(map, x, false)) if (!(y in prev)) { prev[y] = x; q.push(y); } // over the sea only by ship
  }
  if (!(to in prev)) return null;
  const path: string[] = []; let c: string | null = to;
  while (c && c !== from) { path.unshift(c); c = prev[c]; }
  return path;
}

// ---------- orders ----------
export type Result = { ok: true; text: string } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

export function applyOrder(w: World, map: GameMap, pid: string, o: Order): Result {
  const p = w.players[pid];
  if (!p || p.out) return fail('Du spielst in dieser Welt nicht mehr mit.');
  if (w.status !== 'running') return fail('Die Welt läuft nicht.');
  if (o.type === 'stage') {
    if (p.stage >= 12) return fail('Dein Rathaus ist schon auf der höchsten Stufe.');
    if (!p.capital) return fail('Du hast keine Hauptstadt.');
    const cap = w.territories[p.capital];
    if (cap.jobs.some(j => j.kind === 'stage')) return fail('Das Rathaus wird schon ausgebaut.');
    const { cost, rounds } = stageCost(p.stage + 1);
    if (!canPay(p.stock, cost)) return fail('Es fehlen Rohstoffe: ' + costText(cost));
    pay(p.stock, cost);
    cap.jobs.push({ kind: 'stage', level: p.stage + 1, left: rounds });
    return { ok: true, text: `Rathaus Stufe ${ROMAN[p.stage]} (${STAGE_NAMES[p.stage]}) wird gebaut, fertig in ${rounds} ${rounds === 1 ? 'Runde' : 'Runden'}.` };
  }
  if (o.type === 'cart') return sendCart(w, p, o.to, o.res, o.n);
  const at = 'at' in o ? o.at : o.from;
  const t = w.territories[at];
  if (!t || t.owner !== pid) return fail('Dieses Gebiet gehört dir nicht.');
  if (o.type === 'build') {
    const b = BUILDINGS[o.building];
    if (!b) return fail('Unbekanntes Gebäude.');
    const lvl = (t.buildings[o.building] || 0) + 1;
    if (o.building === 'stadtrechte' && t.city !== 'dorf') return fail('Hier ist schon eine Stadt.');
    if (b.needs && !b.needs.includes(t.city)) return fail(`${b.label} geht nur in einer ${b.needs.map(c => CITY_LABEL[c]).join(' oder ')}.`);
    if (lvl > b.max) return fail(`${b.label} ist schon fertig ausgebaut.`);
    const needStage = b.stageFor ? b.stageFor(lvl) : b.minStage;
    if (p.stage < needStage) return fail(`${o.building === 'werk' ? RES_BUILDING[map[at].res] + ' ' + lvl : b.label} braucht Rathaus Stufe ${ROMAN[needStage - 1]}.`);
    if (o.building === 'hafen' && !map[at].port) return fail('Ein Hafen geht nur an der Küste.');
    if (o.building === 'wunder' && !WONDERS[at]) return fail('Hier steht kein Weltwunder.');
    if (o.building === 'fischerei' && !t.buildings.hafen) return fail('Eine Fischerei braucht zuerst einen Hafen.');
    if (t.jobs.some(j => j.building === o.building)) return fail(`${b.label} wird hier schon gebaut.`);
    if (t.jobs.filter(j => j.kind === 'building').length >= 2) return fail('Hier laufen schon 2 Bauaufträge.');
    const cost = buildCost(w, map, pid, o.building, lvl);
    if (!canPay(p.stock, cost)) return fail('Es fehlen Rohstoffe: ' + costText(cost));
    pay(p.stock, cost);
    t.jobs.push({ kind: 'building', building: o.building, level: lvl, left: b.rounds(lvl) });
    return { ok: true, text: `${o.building === 'werk' ? `${RES_BUILDING[map[at].res]} Stufe ${lvl}` : b.label} in ${map[at].name} wird gebaut, fertig in ${b.rounds(lvl)} ${b.rounds(lvl) === 1 ? 'Runde' : 'Runden'}.` };
  }
  if (o.type === 'recruit') {
    const n = Math.floor(o.n);
    if (!UNITS.includes(o.unit) || n <= 0) return fail('Ungültige Anzahl.');
    if (o.unit === 'reit' && p.stage < 2) return fail('Reiterei braucht Rathaus Stufe II.');
    if (o.unit === 'bel' && p.stage < 3) return fail('Belagerung braucht Rathaus Stufe III.');
    const queued = total(t.training);
    if (queued + n > trainLimit(t)) return fail(`Hier können pro Runde höchstens ${trainLimit(t)} ausgebildet werden (noch ${Math.max(0, trainLimit(t) - queued)}).`);
    const free = capacity(w, at) - total(t.troops) - queued;
    if (n > free) return fail(`Nur noch ${Math.max(0, free)} Plätze frei in ${map[at].name}.`);
    const uc = unitCost(w, map, pid, o.unit);
    if (!canPay(p.stock, uc, n)) return fail('Es fehlen Rohstoffe: ' + costText(uc, n));
    pay(p.stock, uc, n);
    t.training[o.unit] = (t.training[o.unit] || 0) + n;
    return { ok: true, text: `${n} ${UNIT_LABEL[o.unit]} in ${map[at].name}, bereit nächste Runde.` };
  }
  if (o.type === 'raze') {
    if (t.city === 'dorf' || t.ruin) return fail('Hier gibt es keine Stadt zum Schleifen.');
    if (!t.taken) return fail('Schleifen kannst du nur eroberte Städte.');
    t.city = 'dorf'; t.ruin = true; t.buildings = t.buildings.wunder ? { wunder: 1 } : {}; t.jobs = []; // a world wonder survives
    p.razed++;
    w.log.push({ round: w.round, kind: 'kampf', text: `${p.realm} schleift die Stadt in ${map[at].name}.`, who: [pid], at });
    return { ok: true, text: `Die Stadt in ${map[at].name} ist geschleift. Zerstörte Städte: ${p.razed}.` };
  }
  if (o.type === 'ship') {
    const def = SHIPS[o.ship];
    if (!def) return fail('Unbekanntes Schiff.');
    if (!t.buildings.hafen) return fail('Schiffe baut man im Hafen. Hier gibt es keinen.');
    if (p.stage < def.minStage) return fail(`${def.label} braucht Rathaus Stufe ${ROMAN[def.minStage - 1]}.`);
    if (berthsUsed(t) >= berths(t)) return fail('Der Hafen ist voll: erst ausbauen oder Schiffe auslaufen lassen.');
    const sc = shipCost(w, map, pid, o.ship);
    if (!canPay(p.stock, sc)) return fail('Es fehlen Rohstoffe: ' + costText(sc));
    pay(p.stock, sc);
    t.jobs.push({ kind: 'ship', ship: o.ship, level: 1, left: def.rounds });
    return { ok: true, text: `${def.label} im Hafen ${map[at].name}, fertig nächste Runde.` };
  }
  if (o.type === 'fishing') {
    if (!t.buildings.fischerei) return fail('Hier gibt es keine Fischerei.');
    fleetOf(t).fishing = !!o.on;
    return { ok: true, text: o.on ? `${t.buildings.fischerei} Fischerboote laufen aus: +${t.buildings.fischerei * FISH_FOOD} Nahrung pro Runde.` : 'Die Fischerboote bleiben im Hafen.' };
  }
  if (o.type === 'sail') {
    const n = total(o.troops), f = fleetOf(t);
    if (!t.buildings.hafen) return fail('Übers Meer geht es nur von einem eigenen Hafen aus.');
    if (n <= 0) return fail('Keine Truppen ausgewählt.');
    for (const u of UNITS) if ((o.troops[u] || 0) < 0 || (o.troops[u] || 0) > t.troops[u]) return fail(`So viele ${UNIT_LABEL[u]} stehen nicht in ${map[at].name}.`);
    const need = Math.max(Math.ceil(n / SOLDIERS_PER_TRANSPORT), Math.floor(o.trans || 0)); // more ships may sail along than needed
    if (need > f.trans) return fail(`Zu wenige Transporter: ${o.trans ? `${need} gewählt` : `${n} Soldaten brauchen ${need}`}, im Hafen liegen ${f.trans}. Pro Transporter ${SOLDIERS_PER_TRANSPORT} Soldaten.`);
    const escort = Math.max(0, Math.floor(o.escort || 0));
    if (escort > f.war) return fail(`Im Hafen liegen nur ${f.war} Kriegsschiffe.`);
    const dest = map[o.to];
    if (!dest || !dest.port || o.to === at) return fail('Ziel ist keine fremde Küste.');
    const rounds = seaRounds(map, at, o.to, p.stage);
    if (rounds > MAX_SEA_ROUNDS) return fail(`${dest.name} ist zu weit: ${rounds} Runden auf See, höchstens ${MAX_SEA_ROUNDS}.`);
    if (generalsFree(w, pid) <= 0) return fail('Kein Heerführer frei. Jede Truppenbewegung braucht einen.');
    const target = w.territories[o.to];
    const attack = target.owner !== pid;
    if (!attack && total(target.troops) + total(target.training) + n > capacity(w, o.to)) return fail(`In ${dest.name} ist nicht genug Platz.`);
    const troops = { ...noTroops(), ...o.troops };
    for (const u of UNITS) t.troops[u] -= troops[u];
    f.trans -= need; f.war -= escort;
    w.armies.push({ id: 'a' + w.nextId++, owner: pid, troops, path: [o.to], from: at, at, attack, battleRounds: 0, size0: n, created: w.round, sea: { port: at, trans: need, war: escort, left: rounds, total: rounds } });
    return { ok: true, text: `${fmt(n)} Soldaten auf ${need} ${need === 1 ? 'Transporter' : 'Transportern'}${escort ? ` mit ${escort} Kriegsschiffen` : ''} ${attack ? 'zur Landung bei' : 'nach'} ${dest.name}, ${rounds === 1 ? 'Ankunft nächste Runde' : `Ankunft in ${rounds} Runden`}.` };
  }
  if (o.type === 'move') {
    const n = total(o.troops);
    if (n <= 0) return fail('Keine Truppen ausgewählt.');
    for (const u of UNITS) if ((o.troops[u] || 0) < 0 || (o.troops[u] || 0) > t.troops[u]) return fail(`So viele ${UNIT_LABEL[u]} stehen nicht in ${map[at].name}.`);
    if (o.to === o.from) return fail('Ziel und Start sind gleich.');
    if (generalsFree(w, pid) <= 0) return fail('Kein Heerführer frei. Jede Truppenbewegung braucht einen.');
    const path = findPath(w, map, pid, o.from, o.to);
    if (!path) return fail(`${map[o.to]?.name ?? 'Das Ziel'} ist von hier nicht erreichbar. Fremdes Land kann man nicht durchqueren, übers Meer braucht es einen Hafen.`);
    const target = w.territories[o.to];
    const attack = !friendly(w, pid, target.owner);
    if (!attack && total(target.troops) + total(target.training) + n > capacity(w, o.to)) return fail(`In ${map[o.to].name} ist nicht genug Platz.`);
    const troops = { ...noTroops(), ...o.troops };
    for (const u of UNITS) t.troops[u] -= troops[u];
    const a: Army = { id: 'a' + w.nextId++, owner: pid, troops, path, from: o.from, at: o.from, attack, battleRounds: 0, size0: n, created: w.round };
    w.armies.push(a);
    if (w.mode === 'live') {
      a.nextAt = Date.now() + liveStepMs(troops);
      const secs = Math.round(path.length * liveStepMs(troops) / 1000);
      return { ok: true, text: `${fmt(n)} Soldaten ziehen ${attack ? 'zum Angriff auf' : 'nach'} ${map[o.to].name}, Ankunft in ${secs >= 60 ? `${Math.floor(secs / 60)} Min. ${secs % 60} s` : `${secs} s`}.` };
    }
    const rounds = Math.ceil(path.length / armySpeed(troops));
    return { ok: true, text: `${fmt(n)} Soldaten ziehen ${attack ? 'zum Angriff auf' : 'nach'} ${map[o.to].name}, ${rounds === 1 ? 'Ankunft nächste Runde' : `Ankunft in ${rounds} Runden`}.` };
  }
  return fail('Unbekannter Befehl.');
}

/** One combat round of an army standing at a foreign territory. 'done' when the army is gone (won, lost, retreated or merged). */
function battleStep(w: World, map: GameMap, a: Army, log: (e: Omit<LogEntry, 'round'>) => void): 'done' | 'fighting' | 'retreat' {
  const id = a.at, t = w.territories[id];
  if (friendly(w, a.owner, t.owner)) { if (t.owner === a.owner) { for (const u of UNITS) t.troops[u] += a.troops[u]; w.armies.splice(w.armies.indexOf(a), 1); } return 'done'; }
  const attacker = w.players[a.owner];
  const defName = t.owner ? w.players[t.owner].realm : 'Einheimische';
  if (a.battleRounds === 0) a.size0 = total(a.troops);
  if (total(t.troops) > 0) {
    const res = combatRound({ troops: a.troops, mult: stageMult(attacker.stage) }, { troops: t.troops, mult: (t.owner ? stageMult(w.players[t.owner].stage) : 1) * (1 + defenceBonus(map, w, id, a.troops)) });
    for (const u of UNITS) { a.troops[u] -= res.attLoss[u]; t.troops[u] -= res.defLoss[u]; }
    a.battleRounds++;
    log({ kind: 'kampf', text: `Kampf um ${map[id].name}: ${attacker.realm} gegen ${defName}. Kraft ${fmt(res.pa)} gegen ${fmt(res.pd)}, Verluste ${fmt(total(res.attLoss))} und ${fmt(total(res.defLoss))}.`, who: [a.owner, ...(t.owner ? [t.owner] : [])], at: id });
  }
  if (total(t.troops) <= 0 && total(a.troops) > 0) { conquer(w, map, a, id, log); return 'done'; }
  if (total(a.troops) <= 0) { w.armies.splice(w.armies.indexOf(a), 1); log({ kind: 'kampf', text: `Der Angriff von ${attacker.realm} auf ${map[id].name} ist gescheitert.`, who: [a.owner, ...(t.owner ? [t.owner] : [])], at: id }); return 'done'; }
  const lost = 1 - total(a.troops) / Math.max(1, a.size0);
  if ((attacker.retreat > 0 && lost * 100 >= attacker.retreat) || a.battleRounds >= MAX_BATTLE_ROUNDS) {
    log({ kind: 'kampf', text: `${attacker.realm} zieht sich aus ${map[id].name} zurück${a.battleRounds >= MAX_BATTLE_ROUNDS ? ' (3 Runden ohne Entscheidung, der Verteidiger hält)' : ''}.`, who: [a.owner, ...(t.owner ? [t.owner] : [])], at: id });
    a.at = a.from; a.path = [a.from]; a.attack = false; a.battleRounds = 0;
    if (!friendly(w, a.owner, w.territories[a.from].owner)) { w.armies.splice(w.armies.indexOf(a), 1); }
    return 'retreat';
  }
  return 'fighting';
}

export const liveStepMs = (t: Troops) => LIVE_STEP_MS / armySpeed(t);
/** When a live army reaches its target (estimate, without fights on the way). */
export const liveEta = (a: Army) => (a.nextAt ?? 0) + Math.max(0, a.path.length - 1) * liveStepMs(a.troops);

/** Live worlds: armies march in real time, one territory after the other; at the target they fight a round every 15 s. */
export function liveMarch(w: World, map: GameMap, now: number): number {
  let moved = 0;
  const log = (e: Omit<LogEntry, 'round'>) => w.log.push({ round: w.round, ...e });
  for (const a of [...w.armies]) {
    if (a.sea) continue;
    a.nextAt ??= now;
    let guard = 0;
    while (w.armies.includes(a) && a.nextAt <= now && guard++ < 50) {
      moved++;
      const here = w.territories[a.at];
      if (a.battleRounds > 0 || (a.at !== a.from && !friendly(w, a.owner, here.owner))) {
        const r = battleStep(w, map, a, log);
        a.nextAt += r === 'fighting' ? LIVE_BATTLE_MS : liveStepMs(a.troops);
        continue;
      }
      if (!a.path.length) { // arrived on own land
        if (here.owner === a.owner) { for (const u of UNITS) here.troops[u] += a.troops[u]; w.armies.splice(w.armies.indexOf(a), 1); }
        else { a.path = []; a.attack = true; a.battleRounds = 0; battleStep(w, map, a, log); a.nextAt += LIVE_BATTLE_MS; }
        continue;
      }
      const next = a.path[0], nt = w.territories[next];
      if (!friendly(w, a.owner, nt.owner) && a.path.length > 1) { a.path = [a.from]; a.attack = false; a.nextAt += liveStepMs(a.troops); continue; } // route blocked: turn back
      a.at = next; a.path.shift();
      if (!friendly(w, a.owner, nt.owner) || (!a.path.length && a.attack && nt.owner !== a.owner)) {
        const r = battleStep(w, map, a, log);
        a.nextAt += r === 'fighting' ? LIVE_BATTLE_MS : liveStepMs(a.troops);
        continue;
      }
      a.nextAt += liveStepMs(a.troops);
      if (!a.path.length) { // arrived
        const t = w.territories[a.at];
        if (t.owner === a.owner) { for (const u of UNITS) t.troops[u] += a.troops[u]; w.armies.splice(w.armies.indexOf(a), 1); }
      }
    }
  }
  return moved;
}

export function cancelArmy(w: World, pid: string, armyId: string): Result {
  const i = w.armies.findIndex(a => a.id === armyId && a.owner === pid);
  if (i < 0) return fail('Diese Truppe gibt es nicht.');
  const a = w.armies[i];
  if (a.at === a.from && a.battleRounds === 0) {
    const t = w.territories[a.from];
    if (t.owner === pid && (!a.sea || a.sea.left === a.sea.total)) {
      for (const u of UNITS) t.troops[u] += a.troops[u];
      if (a.sea) { const f = fleetOf(t); f.trans += a.sea.trans; f.war += a.sea.war; }
      w.armies.splice(i, 1); return { ok: true, text: 'Befehl zurückgenommen, die Truppen bleiben.' };
    }
  }
  if (a.sea) { a.path = [a.from]; a.attack = false; a.sea.left = a.sea.total - a.sea.left || 1; a.sea.total = a.sea.left; return { ok: true, text: 'Die Schiffe kehren um.' }; }
  // already under way: turn back
  a.path = [a.from]; a.attack = false; a.battleRounds = 0;
  return { ok: true, text: 'Die Truppen kehren um.' };
}

export const armySpeed = (t: Troops) => Math.min(...UNITS.filter(u => t[u] > 0).map(u => SPEED[u]));

// ---------- combat ----------
export interface CombatSide { troops: Troops; mult: number }
export function power(side: Troops, enemy: Troops, mult: number) {
  const n = total(enemy) || 1;
  return UNITS.reduce((s, u) => {
    const strong = STRONG_VS[u];
    const bonus = strong && enemy[strong] / n > 0.5 ? COUNTER_BONUS : 1;
    return s + side[u] * KRAFT[u] * bonus;
  }, 0) * mult;
}
export const stageMult = (stage: number) => 1 + STAGE_POWER * (stage - 1);
export function defenceBonus(map: GameMap, w: World, id: string, attacker: Troops) {
  const t = w.territories[id];
  let b = TERRAIN_BONUS[map[id].terrain];
  if (attacker.bel < SIEGE_BREAK) b += (t.buildings.mauer ? WALL_BONUS : 0) + (t.buildings.festung ? FORTRESS_BONUS : 0);
  return b;
}
/** One round of combat. Each side loses 30 % × enemy power ÷ own power (at most everything). */
export function combatRound(att: CombatSide, def: CombatSide) {
  const pa = power(att.troops, def.troops, att.mult), pd = power(def.troops, att.troops, def.mult);
  const fa = pa <= 0 ? 1 : Math.min(1, LOSS_FACTOR * pd / pa);
  const fd = pd <= 0 ? 1 : Math.min(1, LOSS_FACTOR * pa / pd);
  const loss = (t: Troops, f: number) => Object.fromEntries(UNITS.map(u => [u, f >= 1 ? t[u] : Math.round(t[u] * f)])) as Troops;
  return { pa, pd, attLoss: loss(att.troops, fa), defLoss: loss(def.troops, fd), fa, fd };
}
export function forecast(w: World, map: GameMap, attacker: string, troops: Troops, target: string) {
  const t = w.territories[target];
  const att = { troops, mult: stageMult(w.players[attacker]?.stage ?? 1) };
  const def = { troops: t.troops, mult: (t.owner ? stageMult(w.players[t.owner].stage) : 1) * (1 + defenceBonus(map, w, target, troops)) };
  return combatRound(att, def);
}

// ---------- round resolution ----------
export function drawDice(r: () => number): [number, number] {
  const roll = () => { let n = 7; while (n === 7) n = d6(r) + d6(r); return n; };
  const a = roll(); let b = roll(); let k = 0; while (b === a && k++ < 20) b = roll();
  return [a, b];
}

/** Factor on the speciality: +25 % per level of its building, +10 % on iron and gold with the perk Bessere Minen. */
export function specialityBoost(m: MapTerritory, lvl: number) {
  return 1 + WERK_BONUS * lvl + (m.perk === 'minen' && (m.res === 'eisen' || m.res === 'gold') ? MINE_PERK : 0);
}
/** Regional perks count for the whole realm while it holds the territory. */
export const hasPerk = (w: World, map: GameMap, pid: string, perk: Perk) => Object.entries(w.territories).some(([id, t]) => t.owner === pid && map[id].perk === perk);
const discount = (c: Partial<Stock>, f: number): Partial<Stock> => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round((v as number) * f)]));
/** What a unit, ship or building costs this realm, perks included. */
export function unitCost(w: World, map: GameMap, pid: string, u: Unit) { return u === 'reit' && hasPerk(w, map, pid, 'reiterei') ? discount(UNIT_COST[u], PERK_DISCOUNT) : UNIT_COST[u]; }
export function shipCost(w: World, map: GameMap, pid: string, s: Ship) { return hasPerk(w, map, pid, 'schiffe') ? discount(SHIPS[s].cost, PERK_DISCOUNT) : SHIPS[s].cost; }
export function buildCost(w: World, map: GameMap, pid: string, b: Building, lvl: number) { const c = BUILDINGS[b].cost(lvl); return b === 'festung' && hasPerk(w, map, pid, 'festung') ? discount(c, PERK_DISCOUNT) : c; }

/** Chance that a lot number is drawn in a round (two different numbers, 2d6 without 7). */
const WAYS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
export function hitChance(n: number) {
  const p = (WAYS[n] ?? 0) / 30;
  let second = 0;
  for (const [k, wk] of Object.entries(WAYS)) if (+k !== n) second += (wk / 30) * ((WAYS[n] ?? 0) / (30 - wk));
  return p + second;
}
/** Expected income per round: harvest weighted by the chance of each lot number, plus fishing boats. */
export function incomeOf(w: World, map: GameMap, pid: string): Stock {
  const out = Object.fromEntries(RES.map(k => [k, 0])) as Stock;
  for (const [id, t] of Object.entries(w.territories)) {
    if (t.owner !== pid) continue;
    const q = hitChance(w.numbers[id]);
    const full = harvestWith(w, map, id, true), miss = harvestWith(w, map, id, false);
    for (const k of RES) out[k] += q * full[k] + (1 - q) * miss[k];
    if (t.buildings.fischerei && t.buildings.hafen && fleetOf(t).fishing) out.nahrung += t.buildings.fischerei * FISH_FOOD;
  }
  for (const k of RES) out[k] = Math.round(out[k]);
  return out;
}

export function harvest(w: World, map: GameMap, id: string): Stock {
  return harvestWith(w, map, id, !!w.dice && w.dice.includes(w.numbers[id]));
}
function harvestWith(w: World, map: GameMap, id: string, hit: boolean): Stock {
  const t = w.territories[id];
  const f = HARVEST_BASE * (hit ? 1 : HARVEST_MISS) * CITY_PROD[t.ruin ? 'dorf' : t.city];
  const m = map[id], boost = specialityBoost(m, t.buildings.werk || 0);
  return Object.fromEntries(RES.map(k => [k, Math.round(f * (m.weights[k] || 0) / 100 * (k === m.res ? boost : 1))])) as Stock;
}

/** Draw the dice and pay every realm its harvest and the catch of its fishing boats. */
function produce(w: World, map: GameMap, r: () => number) {
  w.dice = drawDice(r);
  for (const [id, t] of Object.entries(w.territories)) {
    if (!t.owner || w.players[t.owner].out) continue;
    const h = harvest(w, map, id), s = w.players[t.owner].stock;
    for (const k of RES) s[k] = Math.min(STORAGE_CAP, s[k] + h[k]);
  }
  for (const t of Object.values(w.territories)) {
    if (!t.owner || w.players[t.owner].out || !t.buildings.fischerei || !t.buildings.hafen || !fleetOf(t).fishing) continue;
    const s = w.players[t.owner].stock; s.nahrung = Math.min(STORAGE_CAP, s.nahrung + t.buildings.fischerei * FISH_FOOD);
  }
}
/** Livewelt: pay out every minute that is due (at most one hour at once). Returns how many payouts happened. */
export function livePayouts(w: World, map: GameMap, now: number): number {
  if (w.mode !== 'live' || w.status !== 'running') return 0;
  if (!w.payoutAt) { w.payoutAt = now + LIVE_PAYOUT_MS; w.payouts = 0; return 1; }
  let n = 0;
  while (w.payoutAt <= now && n < 60) {
    w.payouts = (w.payouts ?? 0) + 1;
    produce(w, map, rand(w.seed + 104729 + w.payouts * 7919));
    w.payoutAt += LIVE_PAYOUT_MS;
    n++;
  }
  if (w.payoutAt <= now) w.payoutAt = now + LIVE_PAYOUT_MS; // long pause: skip the rest
  return n;
}

export function resolveRound(w: World, map: GameMap, now: number) {
  const r = rand(w.seed + w.round * 7919);
  const round = w.round;
  const log = (e: Omit<LogEntry, 'round'>) => w.log.push({ round, ...e });
  const players = Object.values(w.players);

  // 1. production with the dice drawn for this round (the Livewelt pays out every minute instead, see payout)
  if (w.mode !== 'live') produce(w, map, r);
  // upkeep for armies on the move: 1 Nahrung per soldier
  for (const a of w.armies) { const s = w.players[a.owner].stock; s.nahrung = Math.max(0, s.nahrung - Math.round(total(a.troops) * (hasPerk(w, map, a.owner, 'marsch') ? PERK_DISCOUNT : 1))); }

  // 2. construction and training
  for (const [id, t] of Object.entries(w.territories)) {
    for (const j of t.jobs) j.left--;
    for (const j of t.jobs.filter(j => j.left <= 0)) {
      if (!t.owner) continue;
      const p = w.players[t.owner];
      if (j.kind === 'stage') { p.stage = Math.max(p.stage, j.level); log({ kind: 'bau', text: `${p.realm} erreicht Rathaus Stufe ${ROMAN[j.level - 1]} · ${STAGE_NAMES[j.level - 1]}.`, who: [p.id] }); }
      else if (j.kind === 'ship' && j.ship) fleetOf(t)[j.ship]++;
      else if (j.building === 'stadtrechte') { t.city = 'stadt'; t.ruin = false; log({ kind: 'bau', text: `${map[id].name} erhält Stadtrechte (${p.realm}).`, who: [p.id], at: id }); }
      else if (j.building === 'wunder') { t.buildings.wunder = 1; log({ kind: 'welt', text: `${p.realm} vollendet das Weltwunder ${WONDERS[id]?.name ?? ''} in ${map[id].name}! (${wondersOf(w, p.id).length} von ${WONDER_GOAL})`, who: [p.id], at: id }); }
      else if (j.building) t.buildings[j.building] = j.level;
    }
    t.jobs = t.jobs.filter(j => j.left > 0);
    for (const u of UNITS) t.troops[u] += t.training[u] || 0;
    t.training = {};
  }

  // 3. movement
  const fights: Army[] = [];
  for (const a of w.armies) {
    if (w.mode === 'live' && !a.sea) continue; // marches in real time (liveMarch)
    if (a.battleRounds > 0) { fights.push(a); continue; } // still fighting at its position
    if (a.sea) {
      if (--a.sea.left > 0) continue; // still at sea, cannot fight
      const to = a.path[a.path.length - 1]; a.at = to; a.path = [];
      landing(w, map, a, log);
      if (!w.armies.includes(a)) continue;
      const nt = w.territories[to];
      if (nt.owner === a.owner) continue; // arrives below
      a.path = [to]; a.attack = true; fights.push(a); continue;
    }
    let steps = armySpeed(a.troops);
    while (steps-- > 0 && a.path.length) {
      const next = a.path[0];
      const nt = w.territories[next];
      if (!friendly(w, a.owner, nt.owner) || (a.path.length === 1 && a.attack)) {
        if (a.path.length > 1) { a.path = [a.from]; a.attack = false; break; } // route blocked: turn back
        a.at = next; fights.push(a); break;
      }
      a.at = next; a.path.shift();
    }
  }
  // arrivals on own land
  for (const a of [...w.armies]) {
    if (w.mode === 'live' && !a.sea) continue;
    if (a.path.length === 0 && !fights.includes(a)) {
      const t = w.territories[a.at];
      if (t.owner === a.owner) { for (const u of UNITS) t.troops[u] += a.troops[u]; }
      else { // own land was lost meanwhile: fight for it
        a.path = [a.at]; a.attack = true; fights.push(a); continue;
      }
      w.armies.splice(w.armies.indexOf(a), 1);
    }
  }

  // 4. combat: one round per army at a foreign territory
  for (const a of fights) {
    if (!w.armies.includes(a)) continue;
    battleStep(w, map, a, log);
  }

  // ships sailing home, trade carts on the road
  for (const v of w.voyages ?? []) {
    if (--v.left > 0) continue;
    const t = w.territories[v.port];
    if (t.owner === v.owner && t.buildings.hafen) { const f = fleetOf(t); f.trans += v.trans; f.war += v.war; }
  }
  if (w.voyages) w.voyages = w.voyages.filter(v => v.left > 0);
  for (const c of w.carts ?? []) {
    if (--c.left > 0) continue;
    const to = w.players[c.to]; if (!to || to.out) continue;
    const n = Math.round(c.n * (1 + CART_BONUS)); to.stock[c.res] = Math.min(STORAGE_CAP, to.stock[c.res] + n);
    log({ kind: 'allianz', text: `Handelskarren: ${w.players[c.from].realm} liefert ${fmt(n)} ${RES_LABEL[c.res]} an ${to.realm}.`, who: [c.from, c.to] });
  }
  if (w.carts) w.carts = w.carts.filter(c => c.left > 0);
  marketTick(w, log);

  // 5. alliances lock, inactivity, missions
  if (!w.allianceLocked && round >= MODE[w.mode].allianceLockRound) lockAlliances(w, log);
  for (const p of players) {
    if (p.out || p.cpu) continue;
    const idle = now - p.lastSeen;
    if (w.mode === 'normal' && idle > MODE.normal.inactiveMs) { eliminate(w, p, 'inaktiv', log); continue; }
    // nobody plays for an absent player: the realm simply waits, so the computer cannot spoil the player's plan
  }
  checkWinner(w, map, log);
  w.round++;
  w.roundEndsAt = nextRoundEnd(w.mode, now);
  for (const p of players) p.ready = false;
  if (w.status === 'running') runComputers(w, map);
  if (w.log.length > 400) w.log.splice(0, w.log.length - 400);
}

/** Troops come ashore: ships turn home; defending warships sink one transporter each unless escorts stop them. */
function landing(w: World, map: GameMap, a: Army, log: (e: Omit<LogEntry, 'round'>) => void) {
  const sea = a.sea!; delete a.sea;
  const t = w.territories[a.at];
  if (t.owner && t.owner !== a.owner && t.fleet && t.fleet.war > 0) {
    const clash = Math.min(sea.war, t.fleet.war);
    sea.war -= clash; t.fleet.war -= clash;
    const sunk = Math.min(sea.trans, t.fleet.war);
    if (clash || sunk) {
      const n = total(a.troops), lost = Math.min(n, sunk * SOLDIERS_PER_TRANSPORT), k = n ? 1 - lost / n : 0;
      for (const u of UNITS) a.troops[u] = Math.floor(a.troops[u] * k);
      sea.trans -= sunk;
      log({ kind: 'kampf', text: `Seegefecht vor ${map[a.at].name}: ${clash} Kriegsschiffe auf jeder Seite versenkt${sunk ? `, ${sunk} Transporter mit ${fmt(lost)} Soldaten gesunken` : ''}.`, who: [a.owner, t.owner], at: a.at });
    }
  }
  if (a.at === sea.port && t.owner === a.owner && t.buildings.hafen) { const f = fleetOf(t); f.trans += sea.trans; f.war += sea.war; }
  else if (sea.trans + sea.war > 0) (w.voyages ??= []).push({ owner: a.owner, port: sea.port, trans: sea.trans, war: sea.war, left: sea.total });
  if (total(a.troops) <= 0) w.armies.splice(w.armies.indexOf(a), 1);
}

function sendCart(w: World, p: Player, to: string, res: Res, amount: number): Result {
  const n = Math.floor(amount);
  const q = w.players[to];
  if (!q || q.out || q.id === p.id) return fail('Diesen Empfänger gibt es nicht.');
  if (!p.alliance || q.alliance !== p.alliance) return fail('Handelskarren gibt es nur innerhalb der eigenen Allianz.');
  if (!RES.includes(res)) return fail('Unbekannte Ware.');
  if (n <= 0) return fail('Ungültige Menge.');
  const sent = p.cartRound === w.round ? p.cartSent ?? 0 : 0;
  if (sent + n > CART_MAX_ROUND) return fail(`Höchstens ${fmt(CART_MAX_ROUND)} pro Runde, diese Runde noch ${fmt(CART_MAX_ROUND - sent)}.`);
  if (p.stock[res] < n) return fail(`Du hast nur ${fmt(p.stock[res])} ${RES_LABEL[res]}.`);
  p.stock[res] -= n; p.cartRound = w.round; p.cartSent = sent + n;
  (w.carts ??= []).push({ id: 'c' + w.nextId++, from: p.id, to, res, n, left: CART_ROUNDS });
  const carts = Math.ceil(n / CART_SIZE);
  return { ok: true, text: `${carts} ${carts === 1 ? 'Karren' : 'Karren'} mit ${fmt(n)} ${RES_LABEL[res]} an ${q.realm}, Ankunft in ${CART_ROUNDS} Runden (+${CART_BONUS * 100} %).` };
}

function conquer(w: World, map: GameMap, a: Army, id: string, log: (e: Omit<LogEntry, 'round'>) => void) {
  const t = w.territories[id], prev = t.owner, p = w.players[a.owner];
  t.owner = a.owner; t.troops = { ...a.troops }; t.training = {}; t.jobs = [];
  t.taken = !!prev; t.fleet = undefined; // ships in the harbour are lost
  if (t.buildings.werk) { t.buildings.werk--; if (!t.buildings.werk) delete t.buildings.werk; } // the resource building loses a level
  delete t.buildings.mauer; delete t.buildings.festung; // walls and fortress are torn down, the winner does not get them
  w.armies.splice(w.armies.indexOf(a), 1);
  if (t.city === 'hauptstadt') t.city = 'stadt';
  const betrayal = !!prev && !!p.alliance && w.players[prev].alliance === p.alliance;
  log({ kind: 'eroberung', text: `${p.realm} erobert ${map[id].name}${prev ? ' von ' + w.players[prev].realm : ''}${betrayal ? '. Verrat an der eigenen Allianz!' : '.'}`, who: [a.owner, ...(prev ? [prev] : [])], at: id });
  if (prev) {
    const loser = w.players[prev];
    const left = ownedBy(w, prev);
    if (loser.capital === id) {
      // the largest remaining city becomes the new capital
      const next = left.sort((x, y) => cityRank(w, y) - cityRank(w, x))[0];
      loser.capital = next ?? null;
      if (next) { w.territories[next].city = 'hauptstadt'; log({ kind: 'welt', text: `${loser.realm} verlegt die Hauptstadt nach ${map[next].name}.`, who: [prev], at: next }); }
    }
    if (!left.length) eliminate(w, loser, 'ausgelöscht', log);
  }
}
const cityRank = (w: World, id: string) => ({ dorf: 0, stadt: 1, hauptstadt: 2 })[w.territories[id].city] * 1000 + total(w.territories[id].troops);

function eliminate(w: World, p: Player, reason: string, log: (e: Omit<LogEntry, 'round'>) => void) {
  p.out = true; p.outReason = reason; p.ready = true;
  w.armies = w.armies.filter(a => a.owner !== p.id);
  log({ kind: 'welt', text: `${p.realm} ${reason === 'inaktiv' ? 'ist wegen Inaktivität ausgeschieden' : reason === 'aufgegeben' ? 'gibt auf, das Land wird neutral' : 'ist ' + reason}.`, who: [p.id] });
}

export function lockAlliances(w: World, log: (e: Omit<LogEntry, 'round'>) => void) {
  w.allianceLocked = true;
  // at least 2 alliances, so nobody is put together with everyone else
  const active = Object.values(w.players).filter(p => !p.out);
  const wanted = Math.max(2, Math.ceil(active.length / MAX_ALLIANCE));
  for (const p of active) {
    if (p.alliance) continue;
    const open = Object.values(w.alliances).filter(a => a.members.length < MAX_ALLIANCE).sort((x, y) => x.members.length - y.members.length);
    let a = Object.keys(w.alliances).length < wanted ? undefined : open[0];
    if (!a) { a = { id: 'al' + w.nextId++, name: 'Bund von ' + p.realm, members: [], invites: [] }; w.alliances[a.id] = a; }
    a.members.push(p.id); p.alliance = a.id;
    log({ kind: 'allianz', text: `${p.realm} kommt automatisch in die Allianz ${a.name}.`, who: [p.id] });
  }
  for (const a of Object.values(w.alliances)) a.invites = [];
  log({ kind: 'allianz', text: 'Die Allianzen sind ab jetzt fest. Kein Austritt und kein Wechsel mehr.' });
}

export function missionProgress(w: World, map: GameMap, pid: string): { value: number; goal: number; done: boolean; text: string } {
  const p = w.players[pid];
  const goal = missionGoal(w, map, p.mission);
  if (p.mission === 'land') { const v = ownedBy(w, pid).length; return { value: v, goal, done: v >= goal, text: `${v} von ${goal} Gebieten` }; }
  if (p.mission === 'staedte') return { value: p.razed, goal, done: p.razed >= goal, text: `${p.razed} von ${goal} Städten zerstört` };
  if (p.mission === 'kontinente') {
    const conts = [...new Set(Object.values(map).map(t => t.continent))];
    const mine = (owners: string[]) => conts.filter(c => Object.values(map).filter(t => t.continent === c).every(t => owners.includes(w.territories[t.id].owner ?? ''))).length;
    const alone = mine([pid]);
    const team = p.alliance ? mine(w.alliances[p.alliance].members) : 0;
    return { value: Math.max(alone, team >= 5 ? 3 : 0), goal: 3, done: alone >= 3 || team >= 5, text: `${alone} Kontinente allein, ${team} als Allianz (Ziel 3 allein oder 5 als Allianz)` };
  }
  // allianz
  if (!p.alliance || !w.allianceLocked) return { value: 0, goal: 1, done: false, text: 'Zählt erst, wenn die Allianzen fest sind.' };
  const broken = Object.values(w.alliances).filter(a => a.id !== p.alliance && a.members.length > 0 && a.members.every(m => ownedBy(w, m).length === 0));
  return { value: broken.length ? 1 : 0, goal: 1, done: broken.length > 0, text: broken.length ? `${broken[0].name} ist ausgelöscht` : 'Noch keine gegnerische Allianz ausgelöscht' };
}

export function checkWinner(w: World, map: GameMap, log: (e: Omit<LogEntry, 'round'>) => void) {
  if (w.status !== 'running') return;
  const active = Object.values(w.players).filter(p => !p.out);
  let winners: { p: Player; team: string[] }[] = [];
  // side quest for everybody: 3 finished world wonders win, before any mission
  const builders = active.filter(p => wondersOf(w, p.id).length >= WONDER_GOAL).sort((a, b) => wondersOf(w, b.id).length - wondersOf(w, a.id).length || ownedBy(w, b.id).length - ownedBy(w, a.id).length);
  if (builders.length) {
    const p = builders[0];
    w.status = 'ended';
    w.winner = { players: [p.id], mission: p.mission, round: w.round, wonders: true };
    log({ kind: 'mission', text: `${p.realm} besitzt ${wondersOf(w, p.id).length} Weltwunder und gewinnt das Spiel!`, who: [p.id] });
    return;
  }
  for (const p of active) {
    const m = missionProgress(w, map, p.id);
    if (!m.done) continue;
    const teamWin = p.mission === 'allianz' || (p.mission === 'kontinente' && ownedContinents(w, map, [p.id]) < 3);
    winners.push({ p, team: teamWin && p.alliance ? w.alliances[p.alliance].members : [p.id] });
  }
  if (!winners.length && active.length === 1 && Object.keys(w.players).length > 1) winners = [{ p: active[0], team: [active[0].id] }];
  if (!winners.length) return;
  // tie: whoever holds more territories
  winners.sort((a, b) => ownedBy(w, b.p.id).length - ownedBy(w, a.p.id).length);
  const win = winners[0];
  w.status = 'ended';
  w.winner = { players: win.team, mission: win.p.mission, round: w.round };
  log({ kind: 'mission', text: `${win.p.realm} erfüllt die Mission «${MISSIONS[win.p.mission].title}». ${win.team.length > 1 ? 'Sieg für die ganze Allianz.' : 'Sieg!'}`, who: win.team });
}
/** Finished world wonders a player owns. */
export const wondersOf = (w: World, pid: string) => Object.keys(WONDERS).filter(id => w.territories[id]?.owner === pid && w.territories[id].buildings.wunder);
function ownedContinents(w: World, map: GameMap, owners: string[]) {
  const conts = [...new Set(Object.values(map).map(t => t.continent))];
  return conts.filter(c => Object.values(map).filter(t => t.continent === c).every(t => owners.includes(w.territories[t.id].owner ?? ''))).length;
}

/** Resolve every round that is due. Returns how many rounds were resolved. */
export function tick(w: World, map: GameMap, now: number): number {
  let n = 0;
  let marched = seedHarbours(w, map) ? 1 : 0; // older worlds get their harbours once
  if (fixIslandRealms(w, map)) marched++;
  if (w.mode === 'live' && w.status === 'running' && w.armies.length) marched += liveMarch(w, map, Math.min(now, w.roundEndsAt));
  marched += livePayouts(w, map, Math.min(now, w.status === 'running' ? w.roundEndsAt : now));
  while (w.status === 'running' && n < 50) {
    const active = Object.values(w.players).filter(p => !p.out);
    for (const p of active) if (p.auto && !p.cpu) p.auto = false; // older worlds: the computer no longer plays for absent players
    // absent players do not hold the round up, but nobody plays for them
    const away = (p: Player) => !p.cpu && now - p.lastSeen > MODE[w.mode].inactiveMs;
    // "all ready" only counts when at least one person plays; computers alone wait for the clock
    const people = active.filter(p => !p.cpu && !away(p));
    const allReady = w.mode !== 'live' && people.length > 0 && active.every(p => p.ready || away(p)); // live worlds run by the clock
    if (now < w.roundEndsAt && !allReady) break;
    resolveRound(w, map, now);
    n++;
    if (w.mode === 'live' && w.status === 'running' && w.armies.length) marched += liveMarch(w, map, Math.min(now, w.roundEndsAt));
    marched += livePayouts(w, map, Math.min(now, w.roundEndsAt));
  }
  return n + marched; // > 0: the world changed and must be saved
}

// ---------- alliances ----------
export function allianceAction(w: World, pid: string, action: { type: 'create'; name: string } | { type: 'invite'; target: string } | { type: 'accept'; alliance: string } | { type: 'decline'; alliance: string } | { type: 'leave' }): Result {
  const p = w.players[pid];
  if (!p || p.out) return fail('Du spielst in dieser Welt nicht mehr mit.');
  if (w.allianceLocked) return fail('Die Allianzen sind fest. Kein Austritt, kein Wechsel, keine Einladungen.');
  if (action.type === 'create') {
    if (p.alliance) return fail('Du bist schon in einer Allianz.');
    const name = action.name.trim().slice(0, 30);
    if (name.length < 3) return fail('Der Name braucht mindestens 3 Zeichen.');
    const a: Alliance = { id: 'al' + w.nextId++, name, members: [pid], invites: [] };
    w.alliances[a.id] = a; p.alliance = a.id;
    w.log.push({ round: w.round, kind: 'allianz', text: `${p.realm} gründet die Allianz ${name}.`, who: [pid] });
    return { ok: true, text: `Allianz ${name} gegründet.` };
  }
  if (action.type === 'invite') {
    const a = p.alliance ? w.alliances[p.alliance] : null;
    if (!a) return fail('Du bist in keiner Allianz.');
    if (a.members.length + a.invites.length >= MAX_ALLIANCE) return fail(`Höchstens ${MAX_ALLIANCE} Reiche pro Allianz.`);
    const t = w.players[action.target];
    if (!t || t.out) return fail('Dieses Reich gibt es nicht.');
    if (t.alliance) return fail(`${t.realm} ist schon in einer Allianz.`);
    if (!a.invites.includes(t.id)) a.invites.push(t.id);
    return { ok: true, text: `${t.realm} ist eingeladen.` };
  }
  if (action.type === 'accept') {
    const a = w.alliances[action.alliance];
    if (!a || !a.invites.includes(pid)) return fail('Keine Einladung gefunden.');
    if (p.alliance) return fail('Du bist schon in einer Allianz.');
    if (a.members.length >= MAX_ALLIANCE) return fail(`Die Allianz hat schon ${MAX_ALLIANCE} Mitglieder.`);
    a.invites = a.invites.filter(x => x !== pid); a.members.push(pid); p.alliance = a.id;
    for (const o of Object.values(w.alliances)) o.invites = o.invites.filter(x => x !== pid);
    w.log.push({ round: w.round, kind: 'allianz', text: `${p.realm} tritt der Allianz ${a.name} bei.`, who: a.members });
    return { ok: true, text: `Willkommen in der Allianz ${a.name}.` };
  }
  if (action.type === 'decline') {
    const a = w.alliances[action.alliance];
    if (!a || !a.invites.includes(pid)) return fail('Keine Einladung gefunden.');
    a.invites = a.invites.filter(x => x !== pid);
    return { ok: true, text: `Einladung von ${a.name} abgelehnt.` };
  }
  if (action.type === 'leave') {
    const a = p.alliance ? w.alliances[p.alliance] : null;
    if (!a) return fail('Du bist in keiner Allianz.');
    a.members = a.members.filter(m => m !== pid); p.alliance = null;
    if (!a.members.length) delete w.alliances[a.id];
    w.log.push({ round: w.round, kind: 'allianz', text: `${p.realm} verlässt die Allianz ${a.name}.`, who: [pid] });
    return { ok: true, text: `Du hast ${a.name} verlassen.` };
  }
  return fail('Unbekannte Aktion.');
}

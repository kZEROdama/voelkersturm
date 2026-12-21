// What one player is allowed to see of a world (fog of war).
import { wondersOf, citiesOf, generalsFree, incomeOf, liveEta, missionProgress, ownedBy, total, trainLimit, capacity } from './engine';
import type { GameMap } from './engine';
import { MODE, PC_LIMIT, generals } from './rules';
import type { Building, CityKind, CpuLevel, MissionType, Mode, Stock, Troops } from './rules';
import type { Cart, Fleet, Job, LogEntry, Offer, Trade, Voyage, World } from './types';
import { canSee, marketPrices } from './market';
import type { Price } from './market';
import type { Res } from './rules';

export interface TerritoryView {
  owner: string | null; city: CityKind; ruin: boolean; number: number; visible: boolean;
  troops: Troops | null; buildings: Partial<Record<Building, number>>; jobs: Job[]; training: Partial<Troops>;
  capacity: number; trainLimit: number; taken: boolean; fleet: Fleet | null;
  /** Harbour level, always visible on the map so everybody knows where ships can land or trade. */
  harbour: number;
  /** Walls, visible to everybody: 0 none, 1 Stadtmauer, 2 Festung. */
  wall: number;
  /** World wonder on this territory, public: 0 not built, 1 under construction, 2 finished. */
  wonder: number;
}
export interface ArmyView { id: string; owner: string; troops: Troops | null; size: number | null; from: string; at: string; target: string; path: string[]; attack: boolean; battleRounds: number; own: boolean; sea: { port: string; trans: number; war: number; left: number; total: number } | null; eta: number | null }
export interface PlayerView { id: string; realm: string; color: string; alliance: string | null; territories: number; cities: number; stage: number; out: boolean; outReason?: string; ready: boolean; auto: boolean; cpu: boolean; mission: MissionType | null; wonders: number }
export interface WorldView {
  world: { id: number; name: string; mode: Mode; status: World['status']; round: number; roundEndsAt: number; payoutAt: number | null; dice: [number, number] | null; allianceLocked: boolean; lockRound: number; cpuLevel: CpuLevel; startCities: number; winner: World['winner']; totalTerritories: number };
  me: null | { id: string; realm: string; color: string; stock: Stock; stage: number; capital: string | null; mission: MissionType; missionText: string; missionValue: number; missionGoal: number; alliance: string | null; retreat: number; ready: boolean; out: boolean; generals: number; generalsFree: number; razed: number; income: Stock };
  players: PlayerView[];
  alliances: { id: string; name: string; members: string[]; invites: string[] }[];
  territories: Record<string, TerritoryView>;
  armies: ArmyView[];
  log: LogEntry[];
  carts: Cart[];        // own carts and carts coming to me
  voyages: Voyage[];    // own empty ships on the way home
  market: { offers: Offer[]; prices: Record<Res, Price>; trades: Trade[]; pcLeft: number };
}

export function viewFor(w: World, map: GameMap, pid: string | null): WorldView {
  const me = pid ? w.players[pid] : null;
  // maps are not shared inside an alliance (mockup): only own land and its neighbours are visible
  const friends = new Set(pid ? [pid] : []);
  const ended = w.status === 'ended';
  const seen = new Set<string>();
  for (const [id, t] of Object.entries(w.territories)) if (ended || (t.owner && friends.has(t.owner))) { seen.add(id); for (const n of [...map[id].land, ...map[id].sea]) seen.add(n); }
  for (const a of w.armies) if (friends.has(a.owner)) seen.add(a.at);
  const territories: Record<string, TerritoryView> = {};
  for (const [id, t] of Object.entries(w.territories)) {
    const vis = seen.has(id);
    const mine = !!pid && t.owner === pid;
    territories[id] = {
      owner: t.owner, city: t.city, ruin: t.ruin, number: w.numbers[id] ?? 0, visible: vis,
      troops: vis ? t.troops : null, buildings: vis ? t.buildings : {}, jobs: mine ? t.jobs : [], training: mine ? t.training : {},
      capacity: capacity(w, id), trainLimit: trainLimit(t), taken: t.taken, fleet: vis && t.fleet ? t.fleet : null, harbour: t.buildings.hafen || 0, wall: t.buildings.festung ? 2 : t.buildings.mauer ? 1 : 0,
      wonder: t.buildings.wunder ? 2 : t.jobs.some(j => j.building === 'wunder') ? 1 : 0
    };
  }
  // every move is public (arrow from where it comes, where it goes and how many march); only the kind of troops stays secret
  const armies: ArmyView[] = w.armies.map(a => {
    const known = friends.has(a.owner);
    return { id: a.id, owner: a.owner, troops: known ? a.troops : null, size: total(a.troops), from: a.from, at: a.at, target: a.path[a.path.length - 1] ?? a.at, path: a.path, attack: a.attack, battleRounds: a.battleRounds, own: a.owner === pid, sea: a.sea ? (known ? a.sea : { ...a.sea, port: a.sea.port, trans: 0, war: 0 }) : null, eta: w.mode === 'live' && !a.sea && a.nextAt ? (a.battleRounds > 0 ? a.nextAt : liveEta(a)) : null };
  });
  const log = w.log.filter(e => ended || e.kind === 'welt' || e.kind === 'mission' || (e.kind === 'allianz' && !e.who) || e.who?.some(x => friends.has(x)) || (e.at && seen.has(e.at))).slice(-80);
  const mp = me ? missionProgress(w, map, me.id) : null;
  return {
    world: { id: w.id, name: w.name, mode: w.mode, status: w.status, round: w.round, roundEndsAt: w.roundEndsAt, payoutAt: w.mode === 'live' ? w.payoutAt ?? null : null, dice: w.dice, allianceLocked: w.allianceLocked, cpuLevel: w.cpuLevel ?? 'schwer', lockRound: MODE[w.mode].allianceLockRound, startCities: w.startCities, winner: w.winner, totalTerritories: Object.keys(map).length },
    me: me && mp ? { id: me.id, realm: me.realm, color: me.color, stock: me.stock, stage: me.stage, capital: me.capital, mission: me.mission, missionText: mp.text, missionValue: mp.value, missionGoal: mp.goal, alliance: me.alliance, retreat: me.retreat, ready: me.ready, out: me.out, generals: generals(citiesOf(w, me.id).length), generalsFree: generalsFree(w, me.id), razed: me.razed, income: incomeOf(w, map, me.id) } : null,
    players: Object.values(w.players).map(p => ({ id: p.id, realm: p.realm, color: p.color, alliance: p.alliance, territories: ownedBy(w, p.id).length, cities: citiesOf(w, p.id).length, stage: p.stage, out: p.out, outReason: p.outReason, ready: p.ready, auto: p.auto, cpu: !!p.cpu, mission: ended || p.id === pid ? p.mission : null, wonders: wondersOf(w, p.id).length })),
    alliances: Object.values(w.alliances),
    territories, armies, log,
    carts: (w.carts ?? []).filter(c => c.from === pid || c.to === pid),
    voyages: (w.voyages ?? []).filter(v => v.owner === pid),
    market: { offers: pid ? (w.offers ?? []).filter(o => canSee(w, pid, o)) : [], prices: marketPrices(w), trades: (w.trades ?? []).slice(-10), pcLeft: me ? PC_LIMIT - (me.pcRound === w.round ? me.pcUsed ?? 0 : 0) : 0 }
  };
}

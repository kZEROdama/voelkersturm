import type { CpuLevel, Building, CityKind, MissionType, Mode, Perk, Res, Ship, Stock, Troops, Unit } from './rules';

export interface MapTerritory {
  id: string; name: string; en: string; continent: string; center: [number, number];
  terrain: 'ebene' | 'wald' | 'gebirge'; coastal: boolean; size: number;
  weights: Record<string, number>; res: Res; res2: Res; perk: Perk | null; land: string[]; sea: string[]; port: [number, number] | null;
}

export interface Job { kind: 'stage' | 'building' | 'ship'; building?: Building; ship?: Ship; level: number; left: number }
export interface Fleet { trans: number; war: number; fishing: boolean }
export interface Territory {
  owner: string | null;        // player id, null = neutral
  city: CityKind;              // every territory has a settlement
  ruin: boolean;               // razed city
  troops: Troops;              // garrison
  buildings: Partial<Record<Building, number>>;
  jobs: Job[];                 // construction in progress
  training: Partial<Troops>;   // recruits arriving next round
  taken: boolean;              // conquered from another player (can be razed)
  fleet?: Fleet;               // ships docked in the harbour
}

export interface Army {
  id: string; owner: string; troops: Troops;
  path: string[];              // remaining territories to enter, last one is the target
  from: string; at: string;    // origin and current position
  attack: boolean;             // target is not own territory
  battleRounds: number;        // combat rounds fought at the current position
  size0: number;               // soldiers when the battle started (for the retreat limit)
  nextAt?: number;             // live worlds: time of the next step or combat round
  created: number;             // round the order was given (can be cancelled in that round)
  sea?: { port: string; trans: number; war: number; left: number; total: number }; // on board transport ships
}

export interface Player {
  id: string; userId: number; realm: string; color: string;
  stock: Stock; stage: number; capital: string | null;
  mission: MissionType; alliance: string | null;
  retreat: number;             // % own losses after which an attacking army turns back
  ready: boolean; lastSeen: number; out: boolean; outReason?: string;
  razed: number;               // cities destroyed (mission Städtezerstörer)
  auto: boolean;               // computer took over (fast worlds)
  cartRound?: number; cartSent?: number; // trade carts sent this round
  cpu?: boolean;               // computer opponent from the start
  pcRound?: number; pcUsed?: number; // gold value traded with the computer this round
}

export interface Alliance { id: string; name: string; members: string[]; invites: string[] }

export interface LogEntry { round: number; kind: 'kampf' | 'eroberung' | 'bau' | 'allianz' | 'welt' | 'mission'; text: string; who?: string[]; at?: string }

export type Order =
  | { type: 'recruit'; at: string; unit: Unit; n: number }
  | { type: 'build'; at: string; building: Building }
  | { type: 'stage' }
  | { type: 'move'; from: string; to: string; troops: Troops }
  | { type: 'raze'; at: string }
  | { type: 'ship'; at: string; ship: Ship }
  | { type: 'fishing'; at: string; on: boolean }
  | { type: 'sail'; from: string; to: string; troops: Troops; escort: number; trans?: number }
  | { type: 'cart'; to: string; res: Res; n: number };
export interface Voyage { owner: string; port: string; trans: number; war: number; left: number }
export interface Cart { id: string; from: string; to: string; res: Res; n: number; left: number }

export interface World {
  id: number; name: string; mode: Mode; seed: number;
  status: 'lobby' | 'running' | 'ended';
  round: number; roundEndsAt: number; startCities: number;
  dice: [number, number] | null;
  /** Livewelt: next resource payout and how many there were. */
  payoutAt?: number; payouts?: number;
  numbers: Record<string, number>;
  territories: Record<string, Territory>;
  armies: Army[];
  players: Record<string, Player>;
  alliances: Record<string, Alliance>;
  allianceLocked: boolean;
  /** Harbours placed at random when the world was made (every island gets at least one). */
  harboursSeeded?: boolean;
  /** Island realms of older worlds got their harbour. */
  islandsFixed?: boolean;
  /** Island realms with a harbour but no transporters got two. */
  islandShips?: boolean;
  /** Strength of the computer opponents (missing: 'schwer', like before the setting existed). */
  cpuLevel?: CpuLevel;
  log: LogEntry[];
  winner: { players: string[]; mission: MissionType; round: number; wonders?: boolean } | null;
  nextId: number;
  voyages?: Voyage[];          // empty ships on the way home
  carts?: Cart[];              // trade carts on the road
  offers?: Offer[];            // marketplace, goods of the seller in escrow
  trades?: Trade[];            // completed market trades (last 60)
}

/** vis: 'all', 'ally:<alliance id>' or a player id */
export interface Offer { id: string; owner: string; give: Res; gn: number; want: Res; wn: number; vis: string; left: number; round: number }
export interface Trade { round: number; give: Res; gn: number; want: Res; wn: number }

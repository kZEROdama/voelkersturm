import type { Building, CityKind, MissionType, Mode, Stock, Troops, Unit } from './rules';

export interface MapTerritory {
  id: string; name: string; en: string; continent: string; center: [number, number];
  terrain: 'ebene' | 'wald' | 'gebirge'; coastal: boolean; size: number;
  weights: Record<string, number>; land: string[]; sea: string[];
}

export interface Job { kind: 'stage' | 'building'; building?: Building; level: number; left: number }
export interface Territory {
  owner: string | null;        // player id, null = neutral
  city: CityKind;              // every territory has a settlement
  ruin: boolean;               // razed city
  troops: Troops;              // garrison
  buildings: Partial<Record<Building, number>>;
  jobs: Job[];                 // construction in progress
  training: Partial<Troops>;   // recruits arriving next round
  taken: boolean;              // conquered from another player (can be razed)
}

export interface Army {
  id: string; owner: string; troops: Troops;
  path: string[];              // remaining territories to enter, last one is the target
  from: string; at: string;    // origin and current position
  attack: boolean;             // target is not own territory
  battleRounds: number;        // combat rounds fought at the current position
  size0: number;               // soldiers when the battle started (for the retreat limit)
  created: number;             // round the order was given (can be cancelled in that round)
}

export interface Player {
  id: string; userId: number; realm: string; color: string;
  stock: Stock; stage: number; capital: string | null;
  mission: MissionType; alliance: string | null;
  retreat: number;             // % own losses after which an attacking army turns back
  ready: boolean; lastSeen: number; out: boolean; outReason?: string;
  razed: number;               // cities destroyed (mission Städtezerstörer)
  auto: boolean;               // computer took over (fast worlds)
  cpu?: boolean;               // computer opponent from the start
}

export interface Alliance { id: string; name: string; members: string[]; invites: string[] }

export interface LogEntry { round: number; kind: 'kampf' | 'eroberung' | 'bau' | 'allianz' | 'welt' | 'mission'; text: string; who?: string[]; at?: string }

export type Order =
  | { type: 'recruit'; at: string; unit: Unit; n: number }
  | { type: 'build'; at: string; building: Building }
  | { type: 'stage' }
  | { type: 'move'; from: string; to: string; troops: Troops }
  | { type: 'raze'; at: string };

export interface World {
  id: number; name: string; mode: Mode; seed: number;
  status: 'lobby' | 'running' | 'ended';
  round: number; roundEndsAt: number; startCities: number;
  dice: [number, number] | null;
  numbers: Record<string, number>;
  territories: Record<string, Territory>;
  armies: Army[];
  players: Record<string, Player>;
  alliances: Record<string, Alliance>;
  allianceLocked: boolean;
  log: LogEntry[];
  winner: { players: string[]; mission: MissionType; round: number } | null;
  nextId: number;
}

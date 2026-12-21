// Game rules and balance numbers. All values are first defaults and meant to be tuned by play testing.

export const RES = ['holz', 'stein', 'eisen', 'getreide', 'nahrung', 'pferde', 'gold'] as const;
export type Res = (typeof RES)[number];
export type Stock = Record<Res, number>;
export const RES_LABEL: Record<Res, string> = { holz: 'Holz', stein: 'Stein', eisen: 'Eisen', getreide: 'Getreide', nahrung: 'Nahrung', pferde: 'Pferde', gold: 'Gold' };
export const RES_ICON: Record<Res, string> = { holz: '🌲', stein: '🪨', eisen: '⛏', getreide: '🌾', nahrung: '🐟', pferde: '🐎', gold: '💰' };

export const UNITS = ['nah', 'fern', 'reit', 'bel'] as const;
export type Unit = (typeof UNITS)[number];
export type Troops = Record<Unit, number>;
export const UNIT_LABEL: Record<Unit, string> = { nah: 'Nahkampf', fern: 'Fernkampf', reit: 'Reiterei', bel: 'Belagerung' };
export const UNIT_ICON: Record<Unit, string> = { nah: '⚔️', fern: '🏹', reit: '🐎', bel: '🪨' };

/** Confirmed combat rules: one power value per soldier. */
export const KRAFT: Record<Unit, number> = { nah: 10, fern: 10, reit: 15, bel: 2 };
/** "Stark gegen" ×1,5 when the enemy consists of more than half of that type. */
export const STRONG_VS: Record<Unit, Unit | null> = { nah: 'reit', fern: 'nah', reit: 'fern', bel: null };
export const COUNTER_BONUS = 1.5;
/** Every Rathaus stage brings a better troop generation with +15 % power. */
export const STAGE_POWER = 0.15;
/** Territories per round. The slowest unit in an army sets the pace. */
export const SPEED: Record<Unit, number> = { nah: 2, fern: 2, reit: 3, bel: 1 };
/** Live worlds march in real time: one territory takes 60 s divided by the speed, a combat round 15 s. */
export const LIVE_STEP_MS = 60_000;
export const LIVE_BATTLE_MS = 15_000;
export const LOSS_FACTOR = 0.3;
export const MAX_BATTLE_ROUNDS = 3;
export const SIEGE_BREAK = 5; // from 5 siege engines walls and fortress do not count

export const TERRAIN_BONUS = { ebene: 0, wald: 0.2, gebirge: 0.4 } as const;
export type Terrain = keyof typeof TERRAIN_BONUS;
export const TERRAIN_LABEL: Record<Terrain, string> = { ebene: 'Ebene', wald: 'Wald', gebirge: 'Gebirge' };
export const WALL_BONUS = 0.2;
export const FORTRESS_BONUS = 0.4;

export const UNIT_COST: Record<Unit, Partial<Stock>> = {
  nah: { nahrung: 10, eisen: 5 },
  fern: { nahrung: 8, holz: 8 },
  reit: { nahrung: 15, pferde: 1, eisen: 8 },
  bel: { holz: 60, stein: 10, eisen: 20 }
};
/** Unit names per Rathaus stage (I..XII), from the design document. */
export const UNIT_NAMES: Record<Unit, string[]> = {
  nah: ['Keulenkrieger', 'Speerträger', 'Schwertkämpfer', 'Legion', 'Langschwert', 'Hellebardiere', 'Pikenregiment', 'Musketiere', 'Linieninfanterie', 'Schützen', 'Infanterie', 'Spezialkräfte'],
  fern: ['Steinschleuder', 'Bogenschützen', 'Kompositbogen', 'Schwere Bogenschützen', 'Wurfspeerträger', 'Langbogen', 'Armbrustregiment', 'Arkebusiere', 'Grenadiere', 'Maschinengewehr', 'Granatwerfer', 'Raketenwerfer'],
  reit: ['Reiter', 'Reiter', 'Streitwagen', 'Streitwagen', 'Leichte Kavallerie', 'Ritter', 'Kürassiere', 'Dragoner', 'Husaren', 'Panzerwagen', 'Panzer', 'Kampfhubschrauber'],
  bel: ['Rammbock', 'Rammbock', 'Rammbock', 'Katapult', 'Katapult', 'Tribok', 'Kanone', 'Kanone', 'Feldartillerie', 'Schwere Artillerie', 'Artillerie', 'Raketenartillerie']
};
export const STAGE_NAMES = ['Steinzeit', 'Bronzezeit', 'Eisenzeit', 'Antike', 'Frühmittelalter', 'Hochmittelalter', 'Renaissance', 'Zeitalter der Entdeckungen', 'Aufklärung', 'Industrialisierung', 'Moderne', 'Informationszeitalter'];
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
/** Cost to build Rathaus stage n (2..12) and rounds it takes. */
export function stageCost(n: number): { cost: Partial<Stock>; rounds: number } {
  return { cost: { holz: n * 800, stein: n * 600, eisen: n * 240, gold: n * 700 }, rounds: n - 1 };
}

export type CityKind = 'dorf' | 'stadt' | 'hauptstadt';
export const CITY_LABEL: Record<CityKind, string> = { dorf: 'Dorf', stadt: 'Stadt', hauptstadt: 'Hauptstadt' };
export const CITY_CAP: Record<CityKind, number> = { dorf: 50, stadt: 200, hauptstadt: 500 };
export const FORTRESS_CAP = 200;
export const CITY_PROD: Record<CityKind, number> = { dorf: 1, stadt: 1.5, hauptstadt: 2 };
export const TRAIN_PER_ROUND: Record<CityKind, number> = { dorf: 20, stadt: 60, hauptstadt: 120 };
export const BARRACKS_TRAIN_BONUS = 0.5; // +50 % per Kaserne level above 1

// ---------- world wonders (side quest for everybody, besides the secret mission) ----------
/** Every wonder stands on one territory. Whoever owns 3 finished wonders at the end of a round wins. */
export const WONDERS: Record<string, { name: string; icon: string }> = {
  egypt: { name: 'Pyramiden von Gizeh', icon: '🔺' },
  greece: { name: 'Akropolis', icon: '🏛️' },
  italy: { name: 'Kolosseum', icon: '🏟️' },
  france: { name: 'Eiffelturm', icon: '🗼' },
  'united-kingdom': { name: 'Stonehenge', icon: '🪨' },
  china: { name: 'Chinesische Mauer', icon: '🧱' },
  india: { name: 'Taj Mahal', icon: '🕌' },
  cambodia: { name: 'Angkor Wat', icon: '🛕' },
  japan: { name: 'Burg Himeji', icon: '🏯' },
  peru: { name: 'Machu Picchu', icon: '⛰️' },
  'united-states-of-america': { name: 'Freiheitsstatue', icon: '🗽' },
  australia: { name: 'Opernhaus Sydney', icon: '🎭' }
};
export const WONDER_GOAL = 3;
export const WONDER_STAGE = 5;
export const WONDER_ROUNDS = 6;
export const WONDER_COST: Partial<Stock> = { holz: 10000, stein: 14000, eisen: 6000, gold: 14000 };

export type Building = 'werk' | 'kaserne' | 'mauer' | 'festung' | 'hafen' | 'fischerei' | 'stadtrechte' | 'wunder';
export const BUILDINGS: Record<Building, { label: string; text: string; max: number; minStage: number; stageFor?: (lvl: number) => number; cost: (lvl: number) => Partial<Stock>; rounds: (lvl: number) => number; needs?: CityKind[] }> = {
  werk: { label: 'Rohstoffgebäude', text: 'Ein Rohstoffgebäude pro Gebiet. Jede Stufe +25 % auf die Spezialität. Wird das Gebiet erobert, sinkt es um eine Stufe.', max: 5, minStage: 1, stageFor: l => WERK_STAGE[l - 1], cost: l => WERK_COST[l - 1], rounds: l => l },
  stadtrechte: { label: 'Stadtrechte', text: 'Macht aus dem Dorf eine Stadt: 200 Plätze, mehr Ernte, schnellere Ausbildung.', max: 1, minStage: 1, cost: () => ({ holz: 1500, stein: 1200, gold: 500 }), rounds: () => 3, needs: ['dorf'] },
  kaserne: { label: 'Kaserne', text: 'Jede Stufe bildet 50 % mehr Soldaten pro Runde aus.', max: 3, minStage: 1, cost: l => ({ holz: 400 * l, stein: 300 * l, eisen: 200 * l }), rounds: l => l, needs: ['stadt', 'hauptstadt'] },
  mauer: { label: 'Stadtmauer', text: '+20 % Verteidigung. Ab 5 Belagerungsgeräten wirkungslos. Wird bei einer Eroberung zerstört.', max: 1, minStage: 2, cost: () => ({ stein: 2000, holz: 500 }), rounds: () => 3 },
  festung: { label: 'Festung', text: '+40 % Verteidigung und 200 Plätze mehr. Wird bei einer Eroberung zerstört.', max: 1, minStage: 6, cost: () => ({ stein: 4000, eisen: 1500, gold: 1000 }), rounds: () => 5, needs: ['stadt', 'hauptstadt'] },
  hafen: { label: 'Hafen', text: 'Liegeplätze für Schiffe: 5 pro Stufe, höchstens Stufe 5. Nur an der Küste.', max: 5, minStage: 2, cost: l => (l === 1 ? { holz: 1200, stein: 800 } : { holz: (l - 1) * 600 + 600, stein: (l - 1) * 400 + 400 }), rounds: l => (l === 1 ? 2 : l) },
  wunder: { label: 'Weltwunder', text: 'Sehr teuer. Bleibt bei einer Eroberung stehen und gehört dann dem Eroberer. Wer 3 Weltwunder besitzt, gewinnt das Spiel.', max: 1, minStage: WONDER_STAGE, cost: () => WONDER_COST, rounds: () => WONDER_ROUNDS },
  fischerei: { label: 'Fischerei', text: 'Jede Stufe bringt ein Fischerboot. Boote draußen fangen je 40 Nahrung pro Runde und belegen keine Liegeplätze.', max: 5, minStage: 2, cost: l => FISH_COST[l - 1], rounds: l => l }
};

// ---------- resources per territory (from the mockup) ----------
/** Every territory has a speciality (40 % of its harvest) and a second resource (20 %). Its building raises the speciality. */
export const RES_COLOR: Record<Res, string> = { holz: '#3f8a4a', stein: '#8d96a0', eisen: '#4f6f94', getreide: '#e2c25a', nahrung: '#c96f4a', pferde: '#a88560', gold: '#d4a84b' };
export const RES_BUILDING: Record<Res, string> = { getreide: 'Gutshof', holz: 'Sägewerk', stein: 'Steinbruch', eisen: 'Mine', gold: 'Goldmine', pferde: 'Gestüt', nahrung: 'Fischmarkt' };
export const WERK_BONUS = 0.25;           // per level, on the speciality
export const WERK_COST: Partial<Stock>[] = [{ holz: 300, stein: 200 }, { holz: 550, stein: 350, eisen: 100 }, { holz: 1000, stein: 650, eisen: 200, gold: 200 }, { holz: 1800, stein: 1200, eisen: 400, gold: 500 }, { holz: 3200, stein: 2100, eisen: 700, gold: 1000 }];
export const WERK_STAGE = [1, 3, 5, 7, 9];  // Rathaus needed per level
/** Regional perks: they count for the whole realm as long as it holds the territory (Bessere Minen only there). */
export type Perk = 'reiterei' | 'minen' | 'schiffe' | 'marsch' | 'festung';
export const PERK_TEXT: Record<Perk, string> = { reiterei: 'Reiterei 10 % günstiger', minen: 'Bessere Minen: +10 % auf Eisen und Gold hier', schiffe: 'Schiffe 10 % günstiger', marsch: 'Truppen auf dem Marsch brauchen 10 % weniger Nahrung', festung: 'Festungen 10 % günstiger' };
export const PERK_DISCOUNT = 0.9;
export const MINE_PERK = 0.1;

const FISH_COST: Partial<Stock>[] = [{ holz: 200 }, { holz: 400, stein: 100 }, { holz: 700, stein: 250 }, { holz: 1100, stein: 450, eisen: 100 }, { holz: 1600, stein: 700, eisen: 250 }];

// ---------- harbours and ships (from the mockup) ----------
export type Ship = 'trans' | 'war';
export const SHIPS: Record<Ship, { label: string; text: string; cost: Partial<Stock>; minStage: number; rounds: number }> = {
  trans: { label: 'Transportschiff', text: 'Bringt 100 Soldaten übers Meer.', cost: { holz: 400, eisen: 100 }, minStage: 3, rounds: 1 },
  war: { label: 'Kriegsschiff', text: 'Schützt den eigenen Hafen vor Landungen und begleitet Transporter.', cost: { holz: 600, eisen: 300 }, minStage: 4, rounds: 1 }
};
export const BERTHS_PER_LEVEL = 5;
export const SOLDIERS_PER_TRANSPORT = 100;
export const FISH_FOOD = 40;
/** Sea route = great-circle distance × 1,3. Kilometres per round by Rathaus stage. */
export const SEA_FACTOR = 1.3;
export const MAX_SEA_ROUNDS = 8;
export function shipKm(stage: number) { return stage <= 4 ? 1200 : stage <= 6 ? 1400 : stage <= 8 ? 2000 : stage <= 10 ? 4000 : 6000; }
export function shipClass(stage: number) { return stage <= 4 ? 'Galeere' : stage <= 6 ? 'Kogge' : stage <= 8 ? 'Galeone' : stage <= 10 ? 'Dampfschiff' : 'Zerstörer'; }

// ---------- trade carts inside an alliance ----------
export const CART_SIZE = 500;
export const CART_MAX_ROUND = 2000;
export const CART_BONUS = 0.15;
export const CART_ROUNDS = 2;

/** Harvest per territory and round: 400 units split by the territory's weights; full harvest on a drawn number, otherwise 30 %. */
export const HARVEST_BASE = 400;
export const HARVEST_MISS = 0.3;
export const START_STOCK: Stock = { holz: 1500, stein: 1200, eisen: 800, getreide: 1000, nahrung: 1500, pferde: 60, gold: 1500 };
export const STORAGE_CAP = 30000;

/** Neutral garrisons: soldiers per territory size class. */
export const NEUTRAL_PER_SIZE = 25;

export const MAX_PLAYERS = 10;
export const MAX_ALLIANCE = 4;
export const GENERALS_START = 4;
export const GENERALS_MAX = 10;
export const generals = (cities: number) => Math.min(GENERALS_MAX, GENERALS_START + Math.floor(cities / 3));

export type Mode = 'normal' | 'fast' | 'live';
export const MODE: Record<Mode, { label: string; roundMs: number; allianceLockRound: number; inactiveMs: number }> = {
  normal: { label: 'Normalwelt', roundMs: 12 * 3600_000, allianceLockRound: 14, inactiveMs: 4 * 24 * 3600_000 },
  fast: { label: 'Schnellwelt', roundMs: 5 * 60_000, allianceLockRound: 6, inactiveMs: 3 * 5 * 60_000 },
  // live: rounds of 5 minutes for building and training, resources every minute, armies march in real time
  live: { label: 'Livewelt', roundMs: 5 * 60_000, allianceLockRound: 6, inactiveMs: 3 * 5 * 60_000 }
};
/** Livewelt: resources are paid out every minute, independent of the 5-minute round. */
export const LIVE_PAYOUT_MS = 60_000;
/** Normal worlds end their rounds at 08:00 and 20:00 Swiss time. */
export const NORMAL_ROUND_HOURS = [8, 20];
export const TIMEZONE = 'Europe/Zurich';

export type MissionType = 'land' | 'staedte' | 'allianz' | 'kontinente';
export const MISSIONS: Record<MissionType, { icon: string; title: string; goal: string; text: string }> = {
  staedte: { icon: '🔥', title: 'Städtezerstörer', goal: 'Zerstöre 12 Städte deiner Gegner.', text: 'Erobern und schleifen: Die Stadt wird zur Ruine, das Gebiet bleibt dir. In kleineren Welten 2 Städte pro Gegner.' },
  allianz: { icon: '🛡️', title: 'Allianzbrecher', goal: 'Vernichte eine gegnerische Allianz.', text: 'Egal welche: Erfüllt, sobald kein Mitglied einer gegnerischen Allianz mehr eine Stadt hat. Der Sieg zählt für deine ganze Allianz.' },
  kontinente: { icon: '🌍', title: 'Kontinente', goal: 'Erobere allein 3 Kontinente oder als Allianz 5.', text: 'Ein Kontinent zählt, wenn dir (oder deiner Allianz) jedes seiner Gebiete gehört. Inseln zählen zu ihrem Kontinent.' },
  land: { icon: '🗺️', title: 'Landziel', goal: 'Halte 75 % der Welt.', text: 'Drei Viertel aller Gebiete, egal wo.' }
};
export const LAND_GOAL = 0.75;
export const CITY_GOAL = 12;
export const CONTINENTS: Record<string, string> = { europa: 'Europa', asien: 'Asien', afrika: 'Afrika', nordamerika: 'Nordamerika', suedamerika: 'Südamerika', ozeanien: 'Ozeanien' };

export const PLAYER_COLORS = ['#4fd1c1', '#e07a3f', '#a5596f', '#5b7fb0', '#6f9a5c', '#b8875a', '#8a73b5', '#b06aa8', '#8fa7e8', '#2b8f98'];
export const RETREAT_OPTIONS = [0, 30, 50, 70];

// ---------- marketplace (player trade, free, goods held in escrow) ----------
/** Reference prices in gold, used until real trades set the price. */
export const MARKET_PX: Record<Res, number> = { holz: 1.1, stein: 1.05, eisen: 1.5, getreide: 0.9, nahrung: 1, pferde: 4.3, gold: 1 };
export const MARKET_SLOTS = 5;                 // open offers per player
export const MARKET_DURATIONS = [1, 4, 8];     // rounds
export const MARKET_BAND: [number, number] = [0.25, 4]; // allowed price vs. course
export const MARKET_AVG_ROUNDS = 4;
/** Trading with the computer: always possible, but worse than with players. */
export const PC_SELL = 0.7;          // the computer pays 70 % of the course
export const PC_BUY = 1.4;           // and asks 140 % of the course
export const PC_LIMIT = 3000;        // gold value per round and realm
/** Deal value 1..10 for the buyer: 10 = fair to the course, less the further off. ratio = what the buyer pays / what he gets (in gold). */
export const dealScore = (ratio: number) => Math.max(1, Math.min(10, 10 - Math.round(Math.abs(ratio - 1) * 20)));

/** How strong the computer opponents play. Old worlds without a setting play 'schwer'. */
export type CpuLevel = 'leicht' | 'mittel' | 'schwer';
export const CPU_LEVEL: Record<CpuLevel, { label: string; text: string; attackRatio: number; maxAttacks: number; recruitShare: number; sea: boolean; garrisonBorder: number; werkMax: number; stageReserve: number }> = {
  leicht: { label: 'Leicht', text: 'Greift nur klar überlegen an, höchstens einmal pro Runde, keine Landungen übers Meer. Baut und rüstet langsam.', attackRatio: 2.6, maxAttacks: 1, recruitShare: 0.4, sea: false, garrisonBorder: 0.5, werkMax: 2, stageReserve: 2 },
  mittel: { label: 'Mittel', text: 'Greift mit deutlicher Übermacht an, höchstens zweimal pro Runde. Rüstet solide auf.', attackRatio: 1.9, maxAttacks: 2, recruitShare: 0.7, sea: true, garrisonBorder: 0.4, werkMax: 4, stageReserve: 1.3 },
  schwer: { label: 'Schwer', text: 'Nutzt jede Chance, greift an mehreren Fronten an und landet übers Meer.', attackRatio: 1.5, maxAttacks: 99, recruitShare: 1, sea: true, garrisonBorder: 0.35, werkMax: 5, stageReserve: 1 },
};

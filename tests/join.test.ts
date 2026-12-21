import { describe, expect, it } from 'vitest';
import { MAP } from '../shared/map';
import { addPlayer, createWorld, joinRunning, lockAlliances, neighbours, resolveRound, startWorld } from '../shared/engine';

const T0 = Date.UTC(2026, 11, 21, 9, 0);
describe('joining a running world', () => {
  it('places the newcomer at random on free land, away from everyone', () => {
    const w = createWorld(1, 'Spät', 'fast', 99, 3, MAP);
    addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land');
    startWorld(w, MAP, T0);
    w.players.p1.stage = 3; w.players.p2.stage = 2;
    resolveRound(w, MAP, T0);
    const before = new Set(Object.keys(w.territories).filter(id => w.territories[id].owner));
    const p = joinRunning(w, MAP, 3, 'Süd', 'staedte');
    if (typeof p === 'string') throw new Error(p);
    const mine = Object.keys(w.territories).filter(id => w.territories[id].owner === p.id);
    expect(mine).toHaveLength(3);
    expect(w.territories[p.capital!].city).toBe('hauptstadt');
    for (const id of mine) {
      expect(before.has(id)).toBe(false);
      for (const n of neighbours(MAP, id, true)) expect(before.has(n)).toBe(false);
    }
    expect(p.stage).toBe(2);
    expect(w.log.some(e => e.text.includes('stösst in Runde'))).toBe(true);
    expect(joinRunning(w, MAP, 3, 'Nochmal', 'land')).toBe('Du spielst schon in dieser Welt.');
  });

  it('puts latecomers into an alliance once alliances are fixed, and refuses when the land is full', () => {
    const w = createWorld(2, 'Voll', 'fast', 5, 1, MAP);
    addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land');
    startWorld(w, MAP, T0);
    lockAlliances(w, () => {});
    const p = joinRunning(w, MAP, 3, 'Süd', 'land');
    if (typeof p === 'string') throw new Error(p);
    expect(p.alliance).not.toBeNull();
    for (const t of Object.values(w.territories)) if (!t.owner) t.owner = 'p1';
    expect(joinRunning(w, MAP, 4, 'West', 'land')).toMatch(/kein freies Land/);
    expect(Object.keys(w.players)).toHaveLength(3);
  });
});

describe('resources per territory (mockup)', () => {
  it('every territory has a speciality with 40 % and a second resource with 20 %', () => {
    for (const m of Object.values(MAP)) {
      expect(m.weights[m.res]).toBe(40);
      expect(m.weights[m.res2]).toBe(20);
      expect(Object.values(m.weights).reduce((a, b) => a + b, 0)).toBe(100);
    }
    expect(MAP.france.res).toBe('getreide');
    expect(MAP.switzerland.perk).toBe('festung');
  });

  it('the resource building raises the speciality, loses a level on conquest, perks make things cheaper', async () => {
    const { applyOrder, harvest, hasPerk } = await import('../shared/engine');
    const w = createWorld(3, 'Werk', 'fast', 11, 1, MAP);
    addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land');
    startWorld(w, MAP, T0);
    for (const t of Object.values(w.territories)) if (t.owner) { t.owner = null; t.city = 'dorf'; }
    const t = w.territories.france; t.owner = 'p1'; t.city = 'stadt';
    w.players.p1.capital = 'france'; w.players.p2.capital = null;
    w.players.p1.stock = { holz: 9000, stein: 9000, eisen: 9000, getreide: 9000, nahrung: 9000, pferde: 9000, gold: 9000 };
    w.dice = [w.numbers.france, 2];
    const before = harvest(w, MAP, 'france');
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'france', building: 'werk' }).ok).toBe(true);
    expect(w.players.p1.stock).toMatchObject({ holz: 8700, stein: 8800 });
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'france', building: 'werk' }).ok).toBe(false); // already building
    t.jobs = []; t.buildings.werk = 2;
    w.dice = [w.numbers.france, 2];
    const after = harvest(w, MAP, 'france');
    expect(after.getreide).toBe(Math.round(before.getreide * 1.5));
    expect(after.pferde).toBe(before.pferde);
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'france', building: 'werk' }).ok).toBe(false); // level 3 needs Rathaus V
    // Switzerland: fortresses 10 % cheaper for the whole realm
    expect(hasPerk(w, MAP, 'p1', 'festung')).toBe(false);
    w.territories.switzerland.owner = 'p1';
    expect(hasPerk(w, MAP, 'p1', 'festung')).toBe(true);
    w.players.p1.stage = 6; const s0 = w.players.p1.stock.stein;
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'france', building: 'festung' }).ok).toBe(true);
    expect(s0 - w.players.p1.stock.stein).toBe(3600);
  });
});

describe('live worlds', () => {
  it('fights an attack at once and pays resources every minute', async () => {
    const { applyOrder, incomeOf, liveMarch, noTroops, tick } = await import('../shared/engine');
    const w = createWorld(4, 'Live', 'live', 21, 1, MAP);
    addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land');
    startWorld(w, MAP, T0);
    expect(w.roundEndsAt - T0).toBe(5 * 60_000);
    expect(w.payoutAt! - T0).toBe(60_000);
    for (const t of Object.values(w.territories)) if (t.owner) { t.owner = null; t.city = 'dorf'; t.troops = noTroops(); }
    const own = (id: string, pid: string, nah: number) => { const t = w.territories[id]; t.owner = pid; t.city = 'stadt'; t.troops = { ...noTroops(), nah }; };
    own('france', 'p1', 500); own('spain', 'p2', 20); own('germany', 'p1', 10);
    w.players.p1.capital = 'france'; w.players.p2.capital = 'spain';
    w.territories.spain.buildings = { mauer: 1, festung: 1 };
    const r = applyOrder(w, MAP, 'p1', { type: 'move', from: 'france', to: 'spain', troops: { ...noTroops(), nah: 400 } });
    expect(r.ok).toBe(true);
    expect(r.ok && r.text).toMatch(/Ankunft in 30 s/);
    const army = w.armies[0];
    army.nextAt = T0 + 30_000;                                 // starts at once, but the way takes time
    liveMarch(w, MAP, T0 + 10_000);
    expect(w.territories.spain.owner).toBe('p2');               // still on the way: Spain can still react
    liveMarch(w, MAP, T0 + 30_000);
    expect(w.territories.spain.owner).toBe('p1');               // arrived and won
    expect(w.territories.spain.buildings).toEqual({});          // walls and fortress are torn down
    expect(w.armies).toHaveLength(0);
    const m = applyOrder(w, MAP, 'p1', { type: 'move', from: 'france', to: 'germany', troops: { ...noTroops(), nah: 50 } });
    expect(m.ok).toBe(true);
    w.armies[0].nextAt = T0 + 40_000;
    liveMarch(w, MAP, T0 + 40_000);
    expect(w.territories.germany.troops.nah).toBe(60);
    const inc = incomeOf(w, MAP, 'p1');
    expect(inc.getreide).toBeGreaterThan(0);
    const before = w.players.p1.stock.getreide;
    w.players.p1.ready = true; w.players.p2.ready = true;
    expect(tick(w, MAP, T0 + 1000)).toBe(0);                   // "ready" does not end a live round early
    expect(tick(w, MAP, T0 + 61_000)).toBe(1);                  // one payout after a minute, still round 1
    expect(w.round).toBe(1);
    expect(w.players.p1.stock.getreide).toBeGreaterThan(before);
    const mid = w.players.p1.stock.getreide;
    tick(w, MAP, T0 + 5 * 60_000 + 1000);                       // round ends after 5 minutes, 4 more payouts
    expect(w.round).toBe(2);
    expect(w.payouts).toBe(5);
    expect(w.players.p1.stock.getreide).toBeGreaterThan(mid);
  });
});

describe('islands at the start', () => {
  it('starts realms on a continent and helps island realms of older worlds with a harbour', async () => {
    const { landmassSize, ISLAND_MAX, fixIslandRealms, addComputer } = await import('../shared/engine');
    const mass = landmassSize(MAP);
    for (let s = 1; s <= 30; s++) {
      const w = createWorld(1, 'Inseln', 'fast', s * 104729, 3, MAP);
      addPlayer(w, 1, 'Mensch', 'land'); for (let i = 0; i < 5; i++) addComputer(w, 'C' + i, 'land');
      startWorld(w, MAP, T0);
      for (const [id, t] of Object.entries(w.territories)) if (t.owner) expect(mass[id]).toBeGreaterThan(ISLAND_MAX);
    }
    const w = createWorld(2, 'Alt', 'fast', 5, 1, MAP);
    addPlayer(w, 1, 'Mensch', 'land'); startWorld(w, MAP, T0);
    for (const t of Object.values(w.territories)) if (t.owner) { t.owner = null; t.city = 'dorf'; }
    w.territories.cyprus.owner = 'p1'; w.territories.cyprus.city = 'hauptstadt'; w.territories.cyprus.buildings = {};
    w.territories['n-cyprus'].buildings = {};
    w.islandShips = false;
    expect(fixIslandRealms(w, MAP)).toBe(true);
    expect(w.territories.cyprus.buildings.hafen).toBe(1);
    expect(w.territories.cyprus.fleet?.trans).toBe(2);
    // a harbour without transporters gets two as well
    w.territories.cyprus.fleet = { trans: 0, war: 0, fishing: true }; w.islandShips = false;
    fixIslandRealms(w, MAP);
    expect(w.territories.cyprus.fleet?.trans).toBe(2);
  });
});

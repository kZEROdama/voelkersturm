import { describe, expect, it } from 'vitest';
import { MAP } from '../shared/map';
import { addPlayer, applyOrder, combatRound, createWorld, findPath, forecast, missionProgress, nextRoundEnd, noTroops, ownedBy, resolveRound, startWorld, tick, total, allianceAction } from '../shared/engine';
import type { Player, World } from '../shared/types';

function world(n = 4, mode: 'normal' | 'fast' = 'fast') {
  const w = createWorld(1, 'Test', mode, 12345, 3, MAP);
  for (let i = 0; i < n; i++) addPlayer(w, i + 1, 'Reich ' + i, 'land');
  startWorld(w, MAP, Date.UTC(2026, 11, 21, 9, 0));
  return w;
}

describe('map', () => {
  it('has 175 connected territories', () => {
    expect(Object.keys(MAP).length).toBe(175);
    const seen = new Set(['france']); const q = ['france'];
    while (q.length) { const x = q.shift()!; for (const y of [...MAP[x].land, ...MAP[x].sea]) if (!seen.has(y)) { seen.add(y); q.push(y); } }
    expect(seen.size).toBe(175);
  });
  it('neighbours are symmetric', () => {
    for (const t of Object.values(MAP)) for (const n of [...t.land, ...t.sea]) expect([...MAP[n].land, ...MAP[n].sea]).toContain(t.id);
  });
});

describe('combat (confirmed rules)', () => {
  it('matches the worked example: 2 to 1 power', () => {
    // 300 Nahkampf, 150 Fernkampf (×1,5 against Nahkampf), 25 Reiter vs 200 Nahkampf in mountains (+40 %)
    const r = combatRound({ troops: { nah: 300, fern: 150, reit: 25, bel: 0 }, mult: 1 }, { troops: { ...noTroops(), nah: 200 }, mult: 1.4 });
    expect(Math.round(r.pa)).toBe(5625);
    expect(Math.round(r.pd)).toBe(2800);
    expect(total(r.defLoss)).toBe(121); // about 60 %
    expect(r.fa).toBeCloseTo(0.149, 2);
  });
  it('counter bonus needs more than half of the enemy', () => {
    const half = combatRound({ troops: { ...noTroops(), reit: 100 }, mult: 1 }, { troops: { ...noTroops(), fern: 50, nah: 50 }, mult: 1 });
    expect(half.pa).toBe(1500);
    const most = combatRound({ troops: { ...noTroops(), reit: 100 }, mult: 1 }, { troops: { ...noTroops(), fern: 60, nah: 40 }, mult: 1 });
    expect(most.pa).toBe(2250);
  });
  it('siege engines cancel walls', () => {
    const w = world();
    const [id] = ownedBy(w, 'p2');
    w.territories[id].buildings.mauer = 1;
    const base = { ...noTroops(), nah: 100 };
    const f1 = forecast(w, MAP, 'p1', base, id), f2 = forecast(w, MAP, 'p1', { ...base, bel: 5 }, id);
    expect(f2.pd).toBeLessThan(f1.pd);
  });
});

describe('world', () => {
  it('places every player with 3 cities and a capital', () => {
    const w = world(10);
    for (const p of Object.values(w.players) as Player[]) {
      expect(ownedBy(w, p.id).length).toBe(3);
      expect(w.territories[p.capital!].city).toBe('hauptstadt');
    }
  });
  it('produces resources each round', () => {
    const w = world();
    const before = w.players.p1.stock.holz;
    resolveRound(w, MAP, Date.now());
    expect(w.players.p1.stock.holz).toBeGreaterThan(before);
    expect(w.round).toBe(2);
  });
  it('trains troops for the next round', () => {
    const w = world();
    const cap = w.players.p1.capital!;
    const n0 = w.territories[cap].troops.nah;
    const r = applyOrder(w, MAP, 'p1', { type: 'recruit', at: cap, unit: 'nah', n: 50 });
    expect(r.ok).toBe(true);
    resolveRound(w, MAP, Date.now());
    expect(w.territories[cap].troops.nah).toBe(n0 + 50);
  });
  it('conquers a neutral neighbour', () => {
    const w = world(2);
    const cap = w.players.p1.capital!;
    const target = [...MAP[cap].land, ...MAP[cap].sea].find(n => w.territories[n].owner === null && MAP[cap].land.includes(n))!;
    expect(target).toBeTruthy();
    w.territories[cap].troops = { nah: 400, fern: 100, reit: 0, bel: 0 };
    const r = applyOrder(w, MAP, 'p1', { type: 'move', from: cap, to: target, troops: { nah: 400, fern: 100, reit: 0, bel: 0 } });
    expect(r.ok).toBe(true);
    for (let i = 0; i < 3 && w.territories[target].owner !== 'p1'; i++) resolveRound(w, MAP, Date.now());
    expect(w.territories[target].owner).toBe('p1');
  });
  it('cannot walk through foreign land', () => {
    const w = world(2);
    const cap = w.players.p1.capital!;
    const far = Object.keys(MAP).find(id => !MAP[cap].land.includes(id) && !MAP[cap].sea.includes(id) && id !== cap)!;
    expect(findPath(w, MAP, 'p1', cap, far)).toBeNull();
  });
  it('ends the round early when everybody is ready', () => {
    const w = world(2);
    w.players.p1.ready = true; w.players.p2.ready = true;
    expect(tick(w, MAP, w.roundEndsAt - 1000)).toBe(1);
  });
  it('locks alliances and fills them up', () => {
    const w = world(6);
    allianceAction(w, 'p1', { type: 'create', name: 'Nordbund' });
    for (let i = 0; i < 6; i++) resolveRound(w, MAP, Date.now());
    expect(w.allianceLocked).toBe(true);
    for (const p of Object.values(w.players)) expect(p.alliance).not.toBeNull();
    for (const a of Object.values(w.alliances)) expect(a.members.length).toBeLessThanOrEqual(4);
    expect(allianceAction(w, 'p1', { type: 'leave' }).ok).toBe(false);
  });
  it('land mission: 75 %', () => {
    const w = world(2);
    expect(missionProgress(w, MAP, 'p1').goal).toBe(132);
  });
});

describe('time', () => {
  it('normal rounds end at 08:00 or 20:00 Swiss time', () => {
    const t = nextRoundEnd('normal', Date.UTC(2026, 11, 21, 9, 0)); // 10:00 in Zurich (winter)
    expect(new Date(t).toISOString()).toBe('2026-12-21T19:00:00.000Z');
    const s = nextRoundEnd('normal', Date.UTC(2026, 6, 1, 17, 30)); // 19:30 summer time: less than 1 h left → next morning 08:00
    expect(new Date(s).toISOString()).toBe('2026-07-02T06:00:00.000Z');
  });
});

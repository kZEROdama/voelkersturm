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

import { describe, expect, it } from 'vitest';
import { MAP } from '../shared/map';
import { addComputer, addPlayer, createWorld, lockAlliances, ownedBy, removeComputer, resolveRound, startWorld, tick } from '../shared/engine';
import { MISSIONS } from '../shared/rules';
import type { MissionType } from '../shared/rules';

const T0 = Date.UTC(2026, 11, 21, 9, 0);

function vsComputer(cpus: number, seed = 777) {
  const w = createWorld(1, 'Gegen den Computer', 'fast', seed, 3, MAP);
  addPlayer(w, 1, 'Mensch', 'land');
  const missions = Object.keys(MISSIONS) as MissionType[];
  for (let i = 0; i < cpus; i++) addComputer(w, 'Computer ' + i, missions[i % missions.length]);
  startWorld(w, MAP, T0);
  return w;
}

describe('computer opponents', () => {
  it('are ready from the start and give orders', () => {
    const w = vsComputer(3);
    const cpus = Object.values(w.players).filter(p => p.cpu);
    expect(cpus).toHaveLength(3);
    expect(cpus.every(p => p.ready)).toBe(true);
    expect(w.armies.some(a => w.players[a.owner].cpu)).toBe(true);
  });
  it('expand over many rounds without breaking the rules', () => {
    const w = vsComputer(3);
    const start = Object.fromEntries(Object.keys(w.players).map(id => [id, ownedBy(w, id).length]));
    for (let i = 0; i < 40 && w.status === 'running'; i++) resolveRound(w, MAP, T0 + i * 1000);
    for (const p of Object.values(w.players).filter(p => p.cpu && !p.out)) {
      expect(ownedBy(w, p.id).length).toBeGreaterThan(start[p.id]);
      for (const k of Object.keys(p.stock)) expect(p.stock[k as keyof typeof p.stock]).toBeGreaterThanOrEqual(0);
    }
    for (const t of Object.values(w.territories)) for (const n of Object.values(t.troops)) expect(n).toBeGreaterThanOrEqual(0);
  });
  it('a round ends when the only person is ready, computers alone wait for the clock', () => {
    const w = vsComputer(2);
    const human = Object.values(w.players).find(p => !p.cpu)!;
    expect(tick(w, MAP, T0 + 1000)).toBe(0);
    human.ready = true;
    expect(tick(w, MAP, T0 + 1000)).toBe(1);
    human.out = true;
    expect(tick(w, MAP, T0 + 2000)).toBe(0);
  });
  it('play weaker on an easier level', () => {
    const attacks = (level: 'leicht' | 'schwer') => {
      const w = createWorld(1, 'Stufe', 'fast', 4242, 3, MAP);
      w.cpuLevel = level;
      addPlayer(w, 1, 'Mensch', 'land');
      for (let i = 0; i < 3; i++) addComputer(w, 'Computer ' + i, 'land');
      startWorld(w, MAP, T0);
      let n = 0;
      for (let i = 0; i < 20 && w.status === 'running'; i++) {
        resolveRound(w, MAP, T0 + i * 1000);
        for (const p of Object.values(w.players).filter(p => p.cpu)) {
          const targets = new Set(w.armies.filter(a => a.owner === p.id && a.attack && a.created === w.round).map(a => a.path[a.path.length - 1])).size;
          if (level === 'leicht') expect(targets).toBeLessThanOrEqual(1); // one target per round, maybe from several sides
          n += targets;
        }
      }
      return n;
    };
    expect(attacks('leicht')).toBeLessThan(attacks('schwer'));
  });
  it('can be removed before the start', () => {
    const w = createWorld(1, 'x', 'fast', 1, 3, MAP);
    addPlayer(w, 1, 'Mensch', 'land');
    const c = addComputer(w, 'Computer', 'land');
    if (typeof c === 'string') throw new Error(c);
    expect(removeComputer(w, c.id).ok).toBe(true);
    expect(Object.keys(w.players)).toHaveLength(1);
  });
});

describe('alliance lock', () => {
  it('never puts all players into one alliance', () => {
    const w = vsComputer(1);
    lockAlliances(w, () => {});
    const [a, b] = Object.values(w.players);
    expect(a.alliance).not.toBe(b.alliance);
  });
  it('fills alliances of up to 4 with many players', () => {
    const w = vsComputer(9);
    lockAlliances(w, () => {});
    const sizes = Object.values(w.alliances).map(a => a.members.length);
    expect(sizes.reduce((s, n) => s + n, 0)).toBe(10);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(4);
    expect(sizes.length).toBe(3);
  });
});

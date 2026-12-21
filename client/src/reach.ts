import type { View } from './api';
import { MAP } from '../../shared/map';
import { MAX_SEA_ROUNDS } from '../../shared/rules';
import { seaRounds } from '../../shared/engine';

/** Territories reachable over land from `from`: only through own land, like the server's path finding. */
export function landReach(view: View, from: string): Set<string> {
  const me = view.me?.id, seen = new Set([from]), q = [from];
  while (q.length) {
    const x = q.shift()!;
    if (x !== from && view.territories[x].owner !== me) continue;
    for (const y of MAP[x].land) if (MAP[y] && !seen.has(y)) { seen.add(y); q.push(y); }
  }
  seen.delete(from);
  return seen;
}

/** Coasts reachable by ship from an own harbour (empty without a harbour). */
export function seaReach(view: View, from: string): Set<string> {
  const t = view.territories[from], stage = view.me?.stage ?? 1;
  if (!t.buildings.hafen || !MAP[from].port) return new Set();
  return new Set(Object.values(MAP).filter(m => m.port && m.id !== from && seaRounds(MAP, from, m.id, stage) <= MAX_SEA_ROUNDS).map(m => m.id));
}

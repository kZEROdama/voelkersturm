import { describe, expect, it } from 'vitest';
import { MAP } from '../shared/map';
import { addPlayer, createWorld, startWorld, tick } from '../shared/engine';

const T0 = Date.UTC(2026, 11, 22, 18, 0);
describe('absent players', () => {
  it('are not taken over by the computer and do not hold up the round', () => {
    const w = createWorld(1, 'Weg', 'fast', 5, 3, MAP);
    addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land');
    startWorld(w, MAP, T0);
    w.players.p1.lastSeen = T0; w.players.p2.lastSeen = T0;
    // Nordwind is gone: after the round time nothing plays for him
    const later = T0 + 20 * 60_000;
    w.players.p1.lastSeen = later; w.players.p2.auto = true; // old worlds had the computer take over
    const stock = { ...w.players.p2.stock };
    tick(w, MAP, later);
    expect(w.players.p2.auto).toBe(false);
    expect(w.log.some(e => e.text.includes('Computer übernimmt'))).toBe(false);
    expect(w.players.p2.stock.holz).toBeGreaterThanOrEqual(stock.holz); // nothing was spent for him
    // Aurelia is ready: the absent player does not block the next round
    const r = w.round; w.players.p1.ready = true;
    tick(w, MAP, later + 1000);
    expect(w.round).toBe(r + 1);
  });
});

import { describe, expect, it } from 'vitest';
import { MAP } from '../shared/map';
import { addPlayer, applyOrder, createWorld, resolveRound, startWorld, wondersOf } from '../shared/engine';
import { WONDER_COST, WONDER_ROUNDS } from '../shared/rules';
import { viewFor } from '../shared/view';

const T0 = Date.UTC(2026, 11, 21, 9, 0);
const rich = { holz: 30000, stein: 30000, eisen: 30000, getreide: 30000, nahrung: 30000, pferde: 3000, gold: 30000 };

describe('world wonders', () => {
  it('are expensive, only on their site, survive a conquest and 3 of them win the game', () => {
    const w = createWorld(1, 'Wunder', 'fast', 7, 3, MAP);
    addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land');
    startWorld(w, MAP, T0);
    const p = w.players.p1;
    for (const id of ['egypt', 'italy', 'france', 'spain']) { const t = w.territories[id]; t.owner = 'p1'; t.city = 'stadt'; }
    p.stage = 4; p.stock = { ...rich };
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'egypt', building: 'wunder' }).ok).toBe(false); // needs Rathaus V
    p.stage = 5;
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'spain', building: 'wunder' })).toEqual({ ok: false, error: 'Hier steht kein Weltwunder.' });
    const r = applyOrder(w, MAP, 'p1', { type: 'build', at: 'egypt', building: 'wunder' });
    expect(r.ok).toBe(true);
    expect(p.stock.stein).toBe(30000 - WONDER_COST.stein!);
    expect(viewFor(w, MAP, 'p2').territories.egypt.wonder).toBe(1);   // everybody sees the construction
    for (let i = 0; i < WONDER_ROUNDS; i++) { for (const q of Object.values(w.players)) q.ready = true; resolveRound(w, MAP, T0 + (i + 1) * 300_000); }
    expect(w.territories.egypt.buildings.wunder).toBe(1);
    expect(viewFor(w, MAP, 'p2').territories.egypt.wonder).toBe(2);
    expect(w.log.some(e => e.text.includes('vollendet das Weltwunder Pyramiden von Gizeh'))).toBe(true);
    expect(w.status).toBe('running');
    // two more finished wonders: the next round end decides
    w.territories.italy.buildings.wunder = 1; w.territories.france.buildings.wunder = 1;
    w.territories.france.owner = 'p2'; // France belongs to the other side
    for (const q of Object.values(w.players)) q.ready = true; resolveRound(w, MAP, T0 + 10 * 300_000);
    expect(w.status).toBe('running');
    w.territories.france.owner = 'p1';
    for (const q of Object.values(w.players)) q.ready = true; resolveRound(w, MAP, T0 + 11 * 300_000);
    expect(wondersOf(w, 'p1')).toHaveLength(3);
    expect(w.status).toBe('ended');
    expect(w.winner).toMatchObject({ players: ['p1'], wonders: true });
  });
});

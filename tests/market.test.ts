import { describe, expect, it } from 'vitest';
import { MAP } from '../shared/map';
import { addPlayer, allianceAction, createWorld, resolveRound, startWorld } from '../shared/engine';
import { marketAction, marketPrices } from '../shared/market';
import { viewFor } from '../shared/view';
import type { World } from '../shared/types';

const T0 = Date.UTC(2026, 11, 21, 9, 0);
function setup() {
  const w = createWorld(1, 'Markt', 'fast', 777, 1, MAP);
  addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land'); addPlayer(w, 3, 'Süd', 'land');
  startWorld(w, MAP, T0);
  for (const p of Object.values(w.players)) p.stock = { holz: 5000, stein: 5000, eisen: 5000, getreide: 5000, nahrung: 5000, pferde: 500, gold: 5000 };
  return w;
}
const run = (w: World, n = 1) => { for (let i = 0; i < n; i++) resolveRound(w, MAP, T0); };

describe('marketplace', () => {
  it('holds goods in escrow and trades both sides at once', () => {
    const w = setup();
    const r = marketAction(w, 'p1', { type: 'offer', give: 'holz', gn: 1000, want: 'gold', wn: 1100, vis: 'all', rounds: 4 });
    expect(r.ok).toBe(true);
    expect(w.players.p1.stock.holz).toBe(4000);
    const id = w.offers![0].id;
    expect(marketAction(w, 'p1', { type: 'accept', id }).ok).toBe(false); // own offer
    w.players.p2.stock.gold = 100;
    expect(marketAction(w, 'p2', { type: 'accept', id }).ok).toBe(false); // not enough gold, nothing moves
    expect(w.players.p2.stock.holz).toBe(5000);
    w.players.p2.stock.gold = 5000;
    expect(marketAction(w, 'p2', { type: 'accept', id }).ok).toBe(true);
    expect(w.players.p2.stock).toMatchObject({ holz: 6000, gold: 3900 });
    expect(w.players.p1.stock).toMatchObject({ holz: 4000, gold: 6100 });
    expect(w.offers).toHaveLength(0);
    expect(w.trades).toHaveLength(1);
    expect(marketPrices(w).holz.last).toBeCloseTo(1.1);
  });

  it('rejects prices outside the band, too many offers and missing goods', () => {
    const w = setup();
    expect(marketAction(w, 'p1', { type: 'offer', give: 'holz', gn: 100, want: 'gold', wn: 1000, vis: 'all', rounds: 4 }).ok).toBe(false);
    expect(marketAction(w, 'p1', { type: 'offer', give: 'pferde', gn: 600, want: 'gold', wn: 2600, vis: 'all', rounds: 4 }).ok).toBe(false);
    for (let i = 0; i < 5; i++) expect(marketAction(w, 'p1', { type: 'offer', give: 'stein', gn: 100, want: 'gold', wn: 100, vis: 'all', rounds: 1 }).ok).toBe(true);
    expect(marketAction(w, 'p1', { type: 'offer', give: 'stein', gn: 100, want: 'gold', wn: 100, vis: 'all', rounds: 1 }).ok).toBe(false);
    // offers run out after their rounds, goods come back
    run(w);
    expect(w.offers).toHaveLength(0);
    expect(w.players.p1.stock.stein).toBeGreaterThanOrEqual(5000);
  });

  it('cancels with refund and keeps private and alliance offers hidden from others', () => {
    const w = setup();
    marketAction(w, 'p1', { type: 'offer', give: 'eisen', gn: 200, want: 'holz', wn: 270, vis: 'p2', rounds: 4 });
    expect(viewFor(w, MAP, 'p2').market.offers).toHaveLength(1);
    expect(viewFor(w, MAP, 'p3').market.offers).toHaveLength(0);
    expect(marketAction(w, 'p3', { type: 'accept', id: w.offers![0].id }).ok).toBe(false);
    expect(marketAction(w, 'p2', { type: 'cancel', id: w.offers![0].id }).ok).toBe(false);
    expect(marketAction(w, 'p1', { type: 'cancel', id: w.offers![0].id }).ok).toBe(true);
    expect(w.players.p1.stock.eisen).toBe(5000);
    expect(marketAction(w, 'p1', { type: 'offer', give: 'eisen', gn: 200, want: 'holz', wn: 270, vis: 'ally', rounds: 4 }).ok).toBe(false); // no alliance
    allianceAction(w, 'p1', { type: 'create', name: 'Nordbund' });
    allianceAction(w, 'p1', { type: 'invite', target: 'p3' });
    allianceAction(w, 'p3', { type: 'accept', alliance: w.players.p1.alliance! });
    expect(marketAction(w, 'p1', { type: 'offer', give: 'eisen', gn: 200, want: 'holz', wn: 270, vis: 'ally', rounds: 4 }).ok).toBe(true);
    expect(viewFor(w, MAP, 'p3').market.offers).toHaveLength(1);
    expect(viewFor(w, MAP, 'p2').market.offers).toHaveLength(0);
  });
});

describe('trading with the computer', () => {
  it('is always possible but worse than the course, with a limit per round', () => {
    const w = setup();
    const r = marketAction(w, 'p1', { type: 'pc', dir: 'sell', res: 'holz', n: 1000 });
    expect(r.ok).toBe(true);
    expect(w.players.p1.stock.holz).toBe(4000);
    expect(w.players.p1.stock.gold).toBe(5000 + Math.round(1000 * 1.1 * 0.7));
    expect(marketAction(w, 'p1', { type: 'pc', dir: 'buy', res: 'eisen', n: 500 }).ok).toBe(true);
    expect(w.players.p1.stock.eisen).toBe(5500);
    expect(marketAction(w, 'p1', { type: 'pc', dir: 'buy', res: 'eisen', n: 1000 }).ok).toBe(false); // limit 3000 gold value per round
    expect(marketAction(w, 'p1', { type: 'pc', dir: 'sell', res: 'gold', n: 10 }).ok).toBe(false);
    run(w);
    expect(marketAction(w, 'p1', { type: 'pc', dir: 'buy', res: 'eisen', n: 1000 }).ok).toBe(true); // new round, new limit
  });
});

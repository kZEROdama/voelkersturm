import { describe, expect, it } from 'vitest';
import { MAP } from '../shared/map';
import { addPlayer, allianceAction, applyOrder, createWorld, noTroops, resolveRound, seaRounds, startWorld, total } from '../shared/engine';
import type { World } from '../shared/types';

const T0 = Date.UTC(2026, 11, 21, 9, 0);
function setup() {
  const w = createWorld(1, 'Meer', 'fast', 4242, 1, MAP);
  addPlayer(w, 1, 'Aurelia', 'land'); addPlayer(w, 2, 'Nordwind', 'land');
  startWorld(w, MAP, T0);
  // place both realms by hand: France and the United Kingdom
  for (const t of Object.values(w.territories)) if (t.owner) { t.owner = null; t.city = 'dorf'; }
  const give = (id: string, pid: string) => { const t = w.territories[id]; t.owner = pid; t.city = 'stadt'; t.troops = { ...noTroops(), nah: 150 }; };
  give('france', 'p1'); give('united-kingdom', 'p2');
  w.players.p1.capital = 'france'; w.players.p2.capital = 'united-kingdom';
  for (const p of Object.values(w.players)) { p.stage = 4; p.stock = { holz: 20000, stein: 20000, eisen: 20000, getreide: 20000, nahrung: 20000, pferde: 20000, gold: 20000 }; }
  return w;
}
const run = (w: World, n = 1) => { for (let i = 0; i < n; i++) resolveRound(w, MAP, T0); };

describe('harbours and ships', () => {
  it('builds a harbour, ships within the berths and fishing boats', () => {
    const w = setup();
    expect(applyOrder(w, MAP, 'p1', { type: 'ship', at: 'france', ship: 'trans' }).ok).toBe(false); // no harbour yet
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'france', building: 'hafen' }).ok).toBe(true);
    run(w, 2);
    expect(w.territories.france.buildings.hafen).toBe(1);
    for (let i = 0; i < 5; i++) expect(applyOrder(w, MAP, 'p1', { type: 'ship', at: 'france', ship: i < 4 ? 'trans' : 'war' }).ok).toBe(true);
    expect(applyOrder(w, MAP, 'p1', { type: 'ship', at: 'france', ship: 'trans' }).ok).toBe(false); // 5 berths per level
    expect(applyOrder(w, MAP, 'p1', { type: 'build', at: 'france', building: 'fischerei' }).ok).toBe(true);
    const food = w.players.p1.stock.nahrung;
    run(w);
    expect(w.territories.france.fleet).toMatchObject({ trans: 4, war: 1 });
    run(w); // fishing boat out now
    expect(w.territories.france.buildings.fischerei).toBe(1);
    expect(w.players.p1.stock.nahrung).toBeGreaterThan(food);
  });
  it('carries 100 soldiers per transporter and lands after the sea voyage', () => {
    const w = setup();
    w.territories.france.buildings.hafen = 1; w.territories.france.fleet = { trans: 2, war: 0, fishing: true };
    w.territories['united-kingdom'].troops = { ...noTroops(), nah: 20 };
    const troops = { ...noTroops(), nah: 150 };
    expect(applyOrder(w, MAP, 'p1', { type: 'sail', from: 'france', to: 'united-kingdom', troops: { ...noTroops(), nah: 250 }, escort: 0 }).ok).toBe(false);
    const r = applyOrder(w, MAP, 'p1', { type: 'sail', from: 'france', to: 'united-kingdom', troops, escort: 0 });
    expect(r.ok).toBe(true);
    expect(w.territories.france.fleet!.trans).toBe(0);
    const rounds = seaRounds(MAP, 'france', 'united-kingdom', 4);
    run(w, rounds);
    expect(w.territories['united-kingdom'].owner).toBe('p1');
    run(w, rounds + 1);
    expect(w.territories.france.fleet!.trans).toBe(2); // ships came home
  });
  it('can send more transporters than needed, never more than docked', () => {
    const w = setup();
    w.territories.france.buildings.hafen = 1; w.territories.france.fleet = { trans: 3, war: 0, fishing: true };
    expect(applyOrder(w, MAP, 'p1', { type: 'sail', from: 'france', to: 'united-kingdom', troops: { ...noTroops(), nah: 50 }, escort: 0, trans: 4 }).ok).toBe(false);
    expect(applyOrder(w, MAP, 'p1', { type: 'sail', from: 'france', to: 'united-kingdom', troops: { ...noTroops(), nah: 50 }, escort: 0, trans: 2 }).ok).toBe(true);
    expect(w.territories.france.fleet!.trans).toBe(1);
  });
  it('defending warships sink transporters unless escorts fight them', () => {
    const w = setup();
    w.territories.france.buildings.hafen = 1; w.territories.france.fleet = { trans: 2, war: 0, fishing: true };
    const uk = w.territories['united-kingdom']; uk.buildings.hafen = 1; uk.fleet = { trans: 0, war: 1, fishing: true }; uk.troops = { ...noTroops(), nah: 10 };
    applyOrder(w, MAP, 'p1', { type: 'sail', from: 'france', to: 'united-kingdom', troops: { ...noTroops(), nah: 150 }, escort: 0 });
    run(w, seaRounds(MAP, 'france', 'united-kingdom', 4));
    expect(w.log.some(l => l.text.includes('Seegefecht'))).toBe(true);
    expect(w.log.some(l => l.text.includes('1 Transporter mit 100 Soldaten gesunken'))).toBe(true);
  });
});

describe('alliances like in the mockup', () => {
  it('members can attack each other, invitations can be declined, carts arrive with 15 % more', () => {
    const w = setup();
    expect(allianceAction(w, 'p1', { type: 'create', name: 'Nordbund' }).ok).toBe(true);
    const al = w.players.p1.alliance!;
    allianceAction(w, 'p1', { type: 'invite', target: 'p2' });
    expect(allianceAction(w, 'p2', { type: 'decline', alliance: al }).ok).toBe(true);
    allianceAction(w, 'p1', { type: 'invite', target: 'p2' });
    expect(allianceAction(w, 'p2', { type: 'accept', alliance: al }).ok).toBe(true);
    const before = w.players.p2.stock.eisen;
    expect(applyOrder(w, MAP, 'p1', { type: 'cart', to: 'p2', res: 'eisen', n: 2500 }).ok).toBe(false); // 2000 per round
    expect(applyOrder(w, MAP, 'p1', { type: 'cart', to: 'p2', res: 'eisen', n: 1000 }).ok).toBe(true);
    w.players.p2.stock.eisen = before;
    run(w, 2);
    expect(w.players.p2.stock.eisen).toBeGreaterThanOrEqual(before + 1150);
    // betrayal is allowed: a member attacks over the sea
    w.territories.france.buildings.hafen = 1; w.territories.france.fleet = { trans: 2, war: 0, fishing: true };
    w.territories['united-kingdom'].troops = { ...noTroops(), nah: 5 };
    expect(applyOrder(w, MAP, 'p1', { type: 'sail', from: 'france', to: 'united-kingdom', troops: { ...noTroops(), nah: 150 }, escort: 0 }).ok).toBe(true);
    run(w, seaRounds(MAP, 'france', 'united-kingdom', 4));
    expect(w.log.some(l => l.text.includes('Verrat'))).toBe(true);
    expect(total(w.territories['united-kingdom'].troops)).toBeGreaterThan(0);
  });
});

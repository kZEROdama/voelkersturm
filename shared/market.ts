import { PC_BUY, PC_LIMIT, PC_SELL, MARKET_AVG_ROUNDS, MARKET_BAND, MARKET_DURATIONS, MARKET_PX, MARKET_SLOTS, RES, RES_LABEL, STORAGE_CAP, dealScore } from './rules';
import type { Res } from './rules';
import type { LogEntry, Offer, World } from './types';

type Result = { ok: true; text: string } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });
const fmt = (n: number) => Math.round(n).toLocaleString('de-CH');

export interface Price { last: number; avg: number; course: number; trend: 'up' | 'down' | 'flat'; history: number[] }

/**
 * Gold price of every resource from the trades of the last rounds.
 * A trade without gold is valued with the course of the other resource.
 */
export function marketPrices(w: World): Record<Res, Price> {
  const pts: Record<Res, { round: number; px: number }[]> = Object.fromEntries(RES.map(r => [r, []])) as never;
  for (const t of w.trades ?? []) {
    if (t.give === t.want) continue;
    // price of "give" in units of "want", turned into gold with the reference of "want"
    pts[t.give].push({ round: t.round, px: (t.wn * MARKET_PX[t.want]) / t.gn });
    pts[t.want].push({ round: t.round, px: (t.gn * MARKET_PX[t.give]) / t.wn });
  }
  const out = {} as Record<Res, Price>;
  for (const r of RES) {
    if (r === 'gold') { out[r] = { last: 1, avg: 1, course: 1, trend: 'flat', history: [1] }; continue; }
    const p = pts[r];
    const recent = p.filter(x => x.round > w.round - MARKET_AVG_ROUNDS);
    const last = p.length ? p[p.length - 1].px : MARKET_PX[r];
    const avg = recent.length ? recent.reduce((a, x) => a + x.px, 0) / recent.length : MARKET_PX[r];
    // the course moves slowly: half reference, half recent trades
    const course = recent.length ? (MARKET_PX[r] + avg) / 2 : MARKET_PX[r];
    const history = [MARKET_PX[r], ...p.slice(-7).map(x => x.px)];
    const first = history[0], end = history[history.length - 1];
    out[r] = { last, avg, course, trend: end > first * 1.02 ? 'up' : end < first * 0.98 ? 'down' : 'flat', history };
  }
  return out;
}

/** What the buyer pays divided by what he gets, both in gold at the course. */
export function offerRatio(prices: Record<Res, Price>, o: Pick<Offer, 'give' | 'gn' | 'want' | 'wn'>) {
  return (o.wn * prices[o.want].course) / Math.max(0.0001, o.gn * prices[o.give].course);
}

export function canSee(w: World, pid: string, o: Offer) {
  if (o.owner === pid || o.vis === 'all' || o.vis === pid) return true;
  return o.vis.startsWith('ally:') && w.players[pid]?.alliance === o.vis.slice(5);
}

export type MarketAction =
  | { type: 'offer'; give: Res; gn: number; want: Res; wn: number; vis: string; rounds: number }
  | { type: 'accept'; id: string }
  | { type: 'cancel'; id: string }
  | { type: 'pc'; dir: 'buy' | 'sell'; res: Res; n: number };

/** Gold for n units with the computer, and how much of the round's limit is left. */
export function pcQuote(w: World, pid: string, dir: 'buy' | 'sell', res: Res, n: number) {
  const p = w.players[pid], course = marketPrices(w)[res].course;
  const gold = Math.round(n * course * (dir === 'sell' ? PC_SELL : PC_BUY));
  const used = p?.pcRound === w.round ? p.pcUsed ?? 0 : 0;
  return { gold, value: Math.round(n * course), left: PC_LIMIT - used };
}

export function marketAction(w: World, pid: string, a: MarketAction): Result {
  const p = w.players[pid];
  if (!p || p.out) return fail('Du spielst in dieser Welt nicht mehr mit.');
  if (w.status !== 'running') return fail('Der Markt ist nur offen, solange die Welt läuft.');
  const offers = (w.offers ??= []);
  if (a.type === 'offer') {
    const gn = Math.floor(Number(a.gn)), wn = Math.floor(Number(a.wn));
    if (!RES.includes(a.give) || !RES.includes(a.want)) return fail('Unbekannte Ware.');
    if (a.give === a.want) return fail('Biete und verlange zwei verschiedene Waren.');
    if (!(gn >= 1 && wn >= 1)) return fail('Gib bei beiden Waren eine Menge an.');
    if (gn > p.stock[a.give]) return fail(`Du hast nur ${fmt(p.stock[a.give])} ${RES_LABEL[a.give]}.`);
    if (offers.filter(o => o.owner === pid).length >= MARKET_SLOTS) return fail(`Du hast schon ${MARKET_SLOTS} offene Angebote. Zieh eines zurück oder warte, bis eines abläuft.`);
    const ratio = offerRatio(marketPrices(w), { give: a.give, gn, want: a.want, wn });
    if (ratio < MARKET_BAND[0] || ratio > MARKET_BAND[1]) return fail('Der Preis liegt ausserhalb des Preisbands (0,25× bis 4× des Kurses).');
    const rounds = MARKET_DURATIONS.includes(Number(a.rounds)) ? Number(a.rounds) : 4;
    let vis = 'all';
    if (a.vis === 'ally') { if (!p.alliance) return fail('Du bist in keiner Allianz.'); vis = 'ally:' + p.alliance; }
    else if (a.vis && a.vis !== 'all') { const q = w.players[a.vis]; if (!q || q.out || q.id === pid) return fail('Diesen Spieler gibt es hier nicht.'); vis = q.id; }
    p.stock[a.give] -= gn; // escrow
    offers.push({ id: 'o' + w.nextId++, owner: pid, give: a.give, gn, want: a.want, wn, vis, left: rounds, round: w.round });
    return { ok: true, text: `Angebot steht: ${fmt(gn)} ${RES_LABEL[a.give]} gegen ${fmt(wn)} ${RES_LABEL[a.want]}. Die Ware liegt bis zum Abschluss in Treuhand.` };
  }
  if (a.type === 'pc') {
    const n = Math.floor(Number(a.n));
    if (!RES.includes(a.res) || a.res === 'gold') return fail('Mit dem Computer handelst du Waren gegen Gold.');
    if (!(n >= 1)) return fail('Gib eine Menge an.');
    const q = pcQuote(w, pid, a.dir, a.res, n);
    if (q.value > q.left) return fail(`Mit dem Computer kannst du diese Runde nur noch Waren im Wert von ${fmt(Math.max(0, q.left))} Gold handeln.`);
    if (a.dir === 'sell') {
      if (p.stock[a.res] < n) return fail(`Du hast nur ${fmt(p.stock[a.res])} ${RES_LABEL[a.res]}.`);
      p.stock[a.res] -= n; p.stock.gold = Math.min(STORAGE_CAP, p.stock.gold + q.gold);
    } else {
      if (p.stock.gold < q.gold) return fail(`Dafür brauchst du ${fmt(q.gold)} Gold, du hast ${fmt(p.stock.gold)}.`);
      p.stock.gold -= q.gold; p.stock[a.res] = Math.min(STORAGE_CAP, p.stock[a.res] + n);
    }
    p.pcUsed = (p.pcRound === w.round ? p.pcUsed ?? 0 : 0) + q.value; p.pcRound = w.round;
    return { ok: true, text: a.dir === 'sell' ? `Du verkaufst ${fmt(n)} ${RES_LABEL[a.res]} an den Computer für ${fmt(q.gold)} Gold.` : `Du kaufst ${fmt(n)} ${RES_LABEL[a.res]} vom Computer für ${fmt(q.gold)} Gold.` };
  }
  const o = offers.find(x => x.id === a.id);
  if (!o) return fail('Dieses Angebot gibt es nicht mehr.');
  if (a.type === 'cancel') {
    if (o.owner !== pid) return fail('Das ist nicht dein Angebot.');
    p.stock[o.give] = Math.min(STORAGE_CAP, p.stock[o.give] + o.gn);
    w.offers = offers.filter(x => x !== o);
    return { ok: true, text: `Angebot zurückgezogen, ${fmt(o.gn)} ${RES_LABEL[o.give]} sind wieder in deinem Lager.` };
  }
  // accept: both sides or nothing
  if (o.owner === pid) return fail('Dein eigenes Angebot kannst du nicht annehmen.');
  if (!canSee(w, pid, o)) return fail('Dieses Angebot ist nicht für dich.');
  if (p.stock[o.want] < o.wn) return fail(`Dafür brauchst du ${fmt(o.wn)} ${RES_LABEL[o.want]}, du hast ${fmt(p.stock[o.want])}.`);
  const seller = w.players[o.owner];
  p.stock[o.want] -= o.wn;
  p.stock[o.give] = Math.min(STORAGE_CAP, p.stock[o.give] + o.gn);
  seller.stock[o.want] = Math.min(STORAGE_CAP, seller.stock[o.want] + o.wn);
  w.offers = offers.filter(x => x !== o);
  (w.trades ??= []).push({ round: w.round, give: o.give, gn: o.gn, want: o.want, wn: o.wn });
  if (w.trades.length > 60) w.trades.splice(0, w.trades.length - 60);
  w.log.push({ round: w.round, kind: 'allianz', text: `Markt: ${p.realm} kauft ${fmt(o.gn)} ${RES_LABEL[o.give]} von ${seller.realm} für ${fmt(o.wn)} ${RES_LABEL[o.want]}.`, who: [pid, o.owner] });
  return { ok: true, text: `Handel abgeschlossen: ${fmt(o.gn)} ${RES_LABEL[o.give]} für ${fmt(o.wn)} ${RES_LABEL[o.want]}.` };
}

/** Once per round: offers run out, goods go back to the seller. Offers of players who are out disappear. */
export function marketTick(w: World, log: (e: Omit<LogEntry, 'round'>) => void) {
  if (!w.offers?.length) return;
  const keep: Offer[] = [];
  for (const o of w.offers) {
    const p = w.players[o.owner];
    if (!p || p.out) continue;
    if (--o.left > 0) { keep.push(o); continue; }
    p.stock[o.give] = Math.min(STORAGE_CAP, p.stock[o.give] + o.gn);
    log({ kind: 'allianz', text: `Markt: Dein Angebot (${fmt(o.gn)} ${RES_LABEL[o.give]} gegen ${fmt(o.wn)} ${RES_LABEL[o.want]}) ist abgelaufen, die Ware ist zurück im Lager.`, who: [o.owner] });
  }
  w.offers = keep;
}

/** Computers take good deals when they have plenty of what is asked for. */
export function aiMarket(w: World, pid: string) {
  const p = w.players[pid]; if (!p || !w.offers?.length) return;
  const prices = marketPrices(w);
  const good = w.offers
    .filter(o => o.owner !== pid && canSee(w, pid, o) && p.stock[o.want] >= o.wn * 3 && p.stock[o.give] < 3000)
    .map(o => ({ o, r: offerRatio(prices, o) }))
    .filter(x => x.r <= 1.05)
    .sort((a, b) => a.r - b.r)[0];
  if (good && dealScore(good.r) >= 7) marketAction(w, pid, { type: 'accept', id: good.o.id });
}

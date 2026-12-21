import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { MAP } from '../shared/map';
import { addComputer, addPlayer, joinRunning, allianceAction, applyOrder, cancelArmy, createWorld, leaveWorld, removeComputer, startWorld, tick } from '../shared/engine';
import { viewFor } from '../shared/view';
import { marketAction } from '../shared/market';
import { CPU_LEVEL, MISSIONS, MODE, RETREAT_OPTIONS } from '../shared/rules';
import type { CpuLevel, MissionType, Mode } from '../shared/rules';
const cleanLevel = (v: unknown): CpuLevel => (typeof v === 'string' && v in CPU_LEVEL ? v as CpuLevel : 'mittel');
import type { Order, World } from '../shared/types';
import type { Store } from './store';

const COOKIE = 'vs_session';
/** Names for computer realms; the first free one is used. */
const COMPUTER_REALMS = ['Reich der Nordmark', 'Haus Falkenstein', 'Sultanat Qarim', 'Kaiserreich Valdor', 'Bund der Küstenstädte', 'Khanat Temur', 'Königreich Ostria', 'Republik Lumen', 'Haus Eisenwald', 'Imperium Solara'];
const SESSION_DAYS = 30;

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const bad = (msg: string) => new HttpError(400, msg);

/** One request at a time per world, so rounds and orders never overlap. */
const locks = new Map<number, Promise<unknown>>();
async function withWorld<T>(id: number, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(id) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>(r => (release = r));
  locks.set(id, prev.then(() => mine));
  await prev.catch(() => {});
  try { return await fn(); } finally { release(); if (locks.get(id) === mine) locks.delete(id); }
}

function cookie(req: Request, name: string) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) { const [k, ...v] = part.trim().split('='); if (k === name) return decodeURIComponent(v.join('=')); }
  return null;
}


export function createApp(store: Store, opts: { secureCookies?: boolean; cronKey?: string; clientDir?: string } = {}) {
  const app = express();
  // very small throttle: 10 attempts per 10 minutes per key (IP for logins, user for friend requests and invites)
  const attempts = new Map<string, number[]>();
  function throttle(key: string) {
    const now = Date.now(); const list = (attempts.get(key) || []).filter(t => now - t < 10 * 60_000);
    if (list.length >= 10) throw new HttpError(429, 'Zu viele Versuche. Bitte in 10 Minuten nochmals.');
    list.push(now); attempts.set(key, list);
  }
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));
  app.use((_req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); next(); });

  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).then(v => { if (!res.headersSent) res.json(v === undefined ? { ok: true } : v); }).catch(next);
  async function userOf(req: Request) {
    const t = cookie(req, COOKIE); if (!t || !/^[a-f0-9]{64}$/.test(t)) return null;
    const id = await store.sessionUser(t); return id ? store.userById(id) : null;
  }
  async function needUser(req: Request) { const u = await userOf(req); if (!u) throw new HttpError(401, 'Bitte anmelden.'); return u; }
  async function login(res: Response, userId: number) {
    const token = randomBytes(32).toString('hex');
    const expires = Date.now() + SESSION_DAYS * 86400_000;
    await store.createSession(token, userId, expires);
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: !!opts.secureCookies, maxAge: SESSION_DAYS * 86400_000, path: '/' });
  }
  const worldId = (req: Request) => { const id = Number(req.params.id); if (!Number.isInteger(id) || id <= 0) throw bad('Ungültige Welt.'); return id; };
  async function loadTicked(id: number) {
    const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
    if (row.data.status === 'running' && tick(row.data, MAP, Date.now()) > 0) await store.saveWorld(row.data);
    return row;
  }
  const playerOf = (w: World, userId: number) => Object.values(w.players).find(p => p.userId === userId) ?? null;
  const cleanRealm = (s: unknown) => { const v = String(s ?? '').replace(/\s+/g, ' ').trim(); if (v.length < 3 || v.length > 30) throw bad('Der Reichsname braucht 3 bis 30 Zeichen.'); return v; };
  const cleanMission = (m: unknown): MissionType => { if (typeof m !== 'string' || !(m in MISSIONS)) throw bad('Bitte eine Mission wählen.'); return m as MissionType; };

  function addCpu(w: World, mission: unknown) {
    const taken = new Set(Object.values(w.players).map(p => p.realm));
    const realm = COMPUTER_REALMS.find(n => !taken.has(n)) ?? `Computer ${Object.keys(w.players).length + 1}`;
    const keys = Object.keys(MISSIONS) as MissionType[];
    const m = mission === 'zufall' || mission === undefined ? keys[randomInt(keys.length)] : cleanMission(mission);
    const p = addComputer(w, realm, m);
    if (typeof p === 'string') throw bad(p);
    return p;
  }
  const friendCode = (u: { id: number; name: string }) => `${u.name}#${u.id}`;
  /** People other than `userId` who still play in a running world (computers do not count). */
  const othersPlaying = (w: World, userId: number) => w.status !== 'running' ? 0 : Object.values(w.players).filter(p => !p.cpu && !p.out && p.userId !== userId).length;

  // ---------- accounts ----------
  app.post('/api/register', wrap(async (req, res) => {
    throttle(req.ip || '?');
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const name = String(req.body?.name ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) throw bad('Bitte eine gültige E-Mail-Adresse angeben.');
    if (name.length < 2 || name.length > 40) throw bad('Der Spielername braucht 2 bis 40 Zeichen.');
    if (password.length < 10) throw bad('Das Passwort braucht mindestens 10 Zeichen.');
    if (await store.userByEmail(email)) throw bad('Mit dieser E-Mail gibt es schon ein Konto.');
    const u = await store.createUser(email, name, await bcrypt.hash(password, 11));
    await login(res, u.id);
    return { id: u.id, name: u.name, email: u.email };
  }));
  app.post('/api/login', wrap(async (req, res) => {
    throttle(req.ip || '?');
    const u = await store.userByEmail(String(req.body?.email ?? '').trim().toLowerCase());
    if (!u || !(await bcrypt.compare(String(req.body?.password ?? ''), u.hash))) throw bad('E-Mail oder Passwort stimmt nicht.');
    await login(res, u.id);
    return { id: u.id, name: u.name, email: u.email };
  }));
  app.post('/api/logout', wrap(async (req, res) => { const t = cookie(req, COOKIE); if (t) await store.deleteSession(t); res.clearCookie(COOKIE, { path: '/' }); return { ok: true }; }));
  app.get('/api/me', wrap(async req => { const u = await userOf(req); return u ? { id: u.id, name: u.name, email: u.email } : null; }));

  // ---------- worlds ----------
  app.get('/api/worlds', wrap(async req => {
    const u = await needUser(req);
    const rows = await store.listWorlds(u.id);
    for (const r of rows) if (r.data.status === 'running' && tick(r.data, MAP, Date.now())) await store.saveWorld(r.data);
    return rows.map(r => {
      const me = playerOf(r.data, u.id);
      return { id: r.id, name: r.data.name, mode: r.data.mode, status: r.data.status, round: r.data.round, roundEndsAt: r.data.roundEndsAt, players: Object.values(r.data.players).map(p => p.realm), creator: r.creator === u.id, canDelete: r.creator === u.id, others: othersPlaying(r.data, u.id), isPrivate: r.isPrivate, startCities: r.data.startCities, me: me ? { realm: me.realm, out: me.out, territories: Object.values(r.data.territories).filter(t => t.owner === me.id).length } : null };
    });
  }));
  app.post('/api/worlds', wrap(async req => {
    const u = await needUser(req);
    const name = String(req.body?.name ?? '').trim().slice(0, 40) || `Welt von ${u.name}`;
    const mode: Mode = req.body?.mode === 'fast' ? 'fast' : req.body?.mode === 'live' ? 'live' : 'normal';
    const startCities = Math.min(7, Math.max(1, Number(req.body?.startCities) || 3));
    const realm = cleanRealm(req.body?.realm), mission = cleanMission(req.body?.mission);
    const w = await store.createWorld(name, mode, u.id, !!req.body?.isPrivate, id => createWorld(id, name, mode, randomInt(1, 2 ** 31 - 1), startCities, MAP));
    const computers = Math.min(9, Math.max(0, Math.floor(Number(req.body?.computers) || 0)));
    return withWorld(w.id, async () => {
      const p = addPlayer(w, u.id, realm, mission);
      if (typeof p === 'string') throw bad(p);
      w.cpuLevel = cleanLevel(req.body?.cpuLevel);
      for (let i = 0; i < computers; i++) addCpu(w, 'zufall');
      await store.saveWorld(w); await store.addMember(w.id, u.id, p.id);
      return { id: w.id };
    });
  }));
  app.post('/api/worlds/:id/join', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
      if (row.data.status === 'ended') throw bad('Diese Welt ist schon zu Ende.');
      if (row.isPrivate && row.data.status === 'running' && !(await store.isInvited(id, u.id))) throw new HttpError(403, 'Diese Welt ist privat. Du brauchst eine Einladung.');
      if (row.data.status === 'running') tick(row.data, MAP, Date.now());
      const realm = cleanRealm(req.body?.realm), mission = cleanMission(req.body?.mission);
      const p = row.data.status === 'running' ? joinRunning(row.data, MAP, u.id, realm, mission) : addPlayer(row.data, u.id, realm, mission);
      if (typeof p === 'string') throw bad(p);
      await store.saveWorld(row.data); await store.addMember(id, u.id, p.id); await store.dropInvite(id, u.id);
      return { id };
    });
  }));
  app.post('/api/worlds/:id/start', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
      if (row.creator !== u.id) throw new HttpError(403, 'Nur wer die Welt gegründet hat, kann sie starten.');
      if (row.data.status !== 'lobby') throw bad('Die Welt läuft schon.');
      if (Object.keys(row.data.players).length < 2) throw bad('Es braucht mindestens 2 Spieler.');
      startWorld(row.data, MAP, Date.now());
      await store.saveWorld(row.data);
      return { ok: true };
    });
  }));
  app.get('/api/worlds/:id', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await loadTicked(id);
      const p = playerOf(row.data, u.id);
      if (!p && row.isPrivate && row.data.status !== 'lobby' && !(await store.isInvited(id, u.id))) throw new HttpError(403, 'Diese Welt ist privat.');
      if (p && Date.now() - p.lastSeen > 60_000) { p.lastSeen = Date.now(); if (p.auto) p.auto = false; await store.saveWorld(row.data); }
      return { ...viewFor(row.data, MAP, p?.id ?? null), creator: row.creator === u.id, serverTime: Date.now() };
    });
  }));

  async function act(req: Request, fn: (w: World, pid: string) => { ok: boolean; text?: string; error?: string }) {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await loadTicked(id);
      const p = playerOf(row.data, u.id); if (!p) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
      p.lastSeen = Date.now(); p.auto = false;
      const r = fn(row.data, p.id);
      if (!r.ok) throw bad(r.error || 'Geht nicht.');
      tick(row.data, MAP, Date.now()); // all ready → next round right away
      await store.saveWorld(row.data);
      return { ok: true, text: r.text, view: { ...viewFor(row.data, MAP, p.id), creator: row.creator === u.id, serverTime: Date.now() } };
    });
  }
  app.post('/api/worlds/:id/order', wrap(req => act(req, (w, pid) => applyOrder(w, MAP, pid, req.body as Order))));
  app.post('/api/worlds/:id/cancel', wrap(req => act(req, (w, pid) => cancelArmy(w, pid, String(req.body?.army ?? '')))));
  app.post('/api/worlds/:id/ready', wrap(req => act(req, (w, pid) => { w.players[pid].ready = !!req.body?.ready; return { ok: true, text: w.players[pid].ready ? 'Bereit. Die Runde endet, sobald alle bereit sind.' : 'Nicht mehr bereit.' }; })));
  app.post('/api/worlds/:id/retreat', wrap(req => act(req, (w, pid) => { const v = Number(req.body?.value); if (!RETREAT_OPTIONS.includes(v)) return { ok: false, error: 'Ungültiger Wert.' }; w.players[pid].retreat = v; return { ok: true, text: v ? `Rückzug ab ${v} % Verlust.` : 'Kein automatischer Rückzug.' }; })));
  app.post('/api/worlds/:id/market', wrap(req => act(req, (w, pid) => marketAction(w, pid, req.body ?? {}))));
  app.post('/api/worlds/:id/surrender', wrap(req => act(req, (w, pid) => w.status !== 'running' ? { ok: false, error: 'Aufgeben geht nur, solange die Welt läuft.' } : w.players[pid].out ? { ok: false, error: 'Dein Reich ist schon ausgeschieden.' } : { ...leaveWorld(w, MAP, pid), text: 'Du hast aufgegeben. Dein Land wird neutral, du kannst weiter zuschauen.' })));
  app.post('/api/worlds/:id/alliance', wrap(req => act(req, (w, pid) => allianceAction(w, pid, req.body))));

  // ---------- computer opponents (before the start, by the founder) ----------
  async function founderLobby(req: Request, fn: (w: World) => unknown) {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
      if (row.creator !== u.id) throw new HttpError(403, 'Nur wer die Welt gegründet hat, kann das.');
      if (row.data.status !== 'lobby') throw bad('Die Welt läuft schon.');
      const out = fn(row.data);
      await store.saveWorld(row.data);
      return out;
    });
  }
  app.post('/api/worlds/:id/computer', wrap(req => founderLobby(req, w => { const p = addCpu(w, req.body?.mission ?? 'zufall'); return { ok: true, text: `${p.realm} spielt mit.` }; })));
  // the founder can make the computers easier or harder at any time, also during the game
  app.post('/api/worlds/:id/cpu-level', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
      if (row.creator !== u.id) throw new HttpError(403, 'Nur wer die Welt gegründet hat, kann das.');
      const lvl = cleanLevel(req.body?.level); row.data.cpuLevel = lvl;
      await store.saveWorld(row.data);
      return { ok: true, text: `Computergegner spielen jetzt «${CPU_LEVEL[lvl].label}».` };
    });
  }));
  app.post('/api/worlds/:id/computer/remove', wrap(req => founderLobby(req, w => { const r = removeComputer(w, String(req.body?.player ?? '')); if (!r.ok) throw bad(r.error); return r; })));

  // ---------- friends and invitations ----------
  app.get('/api/friends', wrap(async req => {
    const u = await needUser(req);
    return { code: friendCode(u), friends: await store.friends(u.id), invites: await store.invites(u.id) };
  }));
  app.post('/api/friends', wrap(async req => {
    const u = await needUser(req);
    throttle('friend:' + u.id);
    const raw = String(req.body?.code ?? '').trim();
    let other = null;
    if (raw.includes('@')) other = await store.userByEmail(raw.toLowerCase());
    else {
      const m = raw.match(/^(.*?)\s*#\s*(\d{1,9})$/);
      if (m) { const c = await store.userById(Number(m[2])); if (c && (!m[1] || c.name.toLowerCase() === m[1].trim().toLowerCase())) other = c; }
    }
    if (!other) throw bad('Niemand gefunden. Gib den Freundescode (z. B. Anna#12) oder die E-Mail-Adresse ein.');
    if (other.id === u.id) throw bad('Das bist du selbst.');
    const r = await store.requestFriend(u.id, other.id);
    return { ok: true, text: r === 'freund' ? `Du und ${other.name} seid jetzt Freunde.` : r === 'gesendet' ? `Anfrage an ${other.name} geschickt.` : `Mit ${other.name} gibt es schon eine Anfrage oder Freundschaft.` };
  }));
  app.post('/api/friends/remove', wrap(async req => { const u = await needUser(req); await store.removeFriend(u.id, Number(req.body?.id)); return { ok: true }; }));
  app.post('/api/worlds/:id/invite', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
    if (!playerOf(row.data, u.id)) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
    if (row.data.status === 'ended') throw bad('Diese Welt ist schon zu Ende.');
    const to = Number(req.body?.userId);
    const f = (await store.friends(u.id)).find(x => x.id === to && x.status === 'freund');
    if (!f) throw bad('Einladen kannst du nur Freunde.');
    if (playerOf(row.data, to)) throw bad(`${f.name} spielt schon mit.`);
    await store.invite(id, u.id, to);
    return { ok: true, text: `${f.name} ist eingeladen.` };
  }));
  app.post('/api/worlds/:id/invite-email', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    throttle('invite:' + u.id);
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Bitte eine gültige E-Mail-Adresse angeben.');
    const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
    if (!playerOf(row.data, u.id)) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
    if (row.data.status === 'ended') throw bad('Diese Welt ist schon zu Ende.');
    const other = await store.userByEmail(email);
    if (!other) return { ok: true, noAccount: true, text: 'Zu dieser E-Mail gibt es noch kein Konto. Schick die Einladung mit deinem Mailprogramm.' };
    if (other.id === u.id) throw bad('Das bist du selbst.');
    if (playerOf(row.data, other.id)) throw bad(`${other.name} spielt schon mit.`);
    await store.invite(id, u.id, other.id);
    const fr = await store.requestFriend(u.id, other.id);
    return { ok: true, text: `${other.name} ist eingeladen${fr === 'gesendet' ? ' und hat eine Freundschaftsanfrage bekommen' : ''}.` };
  }));
  app.post('/api/worlds/:id/leave', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
      const p = playerOf(row.data, u.id); if (!p) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
      if (row.data.status === 'lobby' && row.creator === u.id) throw bad('Wer die Welt gegründet hat, kann sie vor dem Start nur löschen.');
      const r = leaveWorld(row.data, MAP, p.id);
      if (!r.ok) throw bad(r.error);
      await store.saveWorld(row.data); await store.removeMember(id, u.id);
      return r;
    });
  }));
  app.post('/api/worlds/:id/delete', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
      if (row.creator !== u.id) throw new HttpError(403, 'Löschen kann nur, wer die Welt gegründet hat.');
      await store.deleteWorld(id);
      return { ok: true, text: `Die Welt «${row.data.name}» ist gelöscht.` };
    });
  }));
  app.post('/api/invites/:id/decline', wrap(async req => { const u = await needUser(req); await store.dropInvite(worldId(req), u.id); return { ok: true }; }));

  // ---------- chat: world, own alliance, private between two realms (dm:p1:p2) ----------
  const mayRead = (w: World, pid: string, channel: string) => {
    if (channel === 'welt') return true;
    if (channel === w.players[pid].alliance) return true;
    const m = channel.match(/^dm:(p\d+):(p\d+)$/);
    return !!m && m[1] < m[2] && (m[1] === pid || m[2] === pid) && !!w.players[m[1]] && !!w.players[m[2]];
  };
  // ---------- chat ----------
  app.get('/api/worlds/:id/chat', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
    const p = playerOf(row.data, u.id); if (!p) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
    const channel = String(req.query.channel || 'welt');
    if (!mayRead(row.data, p.id, channel)) throw new HttpError(403, 'Kein Zugang zu diesem Chat.');
    return store.chat(id, channel, Number(req.query.since) || 0);
  }));
  const lastMsg = new Map<string, number>();
  app.post('/api/worlds/:id/chat', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
    const p = playerOf(row.data, u.id); if (!p) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
    const channel = String(req.body?.channel || 'welt');
    if (!mayRead(row.data, p.id, channel)) throw new HttpError(403, 'Kein Zugang zu diesem Chat.');
    const text = String(req.body?.text ?? '').trim().slice(0, 500);
    if (!text) throw bad('Leere Nachricht.');
    const key = id + ':' + u.id; const now = Date.now();
    if (now - (lastMsg.get(key) || 0) < 5000) throw new HttpError(429, 'Bitte kurz warten: höchstens 1 Nachricht alle 5 Sekunden.');
    lastMsg.set(key, now);
    return store.addChat({ worldId: id, channel, playerId: p.id, realm: p.realm, text, at: now });
  }));

  // ---------- rounds for cron jobs ----------
  async function tickAll() {
    let n = 0;
    for (const id of await store.runningWorldIds()) await withWorld(id, async () => { const row = await store.loadWorld(id); if (row && tick(row.data, MAP, Date.now())) { n++; await store.saveWorld(row.data); } });
    return n;
  }
  app.get('/api/cron/tick', wrap(async req => { if (!opts.cronKey || req.query.key !== opts.cronKey) throw new HttpError(403, 'Nein.'); return { worlds: await tickAll() }; }));
  // the client's bundle name tells open pages that a new version is out
  const clientVersion = (() => { try { return readFileSync(path.join(opts.clientDir ?? '', 'index.html'), 'utf8').match(/assets\/(index-[^"]+\.js)/)?.[1] ?? null; } catch { return null; } })();
  app.get('/api/health', (_req, res) => { res.set('Cache-Control', 'no-store'); res.json({ ok: true, modes: Object.keys(MODE), version: clientVersion }); });

  // ---------- client ----------
  if (opts.clientDir && existsSync(opts.clientDir)) {
    app.use(express.static(opts.clientDir, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(opts.clientDir!, 'index.html')));
  }
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Nicht gefunden.' }); });
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return; }
    console.error(err);
    res.status(500).json({ error: 'Interner Fehler. Bitte später nochmals versuchen.' });
  });
  return { app, tickAll };
}

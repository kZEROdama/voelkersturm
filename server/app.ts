import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { MAP } from '../shared/map';
import { addPlayer, allianceAction, applyOrder, cancelArmy, createWorld, startWorld, tick } from '../shared/engine';
import { viewFor } from '../shared/view';
import { MISSIONS, MODE, RETREAT_OPTIONS } from '../shared/rules';
import type { MissionType, Mode } from '../shared/rules';
import type { Order, World } from '../shared/types';
import type { Store } from './store';

const COOKIE = 'vs_session';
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

// very small login throttle: 10 attempts per 10 minutes per IP
const attempts = new Map<string, number[]>();
function throttle(ip: string) {
  const now = Date.now(); const list = (attempts.get(ip) || []).filter(t => now - t < 10 * 60_000);
  if (list.length >= 10) throw new HttpError(429, 'Zu viele Versuche. Bitte in 10 Minuten nochmals.');
  list.push(now); attempts.set(ip, list);
}

export function createApp(store: Store, opts: { secureCookies?: boolean; cronKey?: string; clientDir?: string } = {}) {
  const app = express();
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
      return { id: r.id, name: r.data.name, mode: r.data.mode, status: r.data.status, round: r.data.round, roundEndsAt: r.data.roundEndsAt, players: Object.values(r.data.players).map(p => p.realm), creator: r.creator === u.id, isPrivate: r.isPrivate, startCities: r.data.startCities, me: me ? { realm: me.realm, out: me.out, territories: Object.values(r.data.territories).filter(t => t.owner === me.id).length } : null };
    });
  }));
  app.post('/api/worlds', wrap(async req => {
    const u = await needUser(req);
    const name = String(req.body?.name ?? '').trim().slice(0, 40) || `Welt von ${u.name}`;
    const mode: Mode = req.body?.mode === 'fast' ? 'fast' : 'normal';
    const startCities = Math.min(7, Math.max(1, Number(req.body?.startCities) || 3));
    const realm = cleanRealm(req.body?.realm), mission = cleanMission(req.body?.mission);
    const w = await store.createWorld(name, mode, u.id, !!req.body?.isPrivate, id => createWorld(id, name, mode, randomInt(1, 2 ** 31 - 1), startCities, MAP));
    return withWorld(w.id, async () => {
      const p = addPlayer(w, u.id, realm, mission);
      if (typeof p === 'string') throw bad(p);
      await store.saveWorld(w); await store.addMember(w.id, u.id, p.id);
      return { id: w.id };
    });
  }));
  app.post('/api/worlds/:id/join', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    return withWorld(id, async () => {
      const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
      const p = addPlayer(row.data, u.id, cleanRealm(req.body?.realm), cleanMission(req.body?.mission));
      if (typeof p === 'string') throw bad(p);
      await store.saveWorld(row.data); await store.addMember(id, u.id, p.id);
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
      if (!p && row.isPrivate && row.data.status !== 'lobby') throw new HttpError(403, 'Diese Welt ist privat.');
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
  app.post('/api/worlds/:id/alliance', wrap(req => act(req, (w, pid) => allianceAction(w, pid, req.body))));

  // ---------- chat ----------
  app.get('/api/worlds/:id/chat', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
    const p = playerOf(row.data, u.id); if (!p) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
    const channel = String(req.query.channel || 'welt');
    if (channel !== 'welt' && channel !== p.alliance) throw new HttpError(403, 'Kein Zugang zu diesem Chat.');
    return store.chat(id, channel, Number(req.query.since) || 0);
  }));
  const lastMsg = new Map<string, number>();
  app.post('/api/worlds/:id/chat', wrap(async req => {
    const u = await needUser(req); const id = worldId(req);
    const row = await store.loadWorld(id); if (!row) throw new HttpError(404, 'Diese Welt gibt es nicht.');
    const p = playerOf(row.data, u.id); if (!p) throw new HttpError(403, 'Du spielst in dieser Welt nicht mit.');
    const channel = String(req.body?.channel || 'welt');
    if (channel !== 'welt' && channel !== p.alliance) throw new HttpError(403, 'Kein Zugang zu diesem Chat.');
    const text = String(req.body?.text ?? '').trim().slice(0, 500);
    if (!text) throw bad('Leere Nachricht.');
    const key = id + ':' + u.id; const now = Date.now();
    if (now - (lastMsg.get(key) || 0) < 3000) throw new HttpError(429, 'Bitte kurz warten: höchstens 1 Nachricht alle 3 Sekunden.');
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
  app.get('/api/health', (_req, res) => { res.json({ ok: true, modes: Object.keys(MODE) }); });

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

// Storage: MySQL in production (DB_HOST etc. set), in-memory for local development and tests.
import mysql from 'mysql2/promise';
import type { World } from '../shared/types';

export interface User { id: number; email: string; name: string; hash: string; created: number }
export interface ChatMsg { id: number; worldId: number; channel: string; playerId: string; realm: string; text: string; at: number }
export interface Friend { id: number; name: string; status: 'freund' | 'anfrage' | 'gesendet' }
export interface Invite { worldId: number; worldName: string; fromName: string; at: number }
export interface WorldRow { id: number; name: string; mode: string; status: string; creator: number; isPrivate: boolean; players: number; round: number; data: World }

export interface Store {
  init(): Promise<void>;
  createUser(email: string, name: string, hash: string): Promise<User>;
  userByEmail(email: string): Promise<User | null>;
  userById(id: number): Promise<User | null>;
  createSession(token: string, userId: number, expires: number): Promise<void>;
  sessionUser(token: string): Promise<number | null>;
  deleteSession(token: string): Promise<void>;
  createWorld(name: string, mode: string, creator: number, isPrivate: boolean, make: (id: number) => World): Promise<World>;
  loadWorld(id: number): Promise<WorldRow | null>;
  saveWorld(w: World): Promise<void>;
  listWorlds(userId: number): Promise<WorldRow[]>;
  runningWorldIds(): Promise<number[]>;
  addMember(worldId: number, userId: number, playerId: string): Promise<void>;
  addChat(m: Omit<ChatMsg, 'id'>): Promise<ChatMsg>;
  chat(worldId: number, channel: string, since: number): Promise<ChatMsg[]>;
  /** Friend request from → to. A request back in the other direction makes both friends. */
  requestFriend(from: number, to: number): Promise<'gesendet' | 'freund' | 'schon'>;
  removeFriend(a: number, b: number): Promise<void>;
  friends(userId: number): Promise<Friend[]>;
  invite(worldId: number, from: number, to: number): Promise<void>;
  invites(userId: number): Promise<Invite[]>;
  dropInvite(worldId: number, userId: number): Promise<void>;
  isInvited(worldId: number, userId: number): Promise<boolean>;
  removeMember(worldId: number, userId: number): Promise<void>;
  deleteWorld(worldId: number): Promise<void>;
}

const memberCount = (w: World) => Object.keys(w.players).length;

export class MemoryStore implements Store {
  users: User[] = []; sessions = new Map<string, { userId: number; expires: number }>(); worlds = new Map<number, { creator: number; isPrivate: boolean; json: string }>();
  members: { worldId: number; userId: number; playerId: string }[] = []; msgs: ChatMsg[] = [];
  lastWorld = 0;
  links: { from: number; to: number; accepted: boolean }[] = []; inv: { worldId: number; from: number; to: number; at: number }[] = [];
  async init() {}
  async createUser(email: string, name: string, hash: string) { const u = { id: this.users.length + 1, email, name, hash, created: Date.now() }; this.users.push(u); return u; }
  async userByEmail(email: string) { return this.users.find(u => u.email === email) ?? null; }
  async userById(id: number) { return this.users.find(u => u.id === id) ?? null; }
  async createSession(token: string, userId: number, expires: number) { this.sessions.set(token, { userId, expires }); }
  async sessionUser(token: string) { const s = this.sessions.get(token); return s && s.expires > Date.now() ? s.userId : null; }
  async deleteSession(token: string) { this.sessions.delete(token); }
  async createWorld(_name: string, _mode: string, creator: number, isPrivate: boolean, make: (id: number) => World) { const id = ++this.lastWorld; const w = make(id); this.worlds.set(id, { creator, isPrivate, json: JSON.stringify(w) }); return w; }
  async loadWorld(id: number) { const r = this.worlds.get(id); if (!r) return null; const data = JSON.parse(r.json) as World; return { id, name: data.name, mode: data.mode, status: data.status, creator: r.creator, isPrivate: r.isPrivate, players: memberCount(data), round: data.round, data }; }
  async saveWorld(w: World) { const r = this.worlds.get(w.id)!; r.json = JSON.stringify(w); }
  async listWorlds(userId: number) {
    const mine = new Set(this.members.filter(m => m.userId === userId).map(m => m.worldId));
    const out: WorldRow[] = [];
    for (const id of this.worlds.keys()) { const r = (await this.loadWorld(id))!; if (mine.has(id) || (r.status !== 'ended' && !r.isPrivate)) out.push(r); }
    return out;
  }
  async runningWorldIds() { return [...this.worlds.entries()].filter(([, r]) => JSON.parse(r.json).status === 'running').map(([id]) => id); }
  async addMember(worldId: number, userId: number, playerId: string) { this.members.push({ worldId, userId, playerId }); }
  async addChat(m: Omit<ChatMsg, 'id'>) { const msg = { ...m, id: this.msgs.length + 1 }; this.msgs.push(msg); return msg; }
  async chat(worldId: number, channel: string, since: number) { return this.msgs.filter(m => m.worldId === worldId && m.channel === channel && m.id > since).slice(-100); }
  private link(a: number, b: number) { return this.links.find(l => (l.from === a && l.to === b) || (l.from === b && l.to === a)); }
  async requestFriend(from: number, to: number) {
    const l = this.link(from, to);
    if (!l) { this.links.push({ from, to, accepted: false }); return 'gesendet' as const; }
    if (l.accepted || l.from === from) return 'schon' as const;
    l.accepted = true; return 'freund' as const;
  }
  async removeFriend(a: number, b: number) { this.links = this.links.filter(l => !((l.from === a && l.to === b) || (l.from === b && l.to === a))); }
  async friends(userId: number) {
    const out: Friend[] = [];
    for (const l of this.links) {
      if (l.from !== userId && l.to !== userId) continue;
      const other = l.from === userId ? l.to : l.from; const u = await this.userById(other); if (!u) continue;
      out.push({ id: u.id, name: u.name, status: l.accepted ? 'freund' : l.from === userId ? 'gesendet' : 'anfrage' });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  async invite(worldId: number, from: number, to: number) { if (!this.inv.some(i => i.worldId === worldId && i.to === to)) this.inv.push({ worldId, from, to, at: Date.now() }); }
  async invites(userId: number) {
    const out: Invite[] = [];
    for (const i of this.inv.filter(i => i.to === userId)) { const w = await this.loadWorld(i.worldId); const f = await this.userById(i.from); if (w && f && w.status === 'lobby') out.push({ worldId: i.worldId, worldName: w.name, fromName: f.name, at: i.at }); }
    return out;
  }
  async dropInvite(worldId: number, userId: number) { this.inv = this.inv.filter(i => !(i.worldId === worldId && i.to === userId)); }
  async isInvited(worldId: number, userId: number) { return this.inv.some(i => i.worldId === worldId && i.to === userId); }
  async removeMember(worldId: number, userId: number) { this.members = this.members.filter(m => !(m.worldId === worldId && m.userId === userId)); }
  async deleteWorld(worldId: number) {
    this.worlds.delete(worldId); this.members = this.members.filter(m => m.worldId !== worldId);
    this.inv = this.inv.filter(i => i.worldId !== worldId); this.msgs = this.msgs.filter(m => m.worldId !== worldId);
  }
}

export class MysqlStore implements Store {
  pool: mysql.Pool;
  constructor(cfg: mysql.PoolOptions) { this.pool = mysql.createPool({ ...cfg, connectionLimit: 5, charset: 'utf8mb4' }); }
  async init() {
    const q = (s: string) => this.pool.query({ sql: s });
    await q(`CREATE TABLE IF NOT EXISTS users (id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL UNIQUE, name VARCHAR(60) NOT NULL, hash VARCHAR(100) NOT NULL, created BIGINT NOT NULL) CHARACTER SET utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS sessions (token CHAR(64) PRIMARY KEY, user_id INT NOT NULL, expires BIGINT NOT NULL, INDEX(user_id)) CHARACTER SET utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS worlds (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(60) NOT NULL, mode VARCHAR(10) NOT NULL, status VARCHAR(10) NOT NULL, creator INT NOT NULL, is_private TINYINT NOT NULL, players INT NOT NULL DEFAULT 0, round INT NOT NULL DEFAULT 0, data LONGTEXT NOT NULL, updated BIGINT NOT NULL, INDEX(status)) CHARACTER SET utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS world_members (world_id INT NOT NULL, user_id INT NOT NULL, player_id VARCHAR(10) NOT NULL, PRIMARY KEY(world_id, user_id), INDEX(user_id)) CHARACTER SET utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS friends (user_a INT NOT NULL, user_b INT NOT NULL, requested_by INT NOT NULL, accepted TINYINT NOT NULL DEFAULT 0, created BIGINT NOT NULL, PRIMARY KEY(user_a, user_b), INDEX(user_b)) CHARACTER SET utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS invites (world_id INT NOT NULL, to_user INT NOT NULL, from_user INT NOT NULL, at BIGINT NOT NULL, PRIMARY KEY(world_id, to_user), INDEX(to_user)) CHARACTER SET utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS chat (id INT AUTO_INCREMENT PRIMARY KEY, world_id INT NOT NULL, channel VARCHAR(20) NOT NULL, player_id VARCHAR(10) NOT NULL, realm VARCHAR(60) NOT NULL, text VARCHAR(500) NOT NULL, at BIGINT NOT NULL, INDEX(world_id, channel, id)) CHARACTER SET utf8mb4`);
  }
  async createUser(email: string, name: string, hash: string) {
    const created = Date.now();
    const [r] = await this.pool.execute<mysql.ResultSetHeader>('INSERT INTO users (email, name, hash, created) VALUES (?, ?, ?, ?)', [email, name, hash, created]);
    return { id: r.insertId, email, name, hash, created };
  }
  private async user(where: 'email' | 'id', v: string | number) { const [rows] = await this.pool.execute<mysql.RowDataPacket[]>(where === 'email' ? 'SELECT * FROM users WHERE email = ?' : 'SELECT * FROM users WHERE id = ?', [v]); return rows[0] ? (rows[0] as User) : null; }
  userByEmail(email: string) { return this.user('email', email); }
  userById(id: number) { return this.user('id', id); }
  async createSession(token: string, userId: number, expires: number) { await this.pool.execute('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)', [token, userId, expires]); }
  async sessionUser(token: string) { const [rows] = await this.pool.execute<mysql.RowDataPacket[]>('SELECT user_id FROM sessions WHERE token = ? AND expires > ?', [token, Date.now()]); return rows[0]?.user_id ?? null; }
  async deleteSession(token: string) { await this.pool.execute('DELETE FROM sessions WHERE token = ?', [token]); }
  async createWorld(name: string, mode: string, creator: number, isPrivate: boolean, make: (id: number) => World) {
    const [r] = await this.pool.execute<mysql.ResultSetHeader>('INSERT INTO worlds (name, mode, status, creator, is_private, data, updated) VALUES (?, ?, ?, ?, ?, ?, ?)', [name, mode, 'lobby', creator, isPrivate ? 1 : 0, '{}', Date.now()]);
    const w = make(r.insertId); await this.saveWorld(w); return w;
  }
  async loadWorld(id: number) {
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>('SELECT * FROM worlds WHERE id = ?', [id]);
    const r = rows[0]; if (!r) return null;
    return { id: r.id, name: r.name, mode: r.mode, status: r.status, creator: r.creator, isPrivate: !!r.is_private, players: r.players, round: r.round, data: JSON.parse(r.data) as World };
  }
  async saveWorld(w: World) { await this.pool.execute('UPDATE worlds SET status = ?, players = ?, round = ?, data = ?, updated = ? WHERE id = ?', [w.status, memberCount(w), w.round, JSON.stringify(w), Date.now(), w.id]); }
  async listWorlds(userId: number) {
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>(`SELECT w.id FROM worlds w LEFT JOIN world_members m ON m.world_id = w.id AND m.user_id = ? WHERE m.user_id IS NOT NULL OR (w.status IN ('lobby', 'running') AND w.is_private = 0) ORDER BY w.id DESC LIMIT 50`, [userId]);
    const out: WorldRow[] = [];
    for (const r of rows) { const w = await this.loadWorld(r.id); if (w) out.push(w); }
    return out;
  }
  async runningWorldIds() { const [rows] = await this.pool.query<mysql.RowDataPacket[]>(`SELECT id FROM worlds WHERE status = 'running'`); return rows.map(r => r.id as number); }
  async addMember(worldId: number, userId: number, playerId: string) { await this.pool.execute('INSERT INTO world_members (world_id, user_id, player_id) VALUES (?, ?, ?)', [worldId, userId, playerId]); }
  async addChat(m: Omit<ChatMsg, 'id'>) {
    const [r] = await this.pool.execute<mysql.ResultSetHeader>('INSERT INTO chat (world_id, channel, player_id, realm, text, at) VALUES (?, ?, ?, ?, ?, ?)', [m.worldId, m.channel, m.playerId, m.realm, m.text, m.at]);
    return { ...m, id: r.insertId };
  }
  async chat(worldId: number, channel: string, since: number) {
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>('SELECT * FROM (SELECT * FROM chat WHERE world_id = ? AND channel = ? AND id > ? ORDER BY id DESC LIMIT 100) c ORDER BY id', [worldId, channel, since]);
    return rows.map(r => ({ id: r.id, worldId: r.world_id, channel: r.channel, playerId: r.player_id, realm: r.realm, text: r.text, at: Number(r.at) }));
  }
  // friendships are stored once per pair, smaller user id first
  async requestFriend(from: number, to: number) {
    const [a, b] = from < to ? [from, to] : [to, from];
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>('SELECT requested_by, accepted FROM friends WHERE user_a = ? AND user_b = ?', [a, b]);
    const r = rows[0];
    if (!r) { await this.pool.execute('INSERT INTO friends (user_a, user_b, requested_by, accepted, created) VALUES (?, ?, ?, 0, ?)', [a, b, from, Date.now()]); return 'gesendet' as const; }
    if (r.accepted || r.requested_by === from) return 'schon' as const;
    await this.pool.execute('UPDATE friends SET accepted = 1 WHERE user_a = ? AND user_b = ?', [a, b]); return 'freund' as const;
  }
  async removeFriend(x: number, y: number) { const [a, b] = x < y ? [x, y] : [y, x]; await this.pool.execute('DELETE FROM friends WHERE user_a = ? AND user_b = ?', [a, b]); }
  async friends(userId: number) {
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>(`SELECT u.id, u.name, f.accepted, f.requested_by FROM friends f JOIN users u ON u.id = IF(f.user_a = ?, f.user_b, f.user_a) WHERE f.user_a = ? OR f.user_b = ? ORDER BY u.name`, [userId, userId, userId]);
    return rows.map(r => ({ id: r.id as number, name: r.name as string, status: r.accepted ? 'freund' as const : r.requested_by === userId ? 'gesendet' as const : 'anfrage' as const }));
  }
  async invite(worldId: number, from: number, to: number) { await this.pool.execute('INSERT IGNORE INTO invites (world_id, to_user, from_user, at) VALUES (?, ?, ?, ?)', [worldId, to, from, Date.now()]); }
  async invites(userId: number) {
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>(`SELECT i.world_id, w.name AS world_name, u.name AS from_name, i.at FROM invites i JOIN worlds w ON w.id = i.world_id JOIN users u ON u.id = i.from_user WHERE i.to_user = ? AND w.status = 'lobby' ORDER BY i.at DESC LIMIT 30`, [userId]);
    return rows.map(r => ({ worldId: r.world_id as number, worldName: r.world_name as string, fromName: r.from_name as string, at: Number(r.at) }));
  }
  async dropInvite(worldId: number, userId: number) { await this.pool.execute('DELETE FROM invites WHERE world_id = ? AND to_user = ?', [worldId, userId]); }
  async isInvited(worldId: number, userId: number) { const [rows] = await this.pool.execute<mysql.RowDataPacket[]>('SELECT 1 FROM invites WHERE world_id = ? AND to_user = ?', [worldId, userId]); return rows.length > 0; }
  async removeMember(worldId: number, userId: number) { await this.pool.execute('DELETE FROM world_members WHERE world_id = ? AND user_id = ?', [worldId, userId]); }
  async deleteWorld(worldId: number) {
    for (const t of ['world_members', 'invites', 'chat']) await this.pool.execute(`DELETE FROM ${t} WHERE world_id = ?`, [worldId]);
    await this.pool.execute('DELETE FROM worlds WHERE id = ?', [worldId]);
  }
}

export function makeStore(): Store {
  const e = process.env;
  if (e.DB_HOST && e.DB_NAME) return new MysqlStore({ host: e.DB_HOST, port: Number(e.DB_PORT || 3306), user: e.DB_USER, password: e.DB_PASSWORD, database: e.DB_NAME });
  console.warn('[store] keine Datenbank konfiguriert (DB_HOST, DB_NAME …): Daten liegen nur im Arbeitsspeicher.');
  return new MemoryStore();
}

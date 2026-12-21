// Storage: MySQL in production (DB_HOST etc. set), in-memory for local development and tests.
import mysql from 'mysql2/promise';
import type { World } from '../shared/types';

export interface User { id: number; email: string; name: string; hash: string; created: number }
export interface ChatMsg { id: number; worldId: number; channel: string; playerId: string; realm: string; text: string; at: number }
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
}

const memberCount = (w: World) => Object.keys(w.players).length;

export class MemoryStore implements Store {
  users: User[] = []; sessions = new Map<string, { userId: number; expires: number }>(); worlds = new Map<number, { creator: number; isPrivate: boolean; json: string }>();
  members: { worldId: number; userId: number; playerId: string }[] = []; msgs: ChatMsg[] = [];
  async init() {}
  async createUser(email: string, name: string, hash: string) { const u = { id: this.users.length + 1, email, name, hash, created: Date.now() }; this.users.push(u); return u; }
  async userByEmail(email: string) { return this.users.find(u => u.email === email) ?? null; }
  async userById(id: number) { return this.users.find(u => u.id === id) ?? null; }
  async createSession(token: string, userId: number, expires: number) { this.sessions.set(token, { userId, expires }); }
  async sessionUser(token: string) { const s = this.sessions.get(token); return s && s.expires > Date.now() ? s.userId : null; }
  async deleteSession(token: string) { this.sessions.delete(token); }
  async createWorld(_name: string, _mode: string, creator: number, isPrivate: boolean, make: (id: number) => World) { const id = this.worlds.size + 1; const w = make(id); this.worlds.set(id, { creator, isPrivate, json: JSON.stringify(w) }); return w; }
  async loadWorld(id: number) { const r = this.worlds.get(id); if (!r) return null; const data = JSON.parse(r.json) as World; return { id, name: data.name, mode: data.mode, status: data.status, creator: r.creator, isPrivate: r.isPrivate, players: memberCount(data), round: data.round, data }; }
  async saveWorld(w: World) { const r = this.worlds.get(w.id)!; r.json = JSON.stringify(w); }
  async listWorlds(userId: number) {
    const mine = new Set(this.members.filter(m => m.userId === userId).map(m => m.worldId));
    const out: WorldRow[] = [];
    for (const id of this.worlds.keys()) { const r = (await this.loadWorld(id))!; if (mine.has(id) || (r.status === 'lobby' && !r.isPrivate)) out.push(r); }
    return out;
  }
  async runningWorldIds() { return [...this.worlds.entries()].filter(([, r]) => JSON.parse(r.json).status === 'running').map(([id]) => id); }
  async addMember(worldId: number, userId: number, playerId: string) { this.members.push({ worldId, userId, playerId }); }
  async addChat(m: Omit<ChatMsg, 'id'>) { const msg = { ...m, id: this.msgs.length + 1 }; this.msgs.push(msg); return msg; }
  async chat(worldId: number, channel: string, since: number) { return this.msgs.filter(m => m.worldId === worldId && m.channel === channel && m.id > since).slice(-100); }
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
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>(`SELECT w.id FROM worlds w LEFT JOIN world_members m ON m.world_id = w.id AND m.user_id = ? WHERE m.user_id IS NOT NULL OR (w.status = 'lobby' AND w.is_private = 0) ORDER BY w.id DESC LIMIT 50`, [userId]);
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
}

export function makeStore(): Store {
  const e = process.env;
  if (e.DB_HOST && e.DB_NAME) return new MysqlStore({ host: e.DB_HOST, port: Number(e.DB_PORT || 3306), user: e.DB_USER, password: e.DB_PASSWORD, database: e.DB_NAME });
  console.warn('[store] keine Datenbank konfiguriert (DB_HOST, DB_NAME …): Daten liegen nur im Arbeitsspeicher.');
  return new MemoryStore();
}

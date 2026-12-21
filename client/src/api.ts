import type { WorldView } from '../../shared/view';

export type View = WorldView & { creator: boolean; serverTime: number };
export interface Me { id: number; name: string; email: string }
export interface WorldItem { id: number; name: string; mode: 'normal' | 'fast'; status: 'lobby' | 'running' | 'ended'; round: number; roundEndsAt: number; players: string[]; creator: boolean; canDelete: boolean; others: number; isPrivate: boolean; startCities: number; me: null | { realm: string; out: boolean; territories: number } }
export interface ChatMsg { id: number; playerId: string; realm: string; text: string; at: number }

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let data: unknown = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw new ApiError(r.status, (data as { error?: string })?.error || 'Verbindung fehlgeschlagen.');
  return data as T;
}
export interface Friend { id: number; name: string; status: 'freund' | 'anfrage' | 'gesendet' }
export interface Invite { worldId: number; worldName: string; fromName: string; at: number }
export interface FriendsData { code: string; friends: Friend[]; invites: Invite[] }

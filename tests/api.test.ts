import { describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app';
import { MemoryStore, MysqlStore } from '../server/store';
import type { Store } from '../server/store';

async function server(make: () => Store) {
  const store = make(); await store.init();
  const { app } = createApp(store);
  const s = app.listen(0);
  await new Promise(r => s.once('listening', r));
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const client = () => {
    let jar = '';
    return async (method: string, url: string, body?: unknown) => {
      const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: jar }, body: body ? JSON.stringify(body) : undefined });
      const c = r.headers.get('set-cookie'); if (c) jar = c.split(';')[0];
      return { status: r.status, body: await r.json() };
    };
  };
  return { s, client };
}

const e = process.env;
const stores: [string, () => Store][] = [['memory', () => new MemoryStore()]];
if (e.TEST_DB_HOST) stores.push(['mysql', () => new MysqlStore({ host: e.TEST_DB_HOST, port: Number(e.TEST_DB_PORT || 3306), user: e.TEST_DB_USER, password: e.TEST_DB_PASSWORD, database: e.TEST_DB_NAME })]);

describe.each(stores)('api with %s store', (_name, make) => {
  it('runs a small game end to end', async () => {
    const { s, client } = await server(make);
    const tag = Date.now().toString(36);
    const a = client(), b = client();
    expect((await a('POST', '/api/register', { email: `a${tag}@test.ch`, name: 'Anna', password: 'geheim12345' })).status).toBe(200);
    expect((await b('POST', '/api/register', { email: `b${tag}@test.ch`, name: 'Beat', password: 'geheim12345' })).status).toBe(200);
    expect((await a('POST', '/api/register', { email: `a${tag}@test.ch`, name: 'Anna', password: 'geheim12345' })).status).toBe(400);
    const w = await a('POST', '/api/worlds', { name: 'Testwelt', mode: 'fast', realm: 'Königreich Aurelia', mission: 'land', startCities: 3 });
    expect(w.status).toBe(200);
    const id = w.body.id;
    expect((await b('GET', '/api/worlds')).body.map((x: { id: number }) => x.id)).toContain(id);
    expect((await b('POST', `/api/worlds/${id}/join`, { realm: 'Haus Nordwind', mission: 'kontinente' })).status).toBe(200);
    expect((await b('POST', `/api/worlds/${id}/start`)).status).toBe(403);
    expect((await a('POST', `/api/worlds/${id}/start`)).status).toBe(200);
    const v = (await a('GET', `/api/worlds/${id}`)).body;
    expect(v.world.status).toBe('running');
    expect(v.me.realm).toBe('Königreich Aurelia');
    expect(v.players[1].mission).toBeNull(); // missions stay secret
    const cap = v.me.capital;
    const r = await a('POST', `/api/worlds/${id}/order`, { type: 'recruit', at: cap, unit: 'nah', n: 20 });
    expect(r.status).toBe(200);
    expect((await a('POST', `/api/worlds/${id}/order`, { type: 'recruit', at: 'nowhere', unit: 'nah', n: 20 })).status).toBe(400);
    await a('POST', `/api/worlds/${id}/ready`, { ready: true });
    const r2 = await b('POST', `/api/worlds/${id}/ready`, { ready: true });
    expect(r2.body.view.world.round).toBe(2);
    expect((await a('POST', `/api/worlds/${id}/chat`, { channel: 'welt', text: 'Hallo zusammen' })).status).toBe(200);
    expect((await b('GET', `/api/worlds/${id}/chat?channel=welt`)).body[0].text).toBe('Hallo zusammen');
    expect((await client()('GET', `/api/worlds/${id}`)).status).toBe(401);
    s.close();
  });

  it('friends, invitations and a game against the computer', async () => {
    const { s, client } = await server(make);
    const tag = Date.now().toString(36) + 'f';
    const a = client(), b = client();
    const ra = (await a('POST', '/api/register', { email: `a${tag}@test.ch`, name: 'Anna', password: 'geheim12345' })).body;
    const rb = (await b('POST', '/api/register', { email: `b${tag}@test.ch`, name: 'Beat', password: 'geheim12345' })).body;
    expect((await a('GET', '/api/friends')).body.code).toBe(`Anna#${ra.id}`);
    expect((await a('POST', '/api/friends', { code: `Falsch#${rb.id}` })).status).toBe(400);
    expect((await a('POST', '/api/friends', { code: `Beat#${rb.id}` })).body.text).toMatch(/Anfrage/);
    expect((await b('GET', '/api/friends')).body.friends[0]).toMatchObject({ id: ra.id, status: 'anfrage' });
    expect((await b('POST', '/api/friends', { code: `a${tag}@test.ch` })).body.text).toMatch(/Freunde/);
    expect((await a('GET', '/api/friends')).body.friends[0]).toMatchObject({ id: rb.id, status: 'freund' });
    // invite to a private world with one computer
    const id = (await a('POST', '/api/worlds', { name: 'Privat', mode: 'fast', realm: 'Königreich Aurelia', mission: 'land', computers: 1, isPrivate: true })).body.id;
    expect((await a('POST', `/api/worlds/${id}/invite`, { userId: rb.id })).status).toBe(200);
    const inv = (await b('GET', '/api/friends')).body.invites;
    expect(inv[0]).toMatchObject({ worldId: id, fromName: 'Anna' });
    expect((await b('POST', `/api/worlds/${id}/computer`, { mission: 'land' })).status).toBe(403);
    expect((await a('POST', `/api/worlds/${id}/computer`, { mission: 'staedte' })).status).toBe(200);
    expect((await b('POST', `/api/worlds/${id}/join`, { realm: 'Haus Nordwind', mission: 'kontinente' })).status).toBe(200);
    expect((await b('GET', '/api/friends')).body.invites).toHaveLength(0);
    let v = (await a('GET', `/api/worlds/${id}`)).body;
    expect(v.players.filter((p: { cpu: boolean }) => p.cpu)).toHaveLength(2);
    const cpu = v.players.find((p: { cpu: boolean }) => p.cpu).id;
    expect((await a('POST', `/api/worlds/${id}/computer/remove`, { player: cpu })).status).toBe(200);
    expect((await a('POST', `/api/worlds/${id}/start`)).status).toBe(200);
    // the computer is ready, the round ends when both people are
    await a('POST', `/api/worlds/${id}/ready`, { ready: true });
    v = (await b('POST', `/api/worlds/${id}/ready`, { ready: true })).body.view;
    expect(v.world.round).toBe(2);
    // alone against the computer
    const solo = (await a('POST', '/api/worlds', { mode: 'normal', realm: 'Solo', mission: 'land', computers: 2 })).body.id;
    expect((await a('POST', `/api/worlds/${solo}/start`)).status).toBe(200);
    v = (await a('POST', `/api/worlds/${solo}/ready`, { ready: true })).body.view;
    expect(v.world.round).toBe(2);
    s.close();
  });

  it('invites by e-mail, leaves and deletes worlds', async () => {
    const { s, client } = await server(make);
    const tag = Date.now().toString(36) + 'l';
    const a = client(), b = client();
    await a('POST', '/api/register', { email: `a${tag}@test.ch`, name: 'Anna', password: 'geheim12345' });
    const rb = (await b('POST', '/api/register', { email: `b${tag}@test.ch`, name: 'Beat', password: 'geheim12345' })).body;
    const id = (await a('POST', '/api/worlds', { mode: 'fast', realm: 'Aurelia', mission: 'land' })).body.id;
    const none = (await a('POST', `/api/worlds/${id}/invite-email`, { email: `niemand${tag}@test.ch` })).body;
    expect(none.noAccount).toBe(true);
    expect((await a('POST', `/api/worlds/${id}/invite-email`, { email: `B${tag}@test.ch` })).body.text).toMatch(/Beat ist eingeladen und hat eine Freundschaftsanfrage/);
    expect((await b('GET', '/api/friends')).body.invites[0].worldId).toBe(id);
    expect((await b('GET', '/api/friends')).body.friends[0]).toMatchObject({ status: 'anfrage' });
    await b('POST', `/api/worlds/${id}/join`, { realm: 'Nordwind', mission: 'land' });
    // the founder cannot leave before the start, others can
    expect((await a('POST', `/api/worlds/${id}/leave`)).status).toBe(400);
    expect((await b('POST', `/api/worlds/${id}/leave`)).status).toBe(200);
    expect((await a('GET', `/api/worlds/${id}`)).body.players).toHaveLength(1);
    // running world: Beat gives up, his land becomes neutral, Anna wins as the last one
    await b('POST', `/api/worlds/${id}/join`, { realm: 'Nordwind', mission: 'land' });
    await a('POST', `/api/worlds/${id}/start`);
    let list = (await a('GET', '/api/worlds')).body.find((w: { id: number }) => w.id === id);
    expect(list.canDelete).toBe(true);
    expect(list.others).toBe(1);
    // giving up inside the world: Beat stays as a spectator
    expect((await b('POST', `/api/worlds/${id}/surrender`)).status).toBe(200);
    expect((await b('POST', `/api/worlds/${id}/surrender`)).status).toBe(400);
    expect((await b('GET', `/api/worlds/${id}`)).body.me.out).toBe(true);
    expect((await b('POST', `/api/worlds/${id}/leave`)).status).toBe(200);
    expect((await b('GET', '/api/worlds')).body.some((w: { id: number }) => w.id === id)).toBe(false);
    const v = (await a('GET', `/api/worlds/${id}`)).body;
    expect(v.world.status).toBe('ended');
    expect(Object.values(v.territories).some((t: any) => t.owner === v.players[1].id)).toBe(false);
    list = (await a('GET', '/api/worlds')).body.find((w: { id: number }) => w.id === id);
    expect(list.canDelete).toBe(true);
    expect((await b('POST', `/api/worlds/${id}/delete`)).status).toBe(403);
    expect((await a('POST', `/api/worlds/${id}/delete`)).status).toBe(200);
    expect((await a('GET', `/api/worlds/${id}`)).status).toBe(404);
    expect(rb.id).toBeGreaterThan(0);
    s.close();
  });

  it('joins a running world later, public by link and private only with an invitation', async () => {
    const { s, client } = await server(make);
    const tag = Date.now().toString(36) + 'j';
    const a = client(), b = client(), c = client();
    await a('POST', '/api/register', { email: `a${tag}@test.ch`, name: 'Anna', password: 'geheim12345' });
    await b('POST', '/api/register', { email: `b${tag}@test.ch`, name: 'Beat', password: 'geheim12345' });
    await c('POST', '/api/register', { email: `c${tag}@test.ch`, name: 'Cleo', password: 'geheim12345' });
    const pub = (await a('POST', '/api/worlds', { mode: 'fast', realm: 'Aurelia', mission: 'land', computers: 1 })).body.id;
    await a('POST', `/api/worlds/${pub}/start`);
    expect((await b('GET', '/api/worlds')).body.some((w: { id: number; status: string }) => w.id === pub && w.status === 'running')).toBe(true);
    const r = await b('POST', `/api/worlds/${pub}/join`, { realm: 'Nordwind', mission: 'land' });
    expect(r.status).toBe(200);
    const v = (await b('GET', `/api/worlds/${pub}`)).body;
    expect(v.me.capital).toBeTruthy();
    expect(v.territories[v.me.capital].owner).toBe(v.me.id);
    const priv = (await a('POST', '/api/worlds', { mode: 'fast', realm: 'Aurelia', mission: 'land', computers: 1, isPrivate: true })).body.id;
    await a('POST', `/api/worlds/${priv}/start`);
    expect((await c('POST', `/api/worlds/${priv}/join`, { realm: 'Cleo', mission: 'land' })).status).toBe(403);
    await a('POST', '/api/friends', { code: `c${tag}@test.ch` }); await c('POST', '/api/friends', { code: `a${tag}@test.ch` });
    const cid = (await a('GET', '/api/friends')).body.friends[0].id;
    expect((await a('POST', `/api/worlds/${priv}/invite`, { userId: cid })).status).toBe(200);
    expect((await c('POST', `/api/worlds/${priv}/join`, { realm: 'Cleo', mission: 'land' })).status).toBe(200);
    s.close();
  });
});

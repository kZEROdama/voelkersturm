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
});

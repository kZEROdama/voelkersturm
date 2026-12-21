// Builds the game map from Natural Earth 110m countries (public domain).
// Output: shared/map-data.json (rules data, no geometry) and client/public/map.geo.json (geometry for drawing).
// Run: node scripts/build-map.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { NAMES_DE } from './names-de.mjs';

const SKIP = new Set(['Antarctica', 'Fr. S. Antarctic Lands']);
const src = JSON.parse(readFileSync(new URL('../data/world110.json', import.meta.url)));
const feats = src.features.filter(f => !SKIP.has(f.properties.n));

const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const polys = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const R = 6371;
const rad = d => (d * Math.PI) / 180;
function km(a, b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function ringArea(r) { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s / 2; }
function ringCentroid(r) {
  let a = 0, x = 0, y = 0;
  for (let i = 0; i < r.length - 1; i++) { const f = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; a += f; x += (r[i][0] + r[i + 1][0]) * f; y += (r[i][1] + r[i + 1][1]) * f; }
  return a === 0 ? r[0] : [x / (3 * a), y / (3 * a)];
}

const MOUNTAIN = new Set(['Switzerland', 'Austria', 'Nepal', 'Bhutan', 'Afghanistan', 'Tajikistan', 'Kyrgyzstan', 'Bolivia', 'Peru', 'Ecuador', 'Armenia', 'Georgia',
  'Lesotho', 'Iran', 'Chile', 'Slovenia', 'Montenegro', 'Kosovo', 'Bosnia and Herz.', 'Albania', 'Macedonia', 'Ethiopia', 'Eritrea', 'Rwanda', 'Burundi', 'Yemen',
  'Norway', 'Iceland', 'Greenland', 'Mongolia', 'Pakistan', 'Japan', 'Taiwan', 'Papua New Guinea', 'New Zealand', 'Guatemala', 'Honduras', 'Colombia', 'Turkey', 'Lebanon']);
const FOREST = new Set(['Brazil', 'Congo', 'Dem. Rep. Congo', 'Gabon', 'Canada', 'Finland', 'Sweden', 'Russia', 'Indonesia', 'Malaysia', 'Guyana', 'Suriname',
  'Venezuela', 'Cameroon', 'Laos', 'Myanmar', 'Latvia', 'Estonia', 'Belarus', 'Lithuania', 'Central African Rep.', 'Eq. Guinea', 'Liberia', 'Sierra Leone',
  'Cambodia', 'Vietnam', 'Brunei', 'Solomon Is.', 'Vanuatu', 'Belize', 'Nicaragua', 'Costa Rica', 'Panama', 'Czechia', 'Slovakia', 'Germany', 'Poland',
  "Côte d'Ivoire", 'Ghana', 'Uganda', 'Angola', 'Zambia', 'Philippines', 'Sri Lanka', 'Paraguay']);
const DESERT = new Set(['Algeria', 'Libya', 'Egypt', 'Mali', 'Niger', 'Chad', 'Mauritania', 'Sudan', 'Saudi Arabia', 'Oman', 'United Arab Emirates', 'Qatar', 'Kuwait',
  'Iraq', 'Jordan', 'W. Sahara', 'Namibia', 'Botswana', 'Turkmenistan', 'Uzbekistan', 'Kazakhstan', 'Somalia', 'Somaliland', 'Djibouti', 'Australia', 'Syria']);

function continentOf(n, c) {
  const [lon, lat] = c;
  const EU = ['Russia', 'Iceland', 'Turkey', 'Cyprus', 'N. Cyprus', 'Georgia', 'Armenia', 'Azerbaijan', 'Kazakhstan', 'Greenland'];
  if (n === 'Greenland') return 'nordamerika';
  if (n === 'Kazakhstan') return 'asien';
  if (EU.includes(n)) return n === 'Russia' || n === 'Iceland' ? 'europa' : 'asien';
  if (['Egypt', 'Madagascar'].includes(n)) return 'afrika';
  if (['New Caledonia', 'New Zealand', 'Fiji', 'Vanuatu', 'Solomon Is.', 'Papua New Guinea', 'Australia', 'Timor-Leste'].includes(n)) return 'ozeanien';
  if (['Falkland Is.'].includes(n)) return 'suedamerika';
  if (lon < -30) return lat > 12.5 || ['Panama', 'Costa Rica', 'Nicaragua', 'Honduras', 'El Salvador', 'Guatemala', 'Belize', 'Trinidad and Tobago'].includes(n) && n !== 'Trinidad and Tobago' ? 'nordamerika' : 'suedamerika';
  if (lat > 35 && lon < 40) return 'europa';
  if (lat < 37 && lon < 52 && lat > -40 && !(lon > 34 && lat > 12)) return 'afrika';
  return 'asien';
}

// deterministic pseudo random from a string
function rng(seed) { let h = 2166136261; for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }; }

const RES = ['holz', 'stein', 'eisen', 'getreide', 'nahrung', 'pferde', 'gold'];
function weights(n, terrain, coastal, desert, lat) {
  const r = rng(n);
  const w = { holz: 10, stein: 10, eisen: 8, getreide: 14, nahrung: 12, pferde: 8, gold: 5 };
  if (terrain === 'wald') { w.holz += 30; w.nahrung += 6; }
  if (terrain === 'gebirge') { w.stein += 22; w.eisen += 18; w.getreide -= 6; }
  if (terrain === 'ebene') { w.getreide += 18; w.pferde += 10; }
  if (desert) { w.gold += 18; w.stein += 8; w.getreide -= 8; w.holz -= 5; w.pferde += 4; }
  if (coastal) w.nahrung += 10;
  if (Math.abs(lat) > 55) { w.holz += 6; w.getreide -= 6; w.eisen += 4; }
  for (const k of RES) w[k] = Math.max(3, w[k] + Math.round((r() - 0.5) * 10));
  const sum = RES.reduce((s, k) => s + w[k], 0);
  const out = {}; let acc = 0;
  RES.forEach((k, i) => { out[k] = i === RES.length - 1 ? 100 - acc : Math.round((w[k] / sum) * 100); acc += out[k]; });
  return out;
}

// territories
const T = feats.map(f => {
  const ps = polys(f.geometry);
  const big = ps.reduce((a, p) => (Math.abs(ringArea(p[0])) > Math.abs(ringArea(a[0])) ? p : a));
  const en = f.properties.n;
  const center = ringCentroid(big[0]).map(v => Math.round(v * 100) / 100);
  // overseas parts on another continent (French Guiana) do not count for borders
  const home = en === 'France' ? ps.filter(p => p[0][0][0] > -30) : ps;
  const verts = home.flatMap(p => p[0]);
  const bbox = verts.reduce((b, v) => [Math.min(b[0], v[0]), Math.min(b[1], v[1]), Math.max(b[2], v[2]), Math.max(b[3], v[3])], [180, 90, -180, -90]);
  const area = ps.reduce((s, p) => s + Math.abs(ringArea(p[0])) * Math.cos(rad(center[1])), 0);
  return { en, id: slug(en), name: NAMES_DE[en] || en, center, verts, bbox, area, geometry: f.geometry };
});

// land neighbours: shared (rounded) vertices
const key = v => v[0].toFixed(3) + ',' + v[1].toFixed(3);
const owners = new Map();
T.forEach((t, i) => new Set(t.verts.map(key)).forEach(k => { if (!owners.has(k)) owners.set(k, new Set()); owners.get(k).add(i); }));
const land = T.map(() => new Set());
const sharedCount = T.map(() => 0);
for (const set of owners.values()) if (set.size > 1) { const a = [...set]; a.forEach(i => { sharedCount[i]++; a.forEach(j => j !== i && land[i].add(j)); }); }

// coastline = vertices not shared with another territory
T.forEach(t => { t.coast = t.verts.filter(v => owners.get(key(v)).size === 1); });
const isCoastal = t => t.coast.length >= Math.max(3, t.verts.length * 0.05);
// sea neighbours: closest coastline vertices below 450 km
function minDist(a, b) {
  let best = Infinity;
  const pad = 6;
  if (!isCoastal(a) || !isCoastal(b)) return Infinity;
  if (a.bbox[0] - pad > b.bbox[2] || b.bbox[0] - pad > a.bbox[2] || a.bbox[1] - pad > b.bbox[3] || b.bbox[1] - pad > a.bbox[3]) return Infinity;
  const sa = a.coast, sb = b.coast;
  for (const p of sa) for (const q of sb) { const d = km(p, q); if (d < best) best = d; }
  return best;
}
const sea = T.map(() => new Set());
const dist = new Map();
for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
  if (land[i].has(j)) continue;
  const d = minDist(T[i], T[j]);
  if (d < 450) { sea[i].add(j); sea[j].add(i); dist.set(i + ',' + j, d); }
}
// make the whole map connected by linking the closest pair between components
function components() {
  const comp = new Array(T.length).fill(-1); let c = 0;
  for (let s = 0; s < T.length; s++) { if (comp[s] >= 0) continue; const st = [s]; comp[s] = c; while (st.length) { const x = st.pop(); for (const y of [...land[x], ...sea[x]]) if (comp[y] < 0) { comp[y] = c; st.push(y); } } c++; }
  return { comp, c };
}
for (let guard = 0; guard < 50; guard++) {
  const { comp, c } = components();
  if (c === 1) break;
  // connect component 0 with its nearest other component (by centre distance, then vertex distance)
  let best = [Infinity, -1, -1];
  for (let i = 0; i < T.length; i++) if (comp[i] === 0) for (let j = 0; j < T.length; j++) if (comp[j] !== 0) {
    const d0 = km(T[i].center, T[j].center); if (d0 > best[0] + 3000) continue;
    const d = Math.min(d0, minDistLoose(T[i], T[j])); if (d < best[0]) best = [d, i, j];
  }
  sea[best[1]].add(best[2]); sea[best[2]].add(best[1]);
}
function minDistLoose(a, b) { let best = Infinity; const sa = a.coast.length ? a.coast : a.verts, sb = b.coast.length ? b.coast : b.verts; for (const p of sa) for (const q of sb) { const d = km(p, q); if (d < best) best = d; } return best; }

const out = T.map((t, i) => {
  const coastal = isCoastal(t);
  const terrain = MOUNTAIN.has(t.en) ? 'gebirge' : FOREST.has(t.en) ? 'wald' : 'ebene';
  const continent = continentOf(t.en, t.center);
  // harbour site: the coastline point closest to the centre (overseas parts excluded)
  const near = t.coast.filter(v => km(v, t.center) < 3000).sort((a, b) => km(a, t.center) - km(b, t.center))[0];
  const port = coastal && near ? near.map(v => Math.round(v * 100) / 100) : null;
  return {
    id: t.id, name: t.name, en: t.en, continent, center: t.center, terrain, coastal, port,
    size: Math.max(1, Math.min(5, Math.round(Math.log10(t.area + 1) * 2))),
    weights: weights(t.en, terrain, coastal, DESERT.has(t.en), t.center[1]),
    land: [...land[i]].map(j => T[j].id).sort(),
    sea: [...sea[i]].map(j => T[j].id).sort()
  };
});

const counts = out.reduce((m, t) => ((m[t.continent] = (m[t.continent] || 0) + 1), m), {});
writeFileSync(new URL('../shared/map-data.json', import.meta.url), JSON.stringify({ source: 'Natural Earth 1:110m (public domain)', territories: out }));
const round = g => JSON.parse(JSON.stringify(g, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)));
writeFileSync(new URL('../client/public/map.geo.json', import.meta.url), JSON.stringify({ type: 'FeatureCollection', features: T.map(t => ({ type: 'Feature', id: t.id, properties: {}, geometry: round(t.geometry) })) }));
console.log(out.length, 'territories', counts, 'isolated after fix:', out.filter(t => !t.land.length && !t.sea.length).map(t => t.en));

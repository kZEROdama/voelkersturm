// Sea routes between all harbours: they stay on the water, go between islands and take the shortest way.
// A 0.5° raster of Natural Earth 110m land, a few narrow straits carved in, Dijkstra from every port,
// then "string pulling" so the line runs straight wherever the open sea allows.
// Output: shared/sea-routes.json (km between ports, used by the rules) and client/public/sea-routes.json (lines to draw).
// Run: node scripts/build-sea.mjs (after build-map.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import { geoInterpolate, geoDistance } from 'd3-geo';

const STEP = 0.5, LAT0 = -80, LAT1 = 84;
const NX = Math.round(360 / STEP), NY = Math.round((LAT1 - LAT0) / STEP);
const world = JSON.parse(readFileSync(new URL('../data/world110.json', import.meta.url)));
const map = JSON.parse(readFileSync(new URL('../shared/map-data.json', import.meta.url))).territories;

const lonOf = x => -180 + (x + 0.5) * STEP, latOf = y => LAT0 + (y + 0.5) * STEP;
const cellOf = (lon, lat) => [((Math.floor((lon + 180) / STEP) % NX) + NX) % NX, Math.max(0, Math.min(NY - 1, Math.floor((lat - LAT0) / STEP)))];

// 1. land raster: scanline fill of every polygon (even-odd, so lakes in a polygon stay open)
const land = new Uint8Array(NX * NY);
// rings that cross the date line are unwrapped (every point within 180° of the one before) and filled modulo 360°
const unwrap = r => { const o = [r[0].slice()]; for (let k = 1; k < r.length; k++) { let lon = r[k][0]; const pl = o[k - 1][0]; while (lon - pl > 180) lon -= 360; while (pl - lon > 180) lon += 360; o.push([lon, r[k][1]]); } return o; };
const polys = world.features.flatMap(f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(rings => rings.map(unwrap));
for (const rings of polys) {
  let lo = Infinity, hi = -Infinity; for (const r of rings) for (const [, la] of r) { lo = Math.min(lo, la); hi = Math.max(hi, la); }
  for (let y = Math.max(0, Math.floor((lo - LAT0) / STEP)); y < NY && latOf(y) <= hi; y++) {
    const lat = latOf(y), xs = [];
    for (const r of rings) for (let k = 0; k < r.length - 1; k++) {
      const [x1, y1] = r[k], [x2, y2] = r[k + 1];
      if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + (lat - y1) / (y2 - y1) * (x2 - x1));
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil((xs[k] + 180) / STEP - 0.5); -180 + (x + 0.5) * STEP <= xs[k + 1]; x++) land[y * NX + (((x % NX) + NX) % NX)] = 1;
  }
}
// 2. narrow straits that the coarse raster closes
const STRAITS = [
  [[-7, 35.95], [-5.6, 35.95], [-4.5, 36.1]],                                  // Gibraltar
  [[25.8, 40.0], [26.6, 40.3], [27.5, 40.7], [28.8, 41.0], [29.1, 41.3], [29.4, 41.6]], // Dardanelles, Marmara, Bosporus
  [[10.8, 57.6], [11.6, 56.6], [12.6, 55.9], [12.8, 55.3], [13.6, 55.0]],      // Kattegat, Øresund
  [[-5, 49.6], [0, 50.3], [1.5, 50.95], [2.2, 51.3], [3.2, 51.8]],             // English Channel, Dover
  [[43.0, 13.2], [43.4, 12.6], [43.8, 12.1]],                                  // Bab-el-Mandeb
  [[55.8, 26.6], [56.5, 26.3], [57.2, 25.6]],                                  // Hormuz
  [[97.5, 6.5], [100.0, 3.5], [102.5, 1.6], [104.2, 1.2], [104.8, 1.4]],       // Malacca, Singapore
  [[36.3, 45.5], [36.6, 45.2], [36.9, 45.0]],                                  // Kerch
  [[105.6, -5.7], [105.9, -6.1]],                                              // Sunda
  [[140.5, 41.5], [140.9, 41.6]],                                              // Tsugaru
  [[-70, -52.9], [-68.5, -52.5]],                                              // Magellan
];
for (const line of STRAITS) for (let i = 1; i < line.length; i++) {
  const ip = geoInterpolate(line[i - 1], line[i]), n = 40;
  for (let k = 0; k <= n; k++) { const [x, y] = cellOf(...ip(k / n)); land[y * NX + x] = 0; }
}
const sea = i => land[i] === 0;
console.log('land cells', land.reduce((a, v) => a + v, 0), 'of', NX * NY);
if (process.env.SEA_DEBUG) { let o = ''; for (let y = NY - 1; y >= 0; y -= 4) { let r = ''; for (let x = 0; x < NX; x += 3) r += land[y * NX + x] ? '#' : '.'; o += r + '\n'; } console.log(o); process.exit(0); }

// 3. every port to its nearest sea cell
const ports = map.filter(t => t.port);
const start = {};
for (const t of ports) {
  const [cx, cy] = cellOf(...t.port);
  let best = null, bd = Infinity;
  for (let r = 0; r <= 6 && !best; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = (cx + dx + NX) % NX, y = cy + dy; if (y < 0 || y >= NY) continue;
    const i = y * NX + x; if (!sea(i)) continue;
    const d = geoDistance(t.port, [lonOf(x), latOf(y)]); if (d < bd) { bd = d; best = i; }
  }
  start[t.id] = best;
}

// 4. Dijkstra from every port (8 neighbours, longitude wraps), costs per row from the latitude
const KM = STEP * 111.195;
const hCost = Float64Array.from({ length: NY }, (_, y) => KM * Math.cos(latOf(y) * Math.PI / 180));
function dijkstra(src) {
  const N = NX * NY, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  let hk = new Float64Array(1 << 16), hv = new Int32Array(1 << 16), n = 0;
  const push = (k, v) => { if (n === hk.length) { const a = new Float64Array(n * 2); a.set(hk); hk = a; const b = new Int32Array(n * 2); b.set(hv); hv = b; } let i = n++; while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
  const pop = () => { const v = hv[0], k = hk[0]; const lk = hk[--n], lv = hv[n]; let i = 0; for (;;) { const l = 2 * i + 1; if (l >= n) break; const m = l + 1 < n && hk[l + 1] < hk[l] ? l + 1 : l; if (hk[m] >= lk) break; hk[i] = hk[m]; hv[i] = hv[m]; i = m; } hk[i] = lk; hv[i] = lv; return [k, v]; };
  dist[src] = 0; push(0, src);
  while (n) {
    const [d, i] = pop(); if (d > dist[i]) continue;
    const x = i % NX, y = (i - x) / NX;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy; if (ny < 0 || ny >= NY) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = (x + dx + NX) % NX, j = ny * NX + nx; if (land[j]) continue;
        if (dx && dy && land[y * NX + nx] && land[ny * NX + x]) continue; // no squeezing through a land corner
        const h = (hCost[y] + hCost[ny]) / 2, c = dx && dy ? Math.hypot(h, KM) : dx ? h : KM;
        const nd = d + c; if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push(nd, j); }
      }
    }
  }
  return { dist, prev };
}
const R = 6371;

// 5. straight wherever the open sea allows
const clear = (a, b, endA, endB) => {
  const ip = geoInterpolate(a, b), km = geoDistance(a, b) * R, n = Math.max(2, Math.ceil(km / 20));
  for (let k = 1; k < n; k++) {
    const p = ip(k / n);
    if (geoDistance(p, endA) * R < 40 || geoDistance(p, endB) * R < 40) continue; // harbours sit on the coast
    const [x, y] = cellOf(...p); if (!sea(y * NX + x)) return false;
  }
  return true;
};
function pull(pts) {
  const out = [pts[0]], A = pts[0], B = pts[pts.length - 1], last = pts.length - 1;
  let i = 0;
  while (i < last) {
    // gallop forward while the straight line stays on the water, then narrow down
    let good = i + 1, step = 1;
    while (good + step <= last && clear(pts[i], pts[good + step], A, B)) { good += step; step *= 2; }
    let bad = Math.min(last + 1, good + step);
    while (bad - good > 1) { const mid = (good + bad) >> 1; if (mid <= last && clear(pts[i], pts[mid], A, B)) good = mid; else bad = mid; }
    out.push(pts[good]); i = good;
  }
  return out;
}
const lenKm = pts => pts.slice(1).reduce((s, p, k) => s + geoDistance(pts[k], p) * R, 0);
const r2 = v => Math.round(v * 100) / 100;

const ids = ports.map(t => t.id);
const km = ids.map(() => ids.map(() => -1));
const lines = {};
for (let a = 0; a < ids.length; a++) {
  const sa = start[ids[a]]; if (sa == null) continue;
  const { dist, prev } = dijkstra(sa);
  for (let b = a + 1; b < ids.length; b++) {
    const sb = start[ids[b]]; if (sb == null || dist[sb] === Infinity) continue;
    const cells = []; for (let c = sb; c !== -1; c = prev[c]) cells.push(c);
    cells.reverse();
    const pts = [ports[a].port, ...cells.map(c => [lonOf(c % NX), latOf(Math.floor(c / NX))]), ports[b].port];
    const line = pull(pts).map(p => [r2(p[0]), r2(p[1])]);
    km[a][b] = km[b][a] = Math.round(lenKm(line));
    lines[ids[a] + '|' + ids[b]] = line;
  }
  km[a][a] = 0;
  process.stdout.write('.');
}
writeFileSync(new URL('../shared/sea-routes.json', import.meta.url), JSON.stringify({ source: 'Natural Earth 1:110m, 0.5° sea raster', ids, km }));
writeFileSync(new URL('../client/public/sea-routes.json', import.meta.url), JSON.stringify(lines));
const unreachable = ids.filter((id, a) => km[a].filter(v => v > 0).length < 3);
console.log(`\n${ids.length} harbours, ${Object.keys(lines).length} routes. Few or no routes: ${unreachable.join(', ') || 'none'}`);

// Builds dev/land.json (land outlines and country borders) from Natural Earth 1:50m as packaged in the npm module world-atlas.
// Usage, in a scratch folder: npm i world-atlas topojson-client topojson-simplify && node mkland.mjs 0.6 0.5 (writes land.json to the current folder).
import fs from 'fs';
import * as tc from 'topojson-client';
import * as ts from 'topojson-simplify';
const W = +process.argv[2] || 0.02, MINA = +process.argv[3] || 0.6;
let topo = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-50m.json', 'utf8'));
topo = ts.presimplify(topo, ts.sphericalTriangleArea);
topo = ts.simplify(topo, ts.quantile(topo, W) );
const land = { geometry: tc.merge(topo, topo.objects.countries.geometries) };
const mesh = tc.mesh(topo, topo.objects.countries, (a, b) => a !== b);
const q = (v) => Math.round(v * 10);
function clean(ring, closed) { const o = []; for (const p of ring) { const x = q(p[0]), y = q(p[1]); const n = o.length; if (n && o[n - 2] === x && o[n - 1] === y) continue; o.push(x, y); } return o; }
function bboxA(r) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); b = Math.max(b, r[i]); c = Math.min(c, r[i + 1]); d = Math.max(d, r[i + 1]); } return (b - a) * (d - c) / 100; }
// Rings that cross the antimeridian are stored unsplit: unwrap the longitudes and cut the ring at 180° (Sutherland–Hodgman), so that flat maps and the land mask stay correct.
function unwrap(r) { const o = [r[0]]; let off = 0; for (let i = 1; i < r.length; i++) { const d = r[i][0] - r[i - 1][0]; if (d > 180) off -= 360; else if (d < -180) off += 360; o.push([r[i][0] + off, r[i][1]]); } return o; }
function clipX(r, X, keepLess) { const o = []; const inside = (p) => keepLess ? p[0] <= X : p[0] >= X; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], ia = inside(a), ib = inside(b); if (ia) o.push(a); if (ia !== ib) { const t = (X - a[0]) / (b[0] - a[0]); o.push([X, a[1] + t * (b[1] - a[1])]); } } return o; }
function splitRing(r) { const u = unwrap(r); let mn = 1e9, mx = -1e9; for (const p of u) { mn = Math.min(mn, p[0]); mx = Math.max(mx, p[0]); } if (mx <= 180 && mn >= -180) return [u];
  const X = mx > 180 ? 180 : -180, A = clipX(u, X, true), B = clipX(u, X, false), sh = mx > 180 ? -360 : 360;
  const main = mx > 180 ? A : B, rest = (mx > 180 ? B : A).map((p) => [p[0] + sh, p[1]]); return [main, rest].filter((q) => q.length >= 4).map((q) => { q.push(q[0]); return q; }); }
const rings = [];
const polys = land.geometry.type === 'MultiPolygon' ? land.geometry.coordinates : [land.geometry.coordinates];
for (const poly0 of polys) for (const part of splitRing(poly0[0])) { const poly = [part].concat(part === poly0[0] || splitRing(poly0[0]).length === 1 ? poly0.slice(1) : []); const outer = clean(poly[0]); if (outer.length < 8 || bboxA(outer) < MINA) continue; rings.push(outer); for (const h of poly.slice(1)) { const r = clean(h); if (r.length >= 8 && bboxA(r) >= MINA * 2) rings.push(r); } }
const lines = []; for (const l of mesh.coordinates) { let cur = [l[0]]; for (let i = 1; i < l.length; i++) { if (Math.abs(l[i][0] - l[i - 1][0]) > 180) { lines.push(cur); cur = []; } cur.push(l[i]); } lines.push(cur); }
for (let i = lines.length - 1; i >= 0; i--) { lines[i] = clean(lines[i]); if (lines[i].length < 4) lines.splice(i, 1); }
const delta = (r) => { const o = [r[0], r[1]]; for (let i = 2; i < r.length; i += 2) o.push(r[i] - r[i - 2], r[i + 1] - r[i - 1]); return o; };
const out = { l: rings.map(delta), b: lines.map(delta) };
const s = JSON.stringify(out);
fs.writeFileSync('land.json', s);
const n = (a) => a.reduce((t, r) => t + r.length / 2, 0);
let jumps = 0; for (const r of rings) for (let i = 2; i < r.length; i += 2) if (Math.abs(r[i] - r[i - 2]) > 1800) jumps++;
console.log('jumps', jumps, 'quantile', W, 'rings', rings.length, 'pts', n(rings), 'borders', lines.length, 'pts', n(lines), 'bytes', s.length);

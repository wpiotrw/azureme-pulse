// Map of Azure regions for a notification e-mail: a PNG drawn without external libraries.
// Land contours come from dev/land.json (Natural Earth, public domain). Regions with a deviation are numbered circles,
// the numbers match the table under the map; other regions inside the frame are small green dots.
import { deflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

let LAND = null;
function land() {
  if (LAND) return LAND;
  const d = JSON.parse(readFileSync(new URL('../dev/land.json', import.meta.url), 'utf8'));
  LAND = d.l.map((r) => { const o = [[r[0] / 10, r[1] / 10]]; let x = r[0]; let y = r[1]; for (let i = 2; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; });
  return LAND;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i += 1) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); }
export function encodePng(rgb, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// 5x7 digits, one string per digit, rows top to bottom.
const DIG = ['01110100011001110101110011000101110', '00100011000010000100001000010001110', '01110100010000100010001000100011111', '11110000010000101110000010000111110', '00010001100101010010111110001000010', '11111100001111000001000011000101110', '00110010001000011110100011000101110', '11111000010001000100010000100001000', '01110100011000101110100011000101110', '01110100011000101111000010001001100'];
const COLORS = { crit: [185, 28, 28], warn: [180, 83, 9], info: [29, 78, 216], ok: [21, 128, 61], att: [109, 40, 217] };

const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) { const a = poly[i]; const b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const TINT = { crit: [248, 196, 196], warn: [250, 215, 170], info: [196, 215, 250], att: [221, 207, 250] };

// marks: [{ lat, lon, level, n }]; others: [{ lat, lon }]; areas: [{ b: [west, south, east, north], p?, c?, level }] are tinted on land.
// Returns { png, w, h } (pixels are 2x for sharp display; show at w/2).
export function regionMap(marks, others = [], width = 560, areas = [], opts = {}) {
  const pts = marks.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lon));
  const boxes = areas.filter((a) => Array.isArray(a.b) && a.b.length === 4);
  if (!pts.length && !boxes.length && !opts.world) return null;
  const lons = pts.map((p) => p.lon).concat(boxes.flatMap((a) => [a.b[0], a.b[2]])); const lats = pts.map((p) => p.lat).concat(boxes.flatMap((a) => [a.b[1], a.b[3]]));
  let x0 = Math.min(...lons); let x1 = Math.max(...lons); let y0 = Math.min(...lats); let y1 = Math.max(...lats);
  const world = !!opts.world || x1 - x0 > 150;
  if (world) { x0 = -170; x1 = 180; y0 = -55; y1 = 75; } else {
    const k = boxes.length ? 0.08 : 0.25; const mx = Math.max(boxes.length ? 4 : 14, (x1 - x0) * k); const my = Math.max(boxes.length ? 3 : 9, (y1 - y0) * k); x0 -= mx; x1 += mx; y0 -= my; y1 += my;
    const need = (x1 - x0) / 2.1; if (y1 - y0 < need) { const c = (y0 + y1) / 2; y0 = c - need / 2; y1 = c + need / 2; }
    const needX = (y1 - y0) * 1.5; if (x1 - x0 < needX) { const c = (x0 + x1) / 2; x0 = c - needX / 2; x1 = c + needX / 2; }
    y0 = Math.max(-85, y0); y1 = Math.min(85, y1);
  }
  const W = width * 2; const midLat = ((y0 + y1) / 2) * Math.PI / 180; const kx = W / (x1 - x0); const ky = world ? kx * 1.35 : kx / Math.max(0.35, Math.cos(midLat));
  const H = Math.max(200, Math.min(W, Math.round((y1 - y0) * ky)));
  const X = (lon) => (lon - x0) * kx; const Y = (lat) => (y1 - lat) * (H / (y1 - y0));
  const buf = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i += 1) { buf[i * 3] = 234; buf[i * 3 + 1] = 241; buf[i * 3 + 2] = 248; }
  // Land: even-odd scanline fill over all rings at once (holes and islands come out right).
  const mask = new Uint8Array(W * H);
  const edges = [];
  for (const ring of land()) {
    let hit = false; for (const p of ring) if (p[0] >= x0 - 30 && p[0] <= x1 + 30 && p[1] >= y0 - 20 && p[1] <= y1 + 20) { hit = true; break; }
    if (!hit) continue;
    for (let i = 0; i < ring.length; i += 1) { const a = ring[i]; const b = ring[(i + 1) % ring.length]; const ay = Y(a[1]); const by = Y(b[1]); if (ay === by) continue; edges.push(ay < by ? [X(a[0]), ay, X(b[0]), by] : [X(b[0]), by, X(a[0]), ay]); }
  }
  for (let y = 0; y < H; y += 1) {
    const sy = y + 0.5; const xs = [];
    for (const e of edges) if (sy >= e[1] && sy < e[3]) xs.push(e[0] + ((sy - e[1]) / (e[3] - e[1])) * (e[2] - e[0]));
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) { const a = Math.max(0, Math.ceil(xs[k] - 0.5)); const b = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5)); for (let x = a; x <= b; x += 1) mask[y * W + x] = 1; }
  }
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    if (!mask[y * W + x]) continue;
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1 ? false : !(mask[y * W + x - 1] && mask[y * W + x + 1] && mask[(y - 1) * W + x] && mask[(y + 1) * W + x] && mask[(y - 2 < 0 ? 0 : y - 2) * W + x] && mask[y * W + (x + 2 >= W ? W - 1 : x + 2)]);
    const o = (y * W + x) * 3; if (edge) { buf[o] = 148; buf[o + 1] = 163; buf[o + 2] = 184; continue; }
    let col = null;
    if (boxes.length) { const lon = x0 + (x + 0.5) / kx; const lat = y1 - ((y + 0.5) * (y1 - y0)) / H;
      for (const a of boxes) { const inside = a.p ? inPoly(a.p, lon, lat) : lon >= a.b[0] && lon <= a.b[2] && lat >= a.b[1] && lat <= a.b[3] && (!a.c || inPoly(a.c, lon, lat)); if (inside) { col = TINT[a.level] || TINT.warn; break; } } }
    if (col) { buf[o] = col[0]; buf[o + 1] = col[1]; buf[o + 2] = col[2]; } else { buf[o] = 255; buf[o + 1] = 255; buf[o + 2] = 255; }
  }
  const px = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 3; buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; };
  const disc = (cx, cy, r, c) => { for (let y = Math.floor(cy - r); y <= cy + r; y += 1) for (let x = Math.floor(cx - r); x <= cx + r; x += 1) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) px(x, y, c); };
  for (const o of others) { if (!Number.isFinite(o.lat) || o.lon < x0 || o.lon > x1 || o.lat < y0 || o.lat > y1) continue; disc(X(o.lon), Y(o.lat), 12, [255, 255, 255]); disc(X(o.lon), Y(o.lat), 9, COLORS.ok); }
  // Numbered circles; a circle too close to an earlier one is moved aside so that the numbers stay readable.
  const placed = [];
  for (const m of pts) {
    let cx = X(m.lon); let cy = Y(m.lat);
    for (let tries = 0; tries < 12 && placed.some((p) => (p[0] - cx) ** 2 + (p[1] - cy) ** 2 < 62 * 62); tries += 1) { cx += tries % 3 === 2 ? -70 : 46; cy += tries % 2 ? 36 : -36; }
    const col = COLORS[m.level] || COLORS.warn;
    if (m.small) { disc(X(m.lon), Y(m.lat), 14, [255, 255, 255]); disc(X(m.lon), Y(m.lat), 11, col); continue; }
    placed.push([cx, cy]);
    px(0, 0, [234, 241, 248]); cx = Math.max(34, Math.min(W - 34, cx)); cy = Math.max(34, Math.min(H - 34, cy)); disc(cx, cy, 32, [255, 255, 255]); disc(cx, cy, 28, col);
    const s = String(m.n); const sc = s.length > 1 ? 4 : 5; const tw = s.length * 6 * sc - sc; let ox = Math.round(cx - tw / 2); const oy = Math.round(cy - (7 * sc) / 2);
    for (const ch of s) { const g = DIG[Number(ch)] || DIG[0]; for (let r = 0; r < 7; r += 1) for (let c = 0; c < 5; c += 1) if (g[r * 5 + c] === '1') for (let a = 0; a < sc; a += 1) for (let b = 0; b < sc; b += 1) px(ox + c * sc + b, oy + r * sc + a, [255, 255, 255]); ox += 6 * sc; }
  }
  return { png: encodePng(buf, W, H), w: W, h: H };
}

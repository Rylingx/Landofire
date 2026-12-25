import { hex } from '../utils/GeometryBuilder.js';
import { hash2 } from '../utils/math.js';
import { surfaceOffset, CURB_HEIGHT } from './City.js';

const WARM = [0xffd27a, 0xffe6b0, 0xfff4dc, 0xffb75e, 0x9fc6ff].map(hex);   // last one: TV glow
// About a third of the windows are lit, the rest of the city is asleep.
export function litWindow(g, side, p, a, b, ya, yb, key, i, fl) {
  const k = hash2(Math.floor(key) + i * 13, fl * 7 + side.charCodeAt(0), 91);
  if (k > 0.36) return;
  g.glow.faceQuad(side, p + (side === 'e' || side === 's' ? 0.05 : -0.05), a, b, ya, yb, WARM[Math.floor(k * 997) % WARM.length]);
}

// Soft circle of light under a street lamp (additive, fades to black at the rim).
export function lightPool(pool, x, z, radius = 6.5, height = (px, pz) => surfaceOffset(px, pz) + CURB_HEIGHT + 0.03) {
  const at = (px, pz) => [px, height(px, pz), pz];
  const c = [0.55, 0.4, 0.18], rim = [0, 0, 0], N = 12;
  for (let s = 0; s < N; s++) {
    const a = s / N * Math.PI * 2, b = (s + 1) / N * Math.PI * 2;
    pool.p.push(...at(x, z), ...at(x + Math.cos(b) * radius, z + Math.sin(b) * radius), ...at(x + Math.cos(a) * radius, z + Math.sin(a) * radius));
    pool.n.push(0, 1, 0, 0, 1, 0, 0, 1, 0); pool.c.push(...c, ...rim, ...rim);
  }
}

// Neon shop sign above a ground-floor window.
const SIGNS = [0xff2d95, 0x22e5ff, 0xffe135, 0x49ff6a, 0xff5a36].map(hex);
export function shopSign(g, side, p, a, b, y, key, i) {
  const k = hash2(Math.floor(key) + i * 7, side.charCodeAt(0), 133), out = side === 'e' || side === 's' ? 0.07 : -0.07;
  if (k < 0.55) g.glow.faceQuad(side, p + out, a + 0.2, b - 0.2, y + 0.08, y + 0.5, SIGNS[Math.floor(k * 997) % SIGNS.length]);
}

// Lighting for the other landmarks. Neon groups pulse in turn, so the Ferris wheel appears to spin.
export function decorate(g, b, ox, oz) {
  const x = ox + b.x, z = oz + b.z, Y = CURB_HEIGHT, warm = hex(0xffb347);
  const ring = (layer, y, rx, rz, col, t = 0.6) => layer.box(x - rx, y, z - rz, x + rx, y + t, z + rz, col);
  if (b.kind === 'ferris') {
    for (let s = 0; s < 36; s++) {
      const at = (k, r) => [x + Math.cos(k / 36 * Math.PI * 2) * r, Y + b.hub + Math.sin(k / 36 * Math.PI * 2) * r, z];
      const col = SIGNS[s % SIGNS.length];
      g.neon[s % 3].beam(at(s, b.r), at(s + 1, b.r), 0.5, col);
      if (s % 3 === 0) g.neon[(s / 3) % 3].beam(at(0, 0), at(s, b.r), 0.2, col);
    }
  } else if (b.kind === 'tv') {
    for (let i = 1; i <= 9; i++) ring(g.neon[i % 3], Y + i * 10, 3.6, 3.6, i % 2 ? hex(0x22e5ff) : hex(0xff2d95), 0.8);
  } else if (b.kind === 'maiden') {
    for (const k of [0.08, 0.5, 0.96]) for (let s = 0; s < 24; s++) {
      const at = (i) => [x + Math.cos(i / 24 * Math.PI * 2) * (b.r + 0.25), Y + b.h * k, z + Math.sin(i / 24 * Math.PI * 2) * (b.r + 0.25)];
      g.glow.beam(at(s), at(s + 1), 0.35, warm);
    }
  } else if (b.kind === 'gate') {
    for (const sx of [-1, 1]) g.glow.box(x + sx * (b.depth / 2 + 0.1) - 0.08, Y + b.colH, z - b.width / 2, x + sx * (b.depth / 2 + 0.1) + 0.08, Y + b.colH + 0.35, z + b.width / 2, warm);
  }
}

// Stars and a moon on a dome around the player.
export function skyDome(R = 600) {
  const p = [], n = [], c = [];
  const dot = (az, el, size, col) => { const s = size * R / 220;
    const d = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
    const u = [Math.cos(az) * s, 0, -Math.sin(az) * s], v = [-Math.sin(el) * Math.sin(az) * s, Math.cos(el) * s, -Math.sin(el) * Math.cos(az) * s];
    const at = (i, j) => [0, 1, 2].map((k) => d[k] * R + u[k] * i + v[k] * j);
    p.push(...at(-1, 0), ...at(0, -1), ...at(1, 0), ...at(-1, 0), ...at(1, 0), ...at(0, 1));
    for (let i = 0; i < 6; i++) { n.push(-d[0], -d[1], -d[2]); c.push(...col); }
  };
  for (let i = 0; i < 450; i++) { const b = 0.4 + 0.6 * hash2(i, 3, 7); dot(hash2(i, 1, 7) * 6.283, 0.06 + hash2(i, 2, 7) * 1.3, 0.25 + 0.4 * hash2(i, 4, 7), [b, b, b]); }
  for (let k = 0; k < 8; k++) dot(2.6, 0.6, 7 - k * 0.15, [0.16 + k * 0.015, 0.17 + k * 0.015, 0.2 + k * 0.012]);   // moon
  return { positions: new Float32Array(p), normals: new Float32Array(n), colors: new Float32Array(c) };
}

// Garland along the sea wall: sagging strings of bulbs between 4 m posts.
export function garland(g, x0, x1, z) {
  for (let x = x0; x < x1; x += 0.8) {
    const k = ((x - x0) % 4) / 4, y = 2.7 - Math.sin(k * Math.PI) * 0.45;
    g.glow.box(x - 0.06, y, z - 0.06, x + 0.06, y + 0.12, z + 0.06, SIGNS[2]);
    if (k < 0.05) g.box(x - 0.05, 1.1, z - 0.05, x + 0.05, 2.75, z + 0.05, [0.17, 0.19, 0.21]);
  }
}
// Fairy lights around a tree crown.
export function treeLights(g, x, y, z, s) {
  const col = SIGNS[Math.floor(hash2(Math.floor(x), Math.floor(z), 5) * SIGNS.length)];
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4, h = 4.4 + (i / 14) * 3.6, r = 2.8 * s * Math.sin(0.5 + (i / 14) * 2.1);
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, py = y + h * s;
    g.glow.box(px - 0.07, py, pz - 0.07, px + 0.07, py + 0.14, pz + 0.07, col);
  }
}

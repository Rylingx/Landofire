import { hash2 } from '../utils/math.js';
import { surfaceOffset, dipAt, chunkLayout, CURB_HEIGHT, WORLD } from './City.js';

// Small zig-zag cracks on the carriageway (visual only), chunk-local placement, deterministic.
export function addCracks(g, cx, cz) {
  const l = chunkLayout(cx, cz), H = WORLD.HALF, ox = cx * WORLD.S, oz = cz * WORLD.S, col = [0.07, 0.07, 0.08];
  const roads = [[-H, l.x0, l.z0, l.z1], [l.x1, H, l.z0, l.z1], [l.x0, l.x1, -H, l.z0], [l.x0, l.x1, l.z1, H]];
  roads.forEach(([x0, x1, z0, z1], k) => {
    if (x1 - x0 < 3 || z1 - z0 < 3) return;
    for (let i = 0; i < 12; i++) {
      const r = (n) => hash2(cx * 97 + i, cz * 89 + k, n);
      let x = ox + x0 + 1 + r(1) * (x1 - x0 - 2), z = oz + z0 + 1 + r(2) * (z1 - z0 - 2), a = r(3) * 6.283;
      for (let s = 0; s < 6; s++) {
        a += (r(4 + s) - 0.5) * 1.8;
        const nx = x + Math.cos(a) * 0.45, nz = z + Math.sin(a) * 0.45, wx = -Math.sin(a) * 0.018, wz = Math.cos(a) * 0.018;
        g.quad([x - wx, 0.028, z - wz], [x + wx, 0.028, z + wz], [nx + wx, 0.028, nz + wz], [nx - wx, 0.028, nz - wz], [0, 1, 0], col);
        if (s === 2) {                                           // side branch
          const bx = x + Math.cos(a + 1.1) * 0.6, bz = z + Math.sin(a + 1.1) * 0.6;
          g.quad([x - wx, 0.028, z - wz], [x + wx, 0.028, z + wz], [bx + wx * 0.4, 0.028, bz + wz * 0.4], [bx - wx * 0.4, 0.028, bz - wz * 0.4], [0, 1, 0], col);
        }
        x = nx; z = nz;
      }
    }
  });
}

// Pavement detail: paving-slab joints, kerb stones and a few broken slabs.
export function addSidewalkDetail(g, cx, cz) {
  const l = chunkLayout(cx, cz), ox = cx * WORLD.S, oz = cz * WORLD.S, y = CURB_HEIGHT + 0.008, W = 2;
  const x0 = ox + l.x0, x1 = ox + l.x1, z0 = oz + l.z0, z1 = oz + l.z1, joint = [0.3, 0.29, 0.27], stone = [0.62, 0.61, 0.58];
  g.top(x0, z0, x1, z0 + 0.22, y, stone); g.top(x0, z1 - 0.22, x1, z1, y, stone);
  g.top(x0, z0, x0 + 0.22, z1, y, stone); g.top(x1 - 0.22, z0, x1, z1, y, stone);
  for (let x = x0 + 2.4; x < x1 - 1; x += 2.4) { g.top(x, z0 + 0.22, x + 0.04, z0 + W, y, joint); g.top(x, z1 - W, x + 0.04, z1 - 0.22, y, joint); }
  for (let z = z0 + 2.4; z < z1 - 1; z += 2.4) { g.top(x0 + 0.22, z, x0 + W, z + 0.04, y, joint); g.top(x1 - W, z, x1 - 0.22, z + 0.04, y, joint); }
  for (let i = 0; i < 10; i++) {
    const r = (n) => hash2(cx * 41 + i, cz * 37, n + 60), along = x0 + 2 + r(1) * (x1 - x0 - 5), side = r(2) < 0.5 ? z0 + 0.4 : z1 - 1.8;
    g.top(along, side, along + 0.5 + r(3), side + 0.4 + r(4) * 0.9, y + 0.002, [0.38, 0.36, 0.33]);
  }
}

// Bends finished flat city geometry onto the relief. Long triangles are split at edge midpoints
// (neighbours split the same shared edge, so no cracks open between them).
export function drape(g, lod) {
  const P = g.p, N = g.n, C = g.c, p = [], n = [], c = [];
  const len = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const emit = (v, nrm, col, max) => {
    // split decision depends on the edge alone, so neighbours always agree; fine only near dips
    const needs = (a, b) => { const d = len(a, b); return d > max || (max < 7 && d > 2.5 && [0.25, 0.5, 0.75].some((t) => dipAt(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t) > 0)) ? d : 0; };
    let k = 0, best = 0;
    for (let i = 0; i < 3; i++) { const d = needs(v[i], v[(i + 1) % 3]); if (d > best) { best = d; k = i; } }
    if (best > 0) {
      const a = v[k], b = v[(k + 1) % 3], o = v[(k + 2) % 3], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      emit([a, m, o], nrm, col, max); emit([m, b, o], nrm, col, max);
      return;
    }
    const w = v.map((q) => [q[0], q[1] + surfaceOffset(q[0], q[2]), q[2]]);
    let nn = nrm, cc = col;
    if (nrm[1] > 0.9) {
      const ux = w[1][0] - w[0][0], uy = w[1][1] - w[0][1], uz = w[1][2] - w[0][2], vx = w[2][0] - w[0][0], vy = w[2][1] - w[0][1], vz = w[2][2] - w[0][2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
      if (l > 1e-9) nn = [x / l, y / l, z / l];
      if (v[0][1] < 0.1) { const f = 1 - 0.3 * dipAt((v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3); cc = col.map((q) => q * f); }
    }
    for (const q of w) { p.push(...q); n.push(...nn); c.push(...cc); }
  };
  for (let i = 0; i < P.length; i += 9) {
    const v = [0, 3, 6].map((j) => [P[i + j], P[i + j + 1], P[i + j + 2]]);
    const low = v.every((q) => q[1] < 0.3);
    emit(v, [N[i], N[i + 1], N[i + 2]], [C[i], C[i + 1], C[i + 2]], low ? 6 : 14);
  }
  g.p = p; g.n = n; g.c = c;
}

// Buildings stay level (never sheared): each one gets a single base height and a foundation.
export function anchors(data, ox, oz) {
  return data.buildings.filter((b) => b.kind !== 'wall').map((b) => {
    const hs = [];
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) hs.push(surfaceOffset(ox + b.x - b.w / 2 + b.w * i / 4, oz + b.z - b.d / 2 + b.d * j / 4));
    const hi = Math.max(...hs), lo = Math.min(...hs);
    const y = b.kind === 'gate' ? hi : (hi + surfaceOffset(ox + b.x, oz + b.z)) / 2;
    // towers get their own footings so the park between them stays natural ground
    const parts = b.towers ? b.towers.map((t) => ({ x0: t.x - t.rx, x1: t.x + t.rx, z0: t.z - t.rz, z1: t.z + t.rz })) : null;
    return { b, y, parts, depth: y - lo + 0.4, x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 };
  });
}
export const anchorAt = (list, x, z) => list.find((a) => (a.parts || [a]).some((r) => x >= r.x0 - 0.6 && x <= r.x1 + 0.6 && z >= r.z0 - 0.6 && z <= r.z1 + 0.6));
export const propCentre = (p) => p.kind === 'box' ? [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2] : p.kind === 'beam' ? [p.a[0], p.a[2]]
  : p.kind === 'quad' ? (p.side === 'n' || p.side === 's' ? [(p.a + p.b) / 2, p.plane] : [p.plane, (p.a + p.b) / 2]) : [p.x, p.z];
export function lift(g, from, dy, marks) {
  if (marks) [g.glow, ...g.neon].forEach((layer, k) => { for (let i = marks[k] + 1; i < layer.p.length; i += 3) layer.p[i] += dy; }); for (let i = from + 1; i < g.p.length; i += 3) g.p[i] += dy; }

// Manhole covers and repaired asphalt patches (visual only).
export function addRoadWear(g, cx, cz) {
  const l = chunkLayout(cx, cz), H = WORLD.HALF, ox = cx * WORLD.S, oz = cz * WORLD.S;
  [[l.x1, H, l.z0, l.z1, 0], [l.x0, l.x1, l.z1, H, 1]].forEach(([x0, x1, z0, z1, k]) => {
    if (x1 - x0 < 3 || z1 - z0 < 3) return;
    for (let i = 0; i < 6; i++) {
      const r = (n) => hash2(cx * 53 + i, cz * 61 + k, n + 20);
      const x = ox + x0 + 1 + r(1) * (x1 - x0 - 2), z = oz + z0 + 1 + r(2) * (z1 - z0 - 2);
      if (i < 3) { const w = 0.6 + r(3) * 1.4, d = 0.6 + r(4) * 1.4; g.top(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0.012, [0.17, 0.18, 0.19]); }
      else for (let s = 0; s < 8; s++) {
        const a = s * Math.PI / 4, b = a + Math.PI / 4;
        g._tri([x, 0.03, z], [x + Math.cos(b) * 0.42, 0.03, z + Math.sin(b) * 0.42], [x + Math.cos(a) * 0.42, 0.03, z + Math.sin(a) * 0.42], [0, 1, 0], [0.13, 0.12, 0.11]);
      }
    }
  });
}

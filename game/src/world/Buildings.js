import { litWindow, shopSign, decorate } from './NightLights.js';
import { hex, shade, mix } from '../utils/GeometryBuilder.js';
import { hash2 } from '../utils/math.js';
import { CURB_HEIGHT as CURB } from './City.js';
import { streetParts } from './StreetFurniture.js';

// Pure geometry: turns the plain-data building / prop specs made by WorldData into triangles.
// Everything is written into one GeometryBuilder (one merged mesh per chunk).
// lod 0 = full detail (windows, cornices, rooftop gear); lod 1 = simple coloured massing.

const SIDES = ['e', 'w', 's', 'n'];
const CURTAIN = [0.78, 0.74, 0.62];

export function drawBuilding(g, b, ox, oz, lod) {
  switch (b.kind) {
    case 'ferris': decorate(g, b, ox, oz); return drawFerris(g, b, ox, oz, lod);
    case 'tv': decorate(g, b, ox, oz); return drawTvTower(g, b, ox, oz, lod);
    case 'maiden': decorate(g, b, ox, oz); return drawMaiden(g, b, ox, oz, lod);
    case 'gate': decorate(g, b, ox, oz); return drawGate(g, b, ox, oz, lod);
    case 'flame': return drawFlame(g, b, ox, oz, lod);
    case 'maiden': return drawMaiden(g, b, ox, oz, lod);
    case 'tv': return drawTvTower(g, b, ox, oz, lod);
    case 'gate': return drawGate(g, b, ox, oz, lod);
    case 'ferris': return drawFerris(g, b, ox, oz, lod);
    case 'wall': return drawWall(g, b, ox, oz, lod);
    default: return drawBlock(g, b, ox, oz, lod);
  }
}

// ---------------------------------------------------------------------------------------
function drawBlock(g, b, ox, oz, lod) {
  const tiers = b.tiers || [{ x: b.x, z: b.z, w: b.w, d: b.d, h: b.h }];
  const skin = b.skin || 'stone';
  const wallC = hex(b.wall), glassC = hex(b.glass ?? 0x3b4a5a), roofC = hex(b.roof ?? 0x55585c), trimC = hex(b.trim ?? b.wall);
  const skip = b.skip || [];
  const far = mix(wallC, glassC, skin === 'glass' ? 0.9 : 0.3);
  let y = CURB;
  tiers.forEach((t, i) => {
    const top = i === tiers.length - 1;
    const tw = t.wall !== undefined ? hex(t.wall) : wallC;
    const x0 = ox + t.x - t.w / 2, x1 = ox + t.x + t.w / 2, z0 = oz + t.z - t.d / 2, z1 = oz + t.z + t.d / 2;
    const F = { e: { p: x1, a: z0, b: z1 }, w: { p: x0, a: z0, b: z1 }, s: { p: z1, a: x0, b: x1 }, n: { p: z0, a: x0, b: x1 } };
    const base = lod === 0 ? (skin === 'glass' ? glassC : tw) : (t.wall !== undefined ? mix(tw, glassC, 0.3) : far);
    for (const s of SIDES) {
      if (skip.includes(s)) continue;
      g.faceQuad(s, F[s].p, F[s].a, F[s].b, y, y + t.h, base);
      if (lod === 0) facade(g, s, F[s], y, t.h, b, tw, glassC, trimC, i * 17 + 3);
    }
    const yTop = y + t.h;
    const roofType = top ? (b.roofType || 'flat') : 'flat';
    if (roofType === 'hip') g.hip(x0, z0, x1, z1, yTop, b.roofH || 4, roofC);
    else if (roofType === 'gable') {
      const axis = b.ridge || (t.w >= t.d ? 'x' : 'z');
      g.gable(x0, z0, x1, z1, yTop, b.roofH || 4, roofC, axis, tw, b.roofEnds || [true, true]);
    } else if (roofType === 'pyramid') g.pyramid(x0, z0, x1, z1, yTop, b.roofH || 6, roofC);
    else {
      g.top(x0, z0, x1, z1, yTop, roofC);
      if (lod === 0) {
        // cornice on every tier, parapet on the roof
        const px = (s) => (skip.includes(s) ? 0 : 0.28);
        if (skin !== 'glass') g.box(x0 - px('w'), yTop - 0.45, z0 - px('n'), x1 + px('e'), yTop, z1 + px('s'), trimC, roofC);
        if (top) parapet(g, x0, z0, x1, z1, yTop, trimC, skip);
      }
    }
    if (lod === 0 && roofType !== 'flat' && skin !== 'glass') g.box(x0 - 0.2, yTop - 0.4, z0 - 0.2, x1 + 0.2, yTop, z1 + 0.2, trimC, trimC);
    if (lod === 0 && top && roofType === 'flat') rooftop(g, b, t, ox, oz, yTop);
    if (top && b.needle) {
      const cx = ox + t.x, cz = oz + t.z, base = roofType === 'pyramid' ? yTop + (b.roofH || 6) - 0.5 : yTop;
      g.beam([cx, base, cz], [cx, base + b.needle, cz], 0.55, hex(b.needleColor ?? 0xcfd5da));
    }
    if (top && b.domes) for (const d of b.domes) g.dome(ox + d.x, oz + d.z, yTop, d.r, lod === 0 ? 12 : 8, hex(d.col ?? 0x4f8f8a));
    y = yTop;
  });
  if (lod === 0 && b.boards) for (const bd of b.boards) billboard(g, bd, ox, oz);
}

function parapet(g, x0, z0, x1, z1, y, col, skip) {
  const t = 0.35, h = 0.8;
  if (!skip.includes('n')) g.box(x0, y, z0, x1, y + h, z0 + t, col);
  if (!skip.includes('s')) g.box(x0, y, z1 - t, x1, y + h, z1, col);
  if (!skip.includes('w')) g.box(x0, y, z0 + t, x0 + t, y + h, z1 - t, col);
  if (!skip.includes('e')) g.box(x1 - t, y, z0 + t, x1, y + h, z1 - t, col);
}

function rooftop(g, b, t, ox, oz, y) {
  const n = b.gear ?? 0;
  const cx = ox + t.x, cz = oz + t.z;
  for (let i = 0; i < n; i++) {
    const r1 = hash2(i, Math.round(cx * 7), 11), r2 = hash2(i, Math.round(cz * 7), 12), r3 = hash2(i, Math.round(cx + cz), 13);
    const w = 1.6 + r3 * 2.2, d = 1.4 + r1 * 1.8, h = 1.0 + r2 * 1.6;
    const px = cx + (r1 - 0.5) * Math.max(0, t.w - w - 2.4), pz = cz + (r2 - 0.5) * Math.max(0, t.d - d - 2.4);
    g.box(px - w / 2, y, pz - d / 2, px + w / 2, y + h, pz + d / 2, [0.55, 0.57, 0.6], [0.66, 0.68, 0.7]);
  }
  if (b.tank && t.w > 8 && t.d > 8) {
    const px = cx + (hash2(Math.round(cx), Math.round(cz), 21) - 0.5) * (t.w - 6), pz = cz + (hash2(Math.round(cz), Math.round(cx), 22) - 0.5) * (t.d - 6);
    waterTank(g, px, pz, y);
  }
}

export function waterTank(g, x, z, y) {
  const wood = [0.42, 0.29, 0.2], roof = [0.3, 0.22, 0.16], leg = [0.25, 0.25, 0.27];
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.beam([x + dx * 1.2, y, z + dz * 1.2], [x + dx * 1.2, y + 2.2, z + dz * 1.2], 0.18, leg);
  g.cyl(x, z, 1.75, y + 2.2, y + 5.0, 10, wood, wood);
  g.loft(x, z, [{ y: y + 5.0, rx: 1.95, rz: 1.95, col: roof }, { y: y + 6.3, rx: 0.1, rz: 0.1, col: roof }], 10);
}

// ---- facades -------------------------------------------------------------------------
function winColor(glassC, key, i, fl) {
  const h = hash2(i * 7 + fl * 131, key, 91);
  if (h < 0.1) return CURTAIN;
  return shade(glassC, 0.8 + h * 0.55);
}

function facade(g, side, f, y0, h, B, tw, glassC, trimC, key) {
  const L = f.b - f.a;
  if (L < 2.2) return;
  const skin = B.skin || 'stone';
  const off = side === 'e' || side === 's' ? 0.03 : -0.03;
  const p = f.p + off;
  const floorH = B.floorH || 3.4;
  const nF = Math.max(1, Math.round(h / floorH)), fh = h / nF;
  const bay = B.bay || 3.6;
  const nb = Math.max(1, Math.round(L / bay)), bw = L / nb;

  if (skin === 'glass') {
    const sp = shade(tw, 0.9), mull = shade(glassC, 1.9);
    for (let fl = 0; fl < nF; fl++) g.faceQuad(side, p, f.a, f.b, y0 + fl * fh, y0 + fl * fh + fh * 0.3, sp);
    for (let fl = 0; fl < nF; fl++) for (let i = 0; i < nb; i++) litWindow(g, side, p + off, f.a + bw * i + 0.15, f.a + bw * (i + 1) - 0.15, y0 + fl * fh + fh * 0.36, y0 + fl * fh + fh * 0.92, key, i, fl);
    const mh = Math.min(nF, 10) * fh;
    for (let i = 1; i < nb; i++) { const c = f.a + bw * i; g.faceQuad(side, p + off, c - 0.07, c + 0.07, y0, y0 + mh, mull); }
    return;
  }
  const wwF = skin === 'panel' ? 0.66 : skin === 'brick' ? 0.4 : 0.46;
  const whF = skin === 'panel' ? 0.48 : skin === 'brick' ? 0.52 : 0.58;
  const gridFloors = Math.min(nF, 12);
  for (let fl = 0; fl < nF; fl++) {
    const ya = y0 + fl * fh;
    if (fl >= gridFloors) { g.faceQuad(side, p, f.a + bw * 0.15, f.b - bw * 0.15, ya + fh * 0.22, ya + fh * 0.8, shade(glassC, 1.1)); litWindow(g, side, p, f.a + bw * 0.15, f.b - bw * 0.15, ya + fh * 0.3, ya + fh * 0.7, key, 0, fl); continue; }
    const ground = fl === 0 && B.shops && nF > 1;
    const ww = bw * (ground ? 0.74 : wwF), wh = fh * (ground ? 0.72 : whF), yy = ya + fh * (ground ? 0.08 : 0.22);
    for (let i = 0; i < nb; i++) {
      const c = f.a + bw * (i + 0.5);
      g.faceQuad(side, p, c - ww / 2, c + ww / 2, yy, yy + wh, winColor(glassC, key, i + (side.charCodeAt(0) % 5) * 31, fl));
      litWindow(g, side, p, c - ww / 2, c + ww / 2, yy, yy + wh, key, i, fl);
      if (ground) shopSign(g, side, p, c - ww / 2, c + ww / 2, yy + wh, key, i);
    }
  }
  if (B.panels && B.panels.length) {                                           // Soviet panel colour bands
    for (let i = 2; i < nb; i += 4) {
      const c = f.a + bw * i, col = hex(B.panels[(i >> 2) % B.panels.length]);
      g.faceQuad(side, p + off * 0.5, c - bw * 0.5, c + bw * 0.5, y0 + fh * 0.9, y0 + h - 0.1, col);
    }
  }
  if (B.balcony && nF >= 3) {
    const ya = y0 + fh * 1;
    const a = f.a + bw * 0.25, b2 = f.b - bw * 0.25, th = 0.18, out = 0.9;
    const slab = side === 's' ? [a, ya, f.p, b2, ya + th, f.p + out] : side === 'n' ? [a, ya, f.p - out, b2, ya + th, f.p]
      : side === 'e' ? [f.p, ya, a, f.p + out, ya + th, b2] : [f.p - out, ya, a, f.p, ya + th, b2];
    g.box(...slab, trimC);
    const rail = shade(trimC, 0.55), r = 0.06;
    const rl = side === 's' ? [a, ya + 0.95, f.p + out - r, b2, ya + 1.02, f.p + out] : side === 'n' ? [a, ya + 0.95, f.p - out, b2, ya + 1.02, f.p - out + r]
      : side === 'e' ? [f.p + out - r, ya + 0.95, a, f.p + out, ya + 1.02, b2] : [f.p - out, ya + 0.95, a, f.p - out + r, ya + 1.02, b2];
    g.box(...rl, rail);
  }
}

function billboard(g, bd, ox, oz) {
  const ns = bd.side === 'n' || bd.side === 's', pos = bd.side === 'e' || bd.side === 's';
  const base = bd.p + (ns ? oz : ox), ta = bd.a + (ns ? ox : oz), tb = bd.b + (ns ? ox : oz);
  const p = base + (pos ? 0.2 : -0.2), P = p + (pos ? 0.12 : -0.12);
  g.faceQuad(bd.side, p, ta - 0.3, tb + 0.3, bd.ya - 0.3, bd.yb + 0.3, [0.08, 0.08, 0.1]);
  const n = bd.cols.length, w = (tb - ta) / n;
  bd.cols.forEach((c, i) => g.faceQuad(bd.side, P, ta + i * w + 0.1, ta + (i + 1) * w - 0.1, bd.ya, bd.yb, hex(c)));
  bd.cols.forEach((c, i) => g.glow.faceQuad(bd.side, P + (pos ? 0.04 : -0.04), ta + i * w + 0.1, ta + (i + 1) * w - 0.1, bd.ya, bd.yb, hex(c)));
}

// ---- landmarks -------------------------------------------------------------------------
const FLAME = [[0, 1], [0.1, 1.0], [0.3, 0.97], [0.5, 0.86], [0.68, 0.66], [0.82, 0.44], [0.92, 0.22], [0.98, 0.07], [1, 0.02]];
function drawFlame(g, b, ox, oz, lod) {
  const cold = hex(0x5d7f9d), hot = hex(0xff8a34);
  for (const t of b.towers) {
    // neon show: rings climbing each tower in the flag colours (green, red, blue from the ground up)
    for (let i = 1; i <= 40; i++) {
      const k = i / 42, j = FLAME.findIndex((q) => q[0] >= k), [k0, r0] = FLAME[j - 1], [k1, r1] = FLAME[j];
      const r = r0 + (r1 - r0) * (k - k0) / (k1 - k0), x = ox + t.x + t.leanX * k * k, z = oz + t.z + t.leanZ * k * k;
      const rx = t.rx * r + 0.25, rz = t.rz * r + 0.25, y = CURB + k * t.h, col = hex(k < 0.33 ? 0x20ff7a : k < 0.66 ? 0xff2448 : 0x22b8ff);
      for (let s = 0; s < 16; s++) {
        const a = s / 16 * Math.PI * 2, c = (s + 1) / 16 * Math.PI * 2;
        const p = [x + Math.cos(a) * rx, z + Math.sin(a) * rz], q = [x + Math.cos(c) * rx, z + Math.sin(c) * rz];
        g.neon[i % 3].quad([q[0], y, q[1]], [p[0], y, p[1]], [p[0], y + 1.3, p[1]], [q[0], y + 1.3, q[1]], [0, 0, 1], col);
      }
    }
    const rings = FLAME.map(([k, r], i) => {
      const c = mix(cold, hot, Math.max(0, (k - 0.5) / 0.5) ** 1.3);
      return { y: CURB + k * t.h, rx: t.rx * r, rz: t.rz * r, ox: t.leanX * k * k, oz: t.leanZ * k * k, col: shade(c, i % 2 ? 0.92 : 1.04) };
    });
    g.loft(ox + t.x, oz + t.z, rings, lod === 0 ? 20 : 10, hot);
  }
}

function drawMaiden(g, b, ox, oz, lod) {
  const c1 = hex(0xc8b48a), c2 = hex(0xb9a176), s = lod === 0 ? 20 : 10, x = ox + b.x, z = oz + b.z, R = b.r;
  const prof = [[0, 1.0, c1], [0.5, 0.97, c2], [0.72, 0.9, c1], [0.88, 0.84, c2], [0.9, 0.9, c1], [0.97, 0.9, c1], [1, 0.84, c2]];
  g.loft(x, z, prof.map(([k, r, col]) => ({ y: CURB + k * b.h, rx: R * r, rz: R * r, col })), s, c2);
  g.loft(x, z, [{ y: CURB + b.h, rx: R * 0.62, rz: R * 0.62, col: c1 }, { y: CURB + b.h + 3.2, rx: R * 0.5, rz: R * 0.5, col: c2 }, { y: CURB + b.h + 6, rx: R * 0.05, rz: R * 0.05, col: c2 }], s);
  if (lod === 0) g.box(x + R * 0.9, CURB, z - 2.2, x + R * 1.25, CURB + b.h * 0.7, z + 2.2, c2, c2);   // buttress
}

function drawTvTower(g, b, ox, oz, lod) {
  const x = ox + b.x, z = oz + b.z, con = hex(0xb9bcbf), sil = hex(0xd5d9dc), dark = hex(0x6a7480), s = lod === 0 ? 14 : 8, H = b.h;
  g.loft(x, z, [[0, 7.5], [0.06, 5.2], [0.3, 3.5], [0.62, 3.0], [0.82, 2.7], [0.84, 2.9]].map(([k, r]) => ({ y: CURB + k * H, rx: r, rz: r, col: con })), s);
  const cy = CURB + H * 0.86 + 6, R = 12;
  const sph = [-80, -55, -30, -8, 8, 30, 55, 80].map((a) => ({ y: cy + R * Math.sin(a * Math.PI / 180), rx: R * Math.cos(a * Math.PI / 180), rz: R * Math.cos(a * Math.PI / 180), col: Math.abs(a) < 20 ? dark : sil }));
  g.loft(x, z, sph, lod === 0 ? 16 : 8, sil);
  g.loft(x, z, [{ y: cy + R * 0.9, rx: 1.3, rz: 1.3, col: sil }, { y: cy + R * 0.9 + 22, rx: 0.9, rz: 0.9, col: hex(0xd33a2e) }, { y: cy + R * 0.9 + 50, rx: 0.25, rz: 0.25, col: sil }], 6);
}

function drawGate(g, b, ox, oz, lod) {
  const x = ox + b.x, z = oz + b.z, st = hex(0xd8d0bc), st2 = hex(0xc9c0a8), dark = hex(0x6a7a66);
  const H = b.colH, half = b.width / 2, xs = [-b.depth / 2 + 1.2, b.depth / 2 - 1.2];
  g.box(x - b.depth / 2, CURB, z - half, x + b.depth / 2, CURB + 0.6, z + half, st2);
  for (const dx of xs) for (let i = 0; i < b.cols; i++) {
    const cz = z - half + 2.4 + i * ((b.width - 4.8) / (b.cols - 1));
    g.cyl(x + dx, cz, 0.95, CURB + 0.6, CURB + 0.6 + H, lod === 0 ? 10 : 6, st, st2);
  }
  g.box(x - b.depth / 2, CURB + 0.6 + H, z - half, x + b.depth / 2, CURB + 0.6 + H + 3.2, z + half, st, st2);
  g.box(x - b.depth / 2 + 1.5, CURB + 3.8 + H, z - half + 1, x + b.depth / 2 - 1.5, CURB + 6.4 + H, z + half - 1, st2, st);
  const q = CURB + 6.4 + H;                                                  // quadriga
  g.box(x - 2, q, z - 3, x + 2, q + 1.2, z + 3, dark, dark);
  g.box(x - 1.2, q + 1.2, z - 1.2, x + 1.2, q + 3.4, z + 1.2, dark, dark);
  for (const dz of [-1.6, 0, 1.6]) g.box(x + 2, q + 0.2, z + dz - 0.35, x + 4.6, q + 2.2, z + dz + 0.35, dark, dark);
}

function drawFerris(g, b, ox, oz, lod) {
  const x = ox + b.x, z = oz + b.z, R = b.r, cy = CURB + b.hub, n = lod === 0 ? 32 : 16;
  const rim = [0.92, 0.93, 0.95], spoke = [0.7, 0.72, 0.76], legC = [0.45, 0.47, 0.52];
  const P = (k, r = R, dz = 0) => { const a = (k / n) * Math.PI * 2; return [x + r * Math.cos(a), cy + r * Math.sin(a), z + dz]; };
  for (const dz of [-1.6, 1.6]) for (let k = 0; k < n; k++) g.beam(P(k, R, dz), P(k + 1, R, dz), 0.55, rim);
  for (let k = 0; k < n; k += 2) for (const dz of [-1.6, 1.6]) g.beam([x, cy, z + dz], P(k, R, dz), 0.22, spoke);
  for (let k = 0; k < n; k++) g.beam(P(k, R, -1.6), P(k, R, 1.6), 0.2, spoke);
  const cabs = [0xe05b4f, 0xf0b53a, 0x4aa3c9, 0x6dbd6a, 0xb56ac9, 0xf08a3a];
  if (lod === 0) for (let k = 0; k < n; k += 2) { const q = P(k, R + 0.3); g.box(q[0] - 1, q[1] - 2.2, z - 1.2, q[0] + 1, q[1] - 0.4, z + 1.2, hex(cabs[(k / 2) % cabs.length]), hex(cabs[(k / 2) % cabs.length])); }
  for (const sx of [-1, 1]) for (const dz of [-3.2, 3.2]) g.beam([x, cy, z + dz / 2], [x + sx * 12, CURB, z + dz], 0.9, legC);
  g.box(x - 0.9, cy - 0.9, z - 2.3, x + 0.9, cy + 0.9, z + 2.3, legC);
}

function drawWall(g, b, ox, oz, lod) {
  const c = hex(b.wall), x0 = ox + b.x - b.w / 2, x1 = ox + b.x + b.w / 2, z0 = oz + b.z - b.d / 2, z1 = oz + b.z + b.d / 2;
  g.box(x0, CURB, z0, x1, CURB + b.h, z1, c, shade(c, 0.9));
  if (lod !== 0) return;
  const along = b.w >= b.d, len = along ? b.w : b.d, thick = along ? b.d : b.w;
  for (let t = 0.6; t < len - 1.2; t += 2.6) {
    if (along) g.box(x0 + t, CURB + b.h, z0, x0 + t + 1.3, CURB + b.h + 1.0, z1, c);
    else g.box(x0, CURB + b.h, z0 + t, x1, CURB + b.h + 1.0, z0 + t + 1.3, c);
  }
}

// ---- props, cars, street furniture -------------------------------------------------------
export function drawProp(g, p, ox, oz) {
  switch (p.kind) {
    case 'box': g.box(ox + p.x0, p.y0, oz + p.z0, ox + p.x1, p.y1, oz + p.z1, hex(p.col), hex(p.topCol ?? p.col)); break;
    case 'cyl': g.cyl(ox + p.x, oz + p.z, p.r, p.y0, p.y1, p.sides || 10, hex(p.col), hex(p.topCol ?? p.col)); break;
    case 'beam': g.beam([ox + p.a[0], p.a[1], oz + p.a[2]], [ox + p.b[0], p.b[1], oz + p.b[2]], p.t, hex(p.col)); break;
    case 'quad': {                         // vertical flat panel (flags); local coordinates
      const ns = p.side === 'n' || p.side === 's';
      g.faceQuad(p.side, p.plane + (ns ? oz : ox), p.a + (ns ? ox : oz), p.b + (ns ? ox : oz), p.ya, p.yb, hex(p.col));
      break;
    }
    case 'tank': waterTank(g, ox + p.x, oz + p.z, p.y); break;
    default: throw new Error('unknown prop ' + p.kind);
  }
}

export function drawCar(g, c, ox, oz) {
  const L = 4.5, W = 1.85, body = hex(c.col), glass = [0.16, 0.19, 0.22], tyre = [0.08, 0.08, 0.09];
  const lx = c.axis === 'x' ? L : W, lz = c.axis === 'x' ? W : L, x = ox + c.x, z = oz + c.z;
  g.box(x - lx / 2, 0.28, z - lz / 2, x + lx / 2, 0.95, z + lz / 2, body, body);
  const cl = L * 0.5, cw = W - 0.26;
  const cx = c.axis === 'x' ? cl : cw, cz = c.axis === 'x' ? cw : cl;
  const shift = (c.dir || 1) * L * 0.05;
  const px = x + (c.axis === 'x' ? shift : 0), pz = z + (c.axis === 'x' ? 0 : shift);
  g.box(px - cx / 2, 0.95, pz - cz / 2, px + cx / 2, 1.5, pz + cz / 2, glass, shade(body, 0.92));
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const wx = c.axis === 'x' ? x + a * L * 0.3 : x + b * (W / 2 - 0.04), wz = c.axis === 'x' ? z + b * (W / 2 - 0.04) : z + a * L * 0.3;
    const sx = c.axis === 'x' ? 0.38 : 0.14, sz = c.axis === 'x' ? 0.14 : 0.38;
    g.box(wx - sx, 0, wz - sz, wx + sx, 0.62, wz + sz, tyre);
  }
}

// Sidewalk furniture (bins, bus shelters, cardboard boxes, hydrants, benches): drawn from the same parts that make the colliders.
export function drawStreet(g, it, ox, oz) {
  for (const p of streetParts(it)) {
    if (p.k === 'box') g.box(ox + p.x0, p.y0, oz + p.z0, ox + p.x1, p.y1, oz + p.z1, hex(p.col), hex(p.top ?? p.col));
    else g.cyl(ox + p.x, oz + p.z, p.r, p.y0, p.y1, p.sides || 8, hex(p.col), hex(p.top ?? p.col));
  }
}
export function drawLamp(g, l, ox, oz) {
  const pole = [0.22, 0.24, 0.27], head = hex(0xfff2c0), x = ox + l.x, z = oz + l.z, H = 7;
  g.box(x - 0.08, CURB, z - 0.08, x + 0.08, CURB + H, z + 0.08, pole);
  const ex = x + l.dx * 1.4, ez = z + l.dz * 1.4;
  g.box(Math.min(x, ex) - 0.06, CURB + H - 0.1, Math.min(z, ez) - 0.06, Math.max(x, ex) + 0.06, CURB + H + 0.06, Math.max(z, ez) + 0.06, pole);
  g.box(ex - 0.28, CURB + H - 0.18, ez - 0.28, ex + 0.28, CURB + H - 0.06, ez + 0.28, head, head);
}

export function drawSignal(g, s, ox, oz) {
  const pole = [0.18, 0.19, 0.2], x = ox + s.x, z = oz + s.z;
  g.box(x - 0.07, CURB, z - 0.07, x + 0.07, CURB + 4.4, z + 0.07, pole);
  g.box(x - 0.22, CURB + 3.2, z - 0.22, x + 0.22, CURB + 4.5, z + 0.22, [0.06, 0.06, 0.07]);
  const cols = [[0.1, 0.05, 0.05], [0.1, 0.09, 0.04], [0.04, 0.09, 0.05]];   // unlit lenses: the live colours come from the NPC system (src/ai/NpcRenderer)
  cols.forEach((c, i) => {
    const y = CURB + 4.15 - i * 0.4, cx = x + s.dx * 0.25, cz = z + s.dz * 0.25, hx = s.dx ? 0.04 : 0.1, hz = s.dz ? 0.04 : 0.1;
    g.box(cx - hx, y, cz - hz, cx + hx, y + 0.22, cz + hz, c);
  });
}

import { CONFIG } from '../../config/game.config.js';
import { hash2, makeRng } from '../utils/math.js';
import { CURB_HEIGHT as CURB, chunkLayout, chunkKind, isUrban, sidewalkOf, roadH, roadV, WORLD } from './City.js';
import { streetParts, streetFootprint, partCollider, kerbRect } from './StreetFurniture.js';

// Deterministic chunk content (buildings, trees, cars, street furniture, ground paint).
// Plain data only: coordinates are LOCAL to the chunk centre, y is absolute ground-based height.
// The generators are tuned by hand per district so the city reads like real places, not one repeated block.
const S = WORLD.S, HALF = WORLD.HALF, seed = CONFIG.world.seed;
const R = (x0, z0, x1, z1) => ({ x0, z0, x1, z1 });
const LOT = 0, PATH = 1, TOP = 2;                       // decal layers (stacked 2.5 cm apart to avoid z-fighting)
const shadeHex = (c, f) => { const r = Math.min(255, Math.round(((c >> 16) & 255) * f)), g = Math.min(255, Math.round(((c >> 8) & 255) * f)), b = Math.min(255, Math.round((c & 255) * f)); return (r << 16) | (g << 8) | b; };

const PAL = {
  limestone: [0xdccfa8, 0xe3d6b2, 0xcdbd96, 0xd9c79c, 0xe8dcc0, 0xc9b88a, 0xd6c8a6],
  stone: [0xd9d2c3, 0xc9c0ad, 0xb7a68e, 0xe3ddd0, 0xa89c88, 0xcfc4af],
  brick: [0x9c4a35, 0xa65e3f, 0x8a3f2f, 0xb5714f, 0x7d3a2c],
  brown: [0x6e4a3a, 0x7b5442, 0x5f3f31, 0x8a5e49, 0x8c6a52, 0x9c4a35],
  berlin: [0xe3cf9c, 0xd9bf8a, 0xe8dcc0, 0xc9d3b0, 0xe3b9a4, 0xcfd6dc, 0xd7c4a6, 0xb7c4cf, 0xe6c9a0],
  glass: [0x3d6f8a, 0x4a7a8c, 0x35607a, 0x56788f, 0x2f5668, 0x4f6f94],
  spandrel: [0x25313b, 0x2c3740, 0x3a3f45, 0x30383f],
  panel: [0xc7c3b8, 0xb9bcb8, 0xd0ccc0, 0xbfbdb2, 0xcdc6b6],
  oldstone: [0xcdb88f, 0xc2a678, 0xd4c3a0, 0xb99d70, 0xc9ae82],
  winDark: [0x3b434b, 0x2f3a44, 0x424a52, 0x37414a],
  car: [0xb5b9bd, 0x1f2430, 0xf2f2f2, 0x8c1c1c, 0x2e4e8a, 0x4a4f55, 0x6b7b8c, 0x7a8590, 0xd9d9d6],
  round: [0x4f8a3c, 0x5a9440, 0x437a36, 0x6a9a45, 0x3f7a42, 0x55903a],
  pine: [0x2f6b34, 0x2a5f30, 0x35723a, 0x2c6a3c],
  palm: [0x4d9a3a, 0x5aa83f, 0x4a8f36],
  boards: [0xff2d95, 0x18d4ff, 0xffd400, 0xff6a00, 0x7a2bff, 0x39ff6a, 0xe8173b, 0xffffff]
};

// ---------------------------------------------------------------------------------------
function makeCtx(cx, cz, kind) {
  const rng = makeRng(Math.floor(hash2(cx, cz, seed + 101) * 4294967296));
  const lay = chunkLayout(cx, cz), sw = sidewalkOf(kind);
  const swSide = (road) => (road > 0 ? sw : Math.min(sw, 2));        // no wide pavement along the city's outer edge, where there is no road
  const out = {
    cx, cz, kind, layout: lay, lot: R(lay.x0 + swSide(lay.rW), lay.z0 + swSide(lay.rN), lay.x1 - swSide(lay.rE), lay.z1 - swSide(lay.rS)), water: false,
    buildings: [], trees: [], lamps: [], signals: [], cars: [], props: [], decals: [], colliders: [], street: []
  };
  const occ = [];
  const c = {
    cx, cz, kind, lay, sw, L: out.lot, out, rng, occ, busCount: 0,
    furn: makeRng(Math.floor(hash2(cx, cz, seed + 909) * 4294967296)),     // own stream: sidewalk life never shifts the rest of the layout
    rnd: (a, b) => a + (b - a) * rng(),
    pick: (arr) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))],
    chance: (p) => rng() < p,
    free(r, pad = 0) { for (const o of occ) if (r.x0 - pad < o.x1 && r.x1 + pad > o.x0 && r.z0 - pad < o.z1 && r.z1 + pad > o.z0) return false; return true; },
    reserve(r) { occ.push(r); },
    decal(r, layer, col) { out.decals.push({ ...r, y: CURB + 0.02 + 0.025 * layer, col }); },
    prop(p) { out.props.push(p); },
    collider(b) { out.colliders.push(b); },
    building(b) { out.buildings.push(b); occ.push(R(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2)); },
    tree(x, z, type, s, pad = 0.6) {
      const r = R(x - 0.7, z - 0.7, x + 0.7, z + 0.7);
      if (!c.free(r, pad)) return false;
      out.trees.push({ x, z, s, type, col: c.pick(type === 'pine' ? PAL.pine : type === 'palm' ? PAL.palm : PAL.round) });
      occ.push(r);
      return true;
    },
    box(x0, z0, x1, z1, y0, y1, col, topCol, solid = true) {
      out.props.push({ kind: 'box', x0, z0, x1, z1, y0, y1, col, topCol: topCol ?? col });
      if (solid) out.colliders.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });
    }
  };
  return c;
}

function blk(c, r, h, o = {}) {
  const w = r.x1 - r.x0, d = r.z1 - r.z0, x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2;
  const tiers = o.tiers || [{ x, z, w, d, h }];
  const b = { kind: 'block', x, z, w, d, h: tiers.reduce((s, t) => s + t.h, 0), skin: 'stone', wall: 0xd9d2c3, glass: 0x3b4a5a, roof: 0x55585c, roofType: 'flat', ...o, tiers: o.tiers ? tiers : undefined };
  b.col = []; let y = CURB;
  for (const t of tiers) { b.col.push({ x: t.x, y: y + t.h / 2, z: t.z, hx: t.w / 2, hy: t.h / 2, hz: t.d / 2 }); y += t.h; }
  return b;
}
const snap = (v, f) => Math.max(f, Math.round(v / f) * f);
const shrink = (r, g) => R(r.x0 + g, r.z0 + g, r.x1 - g, r.z1 - g);
const area = (r) => (r.x1 - r.x0) * (r.z1 - r.z0);

// stacked tiers, each inset by a fraction of the base footprint
function stack(r, specs) {
  const w = r.x1 - r.x0, d = r.z1 - r.z0, x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2;
  return specs.map((s) => {
    if (!(s.inset >= 0 && s.inset < 0.5) || !(s.h > 0)) throw new Error('invalid tier ' + JSON.stringify(s));
    return { x, z, w: w * (1 - 2 * s.inset), d: d * (1 - 2 * s.inset), h: s.h, wall: s.wall };
  });
}

// k-d split of a lot into building plots, each side at least minS
function kd(rng, r, minS, maxArea, out) {
  const w = r.x1 - r.x0, d = r.z1 - r.z0, alongX = w >= d, len = alongX ? w : d;
  if (len < 2 * minS || w * d <= maxArea) { out.push(r); return; }
  const t = 0.36 + rng() * 0.28;
  const cut = Math.min(len - minS, Math.max(minS, len * t));
  if (alongX) { kd(rng, R(r.x0, r.z0, r.x0 + cut, r.z1), minS, maxArea, out); kd(rng, R(r.x0 + cut, r.z0, r.x1, r.z1), minS, maxArea, out); }
  else { kd(rng, R(r.x0, r.z0, r.x1, r.z0 + cut), minS, maxArea, out); kd(rng, R(r.x0, r.z0 + cut, r.x1, r.z1), minS, maxArea, out); }
}

// ---- sidewalk life: bins, bus shelters, cardboard boxes, hydrants, benches ------------------------
// Point on a block side: t runs along the side, inset is the distance from the kerb towards the buildings.
const kerbAt = (sd, t, inset) => (sd.nx === 0 ? { x: t, z: sd.fixed - sd.nz * inset } : { x: sd.fixed - sd.nx * inset, z: t });

// Per district: bin = metres between bins; bus = chance of a bus shelter per suitable block side;
// box / hyd / bench = expected count per 100 m of kerb.
const LIFE = {
  midtown:     { bin: 18, bus: 0.40, box: 1.4, hyd: 0.8, bench: 0.5 },
  times:       { bin: 14, bus: 0.30, box: 1.2, hyd: 0.8, bench: 0.6 },
  modern:      { bin: 18, bus: 0.40, box: 0.8, hyd: 0.6, bench: 0.8 },
  nizami:      { bin: 20, bus: 0.35, box: 1.4, hyd: 0.6, bench: 0.6 },
  berlin:      { bin: 20, bus: 0.30, box: 1.4, hyd: 0.6, bench: 0.6 },
  pariser:     { bin: 18, bus: 0.25, box: 0.6, hyd: 0.4, bench: 0.8 },
  brownstone:  { bin: 22, bus: 0.20, box: 1.8, hyd: 1.0, bench: 0.3 },
  plattenbau:  { bin: 24, bus: 0.35, box: 2.0, hyd: 0.4, bench: 0.8 },
  oldcity:     { bin: 26, bus: 0,    box: 1.6, hyd: 0.3, bench: 0.6 },
  govhouse:    { bin: 20, bus: 0.30, box: 0.3, hyd: 0.4, bench: 0.8 },
  flame:       { bin: 22, bus: 0.30, box: 0.4, hyd: 0.4, bench: 0.8 },
  boulevard:   { bin: 18, bus: 0.25, box: 0.2, hyd: 0.2, bench: 0 },
  tiergarten:  { bin: 24, bus: 0.15, box: 0.2, hyd: 0.2, bench: 0.4 },
  centralpark: { bin: 24, bus: 0.15, box: 0.2, hyd: 0.2, bench: 0.4 },
  hillpark:    { bin: 24, bus: 0.15, box: 0.2, hyd: 0.2, bench: 0.4 }
};
const CORNER_CLEAR = 9;          // kerb length kept free next to every junction (crossings, signals)

// Adds a street item if its footprint is free; reserves the space and registers its solid parts as colliders.
function addStreet(c, it, pad = 0.3) {
  const parts = streetParts(it), fp = streetFootprint(parts);
  if (!c.free(fp, pad)) return false;
  c.out.street.push(it);
  c.reserve(fp);
  for (const p of parts) if (p.solid) c.collider(partCollider(p));
  return true;
}

function streetLife(c, sd) {
  const cfg = LIFE[c.kind];
  const fr = c.furn, sw = c.sw, a0 = sd.a[0] + CORNER_CLEAR, a1 = sd.a[1] - CORNER_CLEAR, len = a1 - a0;
  if (!cfg || len < 24 || sw < 4) return;
  const item = (t, props) => ({ ...kerbAt(sd, t, 0), dx: sd.nx, dz: sd.nz, ...props });
  const sd32 = () => Math.floor(fr() * 4294967296);
  const count = (perHundred) => Math.floor((len / 100) * perHundred + fr());

  // bus shelter with a lit advert, a bench, a stop sign and a yellow tactile strip along the kerb (first, because it is the bulkiest item)
  // note: sd.road is the HALF road width, so >= 7 means a street of 14 m or more
  if (cfg.bus > 0 && sd.road >= 7 && sw >= 5.5 && c.busCount < 2 && fr() < cfg.bus) {
    const L = 4.2, lo = a0 + L / 2 + 0.6, hi = a1 - L / 2 - 1.3, ad = PAL.boards[Math.floor(fr() * PAL.boards.length)], flip = fr() < 0.5;
    for (let k = 0; k < 10 && hi > lo; k++) {
      const it = item(lo + fr() * (hi - lo), { type: 'busstop', u: 0, len: L, ad, flip });
      if (!addStreet(c, it, 0.5)) continue;
      c.decal(kerbRect(it, -L / 2 - 1.3, L / 2 + 1.3, 0.12, 0.5), PATH, 0xd2ad32);
      c.busCount++;
      break;
    }
  }

  // litter bins, spread evenly along the kerb; some are overflowing, some have a bag next to them or a few boxes
  const nb = Math.max(1, Math.round(len / cfg.bin));
  for (let i = 0; i < nb; i++) {
    const base = a0 + ((i + 0.5) * len) / nb + (fr() - 0.5) * 3, roll = fr();
    const v = roll < 0.45 ? 0 : roll < 0.75 ? 1 : 2, u = fr() < 0.7 ? 1.45 : sw - 0.8, full = fr() < 0.3, bag = full && fr() < 0.4;
    const withBoxes = fr() < Math.min(0.5, cfg.box * 0.15), nBoxes = 1 + Math.floor(fr() * 3), boxSeed = sd32();
    for (const dt of [0, 1.5, -1.5, 3, -3]) {
      if (!addStreet(c, item(base + dt, { type: 'bin', u, v, full, bag }))) continue;
      if (withBoxes) addStreet(c, item(base + dt + 1.5, { type: 'cartons', u, n: nBoxes, seed: boxSeed }));
      break;
    }
  }

  // cardboard boxes nobody asked for: mostly against the building line, sometimes in the middle of the walkway
  for (let i = count(cfg.box); i > 0; i--) {
    for (let k = 0; k < 5; k++) {
      const t = a0 + 2 + fr() * (len - 4), wall = fr() < 0.6;
      const u = wall ? sw - 0.9 : 1.2 + fr() * Math.max(0.5, sw - 3);
      if (addStreet(c, item(t, { type: 'cartons', u, n: 1 + Math.floor(fr() * 4), seed: sd32() }))) break;
    }
  }

  for (let i = count(cfg.hyd); i > 0; i--) {
    for (let k = 0; k < 4; k++) if (addStreet(c, item(a0 + 2 + fr() * (len - 4), { type: 'hydrant', u: 0.55 }))) break;
  }
  if (sw >= 6) for (let i = count(cfg.bench); i > 0; i--) {
    for (let k = 0; k < 5; k++) if (addStreet(c, item(a0 + 4 + fr() * (len - 8), { type: 'bench', u: 2.9 }), 0.4)) break;
  }
}

// ---- street dressing ------------------------------------------------------------------
function dress(c, o = {}) {
  const { lay, out } = c;
  const sides = [
    { s: 'n', road: lay.rN, a: [lay.x0, lay.x1], fixed: lay.z0, nx: 0, nz: -1 },
    { s: 's', road: lay.rS, a: [lay.x0, lay.x1], fixed: lay.z1, nx: 0, nz: 1 },
    { s: 'w', road: lay.rW, a: [lay.z0, lay.z1], fixed: lay.x0, nx: -1, nz: 0 },
    { s: 'e', road: lay.rE, a: [lay.z0, lay.z1], fixed: lay.x1, nx: 1, nz: 0 }
  ];
  const at = kerbAt;
  for (const sd of sides) {
    if (sd.road <= 0) continue;
    const a0 = sd.a[0] + 10, a1 = sd.a[1] - 10, len = a1 - a0;
    if (o.lamps !== false) {
      const n = Math.max(1, Math.round(len / (o.lampEvery || 24)));
      for (let i = 0; i < n; i++) {
        const p = at(sd, a0 + ((i + 0.5) * len) / n, 0.9);
        out.lamps.push({ x: p.x, z: p.z, dx: sd.nx, dz: sd.nz });
        c.reserve(R(p.x - 0.4, p.z - 0.4, p.x + 0.4, p.z + 0.4));
        c.collider({ x: p.x, y: CURB + 3.5, z: p.z, hx: 0.14, hy: 3.5, hz: 0.14 });
      }
    }
    if (o.treeEvery) {
      for (let t = a0 + o.treeEvery / 2; t < a1; t += o.treeEvery) {
        const p = at(sd, t, 1.8);
        c.tree(p.x, p.z, o.treeType || 'round', (o.treeSize || 0.85) + c.rng() * 0.25, 1.2);
      }
    }
    if (o.cars && sd.road >= 6) carRow(c, sd, o);
    if (o.life !== false) streetLife(c, sd);
  }
  if (o.signals !== false) {
    const corners = [[lay.x0, lay.z0, lay.rW, lay.rN, 1, 1], [lay.x1, lay.z0, lay.rE, lay.rN, -1, 1], [lay.x0, lay.z1, lay.rW, lay.rS, 1, -1], [lay.x1, lay.z1, lay.rE, lay.rS, -1, -1]];
    for (const [x, z, rv, rh, sx, sz] of corners) {
      if (rv <= 0 || rh <= 0) continue;
      const px = x + sx * 0.9, pz = z + sz * 0.9;
      out.signals.push({ x: px, z: pz, dx: -sx, dz: 0 });
      c.reserve(R(px - 0.4, pz - 0.4, px + 0.4, pz + 0.4));
      c.collider({ x: px, y: CURB + 2.2, z: pz, hx: 0.12, hy: 2.2, hz: 0.12 });
    }
  }
}

function carRow(c, sd, o) {
  const { out } = c, L = 4.5, W = 1.85, off = 0.35 + W / 2;
  const a0 = sd.a[0] + 7 + L / 2, a1 = sd.a[1] - 7 - L / 2;
  for (let t = a0; t <= a1; t += L + 1.9) {
    if (!c.chance(o.cars)) continue;
    const jitter = (c.rng() - 0.5) * 0.8;
    const along = t + jitter, axis = sd.nx === 0 ? 'x' : 'z';
    const across = sd.nx === 0 ? sd.fixed + sd.nz * off : sd.fixed + sd.nx * off;
    const x = axis === 'x' ? along : across, z = axis === 'x' ? across : along;
    const col = o.taxi && c.chance(o.taxi) ? 0xf6c21b : c.pick(PAL.car);
    out.cars.push({ x, z, axis, dir: c.chance(0.5) ? 1 : -1, col });
  }
}

// ---- reusable pieces -----------------------------------------------------------------------
function plaza(c, r, col = 0xb8b4aa, trees = 4) {
  c.decal(r, PATH, col);
  for (let i = 0; i < trees; i++) c.tree(c.rnd(r.x0 + 2, r.x1 - 2), c.rnd(r.z0 + 2, r.z1 - 2), 'round', c.rnd(0.9, 1.25), 1.5);
}

function bench(c, x, z, axis) {
  const L = 1.9, D = 0.55, wood = 0x7a5a3a, iron = 0x30343a;
  if (axis === 'x') {
    c.box(x - L / 2, z - D / 2, x + L / 2, z + D / 2, CURB, CURB + 0.45, wood, wood, true);
    c.box(x - L / 2, z - D / 2 - 0.08, x + L / 2, z - D / 2, CURB + 0.45, CURB + 0.95, iron, iron, false);
  } else {
    c.box(x - D / 2, z - L / 2, x + D / 2, z + L / 2, CURB, CURB + 0.45, wood, wood, true);
    c.box(x - D / 2 - 0.08, z - L / 2, x - D / 2, z + L / 2, CURB + 0.45, CURB + 0.95, iron, iron, false);
  }
  c.reserve(axis === 'x' ? R(x - L / 2, z - 0.4, x + L / 2, z + 0.4) : R(x - 0.4, z - L / 2, x + 0.4, z + L / 2));
}

function splitLen(c, len, wMin, wMax) {
  const n = Math.max(1, Math.round(len / ((wMin + wMax) / 2)));
  const wt = Array.from({ length: n }, () => 0.75 + c.rng() * 0.5), sum = wt.reduce((a, b) => a + b, 0);
  return wt.map((v) => (len * v) / sum);
}

// Perimeter block (Blockrand): houses around all four sides, courtyard inside.
function ringBlock(c, rect, o) {
  const { x0, z0, x1, z1 } = rect, dep = o.depth;
  const rows = [
    { axis: 'x', front: 'n', r: R(x0, z0, x1, z0 + dep) },
    { axis: 'x', front: 's', r: R(x0, z1 - dep, x1, z1) },
    { axis: 'z', front: 'w', r: R(x0, z0 + dep, x0 + dep, z1 - dep) },
    { axis: 'z', front: 'e', r: R(x1 - dep, z0 + dep, x1, z1 - dep) }
  ];
  rows.forEach((row, ri) => {
    const len = row.axis === 'x' ? row.r.x1 - row.r.x0 : row.r.z1 - row.r.z0;
    const cuts = splitLen(c, len, o.wMin, o.wMax);
    let pos = row.axis === 'x' ? row.r.x0 : row.r.z0;
    cuts.forEach((wd, i) => {
      const hr = row.axis === 'x' ? R(pos, row.r.z0, pos + wd, row.r.z1) : R(row.r.x0, pos, row.r.x1, pos + wd);
      pos += wd;
      const n = cuts.length;
      const spec = o.make(hr, { axis: row.axis, front: row.front, i, n, ri });
      spec.ridge = row.axis;
      c.building(spec);
    });
  });
  return R(x0 + dep, z0 + dep, x1 - dep, z1 - dep);
}

function courtyard(c, r, o = {}) {
  if (r.x1 - r.x0 < 6 || r.z1 - r.z0 < 6) return;
  c.decal(r, PATH, o.ground ?? 0x86a064);
  for (let i = 0; i < (o.trees ?? 10); i++) c.tree(c.rnd(r.x0 + 1.5, r.x1 - 1.5), c.rnd(r.z0 + 1.5, r.z1 - 1.5), 'round', c.rnd(0.8, 1.2), 1.0);
  for (let i = 0; i < (o.sheds ?? 0); i++) {
    const w = c.rnd(6, 9), d = c.rnd(5, 7), x = c.rnd(r.x0 + 1, r.x1 - w - 1), z = c.rnd(r.z0 + 1, r.z1 - d - 1), rr = R(x, z, x + w, z + d);
    if (c.free(rr, 1)) c.building(blk(c, rr, 7, { skin: 'plaster', wall: c.pick(PAL.stone), glass: 0x3b434b, roofType: 'gable', roofH: 2.6, roof: 0x8a5a45, floorH: 3.5, bay: 3.6 }));
  }
}

// ---- Midtown / modern towers -----------------------------------------------------------
function tower(c, r, o) {
  const roll = c.rng();
  let h = roll < 0.25 ? c.rnd(o.minH, o.minH * 1.6) : roll < 0.7 ? c.rnd(o.minH * 1.5, o.maxH * 0.65) : c.rnd(o.maxH * 0.6, o.maxH);
  const sr = c.rng(), skin = sr < o.glass ? 'glass' : sr < o.glass + o.brick ? 'brick' : 'stone';
  const fh = skin === 'glass' ? 4.0 : 3.8;
  h = snap(h, fh);
  const wall = skin === 'glass' ? c.pick(PAL.spandrel) : skin === 'brick' ? c.pick(PAL.brick) : c.pick(PAL.stone);
  const glass = skin === 'glass' ? c.pick(PAL.glass) : c.pick(PAL.winDark);
  let tiers;
  if (h > 70 && c.chance(0.65)) {
    const i1 = c.rnd(0.07, 0.12), i2 = i1 + c.rnd(0.1, 0.16);
    tiers = stack(r, [{ inset: 0, h: snap(h * 0.5, fh) }, { inset: i1, h: snap(h * 0.33, fh) }, { inset: i2, h: snap(h * 0.17, fh) }]);
  } else if (h > 45 && c.chance(0.4)) {
    tiers = stack(r, [{ inset: 0, h: fh * 3 }, { inset: c.rnd(0.06, 0.12), h: snap(h - fh * 3, fh) }]);
  }
  const needle = h > 120 && c.chance(0.5) ? 16 : 0;
  return blk(c, r, h, {
    tiers, skin, wall, glass, trim: shadeHex(wall, 1.12), roof: 0x5a5d61, roofType: needle ? 'pyramid' : 'flat', roofH: 8, needle,
    floorH: fh, bay: 3.8, shops: skin !== 'glass', gear: 3, tank: skin !== 'glass' && h < 80 && c.chance(0.6)
  });
}

function landmarkTower(c, r, kind) {
  const fh = 3.8, silver = 0xcfd5da;
  const specs = kind === 'empire'
    ? [{ inset: 0, h: snap(24, fh) }, { inset: 0.08, h: snap(60, fh) }, { inset: 0.18, h: snap(72, fh) }, { inset: 0.28, h: snap(14, fh) }, { inset: 0.36, h: snap(10, fh), wall: silver }]
    : [{ inset: 0, h: snap(40, fh) }, { inset: 0.08, h: snap(72, fh) }, { inset: 0.16, h: snap(32, fh) }, { inset: 0.24, h: snap(10, fh), wall: silver }, { inset: 0.29, h: snap(8, fh), wall: silver }, { inset: 0.34, h: snap(7, fh), wall: silver }, { inset: 0.39, h: snap(6, fh), wall: silver }];
  const tiers = stack(r, specs);
  return blk(c, r, 0, { tiers, skin: 'stone', wall: kind === 'empire' ? 0xcfc8b6 : 0xbfb8a6, glass: 0x44525f, trim: 0xe6e0d0, roofType: 'pyramid', roofH: 9, needle: 22, floorH: fh, bay: 3.8, shops: true, gear: 0 });
}

function genTowers(c, o) {
  const leaves = [];
  kd(c.rng, c.L, o.minLeaf, o.maxArea, leaves);
  let big = 0;
  leaves.forEach((l, i) => { if (area(l) > area(leaves[big])) big = i; });
  leaves.forEach((leaf, i) => {
    if (o.plazaChance && i !== big && c.chance(o.plazaChance)) { plaza(c, shrink(leaf, 1), 0xa9a69d, 4); return; }
    const r = shrink(leaf, o.gap);
    c.building(o.landmark && i === big ? landmarkTower(c, r, o.landmark) : tower(c, r, o));
  });
  c.decal(R(c.L.x0, c.L.z0, c.L.x1, c.L.z1), LOT, 0x8d8b85);
}

// ---- Times Square (spawn) ------------------------------------------------------------
function genTimes(c) {
  const L = c.L;
  c.decal(L, LOT, 0x6f7176);
  const corner = (r, h, sides) => {
    const b = blk(c, r, h, { skin: 'glass', wall: c.pick(PAL.spandrel), glass: c.pick(PAL.glass), trim: 0x30383f, roof: 0x4a4d52, floorH: 4, bay: 3.8, gear: 3 });
    b.boards = [];
    for (const side of sides) {
      const alongX = side === 's' || side === 'n';
      const a0 = (alongX ? r.x0 : r.z0) + 2, a1 = (alongX ? r.x1 : r.z1) - 2, p = side === 'e' ? r.x1 : side === 'w' ? r.x0 : side === 's' ? r.z1 : r.z0;
      const cells = 3 + Math.floor(c.rng() * 2);
      for (const [ya, yb] of [[6, 17], [19, 31], [33, 46]]) {
        if (yb > h - 6) continue;
        const cols = Array.from({ length: cells }, () => c.pick(PAL.boards));
        b.boards.push({ side, p, a: a0, b: a1, ya, yb, cols });
      }
    }
    c.building(b);
  };
  const cw = 30, cd = 32;
  corner(R(L.x0, L.z0, L.x0 + cw, L.z0 + cd), 124, ['e', 's']);
  corner(R(L.x1 - cw, L.z0, L.x1, L.z0 + cd), 96, ['w', 's']);
  corner(R(L.x0, L.z1 - cd, L.x0 + cw, L.z1), 140, ['e', 'n']);
  corner(R(L.x1 - cw, L.z1 - cd, L.x1, L.z1), 108, ['w', 'n']);
  for (let i = 0; i < 8; i++) {                                    // red TKTS-style steps
    const z0 = 6 + i * 0.8;
    c.box(-8, z0, 8, z0 + 0.8, CURB, CURB + 0.32 * (i + 1), 0xc2272d, 0xd7363b);
  }
  c.decal(R(-14, -16, 14, 6), PATH, 0x8a8c91);
  c.reserve(R(-14, -16, 14, 16));
  dress(c, { cars: 0.35, taxi: 0.5, lampEvery: 20 });
}

// ---- Nizami (Baku limestone boulevard blocks) ------------------------------------------
function genNizami(c) {
  const leaves = [];
  kd(c.rng, c.L, 15, 1600, leaves);      // lots are smaller since the pavements got wider, so split a bit finer
  const baseF = c.pick([5, 6, 6, 7]), hip = c.chance(0.6);
  const roof = c.pick([0x70757a, 0x9a5e45]);
  for (const leaf of leaves) {
    const r = shrink(leaf, 0.3), floors = baseF + (c.chance(0.25) ? 1 : 0) - (c.chance(0.15) ? 1 : 0), h = floors * 3.7;
    const mk = (rr) => blk(c, rr, h, { skin: 'stone', wall: c.pick(PAL.limestone), trim: 0xf0e8d2, glass: 0x3b434b, roofType: hip ? 'hip' : 'flat', roofH: 4.5, roof, floorH: 3.7, bay: 3.9, shops: true, balcony: true, gear: 2 });
    if (r.x1 - r.x0 >= 34 && r.z1 - r.z0 >= 34) courtyard(c, ringBlock(c, r, { depth: 13, wMin: 12, wMax: 20, make: (hr) => mk(hr) }), { trees: 8, ground: 0xb9ad8f });
    else c.building(mk(r));
  }
  c.decal(c.L, LOT, 0x9a9788);
  dress(c, { cars: 0.5, treeEvery: 12, treeSize: 0.8 });
}

// ---- Berlin (perimeter blocks, uniform eaves) ----------------------------------------------
function genBerlin(c) {
  if (c.cx === -1 && c.cz === 1) return genTvPlaza(c);
  const roof = c.pick([0x59606a, 0xa5513a]), floors = 6, h = floors * 3.7;
  const inner = ringBlock(c, c.L, {
    depth: 14, wMin: 11, wMax: 19,
    make: (hr) => blk(c, hr, h, { skin: 'plaster', wall: c.pick(PAL.berlin), trim: 0xf3ecdc, glass: c.pick(PAL.winDark), roofType: 'gable', roofH: 6, roof, floorH: 3.7, bay: 3.8, shops: true, balcony: true })
  });
  courtyard(c, inner, { trees: 12, sheds: 2, ground: 0xa9a182 });
  c.decal(c.L, LOT, 0x8f9186);
  dress(c, { cars: 0.6, treeEvery: 11 });
}

function genTvPlaza(c) {
  const L = c.L, xc = (L.x0 + L.x1) / 2, zc = (L.z0 + L.z1) / 2;
  c.decal(L, LOT, 0xb9b6ac);
  const tv = { kind: 'tv', x: xc, z: zc, w: 15, d: 15, h: 150, col: [{ x: xc, y: CURB + 75, z: zc, hx: 7.5, hy: 75, hz: 7.5 }] };
  c.building(tv);
  for (const [r, f] of [[R(L.x0, L.z0, L.x0 + 36, L.z0 + 14), 11], [R(L.x1 - 36, L.z1 - 14, L.x1, L.z1), 9]]) {
    c.building(blk(c, r, f * 2.9, { skin: 'panel', wall: c.pick(PAL.panel), trim: 0xe8e4da, glass: 0x4b5a68, panels: [0xc57b3a, 0x6a8f9c], floorH: 2.9, bay: 3.0, gear: 2 }));
  }
  c.box(xc - 7, zc + 16, xc + 7, zc + 30, CURB, CURB + 0.5, 0x9a9a98, 0x4f8fb0);        // fountain basin
  for (let i = 0; i < 10; i++) c.tree(c.rnd(L.x0 + 3, L.x1 - 3), c.rnd(L.z0 + 3, L.z1 - 3), 'round', c.rnd(0.9, 1.2), 2);
  dress(c, { cars: 0.5, treeEvery: 14 });
}

// ---- Brandenburg Gate / Pariser Platz ---------------------------------------------------
function genPariser(c) {
  const L = c.L, h = 24;
  const north = R(L.x0, L.z0, L.x1, L.z0 + 24), south = R(L.x1 - (L.x1 - L.x0), L.z1 - 24, L.x1, L.z1);
  for (const r of [north, south]) c.building(blk(c, r, h, { skin: 'stone', wall: 0xdcd3bd, trim: 0xf1ead8, glass: 0x3b434b, roofType: 'flat', floorH: 4, bay: 4, shops: true, gear: 2 }));
  const plz = R(L.x0, north.z1, L.x1, south.z0), zc = (plz.z0 + plz.z1) / 2;
  c.decal(plz, LOT, 0xcfc6b0);
  const gx = L.x0 + 16, width = Math.min(36, plz.z1 - plz.z0 - 4), cols = 6, depth = 11;
  const gate = { kind: 'gate', x: gx, z: zc, w: depth, d: width, h: 20, width, depth, cols, colH: 13, col: [] };
  const st = (width - 4.8) / (cols - 1);
  for (const dx of [-depth / 2 + 1.2, depth / 2 - 1.2]) for (let i = 0; i < cols; i++) gate.col.push({ x: gx + dx, y: CURB + 7, z: zc - width / 2 + 2.4 + i * st, hx: 0.95, hy: 7, hz: 0.95 });
  c.building(gate);
  for (let t = plz.x0 + 28; t < plz.x1 - 4; t += 10) { c.tree(t, plz.z0 + 3, 'round', 1.1, 1); c.tree(t, plz.z1 - 3, 'round', 1.1, 1); }
  dress(c, { cars: 0.4, treeEvery: 14 });
}

// ---- Brownstones (New York rows) -----------------------------------------------------------
function genBrownstone(c) {
  const baseF = c.pick([4, 4, 5]);
  const inner = ringBlock(c, c.L, {
    depth: 15, wMin: 5.2, wMax: 6.8,
    make: (hr, info) => {
      const floors = baseF + (c.chance(0.12) ? 1 : 0), h = floors * 3.3, wall = c.pick(PAL.brown);
      const cxm = (hr.x0 + hr.x1) / 2, czm = (hr.z0 + hr.z1) / 2;
      if (c.chance(0.85)) {                                           // stoop in front of the door
        const f = info.front;
        const stoop = (x0, z0, x1, z1) => { c.box(x0, z0, x1, z1, CURB, CURB + 1.0, 0xb9ada0, 0xcfc4b4); c.reserve(R(x0, z0, x1, z1)); };
        if (f === 'n') stoop(cxm - 1.0, hr.z0 - 1.6, cxm + 1.0, hr.z0);
        if (f === 's') stoop(cxm - 1.0, hr.z1, cxm + 1.0, hr.z1 + 1.6);
        if (f === 'w') stoop(hr.x0 - 1.6, czm - 1.0, hr.x0, czm + 1.0);
        if (f === 'e') stoop(hr.x1, czm - 1.0, hr.x1 + 1.6, czm + 1.0);
      }
      return blk(c, hr, h, { skin: 'brick', wall, trim: 0xe7dfd0, glass: c.pick(PAL.winDark), roof: 0x4c4a48, roofType: 'flat', floorH: 3.3, bay: 3.0, gear: 0 });
    }
  });
  courtyard(c, inner, { trees: 14, ground: 0x7fa060 });
  c.decal(c.L, LOT, 0x9d9a94);
  dress(c, { cars: 0.6, taxi: 0.1, treeEvery: 10 });
}

// ---- Soviet panel-block estates (Baku east) ----------------------------------------------
function genPlatten(c) {
  const L = c.L, lw = L.x1 - L.x0, ld = L.z1 - L.z0, alongX = c.chance(0.5);
  const slabLen = Math.min(78, (alongX ? lw : ld) - 10), dep = 12.6, cross = alongX ? ld : lw;
  const n = cross >= 3 * dep + 2 * 20 + 8 ? 3 : 2, gap = (cross - n * dep) / (n + 1);
  c.decal(L, LOT, 0x8d9378);
  for (let i = 0; i < n; i++) {
    const c0 = (alongX ? L.z0 : L.x0) + gap * (i + 1) + dep * i;
    const a0 = (alongX ? L.x0 : L.z0) + c.rnd(2, (alongX ? lw : ld) - slabLen - 2);
    const r = alongX ? R(a0, c0, a0 + slabLen, c0 + dep) : R(c0, a0, c0 + dep, a0 + slabLen);
    const floors = c.pick([5, 9, 9, 11]);
    c.building(blk(c, r, floors * 2.9, { skin: 'panel', wall: c.pick(PAL.panel), trim: 0xe8e4da, glass: 0x4b5a68, panels: [0xc57b3a, 0x6a8f9c, 0xb35a4b], floorH: 2.9, bay: 3.0, gear: 2 }));
  }
  for (let t = 0; t < 40; t++) {                                       // kindergarten, then trees
    const w = 18, d = 10, x = c.rnd(L.x0 + 2, L.x1 - w - 2), z = c.rnd(L.z0 + 2, L.z1 - d - 2), r = R(x, z, x + w, z + d);
    if (c.free(r, 3)) { c.building(blk(c, r, 7, { skin: 'plaster', wall: 0xe6d9b0, glass: 0x3b434b, roofType: 'gable', roofH: 2.8, roof: 0x9a5e45, floorH: 3.5, bay: 3.6 })); break; }
  }
  for (let t = 0; t < 70; t++) c.tree(c.rnd(L.x0 + 2, L.x1 - 2), c.rnd(L.z0 + 2, L.z1 - 2), c.chance(0.35) ? 'pine' : 'round', c.rnd(0.8, 1.3), 2.5);
  dress(c, { cars: 0.3, treeEvery: 12 });
}

// ---- Old City (Icherisheher): lanes, sandstone, domes, the sea wall, Maiden Tower ------------
function genOldCity(c) {
  const L = c.L;
  let area0 = L;
  if (c.cz === -3) {                                                   // fortress wall facing the sea road, with gates
    const z0 = L.z0, xc = (L.x0 + L.x1) / 2, gates = [xc - 3, xc + 3];
    for (const [a, b] of [[L.x0, gates[0]], [gates[1], L.x1]]) {
      c.building({ kind: 'wall', x: (a + b) / 2, z: z0 + 1, w: b - a, d: 2, h: 7, wall: 0xc2a678, col: [{ x: (a + b) / 2, y: CURB + 3.5, z: z0 + 1, hx: (b - a) / 2, hy: 3.5, hz: 1 }] });
    }
    area0 = R(L.x0, L.z0 + 5, L.x1, L.z1);
  }
  c.decal(L, LOT, 0xb8a98a);
  const keep = (c.cx === -2 && c.cz === -3) ? R(-18, area0.z0 + 8, 18, area0.z0 + 44) : null;
  if (keep) {
    const kx = 0, kz = (keep.z0 + keep.z1) / 2;
    c.building({ kind: 'maiden', x: kx, z: kz, w: 17, d: 17, h: 29, r: 8.5, col: [{ x: kx, y: CURB + 15, z: kz, hx: 8.8, hy: 15, hz: 8.8 }] });
  }
  const leaves = [];
  kd(c.rng, area0, 13, 900, leaves);
  const palace = c.cx === -3 && c.cz === -3;
  for (const leaf of leaves) {
    const r = shrink(leaf, 2.6);
    if (r.x1 - r.x0 < 7 || r.z1 - r.z0 < 7) continue;
    if (keep && c.free(r) === false) continue;
    if (keep && r.x0 < keep.x1 && r.x1 > keep.x0 && r.z0 < keep.z1 && r.z1 > keep.z0) continue;
    const floors = c.pick([2, 2, 3, 3, 4]), h = floors * 3.2;
    const b = blk(c, r, h, { skin: 'stone', wall: c.pick(PAL.oldstone), trim: 0xd9caa5, glass: 0x3a2f28, floorH: 3.2, bay: 3.0, gear: 1 });
    if ((r.x1 - r.x0 >= 15 && r.z1 - r.z0 >= 15) && c.chance(palace ? 0.6 : 0.18)) b.domes = [{ x: b.x, z: b.z, r: Math.min(r.x1 - r.x0, r.z1 - r.z0) * 0.28, col: c.pick([0x4f8f8a, 0x6a8f9c, 0x9aa3a0]) }];
    c.building(b);
  }
  dress(c, { cars: 0.15, lampEvery: 20 });
}

// ---- parks ------------------------------------------------------------------------------------
function genPark(c, o) {
  const L = c.L, xc = (L.x0 + L.x1) / 2, zc = (L.z0 + L.z1) / 2, pw = 3.5;
  c.decal(L, LOT, o.grass ?? 0x6f9a4e);
  const paths = [R(L.x0, zc - pw / 2, L.x1, zc + pw / 2), R(xc - pw / 2, L.z0, xc + pw / 2, L.z1)];
  if (o.loop) {
    const i = 14;
    paths.push(R(L.x0 + i, L.z0 + i, L.x1 - i, L.z0 + i + pw), R(L.x0 + i, L.z1 - i - pw, L.x1 - i, L.z1 - i), R(L.x0 + i, L.z0 + i, L.x0 + i + pw, L.z1 - i), R(L.x1 - i - pw, L.z0 + i, L.x1 - i, L.z1 - i));
  }
  for (const p of paths) { c.decal(p, PATH, o.path ?? 0xc8bd9d); c.reserve(p); }
  if (o.pond) {
    const sx = c.chance(0.5) ? 1 : -1, sz = c.chance(0.5) ? 1 : -1, w = 28, d = 20;
    const px = xc + sx * 24, pz = zc + sz * 22, r = R(px - w / 2, pz - d / 2, px + w / 2, pz + d / 2);
    c.decal(r, TOP, 0x4a7fa3); c.reserve(R(r.x0 - 1, r.z0 - 1, r.x1 + 1, r.z1 + 1));
  }
  if (o.field) { const r = R(xc - 34, zc - 30, xc - 6, zc - 8); c.decal(r, PATH, 0x84b65e); c.reserve(r); }
  for (let i = 0; i < (o.rocks ?? 0); i++) {
    const w = c.rnd(2.5, 5), d = c.rnd(2.5, 4.5), x = c.rnd(L.x0 + 4, L.x1 - 9), z = c.rnd(L.z0 + 4, L.z1 - 9), r = R(x, z, x + w, z + d);
    if (c.free(r, 1)) { const h = c.rnd(1.2, 2.8); c.box(x, z, x + w, z + d, CURB, CURB + h, 0x8a8577, 0x9a9484); c.reserve(r); }
  }
  if (o.pavilion) {
    const r = R(xc + 8, zc + 8, xc + 22, zc + 18);
    if (c.free(r)) c.building(blk(c, r, 5, { skin: 'plaster', wall: 0xe8e0cc, trim: 0xf6f0e0, glass: 0x3b434b, roofType: 'hip', roofH: 3.2, roof: 0x9a5e45, floorH: 5, bay: 4 }));
  }
  for (let i = 0; i < o.trees; i++) c.tree(c.rnd(L.x0 + 1.5, L.x1 - 1.5), c.rnd(L.z0 + 1.5, L.z1 - 1.5), c.chance(o.pine ?? 0.3) ? 'pine' : 'round', c.rnd(0.85, 1.5), 1.6);
  for (let i = 0; i < 6; i++) {
    const horiz = i % 2 === 0, t = c.rnd(L.x0 + 10, L.x1 - 10), u = c.rnd(L.z0 + 10, L.z1 - 10);
    if (horiz) bench(c, t, zc + pw / 2 + 0.6, 'x'); else bench(c, xc + pw / 2 + 0.6, u, 'z');
  }
  for (let t = L.x0 + 14; t < L.x1 - 6; t += 24) { c.out.lamps.push({ x: t, z: zc - pw / 2 - 0.5, dx: 0, dz: 1 }); c.collider({ x: t, y: CURB + 3.5, z: zc - pw / 2 - 0.5, hx: 0.14, hy: 3.5, hz: 0.14 }); }
  dress(c, { cars: o.cars ?? 0.25, treeEvery: 13 });
}

// ---- seaside boulevard (Baku) ------------------------------------------------------------
function genBoulevard(c) {
  const { L, lay } = c, zProm = L.z0 + 13;
  c.decal(L, LOT, 0x6f9a4e);
  c.decal(R(lay.x0, lay.z0 + 0.9, lay.x1, zProm), PATH, 0xd9d0bb);
  const mainZ = L.z0 + 30, pw = 4;
  const paths = [R(L.x0, mainZ - pw / 2, L.x1, mainZ + pw / 2), R(L.x0 + 20, zProm, L.x0 + 20 + pw, L.z1), R(L.x1 - 20 - pw, zProm, L.x1 - 20, L.z1)];
  for (const p of paths) { c.decal(p, TOP, 0xc8bd9d); c.reserve(p); }
  const xc = (L.x0 + L.x1) / 2, zc = (zProm + L.z1) / 2 + 6;
  if (c.cx === 2) {                                                    // Baku-Eye style ferris wheel
    const w = { kind: 'ferris', x: xc, z: zc, w: 26, d: 8, h: 50, r: 22, hub: 27, col: [] };
    for (const sx of [-1, 1]) for (const dz of [-3.2, 3.2]) w.col.push({ x: xc + sx * 12, y: CURB + 1.5, z: zc + dz, hx: 0.9, hy: 1.5, hz: 0.9 });
    c.building(w);
    c.decal(R(xc - 20, zc - 14, xc + 20, zc + 14), TOP, 0xc9c0ae);
    c.reserve(R(xc - 20, zc - 14, xc + 20, zc + 14));
  } else if (c.cx === 0) {                                             // fountain plaza
    c.decal(R(xc - 26, zc - 26, xc + 26, zc + 26), TOP, 0xd3cab4);
    c.box(xc - 9, zc - 9, xc + 9, zc + 9, CURB, CURB + 0.9, 0xcfc8b4, 0x4a8fb8);
    c.out.props.push({ kind: 'cyl', x: xc, z: zc, r: 0.5, y0: CURB, y1: CURB + 6, col: 0xcfe8f5, sides: 6 });
    c.reserve(R(xc - 26, zc - 26, xc + 26, zc + 26));
  } else if (c.cx === -2) {                                            // glass pavilion
    const r = R(xc - 20, zc - 10, xc + 20, zc + 10);
    c.building(blk(c, r, 12, { skin: 'glass', wall: 0xd9d6cc, glass: 0x5f8fa8, trim: 0xe8e4da, floorH: 6, bay: 5, roof: 0xe0ddd2 }));
  }
  for (let i = 0; i < 2; i++) {                                         // kiosks
    const w = 6, d = 4, x = c.rnd(L.x0 + 4, L.x1 - 10), z = c.rnd(zProm + 3, L.z1 - 8), r = R(x, z, x + w, z + d);
    if (c.free(r, 3)) c.building(blk(c, r, 3.4, { skin: 'plaster', wall: c.pick([0xe4b062, 0xe08a6a, 0x8fc2d4, 0xf0e3b8]), trim: 0xffffff, glass: 0x3b434b, roofType: 'hip', roofH: 1.4, roof: 0x8a5a45, floorH: 3.4, bay: 3 }));
  }
  for (let t = L.x0 + 4; t < L.x1 - 2; t += 9) c.tree(t, zProm - 1.2, 'palm', 1.0 + c.rng() * 0.25, 0.8);
  for (let t = L.x0 + 7; t < L.x1 - 2; t += 14) { c.tree(t, mainZ - pw / 2 - 1.4, 'palm', 1.0, 1); c.tree(t + 7, mainZ + pw / 2 + 1.4, 'palm', 1.0, 1); }
  for (let i = 0; i < 18; i++) c.tree(c.rnd(L.x0 + 2, L.x1 - 2), c.rnd(zProm + 2, L.z1 - 2), 'round', c.rnd(0.9, 1.3), 2.5);
  for (let t = L.x0 + 16; t < L.x1 - 8; t += 24) bench(c, t, lay.z0 + 3.6, 'x');
  for (let t = L.x0 + 12; t < L.x1 - 6; t += 20) { c.out.lamps.push({ x: t, z: lay.z0 + 2, dx: 0, dz: 1 }); c.collider({ x: t, y: CURB + 3.5, z: lay.z0 + 2, hx: 0.14, hy: 3.5, hz: 0.14 }); }
  dress(c, { cars: 0.25, lamps: false, treeEvery: 0 });
  c.out.seawall = true;
}

// ---- Flame Towers ---------------------------------------------------------------------------
function genFlame(c) {
  const L = c.L, xc = (L.x0 + L.x1) / 2, zc = (L.z0 + L.z1) / 2;
  c.decal(L, LOT, 0xc9c5b8);
  const t = [{ x: xc - 18, z: zc + 4, rx: 15, rz: 11, h: 190, leanX: 3, leanZ: -5 }, { x: xc + 10, z: zc - 14, rx: 13, rz: 10, h: 175, leanX: -2, leanZ: -4 }, { x: xc + 20, z: zc + 18, rx: 13, rz: 10, h: 160, leanX: -5, leanZ: 3 }];
  const x0 = Math.min(...t.map((q) => q.x - q.rx)), x1 = Math.max(...t.map((q) => q.x + q.rx)), z0 = Math.min(...t.map((q) => q.z - q.rz)), z1 = Math.max(...t.map((q) => q.z + q.rz));
  const b = { kind: 'flame', x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: 190, towers: t, col: t.map((q) => ({ x: q.x, y: CURB + q.h / 2, z: q.z, hx: q.rx, hy: q.h / 2, hz: q.rz })) };
  c.building(b);
  for (let i = 0; i < 24; i++) c.tree(c.rnd(L.x0 + 2, L.x1 - 2), c.rnd(L.z0 + 2, L.z1 - 2), c.chance(0.4) ? 'pine' : 'round', c.rnd(0.9, 1.3), 2.5);
  dress(c, { cars: 0.25, treeEvery: 14 });
}

// ---- Government House ------------------------------------------------------------------------
function genGov(c) {
  const L = c.L, xc = (L.x0 + L.x1) / 2, zc = (L.z0 + L.z1) / 2, back = L.z1;
  c.decal(L, LOT, 0xb7b09c);
  c.decal(R(L.x0, L.z0, L.x1, back - 30), PATH, 0xcfc8b2);
  const mw = 72, wing = (L.x1 - L.x0 - mw) / 2, fh = 4.2;
  const mainR = R(xc - mw / 2, back - 28, xc + mw / 2, back);
  const tiers = [{ x: xc, z: (mainR.z0 + mainR.z1) / 2, w: mw, d: 28, h: snap(28, fh) }, { x: xc, z: (mainR.z0 + mainR.z1) / 2 - 1, w: 22, d: 20, h: snap(26, fh) }];
  c.building(blk(c, mainR, 0, { tiers, skin: 'stone', wall: 0xd8cdb0, trim: 0xf3ebd6, glass: 0x3b434b, roofType: 'pyramid', roofH: 14, needle: 12, floorH: fh, bay: 4.2, shops: false, gear: 0 }));
  if (wing >= 6) for (const r of [R(L.x0, back - 22, L.x0 + wing, back), R(L.x1 - wing, back - 22, L.x1, back)]) c.building(blk(c, r, snap(22, fh), { skin: 'stone', wall: 0xd2c7aa, trim: 0xf3ebd6, glass: 0x3b434b, floorH: fh, bay: 4.2, gear: 0 }));
  const fz = zc - 6, ph = 34;                                           // flag pole + flag
  c.out.props.push({ kind: 'beam', a: [xc, CURB, fz], b: [xc, CURB + ph, fz], t: 0.5, col: 0xcfd5da });
  c.collider({ x: xc, y: CURB + ph / 2, z: fz, hx: 0.3, hy: ph / 2, hz: 0.3 });
  [0x00b5e2, 0xef3340, 0x509e2f].forEach((col, i) => {
    const ya = CURB + ph - 1.2 * (i + 1), yb = ya + 1.2;
    c.out.props.push({ kind: 'quad', side: 's', plane: fz + 0.02, a: xc + 0.3, b: xc + 8.3, ya, yb, col });
    c.out.props.push({ kind: 'quad', side: 'n', plane: fz - 0.02, a: xc + 0.3, b: xc + 8.3, ya, yb, col });
  });
  c.reserve(R(xc - 1, fz - 1, xc + 9, fz + 1));
  for (let t = L.x0 + 4; t < L.x1 - 4; t += 10) { c.tree(t, L.z0 + 3, 'round', 1.1, 1); }
  for (let i = 0; i < 12; i++) c.tree(c.rnd(L.x0 + 2, L.x1 - 2), c.rnd(L.z0 + 6, back - 34), 'round', c.rnd(0.9, 1.2), 3);
  dress(c, { cars: 0.3, treeEvery: 14 });
}

// ---- coastal park (island rim) -----------------------------------------------------------
// Each side is described as u = along the coast, v = metres from the city edge towards the sea.
function genShore(c) {
  const N = WORLD.CITY_RADIUS_CHUNKS, sides = [];
  if (c.cx > N) sides.push({ pt: (u, v) => [v - HALF, u], road: (e) => roadH(c.cz + e), in: [-1, 0] });
  if (c.cx < -N) sides.push({ pt: (u, v) => [HALF - v, u], road: (e) => roadH(c.cz + e), in: [1, 0] });
  if (c.cz > N) sides.push({ pt: (u, v) => [u, v - HALF], road: (e) => roadV(c.cx + e), in: [0, -1] });
  if (c.cz === -N) sides.push({ pt: (u, v) => [u, HALF - v], road: () => 0, in: [0, 1] });   // northern tip of the side coasts
  const rect = (s, u0, v0, u1, v1) => { const a = s.pt(u0, v0), b = s.pt(u1, v1); return R(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])); };
  const paint = (r, y, col) => { c.out.decals.push({ ...r, y, col }); };
  const path = (r, y, col) => { paint(r, y, col); c.reserve(r); };
  for (const s of sides) {
    path(rect(s, -HALF, 98, HALF, 118.8), 0.05, 0xd9d0bb);          // seaside promenade
    path(rect(s, -HALF, 40, HALF, 45), 0.03, 0xc8bd9d);             // inner walking path
    for (const e of [-1, 0]) {                                      // every road ends in a paved park entrance
      const w = s.road(e) / 2, u = e ? -HALF : HALF;
      if (w) path(rect(s, u, 0, u - Math.sign(u) * w, 98), 0.04, 0xbfb6a2);
    }
    c.box(...Object.values(rect(s, -HALF, 118.8, HALF, 119.7)), -1.5, 1, 0x9d968a, 0xd9d3c4);   // stone sea wall
    c.box(...Object.values(rect(s, -HALF, 119.1, HALF, 119.25)), 1.5, 1.6, 0x3a4248, 0x3a4248, false);
    const w = rect(s, -HALF, 119.2, HALF, 120);                     // invisible barrier: nobody drives into the sea
    c.collider({ x: (w.x0 + w.x1) / 2, y: 10, z: (w.z0 + w.z1) / 2, hx: (w.x1 - w.x0) / 2, hy: 20, hz: (w.z1 - w.z0) / 2 });
    for (let u = -HALF + 6; u < HALF - 4; u += 4) if (u % 12 === 2 || u % 12 === -10) c.box(...Object.values(rect(s, u, 119.1, u + 0.15, 119.25)), 1, 1.5, 0x3a4248, 0x3a4248, false);
    for (let u = -HALF + 8; u < HALF - 4; u += 12) c.tree(...s.pt(u, 95), 'palm', 1.1, 0.5);
    for (let u = -HALF + 14; u < HALF - 8; u += 24) {
      const [x, z] = s.pt(u, 115);
      bench(c, ...s.pt(u + 8, 115), s.in[0] ? 'z' : 'x');
      c.out.lamps.push({ x, z, dx: s.in[0], dz: s.in[1] });
      c.collider({ x, y: 3.5, z, hx: 0.14, hy: 3.5, hz: 0.14 });
    }
  }
  for (let i = 0; i < 70; i++) c.tree(c.rnd(2 - HALF, HALF - 2), c.rnd(2 - HALF, HALF - 2), c.chance(0.15) ? 'palm' : 'round', c.rnd(0.9, 1.4), 2);
  for (const t of c.out.trees) t.y = 0;
}

// ---------------------------------------------------------------------------------------
export function generateChunk(cx, cz) {
  return buildDistrict(cx, cz);
}
function buildDistrict(cx, cz) {
  const kind = chunkKind(cx, cz);
  const c = makeCtx(cx, cz, kind);
  const out = c.out;
  if (kind === 'sea') {
    out.water = true;
    if (cz === -(WORLD.CITY_RADIUS_CHUNKS + 1) && Math.abs(cx) <= WORLD.CITY_RADIUS_CHUNKS) out.colliders.push({ x: 0, y: 10, z: HALF - 0.6, hx: HALF, hy: 20, hz: 0.6 });   // invisible wall at the shoreline
    return out;
  }
  if (!isUrban(kind)) { genShore(c); return out; }
  switch (kind) {
    case 'midtown': genTowers(c, { minH: 40, maxH: 200, glass: 0.35, brick: 0.2, gap: 0.8, minLeaf: 23, maxArea: 2200, landmark: cx === -1 && cz === -1 ? 'empire' : cx === 1 && cz === -1 ? 'chrysler' : null }); dress(c, { cars: 0.6, taxi: 0.35, treeEvery: 20 }); break;
    case 'modern': genTowers(c, { minH: 60, maxH: 220, glass: 0.8, brick: 0, gap: 3, minLeaf: 27, maxArea: 3000, plazaChance: 0.18 }); dress(c, { cars: 0.35, treeEvery: 14 }); break;
    case 'times': genTimes(c); break;
    case 'nizami': genNizami(c); break;
    case 'berlin': genBerlin(c); break;
    case 'pariser': genPariser(c); break;
    case 'brownstone': genBrownstone(c); break;
    case 'plattenbau': genPlatten(c); break;
    case 'oldcity': genOldCity(c); break;
    case 'tiergarten': genPark(c, { trees: 90, pine: 0.25, pond: true, grass: 0x5f8a46, loop: true }); break;
    case 'centralpark': genPark(c, { trees: cz === 1 ? 60 : 40, pine: 0.2, pond: cz === 1, field: cz === 2, rocks: 5, loop: false, pavilion: cz === 2 }); break;
    case 'hillpark': genPark(c, { trees: 60, pine: 0.45, rocks: 3, pavilion: true, grass: 0x6a9448 }); break;
    case 'boulevard': genBoulevard(c); break;
    case 'flame': genFlame(c); break;
    case 'govhouse': genGov(c); break;
    default: throw new Error('no generator for ' + kind);
  }
  return out;
}

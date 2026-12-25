// Procedural tree models: tapered trunk and branches (bark texture) plus textured leaf cards.
// Sizes are metres at scale 1. Built once per variant and shared by every instance. No Three.js here.
import { makeRng } from '../utils/math.js';

const DIR = 'assets/textures/trees/';
export const TREE_TEXTURES = {
  bark: DIR + 'bark.webp', barkPalm: DIR + 'bark_palm.webp',
  plane: DIR + 'leaf_plane.webp', oval: DIR + 'leaf_oval.webp', pine: DIR + 'leaf_pine.webp', willow: DIR + 'leaf_willow.webp', palm: DIR + 'leaf_palm.webp'
};
export const SPECIES = {
  plane: { bark: 'bark', leaf: 'plane', height: 11.5 },
  oval: { bark: 'bark', leaf: 'oval', height: 10 },
  willow: { bark: 'bark', leaf: 'willow', height: 9 },
  pine: { bark: 'bark', leaf: 'pine', height: 12.5 },
  palm: { bark: 'barkPalm', leaf: 'palm', height: 11.5 }
};
// One broadleaf kind per block, like real street planting. It keeps draw calls low and is the same near and far,
// so a tree never changes shape as you approach.
export const speciesOf = (t, cx, cz) => t.type !== 'round' ? t.type : ['plane', 'oval', 'plane', 'willow', 'oval'][Math.abs(cx * 3 + cz * 7) % 5];

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const buffers = () => ({ p: [], n: [], u: [], c: [], i: [] });
function vert(b, p, n, u, v, shade = 1) { b.p.push(...p); b.n.push(...n); b.u.push(u, v); b.c.push(shade, shade, shade); return b.p.length / 3 - 1; }
const pack = (b) => ({ positions: new Float32Array(b.p), normals: new Float32Array(b.n), uvs: new Float32Array(b.u), colors: new Float32Array(b.c), indices: new Uint16Array(b.i) });

// tapered tube along a polyline
function tube(b, pts, radii, sides) {
  let v = 0;
  const rings = pts.map((p, k) => {
    const d = norm(add(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)], -1));
    const e = norm(cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1])), f = cross(d, e);
    if (k) v += Math.hypot(...add(p, pts[k - 1], -1)) / 1.6;
    const ring = [];
    for (let s = 0; s <= sides; s++) {
      const a = s / sides * Math.PI * 2, n = add([e[0] * Math.cos(a), e[1] * Math.cos(a), e[2] * Math.cos(a)], f, Math.sin(a));
      ring.push(vert(b, add(p, n, radii[k]), n, s / sides * Math.max(1, Math.round(radii[0] * 8)), v));
    }
    return ring;
  });
  for (let k = 0; k + 1 < rings.length; k++) for (let s = 0; s < sides; s++) {
    const a = rings[k][s], c = rings[k][s + 1], d = rings[k + 1][s], e = rings[k + 1][s + 1];
    b.i.push(a, c, d, c, e, d);
  }
}

// one square leaf card; normals point out of the crown so it is lit as a volume
function card(b, rng, pos, size, centre, radius, flat = 0) {
  const out = add(pos, centre, -1), n = norm(add(norm(out), [0, 1, 0], 0.55));
  const face = norm([rng() - 0.5, (rng() - 0.5) * (1 - flat) + flat * 1.6, rng() - 0.5]);
  const r = norm(cross(face, Math.abs(face[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), up = cross(r, face), h = size / 2;
  const depth = Math.min(1, Math.hypot(out[0] / radius[0], out[1] / radius[1], out[2] / radius[2]));
  const shade = 0.5 + 0.4 * depth + 0.18 * Math.max(-0.5, out[1] / radius[1]);      // darker inside and underneath
  const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => vert(b, add(add(pos, r, x * h), up, y * h), n, (x + 1) / 2, (y + 1) / 2, shade));
  b.i.push(q[0], q[1], q[2], q[0], q[2], q[3]);
}

function broadleaf(rng, far, o) {
  const wood = buffers(), leaves = buffers(), sides = far ? 4 : 7;
  const centre = [0, o.cy, 0], radius = [o.rx, o.ry, o.rx];
  const trunk = [[0, -0.3, 0], [0, 0.35, 0], [0.04, 2, 0.02], [-0.05, 3.6, 0.04], [0.08, o.cy - 0.3, -0.05], [0, o.cy + o.ry * 0.7, 0]];
  tube(wood, trunk, [0.46, 0.3, 0.25, 0.21, 0.13, 0.03], sides);
  if (!far) for (let k = 0; k < 5; k++) {                           // surface roots
    const a = k * 1.26 + rng() * 0.5, x = Math.cos(a), z = Math.sin(a);
    tube(wood, [[x * 0.15, 0.4, z * 0.15], [x * 0.4, 0.08, z * 0.4], [x * 0.75, -0.08, z * 0.75]], [0.13, 0.08, 0.02], 4);
  }
  const tips = [];
  for (let k = 0; k < o.branches; k++) {
    const t = k / o.branches, a = k * 2.4 + rng() * 0.5, y = 3.2 + t * (o.cy - 3);
    const reach = o.rx * (0.95 - 0.35 * t) * (0.8 + rng() * 0.3), rise = 1 + t * 1.6 + rng() * 0.6;
    const at = (f, lift) => [Math.cos(a) * reach * f, y + rise * lift, Math.sin(a) * reach * f];
    const path = [[0, y, 0], at(0.35, 0.5), at(0.7, 0.78), at(1, 1)];
    tube(wood, path, [0.13 - t * 0.05, 0.085 - t * 0.03, 0.05, 0.015], far ? 3 : 5);
    tips.push(path[3], path[2]);
    if (!far) for (const s of [-1, 1]) {
      const from = path[s < 0 ? 1 : 2], b = a + s * (0.6 + rng() * 0.5);
      const end = add(from, [Math.cos(b) * reach * 0.4, 0.5 + rng() * 0.9, Math.sin(b) * reach * 0.4]);
      tube(wood, [from, add(from, add(end, from, -1), 0.55), end], [0.05, 0.03, 0.01], 3);
      tips.push(end);
      for (const q of [-1, 1]) {                                    // thin twigs
        const c = b + q * 0.9, tip = add(end, [Math.cos(c) * 0.7, 0.2 + rng() * 0.6, Math.sin(c) * 0.7]);
        tube(wood, [end, tip], [0.015, 0.004], 3);
      }
    }
  }
  const size = o.card * (far ? 1.85 : 1);
  if (!far) for (const tip of tips) for (let k = 0; k < 4; k++) card(leaves, rng, add(tip, [rng() - 0.5, rng() - 0.4, rng() - 0.5], 0.9), size, centre, radius);
  for (let k = 0; k < (far ? 46 : o.fill); k++) {                  // fill the crown shell
    const y = 1 - 2 * rng(), a = rng() * Math.PI * 2, s = Math.sqrt(1 - y * y), d = 0.55 + 0.45 * rng();
    card(leaves, rng, [Math.cos(a) * s * o.rx * d, o.cy + y * o.ry * d, Math.sin(a) * s * o.rx * d], size, centre, radius);
  }
  return { wood, leaves };
}

function pine(rng, far) {
  const wood = buffers(), leaves = buffers();
  tube(wood, [[0, -0.3, 0], [0, 0.3, 0], [0.03, 4, 0], [-0.02, 8, 0.02], [0, 12, 0]], [0.45, 0.3, 0.22, 0.13, 0.02], far ? 4 : 7);
  const tiers = far ? 7 : 14;
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1), y = 3 + t * 8.6, len = 3.1 * (1 - t) + 0.6, n = far ? 5 : 7;
    for (let j = 0; j < n; j++) {
      const a = k * 1.7 + j / n * Math.PI * 2 + rng() * 0.4, dx = Math.cos(a), dz = Math.sin(a), droop = 0.25 * len * (1 - t);
      const end = [dx * len, y - droop, dz * len];
      if (!far) tube(wood, [[0, y + 0.2, 0], [dx * len * 0.5, y - droop * 0.35, dz * len * 0.5], end], [0.06, 0.035, 0.008], 3);
      for (const [f, size] of far ? [[0.6, 1.5]] : [[0.28, 1.15], [0.58, 1.2], [0.86, 1]])
        card(leaves, rng, [dx * len * f, y - droop * f, dz * len * f], size * (0.55 + len * 0.42), [0, y - 0.6, 0], [len, 1.6, len], 0.7);
    }
  }
  for (let k = 0; k < 4; k++) card(leaves, rng, [0, 11.4 + k * 0.35, 0], 1.3 - k * 0.2, [0, 11, 0], [1, 1.5, 1]);
  return { wood, leaves };
}

function palm(rng, far) {
  const wood = buffers(), leaves = buffers(), top = [0.55, 9, 0];
  const trunk = [[0, -0.3, 0], [0, 0.4, 0], [0.08, 2.5, 0], [0.22, 5, 0], [0.42, 7.4, 0], [0.52, 8.6, 0], top];
  tube(wood, trunk, [0.42, 0.3, 0.23, 0.21, 0.2, 0.34, 0.16], far ? 5 : 9);
  const n = far ? 11 : 22, seg = far ? 3 : 6;
  for (let k = 0; k < n; k++) {
    const a = k * 2.4 + rng() * 0.3, t = k / n, lift = 1.35 - t * 1.5 + rng() * 0.15, len = 3.8 + rng() * 0.9;
    const dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]], shade = 1 - 0.35 * t;
    let p = add(top, [0, 0.2, 0]), angle = lift, prev = null;
    for (let s = 0; s <= seg; s++) {
      const u = s / seg, w = 0.75 * (1 - 0.35 * u * u), nr = norm([dir[0] * 0.3, 1, dir[2] * 0.3]);
      const row = [-1, 0, 1].map((e) => vert(leaves, add(add(p, side, e * w), [0, 1, 0], Math.abs(e) * 0.22), nr, (e + 1) / 2, u, shade));
      if (prev) for (const j of [0, 1]) leaves.i.push(prev[j], prev[j + 1], row[j + 1], prev[j], row[j + 1], row[j]);
      prev = row;
      p = add(p, [dir[0] * Math.cos(angle), Math.sin(angle), dir[2] * Math.cos(angle)], len / seg);
      angle -= (1.7 + rng() * 0.3) / seg;                          // the frond bends under its own weight
    }
  }
  return { wood, leaves };
}

// weeping willow: short trunk, arching limbs, curtains of hanging leaves
function willow(rng, far) {
  const wood = buffers(), leaves = buffers();
  tube(wood, [[0, -0.3, 0], [0, 0.35, 0], [0.12, 1.6, 0.05], [-0.05, 3.2, 0], [0.05, 5.5, 0]], [0.55, 0.36, 0.29, 0.24, 0.08], far ? 4 : 8);
  const curtain = (p, a, w, len) => {                               // a slightly bowed hanging card
    const side = [-Math.sin(a) * w / 2, 0, Math.cos(a) * w / 2], out = [Math.cos(a), 0, Math.sin(a)];
    let prev = null;
    for (const [v, push] of far ? [[0, 0], [1, 0.3]] : [[0, 0], [0.5, 0.35], [1, 0.25]]) {
      const mid = add(add(p, [0, -len * v, 0]), out, push), n = norm([out[0], 0.8 - v * 0.5, out[2]]);
      const row = [-1, 1].map((e) => vert(leaves, add(mid, side, e), n, (e + 1) / 2, 1 - v, 1.1 - 0.3 * v));
      if (prev) leaves.i.push(prev[0], row[0], row[1], prev[0], row[1], prev[1]);
      prev = row;
    }
  };
  const limbs = far ? 8 : 12;
  for (let k = 0; k < limbs; k++) {
    const a = k * 2.4 + rng() * 0.4, reach = 2.2 + rng() * 1.4, y = 3 + k / limbs * 2.2, top = y + 2 + rng();
    const at = (f, h) => [Math.cos(a) * reach * f, h, Math.sin(a) * reach * f];
    const path = [[0, y, 0], at(0.35, top - 0.4), at(0.7, top), at(1, top - 0.8)];
    tube(wood, path, [0.13, 0.08, 0.045, 0.012], far ? 3 : 5);
    for (const q of far ? [path[3], path[2]] : [path[3], path[2], path[1], at(0.85, top - 0.2), at(0.55, top)])
      for (let j = 0; j < 2; j++) curtain(add(q, [rng() - 0.5, rng() * 0.3, rng() - 0.5]), a + (j - 0.5) * 1.6, far ? 1.7 : 1.1, 2.4 + rng() * 1.6);
  }
  return { wood, leaves };
}

const BUILD = {
  willow,
  plane: (r, far) => broadleaf(r, far, { cy: 7.6, rx: 3.5, ry: 3.7, branches: 10, card: 1.35, fill: 150 }),
  oval: (r, far) => broadleaf(r, far, { cy: 6.8, rx: 2.6, ry: 3.3, branches: 9, card: 1.15, fill: 130 }),
  pine, palm
};
const cache = new Map();
export function treeModel(name, lod) {
  const key = name + (lod === 0 ? ':near' : ':far');
  if (!cache.has(key)) {
    const m = BUILD[name](makeRng(name.length * 977 + name.charCodeAt(1)), lod !== 0);
    cache.set(key, { wood: { ...pack(m.wood), key: key + ':wood' }, leaves: { ...pack(m.leaves), key: key + ':leaves' } });
  }
  return cache.get(key);
}

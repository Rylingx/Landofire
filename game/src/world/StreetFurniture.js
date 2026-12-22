import { CURB_HEIGHT as CURB } from './City.js';
import { makeRng } from '../utils/math.js';

// Sidewalk objects: litter bins, bus shelters, cardboard boxes, hydrants, benches.
// Pure data and pure functions (no rendering / physics imports). The same part list drives both the
// colliders (Districts.js) and the drawing (Buildings.js), so what you see is what you bump into.
//
// An item sits on the pavement of one chunk side:
//   { type, x, z, dx, dz, u, ...options }
//   (x, z)   point on the kerb line, in chunk-local coordinates
//   (dx, dz) unit vector pointing from the pavement to the road
//   u        distance from the kerb towards the buildings (the item's own origin)
// Parts are described in "kerb space": a = distance along the kerb, u = distance from the kerb.

export const STREET_TYPES = Object.freeze(['bin', 'busstop', 'cartons', 'hydrant', 'bench']);

const lighten = (c, f) => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f)), g = Math.min(255, Math.round(((c >> 8) & 255) * f)), b = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | b;
};
const CARDBOARD = [0xb08a5c, 0xa57e50, 0xc09a68, 0x9c7648, 0xb89466];

// Rectangle in chunk coordinates for kerb-space ranges a0..a1, u0..u1.
export function kerbRect(it, a0, a1, u0, u1) {
  if (it.dz !== 0) {                                           // road lies north/south, the kerb runs along x
    const za = it.z - it.dz * u0, zb = it.z - it.dz * u1;
    return { x0: it.x + a0, x1: it.x + a1, z0: Math.min(za, zb), z1: Math.max(za, zb) };
  }
  const xa = it.x - it.dx * u0, xb = it.x - it.dx * u1;        // road lies east/west, the kerb runs along z
  return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: it.z + a0, z1: it.z + a1 };
}
export function kerbPoint(it, a, u) {
  return it.dz !== 0 ? { x: it.x + a, z: it.z - it.dz * u } : { x: it.x - it.dx * u, z: it.z + a };
}

// Boxes and cylinders of one item: { k:'box', x0,z0,x1,z1,y0,y1,col,top,solid } / { k:'cyl', x,z,r,y0,y1,col,top,sides,solid }
// y values are absolute (the pavement is CURB_HEIGHT high).
export function streetParts(it) {
  const out = [], U = it.u ?? 0, fl = it.flip ? -1 : 1;
  const box = (a0, a1, u0, u1, y0, y1, col, top = col, solid = false) => {
    const lo = fl * a0, hi = fl * a1;
    out.push({ k: 'box', ...kerbRect(it, Math.min(lo, hi), Math.max(lo, hi), u0, u1), y0: CURB + y0, y1: CURB + y1, col, top, solid });
  };
  const cyl = (a, u, r, y0, y1, col, top = col, solid = false, sides = 8) => {
    const p = kerbPoint(it, fl * a, u);
    out.push({ k: 'cyl', x: p.x, z: p.z, r, y0: CURB + y0, y1: CURB + y1, col, top, solid, sides });
  };

  switch (it.type) {
    case 'bin': {
      if (it.v === 0) {                                          // round city bin with a lid
        cyl(0, U, 0.27, 0, 0.88, 0x2f5f3d, 0x2f5f3d, true);
        cyl(0, U, 0.31, 0.88, 1.0, 0x1f3a28, 0x2a4c35);
        if (it.full) box(-0.17, 0.17, U - 0.17, U + 0.17, 1.0, 1.24, 0x1b1b1d, 0x2a2a2d);
      } else if (it.v === 1) {                                   // open steel basket
        box(-0.26, 0.26, U - 0.26, U + 0.26, 0, 0.95, 0x4a5058, 0x16181b, true);
        if (it.full) box(-0.2, 0.2, U - 0.2, U + 0.2, 0.95, 1.16, 0x1b1b1d, 0x2a2a2d);
      } else {                                                   // paired recycling bins
        box(-0.56, -0.02, U - 0.28, U + 0.28, 0, 1.05, 0x2d5b9a, 0x1f4270, true);
        box(0.02, 0.56, U - 0.28, U + 0.28, 0, 1.05, 0xd7a31c, 0xa87c10, true);
      }
      if (it.bag) box(0.42, 0.9, U - 0.2, U + 0.2, 0, 0.42, 0x1b1b1d, 0x303034);   // bin bag left next to it
      break;
    }
    case 'busstop': {
      const L = it.len ?? 4.2, h = L / 2, glass = 0x7ba3b3, glassTop = 0x9ec2cf, dark = 0x30353b;
      box(-h - 0.25, h + 0.25, 1.1, 3.2, 2.5, 2.65, 0x3d4349, 0x59616a);                              // roof
      for (const a of [-h + 0.1, h - 0.1]) for (const u of [1.35, 2.95]) box(a - 0.06, a + 0.06, u - 0.06, u + 0.06, 0, 2.5, dark, dark, true);   // posts
      box(-h + 0.16, h - 1.45, 2.92, 3.0, 0.3, 2.25, glass, glassTop, true);                          // back glass
      box(h - 1.4, h - 0.16, 2.84, 3.0, 0.45, 2.2, it.ad ?? 0x18d4ff, 0xffffff, true);                // lit advert panel
      box(-h + 0.16, -h + 0.24, 1.4, 2.92, 0.3, 2.25, glass, glassTop, true);                         // side glass
      box(-h + 0.5, 0.6, 2.2, 2.75, 0, 0.46, 0x5b6168, 0x7e858c, true);                               // bench inside
      const ps = h + 0.9;                                                                             // stop sign
      box(ps - 0.035, ps + 0.035, 0.52, 0.58, 0, 3.1, 0x808790, 0x808790, true);
      box(ps - 0.03, ps + 0.03, 0.18, 0.92, 2.35, 3.0, 0x1d63b8);
      box(ps - 0.04, ps + 0.04, 0.34, 0.76, 2.5, 2.85, 0xffffff);
      break;
    }
    case 'cartons': {                                            // a heap of pointless cardboard boxes
      const rng = makeRng(it.seed ?? 1), n = it.n ?? 2;
      let last = null;
      for (let i = 0; i < n; i++) {
        const stack = last && rng() < 0.45 && last.w > 0.4 && last.d > 0.34;
        const w = stack ? last.w * (0.7 + rng() * 0.2) : 0.38 + rng() * 0.38;
        const d = stack ? last.d * (0.7 + rng() * 0.2) : 0.32 + rng() * 0.3;
        const h = 0.22 + rng() * 0.32;
        const a = stack ? last.a + (rng() - 0.5) * 0.08 : (rng() - 0.5) * 1.1;
        const u = stack ? last.u + (rng() - 0.5) * 0.08 : U + (rng() - 0.5) * 0.5;
        const y0 = stack ? last.y1 : 0, y1 = y0 + h, col = CARDBOARD[Math.min(CARDBOARD.length - 1, Math.floor(rng() * CARDBOARD.length))];
        box(a - w / 2, a + w / 2, u - d / 2, u + d / 2, y0, y1, col, lighten(col, 1.12), true);
        box(a - 0.045, a + 0.045, u - d / 2, u + d / 2, y1, y1 + 0.012, 0xd9c79a);               // packing tape
        last = { a, u, w, d, y1 };
      }
      if ((it.seed ?? 1) % 3 === 0) box(0.8, 1.7, U - 0.3, U + 0.3, 0, 0.03, 0xbf9f78, 0xcdae88);   // flattened box on the ground
      break;
    }
    case 'hydrant': {
      cyl(0, U, 0.11, 0, 0.62, 0xc23a2c, 0xc23a2c, true);
      cyl(0, U, 0.145, 0.62, 0.74, 0x9d2a1f, 0xb03225);
      box(-0.2, 0.2, U - 0.04, U + 0.04, 0.34, 0.42, 0xc23a2c);
      break;
    }
    case 'bench': {                                              // seat faces the road, back rest towards the buildings
      box(-0.95, 0.95, U - 0.26, U + 0.26, 0.42, 0.47, 0x7a5a3a, 0x8a6a48, true);
      box(-0.95, 0.95, U + 0.26, U + 0.32, 0.47, 0.95, 0x7a5a3a, 0x8a6a48, true);
      for (const a of [-0.8, 0.8]) box(a - 0.04, a + 0.04, U - 0.24, U + 0.3, 0, 0.42, 0x2c3035);
      break;
    }
    default: throw new Error('unknown street item ' + it.type);
  }
  return out;
}

// Bounding rectangle of all parts (roof overhang included).
export function streetFootprint(parts) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of parts) {
    const a = p.k === 'cyl' ? { x0: p.x - p.r, x1: p.x + p.r, z0: p.z - p.r, z1: p.z + p.r } : p;
    x0 = Math.min(x0, a.x0); x1 = Math.max(x1, a.x1); z0 = Math.min(z0, a.z0); z1 = Math.max(z1, a.z1);
  }
  return { x0, z0, x1, z1 };
}

// Axis-aligned collider (same shape the physics engine takes) of a solid part.
export function partCollider(p) {
  if (p.k === 'cyl') return { x: p.x, y: (p.y0 + p.y1) / 2, z: p.z, hx: p.r, hy: (p.y1 - p.y0) / 2, hz: p.r };
  return { x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2, z: (p.z0 + p.z1) / 2, hx: (p.x1 - p.x0) / 2, hy: (p.y1 - p.y0) / 2, hz: (p.z1 - p.z0) / 2 };
}

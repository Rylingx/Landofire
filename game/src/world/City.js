import { CONFIG } from '../../config/game.config.js';
import { hash2, clamp } from '../utils/math.js';

// Core city plan. Pure data and pure functions, no rendering or physics imports.
//
// The city is a 9x9 grid of 120 m blocks (one block == one chunk), north = -Z:
//   * north edge: Caspian sea + seaside boulevard (Baku)
//   * north-west: Old City with lanes, Maiden Tower, wall (Baku)  * north: Nizami-style limestone streets (Baku)
//   * north-east: Flame Towers on a hill park (Baku), modern glass towers
//   * centre: Midtown skyscrapers, Times Square plaza at (0,0) (New York)
//   * south-centre: Central Park (New York), brownstone rows (New York)
//   * west: perimeter blocks with courtyards, Tiergarten, Brandenburg Gate, TV tower (Berlin)
//   * east: Soviet panel-block estates and the Government House (Baku)
const S = CONFIG.world.chunkSize;
const HALF = S / 2;
const seed = CONFIG.world.seed;

export const CITY_RADIUS_CHUNKS = 6;
export const CURB_HEIGHT = 0.15;
export const FLAT_RADIUS = (CITY_RADIUS_CHUNKS + 0.5) * S;       // 540 m
export const SEA_Z = -FLAT_RADIUS;                               // everything north of this is sea
export const SEA_LEVEL = -0.35;
const SEABED = -4;
// The whole map is one island: city + a ring of coastal park, open sea on every side.
const SHORE = CITY_RADIUS_CHUNKS + 1, EDGE = (SHORE + 0.5) * S;
export const ISLAND = Object.freeze({ x0: -EDGE, x1: EDGE, z0: SEA_Z, z1: EDGE });
export const inSea = (x, z) => x < ISLAND.x0 || x > ISLAND.x1 || z < ISLAND.z0 || z > ISLAND.z1;

export const chunkKey = (cx, cz) => cx + ',' + cz;
export const worldToChunk = (v) => Math.floor((v + HALF) / S);
export const chunkCenter = (c) => c * S;

// Row = cz (-6..6, top row is the sea front), column = cx (-6..6). The inner 9x9 is the old centre.
const MAP = [
  'BBBBBBBBBBBBB',
  'LLLNNNNDDDDLL',
  'LLLNNNNNNDDLL',
  'LLOOONNNFQDLL',
  'RKOONNMMQDDDD',
  'RKEEEMMMMDDDD',
  'RRKKGETMMDDLL',
  'LRKKEECRRLLLL',
  'LREEERCRRLLRR',
  'QQEERRRRHLLRR',
  'QQEERRRRRLLRR',
  'QQRRRRLLRRLLL',
  'QQQQLLQQQLLLL'
];
const STYLE = {
  B: 'boulevard', O: 'oldcity', N: 'nizami', F: 'flame', Q: 'hillpark', D: 'modern', M: 'midtown', E: 'berlin',
  T: 'times', K: 'tiergarten', G: 'pariser', C: 'centralpark', R: 'brownstone', L: 'plattenbau', H: 'govhouse'
};
export const URBAN_KINDS = Object.freeze(Object.values(STYLE));

// Road widths in metres. Index = edge between chunk i and i+1 (N-S roads: columns, E-W roads: rows).
// Every road keeps one width along its whole length, so avenues stay straight and continuous.
const V_ROADS = { '-6': 14, '-5': 22, '4': 22, '5': 12, '-4': 12, '-3': 14, '-2': 22, '-1': 26, '0': 26, '1': 20, '2': 16, '3': 14 };
const H_ROADS = { '-6': 24, '-5': 14, '4': 22, '5': 12, '-4': 18, '-3': 14, '-2': 16, '-1': 18, '0': 30, '1': 16, '2': 16, '3': 14 };
export const roadV = (ix) => V_ROADS[ix] ?? 0;      // N-S road on the EAST edge of chunk column ix
export const roadH = (iz) => H_ROADS[iz] ?? 0;      // E-W road on the SOUTH edge of chunk row iz

// Pavement width between the kerb and the building lot, in metres (v0.3.1: roughly 1.6x wider than v0.3.0).
// Wide enough for street trees and lamps along the kerb, furniture (bins, benches, bus shelters) and a clear walking lane.
const SIDEWALK = { oldcity: 4.5, boulevard: 5, midtown: 8, times: 9, modern: 8.5, centralpark: 5.5, tiergarten: 5.5, hillpark: 5.5 };
export const SIDEWALK_DEFAULT = 7;
export const sidewalkOf = (kind) => SIDEWALK[kind] ?? SIDEWALK_DEFAULT;

export function chunkKind(cx, cz) {
  if (cz < -CITY_RADIUS_CHUNKS || cz > SHORE || Math.abs(cx) > SHORE) return 'sea';
  if (Math.abs(cx) <= CITY_RADIUS_CHUNKS && Math.abs(cz) <= CITY_RADIUS_CHUNKS) return STYLE[MAP[cz + CITY_RADIUS_CHUNKS][cx + CITY_RADIUS_CHUNKS]];
  return 'shore';
}
export const isUrban = (kind) => URBAN_KINDS.includes(kind);

// Walkable block (raised pavement) of a city chunk in chunk-local coordinates.
export function chunkLayout(cx, cz) {
  const rW = roadV(cx - 1) / 2, rE = roadV(cx) / 2, rN = roadH(cz - 1) / 2, rS = roadH(cz) / 2;
  return { rW, rE, rN, rS, x0: -HALF + rW, x1: HALF - rE, z0: -HALF + rN, z1: HALF - rS };
}

const smooth = (t) => t * t * (3 - 2 * t);
function valueNoise(x, z, scale) {
  const gx = x / scale, gz = z / scale, ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = smooth(gx - ix), fz = smooth(gz - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}

// Flat island (city relief comes from surfaceOffset), sea floor around it.
export function terrainHeight(x, z) {
  return inSea(x, z) ? SEABED : 0;
}

// ---- relief: rolling city streets + shallow road depressions ----------------------------
export const HILL = Object.freeze({ x: 310, z: -320, radius: 210, height: 11 });
export const RELIEF = Object.freeze({ amplitude: 13, scale: 150, cell: 12 });
const onCarriageway = (x, z) => {
  const cx = worldToChunk(x), cz = worldToChunk(z), l = chunkLayout(cx, cz), lx = x - cx * S, lz = z - cz * S;
  return !(lx >= l.x0 && lx <= l.x1 && lz >= l.z0 && lz <= l.z1);
};
// Further Baku heights: Badamdar / Yasamal slopes in the south-west, Bayil ridge, eastern plateau. Negative = valley.
export const HILLS = Object.freeze([HILL, { x: -520, z: 430, radius: 300, height: 20 }, { x: -470, z: -80, radius: 230, height: 12 },
  { x: 500, z: 250, radius: 260, height: 14 }, { x: 80, z: 520, radius: 220, height: -9 }]);
// 0 = no dip here, 1 = centre of a depression
export function dipAt(x, z) {
  const C = RELIEF.cell, ix = Math.floor(x / C), iz = Math.floor(z / C);
  if (hash2(ix, iz, seed + 31) > 0.22) return 0;
  const px = (ix + 0.3 + 0.4 * hash2(ix, iz, seed + 32)) * C, pz = (iz + 0.3 + 0.4 * hash2(ix, iz, seed + 33)) * C;
  const d = Math.hypot(x - px, z - pz) / 3.4;
  return d < 1 && onCarriageway(px, pz) ? smooth(1 - d) : 0;
}
// Height offset of the whole city surface. Fades to 0 at the city edge and the sea front.
export function surfaceOffset(x, z) {
  const inside = FLAT_RADIUS - Math.max(Math.abs(x), Math.abs(z));
  if (inside <= 0) return 0;
  const k = smooth(clamp(inside / 90, 0, 1));
  let hill = 0;
  for (const h of HILLS) hill += h.height * smooth(1 - Math.min(1, Math.hypot(x - h.x, z - h.z) / h.radius));
  return (hill + (valueNoise(x + 37, z - 91, RELIEF.scale) - 0.5) * RELIEF.amplitude - 0.13 * dipAt(x, z)) * k;
}

// Ground height used by physics: terrain outside, raised pavement of each block inside the city.
export function groundHeight(x, z) {
  if (inSea(x, z)) return SEABED;
  const t = terrainHeight(x, z);
  if (t !== 0 || Math.max(Math.abs(x), Math.abs(z)) > FLAT_RADIUS) return t;
  const cx = worldToChunk(x), cz = worldToChunk(z), lay = chunkLayout(cx, cz);
  const lx = x - cx * S, lz = z - cz * S;
  return surfaceOffset(x, z) + (lx >= lay.x0 && lx <= lay.x1 && lz >= lay.z0 && lz <= lay.z1 ? CURB_HEIGHT : 0);
}

// ---- road paint -----------------------------------------------------------------------
// Returns flat rectangles in chunk-local coordinates: { x0, z0, x1, z1, y, col }.
export const PAINT = Object.freeze({ white: 0xeeeadb, yellow: 0xe3b92b });
export function roadMarkings(cx, cz) {
  const lay = chunkLayout(cx, cz), out = [], Y = 0.02;
  const rect = (x0, z0, x1, z1, col) => out.push({ x0, z0, x1, z1, y: Y, col });
  const dashX = (z, x0, x1, col, w = 0.15) => { for (let x = x0; x + 3 <= x1; x += 6) rect(x, z - w / 2, x + 3, z + w / 2, col); };
  const dashZ = (x, z0, z1, col, w = 0.15) => { for (let z = z0; z + 3 <= z1; z += 6) rect(x - w / 2, z, x + w / 2, z + 3, col); };

  const wE = roadV(cx), wS = roadH(cz);
  if (wE > 0) {                                                  // N-S road on the east edge
    const a = -HALF + lay.rN + 0.5, b = HALF - lay.rS - 0.5;
    if (wE >= 18) { rect(HALF - 0.32, a, HALF - 0.2, b, PAINT.yellow); rect(HALF + 0.2, a, HALF + 0.32, b, PAINT.yellow); } else dashZ(HALF, a, b, PAINT.white);
    if (wE >= 26) { dashZ(HALF - wE / 4, a, b, PAINT.white); dashZ(HALF + wE / 4, a, b, PAINT.white); }
  }
  if (wS > 0) {                                                  // E-W road on the south edge
    const a = -HALF + lay.rW + 0.5, b = HALF - lay.rE - 0.5;
    if (wS >= 18) { rect(a, HALF - 0.32, b, HALF - 0.2, PAINT.yellow); rect(a, HALF + 0.2, b, HALF + 0.32, PAINT.yellow); } else dashX(HALF, a, b, PAINT.white);
    if (wS >= 26) { dashX(HALF - wS / 4, a, b, PAINT.white); dashX(HALF + wS / 4, a, b, PAINT.white); }
  }
  // zebra crossings next to every real intersection, each chunk paints its own half of the road
  const barsZ = (xa, xb, za, zb) => { for (let x = xa + 0.3; x + 0.55 <= xb; x += 1.1) rect(x, za, x + 0.55, zb, PAINT.white); };   // bars run along z
  const barsX = (za, zb, xa, xb) => { for (let z = za + 0.3; z + 0.55 <= zb; z += 1.1) rect(xa, z, xb, z + 0.55, PAINT.white); };   // bars run along x
  if (lay.rW > 0) { if (lay.rN > 0) barsZ(-HALF, lay.x0, lay.z0 + 1.5, lay.z0 + 4.5); if (lay.rS > 0) barsZ(-HALF, lay.x0, lay.z1 - 4.5, lay.z1 - 1.5); }
  if (lay.rE > 0) { if (lay.rN > 0) barsZ(lay.x1, HALF, lay.z0 + 1.5, lay.z0 + 4.5); if (lay.rS > 0) barsZ(lay.x1, HALF, lay.z1 - 4.5, lay.z1 - 1.5); }
  if (lay.rN > 0) { if (lay.rW > 0) barsX(-HALF, lay.z0, lay.x0 + 1.5, lay.x0 + 4.5); if (lay.rE > 0) barsX(-HALF, lay.z0, lay.x1 - 4.5, lay.x1 - 1.5); }
  if (lay.rS > 0) { if (lay.rW > 0) barsX(lay.z1, HALF, lay.x0 + 1.5, lay.x0 + 4.5); if (lay.rE > 0) barsX(lay.z1, HALF, lay.x1 - 4.5, lay.x1 - 1.5); }
  return out;
}

export const WORLD = Object.freeze({ S, HALF, FLAT_RADIUS, SEA_Z, SEA_LEVEL, CITY_RADIUS_CHUNKS });
export const SPAWN = Object.freeze({ x: 0, z: 0 });         // centre of the Times Square plaza

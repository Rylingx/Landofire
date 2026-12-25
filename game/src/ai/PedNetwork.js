import { roadV, roadH, chunkKind, sidewalkOf, WORLD } from '../world/WorldData.js';
import { I_MIN, I_MAX, nodeX, nodeZ, inGrid } from './RoadNetwork.js';

// Pedestrian graph. Nodes are the waiting points at the kerb at both ends of every zebra crossing (8 per intersection);
// directed edges are
//   'walk'   sidewalk along a block between two intersections (inward = direction away from the road, sw = pavement width)
//   'corner' round the corner of a block, between the two crossings that meet there
//   'cross'  zebra crossing; axis = walking axis (0 = along x, crossing the N-S road; 1 = along z, crossing the E-W road),
//            (ni, nj) = the intersection whose signal rules it.
// Zebra positions follow City.roadMarkings: 1.5-4.5 m from the intersection kerb line, so the crossing centre is 3 m out.
const CROSS_OUT = 3, KERB_IN = 0.9;
const DENSITY = {
  times: 1, midtown: 0.9, boulevard: 0.85, modern: 0.7, oldcity: 0.65, nizami: 0.6, flame: 0.6, pariser: 0.6, centralpark: 0.6,
  berlin: 0.55, tiergarten: 0.5, brownstone: 0.45, plattenbau: 0.4, govhouse: 0.4, hillpark: 0.35
};
export const districtDensity = (kind) => DENSITY[kind] ?? 0.4;

const CORNERS = [['NW', -1, -1], ['NE', 1, -1], ['SE', 1, 1], ['SW', -1, 1]];

export function buildPedNetwork() {
  const nodes = [], edges = [], byCell = new Map();
  const key = (i, j, c, k) => `${i},${j},${c},${k}`, ids = new Map();
  const addNode = (i, j, c, k, x, z) => {
    const id = nodes.length; nodes.push({ id, i, j, corner: c, kind: k, x, z, out: [] });
    ids.set(key(i, j, c, k), id);
    const cell = (i - I_MIN) * (I_MAX - I_MIN + 1) + (j - I_MIN); if (!byCell.has(cell)) byCell.set(cell, []); byCell.get(cell).push(id);
    return id;
  };
  const N = (i, j, c, k) => ids.get(key(i, j, c, k));
  const link = (a, b, p) => {
    const A = nodes[a], B = nodes[b], len = Math.hypot(B.x - A.x, B.z - A.z), ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
    const e1 = { id: edges.length, a, b, x0: A.x, z0: A.z, x1: B.x, z1: B.z, len, ux, uz, ...p };
    const e2 = { id: edges.length + 1, a: b, b: a, x0: B.x, z0: B.z, x1: A.x, z1: A.z, len, ux: -ux, uz: -uz, ...p };
    e1.rev = e2; e2.rev = e1; edges.push(e1, e2); A.out.push(e1); B.out.push(e2);
  };

  for (let i = I_MIN; i <= I_MAX; i++) for (let j = I_MIN; j <= I_MAX; j++) {
    const X = nodeX(i), Z = nodeZ(j), hx = roadV(i) / 2, hz = roadH(j) / 2;
    for (const [c, sx, sz] of CORNERS) {
      addNode(i, j, c, 'x', X + sx * (hx + KERB_IN), Z + sz * (hz + CROSS_OUT));       // end of the crossing that walks along x
      addNode(i, j, c, 'z', X + sx * (hx + CROSS_OUT), Z + sz * (hz + KERB_IN));       // end of the crossing that walks along z
    }
  }
  const meta = (i, j, type, extra = {}) => ({ type, ni: i, nj: j, axis: -1, inx: 0, inz: 0, sw: 0, density: 0, ...extra });
  for (let i = I_MIN; i <= I_MAX; i++) for (let j = I_MIN; j <= I_MAX; j++) {
    for (const [c] of CORNERS) link(N(i, j, c, 'x'), N(i, j, c, 'z'), meta(i, j, 'corner'));
    link(N(i, j, 'NW', 'x'), N(i, j, 'NE', 'x'), meta(i, j, 'cross', { axis: 0 }));
    link(N(i, j, 'SW', 'x'), N(i, j, 'SE', 'x'), meta(i, j, 'cross', { axis: 0 }));
    link(N(i, j, 'NW', 'z'), N(i, j, 'SW', 'z'), meta(i, j, 'cross', { axis: 1 }));
    link(N(i, j, 'NE', 'z'), N(i, j, 'SE', 'z'), meta(i, j, 'cross', { axis: 1 }));
    const side = (cx, cz, inx, inz) => { const k = chunkKind(cx, cz); return { inx, inz, sw: sidewalkOf(k), density: districtDensity(k), kind: k, cx, cz }; };
    if (inGrid(i + 1, j)) {                                           // along the E-W road: block to the north (chunk row j) and to the south (row j + 1)
      link(N(i, j, 'NE', 'z'), N(i + 1, j, 'NW', 'z'), meta(i, j, 'walk', side(i + 1, j, 0, -1)));
      link(N(i, j, 'SE', 'z'), N(i + 1, j, 'SW', 'z'), meta(i, j, 'walk', side(i + 1, j + 1, 0, 1)));
    }
    if (inGrid(i, j + 1)) {                                           // along the N-S road: block to the west (chunk column i) and to the east (column i + 1)
      link(N(i, j, 'SW', 'x'), N(i, j + 1, 'NW', 'x'), meta(i, j, 'walk', side(i, j + 1, -1, 0)));
      link(N(i, j, 'SE', 'x'), N(i, j + 1, 'NE', 'x'), meta(i, j, 'walk', side(i + 1, j + 1, 1, 0)));
    }
  }
  const walkEdges = edges.filter((e) => e.type === 'walk');

  const nearestNode = (x, z) => {
    const i = Math.max(I_MIN, Math.min(I_MAX, Math.round(x / WORLD.S - 0.5))), j = Math.max(I_MIN, Math.min(I_MAX, Math.round(z / WORLD.S - 0.5)));
    let best = -1, bd = Infinity;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const list = byCell.get((i + di - I_MIN) * (I_MAX - I_MIN + 1) + (j + dj - I_MIN)); if (!list) continue;
      for (const id of list) { const n = nodes[id], d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = id; } }
    }
    return best;
  };
  return { nodes, edges, walkEdges, nearestNode };
}

// Lateral offset (from the kerb node line, which is 0.9 m inside the pavement) that a pedestrian with preference `lat` (0..1)
// keeps on a walk edge. Lamps stand 0.9 m and street trees 1.8 m from the kerb, so people walk 2.7 m or more from it.
// People keep to their right: the half of the pavement on the walker's right-hand side is preferred.
export function sidewalkOffset(e, lat) {
  const right = -e.uz * e.inx + e.ux * e.inz;                        // > 0: the building side is on the walker's right
  const pref = right > 0 ? 0.5 + 0.5 * lat : 0.5 * lat;
  return 2.7 + pref * Math.max(0, e.sw - 3.8) - KERB_IN;
}

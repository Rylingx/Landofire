import { roadV, roadH, WORLD } from '../world/WorldData.js';
import { hash2 } from '../utils/math.js';

// Road graph of the city (pure data and functions, no engine imports).
//
// The city streets form an 8x8 grid of signalised intersections (i, j in -4..3). Intersection (i, j) sits where the
// N-S road on the east edge of chunk column i meets the E-W road on the south edge of chunk row j, i.e. at
// x = (i + 0.5) * 120, z = (j + 0.5) * 120. Traffic keeps to the right (as in Baku / New York / Berlin).
//
// Directions: 0 = east (+x), 1 = south (+z), 2 = west (-x), 3 = north (-z).  right(d) = d + 1, left(d) = d + 3.
const S = WORLD.S;
export const I_MIN = -WORLD.CITY_RADIUS_CHUNKS, I_MAX = WORLD.CITY_RADIUS_CHUNKS - 1;
export const DIRS = Object.freeze([[1, 0], [0, 1], [-1, 0], [0, -1]]);
export const rightOf = (d) => (d + 1) & 3;
export const leftOf = (d) => (d + 3) & 3;
export const axisOf = (d) => d & 1;                  // 0: east-west travel, 1: north-south travel
export const M = Object.freeze({ LEFT: 'L', STRAIGHT: 'S', RIGHT: 'R' });
export const SETBACK = 5.6;                           // stop line sits this far before the box (the zebra crossing is in between)

export const SIGNAL = Object.freeze({ green: 15, yellow: 3, allRed: 2 });
export const SIGNAL_CYCLE = 2 * (SIGNAL.green + SIGNAL.yellow + SIGNAL.allRed);

export const inGrid = (i, j) => i >= I_MIN && i <= I_MAX && j >= I_MIN && j <= I_MAX;
export const nodeX = (i) => (i + 0.5) * S;
export const nodeZ = (j) => (j + 0.5) * S;
export const neighbor = (i, j, d) => { const ni = i + DIRS[d][0], nj = j + DIRS[d][1]; return inGrid(ni, nj) ? [ni, nj] : null; };

// Half size of the intersection box measured along the travel direction d / width of the road you drive on when heading d.
export const halfAlong = (i, j, d) => ((d & 1) ? roadH(j) : roadV(i)) / 2;
export const roadWidth = (i, j, d) => ((d & 1) ? roadV(i) : roadH(j));

export const laneCount = (w) => (w >= 22 ? 2 : 1);
// Lateral distance of every lane centre from the road centre line, inner lane first. Parked cars sit between the outer lane and the kerb.
export function laneOffsets(w) {
  const half = w / 2;
  if (w >= 22) { const outer = half - 3.3; return [Math.max(2.3, outer * 0.42), outer]; }
  return [Math.max(1.8, Math.min(half * 0.5, half - 3.3))];
}
export const speedLimitFor = (w) => (w <= 14 ? 8.5 : w <= 20 ? 11 : 13.5);        // m/s
export const turnDir = (d, m) => (m === M.STRAIGHT ? d : m === M.RIGHT ? (d + 1) & 3 : (d + 3) & 3);

// ---- traffic signals ---------------------------------------------------------------------------------------------
// Every intersection runs its own cycle (offset by a hash) so the city does not pulse in unison.
// Axis 0 (east-west traffic): green, yellow, then red for the rest of the cycle; axis 1 is shifted by half a cycle.
const _sig = { state: 'red', left: 0 };
export function signalAt(i, j, axis, t, out = _sig) {
  const { green: G, yellow: Y } = SIGNAL;
  let u = (t + hash2(i, j, 91) * SIGNAL_CYCLE) % SIGNAL_CYCLE;
  if (axis) u = (u + SIGNAL_CYCLE / 2) % SIGNAL_CYCLE;
  if (u < G) { out.state = 'green'; out.left = G - u; } else if (u < G + Y) { out.state = 'yellow'; out.left = G + Y - u; } else { out.state = 'red'; out.left = SIGNAL_CYCLE - u; }
  return out;
}
export const signalState = (i, j, axis, t) => signalAt(i, j, axis, t, {}).state;

// ---- path pieces -------------------------------------------------------------------------------------------------
// A route is a list of pieces: a straight lane between two intersection boxes, or a curve through a box.
function linePiece(x0, z0, x1, z1, extra) {
  const len = Math.hypot(x1 - x0, z1 - z0) || 1e-6;
  return { kind: 'line', x0, z0, x1, z1, len, tx: (x1 - x0) / len, tz: (z1 - z0) / len, ...extra };
}
function bezierPiece(x0, z0, cx, cz, x1, z1, extra) {
  const N = 14, cum = [0];
  let px = x0, pz = z0, len = 0;
  for (let k = 1; k <= N; k++) {
    const t = k / N, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    const x = a * x0 + b * cx + c * x1, z = a * z0 + b * cz + c * z1;
    len += Math.hypot(x - px, z - pz); cum.push(len); px = x; pz = z;
  }
  return { kind: 'bez', x0, z0, cx, cz, x1, z1, len, cum, N, ...extra };
}

// Position and unit tangent of a piece at arc length s (clamped).
export function pieceAt(p, s, out) {
  if (s < 0) s = 0; else if (s > p.len) s = p.len;
  if (p.kind === 'line') { out.x = p.x0 + p.tx * s; out.z = p.z0 + p.tz * s; out.tx = p.tx; out.tz = p.tz; return out; }
  const { cum, N } = p;
  let k = 1;
  while (k < N && cum[k] < s) k++;
  const seg = cum[k] - cum[k - 1] || 1e-6;
  const t = (k - 1 + (s - cum[k - 1]) / seg) / N, u = 1 - t;
  out.x = u * u * p.x0 + 2 * u * t * p.cx + t * t * p.x1;
  out.z = u * u * p.z0 + 2 * u * t * p.cz + t * t * p.z1;
  const dx = 2 * u * (p.cx - p.x0) + 2 * t * (p.x1 - p.cx), dz = 2 * u * (p.cz - p.z0) + 2 * t * (p.z1 - p.cz), l = Math.hypot(dx, dz) || 1;
  out.tx = dx / l; out.tz = dz / l;
  return out;
}

// Straight lane of the road from the exit of intersection (i, j) to the entry of its neighbour in direction d.
export function laneEdgePiece(i, j, d, lane, rng) {
  const nb = neighbor(i, j, d);
  if (!nb) throw new Error(`no road from ${i},${j} towards ${d}`);
  const [ni, nj] = nb, w = roadWidth(i, j, d), offs = laneOffsets(w), L = Math.min(lane, offs.length - 1), off = offs[L];
  const f = DIRS[d], r = DIRS[rightOf(d)];
  const x0 = nodeX(i) + f[0] * halfAlong(i, j, d) + r[0] * off, z0 = nodeZ(j) + f[1] * halfAlong(i, j, d) + r[1] * off;
  const x1 = nodeX(ni) - f[0] * halfAlong(ni, nj, d) + r[0] * off, z1 = nodeZ(nj) - f[1] * halfAlong(ni, nj, d) + r[1] * off;
  const p = linePiece(x0, z0, x1, z1, { role: 'lane', i, j, ni, nj, d, lane: L, w, limit: speedLimitFor(w), nextManeuver: null });
  if (rng) p.nextManeuver = pickManeuver(ni, nj, d, L, offs.length, rng);
  return p;
}

// Path through the box of intersection (i, j), entering heading dIn in lane laneIn and leaving heading dOut in lane laneOut.
export function turnPiece(i, j, dIn, laneIn, dOut, laneOut) {
  const wIn = roadWidth(i, j, dIn), wOut = roadWidth(i, j, dOut);
  const offIn = laneOffsets(wIn)[laneIn], offOut = laneOffsets(wOut)[laneOut];
  const fi = DIRS[dIn], ri = DIRS[rightOf(dIn)], fo = DIRS[dOut], ro = DIRS[rightOf(dOut)];
  const cx = nodeX(i), cz = nodeZ(j);
  const ex = cx - fi[0] * halfAlong(i, j, dIn) + ri[0] * offIn, ez = cz - fi[1] * halfAlong(i, j, dIn) + ri[1] * offIn;
  const xx = cx + fo[0] * halfAlong(i, j, dOut) + ro[0] * offOut, xz = cz + fo[1] * halfAlong(i, j, dOut) + ro[1] * offOut;
  const maneuver = dIn === dOut ? M.STRAIGHT : dOut === rightOf(dIn) ? M.RIGHT : M.LEFT;
  const extra = { role: 'turn', i, j, dIn, dOut, maneuver, limit: maneuver === M.STRAIGHT ? speedLimitFor(wIn) : maneuver === M.RIGHT ? 4.2 : 5.4 };
  if (maneuver === M.STRAIGHT) return linePiece(ex, ez, xx, xz, extra);
  let px = (dIn & 1) ? ex : xx, pz = (dIn & 1) ? xz : ez;          // corner where the entry line meets the exit line
  const k = maneuver === M.LEFT ? 0.5 : 0.15, mx = (ex + xx) / 2, mz = (ez + xz) / 2;
  px += (mx - px) * k; pz += (mz - pz) * k;                         // pull the control point inwards: left turns cut the corner so opposing left turns pass each other
  return bezierPiece(ex, ez, px, pz, xx, xz, extra);
}

// Weighted choice of what to do at intersection (i, j) after arriving there heading d in the given lane.
export function pickManeuver(i, j, d, lane, nLanes, rng) {
  const w = { S: 0.55, R: 0.22, L: 0.23 };
  if (nLanes > 1) { if (lane === nLanes - 1) { w.S = 0.5; w.R = 0.42; w.L = 0.08; } else { w.S = 0.5; w.L = 0.42; w.R = 0.08; } }
  const opts = []; let total = 0;
  for (const m of ['S', 'R', 'L']) if (neighbor(i, j, turnDir(d, m))) { opts.push(m); total += w[m]; }
  if (!opts.length) return null;
  let r = rng() * total;
  for (const m of opts) { r -= w[m]; if (r <= 0) return m; }
  return opts[opts.length - 1];
}

// Appends [turn, lane] for the maneuver stored in the last lane piece and decides the next one.
export function extendRoute(pieces, rng) {
  const last = pieces[pieces.length - 1];
  const { ni, nj, d, lane, nextManeuver: m } = last;
  const dOut = turnDir(d, m), [oi, oj] = neighbor(ni, nj, dOut);
  const n = laneOffsets(roadWidth(ni, nj, dOut)).length;
  const laneOut = m === M.STRAIGHT ? Math.min(lane, n - 1) : m === M.RIGHT ? n - 1 : 0;
  pieces.push(turnPiece(ni, nj, d, lane, dOut, laneOut), laneEdgePiece(ni, nj, dOut, laneOut, rng));
  return pieces;
}

// Every directed lane of the network, for spawning.
export function allLaneEdges() {
  const out = [];
  for (let i = I_MIN; i <= I_MAX; i++) for (let j = I_MIN; j <= I_MAX; j++) for (let d = 0; d < 4; d++) {
    if (!neighbor(i, j, d)) continue;
    const n = laneOffsets(roadWidth(i, j, d)).length;
    for (let lane = 0; lane < n; lane++) out.push({ i, j, d, lane });
  }
  return out;
}

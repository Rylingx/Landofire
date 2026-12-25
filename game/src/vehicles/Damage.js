// Crash dents, engine independent. A car keeps a short list of dents in its own space (x right/left, y up, z forward);
// the renderer pushes the body vertices in by them. Hits in the same place add up, up to a hard limit.
import { clamp } from '../utils/math.js';

export const DENT = Object.freeze({
  minSpeed: 3, fullSpeed: 28,       // m/s: a scratch starts here / the hardest hit
  minDepth: 0.05, maxDepth: 0.40,   // metres pushed in by one hit
  stackDepth: 0.55,                 // limit of one spot after many hits
  maxShift: 0.48,                   // no vertex ever moves further: the car stays recognisable
  max: 20
});

// (wx, wz) contact point, (nx, nz) world direction pointing from the obstacle into the car.
export function addDent(v, wx, wz, nx, nz, speed) {
  if (speed < DENT.minSpeed) return false;
  const hx = v._hx, hz = v._hz, rx = wx - v.x, rz = wz - v.z;
  const x = clamp(rx * hz - rz * hx, -v.W / 2, v.W / 2), z = clamp(rx * hx + rz * hz, -v.L / 2, v.L / 2);
  let dx = nx * hz - nz * hx, dz = nx * hx + nz * hz;
  const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
  const s = clamp((speed - DENT.minSpeed) / (DENT.fullSpeed - DENT.minSpeed), 0, 1);
  const depth = DENT.minDepth + (DENT.maxDepth - DENT.minDepth) * s, radius = 0.55 + 0.6 * s;

  const list = (v.dents ||= []);
  let near = null, nd = Infinity;
  for (const d of list) { const q = Math.hypot(d.x - x, d.z - z); if (q < nd && d.dx * dx + d.dz * dz > 0.6) { nd = q; near = d; } }
  if (near && (nd < 0.45 || list.length >= DENT.max)) {
    near.depth = Math.min(DENT.stackDepth, Math.max(near.depth, depth) + Math.min(near.depth, depth) * 0.6);
    near.radius = Math.min(1.3, Math.max(near.radius, radius) + 0.06);
  } else {
    if (list.length >= DENT.max) list.shift();
    list.push({ x, z, dx, dz, depth, radius });
  }
  v.dentVersion = (v.dentVersion ?? 0) + 1;
  return true;
}

// Displacement of one body point, written into `out`. Depends only on the undamaged position, so seams never open.
export function dentOffset(dents, x, y, z, out) {
  let ox = 0, oy = 0, oz = 0;
  // two waves give the folded-metal look without random numbers
  const fold = Math.sin(x * 13.1 + z * 7.3 + y * 9.7) * Math.sin(z * 11.9 - x * 5.3 + y * 15.1);
  for (const d of dents) {
    const ax = x - d.x, ay = (y - 0.65) * 0.8, az = z - d.z;
    const q = (ax * ax + ay * ay + az * az) / (d.radius * d.radius);
    if (q >= 1) continue;
    const push = d.depth * (1 - q) * (1 - q), crumpled = push * (1 + 0.3 * fold);
    ox += d.dx * crumpled; oz += d.dz * crumpled;
    // bonnet, boot and roof edge buckle up and down
    oy += y > 0.7 ? push * 0.35 * Math.sin(Math.sqrt(q) * 9) : push * 0.12 * fold;
  }
  const len = Math.hypot(ox, oy, oz), k = len > DENT.maxShift ? DENT.maxShift / len : 1;
  out[0] = ox * k; out[1] = oy * k; out[2] = oz * k;
  return out;
}

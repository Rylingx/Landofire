import { CONFIG } from '../../config/game.config.js';
import { clamp } from '../utils/math.js';
import { groundHeight } from '../world/WorldData.js';

// A car body as a mass on springs, standing on four wheels. Engine-independent: it only writes v.sus, the renderer
// reads it. v.sus = { pitch, roll, heave (body against the wheels), road (where the wheels stand) }, p* = last step.
const KEYS = ['pitch', 'roll', 'heave'];

function make(v, vx, vz) {
  const s = { vx, vz, road: null, proad: null, wheels: null };
  for (const k of KEYS) s[k] = s['p' + k] = s[k + 'V'] = 0;
  return (v.sus = s);
}

// Height under each wheel (fl, fr, rl, rr; +x is the left side), split into the plane the car stands on and the
// twist left over when one corner is on a kerb.
function stand(v, s, dt, halfBase, halfTrack) {
  const at = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([l, f]) => {
    const x = l * halfTrack, z = f * halfBase;
    return groundHeight(v.x + x * v._hz + z * v._hx, v.z - x * v._hx + z * v._hz);
  });
  const k = 1 - Math.exp(-28 * dt);                       // a tyre climbs a kerb in a few frames, not in one
  s.wheels = s.wheels ? s.wheels.map((h, i) => h + (at[i] - h) * k) : at;
  const [fl, fr, rl, rr] = s.wheels;
  return {
    y: (fl + fr + rl + rr) / 4,
    pitch: Math.atan((rl + rr - fl - fr) / (4 * halfBase)),     // positive: nose down
    roll: Math.atan((fl + rl - fr - rr) / (4 * halfTrack)),     // positive: left side up
    twist: (fl - fr - rl + rr) / 4
  };
}

// One step. `ground` samples the road under the wheels (cars moved by physics). Returns false once at rest.
export function stepSuspension(v, dt, { vx, vz, ground = false, keep = false, cfg = CONFIG.driving } = {}) {
  const c = cfg.suspension, k = cfg.springs[v.kind] ?? cfg.springs.sedan;
  const s = v.sus ?? make(v, vx, vz);
  let ax = (vx - s.vx) / dt, az = (vz - s.vz) / dt;
  if (Math.hypot(ax, az) > 400) ax = az = 0;              // teleport / respawn
  s.vx = vx; s.vz = vz;
  const along = clamp(ax * v._hx + az * v._hz, -18, 18), left = clamp(ax * v._hz - az * v._hx, -14, 14);
  for (const key of KEYS) s['p' + key] = s[key];

  if (ground) {
    const wheelBase = CONFIG.carModel.kinds[v.kind]?.wheelBase ?? v.L * 0.62;
    const road = stand(v, s, dt, wheelBase / 2, v.W * 0.42), was = s.road;
    s.proad = was ?? road; s.road = road;
    if (was && Math.abs(road.y - was.y) < 0.5) {          // the wheels move first, the body follows
      s.pitch -= (road.pitch - was.pitch) * 0.8;
      s.roll -= (road.roll - was.roll) * 0.8;
      s.heave -= (road.y - was.y) * 0.8;
    }
  }

  const w = Math.PI * 2 * k.freq;
  const damping = 2 * k.damping * (0.45 + 0.55 * clamp((v.health ?? 100) / 100, 0, 1)) * w;   // worn-out dampers wallow
  const step = (key, goal, max) => {
    s[key + 'V'] += ((goal - s[key]) * w * w - s[key + 'V'] * damping) * dt;
    s[key] += s[key + 'V'] * dt;
    if (Math.abs(s[key]) > max) { s[key] = Math.sign(s[key]) * max; s[key + 'V'] = 0; }      // bump stop
  };
  step('pitch', clamp(-along * c.pitchGain * k.lean, -c.maxPitch, c.maxPitch), c.maxPitch * 1.3);   // nose up on throttle, dives on brakes
  step('roll', clamp(left * c.rollGain * k.lean, -c.maxRoll, c.maxRoll), c.maxRoll * 1.3);          // leans out of the corner
  step('heave', 0, c.maxHeave);

  if (keep || KEYS.some((key) => Math.abs(s[key]) >= 0.002 || Math.abs(s[key + 'V']) >= 0.01)) return true;
  for (const key of KEYS) s[key] = s['p' + key] = s[key + 'V'] = 0;
  s.proad = s.road;
  return false;
}

// Push on the springs (driver getting in or out).
export function nudge(v, roll, heave) {
  const s = v.sus ?? make(v, v.vx ?? 0, v.vz ?? 0);
  s.rollV += roll; s.heaveV += heave;
}

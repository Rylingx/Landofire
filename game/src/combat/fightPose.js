// Procedural fist-fight poses (the character file has no punch clips). Engine independent: directions are
// [forward, up, left] in the body's own frame; the renderer aims the arm bones along them.
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const ease = (t) => t * t * (3 - 2 * t);
const arm = (side, upper, fore) => ({ upper: [upper[0], upper[1], upper[2] * side], fore: [fore[0], fore[1], fore[2] * side] });

const GUARD = [[0.45, -0.85, 0.3], [0.55, 0.8, -0.3]];
const BLOCK = [[0.75, -0.4, 0.12], [0.1, 1, -0.45]];
const STRIKE = {
  jab: [[1, 0.02, 0.05], [1, 0.08, -0.08]],
  cross: [[1, 0.02, -0.12], [1, 0.06, -0.15]],
  hook: [[0.55, 0.05, 0.85], [0.6, 0.08, -0.8]],
  heavy: [[0.9, 0.25, -0.1], [1, 0.12, -0.2]]
};
const WINDUP = { jab: GUARD, cross: [[-0.1, -0.9, 0.45], [0.8, 0.5, -0.2]], hook: [[-0.2, -0.3, 0.95], [0.4, 0.2, -0.5]], heavy: [[-0.7, -0.35, 0.65], [0.3, 0.75, -0.2]] };
const TWIST = { jab: 0.25, cross: 0.55, hook: 0.6, heavy: 0.75, kick: -0.25 };
// leg directions [thigh, shin] for the kick: standing, knee up, leg thrust out
const STAND = [[0, -1, 0], [0, -1, 0]], CHAMBER = [[0.85, -0.3, 0], [-0.25, -1, 0]], THRUST = [[1, 0.02, 0], [1, 0.05, 0]];

// anim: { attack?: { hand: 'Left' | 'Right', kind, p: 0..1, hitAt: 0..1 }, block?: boolean, hurt?: 0..1 }
export function fightPose({ attack = null, block = false, hurt = 0 } = {}) {
  const base = block ? BLOCK : GUARD;
  const pose = { Left: arm(1, base[0], base[1]), Right: arm(-1, base[0], base[1]), twist: 0, lean: block ? 0.16 : 0.08 };
  if (attack?.kind === 'kick') {
    const { hand, p, hitAt = 0.45 } = attack, wind = hitAt * 0.6, side = hand === 'Left' ? 1 : -1;
    const [from, to, k] = p < wind ? [STAND, CHAMBER, ease(p / wind)] : p < hitAt ? [CHAMBER, THRUST, ease((p - wind) / (hitAt - wind))]
      : [THRUST, STAND, ease(Math.min(1, (p - hitAt) / (1 - hitAt)))];
    const reach = Math.max(0, 1 - Math.abs(p - hitAt) / hitAt);
    pose.leg = { side: hand, thigh: mix(from[0], to[0], k), shin: mix(from[1], to[1], k) };
    pose.lean -= 0.34 * reach; pose.twist = -side * TWIST.kick * reach;
  } else if (attack) {
    const { hand, kind, p, hitAt = 0.45 } = attack, side = hand === 'Left' ? 1 : -1, turn = -side * TWIST[kind];
    const wind = hitAt * 0.55;
    let from, to, k, twist;
    if (p < wind) { k = ease(p / wind); from = GUARD; to = WINDUP[kind]; twist = -turn * 0.45 * k; }
    else if (p < hitAt) { k = ease((p - wind) / (hitAt - wind)); from = WINDUP[kind]; to = STRIKE[kind]; twist = -turn * 0.45 + turn * 1.45 * k; }
    else { k = ease(Math.min(1, (p - hitAt) / (1 - hitAt))); from = STRIKE[kind]; to = GUARD; twist = turn * (1 - k); }
    pose[hand] = arm(side, mix(from[0], to[0], k), mix(from[1], to[1], k));
    pose.twist = twist;
    pose.lean += (kind === 'heavy' ? 0.28 : 0.14) * Math.max(0, 1 - Math.abs(p - hitAt) / hitAt);
  }
  if (hurt > 0) { pose.lean -= 0.5 * hurt; pose.twist += 0.3 * hurt; }
  return pose;
}

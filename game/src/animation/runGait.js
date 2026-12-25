// Procedural running cycle. Angles in radians from straight down, positive = forward.
const wrap = (x) => x - Math.round(x);
const bump = (u, at, w) => Math.exp(-((wrap(u - at) / w) ** 2));
export function runGait(phase, sprint = 0) {
  const leg = (u) => {
    const thigh = .12 + (.52 + .28 * sprint) * Math.cos(2 * Math.PI * u);      // u = 0: foot strikes ahead
    const knee = .25 + (1.45 + .5 * sprint) * bump(u, .7, .17) + .35 * bump(u, .14, .1);
    const arm = -.1 - (.55 + .35 * sprint) * Math.cos(2 * Math.PI * u);        // opposite to the same-side leg
    return { thigh, shin: thigh - knee, upperArm: arm, forearm: arm + 1.45 + .2 * Math.max(0, arm) };
  };
  return { Left: leg(phase % 1), Right: leg((phase + .5) % 1), lean: .08 + .12 * sprint, twist: .12 * Math.cos(2 * Math.PI * phase), flight: .05 * Math.abs(Math.sin(2 * Math.PI * (phase - .15))) };
}

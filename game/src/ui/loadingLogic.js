// Pure logic of the loading screen (no DOM), so it can be tested in Node.
export const MIN_LOAD_SECONDS = 40;

// [share of the minimum time, percent]: uneven on purpose, so it reads as real loading and not as a countdown.
const CURVE = [[0, 0], [0.04, 7], [0.11, 12], [0.19, 26], [0.27, 31], [0.38, 44], [0.46, 47], [0.57, 63], [0.66, 68], [0.77, 82], [0.85, 87], [0.93, 95], [1, 100]];

// Percent to show after `seconds` of loading. 100 is reached only when the time is over AND the city is ready.
export function loadingPercent(seconds, ready, min = MIN_LOAD_SECONDS) {
  const t = Math.min(1, Math.max(0, seconds / min));
  const i = Math.max(1, CURVE.findIndex(([at]) => at >= t));
  const [t0, p0] = CURVE[i - 1], [t1, p1] = CURVE[i];
  const p = Math.floor(p0 + (p1 - p0) * (t - t0) / (t1 - t0));
  return ready && t >= 1 ? 100 : Math.min(99, p);
}

// Random order of 0..n-1; the first one never repeats `previous` (the slide shown last).
export function shuffledOrder(n, previous = -1, random = Math.random) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  if (n > 1 && a[0] === previous) [a[0], a[1]] = [a[1], a[0]];
  return a;
}

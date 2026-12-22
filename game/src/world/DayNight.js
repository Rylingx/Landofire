// Day/night clock. Pure functions; the game feeds the result to the rendering engine.
export const DAY = Object.freeze({ lengthSec: 480, startHour: 17.5 });
const smooth = (t) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
const mix = (a, b, t) => [16, 8, 0].reduce((o, s) => o | (Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s), 0);
export const hourAt = (time, shift = 0) => (DAY.startHour + shift + time * 24 / DAY.lengthSec) % 24;
export const nightAt = (h) => (h < 12 ? 1 - smooth((h - 5) / 2) : smooth((h - 17.5) / 2));
export function skyAt(h) {
  const n = nightAt(h), dusk = 1 - Math.abs(n * 2 - 1);                    // orange glow while changing
  const sky = mix(mix(0x9ec8f0, 0x141b3a, n), 0xe8895a, dusk * 0.6);
  // The sun rises in the east (+X), peaks in the south and sets in the west; at night the same light is the moon.
  const arc = ((h - 6) / 12) * Math.PI;                            // continuous over the whole day
  const sunDirection = [Math.cos(arc), 0.18 + 0.82 * Math.abs(Math.sin(arc)), 0.45];
  const zenith = mix(mix(0x3f78c8, 0x070b1c, n), 0x5a4f8f, dusk * 0.45);
  return {
    night: n,
    light: {
      skyColor: sky, fogColor: sky, zenithColor: zenith, sunDirection,
      sunColor: mix(mix(0xffffff, 0x8fa8ff, n), 0xffa060, dusk * 0.7), sunIntensity: 2.2 - 1.55 * n,   // moonlight
      ambientColor: mix(0xbcd4ff, 0x7f8fd8, n), ambientIntensity: 0.9 - 0.15 * n                       // never pitch black
    }
  };
}

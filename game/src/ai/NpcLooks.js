import { makeRng } from '../utils/math.js';

// Random appearance for a pedestrian. Pure data (no Three.js): the renderer turns it into materials.
export const SKINS = [0xf0c8a8, 0xdcab86, 0xc38d6a, 0xa8734f, 0x8a5a3b, 0x6b422b, 0x4a2e20];
export const HAIRS = [0x17120f, 0x2e2119, 0x5a3a22, 0x8a5a2b, 0xc2a066, 0x8c8a86, 0x7a2f1c];
export const SHIRTS = [0x5d7047, 0xa8362c, 0x2f6390, 0xd8d4ca, 0x2b2b2e, 0xc8912f, 0x6d4a7e, 0x3f7f74, 0x8b8f93, 0x7a3b2e];
export const PANTS = [0x3e5672, 0x25314a, 0x7b92ad, 0x2a2a2c, 0x8a7a58, 0x4d4a3f, 0x5c4033];
export const SHOES = [0x55524a, 0x232326, 0x7a4a2c, 0x8f2f2a, 0x2f4a6b];
export const CAPS = [0x383a36, 0x9c2f28, 0x274b7a, 0x1d1d1f, 0xb9ab8a, 0x46603c];
export const CAP_STYLES = ['none', 'back', 'front', 'side'];

export const EYE_COLORS = [0x4a2f1f, 0x2a1a10, 0x3f6f9e, 0x4f7a45, 0x7a828a, 0x8a6a2a];
// face parts are picked independently: 5 noses x 5 eyes x 5 mouths x 3 jaws
export const NOSES = [{ w: 1, out: 0, len: 0 }, { w: 1.55, out: 0.002, len: 0 }, { w: 0.65, out: 0.005, len: 0 }, { w: 1.1, out: 0.011, len: -0.005 }, { w: 1.2, out: -0.007, len: 0.004 }];
export const EYES = [{ size: 1, gap: 0, tilt: 0 }, { size: 1.35, gap: 0, tilt: 0 }, { size: 0.7, gap: 0, tilt: 0 }, { size: 1, gap: 0.004, tilt: 0.0035 }, { size: 1.05, gap: -0.0035, tilt: -0.003 }];
export const MOUTHS = [{ w: 1, full: 0, tall: 1 }, { w: 1.4, full: 0, tall: 1 }, { w: 0.7, full: 0.002, tall: 1.2 }, { w: 1.1, full: 0.005, tall: 1.5 }, { w: 1.15, full: -0.003, tall: 0.6 }];
export const JAWS = [1, 0.87, 1.13];

const bell = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));

// Reshapes the front of the head in place (bind pose, metres). The painted eyes, lips and nose move with the vertices.
export function warpFace(positions, face) {
  const nose = NOSES[face.nose], eyes = EYES[face.eyes], mouth = MOUTHS[face.mouth], jaw = JAWS[face.jaw];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (y < 1.52 || y > 1.69 || Math.abs(x) > 0.09) continue;          // head only: hands, neck and crown stay
    let nx = x, ny = y, nz = z;
    if (y < 1.6) nx *= 1 + (jaw - 1) * Math.min(1, (1.6 - y) / 0.04);
    if (z > 0.03) {                                                    // front of the face
      const n = bell(x, y, 0, 1.604, 0.017, 0.022);
      nx += x * (nose.w - 1) * n; ny += nose.len * n; nz += nose.out * n;
      const side = Math.sign(x), cx = side * 0.03, e = bell(x, y, cx, 1.647, 0.019, 0.013);
      nx += ((x - cx) * (eyes.size - 1) + side * eyes.gap) * e;
      ny += ((y - 1.647) * (eyes.size - 1) + eyes.tilt * (x - cx) * side / 0.012) * e;
      const m = bell(x, y, 0, 1.567, 0.028, 0.013);
      nx += x * (mouth.w - 1) * m; ny += (y - 1.567) * (mouth.tall - 1) * m; nz += mouth.full * m;
    }
    positions[i] = nx; positions[i + 1] = ny; positions[i + 2] = nz;
  }
  return positions;
}

export function makeLook(seed) {
  const r = makeRng(seed), pick = (a) => a[Math.floor(r() * a.length)];
  const h = r();
  return {
    skin: pick(SKINS), hair: pick(HAIRS), shirt: pick(SHIRTS), pants: pick(PANTS), shoes: pick(SHOES), cap: pick(CAPS),
    capStyle: h < 0.4 ? 'none' : h < 0.6 ? 'back' : h < 0.8 ? 'front' : 'side',
    eyeColor: pick(EYE_COLORS),
    face: { nose: Math.floor(r() * NOSES.length), eyes: Math.floor(r() * EYES.length), mouth: Math.floor(r() * MOUTHS.length), jaw: Math.floor(r() * JAWS.length) },
    longSleeves: r() < 0.35,
    height: 0.94 + r() * 0.12,
    build: 0.92 + r() * 0.18
  };
}

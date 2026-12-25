// Procedural, world-space city textures (asphalt, paving, stone, brick, glass, grass). No image files needed.
// The surface type is read from the vertex colour and the face direction, so no UVs are required.
export function noiseTexture(THREE, size = 512) {
  const data = new Uint8Array(size * size * 4);
  const rnd = (x, y, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
  const value = (x, y, cells, s) => {
    const gx = x / size * cells, gy = y / size * cells, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), r = (i, j) => rnd((ix + i) % cells, (iy + j) % cells, s);
    return (r(0, 0) * (1 - u) + r(1, 0) * u) * (1 - v) + (r(0, 1) * (1 - u) + r(1, 1) * u) * v;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    data[i] = 255 * rnd(x, y, 1);                                                   // fine grain
    data[i + 1] = 255 * (value(x, y, 8, 2) * 0.55 + value(x, y, 24, 3) * 0.3 + value(x, y, 64, 4) * 0.15);  // stains
    data[i + 2] = 255 * value(x, y, 48, 5);
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

const PARS = `
varying vec3 vWp; varying vec3 vWn;
uniform sampler2D uNoise;
float sRough; float sH; vec2 sS; vec2 gUv;
uniform sampler2D tAsphalt, tBrick, tStone, tPaving, tGrass;
// 1 on a joint line, antialiased, fading out when the pattern gets smaller than a pixel
float joint(float x, float w){ float f = fwidth(x); float d = 0.5 - abs(fract(x) - 0.5);
  return (1.0 - smoothstep(w, w + f, d)) * (1.0 - smoothstep(0.15, 0.45, f)); }
float cell(vec2 id){ return texelFetch(uNoise, ivec2(mod(id, 512.0)), 0).r; }
`;

const BODY = `
{
  vec3 n = normalize(vWn), c = diffuseColor.rgb;
  vec2 uv = n.y > 0.6 ? vWp.xz : (abs(n.x) > abs(n.z) ? vWp.zy : vWp.xy);
  float grain = texture2D(uNoise, uv * 0.11).r - 0.5;
  float micro = texture2D(uNoise, uv * 0.43).r - 0.5;
  float stain = texture2D(uNoise, uv * 0.021).g - 0.5;
  float big = texture2D(uNoise, uv * 0.0047).g - 0.5;
  float mid = texture2D(uNoise, uv * 0.09).b - 0.5;
  float lum = dot(c, vec3(0.3, 0.59, 0.11)), sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float k = 1.0; sRough = roughness; sH = 0.0; sS = vec2(0.0); gUv = uv; vec3 tx;
  if (c.g > c.r * 1.08 && c.g > c.b * 1.08) {                       // grass
    tx = texture2D(tGrass, uv / 4.0).rgb; k = tx.r * 2.0 + stain * 0.6 + big * 0.5; sS = tx.gb * 2.0 - 1.0;
    c = mix(c, c * vec3(1.3, 1.05, 0.65), clamp(big * 2.0 + mid, 0.0, 1.0));
    c = mix(c, vec3(0.16, 0.11, 0.06), smoothstep(0.18, 0.34, stain) * 0.6);   // bare soil
    sRough = 0.95;
  } else if (n.y > 0.6) {
    if (lum < 0.3 && sat < 0.1) {                                   // asphalt
      tx = texture2D(tAsphalt, uv / 6.0).rgb;
      float patchy = smoothstep(0.66, 0.68, texture2D(uNoise, uv * 0.006).b);
      float wet = smoothstep(0.14, 0.26, big + stain * 0.4);
      k = tx.r * 2.0 + stain * 0.3 - patchy * 0.22 - wet * 0.35;
      sS = (tx.gb * 2.0 - 1.0) * (1.0 - wet);
      sRough = mix(0.85 + stain * 0.3, 0.18, wet);
    } else if (lum > 0.3 && lum < 0.8 && sat < 0.18) {              // paving slabs
      tx = texture2D(tPaving, uv / 3.6).rgb; sS = tx.gb * 2.0 - 1.0;
      float gum = smoothstep(0.82, 0.86, texture2D(uNoise, uv * 0.13).b);
      k = tx.r * 2.0 + stain * 0.45 - gum * 0.3;
    } else { k = 1.0 + grain * 0.25 + micro * 0.2 + stain * 0.3; sH = grain * 0.006; }
  } else if (c.b > c.r * 1.12 && lum < 0.55) {                      // window glass
    vec3 v = normalize(vWp - cameraPosition), r = reflect(v, n);
    float sky = smoothstep(-0.15, 0.6, r.y + big * 0.5 + mid * 0.12);
    float fres = pow(1.0 - abs(dot(v, n)), 3.0);
    vec2 p = vec2(uv.x / 1.4, uv.y / 3.2); vec2 f = fract(p);
    float room = cell(floor(p));
    vec3 inside = mix(c, vec3(0.34, 0.3, 0.25), room) * 0.6;
    if (length(vWp - cameraPosition) < 55.0) {   // full rooms only up close
    vec3 size = vec3(1.4, 3.2, 2.6);
    vec3 d = vec3(abs(n.x) > abs(n.z) ? v.z : v.x, v.y, max(abs(dot(v, n)), 0.05));
    d.xy += step(abs(d.xy), vec2(0.001)) * 0.002;
    vec3 o = vec3(f * size.xy, 0.0);
    vec3 tt = (step(0.0, d) * size - o) / d;
    float t = min(tt.x, min(tt.y, tt.z));
    vec3 h = (o + d * t) / size;
    float face = t == tt.z ? 0.85 : (t == tt.x ? 0.6 : (d.y > 0.0 ? 1.0 : 0.4));   // back, sides, ceiling, floor
    inside = mix(c, vec3(0.34, 0.3, 0.25), room) * face * (1.0 - h.z * 0.45);
    float furn = step(h.y, 0.34) * step(abs(h.x - 0.3 - room * 0.4), 0.22) * step(0.45, h.z);
    inside *= 1.0 - furn * 0.6;
    inside += vec3(0.9, 0.75, 0.45) * step(0.75, room) * step(0.9, h.y) * step(abs(h.x - 0.5), 0.2);  // lamps
    }
    inside = mix(inside, vec3(0.55, 0.45, 0.3), step(0.82, room) * 0.6);            // warm rooms
    float blind = step(1.0 - cell(floor(p) + 37.0) * 0.6, f.y) * step(0.4, room);
    inside = mix(inside, vec3(0.5, 0.48, 0.43) * (0.85 + 0.15 * step(0.5, fract(uv.y * 12.0))), blind * 0.6);
    c = mix(inside, vec3(0.45, 0.6, 0.78), clamp(sky * 0.45 + fres * 0.5, 0.0, 0.85));
    float fr = max(joint(p.x, 0.028), joint(p.y, 0.016));
    c = mix(c, vec3(0.07, 0.075, 0.08), fr);
    sH = -(1.0 - fr) * 0.03;
    sRough = mix(0.08, 0.5, fr);
    vec3 sunD = normalize(vec3(0.5, 0.75, 0.38));
    c += vec3(1.0, 0.82, 0.55) * pow(max(dot(r, sunD), 0.0), 60.0) * (1.0 - fr) * 1.4;   // sun glint
  } else if (c.r > c.g * 1.22 && c.r > c.b * 1.3) {                 // brick
    vec2 p = vec2(uv.x / 0.5, uv.y / 0.2); p.x += mod(floor(p.y), 2.0) * 0.5;
    float m = max(joint(p.x, 0.03), joint(p.y, 0.08));
    tx = texture2D(tBrick, uv / 4.0).rgb; sS = tx.gb * 2.0 - 1.0;
    k = tx.r * 2.0 + stain * 0.35;
    c = mix(c, vec3(0.62, 0.58, 0.52), m * 0.75);
  } else {                                                          // limestone / plaster
    float streak = texture2D(uNoise, vec2(uv.x * 0.09, uv.y * 0.006)).g - 0.5;
    tx = texture2D(tStone, uv / 4.4).rgb; sS = tx.gb * 2.0 - 1.0;
    k = tx.r * 2.0 + stain * 0.26 + streak * 0.45;
  }
  if (n.y > 0.6 && lum < 0.3 && sat < 0.1) {                        // puddles mirror the sky, tyre wear
    float wetm = smoothstep(0.14, 0.26, big + stain * 0.4);
    vec3 vv = normalize(vWp - cameraPosition);
    float fr = 0.04 + 0.96 * pow(1.0 - clamp(-vv.y, 0.0, 1.0), 5.0);
    c = mix(c, vec3(0.42, 0.56, 0.75), wetm * clamp(fr * 1.5, 0.0, 0.8));
    float oil = smoothstep(0.24, 0.36, texture2D(uNoise, uv * 0.057).b - 0.5 + mid * 0.3);
    k *= 1.0 - oil * 0.3;
  }
  if (n.y < 0.6 && !(c.b > c.r * 1.12)) {                            // rain streaks, moss, tone drift
    float drip = smoothstep(0.08, 0.3, texture2D(uNoise, vec2(uv.x * 0.23, uv.y * 0.012)).b - 0.5);
    k *= 1.0 - drip * 0.22;
    float moss = (1.0 - smoothstep(0.1, 1.4, vWp.y)) * smoothstep(0.0, 0.2, mid);
    c = mix(c, vec3(0.09, 0.13, 0.05), moss * 0.55);
    c *= mix(vec3(0.93, 0.96, 1.04), vec3(1.07, 1.02, 0.92), clamp(big * 2.5 + 0.5, 0.0, 1.0));
  }
  if (n.y < 0.6) k *= 1.0 - (1.0 - smoothstep(0.2, 2.6, vWp.y + mid)) * 0.28;   // street grime
  diffuseColor.rgb = c * max(k, 0.2);
}
`;

// tilts the normal by the height pattern so joints and grain catch the light
const BUMP = `
{
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1);
  vec3 g = 1.2 * sign(det) * ((dFdx(sH) + dot(sS, dFdx(gUv))) * r1 + (dFdy(sH) + dot(sS, dFdy(gUv))) * r2);
  normal = normalize(abs(det) * normal - g);
}
`;

// cheap path for weak phones: one texture read, joint lines, no relief
const LITE = `
{
  vec3 n = normalize(vWn), c = diffuseColor.rgb;
  vec2 uv = n.y > 0.6 ? vWp.xz : (abs(n.x) > abs(n.z) ? vWp.zy : vWp.xy);
  vec3 t = texture2D(uNoise, uv * 0.06).rgb;
  float k = 1.0 + (t.g - 0.5) * 0.3; sRough = roughness;
  float lum = dot(c, vec3(0.3, 0.59, 0.11)), sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  if (c.g > c.r * 1.08 && c.g > c.b * 1.08) k *= texture2D(tGrass, uv / 4.0).r * 2.0;
  else if (n.y > 0.6) k *= lum < 0.3 && sat < 0.1 ? texture2D(tAsphalt, uv / 6.0).r * 2.0 : texture2D(tPaving, uv / 3.6).r * 2.0;
  else if (c.r > c.g * 1.22 && c.r > c.b * 1.3) {
    k *= texture2D(tBrick, uv / 4.0).r * 2.0;
    vec2 p = vec2(uv.x / 0.5, uv.y / 0.2); p.x += mod(floor(p.y), 2.0) * 0.5;
    c = mix(c, vec3(0.62, 0.58, 0.52), max(joint(p.x, 0.03), joint(p.y, 0.08)) * 0.75);
  } else if (c.b <= c.r * 1.12) k *= texture2D(tStone, uv / 4.4).r * 2.0;
  if (n.y < 0.6 && c.b > c.r * 1.12) {
    k = 1.0 - max(joint(uv.x / 1.4, 0.028), joint(uv.y / 3.2, 0.016)) * 0.6; sRough = 0.3;
  }
  diffuseColor.rgb = c * k;
}
`;

export function applySurfaceTextures(THREE, material, detailed = () => true) {
  const uNoise = { value: noiseTexture(THREE) };
  const loader = new THREE.TextureLoader();
  const maps = {};
  for (const name of ['asphalt', 'brick', 'stone', 'paving', 'grass']) {
    // neutral 1x1 pixel until the file arrives
    const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.needsUpdate = true;
    const key = 't' + name[0].toUpperCase() + name.slice(1);
    maps[key] = { value: t };
    loader.load(`assets/textures/${name}.webp`, (img) => {
      img.wrapS = img.wrapT = THREE.RepeatWrapping; img.anisotropy = 8; img.flipY = false;
      maps[key].value = img;
    });
  }
  material.onBeforeCompile = (s) => {
    const hq = detailed();
    s.uniforms.uNoise = uNoise; Object.assign(s.uniforms, maps);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * objectNormal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (hq ? BUMP : ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (hq ? BODY : LITE))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = sRough;');
  };
  material.customProgramCacheKey = () => (detailed() ? 'city-surface-hq4' : 'city-surface-lite2');
  return material;
}

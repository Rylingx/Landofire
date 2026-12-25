// Animated sea around the island: rolling swell (vertex), ripple normal map, sky reflection, sun glitter and shore foam.
import { ISLAND, SEA_LEVEL } from '../../world/City.js';

// Seamless ripple texture generated in code: RG = slope, B = height.
function rippleTexture(THREE, n = 256) {
  const waves = Array.from({ length: 40 }, (_, i) => {
    const a = i * 2.39996, f = 3 + (i % 13) * 1.6;
    return [Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), i * 1.7, 1 / f];
  });
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let h = 0, dx = 0, dy = 0;
    for (const [kx, ky, ph, amp] of waves) {
      const p = 2 * Math.PI * (kx * x + ky * y) / n + ph, c = Math.cos(p);
      h += Math.sin(p) * amp; dx += c * amp * kx; dy += c * amp * ky;
    }
    const b = (v) => Math.max(0, Math.min(255, 128 + v * 127));
    px.set([b(dx / 9), b(dy / 9), b(h / 2), 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(px, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export function createOcean(THREE, scene, sky) {
  const SIZE = 1920, SEG = 240, CELL = SIZE / SEG, N = 8, TILE = SIZE / N, s = sky.material.uniforms;
  const geo = new THREE.PlaneGeometry(TILE, TILE, SEG / N, SEG / N).rotateX(-Math.PI / 2);
  const uniforms = {
    time: { value: 0 }, ripples: { value: rippleTexture(THREE) }, sunDir: { value: new THREE.Vector3() },
    horizon: s.horizon, zenith: s.zenith, sunColor: s.sunColor,
    fogColor: { value: scene.fog.color }, fogNear: { value: 30 }, fogFar: { value: 500 },
    island: { value: new THREE.Vector4(ISLAND.x0, ISLAND.z0, ISLAND.x1, ISLAND.z1) }
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform float time; varying vec3 vW; varying vec2 vSlope;
      void wave(vec2 p, vec2 d, float len, float amp, inout float h, inout vec2 g) {
        float k = 6.2832 / len, f = k * dot(d, p) - sqrt(9.8 * k) * time;
        h += amp * sin(f); g += d * k * amp * cos(f);
      }
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        float h = 0.0; vec2 g = vec2(0.0);
        wave(w.xz, vec2(0.80, 0.60), 61.0, 0.14, h, g);
        wave(w.xz, vec2(-0.45, 0.89), 37.0, 0.09, h, g);
        wave(w.xz, vec2(0.98, -0.20), 27.0, 0.06, h, g);
        wave(w.xz, vec2(0.10, -0.99), 19.0, 0.03, h, g);
        w.y += h; vW = w.xyz; vSlope = g;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float time, fogNear, fogFar; uniform sampler2D ripples; uniform vec4 island;
      uniform vec3 sunDir, horizon, zenith, sunColor, fogColor;
      varying vec3 vW; varying vec2 vSlope;
      void main() {
        vec2 p = vW.xz;
        if (p.x > island.x && p.y > island.y && p.x < island.z && p.y < island.w) discard;
        vec2 a = texture2D(ripples, p / 23.0 + time * vec2(0.031, 0.017)).rg - 0.5;
        vec2 b = texture2D(ripples, p.yx / 9.0 - time * vec2(0.043, -0.029)).rg - 0.5;
        vec2 c = texture2D(ripples, p / 97.0 + time * vec2(-0.008, 0.006)).rg - 0.5;
        vec2 slope = vSlope + a * 0.55 + b * 0.35 + c * 0.5;
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 v = normalize(cameraPosition - vW), r = reflect(-v, n);
        r.y = abs(r.y);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        float light = clamp(dot(horizon, vec3(0.33)) * 1.5, 0.08, 1.0);
        vec3 body = mix(vec3(0.004, 0.035, 0.065), vec3(0.01, 0.13, 0.15), max(dot(n, v), 0.0) * 0.6) * light;
        vec2 q = max(max(island.xy - p, p - island.zw), 0.0);
        float shore = length(q), shallow = exp(-shore / 28.0);
        body = mix(body, vec3(0.02, 0.27, 0.25) * light, shallow);
        body += vec3(0.0, 0.07, 0.06) * light * smoothstep(0.03, 0.28, vW.y + 0.35);
        vec3 col = mix(body, mix(horizon, zenith, pow(r.y, 0.5)), fres);
        float sd = max(dot(r, sunDir), 0.0);
        col += sunColor * (pow(sd, 350.0) * 4.0 + pow(sd, 40.0) * 0.12) * light * step(0.0, sunDir.y);
        float n1 = texture2D(ripples, p / 13.0 + time * vec2(0.02, 0.05)).b;
        float surf = smoothstep(5.0, 0.0, shore + (n1 - 0.5) * 6.0 + sin(time * 1.3 + p.x * 0.05 + p.y * 0.07));
        float roll = pow(max(sin(shore * 0.42 + time * 1.6 + (n1 - 0.5) * 3.0), 0.0), 10.0) * smoothstep(34.0, 6.0, shore);
        col = mix(col, vec3(0.8, 0.86, 0.88) * light, clamp(surf + roll * 0.7, 0.0, 1.0) * smoothstep(0.4, 0.68, n1));
        col = mix(col, fogColor, smoothstep(fogNear, fogFar, distance(cameraPosition, vW)));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  // tiles instead of one huge plane: off-screen, under-island and fully fogged water is never drawn
  const tiles = Array.from({ length: N * N }, (_, i) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.off = [(i % N + 0.5) * TILE - SIZE / 2, (Math.floor(i / N) + 0.5) * TILE - SIZE / 2];
    mesh.renderOrder = 1;                 // after the city, so hidden water pixels fail the depth test early
    scene.add(mesh);
    return mesh;
  });
  const decor = createSeaDecor(THREE, scene);
  return {
    update(camera, dir) {
      // follows the camera in whole grid cells; waves are in world space, so the move is invisible
      const c = camera.position, sx = Math.round(c.x / CELL) * CELL, sz = Math.round(c.z / CELL) * CELL, h = TILE / 2, far = scene.fog.far * 1.25;
      for (const t of tiles) {
        const x = sx + t.userData.off[0], z = sz + t.userData.off[1];
        t.position.set(x, SEA_LEVEL, z);
        const covered = x - h >= ISLAND.x0 && x + h <= ISLAND.x1 && z - h >= ISLAND.z0 && z + h <= ISLAND.z1;
        t.visible = !covered && Math.hypot(Math.max(0, Math.abs(c.x - x) - h), Math.max(0, Math.abs(c.z - z) - h)) < far;
      }
      uniforms.time.value = (performance.now() / 1000) % 3600;
      decor(uniforms.time.value, camera);
      uniforms.sunDir.value.copy(dir);
      uniforms.fogNear.value = scene.fog.near;
      uniforms.fogFar.value = scene.fog.far * 1.25;
    }
  };
}

// Scenery in the water, outside the invisible barrier: breakwater rocks, sailing yachts and a lighthouse.
function createSeaDecor(THREE, scene) {
  const { x0, x1, z0, z1 } = ISLAND, o = new THREE.Object3D();
  const mat = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...extra });
  const rnd = (i) => { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); };

  // rocks: one instanced batch per side, so sides behind the camera are culled
  const stone = new THREE.DodecahedronGeometry(1), rockMat = mat(0x6f6a62);
  [[x0, z0, x1, z0, 0, -1], [x0, z1, x1, z1, 0, 1], [x0, z0, x0, z1, -1, 0], [x1, z0, x1, z1, 1, 0]].forEach(([ax, az, bx, bz, nx, nz], side) => {
    const n = Math.floor(Math.hypot(bx - ax, bz - az) / 3.2), per = Math.ceil(n / 4);
    for (let from = 0; from < n; from += per) {
    const rocks = new THREE.InstancedMesh(stone, rockMat, Math.min(per, n - from));
    for (let i = from; i < from + rocks.count; i++) {
      const k = side * 1000 + i, t = i / n, out = 0.8 + rnd(k) * 3, r = 0.5 + rnd(k + 7) * 1.1;
      o.position.set(ax + (bx - ax) * t + nx * out, -0.5 - rnd(k + 3) * 0.4, az + (bz - az) * t + nz * out);
      o.rotation.set(rnd(k + 1) * 6, rnd(k + 2) * 6, rnd(k + 4) * 6);
      o.scale.set(r, r * 0.7, r);
      o.updateMatrix(); rocks.setMatrixAt(i - from, o.matrix);
    }
    rocks.computeBoundingSphere();
    scene.add(rocks);
    }
  });

  const part = (group, geo, material, x, y, z) => { const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); group.add(m); return m; };
  const white = mat(0xf2f0ea), red = mat(0xb8322a), navy = mat(0x1d3557), sail = mat(0xffffff, { side: THREE.DoubleSide });
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 2, 0.2, 0, 12, 0.2, 0, 2, -4.5], 3));
  tri.computeVertexNormals();
  const hull = new THREE.CylinderGeometry(1.7, 0.9, 1.4, 6).scale(1, 1, 3.4);
  const yachts = Array.from({ length: 10 }, (_, i) => {
    const g = new THREE.Group();
    part(g, hull, i % 3 ? white : navy, 0, 0.4, 0);
    part(g, new THREE.BoxGeometry(1.8, 0.8, 3), white, 0, 1.4, -1);
    part(g, new THREE.CylinderGeometry(0.1, 0.1, 12, 5), white, 0, 7, 0.4);
    part(g, tri, sail, 0, 0, 0);
    scene.add(g);
    return g;
  });

  const tower = new THREE.Group();
  part(tower, new THREE.CylinderGeometry(9, 12, 3, 9), rockMat, 0, 0, 0);
  for (let i = 0; i < 5; i++) part(tower, new THREE.CylinderGeometry(3.4 - i * 0.35, 3.75 - i * 0.35, 6, 12), i % 2 ? red : white, 0, 4.5 + i * 6, 0);
  part(tower, new THREE.CylinderGeometry(2, 2, 3, 8), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }), 0, 33, 0);
  part(tower, new THREE.ConeGeometry(2.8, 2.6, 8), red, 0, 35.8, 0);
  tower.position.set(x1 + 45, 0, z1 + 45);
  scene.add(tower);

  // each yacht sails its own rectangle-like loop (superellipse) around the island
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const bend = (v) => Math.sign(v) * Math.sqrt(Math.abs(v));
  return (time, camera) => yachts.forEach((g, i) => {
    const off = 90 + (i % 4) * 45, a = i * 0.628 + time * (i % 2 ? 1 : -1) * 0.004;
    const at = (t) => [cx + bend(Math.cos(t)) * ((x1 - x0) / 2 + off) * 1.1, cz + bend(Math.sin(t)) * ((z1 - z0) / 2 + off) * 1.1];
    const [x, z] = at(a), [nx, nz] = at(a + (i % 2 ? 0.01 : -0.01));
    g.position.set(x, SEA_LEVEL + Math.sin(time * 1.1 + i) * 0.15, z);
    g.visible = g.position.distanceTo(camera.position) < scene.fog.far + 30;   // fully fogged beyond this
    g.rotation.set(Math.sin(time * 0.9 + i) * 0.03, Math.atan2(nx - x, nz - z), Math.sin(time * 0.7 + i * 2) * 0.06);
  });
}

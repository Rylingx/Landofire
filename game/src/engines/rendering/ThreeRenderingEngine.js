import * as THREE from 'three';
import { RenderingEngine } from './RenderingEngine.js';

// Three.js implementation of RenderingEngine. This is the ONLY file (with the loader in
// index.html) that knows about Three.js. Handles returned to gameplay are plain integers.
export class ThreeRenderingEngine extends RenderingEngine {
  constructor() {
    super();
    this.objects = new Map();   // handle -> Object3D
    this.materials = new Map();
    this._next = 1;
    this._geoCache = new Map();
    this.models = new Map();    // handle -> { mixer, actions, current, names }
    this.templates = new Map(); // handle -> loaded glTF shared by crowd copies
  }

  initialize({ canvas, quality }) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.pixelRatio > 1, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(quality.pixelRatio, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = !!quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;   // filmic highlight roll-off
    this.renderer.toneMappingExposure = 1.15;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(65, 1, 0.3, 900);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sunDir = new THREE.Vector3(0.5, 0.75, 0.38).normalize();
    this.sun.position.copy(this.sunDir).multiplyScalar(150);
    this.sun.castShadow = !!quality.shadows;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    this.shadowSpan = 55;
    const s = this.shadowSpan;
    Object.assign(this.sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 320 });
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbcd4ff, 0x445533, 0.9);
    this.scene.add(this.hemi);
    this.scene.background = new THREE.Color(0x9ec8f0);
    this.scene.fog = new THREE.Fog(0x9ec8f0, 30, quality.fog);
    this._buildSky();
    this.onContextRestored = null;
    canvas?.addEventListener?.('webglcontextlost', (e) => e.preventDefault());
    canvas?.addEventListener?.('webglcontextrestored', () => this.onContextRestored?.());
    this._tmp = new THREE.Object3D();
  }

  resize(w, h, pr) {
    if (pr) this.renderer.setPixelRatio(Math.min(pr, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Gradient sky with a sun disc. The horizon colour equals the fog colour so distant blocks melt into it.
  _buildSky() {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(700, 24, 12), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { horizon: { value: new THREE.Color(0x9ec8f0) }, zenith: { value: new THREE.Color(0x3f78c8) },
        sunColor: { value: new THREE.Color(0xffffff) }, sunDir: { value: this.sunDir } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 horizon; uniform vec3 zenith; uniform vec3 sunColor; uniform vec3 sunDir; varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
          float s = max(dot(d, sunDir), 0.0);
          col += sunColor * (pow(s, 900.0) * 1.6 + pow(s, 24.0) * 0.18);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`
    }));
    this.sky.renderOrder = -1; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  // Applies a quality preset to an already running scene (shadows used to stay at their start-up setting).
  setQuality(quality) {
    this.quality = quality;
    const on = !!quality.shadows;
    this.renderer.shadowMap.enabled = on;
    this.sun.castShadow = on;
    this.scene.traverse((o) => { if (o.isMesh) { o.castShadow = on && !!o.userData.cast; o.receiveShadow = on && !!o.userData.receive; } });
    this.materials.forEach((m) => { m.needsUpdate = true; });
  }

  render() {
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  _register(obj) { const id = this._next++; this.objects.set(id, obj); return id; }

  createMaterial({ color = 0xffffff, roughness = 0.9, metalness = 0, emissive = 0x000000, flatShading = false, transparent = false, opacity = 1 } = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, flatShading, transparent, opacity });
    const id = this._next++;
    this.materials.set(id, m);
    return id;
  }

  // self-lit material for night lights; invisible by day
  createGlowMaterial({ additive = false } = {}) {
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: !additive, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const id = this._next++;
    this.materials.set(id, m);
    return id;
  }

  setGlow(id, v) { const m = this.materials.get(id); m.opacity = v; m.visible = v > 0.01; }

  _geometry(g) {
    const key = g.type === 'buffer' ? '' : JSON.stringify(g);       // buffers are never cached: do not stringify their arrays
    if (g.type !== 'buffer' && this._geoCache.has(key)) return this._geoCache.get(key);
    let geo;
    switch (g.type) {
      case 'box': geo = new THREE.BoxGeometry(g.w, g.h, g.d); break;
      case 'plane': geo = new THREE.PlaneGeometry(g.w, g.h, g.segW || 1, g.segH || 1); geo.rotateX(-Math.PI / 2); break;
      case 'cylinder': geo = new THREE.CylinderGeometry(g.rTop, g.rBottom, g.h, g.segments || 8); break;
      case 'cone': geo = new THREE.ConeGeometry(g.r, g.h, g.segments || 8); break;
      case 'sphere': geo = new THREE.SphereGeometry(g.r, g.segments || 8, g.segments ? Math.max(4, g.segments >> 1) : 6); break;
      case 'capsule': geo = new THREE.CapsuleGeometry(g.r, g.h, 4, g.segments || 8); break;
      case 'buffer': {
        geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
        if (g.normals) geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3, !(g.normals instanceof Float32Array))); else geo.computeVertexNormals();
        if (g.colors) geo.setAttribute('color', new THREE.BufferAttribute(g.colors, 3, !(g.colors instanceof Float32Array)));
        if (g.indices) geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
        if (g.transient) {            // static world geometry: keep only the GPU copy
          geo.computeBoundingSphere();
          for (const a of Object.values(geo.attributes)) a.onUpload(function () { this.array = null; });
        }
        return geo;
      }
      default: throw new Error('unknown geometry ' + g.type);
    }
    geo.userData.shared = true;           // reused by other meshes: never dispose it with one of them
    this._geoCache.set(key, geo);
    return geo;
  }

  createMesh({ geometry, material, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1], castShadow = false, receiveShadow = false, vertexColors = false }) {
    const mat = this.materials.get(material);
    if (vertexColors) { mat.vertexColors = true; mat.needsUpdate = true; }
    const mesh = new THREE.Mesh(this._geometry(geometry), mat);
    mesh.position.set(...position); mesh.rotation.set(...rotation); mesh.scale.set(...scale);
    mesh.userData.cast = castShadow; mesh.userData.receive = receiveShadow;
    mesh.castShadow = castShadow && !!this.quality.shadows; mesh.receiveShadow = receiveShadow && !!this.quality.shadows;
    this.scene.add(mesh);
    return this._register(mesh);
  }

  createGroup() { const g = new THREE.Group(); this.scene.add(g); return this._register(g); }

  addToGroup(groupH, childH) {
    const g = this.objects.get(groupH), c = this.objects.get(childH);
    this.scene.remove(c); g.add(c);
  }

  createInstancedMesh({ geometry, material, count, castShadow = false }) {
    const im = new THREE.InstancedMesh(this._geometry(geometry), this.materials.get(material), count);
    im.userData.cast = castShadow;
    im.castShadow = castShadow && !!this.quality.shadows;
    im.frustumCulled = true;
    this.scene.add(im);
    return this._register(im);
  }

  setInstanceTransform(h, i, { position, rotationY = 0, scale = [1, 1, 1], color }) {
    const im = this.objects.get(h), t = this._tmp;
    t.position.set(...position); t.rotation.set(0, rotationY, 0); t.scale.set(...scale); t.updateMatrix();
    im.setMatrixAt(i, t.matrix);
    if (color !== undefined) im.setColorAt(i, (this._color ||= new THREE.Color()).set(color));
  }

  finalizeInstances(h, count) {
    const im = this.objects.get(h);
    im.count = count;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }

  // glTF with skeleton and animation clips. The returned handle is a wrapper group: gameplay moves/rotates the
  // wrapper, `scale` and `rotation` (e.g. Z-up to Y-up) are applied to the model inside it.
  async loadModel(url, { scale = 1, rotation = [0, 0, 0], castShadow = true, vertexColorMaterial = false } = {}) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = gltf.scene, wrapper = new THREE.Group();
    model.rotation.set(...rotation); model.scale.setScalar(scale);
    wrapper.add(model);
    // Models that only carry vertex colours (no materials, no normals) get one shared flat-shaded vertex-colour material.
    const shared = vertexColorMaterial ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, vertexColors: true, flatShading: true }) : null;
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (shared) o.material = shared;
      o.userData.cast = castShadow;
      o.castShadow = castShadow && !!this.quality.shadows;
      o.frustumCulled = false;                 // the skinned bounding sphere is the bind pose, the player is always near the camera
    });
    this.scene.add(wrapper);
    const id = this._register(wrapper);
    const mixer = gltf.animations.length ? new THREE.AnimationMixer(model) : null;
    const actions = {};
    for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
    this.models.set(id, { mixer, actions, current: null, names: gltf.animations.map((c) => c.name), shared });
    return id;
  }

  // Loads a glTF once; instantiateModel() makes copies that share geometry but own their skeleton and mixer.
  async loadModelTemplate(url, { scale = 1, rotation = [0, 0, 0], castShadow = false, vertexColorMaterial = true } = {}) {
    const [{ GLTFLoader }, { clone }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/utils/SkeletonUtils.js')]);
    const gltf = await new GLTFLoader().loadAsync(url);
    const id = this._next++;
    this.templates.set(id, { gltf, clone, scale, rotation, castShadow, vertexColorMaterial, tints: new Map() });
    return id;
  }

  instantiateModel(templateH, { tint = 0xffffff } = {}) {
    const t = this.templates.get(templateH);
    if (!t) throw new Error('unknown model template');
    const model = t.clone(t.gltf.scene), wrapper = new THREE.Group();
    model.rotation.set(...t.rotation); model.scale.setScalar(t.scale);
    wrapper.add(model);
    let mat = null;
    if (t.vertexColorMaterial) {
      mat = t.tints.get(tint);
      if (!mat) { mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.85, metalness: 0, vertexColors: true, flatShading: true }); t.tints.set(tint, mat); }
    }
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (mat) o.material = mat;
      o.userData.cast = t.castShadow;
      o.castShadow = t.castShadow && !!this.quality.shadows;
      o.frustumCulled = false;
    });
    wrapper.visible = false;
    this.scene.add(wrapper);
    const id = this._register(wrapper);
    const mixer = t.gltf.animations.length ? new THREE.AnimationMixer(model) : null, actions = {};
    for (const clip of t.gltf.animations) actions[clip.name] = mixer.clipAction(clip);
    this.models.set(id, { mixer, actions, current: null, names: t.gltf.animations.map((c) => c.name), shared: null, cloned: true });
    return id;
  }

  getAnimationNames(h) { return this.models.get(h)?.names ?? []; }

  playAnimation(h, name, { fade = 0.2, speed = 1, time = null, paused = false } = {}) {
    const m = this.models.get(h), next = m?.actions[name];
    if (!next) return;
    if (m.current === next) {                          // same clip: only retune speed / hold
      next.paused = paused;
      if (!paused) next.setEffectiveTimeScale(speed);
      return;
    }
    next.reset();
    if (time !== null) next.time = time;
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(paused ? 0 : speed);
    next.paused = paused;
    next.play();
    if (m.current) m.current.crossFadeTo(next, fade, false);
    m.current = next;
  }

  updateAnimations(dt) {
    for (const [h, m] of this.models) { if (!m.mixer) continue; const o = this.objects.get(h); if (o && !o.visible) continue; m.mixer.update(dt); }   // hidden crowd models are not animated
  }

  setTransform(h, { position, rotation, scale, order }) {
    const o = this.objects.get(h);
    if (position) o.position.set(...position);
    if (rotation) { if (order && o.rotation.order !== order) o.rotation.order = order; o.rotation.set(...rotation); }       // order 'YXZ': yaw first, then pitch / roll in the object's own axes
    if (scale) o.scale.set(...scale);
  }

  setVisible(h, v) { const o = this.objects.get(h); if (o) o.visible = v; }

  setCamera({ position, target, fov }) {
    this.camera.position.set(...position);
    this.camera.lookAt(...target);
    if (fov && fov !== this.camera.fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }

  updateLighting(l) {
    if (l.sunDirection) this.sunDir.set(...l.sunDirection).normalize();
    if (l.sunColor !== undefined) this.sun.color.set(l.sunColor);
    if (l.sunIntensity !== undefined) this.sun.intensity = l.sunIntensity;
    if (l.ambientColor !== undefined) this.hemi.color.set(l.ambientColor);
    if (l.ambientIntensity !== undefined) this.hemi.intensity = l.ambientIntensity;
    if (l.skyColor !== undefined) { this.scene.background.set(l.skyColor); this.sky.material.uniforms.horizon.value.set(l.skyColor); }
    if (l.zenithColor !== undefined) this.sky.material.uniforms.zenith.value.set(l.zenithColor);
    if (l.sunColor !== undefined) this.sky.material.uniforms.sunColor.value.set(l.sunColor);
    if (l.fogColor !== undefined) this.scene.fog.color.set(l.fogColor);
    if (l.fogFar !== undefined) this.scene.fog.far = l.fogFar;
  }

  // The shadow box follows the player in whole shadow-map texels, so shadow edges do not crawl while walking.
  followSun(x, z) {
    const texel = (this.shadowSpan * 2) / this.sun.shadow.mapSize.x, d = this.sunDir;
    const f = (this._f ||= new THREE.Vector3()).copy(d).negate();
    const right = (this._r ||= new THREE.Vector3()).set(0, 1, 0).cross(f).normalize();
    const up = (this._u ||= new THREE.Vector3()).copy(f).cross(right);
    const p = (this._p ||= new THREE.Vector3()).set(x, 0, z);
    const a = p.dot(right), b = p.dot(up);
    p.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(up, Math.round(b / texel) * texel - b);
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(d, 150);
  }

  remove(h) {
    const o = this.objects.get(h);
    if (!o) return;
    const mdl = this.models.get(h);
    if (mdl) {                                          // skinned model: stop clips, free its geometry and shared material
      mdl.mixer?.stopAllAction();
      o.traverse((n) => { if (n.geometry && !mdl.cloned) n.geometry.dispose(); if (n.skeleton) n.skeleton.dispose(); });   // crowd copies share their geometry
      mdl.shared?.dispose();
      this.models.delete(h);
    }
    o.parent?.remove(o);
    o.traverse?.((n) => { if (n.geometry && n.geometry.userData.owned) n.geometry.dispose(); });
    if (o.isInstancedMesh) o.dispose();
    if (o.geometry && o.userData.ownGeometry) o.geometry.dispose();
    this.objects.delete(h);
  }

  // Dispose geometry created from a 'buffer' descriptor (not cached).
  removeAndDispose(h) {
    const o = this.objects.get(h);
    if (o?.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    this.remove(h);
  }

  getStats() {
    const i = this.renderer.info;
    return { drawCalls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
  }

  dispose() {
    for (const t of this.templates.values()) { t.gltf.scene.traverse((n) => { if (n.geometry) n.geometry.dispose(); }); t.tints.forEach((m) => m.dispose()); }
    this._geoCache.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.renderer.dispose();
    this.objects.clear();
  }
}

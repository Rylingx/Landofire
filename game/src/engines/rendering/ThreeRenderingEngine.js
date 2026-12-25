import { fightPose } from '../../combat/fightPose.js';
import { createOcean } from './ocean.js';
import { runGait } from '../../animation/runGait.js';
import { BONES } from '../physics/Ragdoll.js';
import { warpFace } from '../../ai/NpcLooks.js';
import * as THREE from 'three';
import { applySurfaceTextures } from './surfaceTextures.js';
import { RenderingEngine } from './RenderingEngine.js';

// Three.js implementation of RenderingEngine. This is the ONLY file (with the loader in
// index.html) that knows about Three.js. Handles returned to gameplay are plain integers.
// cap styles as [turn, tilt, widen]; 'back' is how the model is built
const CAP_TURN = { front: [Math.PI, 0, 1.03], side: [Math.PI * 0.62, 0.11, 1.07] };
// average sRGB luminance of each region in the baked texture: detail = pixel luminance / this
const LOOK_BASE = { body: 0.6, arms: 0.6, sleeve: 0.6, shirt: 0.41, jeans: 0.32, shoes: 0.32, cap: 0.22 };

function lookMaterial(base, role, color, skin, hair, eye) {
  const mat = base.clone(), v = (c) => new THREE.Vector3((c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255);
  const uniforms = { uColor: { value: v(color) }, uSkin: { value: v(skin) }, uHair: { value: v(hair) }, uEye: { value: v(eye) }, uBase: { value: LOOK_BASE[role] } };
  const code = {
    // eyes, lips and teeth keep their own colour; hair and brows are the dark pixels above the eyes or behind the face
    body: `if (vBind.z > 0.05 && l < 0.33 && length(vec2(abs(vBind.x) - 0.03, vBind.y - 1.646)) < 0.0085) c = uEye * (l / 0.2);
           else if (l < 0.27 && (vBind.y > 1.655 || vBind.z < 0.0) && vBind.y > 1.6) c = uHair * (l / 0.15);
           else if (skinLike) c = c * uColor / vec3(0.765, 0.553, 0.416);`,
    arms: `c = c * uColor / vec3(0.765, 0.553, 0.416);`,
    sleeve: `c = uColor * (l / uBase);`,
    shirt: `c = uColor * (l / uBase);`,
    jeans: `c = uColor * (l / uBase);`,
    shoes: `if (l < 0.55) c = uColor * (l / uBase);`,
    cap: `if (skinLike && l > 0.35) c = c * uSkin / vec3(0.765, 0.553, 0.416); else c = uColor * (l / uBase);`
  }[role];
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = 'varying vec3 vBind;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBind = position;');
    s.fragmentShader = 'uniform vec3 uColor, uSkin, uHair, uEye;\nuniform float uBase;\nvarying vec3 vBind;\n' + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec3 c = pow(diffuseColor.rgb, vec3(1.0 / 2.2));
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    bool skinLike = c.r > c.g * 1.15 && c.g > c.b;
    ${code}
    diffuseColor.rgb = pow(clamp(c, 0.0, 1.0), vec3(2.2));
  }`);
  };
  mat.customProgramCacheKey = () => 'npc-' + role;
  return mat;
}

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
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.pixelRatio > 1.5, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(quality.pixelRatio, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = !!quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;   // filmic highlight roll-off
    this.renderer.toneMappingExposure = 1.15;
    this.scene = new THREE.Scene();
    this.scene.matrixAutoUpdate = false;       // otherwise every object's world matrix is forced to recompute each frame
    this.camera = new THREE.PerspectiveCamera(65, 1, 0.3, 900);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sunDir = new THREE.Vector3(0.5, 0.75, 0.38).normalize();
    this.sun.position.copy(this.sunDir).multiplyScalar(150);
    this.sun.castShadow = !!quality.shadows;
    this.sun.shadow.mapSize.setScalar(quality.detail ? 2048 : 1024);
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
    this.ocean = createOcean(THREE, this.scene, this.sky);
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
    this.sun.shadow.mapSize.setScalar(quality.detail ? 2048 : 1024);
    this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    this.scene.traverse((o) => { if (o.isMesh) { o.castShadow = on && !!o.userData.cast; o.receiveShadow = on && !!o.userData.receive; } });
    this.materials.forEach((m) => { m.needsUpdate = true; });
  }

  render() {
    if (this._wind) {
      this._wind.uTime.value = performance.now() / 1000;
      this._wind.uDay.value = Math.max(0, Math.min(1, (this.sun.intensity - 0.65) / 1.55));
    }
    this.sky.position.copy(this.camera.position);
    this.ocean.update(this.camera, this.sunDir);
    this.renderer.render(this.scene, this.camera);
  }

  // Draws everything once, hidden and off-screen objects included, so no shader or buffer is left for later.
  async warmup() {
    const hidden = [], culled = [];
    this.scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    });
    const off = [...this.materials.values()].filter((m) => !m.visible);   // night lights
    off.forEach((m) => { m.visible = true; });
    try {
      await this.renderer.compileAsync?.(this.scene, this.camera);
      this.render();
    } finally {
      hidden.forEach((o) => { o.visible = false; });
      culled.forEach((o) => { o.frustumCulled = true; });
      off.forEach((m) => { m.visible = false; });
    }
  }

  _register(obj) { const id = this._next++; this.objects.set(id, obj); return id; }

  createMaterial({ color = 0xffffff, roughness = 0.9, metalness = 0, emissive = 0x000000, flatShading = false, transparent = false, opacity = 1, surface = false, map = null, foliage = false, sway = false, vertexColors = false } = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, flatShading, transparent, opacity });
    if (surface) applySurfaceTextures(THREE, m, () => !!this.quality.detail);
    m.vertexColors = vertexColors;
    if (map) {
      const t = (this._textures ||= new Map()).get(map) || new THREE.TextureLoader().load(map);
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      if (!foliage) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      this._textures.set(map, t); m.map = t;
    }
    if (foliage) { m.side = THREE.DoubleSide; m.alphaTest = 0.45; }   // cut-out leaves, seen from both sides
    if (sway || foliage) this._treeShader(m, foliage);
    const id = this._next++;
    this.materials.set(id, m);
    return id;
  }

  // Wind for trunks and leaves (one shared formula, so they stay joined); leaves also flutter and let sunlight through.
  _treeShader(m, foliage) {
    this._wind ||= { uTime: { value: 0 }, uDay: { value: 1 } };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this._wind);
      s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
          float bend = smoothstep(1.5, 12.0, position.y);
          transformed.x += (sin(uTime * 1.1 + ph) + 0.4 * sin(uTime * 2.3 + ph * 1.7)) * 0.11 * bend;
          transformed.z += sin(uTime * 0.9 + ph * 1.3) * 0.07 * bend;
          ${foliage ? 'transformed += 0.035 * bend * sin(uTime * 4.0 + ph + position.x * 2.7 + position.y * 3.1 + position.z * 2.3);' : ''}
        #endif`);
      if (!foliage) return;
      s.fragmentShader = 'uniform float uDay;\n' + s.fragmentShader
        .replace('#include <alphatest_fragment>', `
          vec2 tx = vMapUv * vec2(textureSize(map, 0));        // keep distant crowns from thinning out in the mipmaps
          diffuseColor.a *= 1.0 + 0.25 * max(0.0, 0.5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx)))));
          #include <alphatest_fragment>`)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vec3(0.16, 0.18, 0.06) * uDay;');
    };
    m.customProgramCacheKey = () => (foliage ? 'leaf' : 'wood');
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
    const key = g.type === 'buffer' ? g.key : JSON.stringify(g);    // buffers are cached only when named: do not stringify their arrays
    if (key && this._geoCache.has(key)) return this._geoCache.get(key);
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
        if (g.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
        if (g.indices) geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
        if (g.transient) {            // static world geometry: keep only the GPU copy
          geo.computeBoundingSphere();
          for (const a of Object.values(geo.attributes)) a.onUpload(function () { this.array = null; });
        }
        if (g.key) { geo.userData.shared = true; this._geoCache.set(g.key, geo); }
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
    if (vertexColors && !mat.vertexColors) { mat.vertexColors = true; mat.needsUpdate = true; }
    const mesh = new THREE.Mesh(this._geometry(geometry), mat);
    mesh.position.set(...position); mesh.rotation.set(...rotation); mesh.scale.set(...scale);
    mesh.userData.cast = castShadow; mesh.userData.receive = receiveShadow;
    mesh.castShadow = castShadow && !!this.quality.shadows; mesh.receiveShadow = receiveShadow && !!this.quality.shadows;
    if (geometry.transient) { mesh.updateMatrix(); mesh.matrixAutoUpdate = false; }   // static city chunks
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

  // Dresses one copy of the NPC model (assets/characters/npc.glb: body, arms, shirt, jeans, shoes, cap).
  // Colours are swapped in the shader, so folds, seams and face details of the shared texture are kept.
  // Materials and the turned cap shapes are cached and shared between all pedestrians.
  setCharacterLook(h, look) {
    const paint = (name, role, color) => {
      const n = this._node(h, name); if (!n) return;
      n.userData.base ||= n.material;
      const hair = role === 'body' || role === 'cap' ? look.hair : 0, skin = look.skin;
      const eye = role === 'body' ? look.eyeColor : 0;
      const key = [role, color, skin, hair, eye].join(':'), cache = (this.looks ||= new Map());
      let mat = cache.get(key);
      if (!mat) { mat = lookMaterial(n.userData.base, role, color, skin, hair, eye); cache.set(key, mat); }
      n.material = mat;
    };
    paint('body', 'body', look.skin);
    this._shapeFace(h, look.face);
    paint('arms', look.longSleeves ? 'sleeve' : 'arms', look.longSleeves ? look.shirt : look.skin);
    paint('shirt', 'shirt', look.shirt);
    paint('jeans', 'jeans', look.pants);
    paint('shoes', 'shoes', look.shoes);
    paint('cap', 'cap', look.cap);
    const cap = this._node(h, 'cap'); if (!cap) return;
    cap.visible = look.capStyle !== 'none';
    cap.userData.shape ||= cap.geometry;
    const turn = CAP_TURN[look.capStyle];
    if (!turn) { cap.geometry = cap.userData.shape; return; }
    const shapes = (this.capShapes ||= new Map());
    let g = shapes.get(look.capStyle);
    if (!g) {
      const [yaw, roll, grow] = turn;
      g = cap.userData.shape.clone();
      // level the sloped rim, turn, then slope it again so the visor stays above the eyes
      g.translate(0, -1.668, 0.004); g.rotateX(0.23); g.rotateY(yaw); g.scale(grow, 1, grow); g.rotateX(-0.23); g.rotateZ(roll); g.translate(0, 1.674, -0.004);
      shapes.set(look.capStyle, g);
    }
    cap.geometry = g;
  }

  // One reshaped copy of the head geometry per face combination, made when first needed and then shared.
  _shapeFace(h, face) {
    const n = this._node(h, 'body'); if (!n) return;
    n.userData.shape ||= n.geometry;
    const faces = (this.faces ||= new Map()), key = [face.nose, face.eyes, face.mouth, face.jaw].join(':');
    let g = faces.get(key);
    if (!g) {
      g = n.userData.shape.clone();
      warpFace(g.attributes.position.array, face);
      g.computeVertexNormals();
      // vertices that did not move keep the file's smooth normals, so no seam shows on the back of the head or the hands
      const was = n.userData.shape.attributes, now = g.attributes;
      for (let i = 0; i < now.position.count; i++) {
        if (now.position.getX(i) === was.position.getX(i) && now.position.getY(i) === was.position.getY(i) && now.position.getZ(i) === was.position.getZ(i))
          now.normal.setXYZ(i, was.normal.getX(i), was.normal.getY(i), was.normal.getZ(i));
      }
      faces.set(key, g);
    }
    n.geometry = g;
  }

  // Named parts of a loaded model (wheels, lamps).
  setNodeRotation(h, name, x, y) { const n = this._node(h, name); if (n) { n.rotation.order = 'YXZ'; n.rotation.set(x, y, 0); } }
  setNodePose(h, name, position, rotation) {
    const n = this._node(h, name); if (!n) return;
    n.position.set(...position); n.rotation.order = 'YXZ'; n.rotation.set(...rotation);
    if (!n.matrixAutoUpdate) n.updateMatrix();
  }
  // Moves a part up or down from where the model put it (`rest` is used if the file carries no offset).
  setNodeLift(h, name, rest, lift) {
    const n = this._node(h, name); if (!n) return;
    n.userData.restY ??= n.position.y || rest;
    n.position.y = n.userData.restY + lift;
    if (!n.matrixAutoUpdate) n.updateMatrix();
  }
  setNodeVisible(h, name, v) { const n = this._node(h, name); if (n) n.visible = v; }
  // Repaints the red paint of a car body; glass, chrome, rubber, lamps and indicators keep their texture.
  // Recolours every mesh of the node whose material is called "paint"; one material per colour is shared by all cars.
  setNodePaint(h, name, color) {
    const n = this._node(h, name); if (!n) return;
    const cache = (this.paints ||= new Map());
    n.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.base ||= o.material;
      if (o.userData.base.name !== 'paint') return;
      let mat = cache.get(color);
      if (!mat) { mat = o.userData.base.clone(); mat.color.set(color); cache.set(color, mat); }
      o.material = mat;
    });
  }
  // Moves the vertices of a named part by fn(x, y, z, out), given in the model's own space; null restores it.
  // The geometry is shared between copies, so a damaged copy gets a private clone.
  deformNode(h, name, fn) {
    const root = this.objects.get(h), node = this._node(h, name); if (!node) return;
    root.updateWorldMatrix(true, true);
    const toRoot = new THREE.Matrix4(), back = new THREE.Matrix4(), p = new THREE.Vector3(), off = [0, 0, 0];
    node.traverse((o) => {
      if (!o.isMesh) return;
      const base = (o.userData.whole ||= o.geometry);
      if (o.geometry !== base) { o.geometry.dispose(); o.geometry = base; }
      if (!fn) return;
      toRoot.copy(root.matrixWorld).invert().multiply(o.matrixWorld); back.copy(toRoot).invert();
      const from = base.attributes.position, pos = new Float32Array(from.count * 3), moved = new Uint8Array(from.count);
      let any = false;
      for (let i = 0; i < from.count; i++) {
        p.fromBufferAttribute(from, i);
        const x = p.x, y = p.y, z = p.z;
        p.applyMatrix4(toRoot);
        fn(p.x, p.y, p.z, off);
        if (off[0] || off[1] || off[2]) { p.x += off[0]; p.y += off[1]; p.z += off[2]; p.applyMatrix4(back); moved[i] = 1; any = true; }
        else p.set(x, y, z);
        p.toArray(pos, i * 3);
      }
      if (!any) return;
      const geo = base.clone();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.deleteAttribute('normal'); geo.computeVertexNormals();
      const was = base.attributes.normal, now = geo.attributes.normal;     // untouched panels keep their smooth normals
      if (was) for (let i = 0; i < from.count; i++) if (!moved[i]) now.setXYZ(i, was.getX(i), was.getY(i), was.getZ(i));
      geo.computeBoundingSphere(); geo.computeBoundingBox();
      o.geometry = geo;
    });
  }

  enableCulling(h) { this.objects.get(h).traverse((o) => { o.frustumCulled = true; }); }
  _node(h, name) {
    const o = this.objects.get(h), cache = (o.userData.nodes ||= {});
    return (cache[name] ||= o.getObjectByName(name));
  }

  getAnimationNames(h) { return this.models.get(h)?.names ?? []; }

  readSkeleton(h) {
    const o = this.objects.get(h); if (!o) return null; o.updateMatrixWorld(true);
    const out = {};
    for (const n of BONES) { const b = o.getObjectByName(n); if (!b) return null; out[n] = b.getWorldPosition(new THREE.Vector3()).toArray(); }
    return out;
  }

  poseSkeleton(h, p) {
    const o = this.objects.get(h), m = this.models.get(h), hips = o?.getObjectByName('Hips'); if (!m || !hips) return;
    this._unbend(m);
    if (!m.snap) { m.snap = []; o.traverse((b) => { if (b.isBone) m.snap.push([b, b.position.clone(), b.quaternion.clone(), b.scale.clone()]); }); }
    m.ragdoll = true; this._restoreBones(m); o.updateMatrixWorld(true);       // start clean every frame: nothing accumulates
    const B = (n) => o.getObjectByName(n), W = (n) => B(n).getWorldPosition(new THREE.Vector3()), P = (n) => new THREE.Vector3(...p[n]);
    const turn = (bone, q) => { const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()); bone.quaternion.premultiply(pq.clone().invert().multiply(q.normalize()).multiply(pq)).normalize(); bone.updateMatrixWorld(true); };
    const torso = (at) => { const up = at('Chest').sub(at('Hips')).normalize(), side = at('LeftUpperArm').sub(at('RightUpperArm')), f = side.cross(up).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(f), up, f)); };
    hips.position.copy(hips.parent.worldToLocal(P('Hips'))); hips.updateMatrixWorld(true);
    turn(hips, torso(P).multiply(torso(W).invert()));
    const aim = (bone, child, a, b) => turn(B(bone), new THREE.Quaternion().setFromUnitVectors(W(child).sub(W(bone)).normalize(), P(b).sub(P(a)).normalize()));
    aim('Neck', 'Head', 'Chest', 'Head');
    for (const s of ['Left', 'Right']) for (const [a, b, c] of [['UpperArm', 'Forearm', 'Hand'], ['UpperLeg', 'LowerLeg', 'Foot']]) { aim(s + a, s + b, s + a, s + b); aim(s + b, s + c, s + b, s + c); }
  }

  releaseSkeleton(h) {
    const m = this.models.get(h); if (!m?.ragdoll) return;
    m.mixer?.stopAllAction(); this._restoreBones(m); m.ragdoll = false; m.current = null;
  }

  _restoreBones(m) { for (const [b, p, q, s] of m.snap) { b.position.copy(p); b.quaternion.copy(q); b.scale.copy(s); } }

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
    else if (m.current && /walk|run/i.test(name) && /walk|run/i.test(m.current.getClip().name)) next.time = (m.current.time / m.current.getClip().duration) % 1 * next.getClip().duration;
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(paused ? 0 : speed);
    next.paused = paused;
    next.play();
    if (m.current) m.current.crossFadeTo(next, fade, false);
    m.current = next;
  }

  updateAnimations(dt) {
    for (const [h, m] of this.models) { if (!m.mixer || m.ragdoll) continue; const o = this.objects.get(h); if (o && !o.visible) continue; this._unbend(m); m.mixer.update(dt); if (m.bend || m.fight) m.bent = []; if (m.bend) { if (m.bend.run > .01) this._applyRun(o, m); this._applyBend(o, m); } if (m.fight) this._applyFight(o, m); }   // hidden crowd models are not animated
  }

  // procedural knees / arms layered over the clips (the file has no jump or landing clip)
  // fists up, punches, blocks and flinches (src/combat/fightPose.js), laid over whatever clip is playing
  setFight(h, fight) { const m = this.models.get(h); if (m) m.fight = fight; }

  _applyFight(o, m) {
    const { yaw } = m.fight, pose = fightPose(m.fight);
    const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const bone = (n) => { const b = o.getObjectByName(n); if (b) m.bent.push([b, b.quaternion.clone(), b.position.clone()]); return b; };
    o.updateMatrixWorld(true);
    const turn = (b, q) => { const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()); b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq)).normalize(); b.updateMatrixWorld(true); };
    const chest = bone('Chest');
    if (chest) { turn(chest, new THREE.Quaternion().setFromAxisAngle(left, pose.lean)); turn(chest, new THREE.Quaternion().setFromAxisAngle(up, pose.twist)); }
    for (const s of ['Left', 'Right']) {
      const upper = bone(s + 'UpperArm'), fore = bone(s + 'Forearm'), hand = o.getObjectByName(s + 'Hand');
      if (!upper || !fore || !hand) continue;
      const aim = (b, child, [f, u, l]) => {
        const from = child.getWorldPosition(new THREE.Vector3()).sub(b.getWorldPosition(new THREE.Vector3())).normalize();
        const to = fwd.clone().multiplyScalar(f).addScaledVector(up, u).addScaledVector(left, l).normalize();
        turn(b, new THREE.Quaternion().setFromUnitVectors(from, to));
      };
      aim(upper, fore, pose[s].upper); aim(fore, hand, pose[s].fore);
    }
    if (pose.leg) {                                            // a kick: one leg leaves the ground
      const s = pose.leg.side, thigh = bone(s + 'UpperLeg'), shin = bone(s + 'LowerLeg'), foot = o.getObjectByName(s + 'Foot');
      if (thigh && shin && foot) {
        const aim = (b, child, [f, u, l]) => {
          const from = child.getWorldPosition(new THREE.Vector3()).sub(b.getWorldPosition(new THREE.Vector3())).normalize();
          turn(b, new THREE.Quaternion().setFromUnitVectors(from, fwd.clone().multiplyScalar(f).addScaledVector(up, u).addScaledVector(left, l).normalize()));
        };
        aim(thigh, shin, pose.leg.thigh); aim(shin, foot, pose.leg.shin);
      }
    }
  }

  setBend(h, bend) { const m = this.models.get(h); if (m) m.bend = bend; }

  _unbend(m) { if (!m.bent) return; for (const [b, q, p] of [...m.bent].reverse()) { b.quaternion.copy(q); b.position.copy(p); } m.bent = null; }

  // replaces the run clip with the procedural gait, blended in by bend.run
  _applyRun(o, m) {
    const { run, phase, sprint, yaw } = m.bend, g = runGait(phase, sprint);
    const names = ['Hips', 'Chest'];
    for (const s of ['Left', 'Right']) names.push(s + 'UpperLeg', s + 'LowerLeg', s + 'Foot', s + 'UpperArm', s + 'Forearm', s + 'Hand');
    const bones = Object.fromEntries(names.map((n) => [n, o.getObjectByName(n)]));
    if (names.some((n) => !bones[n])) return;
    const saved = names.map((n) => [bones[n], bones[n].quaternion.clone(), bones[n].position.clone()]);
    m.bent.push(...saved.map((x) => [x[0], x[1].clone(), x[2].clone()]));
    o.updateMatrixWorld(true);
    const W = (n) => bones[n].getWorldPosition(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const turn = (n, q) => { const b = bones[n], pq = b.parent.getWorldQuaternion(new THREE.Quaternion()); b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq)).normalize(); b.updateMatrixWorld(true); };
    const aim = (n, child, angle, out = 0) => {
      const to = fwd.clone().multiplyScalar(Math.sin(angle)).addScaledVector(up, -Math.cos(angle)).addScaledVector(left, out).normalize();
      turn(n, new THREE.Quaternion().setFromUnitVectors(W(child).sub(W(n)).normalize(), to));
    };
    // stand the torso up from whatever the clip was doing, then lean and counter-rotate it
    const spine = W('Chest').sub(W('Hips')).normalize(), want = up.clone().multiplyScalar(Math.cos(g.lean)).addScaledVector(fwd, Math.sin(g.lean));
    turn('Chest', new THREE.Quaternion().setFromUnitVectors(spine, want));
    turn('Chest', new THREE.Quaternion().setFromAxisAngle(up, g.twist));
    for (const [s, side] of [['Left', 1], ['Right', -1]]) {
      const l = g[s];
      aim(s + 'UpperLeg', s + 'LowerLeg', l.thigh); aim(s + 'LowerLeg', s + 'Foot', l.shin);
      aim(s + 'UpperArm', s + 'Forearm', l.upperArm, .16 * side); aim(s + 'Forearm', s + 'Hand', l.forearm, .02 * side);
    }
    // plant the lower foot on the ground so the body neither sinks nor floats
    const floor = o.getWorldPosition(new THREE.Vector3()).y, low = Math.min(W('LeftFoot').y, W('RightFoot').y);
    const hips = W('Hips'); hips.y += floor + .09 + g.flight - low;
    bones.Hips.position.copy(bones.Hips.parent.worldToLocal(hips));
    if (run < 1) for (const [b, q, p] of saved) { b.quaternion.slerp(q, 1 - run); b.position.lerp(p, 1 - run); }
    o.updateMatrixWorld(true);
  }

  _applyBend(o, m) {
    const { crouch, air, yaw, lean = 0 } = m.bend; if (crouch < .01 && air < .01 && lean < .01) return;
    const axis = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const get = (n) => { const b = o.getObjectByName(n); if (b) m.bent.push([b, b.quaternion.clone(), b.position.clone()]); return b; };
    o.updateMatrixWorld(true);
    const turn = (n, angle) => {
      const b = get(n); if (!b) return;
      const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()), q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
      b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq)); b.updateMatrixWorld(true);
    };
    const hips = get('Hips');
    if (hips) { const w = hips.getWorldPosition(new THREE.Vector3()); w.y -= .8 * (1 - Math.cos(crouch * .9)); hips.position.copy(hips.parent.worldToLocal(w)); hips.updateMatrixWorld(true); }
    turn('Chest', lean + crouch * .25);
    for (const [s, k] of [['Left', 1], ['Right', .6]]) {           // one leg leads in the air
      const thigh = crouch * .9 + air * .8 * k, knee = crouch * 1.8 + air * 1.3 * (1.6 - k);
      turn(s + 'UpperLeg', -thigh); turn(s + 'LowerLeg', knee); turn(s + 'Foot', -crouch * .9);
      turn(s + 'UpperArm', -(crouch * .35 + air * .6 * (1.6 - k)));
    }
  }

  setTransform(h, { position, rotation, scale, order }) {
    const o = this.objects.get(h);
    if (position) o.position.set(...position);
    const frozen = !o.matrixAutoUpdate;
    if (rotation) { if (order && o.rotation.order !== order) o.rotation.order = order; o.rotation.set(...rotation); }       // order 'YXZ': yaw first, then pitch / roll in the object's own axes
    if (scale) o.scale.set(...scale);
    if (frozen) o.updateMatrix();
  }

  setVisible(h, v) { const o = this.objects.get(h); if (o) o.visible = o.matrixWorldAutoUpdate = !!v; }   // hidden pooled models cost no matrix work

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
    this._textures?.forEach((t) => t.dispose());
    this.materials.forEach((m) => m.dispose());
    this.renderer.dispose();
    this.objects.clear();
  }
}

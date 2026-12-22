import { surfaceOffset } from '../world/City.js';
import { CONFIG } from '../../config/game.config.js';
import { GeometryBuilder, hex, shade } from '../utils/GeometryBuilder.js';
import { lerp, lerpAngle, clamp } from '../utils/math.js';
import { CURB_HEIGHT } from '../world/WorldData.js';
import { I_MIN, I_MAX, DIRS, rightOf, halfAlong, nodeX, nodeZ, signalAt } from './RoadNetwork.js';
import { VEHICLE_KINDS } from './VehicleAI.js';
import { PedState } from './PedestrianAI.js';

// Draws the NPC world through the RenderingEngine interface only (no Three.js here):
//   * cars         one vertex-coloured mesh each (+ a small emissive brake-light mesh that is shown while braking)
//   * pedestrians  the animated glTF model for the nearest few (a pool of reusable copies), cheap instanced capsules for the rest
//   * signals      three instanced lamp meshes (red / yellow / green) that are rebuilt whenever a light changes
const SHIRTS = [0xc0392b, 0x2980b9, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xecf0f1, 0x34495e, 0xe67e22];
const BODY = {
  sedan: { low: 0.92, top: 1.45, c0: -0.3, c1: 0.14 }, taxi: { low: 0.92, top: 1.45, c0: -0.3, c1: 0.14 },
  hatch: { low: 0.9, top: 1.5, c0: -0.34, c1: 0.26 }, suv: { low: 1.0, top: 1.75, c0: -0.38, c1: 0.26 }, van: { low: 1.0, top: 2.25, c0: -0.5, c1: 0.28 }
};

function carBuffers(kind, color) {
  const { L, W } = VEHICLE_KINDS[kind], B = BODY[kind], hw = W / 2, hl = L / 2;
  const body = hex(color), glass = [0.14, 0.17, 0.2], tyre = [0.07, 0.07, 0.08], g = new GeometryBuilder();
  g.box(-hw, 0.28, -hl, hw, B.low, hl, body);
  g.box(-hw + 0.12, B.low, L * B.c0, hw - 0.12, B.top, L * B.c1, glass, shade(body, 0.92));
  for (const a of [-1, 1]) for (const b of [-1, 1]) g.box(b * (hw - 0.1) - 0.12, 0, a * L * 0.3 - 0.34, b * (hw - 0.1) + 0.12, 0.62, a * L * 0.3 + 0.34, tyre);
  for (const s of [-1, 1]) {
    g.box(s * 0.62 - 0.18, 0.55, hl - 0.02, s * 0.62 + 0.18, 0.75, hl + 0.03, [1, 0.95, 0.75]);               // headlights
    g.box(s * 0.62 - 0.2, 0.55, -hl - 0.03, s * 0.62 + 0.2, 0.72, -hl + 0.02, [0.35, 0.04, 0.04]);            // tail lights (unlit)
  }
  if (kind === 'taxi') g.box(-0.3, B.top, -0.15, 0.3, B.top + 0.16, 0.15, [1, 0.95, 0.6]);
  return g.toBuffers();
}
function brakeBuffers(kind) {
  const { L } = VEHICLE_KINDS[kind], g = new GeometryBuilder(), c = [1, 1, 1];
  for (const s of [-1, 1]) g.box(s * 0.62 - 0.2, 0.55, -L / 2 - 0.06, s * 0.62 + 0.2, 0.72, -L / 2 - 0.02, c);
  const b = g.toBuffers(); return { positions: b.positions, normals: b.normals };
}

function headBuffers(kind) {
  const { L } = VEHICLE_KINDS[kind], g = new GeometryBuilder(), c = [1, 1, 1];
  for (const s of [-1, 1]) g.box(s * 0.6 - 0.18, 0.55, L / 2 + 0.02, s * 0.6 + 0.18, 0.74, L / 2 + 0.07, c);
  const b = g.toBuffers(); return { positions: b.positions, normals: b.normals };
}

// headlight patches on the road ahead: bright at the bumper, fading to black
function beamBuffers(kind) {
  const { L } = VEHICLE_KINDS[kind], p = [], n = [], c = [], a = [0.5, 0.45, 0.3], z0 = L / 2 + 0.3, z1 = z0 + 8;
  for (const s of [-1, 1]) {
    p.push(s * 0.6, 0.07, z0, s * 0.6 + 1.3, 0.07, z1, s * 0.6 - 1.3, 0.07, z1);
    n.push(0, 1, 0, 0, 1, 0, 0, 1, 0); c.push(...a, 0, 0, 0, 0, 0, 0);
  }
  return { positions: new Float32Array(p), normals: new Float32Array(n), colors: new Float32Array(c) };
}

export class NpcRenderer {
  constructor(renderer, system) {
    this.r = renderer; this.sys = system;
    this.matCar = renderer.createMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.2, flatShading: true });
    this.matBrake = renderer.createMaterial({ color: 0xff2a1a, emissive: 0xff2a1a, roughness: 0.6 });
    this.matBeam = renderer.createMaterial({ color: 0xfff6d8, emissive: 0xfff0c0 });
    this.carBuf = new Map(); this.night = 0;
    this.matRoadBeam = renderer.createGlowMaterial({ additive: true }); this.brakeBuf = new Map();

    // pedestrians
    this.template = null; this.pool = []; this.cfgModel = null;
    this.matBody = renderer.createMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    this.matHead = renderer.createMaterial({ color: 0xd9a981, roughness: 0.9, flatShading: true });
    this.capacity = Math.max(...Object.values(CONFIG.npc.quality).map((q) => q.peds)) + 8;
    this.imBody = renderer.createInstancedMesh({ geometry: { type: 'capsule', r: 0.26, h: 0.95, segments: 6 }, material: this.matBody, count: this.capacity });
    this.imHead = renderer.createInstancedMesh({ geometry: { type: 'sphere', r: 0.12, segments: 6 }, material: this.matHead, count: this.capacity });
    this.slotOwner = new Array(this.capacity).fill(-1);
    system.hooks.removeVehicle = (v) => this.releaseCar(v);
    system.hooks.removePed = (p) => this.releasePed(p);

    this.buildSignals();
  }

  // ---- model --------------------------------------------------------------------------------------------------------
  async loadModels(cfg = CONFIG.player.model) {
    this.template = await this.r.loadModelTemplate(cfg.url, { scale: cfg.height / cfg.nativeHeight, rotation: cfg.rotation, castShadow: false, vertexColorMaterial: true });
    this.cfgModel = cfg;
  }

  // ---- cars ---------------------------------------------------------------------------------------------------------
  makeCar(v) {
    const key = v.kind + ':' + v.color;
    let buf = this.carBuf.get(key); if (!buf) { buf = carBuffers(v.kind, v.color); this.carBuf.set(key, buf); }
    let bb = this.brakeBuf.get(v.kind); if (!bb) { bb = brakeBuffers(v.kind); this.brakeBuf.set(v.kind, bb); }
    const body = this.r.createMesh({ geometry: { type: 'buffer', ...buf }, material: this.matCar, vertexColors: true, castShadow: false, position: [v.x, 0, v.z] });
    const brake = this.r.createMesh({ geometry: { type: 'buffer', ...bb }, material: this.matBrake, position: [v.x, 0, v.z] });
    this.r.setVisible(brake, false);
    const head = this.r.createMesh({ geometry: { type: 'buffer', ...headBuffers(v.kind) }, material: this.matBeam, position: [v.x, 0, v.z] });
    const beam = this.r.createMesh({ geometry: { type: 'buffer', ...beamBuffers(v.kind) }, material: this.matRoadBeam, vertexColors: true, position: [v.x, 0, v.z] });
    return (v.mesh = { body, brake, head, beam, on: false });
  }
  releaseCar(v) { if (!v.mesh) return; this.r.removeAndDispose(v.mesh.body); this.r.removeAndDispose(v.mesh.brake); this.r.removeAndDispose(v.mesh.head); this.r.removeAndDispose(v.mesh.beam); v.mesh = null; }

  syncCars(alpha) {
    const r = this.r;
    r.setGlow(this.matRoadBeam, this.night);
    for (const v of this.sys.vehicles) {
      const m = v.mesh || this.makeCar(v);
      const x = lerp(v.px, v.x, alpha), z = lerp(v.pz, v.z, alpha), yaw = lerpAngle(v.pyaw, v.yaw, alpha);
      const fx = Math.sin(yaw) * 1.4, fz = Math.cos(yaw) * 1.4;   // tilt the body with the road
      const up = Math.atan((surfaceOffset(x + fx, z + fz) - surfaceOffset(x - fx, z - fz)) / 2.8);
      const side = Math.atan((surfaceOffset(x + fz * 0.6, z - fx * 0.6) - surfaceOffset(x - fz * 0.6, z + fx * 0.6)) / 1.68);
      const pose = { position: [x, surfaceOffset(x, z), z], rotation: [v.pitch - up, yaw, v.roll + side], order: 'YXZ' };
      r.setTransform(m.body, pose);
      r.setTransform(m.beam, pose); r.setTransform(m.head, pose); r.setVisible(m.head, this.night > 0.3);
      if (v.braking !== m.on) { m.on = v.braking; r.setVisible(m.brake, m.on); }
      if (m.on) r.setTransform(m.brake, pose);
    }
  }

  // ---- pedestrians --------------------------------------------------------------------------------------------------
  releasePed(p) {
    if (p.skinned) { p.skinned.ped = null; this.r.setVisible(p.skinned.handle, false); p.skinned = null; }
    if (p.slot >= 0) { this.slotOwner[p.slot] = -1; p.slot = -1; }
  }

  _acquire(p, free) {
    let h = free.pop();
    if (!h && this.template && this.pool.length < this.sys.budget.skinned) {
      const tints = CONFIG.npc.tints;
      h = { handle: this.r.instantiateModel(this.template, { tint: tints[p.look.tint % tints.length] }), ped: null, tint: p.look.tint, clip: '' };
      this.pool.push(h);
    }
    return h;
  }

  syncPeds(alpha, player) {
    const r = this.r, peds = this.sys.peds, range = CONFIG.npc.skinnedRange, cfg = this.cfgModel;
    const px = player.x, pz = player.z;
    // 1. skinned copies leave pedestrians that went far away
    const free = this.pool.filter((h) => !h.ped);
    const want = [];
    for (const p of peds) {
      const dx = p.x - px, dz = p.z - pz, d2 = dx * dx + dz * dz;
      p._d2 = d2;
      if (p.skinned && d2 > (range + 6) * (range + 6)) { const h = p.skinned; p.skinned = null; h.ped = null; r.setVisible(h.handle, false); free.push(h); }
      else if (!p.skinned && this.template && d2 < range * range) want.push(p);
    }
    // 2. nearest pedestrians without one get a free copy (or steal from the farthest if it is outside the range)
    want.sort((a, b) => a._d2 - b._d2);
    for (const p of want) {
      let h = this._acquire(p, free);
      if (!h) {
        let far = null;
        for (const q of peds) if (q.skinned && q._d2 > range * range && (!far || q._d2 > far._d2)) far = q;
        if (!far) break;
        h = far.skinned; far.skinned = null; h.ped = null; r.setVisible(h.handle, false);
      }
      h.ped = p; p.skinned = h; h.clip = '';
      r.setVisible(h.handle, true);
    }

    // 3. draw
    let n = 0;
    const clips = cfg ? cfg.clips : null;
    for (const p of peds) {
      const x = lerp(p.px, p.x, alpha), y = lerp(p.py, p.y, alpha), z = lerp(p.pz, p.z, alpha), yaw = lerpAngle(p.pyaw, p.yaw, alpha);
      const down = p.state === PedState.DOWN;
      if (p.skinned) {
        if (p.slot >= 0) { this.slotOwner[p.slot] = -1; p.slot = -1; }
        const h = p.skinned, spd = p.speed;
        let clip, opts;
        if (down || spd < 0.3) { clip = clips.idle; opts = { fade: 0.2, speed: 1 }; }
        else if (spd < 2.1) { clip = clips.walk; opts = { fade: 0.2, speed: clamp(spd / cfg.clipSpeed.walk, 0.6, 2) }; }
        else { clip = clips.run; opts = { fade: 0.2, speed: clamp(spd / cfg.clipSpeed.run, 0.7, 2.4) }; }
        if (h.clip !== clip) { h.clip = clip; opts.time = p.look.anim * 0.8; }
        r.playAnimation(h.handle, clip, opts);
        r.setTransform(h.handle, down ? { position: [x, y + 0.2, z], rotation: [-Math.PI / 2, 0, yaw] } : { position: [x, y, z], rotation: [0, yaw, 0] });
      } else if (n < this.capacity) {
        const i = n++, shirt = SHIRTS[p.look.shirt % SHIRTS.length], first = this.slotOwner[i] !== p.id;
        this.slotOwner[i] = p.id; p.slot = i;
        const bob = down ? 0 : Math.abs(Math.sin((this.sys.time + p.look.anim * 6) * 6)) * 0.03 * Math.min(1, p.speed);
        r.setInstanceTransform(this.imBody, i, { position: [x, y + (down ? 0.15 : 0.74 + bob), z], rotationY: yaw, scale: down ? [1.3, 0.3, 1.3] : [1, 1, 1], ...(first ? { color: shirt } : {}) });
        r.setInstanceTransform(this.imHead, i, { position: [x, y + 1.58 + bob, z], rotationY: yaw, scale: down ? [0.001, 0.001, 0.001] : [1, 1, 1] });
      }
    }
    for (let i = n; i < this.capacity; i++) this.slotOwner[i] = -1;
    r.finalizeInstances(this.imBody, n); r.finalizeInstances(this.imHead, n);
  }

  // ---- traffic lights -----------------------------------------------------------------------------------------------
  buildSignals() {
    const r = this.r, lamps = [];
    for (let i = I_MIN; i <= I_MAX; i++) for (let j = I_MIN; j <= I_MAX; j++) for (let d = 0; d < 4; d++) {
      // pole on the driver's near right-hand kerb corner, lamp faces the approaching traffic
      const f = DIRS[d], rt = DIRS[rightOf(d)], inFront = halfAlong(i, j, d) + 0.9, side = halfAlong(i, j, rightOf(d)) + 0.9;
      const px = nodeX(i) - f[0] * inFront + rt[0] * side, pz = nodeZ(j) - f[1] * inFront + rt[1] * side;
      lamps.push({ i, j, axis: d & 1, x: px - f[0] * 0.25, z: pz - f[1] * 0.25, rot: Math.atan2(-f[0], -f[1]) });
    }
    this.lamps = lamps; this.lampState = new Array(lamps.length).fill('');
    const mk = (c, e) => r.createMaterial({ color: c, emissive: e, roughness: 0.4 });
    this.lampMeshes = {
      red: r.createInstancedMesh({ geometry: { type: 'box', w: 0.2, h: 0.2, d: 0.07 }, material: mk(0x551111, 0xff2a1a), count: lamps.length }),
      yellow: r.createInstancedMesh({ geometry: { type: 'box', w: 0.2, h: 0.2, d: 0.07 }, material: mk(0x554411, 0xffc21a), count: lamps.length }),
      green: r.createInstancedMesh({ geometry: { type: 'box', w: 0.2, h: 0.2, d: 0.07 }, material: mk(0x114422, 0x2aff6a), count: lamps.length })
    };
    this.lampY = { red: CURB_HEIGHT + 4.26, yellow: CURB_HEIGHT + 3.86, green: CURB_HEIGHT + 3.46 };
    this.syncSignals(0, true);
  }

  syncSignals(time, force = false) {
    let changed = force;
    const o = this._o || (this._o = {}), states = this.lamps.map((l) => signalAt(l.i, l.j, l.axis, time, o).state);
    for (let k = 0; k < states.length && !changed; k++) if (states[k] !== this.lampState[k]) changed = true;
    if (!changed) return;
    this.lampState = states;
    for (const color of ['red', 'yellow', 'green']) {
      let n = 0;
      for (let k = 0; k < states.length; k++) {
        if (states[k] !== color) continue;
        const l = this.lamps[k];
        this.r.setInstanceTransform(this.lampMeshes[color], n++, { position: [l.x, this.lampY[color] + surfaceOffset(l.x, l.z), l.z], rotationY: l.rot });
      }
      this.r.finalizeInstances(this.lampMeshes[color], n);
    }
  }

  // ---- per frame ----------------------------------------------------------------------------------------------------
  sync(alpha) {
    const p = this.sys.ctx.player;
    if (!p) return;
    this.syncCars(alpha);
    this.syncPeds(alpha, p);
    this.syncSignals(this.sys.time);
  }

  dispose() {
    for (const v of this.sys.vehicles) this.releaseCar(v);
    for (const p of this.sys.peds) this.releasePed(p);
    for (const h of this.pool) this.r.remove(h.handle);
    this.pool.length = 0;
    for (const h of [this.imBody, this.imHead, ...Object.values(this.lampMeshes)]) this.r.remove(h);
  }
}

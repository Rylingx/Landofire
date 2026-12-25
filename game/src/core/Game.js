import { Ragdoll, standing, carImpulse } from '../engines/physics/Ragdoll.js';
import { CONFIG } from '../../config/game.config.js';
import { EventBus } from './EventBus.js';
import { GameLoop } from './GameLoop.js';
import { InputSystem } from '../systems/InputSystem.js';
import { PerformanceMonitor } from '../utils/PerformanceMonitor.js';
import { ChunkManager } from '../world/ChunkManager.js';
import { skyDome, lightPool } from '../world/NightLights.js';
import { hourAt, skyAt } from '../world/DayNight.js';
import { rideHeight } from '../world/Highway.js';
import { groundHeight } from '../world/WorldData.js';
import { PlayerController } from '../player/PlayerController.js';
import { ThirdPersonCamera } from '../player/ThirdPersonCamera.js';
import { CharacterRig } from '../animation/CharacterRig.js';
import { ModelRig } from '../animation/ModelRig.js';
import { NpcSystem } from '../ai/NpcSystem.js';
import { NpcRenderer } from '../ai/NpcRenderer.js';
import { PropSystem } from '../systems/PropSystem.js';
import { CombatSystem } from '../combat/CombatSystem.js';
import { DrivingSystem } from '../vehicles/DrivingSystem.js';
import { DynamicResolution } from '../utils/DynamicResolution.js';
import { PlayerStats } from '../systems/PlayerStats.js';

// Composition root. Receives engine implementations by injection (no Three.js import here),
// wires systems together and owns the fixed-step update / interpolated render pass.
export class Game {
  constructor({ renderer, physics, canvas = null, qualityName = CONFIG.defaultQuality, loopOptions = {}, createRig = true, createNpc = true, createProps = true, chunkBuilder = null }) {
    this.bus = new EventBus();
    this.stats = new PlayerStats({ bus: this.bus });
    this.wasted = 0;              // seconds left on the "wasted" screen
    this.renderer = renderer; this.physics = physics;
    this.qualityName = qualityName; this.quality = CONFIG.quality[qualityName];
    this.input = new InputSystem();
    this.perf = new PerformanceMonitor();
    this.resolution = new DynamicResolution({ min: this.quality.minScale ?? 0.6 });
    this.time = 0;

    renderer.initialize({ canvas, quality: this.quality });
    physics.initialize({ gravity: CONFIG.physics.gravity });
    physics.setHeightFunction(rideHeight);

    this.world = new ChunkManager({ renderer, physics, quality: this.quality, bus: this.bus, builder: chunkBuilder });
    this.player = new PlayerController({ physics, input: this.input, spawn: [0, groundHeight(0, 0) + 0.02, 0] });   // Times Square plaza, centre of the city
    this.camera = new ThirdPersonCamera({ physics });
    this.camera.yaw = Math.PI;      // camera starts on the -Z side of the player, looking toward +Z
    this.rig = createRig ? new CharacterRig(renderer) : null;
    this.world.preload(this.player.body.x, this.player.body.z);
    // NPC traffic and crowds: brains in src/ai, drawn through the same renderer interface
    this.npc = createNpc ? new NpcSystem({ physics, bus: this.bus, quality: qualityName }) : null;
    this.npcView = this.npc ? new NpcRenderer(renderer, this.npc) : null;

    this.props = createProps ? new PropSystem({ physics, renderer, bus: this.bus, quality: qualityName }) : null;
    // camera reacts to landings and being hit by a car
    this.bus.on('player:hit', ({ speed }) => this.camera.hit(speed));
    this.bus.on('player:hit', ({ speed, id }) => { const v = this.npc?.vehicles.find((c) => c.id === id); const s = carImpulse(speed); if (v && speed > 3.2) this._ragdoll(v._hx * s, v._hz * s); });
    renderer.onContextRestored = () => this.world.reload(this.player.body.x, this.player.body.z);

    this.driving = this.npc ? new DrivingSystem({ physics, npc: this.npc, input: this.input, player: this.player, bus: this.bus }) : null;
    this.driving?.spawnParked(this.player.body.x, this.player.body.z);
    this.combat = this.npc ? new CombatSystem({ npc: this.npc, input: this.input, player: this.player, stats: this.stats, bus: this.bus }) : null;
    this.bus.on('combat:hit', ({ by, kind, blocked }) => this.camera.hit(blocked ? 1.5 : by === 'npc' ? 5 : kind === 'heavy' ? 6 : 2.5));
    this.bus.on('car:bump', ({ strength }) => this.camera.hit(strength * 4));      // a small jolt of the view
    this.bus.on('car:crash', ({ speed }) => this.camera.hit(speed * 1.5));
    const hurt = CONFIG.damage;
    this.bus.on('player:hit', ({ speed }) => this.stats.damage((speed - hurt.carHitFrom) * hurt.carHit));
    this.bus.on('car:crash', ({ speed }) => this.stats.damage((speed - hurt.crashFrom) * hurt.crash));

    this.starMat = renderer.createGlowMaterial({ additive: true });
    this.stars = renderer.createMesh({ geometry: { type: 'buffer', ...skyDome() }, material: this.starMat, vertexColors: true });

    this.auraMat = renderer.createGlowMaterial({ additive: true });
    const aura = { p: [], n: [], c: [] };
    lightPool(aura, 0, 0, 3.5, () => 0.06);
    this.aura = renderer.createMesh({ geometry: { type: 'buffer', positions: new Float32Array(aura.p), normals: new Float32Array(aura.n), colors: new Float32Array(aura.c) }, material: this.auraMat, vertexColors: true });

    this.loop = new GameLoop({
      fixedStep: CONFIG.physics.fixedStep, maxSubSteps: CONFIG.physics.maxSubSteps,
      update: (dt) => this.update(dt), render: (alpha, dt) => this.render(alpha, dt), ...loopOptions
    });
  }

  update(dt) {
    if (this.combat?.slow) { [this.slowLeft, this.slowRate] = this.combat.slow; this.combat.slow = null; }
    if (this.slowLeft > 0) { this.slowLeft -= dt; dt *= this.slowRate; }           // hit-stop and knock-out slow motion
    this.time += dt;
    const look = this.input.consumeLook();
    this.camera.applyLook(look.dx, look.dy);
    this.player.cameraYaw = this.camera.yaw;     // camera orbits at (sin yaw, cos yaw) from the player; forward = away from camera
    const fall = this.player.body.grounded ? 0 : -this.player.body.vy;
    if (this.wasted > 0) this.input.reset();       // no control while down
    if (this.driving && (this.parkT = (this.parkT ?? 0) - dt) <= 0) { this.parkT = 0.5; this.driving.streamParked(); }
    this.driving?.update(dt);
    this.player.driving = !!this.driving?.driving;
    if (this.wasted > 0 && this.driving) this.driving.near = null;
    this.player.down = !!this.doll || this.wasted > 0;
    this.combat?.update(dt, !this.player.driving && !this.player.down);
    if (this.doll) {
      const d = this.doll, b = this.player.body; d.step(dt, this.npc?.vehicles); this.input.reset();
      if (d.impact) { this.camera.hit(d.impact * 2); this.camera.land(d.impact * 2); d.impact = 0; }   // you feel the body hit the ground
      b.x = d.hips.x; b.z = d.hips.z; b.y = groundHeight(b.x, b.z) + 0.02; b.vy = 0; this.player.vx = this.player.vz = 0;
      Object.assign(this.player.prev, { x: b.x, y: b.y, z: b.z });
      if (d.done) { if (!d.light) this.player.hurt = 4; this.doll = null; this.renderer.releaseSkeleton?.(this.rig.root); }
    } else if (!this.player.driving) {
      this.player.update(dt);
      const y = this.player.yaw;
      const c = this.player.crash, pl = this.player;
      if (c) { this.camera.hit(Math.hypot(c.vx, c.vz)); this._ragdoll(-c.vx * .35, -c.vz * .35); }                       // bounce off the wall and stagger
      else if (fall > 9.5 && fall <= 13 && pl.body.grounded && pl.speed > 3.5) this._ragdoll(pl.vx * .85, pl.vz * .85);   // trip on a running landing
      // hard landing
      if (fall > Math.max(13, CONFIG.damage.fallFrom) && this.player.body.grounded) this._ragdoll(Math.sin(y) * 6, Math.cos(y) * 6);
    }
    if (fall > 3 && this.player.body.grounded) {
      this.camera.land(fall);
      if (!this.player.driving) this.stats.damage((fall - CONFIG.damage.fallFrom) * CONFIG.damage.fall);
    }
    this.physics.update(dt);
    if (this.npc) { this.npc.setViewDirection(-Math.sin(this.camera.yaw), -Math.cos(this.camera.yaw)); this.npc.update(dt, this.time, this.player); }
    this.props?.update(dt, this.player, this.input, this.npc?.vehicles);
    this.world.update(this.player.body.x, this.player.body.z);
    this._updateWasted(dt);
    this.input.endFrame();
  }

  // Out of health: a short pause, then back on the spawn plaza with full health.
  _updateWasted(dt) {
    if (this.wasted > 0) {
      this.wasted -= dt;
      if (this.wasted <= 0) this._revive();
    } else if (this.stats.dead) {
      this.wasted = CONFIG.damage.wastedSec;
      this.driving?.abandon();
      this.player.vx = this.player.vz = 0;
      this.bus.emit('player:wasted', {});
    }
  }

  _revive() {
    this.wasted = 0;
    this.stats.revive();
    this.stats.spend(Math.min(this.stats.money, CONFIG.damage.hospitalFee));
    const y = groundHeight(0, 0) + 0.02;
    this.player.respawn([0, y, 0]);
    Object.assign(this.player.prev, { x: 0, y, z: 0 });
    this.world.preload(0, 0);
    this.bus.emit('player:revived', {});
  }

  _ragdoll(vx, vz) {
    if (this.doll) return this.doll.hit(vx, vz);
    const b = this.player.body;
    this.doll = new Ragdoll(this.physics, this.renderer.readSkeleton?.(this.rig?.root) ?? standing(b.x, b.y, b.z, this.player.yaw), vx, vz);
  }

  // running and jumping: spring-driven lean, banking in turns, landing squash
  _bodySprings(pose, dt) {
    const s = (this.sp ??= { p: 0, vp: 0, r: 0, vr: 0, c: 0, vc: 0, v: 0, yaw: pose.yaw, air: 0 });
    dt = Math.min(dt, 1 / 30); if (dt <= 0) return;
    const speed = this.player.speed, turn = Math.atan2(Math.sin(pose.yaw - s.yaw), Math.cos(pose.yaw - s.yaw)) / dt, acc = (speed - s.v) / dt;
    s.v = speed; s.yaw = pose.yaw;
    s.a = (s.a || 0) + ((this.player.body.grounded ? 0 : 1) - (s.a || 0)) * (1 - Math.exp(-10 * dt));
    const grounded = this.player.body.grounded, sprint = Math.max(0, Math.min(1, (speed - 5) / 3));
    s.run = (s.run || 0) + ((speed > 3.2 ? 1 : 0) - (s.run || 0)) * (1 - Math.exp(-9 * dt));
    if (grounded) s.ph = ((s.ph || 0) + dt * (1.05 + speed * .075)) % 1;            // strides per second
    s.duck = (s.duck || 0) + ((this.player.crouching ? 0.85 : 0) - (s.duck || 0)) * (1 - Math.exp(-10 * dt));
    this.renderer.setBend?.(this.rig.root, { crouch: Math.max(0, Math.min(1, Math.max(s.c * 10, s.duck))), air: s.a, yaw: pose.yaw, run: s.run, phase: s.ph || 0, sprint });
    if (!this.player.body.grounded) s.air = -this.player.body.vy; else { if (s.air > 2) s.vc += s.air * .12; s.air = 0; }
    for (const [k, target] of [['p', Math.max(-.2, Math.min(.25, acc * .012 + speed * .012))], ['r', Math.max(-.25, Math.min(.25, -turn * speed * .012))], ['c', 0]]) {
      s['v' + k] += ((target - s[k]) * 120 - s['v' + k] * 14) * dt; s[k] += s['v' + k] * dt;
    }
    this.renderer.setTransform(this.rig.root, { position: [pose.x, pose.y, pose.z], rotation: [s.p, pose.yaw, s.r], order: 'YXZ', scale: [1, 1, 1] });
  }

  render(alpha, frameDt) {
    // look input is applied per frame, not per physics tick, so the camera stays smooth on 90/120 Hz screens
    const look = this.input.consumeLook();
    this.camera.applyLook(look.dx, look.dy);
    this.props?.sync(alpha, frameDt);
    const pose = this.player.getPose(alpha);
    const driving = !!this.driving?.driving;
    if (this.rig) {
      this.renderer.setVisible(this.rig.root, !driving);
      const fists = !driving && !this.doll ? this.combat?.playerAnim : null;
      this.renderer.setFight?.(this.rig.root, fists ? { ...fists, yaw: pose.yaw } : null);
      if (!driving && this.doll && this.renderer.poseSkeleton) this.renderer.poseSkeleton(this.rig.root, this.doll.pose());
      else if (!driving) { this.rig.update(pose, this.player.state, this.player.speed, frameDt, CONFIG.player.walkSpeed); this._bodySprings(pose, frameDt); }
    }
    this.npcView?.sync(alpha);
    this.renderer.updateAnimations?.(Math.min(frameDt, 0.1));
    const cam = this.camera.update(pose, frameDt, { speed: this.player.speed, heading: this.player.yaw, override: driving ? CONFIG.driving.camera : null });
    this.renderer.setCamera({ position: cam.position, target: cam.target, fov: cam.fov });
    this.renderer.followSun?.(pose.x, pose.z);
    const sky = skyAt(hourAt(this.time, this.hourShift || 0));
    this.renderer.updateLighting(sky.light);
    this.world.setNight(sky.night, this.time);
    this.renderer.setGlow(this.starMat, sky.night);
    this.renderer.setGlow(this.auraMat, sky.night * 0.45);
    this.renderer.setTransform(this.aura, { position: [pose.x, pose.y, pose.z] });
    this.renderer.setTransform(this.stars, { position: [pose.x, pose.y, pose.z] });
    if (this.npcView) this.npcView.night = sky.night;
    this.renderer.render(alpha);
    this.perf.push(frameDt);
    const cap = this.quality.fps;
    this.loop.cap = cap;
    // resolution aims at the cap, but never above what the screen can show
    const goal = cap ? Math.min(cap, this.loop.refresh) : 0;
    Object.assign(this.resolution, goal
      ? { min: 0.7, slowMs: 1000 / (goal * 0.85), fastMs: 1000 / (goal * 0.96) }
      : { min: 0.6, slowMs: 1000 / 40, fastMs: 1000 / 56 });
    if (this.resolution.push(frameDt)) this._applyResolution();
    // only after the resolution has nothing left to give is the quality level lowered
    if (this.resolution.atMin && this.perf.shouldDowngrade()) this.cycleQuality(-1);
  }

  // Replaces the primitive character with the skinned glTF model. If the file cannot be loaded the
  // primitive character simply stays, so the game never ends up without a player.
  async useCharacterModel(cfg = CONFIG.player.model) {
    try {
      const rig = await ModelRig.load(this.renderer, cfg);
      if (this.disposed) { rig.dispose(); return false; }
      this.rig?.dispose();
      this.rig = rig;
      this.bus.emit('character', { model: true });
      return true;
    } catch (e) {
      console.warn('Character model not used:', e && e.message ? e.message : e);
      this.bus.emit('character', { model: false, error: String(e && e.message ? e.message : e) });
      return false;
    }
  }

  // Loads the animated pedestrian model (the same glTF as the player, tinted per person). Without it, or if loading fails,
  // pedestrians are drawn as simple capsules, so the crowd never disappears.
  async useNpcModels() {
    if (!this.npcView) return false;
    try { await this.npcView.loadModels(); return !this.disposed; } catch (e) { console.warn('NPC model not used:', e && e.message ? e.message : e); return false; }
  }

  // Detailed sedan model; if it cannot be loaded the simple cars stay.
  async useCarModel() {
    if (!this.npcView) return false;
    try { await this.npcView.loadCarModel(); return !this.disposed; } catch (e) { console.warn('Car model not used:', e && e.message ? e.message : e); return false; }
  }

  cycleQuality(dir = 1) {
    const names = Object.keys(CONFIG.quality);
    const i = Math.max(0, Math.min(names.length - 1, names.indexOf(this.qualityName) + dir));
    if (dir > 0 && i === names.indexOf(this.qualityName)) { this.setQuality(names[0]); return; }
    this.setQuality(names[i]);
  }

  setQuality(name) {
    if (name === this.qualityName) return;
    this.qualityName = name; this.quality = CONFIG.quality[name];
    this.world.setQuality(this.quality);
    this.npc?.setQuality(name);
    this.props?.setQuality(name);
    this.renderer.setQuality?.(this.quality);
    this.resolution.min = this.quality.minScale ?? 0.6;
    this.resolution.reset();
    this.renderer.updateLighting({ fogFar: this.quality.fog });
    this._applyResolution();
    this.bus.emit('quality', name);
  }

  resize(w, h) { this._w = w; this._h = h; this._applyResolution(); }
  _applyResolution() {
    if (this._w === undefined) return;
    const device = globalThis.devicePixelRatio || 1;
    this.renderer.resize(this._w, this._h, Math.min(this.quality.pixelRatio, device) * this.resolution.scale);
  }
  start() { this.loop.start(); }
  stop() { this.loop.stop(); }
  dispose() { this.disposed = true; this.stop(); this.input.dispose(); this.rig?.dispose(); this.npcView?.dispose(); this.npc?.dispose(); this.props?.dispose(); this.renderer.removeAndDispose(this.stars); this.renderer.removeAndDispose(this.aura); this.world.dispose(); this.renderer.dispose(); }
}

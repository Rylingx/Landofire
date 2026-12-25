import { Ragdoll, standing, carImpulse } from '../engines/physics/Ragdoll.js';
import { CONFIG } from '../../config/game.config.js';
import { makeRng } from '../utils/math.js';
import { allLaneEdges, laneEdgePiece, pieceAt } from './RoadNetwork.js';
import { buildPedNetwork } from './PedNetwork.js';
import { Vehicle } from './VehicleAI.js';
import { Pedestrian, PedState } from './PedestrianAI.js';

export const CAR_COLORS = [0xc0392b, 0x2c3e50, 0xecf0f1, 0x7f8c8d, 0x1f6f8b, 0x27ae60, 0x34495e, 0xd35400, 0x95a5a6, 0x6c3483, 0x111418, 0xb8860b];
const KIND_WEIGHTS = [['sedan', 0.24], ['vaz', 0.14], ['hatch', 0.2], ['suv', 0.2], ['van', 0.1], ['taxi', 0.12]];

// Owns every NPC: spawns and despawns them in a ring around the player (never in view), runs their brains every tick,
// resolves car-vs-person and car-vs-player contact, and publishes events on the bus ('npc:horn', 'npc:ped-hit', 'player:hit').
export class NpcSystem {
  constructor({ physics, bus = null, quality = 'low', seed = CONFIG.world.seed + 99 } = {}) {
    this.physics = physics; this.bus = bus;
    this.rng = makeRng(seed);
    this.net = buildPedNetwork();
    this.lanes = allLaneEdges();
    this.vehicles = []; this.peds = [];
    this.time = 0; this.nextId = 1; this.manageT = 0; this.populated = false;
    this.budget = CONFIG.npc.quality[quality] ?? CONFIG.npc.quality.low;
    this.ctx = { time: 0, net: this.net, vehicles: this.vehicles, peds: this.peds, player: null, physics, rng: this.rng };
    this.view = { x: 0, z: 1 };           // direction the camera looks in (xz), to avoid spawning in view
    this.hooks = { removeVehicle: null, removePed: null };
    this.stats = { hits: 0, pedHits: 0, honks: 0, overlaps: 0, spawnedCars: 0, spawnedPeds: 0 };
    this.hitCd = 0; this.enabled = true;
  }

  setQuality(name) { this.budget = CONFIG.npc.quality[name] ?? this.budget; }
  setViewDirection(x, z) { const l = Math.hypot(x, z) || 1; this.view.x = x / l; this.view.z = z / l; }

  // ---- spawning --------------------------------------------------------------------------------------------------------
  _ok(x, z, min, max, hideDist) {
    const p = this.ctx.player; if (!p) return true;
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d < min || d > max) return false;
    return !(d < hideDist && (dx * this.view.x + dz * this.view.z) / d > 0.45);      // inside the ~65 degree view cone and close: would pop in
  }

  _visible(x, z, d) { const p = this.ctx.player; return d < 130 && ((x - p.x) * this.view.x + (z - p.z) * this.view.z) / (d || 1) > 0.3; }

  _pickKind() { let r = this.rng(); for (const [k, w] of KIND_WEIGHTS) { r -= w; if (r <= 0) return k; } return 'sedan'; }

  spawnVehicle(relaxed = false) {
    const S = CONFIG.npc.spawn, rng = this.rng;
    for (let tries = 0; tries < 36; tries++) {
      const l = this.lanes[Math.floor(rng() * this.lanes.length)];
      const kind = this._pickKind(), v = new Vehicle(this.nextId, kind, kind === 'taxi' ? 0xf6c21b : CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)], rng);
      v.placeOnLane(l.i, l.j, l.d, l.lane, rng());
      if (!this._ok(v.x, v.z, relaxed ? 25 : S.carMin, S.carMax, relaxed ? 0 : 130)) continue;
      let clear = true;
      for (const o of this.vehicles) { if (o.kerb) continue; const dx = o.x - v.x, dz = o.z - v.z; if (dx * dx + dz * dz < 14 * 14) { clear = false; break; } }
      if (!clear) continue;
      const p = this.ctx.player;
      if (p && Math.hypot(v.x - p.x, v.z - p.z) < 6) continue;
      this.nextId++; this.vehicles.push(v); this.stats.spawnedCars++;
      return v;
    }
    return null;
  }

  spawnPed(relaxed = false) {
    const S = CONFIG.npc.spawn, rng = this.rng, edges = this.net.walkEdges;
    for (let tries = 0; tries < 36; tries++) {
      const e = edges[Math.floor(rng() * edges.length)];
      if (rng() > e.density) continue;
      const p = new Pedestrian(this.nextId, rng);
      p.ctx = this.ctx;
      p.spawnOnEdge(e, 4 + rng() * Math.max(1, e.len - 8), this.ctx);
      if (!this._ok(p.x, p.z, relaxed ? 8 : S.pedMin, S.pedMax, relaxed ? 0 : 70)) continue;
      let clear = true;
      for (const o of this.peds) { const dx = o.x - p.x, dz = o.z - p.z; if (dx * dx + dz * dz < 1.2) { clear = false; break; } }
      if (!clear) continue;
      this.nextId++; this.peds.push(p); this.stats.spawnedPeds++;
      return p;
    }
    return null;
  }

  removeVehicle(i) { const v = this.vehicles[i]; v.alive = false; this.hooks.removeVehicle?.(v); this.vehicles.splice(i, 1); }
  removePed(i) { const p = this.peds[i]; p.alive = false; this.hooks.removePed?.(p); this.peds.splice(i, 1); }

  populate() {
    this.populated = true;
    const b = this.budget;
    for (let k = 0; k < b.cars * 0.8; k++) this.spawnVehicle(true);
    for (let k = 0; k < b.peds * 0.8; k++) this.spawnPed(true);
  }

  manage() {
    const S = CONFIG.npc.spawn, p = this.ctx.player, b = this.budget;
    const traffic = this.vehicles.filter((v) => !v.external).length;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i], d = Math.hypot(v.x - p.x, v.z - p.z);
      if (v.external) continue;                       // owned by the player (vehicles/DrivingSystem)
      if (d > S.carDespawn || (v.stoppedT > 40 && (d > 60 || !this._visible(v.x, v.z, d))) || v.overlapT > 4 || traffic > b.cars + 2 && d > S.carMax) this.removeVehicle(i);
    }
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const q = this.peds[i], d = Math.hypot(q.x - p.x, q.z - p.z);
      if (q.dead) continue;                           // bodies stay for their full two minutes
      if (d > S.pedDespawn || (this.peds.length > b.peds + 2 && d > S.pedMax)) this.removePed(i);
    }
    if (this.vehicles.filter((v) => !v.external).length < b.cars) this.spawnVehicle();
    if (this.peds.filter((q) => !q.dead).length < b.peds) this.spawnPed();
  }

  // ---- simulation -------------------------------------------------------------------------------------------------------
  update(dt, time, player) {
    if (!this.enabled) return;
    this.time = time;
    const ctx = this.ctx;
    const b = player.body;
    this.playerBody = b; this.playerRef = player;
    ctx.time = time;
    ctx.player = ctx.player || {};
    Object.assign(ctx.player, { x: b.x, z: b.z, vx: player.vx, vz: player.vz, speed: player.speed, driving: !!player.driving, down: !!player.down });
    ctx.player.dodging = !!player.dodge;
    if (!this.populated) this.populate();
    if ((this.manageT -= dt) <= 0) { this.manage(); this.manageT = 0.2; }

    for (const v of this.vehicles) {
      if (v.external) continue;
      v.update(dt, ctx);
      if (v.honk) { v.honk = false; this.stats.honks++; this.bus?.emit('npc:horn', { x: v.x, z: v.z, id: v.id }); for (const p of this.peds) { const dx = p.x - v.x, dz = p.z - v.z; if (dx * dx + dz * dz < 196) p.startle(v.x, v.z, time); } }
    }
    for (const p of this.peds) {
      const dx = p.x - b.x, dz = p.z - b.z;
      p.near = dx * dx + dz * dz < 45 * 45;
      p.update(dt, ctx);
    }
    this.hitCd = Math.max(0, this.hitCd - dt);
    this.contacts(time);
    for (let i = this.peds.length - 1; i >= 0; i--) if (this.peds[i].dead && time - this.peds[i].diedAt >= 120) this.removePed(i);
    for (const p of this.peds) if (p.doll) {
      if (p.dead) {
        if (time - p.diedAt > 4) continue;           // settled: the body keeps the shape it fell in
        p.doll.still = 0;                            // never get up
      } else if (p.koUntil > time) {                 // knocked out: lies there, then comes round
        if (time - p.koAt > 4) continue;
        p.doll.still = 0;
      }
      p.doll.step(dt, this.vehicles);
      p.x = p.body.x = p.doll.hips.x; p.z = p.body.z = p.doll.hips.z;
      if (p.doll.done && !p.dead) { p.doll = null; p.until = 0; if (p.koUntil) { p.koUntil = 0; p.hp = 45; } }
    }
  }

  knock(p, vx, vz, t) {
    p.knockDown(vx, vz, t); p.until = Infinity;
    p.doll = new Ragdoll(this.physics, this.hooks.readPose?.(p) ?? standing(p.x, p.body.y ?? p.y, p.z, p.yaw), vx, vz);
  }

  kill(p, time) {
    p.dead = true; p.diedAt = time;
    const dead = this.peds.filter((q) => q.dead);
    if (dead.length > 8) this.removePed(this.peds.indexOf(dead.sort((a, b) => a.diedAt - b.diedAt)[0]));
  }

  contacts(time) {
    const V = this.vehicles, P = this.peds, pl = this.ctx.player;
    for (const v of V) {
      for (const p of P) if (!p.doll && pl && !this.playerRef?.driving && !pl.dodging && pl.speed > 4 && Math.hypot(p.x - pl.x, p.z - pl.z) < .6) this.knock(p, pl.vx * .7, pl.vz * .7, time);
      // vs people: a moving car knocks them down, a slow or parked one is simply a wall
      for (const p of P) {
        if (p.state === PedState.DOWN) continue;
        const dx = p.x - v.x, dz = p.z - v.z;
        if (dx * dx + dz * dz > 25) continue;
        const a = dx * v._hx + dz * v._hz, l = dx * v._hz - dz * v._hx;
        if (Math.abs(a) < v.L / 2 + 0.3 && Math.abs(l) < v.W / 2 + 0.3) {
          if (v.speed <= 1.2) {
            if (Math.abs(a) >= v.L / 2 + 0.15 || Math.abs(l) >= v.W / 2 + 0.15) continue;
            const pa = v.L / 2 + 0.15 - Math.abs(a), pw = v.W / 2 + 0.15 - Math.abs(l);
            if (pa < pw) { const s = Math.sign(a) || 1; p.body.x += v._hx * s * pa; p.body.z += v._hz * s * pa; }
            else { const s = Math.sign(l) || 1; p.body.x += v._hz * s * pw; p.body.z += -v._hx * s * pw; }
            p.x = p.body.x; p.z = p.body.z;
            continue;
          }
          this.knock(p, v._hx * carImpulse(v.speed), v._hz * carImpulse(v.speed), time);
          p.hp = (p.hp ?? 100) - v.speed * 6;           // hidden health
          if (v.speed >= 9 || p.hp <= 0) this.kill(p, time);
          if (!v.external) v.emergencyStop(1.5);
          this.stats.pedHits++;
          this.bus?.emit('npc:ped-hit', { x: p.x, z: p.z, speed: v.speed, id: p.id });
        }
      }
      // vs the player: push out of the car body, knock back when it is moving
      if (pl && !this.playerRef?.driving) {
        const dx = pl.x - v.x, dz = pl.z - v.z;
        if (dx * dx + dz * dz < 36) {
          const r = 0.35, a = dx * v._hx + dz * v._hz, l = dx * v._hz - dz * v._hx;
          const pa = v.L / 2 + r - Math.abs(a), pw = v.W / 2 + r - Math.abs(l);
          if (pa > 0 && pw > 0) {
            const body = this.playerBody;
            if (body) {
              if (pa < pw) { const s = Math.sign(a) || 1; body.x += v._hx * s * pa; body.z += v._hz * s * pa; }
              else { const s = Math.sign(l) || 1; body.x += v._hz * s * pw; body.z += -v._hx * s * pw; }
            }
            if (v.speed > 2.5 && this.hitCd <= 0) {
              this.hitCd = 1; this.stats.hits++;
              if (this.playerRef) { this.playerRef.vx += v._hx * v.speed * 0.6; this.playerRef.vz += v._hz * v.speed * 0.6; }
              this.bus?.emit('player:hit', { speed: v.speed, id: v.id });
              v.emergencyStop(1.2);
            } else if (v.speed > 0.1) v.speed *= 0.5;
          }
        }
      }
    }
    // safety net between cars: whoever is behind stops; a lasting interpenetration gets one car removed by manage()
    for (let i = 0; i < V.length; i++) {
      const a = V[i]; let overlapping = false;
      for (let j = i + 1; j < V.length; j++) {
        const b = V[j], dx = b.x - a.x, dz = b.z - a.z;
        if (dx * dx + dz * dz > 36) continue;
        let hit = false;
        for (const ca of a.cOff) { for (const cb of b.cOff) {
          const x1 = a.x + a._hx * ca, z1 = a.z + a._hz * ca, x2 = b.x + b._hx * cb, z2 = b.z + b._hz * cb, rr = (a.cR + b.cR) * 0.9;
          if ((x1 - x2) ** 2 + (z1 - z2) ** 2 < rr * rr) { hit = true; break; }
        } if (hit) break; }
        if (!hit || a.kerb || b.kerb) continue;
        overlapping = true; this.stats.overlaps++;
        const behind = dx * a._hx + dz * a._hz > 0 ? a : b;          // the car that has the other one in front of it
        const stop = behind.external ? (behind === a ? b : a) : behind;   // the player's car is resolved by DrivingSystem
        if (!stop.external) { stop.speed = 0; stop.frozen = Math.max(stop.frozen, 0.3); }
      }
      a.overlapT = overlapping ? a.overlapT + 1 / 60 : 0;
    }
  }

  get counts() { return { cars: this.vehicles.length, peds: this.peds.length }; }
  dispose() { for (let i = this.vehicles.length - 1; i >= 0; i--) this.removeVehicle(i); for (let i = this.peds.length - 1; i >= 0; i--) this.removePed(i); }
}

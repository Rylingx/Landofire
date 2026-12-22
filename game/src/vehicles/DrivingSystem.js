import { CONFIG } from '../../config/game.config.js';
import { clamp } from '../utils/math.js';
import { Vehicle } from '../ai/VehicleAI.js';
import { groundHeight, WORLD } from '../world/WorldData.js';

// Player driving: get in / out of any car (E), arcade tyre physics with drifting, collisions and damage.
// The car stays an ordinary entry of NpcSystem.vehicles (flag `external`), so traffic sees it, pedestrians react
// to it and NpcRenderer draws it; only its motion comes from here instead of the AI brain.
export class DrivingSystem {
  constructor({ physics, npc, input, player, bus = null, cfg = CONFIG.driving }) {
    Object.assign(this, { physics, npc, input, player, bus, cfg });
    this.car = null;             // the car being driven
    this.parked = null;          // the last car the player left
    this.near = null;            // a car that E would enter now
  }

  get driving() { return !!this.car; }
  get kmh() { return this.car ? Math.abs(this.car.u) * 3.6 : 0; }

  // A car waiting next to the spawn point so driving can be tried at once.
  spawnParked(x, z) {
    for (let d = 3.5; d < 14; d += 1.5) for (let a = 0; a < 8; a++) {
      const cx = x + Math.sin(a * Math.PI / 4 + Math.PI / 2) * d, cz = z + Math.cos(a * Math.PI / 4 + Math.PI / 2) * d;
      if (this._blocked(cx, cz, 3)) continue;
      const v = new Vehicle(this.npc.nextId++, 'sedan', 0xc0392b, this.npc.rng);
      v.x = v.px = cx; v.z = v.pz = cz;
      v.yaw = v.pyaw = this._openHeading(cx, cz);
      this._take(v); this._still(v);
      this.npc.vehicles.push(v);
      return (this.parked = v);
    }
    return null;
  }

  // The direction with the longest clear run, so pulling away does not end in a wall.
  _openHeading(x, z) {
    let best = 0, far = 0;
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      let d = 0;
      while (d < 80 && !this._blocked(x + Math.sin(yaw) * (d + 2), z + Math.cos(yaw) * (d + 2), 1.3)) d += 2;
      if (d > far) { far = d; best = yaw; }
    }
    return best;
  }

  _take(v) {
    v.external = true; v.pieces = []; v.u = v.u ?? v.speed; v.w = 0; v.steer = 0; v.health = v.health ?? 100;
    v.vx = Math.sin(v.yaw) * v.u; v.vz = Math.cos(v.yaw) * v.u;
    v._hx = Math.sin(v.yaw); v._hz = Math.cos(v.yaw);
  }

  // What the AI drivers read about this car: a solid obstacle with no predicted path.
  _publish(v) {
    v.speed = Math.hypot(v.vx, v.vz); v.holdLight = true; v.nS = 1;
    v.sx[0] = v.x; v.sz[0] = v.z; v.stx[0] = v._hx; v.stz[0] = v._hz; v.sd[0] = 0;
    for (const [i, k] of [[0, 0], [1, -1], [2, 1]]) { v.bx[i] = v.x + v._hx * k * (v.L / 2 - 0.4); v.bz[i] = v.z + v._hz * k * (v.L / 2 - 0.4); }
  }

  _still(v) { v.u = v.w = v.vx = v.vz = 0; v.braking = false; v.pitch = v.roll = 0; this._publish(v); }

  _blocked(x, z, r) {
    const y = groundHeight(x, z);
    return this.physics.queryBoxes(x - r, z - r, x + r, z + r).some((c) => c.max[1] > y + 0.4 && c.min[1] < y + 1.6 && x + r > c.min[0] && x - r < c.max[0] && z + r > c.min[2] && z - r < c.max[2]);
  }

  // Closest car whose body is within reach of the player and slow enough to open.
  findCar() {
    const b = this.player.body;
    let best = null, bd = this.cfg.enterReach;
    for (const v of this.npc.vehicles) {
      if (v.speed > this.cfg.enterMaxSpeed) continue;
      const dx = b.x - v.x, dz = b.z - v.z;
      const along = Math.max(0, Math.abs(dx * v._hx + dz * v._hz) - v.L / 2), across = Math.max(0, Math.abs(dx * v._hz - dz * v._hx) - v.W / 2);
      const d = Math.hypot(along, across);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  enter(v) {
    if (this.parked && this.parked !== v) this._discard(this.parked);
    this.parked = null;
    if (!v.external) { v.u = v.speed; this._take(v); }
    this.car = v; this.near = null;
    this._seatPlayer();
    this.bus?.emit('car:enter', { kind: v.kind });
  }

  // Get out on the driver's side, or wherever there is room. Returns false while moving too fast.
  exit() {
    const v = this.car;
    if (!v || Math.abs(v.u) > this.cfg.exitMaxSpeed) return false;
    const side = v.W / 2 + 0.7, end = v.L / 2 + 0.7;
    const spots = [[side, 0], [-side, 0], [0, -end], [0, end]];          // [left, forward]
    const pick = spots.map(([l, f]) => [v.x + v._hz * l + v._hx * f, v.z - v._hx * l + v._hz * f]).find(([x, z]) => !this._blocked(x, z, 0.4));
    if (!pick) return false;
    this._still(v);
    this.car = null; this.parked = v;
    const b = this.player.body;
    b.x = pick[0]; b.z = pick[1]; b.y = groundHeight(b.x, b.z); b.vy = 0; b.grounded = true;
    this.player.vx = this.player.vz = 0; this.player.yaw = v.yaw;
    Object.assign(this.player.prev, { x: b.x, y: b.y, z: b.z, yaw: v.yaw });
    this.bus?.emit('car:exit', {});
    return true;
  }

  // Out of the car at once, whatever its speed (the player was wasted). The car stays where it is.
  abandon() {
    const v = this.car;
    if (!v) return;
    this._still(v);
    this.car = null; this.parked = v;
    this.player.driving = false;
    this.bus?.emit('car:exit', {});
  }

  _discard(v) { const i = this.npc.vehicles.indexOf(v); if (i >= 0) this.npc.removeVehicle(i); }

  _seatPlayer() {
    const v = this.car, p = this.player, b = p.body;
    Object.assign(p.prev, { x: b.x, y: b.y, z: b.z, yaw: p.yaw });
    b.x = v.x; b.z = v.z; b.y = groundHeight(v.x, v.z); b.vy = 0; b.grounded = true;
    p.vx = v.vx; p.vz = v.vz; p.yaw = v.yaw;
  }

  // Call before the player controller. Consumes the E press when it was used for a car.
  update(dt) {
    const input = this.input;
    this.near = this.car ? null : this.findCar();
    if (input.wasPressed('interact')) {
      if (this.car) { this.exit(); input.consume('interact'); }
      else if (this.near) { this.enter(this.near); input.consume('interact'); }
    }
    if (this.parked) {
      const b = this.player.body;
      if (Math.hypot(this.parked.x - b.x, this.parked.z - b.z) > this.cfg.forgetDistance) { this._discard(this.parked); this.parked = null; }
      else { this.parked.px = this.parked.x; this.parked.pz = this.parked.z; this.parked.pyaw = this.parked.yaw; }
    }
    if (this.car) { this.drive(this.car, dt); this._seatPlayer(); }
  }

  drive(v, dt) {
    const c = this.cfg, input = this.input, k = c.cars[v.kind] ?? c.cars.sedan;
    v.px = v.x; v.pz = v.z; v.pyaw = v.yaw;
    const throttle = clamp(input.move.y + (input.buttons.gas ? 1 : 0) - (input.buttons.brake ? 1 : 0), -1, 1);
    const hand = input.buttons.jump;
    const power = v.health > 0 ? 0.5 + 0.5 * (v.health / 100) : 0.3;

    // velocity in the car's frame: u forward, w to the right
    let fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    let u = v.vx * fx + v.vz * fz, w = -v.vx * fz + v.vz * fx;
    const before = u;
    if (throttle > 0.05) u += (u < -0.5 ? c.brake : k.accel * power * Math.max(0, 1 - u / k.top)) * throttle * dt;
    else if (throttle < -0.05) u += (u > 0.5 ? c.brake : c.reverseAccel) * throttle * dt;
    u = Math.max(-c.reverseTop, u * Math.exp(-0.08 * dt));
    const roll = (hand ? c.handbrake : throttle === 0 ? 1.4 : 0) * dt;
    u = Math.abs(u) <= roll ? 0 : u - Math.sign(u) * roll;
    w *= Math.exp(-(hand ? c.gripHandbrake : c.grip) * dt);

    // bicycle model; less steering lock at speed
    v.steer += (input.move.x - v.steer) * (1 - Math.exp(-c.steerResponse * dt));
    const lock = c.steerLock / (1 + Math.abs(u) / c.steerFade);
    const yawRate = clamp(-(u / (v.L * 0.6)) * Math.tan(v.steer * lock) * (hand ? 1.5 : 1), -2.6, 2.6);
    v.vx = fx * u - fz * w; v.vz = fz * u + fx * w;          // momentum keeps its world direction while the body turns
    v.yaw += yawRate * dt;
    v._hx = Math.sin(v.yaw); v._hz = Math.cos(v.yaw);

    const nx = v.x + v.vx * dt, nz = v.z + v.vz * dt;
    if (nz < WORLD.SEA_Z + 1) { v.vx = v.vz = 0; }            // never into the sea (city ground itself can be below 0)
    else { v.x = nx; v.z = nz; }
    this._collideWorld(v);
    this._collideCars(v);

    fx = v._hx; fz = v._hz;
    v.u = v.vx * fx + v.vz * fz; v.w = -v.vx * fz + v.vz * fx;
    v.braking = hand || (throttle < -0.05 && before > 0.5);
    const lean = (cur, goal) => cur + (goal - cur) * Math.min(1, 8 * dt);
    v.pitch = lean(v.pitch, clamp(-((v.u - before) / dt) * 0.004, -0.05, 0.05));
    v.roll = lean(v.roll, clamp(yawRate * v.u * 0.004, -0.08, 0.08));
    this._publish(v);
  }

  // Each car is a row of circles; push them out of static boxes and remove the velocity going into the wall.
  _collideWorld(v) {
    const r = v.W / 2, y = groundHeight(v.x, v.z);
    for (const off of v.cOff) {
      const px = v.x + v._hx * off, pz = v.z + v._hz * off;
      for (const c of this.physics.queryBoxes(px - r, pz - r, px + r, pz + r)) {
        if (c.max[1] <= y + 0.4 || c.min[1] >= y + 1.6) continue;
        const cx = v.x + v._hx * off, cz = v.z + v._hz * off;
        const qx = clamp(cx, c.min[0], c.max[0]), qz = clamp(cz, c.min[2], c.max[2]);
        let nx = cx - qx, nz = cz - qz, d = Math.hypot(nx, nz), depth;
        if (d >= r) continue;
        if (d > 1e-6) { nx /= d; nz /= d; depth = r - d; }
        else {                                                   // centre inside the box: leave by the nearest face
          const exits = [[cx - c.min[0], -1, 0], [c.max[0] - cx, 1, 0], [cz - c.min[2], 0, -1], [c.max[2] - cz, 0, 1]].sort((a, b) => a[0] - b[0])[0];
          depth = exits[0] + r; nx = exits[1]; nz = exits[2];
        }
        v.x += nx * depth; v.z += nz * depth;
        const into = v.vx * nx + v.vz * nz;
        if (into < 0) {
          v.vx -= nx * into * 1.25; v.vz -= nz * into * 1.25;
          v.yaw += clamp((v._hx * nz - v._hz * nx) * off * into * 0.004, -0.06, 0.06);
          v._hx = Math.sin(v.yaw); v._hz = Math.cos(v.yaw);
          this._impact(v, -into);
        }
      }
    }
  }

  _collideCars(v) {
    for (const o of this.npc.vehicles) {
      if (o === v || (o.x - v.x) ** 2 + (o.z - v.z) ** 2 > 36) continue;
      let best = 0, nx = 0, nz = 0;
      for (const a of v.cOff) for (const b of o.cOff) {
        const dx = v.x + v._hx * a - (o.x + o._hx * b), dz = v.z + v._hz * a - (o.z + o._hz * b), d = Math.hypot(dx, dz), depth = v.cR + o.cR - 0.1 - d;
        if (depth > best && d > 1e-6) { best = depth; nx = dx / d; nz = dz / d; }
      }
      if (!best) continue;
      v.x += nx * best; v.z += nz * best;
      const into = (v.vx - o._hx * o.speed) * nx + (v.vz - o._hz * o.speed) * nz;
      if (into >= 0) continue;
      v.vx -= nx * into * 0.8; v.vz -= nz * into * 0.8;
      if (!o.external && -into > 1) o.emergencyStop(2);
      this._impact(v, -into);
    }
  }

  _impact(v, speed) {
    if (speed < 3) return;
    v.health = Math.max(0, v.health - Math.max(0, speed - 5) * 2);
    this.bus?.emit('car:crash', { speed, health: v.health });
  }
}

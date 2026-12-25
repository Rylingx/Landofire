import { CONFIG } from '../../config/game.config.js';
import { clamp } from '../utils/math.js';
import { addDent } from './Damage.js';
import { stepSuspension, nudge } from './Suspension.js';
import { Vehicle } from '../ai/VehicleAI.js';
import { CAR_COLORS } from '../ai/NpcSystem.js';
import { rideHeight, deckAt } from '../world/Highway.js';
import { groundHeight, WORLD, generateChunk, worldToChunk, chunkCenter, inSea } from '../world/WorldData.js';

// kg
const MASS = { vaz: 1050, hatch: 1100, sedan: 1350, taxi: 1400, suv: 1950, van: 2400 };
const BOUNCE = 0.2;                    // metal crumples: little rebound
const PUSH_FROM = 2;                   // m/s: softer touches do not move the other car

// Player driving: get in / out of any car (E), arcade tyre physics with drifting, collisions and damage.
// The car stays an ordinary entry of NpcSystem.vehicles (flag `external`), so traffic sees it, pedestrians react
// to it and NpcRenderer draws it; only its motion comes from here instead of the AI brain.
export class DrivingSystem {
  constructor({ physics, npc, input, player, bus = null, cfg = CONFIG.driving }) {
    Object.assign(this, { physics, npc, input, player, bus, cfg });
    this.car = null;             // the car being driven
    this.parked = null;          // the last car the player left
    this.near = null;            // a car that E would enter now
    this.loose = new Set();      // cars knocked away, still moving
    this.wrecks = new Set();     // every car knocked loose, removed once far away
    this.sprung = new Set();     // cars whose body is still moving on its springs
  }

  get driving() { return !!this.car; }
  get kmh() { return this.car ? Math.abs(this.car.u) * 3.6 : 0; }

  // A car waiting next to the spawn point so driving can be tried at once.
  spawnParked(x, z) {
    for (let d = 3.5; d < 14; d += 1.5) for (let a = 0; a < 8; a++) {
      const cx = x + Math.sin(a * Math.PI / 4 + Math.PI / 2) * d, cz = z + Math.cos(a * Math.PI / 4 + Math.PI / 2) * d;
      if (this._blocked(cx, cz, 3)) continue;
      const v = new Vehicle(this.npc.nextId++, 'vaz', CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)], this.npc.rng);
      v.x = v.px = cx; v.z = v.pz = cz;
      v.yaw = v.pyaw = this._openHeading(cx, cz);
      this._take(v); this._still(v);
      this.npc.vehicles.push(v);
      return (this.parked = v);
    }
    return null;
  }

  // Kerbside cars are real, enterable vehicles; they exist only around the player.
  streamParked(range = 85) {
    const b = this.player.body, V = this.npc.vehicles;
    this.kerb ??= new Map(); this.taken ??= new Set(); this.plan ??= new Map();
    for (const [key, v] of this.kerb) {
      if (!v.kerb) { this.kerb.delete(key); continue; }
      if (Math.hypot(v.x - b.x, v.z - b.z) > range + 25) { this._discard(v); this.kerb.delete(key); }
    }
    const cx = worldToChunk(b.x), cz = worldToChunk(b.z);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) {
      const id = i + ',' + j;
      if (!this.plan.has(id)) this.plan.set(id, generateChunk(i, j).cars);
      this.plan.get(id).forEach((c, n) => {
        const key = id + ':' + n, x = chunkCenter(i) + c.x, z = chunkCenter(j) + c.z;
        if (this.kerb.has(key) || this.taken.has(key) || Math.hypot(x - b.x, z - b.z) > range) return;
        if (V.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 25)) return;
        const v = new Vehicle(this.npc.nextId++, c.col === 0xf6c21b ? 'taxi' : 'sedan', c.col, this.npc.rng);
        v.x = v.px = x; v.z = v.pz = z;
        v.yaw = v.pyaw = (c.axis === 'x' ? Math.PI / 2 : 0) + (c.dir < 0 ? Math.PI : 0);
        this._take(v); this._still(v); v.kerb = true; v.key = key;
        V.push(v); this.kerb.set(key, v);
      });
    }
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
    v.yawRate = 0; v.pitch = v.roll = 0;
  }

  // What the AI drivers read about this car: a solid obstacle with no predicted path.
  _publish(v) {
    v.y = rideHeight(v.x, v.z, v.y ?? groundHeight(v.x, v.z));
    const d = deckAt(v.x, v.z);
    v.onDeck = d !== null && v.y === d;
    v.speed = Math.hypot(v.vx, v.vz); v.holdLight = true; v.nS = 1;
    v.sx[0] = v.x; v.sz[0] = v.z; v.stx[0] = v._hx; v.stz[0] = v._hz; v.sd[0] = 0;
    for (const [i, k] of [[0, 0], [1, -1], [2, 1]]) { v.bx[i] = v.x + v._hx * k * (v.L / 2 - 0.4); v.bz[i] = v.z + v._hz * k * (v.L / 2 - 0.4); }
  }

  _still(v) { v.u = v.w = v.vx = v.vz = 0; v.braking = false; v.handbrake = false; v.yawRate = 0; this._publish(v); }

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
    if (v.kerb) { v.kerb = false; this.taken.add(v.key); }
    if (!v.external) { v.u = v.speed; this._take(v); }
    this.car = v; this.near = null; v.spin = 0;
    v.gear = 1; v.shift = 0; v.rpm = 0; v.slip = 0; this.bumpWait = 0;
    this.loose.delete(v); this.wrecks.delete(v);
    nudge(v, -0.3, -0.25); this.sprung.add(v);    // the car dips as the driver drops into the seat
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
    nudge(v, 0.22, 0.2); this.sprung.add(v);    // and lifts again when they get out
    this.car = null; this.parked = v;
    const b = this.player.body;
    b.x = pick[0]; b.z = pick[1]; b.y = rideHeight(b.x, b.z, this.car?.y ?? b.y); b.vy = 0; b.grounded = true;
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
    b.x = v.x; b.z = v.z; b.y = rideHeight(v.x, v.z, v.y); b.vy = 0; b.grounded = true;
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
    this.bumpWait = Math.max(0, (this.bumpWait ?? 0) - dt);
    this._slide(dt);
    if (this.car) this.sprung.add(this.car);
    this._suspendAll(dt);
    this._feelBumps();
  }

  // A wheel hitting a kerb at speed is heard and felt.
  _feelBumps() {
    const v = this.car, s = v?.sus;
    if (!s?.road || this.bumpWait > 0 || Math.abs(v.u) < 3) return;
    const jolt = Math.abs(s.road.y - s.proad.y) + Math.abs(s.road.twist - s.proad.twist);
    if (jolt < 0.015) return;
    this.bumpWait = 0.25;
    this.bus?.emit('car:bump', { strength: Math.min(1, (jolt * Math.abs(v.u)) / 0.5) });
  }

  // Automatic gearbox. Returns how hard the engine pulls now; the dip while changing gear makes the body nod.
  _gearbox(v, u, top, throttle, dt) {
    const g = this.cfg.gearbox, share = Math.max(0, u) / top;
    v.shift = Math.max(0, v.shift - dt);
    if (!v.shift && v.gear < g.pull.length && throttle > 0.05 && share > g.up[v.gear - 1]) { v.gear++; v.shift = g.shiftSec; }
    else while (v.gear > 1 && share < g.up[v.gear - 2] * 0.85) v.gear--;      // gap below the upshift speed: no hunting
    const low = v.gear > 1 ? g.up[v.gear - 2] * 0.6 : 0, high = g.up[v.gear - 1] ?? 1;
    v.rpm = clamp((share - low) / (high - low), 0, 1);
    return v.shift ? g.shiftPower : g.pull[v.gear - 1];
  }

  // Springs for the cars physics moves (with the road under each wheel) and for the traffic close enough to see.
  _suspendAll(dt) {
    for (const v of this.sprung) {
      const keep = v === this.car || this.loose.has(v);
      if (v.alive === false || !stepSuspension(v, dt, { vx: v.vx, vz: v.vz, ground: true, keep, cfg: this.cfg })) this.sprung.delete(v);
    }
    const b = this.player.body;
    for (const v of this.npc.vehicles) {
      if (v.external) continue;
      if ((v.x - b.x) ** 2 + (v.z - b.z) ** 2 > 60 * 60) { v.sus = null; continue; }
      stepSuspension(v, dt, { vx: (v.x - v.px) / dt, vz: (v.z - v.pz) / dt, keep: true, cfg: this.cfg });
    }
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
    const pull = this._gearbox(v, u, k.top, throttle, dt);
    if (throttle > 0.05) u += (u < -0.5 ? c.brake : k.accel * pull * power * Math.max(0, 1 - u / k.top)) * throttle * dt;
    else if (throttle < -0.05) u += (u > 0.5 ? c.brake : c.reverseAccel) * throttle * dt;
    u = Math.max(-c.reverseTop, u * Math.exp(-0.08 * dt));
    const roll = (hand ? c.handbrake : throttle === 0 ? 1.4 : 0) * dt;
    u = Math.abs(u) <= roll ? 0 : u - Math.sign(u) * roll;
    // weight on the springs: a hard lean costs grip
    w *= Math.exp(-(hand ? c.gripHandbrake : c.grip * (1 - Math.min(0.3, Math.abs(v.sus?.roll ?? 0) * 2.2))) * dt);

    // bicycle model; less steering lock at speed
    v.steer += (input.move.x - v.steer) * (1 - Math.exp(-c.steerResponse * dt));
    const lock = c.steerLock / (1 + Math.abs(u) / c.steerFade);
    v.wheelAngle = -v.steer * lock; v.handbrake = hand && Math.abs(u) > 0.5;
    const turnTo = clamp(-(u / (v.L * 0.6)) * Math.tan(v.steer * lock) * (hand ? 1.5 : 1), -2.6, 2.6);
    const bite = 1 + clamp((v.sus?.pitch ?? 0) * 2.2, -0.15, 0.22);     // braking loads the front tyres (turns in harder), throttle unloads them
    const turnIn = (c.springs[v.kind] ?? c.springs.sedan).turnIn;
    v.yawRate += (turnTo * bite - v.yawRate) * (1 - Math.exp(-turnIn * dt));      // a heavy body takes a moment to start and stop turning
    const yawRate = v.yawRate;
    v.vx = fx * u - fz * w; v.vz = fz * u + fx * w;          // momentum keeps its world direction while the body turns
    v.yaw += (yawRate + (v.spin ?? 0)) * dt;                 // spin: rotation left over from a hit
    v.spin = (v.spin ?? 0) * Math.exp(-3 * dt);
    v._hx = Math.sin(v.yaw); v._hz = Math.cos(v.yaw);

    const nx = v.x + v.vx * dt, nz = v.z + v.vz * dt;
    if (inSea(nx, nz) || nz < WORLD.SEA_Z + 1) { v.vx = v.vz = 0; }            // never into the sea (city ground itself can be below 0)
    else { v.x = nx; v.z = nz; }
    this._collideWorld(v);
    this._collideCars(v);

    fx = v._hx; fz = v._hz;
    v.u = v.vx * fx + v.vz * fz; v.w = -v.vx * fz + v.vz * fx;
    v.braking = hand || (throttle < -0.05 && before > 0.5);
    // how loudly the tyres protest (0..1): sliding sideways, locked brakes, or a hard launch
    const slide = clamp((Math.abs(v.w) - 1.5) / 5, 0, 1);
    const locked = v.braking && v.u > 9 ? 0.6 : 0;
    const launch = throttle > 0.8 && v.u >= 0 && v.u < 5 && v.health > 0 ? 0.45 : 0;
    v.slip = Math.max(slide, locked, launch);
    this._publish(v);
  }

  // Each car is a row of circles; push them out of static boxes and remove the velocity going into the wall.
  _collideWorld(v) {
    const r = v.W / 2, y = rideHeight(v.x, v.z, v.y);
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
          addDent(v, cx - nx * r, cz - nz * r, nx, nz, -into);
          this._impact(v, -into);
        }
      }
    }
  }

  _collideCars(v) {
    for (const o of this.npc.vehicles) {
      if (o === v || (o === this.car && v !== this.car) || (o.x - v.x) ** 2 + (o.z - v.z) ** 2 > 36) continue;
      let best = 0, nx = 0, nz = 0, hx = 0, hz = 0;
      for (const a of v.cOff) for (const b of o.cOff) {
        const dx = v.x + v._hx * a - (o.x + o._hx * b), dz = v.z + v._hz * a - (o.z + o._hz * b), d = Math.hypot(dx, dz), depth = v.cR + o.cR - 0.1 - d;
        if (depth > best && d > 1e-6) { best = depth; nx = dx / d; nz = dz / d; hx = v.x + v._hx * a - nx * v.cR; hz = v.z + v._hz * a - nz * v.cR; }
      }
      if (!best) continue;
      // velocity of each car at the contact point, spin included
      const moving = this.loose.has(o);
      const ovx = o.external ? o.vx : o._hx * o.speed, ovz = o.external ? o.vz : o._hz * o.speed;
      const ax = hx - v.x, az = hz - v.z, bx = hx - o.x, bz = hz - o.z;
      const sa = v.spin ?? 0, sb = o.spin ?? 0;
      const into = (v.vx + sa * az - ovx - sb * bz) * nx + (v.vz - sa * ax - ovz + sb * bx) * nz;
      const push = moving || -into >= PUSH_FROM;
      const ma = MASS[v.kind] ?? MASS.sedan, mb = MASS[o.kind] ?? MASS.sedan;
      const share = push ? mb / (ma + mb) : 1;                  // the lighter car gives way more
      v.x += nx * best * share; v.z += nz * best * share;
      if (push) { o.x -= nx * best * (1 - share); o.z -= nz * best * (1 - share); }
      if (into >= 0) continue;
      if (!push) { v.vx -= nx * into; v.vz -= nz * into; continue; }
      if (o !== this.car) this._knock(o, ovx, ovz);
      const ia = ma * (v.L * v.L + v.W * v.W) / 12, ib = mb * (o.L * o.L + o.W * o.W) / 12;
      const ca = nx * az - nz * ax, cb = nx * bz - nz * bx;     // lever arm of the impulse about each centre
      const j = -(1 + BOUNCE) * into / (1 / ma + 1 / mb + ca * ca / ia + cb * cb / ib);
      v.vx += nx * j / ma; v.vz += nz * j / ma; v.spin = clamp(sa + ca * j / ia, -4, 4);
      o.vx -= nx * j / mb; o.vz -= nz * j / mb; o.spin = clamp(sb - cb * j / ib, -4, 4);
      addDent(v, hx, hz, nx, nz, -into);
      addDent(o, hx, hz, -nx, -nz, -into);                      // the other car is crushed too
      this._impact(v, -into);
    }
  }

  // Takes a car away from its AI driver (or its parking place) so that physics moves it.
  _knock(o, vx, vz) {
    if (!o.external) { o.u = o.speed; this._take(o); }
    if (o.kerb) { o.kerb = false; this.taken?.add(o.key); }
    o.vx = vx; o.vz = vz;
    this.loose.add(o); this.wrecks.add(o); this.sprung.add(o);
  }

  // Knocked cars skid and spin until friction stops them.
  _slide(dt) {
    for (const o of this.loose) {
      if (!o.alive) { this.loose.delete(o); continue; }
      o.px = o.x; o.pz = o.z; o.pyaw = o.yaw;
      const speed = Math.hypot(o.vx, o.vz), k = speed > 0 ? Math.max(0, speed - 7 * dt) / speed : 0;
      o.vx *= k; o.vz *= k;
      o.yaw += (o.spin ?? 0) * dt; o.spin = (o.spin ?? 0) * Math.exp(-2.5 * dt);
      o._hx = Math.sin(o.yaw); o._hz = Math.cos(o.yaw);
      const nx = o.x + o.vx * dt, nz = o.z + o.vz * dt;
      if (inSea(nx, nz) || nz < WORLD.SEA_Z + 1) o.vx = o.vz = 0; else { o.x = nx; o.z = nz; }
      this._collideWorld(o);
      this._collideCars(o);
      o.u = o.vx * o._hx + o.vz * o._hz; o.w = -o.vx * o._hz + o.vz * o._hx;
      this._publish(o);
      if (o.speed < 0.2 && Math.abs(o.spin) < 0.1) { this._still(o); o.spin = 0; o.px = o.x; o.pz = o.z; o.pyaw = o.yaw; this.loose.delete(o); }
    }
    const b = this.player.body;
    for (const o of this.wrecks) {
      if (!o.alive) this.wrecks.delete(o);
      else if (o !== this.parked && Math.hypot(o.x - b.x, o.z - b.z) > this.cfg.forgetDistance) { this.wrecks.delete(o); this.loose.delete(o); this._discard(o); }
    }
  }

  _impact(v, speed) {
    if (speed < 3) return;
    v.health = Math.max(0, v.health - Math.max(0, speed - 5) * 2);
    if (v === this.car) this.bus?.emit('car:crash', { speed, health: v.health });   // only the player's car shakes and hurts
  }
}

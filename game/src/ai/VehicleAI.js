import { M, SETBACK, pieceAt, extendRoute, laneEdgePiece, signalAt, axisOf } from './RoadNetwork.js';
import { clamp, lerpAngle } from '../utils/math.js';

// Driver brain of one car. Three layers, like a classic open-world traffic AI:
//   1. ROUTE      a queue of path pieces (lane, curve through the box, lane, ...) extended lazily, right-hand traffic, lane
//                 choice follows the next maneuver (outer lane for right turns, inner lane for left turns on wide roads);
//   2. PERCEPTION 15 times a second the car samples its own future path and looks for: the traffic light of the next
//                 intersection (with a yellow-light dilemma decision), cars ahead, cars whose paths cross its own (with
//                 right-of-way rules: cars already in the box first, left turns yield to oncoming and right-turning traffic),
//                 pedestrians (also where they are heading in the next second) and the player, and a full exit lane (never block the box);
//   3. CONTROL    every physics tick an Intelligent Driver Model turns those constraints into acceleration.
// Each driver has a personality (speed, following distance, reaction time, aggression).
export const VEHICLE_KINDS = Object.freeze({
  sedan: { L: 4.5, W: 1.85 }, taxi: { L: 4.5, W: 1.85 }, hatch: { L: 3.9, W: 1.75 }, suv: { L: 4.8, W: 1.95 }, van: { L: 5.5, W: 2.0 }, vaz: { L: 4.5, W: 1.85 }
});
export const A_MAX = 2.4, B_COMF = 3.2, B_MAX = 8.5;
const STEP = 1.6, MAX_SAMPLES = 42, PATH_AHEAD = 85, THINK = 1 / 15;

export class Vehicle {
  constructor(id, kind, color, rng) {
    const k = VEHICLE_KINDS[kind];
    this.id = id; this.kind = kind; this.color = color; this.L = k.L; this.W = k.W; this.rng = rng;
    this.aggr = rng();
    this.vMul = 0.88 + rng() * 0.28;
    this.T = 1.0 + (1 - this.aggr) * 0.8;
    this.s0 = 2.0 + (1 - this.aggr) * 0.8;
    this.reaction = 0.35 + rng() * 0.9;
    this.aMax = A_MAX * (0.85 + 0.3 * this.aggr);

    this.pieces = []; this.s = 0; this.speed = 0; this.acc = 0;
    this.x = 0; this.z = 0; this.yaw = 0; this.px = 0; this.pz = 0; this.pyaw = 0; this._hx = 0; this._hz = 1;
    const n = Math.max(2, Math.ceil(this.L / 2.3)), r = this.W / 2, span = this.L / 2 - r;
    this.cOff = Array.from({ length: n }, (_, q) => -span + (2 * span * q) / (n - 1)); this.cR = r + 0.05;

    this.sx = new Float32Array(MAX_SAMPLES + 2); this.sz = new Float32Array(MAX_SAMPLES + 2);
    this.stx = new Float32Array(MAX_SAMPLES + 2); this.stz = new Float32Array(MAX_SAMPLES + 2); this.sd = new Float32Array(MAX_SAMPLES + 2);
    this.nS = 0; this.look = 20;
    this._pt = { x: 0, z: 0, tx: 0, tz: 1 }; this._sig = { state: 'red', left: 0 };
    this.bx = [0, 0, 0]; this.bz = [0, 0, 0];                 // two points of the car body, used by others for conflict tests

    this.v0 = 10; this.gapC = this.gapO = this.gapL = this.gapB = Infinity; this.vC = 0; this.kindO = '';
    this.travel = 0; this.since = 0; this.thinkT = rng() * THINK;
    this.commit = null; this.wasHeld = false; this.goAt = 0; this.holdLight = false;
    this.stoppedT = 0; this.blockedT = 0; this.honkCd = 0; this.honk = false; this.overrideUntil = 0;
    this.braking = false; this.frozen = 0; this.alive = true; this.mesh = null; this.overlapT = 0;

    // realism: driving is never perfectly on the centre line, acceleration is smooth, the body pitches and rolls
    this.wobAmp = 0.1 + rng() * 0.22; this.wobPhase = rng() * 6.28; this.wobFreq = 0.12 + rng() * 0.2; this.lat = 0;
    this.speedPhase = rng() * 6.28; this.clock = rng() * 100;
    this.accS = 0; this.pitch = 0; this.roll = 0; this.yawRate = 0;
    this.caution = Infinity; this.greenBlockT = 0;
  }

  // ---- placement ---------------------------------------------------------------------------------------------------
  placeOnLane(i, j, d, lane, frac, speedFrac = 0.7) {
    const p = laneEdgePiece(i, j, d, lane, this.rng);
    this.pieces = [p]; this.s = clamp(frac * p.len, 6, Math.max(6, p.len - 14));
    this.commit = null; this.wasHeld = false; this.goAt = 0;
    this.speed = p.limit * this.vMul * speedFrac;
    this._pose(0, true);
    this.px = this.x; this.pz = this.z; this.pyaw = this.yaw;
    this.ensurePath(); this.nS = 0; this.thinkT = 0;
  }

  _pose(dt, snap = false) {
    const pt = this._pt; pieceAt(this.pieces[0], this.s, pt);
    // drift a little within the lane (less in the box and when crawling); smoothed so there is no sideways jerk
    const lane = this.pieces[0].role === 'lane';
    const target = lane ? this.wobAmp * Math.sin(this.wobPhase + this.clock * this.wobFreq * 2) * Math.min(1, this.speed / 5) : 0;
    this.lat = snap ? target : this.lat + (target - this.lat) * Math.min(1, 2 * dt);
    this.x = pt.x - pt.tz * this.lat; this.z = pt.z + pt.tx * this.lat;          // +lat = to the right of the heading
    const goal = Math.atan2(pt.tx, pt.tz), prev = this.yaw;
    this.yaw = snap ? goal : lerpAngle(this.yaw, goal, 1 - Math.exp(-14 * dt));
    this._hx = Math.sin(this.yaw); this._hz = Math.cos(this.yaw);
    if (dt > 0) {                                                                  // body attitude for the renderer
      let dy = this.yaw - prev; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      this.yawRate += (dy / dt - this.yawRate) * Math.min(1, 6 * dt);
      const pt2 = clamp(-this.accS * 0.011, -0.05, 0.05), rl = clamp(this.yawRate * this.speed * 0.0035, -0.06, 0.06);
      this.pitch += (pt2 - this.pitch) * Math.min(1, 8 * dt); this.roll += (rl - this.roll) * Math.min(1, 8 * dt);
    }
  }

  ensurePath() {
    const P = this.pieces;
    let rem = P[0].len - this.s;
    for (let k = 1; k < P.length; k++) rem += P[k].len;
    while (rem < PATH_AHEAD) { extendRoute(P, this.rng); rem += P[P.length - 2].len + P[P.length - 1].len; }
  }

  get inBox() { return this.pieces[0]?.role === 'turn'; }
  get maneuver() { const p = this.pieces[0]?.role === 'turn' ? this.pieces[0] : this.pieces[1]; return p ? p.maneuver : M.STRAIGHT; }
  get rank() { return this.maneuver === M.LEFT ? 0 : 1; }                  // left turns give way to everything else

  // Future positions of the front bumper along the route, every STEP metres (arrays sx/sz/stx/stz/sd).
  buildSamples(look) {
    const P = this.pieces, pt = this._pt;
    let pi = 0, ps = this.s + this.L / 2, d = 0, n = 0, end = false;
    while (pi < P.length - 1 && ps >= P[pi].len) { ps -= P[pi].len; pi++; }
    while (n < MAX_SAMPLES && d <= look && !end) {
      pieceAt(P[pi], ps, pt);
      this.sx[n] = pt.x; this.sz[n] = pt.z; this.stx[n] = pt.tx; this.stz[n] = pt.tz; this.sd[n] = d; n++;
      ps += STEP; d += STEP;
      while (ps > P[pi].len) { if (pi === P.length - 1) { end = true; break; } ps -= P[pi].len; pi++; }
    }
    this.nS = n;
    this.bx[0] = this.x; this.bz[0] = this.z;
    this.bx[1] = this.x - this._hx * (this.L / 2 - 0.4); this.bz[1] = this.z - this._hz * (this.L / 2 - 0.4);
    this.bx[2] = this.x + this._hx * (this.L / 2 - 0.4); this.bz[2] = this.z + this._hz * (this.L / 2 - 0.4);
  }

  // ---- perception / decision (15 Hz) --------------------------------------------------------------------------------
  think(ctx) {
    const t = ctx.time, v = this.speed;
    this.ensurePath();
    const P = this.pieces, p0 = P[0], front = this.s + this.L / 2, toEnd = p0.len - front;
    this.buildSamples(this.look = clamp(10 + v * 3.4, 22, 62));

    // desired speed: road limit, slowed in time for the next turn
    let lim = p0.limit;
    if (p0.role === 'lane' && P[1] && P[1].maneuver !== M.STRAIGHT) lim = Math.min(lim, Math.sqrt(P[1].limit ** 2 + 2 * B_COMF * Math.max(0, toEnd - 3)));
    this.v0 = Math.max(2.2, lim * this.vMul * (1 + 0.04 * Math.sin(this.clock * 0.25 + this.speedPhase)));     // nobody holds exactly one speed

    // traffic light of the next intersection
    this.gapL = Infinity; this.holdLight = false;
    let dLine = Infinity, stop = false;
    if (p0.role === 'lane') {
      dLine = p0.len - SETBACK - front;
      if (dLine > -1) {
        const sig = signalAt(p0.ni, p0.nj, axisOf(p0.d), t, this._sig);
        if (this.commit !== p0) {
          if (sig.state === 'yellow') {
            stop = v < 1 || dLine >= (v * v) / (2 * B_COMF) + v * 0.3 - 0.5;
            if (!stop) this.commit = p0;                       // cannot stop comfortably: clear the intersection
          } else if (sig.state === 'red') {
            if (v < 1 || dLine >= (v * v) / (2 * B_MAX) + v * 0.1) stop = true;
            else this.commit = p0;                              // too late to stop
          }
        }
        if (stop) { this.wasHeld = true; this.goAt = 0; }
        else if (this.wasHeld) {                                // the light just went green: human start-up delay
          if (sig.state === 'green' && v < 0.8) { if (!this.goAt) this.goAt = t + this.reaction; if (t < this.goAt) stop = true; else { this.wasHeld = false; this.goAt = 0; } }
          else { this.wasHeld = false; this.goAt = 0; }
        }
        if (stop) { this.gapL = dLine + this.s0 - 0.8; this.holdLight = true; }
      }
    }

    this.scan(ctx, t);
    if (this.caution < this.v0) this.v0 = Math.max(3, this.caution);                       // people about to cross: roll up carefully
    // a car that has to give way to crossing traffic waits at the stop line, not in the zebra crossing
    if (this.kindO === 'cross' && p0.role === 'lane' && dLine > -0.5 && this.gapO > dLine) this.gapO = Math.max(0.2, dLine) + 0.4;

    // never enter the box if the exit lane is full (it would block the crossing traffic)
    this.gapB = Infinity;
    if (p0.role === 'lane' && !stop && dLine > -0.5 && this.gapC < Infinity && this.vC < 2.5 && t >= this.overrideUntil) {
      const beyond = this.gapC - toEnd, turnLen = P[1] && P[1].role === 'turn' ? P[1].len : 12;
      if (beyond > -0.5 && beyond - turnLen < this.L + 1.5) { this.gapB = Math.max(0.2, dLine) + this.s0 - 0.8; this.holdLight = true; }
    }

    // people on the zebra after the junction count like a full exit lane
    if (p0.role === 'lane' && !stop && dLine > -0.5 && this.gapB === Infinity && (this.kindO === 'ped' || this.kindO === 'player') && this.gapO > toEnd && t >= this.overrideUntil) {
      const turnLen = P[1] && P[1].role === 'turn' ? P[1].len : 12;
      if (this.gapO - toEnd - turnLen < this.L + 1.5) { this.gapB = Math.max(0.2, dLine) + this.s0 - 0.8; this.holdLight = true; }
    }

    // patience: a long standstill that is not caused by a car ahead or a person ends with a shove through the junction
    if (this.stoppedT > 14 && (this.kindO === 'cross' || this.gapB < Infinity) && t >= this.overrideUntil) this.overrideUntil = t + 5;

    // honking at a car that sits in front of me on green
    this.greenBlockT = p0.role === 'lane' && !stop && this.speed < 0.3 && this.gapC < 4 && this.vC < 0.3 && this.gapL === Infinity && this.gapB === Infinity ? this.greenBlockT + THINK : 0;
    if (this.greenBlockT > 2.6 + (1 - this.aggr) * 3 && this.honkCd <= 0) { this.honk = true; this.honkCd = 5 + this.rng() * 4; this.greenBlockT = 0; }

    // honking at people (or the player) who stand in the way
    this.blockedT = this.speed < 0.3 && (this.kindO === 'ped' || this.kindO === 'player') && this.gapO < 9 ? this.blockedT + THINK : 0;
    this.honkCd = Math.max(0, this.honkCd - THINK);
    if (this.blockedT > 2.2 && this.honkCd <= 0) { this.honk = true; this.honkCd = 4 + this.rng() * 3; }
    this.travel = 0; this.since = 0;
  }

  // Obstacles along the sampled path. Fills gapC/vC (nearest car ahead in the same direction) and gapO/kindO (nearest other constraint).
  scan(ctx, t) {
    this.gapC = Infinity; this.vC = 0; this.gapO = Infinity; this.kindO = ''; this.caution = Infinity;
    const n = this.nS; if (!n) return;
    const sx = this.sx, sz = this.sz, stx = this.stx, stz = this.stz, sd = this.sd;
    const fx = sx[0], fz = sz[0], reach = this.look + 8, override = t < this.overrideUntil;
    const R = this.W / 2 + this.cR + 0.25, R2 = R * R;

    for (const o of ctx.vehicles) {
      if (o === this || !o.alive || o.kerb) continue;
      const ddx = o.x - fx, ddz = o.z - fz, lim = reach + o.L;
      if (ddx * ddx + ddz * ddz > lim * lim) continue;
      // Is o on my route ahead of me and travelling the same way there? Then it is a leader (compare with the route
      // tangent where we meet, not my current heading: a car turning right follows the car in the exit lane).
      let hitK = -1, hx = 0, hz = 0;
      for (let k = 0; k < n && hitK < 0; k++) {
        for (let c = 0; c < o.cOff.length; c++) {
          const cx = o.x + o._hx * o.cOff[c], cz = o.z + o._hz * o.cOff[c], dx = sx[k] - cx, dz = sz[k] - cz;
          if (dx * dx + dz * dz < R2) { hitK = k; hx = cx; hz = cz; break; }
        }
      }
      if (hitK >= 0 && stx[hitK] * o._hx + stz[hitK] * o._hz > 0.6) {
        const along = (hx - sx[hitK]) * stx[hitK] + (hz - sz[hitK]) * stz[hitK];
        const gap = Math.max(0.1, sd[hitK] + along - o.cR);
        if (gap < this.gapC) { this.gapC = gap; this.vC = o.speed * (o._hx * stx[hitK] + o._hz * stz[hitK]); }
      } else if (!override) {                                    // paths that cross or meet: who goes first?
        const g = this.conflict(o);
        if (g < this.gapO) { this.gapO = g; this.kindO = 'cross'; }
      }
    }

    // people and the player
    const margin = 0.5, Rp = this.W / 2 + 0.35 + margin, Rp2 = Rp * Rp, reachP = this.look + 4;
    const check = (px, pz, pvx, pvz, kind) => {
      const ddx = px - fx, ddz = pz - fz;
      if (ddx * ddx + ddz * ddz > reachP * reachP) return;
      for (let q = 0; q < 2; q++) {
        const qx = px + pvx * 0.9 * q, qz = pz + pvz * 0.9 * q;
        for (let k = 0; k < n; k++) {
          const dx = sx[k] - qx, dz = sz[k] - qz;
          if (dx * dx + dz * dz < Rp2) {
            const along = (qx - sx[k]) * stx[k] + (qz - sz[k]) * stz[k], gap = Math.max(0.1, sd[k] + Math.max(0, along) - 0.55);
            if (gap < this.gapO) { this.gapO = gap; this.kindO = kind; }
            break;
          }
        }
      }
    };
    // people waiting at a kerb, crossing, or running about on the road beside my lane: slow down before they step out
    const Rw = this.W / 2 + 0.35 + 2.3, Rw2 = Rw * Rw;
    for (const p of ctx.peds) {
      if (p.state !== 'wait' && p.state !== 'cross' && p.state !== 'flee') continue;
      const ddx = p.x - fx, ddz = p.z - fz;
      if (ddx * ddx + ddz * ddz > 1600) continue;
      for (let k = 0; k < n; k += 2) {
        const dx = sx[k] - p.x, dz = sz[k] - p.z;
        if (dx * dx + dz * dz < Rw2) { this.caution = Math.min(this.caution, clamp(2.5 + sd[k] * 0.32, 3, 9)); break; }
      }
    }
    const inBody = (px, pz, kind) => {                          // someone already beside or inside the car: do not move
      const dx = px - this.x, dz = pz - this.z;
      if (dx * dx + dz * dz > 16) return;
      const a = dx * this._hx + dz * this._hz, l = dx * this._hz - dz * this._hx;
      if (Math.abs(a) < this.L / 2 + 0.2 && Math.abs(l) < this.W / 2 + 0.2) { this.gapO = 0.1; this.kindO = kind; }
    };
    for (const p of ctx.peds) if (p.state !== 'down') { check(p.x, p.z, p.vx, p.vz, 'ped'); inBody(p.x, p.z, 'ped'); }
    if (ctx.player) inBody(ctx.player.x, ctx.player.z, 'player');
    if (ctx.player) check(ctx.player.x, ctx.player.z, ctx.player.vx, ctx.player.vz, 'player');
  }

  // Gap (metres of my own travel) at which I must stop for car o, or Infinity if I may pass first.
  conflict(o) {
    if (o.nS === 0) return Infinity;
    const Rc = (this.W + o.W) / 2 + 0.35, Rc2 = Rc * Rc, n = this.nS, sx = this.sx, sz = this.sz, sd = this.sd;
    const heldO = o.holdLight, vme = Math.max(this.speed, 3), vo = Math.max(o.speed, 0.6);
    for (let k = 0; k < n; k++) {
      const x = sx[k], z = sz[k];
      let dO = Infinity;
      const mtx = this.stx[k], mtz = this.stz[k];
      if (mtx * o._hx + mtz * o._hz <= 0.7) for (let b = 0; b < 3; b++) { const dx = x - o.bx[b], dz = z - o.bz[b]; if (dx * dx + dz * dz < Rc2) { dO = -o.L / 2; break; } }   // o already occupies this spot
      if (dO === Infinity && !heldO) {
        for (let m = 0; m < o.nS; m += 2) { const dx = x - o.sx[m], dz = z - o.sz[m]; if (dx * dx + dz * dz < Rc2 && mtx * o.stx[m] + mtz * o.stz[m] <= 0.7) { dO = o.sd[m]; break; } }
      }
      if (dO === Infinity) continue;
      const tMe = sd[k] / vme, tMeEnd = tMe + (this.L + 1) / vme;
      const tOa = dO <= 0 ? 0 : dO / vo, tOc = (dO + o.L + 1) / vo;
      // right of way: whoever is already inside the box first, then everything before left turns, then timing
      // a car that is well into its curve is committed and cannot sensibly stop in the middle of the crossing traffic
      const prog = this.inBox ? this.s / this.pieces[0].len : 0, progO = o.inBox ? o.s / o.pieces[0].len : 0, cm = prog > 0.15, co = progO > 0.15;
      let lower = null;
      if (cm !== co) lower = co; else if (cm) lower = progO > prog;
      else if (o.rank !== this.rank) lower = o.rank > this.rank;
      let yieldMe;
      if (dO <= 0) yieldMe = o.speed < 1 ? true : lower === null ? o.id < this.id : lower;      // a stationary car in my way is always an obstacle
      else if (lower === true) yieldMe = tOa < tMeEnd + 1.5 && tMe - 1.2 < tOc;       // generous gap needed when I must give way
      else if (lower === false) yieldMe = false;
      else yieldMe = tOa < tMeEnd + 0.4 && tMe - 0.3 < tOc && (tOa < tMe - 0.3 || (Math.abs(tOa - tMe) <= 0.3 && o.id < this.id));
      if (yieldMe) return Math.max(0.2, sd[k] - 2.2);
      if (lower === false && dO > 0) return Infinity;                                  // I have the right of way over this car
    }
    return Infinity;
  }

  idm(v, v0, gap, vLead, s0 = this.s0) {
    const sStar = s0 + Math.max(0, v * this.T + (v * (v - vLead)) / (2 * Math.sqrt(this.aMax * B_COMF)));
    const r = sStar / Math.max(gap, 0.1);
    return this.aMax * (1 - Math.pow(v / this.v0, 4) - r * r);
  }

  // ---- control (every tick) ----------------------------------------------------------------------------------------
  update(dt, ctx) {
    this.px = this.x; this.pz = this.z; this.pyaw = this.yaw; this.clock += dt;
    if ((this.thinkT -= dt) <= 0) { this.think(ctx); this.thinkT = THINK + this.rng() * 0.02; }
    if (this.frozen > 0) { this.frozen -= dt; this.speed = 0; this.acc = 0; this.accS = 0; this.braking = true; this.stoppedT += dt; this._pose(dt); return; }

    const v = this.speed, v0 = this.v0, tr = this.travel, sn = this.since;
    let a = v > v0 ? -Math.min(B_COMF, (v - v0) * 1.5) : this.aMax * (1 - Math.pow(v / v0, 4));
    if (this.gapC < Infinity) a = Math.min(a, this.idm(v, v0, Math.max(0.1, this.gapC - tr + this.vC * sn), this.vC));
    if (this.gapO < Infinity) a = Math.min(a, this.idm(v, v0, Math.max(0.1, this.gapO - tr), 0, this.kindO === 'cross' ? 1.2 : 2.8));
    if (this.gapL < Infinity) a = Math.min(a, this.idm(v, v0, Math.max(0.1, this.gapL - tr), 0));
    if (this.gapB < Infinity) a = Math.min(a, this.idm(v, v0, Math.max(0.1, this.gapB - tr), 0));
    a = clamp(a, -B_MAX, this.aMax);
    // jerk limit: gentle onset of braking and acceleration, but real emergencies are instant
    this.accS += clamp(a - this.accS, a < -4.5 ? -1e9 : -12 * dt, 4.5 * dt);
    a = this.accS;

    let nv = v + a * dt; if (nv < 0) nv = 0;
    const ds = ((v + nv) / 2) * dt;
    this.acc = a; this.speed = nv; this.s += ds; this.travel += ds; this.since += dt;
    while (this.s >= this.pieces[0].len && this.pieces.length > 1) {
      this.s -= this.pieces[0].len;
      const old = this.pieces.shift();
      if (old.role === 'lane') { this.commit = null; this.wasHeld = false; this.goAt = 0; }
    }
    this.stoppedT = nv < 0.3 ? this.stoppedT + dt : 0;
    this.braking = a < -0.7 || (nv < 0.3 && (this.gapC < 12 || this.gapO < 12 || this.gapL < 12 || this.gapB < 12));
    this._pose(dt);
  }

  // Slam on the brakes (collision, near miss) and stay put briefly.
  emergencyStop(seconds = 0.8) { this.speed = 0; this.frozen = Math.max(this.frozen, seconds); this.thinkT = 0; }
}

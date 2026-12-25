import { makeLook } from './NpcLooks.js';
import { groundHeight, surfaceOffset } from '../world/WorldData.js';
import { signalAt } from './RoadNetwork.js';
import { sidewalkOffset } from './PedNetwork.js';
import { clamp, lerpAngle } from '../utils/math.js';

// Pedestrian brain: a state machine on top of the sidewalk graph.
//   WALK   follow a sidewalk/corner edge towards a wander destination, keeping right, steering round people
//   WAIT   stand at the kerb until the walk signal allows the zebra crossing (impatient jaywalkers cross when traffic is clear)
//   CROSS  walk over the zebra, jog if the green is running out, run if a car comes
//   IDLE   stand still for a while (phone, chat)
//   WATCH  rubberneck at a player who is sprinting past
//   FLEE   run away from a car that heads at them or from a player who charges at them
//   DOWN   knocked over by a car; gets up and walks on
// Locomotion has a separate layer: velocity smoothing, social avoidance (people, the player, cars), stuck recovery.
export const PedState = Object.freeze({ WALK: 'walk', WAIT: 'wait', CROSS: 'cross', IDLE: 'idle', WATCH: 'watch', FLEE: 'flee', FIGHT: 'fight', DOWN: 'down' });
const DIMS = { radius: 0.3, height: 1.75, stepHeight: 0.4 };
const { WALK, WAIT, CROSS, IDLE, WATCH, FLEE, FIGHT, DOWN } = PedState;
export const onRoad = (x, z) => groundHeight(x, z) - surfaceOffset(x, z) < 0.05;       // carriageway (pavement is raised 0.15 m)

export class Pedestrian {
  constructor(id, rng) {
    this.id = id; this.rng = rng;
    this.walkSpeed = 1.15 + rng() * 0.5;
    this.runSpeed = 3.4 + rng() * 0.9;
    this.hurry = rng() < 0.15;
    this.lawless = rng() < 0.2 ? 0.6 + rng() * 0.4 : rng() * 0.3;
    this.skittish = rng(); this.curious = rng(); this.lat = rng();
    this.phone = rng() < 0.22;                       // looking at a phone: notices things late, avoids others less
    if (rng() < 0.1) this.walkSpeed *= 0.8;           // some people are slow
    this.arrive = 0.9 + rng() * 0.9; this.goAt = 0; this.gait = rng() * 6.28; this.crowd = 0; this.resume = WALK;
    this.look = { tint: Math.floor(rng() * 6), shirt: Math.floor(rng() * 8), anim: rng() };
    Object.assign(this.look, makeLook(Math.floor(this.look.anim * 0x7fffffff) ^ id));

    this.body = { x: 0, y: 0, z: 0, vy: 0, grounded: true };
    this.x = 0; this.y = 0; this.z = 0; this.px = 0; this.py = 0; this.pz = 0; this.yaw = rng() * 6.28; this.pyaw = this.yaw;
    this.vx = 0; this.vz = 0; this.avx = 0; this.avz = 0;
    this.state = WALK; this.edge = null; this.t = 0; this.nodeId = -1; this.pending = null; this.free = null; this.dest = null;
    this.until = 0; this.waitSince = 0; this.cooldown = 0; this.fx = 0; this.fz = 0; this.stuck = 0; this.nudge = 0; this.nudgeSign = 1;
    this.thinkT = rng() * 0.2; this.avoidT = rng() * 0.1; this.want = 0;
    this.near = false; this.alive = true; this.handle = null; this.skinned = null; this.slot = -1;
    this._sig = { state: 'red', left: 0 }; this._dx = 0; this._dz = 1;
  }

  get speed() { return Math.hypot(this.vx, this.vz); }

  // ---- placement -----------------------------------------------------------------------------------------------------
  edgePoint(e, d, out) {
    const la = clamp(d, 0, e.len);
    let off = 0, lx, lz;
    if (e.type === 'walk') { off = sidewalkOffset(e, this.lat) * Math.min(1, la / 3.5, (e.len - la) / 3.5); lx = e.inx; lz = e.inz; }
    else { off = e.type === 'cross' ? (this.lat - 0.5) * 1.4 * Math.min(1, la / 1.5, (e.len - la) / 1.5) : 0; lx = -e.uz; lz = e.ux; }
    out.x = e.x0 + e.ux * la + lx * off; out.z = e.z0 + e.uz * la + lz * off;
    return out;
  }

  spawnOnEdge(e, t, ctx) {
    const p = this.edgePoint(e, t, { x: 0, z: 0 });
    this.teleport(p.x, p.z);
    this.edge = e; this.t = t; this.state = WALK; this.free = null; this.pending = null;
    this.yaw = Math.atan2(e.ux, e.uz); this.pyaw = this.yaw; this.vx = e.ux * this.walkSpeed; this.vz = e.uz * this.walkSpeed;
    this.pickDest(ctx);
  }

  teleport(x, z) {
    const b = this.body; b.x = x; b.z = z; b.y = groundHeight(x, z); b.vy = 0; b.grounded = true;
    this.x = this.px = x; this.z = this.pz = z; this.y = this.py = b.y;
  }

  // ---- decisions (5 Hz) -----------------------------------------------------------------------------------------------
  think(ctx) {
    const t = ctx.time, road = onRoad(this.x, this.z);
    this.cooldown = Math.max(0, this.cooldown - 0.2);
    if (this.state === DOWN) {
      if (t < this.until) return;
      const pl = ctx.player;
      this.state = WALK; this.rejoin(ctx);
      if (this.grudge && pl) { this.state = FIGHT; this.cool = 0.8; this.swing = null; }               // back on their feet and still angry
      else if (this.panic && pl) this.startFlee(this.x - pl.x, this.z - pl.z, t, 6);
      this.panic = false;
      return;
    }
    if (this.state === FIGHT) {                                                                          // give up when the player leaves
      const pl = ctx.player;
      if (!pl || pl.driving || pl.down || Math.hypot(pl.x - this.x, pl.z - this.z) > 22) { this.grudge = false; this.swing = null; this.state = WALK; this.rejoin(ctx); }
      return;
    }

    // a car that is about to run me over?
    if (this.cooldown <= 0 && (road || this.state === CROSS)) {
      for (const v of ctx.vehicles) {
        const dx = this.x - v.x, dz = this.z - v.z;
        if (v.speed < 2 || dx * dx + dz * dz > 400) continue;
        const a = dx * v._hx + dz * v._hz, l = dx * v._hz - dz * v._hx;
        if (a > v.L / 2 - 0.5 && a < (this.phone ? v.speed * 0.9 + 3 : v.speed * 1.8 + 4.5) && Math.abs(l) < v.W / 2 + 1.1 && !((v.kindO === 'ped' || v.kindO === 'player') && v.acc < -0.8)) {
          const sg = Math.abs(l) < 0.15 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(l);
          this.startFlee(v._hz * sg, -v._hx * sg, t, 1.0 + this.rng() * 0.6);
          return;
        }
      }
    }

    // a fast car brushing past the kerb makes people flinch and look
    if (this.cooldown <= 0 && !road && (this.state === WALK || this.state === IDLE || this.state === WAIT)) {
      for (const v of ctx.vehicles) {
        const dx = this.x - v.x, dz = this.z - v.z;
        if (v.speed < 6 || dx * dx + dz * dz > 12) continue;
        this.resume = this.state; this.state = WATCH; this.until = t + 0.7 + this.rng() * 0.5; this.cooldown = 6;
        this.vx *= 0.3; this.vz *= 0.3; this.watchAt = { x: v.x, z: v.z };
        return;
      }
    }

    // the player
    const pl = ctx.player;
    if (pl && this.cooldown <= 0 && !road && (this.state === WALK || this.state === IDLE || this.state === WAIT)) {
      const dx = this.x - pl.x, dz = this.z - pl.z, d = Math.hypot(dx, dz);
      if (d < 10 && pl.speed > 6.2) {
        const toMe = (pl.vx * dx + pl.vz * dz) / (d * pl.speed + 1e-6);
        if (d < 6 && toMe > 0.5 && this.skittish > 0.5 && this.state !== WAIT) { this.startFlee(dx / d, dz / d, t, 1.8 + this.rng()); return; }
        if (this.curious > 0.6 && this.state !== WATCH) { this.resume = this.state; this.state = WATCH; this.watchAt = null; this.until = t + 1.5 + this.rng() * 1.5; this.cooldown = 8; return; }
      }
    }

    switch (this.state) {
      case WAIT:
        if (this.canGo(ctx)) {                                                       // the light allows it: look both ways first, then step off
          if (!this.goAt) this.goAt = t + 0.4 + this.rng() * 0.9;
          if (t >= this.goAt && this.roadClear(ctx)) { this.goAt = 0; this.edge = this.pending; this.t = 0; this.state = CROSS; }
        } else this.goAt = 0;
        break;
      case IDLE: if (t >= this.until) { if (this.edge) this.state = this.edge.type === 'cross' ? CROSS : WALK; else this.beginEdge(ctx); } break;
      case WATCH:
        if (t >= this.until) { this.state = this.resume === IDLE ? IDLE : this.edge ? (this.edge.type === 'cross' ? CROSS : WALK) : this.pending ? WAIT : WALK; if (this.state === IDLE) this.until = t + 1; }
        break;
      case FLEE: if (t >= this.until) { this.state = WALK; this.rejoin(ctx); } break;
      case WALK:                                                                     // now and then stop to look at something
        if (this.edge && this.edge.type === 'walk' && this.t > 5 && this.t < this.edge.len - 5 && this.rng() < 0.004) { this.state = IDLE; this.until = t + 3 + this.rng() * 8; }
        break;
      default: break;
    }
  }

  // Do not step off if a car that is not going to stop is close.
  roadClear(ctx) {
    const e = this.pending;
    for (const v of ctx.vehicles) {
      const dx = v.x - this.x, dz = v.z - this.z, d2 = dx * dx + dz * dz;
      if (d2 > 900 || v.speed < 4 || v.acc < -1.5) continue;
      if ((e.axis === 1 ? Math.abs(v._hx) : Math.abs(v._hz)) < 0.7) continue;
      if (dx * v._hx + dz * v._hz > 3) continue;
      if (Math.sqrt(d2) / v.speed < 2.2) return false;
    }
    return true;
  }

  // A horn (or anything loud) at (x, z): people on the road run, others turn round and look.
  startle(x, z, t) {
    if (this.state === DOWN || this.state === FLEE || this.state === FIGHT || this.cooldown > 0) return;
    const dx = this.x - x, dz = this.z - z, d = Math.hypot(dx, dz) || 1;
    if (onRoad(this.x, this.z)) this.startFlee(dx / d, dz / d, t, 0.8 + this.rng() * 0.5);
    else if (this.state === WALK || this.state === IDLE || this.state === WAIT) { this.resume = this.state; this.state = WATCH; this.until = t + 1 + this.rng(); this.cooldown = 4; this.watchAt = { x, z }; }
  }

  startFlee(dx, dz, t, seconds) {
    const l = Math.hypot(dx, dz) || 1;
    this.fx = dx / l; this.fz = dz / l; this.state = FLEE; this.until = t + seconds; this.cooldown = 2.5;
  }

  knockDown(vx, vz, t) {
    this.state = DOWN; this.until = t + 3.5; this.vx = vx * 0.3; this.vz = vz * 0.3; this.edge = null; this.free = null; this.pending = null;
  }

  rejoin(ctx) {
    const n = ctx.net.nodes[ctx.net.nearestNode(this.x, this.z)];
    this.free = { x: n.x, z: n.z, node: n.id }; this.edge = null; this.pending = null;
  }

  pickDest(ctx) {
    const nodes = ctx.net.nodes;
    for (let k = 0; k < 8; k++) {
      const n = nodes[Math.floor(this.rng() * nodes.length)];
      if (Math.hypot(n.x - this.x, n.z - this.z) > 90) { this.dest = { x: n.x, z: n.z }; return; }
    }
    this.dest = { x: 0, z: 0 };
  }

  chooseEdge(node, from, ctx) {
    const nodes = ctx.net.nodes, dx = this.dest.x, dz = this.dest.z, outs = node.out, dd = new Array(outs.length);
    let dmin = Infinity;
    for (let k = 0; k < outs.length; k++) { const n = nodes[outs[k].b]; dd[k] = Math.hypot(n.x - dx, n.z - dz); if (dd[k] < dmin) dmin = dd[k]; }
    let total = 0; const w = new Array(outs.length);
    for (let k = 0; k < outs.length; k++) {
      let x = Math.exp(-(dd[k] - dmin) / 35);
      if (from && outs[k] === from.rev) x *= 0.03;
      if (outs[k].type === 'cross') x *= 0.85;
      w[k] = x; total += x;
    }
    let r = this.rng() * total;
    for (let k = 0; k < outs.length; k++) { r -= w[k]; if (r <= 0) return outs[k]; }
    return outs[outs.length - 1];
  }

  leaveNode(ctx, from) {
    const node = ctx.net.nodes[this.nodeId];
    if (!this.dest || Math.hypot(this.x - this.dest.x, this.z - this.dest.z) < 25) this.pickDest(ctx);
    this.pending = this.chooseEdge(node, from, ctx);
    if (from && this.rng() < 0.08) { this.state = IDLE; this.until = ctx.time + 3 + this.rng() * 8; this.edge = null; return; }
    this.beginEdge(ctx);
  }

  beginEdge(ctx) {
    const e = this.pending;
    if (e.type === 'cross') { this.state = WAIT; this.waitSince = ctx.time; this.edge = null; }
    else { this.edge = e; this.t = 0; this.state = WALK; }
  }

  canGo(ctx) {
    const e = this.pending, sig = signalAt(e.ni, e.nj, e.axis, ctx.time, this._sig);
    if (sig.state === 'green' && sig.left + 4 >= e.len / 2.4) return true;       // can finish (jogging if need be) before the cross traffic gets green                    // walk phase: traffic across is red
    if (this.lawless > 0.6 && ctx.time - this.waitSince > 2.5) {                          // jaywalker: go if nothing is coming
      const tCross = e.len / 1.8 + 2;                                              // time the crossing takes, with a margin
      for (const v of ctx.vehicles) {
        const dx = v.x - this.x, dz = v.z - this.z, d2 = dx * dx + dz * dz;
        if (d2 > 8100 || v.speed < 1.5) continue;
        if ((e.axis === 1 ? Math.abs(v._hx) : Math.abs(v._hz)) < 0.7) continue;
        if ((dx * v._hx + dz * v._hz) > 3) continue;                              // already past
        if (Math.sqrt(d2) / v.speed < tCross) return false;                       // would arrive while I am on the road
      }
      return true;
    }
    return false;
  }

  // ---- locomotion (every tick) ---------------------------------------------------------------------------------------
  update(dt, ctx) {
    this.moved = (this.sx0 === undefined) ? 1 : Math.hypot(this.x - this.sx0, this.z - this.sz0) / dt;     // real displacement over the last tick, contacts included
    this.sx0 = this.x; this.sz0 = this.z;
    this.px = this.x; this.py = this.y; this.pz = this.z; this.pyaw = this.yaw;
    if ((this.thinkT -= dt) <= 0) { this.think(ctx); this.thinkT = 0.2 + this.rng() * 0.1; }
    if ((this.avoidT -= dt) <= 0) { this.computeAvoid(); this.avoidT = 0.1 + this.rng() * 0.05; }
    this.nudge = Math.max(0, this.nudge - dt);

    let dx = 0, dz = 0, sp = 0;
    switch (this.state) {
      case WALK: case CROSS:
        if (this.steer(ctx)) { dx = this._dx; dz = this._dz; sp = this.pace(ctx); }
        break;
      case FLEE: dx = this.fx; dz = this.fz; sp = this.runSpeed; break;
      case FIGHT: if (ctx.combat && ctx.player) { const m = ctx.combat.fight(this, dt, ctx.player); dx = m.dx; dz = m.dz; sp = m.speed; } break;
      default: break;
    }
    this.want = sp;
    let tvx = dx * sp, tvz = dz * sp;
    if (this.state === FIGHT) {
      if (this.staggerT > 0) { tvx = this.vx * 0.9; tvz = this.vz * 0.9; }      // knocked back by a punch
    } else if (this.state !== DOWN) {
      const k = sp > 0 ? 0.9 : 0.35;
      tvx += this.avx * Math.max(sp, 1.2) * k; tvz += this.avz * Math.max(sp, 1.2) * k;
      if (this.nudge > 0) { tvx += -dz * this.nudgeSign * 1.2; tvz += dx * this.nudgeSign * 1.2; }
      const m = Math.hypot(tvx, tvz), cap = Math.max(sp, 0.6) * 1.2;
      if (m > cap) { tvx *= cap / m; tvz *= cap / m; }
    } else { tvx = 0; tvz = 0; }
    const a = Math.min(1, (this.state === FLEE ? 12 : 7) * dt);
    this.vx += (tvx - this.vx) * a; this.vz += (tvz - this.vz) * a;
    if (sp === 0 && Math.hypot(this.vx, this.vz) < 0.05) { this.vx = 0; this.vz = 0; }

    // move
    const b = this.body, mx = this.vx * dt, mz = this.vz * dt;
    if (this.near) ctx.physics.moveCharacter(b, mx, mz, dt, DIMS);
    else { b.x += mx; b.z += mz; b.y = groundHeight(b.x, b.z); b.vy = 0; b.grounded = true; }
    this.x = b.x; this.y = b.y; this.z = b.z;

    // facing
    const spd = Math.hypot(this.vx, this.vz);
    if (this.state === WATCH) {
      const w = this.watchAt || ctx.player, tx = w ? w.x : this.x, tz = w ? w.z : this.z;
      this.yaw = lerpAngle(this.yaw, Math.atan2(tx - this.x, tz - this.z), 1 - Math.exp(-8 * dt));
    } else if (this.state === FIGHT && ctx.player) this.yaw = lerpAngle(this.yaw, Math.atan2(ctx.player.x - this.x, ctx.player.z - this.z), 1 - Math.exp(-12 * dt));
    else if (this.state === WAIT && this.goAt && this.pending) this.yaw = lerpAngle(this.yaw, Math.atan2(this.pending.ux, this.pending.uz) + 0.9 * Math.sin(ctx.time * 4 + this.gait), 1 - Math.exp(-6 * dt));      // glancing up and down the street
    else if (spd > 0.25) this.yaw = lerpAngle(this.yaw, Math.atan2(this.vx, this.vz), 1 - Math.exp(-10 * dt));

    // stuck recovery: slide round whatever blocks the way, as a last resort hop forward along the path
    if ((this.state === WALK || this.state === CROSS) && sp > 0.4) {
      if (this.moved < this.lwant * 0.2) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2);
      if (this.stuck > 1.2 && this.nudge <= 0) { this.nudge = 0.8; this.nudgeSign = this.rng() < 0.5 ? -1 : 1; }
      if (this.stuck > 4 && this.edge) {
        const p = this.edgePoint(this.edge, Math.min(this.edge.len, this.t + 2), { x: 0, z: 0 });
        this.teleport(p.x, p.z); this.stuck = 0;
      }
    } else this.stuck = 0;
    this.lwant = sp;
  }

  pace(ctx) {
    let sp = this.hurry ? Math.max(this.walkSpeed, this.runSpeed * 0.5) : this.walkSpeed;
    sp *= 1 + 0.07 * Math.sin(ctx.time * 0.6 + this.gait);                       // pace drifts
    if (this.phone) sp *= 0.85;
    sp *= 1 - Math.min(0.35, 0.12 * this.crowd);                                   // slow down in a crowd
    if (this.state === CROSS && this.edge) {
      const sig = signalAt(this.edge.ni, this.edge.nj, this.edge.axis, ctx.time, this._sig);
      if (sig.state !== 'green' || sig.left + 4 < (this.edge.len - this.t) / sp) sp = Math.max(sp, 2.4);   // the walk phase is running out: hurry
    }
    return sp;
  }

  // Sets (_dx, _dz) towards the next point of the current edge. Returns false when there is nothing to follow (or an edge was completed).
  steer(ctx) {
    if (this.free) {
      const f = this.free, dx = f.x - this.x, dz = f.z - this.z, d = Math.hypot(dx, dz);
      if (d < 1) { this.free = null; this.nodeId = f.node; this.leaveNode(ctx, null); return false; }
      this._dx = dx / d; this._dz = dz / d; return true;
    }
    const e = this.edge;
    if (!e) return false;
    const proj = (this.x - e.x0) * e.ux + (this.z - e.z0) * e.uz;
    if (proj > this.t) this.t = proj;
    if (this.t >= e.len - 0.5 || Math.hypot(this.x - e.x1, this.z - e.z1) < Math.min(this.arrive, e.len / 3)) {
      this.nodeId = e.b; this.edge = null; this.state = WALK; this.leaveNode(ctx, e);
      return false;
    }
    const p = this.edgePoint(e, this.t + 1.0, this._tmp || (this._tmp = { x: 0, z: 0 })), dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz) || 1;
    this._dx = dx / d; this._dz = dz / d;
    return true;
  }

  // Social avoidance: other people, the player (keep right when passing), cars close by.
  computeAvoid() {
    const ctx = this.ctx; let ax = 0, az = 0;
    if (!ctx) return;
    const sp = Math.hypot(this.vx, this.vz), hx = sp > 0.2 ? this.vx / sp : Math.sin(this.yaw), hz = sp > 0.2 ? this.vz / sp : Math.cos(this.yaw);
    const rx = -hz, rz = hx;                                                     // right-hand side of the heading
    const push = (ox, oz, rad) => {
      const dx = this.x - ox, dz = this.z - oz;
      if (dx > rad || dx < -rad || dz > rad || dz < -rad) return;
      const d = Math.hypot(dx, dz);
      if (d >= rad || d < 1e-4) return;
      const k = (rad - d) / rad;
      ax += (dx / d) * k; az += (dz / d) * k;
      if ((ox - this.x) * hx + (oz - this.z) * hz > 0) { ax += rx * 0.6 * k; az += rz * 0.6 * k; }         // it is ahead: pass on the right
    };
    // anticipation: where will we be at closest approach? if too close, step aside early (to the side with more room)
    const attention = this.phone ? 0.4 : 1;
    const predict = (ox, oz, ovx, ovz) => {
      const rxp = ox - this.x, rzp = oz - this.z, wx = ovx - this.vx, wz = ovz - this.vz, w2 = wx * wx + wz * wz;
      if (w2 < 0.04 || rxp * rxp + rzp * rzp > 36) return;
      const tc = Math.max(0, Math.min(2.2, -(rxp * wx + rzp * wz) / w2)), mx = rxp + wx * tc, mz = rzp + wz * tc, miss = Math.hypot(mx, mz);
      if (miss >= 1.0) return;
      const side = hx * mz - hz * mx;                                             // > 0: it passes on my right, so I move left
      const k = (1 - miss) * (1 - tc / 2.2) * attention * 0.9, sgn = side > 0 ? -1 : 1;
      ax += rx * sgn * k; az += rz * sgn * k;
      if (tc < 0.8 && miss < 0.5) this.crowd += 1;                                // head-on: slow down a bit
    };
    this.crowd = 0;
    for (const p of ctx.peds) if (p !== this && p.state !== DOWN) { push(p.x, p.z, 1.5 * (this.phone ? 0.7 : 1)); predict(p.x, p.z, p.vx, p.vz); }
    if (ctx.player) { push(ctx.player.x, ctx.player.z, 1.4); predict(ctx.player.x, ctx.player.z, ctx.player.vx, ctx.player.vz); }
    if (this.state !== FLEE) for (const v of ctx.vehicles) {                      // cars give way to people on the zebra, so only stopped cars are steered round there
      if (this.state === CROSS && v.speed > 1.5) continue;
      const dx = v.x - this.x, dz = v.z - this.z; if (dx * dx + dz * dz < 36) push(v.x, v.z, this.state === CROSS ? 2.2 : 3.2);
    }
    this.avx = ax; this.avz = az;
  }
}

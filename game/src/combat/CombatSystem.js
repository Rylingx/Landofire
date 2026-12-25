import { PedState } from '../ai/PedestrianAI.js';
import { clamp, lerpAngle, wrapAngle } from '../utils/math.js';
import { CONFIG } from '../../config/game.config.js';

// Fist fighting between the player and pedestrians. Player: quick punches that chain into a combo, a heavy punch
// that knocks down, and a block. Pedestrians who are hit either run away or fight back. Engine independent.
const { FIGHT, FLEE, DOWN, WATCH, WALK, IDLE, WAIT, CROSS } = PedState;

// How a pedestrian takes it, fixed for each person: below `fighterShare` they stand their ground.
export const temperOf = (p) => (((p.look.anim * 97.13 + p.id * 0.6180339) % 1) + 1) % 1;
export const isFighter = (p, cfg = CONFIG.combat) => temperOf(p) < cfg.fighterShare;

export class CombatSystem {
  constructor({ npc, input, player, stats, bus = null, cfg = CONFIG.combat }) {
    Object.assign(this, { npc, input, player, stats, bus, cfg });
    this.stamina = cfg.stamina;
    this.attack = null;        // { kind, hand, t, done }
    this.combo = 0; this.comboLeft = 0; this.queued = null;
    this.blocking = false;
    this.dodgeT = 0; this.blockAge = 9; this.counterLeft = 0; this.slow = null;   // slow: [seconds, speed], read by Game
    this.hurtT = 0; this.readyLeft = 0;      // readyLeft: fists stay up this long after the last exchange
    this.target = null; this.targetLeft = 0;
    npc.ctx.combat = this;
  }

  // Someone is close and fighting: the jump button becomes a dodge.
  get engaged() {
    const b = this.player.body;
    return this.npc.peds.some((p) => p.state === FIGHT && (p.x - b.x) ** 2 + (p.z - b.z) ** 2 < 16);
  }

  _dodge() {
    const c = this.cfg.dodge, m = this.input.move, pl = this.player;
    this.stamina -= c.cost; this.dodgeT = c.time; this.attack = null; this.queued = null;
    let x = -Math.sin(pl.yaw), z = -Math.cos(pl.yaw);                   // no direction held: step back
    if (Math.hypot(m.x, m.y) > 0.3) {                                    // otherwise where the stick points, seen from the camera
      const s = Math.sin(pl.cameraYaw), co = Math.cos(pl.cameraYaw), l = Math.hypot(m.x, m.y);
      x = (m.x * co - m.y * s) / l; z = (-m.x * s - m.y * co) / l;
    }
    pl.dodge = { x: x * c.speed, z: z * c.speed };
    this.readyLeft = this.cfg.readySec;
    this.bus?.emit('combat:dodge', {});
  }

  // ---- the player ----------------------------------------------------------------------------------------------------
  update(dt, available) {
    const input = this.input, c = this.cfg;
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.comboLeft = Math.max(0, this.comboLeft - dt);
    this.readyLeft = Math.max(0, this.readyLeft - dt);
    this.targetLeft = Math.max(0, this.targetLeft - dt);
    if (this.targetLeft <= 0 || (this.target && !this.target.alive)) this.target = null;
    if (!available) { this.attack = null; this.queued = null; this.blocking = false; this.readyLeft = 0; this.dodgeT = 0; this.player.fighting = false; this.player.dodge = null; return; }

    this.counterLeft = Math.max(0, this.counterLeft - dt);
    if (this.dodgeT > 0 && (this.dodgeT -= dt) <= 0) { this.dodgeT = 0; this.player.dodge = null; }
    if (input.wasPressed('jump') && !this.dodgeT && this.player.body.grounded && this.engaged) {
      input.consume('jump');
      if (this.stamina >= this.cfg.dodge.cost) this._dodge();
    }
    const wasBlocking = this.blocking;
    this.blocking = !!input.buttons.block && this.player.body.grounded && !this.attack;
    this.blockAge = this.blocking ? (wasBlocking ? this.blockAge + dt : 0) : 9;
    if (this.blocking && this.target) this._face(dt, 1.6);
    if (!this.attack && !this.blocking) this.stamina = Math.min(c.stamina, this.stamina + c.regen * dt);
    if (input.wasPressed('punch')) this.queued = 'light';
    if (input.wasPressed('heavy')) this.queued = 'heavy';
    if (input.wasPressed('kick')) this.queued = 'kick';
    if (this.queued && !this.attack && !this.blocking && this.player.body.grounded) this._start(this.queued);

    const a = this.attack;
    if (a) {
      const m = c.moves[a.kind];
      a.t += dt;
      this._face(dt, m.reach);
      if (!a.done && a.t >= m.hit) { a.done = true; this._strike(m, a.kind); }
      if (a.t >= m.time) this.attack = null;
    }
    if (this.attack || this.blocking || this.dodgeT) this.readyLeft = c.readySec;
    this.player.fighting = !!this.attack || this.blocking || this.dodgeT > 0;       // the controller slows down while this is set
  }

  _start(type) {
    const c = this.cfg;
    this.queued = null;
    let kind = type;
    if (type === 'light') {
      this.combo = this.comboLeft > 0 ? (this.combo + 1) % 3 : 0;
      kind = ['jab', 'cross', 'hook'][this.combo];
    } else this.combo = 2;                                       // after a heavy or a kick the chain starts over
    const m = c.moves[kind];
    if (this.stamina < m.cost * 0.5) return;                    // out of breath
    this.stamina = Math.max(0, this.stamina - m.cost);
    this.attack = { kind, hand: kind === 'jab' || kind === 'hook' ? 'Left' : 'Right', t: 0, done: false };
    this.comboLeft = m.time + c.comboWindow;
    this.bus?.emit('combat:swing', { kind });
  }

  // Nearest pedestrian who can be hit, in front of the player (or right next to them).
  _pick(reach, arc) {
    const b = this.player.body;
    let best = null, score = Infinity;
    for (const p of this.npc.peds) {
      if (p.dead || p.doll || p.state === DOWN) continue;
      const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz);
      if (d > reach || Math.abs((p.y ?? 0) - b.y) > 1.2) continue;
      const off = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.player.yaw));
      if (off > arc && d > 0.8) continue;
      const s = d + off * 0.6 - (p.state === FIGHT ? 0.4 : 0);
      if (s < score) { score = s; best = p; }
    }
    return best;
  }

  _face(dt, reach) {
    const p = this._pick(reach + 0.8, 1.9);
    if (!p) return;
    const b = this.player.body;
    this.player.yaw = lerpAngle(this.player.yaw, Math.atan2(p.x - b.x, p.z - b.z), 1 - Math.exp(-18 * dt));
  }

  _strike(m, kind) {
    const p = this._pick(m.reach, 1.1);
    if (!p) return;
    const b = this.player.body, dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
    const blocked = p.blockT > 0 && kind !== 'heavy' && kind !== 'kick';
    const bonus = this.counterLeft > 0 ? this.cfg.parry.counterBonus : 1;
    this.counterLeft = 0;
    p.hp = (p.hp ?? 100) - m.damage * bonus * (blocked ? 0.25 : 1);
    if (!blocked && (kind === 'heavy' || kind === 'kick' || kind === 'hook')) this.slow = this.cfg.slowMo.heavy;
    this.target = p; this.targetLeft = 6; this.readyLeft = this.cfg.readySec;
    this._provoke(p);
    this._alarm(p);
    this.bus?.emit('combat:hit', { by: 'player', kind, blocked, x: p.x, z: p.z });
    if (p.hp <= 0) return this._knockOut(p, nx, nz);
    if (blocked) { p.vx = nx * 1.2; p.vz = nz * 1.2; return; }
    p.swing = null; p.blockT = 0; p.staggerT = m.stagger; p.cool = Math.max(p.cool ?? 0, m.stagger + 0.15);
    p.vx = nx * m.push; p.vz = nz * m.push;
    if (m.knockDown) this.npc.knock(p, nx * m.knockDown, nz * m.knockDown, this.npc.time);
  }

  _provoke(p) {
    if (p.state === WALK || p.state === IDLE || p.state === WAIT || p.state === CROSS || p.state === WATCH || p.state === FLEE || p.state === FIGHT) {
      const stays = isFighter(p, this.cfg) && (p.hp > 30 || temperOf(p) < this.cfg.fighterShare * 0.5);
      p.grudge = stays; p.panic = !stays;
      if (stays) { if (p.state !== FIGHT) { this._join(p); p.cool = 0.7; } }
      else this._scare(p, 7);
    }
  }

  _join(p) {
    p.grudge = true; p.panic = false; p.state = FIGHT; p.cool = 0.8 + p.rng(); p.swing = null; p.strafe = p.rng() < 0.5 ? -1 : 1;
  }

  _scare(p, seconds) {
    const b = this.player.body;
    p.swing = null; p.blockT = 0; p.edge = null; p.pending = null; p.free = null;
    p.startFlee(p.x - b.x, p.z - b.z, this.npc.time, seconds);
  }

  // Bystanders: some run, the rest stop and stare.
  _alarm(victim) {
    for (const q of this.npc.peds) {
      if (q === victim || q.dead || q.doll || (q.state !== WALK && q.state !== IDLE && q.state !== WAIT)) continue;
      if ((q.x - victim.x) ** 2 + (q.z - victim.z) ** 2 > this.cfg.alarmRadius ** 2) continue;
      const near = (q.x - victim.x) ** 2 + (q.z - victim.z) ** 2 < 49;
      const fighters = this.npc.peds.filter((o) => o.state === FIGHT || (o.grudge && o.doll)).length;
      if (near && isFighter(q, this.cfg) && fighters < this.cfg.groupSize && q.rng() < this.cfg.joinChance) this._join(q);
      else if (temperOf(q) > 0.6) this._scare(q, 3 + q.rng() * 2);
      else { q.resume = q.state; q.state = WATCH; q.watchAt = null; q.until = this.npc.time + 2 + q.rng() * 3; q.cooldown = 4; }
    }
  }

  _knockOut(p, nx, nz) {
    p.hp = 0; p.grudge = false; p.panic = true; p.swing = null; p.blockT = 0;
    this.npc.knock(p, nx * 4.8, nz * 4.8, this.npc.time);
    p.koAt = this.npc.time; p.koUntil = this.npc.time + this.cfg.knockOutSec;
    this.slow = this.cfg.slowMo.ko;
    this.bus?.emit('combat:ko', { id: p.id });
  }

  // ---- pedestrians -----------------------------------------------------------------------------------------------------
  // Called every tick for a pedestrian in the FIGHT state. Returns the wanted direction and speed.
  fight(p, dt, pl) {
    const out = { dx: 0, dz: 0, speed: 0 };
    p.staggerT = Math.max(0, (p.staggerT ?? 0) - dt);
    p.blockT = Math.max(0, (p.blockT ?? 0) - dt);
    p.cool = Math.max(0, (p.cool ?? 0) - dt);
    const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
    if (p.staggerT > 0) return out;

    if (p.swing) {
      const s = p.swing;
      s.t += dt;
      if (!s.done && s.t >= this.cfg.npc.hit) { s.done = true; this._npcStrike(p, pl); }
      if (s.t >= this.cfg.npc.time) { p.swing = null; p.cool = this.cfg.npc.pause[0] + p.rng() * (this.cfg.npc.pause[1] - this.cfg.npc.pause[0]); }
      return out;
    }

    if (d > 1.35) return { dx: nx, dz: nz, speed: d > 3 ? p.runSpeed : p.walkSpeed * 1.2 };
    if (d < 0.8) return { dx: -nx, dz: -nz, speed: 1 };

    // in range: swing, cover up when the player swings, or circle
    if (this.attack && !this.attack.done && p.blockT <= 0 && p.rng() < this.cfg.npc.blockChance * dt * 8) p.blockT = 0.55;
    const busy = this.npc.peds.filter((q) => q !== p && q.swing).length;      // never more than two swinging at once
    if (p.cool <= 0 && p.blockT <= 0 && busy < 2) {
      const r = p.rng();
      p.swing = { kind: r < 0.55 ? 'cross' : r < 0.8 ? 'hook' : 'kick', hand: p.rng() < 0.5 ? 'Left' : 'Right', t: 0, done: false };
      return out;
    }
    if (p.rng() < 0.6 * dt) p.strafe = -(p.strafe ?? 1);
    return { dx: -nz * (p.strafe ?? 1), dz: nx * (p.strafe ?? 1), speed: 0.7 };
  }

  _npcStrike(p, pl) {
    const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz);
    if (d > this.cfg.npc.reach || pl.driving || pl.down || this.stats.dead || this.dodgeT > 0) return;       // stepped out of the way
    const facingThem = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - this.player.yaw)) < 1.4;
    const blocked = this.blocking && facingThem;
    if (blocked && this.blockAge <= this.cfg.parry.window) {                             // perfect block: they reel, you counter
      p.swing = null; p.staggerT = this.cfg.parry.stun; p.cool = this.cfg.parry.stun + 0.3; p.vx = -dx / (d || 1) * -1.5; p.vz = -dz / (d || 1) * -1.5;
      this.counterLeft = this.cfg.parry.counterSec; this.target = p; this.targetLeft = 6;
      this.bus?.emit('combat:parry', {});
      return;
    }
    const power = this.cfg.npc.damage[0] + temperOf(p) * (this.cfg.npc.damage[1] - this.cfg.npc.damage[0]) / this.cfg.fighterShare;
    if (blocked) this.stamina = Math.max(0, this.stamina - 9);
    else { this.hurtT = 0.3; if (this.attack && this.attack.kind !== 'heavy' && !this.attack.done) this.attack = null; }
    this.stats.damage(blocked && this.stamina > 0 ? 1 : power);
    this.target = p; this.targetLeft = 6; this.readyLeft = this.cfg.readySec;
    this.bus?.emit('combat:hit', { by: 'npc', kind: p.swing?.kind, blocked, x: pl.x, z: pl.z });
  }

  // ---- what the renderer draws -------------------------------------------------------------------------------------------
  get playerAnim() {
    if (!this.readyLeft && !this.hurtT) return null;
    const a = this.attack, m = a && this.cfg.moves[a.kind];
    return { attack: a ? { hand: a.hand, kind: a.kind, p: clamp(a.t / m.time, 0, 1), hitAt: m.hit / m.time } : null, block: this.blocking, hurt: this.hurtT / 0.3 };
  }

  pedAnim(p) {
    if (p.state !== FIGHT) return null;
    const s = p.swing, c = this.cfg.npc;
    return { attack: s ? { hand: s.hand, kind: s.kind, p: clamp(s.t / c.time, 0, 1), hitAt: c.hit / c.time } : null, block: p.blockT > 0, hurt: Math.min(1, (p.staggerT ?? 0) / 0.3) };
  }
}

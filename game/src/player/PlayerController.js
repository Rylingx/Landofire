import { CONFIG } from '../../config/game.config.js';
import { damp, lerpAngle, clamp } from '../utils/math.js';

// Character state machine + movement. Camera-relative input, acceleration, gravity,
// jump, sprint, slopes/steps through PhysicsEngine.moveCharacter. Engine independent.
export const PlayerState = Object.freeze({ IDLE: 'idle', WALK: 'walk', RUN: 'run', SPRINT: 'sprint', JUMP: 'jump', FALL: 'fall', LAND: 'land' });

export class PlayerController {
  constructor({ physics, input, spawn = [0, 0, 0], cfg = CONFIG.player }) {
    this.physics = physics; this.input = input; this.cfg = cfg;
    this.body = { x: spawn[0], y: spawn[1], z: spawn[2], vy: 0, grounded: true };
    this.vx = 0; this.vz = 0;
    this.yaw = 0;               // facing angle (model heading)
    this.state = PlayerState.IDLE;
    this.landTimer = 0; this.coyote = 0; this.jumpBuffer = 0;
    this.prev = { x: spawn[0], y: spawn[1], z: spawn[2], yaw: 0 };
    this.cameraYaw = 0;         // set by camera controller each frame
  }

  get speed() { return Math.hypot(this.vx, this.vz); }

  update(dt) {
    const { body, cfg, input } = this;
    this.prev.x = body.x; this.prev.y = body.y; this.prev.z = body.z; this.prev.yaw = this.yaw;
    const wasGrounded = body.grounded;

    // camera-relative wish direction
    const mx = input.move.x, my = input.move.y, mag = Math.min(1, Math.hypot(mx, my));
    const sy = Math.sin(this.cameraYaw), cy = Math.cos(this.cameraYaw);
    const wx = (mx * cy - my * sy), wz = (-mx * sy - my * cy);   // forward = -Z rotated by camera yaw
    const wl = Math.hypot(wx, wz) || 1;
    let target = 0;
    if (mag > 0.05) target = input.buttons.sprint ? cfg.sprintSpeed : mag > 0.6 ? cfg.runSpeed : cfg.walkSpeed * (0.5 + mag);
    if (this.hurt > 0) { this.hurt -= dt; target = Math.min(target, cfg.runSpeed * 0.6); }   // limping after a bad fall
    if (this.fighting) target = Math.min(target, cfg.walkSpeed * 0.8);                  // planted while punching or blocking
    this.crouching = !!input.buttons.crouch && body.grounded && !this.fighting;
    if (this.crouching) target = Math.min(target, cfg.walkSpeed * 0.7);
    const tvx = (wx / wl) * target, tvz = (wz / wl) * target;
    // momentum: speed and heading change separately, the way a heavy body does
    let v = this.speed, dir = v > 0.05 ? Math.atan2(this.vx, this.vz) : null;
    const want = target > 0 ? Math.atan2(tvx, tvz) : null;
    const grip = body.grounded ? 1 : cfg.airControl * 0.4;
    let goal = target;
    if (want !== null) {
      if (dir === null) dir = want;
      const diff = Math.atan2(Math.sin(want - dir), Math.cos(want - dir));
      if (Math.abs(diff) > 2.3 && v > 2.5 && body.grounded) goal = 0;               // reversal: plant the feet, brake first
      else {
        const max = (13 - Math.min(v, cfg.sprintSpeed) * 1.1) * grip * dt;          // the faster, the wider the turn
        dir += Math.max(-max, Math.min(max, diff));
        if (v <= 0.6 && body.grounded) dir = want;
      }
    }
    if (body.grounded || target > 0) {
      const rate = goal > v ? (v < cfg.runSpeed ? 11 : 4.5) : (goal > 0 ? 9 : 14);  // quick start, slow build into sprint, short skid to stop
      const step = rate * grip * dt;
      v += Math.max(-step, Math.min(step, goal - v));
    }
    this.vx = Math.sin(dir ?? 0) * v; this.vz = Math.cos(dir ?? 0) * v;

    if (this.dodge) { this.vx = this.dodge.x; this.vz = this.dodge.z; }

    // facing (a fighter keeps facing the opponent)
    if (this.speed > 0.4 && !this.fighting) this.yaw = lerpAngle(this.yaw, Math.atan2(this.vx, this.vz), 1 - Math.exp(-11 * dt));

    // jump with buffering and coyote time
    this.coyote = body.grounded ? 0.1 : Math.max(0, this.coyote - dt);
    this.jumpBuffer = input.wasPressed('jump') ? 0.12 : Math.max(0, this.jumpBuffer - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      body.vy = cfg.jumpSpeed; body.grounded = false; this.coyote = 0; this.jumpBuffer = 0;
    }

    const fallSpeed = Math.max(0, -body.vy);
    this.physics.moveCharacter(body, this.vx * dt, this.vz * dt, dt, { radius: cfg.radius, height: cfg.height, stepHeight: cfg.stepHeight });

    // if movement was blocked, bleed the velocity so we do not "run in place" at full speed
    const moved = Math.hypot(body.x - this.prev.x, body.z - this.prev.z) / dt;
    this.crash = null;
    if (moved < this.speed * 0.4 && this.speed > 6.5) {                  // ran flat into something at sprint
      this.crash = { vx: this.vx, vz: this.vz }; this.vx = this.vz = 0;
    } else if (target > 0 && moved < this.speed * 0.4) { this.vx *= 0.8; this.vz *= 0.8; }

    // state machine
    if (!wasGrounded && body.grounded) {
      this.state = PlayerState.LAND; this.landTimer = 0.18;
      const keep = 1 - Math.min(0.5, Math.max(0, fallSpeed - 6) * 0.08);   // a heavy landing eats momentum
      this.vx *= keep; this.vz *= keep;
    }
    else if (!body.grounded) this.state = body.vy > 0.5 ? PlayerState.JUMP : PlayerState.FALL;
    else if (this.landTimer > 0) { this.landTimer -= dt; this.state = PlayerState.LAND; }
    else if (this.speed < 0.3) this.state = PlayerState.IDLE;
    else if (this.speed < cfg.walkSpeed * 1.4) this.state = PlayerState.WALK;
    else if (this.speed < cfg.runSpeed * 1.25) this.state = PlayerState.RUN;
    else this.state = PlayerState.SPRINT;

    if (body.y < -50) this.respawn();
  }

  respawn(pos = [0, 2, 0]) { Object.assign(this.body, { x: pos[0], y: pos[1], z: pos[2], vy: 0, grounded: false }); this.vx = this.vz = 0; }

  // render-time interpolated pose
  getPose(alpha) {
    const b = this.body, p = this.prev;
    return {
      x: p.x + (b.x - p.x) * alpha, y: p.y + (b.y - p.y) * alpha, z: p.z + (b.z - p.z) * alpha,
      yaw: lerpAngle(p.yaw, this.yaw, alpha)
    };
  }
}
export { damp, clamp };

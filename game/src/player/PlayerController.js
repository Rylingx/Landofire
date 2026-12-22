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
    const tvx = (wx / wl) * target, tvz = (wz / wl) * target;
    const control = body.grounded ? 1 : cfg.airControl;
    const rate = cfg.acceleration * control;
    const k = 1 - Math.exp(-rate * dt * (target > 0 ? 0.35 : 0.5));
    this.vx += (tvx - this.vx) * k; this.vz += (tvz - this.vz) * k;
    if (target === 0 && this.speed < 0.05) { this.vx = 0; this.vz = 0; }

    // facing
    if (this.speed > 0.4) this.yaw = lerpAngle(this.yaw, Math.atan2(this.vx, this.vz), 1 - Math.exp(-14 * dt));

    // jump with buffering and coyote time
    this.coyote = body.grounded ? 0.1 : Math.max(0, this.coyote - dt);
    this.jumpBuffer = input.wasPressed('jump') ? 0.12 : Math.max(0, this.jumpBuffer - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      body.vy = cfg.jumpSpeed; body.grounded = false; this.coyote = 0; this.jumpBuffer = 0;
    }

    this.physics.moveCharacter(body, this.vx * dt, this.vz * dt, dt, { radius: cfg.radius, height: cfg.height, stepHeight: cfg.stepHeight });

    // if movement was blocked, bleed the velocity so we do not "run in place" at full speed
    const moved = Math.hypot(body.x - this.prev.x, body.z - this.prev.z) / dt;
    if (target > 0 && moved < this.speed * 0.4) { this.vx *= 0.8; this.vz *= 0.8; }

    // state machine
    if (!wasGrounded && body.grounded) { this.state = PlayerState.LAND; this.landTimer = 0.18; }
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

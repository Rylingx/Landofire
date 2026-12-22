import { CONFIG } from '../../config/game.config.js';
import { clamp, damp, wrapAngle } from '../utils/math.js';

// Third-person chase camera: over-the-shoulder orbit, smoothed pivot, sprint pull-back and wider FOV, gentle
// re-centring behind a moving player, landing dip / hit shake, and collision that never lags behind a wall.
export class ThirdPersonCamera {
  constructor({ physics, cfg = CONFIG.camera }) {
    this.physics = physics; this.cfg = cfg;
    this.yaw = 0; this.pitch = 0.35;
    this.distance = cfg.distance;
    this.fov = cfg.fov;
    this.position = [0, 5, 8]; this.target = [0, 1.5, 0];
    this.idle = 10;            // seconds since the player last moved the camera
    this.dip = 0; this.shake = 0; this._t = 0;
    this._pivot = null;
  }

  applyLook(dx, dy) {
    if (dx || dy) this.idle = 0;
    this.yaw -= dx;
    this.pitch = clamp(this.pitch + dy, this.cfg.minPitch, this.cfg.maxPitch);
  }

  land(impact) { this.dip = Math.min(0.35, Math.max(this.dip, impact * 0.025)); }
  hit(strength) { this.shake = Math.min(0.3, Math.max(this.shake, strength * 0.02)); }

  // Free distance from `from` along `dir`, probing with a few parallel rays so walls do not cut into the view.
  _clearance(from, dir, want) {
    const r = 0.22, sx = Math.cos(this.yaw) * r, sz = -Math.sin(this.yaw) * r;
    let free = want;
    for (const [ox, oy, oz] of [[0, 0, 0], [sx, 0, sz], [-sx, 0, -sz], [0, r, 0]]) {
      const hit = this.physics.raycast([from[0] + ox, from[1] + oy, from[2] + oz], dir, want + 0.3);
      if (hit) free = Math.min(free, hit.distance - 0.3);
    }
    return free;
  }

  update(pose, dt, { speed = 0, heading = null, override = null } = {}) {
    const c = override ? { ...this.cfg, ...override } : this.cfg;
    this._t += dt; this.idle += dt;
    const sprint = clamp((speed - c.sprintFrom) / 2, 0, 1);

    // swing back behind the player when the camera has been left alone; never when running toward the camera
    if (heading !== null && speed > 1.5 && this.idle > c.recentreDelay) {
      const diff = wrapAngle(heading + Math.PI - this.yaw);
      if (Math.abs(diff) < 2.3) this.yaw += diff * (1 - Math.exp(-c.recentreRate * dt));
    }

    const head = [pose.x, pose.y + c.height, pose.z];
    if (!this._pivot || Math.hypot(head[0] - this._pivot[0], head[2] - this._pivot[2]) > 8) this._pivot = [...head];
    else for (let i = 0; i < 3; i++) this._pivot[i] = damp(this._pivot[i], head[i], i === 1 ? c.smoothing : c.smoothing * 2, dt);

    // shoulder offset, itself collision checked
    const right = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    let side = c.shoulder;
    const wall = this.physics.raycast(this._pivot, right, side + 0.3);
    if (wall) side = Math.max(0, wall.distance - 0.3);
    const pivot = [this._pivot[0] + right[0] * side, this._pivot[1] - this.dip, this._pivot[2] + right[2] * side];

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = [Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp];   // from pivot to camera
    const want = c.distance + c.sprintDistance * sprint;
    const free = Math.max(c.minDistance, this._clearance(pivot, dir, want));
    // snap in immediately when blocked, ease out when free
    this.distance = free < this.distance ? free : damp(this.distance, free, 6, dt);

    const cam = [pivot[0] + dir[0] * this.distance, pivot[1] + dir[1] * this.distance, pivot[2] + dir[2] * this.distance];
    if (this.shake > 0.002) {
      cam[0] += Math.sin(this._t * 57) * this.shake * right[0]; cam[2] += Math.sin(this._t * 57) * this.shake * right[2];
      cam[1] += Math.sin(this._t * 71) * this.shake;
    }
    const g = this.physics.getGroundHeight(cam[0], cam[2]) + 0.25;
    if (cam[1] < g) cam[1] = g;

    this.dip = damp(this.dip, 0, 7, dt); this.shake = damp(this.shake, 0, 6, dt);
    this.fov = damp(this.fov, c.fov + c.sprintFov * sprint, 5, dt);
    this.position = cam; this.target = pivot;
    return { position: this.position, target: this.target, fov: this.fov };
  }
}

// Verlet active ragdoll in the spirit of Euphoria: stagger, brace, fall, settle, get up.
export const BONES = ['Hips','Chest','Head','LeftUpperArm','LeftForearm','LeftHand','RightUpperArm','RightForearm','RightHand','LeftUpperLeg','LeftLowerLeg','LeftFoot','RightUpperLeg','RightLowerLeg','RightFoot'];
const STICKS = [[0,1],[1,2],[1,3],[3,4],[4,5],[1,6],[6,7],[7,8],[0,9],[9,10],[10,11],[0,12],[12,13],[13,14],[3,6],[9,12],[0,3],[0,6],[1,9],[1,12]];
// [a, b, k]: never closer than k * starting distance, so joints cannot fold through themselves
const LIMITS = [[3,5,.45],[6,8,.45],[9,11,.6],[12,14,.6],[0,2,.95],[1,10,.72],[1,13,.72],[2,3,.8],[2,6,.8],[10,13,.5]];
const ST = [[0,.95],[0,1.3],[0,1.68],[.25,1.42],[.3,1.12],[.32,.85],[-.25,1.42],[-.3,1.12],[-.32,.85],[.11,.88],[.11,.48],[.11,.08],[-.11,.88],[-.11,.48],[-.11,.08]];
export const standing = (x, y, z, yaw) => Object.fromEntries(BONES.map((n, i) => [n, [x + Math.cos(yaw) * ST[i][0], y + ST[i][1], z - Math.sin(yaw) * ST[i][0]]]));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// kg per joint (~78 kg body): heavy torso drags the light limbs, not the other way round
const MASS = [16,20,5,2.5,1.7,.6,2.5,1.7,.6,8,3.8,1.3,8,3.8,1.3];
const G = 9.81, SUB = 4;
// cross braces: ribcage and pelvis behave as one solid block
const BRACE = [[3,9],[6,12],[3,12],[6,9]];
// muscle tone [a, b, stiffness]: the body resists folding, but gives under a hard hit
const TONE = [[0,2,.06],[9,11,.012],[12,14,.012],[3,5,.006],[6,8,.006],[1,10,.008],[1,13,.008]];

// a tap makes you stumble, only a real hit throws you
export const carImpulse = (v) => (v < 7 ? v * .6 : 4.2 + (v - 7) * 1.3);

export class Ragdoll {
  constructor(physics, pose, vx, vz) {
    this.ph = physics; this.t = 0; this.still = 0; this.rise = 0; this.done = false;
    this.p = BONES.map((n, i) => { const [x, y, z] = pose[n]; return { x, y, z, px: x, py: y, pz: z, w: 1 / MASS[i] }; });
    const sx = pose.LeftUpperArm[0] - pose.RightUpperArm[0], sz = pose.LeftUpperArm[2] - pose.RightUpperArm[2];
    const yaw = Math.atan2(-sz, sx); this.fx = Math.sin(yaw); this.fz = Math.cos(yaw);
    const up = standing(0, 0, 0, yaw); this.rest = BONES.map((n) => [up[n][0], up[n][1], up[n][2]]);
    this.s = STICKS.map(([a, b]) => [a, b, dist(this.p[a], this.p[b])]);
    this.lim = LIMITS.map(([a, b, k]) => [a, b, dist(this.p[a], this.p[b]) * k]);
    this.br = BRACE.map(([a, b]) => [a, b, dist(this.p[a], this.p[b])]);
    this.tone = TONE.map(([a, b, k]) => [a, b, dist(this.p[a], this.p[b]), k]);
    this.hit(vx, vz);
  }
  // bumper height: legs get swept, the torso lags and rolls over the hood
  hit(vx, vz) {
    let sp = Math.hypot(vx, vz); if (sp > 18) { vx *= 18 / sp; vz *= 18 / sp; sp = 18; } this.light = sp < 4.5; this.still = this.rise = this.t = 0; this.from = null;
    this.p.forEach((q, i) => {
      const low = i >= 9, k = this.light ? (i < 9 ? 1 : .2) : (low ? 1.1 : i === 0 ? .9 : .55), up = this.light ? 0 : Math.max(0, sp - 6) * (low ? .28 : .1);
      q.px -= vx * k / (60 * SUB); q.pz -= vz * k / (60 * SUB); q.py -= up / (60 * SUB);
    });
  }
  get hips() { return this.p[0]; }
  pose() { return Object.fromEntries(this.p.map((q, i) => [BONES[i], [q.x, q.y, q.z]])); }
  step(dt, cars = []) {
    const P = this.p, h = P[0];
    if (this.from) return this._getUp(dt, cars);
    this.t += dt;
    this.impact = 0;            // hardest torso/head landing in this tick, m/s (for camera shake)
    const sdt = dt / SUB, sx = h.x, sy = h.y, sz = h.z;
    for (let n = 0; n < SUB; n++) this._sub(sdt, cars);
    const speed = Math.hypot(h.x - sx, h.y - sy, h.z - sz) / dt;
    this.still = speed < .9 ? this.still + dt : 0;
    if (this.light ? this.t > .9 : this.still > 1.1 || this.t > 6) this.from = P.map((q) => [q.x, q.y, q.z]);
  }
  _sub(dt, cars) {
    const P = this.p;
    for (const q of P) {
      const vx = (q.x - q.px) * .9995, vy = (q.y - q.py) * .9995, vz = (q.z - q.pz) * .9995;
      q.px = q.x; q.py = q.y; q.pz = q.z; q.x += vx; q.y += vy - G * dt * dt; q.z += vz;
    }
    // flesh absorbs energy: neighbouring joints lose relative motion (mass weighted)
    for (const [a, b] of this.s) {
      const A = P[a], B = P[b], wa = A.w / (A.w + B.w);
      for (const k of ['x', 'y', 'z']) {
        const d = ((B[k] - B['p' + k]) - (A[k] - A['p' + k])) * .03;
        A['p' + k] -= d * wa; B['p' + k] += d * (1 - wa);
      }
    }
    for (const [a, b, l, k] of this.tone) this._link(P[a], P[b], l, false, k);
    if (this.light) this._pull(.032);
    if (!this.light && this.t < 1.6) this._brace();
    const before = P.map((q) => q.y - q.py);
    for (let it = 0; it < 6; it++) {
      for (const [a, b, l] of this.s) this._link(P[a], P[b], l, false);
      for (const [a, b, l] of this.br) this._link(P[a], P[b], l, false, .6);
      for (const [a, b, l] of this.lim) this._link(P[a], P[b], l, true);
      this._hinges();
      for (const q of P) this._ground(q);
    }
    for (const q of P) { for (const c of cars) this._car(q, c, dt); this._walls(q); }
    // dead weight: no bounce, friction grows with how hard the joint lands
    P.forEach((q, i) => {
      if (q.y > this.ph.getGroundHeight(q.x, q.z) + .085) return;
      if (i < 3 && -before[i] / dt > 2.5) this.impact = Math.max(this.impact, -before[i] / dt);
      const vx = q.x - q.px, vz = q.z - q.pz, v = Math.hypot(vx, vz);
      const k = v ? Math.max(0, v - .8 * (G * dt * dt + Math.max(0, -before[i]) * .5)) / v : 0;
      q.px = q.x - vx * k; q.pz = q.z - vz * k; q.py = q.y;
    });
  }
  // self-preservation: while the chest is still falling, both hands reach for the ground ahead of it
  _brace() {
    const P = this.p, c = P[1], g = this.ph.getGroundHeight(c.x, c.z);
    if (c.y < g + .35 || c.y >= c.py) return;
    const vx = c.x - c.px, vz = c.z - c.pz, n = Math.hypot(vx, vz) || 1, side = P[3].x - P[6].x, sz = P[3].z - P[6].z;
    for (const [i, s] of [[5, .55], [8, -.55]]) {
      const q = P[i], dx = (c.x + vx / n * .45 + side * s - q.x) * .012, dy = (g + .1 - q.y) * .012, dz = (c.z + vz / n * .45 + sz * s - q.z) * .012;
      q.x += dx; q.y += dy; q.z += dz; q.px += dx * .85; q.py += dy * .85; q.pz += dz * .85;
    }
  }
  // knees only bend forwards, elbows only backwards
  _hinges() {
    const P = this.p, s = ['x', 'y', 'z'].map((k) => P[3][k] - P[6][k]), u = ['x', 'y', 'z'].map((k) => P[1][k] - P[0][k]);
    const f = [s[1] * u[2] - s[2] * u[1], s[2] * u[0] - s[0] * u[2], s[0] * u[1] - s[1] * u[0]], n = Math.hypot(...f) || 1;
    for (const [a, m, b, sign] of [[9, 10, 11, 1], [12, 13, 14, 1], [3, 4, 5, -1], [6, 7, 8, -1]]) {
      const A = P[a], M = P[m], B = P[b];
      const bend = ((M.x - (A.x + B.x) / 2) * f[0] + (M.y - (A.y + B.y) / 2) * f[1] + (M.z - (A.z + B.z) / 2) * f[2]) / n * sign;
      if (bend >= 0) continue;
      ['x', 'y', 'z'].forEach((k, i) => { const d = -bend * sign * f[i] / n * .5; M[k] += d; A[k] -= d / 2; B[k] -= d / 2; });
    }
  }
  // scripted rise (lying -> crouch -> standing), so it always finishes
  _getUp(dt, cars) {
    const h = this.p[0];
    const car = cars.find((v) => v.speed > 3 && Math.hypot(v.x - h.x, v.z - h.z) < 1.8);
    if (car) { this.from = null; const s = carImpulse(car.speed); return this.hit(car._hx * s, car._hz * s); }
    this.rise += dt;
    const u = Math.min(1, this.rise / (this.light ? .5 : 1.3)), g = this.ph.getGroundHeight(h.x, h.z), cx = this.from[0][0], cz = this.from[0][2];
    this.p.forEach((q, i) => {
      const [x, y, z] = this.rest[i], stand = [cx + x, g + y, cz + z], kn = i === 10 || i === 13, low = i === 11 || i === 14,
        crouch = [cx + x + (kn ? this.fx * .3 : 0), g + (low ? y : kn ? y * .9 : y - .36), cz + z + (kn ? this.fz * .3 : 0)];
      const [A, B, t] = this.light ? [this.from[i], stand, u] : u < .55 ? [this.from[i], crouch, u / .55] : [crouch, stand, (u - .55) / .45];
      const e = t * t * (3 - 2 * t);
      q.px = q.x = A[0] + (B[0] - A[0]) * e; q.py = q.y = A[1] + (B[1] - A[1]) * e; q.pz = q.z = A[2] + (B[2] - A[2]) * e;
    });
    for (let it = 0; it < 24; it++) { for (const [a, b, l] of this.s) this._link(this.p[a], this.p[b], l, false); for (const q of this.p) this._ground(q); } // bones keep their length
    for (const q of this.p) { this._ground(q); q.px = q.x; q.py = q.y; q.pz = q.z; }
    if (u >= 1) this.done = true;
  }
  _pull(k) {
    const h = this.p[0], g = this.ph.getGroundHeight(h.x, h.z);
    this.p.forEach((q, i) => { if (!i) return; const [x, y, z] = this.rest[i]; const dx = (h.x + x - q.x) * k, dy = (g + y - q.y) * k, dz = (h.z + z - q.z) * k; q.x += dx; q.y += dy; q.z += dz; q.px += dx * .9; q.py += dy * .9; q.pz += dz * .9; });
  }
  _link(a, b, l, minOnly, stiff = 1) {
    const d = dist(a, b) || 1e-4; if (minOnly && d >= l) return;
    const k = (d - l) / d * stiff / (a.w + b.w), x = (b.x - a.x) * k, y = (b.y - a.y) * k, z = (b.z - a.z) * k;
    a.x += x * a.w; a.y += y * a.w; a.z += z * a.w; b.x -= x * b.w; b.y -= y * b.w; b.z -= z * b.w;
  }
  _ground(q) {
    const g = this.ph.getGroundHeight(q.x, q.z) + .08;
    if (q.y < g) q.y = g;
  }
  _walls(q) {
    for (const c of this.ph.queryBoxes(q.x - .1, q.z - .1, q.x + .1, q.z + .1)) {
      if (q.x < c.min[0] || q.x > c.max[0] || q.z < c.min[2] || q.z > c.max[2] || q.y > c.max[1] || q.y < c.min[1]) continue;
      q.x = q.px; q.z = q.pz;
    }
  }
  _car(q, v, dt) {
    const dx = q.x - v.x, dz = q.z - v.z, a = dx * v._hx + dz * v._hz, l = dx * v._hz - dz * v._hx;
    const top = this.ph.getGroundHeight(v.x, v.z) + (Math.abs(a) < v.L * .22 ? 1.45 : .95);
    if (Math.abs(a) > v.L / 2 || Math.abs(l) > v.W / 2 || q.y > top) return;
    const push = v.speed * dt;
    if (top - q.y < .5) { const d = Math.min(top - q.y, push * .3); q.y += d; q.py += d; }  // ride up gently, no launch speed
    else { const n = Math.min(v.L / 2 - a, push + .02); /* shove, never teleport */ q.x += v._hx * n; q.z += v._hz * n; q.px = q.x - v._hx * push; q.pz = q.z - v._hz * push; q.py = q.y - Math.max(0, v.speed - 7) * dt * .2; }
    if (v.speed > 3) { this.light = false; this.still = this.rise = 0; }
  }
}

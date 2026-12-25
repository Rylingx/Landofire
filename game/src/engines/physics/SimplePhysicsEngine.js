import { PhysicsEngine } from './PhysicsEngine.js';

const cellKey = (x, z) => (x + 32768) * 65536 + (z + 32768);

// Lightweight physics: static AABB boxes (spatial hash), terrain height function,
// vertical-capsule character queries. Small dynamic boxes (crates) fall, slide, bounce and sleep.
export class SimplePhysicsEngine extends PhysicsEngine {
  constructor({ cell = 16 } = {}) {
    super();
    this.cell = cell;
    this.bodies = new Map();
    this.colliders = new Map();      // colliderId -> {body, min:[x,y,z], max:[x,y,z]}
    this.hash = new Map();           // packed cell number -> Set(colliderId)
    this.dynamic = new Map();        // bodyId -> dynamic body (boxes that fall, slide, bounce and sleep)
    this._stamp = 0;
    this.heightFn = () => 0;
    this._nextBody = 1; this._nextCol = 1;
    this.gravity = -22;
  }

  initialize({ gravity = -22 } = {}) { this.gravity = gravity; }
  setHeightFunction(fn) { this.heightFn = fn; }
  getGroundHeight(x, z) { return this.heightFn(x, z); }

  createRigidBody({ type = 'static', position = [0, 0, 0], mass = 0 } = {}) {
    const id = this._nextBody++;
    const b = { id, type, position: [...position], mass, colliders: [] };
    if (type === 'dynamic') {
      Object.assign(b, { mass: mass || 1, velocity: [0, 0, 0], force: [0, 0, 0], half: [0.5, 0.5, 0.5], asleep: false, still: 0 });
      this.dynamic.set(id, b);
    }
    this.bodies.set(id, b);
    return id;
  }

  // Position (box centre), velocity and sleep flag of a dynamic body.
  getBodyState(id) { return this.dynamic.get(id) ?? null; }

  createCollider(bodyId, shape, offset = [0, 0, 0]) {
    const b = this.bodies.get(bodyId);
    if (!b) throw new Error('unknown body ' + bodyId);
    if (shape.type !== 'box') throw new Error('shape not supported yet: ' + shape.type);
    const [hx, hy, hz] = shape.halfExtents;
    if (b.type === 'dynamic') { b.half = [hx, hy, hz]; return 0; }     // moving boxes are not put into the static hash
    const cx = b.position[0] + offset[0], cy = b.position[1] + offset[1], cz = b.position[2] + offset[2];
    const id = this._nextCol++;
    const col = { id, body: bodyId, min: [cx - hx, cy - hy, cz - hz], max: [cx + hx, cy + hy, cz + hz] };
    this.colliders.set(id, col);
    b.colliders.push(id);
    this._insert(col);
    return id;
  }

  _cells(col, fn) {
    const c = this.cell;
    const x0 = Math.floor(col.min[0] / c), x1 = Math.floor(col.max[0] / c);
    const z0 = Math.floor(col.min[2] / c), z1 = Math.floor(col.max[2] / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) fn(cellKey(x, z));
  }
  _insert(col) { this._cells(col, (k) => { let s = this.hash.get(k); if (!s) this.hash.set(k, s = new Set()); s.add(col.id); }); }
  _erase(col) { this._cells(col, (k) => { const s = this.hash.get(k); if (s) { s.delete(col.id); if (!s.size) this.hash.delete(k); } }); }

  removeBody(bodyId) {
    const b = this.bodies.get(bodyId);
    if (!b) return;
    for (const cid of b.colliders) { const c = this.colliders.get(cid); if (c) { this._erase(c); this.colliders.delete(cid); } }
    this.bodies.delete(bodyId);
    this.dynamic.delete(bodyId);
  }

  applyForce(id, f) { const b = this.dynamic.get(id); if (b) { for (let i = 0; i < 3; i++) b.force[i] += f[i]; this.wake(b); } }
  applyImpulse(id, j) { const b = this.dynamic.get(id); if (b) { for (let i = 0; i < 3; i++) b.velocity[i] += j[i] / b.mass; this.wake(b); } }
  wake(b) { b.asleep = false; b.still = 0; }

  update(dt) {
    for (const b of this.dynamic.values()) if (!b.asleep) this._integrate(b, dt);
    this._separate();
  }

  _integrate(b, dt) {
    const p = b.position, v = b.velocity, h = b.half;
    for (let i = 0; i < 3; i++) { v[i] += (b.force[i] / b.mass) * dt; b.force[i] = 0; }
    v[1] += this.gravity * dt;
    // horizontal, one axis at a time, in steps no longer than the box so it cannot tunnel through a wall
    for (const a of [0, 2]) {
      const total = v[a] * dt, n = Math.max(1, Math.ceil(Math.abs(total) / Math.max(0.1, h[a])));
      for (let s = 0; s < n; s++) {
        p[a] += total / n;
        if (this._blocked(p, h)) { p[a] -= total / n; v[a] *= -0.3; break; }
      }
    }
    p[1] += v[1] * dt;
    let floor = this.heightFn(p[0], p[2], p[1]);
    for (const c of this.queryBoxes(p[0] - h[0], p[2] - h[2], p[0] + h[0], p[2] + h[2])) {
      if (p[0] + h[0] > c.min[0] && p[0] - h[0] < c.max[0] && p[2] + h[2] > c.min[2] && p[2] - h[2] < c.max[2] && c.max[1] > floor && c.max[1] <= p[1] - v[1] * dt - h[1] + 0.3) floor = c.max[1];
    }
    if (p[1] - h[1] <= floor) {
      p[1] = floor + h[1];
      v[1] = v[1] < -2 ? -v[1] * 0.3 : 0;
      const k = Math.exp(-6 * dt); v[0] *= k; v[2] *= k;     // ground friction
    }
    b.still = Math.hypot(v[0], v[1], v[2]) < 0.15 ? b.still + dt : 0;
    if (b.still > 0.5) { b.asleep = true; v[0] = v[1] = v[2] = 0; }
  }

  _blocked(p, h) {
    for (const c of this.queryBoxes(p[0] - h[0], p[2] - h[2], p[0] + h[0], p[2] + h[2])) {
      if (p[0] + h[0] > c.min[0] && p[0] - h[0] < c.max[0] && p[2] + h[2] > c.min[2] && p[2] - h[2] < c.max[2] && p[1] + h[1] > c.min[1] && p[1] - h[1] + 0.25 < c.max[1]) return true;
    }
    return false;
  }

  // Keeps moving boxes out of each other (there are only a few dozen, so all pairs are fine).
  _separate() {
    const list = [...this.dynamic.values()];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.asleep && b.asleep) continue;
      const dx = b.position[0] - a.position[0], dz = b.position[2] - a.position[2];
      const ox = a.half[0] + b.half[0] - Math.abs(dx), oz = a.half[2] + b.half[2] - Math.abs(dz);
      if (ox <= 0 || oz <= 0 || Math.abs(b.position[1] - a.position[1]) >= a.half[1] + b.half[1]) continue;
      const axis = ox < oz ? 0 : 2, push = Math.min(ox, oz) / 2, s = Math.sign(axis ? dz : dx) || 1;
      a.position[axis] -= s * push; b.position[axis] += s * push;
      const rel = (a.velocity[axis] - b.velocity[axis]) * s;
      if (rel > 0) { const j2 = rel * 0.6 / (1 / a.mass + 1 / b.mass); a.velocity[axis] -= s * j2 / a.mass; b.velocity[axis] += s * j2 / b.mass; }
      this.wake(a); this.wake(b);
    }
  }

  // Returns each collider once. A visit stamp replaces the per-query Set, so queries allocate nothing but `out`.
  queryBoxes(minX, minZ, maxX, maxZ, out = []) {
    const c = this.cell, stamp = ++this._stamp;
    for (let x = Math.floor(minX / c); x <= Math.floor(maxX / c); x++)
      for (let z = Math.floor(minZ / c); z <= Math.floor(maxZ / c); z++) {
        const s = this.hash.get(cellKey(x, z));
        if (!s) continue;
        for (const id of s) { const col = this.colliders.get(id); if (col.seen !== stamp) { col.seen = stamp; out.push(col); } }
      }
    return out;
  }

  // Move a vertical cylinder (feet position p) by (dx,dz) with sliding, stepping and ground snap.
  // state: { x,y,z, vy, grounded }. Returns the mutated state.
  moveCharacter(state, dx, dz, dt, { radius, height, stepHeight }) {
    state.vy += this.gravity * dt;
    // horizontal, axis separated so the character slides along walls
    // long moves are split so a fast character can never skip over a thin wall
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / radius));
    for (let i = 0; i < steps; i++) {
      this._moveAxis(state, dx / steps, 0, radius, height, stepHeight);
      this._moveAxis(state, 0, dz / steps, radius, height, stepHeight);
    }
    // vertical
    state.y += state.vy * dt;
    let ground = this.heightFn(state.x, state.z, state.y);
    for (const c of this.queryBoxes(state.x - radius, state.z - radius, state.x + radius, state.z + radius)) {
      if (state.x + radius > c.min[0] && state.x - radius < c.max[0] && state.z + radius > c.min[2] && state.z - radius < c.max[2]) {
        if (c.max[1] <= state.y + stepHeight + 0.001 && c.max[1] > ground) ground = c.max[1];
        // head bump
        if (c.min[1] >= state.y + height * 0.5 && c.min[1] < state.y + height && state.vy > 0) { state.vy = 0; }
      }
    }
    const wasGrounded = state.grounded;
    if (state.y <= ground + 1e-4 && state.vy <= 0) {
      state.y = ground; state.vy = 0; state.grounded = true;
    } else if (wasGrounded && state.vy <= 0 && state.y - ground < stepHeight) {
      state.y = ground; state.vy = 0; state.grounded = true;   // snap down slopes/stairs
    } else state.grounded = false;
    return state;
  }

  _moveAxis(s, dx, dz, r, h, step) {
    if (dx === 0 && dz === 0) return;
    const nx = s.x + dx, nz = s.z + dz;
    const baseGround = this.heightFn(nx, nz, s.y);
    // terrain slope too steep to climb
    if (baseGround - s.y > step) return;
    for (const c of this.queryBoxes(nx - r, nz - r, nx + r, nz + r)) {
      const overlapXZ = nx + r > c.min[0] && nx - r < c.max[0] && nz + r > c.min[2] && nz - r < c.max[2];
      const overlapY = s.y + h > c.min[1] && s.y + step < c.max[1];
      if (overlapXZ && overlapY) return;       // blocked
    }
    s.x = nx; s.z = nz;
    if (s.grounded && baseGround > s.y) s.y = baseGround; // step up
  }

  // Ray vs static boxes (slab method) + terrain by marching. Returns {distance, point} or null.
  raycast(origin, dir, maxDist = 100) {
    let best = null;
    const minX = Math.min(origin[0], origin[0] + dir[0] * maxDist), maxX = Math.max(origin[0], origin[0] + dir[0] * maxDist);
    const minZ = Math.min(origin[2], origin[2] + dir[2] * maxDist), maxZ = Math.max(origin[2], origin[2] + dir[2] * maxDist);
    for (const c of this.queryBoxes(minX, minZ, maxX, maxZ)) {
      let t0 = 0, t1 = maxDist, ok = true;
      for (let a = 0; a < 3 && ok; a++) {
        if (Math.abs(dir[a]) < 1e-9) { if (origin[a] < c.min[a] || origin[a] > c.max[a]) ok = false; }
        else {
          let ta = (c.min[a] - origin[a]) / dir[a], tb = (c.max[a] - origin[a]) / dir[a];
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) ok = false;
        }
      }
      if (ok && (!best || t0 < best.distance)) best = { distance: t0, collider: c.id };
    }
    const stepLen = 0.5;
    for (let t = 0; t <= maxDist; t += stepLen) {
      const x = origin[0] + dir[0] * t, y = origin[1] + dir[1] * t, z = origin[2] + dir[2] * t;
      if (y <= this.heightFn(x, z)) { if (!best || t < best.distance) best = { distance: t, collider: null }; break; }
    }
    if (!best) return null;
    best.point = [origin[0] + dir[0] * best.distance, origin[1] + dir[1] * best.distance, origin[2] + dir[2] * best.distance];
    return best;
  }
}

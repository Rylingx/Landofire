import { CONFIG } from '../../config/game.config.js';
import { makeRng } from '../utils/math.js';
import { chunkLayout, worldToChunk, chunkCenter, chunkKind, isUrban, groundHeight } from '../world/WorldData.js';

// Loose objects on the pavements (crates and barrels) that the player can bump and kick (E) and cars can send flying.
// Physics owns the motion; this system only spawns, pushes and draws through the engine interfaces.
const KINDS = [
  { half: [0.35, 0.35, 0.35], mass: 8, geo: { type: 'box', w: 0.7, h: 0.7, d: 0.7 }, color: 0xa9793f },
  { half: [0.3, 0.45, 0.3], mass: 14, geo: { type: 'cylinder', rTop: 0.3, rBottom: 0.3, h: 0.9, segments: 8 }, color: 0x2f6f9f }
];

export class PropSystem {
  constructor({ physics, renderer, bus = null, quality = 'low', seed = CONFIG.world.seed + 7 }) {
    this.physics = physics; this.renderer = renderer; this.bus = bus;
    this.rng = makeRng(seed);
    this.materials = KINDS.map((k) => renderer.createMaterial({ color: k.color, roughness: 0.8 }));
    this.props = []; this.timer = 0;
    this.setQuality(quality);
  }

  setQuality(name) { this.max = CONFIG.props[name] ?? CONFIG.props.low; while (this.props.length > this.max) this._remove(this.props.length - 1); }

  spawn(x, z, kind = this.rng() < 0.65 ? 0 : 1) {
    const k = KINDS[kind], y = groundHeight(x, z) + k.half[1] + 0.02;
    const body = this.physics.createRigidBody({ type: 'dynamic', position: [x, y, z], mass: k.mass });
    this.physics.createCollider(body, { type: 'box', halfExtents: k.half });
    const mesh = this.renderer.createMesh({ geometry: k.geo, material: this.materials[kind], position: [x, y, z], castShadow: true, receiveShadow: true });
    const prop = { body, mesh, kind, yaw: this.rng() * Math.PI, pitch: 0, px: x, py: y, pz: z };
    this.props.push(prop);
    return prop;
  }

  _remove(i) { const p = this.props[i]; this.physics.removeBody(p.body); this.renderer.remove(p.mesh); this.props.splice(i, 1); }

  // A random free spot on the pavement, 8..45 m from the player.
  _trySpawn(px, pz) {
    const a = this.rng() * Math.PI * 2, d = 8 + this.rng() * 37, x = px + Math.sin(a) * d, z = pz + Math.cos(a) * d;
    const cx = worldToChunk(x), cz = worldToChunk(z);
    if (!isUrban(chunkKind(cx, cz))) return;
    const l = chunkLayout(cx, cz), lx = x - chunkCenter(cx), lz = z - chunkCenter(cz);
    const edge = Math.min(lx - l.x0, l.x1 - lx, lz - l.z0, l.z1 - lz);
    if (edge < 0.8 || edge > 3.5) return;                       // pavement strip along the kerb
    if (this.physics.queryBoxes(x - 0.6, z - 0.6, x + 0.6, z + 0.6).some((c) => x + 0.6 > c.min[0] && x - 0.6 < c.max[0] && z + 0.6 > c.min[2] && z - 0.6 < c.max[2])) return;
    this.spawn(x, z);
  }

  update(dt, player, input, vehicles = []) {
    const b = player.body;
    if ((this.timer -= dt) <= 0) {
      this.timer = 0.25;
      for (let i = this.props.length - 1; i >= 0; i--) {
        const s = this.physics.getBodyState(this.props[i].body);
        if (Math.hypot(s.position[0] - b.x, s.position[2] - b.z) > 60) this._remove(i);
      }
      for (let n = 0; n < 4 && this.props.length < this.max; n++) this._trySpawn(b.x, b.z);
    }

    const kick = input.wasPressed('interact');
    let best = null, bestD = 2;
    for (const p of this.props) {
      const s = this.physics.getBodyState(p.body), pos = s.position;
      p.px = pos[0]; p.py = pos[1]; p.pz = pos[2];
      const dx = pos[0] - b.x, dz = pos[2] - b.z, d = Math.hypot(dx, dz) || 1e-6;
      if (kick && d < bestD && (dx * Math.sin(player.yaw) + dz * Math.cos(player.yaw)) / d > 0.3) { best = p; bestD = d; }
      // walking into it
      const overlap = CONFIG.player.radius + s.half[0] - d;
      if (!player.driving && overlap > 0 && pos[1] - s.half[1] < b.y + CONFIG.player.height && pos[1] + s.half[1] > b.y + 0.2) {
        const push = Math.max(1, player.speed) * 1.1, nx = dx / d, nz = dz / d;
        const along = s.velocity[0] * nx + s.velocity[2] * nz;
        if (along < push) this.physics.applyImpulse(p.body, [nx * (push - along) * s.mass, 0, nz * (push - along) * s.mass]);
      }
      for (const v of vehicles) {
        if (v.speed < 0.5) continue;
        const vx = pos[0] - v.x, vz = pos[2] - v.z;
        if (Math.abs(vx * v._hx + vz * v._hz) > v.L / 2 + s.half[0] || Math.abs(vx * v._hz - vz * v._hx) > v.W / 2 + s.half[0]) continue;
        const along = s.velocity[0] * v._hx + s.velocity[2] * v._hz, dv = v.speed * 1.3 - along;
        if (dv > 0) this.physics.applyImpulse(p.body, [v._hx * dv * s.mass, Math.min(5, dv * 0.4) * s.mass, v._hz * dv * s.mass]);
      }
    }
    if (best) {
      const s = this.physics.getBodyState(best.body), fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
      this.physics.applyImpulse(best.body, [fx * 90, 55, fz * 90]);
      this.bus?.emit('prop:kick', { x: s.position[0], z: s.position[2] });
    }
  }

  sync(alpha, frameDt) {
    for (const p of this.props) {
      const s = this.physics.getBodyState(p.body);
      if (s.asleep && p.pitch === 0 && p.drawn) continue;
      const speed = Math.hypot(s.velocity[0], s.velocity[2]);
      const airborne = Math.abs(s.velocity[1]) > 0.6;
      // cosmetic tumble while flying; settles flat on the ground
      if (airborne) p.pitch += speed * frameDt * 1.5;
      else { const flat = Math.round(p.pitch / Math.PI) * Math.PI; p.pitch += (flat - p.pitch) * Math.min(1, frameDt * 10); if (Math.abs(p.pitch - flat) < 0.01) p.pitch = 0; }
      const lerp = (a, b) => a + (b - a) * alpha;
      this.renderer.setTransform(p.mesh, { position: [lerp(p.px, s.position[0]), lerp(p.py, s.position[1]), lerp(p.pz, s.position[2])], rotation: [p.pitch, p.yaw, 0], order: 'YXZ' });
      p.drawn = true;
    }
  }

  dispose() { while (this.props.length) this._remove(this.props.length - 1); }
}

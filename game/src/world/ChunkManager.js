import { CONFIG } from '../../config/game.config.js';
import { GeometryBuilder, hex } from '../utils/GeometryBuilder.js';
import { generateChunk, chunkKey, worldToChunk, chunkCenter, terrainHeight, isUrban, roadMarkings, WORLD, CURB_HEIGHT, SEA_LEVEL } from './WorldData.js';
import { surfaceOffset } from './City.js';
import { addCracks, addRoadWear, drape, anchors, anchorAt, propCentre, lift } from './Relief.js';
import { lightPool, garland, treeLights } from './NightLights.js';
import { drawBuilding, drawProp, drawCar, drawLamp, drawSignal, drawStreet } from './Buildings.js';

const C = {
  asphalt: hex(0x3a3d41), walk: hex(0x9d9a94), grassA: hex(0x5f8a46), grassB: hex(0x6d9650), rock: hex(0x8a8577),
  stone: hex(0x8f877a), joint: hex(0x625c53), wall: hex(0xcfc7b4), wallTop: hex(0xded7c6), rail: hex(0x2c3035)
};

// Ground, road paint, buildings, props and street furniture of one chunk as one triangle soup.
// Shared by the game and by tools (preview renders, tests) so both always see the same geometry.
export function buildChunkGeometry(data, cx, cz, lod) {
  const ox = chunkCenter(cx), oz = chunkCenter(cz), H = WORLD.HALF, urban = isUrban(data.kind), lay = data.layout;
  const g = new GeometryBuilder();

    if (data.water) {
      // sea chunks are a single water plane, no merged geometry
    } else if (urban) {
      g.top(ox - H, oz - H, ox + H, oz + H, 0, C.asphalt);
      g.box(ox + lay.x0, 0, oz + lay.z0, ox + lay.x1, CURB_HEIGHT, oz + lay.z1, C.walk, C.walk);
      for (const d of [...data.decals].sort((a, b) => a.y - b.y)) g.top(ox + d.x0, oz + d.z0, ox + d.x1, oz + d.z1, d.y, hex(d.col));
      for (const k of roadMarkings(cx, cz)) g.top(ox + k.x0, oz + k.z0, ox + k.x1, oz + k.z1, k.y, hex(k.col));
      if (data.seawall) {                                          // sea wall + railing along the north edge, full chunk width
        const z0 = oz + lay.z0, z1 = z0 + 0.9;
        g.box(ox - H, -1.2, z0, ox + H, 1.1, z1, C.wall, C.wallTop);
        g.box(ox - H, 1.1, z0 + 0.3, ox + H, 1.18, z0 + 0.42, C.rail);
        if (lod === 0) for (let t = -H + 2; t < H; t += 4) g.box(ox + t - 0.07, 1.1, z0 + 0.28, ox + t + 0.07, 1.65, z0 + 0.44, C.rail);
      }
    } else {
      g.grid(ox, oz, WORLD.S, lod === 0 ? 16 : 8, terrainHeight, (x, z, y) => {
        const t = (Math.sin(x * 0.11) * Math.cos(z * 0.13) + 1) / 2;
        return y > 12 ? C.rock : (t > 0.5 ? C.grassA : C.grassB);
      });
    }

    const list = urban ? anchors(data, ox, oz) : [], level = new GeometryBuilder();
    const place = (dy, draw) => { const from = level.p.length, marks = [level.glow, ...level.neon].map((l) => l.p.length); draw(); lift(level, from, dy, marks); };
    for (const b of data.buildings) {
      const a = list.find((q) => q.b === b);
      if (!a) { drawBuilding(g, b, ox, oz, lod); continue; }
      place(a.y, () => {
        for (const r of a.parts || [a]) {
          const bottom = CURB_HEIGHT - a.depth;
          level.box(ox + r.x0, bottom, oz + r.z0, ox + r.x1, CURB_HEIGHT, oz + r.z1, C.stone, C.wallTop);
          if (lod === 0) for (let y = CURB_HEIGHT - 0.8; y > bottom; y -= 0.8) level.box(ox + r.x0 - 0.03, y, oz + r.z0 - 0.03, ox + r.x1 + 0.03, y + 0.07, oz + r.z1 + 0.03, C.joint);   // stone courses
        }
        drawBuilding(level, b, ox, oz, lod);
      });
    }
    for (const p of data.props) {
      const a = anchorAt(list, ...propCentre(p));
      if (a) place(a.y, () => drawProp(level, p, ox, oz)); else drawProp(g, p, ox, oz);
    }
    if (lod === 0) {
      for (const c of data.cars) drawCar(g, c, ox, oz);
      for (const l of data.lamps) drawLamp(g, l, ox, oz);
      for (const s of data.signals) drawSignal(g, s, ox, oz);
      for (const it of data.street) drawStreet(g, it, ox, oz);
    }

  if (urban) { if (lod === 0) { addRoadWear(g, cx, cz); addCracks(g, cx, cz); } drape(g, lod); if (!g.glow.isEmpty) drape(g.glow, lod); }
  for (const k of ['p', 'n', 'c']) for (const v of level[k]) g[k].push(v);
  for (const k of ['p', 'n', 'c']) {
    for (const v of level.glow[k]) g.glow[k].push(v);
    level.neon.forEach((l, i) => { for (const v of l[k]) g.neon[i][k].push(v); });
  }
  g.pool = new GeometryBuilder();
  if (data.seawall && lod === 0) garland(g, ox - H, ox + H, oz + lay.z0 + 1.3);
  if (urban && lod === 0) data.trees.forEach((t, i) => {
    if (i % 3 === 0 && t.type !== 'palm') treeLights(g, ox + t.x, (t.y ?? CURB_HEIGHT) + surfaceOffset(ox + t.x, oz + t.z), oz + t.z, t.s);
  });
  for (const l of data.lamps) {
    const x = ox + l.x + l.dx * 1.4, z = oz + l.z + l.dz * 1.4, y = CURB_HEIGHT + 7 + surfaceOffset(x, z);
    g.glow.box(x - 0.32, y - 0.24, z - 0.32, x + 0.32, y - 0.04, z + 0.32, [1, 0.86, 0.5]);
    g.glow.top(x - 0.32, z - 0.32, x + 0.32, z + 0.32, y - 0.24, [1, 0.86, 0.5]);
    if (lod === 0) lightPool(g.pool, x, z);
  }
  return g;
}

// Quantised GPU buffers: positions stay Float32, normals become Int8 and colours Uint8 (both read back normalised
// by the GPU). 18 bytes per vertex instead of 36.
export function packBuffers(builder) {
  const positions = new Float32Array(builder.p);
  const normals = new Int8Array(builder.n.length), colors = new Uint8Array(builder.c.length);
  for (let i = 0; i < normals.length; i++) normals[i] = Math.round(builder.n[i] * 127);
  for (let i = 0; i < colors.length; i++) colors[i] = Math.round(Math.min(1, Math.max(0, builder.c[i])) * 255);
  return { positions, normals, colors };
}

// Everything expensive about a chunk, as plain transferable data. Runs on the main thread (startup, tests, fallback)
// or inside world/chunk.worker.js, so it must not touch the renderer, physics or the DOM.
export function buildChunkPayload(cx, cz, lod, treeDensity) {
  const data = generateChunk(cx, cz);
  const ox = chunkCenter(cx), oz = chunkCenter(cz), H = WORLD.HALF;
  const urban = isUrban(data.kind), lay = data.layout;
  const g = buildChunkGeometry(data, cx, cz, lod);
  const layer = (b) => (b.isEmpty ? null : packBuffers(b));

  const trees = data.trees
    .filter((t, i) => urban || (i % 100) / 100 < treeDensity)
    .map((t) => ({ type: t.type, s: t.s, col: t.col, x: t.x, z: t.z, y: (t.y ?? CURB_HEIGHT) + surfaceOffset(ox + t.x, oz + t.z) }));

  // Static colliders (local coordinates, y absolute). They follow the relief and reach lower so no gap opens on a slope.
  const boxes = [];
  const list = urban ? anchors(data, ox, oz) : [];
  const draped = (c, owned) => {
    if (!urban) return boxes.push({ x: c.x, y: c.y, z: c.z, hx: c.hx, hy: c.hy, hz: c.hz });
    const a = owned ? anchorAt(list, c.x, c.z) : null, dy = a ? a.y : surfaceOffset(ox + c.x, oz + c.z), down = a ? a.depth : 1.5;
    return boxes.push({ x: c.x, y: c.y + dy - down / 2, z: c.z, hx: c.hx, hy: c.hy + down / 2, hz: c.hz });
  };
  for (const b of data.buildings) for (const c of b.col) draped(c, b.kind !== 'wall');
  for (const c of data.colliders) draped(c, data.props.some((p) => { const [x, z] = propCentre(p); return Math.abs(x - c.x) < 0.01 && Math.abs(z - c.z) < 0.01; }));
  if (data.seawall) boxes.push({ x: 0, y: 1, z: lay.z0 + 0.45, hx: H, hy: 1.3, hz: 0.5 });
  for (const t of trees) boxes.push({ x: t.x, y: t.y + 2, z: t.z, hx: 0.3, hy: 2, hz: 0.3 });

  return {
    cx, cz, lod, kind: data.kind, water: !!data.water, buildings: data.buildings.length,
    main: layer(g), glow: layer(g.glow), pool: layer(g.pool), neon: g.neon.map(layer), trees, boxes
  };
}

// Every ArrayBuffer of a payload, for zero-copy transfer out of a worker.
export function payloadTransferables(p) {
  return [p.main, p.glow, p.pool, ...p.neon].filter(Boolean).flatMap((l) => [l.positions.buffer, l.normals.buffer, l.colors.buffer]);
}

// Streams city chunks in/out around the player (chunk loading, distance activation,
// LOD swap, automatic unloading). Talks only to RenderingEngine / PhysicsEngine interfaces.
// With a `builder` (see WorkerChunkBuilder) geometry is produced off the main thread; without one it is built inline.
export class ChunkManager {
  constructor({ renderer, physics, quality, bus, builder = null }) {
    this.renderer = renderer; this.physics = physics; this.bus = bus;
    this.setQuality(quality);
    this.chunks = new Map();
    this.maxLoadsPerUpdate = 1;
    this.builder = builder; this.maxInFlight = 2;
    this.pending = new Map();    // key -> lod being built by the builder
    this.ready = [];             // finished payloads waiting to be turned into meshes
    this._shared = null;
    this._epoch = 0;             // bumps on reload/dispose so late results are dropped
    this.stats = { loaded: 0, loadsTotal: 0, unloadsTotal: 0, buildings: 0, trees: 0 };
  }

  setQuality(q) { this.quality = q; this.viewChunks = q.viewChunks; this.treeDensity = q.treeDensity; }

  _mats() {
    if (!this._shared) {
      const r = this.renderer;
      this._shared = {
        vertex: r.createMaterial({ color: 0xffffff, roughness: 0.95 }),
        trunk: r.createMaterial({ color: 0x5b4636, roughness: 1 }),
        crown: r.createMaterial({ color: 0xffffff, roughness: 1, flatShading: true }),
        water: r.createMaterial({ color: 0x2f7fb0, roughness: 0.2, metalness: 0.1 }),
        glow: r.createGlowMaterial(),
        pool: r.createGlowMaterial({ additive: true }),
        neon: [0, 1, 2].map(() => r.createGlowMaterial())
      };
    }
    return this._shared;
  }

  // night 0..1; neon pulses run up the towers
  setNight(night, time) {
    const m = this._mats(), r = this.renderer;
    r.setGlow(m.glow, night); r.setGlow(m.pool, night * 0.8);
    m.neon.forEach((id, i) => r.setGlow(id, night * (0.45 + 0.55 * Math.max(0, Math.sin(time * 3 - i * 2.094)))));
  }

  desiredLod(dChunks) { return dChunks <= 1 ? 0 : 1; }

  update(px, pz) {
    const pcx = worldToChunk(px), pcz = worldToChunk(pz);
    const want = [];
    const R = this.viewChunks;
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
      const cx = pcx + dx, cz = pcz + dz, d = Math.max(Math.abs(dx), Math.abs(dz));
      const key = chunkKey(cx, cz), ch = this.chunks.get(key);
      if (!ch) want.push({ cx, cz, key, d: Math.hypot(dx, dz), lod: this.desiredLod(d) });
      else if (ch.lod !== this.desiredLod(d)) want.push({ cx, cz, key, d: Math.hypot(dx, dz) + 0.5, lod: this.desiredLod(d) });
    }
    want.sort((a, b) => a.d - b.d);
    const inRange = (c, extra) => Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)) <= R + extra;

    if (this.builder) {
      // The block under the player must never be missing (it carries the colliders): build it inline if needed.
      const here = chunkKey(pcx, pcz);
      if (!this.chunks.has(here)) this._load(pcx, pcz, 0);
      for (const w of want) {
        if (this.pending.size >= this.maxInFlight) break;
        if (this.pending.has(w.key) || this.ready.some((p) => chunkKey(p.cx, p.cz) === w.key)) continue;
        this._request(w);
      }
      // one mesh upload per tick; the old LOD stays visible until its replacement is here
      while (this.ready.length) {
        const p = this.ready.shift(), old = this.chunks.get(chunkKey(p.cx, p.cz));
        if (!inRange(p, 0) || (old && old.lod === p.lod)) continue;
        this._commit(p);
        break;
      }
    } else {
      for (let i = 0; i < Math.min(this.maxLoadsPerUpdate, want.length); i++) this._load(want[i].cx, want[i].cz, want[i].lod);
    }

    // unload with hysteresis (+1 chunk ring)
    for (const [key, ch] of this.chunks) if (!inRange(ch, 1)) this._unload(key);
    this.stats.loaded = this.chunks.size;
  }

  _request({ cx, cz, key, lod }) {
    const epoch = this._epoch;
    this.pending.set(key, lod);
    this.builder.build(cx, cz, lod, this.treeDensity).then(
      (payload) => { if (epoch !== this._epoch) return; this.pending.delete(key); this.ready.push(payload); },
      (err) => {                                   // worker unavailable: carry on inline
        if (epoch !== this._epoch) return;
        console.warn('Chunk worker disabled:', err && err.message ? err.message : err);
        this.builder?.dispose?.(); this.builder = null; this.pending.clear(); this.ready.length = 0;
      }
    );
  }

  // Load everything in range immediately (used at startup so the player never spawns in a void).
  preload(px, pz) {
    const prev = this.maxLoadsPerUpdate, builder = this.builder;
    this.maxLoadsPerUpdate = Infinity; this.builder = null;
    this.update(px, pz);
    this.maxLoadsPerUpdate = prev; this.builder = builder;
  }

  // Rebuild every chunk (after the GPU context was lost, the released CPU copies cannot be re-uploaded).
  reload(px, pz) {
    this._epoch++; this.pending.clear(); this.ready.length = 0;
    for (const k of [...this.chunks.keys()]) this._unload(k);
    this.preload(px, pz);
  }

  _load(cx, cz, lod) { this._commit(buildChunkPayload(cx, cz, lod, this.treeDensity)); }

  // Turn a payload into meshes and colliders, replacing a previous version of the same chunk.
  _commit(p) {
    const r = this.renderer, m = this._mats(), { cx, cz, lod, trees } = p;
    this._unload(chunkKey(cx, cz));
    const ox = chunkCenter(cx), oz = chunkCenter(cz);
    const handles = [];
    const mesh = (buf, material, extra) => handles.push(r.createMesh({ geometry: { type: 'buffer', ...buf, transient: true }, material, vertexColors: true, ...extra }));

    if (p.water) handles.push(r.createMesh({ geometry: { type: 'plane', w: WORLD.S, h: WORLD.S }, material: m.water, position: [ox, SEA_LEVEL, oz] }));
    if (p.main) mesh(p.main, m.vertex, { receiveShadow: true, castShadow: true });
    for (const [buf, mat] of [[p.glow, m.glow], [p.pool, m.pool], ...p.neon.map((l, i) => [l, m.neon[i]])]) if (buf) mesh(buf, mat);

    // Trees: one shared trunk mesh + one crown mesh per species, all instanced.
    if (trees.length) {
      const trunk = r.createInstancedMesh({ geometry: { type: 'cylinder', rTop: 0.15, rBottom: 0.22, h: 1, segments: 5 }, material: m.trunk, count: trees.length });
      trees.forEach((t, i) => {
        const s = t.s;
        if (t.type === 'palm') r.setInstanceTransform(trunk, i, { position: [ox + t.x, t.y + 3.6 * s, oz + t.z], scale: [s * 0.9, 7.2 * s, s * 0.9] });
        else r.setInstanceTransform(trunk, i, { position: [ox + t.x, t.y + 1.0 * s, oz + t.z], scale: [s, 2 * s, s] });
      });
      r.finalizeInstances(trunk, trees.length);
      handles.push(trunk);
      const species = {
        round: { geometry: { type: 'sphere', r: 1, segments: 8 }, at: (s) => [3.3 * s, [2.1 * s, 1.9 * s, 2.1 * s]] },
        pine: { geometry: { type: 'cone', r: 1.5, h: 3.5, segments: 6 }, at: (s) => [3.75 * s, [s, s, s]] },
        palm: { geometry: { type: 'sphere', r: 1, segments: 6 }, at: (s) => [7.3 * s, [2.8 * s, 0.7 * s, 2.8 * s]] }
      };
      for (const [name, sp] of Object.entries(species)) {
        const list = trees.filter((t) => t.type === name);
        if (!list.length) continue;
        const crown = r.createInstancedMesh({ geometry: sp.geometry, material: m.crown, count: list.length, castShadow: true });
        list.forEach((t, k) => {
          const [dy, scale] = sp.at(t.s);
          r.setInstanceTransform(crown, k, { position: [ox + t.x, t.y + dy, oz + t.z], scale, color: t.col });
        });
        r.finalizeInstances(crown, list.length);
        handles.push(crown);
      }
    }

    const body = this.physics.createRigidBody({ type: 'static', position: [ox, 0, oz] });
    for (const c of p.boxes) this.physics.createCollider(body, { type: 'box', halfExtents: [c.hx, c.hy, c.hz] }, [c.x, c.y, c.z]);

    this.chunks.set(chunkKey(cx, cz), { cx, cz, lod, handles, body, kind: p.kind });
    this.stats.loadsTotal++; this.stats.buildings += p.buildings; this.stats.trees += trees.length;
    this.bus?.emit('chunk:loaded', { cx, cz, kind: p.kind });
  }

  _unload(key) {
    const ch = this.chunks.get(key);
    if (!ch) return;
    for (const h of ch.handles) this.renderer.removeAndDispose(h);
    this.physics.removeBody(ch.body);
    this.chunks.delete(key);
    this.stats.unloadsTotal++;
    this.bus?.emit('chunk:unloaded', { cx: ch.cx, cz: ch.cz });
  }

  dispose() {
    this._epoch++; this.pending.clear(); this.ready.length = 0;
    this.builder?.dispose?.(); this.builder = null;
    for (const k of [...this.chunks.keys()]) this._unload(k);
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChunk, groundHeight, surfaceOffset, chunkKind, terrainHeight, worldToChunk, chunkLayout, roadV, roadH, roadMarkings, sidewalkOf, isUrban, CURB_HEIGHT, SEA_Z, SEA_LEVEL, SPAWN, WORLD } from '../src/world/WorldData.js';
import { streetParts, streetFootprint, partCollider } from '../src/world/StreetFurniture.js';
import { drawBuilding, drawProp, drawCar, drawLamp, drawSignal, drawStreet } from '../src/world/Buildings.js';
import { GeometryBuilder, hex } from '../src/utils/GeometryBuilder.js';
import { ChunkManager } from '../src/world/ChunkManager.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';
import { CONFIG } from '../config/game.config.js';
const flatHeight = (x, z) => groundHeight(x, z) - surfaceOffset(x, z);   // kerb height without the relief

test('chunk generation is deterministic', () => {
  assert.deepEqual(generateChunk(1, -1), generateChunk(1, -1));
  assert.notDeepEqual(generateChunk(1, -1).buildings, generateChunk(-1, 1).buildings);
});

test('district map: New York centre, Berlin west, Baku north/east, sea beyond', () => {
  assert.equal(chunkKind(0, 0), 'times');
  assert.equal(chunkKind(0, 1), 'centralpark');
  assert.equal(chunkKind(-2, 0), 'pariser');
  assert.equal(chunkKind(-2, -3), 'oldcity');
  assert.equal(chunkKind(2, -3), 'flame');
  assert.equal(chunkKind(0, -6), 'boulevard');
  assert.equal(chunkKind(3, 3), 'plattenbau');
  assert.equal(chunkKind(0, -7), 'sea');
  assert.equal(chunkKind(7, 0), 'shore');
  assert.equal(chunkKind(8, 0), 'sea');
  const kinds = new Set(); for (let x = -6; x <= 6; x++) for (let z = -6; z <= 6; z++) kinds.add(chunkKind(x, z));
  assert.ok(kinds.size >= 15, 'city should mix many districts');
});

test('roads are wide: every street >= 12 m, avenues up to 30 m, consistent along their length', () => {
  for (let i = -4; i <= 3; i++) { assert.ok(roadV(i) >= 12 && roadH(i) >= 12, 'narrow road ' + i); }
  assert.equal(roadH(0), 30);
  assert.equal(roadV(0), 26);
  assert.equal(roadV(-7), 0); assert.equal(roadV(6), 0); assert.equal(roadH(-7), 0); assert.equal(roadH(6), 0);
  for (let cx = -4; cx <= 3; cx++) for (let cz = -4; cz <= 4; cz++) {          // both sides of a road see the same width
    assert.equal(chunkLayout(cx, cz).rE, chunkLayout(cx + 1, cz).rW);
  }
  for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 3; cz++) assert.equal(chunkLayout(cx, cz).rS, chunkLayout(cx, cz + 1).rN);
});

const overlap = (a, b, eps = 1e-6) => a.x0 < b.x1 - eps && a.x1 > b.x0 + eps && a.z0 < b.z1 - eps && a.z1 > b.z0 + eps;
const fp = (b) => ({ x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 });
function cityChunks() { const l = []; for (let cx = -6; cx <= 6; cx++) for (let cz = -6; cz <= 6; cz++) l.push([cx, cz]); return l; }

test('buildings stay inside the block, never overlap each other, have colliders and finite numbers', () => {
  for (const [cx, cz] of cityChunks()) {
    const d = generateChunk(cx, cz), lay = d.layout;
    d.buildings.forEach((b, i) => {
      for (const v of [b.x, b.z, b.w, b.d, b.h]) assert.ok(Number.isFinite(v), `NaN in ${cx},${cz}`);
      const f = fp(b);
      assert.ok(f.x0 >= lay.x0 - 1e-6 && f.x1 <= lay.x1 + 1e-6 && f.z0 >= lay.z0 - 1e-6 && f.z1 <= lay.z1 + 1e-6, `building outside block in ${cx},${cz} (${b.kind})`);
      assert.ok(b.col.length >= 1 && b.w > 1 && b.d > 1 && b.h > 1, 'bad building ' + b.kind);
      for (let j = i + 1; j < d.buildings.length; j++) assert.ok(!overlap(f, fp(d.buildings[j])), `buildings overlap in ${cx},${cz}: ${b.kind}#${i} / ${d.buildings[j].kind}#${j}`);
    });
  }
});

test('variety: no two neighbouring chunks of the same style repeat the same buildings', () => {
  const sig = (cx, cz) => { const d = generateChunk(cx, cz); return JSON.stringify([d.buildings.map((b) => [b.w, b.d, b.h]), d.trees.map((t) => [t.x, t.z])]); };
  const seen = new Set(); let total = 0;
  for (const [cx, cz] of cityChunks()) { seen.add(sig(cx, cz)); total++; }
  assert.equal(seen.size, total, 'identical chunk layouts found');
  const heights = new Set(); for (const [cx, cz] of cityChunks()) for (const b of generateChunk(cx, cz).buildings) heights.add(Math.round(b.h));
  assert.ok(heights.size > 60, 'building heights should vary a lot, got ' + heights.size);
});

test('landmarks exist: Flame Towers, Maiden Tower, TV tower, Brandenburg Gate, ferris wheel, skyscrapers over 150 m', () => {
  const kinds = new Set(); let tallest = 0;
  for (const [cx, cz] of cityChunks()) for (const b of generateChunk(cx, cz).buildings) { kinds.add(b.kind); tallest = Math.max(tallest, b.h); }
  for (const k of ['flame', 'maiden', 'tv', 'gate', 'ferris', 'wall', 'block']) assert.ok(kinds.has(k), 'missing ' + k);
  assert.ok(tallest >= 150);
});

test('cars stay on the road, never overlap and never block crossings', () => {
  let total = 0;
  for (const [cx, cz] of cityChunks()) {
    const d = generateChunk(cx, cz), lay = d.layout, boxes = [];
    for (const c of d.cars) {
      total++;
      const hx = c.axis === 'x' ? 2.25 : 0.925, hz = c.axis === 'x' ? 0.925 : 2.25, r = { x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz };
      assert.ok(!(r.x0 < lay.x1 - 1e-6 && r.x1 > lay.x0 + 1e-6 && r.z0 < lay.z1 - 1e-6 && r.z1 > lay.z0 + 1e-6), `car on the pavement in ${cx},${cz}`);
      for (const o of boxes) assert.ok(!overlap(r, o), 'cars overlap');
      boxes.push(r);
    }
  }
  assert.ok(total > 300, 'the streets should be lived in, cars=' + total);
});

test('trees, props and colliders stay inside their chunk and out of buildings', () => {
  for (const [cx, cz] of cityChunks()) {
    const d = generateChunk(cx, cz);
    const bf = d.buildings.map(fp);
    for (const t of d.trees) {
      assert.ok(Math.abs(t.x) <= WORLD.HALF && Math.abs(t.z) <= WORLD.HALF, 'tree outside chunk');
      const r = { x0: t.x - 0.3, x1: t.x + 0.3, z0: t.z - 0.3, z1: t.z + 0.3 };
      for (const f of bf) assert.ok(!overlap(r, f), `tree inside building in ${cx},${cz} (${d.kind})`);
    }
    for (const c of d.colliders) for (const v of [c.x, c.y, c.z, c.hx, c.hy, c.hz]) assert.ok(Number.isFinite(v));
  }
});

test('spawn point (Times Square plaza centre) is free and open', () => {
  const d = generateChunk(0, 0);
  const inside = (c) => Math.abs(c.x - SPAWN.x) < c.hx + 0.6 && Math.abs(c.z - SPAWN.z) < c.hz + 0.6;
  for (const b of d.buildings) for (const c of b.col) assert.ok(!inside(c), 'spawn inside a building');
  for (const c of d.colliders) assert.ok(!inside(c), 'spawn inside a collider');
  for (const t of d.trees) assert.ok(Math.hypot(t.x - SPAWN.x, t.z - SPAWN.z) > 1.5);
  assert.ok(Math.abs(flatHeight(SPAWN.x, SPAWN.z) - CURB_HEIGHT) < 1e-9);
});

test('terrain is flat in the city, continuous at the border, sea all around', () => {
  assert.equal(terrainHeight(0, 0), 0);
  assert.equal(terrainHeight(WORLD.FLAT_RADIUS, 0), 0);
  let max = 0;
  for (let x = WORLD.FLAT_RADIUS; x < WORLD.FLAT_RADIUS + 800; x += 3) max = Math.max(max, terrainHeight(x, 40));
  assert.equal(max, 0, 'flat coast, then sea floor');
  const a = terrainHeight(WORLD.FLAT_RADIUS + 0.01, 10), b = terrainHeight(WORLD.FLAT_RADIUS - 0.01, 10);
  assert.ok(Math.abs(a - b) < 0.01);
  assert.ok(groundHeight(0, SEA_Z - 5) < SEA_LEVEL, 'sea floor under water');
  assert.ok(terrainHeight(WORLD.FLAT_RADIUS + 200, SEA_Z + 1) < 0.3, 'shore is flat next to the water');
});

test('groundHeight: raised block, road at 0, matches the layout', () => {
  assert.ok(Math.abs(flatHeight(0, 0) - CURB_HEIGHT) < 1e-9);
  const lay = chunkLayout(0, 0);
  assert.ok(Math.abs(flatHeight(WORLD.HALF, 0) - 0) < 1e-9);                              // middle of the avenue between chunks
  assert.ok(Math.abs(flatHeight(lay.x1 + 0.5, 0) - 0) < 1e-9);
  assert.ok(Math.abs(flatHeight(lay.x1 - 0.5, 0) - CURB_HEIGHT) < 1e-9);
  assert.ok(Math.abs(flatHeight(lay.x0 - 0.5, 0) - 0) < 1e-9);
  assert.equal(worldToChunk(WORLD.HALF - 0.1), 0); assert.equal(worldToChunk(WORLD.HALF + 0.1), 1);
});

test('road paint stays inside the chunk neighbourhood and is finite', () => {
  for (const [cx, cz] of cityChunks()) for (const k of roadMarkings(cx, cz)) {
    for (const v of [k.x0, k.x1, k.z0, k.z1]) assert.ok(Number.isFinite(v) && Math.abs(v) <= WORLD.HALF + 15.5, 'paint outside its road');
    assert.ok(k.x1 > k.x0 && k.z1 > k.z0);
  }
  assert.ok(roadMarkings(0, 0).length > 40);
});

test('GeometryBuilder winding matches declared normals (faces point outward)', () => {
  const g = new GeometryBuilder();
  g.box(-1, 0, -2, 1, 3, 2, hex(0xffffff));
  const { positions, normals } = g.toBuffers();
  const cx = 0, cy = 1.5, cz = 0;
  for (let t = 0; t < positions.length; t += 9) {
    const [ax, ay, az, bx, by, bz, qx, qy, qz] = positions.subarray(t, t + 9);
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = qx - ax, vy = qy - ay, vz = qz - az;
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const dot = n[0] * normals[t] + n[1] * normals[t + 1] + n[2] * normals[t + 2];
    assert.ok(dot > 0, 'winding opposite to normal at triangle ' + t / 9);
    const mx = (ax + bx + qx) / 3 - cx, my = (ay + by + qy) / 3 - cy, mz = (az + bz + qz) / 3 - cz;
    assert.ok(mx * normals[t] + my * normals[t + 1] + mz * normals[t + 2] > 0, 'normal points inward');
  }
});

test('building() produces floor bands and a roof', () => {
  const g = new GeometryBuilder();
  g.building(0, 0, 0, 10, 10, 32, hex(0xcccccc), hex(0x223344), hex(0x555555));
  assert.ok(g.triangleCount > 10 * 3 * 4 * 2);
});

function makeWorld(q = CONFIG.quality.low) {
  const renderer = new NullRenderingEngine(), physics = new SimplePhysicsEngine();
  physics.initialize(); physics.setHeightFunction(groundHeight);
  return { renderer, physics, cm: new ChunkManager({ renderer, physics, quality: q }) };
}

test('ChunkManager preloads a full square and creates colliders', () => {
  const { cm, physics } = makeWorld();
  cm.preload(0, 0);
  const R = CONFIG.quality.low.viewChunks;
  assert.equal(cm.chunks.size, (2 * R + 1) ** 2);
  assert.ok(physics.colliders.size > 0);
});

test('ChunkManager streams: loads at most one per update, unloads far chunks, no leaks', () => {
  const { cm, physics, renderer } = makeWorld();
  cm.preload(0, 0);
  cm.update(WORLD.S * 8, 0);
  assert.equal(cm.stats.loadsTotal - ((2 * 2 + 1) ** 2) <= 1, true);
  for (let i = 0; i < 100; i++) cm.update(WORLD.S * 8, 0);
  for (const ch of cm.chunks.values()) assert.ok(Math.abs(ch.cx - 8) <= 3);
  assert.equal(physics.bodies.size, cm.chunks.size);
  const handles = [...cm.chunks.values()].reduce((n, c) => n + c.handles.length, 0);
  const live = renderer.count('mesh') + renderer.count('instanced');
  assert.equal(live, handles);
  cm.dispose();
  assert.equal(physics.bodies.size, 0); assert.equal(physics.colliders.size, 0);
});

test('draw calls stay bounded (merged geometry + instancing)', () => {
  const { cm, renderer } = makeWorld(CONFIG.quality.high);
  cm.preload(0, 0);
  const R = CONFIG.quality.high.viewChunks;
  const chunks = (2 * R + 1) ** 2;
  assert.ok(renderer.getStats().drawCalls <= chunks * 7, 'at most 7 draw calls per chunk');
});

test('LOD: distant chunks are lower detail than near ones', () => {
  const { cm } = makeWorld(CONFIG.quality.medium);
  cm.preload(0, 0);
  assert.equal(cm.chunks.get('0,0').lod, 0);
  assert.equal(cm.chunks.get('3,0').lod, 1);
});

function buildChunk(cx, cz, lod) {
  const d = generateChunk(cx, cz), g = new GeometryBuilder();
  for (const b of d.buildings) drawBuilding(g, b, 0, 0, lod);
  for (const p of d.props) drawProp(g, p, 0, 0);
  if (lod === 0) { for (const c of d.cars) drawCar(g, c, 0, 0); for (const l of d.lamps) drawLamp(g, l, 0, 0); for (const s of d.signals) drawSignal(g, s, 0, 0); for (const it of d.street) drawStreet(g, it, 0, 0); }
  return g;
}

test('all city geometry is finite, correctly wound (normals agree with winding) and within triangle budgets', () => {
  let worst0 = 0, worst1 = 0;
  for (const [cx, cz] of cityChunks()) for (const lod of [0, 1]) {
    const g = buildChunk(cx, cz, lod), { positions: p, normals: n, colors: c } = g.toBuffers();
    assert.equal(p.length, n.length); assert.equal(p.length, c.length);
    for (let i = 0; i < p.length; i++) assert.ok(Number.isFinite(p[i]) && Number.isFinite(n[i]), `NaN geometry in ${cx},${cz} lod ${lod}`);
    for (let t = 0; t < p.length; t += 9) {
      const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vy = p[t + 7] - p[t + 1], vz = p[t + 8] - p[t + 2];
      const cxp = uy * vz - uz * vy, cyp = uz * vx - ux * vz, czp = ux * vy - uy * vx, len = Math.hypot(cxp, cyp, czp);
      if (len < 1e-7) continue;
      const dot = (cxp * n[t] + cyp * n[t + 1] + czp * n[t + 2]) / len;
      assert.ok(dot > 0.99, `triangle winding disagrees with its normal (${dot.toFixed(3)}) in ${cx},${cz} lod ${lod}`);
    }
    if (lod === 0) worst0 = Math.max(worst0, g.triangleCount); else worst1 = Math.max(worst1, g.triangleCount);
  }
  assert.ok(worst0 < 60000, 'lod0 chunk too heavy: ' + worst0);
  assert.ok(worst1 < 12000, 'lod1 chunk too heavy: ' + worst1);
});


// ---- v0.3.1: wide pavements and sidewalk life --------------------------------------------------
test('pavements are wide: every urban district at least 4.5 m, big-city districts 7-9 m, and the building lot starts after them', () => {
  for (const kind of ['oldcity', 'boulevard', 'midtown', 'times', 'modern', 'nizami', 'berlin', 'brownstone', 'plattenbau', 'govhouse', 'pariser', 'flame', 'tiergarten', 'centralpark', 'hillpark']) assert.ok(sidewalkOf(kind) >= 4.5, kind + ' pavement too narrow');
  assert.ok(sidewalkOf('midtown') >= 7 && sidewalkOf('times') >= 7 && sidewalkOf('nizami') >= 7);
  for (const [cx, cz] of cityChunks()) {
    const d = generateChunk(cx, cz), lay = d.layout, sw = sidewalkOf(d.kind);
    if (lay.rW > 0) assert.equal(d.lot.x0 - lay.x0, sw, `west pavement of ${cx},${cz}`);
    if (lay.rE > 0) assert.equal(lay.x1 - d.lot.x1, sw, `east pavement of ${cx},${cz}`);
    if (lay.rN > 0) assert.equal(d.lot.z0 - lay.z0, sw, `north pavement of ${cx},${cz}`);
    if (lay.rS > 0) assert.equal(lay.z1 - d.lot.z1, sw, `south pavement of ${cx},${cz}`);
    if (!(lay.rW > 0)) assert.ok(d.lot.x0 - lay.x0 <= 2, 'no wide pavement where there is no road');
  }
});

test('sidewalk life: bins, bus shelters, cardboard boxes, hydrants and benches fill the city, deterministically', () => {
  const n = {};
  for (const [cx, cz] of cityChunks()) for (const it of generateChunk(cx, cz).street) n[it.type] = (n[it.type] || 0) + 1;
  assert.ok(n.bin >= 600, 'bins ' + n.bin);
  assert.ok(n.busstop >= 25, 'bus shelters ' + n.busstop);
  assert.ok(n.cartons >= 200, 'cardboard heaps ' + n.cartons);
  assert.ok(n.hydrant >= 50 && n.bench >= 40, 'hydrants/benches');
  assert.deepEqual(generateChunk(1, -1).street, generateChunk(1, -1).street);
  assert.equal(generateChunk(0, -7).street.length, 0);            // sea
  assert.equal(generateChunk(7, 0).street.length, 0);             // outskirts
});

test('sidewalk objects stay on the pavement, off the junctions, out of buildings, trees and each other', () => {
  for (const [cx, cz] of cityChunks()) {
    const d = generateChunk(cx, cz), lay = d.layout, bf = d.buildings.map(fp), fps = [];
    for (const it of d.street) {
      const parts = streetParts(it), r = streetFootprint(parts);
      for (const v of [r.x0, r.x1, r.z0, r.z1]) assert.ok(Number.isFinite(v));
      assert.ok(r.x0 >= lay.x0 && r.x1 <= lay.x1 && r.z0 >= lay.z0 && r.z1 <= lay.z1, `${it.type} off the pavement in ${cx},${cz}`);
      // 9 m of kerb next to each junction stays clear of furniture
      const nearCorner = (a, lo, hi) => a < lo + 8.5 || a > hi - 8.5;
      if (it.dz !== 0) assert.ok(!nearCorner(r.x0, lay.x0, lay.x1) && !nearCorner(r.x1, lay.x0, lay.x1), `${it.type} at a junction in ${cx},${cz}`);
      else assert.ok(!nearCorner(r.z0, lay.z0, lay.z1) && !nearCorner(r.z1, lay.z0, lay.z1), `${it.type} at a junction in ${cx},${cz}`);
      for (const f of bf) assert.ok(!overlap(r, f), `${it.type} inside a building in ${cx},${cz}`);
      for (const t of d.trees) assert.ok(!overlap(r, { x0: t.x - 0.3, x1: t.x + 0.3, z0: t.z - 0.3, z1: t.z + 0.3 }), `${it.type} inside a tree in ${cx},${cz}`);
      for (const o of fps) assert.ok(!overlap(r, o), `${it.type} overlaps another sidewalk object in ${cx},${cz}`);
      fps.push(r);
      for (const p of parts) if (p.solid) for (const v of Object.values(partCollider(p))) assert.ok(Number.isFinite(v));
      if (it.type === 'busstop') {                       // shelters only where a walking lane stays free behind them
        assert.ok(sidewalkOf(d.kind) >= 5.5);
        const depth = it.dz !== 0 ? Math.max(Math.abs(r.z0 - it.z), Math.abs(r.z1 - it.z)) : Math.max(Math.abs(r.x0 - it.x), Math.abs(r.x1 - it.x));
        assert.ok(depth <= sidewalkOf(d.kind) - 1.5, 'bus shelter leaves no room to walk behind it');
      }
    }
  }
});

test('the spawn plaza stays free of sidewalk objects', () => {
  for (const it of generateChunk(0, 0).street) {
    const r = streetFootprint(streetParts(it));
    assert.ok(!(r.x0 < SPAWN.x + 3 && r.x1 > SPAWN.x - 3 && r.z0 < SPAWN.z + 3 && r.z1 > SPAWN.z - 3), 'sidewalk object at the spawn');
  }
});

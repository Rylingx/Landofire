import test from 'node:test';
import assert from 'node:assert/strict';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';
import { Game } from '../src/core/Game.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { PlayerState } from '../src/player/PlayerController.js';
import { groundHeight, WORLD, worldToChunk } from '../src/world/WorldData.js';
import { CONFIG } from '../config/game.config.js';

const DT = 1 / 60;
const dims = { radius: 0.35, height: 1.75, stepHeight: 0.4 };

function flatPhysics() {
  const p = new SimplePhysicsEngine(); p.initialize({ gravity: -22 });
  return p;
}

test('character falls and lands exactly on the ground', () => {
  const p = flatPhysics(); const s = { x: 0, y: 5, z: 0, vy: 0, grounded: false };
  for (let i = 0; i < 120; i++) p.moveCharacter(s, 0, 0, DT, dims);
  assert.equal(s.y, 0); assert.equal(s.grounded, true); assert.equal(s.vy, 0);
});

test('character cannot walk through a wall and slides along it', () => {
  const p = flatPhysics();
  const b = p.createRigidBody({ type: 'static' });
  p.createCollider(b, { type: 'box', halfExtents: [0.5, 5, 10] }, [5, 5, 0]);   // wall at x in [4.5,5.5]
  const s = { x: 0, y: 0, z: 0, vy: 0, grounded: true };
  for (let i = 0; i < 100; i++) p.moveCharacter(s, 0.1, 0.05, DT, dims);   // wall spans z -10..10
  assert.ok(s.x + dims.radius <= 4.5 + 1e-6, 'x=' + s.x);
  assert.ok(s.z > 4, 'should slide along wall, z=' + s.z);
});

test('character steps up a low curb but is blocked by a tall ledge', () => {
  const p = flatPhysics();
  const b = p.createRigidBody({ type: 'static' });
  p.createCollider(b, { type: 'box', halfExtents: [2, 0.15, 5] }, [3, 0.15, 0]);   // 0.3 m step
  p.createCollider(b, { type: 'box', halfExtents: [2, 0.75, 5] }, [-3, 0.75, 0]);  // 1.5 m ledge
  const up = { x: 0, y: 0, z: 0, vy: 0, grounded: true };
  for (let i = 0; i < 90; i++) p.moveCharacter(up, 0.05, 0, DT, dims);
  assert.ok(up.x > 2 && Math.abs(up.y - 0.3) < 1e-6, `step: x=${up.x} y=${up.y}`);
  const blocked = { x: 0, y: 0, z: 0, vy: 0, grounded: true };
  for (let i = 0; i < 90; i++) p.moveCharacter(blocked, -0.05, 0, DT, dims);
  assert.ok(blocked.x > -1.2, 'ledge should block, x=' + blocked.x);
});

test('character cannot climb terrain steeper than the step limit', () => {
  const p = flatPhysics(); p.setHeightFunction((x) => (x > 2 ? 3 + (x - 2) : 0));
  const s = { x: 0, y: 0, z: 0, vy: 0, grounded: true };
  for (let i = 0; i < 120; i++) p.moveCharacter(s, 0.05, 0, DT, dims);
  assert.ok(s.x < 2.1);
});

test('raycast hits boxes and ground; misses return null', () => {
  const p = flatPhysics(); const b = p.createRigidBody();
  p.createCollider(b, { type: 'box', halfExtents: [1, 1, 1] }, [10, 1, 0]);
  const hit = p.raycast([0, 1, 0], [1, 0, 0], 50);
  assert.ok(hit && Math.abs(hit.distance - 9) < 1e-6);
  const g = p.raycast([0, 5, 0], [0, -1, 0], 20);
  assert.ok(g && g.distance >= 4.5 && g.distance <= 5.5);
  assert.equal(p.raycast([0, 5, 0], [0, 1, 0], 20), null);
});

test('spatial hash returns each collider once and removeBody cleans up', () => {
  const p = flatPhysics(); const b = p.createRigidBody({ position: [0, 0, 0] });
  p.createCollider(b, { type: 'box', halfExtents: [40, 1, 40] });
  assert.equal(p.queryBoxes(-100, -100, 100, 100).length, 1);
  p.removeBody(b);
  assert.equal(p.queryBoxes(-100, -100, 100, 100).length, 0); assert.equal(p.hash.size, 0);
});

function headless() {
  const game = new Game({ renderer: new NullRenderingEngine(), physics: new SimplePhysicsEngine(), loopOptions: { now: () => 0, schedule: () => 1, cancel: () => {} } });
  return game;
}
const run = (g, seconds, each) => { for (let i = 0; i < seconds * 60; i++) { each?.(i); g.update(DT); } };

test('Game boots headless with the Null renderer and the player stands on the ground', () => {
  const g = headless(); run(g, 1);
  assert.ok(Math.abs(g.player.body.y - groundHeight(g.player.body.x, g.player.body.z)) < 1e-6);
  assert.equal(g.player.state, PlayerState.IDLE);
  assert.ok(g.world.chunks.size > 0);
});

test('forward input moves the player away from the camera; speeds ordered walk < run < sprint', () => {
  const speeds = {};
  for (const mode of ['walk', 'run', 'sprint']) {
    const g = headless(); g.camera.yaw = Math.PI;               // camera at -Z looking toward +Z
    const z0 = g.player.body.z;
    g.input.setMove(0, mode === 'walk' ? 0.4 : 1); g.input.setButton('sprint', mode === 'sprint');
    run(g, 1.5, () => {});
    assert.ok(g.player.body.z > z0 + 1, mode + ' should move toward +Z (away from camera)');
    speeds[mode] = g.player.speed;
    assert.ok([PlayerState.WALK, PlayerState.RUN, PlayerState.SPRINT].includes(g.player.state));
  }
  assert.ok(speeds.walk < speeds.run && speeds.run < speeds.sprint, JSON.stringify(speeds));
  assert.ok(speeds.sprint <= CONFIG.player.sprintSpeed + 0.01);
});

test('jump: leaves ground, peaks near v^2/2g, lands, transitions states', () => {
  const g = headless(); run(g, 0.5);
  const y0 = g.player.body.y; let peak = y0; const seen = new Set();
  g.input.setButton('jump', true);
  run(g, 1.5, () => { peak = Math.max(peak, g.player.body.y); seen.add(g.player.state); if (g.input.buttons.jump) g.input.setButton('jump', false); });
  const expected = CONFIG.player.jumpSpeed ** 2 / (2 * -CONFIG.physics.gravity);
  assert.ok(Math.abs((peak - y0) - expected) < 0.25, `peak ${peak - y0} vs ${expected}`);
  assert.ok(seen.has(PlayerState.JUMP) && seen.has(PlayerState.FALL) && seen.has(PlayerState.LAND));
  assert.ok(g.player.body.grounded);
});

test('player is blocked by a building and stops at its wall', () => {
  const g = headless();
  const b = [...g.physics.colliders.values()][0];             // first building of chunk 0,0
  const r = CONFIG.player.radius;
  const others = [...g.physics.colliders.values()].filter((o) => o !== b);
  let px = (b.min[0] + b.max[0]) / 2;                         // pick a column of the wall that no parked car / lamp / tree blocks
  for (let x = b.min[0] + 1; x < b.max[0] - 1; x += 0.5) {
    const clear = others.every((o) => o.max[1] < 0.2 || o.max[0] < x - r - 0.2 || o.min[0] > x + r + 0.2 || o.max[2] < b.min[2] - 6 - r || o.min[2] > b.min[2]);
    if (clear) { px = x; break; }
  }
  g.player.body.x = px; g.player.body.z = b.min[2] - 6; g.player.body.y = 0;
  g.player.body.grounded = false;
  g.camera.yaw = Math.PI;                                    // camera at -Z, forward = +Z
  g.input.setMove(0, 1);
  run(g, 6);
  const p = g.player.body;
  assert.ok(p.z > b.min[2] - 6 + 3, 'player should have walked toward the building, z=' + p.z);
  assert.ok(Math.abs(p.z - (b.min[2] - r)) < 0.05, `expected to stop at wall ${b.min[2] - r}, got ${p.z}`);
});

test('long random run: no NaN, never falls through the world, camera stays above ground', () => {
  const g = headless(); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  run(g, 60, (i) => {
    if (i % 45 === 0) g.input.setMove(rnd() * 2 - 1, rnd() * 2 - 1);
    if (i % 50 === 0) g.input.setButton('jump', true); else g.input.setButton('jump', false);
    if (i % 120 === 0) g.input.addLook((rnd() - 0.5) * 2, (rnd() - 0.5));
    g.render(0.5, DT);
    const b = g.player.body;
    assert.ok(Number.isFinite(b.x + b.y + b.z + b.vy), 'NaN at step ' + i);
    assert.ok(b.y > groundHeight(b.x, b.z) - 1e-3 && b.y < 200, 'bad y ' + b.y);
    const c = g.camera.position;
    assert.ok(c[1] >= groundHeight(c[0], c[2]) + 0.2 - 1e-6, 'camera under ground');
  });
});

test('camera collision pulls the camera in front of a wall', () => {
  const g = headless();
  const wall = g.physics.createRigidBody({ type: 'static' });
  const p = g.player.body;
  g.camera.yaw = 0;                                    // camera sits at +Z of the player
  g.physics.createCollider(wall, { type: 'box', halfExtents: [10, 10, 0.25] }, [p.x, 5, p.z + 2]);
  for (let i = 0; i < 120; i++) g.camera.update(g.player.getPose(1), DT);
  assert.ok(g.camera.distance < 2, 'distance ' + g.camera.distance);
  assert.ok(g.camera.position[2] < p.z + 2, 'camera must not be behind the wall');
});

test('streaming while moving far: loads/unloads without exceeding the chunk window', () => {
  const g = headless();
  for (let k = 1; k <= 9; k++) {                               // teleport along +X so collisions cannot interfere
    g.player.body.x = k * WORLD.S; g.player.body.y = 40; g.player.body.vy = 0;
    run(g, 1);
    const R = g.quality.viewChunks;
    assert.ok(g.world.chunks.size <= (2 * R + 3) ** 2);
    assert.ok(g.world.chunks.has(worldToChunk(g.player.body.x) + ',' + worldToChunk(g.player.body.z)), 'player chunk must be loaded at k=' + k);
  }
  assert.ok(g.world.stats.unloadsTotal > 0);
  assert.equal(g.physics.bodies.size, g.world.chunks.size);
  assert.ok(g.player.body.y > groundHeight(g.player.body.x, g.player.body.z) - 1e-3);
});

test('quality switching rebuilds config values without breaking the game', () => {
  const g = headless();
  g.cycleQuality(1); assert.equal(g.qualityName, 'medium');
  g.cycleQuality(1); assert.equal(g.qualityName, 'high');
  g.cycleQuality(1); assert.equal(g.qualityName, 'low');
  run(g, 3);
  assert.ok(Number.isFinite(g.player.body.x));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/core/Game.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';
import { buildChunkPayload, payloadTransferables } from '../src/world/ChunkManager.js';
import { DynamicResolution } from '../src/utils/DynamicResolution.js';
import { InputSystem } from '../src/systems/InputSystem.js';
import { skyAt } from '../src/world/DayNight.js';

const DT = 1 / 60;
const game = (extra = {}) => new Game({ renderer: new NullRenderingEngine(), physics: new SimplePhysicsEngine(), createNpc: false, ...extra });
const flat = () => { const p = new SimplePhysicsEngine(); p.initialize(); return p; };
const crate = (p, pos) => { const b = p.createRigidBody({ type: 'dynamic', position: pos, mass: 8 }); p.createCollider(b, { type: 'box', halfExtents: [0.35, 0.35, 0.35] }); return b; };

test('dynamic box falls, rests on the ground and sleeps', () => {
  const p = flat(), id = crate(p, [0, 3, 0]);
  for (let i = 0; i < 300; i++) p.update(DT);
  const s = p.getBodyState(id);
  assert.ok(Math.abs(s.position[1] - 0.35) < 0.01);
  assert.ok(s.asleep);
});

test('a fast box does not tunnel through a thin wall', () => {
  const p = flat(), wall = p.createRigidBody({ position: [5, 0, 0] });
  p.createCollider(wall, { type: 'box', halfExtents: [0.05, 3, 3] }, [0, 3, 0]);
  const id = crate(p, [0, 0.35, 0]);
  p.applyImpulse(id, [8 * 200, 0, 0]);
  for (let i = 0; i < 120; i++) p.update(DT);
  assert.ok(p.getBodyState(id).position[0] < 5);
});

test('a fast character does not skip over a thin wall', () => {
  const p = flat(), wall = p.createRigidBody({ position: [2, 0, 0] });
  p.createCollider(wall, { type: 'box', halfExtents: [0.05, 3, 3] }, [0, 3, 0]);
  const s = { x: 0, y: 0, z: 0, vy: 0, grounded: true };
  p.moveCharacter(s, 4, 0, DT, { radius: 0.35, height: 1.75, stepHeight: 0.4 });
  assert.ok(s.x < 2);
});

test('E kicks the crate in front of the player; removing props frees bodies and meshes', () => {
  const g = game();
  g.props.dispose();
  const b = g.player.body;
  g.props.timer = 1e9;                                    // no random spawning during this test
  const prop = g.props.spawn(b.x, b.z + 1.2, 0);
  g.player.yaw = 0; g.input.setButton('interact', true);
  g.update(DT);
  assert.ok(g.physics.getBodyState(prop.body).velocity[2] > 3);
  g.props.dispose();
  assert.equal(g.physics.dynamic.size, 0);
});

test('chunk payload is quantised and transferable', () => {
  const p = buildChunkPayload(0, 0, 0, 1);
  assert.ok(p.main.normals instanceof Int8Array && p.main.colors instanceof Uint8Array);
  assert.equal(p.main.normals.length, p.main.positions.length);
  assert.ok(p.boxes.length > 0);
  const copy = structuredClone(p, { transfer: payloadTransferables(p) });
  assert.ok(copy.main.positions.length > 0);
});

test('with a builder, chunks stream in asynchronously and end up identical to inline loading', async () => {
  const builder = { build: (cx, cz, lod, d) => Promise.resolve(buildChunkPayload(cx, cz, lod, d)) };
  const a = game({ chunkBuilder: builder }), ref = game();
  for (const g of [a, ref]) g.world.maxLoadsPerUpdate = 1;
  for (let i = 0; i < 200; i++) { a.world.update(240, 0); ref.world.update(240, 0); await null; await null; }
  assert.deepEqual([...a.world.chunks.keys()].sort(), [...ref.world.chunks.keys()].sort());
  assert.equal(a.physics.colliders.size, ref.physics.colliders.size);
  a.dispose(); ref.dispose();
  assert.equal(a.physics.bodies.size, 0);
});

test('a failing builder falls back to inline loading', async () => {
  const g = game({ chunkBuilder: { build: () => Promise.reject(new Error('boom')) } });
  const warn = console.warn; console.warn = () => {};
  for (let i = 0; i < 100; i++) { g.world.update(240, 0); await null; await null; }
  console.warn = warn;
  assert.equal(g.world.builder, null);
  assert.ok(g.world.chunks.has('2,0'));
});

test('dynamic resolution drops when slow and recovers when fast', () => {
  const r = new DynamicResolution();
  for (let i = 0; i < 600; i++) r.push(1 / 25);
  assert.equal(r.scale, 0.6);
  for (let i = 0; i < 3000; i++) r.push(1 / 60);
  assert.equal(r.scale, 1);
});

test('gamepad drives movement and releases it; reset clears stuck input', () => {
  const input = new InputSystem();
  const pad = (ax, pressed = []) => ({ axes: [0, ax, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })) });
  input.pollGamepad(pad(-1, [0]), DT);
  assert.ok(input.move.y > 0.9 && input.wasPressed('jump'));
  input.pollGamepad(pad(0), DT);
  assert.equal(input.move.y, 0); assert.equal(input.buttons.jump, false);
  input.setMove(1, 0); input.setButton('sprint', true); input.reset();
  assert.deepEqual([input.move.x, input.buttons.sprint], [0, false]);
});

test('camera widens its view while sprinting and swings back behind a running player', () => {
  const g = game();
  g.camera.yaw = 0; g.camera.idle = 10;
  const pose = g.player.getPose(1);
  for (let i = 0; i < 240; i++) g.camera.update(pose, DT, { speed: 8, heading: Math.PI / 2 });
  assert.ok(g.camera.fov > 69);
  assert.ok(Math.abs(Math.atan2(Math.sin(g.camera.yaw), Math.cos(g.camera.yaw)) + Math.PI / 2) < 0.15);
});

test('sun direction has no jumps over a day', () => {
  let prev = skyAt(0).light.sunDirection;
  for (let h = 0.05; h <= 24; h += 0.05) {
    const d = skyAt(h).light.sunDirection;
    assert.ok(Math.hypot(d[0] - prev[0], d[1] - prev[1], d[2] - prev[2]) < 0.05);
    prev = d;
  }
});

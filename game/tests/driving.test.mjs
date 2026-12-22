import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/core/Game.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';

const DT = 1 / 60;
const game = () => new Game({ renderer: new NullRenderingEngine(), physics: new SimplePhysicsEngine(), createProps: false });
const run = (g, sec, each) => { for (let i = 0; i < sec / DT; i++) { g.update(DT); each?.(); } };
const press = (g) => { g.input.setButton('interact', true); g.update(DT); g.input.setButton('interact', false); };
// an empty, flat test ground: no traffic, no buildings
function arena() {
  const g = game(), car = g.driving.parked;
  g.npc.enabled = false; g.world.update = () => {};
  g.npc.vehicles.splice(0, g.npc.vehicles.length, car);
  for (const id of [...g.physics.bodies.keys()]) g.physics.removeBody(id);
  return { g, car };
}
const getIn = (g, car) => { car.yaw = 0; car._hx = 0; car._hz = 1; Object.assign(g.player.body, { x: car.x + 1.8, z: car.z }); press(g); assert.ok(g.driving.driving); };

test('a car is parked near the spawn point; E gets in and out', () => {
  const { g, car } = arena();
  assert.ok(Math.hypot(car.x - g.player.body.x, car.z - g.player.body.z) < 15);
  getIn(g, car);
  press(g);
  assert.ok(!g.driving.driving);
  assert.ok(Math.hypot(g.player.body.x - car.x, g.player.body.z - car.z) > car.W / 2);
});

test('throttle accelerates up to the limit, brake stops, then reverses', () => {
  const { g, car } = arena(); getIn(g, car);
  const z0 = car.z;
  g.input.setMove(0, 1); run(g, 3);
  assert.ok(car.u > 12 && car.u < 34 && car.z > z0 + 15, 'u ' + car.u);
  assert.equal(g.player.body.z, car.z);
  press(g); assert.ok(g.driving.driving, 'no jumping out at speed');
  g.input.setMove(0, -1); run(g, 4);
  assert.ok(car.u < -2 && car.u >= -8);
});

test('steering right turns right; the handbrake makes the car slide', () => {
  const { g, car } = arena(); getIn(g, car);
  car.yaw = 0;
  g.input.setMove(0, 1); run(g, 2);
  g.input.setMove(1, 1); run(g, 0.5);
  assert.ok(car.yaw < -0.2 && Math.abs(car.w) < 3);
  let slide = 0;
  g.input.setButton('jump', true); run(g, 0.7, () => { slide = Math.max(slide, Math.abs(car.w)); });
  assert.ok(slide > 4, 'slide ' + slide);
});

test('a wall stops the car without letting it through, and damages it', () => {
  const { g, car } = arena(); getIn(g, car);
  car.yaw = 0;
  const wz = car.z + 30, wall = g.physics.createRigidBody({ position: [car.x, 0, wz] });
  g.physics.createCollider(wall, { type: 'box', halfExtents: [20, 8, 0.2] });
  let crashes = 0; g.bus.on('car:crash', () => crashes++);
  g.input.setMove(0, 1);
  run(g, 6, () => assert.ok(car.z + car.L / 2 < wz + 0.3));
  assert.ok(crashes > 0 && car.health < 100);
});

test('driving through live traffic for a minute stays finite and keeps the car', () => {
  const g = game(), car = g.driving.parked;
  getIn(g, car);
  let i = 0;
  run(g, 60, () => { if (i++ % 90 === 0) g.input.setMove(Math.sin(i) * 0.8, i % 450 < 360 ? 1 : -1); });
  assert.ok([car.x, car.z, car.yaw, car.u].every(Number.isFinite));
  assert.ok(g.npc.vehicles.includes(car));
  g.dispose();
});

test('traffic meeting the player car from any side and at any spot does not crash the AI', () => {
  for (let seed = 0; seed < 4; seed++) {
    const g = game(), car = g.driving.parked;
    Object.assign(g.player.body, { x: car.x + 1.8, z: car.z }); car.yaw = seed * Math.PI / 2; press(g);
    let i = 0;
    run(g, 45, () => { if (i++ % 70 === 0) g.input.setMove(Math.sin(i + seed) * 0.9, i % 420 < 300 ? 1 : -1); });
    assert.ok([car.x, car.z].every(Number.isFinite));
    g.dispose();
  }
});

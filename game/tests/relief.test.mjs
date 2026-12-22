import test from 'node:test';
import assert from 'node:assert/strict';
import { groundHeight, surfaceOffset, HILL, FLAT_RADIUS } from '../src/world/WorldData.js';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';

test('relief has no sudden steps and is flat at the city edge', () => {
  for (let x = -500; x < 500; x += 4) for (let z = -500; z < 500; z += 4) {
    assert.ok(Math.abs(surfaceOffset(x + 0.5, z) - surfaceOffset(x, z)) < 0.12, `step at ${x},${z}`);
    assert.ok(Math.abs(surfaceOffset(x, z + 0.5) - surfaceOffset(x, z)) < 0.12, `step at ${x},${z}`);
  }
  assert.equal(surfaceOffset(FLAT_RADIUS, 0), 0);
});

test('a walker stays on the ground going up and down the big hill', () => {
  const physics = new SimplePhysicsEngine();
  physics.initialize({ gravity: -22 }); physics.setHeightFunction(groundHeight);
  const s = { x: HILL.x - 150, y: 0, z: HILL.z + 60, vy: 0, grounded: true };
  s.y = groundHeight(s.x, s.z);
  for (let i = 0; i < 60 * 60; i++) {
    physics.moveCharacter(s, i < 1800 ? 0.1 : -0.1, 0, 1 / 60, { radius: 0.35, height: 1.8, stepHeight: 0.4 });
    assert.ok(s.grounded && Math.abs(s.y - groundHeight(s.x, s.z)) < 1e-6, `left the ground at ${s.x.toFixed(1)}`);
  }
});

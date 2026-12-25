import test from 'node:test';
import assert from 'node:assert/strict';
import { DrivingSystem } from '../src/vehicles/DrivingSystem.js';
import { Vehicle } from '../src/ai/VehicleAI.js';

function setup(kind, offset = 0) {
  const a = new Vehicle(1, 'sedan', 0, () => 0.5), b = new Vehicle(2, kind, 0, () => 0.5);
  const sys = new DrivingSystem({ npc: { vehicles: [a, b] }, player: {}, input: {}, physics: {} });
  sys._take(a); sys._take(b); sys.car = a;
  a.x = offset; a.vz = 15; b.z = (a.L + b.L) / 2 - 0.3;
  sys._collideCars(a);
  return { sys, a, b };
}

test('the car that is hit is pushed away and the hitter slows down', () => {
  const { sys, a, b } = setup('sedan');
  assert.ok(b.vz > 5 && a.vz < 10 && sys.loose.has(b));
});

test('a heavy car moves less than a light one', () => {
  assert.ok(setup('van').b.vz < setup('hatch').b.vz);
});

test('an off-centre hit spins the other car', () => {
  assert.ok(Math.abs(setup('sedan', 0.7).b.spin) > 0.3);
});

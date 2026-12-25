import test from 'node:test';
import assert from 'node:assert/strict';
import { addDent, dentOffset, DENT } from '../src/vehicles/Damage.js';

const car = () => ({ x: 0, z: 0, _hx: 0, _hz: 1, L: 4.5, W: 1.85 });
const front = (v, speed) => addDent(v, 0, 2.25, 0, -1, speed);
const depthAt = (v) => -dentOffset(v.dents, 0, 0.65, 2.25, [0, 0, 0])[2];

test('harder hits dent deeper, soft touches do nothing', () => {
  const a = car(), b = car(), c = car();
  front(a, 8); front(b, 25);
  assert.equal(front(c, 2), false);
  assert.ok(depthAt(b) > depthAt(a) * 2);
});

test('repeated hits get worse but stay limited', () => {
  const v = car(); front(v, 15);
  const one = depthAt(v); front(v, 15); front(v, 15);
  assert.ok(depthAt(v) > one);
  for (let i = 0; i < 100; i++) front(v, 40);
  assert.ok(Math.hypot(...dentOffset(v.dents, 0, 0.65, 2.25, [0, 0, 0])) <= DENT.maxShift + 1e-9);
  assert.ok(v.dents.length <= DENT.max);
});

test('a front hit leaves the tail alone', () => {
  const v = car(); front(v, 30);
  assert.deepEqual(dentOffset(v.dents, 0, 0.65, -2.25, [0, 0, 0]), [0, 0, 0]);
});

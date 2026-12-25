import test from 'node:test';
import assert from 'node:assert/strict';
import { loadingPercent, shuffledOrder, MIN_LOAD_SECONDS } from '../src/ui/loadingLogic.js';

test('loading never finishes before the minimum time, even if the city is ready', () => {
  assert.equal(MIN_LOAD_SECONDS, 40);
  assert.equal(loadingPercent(0, true), 0);
  assert.ok(loadingPercent(39.99, true) <= 99);
  assert.equal(loadingPercent(40, true), 100);
});

test('loading waits at 99 % for a slow device and never goes backwards', () => {
  assert.equal(loadingPercent(70, false), 99);
  let last = 0;
  for (let t = 0; t <= 45; t += 0.05) { const p = loadingPercent(t, true); assert.ok(p >= last, `at ${t}`); last = p; }
});

test('slides are shuffled, complete, and the same one never shows twice in a row', () => {
  for (let n = 0; n < 200; n++) {
    const previous = n % 5, order = shuffledOrder(5, previous);
    assert.deepEqual([...order].sort(), [0, 1, 2, 3, 4]);
    assert.notEqual(order[0], previous);
  }
});

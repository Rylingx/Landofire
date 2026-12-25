import test from 'node:test';
import assert from 'node:assert/strict';
import { NpcRenderer } from '../src/ai/NpcRenderer.js';

test('the car being driven gets the detailed model even among many parked cars', () => {
  const car = (x) => ({ kind: 'sedan', external: true, x, z: 0 });
  const mine = car(0), others = Array.from({ length: 20 }, (_, i) => car(6 + i * 3));
  const self = { sys: { ctx: { player: { x: 0, z: 0 } }, vehicles: [...others, mine] }, carTemplates: { sedan: 1 } };
  assert.ok(NpcRenderer.prototype._pickDetailed.call(self).has(mine));
});

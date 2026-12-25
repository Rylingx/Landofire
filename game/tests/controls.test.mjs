import test from 'node:test';
import assert from 'node:assert/strict';
import { TouchControls, FIGHT_IDLE_SEC } from '../src/ui/TouchControls.js';
import { InputSystem } from '../src/systems/InputSystem.js';

// just enough DOM for the control layer
const el = () => {
  const set = new Set(), on = {};
  return { style: {}, className: '', innerHTML: '', on,
    classList: { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), toggle: (c, v) => (v ? set.add(c) : set.delete(c)), contains: (c) => set.has(c) },
    appendChild() {}, setAttribute() {}, addEventListener: (t, f) => { on[t] = f; }, setPointerCapture() {}, querySelectorAll: () => [] };
};
const make = () => {
  globalThis.document = { createElement: el };
  const input = new InputSystem();
  return { input, t: new TouchControls({ root: el(), input }) };
};
const ev = { preventDefault() {}, stopPropagation() {}, pointerId: 1 };
const tap = (b) => { b.on.pointerdown(ev); b.on.pointerup(ev); };

test('the first fist press opens the fight layout, the next one punches', () => {
  const { t, input } = make();
  tap(t.btnFight);
  assert.ok(t.fighting && t.layer.classList.contains('fighting') && !input.wasPressed('punch'));
  tap(t.btnFight);
  assert.ok(input.wasPressed('punch'));
});

test('the fight layout opens when attacked, closes when idle, and stays closed if dismissed', () => {
  const { t } = make();
  t.update(0.1, { engaged: true });
  assert.ok(t.fighting);
  tap(t.btnMode);
  t.update(0.1, { engaged: true });
  assert.equal(t.fighting, false);
  t.update(0.1, {}); t.update(0.1, { engaged: true });
  assert.ok(t.fighting);
  t.update(FIGHT_IDLE_SEC + 0.1, {});
  assert.equal(t.fighting, false);
});

test('the car button follows a car in reach; driving drops whatever was held on foot', () => {
  const { t, input } = make();
  t.update(0.1, { near: true });
  assert.ok(t.layer.classList.contains('near-car'));
  tap(t.btnCrouch);
  t.btnFight.on.pointerdown(ev); t.btnBlock.on.pointerdown(ev);
  t.update(0.1, { driving: true });
  assert.ok(t.layer.classList.contains('driving') && !t.fighting);
  assert.deepEqual([input.buttons.block, input.buttons.crouch, input.buttons.punch], [false, false, false]);
});

test('turning the wheel steers, letting go centres it', () => {
  const { t, input } = make();
  t.steer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
  t.steer.on.pointerdown({ ...ev, clientX: 50, clientY: 0 });
  t.steer.on.pointermove({ ...ev, clientX: 100, clientY: 50 });
  assert.ok(input.move.x > 0.7 && input.move.y === 0);
  t.steer.on.pointerup(ev);
  assert.equal(input.move.x, 0);
});

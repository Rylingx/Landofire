import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameLoop } from '../src/core/GameLoop.js';
import { EventBus } from '../src/core/EventBus.js';
import { makeRng, hash2, clamp } from '../src/utils/math.js';
import { PerformanceMonitor } from '../src/utils/PerformanceMonitor.js';
import { InputSystem } from '../src/systems/InputSystem.js';
import { RenderingEngine } from '../src/engines/rendering/RenderingEngine.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';

test('GameLoop runs the right number of fixed steps and reports alpha', () => {
  let updates = 0, lastAlpha = -1;
  const loop = new GameLoop({ fixedStep: 0.01, update: () => updates++, render: (a) => { lastAlpha = a; }, now: () => 0, schedule: () => 1, cancel: () => {} });
  loop._last = 0;
  assert.equal(loop.step(35), 3);           // 35 ms -> 3 steps of 10 ms, 5 ms left
  assert.equal(updates, 3);
  assert.ok(Math.abs(lastAlpha - 0.5) < 1e-9);
});

test('GameLoop clamps long stalls and avoids the spiral of death', () => {
  let updates = 0;
  const loop = new GameLoop({ fixedStep: 1 / 60, maxSubSteps: 5, update: () => updates++, render: () => {}, now: () => 0, schedule: () => 1, cancel: () => {} });
  loop._last = 0;
  loop.step(10_000);
  assert.ok(updates <= 5);
  assert.ok(loop.frameDt <= 0.25);
});

test('GameLoop start/stop uses injected scheduler', () => {
  const queue = []; let t = 0, frames = 0;
  const loop = new GameLoop({ update() {}, render: () => frames++, now: () => t, schedule: (cb) => { queue.push(cb); return queue.length; }, cancel: () => {} });
  loop.start();
  for (let i = 0; i < 3; i++) { t += 16; queue.shift()(); }
  assert.equal(frames, 3);
  loop.stop();
  const before = frames; if (queue.length) queue.shift()();
  assert.equal(frames, before);
});

test('EventBus emits, unsubscribes', () => {
  const b = new EventBus(); let n = 0; const off = b.on('x', () => n++);
  b.emit('x'); off(); b.emit('x'); assert.equal(n, 1);
});

test('PRNG and hash are deterministic', () => {
  const a = makeRng(5), b = makeRng(5);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
  assert.equal(hash2(3, 4, 9), hash2(3, 4, 9));
  assert.notEqual(hash2(3, 4, 9), hash2(4, 3, 9));
  assert.equal(clamp(5, 0, 1), 1);
});

test('PerformanceMonitor computes fps and requests downgrade only after sustained low fps', () => {
  const p = new PerformanceMonitor({ window: 10 });
  for (let i = 0; i < 10; i++) p.push(1 / 60);
  assert.ok(Math.abs(p.fps - 60) < 0.01);
  assert.equal(p.shouldDowngrade(), false);
  let fired = false;
  for (let i = 0; i < 60 && !fired; i++) { p.push(1 / 10); fired = p.shouldDowngrade(); }
  assert.ok(fired);
});

test('InputSystem normalises movement and tracks edge presses', () => {
  const i = new InputSystem();
  i.setMove(1, 1); assert.ok(Math.abs(Math.hypot(i.move.x, i.move.y) - 1) < 1e-9);
  i.setButton('jump', true); assert.ok(i.wasPressed('jump'));
  i.endFrame(); assert.ok(!i.wasPressed('jump')); assert.ok(i.buttons.jump);
  i.addLook(0.1, 0.2); i.addLook(0.1, 0.2);
  const l = i.consumeLook(); assert.ok(Math.abs(l.dx - 0.2) < 1e-9); assert.equal(i.consumeLook().dx, 0);
});

const methodsOf = (src, cls) => {
  const body = src.slice(src.indexOf('class ' + cls));
  return new Set([...body.matchAll(/^\s{2}(?:async\s+)?([a-zA-Z_]\w*)\s*\(/gm)].map((m) => m[1]).filter((n) => n !== 'constructor' && n !== 'if' && n !== 'for'));
};

test('Every renderer implements the full RenderingEngine contract', () => {
  const contract = [...Object.getOwnPropertyNames(RenderingEngine.prototype)].filter((n) => n !== 'constructor');
  assert.ok(contract.length >= 15);
  const nul = Object.getOwnPropertyNames(NullRenderingEngine.prototype);
  const three = methodsOf(readFileSync(new URL('../src/engines/rendering/ThreeRenderingEngine.js', import.meta.url), 'utf8'), 'ThreeRenderingEngine');
  for (const m of contract) {
    assert.ok(nul.includes(m), 'NullRenderingEngine missing ' + m);
    assert.ok(three.has(m), 'ThreeRenderingEngine missing ' + m);
  }
});

test('Gameplay/world/player code never imports Three.js directly', () => {
  const files = ['core/Game.js', 'world/ChunkManager.js', 'world/WorldData.js', 'player/PlayerController.js', 'player/ThirdPersonCamera.js', 'animation/CharacterRig.js', 'animation/ModelRig.js', 'systems/InputSystem.js'];
  for (const f of files) assert.ok(!/from\s+['"]three/.test(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')), f + ' imports three');
});

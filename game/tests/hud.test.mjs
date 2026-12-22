import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/core/Game.js';
import { PlayerStats } from '../src/systems/PlayerStats.js';
import { formatMoney, formatClock, zoneAt } from '../src/ui/StatusHud.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';

const DT = 1 / 60;
const game = (extra = {}) => new Game({ renderer: new NullRenderingEngine(), physics: new SimplePhysicsEngine(), createNpc: false, createProps: false, ...extra });
const run = (g, sec) => { for (let i = 0; i < Math.ceil(sec / DT); i++) g.update(DT); };

test('a new player has full health, no money and bare fists', () => {
  const s = new PlayerStats();
  assert.deepEqual([s.health, s.armor, s.money, s.weapon], [100, 0, 0, 'fist']);
});

test('armour soaks damage first; money never goes below zero', () => {
  const s = new PlayerStats();
  s.addArmor(30); s.damage(50);
  assert.deepEqual([s.armor, s.health], [0, 80]);
  assert.equal(s.spend(1), false); assert.equal(s.money, 0);
  s.addMoney(250); assert.equal(s.spend(100), true); assert.equal(s.money, 150);
  s.damage(NaN); s.damage(-5); assert.equal(s.health, 80);
});

test('HUD text formats', () => {
  assert.equal(formatMoney(0), '$00000000');
  assert.equal(formatMoney(350), '$00000350');
  assert.equal(formatClock(17.5), '17:30');
  assert.equal(formatClock(0), '00:00');
  assert.equal(zoneAt(0, 0), 'Times Meydanı');
});

test('a car hit and a long fall cost health, an ordinary jump does not', () => {
  const g = game();
  g.input.setButton('jump', true); g.update(DT); g.input.setButton('jump', false); run(g, 1.5);
  assert.equal(g.stats.health, 100);
  g.bus.emit('player:hit', { speed: 10 });
  assert.equal(g.stats.health, 68);
  g.player.body.y += 8; g.player.body.grounded = false; run(g, 2);
  assert.ok(g.stats.health < 68);
});

test('wasted: control is lost, then the player is back on the plaza with full health', () => {
  const g = game();
  g.stats.addMoney(40);
  g.player.body.x = 20;
  g.stats.damage(999); g.update(DT);
  assert.ok(g.wasted > 0);
  g.input.setMove(0, 1); run(g, 1);
  assert.ok(Math.abs(g.player.body.x - 20) < 0.5 && g.player.speed === 0);
  run(g, 4);
  assert.equal(g.wasted, 0);
  assert.deepEqual([g.stats.health, g.stats.money], [100, 0]);
  assert.ok(Math.hypot(g.player.body.x, g.player.body.z) < 1);
});

test('wasted at the wheel puts the player out of the car', () => {
  const g = game({ createNpc: true });
  g.driving.enter(g.driving.parked);
  g.stats.damage(999); g.update(DT);
  assert.equal(g.driving.driving, false);
  assert.equal(g.player.driving, false);
});

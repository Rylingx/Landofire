import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/core/Game.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';
import { Pedestrian, PedState } from '../src/ai/PedestrianAI.js';
import { isFighter } from '../src/combat/CombatSystem.js';
import { fightPose } from '../src/combat/fightPose.js';

const DT = 1 / 60;
const run = (g, sec, each) => { for (let i = 0; i < sec / DT; i++) { g.update(DT); each?.(); } };
const press = (g, name) => { g.input.setButton(name, true); g.update(DT); g.input.setButton(name, false); };

// empty flat ground with one pedestrian of the wanted temper standing in front of the player
function arena(fighter) {
  const g = new Game({ renderer: new NullRenderingEngine(), physics: new SimplePhysicsEngine(), createProps: false });
  g.world.update = () => {};
  for (const id of [...g.physics.bodies.keys()]) g.physics.removeBody(id);
  g.driving.streamParked = () => {};
  g.npc.vehicles.splice(0); g.driving.parked = null;
  g.npc.populated = true; g.npc.manage = () => {};
  g.update(DT);
  let ped, id = 1000;
  do { ped = new Pedestrian(id++, g.npc.rng); } while (isFighter(ped) !== fighter);
  ped.ctx = g.npc.ctx;
  const b = g.player.body;
  ped.teleport(b.x, b.z + 1.2); ped.state = PedState.IDLE; ped.until = 1e9;
  g.npc.peds.push(ped);
  g.player.yaw = 0; g.camera.yaw = Math.PI;
  return { g, ped };
}

test('a punch hurts; a brave pedestrian hits back and the player loses health', () => {
  const { g, ped } = arena(true);
  press(g, 'punch'); run(g, 0.3);
  assert.ok(ped.hp < 100);
  assert.equal(ped.state, PedState.FIGHT);
  let swung = false;
  run(g, 6, () => { if (ped.swing) swung = true; });
  assert.ok(swung);
  assert.ok(g.stats.health < 100, 'health ' + g.stats.health);
});

test('blocking soaks almost all of it', () => {
  const open = arena(true), guarded = arena(true);
  for (const { g } of [open, guarded]) { press(g, 'punch'); run(g, 0.3); }
  guarded.g.input.setButton('block', true);
  run(open.g, 8); run(guarded.g, 8);
  assert.ok(100 - guarded.g.stats.health < (100 - open.g.stats.health) * 0.5);
});

test('a timid pedestrian runs away', () => {
  const { g, ped } = arena(false);
  press(g, 'punch'); run(g, 0.3);
  assert.equal(ped.state, PedState.FLEE);
  run(g, 3);
  assert.ok(Math.hypot(ped.x - g.player.body.x, ped.z - g.player.body.z) > 6);
  assert.equal(g.stats.health, 100);
});

test('combo chains jab, cross, hook; heavy knocks down and the fighter gets up again', () => {
  const { g, ped } = arena(true);
  const kinds = [];
  g.bus.on('combat:swing', ({ kind }) => kinds.push(kind));
  for (let i = 0; i < 3; i++) { press(g, 'punch'); run(g, g.combat.cfg.moves.jab.time + 0.15); }
  assert.deepEqual(kinds, ['jab', 'cross', 'hook']);
  run(g, 1);
  ped.hp = 100; g.stats.revive();
  ped.teleport(g.player.body.x, g.player.body.z + 1.2); ped.swing = null; ped.blockT = 0; g.player.yaw = 0;
  press(g, 'heavy'); run(g, 0.6);
  assert.ok(ped.doll, 'on the ground');
  run(g, 12);
  assert.ok(!ped.doll);
  assert.ok(ped.state === PedState.FIGHT || ped.state === PedState.WALK);
});

test('beaten to zero: knocked out, stays down, then comes round and leaves', () => {
  const { g, ped } = arena(true);
  ped.hp = 5;
  press(g, 'punch'); run(g, 0.3);
  assert.equal(ped.hp, 0);
  run(g, 15);
  assert.ok(ped.doll && !ped.dead);
  run(g, 25);
  assert.ok(!ped.doll && ped.hp > 0 && ped.state !== PedState.FIGHT);
});

test('fight poses: the punching arm reaches forward at the moment of impact, numbers stay finite', () => {
  for (const kind of ['jab', 'cross', 'hook', 'heavy']) {
    for (let p = 0; p <= 1; p += 0.05) {
      const pose = fightPose({ attack: { hand: 'Right', kind, p, hitAt: 0.45 } });
      assert.ok([...pose.Right.upper, ...pose.Right.fore, pose.twist, pose.lean].every(Number.isFinite));
    }
    const hit = fightPose({ attack: { hand: 'Right', kind, p: 0.45, hitAt: 0.45 } });
    assert.ok(hit.Right.fore[0] > 0.5 && hit.Right.upper[0] > 0.5, kind);
  }
});

test('kick breaks a block and shoves; its pose lifts a leg', () => {
  const { g, ped } = arena(true);
  ped.blockT = 5;
  press(g, 'kick'); run(g, 0.5);
  assert.ok(ped.hp <= 83, 'hp ' + ped.hp);
  const pose = fightPose({ attack: { hand: 'Right', kind: 'kick', p: 0.45, hitAt: 0.45 } });
  assert.equal(pose.leg.side, 'Right');
  assert.ok(pose.leg.thigh[0] > 0.9 && pose.leg.shin[0] > 0.9);
});

test('jump becomes a dodge in a fight and steps out of the way', () => {
  const { g, ped } = arena(true);
  press(g, 'punch'); run(g, 0.5);
  assert.ok(g.combat.engaged);
  const z = g.player.body.z, yaw = g.player.yaw;
  press(g, 'jump'); run(g, 0.3);
  assert.ok(g.player.body.grounded, 'no jump');
  assert.ok(g.player.body.z < z - 1, 'stepped back');
  assert.ok(Math.abs(g.player.yaw - yaw) < 0.2, 'still facing');
  assert.ok(!ped.doll, 'the dodge does not bowl them over');
});

test('perfect block staggers the attacker and powers up the counter', () => {
  const { g, ped } = arena(true);
  press(g, 'punch'); run(g, 0.3);
  let parried = false;
  g.bus.on('combat:parry', () => { parried = true; });
  run(g, 6, () => {
    if (!parried) g.input.setButton('block', !!ped.swing && ped.swing.t > g.combat.cfg.npc.hit - 0.12);
  });
  assert.ok(parried);
});

test('a knock-out slows the game for a moment', () => {
  const { g, ped } = arena(true);
  ped.hp = 3;
  press(g, 'punch'); run(g, 0.2);
  const t = g.time; run(g, 0.3);
  assert.ok(g.time - t < 0.15);
  run(g, 1); const t2 = g.time; run(g, 1);
  assert.ok(g.time - t2 > 0.99);
});

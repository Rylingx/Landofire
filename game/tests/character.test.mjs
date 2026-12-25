import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/core/Game.js';
import { ModelRig } from '../src/animation/ModelRig.js';
import { CharacterRig } from '../src/animation/CharacterRig.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';
import { PlayerState } from '../src/player/PlayerController.js';
import { CONFIG } from '../config/game.config.js';

const M = CONFIG.player.model;

// ---- the model file itself ---------------------------------------------------------------------------
function readGlb(url) {
  const buf = readFileSync(url), dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  assert.equal(dv.getUint32(0, true), 0x46546c67, 'not a GLB');
  const jl = dv.getUint32(12, true), gl = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8')), bin = 20 + jl + 8;
  const CT = { 5126: [Float32Array, 4], 5121: [Uint8Array, 1] }, NC = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const acc = (i) => {
    const a = gl.accessors[i], bv = gl.bufferViews[a.bufferView], [T, sz] = CT[a.componentType], n = NC[a.type];
    const start = buf.byteOffset + bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
    return { n, count: a.count, data: new T(buf.buffer.slice(start, start + a.count * n * sz)) };
  };
  return { gl, acc };
}
const GLB = readGlb(new URL('../' + M.url, import.meta.url));
const NPC = readGlb(new URL('../' + CONFIG.npc.model.url, import.meta.url));
const npcNode = (name) => NPC.gl.nodes.find((n) => n.name === name);

test('character file: clips named in the config exist, the skeleton is a 20-joint humanoid', () => {
  const clips = GLB.gl.animations.map((a) => a.name);
  for (const c of Object.values(M.clips)) assert.ok(clips.includes(c), 'missing clip ' + c);
  const skin = GLB.gl.skins[0], names = skin.joints.map((j) => GLB.gl.nodes[j].name);
  assert.equal(skin.joints.length, 20);
  for (const b of ['Hips', 'Chest', 'Head', 'LeftUpperArm', 'RightUpperLeg']) assert.ok(names.includes(b), 'missing bone ' + b);
});

test('character file: height matches the config (so the in-game scale is right), feet on the ground, Y up', () => {
  const a = GLB.gl.accessors[GLB.gl.meshes[0].primitives[0].attributes.POSITION];
  assert.ok(Math.abs(a.max[1] - M.nativeHeight) < 0.01, `file is ${a.max[1]} tall, config says ${M.nativeHeight}`);
  assert.ok(Math.abs(a.min[1]) < 0.01, 'feet should be at 0');
});

test('character file: 5-10 thousand triangles, textured, skin weights add up to 1', () => {
  const prim = GLB.gl.meshes[0].primitives[0];
  const tris = GLB.gl.accessors[prim.indices].count / 3;
  assert.ok(tris >= 5000 && tris <= 10000, 'triangles: ' + tris);
  assert.equal(GLB.gl.images.length, 1);
  const w = GLB.acc(prim.attributes.WEIGHTS_0);
  for (let i = 0; i < w.count; i++) assert.ok(Math.abs(w.data[i * 4] + w.data[i * 4 + 1] + w.data[i * 4 + 2] + w.data[i * 4 + 3] - 1) < 1e-4);
});

test('pedestrian file: the player mesh split into recolourable regions, same triangles, skeleton and clips', () => {
  const tris = (g) => g.meshes.reduce((n, m) => n + g.accessors[m.primitives[0].indices].count / 3, 0);
  assert.deepEqual(NPC.gl.meshes.map((m) => m.name), ['body', 'arms', 'shirt', 'jeans', 'shoes', 'cap']);
  assert.equal(tris(NPC.gl), tris(GLB.gl));
  for (const m of NPC.gl.meshes) assert.ok(npcNode(m.name), 'missing node ' + m.name);
  assert.equal(NPC.gl.skins[0].joints.length, GLB.gl.skins[0].joints.length);
  assert.deepEqual(NPC.gl.animations.map((a) => a.name), GLB.gl.animations.map((a) => a.name));
});

// ---- ModelRig (driven through the Null renderer) ---------------------------------------------------------------------
const pose = { x: 3, y: 0.15, z: -4, yaw: 1.2 };
async function rig(r = new NullRenderingEngine()) { return { r, rig: await ModelRig.load(r, M) }; }
const animOf = (r, rig) => r.objects.get(rig.root).anim;

test('ModelRig: loads with the right scale and rotation, starts in idle, follows the player pose', async () => {
  const { r, rig: m } = await rig();
  const o = r.objects.get(m.root);
  assert.equal(o.url, M.url);
  assert.ok(Math.abs(o.opts.scale - 1.75 / M.nativeHeight) < 1e-9);
  assert.deepEqual(o.opts.rotation, M.rotation);
  assert.equal(animOf(r, m).name, M.clips.idle);
  m.update(pose, PlayerState.IDLE, 0);
  assert.deepEqual(o.position, [3, 0.15, -4]); assert.deepEqual(o.rotation, [0, 1.2, 0]);
});

test('ModelRig: every player state maps to a sensible clip and speed', async () => {
  const { r, rig: m } = await rig();
  const play = (state, speed) => { m.update(pose, state, speed); return animOf(r, m); };
  assert.equal(play(PlayerState.IDLE, 0).name, M.clips.idle);
  const walk = play(PlayerState.WALK, 2.0); assert.equal(walk.name, M.clips.walk); assert.ok(Math.abs(walk.speed - 2.0 / M.clipSpeed.walk) < 1e-9);
  const slow = play(PlayerState.WALK, 1.0); assert.ok(slow.speed < walk.speed, 'slower walk plays slower');
  const run = play(PlayerState.RUN, 5.0); assert.equal(run.name, M.clips.run); assert.ok(Math.abs(run.speed - 5.0 / M.clipSpeed.run) < 1e-9);
  const sprint = play(PlayerState.SPRINT, 8.0); assert.equal(sprint.name, M.clips.run); assert.ok(sprint.speed > run.speed && sprint.speed <= 3.2);
  for (const s of [PlayerState.JUMP, PlayerState.FALL]) { const a = play(s, 4); assert.equal(a.name, M.clips[M.airPose.clip]); assert.equal(a.paused, true); assert.equal(a.time, M.airPose.time); }
  assert.equal(play(PlayerState.LAND, 0).name, M.clips.idle);
  // no speed value may make a clip stall or run wild
  for (const sp of [0, 0.1, 100]) for (const s of [PlayerState.WALK, PlayerState.RUN, PlayerState.SPRINT]) { const a = play(s, sp); assert.ok(a.speed >= 0.6 && a.speed <= 3.2, `${s} at ${sp}: ${a.speed}`); }
});

test('ModelRig: a model without the needed clips is rejected and cleaned up', async () => {
  const r = new NullRenderingEngine(); r.modelClips = ['Idle_Breathing'];
  await assert.rejects(() => ModelRig.load(r, M), /lacks clips/);
  assert.equal(r.count('group'), 0, 'the half-loaded model must be removed');
});

// ---- Game integration -------------------------------------------------------------------------------------------------
const headless = (r = new NullRenderingEngine()) => new Game({ renderer: r, physics: new SimplePhysicsEngine(), loopOptions: { now: () => 0, schedule: () => 1, cancel: () => {} } });

test('Game starts with the primitive character and swaps in the model once it has loaded', async () => {
  const g = headless();
  assert.ok(g.rig instanceof CharacterRig);
  const events = []; g.bus.on('character', (e) => events.push(e));
  assert.equal(await g.useCharacterModel(), true);
  assert.ok(g.rig instanceof ModelRig);
  assert.deepEqual(events, [{ model: true }]);
  for (let i = 0; i < 5; i++) g.render(0.5, 1 / 60);                      // renders with the model, advances animations
  assert.ok(g.renderer.animTime > 0, 'animations are advanced every frame');
  assert.equal(g.renderer.objects.get(g.rig.root).position[0], g.player.getPose(0.5).x);
});

test('Game keeps the primitive character if the model cannot be loaded', async () => {
  const r = new NullRenderingEngine(); r.failModels = true;
  const g = headless(r), before = g.rig;
  const events = []; g.bus.on('character', (e) => events.push(e));
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(await g.useCharacterModel(), false); } finally { console.warn = warn; }
  assert.equal(g.rig, before);
  assert.equal(events[0].model, false);
  g.render(0.5, 1 / 60);                                                  // still renders fine
});

test('Game.dispose while the model is loading does not leave a model behind', async () => {
  const r = new NullRenderingEngine(), g = headless(r);
  const p = g.useCharacterModel(); g.dispose();
  assert.equal(await p, false);
  assert.equal(r.count('group'), 0);
});

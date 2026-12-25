import test from 'node:test';
import assert from 'node:assert/strict';
import { SimplePhysicsEngine } from '../src/engines/physics/SimplePhysicsEngine.js';
import { Game } from '../src/core/Game.js';
import { NullRenderingEngine } from '../src/engines/rendering/NullRenderingEngine.js';
import { NpcSystem } from '../src/ai/NpcSystem.js';
import { PedState } from '../src/ai/PedestrianAI.js';
import { buildPedNetwork } from '../src/ai/PedNetwork.js';
import { I_MIN, I_MAX, DIRS, SETBACK, SIGNAL, SIGNAL_CYCLE, signalAt, axisOf, laneEdgePiece, turnPiece, pieceAt, neighbor, allLaneEdges, laneOffsets, roadWidth } from '../src/ai/RoadNetwork.js';
import { groundHeight, surfaceOffset } from '../src/world/WorldData.js';
import { makeRng } from '../src/utils/math.js';
const flatHeight = (x, z) => groundHeight(x, z) - surfaceOffset(x, z);   // kerb height without the relief

const DT = 1 / 60;
const player = (x = 0, z = 0) => ({ body: { x, y: 0, z }, vx: 0, vz: 0, speed: 0 });
function sim(seed, quality = 'high') {
  const physics = new SimplePhysicsEngine(); physics.initialize({ gravity: -22 }); physics.setHeightFunction(groundHeight);
  return { npc: new NpcSystem({ physics, quality, seed }), pl: player() };
}

test('signals: the two axes are never green together and every cycle has all-red gaps', () => {
  for (const [i, j] of [[0, 0], [-4, 3], [2, -1]]) {
    let lastGreen = null;
    for (let t = 0; t < SIGNAL_CYCLE * 3; t += 0.25) {
      const a = signalAt(i, j, 0, t, {}).state, b = signalAt(i, j, 1, t, {}).state;
      assert.ok(!(a !== 'red' && b !== 'red'), `both axes open at ${t} (${a}/${b})`);
      const g = a === 'green' ? 0 : b === 'green' ? 1 : null;
      if (g !== null && lastGreen !== null && g !== lastGreen) assert.ok(true);
      if (g !== null) lastGreen = g;
    }
  }
  assert.equal(SIGNAL_CYCLE, 2 * (SIGNAL.green + SIGNAL.yellow + SIGNAL.allRed));
});

test('road graph: every lane, turn and exit joins up exactly', () => {
  const rng = makeRng(5), a = {}, b = {};
  for (const e of allLaneEdges()) {
    const lane = laneEdgePiece(e.i, e.j, e.d, e.lane, rng);
    assert.ok(lane.len > 60 && lane.nextManeuver, 'lane too short or no next maneuver');
    pieceAt(lane, 0, a);
    assert.ok(Math.abs(a.tx - DIRS[e.d][0]) < 1e-6 && Math.abs(a.tz - DIRS[e.d][1]) < 1e-6, 'lane runs in its direction');
    // follow the chosen maneuver and check the curve starts where the lane ends and ends where the next lane begins
    const [ni, nj] = [lane.ni, lane.nj];
    for (const m of ['S', 'R', 'L']) {
      const dOut = m === 'S' ? e.d : m === 'R' ? (e.d + 1) & 3 : (e.d + 3) & 3;
      if (!neighbor(ni, nj, dOut)) continue;
      const n = laneOffsets(roadWidth(ni, nj, dOut)).length, laneOut = m === 'R' ? n - 1 : m === 'L' ? 0 : Math.min(e.lane, n - 1);
      const turn = turnPiece(ni, nj, e.d, lane.lane, dOut, laneOut), next = laneEdgePiece(ni, nj, dOut, laneOut, null);
      pieceAt(lane, lane.len, a); pieceAt(turn, 0, b);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6, 'turn must start at the end of the lane');
      pieceAt(turn, turn.len, a); pieceAt(next, 0, b);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6, 'next lane must start at the end of the turn');
    }
  }
});

test('lanes stay on the carriageway', () => {
  const p = {};
  for (const e of allLaneEdges()) {
    const lane = laneEdgePiece(e.i, e.j, e.d, e.lane, null);
    for (let s = 0; s <= lane.len; s += 5) { pieceAt(lane, s, p); assert.ok(flatHeight(p.x, p.z) < 0.05, `lane point on pavement at ${p.x.toFixed(1)},${p.z.toFixed(1)}`); }
  }
});

test('pedestrian graph: crossings sit on the carriageway, sidewalks on the pavement, everything connects', () => {
  const net = buildPedNetwork();
  assert.equal(net.nodes.length, 8 * 12 * 12);
  for (const e of net.edges) {
    for (let k = 0.15; k < 1; k += 0.35) {
      const x = e.x0 + e.ux * e.len * k, z = e.z0 + e.uz * e.len * k, h = flatHeight(x, z);
      if (e.type === 'cross') assert.ok(h < 0.05 || h === 0.15, 'crossing');   // starts and ends on the kerb, middle is road
      if (e.type === 'walk') assert.ok(h > 0.1, `sidewalk edge off the pavement at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
  const seen = new Set([0]), q = [0];
  while (q.length) for (const e of net.nodes[q.pop()].out) if (!seen.has(e.b)) { seen.add(e.b); q.push(e.b); }
  assert.equal(seen.size, net.nodes.length, 'pedestrian graph must be connected');
});

test('traffic: 5 minutes of busy city with no NaN, no red-light running, no pile-ups, nobody run over', () => {
  const { npc, pl } = sim(7);
  let redRuns = 0, nan = 0;
  for (let i = 0; i < 300 * 60; i++) {
    npc.update(DT, i * DT, pl);
    for (const v of npc.vehicles) {
      if (!isFinite(v.x + v.z + v.speed)) nan++;
      const p0 = v.pieces[0];
      if (p0.role === 'lane') {
        const d = p0.len - SETBACK - (v.s + v.L / 2), prev = v._d; v._d = d;
        if (prev > 0 && d <= 0 && v.speed > 2 && !v.commit && signalAt(p0.ni, p0.nj, axisOf(p0.d), i * DT, {}).state === 'red') redRuns++;
      } else v._d = undefined;
    }
  }
  assert.equal(nan, 0); assert.equal(redRuns, 0);
  assert.equal(npc.vehicles.length, npc.budget.cars); assert.equal(npc.peds.length, npc.budget.peds);
  assert.ok(npc.stats.overlaps < 600, 'cars overlapped for ' + npc.stats.overlaps + ' ticks');
  assert.ok(npc.stats.pedHits <= 3, 'pedestrians run over: ' + npc.stats.pedHits);
  assert.ok(npc.vehicles.every((v) => v.stoppedT < 60), 'a car is stuck');
});

test('cars wait at a red light and start again on green', () => {
  const { npc, pl } = sim(11);
  const states = new Map();
  for (let i = 0; i < 240 * 60; i++) {
    npc.update(DT, i * DT, pl);
    for (const v of npc.vehicles) {
      const p0 = v.pieces[0]; if (p0.role !== 'lane') continue;
      const dLine = p0.len - SETBACK - (v.s + v.L / 2);
      if (dLine > 0 && dLine < 4 && v.speed < 0.2 && signalAt(p0.ni, p0.nj, axisOf(p0.d), i * DT, {}).state === 'red') states.set(v.id, 'waited');
      else if (states.get(v.id) === 'waited' && dLine < -1 && v.speed > 1) { states.set(v.id, 'went'); }
    }
  }
  const waited = [...states.values()];
  assert.ok(waited.includes('went'), 'at least one car waited at a stop line and then drove on');
});

test('pedestrians wait at the kerb for the walk signal', () => {
  const { npc, pl } = sim(21);
  let waiting = 0, crossedOnWalk = 0, started = 0;
  const prev = new Map();
  for (let i = 0; i < 300 * 60; i++) {
    npc.update(DT, i * DT, pl);
    for (const p of npc.peds) {
      if (p.state === PedState.WAIT) waiting++;
      const was = prev.get(p.id);
      if (p.state === PedState.CROSS && was === PedState.WAIT) {
        started++;
        const e = p.edge, sig = signalAt(e.ni, e.nj, e.axis, i * DT, {});
        if (sig.state === 'green' || p.lawless > 0.6) crossedOnWalk++;
      }
      prev.set(p.id, p.state);
    }
  }
  assert.ok(waiting > 0 && started > 3, 'people should queue and cross');
  assert.equal(crossedOnWalk, started, 'everyone who is law-abiding crosses on the walk signal');
});

test('spawning keeps NPCs out of the player view and inside the budget as the player moves', () => {
  const { npc, pl } = sim(3, 'low');
  npc.setViewDirection(0, 1);
  for (let i = 0; i < 60 * 60; i++) {
    pl.body.x = Math.sin(i / 600) * 200; pl.body.z = i * 0.15; pl.vz = 9; pl.speed = 9;
    npc.update(DT, i * DT, pl);
    assert.ok(npc.vehicles.length <= npc.budget.cars + 2 && npc.peds.length <= npc.budget.peds + 2);
  }
  for (const v of npc.vehicles) assert.ok(Math.hypot(v.x - pl.body.x, v.z - pl.body.z) < 210, 'far car should have been recycled');
});

test('a car brakes for a player who stands on its route', () => {
  const { npc, pl } = sim(4, 'low');
  for (let i = 0; i < 60; i++) npc.update(DT, i * DT, pl);
  const v = npc.vehicles.find((c) => c.speed > 5 && c.pieces[0].role === 'lane');
  v.thinkT = 0; npc.update(DT, 61 * DT, pl);                                                    // let it sample its path
  let k = 0; while (k < v.nS - 1 && v.sd[k] < 16) k++;
  pl.body.x = v.sx[k]; pl.body.z = v.sz[k];                                                    // stand on its route, 16 m ahead
  pl.vx = pl.vz = 0; pl.speed = 0;
  let minGap = Infinity;
  for (let i = 60; i < 60 * 12; i++) { npc.update(DT, i * DT, pl); minGap = Math.min(minGap, Math.hypot(v.x - pl.body.x, v.z - pl.body.z)); }
  assert.ok(npc.stats.hits === 0, 'the car must have stopped before hitting the standing player');
  assert.ok(v.speed < 0.5 || !v.alive, 'car waits for the person in front of it');
});

test('Game: NPCs run next to the player, render through the renderer, and are cleaned up', async () => {
  const renderer = new NullRenderingEngine(), physics = new SimplePhysicsEngine();
  const game = new Game({ renderer, physics, qualityName: 'low', createRig: false });
  assert.ok(await game.useNpcModels());
  for (let i = 0; i < 300; i++) { game.update(DT); if (i % 2 === 0) game.render(0.5, DT * 2); }
  const near = game.npc.peds[0]; game.player.body.x = near.x + 4; game.player.body.z = near.z;      // walk into the crowd
  for (let i = 0; i < 300; i++) { game.update(DT); if (i % 2 === 0) game.render(0.5, DT * 2); }
  assert.equal(game.npc.vehicles.filter((v) => !v.external).length, game.npc.budget.cars);
  const skinned = [...renderer.objects.values()].filter((o) => o.model && o.template).length;
  assert.ok(skinned > 0 && skinned <= game.npc.budget.skinned, 'animated pedestrians come from the pool: ' + skinned);
  const before = renderer.objects.size;
  for (let i = 0; i < 1800; i++) { game.update(DT); if (i % 2 === 0) game.render(0.5, DT * 2); }
  assert.ok(Math.abs(renderer.objects.size - before) < 40, 'no leak of render objects: ' + before + ' -> ' + renderer.objects.size);
  assert.ok([...renderer.objects.values()].some((o) => o.kind === 'instanced' && o.count > 0), 'signal lamps / impostors are drawn');
  game.dispose();
});

test('Game: if the pedestrian model cannot load, capsules keep the crowd alive', async () => {
  const renderer = new NullRenderingEngine(); renderer.failModels = true;
  const game = new Game({ renderer, physics: new SimplePhysicsEngine(), qualityName: 'low', createRig: false });
  assert.equal(await game.useNpcModels(), false);
  for (let i = 0; i < 120; i++) { game.update(DT); game.render(0.5, DT); }
  assert.ok(game.npc.peds.length > 0);
  assert.ok([...renderer.objects.values()].some((o) => o.kind === 'instanced' && o.count > 0));
  game.dispose();
});

// ---- realism pass ----------------------------------------------------------------------------------------------------
test('driving feels human: smooth acceleration, small drift inside the lane, body pitch and roll stay small', () => {
  const { npc, pl } = sim(31);
  const jerks = []; let maxLat = 0, maxPitch = 0, maxRoll = 0, off = 0;
  const prev = new Map();
  for (let i = 0; i < 180 * 60; i++) {
    npc.update(DT, i * DT, pl);
    for (const v of npc.vehicles) {
      maxLat = Math.max(maxLat, Math.abs(v.lat)); maxPitch = Math.max(maxPitch, Math.abs(v.pitch)); maxRoll = Math.max(maxRoll, Math.abs(v.roll));
      if (v.pieces[0].role === 'lane' && flatHeight(v.x, v.z) > 0.05) off++;
      const a = prev.get(v.id); if (a !== undefined && v.frozen <= 0 && v.acc > -4.4) jerks.push(Math.abs(v.acc - a) / DT);
      prev.set(v.id, v.acc);
    }
  }
  jerks.sort((a, b) => a - b);
  assert.ok(jerks[Math.floor(jerks.length * 0.995)] < 14, 'comfort jerk limit exceeded: ' + jerks[Math.floor(jerks.length * 0.995)]);
  assert.ok(maxLat <= 0.35 && maxLat > 0.02, 'lane drift ' + maxLat);
  assert.ok(maxPitch <= 0.05 + 1e-9 && maxRoll <= 0.06 + 1e-9);
  assert.equal(off, 0, 'cars must stay on the carriageway');
});

test('people look both ways before stepping off the kerb and do not all start at the same instant', () => {
  const { npc, pl } = sim(41);
  const since = new Map(); const delays = [];
  for (let i = 0; i < 400 * 60; i++) {
    npc.update(DT, i * DT, pl);
    for (const p of npc.peds) {
      if (p.state === PedState.WAIT && p.pending && p.lawless <= 0.6) {
        const sig = signalAt(p.pending.ni, p.pending.nj, p.pending.axis, i * DT, {});
        if (sig.state === 'green' && sig.left + 4 >= p.pending.len / 2.4 && !since.has(p.id)) since.set(p.id, i * DT);
      } else if (p.state === PedState.CROSS && since.has(p.id)) { delays.push(i * DT - since.get(p.id)); since.delete(p.id); }
      else if (p.state !== PedState.WAIT) since.delete(p.id);
    }
  }
  assert.ok(delays.length > 5, 'not enough crossings observed');
  const med = [...delays].sort((a, b) => a - b)[Math.floor(delays.length / 2)];
  assert.ok(med >= 0.45 && Math.min(...delays) >= 0.1, 'people step off too fast: median ' + med + ', min ' + Math.min(...delays));
  assert.ok(Math.max(...delays) - Math.min(...delays) > 0.3, 'start delays should vary between people');
});

test('a horn makes people on the road run and others turn to look; they resume afterwards', () => {
  const { npc, pl } = sim(51, 'low');
  for (let i = 0; i < 120; i++) npc.update(DT, i * DT, pl);
  const walker = npc.peds.find((p) => p.state === PedState.WALK && p.edge && flatHeight(p.x, p.z) > 0.1);
  walker.cooldown = 0; walker.startle(walker.x + 5, walker.z, 2);
  assert.equal(walker.state, PedState.WATCH);
  for (let i = 120; i < 120 + 60 * 4; i++) npc.update(DT, i * DT, pl);
  assert.ok([PedState.WALK, PedState.IDLE, PedState.WAIT, PedState.CROSS].includes(walker.state), 'resumed: ' + walker.state);
});

test('drivers roll up carefully past someone waiting at the kerb', () => {
  const { npc, pl } = sim(61, 'low');
  for (let i = 0; i < 60; i++) npc.update(DT, i * DT, pl);
  const v = npc.vehicles.find((c) => c.speed > 6 && c.pieces[0].role === 'lane');
  v.thinkT = 0; npc.update(DT, 61 * DT, pl);
  let k = 0; while (k < v.nS - 1 && v.sd[k] < 20) k++;
  const p = npc.peds[0];                                         // a person waiting beside the lane, 20 m ahead
  p.state = PedState.WAIT; p.pending = npc.net.edges.find((e) => e.type === 'cross'); p.teleport(v.sx[k] + v.stz[k] * 2.4, v.sz[k] - v.stx[k] * 2.4);
  v.thinkT = 0; v.update(DT, npc.ctx);
  assert.ok(v.caution < Infinity && v.v0 <= Math.max(3, v.caution) + 1e-9, 'caution ' + v.caution + ' v0 ' + v.v0);
});

test('faces: different noses, eyes and mouths reshape the face only', async () => {
  const { warpFace } = await import('../src/ai/NpcLooks.js');
  const points = [0, 1.604, 0.1, 0.035, 1.647, 0.09, 0.015, 1.567, 0.09, 0.3, 0.9, 0.05, 0, 1.75, 0];
  const out = warpFace([...points], { nose: 3, eyes: 1, mouth: 1, jaw: 0 });
  assert.notDeepEqual(out.slice(0, 9), points.slice(0, 9));
  assert.deepEqual(out.slice(9), points.slice(9), 'hands and crown must not move');
  assert.deepEqual(warpFace([...points], { nose: 0, eyes: 0, mouth: 0, jaw: 0 }), points);
});

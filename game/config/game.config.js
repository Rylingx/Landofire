// Central, engine-independent configuration. No rendering-library imports here.
export const CONFIG = Object.freeze({
  version: '0.9.0',
  physics: { fixedStep: 1 / 60, maxSubSteps: 5, gravity: -22 },
  quality: {
    low:    { pixelRatio: 1.5, minScale: 0.8, shadows: false, viewChunks: 2, fog: 190, treeDensity: 0.4, detail: false, fps: 60 },
    medium: { pixelRatio: 1.5, shadows: false, viewChunks: 3, fog: 300, treeDensity: 0.7, detail: false, fps: 60 },
    high:   { pixelRatio: 2,   shadows: true,  viewChunks: 4, fog: 440, treeDensity: 1.0, detail: true, fps: 0 }
  },
  defaultQuality: 'low',
  world: {
    chunkSize: 120,         // meters per chunk side; one city block == one chunk
    // road widths per street index and the district map live in world/WorldData.js
    seed: 1337
  },
  player: {
    height: 1.75, radius: 0.35,
    walkSpeed: 2.0, runSpeed: 5.0, sprintSpeed: 8.0,
    jumpSpeed: 7.5, acceleration: 30, airControl: 0.35,
    stepHeight: 0.4, maxSlopeDeg: 50,
    // Skinned glTF player character, built by tools/build_hero.py. Engine-neutral data: ModelRig reads it, the renderer applies it.
    model: {
      url: 'assets/characters/hero.glb',
      height: 1.75,                      // metres in the game world
      nativeHeight: 1.773,               // height of the model file (feet at 0, Y up); scale = height / nativeHeight
      rotation: [0, 0, 0],               // the file is already Y-up and faces +Z
      vertexColorMaterial: false,        // keep the file's own textured material
      clips: { idle: 'Idle_Breathing', walk: 'Walk_Loop', run: 'Run_Loop' },
      clipSpeed: { walk: 1.5, run: 3.2 },   // ground speed (m/s) at which each clip plays at 1x without foot sliding
      airPose: { clip: 'run', time: 0 }     // no jump clip in the file: the run stride at its widest is held while airborne
    }
  },
  // NPC traffic and crowds (src/ai). Budgets per quality level; radii in metres around the player.
  npc: {
    // Same mesh, skeleton and clips as the player (built by tools/build_hero.py), split into recolourable regions.
    // Each pedestrian's clothes, skin, hair and cap come from src/ai/NpcLooks.js.
    model: {
      url: 'assets/characters/npc.glb',
      height: 1.75, nativeHeight: 1.773,
      rotation: [0, 0, 0],
      clips: { idle: 'Idle_Breathing', walk: 'Walk_Loop', run: 'Run_Loop' },
      clipSpeed: { walk: 1.5, run: 3.2 },
      airPose: { clip: 'run', time: 0 }
    },
    quality: {
      low:    { peds: 22, cars: 12, skinned: 5, detailedCars: 4 },
      medium: { peds: 38, cars: 20, skinned: 8 },
      high:   { peds: 64, cars: 32, skinned: 14 }
    },
    spawn: { pedMin: 35, pedMax: 105, pedDespawn: 130, carMin: 60, carMax: 170, carDespawn: 200 },
    skinnedRange: 40,                       // pedestrians closer than this get the animated glTF model (the nearest ones, up to the pool size), farther ones a cheap capsule
  },
  driving: {
    enterReach: 1.8, enterMaxSpeed: 6, exitMaxSpeed: 3, forgetDistance: 150,
    brake: 16, reverseAccel: 5, reverseTop: 8, handbrake: 7,
    grip: 8, gripHandbrake: 1.4,                          // how fast sideways sliding dies out (1/s)
    steerLock: 0.62, steerFade: 14, steerResponse: 7,
    // body on its springs (GTA IV style): radians of lean per m/s² of acceleration, limits in radians / metres
    suspension: { pitchGain: 0.0065, rollGain: 0.0085, maxPitch: 0.1, maxRoll: 0.13, maxHeave: 0.09, centreHeight: 0.55 },
    // freq: spring frequency (Hz, lower = softer); damping: below 1 the body rocks back before settling;
    // lean: how far this body leans; turnIn: how quickly the mass starts to rotate (1/s, lower = heavier)
    springs: {
      vaz: { freq: 1.35, damping: 0.26, lean: 1.1, turnIn: 9 }, sedan: { freq: 1.4, damping: 0.3, lean: 1, turnIn: 8.5 },
      taxi: { freq: 1.35, damping: 0.27, lean: 1.05, turnIn: 8.5 }, hatch: { freq: 1.6, damping: 0.34, lean: 0.85, turnIn: 10 },
      suv: { freq: 1.2, damping: 0.28, lean: 1.2, turnIn: 7 }, van: { freq: 1.1, damping: 0.3, lean: 1.25, turnIn: 6 }
    },
    // automatic gearbox: upshift speeds as a share of top speed, pull of each gear, seconds the drive is cut in a shift
    gearbox: { up: [0.18, 0.36, 0.56, 0.77], pull: [1.25, 1.12, 1, 0.9, 0.82], shiftSec: 0.22, shiftPower: 0.1 },
    cars: {                                               // m/s top speed, m/s² acceleration
      sedan: { top: 34, accel: 8 }, vaz: { top: 32, accel: 7.5 }, taxi: { top: 33, accel: 7.5 }, hatch: { top: 31, accel: 8.5 }, suv: { top: 30, accel: 7 }, van: { top: 26, accel: 5.5 }
    },
    camera: { distance: 5.6, height: 1.6, shoulder: 0, minDistance: 2.5, smoothing: 40, sprintFrom: 8, sprintFov: 6, sprintDistance: 0.4, recentreDelay: 0.9, recentreRate: 3.2 }
  },
  // detailed sedan: how many at once, up to what distance (m), and its wheel geometry
  carModel: { max: 8, range: 70, kinds: { vaz: { url: 'assets/vehicles/vaz.glb', wheelRadius: 0.287, wheelBase: 2.44 }, sedan: { url: 'assets/vehicles/sedan.glb', wheelRadius: 0.33, wheelBase: 2.74 }, taxi: { url: 'assets/vehicles/taxi.glb', wheelRadius: 0.33, wheelBase: 2.74 }, hatch: { url: 'assets/vehicles/hatch.glb', wheelRadius: 0.31, wheelBase: 2.4 }, suv: { url: 'assets/vehicles/suv.glb', wheelRadius: 0.39, wheelBase: 2.9 }, van: { url: 'assets/vehicles/van.glb', wheelRadius: 0.36, wheelBase: 3.45 } } },
  // health rules: speeds in m/s, damage in health points (of 100)
  damage: {
    carHitFrom: 2, carHit: 4,            // knocked by a car: (speed - from) * factor
    crashFrom: 9, crash: 2,              // crashing while driving
    fallFrom: 11, fall: 7,               // landing speed; an ordinary jump lands at about 7.5
    wastedSec: 4, hospitalFee: 100       // never takes more money than the player has
  },
  // fist fighting (src/combat). Times in seconds, reach in metres, damage in health points (of 100).
  combat: {
    fighterShare: 0.45,              // share of pedestrians who hit back; the rest run
    stamina: 100, regen: 26, comboWindow: 0.45, readySec: 3, alarmRadius: 10, knockOutSec: 25,
    moves: {   // hit: when the fist lands; push: how far the victim is shoved; knockDown: throws them off their feet
      jab:   { time: 0.34, hit: 0.14, reach: 1.6, damage: 8,  cost: 7,  stagger: 0.3,  push: 1.0 },
      cross: { time: 0.42, hit: 0.19, reach: 1.7, damage: 11, cost: 9,  stagger: 0.36, push: 1.4 },
      hook:  { time: 0.56, hit: 0.27, reach: 1.6, damage: 16, cost: 13, stagger: 0.55, push: 2.4 },
      heavy: { time: 0.85, hit: 0.46, reach: 1.8, damage: 26, cost: 26, stagger: 0.6,  push: 2.5, knockDown: 4.8 },
      kick:  { time: 0.7,  hit: 0.32, reach: 2.0, damage: 17, cost: 18, stagger: 0.55, push: 4.2 }
    },
    dodge: { time: 0.34, speed: 5.5, cost: 14 },
    parry: { window: 0.25, stun: 0.95, counterSec: 1.3, counterBonus: 1.6 },   // block raised just before the fist lands
    groupSize: 3, joinChance: 0.5,   // friends of the same temper may step in, up to this many fighters
    slowMo: { heavy: [0.07, 0.1], ko: [0.7, 0.35] },                           // [real seconds, game speed]
    npc: { time: 0.9, hit: 0.48, reach: 1.55, damage: [5, 9], pause: [0.5, 1.4], blockChance: 0.35 }
  },
  // loose crates and barrels around the player, per quality level
  props: { low: 8, medium: 14, high: 24 },
  camera: {
    fov: 65, sprintFov: 5, sprintDistance: 0.25, sprintFrom: 5.5,   // slightly wider and further while sprinting
    shoulder: 0.45,                                                // metres to the right of the head
    recentreDelay: 1.6, recentreRate: 1.2,                         // swing back behind the player when left alone
    distance: 3.6, minDistance: 1.2, height: 1.6,
    minPitch: -0.5, maxPitch: 1.2, smoothing: 16, sensitivity: 0.005
  }
});

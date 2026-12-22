// Central, engine-independent configuration. No rendering-library imports here.
export const CONFIG = Object.freeze({
  version: '0.9.0',
  physics: { fixedStep: 1 / 60, maxSubSteps: 5, gravity: -22 },
  quality: {
    low:    { pixelRatio: 1,   shadows: false, viewChunks: 2, fog: 190, treeDensity: 0.4 },
    medium: { pixelRatio: 1.5, shadows: false, viewChunks: 3, fog: 300, treeDensity: 0.7 },
    high:   { pixelRatio: 2,   shadows: true,  viewChunks: 4, fog: 440, treeDensity: 1.0 }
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
    // Skinned glTF character (assets/characters/player.glb). Engine-neutral data: ModelRig reads it, the renderer applies it.
    model: {
      url: 'assets/characters/player.glb',
      height: 1.75,                      // metres in the game world
      nativeHeight: 2.925,               // height of the model file in its own units (feet at 0, Z up); scale = height / nativeHeight
      rotation: [-Math.PI / 2, 0, 0],    // the file is Z-up and faces -Y; this makes it Y-up and facing +Z like the game
      clips: { idle: 'Idle_Breathing', walk: 'Walk_Loop', run: 'Run_Loop' },
      clipSpeed: { walk: 1.2, run: 2.7 },   // ground speed (m/s) at which each clip plays at 1x without foot sliding
      airPose: { clip: 'run', time: 0 }     // no jump clip in the file: the run stride at its widest is held while airborne
    }
  },
  // NPC traffic and crowds (src/ai). Budgets per quality level; radii in metres around the player.
  npc: {
    quality: {
      low:    { peds: 22, cars: 12, skinned: 5 },
      medium: { peds: 38, cars: 20, skinned: 8 },
      high:   { peds: 64, cars: 32, skinned: 14 }
    },
    spawn: { pedMin: 35, pedMax: 105, pedDespawn: 130, carMin: 60, carMax: 170, carDespawn: 200 },
    skinnedRange: 40,                       // pedestrians closer than this get the animated glTF model (the nearest ones, up to the pool size), farther ones a cheap capsule
    tints: [0xffffff, 0xd8c8b8, 0xc0d0e0, 0xe0c0c0, 0xb8c8b0, 0xc8b0d0]
  },
  driving: {
    enterReach: 1.8, enterMaxSpeed: 6, exitMaxSpeed: 3, forgetDistance: 150,
    brake: 16, reverseAccel: 5, reverseTop: 8, handbrake: 7,
    grip: 8, gripHandbrake: 1.4,                          // how fast sideways sliding dies out (1/s)
    steerLock: 0.62, steerFade: 14, steerResponse: 7,
    cars: {                                               // m/s top speed, m/s² acceleration
      sedan: { top: 34, accel: 8 }, taxi: { top: 33, accel: 7.5 }, hatch: { top: 31, accel: 8.5 }, suv: { top: 30, accel: 7 }, van: { top: 26, accel: 5.5 }
    },
    camera: { distance: 8, height: 1.9, shoulder: 0, minDistance: 2.5, smoothing: 16, sprintFrom: 8, sprintFov: 14, sprintDistance: 1.6, recentreDelay: 0.9, recentreRate: 3.2 }
  },
  // health rules: speeds in m/s, damage in health points (of 100)
  damage: {
    carHitFrom: 2, carHit: 4,            // knocked by a car: (speed - from) * factor
    crashFrom: 9, crash: 2,              // crashing while driving
    fallFrom: 11, fall: 7,               // landing speed; an ordinary jump lands at about 7.5
    wastedSec: 4, hospitalFee: 100       // never takes more money than the player has
  },
  // loose crates and barrels around the player, per quality level
  props: { low: 8, medium: 14, high: 24 },
  camera: {
    fov: 65, sprintFov: 9, sprintDistance: 0.7, sprintFrom: 5.5,   // wider and further while sprinting
    shoulder: 0.45,                                                // metres to the right of the head
    recentreDelay: 1.6, recentreRate: 1.2,                         // swing back behind the player when left alone
    distance: 5.5, minDistance: 1.2, height: 1.6,
    minPitch: -0.5, maxPitch: 1.2, smoothing: 10, sensitivity: 0.005
  }
});

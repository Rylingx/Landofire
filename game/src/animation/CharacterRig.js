import { PlayerState } from '../player/PlayerController.js';
import { damp } from '../utils/math.js';

// Procedural humanoid built from primitives through RenderingEngine groups.
// Animation is pure maths on joint angles (walk/run/sprint cycles, jump, fall, land),
// so it works unchanged with any renderer. Replace with a skinned glTF later.
const SKIN = 0xd9a77e, SHIRT = 0x2c5a8c, PANTS = 0x2a2d35, SHOE = 0x151515, HAIR = 0x2b1d14;

export class CharacterRig {
  constructor(renderer) {
    this.r = renderer;
    const m = (color) => renderer.createMaterial({ color, roughness: 0.85 });
    const skin = m(SKIN), shirt = m(SHIRT), pants = m(PANTS), shoe = m(SHOE), hair = m(HAIR);
    const mk = (geometry, material, position, extra = {}) => renderer.createMesh({ geometry, material, position, castShadow: true, ...extra });

    // Hierarchy: root > hips > (torso > head, arms) and legs. Each joint is a group.
    this.root = renderer.createGroup();
    this.joints = {};
    const joint = (name, parent, pos) => { const g = renderer.createGroup(); renderer.setTransform(g, { position: pos }); renderer.addToGroup(parent, g); this.joints[name] = { h: g, pos: [...pos] }; return g; };
    const add = (parent, mesh, pos) => { renderer.setTransform(mesh, { position: pos }); renderer.addToGroup(parent, mesh); };

    const hips = joint('hips', this.root, [0, 0.95, 0]);
    add(hips, mk({ type: 'box', w: 0.36, h: 0.22, d: 0.2 }, pants, [0, 0, 0]), [0, 0, 0]);
    const torso = joint('torso', hips, [0, 0.12, 0]);
    add(torso, mk({ type: 'box', w: 0.44, h: 0.56, d: 0.24 }, shirt, [0, 0, 0]), [0, 0.28, 0]);
    const head = joint('head', torso, [0, 0.62, 0]);
    add(head, mk({ type: 'sphere', r: 0.13, segments: 10 }, skin, [0, 0, 0]), [0, 0.13, 0]);
    add(head, mk({ type: 'box', w: 0.27, h: 0.09, d: 0.27 }, hair, [0, 0, 0]), [0, 0.24, -0.01]);
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'L' : 'R';
      const sh = joint('shoulder' + n, torso, [s * 0.28, 0.52, 0]);
      add(sh, mk({ type: 'box', w: 0.11, h: 0.5, d: 0.11 }, shirt, [0, 0, 0]), [0, -0.22, 0]);
      add(sh, mk({ type: 'sphere', r: 0.055, segments: 6 }, skin, [0, 0, 0]), [0, -0.5, 0]);
      const hp = joint('hip' + n, hips, [s * 0.1, -0.1, 0]);
      add(hp, mk({ type: 'box', w: 0.15, h: 0.8, d: 0.16 }, pants, [0, 0, 0]), [0, -0.38, 0]);
      add(hp, mk({ type: 'box', w: 0.16, h: 0.08, d: 0.28 }, shoe, [0, 0, 0]), [0, -0.8, 0.05]);
    }
    this.phase = 0; this.pose = { swing: 0, lean: 0, bob: 0, armUp: 0, crouch: 0 };
  }

  setJoint(name, rot) {
    const j = this.joints[name];
    this.r.setTransform(j.h, { rotation: rot, position: j.pos });
  }

  update(pose, state, speed, dt, walkSpeed) {
    const target = { swing: 0, lean: 0, bob: 0, armUp: 0, crouch: 0 };
    const stride = Math.min(1.6, speed / walkSpeed);
    if (state === PlayerState.WALK || state === PlayerState.RUN || state === PlayerState.SPRINT) {
      this.phase += dt * (3.2 + speed * 1.1);
      target.swing = 0.35 + 0.22 * stride; target.lean = state === PlayerState.SPRINT ? 0.32 : state === PlayerState.RUN ? 0.18 : 0.05;
      target.bob = 0.03 + 0.015 * stride;
    } else if (state === PlayerState.JUMP) { target.swing = 0.9; target.armUp = 1.0; target.lean = -0.05; }
    else if (state === PlayerState.FALL) { target.swing = 0.5; target.armUp = 0.7; }
    else if (state === PlayerState.LAND) { target.crouch = 0.14; target.lean = 0.2; }
    for (const k of Object.keys(target)) this.pose[k] = damp(this.pose[k], target[k], 14, dt);

    const p = this.pose, s = Math.sin(this.phase), airborne = state === PlayerState.JUMP || state === PlayerState.FALL;
    const legL = airborne ? -p.swing * 0.8 : s * p.swing, legR = airborne ? p.swing * 0.6 : -s * p.swing;
    this.setJoint('hipL', [legL, 0, 0]); this.setJoint('hipR', [legR, 0, 0]);
    this.setJoint('shoulderL', [airborne ? -p.armUp * 1.6 : -s * p.swing * 0.9, 0, 0.08]);
    this.setJoint('shoulderR', [airborne ? -p.armUp * 1.6 : s * p.swing * 0.9, 0, -0.08]);
    this.setJoint('torso', [p.lean, 0, 0]);
    this.r.setTransform(this.joints.hips.h, { position: [0, 0.95 - p.crouch + Math.abs(Math.cos(this.phase)) * p.bob, 0], rotation: [0, 0, 0] });
    this.r.setTransform(this.root, { position: [pose.x, pose.y, pose.z], rotation: [0, pose.yaw, 0] });
  }

  dispose() { this.r.remove(this.root); }
}

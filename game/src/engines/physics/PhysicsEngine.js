// Abstract physics interface (static colliders + kinematic character queries in Phase 1-2;
// rigid bodies / vehicle constraints are added in Phase 3 behind the same contract).
export class PhysicsEngine {
  initialize(/* { gravity } */) { throw new Error('not implemented'); }
  createRigidBody(/* { type:'static'|'dynamic'|'kinematic', position, mass } */) { throw new Error('not implemented'); }
  // shape: { type:'box', halfExtents:[x,y,z] } | { type:'cylinder'|'capsule', radius, height }
  createCollider(/* bodyId, shape, offset */) { throw new Error('not implemented'); }
  applyForce(/* bodyId, force */) { throw new Error('not implemented'); }
  applyImpulse(/* bodyId, impulse */) { throw new Error('not implemented'); }
  raycast(/* origin, direction, maxDist */) { throw new Error('not implemented'); }
  update(/* fixedDt */) { throw new Error('not implemented'); }
  getBodyState(/* bodyId */) { throw new Error('not implemented'); }
  removeBody(/* bodyId */) { throw new Error('not implemented'); }
}

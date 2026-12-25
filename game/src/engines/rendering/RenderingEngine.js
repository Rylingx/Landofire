// Abstract rendering interface. Gameplay code talks ONLY to this contract.
// Handles are opaque: gameplay never receives a library-specific object.
// Descriptors are plain data (see docs in README "Rendering contract").
export class RenderingEngine {
  initialize(/* { canvas, quality } */) { throw new Error('not implemented'); }
  resize(/* width, height, pixelRatio */) { throw new Error('not implemented'); }
  render(/* alpha */) { throw new Error('not implemented'); }
  createMaterial(/* { color, roughness, metalness, emissive, map } */) { throw new Error('not implemented'); }
  // geometry: { type:'box'|'plane'|'cylinder'|'sphere'|'cone'|'buffer', ...params }
  createMesh(/* { geometry, material, position, rotation, scale, castShadow, receiveShadow } */) { throw new Error('not implemented'); }
  createInstancedMesh(/* { geometry, material, count } */) { throw new Error('not implemented'); }
  setInstanceTransform(/* handle, index, { position, rotationY, scale } */) { throw new Error('not implemented'); }
  finalizeInstances(/* handle, count */) { throw new Error('not implemented'); }
  // Loads a skinned/animated model. opts: { scale, rotation:[x,y,z], castShadow, vertexColorMaterial }.
  // Returns one handle (a group you move with setTransform); the model's feet stay at the group origin.
  async loadModel(/* url, opts */) { throw new Error('not implemented'); }
  // Crowd models: load a glTF once as a template, then stamp out cheap independent copies (own skeleton + animation state,
  // shared geometry). opts of instantiateModel: { tint } multiplies the vertex colours so copies look different.
  async loadModelTemplate(/* url, opts */) { throw new Error('not implemented'); }
  instantiateModel(/* template, { tint } */) { throw new Error('not implemented'); }
  getAnimationNames(/* handle */) { throw new Error('not implemented'); }
  setNodeRotation(/* handle, name, x, y */) { throw new Error('not implemented'); }
  setNodePose(/* handle, name, position, rotation */) { throw new Error('not implemented'); }
  setNodeLift(/* handle, name, rest, lift */) { throw new Error('not implemented'); }
  setNodeVisible(/* handle, name, visible */) { throw new Error('not implemented'); }
  setNodePaint(/* handle, name, color */) { throw new Error('not implemented'); }
  deformNode(/* handle, name, fn(x, y, z, out) or null */) { throw new Error('not implemented'); }
  // Dresses a copy of the NPC model (colours, sleeves, cap) from a look made by src/ai/NpcLooks.js.
  setCharacterLook(/* handle, look */) { throw new Error('not implemented'); }
  enableCulling(/* handle */) { throw new Error('not implemented'); }
  // Cross-fades the model to a clip. opts: { fade (s), speed (time scale), time (start/hold position in s), paused }
  playAnimation(/* handle, name, opts */) { throw new Error('not implemented'); }
  updateAnimations(/* dt */) { throw new Error('not implemented'); }
  setTransform(/* handle, { position, rotation, scale, order } */) { throw new Error('not implemented'); }
  setVisible(/* handle, bool */) { throw new Error('not implemented'); }
  addToGroup(/* groupHandle, childHandle */) { throw new Error('not implemented'); }
  createGroup() { throw new Error('not implemented'); }
  setCamera(/* { position, target, fov } */) { throw new Error('not implemented'); }
  updateLighting(/* { sunDirection, sunColor, sunIntensity, ambientColor, ambientIntensity, skyColor, fogColor, fogFar } */) { throw new Error('not implemented'); }
  remove(/* handle */) { throw new Error('not implemented'); }
  getStats() { return { drawCalls: 0, triangles: 0, geometries: 0, textures: 0 }; }
  dispose() { throw new Error('not implemented'); }
  createGlowMaterial() { return this.createMaterial({}); }
  setGlow() {}
  setQuality(/* preset */) {}
  followSun(/* x, z */) {}
}

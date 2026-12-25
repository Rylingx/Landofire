import { RenderingEngine } from './RenderingEngine.js';

// Headless implementation: records state, draws nothing. Used by automated tests
// and proves that gameplay code does not depend on Three.js.
export class NullRenderingEngine extends RenderingEngine {
  constructor() { super(); this.objects = new Map(); this._n = 1; this.camera = null; this.renders = 0; this.lighting = {}; }
  initialize() {}
  resize() {}
  render() { this.renders++; }
  createMaterial(d) { const id = this._n++; this.objects.set(id, { kind: 'material', ...d }); return id; }
  createMesh(d) { const id = this._n++; this.objects.set(id, { kind: 'mesh', visible: true, ...d }); return id; }
  createGroup() { const id = this._n++; this.objects.set(id, { kind: 'group', visible: true, children: [] }); return id; }
  addToGroup(g, c) { this.objects.get(g).children.push(c); }
  createInstancedMesh(d) { const id = this._n++; this.objects.set(id, { kind: 'instanced', visible: true, ...d, transforms: [] }); return id; }
  setInstanceTransform(h, i, t) { this.objects.get(h).transforms[i] = t; }
  finalizeInstances(h, count) { this.objects.get(h).count = count; }
  async loadModel(url, opts = {}) {
    if (this.failModels) throw new Error('model load failed: ' + url);
    const id = this.createGroup(), o = this.objects.get(id);
    Object.assign(o, { model: true, url, opts, clips: this.modelClips ?? ['Idle_Breathing', 'Walk_Loop', 'Run_Loop'], anim: null, animCalls: 0 });
    return id;
  }
  async loadModelTemplate(url, opts = {}) {
    if (this.failModels) throw new Error('model load failed: ' + url);
    const id = this._n++; this.objects.set(id, { kind: 'template', url, opts, clips: this.modelClips ?? ['Idle_Breathing', 'Walk_Loop', 'Run_Loop'] });
    return id;
  }
  instantiateModel(template, { tint = 0xffffff } = {}) {
    const id = this.createGroup(), o = this.objects.get(id);
    Object.assign(o, { model: true, template, tint, clips: this.objects.get(template).clips, anim: null, animCalls: 0 });
    return id;
  }
  setCharacterLook(h, look) { this.objects.get(h).look = look; }
  setNodeRotation(h, name, x, y) { const o = this.objects.get(h); (o.nodes ||= {})[name] = { ...o.nodes?.[name], x, y }; }
  setNodePose(h, name, position, rotation) { const o = this.objects.get(h); (o.nodes ||= {})[name] = { ...o.nodes?.[name], position, rotation }; }
  setNodeLift(h, name, rest, lift) { const o = this.objects.get(h); (o.nodes ||= {})[name] = { ...o.nodes?.[name], lift }; }
  setNodeVisible(h, name, visible) { const o = this.objects.get(h); (o.nodes ||= {})[name] = { ...o.nodes?.[name], visible }; }
  setNodePaint(h, name, color) { const o = this.objects.get(h); (o.nodes ||= {})[name] = { ...o.nodes?.[name], color }; }
  enableCulling() {}
  deformNode(h, name, fn) { const o = this.objects.get(h); (o.deformed ||= {})[name] = !!fn; }
  getAnimationNames(h) { return this.objects.get(h)?.clips ?? []; }
  playAnimation(h, name, opts = {}) { const o = this.objects.get(h); if (o?.clips.includes(name)) { o.anim = { name, ...opts }; o.animCalls++; } }
  updateAnimations(dt) { this.animTime = (this.animTime ?? 0) + dt; }
  setTransform(h, t) { Object.assign(this.objects.get(h), t); }
  setVisible(h, v) { const o = this.objects.get(h); if (o) o.visible = v; }
  setCamera(c) { this.camera = c; }
  updateLighting(l) { Object.assign(this.lighting, l); }
  followSun() {}
  setQuality(q) { this.quality = q; }
  remove(h) { this.objects.delete(h); }
  removeAndDispose(h) { this.objects.delete(h); }
  count(kind) { let n = 0; for (const o of this.objects.values()) if (o.kind === kind) n++; return n; }
  getStats() { return { drawCalls: this.count('mesh') + this.count('instanced'), triangles: 0, geometries: 0, textures: 0 }; }
  dispose() { this.objects.clear(); }
  createGlowMaterial() { return this.createMaterial({}); }
  setGlow() {}
}

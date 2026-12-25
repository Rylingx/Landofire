import { PlayerState } from '../player/PlayerController.js';
import { clamp } from '../utils/math.js';

// Skinned glTF character driven through the RenderingEngine interface (no Three.js import here).
// Same public surface as CharacterRig (update / dispose), so Game can swap one for the other.
//
// The file has three clips (idle, walk, run) and no jump clip:
//   * walk / run play at a speed matched to the real ground speed, so the feet do not slide;
//   * sprint is the run clip played faster;
//   * jump / fall hold the widest run stride (a leap pose); landing eases back through the idle clip.
export class ModelRig {
  static async load(renderer, cfg) {
    const handle = await renderer.loadModel(cfg.url, {
      scale: cfg.height / cfg.nativeHeight, rotation: cfg.rotation, castShadow: true, vertexColorMaterial: cfg.vertexColorMaterial !== false
    });
    const names = renderer.getAnimationNames(handle);
    const wanted = [cfg.clips.idle, cfg.clips.walk, cfg.clips.run];
    const missing = wanted.filter((n) => !names.includes(n));
    if (missing.length) { renderer.remove(handle); throw new Error('character model lacks clips: ' + missing.join(', ') + ' (has: ' + names.join(', ') + ')'); }
    return new ModelRig(renderer, handle, cfg);
  }

  constructor(renderer, handle, cfg) {
    this.r = renderer; this.root = handle; this.cfg = cfg;
    renderer.playAnimation(handle, cfg.clips.idle, { fade: 0 });
  }

  // Which clip and playback options for a player state.
  pick(state, speed) {
    const { clips, clipSpeed, airPose } = this.cfg;
    switch (state) {
      case PlayerState.WALK: return [clips.walk, { fade: 0.2, speed: clamp(speed / clipSpeed.walk, 0.6, 2.0) }];
      case PlayerState.RUN: return [clips.run, { fade: 0.2, speed: clamp(speed / clipSpeed.run, 0.7, 2.4) }];
      case PlayerState.SPRINT: return [clips.run, { fade: 0.2, speed: clamp(speed / clipSpeed.run, 0.7, 3.2) }];
      case PlayerState.JUMP: case PlayerState.FALL: return [clips[airPose.clip], { fade: 0.1, paused: true, time: airPose.time }];
      case PlayerState.LAND: return [clips.idle, { fade: 0.08 }];
      default: return [clips.idle, { fade: 0.25 }];
    }
  }

  update(pose, state, speed /* , dt, walkSpeed */) {
    const [clip, opts] = this.pick(state, speed);
    this.r.playAnimation(this.root, clip, opts);
    this.r.setTransform(this.root, { position: [pose.x, pose.y, pose.z], rotation: [0, pose.yaw, 0] });
  }

  dispose() { this.r.remove(this.root); }
}

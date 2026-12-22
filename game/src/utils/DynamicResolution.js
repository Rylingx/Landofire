// Trades sharpness for frame rate before anything else is turned off: the render scale drops when frames are slow and
// creeps back up when there is headroom. Pure logic; push() returns true when the scale changed.
export class DynamicResolution {
  constructor({ min = 0.6, max = 1, step = 0.1, slowMs = 1000 / 40, fastMs = 1000 / 56, interval = 1.5 } = {}) {
    Object.assign(this, { min, max, step, slowMs, fastMs, interval });
    this.scale = max; this._time = 0; this._frames = 0; this._good = 0;
  }
  get atMin() { return this.scale <= this.min + 1e-6; }
  push(dt) {
    if (dt <= 0 || dt > 0.25) return false;          // tab switches and loading stalls are not load
    this._time += dt; this._frames++;
    if (this._time < this.interval) return false;
    const ms = (this._time / this._frames) * 1000;
    this._time = 0; this._frames = 0;
    const before = this.scale;
    if (ms > this.slowMs) { this._good = 0; this.scale = Math.max(this.min, this.scale - this.step); }
    else if (ms < this.fastMs && ++this._good >= 3) { this._good = 0; this.scale = Math.min(this.max, this.scale + this.step); }
    this.scale = Math.round(this.scale * 100) / 100;
    return this.scale !== before;
  }
  reset() { this.scale = this.max; this._time = this._frames = this._good = 0; }
}

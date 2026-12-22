// Rolling FPS / frame-time statistics. Also suggests a quality downgrade when sustained low FPS.
export class PerformanceMonitor {
  constructor({ window = 60 } = {}) {
    this.window = window; this.samples = []; this.lowCount = 0;
  }
  push(dtSeconds) {
    if (dtSeconds <= 0) return;
    this.samples.push(dtSeconds);
    if (this.samples.length > this.window) this.samples.shift();
  }
  get fps() {
    if (!this.samples.length) return 0;
    return this.samples.length / this.samples.reduce((a, b) => a + b, 0);
  }
  get frameMs() { return this.fps ? 1000 / this.fps : 0; }
  get worstMs() { return this.samples.length ? Math.max(...this.samples) * 1000 : 0; }
  // Returns true once if FPS stayed under `min` for a full window (caller lowers quality).
  shouldDowngrade(min = 24) {
    if (this.samples.length < this.window) return false;
    if (this.fps < min) { if (++this.lowCount >= 3) { this.lowCount = 0; this.samples.length = 0; return true; } }
    else this.lowCount = 0;
    return false;
  }
}

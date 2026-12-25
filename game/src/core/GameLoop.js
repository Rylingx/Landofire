// Fixed-timestep simulation with render interpolation alpha.
// Pure logic: time source and scheduler are injectable so it is testable in Node.
export class GameLoop {
  constructor({ fixedStep = 1 / 60, maxSubSteps = 5, update, render,
                now = () => performance.now(),
                schedule = (cb) => requestAnimationFrame(cb),
                cancel = (id) => cancelAnimationFrame(id) } = {}) {
    this.fixedStep = fixedStep;
    this.maxSubSteps = maxSubSteps;
    this.update = update;
    this.render = render;
    this._now = now; this._schedule = schedule; this._cancel = cancel;
    this._acc = 0; this._last = 0; this._id = null; this.running = false;
    this.frameDt = 0;
    this.cap = 0; this.refresh = 60; this._due = 0; this._raf = 0; this._gaps = [];
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._last = this._now();
    this._id = this._schedule(this._tick);
  }

  stop() {
    this.running = false;
    if (this._id !== null) this._cancel(this._id);
    this._id = null;
  }

  _tick = () => {
    if (!this.running) return;
    const t = this._now();
    this._measure(t);
    if (!this.cap || t >= this._due - 2) {
      if (this.cap) this._due = Math.max(this._due + 1000 / this.cap, t);
      this.step(t);
    }
    this._id = this._schedule(this._tick);
  };

  // screen refresh rate, from the typical gap between animation frames
  _measure(t) {
    const gap = t - this._raf; this._raf = t;
    if (gap < 4 || gap > 40) return;
    this._gaps.push(gap);
    if (this._gaps.length < 60) return;
    this._gaps.sort((a, b) => a - b);
    this.refresh = Math.max(this.refresh, Math.round(1000 / this._gaps[15]));
    this._gaps.length = 0;
  }

  // Advance by wall-clock time; returns number of fixed updates executed.
  step(nowMs) {
    let dt = (nowMs - this._last) / 1000;
    this._last = nowMs;
    if (dt < 0) dt = 0;
    if (dt > 0.25) dt = 0.25;            // tab was hidden / long stall
    this.frameDt = dt;
    this._acc += dt;
    let n = 0;
    while (this._acc >= this.fixedStep && n < this.maxSubSteps) {
      this.update(this.fixedStep);
      this._acc -= this.fixedStep;
      n++;
    }
    if (n === this.maxSubSteps) this._acc = 0; // drop backlog (spiral of death guard)
    this.render(this._acc / this.fixedStep, dt);
    return n;
  }
}

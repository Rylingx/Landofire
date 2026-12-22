// Engine note and crash thud synthesised with Web Audio (no sound files). Starts after the first touch or key.
export class CarAudio {
  constructor() {
    this.ctx = null;
    const unlock = () => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this._build(new AC());
      if (this.ctx.state === 'suspended') this.ctx.resume();
    };
    for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, unlock);
  }
  _build(ctx) {
    this.ctx = ctx;
    this.osc = ctx.createOscillator(); this.osc.type = 'sawtooth';
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 500;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    this.osc.connect(this.filter).connect(this.gain).connect(ctx.destination);
    this.osc.start();
  }
  // kmh of the driven car, or null when on foot
  update(kmh) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, on = kmh !== null;
    const gear = on ? Math.min(4, Math.floor(kmh / 28)) : 0, rev = on ? (kmh - gear * 28) / 28 : 0;
    this.osc.frequency.setTargetAtTime(48 + rev * 62 + gear * 9, t, 0.06);
    this.filter.frequency.setTargetAtTime(350 + rev * 650, t, 0.08);
    this.gain.gain.setTargetAtTime(on ? 0.05 + rev * 0.03 : 0, t, 0.1);
  }
  crash(speed) {
    if (!this.ctx) return;
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * 0.25), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = Math.min(0.5, speed * 0.03);
    src.connect(g).connect(ctx.destination); src.start();
  }
  suspend() { this.ctx?.suspend(); }
}

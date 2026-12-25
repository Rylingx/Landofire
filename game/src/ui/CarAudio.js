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
    // tyre squeal: looping noise through a narrow filter
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.tyres = ctx.createBufferSource(); this.tyres.buffer = noise; this.tyres.loop = true;
    const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 1100; band.Q.value = 9;
    this.squeal = ctx.createGain(); this.squeal.gain.value = 0;
    this.tyres.connect(band).connect(this.squeal).connect(ctx.destination);
    this.tyres.start();
  }
  // the driven car (its gearbox sets rpm and gear), or null when on foot
  update(car) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, on = !!car;
    const gear = on ? car.gear - 1 : 0, rev = on ? car.rpm : 0, shifting = on && car.shift > 0;
    this.osc.frequency.setTargetAtTime(48 + rev * 62 + gear * 9, t, 0.06);
    this.filter.frequency.setTargetAtTime(350 + rev * 650, t, 0.08);
    this.gain.gain.setTargetAtTime(on ? (shifting ? 0.025 : 0.05 + rev * 0.03) : 0, t, shifting ? 0.03 : 0.1);
    this.squeal.gain.setTargetAtTime(on ? car.slip * 0.09 : 0, t, 0.05);
  }
  // dull knock of the suspension, strength 0..1
  bump(strength) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(0.08 + strength * 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.16);
  }
  crash(speed) {
    if (!this.ctx) return;
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * 0.25), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = Math.min(0.5, speed * 0.03);
    src.connect(g).connect(ctx.destination); src.start();
  }
  // a fist: short slap of noise over a low thump
  punch(heavy, blocked) {
    if (!this.ctx) return;
    this.crash(blocked ? 4 : heavy ? 13 : 8);
    this.bump(blocked ? 0.1 : heavy ? 0.9 : 0.4);
  }
  suspend() { this.ctx?.suspend(); }
}

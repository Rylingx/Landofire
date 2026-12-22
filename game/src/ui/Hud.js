// Developer readout (FPS, frame time, position, chunk stats; hidden until the FPS button is pressed) and the quality switch.
export class Hud {
  constructor({ root, onQuality }) {
    this.el = document.createElement('div'); this.el.className = 'hud hidden';
    this.el.innerHTML = '<div class="hud-line" id="hud-fps">FPS --</div><div class="hud-line small" id="hud-info"></div>';
    root.appendChild(this.el);
    this.fps = this.el.querySelector('#hud-fps'); this.info = this.el.querySelector('#hud-info');
    this.q = document.createElement('button'); this.q.className = 'hud-q'; this.q.textContent = 'Keyfiyyət';
    this.q.addEventListener('click', () => onQuality?.());
    root.appendChild(this.q);
    const fps = document.createElement('button'); fps.className = 'hud-fps-btn'; fps.textContent = 'FPS';
    fps.addEventListener('click', () => this.el.classList.toggle('hidden'));
    root.appendChild(fps);
    this._t = 0;
  }
  update(dt, data) {
    this._t += dt;
    if (this._t < 0.4) return;
    this._t = 0;
    this.fps.textContent = `FPS ${data.fps.toFixed(0)}  ·  ${data.frameMs.toFixed(1)} ms  ·  ${data.quality.toUpperCase()}  ·  ${Math.round((data.scale ?? 1) * 100)}%`;
    this.fps.className = 'hud-line ' + (data.fps >= 50 ? 'good' : data.fps >= 28 ? 'ok' : 'bad');
    this.info.textContent = `XYZ ${data.pos.map((v) => v.toFixed(0)).join(' ')} · çanaq ${data.chunks} · çağırış ${data.drawCalls} · ${data.state}` + (data.npc ? ` · maşın ${data.npc.cars} · piyada ${data.npc.peds}` : '');
  }
}

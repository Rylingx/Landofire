// Speedometer, damage bar and the "E" hint.
export class DriveHud {
  constructor({ root }) {
    this.hint = document.createElement('div'); this.hint.className = 'drive-hint'; this.hint.textContent = 'E — maşına min';
    this.panel = document.createElement('div'); this.panel.className = 'drive-panel';
    this.panel.innerHTML = '<div class="drive-kmh"><b>0</b> km/s</div><div class="drive-health"><i></i></div>';
    root.append(this.hint, this.panel);
    this.kmh = this.panel.querySelector('b'); this.bar = this.panel.querySelector('i');
    this._last = '';
  }
  update(driving) {
    const car = driving?.car, near = !car && !!driving?.near;
    const state = `${near}|${car ? Math.round(driving.kmh) + '|' + Math.round(car.health) : ''}`;
    if (state === this._last) return;
    this._last = state;
    this.hint.style.display = near ? 'block' : 'none';
    this.panel.style.display = car ? 'block' : 'none';
    if (car) { this.kmh.textContent = Math.round(driving.kmh); this.bar.style.width = car.health + '%'; this.bar.style.background = car.health > 50 ? '#8dff8d' : car.health > 20 ? '#ffd966' : '#ff7b7b'; }
  }
}

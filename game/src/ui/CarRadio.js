// Car radio: a small white icon next to the minimap while driving. Tapping it switches the radio on or off;
// while it is on there are pause/play and next-song buttons. Leaving the car silences it, getting back in resumes.
import { PLAYLIST } from './radioPlaylist.js';

const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">${d}</svg>`;
const ICONS = {
  radio: svg('<path d="M3 8.5 17 3l.7 1.8L9.6 8H20a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5ZM8 11a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm6 1v1.6h5V12h-5Zm0 3.4V17h5v-1.6h-5Z"/>'),
  play: svg('<path d="M7 4.5v15l13-7.5z"/>'),
  pause: svg('<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'),
  next: svg('<path d="M4 5v14l10-7zM16 5h3v14h-3z"/>')
};

export class CarRadio {
  constructor({ root, tracks = PLAYLIST, audio = new Audio() }) {
    this.tracks = tracks; this.audio = audio; this.index = 0;
    this.on = false; this.paused = false; this.inCar = false; this.suspended = false;
    audio.preload = 'none'; audio.volume = 0.7;
    audio.addEventListener('ended', () => this.next());

    this.el = document.createElement('div');
    this.el.className = 'radio';
    const button = (cls, label, icon, fn) => {
      const b = document.createElement('button');
      b.className = cls; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = icon;
      b.addEventListener('click', () => { fn(); b.blur(); });     // blur: Space is the handbrake, not a second click
      this.el.appendChild(b);
      return b;
    };
    this.btnPower = button('radio-power', 'Radio', ICONS.radio, () => this.toggle());
    this.btnPause = button('radio-pause', 'Dayandır', ICONS.pause, () => this.togglePause());
    this.btnNext = button('radio-next', 'Növbəti mahnı', ICONS.next, () => this.next());
    root.appendChild(this.el);
    this._paint();
  }

  get playing() { return this.on && !this.paused && this.inCar && !this.suspended; }

  toggle() { this.on = !this.on; this.paused = false; this._apply(); }
  togglePause() { this.paused = !this.paused; this._apply(); }
  next() {
    this.index = (this.index + 1) % this.tracks.length;
    this.paused = false;
    this.audio.src = this.tracks[this.index];       // with a single song this starts it over
    this._apply();
  }
  // called every frame / on tab and orientation changes; both only act when something changed
  setInCar(v) { if (v !== this.inCar) { this.inCar = v; this._apply(); } }
  setSuspended(v) { if (v !== this.suspended) { this.suspended = v; this._apply(); } }

  _apply() {
    if (this.playing) {
      if (!this.audio.src) this.audio.src = this.tracks[this.index];
      this.audio.play()?.catch?.(() => {});
    } else this.audio.pause();
    this._paint();
  }

  _paint() {
    this.el.classList.toggle('show', this.inCar);
    this.el.classList.toggle('on', this.on);
    this.btnPause.innerHTML = this.paused ? ICONS.play : ICONS.pause;
    this.btnPause.title = this.paused ? 'Davam et' : 'Dayandır';
    this.btnPause.setAttribute('aria-label', this.btnPause.title);
  }
}

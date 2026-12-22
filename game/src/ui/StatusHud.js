// The player HUD, in the style of early-2000s open-world games: top right the held item, clock, armour, health
// and money; district and car names bottom right; hit flash and "wasted" screen. Reads state, changes nothing.
import { ICONS } from './icons.js';
import { NAMES } from './Minimap.js';
import { chunkKind, worldToChunk, WORLD } from '../world/WorldData.js';
import { hourAt } from '../world/DayNight.js';

const CARS = { sedan: 'Sedan', taxi: 'Taksi', hatch: 'Hetçbek', suv: 'Yolsuzluq', van: 'Furqon' };

export const formatMoney = (v) => '$' + String(Math.max(0, Math.floor(v))).padStart(8, '0');
export const formatClock = (hour) => {
  const m = Math.floor(hour * 60 + 1e-6) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};
export const zoneAt = (x, z) => {
  if (z < WORLD.SEA_Z) return 'Xəzər dənizi';
  const kind = chunkKind(worldToChunk(x), worldToChunk(z));
  return NAMES[kind] ?? null;
};

export class StatusHud {
  constructor({ root, bus = null }) {
    const el = (cls, html = '', parent = root) => {
      const e = document.createElement('div'); e.className = cls; e.innerHTML = html; parent.appendChild(e); return e;
    };
    this.el = el('sa-hud',
      '<div class="sa-top"><div class="sa-weapon"></div><div class="sa-right">' +
      '<div class="sa-clock sa-text"></div>' +
      '<div class="sa-bar sa-armor"><i></i></div>' +
      '<div class="sa-bar sa-health"><i></i></div></div></div>' +
      '<div class="sa-money sa-text"></div>');
    const q = (s) => this.el.querySelector(s);
    this.weapon = q('.sa-weapon'); this.clock = q('.sa-clock'); this.money = q('.sa-money');
    this.armor = q('.sa-armor'); this.health = q('.sa-health');
    this.zone = el('sa-name sa-zone'); this.car = el('sa-name sa-car');
    this.flash = el('sa-flash');
    this.wasted = el('sa-wasted', '<span class="sa-text">HƏLAK OLDUN</span>');
    this._shown = {};
    this._cash = null;            // money as displayed: it rolls towards the real amount
    this._zoneWait = 0; this._zoneLeft = 0; this._carLeft = 0;
    bus?.on('player:damage', () => this._hit());
    bus?.on('player:wasted', () => this.wasted.classList.add('on'));
    bus?.on('player:revived', () => this.wasted.classList.remove('on'));
    bus?.on('car:enter', ({ kind }) => { this.car.textContent = CARS[kind] ?? kind; this._carLeft = 3.5; this.car.classList.add('on'); });
    bus?.on('car:exit', () => { this._carLeft = 0; this.car.classList.remove('on'); });
  }

  // Writes to the DOM only when a value changes.
  _set(key, value, apply) { if (this._shown[key] !== value) { this._shown[key] = value; apply(value); } }

  _hit() { this.flash.classList.remove('on'); void this.flash.offsetWidth; this.flash.classList.add('on'); }

  update(dt, game) {
    const s = game.stats;
    this._set('weapon', s.weapon, (id) => { this.weapon.innerHTML = ICONS[id] ?? ICONS.fist; });
    this._set('clock', formatClock(hourAt(game.time, game.hourShift || 0)), (v) => { this.clock.textContent = v; });
    this._set('health', s.health / s.maxHealth, (v) => {
      this.health.firstChild.style.width = v * 100 + '%';
      this.health.classList.toggle('low', v <= 0.2);
    });
    this._set('armor', s.armor / s.maxArmor, (v) => {
      this.armor.firstChild.style.width = v * 100 + '%';
      this.armor.style.visibility = v > 0 ? 'visible' : 'hidden';
    });
    if (this._cash === null) this._cash = s.money;
    const gap = s.money - this._cash;
    this._cash = Math.abs(gap) < 1 ? s.money : this._cash + Math.sign(gap) * Math.max(1, Math.abs(gap) * Math.min(1, dt * 6));
    this._set('money', formatMoney(this._cash), (v) => { this.money.textContent = v; });

    if (this._carLeft > 0 && (this._carLeft -= dt) <= 0) this.car.classList.remove('on');
    if (this._zoneLeft > 0 && (this._zoneLeft -= dt) <= 0) this.zone.classList.remove('on');
    if ((this._zoneWait -= dt) <= 0) {
      this._zoneWait = 0.25;
      const p = game.player.body, name = zoneAt(p.x, p.z);
      if (name) this._set('zone', name, (v) => { this.zone.textContent = v; this.zone.classList.add('on'); this._zoneLeft = 4; });
    }
  }
}

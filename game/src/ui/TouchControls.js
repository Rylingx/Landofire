// Mobile touch UI, three layouts:
//   on foot  - joystick, fight, run, crouch, and a car button while a car is within reach
//   fighting - punch, kick, guard, heavy, dodge in place of the buttons not needed in a fight
//   driving  - steering wheel, handbrake, brake and gas pedals, get-out button
// Multi-touch aware: every control tracks its own pointerId. Writes only into InputSystem.
import { ICONS } from './icons.js';

const WHEEL_LOCK = 2.1;          // radians of wheel travel for full steering
export const FIGHT_IDLE_SEC = 6; // fight layout closes itself after this long with nobody to fight

const WHEEL = '<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="currentColor"><circle cx="50" cy="50" r="43" stroke-width="11"/><path d="M9 45 Q30 38 37 46 M91 45 Q70 38 63 46 M50 64 V93" stroke-width="10"/></g><circle cx="50" cy="51" r="17" fill="currentColor"/></svg>';
const BRAKE = '<svg viewBox="0 0 60 62" aria-hidden="true"><path d="M5 2 H55 Q59 2 58 7 L51 57 Q50 60 46 60 H14 Q10 60 9 57 L2 7 Q1 2 5 2 Z" fill="currentColor"/><path d="M11 13 H49 M12 21 H48 M13 29 H47 M14 37 H46 M15 45 H45" stroke="#15171a" stroke-width="4" stroke-linecap="round"/></svg>';
const GAS = '<svg viewBox="0 0 50 72" aria-hidden="true"><path d="M14 2 H45 Q49 2 48 6 L39 67 Q38 70 35 70 H5 Q1 70 2 66 L11 5 Q11 2 14 2 Z" fill="currentColor"/><path d="M19 11 L12 60 M28 11 L21 60 M37 11 L30 60" stroke="#15171a" stroke-width="4" stroke-linecap="round"/></svg>';

export class TouchControls {
  constructor({ root, input }) {
    this.input = input; this.root = root;
    this.joy = { id: null, ox: 0, oy: 0, radius: 56 };
    this.wheel = { id: null, angle: 0, last: 0 };
    this.look = { id: null, x: 0, y: 0 };
    this.sensitivity = 0.0055;
    this._sprintOn = false; this._pushSprint = false; this._crouchOn = false;
    this.driving = false; this.fighting = false; this.near = false;
    this._idle = 0; this._dismissed = false;
    this._build();
    this._layout();
    input.onReset?.(() => this._release());
  }

  _el(tag, cls, parent = this.layer) { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; }
  _btn(cls, label, html) { const b = this._el('button', 'tc-btn ' + cls); b.innerHTML = html; b.setAttribute('aria-label', label); return b; }

  _build() {
    this.layer = this._el('div', 'tc-layer', this.root);
    this.leftZone = this._el('div', 'tc-zone tc-left');
    this.rightZone = this._el('div', 'tc-zone tc-right');
    this.base = this._el('div', 'tc-joy-base'); this.base.innerHTML = '<i></i><i></i><i></i><i></i>';
    this.knob = this._el('div', 'tc-joy-knob', this.base);
    this.steer = this._el('div', 'tc-wheel'); this.steer.innerHTML = WHEEL;

    this.btnMode = this._btn('tc-mode', 'Döyüş rejimi', ICONS.fist);
    this.btnCar = this._btn('tc-car', 'Maşına min / düş', ICONS.car);
    this.btnFight = this._btn('tc-fight', 'Yumruq', ICONS.fist);
    this.btnSprint = this._btn('tc-sprint', 'Qaç', ICONS.run);
    this.btnCrouch = this._btn('tc-crouch', 'Otur', ICONS.crouch);
    this.btnKick = this._btn('tc-kick', 'Təpik', ICONS.kick);
    this.btnBlock = this._btn('tc-block', 'Qorun', ICONS.guard);
    this.btnHeavy = this._btn('tc-heavy', 'Güclü zərbə', ICONS.heavy);
    this.btnDodge = this._btn('tc-dodge', 'Yayın', ICONS.dodge);
    this.btnHand = this._btn('tc-hand', 'Əl əyləci', '<span>(P)</span>');
    this.btnBrake = this._btn('tc-brake', 'Əyləc', BRAKE);
    this.btnGas = this._btn('tc-gas', 'Qaz', GAS);

    const on = (el, type, fn) => el.addEventListener(type, fn, { passive: false });
    const drag = (el, down, move, up) => { on(el, 'pointerdown', down); on(el, 'pointermove', move); for (const t of ['pointerup', 'pointercancel']) on(el, t, up); };
    drag(this.leftZone, (e) => this._joyDown(e), (e) => this._joyMove(e), (e) => this._joyUp(e));
    drag(this.rightZone, (e) => this._lookDown(e), (e) => this._lookMove(e), (e) => this._lookUp(e));
    drag(this.steer, (e) => this._wheelDown(e), (e) => this._wheelMove(e), (e) => this._wheelUp(e));

    this._button(this.btnCar, 'interact');
    this._button(this.btnKick, 'kick'); this._button(this.btnBlock, 'block'); this._button(this.btnHeavy, 'heavy');
    this._button(this.btnDodge, 'jump'); this._button(this.btnHand, 'jump');
    this._button(this.btnGas, 'gas'); this._button(this.btnBrake, 'brake');
    // the first press of the fist only opens the fight layout; after that it punches
    this._press(this.btnFight, () => { if (this.fighting) this.input.setButton('punch', true); else this._setFighting(true); }, () => this.input.setButton('punch', false));
    this._press(this.btnMode, () => { if (this.driving) return; this._dismissed = this.fighting; this._setFighting(!this.fighting); });
    this._press(this.btnSprint, () => { this._sprintOn = !this._sprintOn; if (this._sprintOn) this._setCrouch(false); this._syncSprint(); });
    this._press(this.btnCrouch, () => { this._setCrouch(!this._crouchOn); if (this._crouchOn) { this._sprintOn = false; this._syncSprint(); } });
    on(this.layer, 'contextmenu', (e) => e.preventDefault());
  }

  _press(el, onDown, onUp) {
    const down = (e) => { e.preventDefault(); e.stopPropagation(); el.setPointerCapture?.(e.pointerId); el.classList.add('down'); onDown(); };
    const up = (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('down'); onUp?.(); };
    el.addEventListener('pointerdown', down, { passive: false });
    el.addEventListener('pointerup', up, { passive: false }); el.addEventListener('pointercancel', up, { passive: false });
  }
  _button(el, name) { this._press(el, () => this.input.setButton(name, true), () => this.input.setButton(name, false)); }

  // Called once per rendered frame with what the game is doing.
  update(dt, { driving = false, near = false, engaged = false, busy = false } = {}) {
    if (driving !== this.driving) this._setDriving(driving);
    if (near !== this.near) { this.near = near; this._layout(); }
    if (driving) return;
    if (!engaged) this._dismissed = false;
    if (engaged && !this.fighting && !this._dismissed) this._setFighting(true);      // someone is attacking
    if (!this.fighting || engaged || busy) this._idle = 0;
    else if ((this._idle += dt) >= FIGHT_IDLE_SEC) this._setFighting(false);
  }

  _setFighting(on) {
    if (on === this.fighting) return;
    this.fighting = on; this._idle = 0;
    if (on) { this._sprintOn = false; this._setCrouch(false); this._syncSprint(); }
    else for (const n of ['punch', 'heavy', 'block', 'kick', 'jump']) this.input.setButton(n, false);   // hidden buttons never see pointerup
    this._layout();
  }

  _setDriving(on) {
    this._setFighting(false);
    this.driving = on; this._sprintOn = this._pushSprint = false; this._syncSprint(); this._setCrouch(false);
    // whatever was held on the layout that is going away is let go
    this.joy.id = null; this.wheel.id = null; this._turnWheel(0); this._homeJoystick(); this.input.setMove(0, 0);
    for (const n of ['punch', 'heavy', 'block', 'kick', 'jump', 'gas', 'brake']) this.input.setButton(n, false);
    for (const b of this.layer.querySelectorAll?.('.tc-btn') ?? []) b.classList.remove('down');
    this._layout();
  }

  _layout() {
    const c = this.layer.classList;
    c.toggle('driving', this.driving); c.toggle('fighting', this.fighting); c.toggle('near-car', this.near);
  }

  _setCrouch(on) { this._crouchOn = on; this.input.setButton('crouch', on); this.btnCrouch.classList.toggle('on', on); }
  _syncSprint() { this.input.setButton('sprint', this._sprintOn || this._pushSprint); this.btnSprint.classList.toggle('on', this._sprintOn); }

  _release() {
    this.joy.id = null; this.look.id = null; this.wheel.id = null; this._turnWheel(0); this._homeJoystick();
    this._sprintOn = this._pushSprint = this._crouchOn = false;
    for (const b of [this.btnMode, this.btnCar, this.btnFight, this.btnSprint, this.btnCrouch, this.btnKick, this.btnBlock, this.btnHeavy, this.btnDodge, this.btnHand, this.btnBrake, this.btnGas]) b.classList.remove('down', 'on');
  }

  // The joystick rests bottom left, and jumps under the thumb while it is being used.
  _homeJoystick() { this.base.style.left = this.base.style.top = ''; this.base.classList.remove('live'); this.knob.style.transform = 'translate(-50%,-50%)'; }

  _joyDown(e) {
    if (this.joy.id !== null || this.driving) return;
    e.preventDefault(); this.leftZone.setPointerCapture(e.pointerId);
    const r = this.root.getBoundingClientRect();
    this.joy.id = e.pointerId; this.joy.ox = e.clientX; this.joy.oy = e.clientY;
    this.base.classList.add('live');
    this.base.style.left = (e.clientX - r.left) + 'px'; this.base.style.top = (e.clientY - r.top) + 'px';
    this.knob.style.transform = 'translate(-50%,-50%)';
  }
  _joyMove(e) {
    if (e.pointerId !== this.joy.id) return;
    e.preventDefault();
    let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
    const len = Math.hypot(dx, dy), R = this.joy.radius;
    // dragging well past the ring sprints, no second finger needed
    const push = len > R * 1.6;
    if (push !== this._pushSprint) { this._pushSprint = push; if (push) this._setCrouch(false); this._syncSprint(); }
    if (len > R) { dx = dx / len * R; dy = dy / len * R; }
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const nx = dx / R, ny = -dy / R, dead = 0.12, m = Math.hypot(nx, ny);
    if (m < dead) this.input.setMove(0, 0);
    else { const s = (m - dead) / (1 - dead) / m; this.input.setMove(nx * s, ny * s); }
  }
  _joyUp(e) {
    if (e.pointerId !== this.joy.id) return;
    this.joy.id = null; this._homeJoystick(); this.input.setMove(0, 0);
    if (this._pushSprint) { this._pushSprint = false; this._syncSprint(); }
  }

  _wheelAngleOf(e) { const r = this.steer.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); }
  _turnWheel(a) { this.wheel.angle = a; this.steer.style.transform = `rotate(${a}rad)`; }
  _wheelDown(e) {
    if (this.wheel.id !== null) return;
    e.preventDefault(); e.stopPropagation(); this.steer.setPointerCapture(e.pointerId);
    this.wheel.id = e.pointerId; this.wheel.last = this._wheelAngleOf(e);
  }
  _wheelMove(e) {
    if (e.pointerId !== this.wheel.id) return; e.preventDefault();
    const a = this._wheelAngleOf(e), d = Math.atan2(Math.sin(a - this.wheel.last), Math.cos(a - this.wheel.last));
    this.wheel.last = a;
    this._turnWheel(Math.max(-WHEEL_LOCK, Math.min(WHEEL_LOCK, this.wheel.angle + d)));
    this.input.setMove(this.wheel.angle / WHEEL_LOCK, 0);
  }
  _wheelUp(e) { if (e.pointerId !== this.wheel.id) return; this.wheel.id = null; this._turnWheel(0); this.input.setMove(0, 0); }

  _lookDown(e) { if (this.look.id !== null) return; e.preventDefault(); this.rightZone.setPointerCapture(e.pointerId); this.look.id = e.pointerId; this.look.x = e.clientX; this.look.y = e.clientY; }
  _lookMove(e) {
    if (e.pointerId !== this.look.id) return; e.preventDefault();
    this.input.addLook((e.clientX - this.look.x) * this.sensitivity, (e.clientY - this.look.y) * this.sensitivity);
    this.look.x = e.clientX; this.look.y = e.clientY;
  }
  _lookUp(e) { if (e.pointerId === this.look.id) this.look.id = null; }

  dispose() { this.layer.remove(); }
}

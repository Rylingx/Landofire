// Mobile touch UI: floating virtual joystick (left half), camera drag (right half),
// jump/sprint buttons. Multi-touch aware: every control tracks its own pointerId.
// Writes only into InputSystem; contains no gameplay logic.
export class TouchControls {
  constructor({ root, input }) {
    this.input = input; this.root = root;
    this.joy = { id: null, ox: 0, oy: 0, radius: 56 };
    this.look = { id: null, x: 0, y: 0 };
    this.sensitivity = 0.0055;
    this._sprintOn = false; this._pushSprint = false;
    this._build();
    input.onReset?.(() => this._release());
  }

  _el(tag, cls, parent = this.layer) { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; }

  _build() {
    this.layer = this._el('div', 'tc-layer', this.root);
    this.leftZone = this._el('div', 'tc-zone tc-left');
    this.rightZone = this._el('div', 'tc-zone tc-right');
    this.base = this._el('div', 'tc-joy-base'); this.knob = this._el('div', 'tc-joy-knob', this.base);
    this.base.style.display = 'none';
    this.btnJump = this._el('button', 'tc-btn tc-jump'); this.btnJump.textContent = 'ATLA';
    this.btnSprint = this._el('button', 'tc-btn tc-sprint'); this.btnSprint.textContent = 'QAÇ';
    this.btnAct = this._el('button', 'tc-btn tc-act'); this.btnAct.textContent = 'E';
    this.btnGas = this._el('button', 'tc-btn tc-gas'); this.btnGas.textContent = 'QAZ';
    this.btnBrake = this._el('button', 'tc-btn tc-brake'); this.btnBrake.textContent = 'ƏYLƏC';
    this.setDriving(false);

    const on = (el, type, fn) => el.addEventListener(type, fn, { passive: false });
    on(this.leftZone, 'pointerdown', (e) => this._joyDown(e));
    on(this.leftZone, 'pointermove', (e) => this._joyMove(e));
    for (const t of ['pointerup', 'pointercancel']) on(this.leftZone, t, (e) => this._joyUp(e));
    on(this.rightZone, 'pointerdown', (e) => this._lookDown(e));
    on(this.rightZone, 'pointermove', (e) => this._lookMove(e));
    for (const t of ['pointerup', 'pointercancel']) on(this.rightZone, t, (e) => this._lookUp(e));
    this._button(this.btnJump, 'jump'); this._button(this.btnSprint, 'sprint', true); this._button(this.btnAct, 'interact');
    this._button(this.btnGas, 'gas'); this._button(this.btnBrake, 'brake');
    on(this.layer, 'contextmenu', (e) => e.preventDefault());
  }

  _button(el, name, toggle = false) {
    const down = (e) => { e.preventDefault(); e.stopPropagation(); el.setPointerCapture?.(e.pointerId); el.classList.add('down');
      if (toggle) { this._sprintOn = !this._sprintOn; this._syncSprint(); el.classList.toggle('on', this._sprintOn); }
      else this.input.setButton(name, true); };
    const up = (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('down'); if (!toggle) this.input.setButton(name, false); };
    el.addEventListener('pointerdown', down, { passive: false });
    el.addEventListener('pointerup', up, { passive: false }); el.addEventListener('pointercancel', up, { passive: false });
  }

  // Swap the on-foot buttons for pedals when the player gets into a car.
  setDriving(on) {
    if (on === this.driving) return;
    this.driving = on;
    this.layer.classList.toggle('driving', on);
    if (!this.btnJump) return;
    this.btnJump.textContent = on ? 'ƏL ƏYL.' : 'ATLA';
    this.btnAct.textContent = on ? 'DÜŞ' : 'E';
    this._sprintOn = false; this.btnSprint.classList.remove('on'); this._syncSprint?.();
    // a button that just got hidden never sees its pointerup
    if (!on) { this.input.setButton('gas', false); this.input.setButton('brake', false); this.btnGas.classList.remove('down'); this.btnBrake.classList.remove('down'); }
  }

  _syncSprint() { this.input.setButton('sprint', this._sprintOn || this._pushSprint); }

  _release() {
    this.joy.id = null; this.look.id = null; this.base.style.display = 'none';
    this._sprintOn = this._pushSprint = false;
    for (const b of [this.btnJump, this.btnSprint, this.btnAct, this.btnGas, this.btnBrake]) b.classList.remove('down', 'on');
  }

  _joyDown(e) {
    if (this.joy.id !== null) return;
    e.preventDefault(); this.leftZone.setPointerCapture(e.pointerId);
    const r = this.root.getBoundingClientRect();
    this.joy.id = e.pointerId; this.joy.ox = e.clientX; this.joy.oy = e.clientY;
    this.base.style.display = 'block';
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
    if (push !== this._pushSprint) { this._pushSprint = push; this._syncSprint(); }
    if (len > R) { dx = dx / len * R; dy = dy / len * R; }
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const nx = dx / R, ny = -dy / R, dead = 0.12, m = Math.hypot(nx, ny);
    if (m < dead) this.input.setMove(0, 0);
    else { const s = (m - dead) / (1 - dead) / m; this.input.setMove(nx * s, ny * s); }
  }
  _joyUp(e) {
    if (e.pointerId !== this.joy.id) return;
    this.joy.id = null; this.base.style.display = 'none'; this.input.setMove(0, 0);
    if (this._pushSprint) { this._pushSprint = false; this._syncSprint(); }
  }
  _lookDown(e) { if (this.look.id !== null) return; e.preventDefault(); this.rightZone.setPointerCapture(e.pointerId); this.look.id = e.pointerId; this.look.x = e.clientX; this.look.y = e.clientY; }
  _lookMove(e) {
    if (e.pointerId !== this.look.id) return; e.preventDefault();
    this.input.addLook((e.clientX - this.look.x) * this.sensitivity, (e.clientY - this.look.y) * this.sensitivity);
    this.look.x = e.clientX; this.look.y = e.clientY;
  }
  _lookUp(e) { if (e.pointerId === this.look.id) this.look.id = null; }

  dispose() { this.layer.remove(); }
}

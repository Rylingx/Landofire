// Device-independent input state. Touch UI, keyboard and (later) gamepads all write into
// this one state object; gameplay only reads it.
export class InputSystem {
  constructor() {
    this.move = { x: 0, y: 0 };        // x: right+, y: forward+ (range -1..1)
    this.look = { dx: 0, dy: 0 };      // accumulated camera delta since last consume (radians)
    this.buttons = { jump: false, sprint: false, interact: false, gas: false, brake: false, punch: false, heavy: false, block: false, kick: false, crouch: false };
    this._pressed = new Set();         // edge-triggered presses
    this._keys = new Set();
    this._unbind = [];
    this._resetHooks = [];
    this._pad = null;
  }

  // Release everything (window lost focus, tab hidden): otherwise a key or stick can stay stuck.
  reset() {
    this._keys.clear(); this._pressed.clear();
    this.move.x = this.move.y = 0; this.look.dx = this.look.dy = 0;
    for (const k of Object.keys(this.buttons)) this.buttons[k] = false;
    this._resetHooks.forEach((f) => f());
  }
  onReset(fn) { this._resetHooks.push(fn); }

  // Standard-mapping gamepad. Call once per rendered frame with navigator.getGamepads()[n] (or null).
  pollGamepad(pad, dt) {
    if (!pad) { if (this._pad) { this._pad = null; this.reset(); } return; }
    const stick = (x, y) => {                               // radial dead zone, then a slightly curved response
      const m = Math.hypot(x, y), dead = 0.15;
      if (m < dead) return [0, 0];
      const k = Math.min(1, (m - dead) / (1 - dead));
      return [(x / m) * k, (y / m) * k, k];
    };
    const prev = this._pad || { moving: false, down: {} };
    const [mx, my] = stick(pad.axes[0] || 0, pad.axes[1] || 0);
    const moving = mx !== 0 || my !== 0;
    if (moving) this.setMove(mx, -my); else if (prev.moving) this.setMove(0, 0);
    const [lx, ly, k = 0] = stick(pad.axes[2] || 0, pad.axes[3] || 0);
    if (lx || ly) this.addLook(lx * k * 2.8 * dt, ly * k * 2 * dt);
    const on = (i) => !!pad.buttons[i]?.pressed;
    const down = { jump: on(0), sprint: on(1) || on(5) || on(10), interact: on(2) || on(3), gas: on(7), brake: on(6) };
    for (const [name, v] of Object.entries(down)) if (v !== !!prev.down[name]) this.setButton(name, v);    // only changes, so touch and keys still work
    this._pad = { moving, down };
  }

  setMove(x, y) {
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.move.x = x; this.move.y = y;
  }
  addLook(dx, dy) { this.look.dx += dx; this.look.dy += dy; }
  consumeLook() { const l = { dx: this.look.dx, dy: this.look.dy }; this.look.dx = 0; this.look.dy = 0; return l; }

  setButton(name, down) {
    if (down && !this.buttons[name]) this._pressed.add(name);
    this.buttons[name] = down;
  }
  wasPressed(name) { return this._pressed.has(name); }
  consume(name) { this._pressed.delete(name); }
  endFrame() { this._pressed.clear(); }

  bindKeyboard(target = window) {
    const map = { Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyE: 'interact', KeyF: 'punch', KeyG: 'heavy', KeyQ: 'block', KeyR: 'kick', KeyC: 'crouch' };
    const refresh = () => {
      const k = this._keys;
      this.setMove((k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
                   (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0));
    };
    const down = (e) => { if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault?.(); this._keys.add(e.code); if (map[e.code]) this.setButton(map[e.code], true); refresh(); };
    const up = (e) => { this._keys.delete(e.code); if (map[e.code]) this.setButton(map[e.code], false); refresh(); };
    let dragging = false;
    const locked = () => typeof document !== 'undefined' && !!document.pointerLockElement;
    const md = () => { dragging = true; };
    // desktop: clicking the view captures the mouse (Esc releases it). `click` still fires although the touch zones
    // cancel the compatibility mouse events.
    const click = (e) => {
      const view = e.target?.id === 'game' || e.target?.classList?.contains('tc-zone');
      if (view && e.pointerType === 'mouse' && !locked()) document.getElementById('game')?.requestPointerLock?.()?.catch?.(() => {});
    };
    target.addEventListener('click', click);
    this._unbind.push(() => target.removeEventListener('click', click));
    const mu = () => { dragging = false; };
    const mm = (e) => { if (dragging || locked()) this.addLook(e.movementX * 0.0035, e.movementY * 0.0035); };
    const blur = () => { dragging = false; this.reset(); };
    target.addEventListener('blur', blur);
    this._unbind.push(() => target.removeEventListener('blur', blur));
    target.addEventListener('keydown', down); target.addEventListener('keyup', up);
    target.addEventListener('mousedown', md); target.addEventListener('mouseup', mu); target.addEventListener('mousemove', mm);
    this._unbind.push(() => {
      target.removeEventListener('keydown', down); target.removeEventListener('keyup', up);
      target.removeEventListener('mousedown', md); target.removeEventListener('mouseup', mu); target.removeEventListener('mousemove', mm);
    });
  }

  dispose() { this._unbind.forEach((f) => f()); this._unbind.length = 0; }
}

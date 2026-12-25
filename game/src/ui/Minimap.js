import { chunkKind, chunkLayout, worldToChunk, WORLD } from '../world/WorldData.js';

// Radar (player + your markers only) and, on tap, a full map with district names. Reads game state, changes nothing.
const BLOCK = { centralpark: '#3f6b3a', tiergarten: '#3f6b3a', hillpark: '#4f7a3f', sea: '#2f7fb0', shore: '#5c8a48', oldcity: '#9a8560', flame: '#b0603a' };
export const NAMES = {
  boulevard: 'Dənizkənarı Bulvar', oldcity: 'İçərişəhər', nizami: 'Nizami küçəsi', flame: 'Alov Qüllələri', hillpark: 'Dağüstü Park',
  modern: 'Ağ Şəhər', midtown: 'Nəsimi', berlin: 'Yasamal', times: 'Fəvvarələr Meydanı', tiergarten: 'Badamdar Parkı',
  pariser: 'Azadlıq Meydanı', centralpark: 'Mərkəzi Park', brownstone: 'Nərimanov', plattenbau: 'Əhmədli', govhouse: 'Hökumət Evi'
};
const KEY = 'lof-markers', R = WORLD.FLAT_RADIUS, S = WORLD.S;

// Draws the city with (cx, cz) world point in the middle of a size×size area, k pixels per metre.
function drawCity(g, w, k, cx0, cz0, h = w, dark = false) {
  const X = (x) => (x - cx0) * k + w / 2, Y = (z) => (z - cz0) * k + h / 2;
  g.fillStyle = dark ? '#565656' : '#2b2e33'; g.fillRect(0, 0, w, h);    // roads
  const r = Math.ceil(Math.max(w, h) / 2 / k / S), pcx = worldToChunk(cx0), pcz = worldToChunk(cz0);
  for (let cx = pcx - r; cx <= pcx + r; cx++) for (let cz = pcz - r; cz <= pcz + r; cz++) {
    const kind = chunkKind(cx, cz), open = kind === 'sea' || kind === 'shore';
    const l = open ? { x0: -S / 2, x1: S / 2, z0: -S / 2, z1: S / 2 } : chunkLayout(cx, cz);
    g.fillStyle = dark ? (kind === 'sea' ? '#24333f' : '#303030') : BLOCK[kind] || (open ? '#4f7040' : '#8d8a84');
    g.fillRect(X(cx * S + l.x0), Y(cz * S + l.z0), (l.x1 - l.x0) * k + 0.5, (l.z1 - l.z0) * k + 0.5);
  }
  return { X, Y };
}
const dot = (g, x, y, r, col) => { g.fillStyle = col; g.strokeStyle = '#000'; g.lineWidth = r * 0.3; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); };
function arrow(g, x, y, yaw, s) {
  const f = [Math.sin(yaw), Math.cos(yaw)];
  g.fillStyle = '#fff'; g.beginPath();
  g.moveTo(x + f[0] * s, y + f[1] * s);
  g.lineTo(x - f[0] * s * 0.7 + f[1] * s * 0.7, y - f[1] * s * 0.7 - f[0] * s * 0.7);
  g.lineTo(x - f[0] * s * 0.7 - f[1] * s * 0.7, y - f[1] * s * 0.7 + f[0] * s * 0.7);
  g.fill();
}
function carMark(g, x, y) {
  g.fillStyle = '#fff';
  g.fillRect(x - 12, y - 2, 24, 10); g.fillRect(x - 7, y - 9, 14, 8); g.fillRect(x - 10, y + 8, 5, 4); g.fillRect(x + 5, y + 8, 5, 4);
}
// One label per district, at the middle of its blocks.
export function districtLabels() {
  const sum = {};
  const N = WORLD.CITY_RADIUS_CHUNKS;
  for (let cx = -N; cx <= N; cx++) for (let cz = -N; cz <= N; cz++) {
    const q = (sum[chunkKind(cx, cz)] ||= { x: 0, z: 0, n: 0 });
    q.x += cx * S; q.z += cz * S; q.n++;
  }
  return [...Object.entries(sum).map(([k, q]) => ({ name: NAMES[k] || k, x: q.x / q.n, z: q.z / q.n })), { name: 'Xəzər dənizi', x: 0, z: -R - 40 }];
}
// Tap on the full map: remove the marker under the finger, otherwise add one there.
export function toggleMarker(list, x, z, reach) {
  const i = list.findIndex((m) => Math.hypot(m.x - x, m.z - z) <= reach);
  return i >= 0 ? list.filter((_, j) => j !== i) : [...list, { x, z }];
}

export class Minimap {
  constructor({ root, width = 270, height = 197, range = 200 }) {      // size in HUD units (--u in styles.css)
    const c = document.createElement('canvas'), k = 0.9;               // backing pixels per unit
    c.width = width * k; c.height = height * k; c.className = 'mm';
    c.addEventListener('click', () => this.open());
    root.appendChild(c);
    const north = document.createElement('div'); north.className = 'mm-north'; north.textContent = 'N';   // the radar is north-up
    root.appendChild(north);
    this.root = root; this.ctx = c.getContext('2d'); this.w = c.width; this.h = c.height; this.range = range; this.wait = 0;
    this.markers = []; this.big = null;
    try { this.markers = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* storage unavailable */ }
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.markers)); } catch { /* keep them in memory */ } }

  open() {
    if (this.big) return;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:100;background:rgba(8,10,14,.94);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;pointer-events:auto;color:#fff;font:600 13px sans-serif';
    const size = Math.min(window.innerWidth - 16, window.innerHeight - 90), dpr = Math.min(3, window.devicePixelRatio || 1);
    const c = document.createElement('canvas');
    c.width = c.height = size * dpr;
    c.style.cssText = `width:${size}px;height:${size}px;border-radius:8px;touch-action:manipulation`;
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:12px;align-items:center';
    const button = (text, fn) => {
      const b = document.createElement('button'); b.textContent = text;
      b.style.cssText = 'padding:9px 16px;border-radius:8px;border:1px solid rgba(255,255,255,.4);background:#1c222b;color:#fff;font:600 13px sans-serif';
      b.addEventListener('click', fn); bar.appendChild(b);
    };
    button('İşarələri sil', () => { this.markers = []; this.save(); this.drawBig(); });
    button('Bağla ✕', () => this.close());
    const hint = document.createElement('div'); hint.textContent = 'Toxun: işarə qoy · İşarəyə toxun: sil';
    el.appendChild(hint); el.appendChild(c); el.appendChild(bar);
    const span = 2 * R + 140, mid = -40, k = size * dpr / span;             // whole city plus a strip of sea
    c.addEventListener('click', (e) => {
      const box = c.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width - 0.5) * span, z = ((e.clientY - box.top) / box.height - 0.5) * span + mid;
      this.markers = toggleMarker(this.markers, x, z, span * 18 / size);
      this.save(); this.drawBig();
    });
    this.root.appendChild(el);
    this.big = { el, g: c.getContext('2d'), px: size * dpr, k, mid, dpr };
    this.drawBig();
  }

  close() { this.big?.el.remove(); this.big = null; }

  drawBig() {
    if (!this.big || !this.me) return;
    const { g, px, k, mid, dpr } = this.big, { X, Y } = drawCity(g, px, k, 0, mid);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = `700 ${Math.max(9, px / dpr / 38) * dpr}px sans-serif`;
    for (const d of districtLabels()) {
      const words = d.name.split(' '), h = Math.max(9, px / dpr / 38) * dpr * 1.1;
      words.forEach((w, i) => {
        const y = Y(d.z) + (i - (words.length - 1) / 2) * h;
        g.strokeStyle = '#000'; g.lineWidth = 3 * dpr; g.strokeText(w, X(d.x), y);
        g.fillStyle = '#fff'; g.fillText(w, X(d.x), y);
      });
    }
    for (const m of this.markers) dot(g, X(m.x), Y(m.z), 7 * dpr, '#ff3b5c');
    arrow(g, X(this.me.x), Y(this.me.z), this.yaw, 10 * dpr);
  }

  update(dt, game) {
    if ((this.wait -= dt) > 0) return;      // 15 redraws a second is plenty
    this.wait = 1 / 15;
    const g = this.ctx, me = game.player.body, hw = this.w / 2, hh = this.h / 2;
    this.me = me; this.yaw = game.player.yaw;
    if (this.big) { this.drawBig(); return; }
    const { X, Y } = drawCity(g, this.w, this.w / (this.range * 2), me.x, me.z, this.h, true);
    const rim = (wx, wz) => {                              // a far marker sticks to the edge, pointing the way
      const x = X(wx) - hw, y = Y(wz) - hh, s = Math.min(1, (hw - 14) / (Math.abs(x) || 1), (hh - 14) / (Math.abs(y) || 1));
      return [hw + x * s, hh + y * s];
    };
    for (const m of this.markers) dot(g, ...rim(m.x, m.z), 8, '#ff3b5c');
    const parked = game.driving?.parked;                   // where you left the car
    if (parked && !game.driving.driving) carMark(g, ...rim(parked.x, parked.z));
    arrow(g, hw, hh, this.yaw, 17);
  }
}

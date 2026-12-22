// Builds merged, vertex-coloured triangle soups as plain typed arrays (engine independent).
// Winding is counter-clockwise when viewed from outside.
export class GeometryBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; }

  // night layers, created on demand: lit windows/lamps and three animated neon groups
  get glow() { return (this._glow ||= new GeometryBuilder()); }
  get neon() { return (this._neon ||= [new GeometryBuilder(), new GeometryBuilder(), new GeometryBuilder()]); }
  get triangleCount() { return this.p.length / 9; }
  get isEmpty() { return this.p.length === 0; }

  _tri(a, b, c, nrm, col) {
    this.p.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) { this.n.push(...nrm); this.c.push(col[0], col[1], col[2]); }
  }

  quad(bl, br, tr, tl, nrm, col) { this._tri(bl, br, tr, nrm, col); this._tri(bl, tr, tl, nrm, col); }

  // Horizontal quad (top face) at height y.
  top(x0, z0, x1, z1, y, col) { this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], col); }

  // Axis-aligned box, base at y0. Options: sides=false skips walls, bottom omitted always.
  box(x0, y0, z0, x1, y1, z1, col, topCol = col) {
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col);
    this.top(x0, z0, x1, z1, y1, topCol);
  }

  // Building with floor bands: wall colour + darker window band on every floor.
  building(x0, y0, z0, x1, z1, height, wall, glass, roof, floorH = 3.2) {
    const floors = Math.max(1, Math.floor(height / floorH));
    const fh = height / floors;
    for (let f = 0; f < floors; f++) {
      const ya = y0 + f * fh, yb = ya + fh;
      const w0 = ya + fh * 0.22, w1 = ya + fh * 0.82;
      const isGround = f === 0;
      this._wallBand(x0, z0, x1, z1, ya, w0, wall);
      this._wallBand(x0, z0, x1, z1, w0, w1, isGround ? wall.map((v) => v * 0.8) : glass);
      this._wallBand(x0, z0, x1, z1, w1, yb, wall);
    }
    this.top(x0, z0, x1, z1, y0 + height, roof);
  }

  _wallBand(x0, z0, x1, z1, ya, yb, col) {
    this.quad([x1, ya, z1], [x1, ya, z0], [x1, yb, z0], [x1, yb, z1], [1, 0, 0], col);
    this.quad([x0, ya, z0], [x0, ya, z1], [x0, yb, z1], [x0, yb, z0], [-1, 0, 0], col);
    this.quad([x0, ya, z1], [x1, ya, z1], [x1, yb, z1], [x0, yb, z1], [0, 0, 1], col);
    this.quad([x1, ya, z0], [x0, ya, z0], [x0, yb, z0], [x1, yb, z0], [0, 0, -1], col);
  }

  // Heightfield grid with per-vertex colour. heightFn(x,z) and colourFn(x,z,y) take world coords.
  grid(cx, cz, size, segments, heightFn, colourFn) {
    const step = size / segments, x0 = cx - size / 2, z0 = cz - size / 2;
    const V = (i, j) => { const x = x0 + i * step, z = z0 + j * step, y = heightFn(x, z); return [x, y, z]; };
    for (let i = 0; i < segments; i++) for (let j = 0; j < segments; j++) {
      const a = V(i, j), b = V(i + 1, j), c = V(i + 1, j + 1), d = V(i, j + 1);
      const col = colourFn((a[0] + c[0]) / 2, (a[2] + c[2]) / 2, (a[1] + c[1]) / 2);
      const n1 = faceNormal(a, d, c), n2 = faceNormal(a, c, b);
      this._tri(a, d, c, n1, col); this._tri(a, c, b, n2, col);
    }
  }


  // ---- v0.3 primitives -------------------------------------------------------------
  // Quad on a vertical wall plane. side e/w: plane is x, a..b is z. side n/s: plane is z, a..b is x.
  faceQuad(side, p, a, b, ya, yb, col) {
    switch (side) {
      case 'e': this.quad([p, ya, b], [p, ya, a], [p, yb, a], [p, yb, b], [1, 0, 0], col); break;
      case 'w': this.quad([p, ya, a], [p, ya, b], [p, yb, b], [p, yb, a], [-1, 0, 0], col); break;
      case 's': this.quad([a, ya, p], [b, ya, p], [b, yb, p], [a, yb, p], [0, 0, 1], col); break;
      case 'n': this.quad([b, ya, p], [a, ya, p], [a, yb, p], [b, yb, p], [0, 0, -1], col); break;
      default: throw new Error('bad side ' + side);
    }
  }

  // Convex planar polygon. `hint` is any point inside the solid: the face is oriented away from it,
  // so callers never have to think about winding.
  poly(pts, col, hint) {
    const n = pts.length;
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;                       // degenerate (zero area)
    nx /= len; ny /= len; nz /= len;
    let ordered = pts;
    if (hint) {
      let cx = 0, cy = 0, cz = 0;
      for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
      cx /= n; cy /= n; cz /= n;
      if ((cx - hint[0]) * nx + (cy - hint[1]) * ny + (cz - hint[2]) * nz < 0) { ordered = pts.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    }
    for (let i = 1; i < n - 1; i++) this._tri(ordered[0], ordered[i], ordered[i + 1], [nx, ny, nz], col);
  }

  // Hip roof: four sloped faces, ridge along the longer side.
  hip(x0, z0, x1, z1, y, h, col) {
    const w = x1 - x0, d = z1 - z0, xc = (x0 + x1) / 2, zc = (z0 + z1) / 2, hint = [xc, y - 1, zc];
    const A = [x0, y, z0], B = [x1, y, z0], C = [x1, y, z1], D = [x0, y, z1];
    if (w >= d) {
      const r1 = [x0 + d / 2, y + h, zc], r2 = [x1 - d / 2, y + h, zc];
      this.poly([A, B, r2, r1], col, hint); this.poly([D, C, r2, r1], col, hint);
      this.poly([A, D, r1], col, hint); this.poly([B, C, r2], col, hint);
    } else {
      const r1 = [xc, y + h, z0 + w / 2], r2 = [xc, y + h, z1 - w / 2];
      this.poly([A, D, r2, r1], col, hint); this.poly([B, C, r2, r1], col, hint);
      this.poly([A, B, r1], col, hint); this.poly([D, C, r2], col, hint);
    }
  }

  // Gable roof. axis 'x': ridge runs along x. endsA/endsB: draw the two vertical gable triangles.
  gable(x0, z0, x1, z1, y, h, col, axis = 'x', endCol = col, ends = [true, true]) {
    const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2, hint = [xc, y - 1, zc];
    const A = [x0, y, z0], B = [x1, y, z0], C = [x1, y, z1], D = [x0, y, z1];
    if (axis === 'x') {
      const r1 = [x0, y + h, zc], r2 = [x1, y + h, zc];
      this.poly([A, B, r2, r1], col, hint); this.poly([D, C, r2, r1], col, hint);
      if (ends[0]) this.poly([A, D, r1], endCol, hint);
      if (ends[1]) this.poly([B, C, r2], endCol, hint);
    } else {
      const r1 = [xc, y + h, z0], r2 = [xc, y + h, z1];
      this.poly([A, D, r2, r1], col, hint); this.poly([B, C, r2, r1], col, hint);
      if (ends[0]) this.poly([A, B, r1], endCol, hint);
      if (ends[1]) this.poly([D, C, r2], endCol, hint);
    }
  }

  pyramid(x0, z0, x1, z1, y, h, col) {
    const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2, ap = [xc, y + h, zc], hint = [xc, y - 1, zc];
    const A = [x0, y, z0], B = [x1, y, z0], C = [x1, y, z1], D = [x0, y, z1];
    this.poly([A, B, ap], col, hint); this.poly([B, C, ap], col, hint); this.poly([C, D, ap], col, hint); this.poly([D, A, ap], col, hint);
  }

  // Lofted solid of revolution / flame / tower: rings = [{y, rx, rz, ox, oz, col}], bottom to top.
  loft(cx, cz, rings, sides, capCol) {
    const pt = (r, a) => [cx + (r.ox || 0) + r.rx * Math.cos(a), r.y, cz + (r.oz || 0) + r.rz * Math.sin(a)];
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i], r1 = rings[i + 1];
      const hint = [cx + ((r0.ox || 0) + (r1.ox || 0)) / 2, (r0.y + r1.y) / 2, cz + ((r0.oz || 0) + (r1.oz || 0)) / 2];
      const col = r1.col || r0.col;
      for (let k = 0; k < sides; k++) {
        const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
        this.poly([pt(r0, a0), pt(r0, a1), pt(r1, a1), pt(r1, a0)], col, hint);
      }
    }
    if (capCol) {
      const top = rings[rings.length - 1], pts = [];
      for (let k = 0; k < sides; k++) pts.push(pt(top, (k / sides) * Math.PI * 2));
      this.poly(pts, capCol, [cx + (top.ox || 0), top.y - 1, cz + (top.oz || 0)]);
    }
  }

  cyl(cx, cz, r, y0, y1, sides, col, capCol) {
    this.loft(cx, cz, [{ y: y0, rx: r, rz: r, col }, { y: y1, rx: r, rz: r, col }], sides, capCol);
  }

  dome(cx, cz, y, r, sides, col) {
    const rings = [];
    for (let i = 0; i <= 5; i++) { const a = (i / 6) * (Math.PI / 2); rings.push({ y: y + r * Math.sin(a), rx: r * Math.cos(a), rz: r * Math.cos(a), col }); }
    this.loft(cx, cz, rings, sides, col);
  }

  // Square-section beam between two points (spires, wheel rims, poles at an angle).
  beam(p0, p1, t, col) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2], L = Math.hypot(dx, dy, dz);
    if (L < 1e-9) return;
    const d = [dx / L, dy / L, dz / L], up = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let u = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
    const ul = Math.hypot(...u); u = u.map((v) => v / ul);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const h = t / 2, sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const ring = (p) => sg.map(([a, b]) => [p[0] + u[0] * a * h + v[0] * b * h, p[1] + u[1] * a * h + v[1] * b * h, p[2] + u[2] * a * h + v[2] * b * h]);
    const A = ring(p0), B = ring(p1), hint = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.poly([A[i], A[j], B[j], B[i]], col, hint); }
    this.poly(A, col, hint); this.poly(B, col, hint);
  }

  toBuffers() {
    return { positions: new Float32Array(this.p), normals: new Float32Array(this.n), colors: new Float32Array(this.c) };
  }
}

function faceNormal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

export const shade = (c, f) => [Math.min(1, c[0] * f), Math.min(1, c[1] * f), Math.min(1, c[2] * f)];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

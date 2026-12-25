#!/usr/bin/env python3
"""Builds the player character: assets/characters/hero.glb (game) and assets/characters/source/hero.obj (editable, quads + triangles).

Low-poly PS2-era open-world look: green T-shirt, blue jeans, canvas sneakers, cap worn backwards, A-pose.
Y up, facing +Z, metres, feet at 0. Texture is painted from the 3D position of every texel, so no external images are needed.

Usage:  python3 tools/build_hero.py      (needs numpy and Pillow)
"""
import io, json, math, os, struct
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT_GLB = os.path.join(ROOT, 'assets/characters/hero.glb')
OUT_OBJ = os.path.join(ROOT, 'assets/characters/source/hero.obj')
TEX = 1024
V = lambda *a: np.array(a, float)
unit = lambda v: v / (np.linalg.norm(v) + 1e-12)
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def interp_table(y, table):
    """table rows: (y, a, b, ...) sorted by y; monotone linear interpolation of every column."""
    t = np.array(table, float)
    return [float(np.interp(y, t[:, 0], t[:, k])) for k in range(1, t.shape[1])]

# ---- skeleton (bind pose = A-pose) -----------------------------------------------------------------------------------
ARM_ANGLE = math.radians(38)                                  # arm from vertical in the bind pose
def arm_dir(s): return V(s * math.sin(ARM_ANGLE), -math.cos(ARM_ANGLE), 0)
BONES, PARENT, POS = [], {}, {}
def bone(name, parent, pos): BONES.append(name); PARENT[name] = parent; POS[name] = np.array(pos, float)
bone('Root', None, (0, 0, 0)); bone('Hips', 'Root', (0, .96, 0)); bone('Spine', 'Hips', (0, 1.08, 0))
bone('Chest', 'Spine', (0, 1.23, 0)); bone('Neck', 'Chest', (0, 1.47, -.005)); bone('Head', 'Neck', (0, 1.55, 0))
for side, s in (('Left', 1), ('Right', -1)):
    sh = V(s * .175, 1.415, -.008); el = sh + arm_dir(s) * .285; wr = el + arm_dir(s) * .26 + V(0, 0, .012)
    bone(side + 'Shoulder', 'Chest', (s * .07, 1.40, -.008)); bone(side + 'UpperArm', side + 'Shoulder', sh)
    bone(side + 'Forearm', side + 'UpperArm', el); bone(side + 'Hand', side + 'Forearm', wr)
for side, s in (('Left', 1), ('Right', -1)):
    bone(side + 'UpperLeg', 'Hips', (s * .098, .92, 0)); bone(side + 'LowerLeg', side + 'UpperLeg', (s * .115, .505, .004))
    bone(side + 'Foot', side + 'LowerLeg', (s * .130, .095, -.012))

# ---- mesh container --------------------------------------------------------------------------------------------------
class Part:
    def __init__(self, name, mat, weight, texel=1.0):
        self.name, self.mat, self.weight, self.texel = name, mat, weight, texel
        self.p, self.uv, self.faces = [], [], []          # uv in local metres; faces are tuples of 3 or 4 vertex indices
    def vert(self, p, uv):
        self.p.append(np.array(p, float)); self.uv.append((float(uv[0]), float(uv[1]))); return len(self.p) - 1
    def tris(self): return sum(len(f) - 2 for f in self.faces)

PARTS = []
def part(*a, **k):
    p = Part(*a, **k); PARTS.append(p); return p

def loft(pt, rings, cap_start=False, cap_end=False):
    """rings: list of lists of 3D points (same count, closed). Counter-clockwise seen from the end of the loft = outward."""
    n = len(rings[0]); v = 0.0; idx = []
    circ = max(sum(np.linalg.norm(r[(i + 1) % n] - r[i]) for i in range(n)) for r in rings)
    for j, r in enumerate(rings):
        if j: v += float(np.mean([np.linalg.norm(a - b) for a, b in zip(r, rings[j - 1])]))
        idx.append([pt.vert(r[i % n], (i / n * circ, v)) for i in range(n + 1)])
    for j in range(len(rings) - 1):
        for i in range(n):
            f = [idx[j][i], idx[j][i + 1], idx[j + 1][i + 1], idx[j + 1][i]]
            q = []
            for k in f:                                        # collapse zero-length edges (pointed ends) to triangles
                if not q or np.linalg.norm(pt.p[k] - pt.p[q[-1]]) > 1e-6: q.append(k)
            if len(q) > 2 and np.linalg.norm(pt.p[q[0]] - pt.p[q[-1]]) <= 1e-6: q.pop()
            if len(q) > 2: pt.faces.append(tuple(q))
    for on, j, flip in ((cap_start, 0, True), (cap_end, len(rings) - 1, False)):
        if not on: continue
        r = rings[j]; c = sum(r) / n; rad = max(np.linalg.norm(x - c) for x in r)
        e1 = unit(r[0] - c); nrm = unit(np.cross(r[0] - c, r[n // 4] - c)); e2 = np.cross(nrm, e1)
        puv = lambda x: (np.dot(x - c, e1) + rad, np.dot(x - c, e2) + rad + v + .01 + (0 if flip else 2.1 * rad))
        ci = pt.vert(c, puv(c)); ri = [pt.vert(x, puv(x)) for x in r]
        for i in range(n):
            a, b = ri[i], ri[(i + 1) % n]
            pt.faces.append((ci, b, a) if flip else (ci, a, b))

def ring(c, ax, ay, rx, ry, n, power=2.0, ryn=None, start=-math.pi / 2):
    """Super-ellipse around c in the plane (ax, ay); ryn = different radius on the negative ay side; seam at -ay (the back)."""
    out = []
    for i in range(n):
        t = start + 2 * math.pi * i / n
        cs, sn = math.cos(t), math.sin(t)
        x = math.copysign(abs(cs) ** (2 / power), cs) * rx
        y = math.copysign(abs(sn) ** (2 / power), sn) * (ry if sn >= 0 or ryn is None else ryn)
        out.append(c + ax * x + ay * y)
    return out

X, Y, Z = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)
def hring(y, cx, cz, rx, front, back, n, power=2.2):
    """Horizontal ring, counter-clockwise seen from above (loft going up)."""
    return ring(V(cx, y, cz), X, -Z, rx, back, n, power, ryn=front, start=math.pi / 2)

def resample(table, count):
    """Evenly spaced parameter values through the table's first column, keeping every key."""
    keys = [r[0] for r in table]; lens = [abs(b - a) for a, b in zip(keys, keys[1:])]; total = sum(lens)
    out = [keys[0]]
    for a, b, l in zip(keys, keys[1:], lens):
        k = max(1, round(count * l / total)); out += [a + (b - a) * (i + 1) / k for i in range(k)]
    return out

# ---- skin weights ----------------------------------------------------------------------------------------------------
def mix(*pairs):
    d = {}
    for b, w in pairs:
        if w > 1e-4: d[b] = d.get(b, 0) + w
    top = sorted(d.items(), key=lambda kv: -kv[1])[:4]; s = sum(w for _, w in top)
    return [(b, w / s) for b, w in top]

def w_torso(p):
    y = p[1]
    a = smooth(1.00, 1.13, y); b = smooth(1.14, 1.29, y)
    base = [('Hips', 1 - a), ('Spine', a * (1 - b)), ('Chest', a * b)]
    side = 'Left' if p[0] > 0 else 'Right'
    k = .55 * smooth(.13, .23, abs(p[0])) * smooth(1.27, 1.38, y)
    return mix(*[(n, w * (1 - k)) for n, w in base], (side + 'UpperArm', k))

def w_arm(side):
    s = 1 if side == 'Left' else -1; d = arm_dir(s)
    def f(p):
        t = float(np.dot(p - POS[side + 'UpperArm'], d))
        up = smooth(-.06, .07, t); fo = smooth(.235, .335, t); ha = smooth(.525, .575, t)
        return mix(('Chest', 1 - up), (side + 'UpperArm', up * (1 - fo)), (side + 'Forearm', fo * (1 - ha)), (side + 'Hand', fo * ha))
    return f

def w_legs(p):
    y = p[1]
    leg = 1 - smooth(.79, .98, y)
    l = smooth(-.055, .055, p[0])
    knee = 1 - smooth(.45, .57, y)
    out = [('Hips', 1 - leg)]
    for side, k in (('Left', l), ('Right', 1 - l)):
        out += [(side + 'UpperLeg', leg * k * (1 - knee)), (side + 'LowerLeg', leg * k * knee)]
    return mix(*out)

def w_one(name): return lambda p: [(name, 1.0)]
def w_neck(p):
    a = smooth(1.445, 1.50, p[1]); b = smooth(1.515, 1.565, p[1])
    return mix(('Chest', 1 - a), ('Neck', a * (1 - b)), ('Head', a * b))

# ---- body -------------------------------------------------------------------------------------------------------------
# T-shirt. y, half width, front depth, back depth, centre z
SHIRT = [(.925, .178, .126, .112, .004), (.975, .170, .118, .106, .004), (1.06, .162, .108, .100, .004), (1.15, .170, .114, .104, .002),
         (1.25, .190, .128, .112, 0), (1.33, .203, .130, .115, -.004), (1.39, .212, .112, .108, -.010), (1.43, .196, .093, .096, -.012),
         (1.462, .142, .078, .084, -.012), (1.488, .088, .070, .072, -.008), (1.502, .066, .064, .064, -.006)]
def shirt_ring(y, n=26, grow=0.0):
    rx, f, b, cz = interp_table(y, SHIRT)
    r = hring(y, 0, cz, rx + grow, f + grow, b + grow, n, 2.4)
    for i, q in enumerate(r):                                   # soft cloth folds above the hem and at the waist
        a = 2 * math.pi * i / n
        k = .0036 * math.sin(3 * a + y * 38) * smooth(.93, .99, y) * (1 - smooth(1.12, 1.25, y))
        r[i] = q + unit(V(q[0], 0, q[2] - cz)) * k
    return r
torso = part('shirt', 'shirt', w_torso, 1.0)
ys = resample(SHIRT, 15)
loft(torso, [shirt_ring(.945, grow=-.016), shirt_ring(.925, grow=-.004)] + [shirt_ring(y) for y in ys])
collar = part('collar', 'collar', w_torso)
loft(collar, [shirt_ring(1.494, grow=.004), shirt_ring(1.505, grow=.004), shirt_ring(1.509, grow=-.004), shirt_ring(1.497, grow=-.009)])

for side, s in (('Left', 1), ('Right', -1)):
    d = arm_dir(s); ax = unit(np.cross(Z, d)) ; ay = np.cross(d, ax)        # ax, ay, d right-handed
    base = POS[side + 'UpperArm']
    def arm_ring(t, rx, ry, n, off=V(0, 0, 0)):
        c = base + d * t + off
        return ring(c, ax, ay, rx, ry, n)
    sl = part(side + '_sleeve', 'shirt', w_arm(side))
    prof = [(-.030, .030, .034), (0, .048, .050), (.04, .060, .062), (.09, .058, .060), (.14, .056, .058), (.172, .058, .060)]
    drop = lambda t: V(0, -.012 * (1 - smooth(.02, .09, t)), 0)
    loft(sl, [arm_ring(t, *interp_table(t, prof), 14, drop(t)) for t in resample(prof, 8)] +
             [arm_ring(.174, .052, .054, 14), arm_ring(.160, .047, .049, 14)], cap_start=True)

    arm = part(side + '_arm', 'skin', w_arm(side))
    prof = [(.06, .046, .048), (.14, .047, .050), (.22, .040, .043), (.27, .036, .039), (.29, .036, .040), (.32, .041, .042),
            (.36, .043, .041), (.43, .035, .032), (.50, .026, .022), (.53, .025, .018), (.548, .026, .018)]
    wristz = POS[side + 'Hand'][2] - base[2]
    loft(arm, [arm_ring(t, *interp_table(t, prof), 12, V(0, 0, wristz * smooth(.285, .545, t))) for t in resample(prof, 17)])

    # hand: palm faces the body, thumb forward
    wr = POS[side + 'Hand']; hd = unit(d + V(-s * .14, 0, 0)); thick = unit(np.cross(Z, hd)); wide = np.cross(hd, thick)
    if np.dot(wide, Z) < 0: wide, thick = -wide, -thick
    hand = part(side + '_hand', 'skin', w_one(side + 'Hand'), 1.2)
    palm = [(-.012, .018, .025), (.015, .019, .033), (.045, .018, .042), (.075, .015, .043), (.092, .010, .040)]
    loft(hand, [ring(wr + hd * t, thick, wide, a, b, 10, 2.6) for t, a, b in palm], cap_start=True, cap_end=True)
    def finger(name, start, direction, length, radius, curl):
        fp = part(side + name, 'skin', w_one(side + 'Hand'), 1.0)
        p = start.copy(); dr = unit(direction); rings = []
        for k, (t, r) in enumerate([(0, 1.0), (.30, .98), (.46, 1.04), (.66, .90), (.90, .84), (1.0, .42)]):
            if k:
                dr = unit(dr - thick * s * curl * (t - prev)); p = p + dr * length * (t - prev)
            prev = t
            u = unit(np.cross(wide, dr)); w = np.cross(dr, u)
            rings.append(ring(p, u, w, radius * r, radius * r, 6))
        loft(fp, rings, cap_start=True, cap_end=True)
    for k, (off, ln, rad) in enumerate([(.030, .068, .0105), (.009, .078, .0110), (-.012, .073, .0107), (-.031, .056, .0095)]):
        finger('_finger%d' % k, wr + hd * .086 + wide * off, hd + wide * off * .9, ln, rad, .55)
    finger('_thumb', wr + hd * .028 + wide * .030, hd * .75 + wide * .62 - thick * s * .12, .062, .0135, .30)

# jeans: waist and seat, then one loose leg each side with creases and a flared, stacked hem
hipsp = part('pelvis', 'jeans', w_legs)
PEL = [(.835, .070, .060, .062), (.865, .145, .086, .098), (.905, .163, .098, .112), (.945, .162, .100, .100), (.985, .154, .096, .090), (1.02, .150, .092, .088)]
loft(hipsp, [hring(y, 0, .002, *interp_table(y, PEL), 24, 2.3) for y in resample(PEL, 6)], cap_start=True)
for side, s in (('Left', 1), ('Right', -1)):
    leg = part(side + '_leg', 'jeans', w_legs)
    # y, centre x, centre z, half width, front, back
    L = [(.078, .134, -.006, .076, .086, .074), (.105, .133, -.008, .073, .082, .074), (.16, .130, -.008, .064, .068, .068),
         (.30, .124, -.004, .061, .062, .070), (.44, .118, .002, .060, .064, .064), (.505, .115, .004, .062, .070, .060),
         (.57, .112, .002, .064, .070, .068), (.70, .105, .002, .074, .080, .082), (.82, .094, .002, .086, .090, .098), (.905, .082, .002, .082, .088, .100)]
    rings = []
    for y in resample(L, 22):
        cx, cz, rx, f, b = interp_table(y, L)
        r = hring(y, s * cx, cz, rx, f, b, 16, 2.2)
        env = (smooth(.09, .12, y) * (1 - smooth(.17, .27, y))) * .0065 + (smooth(.40, .47, y) * (1 - smooth(.55, .62, y))) * .0038
        for i, q in enumerate(r):
            a = 2 * math.pi * i / 16
            r[i] = q + unit(V(q[0] - s * cx, 0, q[2] - cz)) * env * math.sin(y * 150 + 1.7 * math.sin(a + s))
        rings.append(r)
    loft(leg, [hring(.10, s * .133, -.008, .058, .066, .060, 16), hring(.079, s * .134, -.006, .069, .079, .068, 16)] + rings)

# sneakers: lofted from heel to toe along +Z, toes turned slightly out
for side, s in (('Left', 1), ('Right', -1)):
    yaw = s * math.radians(9); fwd = V(math.sin(yaw), 0, math.cos(yaw)); right = V(math.cos(yaw), 0, -math.sin(yaw))
    org = V(s * .134, 0, -.012)
    shoe = part(side + '_shoe', 'shoe', w_one(side + 'Foot'), 1.3)
    # z, half width, top height
    S = [(-.078, .030, .075), (-.068, .048, .098), (-.042, .056, .112), (0, .058, .118), (.040, .058, .104), (.080, .061, .080),
         (.125, .062, .062), (.160, .056, .052), (.182, .040, .042), (.190, .022, .032)]
    def cross(z, w, top, n=16):
        pts = []
        for i in range(n):                                     # flat sole, rounded upper; seam under the sole
            t = -math.pi / 2 + 2 * math.pi * i / n; c, sn = math.cos(t), math.sin(t)
            x = math.copysign(abs(c) ** .65, c) * w
            mid = .034
            y = mid + (top - mid) * abs(sn) ** .8 if sn >= 0 else mid - mid * min(1, abs(sn) * 2.2) ** .9
            pts.append(org + fwd * z + right * x + Y * y)
        return pts
    loft(shoe, [cross(z, *interp_table(z, S)) for z in resample(S, 12)], cap_start=True, cap_end=True)

# neck and head -------------------------------------------------------------------------------------------------------
neck = part('neck', 'skin', w_neck)
loft(neck, [hring(y, 0, cz, rx, f, b, 14, 2.0) for y, cz, rx, f, b in
            [(1.455, -.008, .068, .064, .064), (1.49, -.007, .056, .055, .057), (1.53, -.006, .053, .052, .056), (1.565, -.004, .054, .052, .058), (1.60, -.004, .050, .046, .052)]])
# y, half width, front, back
HEAD = [(1.522, .020, .066, -.020), (1.530, .038, .082, .004), (1.545, .051, .089, .030), (1.565, .061, .087, .056), (1.585, .068, .086, .074),
        (1.605, .072, .087, .086), (1.625, .075, .089, .093), (1.645, .076, .086, .096), (1.665, .077, .090, .098), (1.690, .077, .090, .096),
        (1.710, .073, .083, .089), (1.728, .063, .068, .075), (1.742, .045, .046, .052), (1.750, .022, .022, .026)]
def bump(x, y, cx, cy, sx, sy): return math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))
def face_z(x, y):
    """Sculpted features, added to the front of the head."""
    z = 0.0
    nose_w = float(np.interp(y, [1.585, 1.60, 1.615, 1.66], [.014, .016, .011, .008]))
    nose_h = float(np.interp(y, [1.580, 1.592, 1.603, 1.618, 1.645, 1.665], [0, .012, .028, .018, .008, .001]))
    z += nose_h * math.exp(-(x / nose_w) ** 2)
    for e in (-.030, .030):
        z -= .011 * bump(x, y, e, 1.646, .016, .010)          # eye sockets
        z += .003 * bump(x, y, e, 1.646, .010, .006)          # eyeballs
    z += .0065 * math.exp(-((y - 1.664) / .009) ** 2) * math.exp(-(x / .058) ** 4)   # brow ridge
    z += .0045 * bump(x, y, 0, 1.573, .022, .0045) + .0040 * bump(x, y, 0, 1.561, .019, .0045)   # lips
    z -= .0035 * bump(x, y, 0, 1.567, .024, .0022)
    z += .006 * bump(x, y, 0, 1.540, .022, .012)              # chin
    z += .003 * (bump(x, y, -.050, 1.620, .016, .015) + bump(x, y, .050, 1.620, .016, .015))   # cheek bones
    return z
# more points towards the front (the face), fewer at the back
FACE_A = sorted(set([0.0] + [s * a for s in (-1, 1) for a in (.07, .14, .215, .30, .385, .47, .56, .66, .78, .93, 1.11, 1.33, 1.60, 1.92, 2.28, 2.68)] + [math.pi]))
FACE_A = [a for a in FACE_A if a > -math.pi + 1e-6]
def head_ring(y, grow=0.0):
    w, f, b = interp_table(y, HEAD)
    out = []
    for a in [-math.pi] + FACE_A[:-1]:                          # a = angle from the front, seam at the back
        c, sn = math.cos(a), math.sin(a)
        x = math.copysign(abs(sn) ** (2 / 2.3), sn) * (w + grow)
        z = math.copysign(abs(c) ** (2 / 2.3), c) * ((f if c >= 0 else b) + grow)
        if c > 0: z += face_z(x, y) * min(1, c * 2.5)
        out.append(V(x, y, z))
    return out
HEAD_Y = [1.522, 1.530, 1.538, 1.546, 1.554, 1.561, 1.567, 1.573, 1.579, 1.585, 1.592, 1.599, 1.606, 1.613, 1.621, 1.630, 1.638, 1.646, 1.654,
          1.660, 1.667, 1.675, 1.685, 1.697, 1.710, 1.723, 1.735, 1.744, 1.750]
head = part('head', 'head', w_neck, 2.6)
loft(head, [head_ring(y) for y in HEAD_Y], cap_start=True, cap_end=True)

for s in (-1, 1):
    ear = part('ear%+d' % s, 'ear', w_one('Head'), 1.4)
    c = V(s * .078, 1.625, -.008); u = unit(V(-s * .30, 0, 1)); o = unit(V(s, 0, .30))
    def er(depth, k, n=10):
        r = ring(c + o * depth, u if s < 0 else -u, Y, .019 * k, .031 * k, n)
        return r
    loft(ear, [er(-.010, .75), er(.002, 1.0), er(.008, .95), er(.008, .68), er(.002, .42)], cap_end=True)

# cap, worn backwards ------------------------------------------------------------------------------------------------
cap = part('cap', 'cap', w_one('Head'), 1.4)
def cap_ring(t, n=24):
    """t = 0 rim ... 1 crown. The rim sits high on the forehead and lower at the back."""
    out = []
    for i in range(n):
        a = -math.pi + 2 * math.pi * i / n
        rim = 1.668 + .022 * math.cos(a)                        # front 1.690, back 1.646
        y = rim + (1.767 - rim) * math.sin(t * math.pi / 2)
        w, f, b = interp_table(min(y, 1.712), HEAD)
        k = math.cos(t * math.pi / 2) ** .55 if t > .0 else 1.0
        g = .0085
        c, sn = math.cos(a), math.sin(a)
        x = math.copysign(abs(sn) ** (2 / 2.3), sn) * (w + g)
        z = math.copysign(abs(c) ** (2 / 2.3), c) * ((f if c >= 0 else b) + g)
        out.append(V(x * k, y, z * k - .004 * (1 - k)))
    return out
crown = [cap_ring(t) for t in (0, .13, .27, .42, .57, .71, .84, .94, 1.0)]
rim_in = [V(p[0] * .94, p[1] - .001, p[2] * .94) for p in crown[0]]
loft(cap, [rim_in] + crown)
brim = part('brim', 'brim', w_one('Head'), 1.4)
def brim_ring(k, thick, n=11):
    """Cross-section of the visor at distance k (0 = at the cap, 1 = tip)."""
    half = .072 * math.sqrt(max(0, 1 - (k * .78) ** 2))
    pts_top, pts_bot = [], []
    for i in range(n):
        x = -half + 2 * half * i / (n - 1); q = x / max(half, 1e-6)
        z = -(.100 - .026 * (x / .075) ** 2) - .078 * k * (1 - .25 * q * q)
        y = 1.649 - .030 * k - .011 * q * q
        pts_top.append(V(x, y + thick, z)); pts_bot.append(V(x, y - thick, z))
    return pts_top + pts_bot[::-1]
loft(brim, [brim_ring(k, t) for k, t in ((0, .005), (.25, .0048), (.5, .0045), (.75, .004), (.93, .0033), (1.0, .0014))], cap_start=True, cap_end=True)
button = part('cap_button', 'cap', w_one('Head'))
loft(button, [hring(y, 0, -.004, r, r, r, 8, 2.0) for y, r in ((1.764, .011), (1.770, .010), (1.773, .006))], cap_end=True)

def orient():
    """Every part is a closed or open tube: flip it if its signed volume is negative, so all normals point out."""
    for pt in PARTS:
        c = sum(pt.p) / len(pt.p); vol = 0.0
        for f in pt.faces:
            for k in range(1, len(f) - 1):
                a, b, d = pt.p[f[0]] - c, pt.p[f[k]] - c, pt.p[f[k + 1]] - c; vol += np.dot(a, np.cross(b, d))
        if vol < 0: pt.faces = [tuple(reversed(f)) for f in pt.faces]
orient()

# ---- texture atlas --------------------------------------------------------------------------------------------------
def pack(scale):
    boxes = []
    for i, pt in enumerate(PARTS):
        uv = np.array(pt.uv); lo = uv.min(0); size = (uv.max(0) - lo) * scale * pt.texel
        boxes.append((int(math.ceil(size[1])) + 6, int(math.ceil(size[0])) + 6, i, lo))
    x = y = row = 0; place = {}
    for h, w, i, lo in sorted(boxes, key=lambda b: (-b[0], -b[1], b[2])):
        if x + w > TEX: x, y, row = 0, y + row, 0
        if w > TEX or y + h > TEX: return None
        place[i] = (x + 3, y + 3, lo); x += w; row = max(row, h)
    return place
scale = 1600.0
while (place := pack(scale)) is None: scale *= .96
for i, pt in enumerate(PARTS):
    x, y, lo = place[i]; pt.tuv = (np.array(pt.uv) - lo) * scale * pt.texel + (x, y)

# ---- painting (colour from 3D position) --------------------------------------------------------------------------------
def rgb(h): return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], float)
def noise(p, cell, seed):
    """Blocky value noise in [-1, 1]: the chunky texels of an old console texture."""
    q = np.floor(p / cell).astype(np.int64)
    h = (q[:, 0] * 73856093) ^ (q[:, 1] * 19349663) ^ (q[:, 2] * 83492791) ^ (seed * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h >> 7) & 1023) / 511.5 - 1
def blend(col, target, m): return col + (target - col) * np.clip(m, 0, 1)[:, None]
def ell(x, y, cx, cy, rx, ry, soft=.25): return 1 - smooth(1 - soft, 1 + soft, np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2))
def band(v, c, half, soft): return 1 - smooth(half, half + soft, np.abs(v - c))

SKIN = rgb(0xc38d6a)
def paint(mat, p, name):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]; n = len(p)
    base = lambda h: np.tile(rgb(h), (n, 1))
    grain = lambda col, a, b: col * (1 + a * noise(p, .016, 1)[:, None] + b * noise(p, .0065, 2)[:, None])
    if mat in ('skin', 'ear', 'head'):
        col = grain(base(0xc38d6a), .035, .025)
        if mat == 'ear':
            col = blend(col, rgb(0x8f5a45), ell(z, y, -.006, 1.625, .009, .017, .5))
        if mat == 'head':
            ax = np.abs(x); front = smooth(.02, .05, z)
            # hair above the ears and at the back, under the cap
            hair = smooth(1.652, 1.668, y) * (1 - front) + smooth(1.600, 1.625, y) * (1 - smooth(-.055, -.030, z)) + band(z, .016, .010, .008) * smooth(1.615, 1.630, y) * smooth(.060, .070, ax)
            hair = np.clip(hair + smooth(1.715, 1.722, y), 0, 1)
            col = blend(col, rgb(0x2e2119) * (1 + .18 * noise(p, .006, 5)[:, None]), hair)
            # stubble along the jaw, chin and upper lip
            stub = (1 - smooth(1.575, 1.600, y - .02 * smooth(.03, .07, ax))) * smooth(-.01, .03, z) * smooth(1.524, 1.534, y)
            stub = np.maximum(stub, ell(x, y, 0, 1.582, .030, .006, .4) * front)
            col = blend(col, rgb(0x6d5041), stub * (.55 + .2 * noise(p, .0045, 7)))
            col = blend(col, rgb(0xa96f52), (ell(ax, y, .048, 1.610, .022, .022, .6) * .5) * front)
            for c in (.030,):
                col = blend(col, rgb(0x9a6449), ell(ax, y, c, 1.648, .019, .012, .5) * .75 * front)
                col = blend(col, rgb(0xd9cfc4), ell(ax, y, c, 1.646, .0115, .0048, .2) * front)
                col = blend(col, rgb(0x4a2f1f), ell(ax, y, c - .001, 1.646, .0046, .0050, .2) * front)
                col = blend(col, rgb(0x140d09), ell(ax, y, c - .001, 1.646, .0022, .0024, .3) * front)
                col = blend(col, rgb(0x3b251b), band(y, 1.6515 - 9 * (ax - c) ** 2, .0010, .0012) * band(ax, c, .012, .003) * front)
                col = blend(col, rgb(0x8a5a44), band(y, 1.6405 + 6 * (ax - c) ** 2, .0004, .0012) * band(ax, c, .010, .003) * front)
            col = blend(col, rgb(0x33221a), band(y, 1.6635 - 7 * (ax - .034) ** 2, .0026, .0018) * band(ax, .032, .019, .005) * front)
            col = blend(col, rgb(0x8d5942), band(ax, .012, .0015, .004) * band(y, 1.622, .022, .008) * .55 * front)
            col = blend(col, rgb(0xd9a27d), band(x, 0, .0035, .004) * band(y, 1.625, .022, .010) * .6 * front)
            col = blend(col, rgb(0x5a3428), ell(ax, y, .0085, 1.5915, .0046, .0024, .4) * front)
            col = blend(col, rgb(0x9c5f50), ell(x, y, 0, 1.5725, .022, .0050, .3) * front)
            col = blend(col, rgb(0xa96b5a), ell(x, y, 0, 1.5612, .018, .0048, .3) * front)
            col = blend(col, rgb(0x4e2a22), band(y, 1.5668 - 5 * x * x, .0006, .0012) * band(x, 0, .022, .004) * front)
        return col
    if mat in ('shirt', 'collar'):
        col = grain(base(0x5d7047 if mat == 'shirt' else 0x4b5c39), .085, .045)
        ax = np.abs(x)
        if mat == 'shirt' and 'sleeve' not in name:
            folds = np.sin(ax * 46 + y * 31 + 2.2 * np.sin(y * 17 + x * 9))
            col *= (1 + .075 * folds * (1 - .5 * smooth(1.25, 1.36, y)))[:, None]
            col *= (1 - .16 * smooth(.10, .17, ax) * (1 - smooth(1.34, 1.40, y)))[:, None]      # darker flanks
            col *= (1 - .08 * ell(ax, y, .175, 1.31, .05, .07, .9))[:, None]                    # armpits
            col = blend(col, rgb(0x2f3b24), band(y, .945, .0015, .002) * .8)                    # hem stitching
        return col
    if mat == 'jeans':
        col = grain(base(0x3e5672), .11, .08)
        col *= (1 + .07 * noise(p * V(3.5, .35, 3.5), .02, 9))[:, None]                          # vertical denim streaks
        legx = np.abs(x) - np.interp(y, [.08, .5, .82, .92], [.133, .115, .094, .085])
        front = smooth(0, .03, z)
        fade = np.maximum(ell(legx, y, 0, .70, .050, .17, .8), ell(legx, y, 0, .40, .045, .10, .8))
        col = blend(col, rgb(0x8496ab), fade * .5 * front)
        col = blend(col, rgb(0x7a8ca2), ell(np.abs(x), y, .085, .90, .055, .045, .7) * .4 * (1 - front))
        col *= (1 - .20 * smooth(.030, .065, np.abs(legx)))[:, None]
        col *= (1 + .08 * np.sin(y * 150 + x * 40) * (band(y, .14, .06, .05) + .7 * band(y, .505, .04, .05)))[:, None]
        col = blend(col, rgb(0x22324a), band(x, 0, .0022, .003) * band(y, .93, .085, .01) * front)          # fly
        col = blend(col, rgb(0x2a3b55), band(y, .985, .0018, .002))                                          # waistband
        col = blend(col, rgb(0x9a7b45), band(y, .978, .0006, .0012) * .8)
        col = blend(col, rgb(0x223249), band(y, .945 - 3.0 * np.clip(np.abs(x) - .06, 0, 1) ** 1.4, .0014, .002) * band(np.abs(x), .105, .040, .006) * front)
        pocket = band(np.abs(x), .080, .042, .004) * band(y, .885, .040, .004) * (1 - front)
        col = blend(col, rgb(0x2b3f5c), pocket * (1 - band(np.abs(x), .080, .037, .002) * band(y, .885, .035, .002)))
        return col
    if mat == 'shoe':
        s = np.where(x > 0, 1.0, -1.0); yaw = s * math.radians(9)
        lx = (x - s * .134) * np.cos(yaw) - (z + .012) * np.sin(yaw); lz = (x - s * .134) * np.sin(yaw) + (z + .012) * np.cos(yaw)
        col = grain(base(0x55524a), .07, .045)
        toe = smooth(.128, .134, lz); col = blend(col, rgb(0xc9c6bc), toe)
        col = blend(col, rgb(0x6e6a60), band(lz, .055, .075, .004) * band(lx, 0, .020, .003) * smooth(.06, .07, y))   # tongue
        zig = np.abs(((lz * 45) % 1) - .5) * 2
        laces = band(np.abs(lx) - (zig - .5) * .034, 0, .0035, .0025) * band(lz, .058, .058, .004) * smooth(.062, .072, y)
        col = blend(col, rgb(0xd8d4c8), laces)
        sole = 1 - smooth(.029, .032, y); col = blend(col, rgb(0xd2cec2), sole)
        col = blend(col, rgb(0x33312d), band(y, .020, .0014, .0012))
        col = blend(col, rgb(0x4a4640), 1 - smooth(.004, .008, y))
        return col
    if mat in ('cap', 'brim'):
        col = grain(base(0x383a36), .09, .05)
        if mat == 'cap':
            a = np.arctan2(x, z)
            col = blend(col, rgb(0x20211f), band(np.abs((a % (math.pi / 3)) - math.pi / 6), 0, .025, .02) * smooth(1.69, 1.70, y) * .7)
            # snap-back opening on the forehead with its strap
            hole = 1 - smooth(.95, 1.05, np.sqrt((x / .040) ** 2 + ((y - 1.690) / .027) ** 2))
            hole *= (z > 0)
            col = blend(col, SKIN * .82 * (1 + .05 * noise(p, .007, 3)[:, None]), hole)
            col = blend(col, rgb(0x2e2119), hole * smooth(1.703, 1.708, y))
            col = blend(col, rgb(0x191a18), band(y, 1.691, .0045, .001) * (z > 0) * band(x, 0, .046, .002))
        return col
    return base(0xff00ff)

def bake():
    img = np.zeros((TEX, TEX, 3)); mask = np.zeros((TEX, TEX), bool)
    for pt in PARTS:
        P = np.array(pt.p); px, pos = [], []
        for f in pt.faces:
            for k in range(1, len(f) - 1):
                ids = [f[0], f[k], f[k + 1]]; a, b, c = pt.tuv[ids]
                x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 2; x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 2
                gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); g = np.stack([gx.ravel() + .5, gy.ravel() + .5], 1)
                den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
                if abs(den) < 1e-9: continue
                l1 = ((b[1] - c[1]) * (g[:, 0] - c[0]) + (c[0] - b[0]) * (g[:, 1] - c[1])) / den
                l2 = ((c[1] - a[1]) * (g[:, 0] - c[0]) + (a[0] - c[0]) * (g[:, 1] - c[1])) / den
                L = np.stack([l1, l2, 1 - l1 - l2], 1)
                edge = max(np.linalg.norm(a - b), np.linalg.norm(b - c), np.linalg.norm(c - a))
                inside = L.min(1) >= -min(.35, 1.6 / max(edge, 1))                    # small bleed over the seam
                if not inside.any(): continue
                px.append(g[inside].astype(int)); pos.append(L[inside] @ P[ids])
        px = np.concatenate(px); pos = np.concatenate(pos)
        keep = (px[:, 0] >= 0) & (px[:, 0] < TEX) & (px[:, 1] >= 0) & (px[:, 1] < TEX); px, pos = px[keep], pos[keep]
        img[px[:, 1], px[:, 0]] = paint(pt.mat, pos, pt.name); mask[px[:, 1], px[:, 0]] = True
    for _ in range(4):                                                              # pad the islands against mip bleeding
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            m = np.roll(mask, (dy, dx), (0, 1)) & ~mask; img[m] = np.roll(img, (dy, dx), (0, 1))[m]; mask |= m
    img[~mask] = (90, 90, 90)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))

# ---- normals ------------------------------------------------------------------------------------------------------------
def normals(pt):
    P = np.array(pt.p); acc = {}
    key = lambda i: tuple(np.round(P[i], 5))
    for f in pt.faces:
        n = sum(np.cross(P[f[k]] - P[f[0]], P[f[k + 1]] - P[f[0]]) for k in range(1, len(f) - 1))
        for i in f: acc.setdefault(key(i), []).append(unit(n))
    out = []
    cache = {}
    for f in pt.faces:
        n = unit(sum(np.cross(P[f[k]] - P[f[0]], P[f[k + 1]] - P[f[0]]) for k in range(1, len(f) - 1)))
        for i in f: cache.setdefault(i, n)
    for i in range(len(P)):
        own = cache.get(i, Y)
        sel = [m for m in acc.get(key(i), []) if np.dot(m, own) > .15] or [own]      # keep hard edges at rims and soles
        out.append(unit(sum(sel)))
    return np.array(out)

# ---- animation ------------------------------------------------------------------------------------------------------------
def q_axis(axis, a): return np.array([*(np.array(axis, float) * math.sin(a / 2)), math.cos(a / 2)])
def q_mul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])
def q_inv(q): return q * np.array([-1, -1, -1, 1])
def q_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
RX = lambda d: q_axis((1, 0, 0), math.radians(d))          # + = hanging limb goes back
RY = lambda d: q_axis((0, 1, 0), math.radians(d))
RZ = lambda d: q_axis((0, 0, 1), math.radians(d))

def arm_pose(side, swing, elbow, out=9.0):
    s = 1 if side == 'Left' else -1
    D = RZ(s * (out - math.degrees(ARM_ANGLE)))             # bring the A-pose arm down beside the body
    return {side + 'UpperArm': q_mul(RX(swing), D), side + 'Forearm': q_mul(q_mul(q_inv(D), RX(-elbow)), D)}

def idle(u):
    b = math.sin(2 * math.pi * u)
    pose = {'Chest': RX(-1.1 * b), 'Head': RX(.8 * b), 'Spine': RY(.6 * math.sin(2 * math.pi * u + 1))}
    for side in ('Left', 'Right'):
        pose.update(arm_pose(side, 1.0 * b, 12, 9.5 + .8 * b))
    return pose
def gait(u, thigh, knee_stance, knee_swing, arm, elbow, lean, twist):
    pose = {}
    for side, ph in (('Left', 0.0), ('Right', .5)):
        a = 2 * math.pi * (u + ph)
        hip = -thigh * math.cos(a)                          # u = 0: left heel strikes in front
        knee = knee_stance * max(0, math.sin(a * 1)) ** 2 + knee_swing * max(0, -math.sin(a)) ** 1.5
        pose[side + 'UpperLeg'] = RX(hip - lean * .4)
        pose[side + 'LowerLeg'] = RX(knee)
        roll = -(hip - lean * .4 + knee)                    # keep the sole near level, toe up at heel strike, push off at the back
        pose[side + 'Foot'] = RX(roll * .85 - 9 * max(0, math.cos(a)) ** 4 + 14 * max(0, -math.cos(a)) ** 4)
        pose.update(arm_pose(side, arm * math.cos(a), elbow + arm * .35 * max(0, -math.cos(a)), 11))
    c = math.cos(2 * math.pi * u)
    pose['Spine'] = q_mul(RX(lean), RY(twist * c)); pose['Chest'] = q_mul(RX(lean * .35), RY(twist * .8 * c))
    pose['Hips'] = RY(-twist * .9 * c); pose['Head'] = q_mul(RX(-lean * .9), RY(-twist * .5 * c))
    return pose
walk = lambda u: gait(u, 27, 14, 58, 24, 18, 3, 5)
run = lambda u: gait(u, 40, 34, 98, 46, 82, 11, 8)
CLIPS = [('Idle_Breathing', 3.2, idle, 16, 0.0), ('Walk_Loop', 1.0, walk, 24, 0.0), ('Run_Loop', .70, run, 24, .045)]

def world(pose, hips_dy=0.0):
    """Forward kinematics: bone -> (rotation matrix, position)."""
    W = {}
    for b in BONES:
        R = q_mat(pose[b]) if b in pose else np.eye(3); par = PARENT[b]
        if par is None: W[b] = (R, POS[b]); continue
        PR, PP = W[par]; t = POS[b] - POS[par] + (V(0, hips_dy, 0) if b == 'Hips' else 0)
        W[b] = (PR @ R, PP + PR @ t)
    return W

def skin_data():
    out = []
    for pt in PARTS:
        J = np.zeros((len(pt.p), 4), np.uint8); Wt = np.zeros((len(pt.p), 4), np.float32)
        for i, p in enumerate(pt.p):
            for k, (b, w) in enumerate(pt.weight(p)): J[i, k] = BONES.index(b); Wt[i, k] = w
        out.append((J, Wt))
    return out

def deform(P, J, Wt, W):
    res = np.zeros_like(P)
    for bi, b in enumerate(BONES):
        w = (Wt * (J == bi)).sum(1)
        if not w.any(): continue
        R, t = W[b]; res += w[:, None] * ((P - POS[b]) @ R.T + t)
    return res

def clip_keys(dur, fn, count, flight):
    """Sample a clip and lift / lower the hips so the lowest shoe point stays on the ground."""
    shoes = [(np.array(pt.p), *SKIN_W[i]) for i, pt in enumerate(PARTS) if pt.mat == 'shoe']
    keys = []
    for k in range(count + 1):
        u = (k % count) / count; pose = fn(u); W = world(pose)
        low = min(deform(P, J, Wt, W)[:, 1].min() for P, J, Wt in shoes)
        keys.append((dur * k / count, pose, -low + flight * math.sin(2 * math.pi * u) ** 2))
    return keys

SKIN_W = skin_data()

# ---- export ----------------------------------------------------------------------------------------------------------------
def flatten():
    P, N, UV, J, Wt, T = [], [], [], [], [], []; off = 0
    for i, pt in enumerate(PARTS):
        P.append(np.array(pt.p)); N.append(normals(pt)); UV.append(pt.tuv / TEX); J.append(SKIN_W[i][0]); Wt.append(SKIN_W[i][1])
        for f in pt.faces:
            for k in range(1, len(f) - 1): T.append((off + f[0], off + f[k], off + f[k + 1]))
        off += len(pt.p)
    return [np.concatenate(a) for a in (P, N, UV, J, Wt)] + [np.array(T, np.uint16)]

# NPC copy of the same model: one mesh per recolourable region, so each pedestrian can be dressed differently.
OUT_NPC = os.path.join(ROOT, 'assets/characters/npc.glb')
GROUPS = ['body', 'arms', 'shirt', 'jeans', 'shoes', 'cap']
def group_of(pt):
    if pt.mat == 'skin' and pt.name.endswith('_arm'): return 'arms'
    return {'skin': 'body', 'head': 'body', 'ear': 'body', 'shirt': 'shirt', 'collar': 'shirt', 'jeans': 'jeans',
            'shoe': 'shoes', 'cap': 'cap', 'brim': 'cap'}[pt.mat]

def write_glb(png, out=OUT_GLB, groups=None):
    P, N, UV, J, Wt, T = flatten()
    blob = bytearray(); views, accs = [], []
    def view(data, target=None):
        while len(blob) % 4: blob.append(0)
        v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)}
        if target: v['target'] = target
        views.append(v); blob.extend(data); return len(views) - 1
    def acc(arr, ctype, typ, target=None, minmax=False):
        dt = {5126: '<f4', 5121: 'u1', 5123: '<u2'}[ctype]
        a = {'bufferView': view(np.ascontiguousarray(arr, dt).tobytes(), target), 'componentType': ctype, 'count': len(arr), 'type': typ}
        if minmax:
            m = np.atleast_2d(np.asarray(arr, dt).T).T
            a['min'] = [float(v) for v in m.min(0)]; a['max'] = [float(v) for v in m.max(0)]
        accs.append(a); return len(accs) - 1
    if groups:
        owner = np.concatenate([np.full(len(pt.p), groups.index(group_of(pt))) for pt in PARTS])
        meshes = []
        for gi, name in enumerate(groups):                      # each region gets its own compact vertex buffers
            tri = T[owner[T[:, 0]] == gi]; used = np.unique(tri)
            remap = np.zeros(len(P), np.uint16); remap[used] = np.arange(len(used))
            a = {'POSITION': acc(P[used], 5126, 'VEC3', 34962, True), 'NORMAL': acc(N[used], 5126, 'VEC3', 34962),
                 'TEXCOORD_0': acc(UV[used], 5126, 'VEC2', 34962), 'JOINTS_0': acc(J[used], 5121, 'VEC4', 34962),
                 'WEIGHTS_0': acc(Wt[used], 5126, 'VEC4', 34962)}
            meshes.append({'name': name, 'primitives': [{'attributes': a, 'indices': acc(remap[tri].reshape(-1), 5123, 'SCALAR', 34963), 'material': 0}]})
    else:
        attrs = {'POSITION': acc(P, 5126, 'VEC3', 34962, True), 'NORMAL': acc(N, 5126, 'VEC3', 34962), 'TEXCOORD_0': acc(UV, 5126, 'VEC2', 34962),
                 'JOINTS_0': acc(J, 5121, 'VEC4', 34962), 'WEIGHTS_0': acc(Wt, 5126, 'VEC4', 34962)}
        indices = acc(T.reshape(-1), 5123, 'SCALAR', 34963)
    ibm = []
    for b in BONES:
        m = np.eye(4); m[:3, 3] = -POS[b]; ibm.append(m.T.reshape(-1))
    ibm = acc(np.array(ibm), 5126, 'MAT4')
    names = groups or ['hero_mesh']
    first = 1 + len(names)                                      # nodes: 0 = world, then the meshes, then the bones
    nodes = [{'name': 'world', 'children': list(range(1, first + 1))}] + [{'name': n, 'mesh': i, 'skin': 0} for i, n in enumerate(names)]
    for b in BONES:
        par = PARENT[b]; nd = {'name': b, 'translation': [float(v) for v in POS[b] - (POS[par] if par else 0)]}
        kids = [first + i for i, c in enumerate(BONES) if PARENT[c] == b]
        if kids: nd['children'] = kids
        nodes.append(nd)
    anims = []
    for name, dur, fn, count, flight in CLIPS:
        keys = clip_keys(dur, fn, count, flight)
        times = acc(np.array([k[0] for k in keys]), 5126, 'SCALAR', minmax=True)
        samplers, channels = [], []
        def channel(bone_name, path, data, typ):
            samplers.append({'input': times, 'output': acc(data, 5126, typ), 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': first + BONES.index(bone_name), 'path': path}})
        for b in BONES:                                        # every clip drives every animated bone, so cross-fades are clean
            if b in ('Root', 'Neck') or b.endswith('Shoulder') or b.endswith('Hand'): continue
            channel(b, 'rotation', np.array([k[1].get(b, q_axis((1, 0, 0), 0)) for k in keys]), 'VEC4')
        channel('Hips', 'translation', np.array([POS['Hips'] - POS['Root'] + V(0, k[2], 0) for k in keys]), 'VEC3')
        anims.append({'name': name, 'samplers': samplers, 'channels': channels})
    image_view = view(png)
    gl = {'asset': {'version': '2.0', 'generator': 'tools/build_hero.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes,
          'meshes': meshes if groups else [{'name': 'hero', 'primitives': [{'attributes': attrs, 'indices': indices, 'material': 0}]}],
          'skins': [{'name': 'Humanoid_Rig', 'skeleton': first, 'joints': [first + i for i in range(len(BONES))], 'inverseBindMatrices': ibm}],
          'materials': [{'name': 'hero', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': .9}}],
          'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
          'images': [{'bufferView': image_view, 'mimeType': 'image/png'}],
          'animations': anims, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}
    while len(blob) % 4: blob.append(0)
    gl['buffers'][0]['byteLength'] = len(blob)
    js = json.dumps(gl, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    with open(out, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)

def write_obj(img):
    img.save(OUT_OBJ[:-4] + '.png')
    with open(OUT_OBJ[:-4] + '.mtl', 'w') as f: f.write('newmtl hero\nKd 1 1 1\nmap_Kd hero.png\n')
    with open(OUT_OBJ, 'w') as f:
        f.write('mtllib hero.mtl\n'); vo = to = 0
        for pt in PARTS:
            f.write('o %s\nusemtl hero\ns 1\n' % pt.name)
            # weld identical positions so the parts are clean, editable meshes in a 3D editor
            ids, uniq = [], {}
            for p in pt.p:
                k = tuple(np.round(p, 5))
                if k not in uniq: uniq[k] = len(uniq); f.write('v %.5f %.5f %.5f\n' % k)
                ids.append(uniq[k])
            for u, v in pt.tuv / TEX: f.write('vt %.5f %.5f\n' % (u, 1 - v))
            for face in pt.faces:
                if len({ids[i] for i in face}) == len(face):
                    f.write('f ' + ' '.join('%d/%d' % (vo + ids[i] + 1, to + i + 1) for i in face) + '\n')
            vo += len(uniq); to += len(pt.p)

if __name__ == '__main__':
    os.makedirs(os.path.dirname(OUT_OBJ), exist_ok=True)
    img = bake(); buf = io.BytesIO(); img.save(buf, 'PNG', optimize=True)
    write_glb(buf.getvalue()); write_glb(buf.getvalue(), OUT_NPC, GROUPS); write_obj(img)
    allp = np.concatenate([np.array(p.p) for p in PARTS])
    faces = [f for p in PARTS for f in p.faces]
    print('quads %d, triangle faces %d, triangles in game %d, vertices %d' % (sum(len(f) == 4 for f in faces), sum(len(f) == 3 for f in faces), sum(p.tris() for p in PARTS), len(allp)))
    print('height %.3f, feet %.3f, glb %d KB' % (allp[:, 1].max(), allp[:, 1].min(), os.path.getsize(OUT_GLB) // 1024))

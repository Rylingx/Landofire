#!/usr/bin/env python3
"""Fixes three problems of assets/characters/source/player_original.glb and writes assets/characters/player.glb.

  1. Boots: the soles pointed backwards (toe towards +Y while the face looks towards -Y). Each boot is turned 180 degrees
     about its own vertical axis, which keeps the triangle winding.
  2. Arms: the skeleton is bound in a T-pose but the clips were authored for arms that hang down, so the arms stayed
     stretched out sideways while walking. Every UpperArm key is pre-multiplied by a 90 degree "lower the arm" rotation,
     so the clip's swing now happens in front/behind the body.
  3. Elbows: the forearm keys rotated about the arm's own axis (a twist, so no visible bend). They are re-expressed as a
     forward elbow bend about the body's side-to-side axis.
  4. Lapels: the two jacket lapels were skinned to the upper arms, so they flew up beside the head once the arms swung.
     They are re-bound to the Chest bone.

Usage:  python3 tools/fix_character_glb.py [in.glb] [out.glb]      (standard library only)
"""
import json, math, struct, sys

SRC = sys.argv[1] if len(sys.argv) > 1 else 'assets/characters/source/player_original.glb'
DST = sys.argv[2] if len(sys.argv) > 2 else 'assets/characters/player.glb'

data = bytearray(open(SRC, 'rb').read())
off, chunks = 12, []
while off < len(data):
    n, t = struct.unpack('<II', data[off:off + 8]); chunks.append((off + 8, n)); off += 8 + n
(jo, jl), (bo, bl) = chunks
gl = json.loads(bytes(data[jo:jo + jl]).rstrip(b' \x00'))
nodes = gl['nodes']; name_of = {i: n['name'] for i, n in enumerate(nodes)}

def span(acc):
    a = gl['accessors'][acc]; bv = gl['bufferViews'][a['bufferView']]
    assert a['componentType'] == 5126 and 'byteStride' not in bv
    return bo + bv.get('byteOffset', 0) + a.get('byteOffset', 0), a['count'], {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
def read(acc):
    o, n, k = span(acc); v = struct.unpack('<%df' % (n * k), data[o:o + 4 * n * k]); return [list(v[i * k:(i + 1) * k]) for i in range(n)]
def write(acc, rows):
    o, n, k = span(acc); flat = [x for r in rows for x in r]; data[o:o + 4 * n * k] = struct.pack('<%df' % (n * k), *flat)

# ---- quaternion helpers (x, y, z, w) -----------------------------------------------------------
def mul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
def inv(q): return [-q[0], -q[1], -q[2], q[3]]
def axis_angle(axis, ang): s = math.sin(ang / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, math.cos(ang / 2)]

# ---- 1. boots ------------------------------------------------------------------------------------
for mesh_name in ('left_boot', 'right_boot'):
    node = next(n for n in nodes if n.get('name') == mesh_name)
    acc = gl['meshes'][node['mesh']]['primitives'][0]['attributes']['POSITION']
    pts = read(acc); cx = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2
    pts = [[2 * cx - p[0], -p[1], p[2]] for p in pts]
    write(acc, pts)
    gl['accessors'][acc]['min'] = [min(p[i] for p in pts) for i in range(3)]
    gl['accessors'][acc]['max'] = [max(p[i] for p in pts) for i in range(3)]

# ---- 2 + 3. arms ---------------------------------------------------------------------------------
DOWN = {'Left': axis_angle([0, 1, 0], -math.pi / 2), 'Right': axis_angle([0, 1, 0], math.pi / 2)}   # arm along -X / +X turned to hang along -Z
for anim in gl['animations']:
    for ch in anim['channels']:
        if ch['target']['path'] != 'rotation': continue
        bone = name_of[ch['target']['node']]; side = 'Left' if bone.startswith('Left') else 'Right' if bone.startswith('Right') else None
        if side is None: continue
        out_acc = anim['samplers'][ch['sampler']]['output']; q = read(out_acc)
        if bone.endswith('UpperArm'):
            q = [mul(k, DOWN[side]) for k in q]                                      # lower the arm first, then swing about the body's X axis
        elif bone.endswith('Forearm'):
            q = [mul(mul(inv(DOWN[side]), axis_angle([1, 0, 0], -abs(2 * math.atan2(k[0], k[3])))), DOWN[side]) for k in q]   # forward elbow bend
        else: continue
        write(out_acc, q)

# ---- 4. lapels ------------------------------------------------------------------------------------
joints = [name_of[x] for x in gl['skins'][0]['joints']]; chest = joints.index('Chest')
for mesh_name, arm in (('lapel_-1', 'LeftUpperArm'), ('lapel_1', 'RightUpperArm')):
    node = next(n for n in nodes if n.get('name') == mesh_name)
    acc = gl['meshes'][node['mesh']]['primitives'][0]['attributes']['JOINTS_0']
    a = gl['accessors'][acc]; bv = gl['bufferViews'][a['bufferView']]
    assert a['componentType'] == 5121 and a['type'] == 'VEC4'
    o = bo + bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    for i in range(a['count']):
        for k in range(4):
            if data[o + 4 * i + k] == joints.index(arm): data[o + 4 * i + k] = chest

js = json.dumps(gl, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
out = bytearray(data[:12]) + struct.pack('<II', len(js), 0x4E4F534A) + js + bytes(data[bo - 8:bo + bl])
struct.pack_into('<I', out, 8, len(out))
open(DST, 'wb').write(out)
print('written', DST, len(out), 'bytes')

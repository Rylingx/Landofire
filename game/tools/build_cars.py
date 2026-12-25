#!/usr/bin/env python3
"""Builds assets/vehicles/{sedan,taxi,hatch,suv,van}.glb (original, brand-less designs). Needs numpy."""
import json, struct, os, numpy as np
from math import sin, cos, pi, sqrt
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'vehicles')
LIMIT = 25000
# name: colour, metallic, roughness, emissive, alpha
MATS = {'paint': ((.55,.56,.58),.45,.28), 'glass': ((.02,.035,.05),.3,.05,None,.72), 'dark': ((.012,.012,.014),0,.75),
  'rubber': ((.015,.015,.016),0,.92), 'chrome': ((.72,.74,.77),1,.18), 'alloy': ((.45,.47,.5),.85,.32),
  'seat': ((.05,.045,.042),0,.9), 'plate': ((.8,.8,.76),0,.5), 'amber': ((.9,.35,.02),0,.25),
  'redlens': ((.25,.008,.008),.1,.15), 'lens': ((.55,.6,.65),.6,.08), 'sign': ((.95,.75,.05),0,.4,(.5,.38,.02)),
  'headlamp': ((1,.95,.8),0,.2,(1,.93,.72)), 'brakelamp': ((.8,.05,.03),0,.3,(1,.06,.03))}

class Mesh:
    def __init__(s): s.d = {}
    def tri(s, m, p, n=None):
        p = np.array(p, float)
        f = np.cross(p[1]-p[0], p[2]-p[0]); l = np.linalg.norm(f)
        if l < 1e-9: return
        s.d.setdefault(m, []).append((p, np.array(n) if n is not None else np.tile(f/l, (3,1))))
    def out(s, m, p, c):                      # triangle facing away from point c
        p = np.array(p, float)
        if np.dot(np.cross(p[1]-p[0], p[2]-p[0]), p.mean(0)-c) < 0: p = p[[0,2,1]]
        s.tri(m, p)
    def quad(s, m, a, b, c, d, ref): s.out(m,(a,b,c),ref); s.out(m,(a,c,d),ref)
    def hexa(s, m, v):                        # 8 corners: bottom 0-3, top 4-7
        c = np.mean(v, 0)
        for f in ((0,1,2,3),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)): s.quad(m,*[v[i] for i in f], c)
    def box(s, m, x, y, z, w, h, d):
        a, b, e = w/2, h/2, d/2
        s.hexa(m, [(x+i*a, y+j*b, z+k*e) for j in (-1,1) for i,k in ((-1,-1),(1,-1),(1,1),(-1,1))])
    def blob(s, m, c, r, nu=12, nv=8, power=.6):   # rounded-box ellipsoid with smooth normals
        nu, nv = max(8, int(nu*.8)), max(6, int(nv*.8))
        f = lambda v: np.sign(v)*abs(v)**power
        def P(i,j):
            a, b = 2*pi*i/nu, -pi/2 + pi*j/nv
            return np.array(c) + np.array(r)*(f(cos(b))*f(cos(a)), f(sin(b)), f(cos(b))*f(sin(a)))
        for i in range(nu):
            for j in range(nv):
                q = [P(i,j), P(i,j+1), P(i+1,j+1), P(i+1,j)]
                for t in ((0,1,2),(0,2,3)):
                    p = [q[k] for k in t]; n = [(v-c)/np.array(r)**2 for v in p]
                    s.tri(m, p, [v/(np.linalg.norm(v)+1e-12) for v in n])
    def lathe(s, m, prof, c=(0,0,0), seg=40, side=1):   # profile [(x, radius)] around the X axis
        P = lambda k,a: np.array((c[0]+side*prof[k][0], c[1]+prof[k][1]*cos(a), c[2]+prof[k][1]*sin(a)))
        for k in range(len(prof)-1):
            for i in range(seg):
                a, b = 2*pi*i/seg, 2*pi*(i+1)/seg
                for t in ((P(k,a),P(k+1,a),P(k+1,b)), (P(k,a),P(k+1,b),P(k,b))):
                    s.tri(m, t if side > 0 else (t[0],t[2],t[1]))
    @property
    def count(s): return sum(len(v) for v in s.d.values())

# side profiles: (z, value). belt = hood/deck/window line, roof = top of the cabin
CARS = {
 'sedan': dict(L=4.5,W=1.85,R=.33,axles=(1.38,-1.36), bot=.24,
   belt=[(-2.25,.86),(-2.1,1.0),(-1.45,1.04),(0,.98),(.85,.95),(1.7,.84),(2.1,.74),(2.25,.62)],
   roof=[(-1.55,1.04),(-.8,1.42),(-.2,1.47),(.3,1.42),(1.05,.93)], pillars=[(-1.6,-.92),(-.12,-.02),(.62,.7)], doors=(.72,-.07,-.92)),
 'hatch': dict(L=3.9,W=1.75,R=.31,axles=(1.2,-1.2), bot=.23,
   belt=[(-1.95,.95),(-1.8,1.04),(0,.98),(.75,.95),(1.6,.82),(1.95,.63)],
   roof=[(-1.93,.97),(-1.6,1.45),(-.5,1.52),(.15,1.47),(.95,.93)], pillars=[(-1.65,-1.25),(-.2,-.1),(.52,.6)], doors=(.62,-.15,-1.05)),
 'suv': dict(L=4.8,W=1.95,R=.39,axles=(1.48,-1.42), bot=.34,
   belt=[(-2.4,1.1),(-2.25,1.18),(0,1.13),(.95,1.1),(1.95,1.02),(2.3,.9),(2.4,.76)],
   roof=[(-2.36,1.14),(-2.05,1.78),(-.3,1.84),(.35,1.77),(1.12,1.08)], pillars=[(-2.1,-1.72),(-1.0,-.9),(-.05,.05),(.72,.8)], doors=(.82,0,-.95)),
 'van': dict(L=5.5,W=2.0,R=.36,axles=(1.85,-1.6), bot=.33,
   belt=[(-2.75,1.2),(0,1.2),(1.7,1.16),(2.3,1.05),(2.65,.92),(2.75,.75)],
   roof=[(-2.74,2.2),(-2.6,2.32),(1.0,2.32),(1.35,2.18),(2.32,1.08)], pillars=[(-2.8,.55),(1.28,1.38)], doors=(2.0,.55,-.75)),
}
CARS['taxi'] = dict(CARS['sedan'])

def body(c, g):
    hl, hw = c['L']/2, c['W']/2
    belt = lambda z: float(np.interp(z, *zip(*c['belt'])))
    def roof(z):
        rz, ry = zip(*c['roof']); return max(belt(z), float(np.interp(z, rz, ry))) if rz[0] <= z <= rz[-1] else belt(z)
    def width(z):
        e = max(0, (abs(z)-(hl-.55))/.55); return hw*(1-.16*e*e)
    def arch(z):
        y = 0
        for a in c['axles']:
            r = c['R']+.065
            if abs(z-a) < r: y = max(y, c['R']+sqrt(r*r-(z-a)**2))
        return y
    def ring(z):
        w, t, r = width(z), belt(z), roof(z)
        b = c['bot'] + .14*max(0,(abs(z)-(hl-.3))/.3)
        A = arch(z); low = lambda y: max(y, A)
        m = lambda f: low(b+(t-b)*f)
        s = min(1, (r-t)/.3); mix = lambda h, k: (h*(1-s)+k*s)*w
        h = r-t
        pts = [(0,b), (.6*w,b), (.61*w,low(b)), (.9*w,low(b+.01)), (.97*w,low(b+.06)), (.99*w,m(.2)), (w,m(.45)),
               (.985*w,m(.62)), (w,m(.72)), (.98*w,low(t-.07)), (.95*w,t-.015), (.9*w,t),
               (mix(.82,.87), t+.012+h*.04), (mix(.72,.81), t+.02+h*.5), (mix(.62,.74), t+.025+h*.91),
               (mix(.52,.66), t+.032+h*.98), (mix(.35,.45), t+.04+h), (mix(.17,.22), t+.045+h*1.005), (0, t+.047+h*1.008)]
        return [np.array((x,y,z)) for x,y in pts]
    zs = set(np.linspace(-hl, hl, 56))
    for a,b in c['pillars']: zs |= {a, b}
    for a in c['axles']:
        r = c['R']+.065; zs |= {a+r*cos(q) for q in np.linspace(0, pi, 11)}
    zs = sorted(z for z in zs if -hl <= z <= hl)
    R = np.array([ring(z) for z in zs]); nz, np_ = R.shape[:2]
    N = np.zeros_like(R)
    for i in range(nz):
        for j in range(np_):
            du = R[min(i+1,nz-1),j]-R[max(i-1,0),j]; dv = R[i,min(j+1,np_-1)]-R[i,max(j-1,0)]
            n = np.cross(dv, du); N[i,j] = n/(np.linalg.norm(n)+1e-12)
    if N[nz//2,-1,1] < 0: N = -N
    mirror = np.array((-1,1,1))
    for i in range(nz-1):
        z = (zs[i]+zs[i+1])/2; h = roof(z)-belt(z)
        pillar = any(a < z < b for a,b in c['pillars'])
        flat = abs(roof(zs[i+1])-roof(zs[i])) < .22*(zs[i+1]-zs[i])     # roof panel
        for j in range(np_-1):
            m = 'paint'
            if j < 3 or (j < 5 and arch(z) > 0): m = 'dark'
            elif h > .1 and j in (12,13) and not pillar: m = 'glass'
            elif h > .03 and j >= 15 and not flat: m = 'glass'
            for t in (((i,j),(i+1,j),(i+1,j+1)), ((i,j),(i+1,j+1),(i,j+1))):
                p = [R[k] for k in t]; n = [N[k] for k in t]
                for flip in (False, True):
                    q = [v*mirror for v in p] if flip else p; nn = [v*mirror for v in n] if flip else n
                    f = np.cross(q[1]-q[0], q[2]-q[0])
                    o = (0,1,2) if np.dot(f, sum(nn)) >= 0 else (0,2,1)
                    g.tri(m, [q[k] for k in o], [nn[k] for k in o])
    for i, d in ((0,-1), (nz-1,1)):                                     # nose and tail caps
        loop = list(R[i]) + [v*mirror for v in R[i][::-1][1:-1]]
        cen = np.mean(loop, 0)
        for k in range(len(loop)):
            p = [cen, loop[k], loop[(k+1)%len(loop)]]
            if np.cross(p[1]-p[0], p[2]-p[0])[2]*d < 0: p = [p[0], p[2], p[1]]
            g.tri('paint', p)
    return ring, belt, roof, width

def strip(g, m, ring, pts, th=.006):       # thin line lying on the body side; pts = [(z, y)]
    def at(z, y):
        r = ring(z)[4:12]
        return float(np.interp(y, [v[1] for v in r], [v[0] for v in r]))
    for (z0,y0),(z1,y1) in zip(pts, pts[1:]):
        for k in range(3):
            a = np.array((z0,y0)); b = np.array((z1,y1)); p = a+(b-a)*k/3; q = a+(b-a)*(k+1)/3
            d = (q-p)/(np.linalg.norm(q-p)+1e-9); o = np.array((-d[1], d[0]))*th
            for s in (-1,1):
                v = [(s*(at(z,y)+.009), y, z) for z,y in (p-o, q-o, q+o, p+o)]
                g.quad(m, *v, np.array((0, (p[1]+q[1])/2, (p[0]+q[0])/2)))

def details(kind, c, g, head, brake):
    ring, belt, roof, width = body(c, g)
    L, hl, b, R = c['L'], c['L']/2, c['bot'], c['R']
    front, back, w = hl, -hl, width(hl)
    ly = belt(hl)-.02
    for s in (-1,1):
        g.blob('dark', (s*.67*w, ly, front-.005), (.21,.085,.05))
        head.blob('headlamp', (s*.72*w, ly+.01, front+.03), (.11,.045,.035))
        g.blob('lens', (s*.52*w, ly-.005, front+.035), (.055,.05,.028), 16, 10, 1)
        g.blob('amber', (s*.83*w, ly-.04, front+.018), (.045,.022,.025))
        g.blob('dark', (s*.66*w, b+.22, front+.005), (.14,.06,.035))
        g.blob('lens', (s*.66*w, b+.22, front+.035), (.045,.035,.015), 12, 8, 1)
        ty = belt(-hl)-(.12 if kind != 'van' else .1); tx = s*.74*width(-hl)
        if kind == 'van': g.blob('redlens', (tx*1.1, 1.3, back), (.07,.32,.045))
        else: g.blob('redlens', (tx, ty, back-.005), (.19,.085,.045))
        brake.blob('brakelamp', (tx if kind!='van' else tx*1.1, ty if kind!='van' else 1.3, back-.042), (.13 if kind!='van' else .045, .028 if kind!='van' else .2, .015))
        # mirrors, handles, sill trim, arch flares, exhaust
        mz = c['doors'][0]-.02; mx = s*(width(mz)+.11); my = belt(mz)+.1
        g.box('dark', s*(width(mz)-.02), my-.045, mz, .22, .035, .07)
        g.blob('paint', (mx, my, mz), (.1,.075,.065), 18, 10)
        g.blob('lens', (mx, my, mz-.058), (.082,.058,.012))
        g.blob('amber', (mx+s*.07, my, mz+.04), (.035,.012,.02), 10, 6)
        for z in c['doors'][1:]:
            hz = z+.17; y = belt(hz)-.13
            g.blob('chrome', (s*(width(hz)*.992), y, hz), (.022,.02,.085), 12, 8)
        g.blob('dark', (s*(c["W"]/2-.06), b+.06, sum(c['axles'])/2), (.07,.065,(c['axles'][0]-c['axles'][1])/2-R-.06), 12, 8, .25)
        for a in c['axles']:
            q = np.linspace(.08, pi-.08, 29)
            for u,v in zip(q, q[1:]):
                pt = lambda t, r, dx: (s*(width(a+r*cos(t))+dx), R+r*sin(t), a+r*cos(t))
                ref = np.array((0, R, a))
                g.quad('dark', pt(u,R+.06,.012), pt(v,R+.06,.012), pt(v,R+.115,.008), pt(u,R+.115,.008), ref)
                g.quad('dark', pt(u,R+.06,-.06), pt(v,R+.06,-.06), pt(v,R+.06,.012), pt(u,R+.06,.012), np.array((0,R+2,a)))
        g.blob('chrome', (s*.55*width(-hl), b+.14, back-.01), (.075,.045,.06), 18, 8, .9)
        g.blob('dark', (s*.55*width(-hl), b+.14, back-.072), (.052,.03,.004), 14, 6, .9)
    # shut lines, window trim, waist crease
    for z in c['doors']:
        strip(g, 'dark', ring, [(z, b+.14), (z, belt(z)-.02)])
    d = c['doors']
    strip(g, 'dark', ring, [(d[-1], b+.14), (d[0], b+.14)])
    a0, a1 = c['axles'][1]+R+.14, c['axles'][0]-R-.14
    strip(g, 'chrome' if kind != 'van' else 'dark', ring, [(z, belt(z)-.005) for z in np.linspace(c['roof'][0][0]+.15, c['roof'][-1][0]-.1, 9)], .011)
    strip(g, 'dark', ring, [(a0, b+.2), (a1, b+.2)], .028)
    if kind == 'van': strip(g, 'dark', ring, [(-2.3,1.27), (.45,1.27)], .018)
    # grille, bumper lips, plates
    gw = {'suv':.82,'van':.78,'hatch':.54}.get(kind,.64); gy = ly-.07 if kind!='suv' else ly-.02
    g.blob('dark', (0, gy-.04, front), (gw/2+.03,.11,.035), 24, 8, .3)
    for i in range(5): g.box('chrome', 0, gy-.11+i*.035, front+.038, gw-.04*(4-i) if kind!='suv' else gw, .01, .012)
    if kind == 'suv':
        for i in range(-4,5): g.box('chrome', i*.08, gy-.04, front+.042, .012, .15, .012)
    g.blob('dark', (0, b+.17, front-.02), (.42*width(hl),.075,.06), 24, 8, .3)
    for i in range(3): g.box('alloy', 0, b+.14+i*.03, front+.041, .6*width(hl), .007, .008)
    for z, s in ((front,1), (back,-1)):
        g.blob('dark', (0, b+.09, z-s*.06), (width(hl)*.96,.055,.09), 28, 8, .35)
        py = gy-.22 if s > 0 else belt(-hl)-.26
        g.box('plate', 0, py, z+s*.045, .5, .12, .012)
        for i in range(7): g.box('dark', -.18+i*.06, py, z+s*.053, .03, .065, .004)
    # wipers, third brake light, antenna
    wz = c['roof'][-1][0]
    for x in (-.32,.25):
        g.hexa('dark', [(x+dx, belt(wz-dz)+.06+dy+(roof(wz-dz)-belt(wz-dz)), wz-dz+dz2) for dy in (0,.015) for dx,dz,dz2 in ((0,.02,0),(.46,.12,0),(.46,.12,.02),(0,.02,.02))])
    rz = c['roof'][1][0]+.12
    g.blob('redlens', (0, roof(rz)+.05, rz), (.13,.018,.025))
    g.blob('dark', (0, roof(rz+.3)+.09, rz+.3), (.022,.05,.12), 12, 8)
    # interior, seen through the glass
    sz = c['doors'][0]-.55
    for x in (-.38,.38):
        for z in [sz] + ([] if kind=='van' else [sz-.95]):
            y = belt(z)
            g.blob('seat', (x, y-.02, z-.08), (.22,.27,.075), 16, 10, .5)
            g.blob('seat', (x, y+.3, z-.12), (.11,.085,.055), 14, 8, .7)
    g.blob('seat', (0, belt(wz)-.04, wz-.24), (width(0)*.78,.07,.14), 20, 8, .35)
    P = lambda t, r: np.array((.38+r*cos(t), belt(sz)+.02+r*sin(t), sz+.42-.3*r*sin(t)))
    for i in range(24):
        u, v = 2*pi*i/24, 2*pi*(i+1)/24
        g.quad('dark', P(u,.14), P(v,.14), P(v,.17), P(u,.17), np.array((.38, belt(sz), sz+3)))
    if kind == 'suv':
        for x in (-.62,.62):
            g.blob('chrome', (x, 1.94, -.95), (.028,.025,1.0), 12, 8, .5)
            for z in (-1.75,-.95,-.15): g.box('dark', x, 1.89, z, .05, .09, .09)
    if kind == 'taxi':
        y = roof(-.25)+.14
        g.box('dark', 0, y-.075, -.25, .62, .03, .22); g.blob('sign', (0, y+.01, -.25), (.29,.085,.1), 24, 10, .25)
        for s in (-1,1):
            for i in range(22):
                for j in range(2):
                    z = a0+(a1-a0)*(i+.5)/22; y = belt(z)-.25+j*.055
                    if (i+j)%2 == 0: strip(g, 'dark', ring, [(z-(a1-a0)/44, y), (z+(a1-a0)/44, y)], .027)


def wheel(R, side):
    g = Mesh(); r = R*.68; L = lambda m,p,**k: g.lathe(m, p, side=side, **k)
    L('rubber', [(-.115,r),(-.12,R-.075),(-.108,R-.025),(-.08,R),(-.045,R),(-.04,R-.012),(-.028,R-.012),(-.023,R),(.023,R),(.028,R-.012),(.04,R-.012),(.045,R),(.08,R),(.108,R-.025),(.12,R-.075),(.115,r)], seg=28)
    L('alloy', [(.112,r),(.128,r-.006),(.126,r-.022),(.105,r-.028),(-.08,r-.035),(-.11,r)], seg=28)
    L('dark', [(.01,r-.034),(.005,0)], seg=28)
    L('chrome', [(.025,r*.72),(.045,r*.7),(.045,r*.35),(.03,r*.33)], seg=28)
    L('alloy', [(.05,.075),(.108,.068),(.118,.045),(.12,0)], seg=28)
    g.box('redlens' if R > .35 else 'dark', side*.058, r*.52, -r*.15, .035, .11, .075)
    for i in range(5):
        a = 2*pi*i/5
        for d in (-.13,.13):
            P = lambda x, rad, ang: (side*x, rad*cos(ang), rad*sin(ang))
            e = a+d*1.5
            g.hexa('alloy', [P(x, rad, ang+o) for x0,x1 in ((.07,.09),(.1,.118)) for x,rad,ang,o in
                ((x0,.06,a+d*.6,-.14),(x0,.06,a+d*.6,.14),(x1-.008,r-.025,e,-.035),(x1-.008,r-.025,e,.035))])
        g.blob('chrome', (side*.122, .045*cos(a+.63), .045*sin(a+.63)), (.009,.011,.011), 8, 6, 1)
    return g

def write(path, nodes):
    bin_, views, acc, meshes, jn = bytearray(), [], [], [], []
    names = list(MATS)
    for name, mesh, t in nodes:
        prims = []
        for m, tris in mesh.d.items():
            at = {}
            for key, idx in (('POSITION',0), ('NORMAL',1)):
                a = np.concatenate([x[idx] for x in tris]).astype('<f4')
                views.append({'buffer':0,'byteOffset':len(bin_),'byteLength':a.nbytes,'target':34962}); bin_.extend(a.tobytes())
                acc.append({'bufferView':len(views)-1,'componentType':5126,'count':len(a),'type':'VEC3','min':a.min(0).tolist(),'max':a.max(0).tolist()})
                at[key] = len(acc)-1
            prims.append({'attributes':at,'material':names.index(m)})
        meshes.append({'primitives':prims}); jn.append({'name':name,'mesh':len(meshes)-1,'translation':list(t)})
    mats = []
    for k,v in MATS.items():
        col, met, rough, em, al = (list(v)+[None,None])[:5]
        o = {'name':k,'pbrMetallicRoughness':{'baseColorFactor':[*col, al or 1],'metallicFactor':met,'roughnessFactor':rough}}
        if em: o['emissiveFactor'] = list(em)
        if al: o['alphaMode'] = 'BLEND'
        if k == 'dark': o['doubleSided'] = True
        mats.append(o)
    j = json.dumps({'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':list(range(len(jn)))}],'nodes':jn,'meshes':meshes,'materials':mats,'accessors':acc,'bufferViews':views,'buffers':[{'byteLength':len(bin_)}]}, separators=(',',':')).encode()
    j += b' '*(-len(j)%4)
    with open(path,'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28+len(j)+len(bin_)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(bin_), b'BIN\0') + bytes(bin_))

for kind, c in CARS.items():
    g, head, brake = Mesh(), Mesh(), Mesh()
    details(kind, c, g, head, brake)
    nodes = [('body', g, (0,0,0))]
    for tag, x, z in (('fl',1,0),('fr',-1,0),('rl',1,1),('rr',-1,1)):
        nodes.append(('wheel_'+tag, wheel(c['R'], x), (x*(c['W']/2-.135), c['R'], c['axles'][z])))
    nodes += [('head', head, (0,0,0)), ('brake', brake, (0,0,0))]
    total = sum(m.count for _,m,_ in nodes)
    assert total < LIMIT, (kind, total)
    write(os.path.join(OUT, kind+'.glb'), nodes)
    print(kind, total, 'triangles')

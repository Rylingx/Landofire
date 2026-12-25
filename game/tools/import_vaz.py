#!/usr/bin/env python3
"""Sketchfab 'Lada 2107' by Aslan (CC BY 4.0) -> assets/vehicles/vaz.glb, under 25k triangles. Usage: import_vaz.py source.glb"""
import json, struct, sys, heapq, numpy as np
d = open(sys.argv[1],'rb').read(); n = struct.unpack('<I',d[12:16])[0]; J = json.loads(d[20:20+n]); B = d[28+n:]
def read(i):
    a=J['accessors'][i]; v=J['bufferViews'][a['bufferView']]
    t={5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1'}[a['componentType']]; k={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]
    off=v.get('byteOffset',0)+a.get('byteOffset',0); size=np.dtype(t).itemsize*k; st=v.get('byteStride',size)
    raw=b''.join(B[off+r*st:off+r*st+size] for r in range(a['count']))
    return np.frombuffer(raw,t).reshape(a['count'],k)

def simplify(P, F, target):
    """quadric edge collapse onto an existing end point; P welded positions, F faces -> (kept face ids, faces)"""
    F=F.copy(); alive=np.ones(len(F),bool); Q=np.zeros((len(P),4,4)); vf=[set() for _ in P]; edges={}
    def nrm(a,b,c): 
        x=np.cross(b-a,c-a); l=np.linalg.norm(x); return (x/l, l) if l>1e-12 else (x,0)
    for f,t in enumerate(F):
        m,l=nrm(*P[t]); p=np.append(m,-m@P[t[0]]); K=np.outer(p,p)*(l+1e-9)
        for i in range(3):
            Q[t[i]]+=K; vf[t[i]].add(f); edges.setdefault(tuple(sorted((t[i],t[(i+1)%3]))),[]).append(f)
    for (a,b),fs in edges.items():                        # keep open borders in place
        if len(fs)==1:
            m,_=nrm(*P[F[fs[0]]]); e=P[b]-P[a]; s=np.cross(e,m); l=np.linalg.norm(s)
            if l>1e-12:
                s/=l; p=np.append(s,-s@P[a]); K=np.outer(p,p)*(e@e)*4
                Q[a]+=K; Q[b]+=K
    stamp=[0]*len(P); H=[]; H1=np.c_[P,np.ones(len(P))]
    def push(a,b):
        K=Q[a]+Q[b]
        for u,v in ((a,b),(b,a)):
            cost=H1[v]@K@H1[v]+1e-7*((P[u]-P[v])**2).sum()
            heapq.heappush(H,(cost,u,v,stamp[u],stamp[v]))
    for a,b in edges: push(a,b)
    left=len(F)
    while left>target and H:
        _,u,v,su,sv=heapq.heappop(H)
        if su!=stamp[u] or sv!=stamp[v]: continue
        bad=False
        for f in vf[u]:
            t=F[f]
            if v in t: continue
            new=[v if x==u else x for x in t]
            m0,_=nrm(*P[t]); m1,l=nrm(*P[new])
            if l==0 or m0@m1<.1: bad=True; break
        if bad: continue
        for f in list(vf[u]):
            if v in F[f]:
                alive[f]=False; left-=1
                for x in F[f]: vf[x].discard(f)
            else: F[f][F[f]==u]=v; vf[v].add(f)
        vf[u]=set(); Q[v]+=Q[u]; stamp[u]+=1; stamp[v]+=1
        for x in {x for f in vf[v] for x in F[f] if x!=v}: push(v,x)
    ids=np.nonzero(alive)[0]; return ids, F[ids]

world={}
def walk(i,M):
    x=J['nodes'][i]
    if 'matrix' in x: M=M@np.array(x['matrix']).reshape(4,4).T
    assert not {'translation','rotation','scale'}&x.keys()
    world[i]=M
    for c in x.get('children',[]): walk(c,M)
for r in J['scenes'][0]['nodes']: walk(r,np.eye(4))
R=np.array([[0,0,-1],[0,1,0],[1,0,0]],float)             # front +x -> +z
parts=[]
for i,x in enumerate(J['nodes']):
    if 'mesh' not in x: continue
    for p in J['meshes'][x['mesh']]['primitives']:
        M=world[i]; at={k:read(v).astype(float) for k,v in p['attributes'].items() if k=='POSITION' or k=='NORMAL' or k.startswith('TEXCOORD')}
        at['POSITION']=(at['POSITION']@M[:3,:3].T+M[:3,3])@R.T
        nn=at['NORMAL']@np.linalg.inv(M[:3,:3])@R.T; at['NORMAL']=nn/(np.linalg.norm(nn,axis=1)[:,None]+1e-12)
        idx=read(p['indices']).reshape(-1,3).astype(int) if 'indices' in p else np.arange(len(at['POSITION'])).reshape(-1,3)
        if np.linalg.det(M[:3,:3])<0: idx=idx[:,[0,2,1]]
        parts.append(dict(name=x['name'], group=J['nodes'][[k for k,y in enumerate(J['nodes']) if i in y.get('children',[])][0]]['name'], mat=p.get('material',0), at=at, idx=idx))
allP=np.concatenate([p['at']['POSITION'] for p in parts])
wheelP=np.concatenate([p['at']['POSITION'] for p in parts if p['group'].startswith('KAMA')])
shift=np.array([0, wheelP[:,1].min(), (wheelP[:,2].max()+wheelP[:,2].min())/2])
for p in parts: p['at']['POSITION']-=shift
def budget(p):
    m=J['materials'][p['mat']]['name']; n=len(p['idx'])
    if m=='Rear_Glass': return n                        # the red/orange lens: kept whole
    if p['group'].startswith('KAMA'): return {'Disc':1550,'KAMA_1':520,'KAMA_2':300,'Disc_details':80}[m]
    if p['group'].startswith(('INTERIOR','Steering')): return int(n*.57)
    if p['group'].startswith('Body_0'): return int(n*.48)
    return max(min(n,60), int(n*.21))
for p in parts:
    P=p['at']['POSITION']; U,inv=np.unique(np.round(P,5),axis=0,return_inverse=True); inv=inv.ravel()
    F=inv[p['idx']]; ok=(F[:,0]!=F[:,1])&(F[:,1]!=F[:,2])&(F[:,0]!=F[:,2]); orig=p['idx'][ok]; F=F[ok]
    ids,NF=simplify(U,F,budget(p))
    wedge={}
    for t,o in zip(F,orig):
        for a,b in zip(t,o): wedge.setdefault(a,[]).append(b)
    corners=np.zeros((len(ids),3),int)
    for k,(f,t) in enumerate(zip(ids,NF)):
        for c in range(3):
            o=orig[f][c]
            if F[f][c]!=t[c]:                              # moved corner: pick the matching wedge of the new point
                cand=wedge[t[c]]; uv=p['at'].get('TEXCOORD_0'); N=p['at']['NORMAL']
                o=min(cand,key=lambda w: (np.abs(uv[w]-uv[o]).sum() if uv is not None else 0)+(1-N[w]@N[o]))
            corners[k,c]=o
    p['out']={k:v[corners] for k,v in p['at'].items()}

nodes={'body':[],'wheel_fl':[],'wheel_fr':[],'wheel_rl':[],'wheel_rr':[],'head':[],'brake':[]}; origin={}
for p in parts:
    if p['group'].startswith('KAMA'): nodes['wheel_'+p['group'].split('_')[2].lower()].append(p)
    else: nodes['body'].append(p)
for k,v in nodes.items():
    if k.startswith('wheel'):
        a=np.concatenate([p['at']['POSITION'] for p in v]); origin[k]=(a.max(0)+a.min(0))/2
mats=J['materials']
for m in mats:
    if m['name']=='Rear_Glass': m.pop('alphaMode',None); m['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,1]
for name,src,col,dz in (('head','F_Glass',(1,.93,.72),.008),('brake','Rear_Glass',(1,.06,.03),-.008)):
    mats.append({'name':name+'_glow','pbrMetallicRoughness':{'baseColorFactor':[*col,1]},'emissiveFactor':list(col)})
    if name=='brake': mats[-1].update(alphaMode='BLEND'); mats[-1]['pbrMetallicRoughness']['baseColorFactor'][3]=.6
    for p in list(nodes['body']):
        if J['materials'][p['mat']]['name'].startswith(src):
            o={k:v.copy() for k,v in p['out'].items()}; o['POSITION']+=(0,0,dz); nodes[name].append(dict(mat=len(mats)-1,out=o))

out=bytearray(); views=[]; acc=[]
def view(b,**k):
    out.extend(b'\0'*(-len(out)%4)); views.append(dict(buffer=0,byteOffset=len(out),byteLength=len(b),**k)); out.extend(b); return len(views)-1
meshes=[]; jn=[]; total=0
for name,v in nodes.items():
    o=origin.get(name,np.zeros(3)); prims=[]
    for p in v:
        if not len(p['out']['POSITION']): continue
        at={}
        for k,a in p['out'].items():
            a=a.reshape(-1,a.shape[-1])-(o if k=='POSITION' else 0)
            uniq,inv=np.unique(a.astype('<f4'),axis=0,return_inverse=True) if False else (a.astype('<f4'),None)
            acc.append({'bufferView':view(uniq.tobytes(),target=34962),'componentType':5126,'count':len(uniq),'type':'VEC%d'%uniq.shape[1],'min':uniq.min(0).tolist(),'max':uniq.max(0).tolist()}); at[k]=len(acc)-1
        total+=len(p['out']['POSITION']); prims.append({'attributes':at,'material':p['mat']})
    meshes.append({'primitives':prims}); jn.append({'name':name,'mesh':len(meshes)-1,'translation':o.tolist()})
images=[]
for im in J.get('images',[]):
    v=J['bufferViews'][im['bufferView']]; s=v.get('byteOffset',0)
    images.append({'mimeType':im['mimeType'],'bufferView':view(B[s:s+v['byteLength']])})
G={'asset':{'version':'2.0','extras':J['asset'].get('extras',{})},'scene':0,'scenes':[{'nodes':list(range(len(jn)))}],'nodes':jn,'meshes':meshes,'materials':mats,'accessors':acc,'bufferViews':views,'buffers':[{'byteLength':len(out)}],'images':images,'textures':J.get('textures',[])}
for k in ('samplers','extensionsUsed'):
    if k in J: G[k]=J[k]
j=json.dumps(G,separators=(',',':')).encode(); j+=b' '*(-len(j)%4); out.extend(b'\0'*(-len(out)%4))
assert total<25000,total
open('assets/vehicles/vaz.glb','wb').write(struct.pack('<4sII',b'glTF',2,28+len(j)+len(out))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(out),b'BIN\0')+bytes(out))
w=origin['wheel_fl']; print('triangles',total,'radius',w[1],'base',w[2]-origin['wheel_rl'][2])
a=np.concatenate([p['out']['POSITION'].reshape(-1,3) for p in nodes['body']]); print('size',a.max(0)-a.min(0))

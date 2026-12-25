# R = brightness/2, G,B = surface slope. Seamless tiles.
import numpy as np
from PIL import Image
N=1024; g=np.random.default_rng(7)
def noise(c):
    a=g.random((c,c)); t=np.arange(N)*c/N; i=t.astype(int); f=t-i; f=f*f*(3-2*f); j=(i+1)%c
    r=a[i]*(1-f[:,None])+a[j]*f[:,None]
    return r[:,i]*(1-f)+r[:,j]*f-0.5
def save(name,k,h,m):   # m = tile size in metres
    d=m/N
    sx=(np.roll(h,-1,1)-np.roll(h,1,1))/(2*d); sy=(np.roll(h,-1,0)-np.roll(h,1,0))/(2*d)
    a=np.dstack([k/2,sx/2+0.5,sy/2+0.5])
    Image.fromarray((a.clip(0,1)*255).astype(np.uint8)).save(f'assets/textures/{name}.webp',lossless=True)
def blocks(m,w,hh,jw,off):
    y,x=np.mgrid[0:N,0:N]*m/N
    row=np.floor(y/hh); px=x/w+(row%2)*0.5; col=np.floor(px)%round(m/w)
    d=np.minimum(np.minimum(px%1,1-px%1)*w, np.minimum(y%hh, hh-y%hh))
    face=np.clip((d-jw)/0.012,0,1)
    ids=g.random((round(m/hh)+1,round(m/w)+1))[row.astype(int),col.astype(int)]
    return face,ids
fine=lambda: noise(512); mid=lambda: noise(64)+noise(128)*0.6
# asphalt: aggregate stones and cracks
stones=np.clip((noise(384)-0.15)*5,0,1); crack=np.clip(1-np.abs(noise(12)+noise(48)*0.25)/0.012,0,1)*(noise(6)>0.05)
save('asphalt',1+fine()*0.5+stones*0.3+mid()*0.2-crack*0.5, stones*0.006+fine()*0.004-crack*0.012, 6.0)
for name,m,w,hh,jw,var,depth in [('brick',4.0,0.5,0.2,0.008,0.55,0.014),('stone',4.4,1.1,0.55,0.008,0.22,0.012),('paving',3.6,0.9,0.9,0.01,0.28,0.016)]:
    face,ids=blocks(m,w,hh,jw,0); n=noise(256); pit=np.clip((noise(192)-0.25)*4,0,1)
    k=1+(ids-0.5)*var+fine()*0.22+mid()*0.25+n*0.2-pit*0.2-(1-face)*(0 if name=='brick' else 0.4)
    save(name,k, face*depth+(n*0.004+fine()*0.002-pit*0.003)*face, m)
save('grass',1+noise(512)*0.8+noise(256)*0.6+mid()*0.6, noise(256)*0.02+noise(128)*0.02, 4.0)

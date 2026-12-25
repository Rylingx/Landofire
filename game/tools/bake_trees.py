# Bakes the leaf (RGBA) and bark textures used by src/world/TreeModels.js. Run from the project root.
import math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT, S = 'assets/textures/trees/', 1024

def jit(c, k): f = random.uniform(1 - k, 1 + k); return tuple(min(255, int(v * f)) for v in c) + (255,)

def leaf(d, x, y, ang, L, W, col, lobed):
    ca, sa = math.cos(ang), math.sin(ang)
    P = lambda u, v: (x + u * ca - v * sa, y + u * sa + v * ca)
    side = []
    for i in range(25):
        t = i / 24
        w = math.sin(math.pi * t ** 0.8) * W / 2
        if lobed: w *= 0.72 + 0.5 * abs(math.sin(t * math.pi * 2.6))
        w *= 1 + (0.07 if i % 2 else -0.05)          # serrated edge
        side.append((t * L, w))
    d.polygon([P(u, w) for u, w in side] + [P(u, -w) for u, w in side[::-1]], fill=jit(col, 0.12))
    d.polygon([P(u, w * 0.92) for u, w in side] + [P(L, 0), P(0, 0)], fill=jit(col, 0.06))   # lighter half
    vein = (min(255, col[0] + 55), min(255, col[1] + 55), col[2] + 20, 255)
    d.line([P(-L * 0.12, 0), P(L * 0.93, 0)], fill=vein, width=4)
    for t in (0.22, 0.4, 0.57, 0.72):
        for s in (-1, 1): d.line([P(t * L, 0), P((t + 0.17) * L, s * W * 0.33 * math.sin(math.pi * t))], fill=vein, width=2)

def save(img, name, size, fill):
    img = img.filter(ImageFilter.UnsharpMask(2, 60, 2))
    img = img.resize(size, Image.LANCZOS)
    a = np.array(img)
    a[a[..., 3] < 8, :3] = fill                        # no dark fringes in the mipmaps
    Image.fromarray(a).save(OUT + name, lossless=True, exact=True)

def cluster(name, col, lobed, n, L, W, seed):
    random.seed(seed)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    c = S / 2
    for i in range(9):                                  # twigs
        a = i * 0.7 + random.random()
        d.line([(c, c), (c + math.cos(a) * S * 0.33, c + math.sin(a) * S * 0.33)], fill=(92, 70, 45, 255), width=9)
    for i in range(n):
        r = math.sqrt(random.random()) * S * 0.36; a = random.random() * 6.283
        x, y = c + math.cos(a) * r, c + math.sin(a) * r
        shade = 0.68 + 0.45 * i / n                     # later leaves lie on top and are brighter
        leaf(d, x, y, a + random.uniform(-0.9, 0.9), L * random.uniform(0.75, 1.1), W * random.uniform(0.8, 1.1),
             tuple(int(v * shade) for v in col), lobed)
    save(img, name, (1024, 1024), col)

cluster('leaf_plane.webp', (88, 138, 52), True, 95, 150, 130, 3)
cluster('leaf_oval.webp', (72, 122, 48), False, 150, 125, 66, 8)

# pine sprig: twigs covered in needles
random.seed(5)
img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
def sprig(x0, y0, a, ln):
    x1, y1 = x0 + math.cos(a) * ln, y0 + math.sin(a) * ln
    for i in range(int(ln / 4)):
        t = random.random(); x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        b = a + random.choice((-1, 1)) * random.uniform(0.5, 1.2); l = random.uniform(55, 100)
        d.line([(x, y), (x + math.cos(b) * l, y + math.sin(b) * l)], fill=jit((52, 100, 52), 0.3), width=5)
    d.line([(x0, y0), (x1, y1)], fill=(96, 72, 48, 255), width=10)
sprig(60, 512, 0, 860)
for i in range(5):
    for s in (-1, 1): sprig(150 + i * 140, 512, s * 0.75, 340 - i * 40)
save(img, 'leaf_pine.webp', (512, 512), (50, 96, 50))

# date palm frond, stem along the texture's vertical axis (bottom = attached end)
random.seed(9)
W, H = 512, 2048
img = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
for i in range(64):
    t = i / 64; y = H - 150 - t * (H - 300)
    for s in (-1, 1):
        ln = 245 * (0.45 + 0.55 * math.sin(math.pi * min(1, t * 0.85 + 0.1))) * random.uniform(0.85, 1.05)
        ex, ey = W / 2 + s * ln, y - ln * (0.55 + t * 0.7)
        col = jit((84, 134, 56), 0.2)
        d.polygon([(W / 2, y + 16), (W / 2 + s * ln * 0.55, y - ln * 0.2), (ex, ey), (W / 2 + s * ln * 0.4, y - ln * 0.35), (W / 2, y - 12)], fill=col)
        d.line([(W / 2, y), (ex, ey)], fill=(150, 175, 90, 255), width=2)
d.polygon([(W / 2 - 13, H), (W / 2 + 13, H), (W / 2 + 2, 40), (W / 2 - 2, 40)], fill=(150, 140, 70, 255))
save(img, 'leaf_palm.webp', (256, 1024), (84, 134, 56))

# weeping willow: hanging whips with narrow leaves (top = attached end)
random.seed(12)
img = Image.new('RGBA', (512, 1536), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
for k in range(13):
    x, y, end, ph = 40 + k * 36 + random.uniform(-12, 12), random.uniform(0, 260) * abs(k - 6) / 6, random.uniform(950, 1520), random.random() * 6
    while y < end:
        nx, ny = x + math.sin(y / 170 + ph) * 3, y + 24
        d.line([(x, y), (nx, ny)], fill=(130, 140, 62, 255), width=4)
        for side in (-1, 1):
            leaf(d, nx, ny, math.pi / 2 + side * random.uniform(0.25, 0.75), random.uniform(65, 95), 17, jit((88, 124, 48), 0.2)[:3], False)
        x, y = nx, ny
save(img, 'leaf_willow.webp', (512, 1536), (88, 124, 48))

def noise(h, w, cy, cx, seed):                            # tileable value noise
    g = np.random.default_rng(seed).random((cy, cx))
    y, x = np.arange(h) * cy / h, np.arange(w) * cx / w
    iy, ix = y.astype(int), x.astype(int); fy, fx = (y - iy)[:, None], x - ix
    v = lambda a, b: g[np.ix_(a % cy, b % cx)]
    return (v(iy, ix) * (1 - fx) + v(iy, ix + 1) * fx) * (1 - fy) + (v(iy + 1, ix) * (1 - fx) + v(iy + 1, ix + 1) * fx) * fy

ridge = 1 - np.abs(noise(512, 256, 7, 18, 1) * 2 - 1)
k = 0.6 + 0.5 * noise(512, 256, 40, 40, 2) + 0.35 * noise(512, 256, 128, 96, 3) - 0.55 * ridge ** 6
Image.fromarray(np.clip(k[..., None] * np.array([122, 100, 78]), 0, 255).astype(np.uint8)).save(OUT + 'bark.webp', quality=88)
yy, xx = np.mgrid[0:512, 0:256]
scale = ((yy / 64 + 0.5 * (((xx / 32).astype(int)) % 2)) % 1)
dia = np.abs((xx / 32) % 1 - 0.5) * 0.5
k = 0.55 + 0.6 * ((scale + dia) % 1) + 0.3 * (noise(512, 256, 64, 48, 4) - 0.5)
Image.fromarray(np.clip(k[..., None] * np.array([134, 108, 76]), 0, 255).astype(np.uint8)).save(OUT + 'bark_palm.webp', quality=88)

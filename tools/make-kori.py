# Headless Blender: rebuild KORI, the player's operator, as a low-poly character in the style of the
# Parkour-Movement soldier (lofted garment pieces, painted seams, panels and folds) on a proper rig:
# the soldier's own 25-joint Mixamo skeleton in its own rest pose and units, so every clip made for the
# soldier plays on KORI without retargeting. Only KORI's head and hair come from the Tripo model.
# Writes (1) the rigged GLB, with the soldier's CC0 Mesh2Motion clips copied in, and (2) the game's
# skinned version on the humanoid pivots of src/game/humanoid.js, plus its texture.
# Run: python3 -I tools/make-kori.py assets-src/models/kori.glb <Parkour-Movement>/demo/models/soldier.glb \
#        assets-src/models/kori-parkour.glb src/assets/koriModel.js public/models/kori.webp
import bpy, sys, os, io, json, math, struct, base64, tempfile, numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, RIG, OUTGLB, OUTJS, OUTTEX = sys.argv[1:6]
HEAD_TRIS = 1100
TEX = 1024
V = lambda *a: np.array(a, float)
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def unit(v): return v / np.linalg.norm(v)

# ---------------------------------------------------------------- the soldier's skeleton and clips
raw = open(RIG, 'rb').read()
jl = struct.unpack('<I', raw[12:16])[0]
rj, rbin = json.loads(raw[20:20 + jl]), raw[28 + jl:]
def local(n):
    x, y, z, w = n.get('rotation', [0, 0, 0, 1]); M = np.eye(4)
    M[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                          [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(n.get('scale', [1, 1, 1]))
    M[:3, 3] = n.get('translation', [0, 0, 0]); return M
rpar = {c: i for i, n in enumerate(rj['nodes']) for c in n.get('children', [])}
def world(i): return (world(rpar[i]) if i in rpar else np.eye(4)) @ local(rj['nodes'][i])
RJ = [i for i in rj['skins'][0]['joints']]
JN = [rj['nodes'][i]['name'].replace('mixamorig:', '') for i in RJ]
JI = {n: k for k, n in enumerate(JN)}
JW = {n: world(i) for n, i in zip(JN, RJ)}
J = {n: JW[n][:3, 3].copy() for n in JN}
for n in JN:  # the soldier's sides differ by a few millimetres: model on the left ones, mirrored
    if n.startswith('Right'): J[n] = J['Left' + n[5:]] * V(-1, 1, 1)

# ---------------------------------------------------------------- mesh builder
CELL = {  # x, y, w, h in atlas pixels (y down)
    'coat': (0, 0, 576, 512), 'head': (576, 0, 448, 448), 'sleeve': (0, 512, 256, 288), 'leg': (256, 512, 256, 512),
    'shirt': (512, 512, 192, 256), 'boot': (704, 448, 320, 256), 'sole': (704, 704, 192, 96), 'skin': (896, 704, 128, 128),
    'collar': (0, 800, 256, 96), 'belt': (0, 896, 256, 64), 'pouch': (512, 768, 192, 128), 'under': (704, 832, 128, 128), 'lapel': (0, 960, 256, 64),
}
def uv(cell, u, v):  # u right, v down, 0..1 inside the cell, kept 1.5 px off its edge
    x, y, w, h = CELL[cell]
    return ((x + 1.5 + u * (w - 3)) / TEX, (y + 1.5 + v * (h - 3)) / TEX)
P, UV, W, T, GRP = [], [], [], [], []   # GRP: vertices share smoothed normals inside one group
grp = 0
def vert(p, t, w):
    s = sum(w.values()); w = {k: x / s for k, x in w.items() if x / s > 0.01}
    P.append(np.array(p, float)); UV.append(t); W.append(w); GRP.append(grp); return len(P) - 1
def grid(pts, uvs, wts, flip=False):  # rows x cols
    ids = [[vert(p, t, w) for p, t, w in zip(a, b, c)] for a, b, c in zip(pts, uvs, wts)]
    for r in range(len(ids) - 1):
        for c in range(len(ids[0]) - 1):
            a, b, d, e = ids[r][c], ids[r][c + 1], ids[r + 1][c], ids[r + 1][c + 1]
            for t in ((a, d, b), (b, d, e)):
                if len({tuple(np.round(P[i], 5)) for i in t}) == 3: T.append(t[::-1] if flip else t)
    return ids
def new(): 
    global grp; grp += 1
def mirror(name): return name.replace('Left', '#').replace('Right', 'Left').replace('#', 'Right')
def both(fn):  # build the left piece, then its mirror image
    a, t0 = len(P), len(T); new(); fn(); b, t1 = len(P), len(T); new()
    for i in range(a, b): vert(P[i] * V(-1, 1, 1), UV[i], {mirror(k): x for k, x in W[i].items()})
    for t in T[t0:t1]: T.append(tuple(i - a + b for i in t[::-1]))
def tube(rings, sides, cell, wt, seam=0.0, v0=0.0, v1=1.0):
    # rings: (centre, axis A, axis B, ra, rb). v follows the length of the tube.
    d = [0.0]
    for a, b in zip(rings, rings[1:]): d.append(d[-1] + max(1e-4, np.linalg.norm(b[0] - a[0])))
    pts, uvs, ws = [], [], []
    for k, (c, A, B, ra, rb) in enumerate(rings):
        pr, ur = [], []
        for s in range(sides + 1):
            th = seam + 2 * math.pi * s / sides
            pr.append(c + A * ra * math.cos(th) + B * rb * math.sin(th)); ur.append(uv(cell, s / sides, v0 + (v1 - v0) * d[k] / d[-1]))
        pts.append(pr); uvs.append(ur); ws.append([wt(k, p) for p in pr])
    return grid(pts, uvs, ws)

# ---------------------------------------------------------------- weights
SPINE = [('Hips', 1.50), ('Spine', 1.666), ('Spine1', 1.859), ('Spine2', 2.079), ('Neck', 2.36)]
def spine(y, r=0.075):
    w, left = {}, 1.0
    for (a, _), (b, yb) in zip(SPINE, SPINE[1:]):
        k = float(smooth(yb - r, yb + r, y)); w[a] = left * (1 - k); left *= k
    w[SPINE[-1][0]] = left; return {k: x for k, x in w.items() if x > 0}
def mix(a, b, k):
    k = float(k); o = {n: x * (1 - k) for n, x in a.items()}
    for n, x in b.items(): o[n] = o.get(n, 0) + x * k
    return o
def torso(p):  # spine, with the clavicles carrying the tops of the shoulders
    w = spine(p[1]); s = 'Left' if p[0] > 0 else 'Right'
    k = smooth(0.09, 0.23, abs(p[0])) * smooth(2.02, 2.2, p[1])
    w = mix(w, {s + 'Shoulder': 1}, 0.75 * k)
    return mix(w, {s + 'Arm': 1}, 0.3 * smooth(0.2, 0.28, abs(p[0])) * smooth(2.0, 2.15, p[1]))
def thigh(y): return float(1 - smooth(1.27, 1.50, y))
def skirt(p, side=None):  # the coat's tail goes with the thigh under it, the middle with both
    l = float(smooth(-0.13, 0.13, p[0])) if side is None else side
    back = float(1 - smooth(-0.2, -0.06, p[2]))   # the seat stays on the hips and lets go lower down, so a deep tuck can't push through it
    k = thigh(p[1]) * (1 - back) + .85 * float(1 - smooth(1.02, 1.36, p[1])) * back
    return mix(torso(p), {'LeftUpLeg': l, 'RightUpLeg': 1 - l}, k)

# ---------------------------------------------------------------- body (left = +X, front = +Z, Y up)
Yv, Xv, Zv = V(0, 1, 0), V(1, 0, 0), V(0, 0, 1)
def zc(y): return float(np.interp(y, [0.9, 1.5, 1.67, 2.08, 2.33, 2.5], [-0.05, -0.05, -0.05, -0.066, -0.082, -0.068]))
# Grey shirt under the coat, tucked into the trousers.
new()
tube([(V(0, y, zc(y)), Zv, Xv, d, w) for y, w, d in ((2.37, .078, .075), (2.31, .11, .09), (2.2, .2, .13), (2.05, .215, .152), (1.86, .19, .142), (1.70, .176, .13), (1.58, .186, .135))],
     12, 'shirt', lambda k, p: torso(p), seam=math.pi)
new()
tube([(V(0, y, zc(y) + z), Zv, Xv, d, w) for y, w, d, z in ((2.56, .062, .066, .0), (2.47, .066, .07, -.004), (2.38, .074, .078, 0), (2.32, .09, .085, 0))], 10, 'skin', lambda k, p: mix({'Spine2': .3, 'Neck': .7}, mix({'Neck': 1}, {'Head': 1}, smooth(2.42, 2.52, p[1])), smooth(2.33, 2.4, p[1])), seam=math.pi, v1=.3)
# Hips of the trousers, closed underneath; the legs run up inside.
new()
tube([(V(0, y, zc(y) + z), Zv, Xv, d, w) for y, w, d, z in ((1.64, .182, .134, 0), (1.52, .205, .15, 0), (1.41, .212, .155, -.004), (1.32, .165, .13, 0), (1.275, .03, .03, 0))],
     12, 'leg', lambda k, p: mix({'Hips': 1}, {'LeftUpLeg': .5 + p[0] * 1.6, 'RightUpLeg': .5 - p[0] * 1.6}, .35 * thigh(p[1])), seam=math.pi, v0=0, v1=.16)
# Belt and pouch.
new(); tube([(V(0, y, zc(y)), Zv, Xv, d, w) for y, w, d in ((1.665, .186, .139), (1.66, .194, .146), (1.60, .198, .15), (1.595, .19, .142))], 12, 'belt', lambda k, p: {'Hips': 1}, seam=math.pi)
def box(c, s, cell, w, taper=.86):
    c, s = np.array(c), np.array(s) / 2
    for ax, sg in ((2, 1), (0, 1), (0, -1), (1, 1), (1, -1)):
        new(); o = [i for i in range(3) if i != ax]; q = []
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            e = np.zeros(3); e[ax] = sg; e[o[0]] = a; e[o[1]] = b
            f = taper if e[2] > 0 else 1.0
            u, v = ((e[0] + 1) / 2, (1 - e[1]) / 2) if ax == 2 else ((e[2] + 1) / 2 * .12, (1 - (e[1] if ax == 0 else e[0])) / 2)
            q.append((c + e * s * V(f, f, 1), uv(cell, u, v)))
        n = np.cross(q[1][0] - q[0][0], q[2][0] - q[0][0]); d = np.zeros(3); d[ax] = sg
        i = [vert(p, t, w) for p, t in q]
        if n @ d < 0: i = i[::-1]
        T.extend([(i[0], i[1], i[2]), (i[0], i[2], i[3])])
box((-.1, 1.585, .125), (.135, .13, .075), 'pouch', {'Hips': 1}); box((.095, 1.6, .11), (.075, .09, .05), 'pouch', {'Hips': 1})

# The coat: an open shell from the neck to just above the knee, slit up the back.
ROWS = [  # y, half width, half depth, half opening at the front (radians)
    (2.375, .098, .092, .62), (2.325, .15, .112, .58), (2.262, .245, .135, .5), (2.17, .272, .162, .46), (2.05, .262, .178, .44), (1.9, .238, .172, .45), (1.75, .222, .166, .5),
    (1.62, .232, .172, .56), (1.5, .25, .186, .62), (1.38, .264, .196, .66), (1.24, .278, .204, .7), (1.11, .29, .212, .74), (1.0, .302, .22, .78)]
SLIT = 8  # row from which the back is open
COLS = 8  # per side
clen = [0]
for a, b in zip(ROWS, ROWS[1:]): clen.append(clen[-1] + abs(a[0] - b[0]) + .5 * abs(a[1] - b[1]) * (a[0] > 2.1))
def coat_side(sg):
    pts, uvs, ws = [], [], []
    for r, (y, w, d, op) in enumerate(ROWS):
        pr, ur, wr = [], [], []
        for c in range(COLS + 1):
            k = c / COLS; th = op + (math.pi - op) * k      # 0 front .. pi back
            sx, cz = math.sin(th), math.cos(th)
            e = .8 if .2 < y - 1.55 else .9                 # a boxier section over the chest
            x, z = w * abs(sx) ** e, d * math.copysign(abs(cz) ** e, cz)
            spread = 0.022 * max(0, r - SLIT) / 4 if c == COLS else 0
            p = V(sg * (x + spread), y + (.012 * math.sin(3 * th) if r == len(ROWS) - 1 else 0), zc(y) + z)
            pr.append(p); ur.append(uv('coat', .5 - sg * (.5 - .5 * k), clen[r] / clen[-1]))
            wr.append(skirt(p, (1.0 if sg > 0 else 0.0) if c == COLS and r > SLIT else None))
        pts.append(pr); uvs.append(ur); ws.append(wr)
    grid(pts, uvs, ws, flip=sg < 0)
new(); coat_side(1); coat_side(-1)   # one group: the back seam stays smooth
# Stand-up collar, open at the front, and folded lapels.
new()
def collar(rows, n=16, op=.58):
    pts, uvs, ws = [], [], []
    for r, (y, w, d, lift) in enumerate(rows):
        pr, ur, wr = [], [], []
        for c in range(n + 1):
            th = op + (2 * math.pi - 2 * op) * c / n
            sn, cs = math.sin(th), math.cos(th); e = .8 if r == len(rows) - 1 else .95   # the last row lies on the coat's own ring
            p = V(w * math.copysign(abs(sn) ** e, sn), y + lift * (1 - cs) / 2, zc(y) + d * math.copysign(abs(cs) ** e, cs)); pr.append(p)
            ur.append(uv('collar', c / n, r / (len(rows) - 1))); wr.append(mix({'Spine2': 1}, {'Neck': 1}, .45))
        pts.append(pr); uvs.append(ur); ws.append(wr)
    grid(pts, uvs, ws)
collar([(2.40, .108, .104, .05), (2.415, .128, .122, .055), (2.36, .142, .122, .025), (2.325, .162, .124, 0)])
def lapel():
    def on(x, y, up):  # just above whichever is in front, the coat or the shirt
        z = lambda w, d: d * math.sqrt(max(.04, 1 - (x / w) ** 2)); ys = [-q[0] for q in ROWS]
        return zc(y) + max(z(np.interp(-y, ys, [q[1] for q in ROWS]), np.interp(-y, ys, [q[2] for q in ROWS])) * (x > .1), z(*[np.interp(y, [1.86, 2.05, 2.2, 2.31, 2.37], c) for c in ([.19, .215, .2, .11, .078], [.142, .152, .13, .09, .075])])) + up
    q = [(x, y, on(x, y, u)) for x, y, u in ((.066, 2.33, .012), (.128, 2.3, .012), (.165, 2.16, .014), (.125, 2.1, .016), (.098, 1.9, .006), (.082, 2.15, .008))]
    t = [(.1, 0), (.5, 0), (1, .45), (.6, .6), (0, 1), (0, .45)]
    i = [vert(V(*p), uv('lapel', *a), torso(V(*p))) for p, a in zip(q, t)]
    T.extend([(i[0], i[5], i[1]), (i[1], i[5], i[2]), (i[5], i[3], i[2]), (i[5], i[4], i[3])])
both(lapel)

# Limbs: axes follow the bones, with three rings round each hinge so it bends instead of breaking.
def frame(a, b, front=Zv):
    d = unit(b - a); f = unit(front - d * (front @ d)); return d, f, np.cross(d, f)
def limb(stations, axes):
    return [(c, axes[k][1], axes[k][2], ra, rb) for c, k, ra, rb in stations]
A, F, H = J['LeftArm'], J['LeftForeArm'], J['LeftHand']
fa, ff = frame(A, F), frame(F, H)
fm = (0, unit(fa[1] + ff[1]), unit(fa[2] + ff[2])); AX = {'a': fa, 'm': fm, 'f': ff}
la, lf = np.linalg.norm(F - A), np.linalg.norm(H - F)
at = lambda s: A + fa[0] * la * s if s <= 1 else F + ff[0] * lf * (s - 1)
def armw(s):
    if s < .3: return mix({'LeftShoulder': 1}, {'LeftArm': 1}, .45 + .55 * smooth(-.25, .22, s))
    return mix(mix({'LeftArm': 1}, {'LeftForeArm': 1}, smooth(.8, 1.2, s)), {'LeftHand': 1}, .5 * smooth(1.85, 2.05, s))
def sleeve():
    st = [(-.27, 'a', .02, .02), (-.22, 'a', .07, .062), (-.08, 'a', .09, .08), (.14, 'a', .094, .086), (.45, 'a', .086, .08), (.78, 'a', .08, .076), (1.0, 'm', .082, .076), (1.17, 'f', .08, .074),
          (1.36, 'f', .086, .08), (1.46, 'f', .094, .088), (1.6, 'f', .09, .084), (1.61, 'f', .058, .054)]
    tube(limb([(at(s), k, a, b) for s, k, a, b in st], AX), 8, 'sleeve', lambda k, p: armw(st[k][0]), seam=math.pi)
both(sleeve)
def under():  # shirt cuff and wrist
    st = [(1.5, 'f', .058, .054), (1.78, 'f', .05, .046), (1.79, 'f', .044, .038), (2.03, 'f', .038, .03)]
    tube(limb([(at(s), k, a, b) for s, k, a, b in st], AX), 8, 'under', lambda k, p: armw(st[k][0]), seam=math.pi)
both(under)
def hand():  # a loosely closed hand: palm, curled fingers, thumb; ff[1] is the thumb side
    d, f, o = ff; o = -o  # o points at the palm side (toward the body)
    if o[0] > 0: o = -o
    wt = lambda k, p: {'LeftHand': 1}
    rings = [(H - d * .01, f, o, .036, .03), (H + d * .045, f, o, .056, .032), (H + d * .115, f, o, .058, .03), (H + d * .165 + o * .018, f, unit(o * .8 - d * .6), .052, .026),
             (H + d * .172 + o * .06, f, unit(-d), .046, .022), (H + d * .14 + o * .078, f, unit(-d), .03, .012)]
    e = 1 if np.cross(f, o) @ d < 0 else -1
    rings = [(c, a, b * -e, ra, rb) for c, a, b, ra, rb in rings]
    tube(rings, 8, 'skin', wt, seam=math.pi / 2, v1=.8)
    th = unit(d * .75 + f * .6 + o * .45); a = unit(np.cross(th, o)); b = np.cross(th, a)
    c0 = H + d * .03 + f * .03 + o * .01
    tube([(c0, a, b, .024, .02), (c0 + th * .055, a, b, .021, .019), (c0 + th * .1 + d * .012, a, b, .014, .013), (c0 + th * .112 + d * .014, a, b, .002, .002)], 5, 'skin', wt, v0=.3, v1=.9)
both(hand)

U, K, N_, B_ = J['LeftUpLeg'], J['LeftLeg'], J['LeftFoot'], J['LeftToeBase']
ft_, fs = frame(U, K), frame(K, N_)
fk = (0, unit(ft_[1] + fs[1]), unit(ft_[2] + fs[2])); LX = {'t': ft_, 'k': fk, 's': fs}
lt, ls = np.linalg.norm(K - U), np.linalg.norm(N_ - K)
lat = lambda s: U + ft_[0] * lt * s if s <= 1 else K + fs[0] * ls * (s - 1)
def legw(s): return mix(mix({'Hips': 1}, {'LeftUpLeg': 1}, .5 + .5 * smooth(-.05, .2, s)), {'LeftLeg': 1}, smooth(.88, 1.12, s))
def leg():
    st = [(-.02, 't', .125, .098, 0), (.14, 't', .138, .118, 0), (.36, 't', .124, .108, 0), (.66, 't', .1, .092, 0), (.88, 't', .087, .082, .004), (1.0, 'k', .088, .08, .008), (1.12, 's', .082, .077, .002),
          (1.32, 's', .085, .08, -.012), (1.58, 's', .072, .068, -.008), (1.8, 's', .058, .055, 0)]
    tube(limb([(lat(s) + Zv * z, k, a, b) for s, k, a, b, z in st], LX), 10, 'leg', lambda k, p: legw(st[k][0]), seam=math.pi, v0=.17)
both(leg)
def boot():  # ankle boot: shaft, foot in sections heel to toe, painted from the side like the soldier's
    zz = lambda z: (z + .2) / .48; yy = lambda y: 1 - y / .34
    ax = lambda z: float(np.interp(z, [-.09, .25], [.212, .268]))   # the foot turns out a little
    def fw(z): return mix({'LeftFoot': 1}, {'LeftToeBase': 1}, smooth(.085, .165, z))
    rings = []
    for y, zf, zb, w in ((.325, -.012, -.168, .07), (.32, .0, -.18, .08), (.25, -.006, -.174, .07), (.17, .0, -.168, .064)):
        c = V(ax(-.09), y, (zf + zb) / 2); rings.append((c, Zv, Xv, (zf - zb) / 2, w))
    pts, uvs, ws = [], [], []
    for k, (c, a, b, ra, rb) in enumerate(rings):
        pr = [c + a * ra * math.cos(math.pi + 2 * math.pi * s / 10) + b * rb * math.sin(math.pi + 2 * math.pi * s / 10) for s in range(11)]
        pts.append(pr); uvs.append([uv('boot', zz(p[2]), yy(p[1])) for p in pr]); ws.append([mix({'LeftLeg': 1}, {'LeftFoot': 1}, 1 - smooth(.14, .24, p[1]) ) for p in pr])
    grid(pts, uvs, ws)
    sec = [(-.18, .04, .13, .012), (-.172, .058, .215, 0), (-.1, .066, .235, 0), (-.03, .062, .215, 0), (.04, .066, .155, 0), (.11, .075, .112, 0), (.17, .07, .09, 0), (.222, .05, .072, .004), (.248, .022, .05, .012)]
    pts, uvs, ws = [], [], []
    prof = [(-1, 0), (-1.02, .16), (-.96, .45), (-.7, .82), (-.25, 1), (.25, 1), (.7, .82), (.96, .45), (1.02, .16), (1, 0)]
    for z, w, h, y0 in sec:
        pr = [V(ax(z) + a * w, y0 + b * (h - y0), z) for a, b in prof]
        pts.append(pr); uvs.append([uv('boot', zz(z), yy(p[1])) for p in pr]); ws.append([fw(z)] * len(pr))
    a = len(T); grid(pts, uvs, ws)
    # heel and toe ends, then the sole
    for ring, fl in ((pts[0], 0), (pts[-1], 1)):
        new(); c = sum(ring) / len(ring); i = [vert(p, uv('boot', zz(p[2]), yy(p[1])), fw(p[2])) for p in ring]; m = vert(c, uv('boot', zz(c[2]), yy(c[1])), fw(c[2]))
        for q in range(len(i)):
            n = (q + 1) % len(i); T.append((m, i[n], i[q]) if fl else (m, i[q], i[n]))
    new()
    grid([[p[-1], p[0]] for p in pts], [[uv('sole', zz(z), .5 + w * 5), uv('sole', zz(z), .5 - w * 5)] for z, w, _, _ in sec], [[fw(s[0])] * 2 for s in sec])
both(boot)

# ---------------------------------------------------------------- KORI's own head and hair
tmp = tempfile.mkdtemp()
def tripo_head():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(SRC))
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); hi = next(o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm)
    for pb in arm.pose.bones: pb.matrix_basis.identity()
    if arm.animation_data: arm.animation_data_clear()
    bpy.context.view_layer.update()
    me = hi.data; gn = {g.index: g.name for g in hi.vertex_groups}
    hw = np.array([sum(g.weight for g in v.groups if gn[g.group].endswith(('Head', 'Neck'))) for v in me.vertices])
    co = np.array([hi.matrix_world @ v.co for v in me.vertices])
    img = next(i for i in bpy.data.images if i.size[0]); iw, ih = img.size
    px = np.array(img.pixels[:]).reshape(ih, iw, 4)[:, :, :3]
    uvl = me.uv_layers.active.data; keep = []
    for p in me.polygons:   # leave out the coat's collar, which shares the neck's weights (it is the tan part)
        vs = list(p.vertices); c = co[vs].mean(0); t = np.mean([uvl[l].uv[:] for l in p.loop_indices], 0)
        r, g, b = px[min(ih - 1, int(t[1] * ih)), min(iw - 1, int(t[0] * iw))]
        tan = (r - b) > .05 and c[2] < 1.52
        keep.append(hw[vs].mean() > .5 and c[2] > 1.405 and not tan and abs(c[0]) < .11 and not (c[2] < 1.50 and (r + g + b) < 1.2) and not (c[2] < 1.512 and c[1] > .012))
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f, k in zip(bm.faces, keep) if not k], context='FACES')
    m2 = bpy.data.meshes.new('headhi'); bm.to_mesh(m2); bm.free(); m2.materials.append(me.materials[0])
    src = bpy.data.objects.new('headhi', m2); src.matrix_world = hi.matrix_world; bpy.context.scene.collection.objects.link(src)
    bpy.data.objects.remove(hi)
    m3 = m2.copy(); lo = bpy.data.objects.new('headlo', m3); lo.matrix_world = src.matrix_world; bpy.context.scene.collection.objects.link(lo)
    bm = bmesh.new(); bm.from_mesh(m3); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bmesh.ops.triangulate(bm, faces=bm.faces)
    # drop loose scraps
    seen, isl = set(), []
    for f in bm.faces:
        if f in seen: continue
        st, cur = [f], []; seen.add(f)
        while st:
            x = st.pop(); cur.append(x)
            for e in x.edges:
                for y in e.link_faces:
                    if y not in seen: seen.add(y); st.append(y)
        isl.append(cur)
    print('head islands', sorted((len(i) for i in isl), reverse=True)[:12])
    bmesh.ops.delete(bm, geom=[f for i in isl if len(i) < 8 for f in i], context='FACES')
    n = len(bm.faces); bm.to_mesh(m3); bm.free()
    vl = bpy.context.view_layer; vl.objects.active = lo; lo.select_set(True)
    if n > HEAD_TRIS:
        d = lo.modifiers.new('d', 'DECIMATE'); d.ratio = HEAD_TRIS / n; bpy.ops.object.modifier_apply(modifier='d')
    for p in m3.polygons: p.use_smooth = True
    while m3.uv_layers: m3.uv_layers.remove(m3.uv_layers[0])
    m3.uv_layers.new(name='uv')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=.012); bpy.ops.object.mode_set(mode='OBJECT')
    x, y, w, h = CELL['head']
    b = bpy.data.images.new('bake', w * 2, h * 2); mat = bpy.data.materials.new('m'); mat.use_nodes = True
    nd = mat.node_tree.nodes.new('ShaderNodeTexImage'); nd.image = b; mat.node_tree.nodes.active = nd
    m3.materials.clear(); m3.materials.append(mat)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.device = 'CPU'
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); lo.select_set(True); vl.objects.active = lo
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_selected_to_active=True, cage_extrusion=.012, max_ray_distance=.04, margin=12)
    a = np.array(b.pixels[:]).reshape(h * 2, w * 2, 4)[::-1, :, :3]
    im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)
    m3.calc_loop_triangles(); vs = np.array([lo.matrix_world @ v.co for v in m3.vertices]); u = m3.uv_layers.active.data
    tris = [[(vs[t.vertices[k]], tuple(u[t.loops[k]].uv)) for k in range(3)] for t in m3.loop_triangles]
    return im, tris
himg, htris = tripo_head()
HS = 1.6  # Tripo metres -> soldier units
new(); seen = {}
allv = np.array([p for t in htris for p, _ in t]); top = allv[:, 2].max(); hx = (allv[allv[:, 2] > 1.52][:, 0].min() + allv[allv[:, 2] > 1.52][:, 0].max()) / 2
hz = np.median(-allv[allv[:, 2] > 1.52][:, 1])
hx0, hy0, hw_, hh_ = CELL['head']
for t in htris:
    ids = []
    for p, (a, b) in t:
        q = V((p[0] - hx) * HS, 2.815 + (p[2] - top) * HS, (-p[1] - hz) * HS - .045)
        key = tuple(np.round(q, 5)) + (round(a, 5), round(b, 5))
        if key not in seen: seen[key] = vert(q, ((hx0 + a * hw_) / TEX, (hy0 + (1 - b) * hh_) / TEX), mix({'Spine2': .4, 'Neck': .6}, mix({'Neck': 1}, {'Head': 1}, smooth(2.42, 2.52, q[1])), smooth(2.33, 2.4, q[1])))
        ids.append(seen[key])
    T.append(tuple(ids))

# ---------------------------------------------------------------- arrays, limited to 4 joints a vertex
P = np.array(P); UV = np.array(UV); T = np.array(T); GRP = np.array(GRP)
JJ, WW = np.zeros((len(P), 4), int), np.zeros((len(P), 4))
for i, w in enumerate(W):
    top4 = sorted(w.items(), key=lambda x: -x[1])[:4]; s = sum(x for _, x in top4)
    for k, (n, x) in enumerate(top4): JJ[i, k] = JI[n]; WW[i, k] = x / s
key = np.concatenate([np.round(P, 4), GRP[:, None]], 1); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1)
fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); acc = np.zeros((inv.max() + 1, 3))
for k in range(3): np.add.at(acc, inv[T[:, k]], fn)
NR = acc[inv]; NR /= np.maximum(np.linalg.norm(NR, axis=1), 1e-9)[:, None]
print('verts', len(P), 'tris', len(T), 'height', P[:, 1].min(), P[:, 1].max())

# ---------------------------------------------------------------- the painted atlas
def noise(h, w, cy, cx, seed):
    r = np.random.default_rng(seed).random((max(2, h // cy + 3), max(2, w // cx + 3)))
    im = Image.fromarray((r * 65535).astype(np.uint16).astype(np.int32), 'I').convert('F').resize((r.shape[1] * cx, r.shape[0] * cy), Image.BICUBIC)
    return np.asarray(im, np.float32)[cy:cy + h, cx:cx + w] / 65535
def gauss(a, r):
    n = int(r * 3) + 1; k = np.exp(-.5 * (np.arange(-n, n + 1) / r) ** 2); k /= k.sum()
    a = np.apply_along_axis(lambda m: np.convolve(np.pad(m, n, 'edge'), k, 'valid'), 0, a); return np.apply_along_axis(lambda m: np.convolve(np.pad(m, n, 'edge'), k, 'valid'), 1, a)
def cloth(h, w, seed, long=True, amt=1.0):
    # Folds are a height field lit from above-left, as in a garment photo; the weave is fine noise.
    a, b = (74, 34) if long else (34, 74)
    y, x = np.mgrid[0:h, 0:w]; wx = noise(h, w, 60, 60, seed + 7) * 60   # bend the folds so they don't run dead straight
    f = noise(h, w, a, b, seed) + .35 * noise(h, w, 26, 18, seed + 1) + .9 * noise(h, w, 52, 52, seed + 2)
    f = f[np.clip(y + (wx * .5).astype(int) - 15, 0, h - 1), np.clip(x + wx.astype(int) - 30, 0, w - 1)]
    gy, gx = np.gradient(gauss(f, 2.4)); s = -(gx * 1.3 + gy) * 2.6
    weave = noise(h, w, 2, 2, seed + 3) - .5
    return 1 + amt * (np.clip(s, -.2, .15) + .22 * (noise(h, w, 48, 48, seed + 4) - .5)) + weave * .11
def crease(h, w, at_, spread, seed, amt=.24, n=5):  # bunched cloth across a joint
    y = np.mgrid[0:h, 0:w][0] / h; wob = (noise(h, w, 24, 32, seed) - .5) * .09
    g = np.exp(-((y - at_) / spread) ** 2); return 1 + g * amt * np.sin((y + wob - at_) / spread * n) * (0.45 + noise(h, w, 20, 20, seed + 1))
def fill(h, w, rgb): return np.ones((h, w, 3), np.float32) * np.array(rgb, np.float32)
def lines(h, w, segs, width=2, soft=.8):
    im = Image.new('L', (w * 2, h * 2), 0); d = ImageDraw.Draw(im)
    for s in segs: d.line([(x * w * 2, y * h * 2) for x, y in s], fill=255, width=int(width * 2))
    return np.asarray(im.resize((w, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(soft)), np.float32)[..., None] / 255
def poly(h, w, ps, soft=1.0):
    im = Image.new('L', (w, h), 0); d = ImageDraw.Draw(im)
    for p in ps: d.polygon([(x * w, y * h) for x, y in p], fill=255)
    return np.asarray(im.filter(ImageFilter.GaussianBlur(soft)), np.float32)[..., None] / 255
def edge(m, r=3): # dark, soft outline just around a panel: the seam's shadow
    g = gauss(m[..., 0], r); return np.clip(1 - 1.3 * 4 * g * (1 - g) * .33, 0, 1)[..., None]
TAN, PANEL, SHIRT, BLACK, KNEE, BROWN = (178, 157, 126), (92, 93, 86), (166, 166, 172), (46, 46, 50), (70, 71, 74), (112, 72, 42)
atlas = np.zeros((TEX, TEX, 3), np.float32) + 90
def put(cell, a):
    x, y, w, h = CELL[cell]; atlas[y:y + h, x:x + w] = np.clip(a, 0, 255)
size = lambda c: (CELL[c][3], CELL[c][2])

h, w = size('coat'); c = fill(h, w, TAN); Yc = np.mgrid[0:h, 0:w][0] / h; X = np.mgrid[0:h, 0:w][1] / w
YC = lambda y: float(np.interp(-y, [-r[0] for r in ROWS], np.array(clen) / clen[-1]))
yk = YC(2.12)
yoke = poly(h, w, [[(0, 0), (1, 0), (1, yk + .02), (.5, yk - .015), (0, yk + .02)]])             # shoulder yoke, front to back
hem = poly(h, w, [[(0, .955), (1, .955), (1, 1), (0, 1)]]); plk = poly(h, w, [[(0, 0), (.035, 0), (.035, 1), (0, 1)], [(.965, 0), (1, 0), (1, 1), (.965, 1)]])
pk = [[(a, YC(1.5)), (b, YC(1.53)), (b, YC(1.27)), (a, YC(1.27))] for a, b in ((.1, .205), (.9, .795))]; pock = poly(h, w, pk)
flap = poly(h, w, [[(a, YC(1.53)), (b, YC(1.56)), (b, YC(1.46)), (a, YC(1.44))] for a, b in ((.095, .21), (.905, .79))])
for m in (yoke, hem, plk, flap): c = (c * (1 - m) + np.array(PANEL) * m) * edge(m)
c *= edge(pock)
dark = lines(h, w, [[(.5, yk), (.5, 1)], [(.29, yk), (.27, 1)], [(.71, yk), (.73, 1)], [(.0, YC(1.62)), (1, YC(1.62))]], 1.4, .7)
c *= 1 - .38 * dark
zips = lines(h, w, [[(a, YC(2.05)), (a + s * .004, YC(1.8))] for a, s in ((.11, 1), (.89, -1))], 5, .7); c = c * (1 - zips) + np.array(PANEL) * .85 * zips; c *= edge(zips, 2)
c *= cloth(h, w, 11)[..., None] * crease(h, w, YC(1.64), .05, 15, .16)[..., None]
under_arm = np.exp(-(((X - .28) / .05) ** 2 + ((Yc - YC(2.02)) / .09) ** 2)) + np.exp(-(((X - .72) / .05) ** 2 + ((Yc - YC(2.02)) / .09) ** 2))
c *= (1 - .42 * under_arm)[..., None] * (1 - .16 * smooth(.75, 1, Yc))[..., None] * (1 - .10 * np.exp(-((X - .5) / .2) ** 2))[..., None]
put('coat', c)

h, w = size('sleeve'); Yc, X = np.mgrid[0:h, 0:w]; Yc = Yc / h; X = X / w; c = fill(h, w, TAN)   # u 0/1 back of the arm, .5 front
elb = poly(h, w, [[(0, .5), (.17, .52), (.17, .72), (0, .74)], [(1, .5), (.83, .52), (.83, .72), (1, .74)]]); cuff = poly(h, w, [[(0, .86), (1, .86), (1, 1), (0, 1)]]); cap = poly(h, w, [[(0, 0), (1, 0), (1, .17), (0, .17)]])
tab = poly(h, w, [[(.22, .24), (.27, .24), (.27, .44), (.22, .44)], [(.73, .24), (.78, .24), (.78, .44), (.73, .44)]])
for m in (elb, cap, tab): c = (c * (1 - m) + np.array(PANEL) * m) * edge(m)
c *= edge(cuff); c *= cloth(h, w, 31)[..., None] * crease(h, w, .64, .11, 33, .3)[..., None] * crease(h, w, .9, .07, 35, .34, 7)[..., None] * (1 - .3 * smooth(.95, 1, Yc))[..., None]
put('sleeve', c)

h, w = size('leg'); Yc, X = np.mgrid[0:h, 0:w]; Yc = Yc / h; X = X / w; c = fill(h, w, BLACK)
ky = .17 + .83 * (1.02 / 1.82)
kn = poly(h, w, [[(.27, ky - .11), (.73, ky - .11), (.7, ky + .1), (.3, ky + .1)]]); c = (c * (1 - kn) + np.array(KNEE) * kn) * edge(kn)
st = lines(h, w, [[(.25, .17), (.25, 1)], [(.75, .17), (.75, 1)], [(.3, ky - .03), (.7, ky - .03)], [(.3, ky + .03), (.7, ky + .03)]], 1.3, .7); c *= 1 - .4 * st
c *= cloth(h, w, 51, amt=1.3)[..., None] * crease(h, w, ky, .06, 53, .3)[..., None] * crease(h, w, .95, .05, 55, .35)[..., None] * crease(h, w, .2, .04, 57, .25)[..., None]
c *= (1 + .22 * np.exp(-((X - .5) / .13) ** 2))[..., None]
put('leg', c)

h, w = size('shirt'); Yc, X = np.mgrid[0:h, 0:w]; Yc = Yc / h; X = X / w
c = fill(h, w, SHIRT) * cloth(h, w, 71, amt=.9)[..., None] * crease(h, w, .92, .1, 73, .2)[..., None]
c *= 1 - .3 * lines(h, w, [[(0, .09), (1, .09)]], 1.5, .7); c *= (1 - .38 * smooth(.09, .2, abs(X - .5)))[..., None]; put('shirt', c)
h, w = size('under'); put('under', np.concatenate([fill(h * 2 // 3, w, SHIRT) * cloth(h * 2 // 3, w, 81, False)[..., None] * .82, fill(h - h * 2 // 3, w, (232, 224, 222))]))
SKIN = (232, 222, 220)
h, w = size('skin'); Yc, X = np.mgrid[0:h, 0:w]; Yc = Yc / h; X = X / w; c = fill(h, w, SKIN) * (1 + (noise(h, w, 12, 12, 91) - .5) * .1 + (noise(h, w, 2, 2, 92) - .5) * .05)[..., None]
fing = lines(h, w, [[(a, .45), (a, .9)] for a in (.14, .25, .36, .64, .75, .86)], 1.8, .9); c *= 1 - .35 * fing * np.array([.7, 1, 1]); c *= (1 - .14 * smooth(.35, .95, Yc))[..., None] ; put('skin', c)
h, w = size('collar'); c = fill(h, w, TAN); Yc = np.mgrid[0:h, 0:w][0] / h; c *= cloth(h, w, 101, False, .6)[..., None] * (1 - .35 * (1 - smooth(0, .3, Yc)))[..., None]; c *= 1 - .3 * lines(h, w, [[(.02, .9), (.98, .9)], [(.02, .42), (.98, .42)]], 1.4, .6); put('collar', c)
h, w = size('lapel'); c = fill(h, w, PANEL) * cloth(h, w, 111, True, .6)[..., None]; put('lapel', c)
def leather(h, w, rgb, seed): return fill(h, w, rgb) * (1 + (noise(h, w, 14, 20, seed) - .5) * .4 + (noise(h, w, 3, 3, seed + 1) - .5) * .16)[..., None]
h, w = size('belt'); c = leather(h, w, BROWN, 121); c *= 1 - .4 * lines(h, w, [[(0, .22), (1, .22)], [(0, .78), (1, .78)]], 1.2, .5); bk = poly(h, w, [[(.46, .12), (.54, .12), (.54, .88), (.46, .88)]], .6); bi = poly(h, w, [[(.475, .3), (.525, .3), (.525, .7), (.475, .7)]], .6)
bk = bk * (1 - bi); c = (c * (1 - bk) + np.array((176, 150, 96)) * bk) * edge(bk, 1.5); put('belt', c)
h, w = size('pouch'); c = leather(h, w, BROWN, 131); fl = poly(h, w, [[(0, 0), (1, 0), (1, .42), (.5, .56), (0, .42)]]); c = c * (1 + .14 * fl) * edge(fl, 3); st = poly(h, w, [[(.46, .4), (.54, .4), (.54, .64), (.46, .64)]], .7); c = c * (1 - st) + np.array((178, 152, 98)) * st; put('pouch', c)
h, w = size('boot'); Yc, X = np.mgrid[0:h, 0:w]; Yc = Yc / h; X = X / w; c = leather(h, w, (50, 50, 55), 141)
yb = lambda y: 1 - y / .34; zb = lambda z: (z + .2) / .48
c *= (1 + .75 * np.exp(-(((X - zb(.19)) / .07) ** 2 + ((Yc - yb(.075)) / .07) ** 2)) + .5 * np.exp(-(((X - zb(-.14)) / .05) ** 2 + ((Yc - yb(.12)) / .12) ** 2)) + .22 * np.exp(-((X - zb(-.08)) / .06) ** 2))[..., None]
c *= crease(h, w, yb(.17), .09, 143, .3, 6)[..., None]
sole = poly(h, w, [[(0, yb(.03)), (1, yb(.03)), (1, 1), (0, 1)]], .8); c = (c * (1 - sole) + np.array((24, 24, 26)) * sole) * edge(sole, 2)
c *= 1 - .5 * lines(h, w, [[(zb(-.18), yb(.302)), (zb(.01), yb(.302))], [(zb(.075), yb(.16)), (zb(.07), yb(.09)), (zb(.1), yb(.03))], [(zb(-.13), yb(.2)), (zb(-.1), yb(.03))]], 1.6, .7)
lace = [[(zb(a), yb(b)), (zb(a - .045), yb(b - .016))] for a, b in ((-.003, .3), (-.003, .272), (-.002, .244), (.004, .216), (.02, .196), (.045, .175), (.07, .155))]
c = c * (1 - .85 * lines(h, w, lace, 3, .6)) + np.array((112, 110, 108)) * .85 * lines(h, w, lace, 2, .5); put('boot', c)
h, w = size('sole'); c = fill(h, w, (34, 34, 36)); c *= 1 + .5 * lines(h, w, [[(a, .15), (a + .03, .85)] for a in np.linspace(.04, .94, 13)], 4, .7); put('sole', c)
# Head: KORI's own colours, given the same photo-like grain and a little more shape.
a = np.asarray(himg, np.float32); hh, hw2 = a.shape[:2]
lum = a.mean(2); det = lum - gauss(lum, 6)
a = np.clip(a * .955 + det[..., None] * .55 + ((noise(hh, hw2, 2, 2, 151) - .5) * 9)[..., None], 0, 255); put('head', a)
img = Image.fromarray(np.clip(atlas, 0, 255).astype(np.uint8)); buf = io.BytesIO(); img.save(buf, 'PNG', optimize=True)

# ---------------------------------------------------------------- 1. the rigged GLB with the soldier's clips
out = {'asset': {'version': '2.0', 'generator': 'Iron Sparrow tools/make-kori.py'}, 'scene': 0, 'nodes': [], 'accessors': [], 'bufferViews': [], 'animations': []}
blob = bytearray()
def view(data, target=None):
    while len(blob) % 4: blob.append(0)
    v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)}
    if target: v['target'] = target
    blob.extend(data); out['bufferViews'].append(v); return len(out['bufferViews']) - 1
def acc_(a, ct, ty, target=None, mm=False, norm=False):
    d = {'bufferView': view(a.tobytes(), target), 'componentType': ct, 'count': len(a), 'type': ty}
    if norm: d['normalized'] = True
    if mm: d['min'], d['max'] = np.atleast_1d(a.min(0)).tolist(), np.atleast_1d(a.max(0)).tolist()
    out['accessors'].append(d); return len(out['accessors']) - 1
keepn = [0, 1] + [i for i in range(len(rj['nodes'])) if i in RJ]; nm = {o: i for i, o in enumerate(keepn)}
for i in keepn:
    n = {k: v for k, v in rj['nodes'][i].items() if k in ('name', 'translation', 'rotation', 'scale')}
    ch = [nm[c] for c in rj['nodes'][i].get('children', []) if c in nm]
    if ch: n['children'] = ch
    out['nodes'].append(n)
out['nodes'].append({'name': 'KORI', 'mesh': 0, 'skin': 0}); out['nodes'][0]['children'].append(len(out['nodes']) - 1)
out['scenes'] = [{'nodes': [0]}]
f32 = lambda a: np.asarray(a, '<f4')
ibm = np.stack([np.linalg.inv(JW[n]).T for n in JN])
ibm[:, :3, 3] = 0; ibm[:, 3, 3] = 1
out['skins'] = [{'joints': [nm[i] for i in RJ], 'skeleton': nm[RJ[0]], 'inverseBindMatrices': acc_(f32(ibm.reshape(-1, 16)), 5126, 'MAT4')}]
w8 = np.round(WW * 65535).astype(int); w8[np.arange(len(w8)), w8.argmax(1)] += 65535 - w8.sum(1)
prim = {'attributes': {'POSITION': acc_(f32(P), 5126, 'VEC3', 34962, True), 'NORMAL': acc_(f32(NR), 5126, 'VEC3', 34962), 'TEXCOORD_0': acc_(f32(UV), 5126, 'VEC2', 34962),
                       'JOINTS_0': acc_(JJ.astype('u1'), 5121, 'VEC4', 34962), 'WEIGHTS_0': acc_(w8.astype('<u2'), 5123, 'VEC4', 34962, norm=True)},
        'indices': acc_(T.reshape(-1).astype('<u2'), 5123, 'SCALAR', 34963), 'material': 0}
out['meshes'] = [{'name': 'KORI', 'primitives': [prim]}]
out['materials'] = [{'name': 'KORI', 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': .9}}]
out['images'] = [{'name': 'kori', 'mimeType': 'image/png', 'bufferView': view(buf.getvalue())}]; out['textures'] = [{'source': 0, 'sampler': 0}]; out['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}]
CS, CN = {5126: 4, 5123: 2, 5121: 1}, {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}; cache = {}
def copy_acc(i):
    if i not in cache:
        s = rj['accessors'][i]; bv = rj['bufferViews'][s['bufferView']]; o = bv.get('byteOffset', 0) + s.get('byteOffset', 0); assert 'byteStride' not in bv
        d = {k: v for k, v in s.items() if k not in ('bufferView', 'byteOffset')}; d['bufferView'] = view(rbin[o:o + s['count'] * CS[s['componentType']] * CN[s['type']]])
        out['accessors'].append(d); cache[i] = len(out['accessors']) - 1
    return cache[i]
for an in rj['animations']:
    ch = [c for c in an['channels'] if c['target']['node'] in nm]; sm = [an['samplers'][c['sampler']] for c in ch]
    out['animations'].append({'name': an['name'], 'channels': [{'sampler': k, 'target': {'node': nm[c['target']['node']], 'path': c['target']['path']}} for k, c in enumerate(ch)],
                              'samplers': [{**s, 'input': copy_acc(s['input']), 'output': copy_acc(s['output'])} for s in sm]})
while len(blob) % 4: blob.append(0)
out['buffers'] = [{'byteLength': len(blob)}]; js = json.dumps(out, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
with open(OUTGLB, 'wb') as fh: fh.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))

# ---------------------------------------------------------------- 2. the game's version, skinned to the humanoid pivots
# Game: metres, faces -Z, right hand at +X, pelvis 0.98 m up, limbs hang straight down at rest. `inv` takes a
# vertex from the bind pose into its pivot's frame; every pivot has unit axes at rest.
S = .98 / J['Hips'][1]; G = lambda v: np.stack([-v[..., 0] * S, v[..., 1] * S, -(v[..., 2] - J['Hips'][2]) * S], -1)
PIV = ['pelvis', 'chest', 'head'] + [k + t for t in 'rl' for k in ('sh', 'el', 'hip', 'kn', 'ft')]
MAP = {'Hips': 'pelvis', 'Spine': 'chest', 'Spine1': 'chest', 'Spine2': 'chest', 'Neck': 'head', 'Head': 'head'}
for L, t in (('Right', 'r'), ('Left', 'l')): MAP.update({L + 'Shoulder': 'chest', L + 'Arm': 'sh' + t, L + 'ForeArm': 'el' + t, L + 'Hand': 'el' + t, L + 'UpLeg': 'hip' + t, L + 'Leg': 'kn' + t, L + 'Foot': 'ft' + t, L + 'ToeBase': 'ft' + t})
g = {n: G(J[n]) for n in JN}; down = V(0, -1, 0)
def toward(a, b):  # smallest turn that takes a onto b
    a, b = unit(a), unit(b); c = np.cross(a, b); K_ = np.array([[0, -c[2], c[1]], [c[2], 0, -c[0]], [-c[1], c[0], 0]]); return np.eye(3) + K_ + K_ @ K_ / (1 + a @ b)
at_, inv_ = {}, {}
def pivot(name, joint, off, R=np.eye(3)): at_[name] = off; inv_[name] = np.concatenate([R, (-R @ joint)[:, None]], 1)
pivot('pelvis', g['Hips'], g['Hips'] * V(0, 1, 0)); pivot('chest', g['Spine'], g['Spine'] - g['Hips']); pivot('head', g['Neck'], g['Neck'] - g['Spine'])
for L, t in (('Right', 'r'), ('Left', 'l')):
    s, e, w_, p, k, a = (g[L + n] for n in ('Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'))
    pivot('sh' + t, s, s - g['Spine'], toward(e - s, down)); pivot('el' + t, e, V(0, -np.linalg.norm(e - s), 0), toward(w_ - e, down))
    pivot('hip' + t, p, p - g['Hips'], toward(k - p, down)); pivot('kn' + t, k, V(0, -np.linalg.norm(k - p), 0), toward(a - k, down)); pivot('ft' + t, a, V(0, -np.linalg.norm(a - k), 0))
gj, gw = np.zeros((len(P), 4), 'u1'), np.zeros((len(P), 4), int)
for i in range(len(P)):
    m = {}
    for k in range(4):
        if WW[i, k] > 0: n = PIV.index(MAP[JN[JJ[i, k]]]); m[n] = m.get(n, 0) + WW[i, k]
    for k, (n, x) in enumerate(sorted(m.items(), key=lambda x: -x[1])): gj[i, k] = n; gw[i, k] = round(x * 255)
    gw[i, 0] += 255 - gw[i].sum()
R = 1.9; b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
rd = lambda a: [round(float(x), 5) for x in np.ravel(a)]
data = {'joints': {k: {'at': rd(at_[k]), 'inv': rd(inv_[k])} for k in PIV},
        'g': {'R': R, 'n': len(P), 'p': b64(np.round(G(P) / R * 32767).astype('<i2')), 'nn': b64(np.round(NR * V(-1, 1, -1) * 127).astype('i1')), 'uv': b64(np.round(np.clip(UV, 0, 1) * V(1, -1) * 65535 + V(0, 65535)).astype('<u2')),
              'i': b64(T.reshape(-1).astype('<u2')), 'i32': False, 'si': b64(gj), 'sw': b64(gw.astype('u1'))}}
with open(OUTJS, 'w') as fh:
    fh.write('// Generated by tools/make-kori.py. Do not edit. joints: pivot offset and inverse bind (3x4, rows); g: the skinned mesh.\n')
    fh.write('export default ' + json.dumps(data, separators=(',', ':')) + ';\n')
img.save(OUTTEX, 'WEBP', quality=88, method=6)
print('game height', G(P)[:, 1].max(), {k: rd(v) for k, v in at_.items()}, 'bytes', os.path.getsize(OUTGLB), os.path.getsize(OUTJS), os.path.getsize(OUTTEX))

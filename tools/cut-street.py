"""Street models (CC0 glTF in assets-src/models/street) -> src/assets/streetModels.js.
Each model keeps its triangles (but for the cars' wheels, which are rebuilt with fewer) and loses its texture: every triangle takes one colour, sampled at its
UV centre (or the material colour), dusted towards the game's sun-bleached palette. So all of them
share one untextured vertex-colour material and merge with each other.
Run: python3 tools/cut-street.py   (needs Pillow, numpy and meshoptimizer)
Out, per model: R (metres of int16 full scale), p (positions), i (triangle corners), c (palette index per
triangle), pal (sRGB bytes), paint (the first `paint` palette colours are car paint: grey levels to multiply
by the wreck's own colour), size [x, y, z], tris. Every model stands centred on y = 0, long side along z
for the cars."""
import base64, io, json, math, os, struct
import meshoptimizer
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'assets-src', 'models', 'street')
OUT = os.path.join(HERE, '..', 'src', 'assets', 'streetModels.js')
CAR = 4.32 / 0.94  # KayKit cars are 0.94 units long
# name: (file, scale, UV cells (16 x 4 grid) that hold the car's paint)
MODELS = {
    'sedan': ('car_sedan.gltf', CAR, {(4, 1), (5, 1)}),
    'hatchback': ('car_hatchback.gltf', CAR, {(8, 1), (9, 1)}),
    'wagon': ('car_stationwagon.gltf', CAR, {(4, 2), (5, 2)}),
    'sedanPile': ('car_sedan.gltf', CAR, {(4, 1), (5, 1)}),
    'hatchbackPile': ('car_hatchback.gltf', CAR, {(8, 1), (9, 1)}),
    'wagonPile': ('car_stationwagon.gltf', CAR, {(4, 2), (5, 2)}),
    'taxi': ('car_taxi.gltf', CAR, set()),
    'police': ('car_police.gltf', CAR, set()),
    'barrierTall': ('TrafficBarrier_1.gltf', 1, set()),
    'barrierLow': ('TrafficBarrier_2.gltf', 1, set()),
    'barrierPlastic': ('PlasticBarrier.gltf', 1.4, set()),
    'pallet': ('Pallet.gltf', 1, set()),
    'palletBroken': ('Pallet_Broken.gltf', 1, set()),
    'barrel': ('Barrel.gltf', 1, set()),
    'tires': ('Wheels_Stack.gltf', 1.2, set()),
    'trashBag': ('TrashBag_1.gltf', 1, set()),
    'cone': ('TrafficCone_1.gltf', 1, set()),
    'hydrant': ('FireHydrant.gltf', 1, set()),
    'cinderBlock': ('CinderBlock.gltf', 1, set()),
    'acUnit': ('AC.glb', 1.6, set()),
    'acStack': ('AC_Stacked.glb', 1.7, set()),
    'mast': ('Antenna_1.glb', 2.0, set()),
    'dish': ('Antenna_2.glb', 1.6, set()),
}
# Models a ward repeats a lot, cut to about this many triangles.
TRIS = {'barrel': 150, 'acUnit': 340, 'acStack': 460, 'dish': 300, 'trashBag': 200, 'tires': 420, 'hydrant': 260, 'barrierPlastic': 260, 'cinderBlock': 140}
# Cars whose panels and trim (lights, bumpers, underside) are thinned; the taxi and police liveries are left alone.
# The *Pile ones are for the heaps that close roads, a few hundred cars a ward: thinner still, simpler wheels.
CARS = {'sedan': 0.4, 'hatchback': 0.4, 'wagon': 0.4, 'sedanPile': 0.22, 'hatchbackPile': 0.22, 'wagonPile': 0.22}
WHEEL = ((38, 34, 32), (150, 150, 146))  # tyre, hub
COMP = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def load(name):
    with open(os.path.join(SRC, name), 'rb') as f:
        raw = f.read()
    bins = []
    if raw[:4] == b'glTF':
        n = struct.unpack_from('<I', raw, 12)[0]
        g = json.loads(raw[20:20 + n])
        bins = [raw[28 + n:]]
    else:
        g = json.loads(raw)
        for b in g['buffers']:
            u = b['uri']
            bins.append(base64.b64decode(u.split(',', 1)[1]) if u.startswith('data:') else open(os.path.join(SRC, u), 'rb').read())
    return g, bins


def accessor(g, bins, i):
    a = g['accessors'][i]
    v = g['bufferViews'][a['bufferView']]
    c, w = COMP[a['componentType']], WIDTH[a['type']]
    size = struct.calcsize(c) * w
    step, at = v.get('byteStride') or size, v.get('byteOffset', 0) + a.get('byteOffset', 0)
    data = bins[v['buffer']]
    return [struct.unpack_from(f'<{w}{c}', data, at + k * step) for k in range(a['count'])]


def image(g, bins, i):
    im = g['images'][i]
    if 'bufferView' in im:
        v = g['bufferViews'][im['bufferView']]
        o = v.get('byteOffset', 0)
        return Image.open(io.BytesIO(bins[v['buffer']][o:o + v['byteLength']])).convert('RGB')
    return Image.open(os.path.join(SRC, im['uri'])).convert('RGB')


def mat_of(n):
    if 'matrix' in n:
        m = n['matrix']
        return [[m[c * 4 + r] for c in range(4)] for r in range(3)]
    x, y, z, w = n.get('rotation', (0, 0, 0, 1))
    s, t = n.get('scale', (1, 1, 1)), n.get('translation', (0, 0, 0))
    R = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[R[r][c] * s[c] for c in range(3)] + [t[r]] for r in range(3)]


def mul(a, b):
    return [[sum(a[r][k] * b[k][c] for k in range(3)) + (a[r][3] if c == 3 else 0) for c in range(4)] for r in range(3)]


def srgb(v):
    return 255 * (12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055)


def dust(c):  # less saturated, blacks lifted, a little sand over everything
    lum = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
    return tuple(int(min(255, max(0, round((lum + (v - lum) * 0.68) * 0.86 + d * 0.14)) // 6 * 6)) for v, d in zip(c, (168, 146, 112)))


def wheel(tris, N):  # a car's modelled wheel -> an N-sided tyre with a hub: 44 triangles for 144 at N = 8
    pts = [p for t in tris for p in t[0]]
    lo, hi = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
    cy, cz, r = (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, (hi[1] - lo[1]) / 2
    side = 1 if lo[0] + hi[0] > 0 else -1
    out, back = (hi[0], lo[0]) if side > 0 else (lo[0], hi[0])
    ring = lambda x, q: [(x, cy + q * math.cos((k + 0.5) * math.tau / N), cz + q * math.sin((k + 0.5) * math.tau / N)) for k in range(N)]
    tyre, hub = WHEEL
    A, B, H, res = ring(out, r), ring(back, r), ring(out, r * 0.55), []
    def tri(a, b, c, col):
        res.append(([a, b, c] if side > 0 else [a, c, b], col, False))
    for k in range(N):
        n = (k + 1) % N
        tri(H[k], A[k], A[n], tyre); tri(H[k], A[n], H[n], tyre)
        tri(A[k], B[k], B[n], tyre); tri(A[k], B[n], A[n], tyre)
        if 0 < k < N - 1:
            tri(H[0], H[k], H[n], hub); tri(B[0], B[n], B[k], tyre)
    return res


def simplify(tris, want, lock=False):
    """Edge collapse; each new triangle takes the colour of the old one it lies on. `lock` holds open edges
    still, so a window cut out of a panel stays open."""
    if len(tris) <= want:
        return tris
    at, F = {}, []
    for q, _, _ in tris:
        F.append([at.setdefault(tuple(round(v, 4) for v in p), len(at)) for p in q])
    P, F = np.array(list(at), dtype=np.float32), np.array(F, dtype=np.uint32)
    out = np.zeros(F.size, dtype=np.uint32)
    n = meshoptimizer.simplify(out, F.ravel(), P, target_index_count=want * 3, target_error=0.04, options=meshoptimizer.SIMPLIFY_LOCK_BORDER if lock else 0)
    new = P[out[:n].reshape(-1, 3)]

    def frame(T):
        m = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
        return T.mean(axis=1), m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-12)
    (c0, n0), (c1, n1) = frame(P[F]), frame(new)
    size = np.ptp(P, axis=0).max()
    near = (np.linalg.norm(c1[:, None] - c0[None], axis=2) / size + 0.15 * (1 - n1 @ n0.T)).argmin(axis=1)
    return [([tuple(map(float, v)) for v in q], tris[k][1], tris[k][2]) for q, k in zip(new, near)]


def cut(name, file, scale, paint_cells):
    g, bins = load(file)
    images, tris = {}, []  # tris: (three points, colour, is paint)

    def visit(i, m):
        n = g['nodes'][i]
        m, first = mul(m, mat_of(n)), len(tris)
        for p in g['meshes'][n['mesh']]['primitives'] if 'mesh' in n else []:
            P = [tuple(sum(m[r][k] * v[k] for k in range(3)) + m[r][3] for r in range(3)) for v in accessor(g, bins, p['attributes']['POSITION'])]
            I = [q[0] for q in accessor(g, bins, p['indices'])] if 'indices' in p else list(range(len(P)))
            pbr = g['materials'][p['material']].get('pbrMetallicRoughness', {})
            tex, U = pbr.get('baseColorTexture'), None
            if tex:
                src = g['textures'][tex['index']]['source']
                if src not in images:
                    images[src] = image(g, bins, src)
                im, U = images[src], accessor(g, bins, p['attributes']['TEXCOORD_0'])
            flat = tuple(srgb(v) for v in pbr.get('baseColorFactor', (1, 1, 1, 1))[:3])
            for t in range(0, len(I), 3):
                a = I[t:t + 3]
                c, paint = flat, False
                if U:
                    u, v = (sum(U[k][d] for k in a) / 3 % 1 for d in (0, 1))
                    c = im.getpixel((min(im.width - 1, int(u * im.width)), min(im.height - 1, int(v * im.height))))
                    paint = (int(u * 16), int(v * 16) // 4) in paint_cells
                tris.append(([P[k] for k in a], c, paint))
        if '_wheel_' in n.get('name', ''):
            tris[first:] = wheel(tris[first:], 6 if name.endswith('Pile') else 8)
        for ch in n.get('children', []):
            visit(ch, m)

    for r in g['scenes'][g.get('scene', 0)]['nodes']:
        visit(r, [[scale, 0, 0, 0], [0, scale, 0, 0], [0, 0, scale, 0]])
    if name in TRIS:
        # The air-conditioners' fans and pipes are parts of their own: cut each colour alone, so none bleeds.
        parts = [[t for t in tris if t[1] == c] for c in sorted({t[1] for t in tris})] if name.startswith('ac') else [tris]
        tris = [t for p in parts for t in simplify(p, max(12, TRIS[name] * len(p) // len(tris)))]
    if name in CARS:
        glass = lambda c: 114 <= c[0] <= 126 and c[0] - c[2] == 18
        trim = [t for t in tris if not t[2] and t[1] not in WHEEL and not glass(dust(t[1]))]
        paint = [t for t in tris if t[2]]
        rest = [t for t in tris if not t[2] and (t[1] in WHEEL or glass(dust(t[1])))]
        tris = rest + simplify(paint, int(len(paint) * CARS[name]), lock=True) + simplify(trim, int(len(trim) * CARS[name]))
    pts = [p for t in tris for p in t[0]]
    lo, hi = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
    off = ((lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2)
    size = [round(hi[k] - lo[k], 3) for k in range(3)]
    R = round(max(size) + 0.01, 3)
    # Paint becomes a grey level around the panel's mean brightness; everything else a dusted colour.
    lum = lambda c: 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
    painted = [lum(c) for _, c, p in tris if p]
    mean = sum(painted) / len(painted) if painted else 1
    key = lambda c, p: (0, (min(255, int(200 * lum(c) / mean) // 8 * 8),) * 3) if p else (1, dust(c))
    keys = sorted({key(c, p) for _, c, p in tris})
    assert len(keys) < 256, name
    at, verts, idx, col = {k: i for i, k in enumerate(keys)}, {}, [], []
    for q, c, p in tris:
        f = [verts.setdefault(tuple(round((v[k] - off[k]) / R * 32767) for k in range(3)), len(verts)) for v in q]
        if len(set(f)) < 3:
            continue  # collapsed to a line
        idx += f
        col.append(at[key(c, p)])
    b64 = lambda f, a: base64.b64encode(struct.pack(f'<{len(a)}{f}', *a)).decode()
    return {'R': R, 'p': b64('h', [v for q in verts for v in q]), 'i': b64('H', idx), 'c': b64('B', col), 'pal': b64('B', [v for k in keys for v in k[1]]),
            'paint': sum(1 for k in keys if k[0] == 0), 'size': size, 'tris': len(col)}


out = {n: cut(n, *a) for n, a in MODELS.items()}
with open(OUT, 'w') as f:
    f.write('// Generated by tools/cut-street.py from assets-src/models/street. Cars: "City Builder Bits" by Kay Lousberg (KayKit);\n'
            '// props: "Zombie Apocalypse Kit" and "Cyberpunk Game Kit" by Quaternius. All CC0. Do not edit.\n'
            f'export default {json.dumps(out, separators=(",", ":"))};\n')
for n, m in out.items():
    print(f"{n:15} {m['tris']:5} tris  {m['size']}  {len(m['pal']) // 4} colours, {m['paint']} paint")
print(os.path.getsize(OUT) // 1024, 'KB')

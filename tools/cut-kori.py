# Headless Blender: bake a rigged figure with Mixamo bone names (the trooper; KORI is now built and
# skinned by tools/make-kori.py) onto the humanoid pivot skeleton used by
# src/game/humanoid.js (pelvis/chest/head + sh/el/hip/kn per side), like tools/cut-robot.py.
# Each triangle goes to the pivot of the bone that carries most of its skin weight. Limb pieces are
# rotated so the segment hangs straight down (-Y), facing -Z. Keeps the figure's own UVs and texture.
# Run: python3 -I tools/cut-kori.py assets-src/models/trooper.glb src/assets/trooperModel.js public/models/trooper.webp 4000
import bpy, sys, os, base64, json, numpy as np
from mathutils import Vector, Matrix

src, outjs, outtex = sys.argv[1], sys.argv[2], sys.argv[3]
TRIS = int(sys.argv[4]) if len(sys.argv) > 4 else 3000
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
o = next(o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm)

# Fewer triangles for the game (skin weights are interpolated by the decimator).
tri0 = sum(len(p.vertices) - 2 for p in o.data.polygons)
if tri0 > TRIS:
    d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = TRIS / tri0
    bpy.context.view_layer.objects.active = o
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_move_to_index(modifier=d.name, index=0)
        bpy.ops.object.modifier_apply(modifier=d.name)

# Re-pose the rig into the game's rest pose first (arms and legs hanging straight down), so the
# skinned mesh bends smoothly into that pose and the rigid pieces line up without gaps when standing.
DOWN = Vector((0, 0, -1))
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
for L in ('Right', 'Left'):
    for n in ('Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg'):
        pb = arm.pose.bones['mixamorig:' + L + n]
        bpy.context.view_layer.update()
        q = (pb.tail - pb.head).normalized().rotation_difference(DOWN)
        M = Matrix.Translation(pb.head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pb.head)
        pb.matrix = M @ pb.matrix
bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
dg = bpy.context.evaluated_depsgraph_get()
oe = o.evaluated_get(dg)
me = bpy.data.meshes.new_from_object(oe, preserve_all_data_layers=True, depsgraph=dg)
me.calc_loop_triangles()

# Blender: Z up, figure faces -Y, its right hand at -X. Game: Y up, faces -Z, right hand at +X.
B = lambda n: arm.pose.bones['mixamorig:' + n].head.copy()  # posed joints, armature space
hips = B('Hips')
S = 0.98 / hips.z
def G(v): return Vector((-(v[0] - hips.x) * S, v[2] * S, (v[1] - hips.y) * S))

# Bone -> pivot (r = figure's right = game +X = side 1).
PIV = {'Hips': 'pelvis', 'Spine': 'chest', 'Spine2': 'chest', 'Neck': 'head', 'Head': 'head'}
for L, t in (('Right', 'r'), ('Left', 'l')):
    PIV.update({L + 'Shoulder': 'chest', L + 'Arm': 'sh' + t, L + 'ForeArm': 'el' + t, L + 'Hand': 'el' + t,
                L + 'UpLeg': 'hip' + t, L + 'Leg': 'kn' + t, L + 'Foot': 'kn' + t})
gname = {g.index: g.name.replace('mixamorig:', '') for g in o.vertex_groups}
vpiv = []
for v in me.vertices:
    w = {}
    for g in v.groups:
        p = PIV.get(gname.get(g.group))
        if p: w[p] = w.get(p, 0) + g.weight
    vpiv.append(w)

# Limb pieces keep only what lies close to the bone (radii in metres on the 1.7 m model).
def seg_dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)); return (a + ab * t - p).length
P = lambda n: arm.pose.bones['mixamorig:' + n]
LIMB = {}
for L, t in (('Right', 'r'), ('Left', 'l')):
    an = P(L + 'Foot').head
    # (segments, radius, torso pivot, only above this height): below the coat hem nothing is moved.
    LIMB['sh' + t] = ([(P(L + 'Arm').head, P(L + 'Arm').tail)], 0.075, 'chest', -1)
    LIMB['el' + t] = ([(P(L + 'ForeArm').head, P(L + 'Hand').head), (P(L + 'Hand').head, P(L + 'Hand').tail)], 0.08, 'chest', -1)
    LIMB['hip' + t] = ([(P(L + 'UpLeg').head, P(L + 'UpLeg').tail)], 0.12, 'pelvis', -1)
    LIMB['kn' + t] = ([(P(L + 'Leg').head, an)], 0.09, 'pelvis', P(L + 'Leg').head.z - 0.06)
uvl = me.uv_layers.active.data
try: cn = me.corner_normals
except AttributeError: cn = None
tris = {}
for t in me.loop_triangles:
    w = {}
    for vi in t.vertices:
        for p, x in vpiv[vi].items(): w[p] = w.get(p, 0) + x
    name = max(w, key=w.get) if w else 'chest'
    if name in LIMB:  # loose coat cloth far from the limb stays with the torso, so it doesn't tear off the arm or leg
        segs, r, parent, top = LIMB[name]
        c = sum((me.vertices[i].co for i in t.vertices), Vector()) / 3
        if c.z > top and min(seg_dist(c, a, b) for a, b in segs) > r: name = parent
    vs = []
    for k in range(3):
        li = t.loops[k]
        n = cn[li].vector if cn is not None else t.normal
        vs.append((G(me.vertices[t.vertices[k]].co), Vector((-n[0], n[2], n[1])), tuple(uvl[li].uv)))
    tris.setdefault(name, []).append(vs)

g = {k: G(B(n)) for k, n in (('hips', 'Hips'), ('spine', 'Spine'), ('neck', 'Neck'))}
for L, t in (('Right', 'r'), ('Left', 'l')):
    for k, n in (('sh', 'Arm'), ('el', 'ForeArm'), ('wr', 'Hand'), ('hip', 'UpLeg'), ('kn', 'Leg'), ('an', 'Foot')):
        g[k + t] = G(B(L + n))
down = Vector((0, -1, 0))
def frame(joint, a=None, b=None):
    R = Matrix.Identity(3)
    if a is not None: R = (b - a).normalized().rotation_difference(down).to_matrix()
    return lambda v: R @ (v - joint), R

piv = {
    'pelvis': ([0, g['hips'].y, 0], frame(g['hips'])),
    'chest': (list(g['spine'] - g['hips']), frame(g['spine'])),
    'head': (list(g['neck'] - g['spine']), frame(g['neck'])),
}
for t in ('r', 'l'):
    sh, el, wr, hp, kn, an = (g[k + t] for k in ('sh', 'el', 'wr', 'hip', 'kn', 'an'))
    piv['sh' + t] = (list(sh - g['spine']), frame(sh, sh, el))
    piv['el' + t] = ([0, -(el - sh).length, 0], frame(el, el, wr))
    piv['hip' + t] = (list(hp - g['hips']), frame(hp, hp, kn))
    piv['kn' + t] = ([0, -(kn - hp).length, 0], frame(kn, kn, an))

def b64(a): return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
R = 1.2
out = {}
for k, (at, (f, Rm)) in piv.items():
    P, N, U = [], [], []
    for tri in tris.get(k, []):
        for p, n, uv in tri: P.append(f(p)[:]); N.append((Rm @ n).normalized()[:]); U.append(uv)
    P = np.round(np.array(P) / R * 32767).astype('<i2'); N = np.round(np.array(N) * 127).astype('i1')
    U = np.round(np.clip(np.array(U), 0, 1) * 65535).astype('<u2')
    key = np.concatenate([P.view('<u2').astype(np.int64), N.astype(np.int64), U.astype(np.int64)], 1)  # weld identical corners
    uk, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    P, N, U, I = P[first], N[first], U[first], inv.reshape(-1).astype('<u2')
    out[k] = {'at': [round(float(x), 4) for x in at], 'g': {'R': R, 'n': len(P), 'p': b64(P), 'nn': b64(N), 'uv': b64(U), 'i': b64(I), 'i32': False}}
    print(k, 'tris', len(I) // 3, 'verts', len(P), 'at', out[k]['at'])

with open(outjs, 'w') as fh:
    fh.write('// Generated by tools/cut-kori.py from %s. Do not edit.\n' % os.path.relpath(src).replace(os.sep, '/'))
    fh.write('export default ' + json.dumps(out, separators=(',', ':')) + ';\n')

# Texture: KORI's own 512 px map, as WebP.
img = next(i for i in bpy.data.images if i.size[0] > 0)
w, h = img.size
sc = bpy.context.scene.render.image_settings
bpy.context.scene.view_settings.view_transform = 'Standard'; bpy.context.scene.view_settings.look = 'None'
sc.file_format = 'WEBP'; sc.quality = 88; sc.color_mode = 'RGB'
img.save_render(outtex, scene=bpy.context.scene)
print('height m', round(max(v.co.z for v in me.vertices) * S, 3), 'scale', round(S, 4), 'texture', w, h)

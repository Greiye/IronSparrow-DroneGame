#!/usr/bin/env python3
"""Bake climbing clips onto the game's pivot skeleton: writes src/game/climbClips.js.

Usage: bake-climb-clips.py path/to/Parkour-Movement/demo/models/soldier.glb

The clips are CC0 (Mesh2Motion), retargeted to a Mixamo rig in Greiye/Parkour-Movement. That rig faces +z in
a T-pose; the game's figures face -z with limbs hanging along -y, elbows bending +x and knees -x. Each frame
stores the pelvis offset (metres, for a 0.98 m hip height), then quaternions for pelvis, chest and head, then
per side (left, right) shoulder quaternion + elbow angle and hip quaternion + knee angle. Needs numpy.
"""
import json, os, struct, sys
import numpy as np

# game clip: (soldier clip, samples, loops)
CLIPS = {"hang": ("ledge_hang", 10, True), "climb": ("ledge_climb", 20, False), "leap": ("ledge_jump", 10, False), "pole": ("pole_climb", 14, True)}
HIP_HEIGHT = 0.98
TYPES = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path):
    b = open(path, "rb").read(); n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20:20 + n]), b[28 + n:]


def accessor(j, b, i):
    a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]; k = TYPES[a["type"]]
    assert a["componentType"] == 5126, "float accessors only"
    off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.ndarray((a["count"], k), "<f4", b, off, (v.get("byteStride", k * 4), 4)).astype(float)


def mat(q):
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])


def quat(m):
    w, v = np.linalg.eigh(np.array([
        [m[0,0]-m[1,1]-m[2,2], m[0,1]+m[1,0], m[0,2]+m[2,0], m[2,1]-m[1,2]],
        [m[0,1]+m[1,0], m[1,1]-m[0,0]-m[2,2], m[1,2]+m[2,1], m[0,2]-m[2,0]],
        [m[0,2]+m[2,0], m[1,2]+m[2,1], m[2,2]-m[0,0]-m[1,1], m[1,0]-m[0,1]],
        [m[2,1]-m[1,2], m[0,2]-m[2,0], m[1,0]-m[0,1], m[0,0]+m[1,1]+m[2,2]]]) / 3)
    q = v[:, 3]
    return q if q[3] >= 0 else -q


def unit(v): return v / np.linalg.norm(v)


class Rig:
    def __init__(self, path):
        self.j, self.b = load(path); self.n = self.j["nodes"]
        self.id = {n["name"].split(":")[-1]: i for i, n in enumerate(self.n)}
        self.up = {c: i for i, n in enumerate(self.n) for c in n.get("children", [])}
        self.anims = {a["name"]: a for a in self.j["animations"]}
        self.rest = self.pose({})

    def pose(self, over):
        """World rotation and position of every node, with (node, path) overrides."""
        out = {}
        def at(i):
            if i in out: return out[i]
            n = self.n[i]
            s = np.array(n.get("scale", [1, 1, 1]), float)
            r = mat(np.array(over.get((i, "rotation"), n.get("rotation", [0, 0, 0, 1])), float)); t = np.array(over.get((i, "translation"), n.get("translation", [0, 0, 0])), float)
            if i in self.up:
                R, P, S = at(self.up[i]); out[i] = (R @ r, P + R @ (S * t), S * s)
            else: out[i] = (r, t, s)
            return out[i]
        for i in range(len(self.n)): at(i)
        return out

    def frame(self, clip, t):
        over = {}
        a = self.anims[clip]
        for c in a["channels"]:
            s = a["samplers"][c["sampler"]]; T = accessor(self.j, self.b, s["input"])[:, 0]; V = accessor(self.j, self.b, s["output"])
            i = int(np.clip(np.searchsorted(T, t, "right") - 1, 0, len(T) - 1)); k = min(i + 1, len(T) - 1)
            f = 0 if k == i else np.clip((t - T[i]) / (T[k] - T[i]), 0, 1)
            p, q = V[i], V[k]
            if c["target"]["path"] == "rotation" and p @ q < 0: q = -q
            over[(c["target"]["node"], c["target"]["path"])] = p + (q - p) * f
        return self.pose(over)

    def length(self, clip): return max(accessor(self.j, self.b, s["input"])[-1, 0] for s in self.anims[clip]["samplers"])


FLIP = np.diag([-1.0, 1.0, -1.0])  # half a turn about y: +z facing -> -z facing


def limb(rig, W, parent, a, b, c, sign):
    """Joint rotation (in the parent's frame) and hinge angle for a two-bone limb a-b-c."""
    d1 = parent.T @ FLIP @ unit(W[rig.id[b]][1] - W[rig.id[a]][1]); d2 = parent.T @ FLIP @ unit(W[rig.id[c]][1] - W[rig.id[b]][1])
    ang = np.arccos(np.clip(d1 @ d2, -1, 1))
    bend = np.cross(d1, d2) * sign
    # A nearly straight limb has no clear hinge: lean on the body's own x axis there.
    k = np.clip((np.linalg.norm(bend) - 0.1) / 0.3, 0, 1)
    side = np.array([1.0, 0, 0]); side = side - d1 * (side @ d1)
    x = (unit(bend) * k if k > 0 else 0) + side * (1 - k)
    x = unit(x - d1 * (x @ d1)); y = -d1
    return quat(np.stack([x, y, np.cross(x, y)], 1)), sign * ang


def bake(rig, clip, samples, loop):
    hips = rig.rest[rig.id["Hips"]][1]; k = HIP_HEIGHT / hips[1]
    L = rig.length(clip); rows = []
    for i in range(samples):
        W = rig.frame(clip, L * i / (samples if loop else samples - 1))
        turn = lambda name: FLIP @ W[rig.id[name]][0] @ rig.rest[rig.id[name]][0].T @ FLIP
        pelvis, chest, head = turn("Hips"), turn("Spine2"), turn("Head")
        row = list(FLIP @ (W[rig.id["Hips"]][1] - hips) * k)
        row += [*quat(pelvis), *quat(pelvis.T @ chest), *quat(chest.T @ head)]
        for S in ("Left", "Right"):
            q, a = limb(rig, W, chest, f"{S}Arm", f"{S}ForeArm", f"{S}Hand", 1); row += [*q, a]
            q, a = limb(rig, W, pelvis, f"{S}UpLeg", f"{S}Leg", f"{S}Foot", -1); row += [*q, a]
        rows.append(row)
    return L, rows


def main(src):
    rig = Rig(src)
    out = ["// Generated by tools/bake-climb-clips.py from Greiye/Parkour-Movement demo/models/soldier.glb. Do not edit by hand.",
           "// Clips: Mesh2Motion, CC0 1.0. Row layout: see the tool; read by climbPose.js.", "export const CLIPS = {"]
    for name, (clip, samples, loop) in CLIPS.items():
        L, rows = bake(rig, clip, samples, loop)
        out.append(f"  {name}: {{ dur: {L:.3g}, loop: {str(loop).lower()}, rows: [")
        out += ["    [" + ",".join(f"{v:.3f}".rstrip("0").rstrip(".").replace("-0.", "-.").replace("0.", ".", 1) if abs(v) < 1 and abs(v) >= 0.0005 else (f"{v:.3f}".rstrip("0").rstrip(".") if abs(v) >= 1 else "0") for v in r) + "]," for r in rows]
        out.append("  ] },")
    out.append("};\n")
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "game", "climbClips.js")
    open(path, "w").write("\n".join(out))


if __name__ == "__main__": main(sys.argv[1])

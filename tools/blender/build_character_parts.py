"""
Vacation Cabin Simulator: modular character parts generator.

Models stylized, low-poly character parts entirely from code, bakes one shared
512×512 atlas per set (colour with ambient occlusion multiplied in, plus a
tangent-space normal map) and exports Draco-compressed GLBs for the game:

    public/assets/characters/body.glb             male + female heads, hands, bare arms, glasses
    public/assets/characters/hair.glb             6 hairstyles (crop, swept, curly, bob, long, bun)
    public/assets/characters/outfit_<id>.glb      flannel, knit, puffer, overalls, fleece

Run on a Mac with Blender installed (from the repo root):

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_character_parts.py

or with the `bpy` Python module (pip install bpy):

    python tools/blender/build_character_parts.py

Options (after `--` when using the Blender binary):

    --out-dir PATH    output folder         (default: public/assets/characters)
    --sets LIST       comma-separated sets  (default: all; e.g. body,hair,flannel)
    --size N          atlas size px         (default: 512, max 512 for the iOS budget)
    --samples N       AO bake samples       (default: 48)
    --blend PATH      also save the last generated .blend for hand-tweaking

How the game uses the files (keep in sync with src/engine/character/):
  * every set has "variant" empties (custom properties: slot, variant, ...);
    their children are parts with a "socket" property naming the rig pivot
    they attach to: hips, spine, head, armL/R, foreL/R (elbow), legL/R, shinL/R (knee)
  * each part's origin IS its socket, modelled in metres in the socket's local
    space, so the game attaches it at (0, 0, 0) of that pivot
  * optional parts carry "optional": "glasses" (older adults) or "bareArms"
    (shown when the outfit's variant says bareArms: true)
  * materials named Skin, Brow and Hair are tinted at runtime (skin tone and hair
    colour), so their atlas is near-white detail + AO; outfits bake full colour
  * Blender axes: +X = the character's left, -Y = front, +Z = up. glTF export turns
    -Y into +Z, the direction the game's characters face
  * worst-case combination (body with all optional parts + biggest hair + biggest
    outfit) must stay under 10,000 triangles; the script stops if it doesn't

Everything here is original work, MIT licensed like the rest of the repo.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import struct
import sys

import bpy  # must come first: bmesh/mathutils load with it when using the bpy module
import bmesh
import numpy as np
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUTFITS = ("flannel", "knit", "puffer", "overalls", "fleece")
HAIRSTYLES = ("crop", "swept", "curly", "bob", "long", "bun")
ALL_SETS = ("body", "hair") + OUTFITS
TRI_BUDGET = 10_000


def parse_args() -> argparse.Namespace:
    # Inside Blender (`Blender -b -P script.py -- --opt`), sys.argv holds
    # Blender's own flags: only what follows "--" is ours. As a plain Python
    # script (pip `bpy`), everything after the script name is ours.
    if "--" in sys.argv:
        argv = sys.argv[sys.argv.index("--") + 1 :]
    elif os.path.basename(sys.argv[0]).lower().startswith("blender"):
        argv = []
    else:
        argv = sys.argv[1:]
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out-dir", default=os.path.join(REPO_ROOT, "public", "assets", "characters"))
    p.add_argument("--sets", default=",".join(ALL_SETS))
    p.add_argument("--size", type=int, default=512)
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--blend", default=None)
    args = p.parse_args(argv)
    if args.size > 512:
        p.error("--size must be <= 512 (character atlas budget)")
    args.sets = [s.strip() for s in args.sets.split(",") if s.strip()]
    for s in args.sets:
        if s not in ALL_SETS:
            p.error(f"unknown set {s!r}; choose from {', '.join(ALL_SETS)}")
    return args


# ---------------------------------------------------------------------------
# Rig sockets, in Blender axes (metres, male proportions, feet at z = 0).
# Keep in sync with src/engine/character/rig.ts.
# ---------------------------------------------------------------------------

SOCKETS = {
    "hips": (0.0, 0.0, 0.74),
    "spine": (0.0, 0.0, 0.78),
    "head": (0.0, 0.0, 1.38),
    "armL": (0.235, 0.0, 1.22),
    "armR": (-0.235, 0.0, 1.22),
    "foreL": (0.235, 0.0, 0.95),  # elbow: 0.27 below the shoulder
    "foreR": (-0.235, 0.0, 0.95),
    "legL": (0.09, 0.0, 0.74),
    "legR": (-0.09, 0.0, 0.74),
    "shinL": (0.09, 0.0, 0.38),  # knee: 0.36 below the hip
    "shinR": (-0.09, 0.0, 0.38),
}
HEAD_R = 0.15
HEAD_CZ = 0.14  # head centre above the head socket (neck base)
GROUND = -0.38  # ground in shin-socket space

# ---------------------------------------------------------------------------
# Small maths helpers
# ---------------------------------------------------------------------------


def clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if x < lo else hi if x > hi else x


def smoothstep(e0: float, e1: float, x: float) -> float:
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def table(points: list[tuple[float, float]], x: float) -> float:
    """Piecewise-linear lookup."""
    if x <= points[0][0]:
        return points[0][1]
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x <= x1:
            return lerp(y0, y1, (x - x0) / (x1 - x0))
    return points[-1][1]


def gauss(x: float, w: float) -> float:
    return math.exp(-(x * x) / (w * w))


def hex_rgba(h: str):
    h = h.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


# ---------------------------------------------------------------------------
# Mesh builders (bmesh). Everything is built in socket-local space.
# ---------------------------------------------------------------------------


def superellipse(a: float, rx: float, ry: float, sq: float) -> tuple[float, float]:
    c, s = math.cos(a), math.sin(a)
    e = 2.0 / sq
    return math.copysign(abs(c) ** e, c) * rx, math.copysign(abs(s) ** e, s) * ry


def bm_loft(rings, segs: int, caps=(True, True), poles=(0.0, 0.0), sq: float = 2.0, wobble=None) -> bmesh.types.BMesh:
    """Closed tube through horizontal rings (z, rx, ry[, cx, cy]); quads, fan caps.
    Angle 0 = +X, angle pi/2 = +Y (back), so the front of a ring is at 3pi/2."""
    bm = bmesh.new()
    loops = []
    for r in rings:
        z, rx, ry = r[0], r[1], r[2]
        cx = r[3] if len(r) > 3 else 0.0
        cy = r[4] if len(r) > 4 else 0.0
        ring = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            x, y = superellipse(a, rx, ry, sq)
            k = wobble(a, z) if wobble else 1.0
            ring.append(bm.verts.new((cx + x * k, cy + y * k, z)))
        loops.append(ring)
    for r0, r1 in zip(loops, loops[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    for end, (ring, spec, dz) in enumerate(((loops[0], rings[0], poles[0]), (loops[-1], rings[-1], poles[1]))):
        if not caps[end]:
            continue
        cx = spec[3] if len(spec) > 3 else 0.0
        cy = spec[4] if len(spec) > 4 else 0.0
        pole = bm.verts.new((cx, cy, spec[0] + dz))
        for i in range(segs):
            bm.faces.new((ring[(i + 1) % segs], ring[i], pole))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_tube(points, radius, segs: int = 6, caps: bool = True, closed: bool = False, scale=(1.0, 1.0), side=None) -> bmesh.types.BMesh:
    """Sweeps a (possibly flattened) circle along a polyline with parallel-transport frames.
    `side` hints the direction of the cross-section's first axis (scale[0])."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    radii = list(radius) if isinstance(radius, (list, tuple)) else [radius] * n
    tangents = []
    for i in range(n):
        if closed:
            t = pts[(i + 1) % n] - pts[i - 1]
        else:
            t = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
        tangents.append(t.normalized())
    hint = Vector(side) if side else (Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0)))
    nrm = (hint - tangents[0] * hint.dot(tangents[0])).normalized()
    bm = bmesh.new()
    rings = []
    for p, t, r in zip(pts, tangents, radii):
        nrm = (nrm - t * nrm.dot(t)).normalized()
        b = t.cross(nrm).normalized()
        ring = []
        for k in range(segs):
            a = 2 * math.pi * k / segs
            ring.append(bm.verts.new(p + nrm * (math.cos(a) * r * scale[0]) + b * (math.sin(a) * r * scale[1])))
        rings.append(ring)
    pairs = list(zip(rings, rings[1:]))
    if closed:
        pairs.append((rings[-1], rings[0]))
    for r0, r1 in pairs:
        for k in range(segs):
            j = (k + 1) % segs
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    if caps and not closed:
        for ring, p in ((rings[0], pts[0]), (rings[-1], pts[-1])):
            c = bm.verts.new(p)
            for k in range(segs):
                bm.faces.new((ring[(k + 1) % segs], ring[k], c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_sphere(center, radius: float, u: int = 10, v: int = 8, scale=(1.0, 1.0, 1.0)) -> bmesh.types.BMesh:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=radius)
    for vert in bm.verts:
        vert.co = Vector((vert.co.x * scale[0], vert.co.y * scale[1], vert.co.z * scale[2])) + Vector(center)
    return bm


def bm_box(center, size, bevel: float = 0.003, rot=(0.0, 0.0, 0.0)) -> bmesh.types.BMesh:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for vert in bm.verts:
        vert.co = Vector((vert.co.x * size[0], vert.co.y * size[1], vert.co.z * size[2]))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES", profile=0.5)
    m = Euler(rot).to_matrix()
    for vert in bm.verts:
        vert.co = m @ vert.co + Vector(center)
    return bm


def bm_transform(bm: bmesh.types.BMesh, fn) -> bmesh.types.BMesh:
    for vert in bm.verts:
        vert.co = Vector(fn(vert.co.copy()))
    bm.normal_update()
    return bm


def foot_to_blender(co: Vector) -> Vector:
    """Feet are lofted along +z = forward; map to Blender (forward = -Y, up = +Z)."""
    return Vector((co.x, -co.z, co.y))


# ---------------------------------------------------------------------------
# Scene / object helpers
# ---------------------------------------------------------------------------


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def enable_nodes(mat: bpy.types.Material) -> None:
    """Materials always use nodes from Blender 5.0; older versions need the flag."""
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True


class Part:
    def __init__(self, obj, variant: str, socket: str, atlas: bool, optional: str | None):
        self.obj = obj
        self.variant = variant
        self.socket = socket
        self.atlas = atlas
        self.optional = optional


class SetBuilder:
    """Collects the objects of one set (one GLB), laid out one variant per metre along X."""

    def __init__(self, set_id: str, slot: str):
        self.set_id = set_id
        self.slot = slot
        self.parts: list[Part] = []
        self.variants: dict[str, dict] = {}
        self.uv_weight: dict[str, float] = {}

    def variant(self, name: str, **extras) -> None:
        self.variants[name] = {"offset": len(self.variants) * 1.0, **extras}

    def add(self, bm, name: str, mat, variant: str, socket: str, atlas: bool = True, optional: str | None = None, smooth: bool = True, uv_weight: float = 1.0):
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        mesh.materials.append(mat)
        for poly in mesh.polygons:
            poly.use_smooth = smooth
        sx, sy, sz = SOCKETS[socket]
        obj.location = (sx + self.variants[variant]["offset"], sy, sz)
        self.parts.append(Part(obj, variant, socket, atlas, optional))
        self.uv_weight[obj.name] = uv_weight
        return obj


# ---------------------------------------------------------------------------
# Materials. Bake sources are procedural node trees; the final export material
# is one atlas (colour + normal) per set plus a few flat colours.
# ---------------------------------------------------------------------------


class NB:
    """Tiny node-tree builder for procedural bake materials."""

    def __init__(self, name: str, roughness: float = 0.8):
        self.mat = bpy.data.materials.new(name)
        enable_nodes(self.mat)
        nt = self.mat.node_tree
        nt.nodes.clear()
        self.nt = nt
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        self.bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(self.bsdf.outputs["BSDF"], out.inputs["Surface"])
        self.bsdf.inputs["Roughness"].default_value = roughness
        self.obj = nt.nodes.new("ShaderNodeTexCoord").outputs["Object"]

    def _set(self, sock, value) -> None:
        if isinstance(value, bpy.types.NodeSocket):
            self.nt.links.new(value, sock)
        else:
            sock.default_value = value

    def math(self, op: str, a, b=0.0, c=None):
        n = self.nt.nodes.new("ShaderNodeMath")
        n.operation = op
        self._set(n.inputs[0], a)
        self._set(n.inputs[1], b)
        if c is not None:
            self._set(n.inputs[2], c)
        return n.outputs[0]

    def sep(self, vec=None):
        n = self.nt.nodes.new("ShaderNodeSeparateXYZ")
        self.nt.links.new(vec or self.obj, n.inputs[0])
        return n.outputs["X"], n.outputs["Y"], n.outputs["Z"]

    def vec(self, x, y, z):
        n = self.nt.nodes.new("ShaderNodeCombineXYZ")
        for i, v in enumerate((x, y, z)):
            self._set(n.inputs[i], v)
        return n.outputs[0]

    def noise(self, vec, scale: float, detail: float = 2.0, distortion: float = 0.0):
        n = self.nt.nodes.new("ShaderNodeTexNoise")
        self.nt.links.new(vec, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Distortion"].default_value = distortion
        return n.outputs["Fac"]

    def wave(self, vec, scale: float, distortion: float = 0.0, detail: float = 0.0, direction: str = "X", kind: str = "BANDS"):
        n = self.nt.nodes.new("ShaderNodeTexWave")
        n.wave_type = kind
        if kind == "BANDS":
            n.bands_direction = direction
        else:
            n.rings_direction = direction
        self.nt.links.new(vec, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Distortion"].default_value = distortion
        n.inputs["Detail"].default_value = detail
        return n.outputs["Fac"]

    def rgb(self, hex_color: str):
        n = self.nt.nodes.new("ShaderNodeRGB")
        n.outputs[0].default_value = hex_rgba(hex_color)
        return n.outputs[0]

    def mix(self, fac, a, b, blend: str = "MIX"):
        n = self.nt.nodes.new("ShaderNodeMix")
        n.data_type = "RGBA"
        n.blend_type = blend
        pick = lambda socks, name: next(s for s in socks if s.name == name and s.type == "RGBA")  # noqa: E731
        fac_in = next(s for s in n.inputs if s.name == "Factor" and s.type == "VALUE")
        self._set(fac_in, fac)
        self._set(pick(n.inputs, "A"), a if isinstance(a, bpy.types.NodeSocket) else hex_rgba(a))
        self._set(pick(n.inputs, "B"), b if isinstance(b, bpy.types.NodeSocket) else hex_rgba(b))
        return pick(n.outputs, "Result")

    def mask_box(self, lo, hi, soft: float = 0.002):
        """1 inside the object-space box lo..hi (None = unbounded on that axis)."""
        x, y, z = self.sep()
        m = 1.0
        for axis, a, b in zip((x, y, z), lo, hi):
            if a is not None:
                m = self.math("MULTIPLY", m, self.math("GREATER_THAN", axis, a))
            if b is not None:
                m = self.math("MULTIPLY", m, self.math("LESS_THAN", axis, b))
        return m

    def base(self, color) -> None:
        self._set(self.bsdf.inputs["Base Color"], color if isinstance(color, bpy.types.NodeSocket) else hex_rgba(color))

    def bump(self, height, strength: float, distance: float = 0.004) -> None:
        n = self.nt.nodes.new("ShaderNodeBump")
        n.inputs["Strength"].default_value = strength
        n.inputs["Distance"].default_value = distance
        self.nt.links.new(height, n.inputs["Height"])
        self.nt.links.new(n.outputs["Normal"], self.bsdf.inputs["Normal"])


def solid(name: str, color: str, roughness: float = 0.6):
    nb = NB(name, roughness)
    nb.base(color)
    return nb.mat


# ---- Skin / hair (tinted at runtime: near-white detail) ---------------------


def skin_material():
    nb = NB("SkinBake", 0.6)
    x, y, z = nb.sep()
    # Cheek blush, mirrored: distance from (|x|, y, z) to the cheek point.
    ax = nb.math("ABSOLUTE", x)
    d = nb.math(
        "SQRT",
        nb.math(
            "ADD",
            nb.math("ADD", nb.math("POWER", nb.math("SUBTRACT", ax, 0.08), 2.0), nb.math("POWER", nb.math("SUBTRACT", y, -0.115), 2.0)),
            nb.math("POWER", nb.math("SUBTRACT", z, HEAD_CZ - 0.035), 2.0),
        ),
    )
    blush = nb.math("SUBTRACT", 1.0, nb.math("MINIMUM", nb.math("DIVIDE", d, 0.04), 1.0))
    color = nb.mix(nb.math("MULTIPLY", blush, 0.55), "#ffffff", "#ffc9c0")
    nb.base(color)
    nb.bump(nb.noise(nb.obj, 380.0, 2.0), 0.04, 0.002)
    return nb.mat


def hair_material(name: str, strands: float, curly: bool = False):
    nb = NB(name, 0.55)
    x, y, z = nb.sep()
    if curly:
        fac = nb.noise(nb.obj, 55.0, 4.0, 3.0)
    else:
        # Strands radiating from the crown: sin(atan2(x, y) * N) is seamless for integer N.
        ang = nb.math("ARCTAN2", x, y)
        warp = nb.math("MULTIPLY", nb.noise(nb.obj, 12.0, 2.0), 1.6)
        fac = nb.math("MULTIPLY_ADD", nb.math("SINE", nb.math("ADD", nb.math("MULTIPLY", ang, strands), warp)), 0.5, 0.5)
    tone = nb.mix(fac, "#c8c8c8", "#ffffff")
    sheen = nb.noise(nb.obj, 6.0, 1.0)
    nb.base(nb.mix(nb.math("MULTIPLY", sheen, 0.25), tone, "#e6e6e6"))
    nb.bump(fac, 0.45, 0.003)
    return nb.mat


# ---- Fabrics (outfits bake full colour) -------------------------------------


def cotton(name: str, color: str, shade: str | None = None):
    nb = NB(name, 0.9)
    n = nb.noise(nb.obj, 140.0, 3.0)
    nb.base(nb.mix(nb.math("MULTIPLY", n, 0.35), color, shade or color))
    nb.bump(n, 0.12, 0.002)
    return nb.mat


def plaid(name: str, base: str, dark: str, line: str, check: float = 0.075):
    nb = NB(name, 0.9)
    x, y, z = nb.sep()
    u = nb.math("MULTIPLY_ADD", y, 0.55, x)
    fu = nb.math("FRACT", nb.math("DIVIDE", u, check))
    fz = nb.math("FRACT", nb.math("DIVIDE", z, check))
    bands = nb.math("ADD", nb.math("LESS_THAN", fu, 0.5), nb.math("LESS_THAN", fz, 0.5))
    col = nb.mix(nb.math("MULTIPLY", bands, 0.42), base, dark)
    thin = nb.math(
        "MAXIMUM",
        nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", fu, 0.75)), 0.035),
        nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", fz, 0.75)), 0.035),
    )
    col = nb.mix(nb.math("MULTIPLY", thin, 0.55), col, line)
    weave = nb.wave(nb.obj, 180.0, 1.0, 1.0, "DIAGONAL")
    nb.base(nb.mix(nb.math("MULTIPLY", weave, 0.12), col, "#000000"))
    nb.bump(weave, 0.15, 0.002)
    return nb.mat


def denim(name: str, color: str, light: str):
    nb = NB(name, 0.85)
    twill = nb.wave(nb.obj, 160.0, 2.0, 1.0, "DIAGONAL")
    fade = nb.noise(nb.obj, 9.0, 2.0)
    col = nb.mix(nb.math("MULTIPLY", fade, 0.45), color, light)
    # Twill highlights tint toward pale indigo, not white, so the denim keeps
    # its colour under the creator's warm rim lights.
    nb.base(nb.mix(nb.math("MULTIPLY", twill, 0.14), col, "#a9c1e0"))
    nb.bump(twill, 0.2, 0.002)
    return nb.mat


def knit(name: str, color: str, shade: str, rib: float = 70.0, cable: bool = True):
    nb = NB(name, 0.95)
    x, y, z = nb.sep()
    ang = nb.math("ARCTAN2", x, y)
    ribs = nb.math("MULTIPLY_ADD", nb.math("SINE", nb.math("MULTIPLY", ang, rib)), 0.5, 0.5)
    height = ribs
    if cable:
        twist = nb.math("SINE", nb.math("ADD", nb.math("MULTIPLY", z, 90.0), nb.math("MULTIPLY", ang, 10.0)))
        braid = nb.math("MULTIPLY", nb.math("MULTIPLY_ADD", twist, 0.5, 0.5), nb.math("GREATER_THAN", nb.math("SINE", nb.math("MULTIPLY", ang, 5.0)), 0.55))
        height = nb.math("MAXIMUM", ribs, braid)
    nb.base(nb.mix(nb.math("MULTIPLY", nb.math("SUBTRACT", 1.0, height), 0.6), color, shade))
    nb.bump(height, 0.55, 0.004)
    return nb.mat


def ribbed(name: str, color: str, shade: str, rib: float = 40.0):
    return knit(name, color, shade, rib, cable=False)


def corduroy(name: str, color: str, shade: str):
    nb = NB(name, 0.9)
    x, y, z = nb.sep()
    ang = nb.math("ARCTAN2", x, y)
    wale = nb.math("MULTIPLY_ADD", nb.math("SINE", nb.math("MULTIPLY", ang, 34.0)), 0.5, 0.5)
    nb.base(nb.mix(nb.math("MULTIPLY", nb.math("SUBTRACT", 1.0, wale), 0.55), color, shade))
    nb.bump(wale, 0.35, 0.003)
    return nb.mat


def fleece(name: str, color: str, shade: str):
    nb = NB(name, 1.0)
    n = nb.noise(nb.obj, 320.0, 4.0, 1.5)
    nb.base(nb.mix(nb.math("MULTIPLY", n, 0.5), color, shade))
    nb.bump(n, 0.35, 0.002)
    return nb.mat


def nylon(name: str, color: str, shade: str):
    nb = NB(name, 0.45)
    n = nb.noise(nb.obj, 30.0, 2.0)
    nb.base(nb.mix(nb.math("MULTIPLY", n, 0.4), color, shade))
    nb.bump(nb.noise(nb.obj, 200.0, 2.0), 0.05, 0.002)
    return nb.mat


def leather(name: str, color: str, shade: str, laces: str | None = None, toe: str | None = None, rubber: str | None = None, rubber_top: float = -0.345):
    """Boot leather in shin-socket space: optional laces strip, toe cap and rubber shell."""
    nb = NB(name, 0.6)
    mottle = nb.noise(nb.obj, 25.0, 3.0)
    col = nb.mix(nb.math("MULTIPLY", mottle, 0.5), color, shade)
    crease = nb.wave(nb.obj, 40.0, 6.0, 2.0, "Z")
    if toe:
        col = nb.mix(nb.mask_box((None, None, None), (None, -0.105, None)), col, toe)
    if rubber:
        col = nb.mix(nb.mask_box((None, None, None), (None, None, rubber_top)), col, rubber)
    if laces:
        _, y, _ = nb.sep()
        strip = nb.mask_box((-0.016, -0.095, -0.335), (0.016, 0.0, None))
        rungs = nb.math("LESS_THAN", nb.math("FRACT", nb.math("MULTIPLY", y, 55.0)), 0.45)
        col = nb.mix(nb.math("MULTIPLY", strip, rungs), col, laces)
    nb.base(col)
    nb.bump(nb.math("MULTIPLY", crease, mottle), 0.25, 0.003)
    return nb.mat


# ---------------------------------------------------------------------------
# Body set: heads (male/female), neck, hands, optional bare arms and glasses
# ---------------------------------------------------------------------------


def head_bmesh(male: bool) -> bmesh.types.BMesh:
    R = HEAD_R
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=16, radius=R)
    jaw = 0.84 if male else 0.76
    for v in bm.verts:
        x, y, z = v.co
        nz = z / R
        x *= 0.95
        y *= 0.98
        z *= 1.06 if male else 1.03
        t = smoothstep(0.15, -1.0, nz)
        x *= 1 - t * (1 - jaw)
        y *= (1 - t * 0.12) if y < 0 else (1 - t * 0.32)
        if y > 0 and nz > -0.3:
            y *= 1.06  # rounder cranium
        if y < 0:  # soft cheeks
            y -= (0.007 if male else 0.009) * gauss(abs(x) - 0.08, 0.035) * gauss(nz + 0.25, 0.3)
        v.co = Vector((x, y, z + HEAD_CZ))
    bm.normal_update()
    return bm


def build_body(sb: SetBuilder, variant: str, mats) -> None:
    male = variant == "male"
    head = head_bmesh(male)
    bvh = BVHTree.FromBMesh(head)
    centre = Vector((0, 0, HEAD_CZ))

    def surf(d) -> Vector:
        d = Vector(d).normalized()
        hit = bvh.ray_cast(centre, d)
        return hit[0] if hit[0] is not None else centre + d * HEAD_R

    sb.add(head, f"{variant}_head", mats["skin"], variant, "head", uv_weight=2.2)
    sb.add(bm_loft([(-0.13, 0.058, 0.056, 0, 0.008), (-0.03, 0.056, 0.054, 0, 0.01), (0.07, 0.054, 0.05, 0, 0.012)], 12), f"{variant}_neck", mats["skin"], variant, "head", uv_weight=0.6)

    # Ears and nose (skin), eyes, brows, lashes, mouth (flat colours).
    for s in (1, -1):
        p = surf((s, 0.05, -0.02))
        sb.add(bm_sphere(p + Vector((s * 0.004, 0.004, 0)), 0.034, 8, 6, (0.42, 0.72, 1.0)), f"{variant}_ear{s}", mats["skin"], variant, "head", uv_weight=1.2)
    nose = surf((0, -1, -0.17))
    sb.add(bm_sphere(nose + Vector((0, -0.002, 0)), 0.021, 8, 6, (1.0, 0.85, 0.9)), f"{variant}_nose", mats["skin"], variant, "head", uv_weight=1.4)

    for s in (1, -1):
        eye = surf((s * 0.36, -1, 0.04))
        ec = eye + Vector((0, 0.007, 0))
        sb.add(bm_sphere(ec, 0.019, 8, 6, (1.0, 0.6, 1.25)), f"{variant}_eye{s}", mats["eye"], variant, "head", atlas=False)
        sb.add(bm_sphere(ec + Vector((s * -0.006, -0.011, 0.009)), 0.0055, 6, 4), f"{variant}_glint{s}", mats["glint"], variant, "head", atlas=False)
        # Brows: an arc just above the eye, following the forehead.
        brow = []
        for i in range(5):
            t = i / 4
            bx = s * lerp(0.024, 0.08, t)
            bz = 0.052 + (0.01 if male else 0.016) * math.sin(math.pi * t) - (0.006 if male else 0.002) * t
            brow.append(surf((bx, -0.14, bz)) + Vector((0, -0.0025, 0)))
        sb.add(bm_tube(brow, [0.0055, 0.0075, 0.0075, 0.0065, 0.004] if male else [0.0035, 0.005, 0.005, 0.0042, 0.0028], 5, scale=(1.0, 0.55), side=(0, -1, 0)), f"{variant}_brow{s}", mats["brow"], variant, "head", atlas=False)
        if not male:
            lash = []
            for i in range(4):
                a = math.pi * (0.25 + 0.55 * i / 3)
                lash.append(ec + Vector((s * -math.cos(a) * 0.022, -0.009, math.sin(a) * 0.026)))
            lash.append(lash[-1] + Vector((s * 0.008, -0.002, 0.006)))
            sb.add(bm_tube(lash, 0.0028, 4), f"{variant}_lash{s}", mats["eye"], variant, "head", atlas=False)

    smile = []
    for i in range(6):
        t = i / 5 * 2 - 1
        mx = t * (0.027 if male else 0.025)
        mz = -0.058 + 0.009 * t * t
        smile.append(surf((mx, -0.135, mz)) + Vector((0, 0.001, 0)))
    sb.add(bm_tube(smile, [0.003, 0.005, 0.0058, 0.0058, 0.005, 0.003], 5, scale=(1.0, 0.7)), f"{variant}_mouth", mats["mouth"], variant, "head", atlas=False)

    # Hands: palm facing the leg, four relaxed fingers and a thumb.
    k = 1.08 if male else 1.0
    for s, socket in ((1, "foreL"), (-1, "foreR")):
        palm = bm_loft([(-0.212, 0.019 * k, 0.03 * k), (-0.245, 0.022 * k, 0.04 * k), (-0.283, 0.02 * k, 0.043 * k), (-0.298, 0.016 * k, 0.04 * k)], 10, poles=(0.01, -0.008), sq=2.6)
        sb.add(palm, f"{variant}_palm{s}", mats["skin"], variant, socket, uv_weight=1.2)
        for i, (fy, length) in enumerate(((-0.029, 0.95), (-0.01, 1.0), (0.01, 0.96), (0.028, 0.8))):
            base = Vector((0, fy * k, -0.29 * k))
            pts = [base]
            for j, (dx, dz) in enumerate(((-0.004, -0.026), (-0.009, -0.02), (-0.011, -0.012))):
                prev = pts[-1]
                pts.append(prev + Vector((s * dx * length, 0, dz * length * k)))
            sb.add(bm_tube(pts, [0.0088 * k, 0.0085 * k, 0.008 * k, 0.0072 * k] if i < 3 else [0.0078 * k, 0.0075 * k, 0.007 * k, 0.0062 * k], 5), f"{variant}_finger{s}{i}", mats["skin"], variant, socket, uv_weight=0.8)
        thumb = [Vector((-s * 0.008, -0.03 * k, -0.232)), Vector((-s * 0.014, -0.045 * k, -0.258)), Vector((-s * 0.02, -0.05 * k, -0.279))]
        sb.add(bm_tube(thumb, [0.0105 * k, 0.0095 * k, 0.0085 * k], 5), f"{variant}_thumb{s}", mats["skin"], variant, socket, uv_weight=0.8)

        # Optional bare arms, shown under short sleeves (overalls tee).
        upper = bm_loft([(0.03, 0.05, 0.048), (-0.1, 0.047, 0.045), (-0.2, 0.044, 0.042), (-0.29, 0.041, 0.04)], 10, poles=(0.03, -0.015))
        sb.add(upper, f"{variant}_bareUpper{s}", mats["skin"], variant, socket.replace("fore", "arm"), optional="bareArms", uv_weight=0.7)
        fore = bm_loft([(0.025, 0.042, 0.041), (-0.08, 0.04, 0.038), (-0.18, 0.034, 0.033), (-0.222, 0.03, 0.03)], 10, poles=(0.02, -0.01))
        sb.add(fore, f"{variant}_bareFore{s}", mats["skin"], variant, socket, optional="bareArms", uv_weight=0.7)

    # Optional reading glasses (older adults).
    for s in (1, -1):
        eye = surf((s * 0.36, -1, 0.04))
        c = eye + Vector((0, -0.012, 0.0))
        ring = [c + Vector((math.cos(a) * 0.031, 0, math.sin(a) * 0.027)) for a in (2 * math.pi * i / 14 for i in range(14))]
        sb.add(bm_tube(ring, 0.0042, 5, closed=True), f"{variant}_lens{s}", mats["frame"], variant, "head", atlas=False, optional="glasses")
        side = surf((s, 0.05, 0.03))
        temple = [c + Vector((s * 0.031, 0, 0.004)), Vector((s * (abs(side.x) + 0.006), c.y + 0.03, c.z + 0.004)), Vector((s * (abs(side.x) + 0.004), side.y + 0.01, c.z - 0.004))]
        sb.add(bm_tube(temple, 0.0035, 4), f"{variant}_temple{s}", mats["frame"], variant, "head", atlas=False, optional="glasses")
    l = surf((0.36, -1, 0.04)) + Vector((0, -0.012, 0))
    bridge = [Vector((-l.x + 0.031, l.y, l.z + 0.006)), Vector((0, l.y - 0.006, l.z + 0.012)), Vector((l.x - 0.031, l.y, l.z + 0.006))]
    sb.add(bm_tube(bridge, 0.0035, 4), f"{variant}_bridge", mats["frame"], variant, "head", atlas=False, optional="glasses")


def body_set() -> SetBuilder:
    sb = SetBuilder("body", "body")
    mats = {
        "skin": skin_material(),
        "eye": solid("Eye", "#2a1c15", 0.25),
        "glint": solid("Glint", "#ffffff", 0.2),
        "mouth": solid("Mouth", "#7a3b2e", 0.6),
        "brow": solid("Brow", "#ffffff", 0.8),  # tinted with the hair colour at runtime
        "frame": solid("GlassesFrame", "#3b3230", 0.35),
    }
    for v in ("male", "female"):
        sb.variant(v)
        build_body(sb, v, mats)
    return sb


# ---------------------------------------------------------------------------
# Hair set: closed shells deformed from a sphere around the head centre.
# Below the hairline the shell sinks inside the head, so there are no open
# edges or back faces; the hairline is where the shell meets the skin.
# ---------------------------------------------------------------------------

HAIRLINES = {
    # |azimuth| (0 = front, pi = back) -> elevation (radians) where hair starts.
    "crop": [(0.0, 0.5), (0.6, 0.42), (1.0, 0.12), (1.3, 0.02), (1.57, 0.3), (1.85, 0.02), (2.4, -0.3), (math.pi, -0.48)],
    "swept": [(0.0, 0.56), (0.6, 0.44), (1.0, 0.12), (1.3, 0.02), (1.57, 0.3), (1.85, 0.02), (2.4, -0.3), (math.pi, -0.5)],
    "bun": [(0.0, 0.5), (0.6, 0.42), (1.0, 0.14), (1.3, 0.04), (1.57, 0.3), (1.85, 0.0), (2.4, -0.34), (math.pi, -0.55)],
    "curly": [(0.0, 0.46), (0.6, 0.38), (1.0, 0.1), (1.3, 0.0), (1.57, 0.28), (1.85, 0.0), (2.4, -0.32), (math.pi, -0.5)],
    "bob": [(0.0, 0.4), (0.5, 0.36), (0.78, 0.12), (0.93, -0.72), (2.0, -0.78), (math.pi, -0.82)],
    "long": [(0.0, 0.42), (0.5, 0.37), (0.78, 0.12), (0.93, -0.8), (2.0, -0.86), (math.pi, -0.9)],
}


def hair_shell(style: str, u: int = 24, rows: int = 12) -> bmesh.types.BMesh:
    """A grid whose first row follows the hairline exactly, so the hair meets the
    skin along a smooth curve. Above it the rows climb to the crown; just below it
    a tuck row and a pole sink inside the head, closing the shell."""
    R = HEAD_R
    line = HAIRLINES[style]
    centre = Vector((0, 0, HEAD_CZ))

    def radius(az: float, el: float) -> float:
        if style in ("bob", "long"):
            r = R * (1.15 + 0.04 * max(0.0, el) + 0.03 * gauss(el + 0.55, 0.25))
        elif style == "bun":
            r = R * (1.065 + 0.015 * max(0.0, el))
        elif style == "curly":
            r = R * 1.06
        else:
            r = R * (1.08 + 0.035 * max(0.0, el))
        if style == "swept":  # the quiff: volume at the front, swept towards the character's left
            r += R * 0.42 * gauss(az - 0.28, 0.55) * gauss(el - 0.95, 0.38)
        return r

    def point(az: float, el: float, r: float, lift: float = 0.0) -> Vector:
        d = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
        off = d * r
        off.x *= 0.96
        off.z *= 1.04
        if off.y > 0 and el > -0.3:
            off.y *= 1.05
        if style == "swept":
            off.y -= 0.025 * gauss(az - 0.2, 0.6) * gauss(el - 0.9, 0.35)  # quiff leans forward
        return centre + off + Vector((0, 0, lift))

    bm = bmesh.new()
    grid = []
    for j in range(u):
        az = -math.pi + 2 * math.pi * j / u
        hl = table(line, abs(az))
        col = [bm.verts.new(point(az, hl - 0.05, R * (0.86 if hl > -0.2 else 0.8)))]  # tuck, inside the head
        for k in range(rows):
            el = hl + (math.pi / 2 - 0.08 - hl) * (k / (rows - 1)) ** 0.85
            edge = 1.0 if k > 0 else 0.93  # a slightly rounded edge
            col.append(bm.verts.new(point(az, el, radius(az, el) * edge)))
        grid.append(col)
    n = rows + 1
    for j in range(u):
        a, b = grid[j], grid[(j + 1) % u]
        for k in range(n - 1):
            bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
    top = bm.verts.new(point(0.0, math.pi / 2, radius(0.0, math.pi / 2)))
    bottom = bm.verts.new(centre + Vector((0, 0.01, -0.35 * R)))
    for j in range(u):
        a, b = grid[j], grid[(j + 1) % u]
        bm.faces.new((a[-1], b[-1], top))
        bm.faces.new((b[0], a[0], bottom))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_hair(sb: SetBuilder, style: str, mats) -> None:
    rng = random.Random(7)
    c = Vector((0, 0, HEAD_CZ))
    if style == "curly":
        sb.add(hair_shell("curly", 20, 9), "curly_cap", mats["curls"], style, "head")
        # Fibonacci points over the scalp, skipping the face; a little jitter.
        n, placed = 80, 0
        for i in range(n):
            if placed >= 36:
                break
            zz = 1 - (i / (n - 1)) * 1.45
            if zz < -0.42:
                continue
            rr = math.sqrt(max(0.0, 1 - zz * zz))
            th = i * 2.39996
            d = Vector((math.cos(th) * rr, math.sin(th) * rr, zz))
            az = math.atan2(d.x, -d.y)
            el = math.asin(clamp(d.z, -1, 1))
            if el < table(HAIRLINES["curly"], abs(az)) + 0.05:
                continue
            p = c + Vector((d.x * 0.96, d.y, d.z * 1.04)) * HEAD_R * (1.07 + rng.uniform(-0.02, 0.03))
            rad = 0.034 * rng.uniform(0.85, 1.15)
            sb.add(bm_sphere(p, rad, 7, 5, (rng.uniform(0.9, 1.1), rng.uniform(0.9, 1.1), rng.uniform(0.85, 1.0))), f"curl{i}", mats["curls"], style, "head", uv_weight=0.6)
            placed += 1
        return
    sb.add(hair_shell(style, 26, 14 if style in ("bob", "long") else 12), f"{style}_shell", mats["strands"], style, "head", uv_weight=1.4)
    if style == "long":
        # A tapered sheet of hair falling behind the shoulders.
        rings = [
            (HEAD_CZ - 0.02, 0.135, 0.05, 0, 0.085),
            (HEAD_CZ - 0.12, 0.145, 0.05, 0, 0.11),
            (HEAD_CZ - 0.22, 0.15, 0.045, 0, 0.14),
            (HEAD_CZ - 0.32, 0.145, 0.04, 0, 0.165),
            (HEAD_CZ - 0.4, 0.125, 0.034, 0, 0.18),
            (HEAD_CZ - 0.45, 0.09, 0.024, 0, 0.185),
        ]
        sb.add(bm_loft(rings, 14, poles=(0.02, -0.02), wobble=lambda a, z: 1 + 0.05 * math.sin(a * 7 + z * 20)), "long_sheet", mats["strands"], style, "head", uv_weight=1.1)
    if style == "bun":
        bun = c + Vector((0, 0.07, 0.158))
        sb.add(bm_sphere(bun, 0.066, 12, 8, (1.0, 0.95, 0.9)), "bun_knot", mats["strands"], style, "head")
        tie = [bun + Vector((math.cos(a) * 0.04, -0.03 + math.sin(a) * 0.012, -0.04 + math.sin(a) * 0.022)) for a in (2 * math.pi * i / 12 for i in range(12))]
        sb.add(bm_tube(tie, 0.011, 5, closed=True), "bun_tie", mats["tie"], style, "head", atlas=False)


def hair_set() -> SetBuilder:
    sb = SetBuilder("hair", "hair")
    mats = {
        "strands": hair_material("StrandsBake", 26.0),
        "curls": hair_material("CurlsBake", 0.0, curly=True),
        "tie": solid("HairTie", "#c2553a", 0.6),
    }
    for style in HAIRSTYLES:
        sb.variant(style)
        build_hair(sb, style, mats)
    return sb


# ---------------------------------------------------------------------------
# Outfits
# ---------------------------------------------------------------------------

# Torso rings in spine space: (z, half-width, half-depth). Authored at a "neutral"
# width the game rescales per body (see AUTHORED_TORSO_W in rig.ts).
TORSO = [
    (-0.10, 0.174, 0.124),  # hems flare a little so trousers never poke through
    (0.04, 0.158, 0.112),
    (0.14, 0.165, 0.118),
    (0.25, 0.176, 0.124),
    (0.35, 0.181, 0.123),
    (0.42, 0.176, 0.115),
    (0.47, 0.158, 0.1),
    (0.505, 0.118, 0.082),
    (0.53, 0.078, 0.066),
]
TORSO_SQ = 2.3


def torso_radii(z: float) -> tuple[float, float]:
    zs = [r[0] for r in TORSO]
    z = clamp(z, zs[0], zs[-1])
    for a, b in zip(TORSO, TORSO[1:]):
        if z <= b[0]:
            t = (z - a[0]) / (b[0] - a[0])
            return lerp(a[1], b[1], t), lerp(a[2], b[2], t)
    return TORSO[-1][1], TORSO[-1][2]


def torso_y(x: float, z: float, back: bool = False, out: float = 0.0, k: float = 1.0) -> float:
    """Surface depth of the torso at (x, z): the superellipse solved for y."""
    rx, ry = torso_radii(z)
    rx, ry = rx * k, ry * k
    q = max(0.0, 1 - abs(x / rx) ** TORSO_SQ)
    y = ry * q ** (1 / TORSO_SQ) + out
    return y if back else -y


def torso(scale: float = 1.0, bottom: float = -0.10, top_cap: bool = True, wobble=None, extra=None):
    rings = [(z, rx * scale, ry * scale) for z, rx, ry in TORSO if z >= bottom - 1e-6]
    if rings[0][0] > bottom + 1e-6:
        rx, ry = torso_radii(bottom)
        rings.insert(0, (bottom, rx * scale, ry * scale))
    if extra:
        rings = extra(rings)
    return bm_loft(rings, 20, caps=(True, top_cap), poles=(0.03, -0.035), sq=TORSO_SQ, wobble=wobble)


def folds(centre: float, width: float, amount: float, freq: int = 3):
    """Radial wrinkles around one height (elbows, knees, bunching above boots)."""
    return lambda a, z: 1 + amount * gauss(z - centre, width) * math.sin(freq * a + z * 70)


def upper_sleeve(end: float = -0.30, hem: bool = False):
    rings = [(0.03, 0.046, 0.044), (0.0, 0.06, 0.057), (-0.06, 0.062, 0.058), (-0.14, 0.058, 0.055)]
    if end > -0.15:
        rings = [(0.045, 0.054, 0.052), (0.01, 0.066, 0.062), (-0.06, 0.065, 0.061), (end + 0.01, 0.063, 0.06), (end, 0.06, 0.058)]
    else:
        rings += [(-0.22, 0.055, 0.053), (-0.27, 0.053, 0.051), (end, 0.052, 0.05)]
    return bm_loft(rings, 12, poles=(0.02, -0.01), wobble=None if hem else folds(-0.26, 0.04, 0.05))


def fore_sleeve():
    """Lower sleeve. Starts inside the upper sleeve (so the elbow never shows a seam)
    and ends inside the separate cuff band."""
    rings = [(0.035, 0.043, 0.042), (0.0, 0.045, 0.044), (-0.035, 0.05, 0.048), (-0.07, 0.05, 0.048), (-0.13, 0.047, 0.045), (-0.2, 0.044, 0.043)]
    return bm_loft(rings, 12, poles=(0.015, -0.01), wobble=folds(-0.06, 0.03, 0.045))


def hips_part(scale: float = 1.0):
    """Seat of the trousers. Kept narrower than every top's hem."""
    rings = [(0.09, 0.146, 0.106), (0.0, 0.15, 0.11), (-0.07, 0.152, 0.112), (-0.11, 0.142, 0.104)]
    return bm_loft([(z, rx * scale, ry * scale) for z, rx, ry in rings], 18, poles=(0.0, -0.03), sq=2.2)


def thigh():
    # Slim at the top, so it stays inside the shirt/hip seat; full below the hem.
    rings = [(0.05, 0.052, 0.052), (0.0, 0.058, 0.058), (-0.05, 0.066, 0.066), (-0.1, 0.074, 0.073), (-0.15, 0.078, 0.076), (-0.25, 0.074, 0.073), (-0.33, 0.068, 0.067), (-0.37, 0.066, 0.065), (-0.4, 0.065, 0.064)]
    return bm_loft(rings, 12, poles=(0.025, -0.012), wobble=folds(-0.36, 0.035, 0.05))


def shin_pant(hem: float = 0.062, hem_z: float = -0.235, bunch: bool = True):
    """Lower trouser leg: starts inside the thigh (knee), bunches above the boot."""
    rings = [(0.045, 0.054, 0.053), (0.01, 0.058, 0.057), (-0.03, 0.062, 0.061), (-0.06, 0.062, 0.061), (-0.15, 0.059, 0.058), (hem_z + 0.025, 0.06, 0.059), (hem_z, hem, hem)]
    return bm_loft(rings, 12, poles=(0.015, -0.012), wobble=folds(hem_z + 0.03, 0.03, 0.05, 4) if bunch else None)


def boot_parts(shaft_top: float = -0.2, shaft_r: float = 0.056):
    if shaft_top > -0.18:  # tall boots (wellies): the trousers end inside the shaft
        rings = [(shaft_top, shaft_r, shaft_r * 0.98, 0, 0.004), (-0.3, shaft_r + 0.002, shaft_r * 0.98, 0, 0.004), (-0.335, 0.056, 0.052, 0, 0.0)]
    else:  # ankle boots: the shaft starts inside the trouser hem
        rings = [(shaft_top, 0.048, 0.047, 0, 0.004), (-0.24, 0.054, 0.053, 0, 0.004), (-0.3, 0.057, 0.055, 0, 0.004), (-0.335, 0.056, 0.052, 0, 0.0)]
    shaft = bm_loft(rings, 10, poles=(0.0, 0.0))
    # Foot lofted along +z = forward: (forward, half-width, half-height, 0, centre height).
    foot = bm_loft(
        [
            (-0.06, 0.036, 0.03, 0, -0.352),
            (-0.04, 0.046, 0.04, 0, -0.34),
            (0.0, 0.05, 0.046, 0, -0.333),
            (0.05, 0.051, 0.036, 0, -0.346),
            (0.1, 0.047, 0.028, 0, -0.352),
            (0.14, 0.04, 0.022, 0, -0.356),
        ],
        10,
        poles=(-0.008, 0.014),
        sq=2.3,
    )
    bm_transform(foot, foot_to_blender)
    sole = bm_loft([(-0.066, 0.04, 0.008, 0, -0.372), (-0.03, 0.054, 0.0085, 0, -0.372), (0.06, 0.057, 0.0085, 0, -0.372), (0.13, 0.048, 0.008, 0, -0.372), (0.158, 0.03, 0.008, 0, -0.372)], 8, poles=(-0.006, 0.006), sq=3.0)
    bm_transform(sole, foot_to_blender)
    return shaft, foot, sole


def add_limbs(sb, v, upper=None, fore=None, cuff=None, hips=None, thigh_mat=None, shin=None, boot=None, sole=None, *, short_sleeves=False, shin_kw=None, shaft_top=-0.2, shaft_r=0.056, hips_scale=1.0):
    """Sleeves, trousers and boots for both sides."""
    for s, side in ((1, "L"), (-1, "R")):
        if upper:
            sb.add(upper_sleeve(-0.13 if short_sleeves else -0.30, hem=short_sleeves), f"{v}_upper{side}", upper, v, f"arm{side}")
        if fore:
            sb.add(fore_sleeve(), f"{v}_fore{side}", fore, v, f"fore{side}")
            if cuff:
                sb.add(bm_loft([(-0.192, 0.052, 0.052), (-0.236, 0.052, 0.052)], 12, poles=(0.0, 0.0), wobble=lambda a, z: 1 + 0.03 * math.cos(16 * a)), f"{v}_cuff{side}", cuff, v, f"fore{side}")
        sb.add(thigh(), f"{v}_thigh{side}", thigh_mat, v, f"leg{side}")
        sb.add(shin_pant(**(shin_kw or {})), f"{v}_shin{side}", shin, v, f"shin{side}")
        shaft, foot, sole_bm = boot_parts(shaft_top, shaft_r)
        sb.add(shaft, f"{v}_shaft{side}", boot, v, f"shin{side}")
        sb.add(foot, f"{v}_foot{side}", boot, v, f"shin{side}")
        sb.add(sole_bm, f"{v}_sole{side}", sole, v, f"shin{side}", uv_weight=0.4)
    sb.add(hips_part(hips_scale), f"{v}_hips", hips, v, "hips")


def front_point(x: float, z: float, out: float = 0.004, k: float = 1.0) -> Vector:
    return Vector((x, torso_y(x, z, out=out, k=k), z))


def build_outfit(sb: SetBuilder, oid: str) -> None:
    v = oid
    if oid == "flannel":
        sb.variant(v)
        shirt = plaid("Flannel", "#b23a2e", "#2a1713", "#e9c9a0")
        jeans = denim("Jeans", "#2c5486", "#557fb0")
        boot = leather("WorkBoot", "#8a5a34", "#5e3a20", laces="#3a2618", toe="#74492a")
        sole = solid("Sole", "#2e221a", 0.9)
        tee = cotton("Undershirt", "#ece4d6")
        button = solid("Button", "#efe6d4", 0.4)
        sb.add(torso(1.0, -0.11, wobble=folds(0.02, 0.05, 0.025, 5)), "flannel_torso", shirt, v, "spine", uv_weight=1.3)
        add_limbs(sb, v, upper=shirt, fore=shirt, cuff=shirt, hips=jeans, thigh_mat=jeans, shin=jeans, boot=boot, sole=sole)
        # Collar band + two points, under-tee, placket, buttons and chest pockets.
        sb.add(bm_loft([(0.505, 0.088, 0.078, 0, 0.004), (0.53, 0.083, 0.072, 0, 0.006), (0.55, 0.074, 0.066, 0, 0.008)], 16, poles=(0.0, -0.02)), "flannel_collar", shirt, v, "spine")
        for s in (1, -1):
            sb.add(bm_box((s * 0.034, -0.083, 0.5), (0.048, 0.006, 0.05), 0.004, (0.35, 0.0, s * 0.55)), f"flannel_point{s}", shirt, v, "spine", smooth=False)
            sb.add(bm_box((s * 0.075, torso_y(0.075, 0.33, out=0.004), 0.33), (0.058, 0.006, 0.064), 0.004), f"flannel_pocket{s}", shirt, v, "spine", smooth=False)
            sb.add(bm_box((s * 0.075, torso_y(0.075, 0.365, out=0.008), 0.365), (0.062, 0.007, 0.02), 0.003), f"flannel_flap{s}", shirt, v, "spine", smooth=False)
        sb.add(bm_sphere((0, -0.078, 0.495), 0.04, 10, 6, (1.0, 0.35, 1.0)), "flannel_tee", tee, v, "spine")
        placket = [front_point(0, z, 0.002) for z in (-0.1, 0.05, 0.2, 0.35, 0.46)]
        sb.add(bm_tube(placket, 1.0, 4, scale=(0.012, 0.0025), side=(1, 0, 0)), "flannel_placket", shirt, v, "spine")
        for i, z in enumerate((0.43, 0.32, 0.21, 0.1, -0.01)):
            sb.add(bm_sphere(front_point(0, z, 0.006), 0.0075, 6, 4, (1, 0.5, 1)), f"flannel_button{i}", button, v, "spine", uv_weight=0.3)
    elif oid == "knit":
        sb.variant(v)
        sweater = knit("Sweater", "#e9dcc2", "#b9a98d")
        rib = ribbed("Rib", "#e3d5b9", "#b3a184")
        cords = corduroy("Cords", "#6b4a33", "#4c3322")
        boot = leather("ChelseaBoot", "#4a2f1f", "#2f1d13")
        sole = solid("Sole", "#1f1813", 0.9)
        sb.add(torso(1.02, -0.04, wobble=folds(0.15, 0.08, 0.015, 6)), "knit_torso", sweater, v, "spine", uv_weight=1.3)
        sb.add(bm_loft([(-0.11, 0.168, 0.12), (-0.04, 0.166, 0.118)], 20, poles=(0.02, 0.0), sq=TORSO_SQ, wobble=lambda a, z: 1 + 0.012 * math.cos(30 * a)), "knit_hem", rib, v, "spine")
        sb.add(bm_loft([(0.48, 0.096, 0.086, 0, 0.004), (0.525, 0.088, 0.078, 0, 0.006), (0.555, 0.094, 0.084, 0, 0.008), (0.578, 0.086, 0.078, 0, 0.01), (0.585, 0.07, 0.064, 0, 0.01)], 18, poles=(0.0, -0.03), wobble=lambda a, z: 1 + 0.02 * math.cos(24 * a)), "knit_turtleneck", rib, v, "spine")
        add_limbs(sb, v, upper=sweater, fore=sweater, cuff=rib, hips=cords, thigh_mat=cords, shin=cords, boot=boot, sole=sole)
    elif oid == "puffer":
        sb.variant(v)
        vest = nylon("Vest", "#cf6a2f", "#b3541f")
        shirt = cotton("Henley", "#8c9a8a", "#7b8979")
        chinos = cotton("Chinos", "#b59b74", "#a1875f")
        boot = leather("DuckBoot", "#b7895a", "#9a6f45", laces="#5a3a24", rubber="#4a3426", rubber_top=-0.33)
        sole = solid("Sole", "#3a2a20", 0.9)
        zipper = solid("Zipper", "#d9d4cc", 0.3)
        quilt = lambda a, z: 1 + 0.035 * (0.5 + 0.5 * math.cos(2 * math.pi * (z - 0.02) / 0.085))  # noqa: E731
        sb.add(torso(1.1, -0.12, wobble=quilt), "puffer_vest", vest, v, "spine", uv_weight=1.3)
        sb.add(bm_loft([(0.47, 0.104, 0.094, 0, 0.004), (0.53, 0.094, 0.085, 0, 0.006), (0.582, 0.092, 0.084, 0, 0.008), (0.588, 0.075, 0.07, 0, 0.008)], 18, poles=(0.0, -0.03)), "puffer_collar", vest, v, "spine")
        zip_path = [front_point(0, z, 0.006, 1.1) for z in (-0.12, 0.05, 0.2, 0.35, 0.45)] + [Vector((0, -0.099, 0.53)), Vector((0, -0.094, 0.585))]
        sb.add(bm_tube(zip_path, 1.0, 4, scale=(0.006, 0.0025), side=(1, 0, 0)), "puffer_zip", zipper, v, "spine")
        sb.add(bm_box((0.0, -0.104, 0.555), (0.012, 0.005, 0.026), 0.002), "puffer_pull", zipper, v, "spine", smooth=False, uv_weight=0.3)
        for s in (1, -1):
            sb.add(bm_box((s * 0.1, torso_y(0.1, 0.06, out=0.012, k=1.1), 0.06), (0.06, 0.006, 0.008), 0.002, (0, 0, s * 0.25)), f"puffer_pocket{s}", zipper, v, "spine", smooth=False, uv_weight=0.3)
        add_limbs(sb, v, upper=shirt, fore=shirt, cuff=shirt, hips=chinos, thigh_mat=chinos, shin=chinos, boot=boot, sole=sole)
    elif oid == "overalls":
        sb.variant(v, bareArms=True)
        tee = cotton("Tee", "#e2b445", "#d4a434")
        bib = denim("Overall", "#4a6d8c", "#7896b3")
        gold = solid("Brass", "#d8b25a", 0.3)
        boot = leather("Wellies", "#3f5d3a", "#33502f", rubber="#2c2a26", rubber_top=-0.36)
        sole = solid("Sole", "#2c2a26", 0.9)
        sb.add(torso(1.0, -0.02), "overalls_tee", tee, v, "spine", uv_weight=1.2)
        sb.add(bm_loft([(0.505, 0.088, 0.078, 0, 0.004), (0.53, 0.082, 0.072, 0, 0.006), (0.545, 0.072, 0.064, 0, 0.008)], 16, poles=(0.0, -0.02)), "overalls_neckband", tee, v, "spine")
        # Bib: a thick patch hugging the chest; straps over the shoulders to the back.
        patch = bmesh.new()
        grid_out, grid_in = [], []
        xs = [-0.085 + 0.17 * i / 6 for i in range(7)]
        zs = (-0.03, 0.1, 0.22, 0.345)
        for z in zs:
            row_o, row_i = [], []
            for x in xs:
                row_o.append(patch.verts.new(front_point(x, z, 0.009)))
                row_i.append(patch.verts.new(front_point(x * 0.98, z, 0.001)))
            grid_out.append(row_o)
            grid_in.append(row_i)
        for j in range(len(zs) - 1):
            for i in range(len(xs) - 1):
                patch.faces.new((grid_out[j][i], grid_out[j][i + 1], grid_out[j + 1][i + 1], grid_out[j + 1][i]))
                patch.faces.new((grid_in[j][i + 1], grid_in[j][i], grid_in[j + 1][i], grid_in[j + 1][i + 1]))
        rim = [(0, i) for i in range(len(xs))] + [(j, len(xs) - 1) for j in range(1, len(zs))] + [(len(zs) - 1, i) for i in range(len(xs) - 2, -1, -1)] + [(j, 0) for j in range(len(zs) - 2, 0, -1)]
        for (j0, i0), (j1, i1) in zip(rim, rim[1:] + rim[:1]):
            patch.faces.new((grid_out[j0][i0], grid_out[j1][i1], grid_in[j1][i1], grid_in[j0][i0]))
        bmesh.ops.recalc_face_normals(patch, faces=patch.faces)
        sb.add(patch, "overalls_bib", bib, v, "spine", uv_weight=1.2)
        sb.add(bm_box((0.0, torso_y(0.0, 0.25, out=0.012), 0.25), (0.07, 0.005, 0.06), 0.003), "overalls_pocket", bib, v, "spine", smooth=False)
        for s in (1, -1):
            x = s * 0.068
            strap = [front_point(x, 0.33, 0.011), front_point(x, 0.42, 0.006), front_point(x * 1.05, 0.47, 0.006)]
            strap += [Vector((x * 1.08, -0.03, 0.52)), Vector((x * 1.08, 0.03, 0.52))]
            strap += [Vector((x * 1.05, -torso_y(x, 0.47, out=0.006), 0.47)), Vector((x, -torso_y(x, 0.4, out=0.006), 0.4)), Vector((x * 0.7, -torso_y(x * 0.7, 0.2, out=0.006), 0.2)), Vector((x * 0.5, -torso_y(x * 0.5, 0.05, out=0.006), 0.05))]
            sb.add(bm_tube(strap, 1.0, 4, scale=(0.018, 0.004), side=(1, 0, 0)), f"overalls_strap{s}", bib, v, "spine")
            sb.add(bm_sphere(front_point(x, 0.325, 0.016), 0.01, 8, 5, (1, 0.45, 1)), f"overalls_button{s}", gold, v, "spine", uv_weight=0.3)
        add_limbs(sb, v, upper=tee, hips=bib, thigh_mat=bib, shin=bib, boot=boot, sole=sole, short_sleeves=True, shaft_top=-0.12, shaft_r=0.066, hips_scale=1.12, shin_kw={"hem": 0.058, "hem_z": -0.14, "bunch": False})
        for s, side in ((1, "L"), (-1, "R")):
            sb.add(bm_loft([(-0.1, 0.075, 0.074), (-0.135, 0.075, 0.074)], 12, poles=(0.0, 0.0)), f"overalls_roll{side}", bib, v, f"shin{side}")
    elif oid == "fleece":
        sb.variant(v)
        top = fleece("Fleece", "#3f6b4f", "#355b43")
        collar = fleece("FleeceCollar", "#5d8a6c", "#527b60")
        joggers = cotton("Joggers", "#3a3d42", "#32353a")
        cuff = ribbed("JoggerCuff", "#34373b", "#2a2c30", 30.0)
        boot = leather("HikingBoot", "#7a7570", "#615c57", laces="#c2553a", toe="#5a4636")
        sole = solid("Sole", "#2b2622", 0.9)
        zipper = solid("Zipper", "#c9ccc6", 0.3)
        patch = solid("Patch", "#d8b98a", 0.8)
        sb.add(torso(1.03, -0.11, wobble=folds(0.05, 0.06, 0.02, 4)), "fleece_torso", top, v, "spine", uv_weight=1.3)
        sb.add(bm_loft([(-0.115, 0.17, 0.122), (-0.08, 0.168, 0.12)], 20, poles=(0.02, 0.0), sq=TORSO_SQ), "fleece_hem", collar, v, "spine")
        sb.add(bm_loft([(0.48, 0.1, 0.09, 0, 0.004), (0.53, 0.092, 0.083, 0, 0.006), (0.578, 0.09, 0.082, 0, 0.008), (0.584, 0.074, 0.068, 0, 0.008)], 18, poles=(0.0, -0.03)), "fleece_collar", collar, v, "spine")
        zip_path = [front_point(0, z, 0.004, 1.03) for z in (0.34, 0.42, 0.47)] + [Vector((0, -0.095, 0.53)), Vector((0, -0.09, 0.582))]
        sb.add(bm_tube(zip_path, 1.0, 4, scale=(0.005, 0.0025), side=(1, 0, 0)), "fleece_zip", zipper, v, "spine")
        sb.add(bm_box((0.0, -0.1, 0.545), (0.011, 0.005, 0.024), 0.002), "fleece_pull", zipper, v, "spine", smooth=False, uv_weight=0.3)
        sb.add(bm_box((0.075, torso_y(0.075, 0.33, out=0.004, k=1.03), 0.33), (0.045, 0.005, 0.032), 0.004), "fleece_patch", patch, v, "spine", smooth=False, uv_weight=0.4)
        add_limbs(sb, v, upper=top, fore=top, cuff=collar, hips=joggers, thigh_mat=joggers, shin=joggers, boot=boot, sole=sole, shin_kw={"hem": 0.054, "hem_z": -0.215, "bunch": True})
        for side in ("L", "R"):
            sb.add(bm_loft([(-0.2, 0.057, 0.056), (-0.232, 0.057, 0.056)], 12, poles=(0.0, 0.0), wobble=lambda a, z: 1 + 0.03 * math.cos(18 * a)), f"fleece_anklecuff{side}", cuff, v, f"shin{side}")


def outfit_set(oid: str) -> SetBuilder:
    sb = SetBuilder(f"outfit_{oid}", "outfit")
    build_outfit(sb, oid)
    return sb


# ---------------------------------------------------------------------------
# Atlas: shared UVs, bake, final materials
# ---------------------------------------------------------------------------


def select_only(objs) -> None:
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def unwrap_shared(objs, weights: dict[str, float]) -> None:
    """One UV space for all atlas objects of a set: smart project, equal texel
    density, per-object weighting (faces get more), then pack."""
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    select_only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        w = weights.get(o.name, 1.0)
        if w == 1.0:
            continue
        uv = o.data.uv_layers.active.data
        buf = np.empty(len(uv) * 2, dtype=np.float32)
        uv.foreach_get("uv", buf)
        uv.foreach_set("uv", buf * w)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.012, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def new_image(name: str, size: int, non_color: bool = False) -> bpy.types.Image:
    img = bpy.data.images.new(name, size, size, alpha=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def set_bake_target(objs, image: bpy.types.Image) -> None:
    for obj in objs:
        for slot in obj.material_slots:
            nt = slot.material.node_tree
            node = nt.nodes.get("BakeTarget") or nt.nodes.new("ShaderNodeTexImage")
            node.name = "BakeTarget"
            node.image = image
            for n in nt.nodes:
                n.select = False
            node.select = True
            nt.nodes.active = node


def bake_atlas(objs, size: int, samples: int, name: str, ao_floor: float) -> tuple[bpy.types.Image, bpy.types.Image]:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.bake.margin = 4
    scene.render.bake.use_clear = True
    select_only(objs)

    color = new_image(f"{name}Atlas", size)
    set_bake_target(objs, color)
    scene.cycles.samples = 4
    print("  · baking colour")
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})

    ao = new_image(f"{name}AO", size, non_color=True)
    set_bake_target(objs, ao)
    scene.cycles.samples = samples
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = 0.22
    print(f"  · baking ambient occlusion ({samples} samples)")
    bpy.ops.object.bake(type="AO")

    normal = new_image(f"{name}Normal", size, non_color=True)
    set_bake_target(objs, normal)
    scene.cycles.samples = 4
    print("  · baking normal detail")
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")

    px = np.empty(size * size * 4, dtype=np.float32)
    color.pixels.foreach_get(px)
    ao_px = np.empty_like(px)
    ao.pixels.foreach_get(ao_px)
    occlusion = ao_floor + (1 - ao_floor) * ao_px.reshape(-1, 4)[:, :1]
    rgba = px.reshape(-1, 4)
    rgba[:, :3] *= occlusion
    color.pixels.foreach_set(rgba.ravel())
    color.update()
    bpy.data.images.remove(ao)
    return color, normal


def atlas_material(name: str, color, normal, roughness: float) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    enable_nodes(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = color
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    ntex = nt.nodes.new("ShaderNodeTexImage")
    ntex.image = normal
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


ATLAS = {
    # slot -> (exported material name, roughness, AO floor)
    "body": ("Skin", 0.6, 0.45),
    "hair": ("Hair", 0.55, 0.35),
    "outfit": ("Cloth", 0.85, 0.3),
}


def finish_set(sb: SetBuilder, size: int, samples: int) -> list[bpy.types.Object]:
    atlas_objs = [p.obj for p in sb.parts if p.atlas]
    unwrap_shared(atlas_objs, sb.uv_weight)
    mat_name, roughness, ao_floor = ATLAS[sb.slot]
    color, normal = bake_atlas(atlas_objs, size, samples, mat_name, ao_floor)
    final = atlas_material(mat_name, color, normal, roughness)
    for o in atlas_objs:
        o.data.materials.clear()
        o.data.materials.append(final)

    # One object per (variant, socket, optional): parts with several materials export
    # as one node with several primitives.
    groups: dict[tuple, list[bpy.types.Object]] = {}
    for p in sb.parts:
        groups.setdefault((p.variant, p.socket, p.optional), []).append(p.obj)
    roots = {}
    for name, info in sb.variants.items():
        empty = bpy.data.objects.new(f"{sb.set_id}_{name}", None)
        empty.location = (info["offset"], 0, 0)
        empty["slot"] = sb.slot
        empty["variant"] = name
        for k, val in info.items():
            if k != "offset":
                empty[k] = val
        bpy.context.scene.collection.objects.link(empty)
        roots[name] = empty
    exported = list(roots.values())
    for (variant, socket, optional), objs in groups.items():
        select_only(objs)
        if len(objs) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = f"{variant}_{socket}" + (f"_{optional}" if optional else "")
        obj.data.name = obj.name
        obj["socket"] = socket
        if optional:
            obj["optional"] = optional
        loc = obj.location.copy()
        obj.parent = roots[variant]
        obj.location = loc - roots[variant].location
        exported.append(obj)

    # Drop the procedural bake sources: only the atlas and flat colours remain.
    used = {m.name for o in exported if o.type == "MESH" for m in o.data.materials}
    for m in list(bpy.data.materials):
        if m.name not in used:
            bpy.data.materials.remove(m)
    return exported


def tri_count(obj) -> int:
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def report(sb: SetBuilder, objs) -> dict[str, dict]:
    """Triangles per variant: base parts and each optional group."""
    out: dict[str, dict] = {}
    for o in objs:
        if o.type != "MESH":
            continue
        variant = o.parent["variant"]
        entry = out.setdefault(variant, {"base": 0, "optional": {}})
        n = tri_count(o)
        opt = o.get("optional")
        if opt:
            entry["optional"][opt] = entry["optional"].get(opt, 0) + n
        else:
            entry["base"] += n
    for variant, e in out.items():
        e["max"] = e["base"] + sum(e["optional"].values())
        opts = ", ".join(f"+{n} {k}" for k, n in e["optional"].items())
        print(f"  {sb.set_id:18s} {variant:10s} {e['base']:5d} tris {opts}")
    return out


def export_set(objs, path: str) -> None:
    select_only(objs)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_extras=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=90,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_lights=False,
        export_cameras=False,
        export_animations=False,
    )


def glb_uses_draco(path: str) -> bool:
    with open(path, "rb") as f:
        header = f.read(20)
        json_len = struct.unpack_from("<I", header, 12)[0]
        doc = json.loads(f.read(json_len))
    return "KHR_draco_mesh_compression" in doc.get("extensionsUsed", [])


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> None:
    args = parse_args()
    out_dir = os.path.abspath(args.out_dir)
    stats: dict[str, dict] = {}
    uncompressed: list[str] = []
    for set_id in args.sets:
        print(f"▸ {set_id}")
        reset_scene()
        if set_id == "body":
            sb = body_set()
        elif set_id == "hair":
            sb = hair_set()
        else:
            sb = outfit_set(set_id)
        objs = finish_set(sb, args.size, args.samples)
        stats[set_id] = report(sb, objs)
        path = os.path.join(out_dir, f"{sb.set_id}.glb")
        if args.blend:
            for img in bpy.data.images:
                img.pack()
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
        export_set(objs, path)
        if not glb_uses_draco(path):
            uncompressed.append(path)
        print(f"  ✔ wrote {os.path.relpath(path, REPO_ROOT)} ({os.path.getsize(path) / 1024:.0f} KB)")

    # Worst case: body with every optional part + the biggest hairstyle + the biggest outfit.
    worst = 0
    for group in ("body", "hair", "outfit"):
        sets = [s for s in stats if (s == group) or (group == "outfit" and s in OUTFITS)]
        if sets:
            worst += max(e["max"] for s in sets for e in stats[s].values())
    if set(ALL_SETS) <= set(stats):
        print(f"▸ worst-case character: {worst} triangles (budget {TRI_BUDGET})")
        if worst >= TRI_BUDGET:
            sys.exit(f"✖ over the {TRI_BUDGET}-triangle character budget")
    if uncompressed:
        rel = " ".join(os.path.relpath(p, REPO_ROOT) for p in uncompressed)
        sys.exit(
            "✖ these files were written WITHOUT Draco compression: this Blender build has no Draco\n"
            "  library (common with the pip `bpy` module). Use Blender.app, or compress them with:\n"
            f"    for f in {rel}; do npx @gltf-transform/cli draco \"$f\" \"$f\"; done"
        )


if __name__ == "__main__":
    main()

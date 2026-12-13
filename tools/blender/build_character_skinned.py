"""
Vacation Cabin Simulator: skinned character builder (Milestone 11).

Turns the free CC0 Quaternius "Universal Base Characters" and "Universal
Animation Library" packs into the game's stylized, skinned characters:

    public/assets/characters/character_male.glb     skeleton + skin, eyes, brows, glasses,
    public/assets/characters/character_female.glb   6 hairstyles and 5 outfits, all skinned
    public/assets/characters/anims.glb              Idle / Walk / Jog / Sitting clips

The source packs are NOT in the repo (they live in the gitignored
private/vendor/quaternius/). Download the free "[Standard]" zips from
https://quaternius.itch.io/universal-base-characters and
https://quaternius.itch.io/universal-animation-library, unzip them there, then run
(from the repo root):

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        -P tools/blender/build_character_skinned.py

Options (after `--`):

    --vendor PATH     unzipped packs            (default: private/vendor/quaternius)
    --out-dir PATH    output folder             (default: public/assets/characters)
    --bodies LIST     male,female               (default: both)
    --samples N       AO bake samples           (default: 48)
    --preview DIR     also render front/side preview PNGs of every combination
    --blend PATH      also save the last body's .blend for hand-tweaking

What it does to the "Superhero" bodies so they feel cozy, not action-hero:
  * scales them to 1.74 m (male) / 1.66 m (female), narrows the heroic shoulders
    and enlarges the head a touch (stylized proportions)
  * drops the muscle normal maps; skin is a near-white detail map tinted at
    runtime (8 skin tones) with a soft matte roughness (0.7)
  * decimates (hands and hidden areas hardest, the face least)
  * builds the 5 outfits as smoothed, offset shells of the body itself, so they
    carry the body's own skin weights and never let skin poke through; the body
    faces each outfit hides are removed from that outfit's skin piece
  * fabrics are procedural (plaid, denim, knit, quilted nylon, fleece, leather)
    baked with ambient occlusion into one 512² atlas + normal map per outfit

How the game uses the files (keep in sync with src/engine/character/skinned.ts):
  * every mesh node has a "part" extra: skin (always), skinFor (bare skin left
    visible by one outfit; "outfit" extra names it), eyes, brows, glasses
    (older adults only), hair ("variant" = hairstyle id) or outfit ("variant" =
    outfit id); materials named Skin, Brow and Hair are tinted at runtime
  * the armature keeps the Quaternius bone names and orientations (imported
    with the BLENDER bone heuristic, so rest rotations round-trip exactly); the
    game retargets anims.glb onto each skeleton by bone name
  * anims.glb's armature carries "walkSpeed" / "jogSpeed" extras: the ground
    speed (m/s, at the clip's own scale) that keeps the feet from sliding
  * Blender axes: +X = the character's left, -Y = front, +Z = up; glTF export
    turns -Y into +Z, the direction the game's characters face
  * any combination (skin + its outfit's bare skin + eyes + brows + glasses +
    hairstyle + outfit) must stay under 10,000 triangles; the script stops if not

Source models and animations: Quaternius (CC0). This script: MIT, like the repo.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import struct
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TRI_BUDGET = 10_000

UBC = "Universal Base Characters[Standard]"
UAL = "Universal Animation Library[Standard]"

BODIES = {
    "male": {
        "src": "Superhero_Male_FullBody",
        "skin": "T_Superhero_Male_Ligh.png",
        "height": 1.74,
        "shoulders": 0.34,  # share of the neck→shoulder span taken in
        "head": 1.08,
        "crop": "Hair_Buzzed",
    },
    "female": {
        "src": "Superhero_Female_FullBody",
        "skin": "T_Superhero_Female_Light_BaseColor.png",
        "height": 1.66,
        "shoulders": 0.22,
        "head": 1.07,
        "crop": "Hair_BuzzedFemale",
    },
}

CLIPS = ["Idle_Loop", "Walk_Loop", "Jog_Fwd_Loop", "Sitting_Idle_Loop"]

# Body regions by each vertex's dominant bone (prefix match).
REGIONS = {
    "head": ("Head", "neck_01"),
    "hand": ("hand", "index", "middle", "pinky", "ring", "thumb"),
    "fore": ("lowerarm",),
    "upper": ("upperarm", "clavicle"),
    "torso": ("spine",),
    "hips": ("pelvis", "root"),
    "thigh": ("thigh",),
    "calf": ("calf",),
    "foot": ("foot", "ball"),
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--vendor", default=os.path.join(REPO_ROOT, "private", "vendor", "quaternius"))
    p.add_argument("--out-dir", default=os.path.join(REPO_ROOT, "public", "assets", "characters"))
    p.add_argument("--bodies", default="male,female")
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--preview", default=None)
    p.add_argument("--blend", default=None)
    p.add_argument("--stage", default="all", help="debug: stop after 'fit' to preview raw fitting")
    a = p.parse_args(argv)
    a.bodies = [b for b in a.bodies.split(",") if b]
    return a


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------


def clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


def smoothstep(e0: float, e1: float, x: float) -> float:
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def hex_rgba(h: str):
    h = h.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4  # noqa: E731
    return (lin(r), lin(g), lin(b), 1.0)


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def select_only(objs) -> None:
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def import_gltf(path: str) -> list[bpy.types.Object]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path, bone_heuristic="BLENDER")
    return [o for o in bpy.data.objects if o not in before]


def tri_count(obj) -> int:
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def region_of(bone: str) -> str:
    for region, prefixes in REGIONS.items():
        if bone.startswith(prefixes):
            return region
    return "hips"


def vertex_regions(obj) -> list[str]:
    names = {g.index: g.name for g in obj.vertex_groups}
    out = []
    for v in obj.data.vertices:
        best = max(v.groups, key=lambda g: g.weight, default=None)
        out.append(region_of(names[best.group]) if best else "hips")
    return out


def enable_nodes(mat: bpy.types.Material) -> None:
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True


def load_image(path: str, name: str, size: int, non_color: bool = False) -> bpy.types.Image:
    img = bpy.data.images.load(path)
    img.name = name
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    if img.size[0] > size:
        img.scale(size, size)
    return img


def image_material(name: str, image, roughness: float, double_sided: bool = False) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    enable_nodes(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    mat.use_backface_culling = not double_sided
    return mat


def flat_material(name: str, color: str, roughness: float, metallic: float = 0.0) -> bpy.types.Material:
    mat = image_material(name, None, roughness)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba(color)
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def whiten(img: bpy.types.Image, target: float = 0.93, calm: float = 0.35, skin: bool = True) -> None:
    """Near-white detail map for runtime tinting: divide by the median colour, then
    pull every pixel `calm` of the way toward flat (softens heroic shading)."""
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    rgba = px.reshape(-1, 4)
    rgb = rgba[:, :3]
    if skin:
        lum = rgb.mean(axis=1)
        sat = rgb.max(axis=1) - rgb.min(axis=1)
        sample = rgb[(sat > 0.08) & (lum > 0.15)]
    else:
        sample = rgb[rgb.mean(axis=1) > 0.05]
    ref = np.median(sample, axis=0) if len(sample) else np.array([0.8, 0.6, 0.5])
    if not skin:
        ref = np.full(3, ref.mean())  # keep hair neutral grey → pure tint
    out = rgb / np.maximum(ref, 1e-3) * target
    out = out * (1 - calm) + target * calm
    rgba[:, :3] = np.clip(out, 0, 1)
    rgba[:, 3] = 1.0
    img.pixels.foreach_set(rgba.ravel())
    img.update()


def duplicate(obj, name: str):
    o = obj.copy()
    o.data = obj.data.copy()
    o.name = name
    o.data.name = name
    obj.users_collection[0].objects.link(o)
    return o


def bm_regions(bm, obj) -> dict:
    """Dominant region per BMVert (by its strongest bone weight)."""
    names = {g.index: g.name for g in obj.vertex_groups}
    dl = bm.verts.layers.deform.active
    out = {}
    for v in bm.verts:
        d = v[dl] if dl else {}
        best = max(d.items(), key=lambda kv: kv[1], default=None)
        out[v] = region_of(names[best[0]]) if best else "hips"
    return out


def face_region(f, regions) -> str:
    rs = [regions[v] for v in f.verts]
    return max(set(rs), key=rs.count)


def decimate_regions(obj, ratios: dict[str, float], symmetric: bool = True) -> None:
    """Collapse-decimates each region's own faces (seams between regions stay put,
    so separately decimated areas still meet exactly)."""
    select_only([obj])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    for region, ratio in ratios.items():
        bm = bmesh.from_edit_mesh(obj.data)
        regions = bm_regions(bm, obj)
        for f in bm.faces:
            f.select_set(all(regions[v] == region for v in f.verts))
        bmesh.update_edit_mesh(obj.data)
        bpy.ops.mesh.decimate(ratio=ratio, use_symmetry=symmetric, symmetry_axis="X")
    bpy.ops.object.mode_set(mode="OBJECT")


def decimate_all(obj, ratio: float, symmetric: bool = False) -> None:
    select_only([obj])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.decimate(ratio=ratio, use_symmetry=symmetric, symmetry_axis="X")
    bpy.ops.object.mode_set(mode="OBJECT")


# ---------------------------------------------------------------------------
# Fabric materials: procedural node trees in object space (metres), baked into
# each outfit's atlas. Shared with the look of the earlier parts-based outfits.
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


# ---------------------------------------------------------------------------
# Stage 1: import a body and its hairstyles, soften the proportions
# ---------------------------------------------------------------------------


class Body:
    def __init__(self, key: str, args):
        self.key = key
        self.cfg = BODIES[key]
        self.args = args
        base = os.path.join(args.vendor, UBC, "Base Characters", "Godot - UE", self.cfg["src"] + ".gltf")
        objs = import_gltf(base)
        self.arm = next(o for o in objs if o.type == "ARMATURE")
        self.arm.name = "Armature"
        self.arm.data.name = "Armature"
        self.body = next(o for o in objs if o.type == "MESH" and o.name.lower().startswith("superhero"))
        self.eyes = next(o for o in objs if o.type == "MESH" and o.name.startswith("Eyes"))
        self.brows = next(o for o in objs if o.type == "MESH" and o.name.startswith("Eyebrows"))
        for o in objs:
            if o.type == "MESH" and o not in (self.body, self.eyes, self.brows):
                bpy.data.objects.remove(o)
        self.hairs: dict[str, bpy.types.Object] = {}

    def head(self, arm=None) -> tuple[Vector, float]:
        b = (arm or self.arm).data.bones["Head"]
        return Vector(b.head_local), b.length

    def import_hair(self, name: str) -> bpy.types.Object:
        path = os.path.join(self.args.vendor, UBC, "Hairstyles", "Rigged to Head Bone", "glTF (Godot -Unreal)", name + ".gltf")
        objs = import_gltf(path)
        src_arm = next(o for o in objs if o.type == "ARMATURE")
        mesh = next(o for o in objs if o.type == "MESH")
        # Fit from the pack's head to this body's head (same skull, maybe a
        # different height and size).
        (sh, sl), (th, tl) = self.head(src_arm), self.head()
        k = tl / sl
        for v in mesh.data.vertices:
            v.co = th + (mesh.matrix_world @ v.co - sh) * k
        mesh.matrix_world = Matrix.Identity(4)
        mesh.parent = self.arm
        for m in mesh.modifiers:
            if m.type == "ARMATURE":
                m.object = self.arm
        src_data = src_arm.data
        for o in objs:
            if o is not mesh:
                bpy.data.objects.remove(o)
        bpy.data.armatures.remove(src_data)
        mesh.name = name
        return mesh

    def soften(self) -> None:
        """Cozy proportions: shorter, narrower shoulders, a slightly bigger head.

        The same smooth deformation moves mesh vertices and bone heads, and bones
        only translate (or scale along themselves), so every bone keeps the
        Quaternius orientation the animation clips expect."""
        bones = self.arm.data.bones
        head_pivot = Vector(bones["Head"].head_local)
        z_chest = bones["spine_02"].head_local.z
        z_shoulder = bones["upperarm_l"].head_local.z
        xs = abs(bones["upperarm_l"].head_local.x)
        xn = 0.075
        c = self.cfg["shoulders"]
        hk = self.cfg["head"]
        meshes = [self.body, self.eyes, self.brows, *self.hairs.values()]
        top = max((self.body.matrix_world @ v.co).z for v in self.body.data.vertices)
        s = self.cfg["height"] / (top + (hk - 1) * (top - head_pivot.z))

        def narrow(p: Vector) -> Vector:
            w = smoothstep(z_chest, z_shoulder, p.z)
            ax = abs(p.x)
            if ax <= xn or w == 0:
                return p
            if ax <= xs:
                nx = xn + (ax - xn) * (1 - c * w)
            else:
                nx = ax - (xs - xn) * c * w
            return Vector((math.copysign(nx, p.x), p.y, p.z))

        def head_scale(p: Vector, w: float) -> Vector:
            return head_pivot + (p - head_pivot) * (1 + (hk - 1) * w)

        def full(p: Vector, w_head: float) -> Vector:
            return narrow(head_scale(p, w_head)) * s

        for obj in meshes:
            hidx = obj.vertex_groups["Head"].index if "Head" in obj.vertex_groups else None
            mw = obj.matrix_world
            inv = mw.inverted()
            for v in obj.data.vertices:
                w = 0.0
                if hidx is not None:
                    w = next((g.weight for g in v.groups if g.group == hidx), 0.0)
                v.co = inv @ full(mw @ v.co, w)

        select_only([self.arm])
        bpy.ops.object.mode_set(mode="EDIT")
        for eb in self.arm.data.edit_bones:
            d = eb.tail - eb.head
            is_head = eb.name == "Head"
            nh = full(eb.head.copy(), 0.0)
            roll = eb.roll
            eb.head = nh
            eb.tail = nh + d * s * (hk if is_head else 1.0)
            eb.roll = roll
        bpy.ops.object.mode_set(mode="OBJECT")
        self.scale = s

    def push_out_hair(self, margin: float = 0.006) -> None:
        """Lift hair that sinks into the (softened, maybe differently shaped) scalp.

        A vertex's signed distance d from the body surface maps to
        margin·exp((d − margin)/margin) when d < margin: everything ends up just
        outside the skin, but stacked cards keep their order (no z-fighting)."""
        deps = bpy.context.evaluated_depsgraph_get()
        tree = BVHTree.FromObject(self.body, deps)
        bw = self.body.matrix_world
        bw_inv = bw.inverted()
        for hid, obj in self.hairs.items():
            if hid == "curly":
                continue  # its curls are embedded on purpose
            mw = obj.matrix_world
            inv = mw.inverted()
            moved = 0
            for v in obj.data.vertices:
                p = bw_inv @ (mw @ v.co)
                hit, normal, _i, _dist = tree.find_nearest(p)
                if hit is None:
                    continue
                d = (p - hit).dot(normal)
                if d >= margin:
                    continue
                nd = margin * math.exp((d - margin) / margin)
                v.co = inv @ (bw @ (hit + normal * nd + (p - hit - normal * d)))
                moved += 1
            print(f"  hair {hid}: lifted {moved}/{len(obj.data.vertices)} verts off the scalp")


def quilted(name: str, color: str, shade: str):
    """Puffer-vest nylon: horizontal down channels, a soft sheen."""
    nb = NB(name, 0.5)
    _, _, z = nb.sep()
    ch = nb.math("FRACT", nb.math("DIVIDE", z, 0.07))
    ridge = nb.math("SINE", nb.math("MULTIPLY", ch, math.pi))  # 0 at the stitch lines, 1 between
    n = nb.noise(nb.obj, 30.0, 2.0)
    col = nb.mix(nb.math("MULTIPLY", nb.math("SUBTRACT", 1.0, ridge), 0.6), color, shade)
    nb.base(nb.mix(nb.math("MULTIPLY", n, 0.2), col, shade))
    nb.bump(ridge, 0.6, 0.006)
    return nb.mat


def boot_leather(name: str, color: str, shade: str, rubber: str | None = None, rubber_top: float = 0.06, sole: str = "#2a211b"):
    """Boots in body space (metres above the ground): mottled leather, optional rubber
    lower shell, dark sole band."""
    nb = NB(name, 0.6)
    mottle = nb.noise(nb.obj, 25.0, 3.0)
    col = nb.mix(nb.math("MULTIPLY", mottle, 0.5), color, shade)
    _, _, z = nb.sep()
    if rubber:
        col = nb.mix(nb.math("LESS_THAN", z, rubber_top), col, rubber)
    col = nb.mix(nb.math("LESS_THAN", z, 0.022), col, sole)
    nb.base(col)
    nb.bump(nb.math("MULTIPLY", nb.wave(nb.obj, 40.0, 6.0, 2.0, "Z"), mottle), 0.25, 0.003)
    return nb.mat


class Layer:
    """One garment layer: a smoothed, offset copy of some body faces."""

    def __init__(self, name: str, regions: tuple[str, ...], mat, offset: float, keep=None, hem: float = 0.004, level=None):
        self.name = name
        self.regions = regions
        self.mat = mat
        self.offset = offset
        self.keep = keep  # optional filter on (face centre, region)
        self.hem = hem
        self.level = level  # (axis, threshold, below): straighten a filtered hem past the threshold


TOP = ("upper", "fore", "torso")
LEGS = ("hips", "thigh", "calf")


def outfit_layers(b: "Body") -> dict[str, list[Layer]]:
    """The five outfits, sized from this body's (softened) skeleton."""
    bones = b.arm.data.bones
    z_pelvis = bones["pelvis"].head_local.z
    z_chest = bones["spine_03"].head_local.z
    z_ankle = bones["foot_l"].head_local.z
    xs = abs(bones["upperarm_l"].head_local.x)
    xe = abs(bones["lowerarm_l"].head_local.x)
    s = b.scale

    def boots(height):
        return lambda c, r: r == "foot" or c.z < z_ankle + height * s

    def short_sleeves(c, r):
        return r != "upper" or abs(c.x) < xs + 0.45 * (xe - xs)

    strap_x = 0.5 * xs

    def bib(c, r):
        if r != "torso":
            return True
        if abs(abs(c.x) - strap_x) < 0.022 * s:
            return True  # shoulder straps, front and back
        return c.z < z_chest - 0.03 * s

    boot_level = ("z", z_ankle + 0.03 * s, False)
    sleeve_level = ("x", xs + 0.1 * (xe - xs), False)
    waist = z_pelvis + 0.04 * s
    hem_level = ("z", waist + 0.05 * s, True)

    def top(c, r):  # tops stop at the waist (no shirt-tail flap between the legs)
        return r != "torso" or c.z > waist

    def tee(c, r):
        return top(c, r) and short_sleeves(c, r)

    return {
        "flannel": [
            Layer("Shirt", TOP, plaid("Flannel", "#b23a2e", "#2a1713", "#e9c9a0"), 0.013, top, 0.006, hem_level),
            Layer("Jeans", LEGS, denim("Jeans", "#2c5486", "#557fb0"), 0.008),
            Layer("Boots", ("foot", "calf"), boot_leather("WorkBoot", "#8a5a34", "#5e3a20"), 0.014, boots(0.09), 0.002, boot_level),
        ],
        "knit": [
            Layer("Sweater", TOP, knit("Sweater", "#e9dcc2", "#b9a98d"), 0.02, top, 0.008, hem_level),
            Layer("Cords", LEGS, corduroy("Cords", "#6b4a33", "#4c3322"), 0.008),
            Layer("Boots", ("foot", "calf"), boot_leather("ChelseaBoot", "#4a2f1f", "#2f1d13", sole="#1f1813"), 0.013, boots(0.1), 0.002, boot_level),
        ],
        "puffer": [
            Layer("Henley", TOP, cotton("Henley", "#8c9a8a", "#7b8979"), 0.009, top),
            Layer("Vest", ("torso",), quilted("Vest", "#cf6a2f", "#a9521f"), 0.032, top, 0.006, hem_level),
            Layer("Chinos", LEGS, cotton("Chinos", "#b59b74", "#a1875f"), 0.008),
            Layer("Boots", ("foot", "calf"), boot_leather("DuckBoot", "#b7895a", "#9a6f45", rubber="#4a3426", rubber_top=0.085, sole="#3a2a20"), 0.014, boots(0.12), 0.002, boot_level),
        ],
        "overalls": [
            Layer("Tee", ("upper", "torso"), cotton("Tee", "#e2b445", "#d4a434"), 0.008, tee, 0.005, sleeve_level),
            Layer("Overalls", ("torso", *LEGS), denim("Overall", "#4a6d8c", "#7896b3"), 0.015, bib, 0.003),
            Layer("Boots", ("foot", "calf"), boot_leather("Wellies", "#3f5d3a", "#33502f", rubber="#2c2a26", rubber_top=0.05, sole="#2c2a26"), 0.018, boots(0.24), 0.002, boot_level),
        ],
        "fleece": [
            Layer("Fleece", TOP, fleece("Fleece", "#3f6b4f", "#355b43"), 0.017, top, 0.006, hem_level),
            Layer("Joggers", LEGS, cotton("Joggers", "#3a3d42", "#32353a"), 0.009),
            Layer("Boots", ("foot", "calf"), boot_leather("HikingBoot", "#7a7570", "#615c57", sole="#2b2622"), 0.014, boots(0.11), 0.002, boot_level),
        ],
    }


def build_layer(base, layer: Layer, faces: set[int], name: str):
    """Copies the given faces of the smoothed body (plus one ring around them, so
    the garment overlaps the bare-skin rim) and inflates them by the layer's
    thickness. Every layer of an outfit starts from the same smoothed surface,
    so a thicker layer is always outside a thinner one."""
    o = duplicate(base, name)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    keep = {bm.faces[i] for i in faces}
    ring = {g for f in keep for v in f.verts for g in v.link_faces} - keep
    keep |= ring
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep], context="FACES")
    if layer.level:
        straighten(bm, *layer.level)
    bm.normal_update()
    moves = [(v, v.normal * (layer.offset + (layer.hem if v.is_boundary else 0.0))) for v in bm.verts]
    for v, d in moves:
        v.co += d
    bm.to_mesh(o.data)
    bm.free()
    o.data.materials.clear()
    o.data.materials.append(layer.mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def straighten(bm, axis: str, threshold: float, below: bool) -> None:
    """A hem cut by a position filter is a sawtooth of triangle edges: move its
    boundary vertices (past `threshold` on `axis`, per side) to their mean."""
    i = "xyz".index(axis)
    for side in (1, -1):
        verts = [
            v
            for v in bm.verts
            if v.is_boundary and ((abs(v.co[i]) < threshold) if below else (abs(v.co[i]) > threshold)) and (v.co.x >= 0) == (side > 0)
        ]
        if not verts:
            continue
        mean = sum(abs(v.co[i]) for v in verts) / len(verts)
        for v in verts:
            v.co[i] = math.copysign(mean, v.co[i])


def make_bob(b: "Body"):
    """Bob: the long hairstyle trimmed just under the jaw."""
    o = duplicate(b.hairs["long"], "Hair_Bob")
    pivot, _ = b.head()
    cut = pivot.z - 0.035
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < cut], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    return o


def make_curly(b: "Body"):
    """Curls: the close crop as a scalp cap with soft round curls scattered over it."""
    import random

    rnd = random.Random(7)
    o = duplicate(b.hairs["crop"], "Hair_Curly")
    pivot, length = b.head()
    k = length / 0.2  # head bone length as a size reference
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.normal_update()
    dl = bm.verts.layers.deform.verify()
    uv = bm.loops.layers.uv.active
    head = o.vertex_groups["Head"].index
    def scalp(v):
        if v.normal.z < -0.3 or v.co.z < pivot.z - 0.03 * k:
            return False
        return not (v.co.y < pivot.y - 0.04 * k and v.co.z < pivot.z + 0.1 * k)  # keep the forehead clear

    cands = [v for v in bm.verts if scalp(v)]
    # Farthest-point sampling: evenly spread curls.
    picks = [max(cands, key=lambda v: v.co.z)]
    dist = {v: (v.co - picks[0].co).length for v in cands}
    while len(picks) < 56:
        nxt = max(cands, key=lambda v: dist[v])
        picks.append(nxt)
        for v in cands:
            dist[v] = min(dist[v], (v.co - nxt.co).length)
    for p in picks:
        r = 0.04 * k * rnd.uniform(0.85, 1.15)
        centre = p.co + p.normal * (r * 0.2)
        rot = Matrix.Rotation(rnd.uniform(0, math.tau), 4, Vector((rnd.random(), rnd.random(), rnd.random())).normalized())
        res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r, matrix=Matrix.Translation(centre) @ rot)
        u0, v0 = rnd.uniform(0.2, 0.8), rnd.uniform(0.2, 0.8)
        for v in res["verts"]:
            v[dl][head] = 1.0
            for loop in v.link_loops:
                loop[uv].uv = (u0 + (v.co.x - centre.x) * 2, v0 + (v.co.z - centre.z) * 2)
    bm.to_mesh(o.data)
    bm.free()
    for poly in o.data.polygons:
        poly.use_smooth = True
    return o


def bm_ring(bm, centre: Vector, rx: float, rz: float, w: float, depth: float, segs: int = 14):
    """A flat glasses rim facing -Y: a rectangular-section loop around `centre`."""
    rings = []
    for (dr, dy) in ((0, 0), (w, 0), (w, depth), (0, depth)):
        ring = []
        for i in range(segs):
            a = math.tau * i / segs
            ring.append(bm.verts.new(centre + Vector(((rx + dr) * math.cos(a), dy, (rz + dr) * math.sin(a)))))
        rings.append(ring)
    faces = []
    for j in range(4):
        r0, r1 = rings[j], rings[(j + 1) % 4]
        for i in range(segs):
            faces.append(bm.faces.new((r0[i], r0[(i + 1) % segs], r1[(i + 1) % segs], r1[i])))
    return faces


def bm_bar(bm, a: Vector, b: Vector, t: float):
    """A thin square bar from a to b."""
    d = (b - a).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-3:
        side = d.cross(Vector((1, 0, 0)))
    side.normalize()
    up = side.cross(d).normalized()
    corners = [side * sx * t + up * sz * t for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    va = [bm.verts.new(a + c) for c in corners]
    vb = [bm.verts.new(b + c) for c in corners]
    for i in range(4):
        bm.faces.new((va[i], va[(i + 1) % 4], vb[(i + 1) % 4], vb[i]))
    bm.faces.new(list(reversed(va)))
    bm.faces.new(vb)


def make_glasses(b: "Body"):
    """Reading glasses (older adults), rigid on the head bone."""
    eyes = [b.eyes.matrix_world @ v.co for v in b.eyes.data.vertices]
    left = [p for p in eyes if p.x > 0]
    right = [p for p in eyes if p.x <= 0]
    cl = sum(left, Vector()) / len(left)
    cr = sum(right, Vector()) / len(right)
    front = min(p.y for p in eyes) - 0.012
    size = (cl - cr).length
    rx, rz = size * 0.42, size * 0.33
    bm = bmesh.new()
    for c in (cl, cr):
        bm_ring(bm, Vector((c.x, front, c.z - 0.004)), rx, rz, 0.004, 0.004)
    # Bridge and temples back to the ears.
    bm_bar(bm, Vector((cr.x + rx + 0.002, front, cr.z + 0.006)), Vector((cl.x - rx - 0.002, front, cl.z + 0.006)), 0.0018)
    for c, sx in ((cl, 1), (cr, -1)):
        hinge = Vector((c.x + sx * (rx + 0.003), front + 0.003, c.z + 0.004))
        ear = Vector((c.x + sx * (rx + 0.012), front + 0.105, c.z - 0.008))
        bm_bar(bm, hinge, ear, 0.0018)
    mesh = bpy.data.meshes.new("Glasses")
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new("Glasses", mesh)
    b.arm.users_collection[0].objects.link(o)
    o.parent = b.arm
    vg = o.vertex_groups.new(name="Head")
    vg.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
    mod = o.modifiers.new("Armature", "ARMATURE")
    mod.object = b.arm
    mesh.materials.append(flat_material("Glasses", "#5a3b28", 0.4))
    return o


# ---- Atlas bake (outfits) -------------------------------------------------


def new_image(name: str, size: int, non_color: bool = False) -> bpy.types.Image:
    img = bpy.data.images.new(name, size, size, alpha=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def set_bake_target(obj, image) -> None:
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.get("BakeTarget") or nt.nodes.new("ShaderNodeTexImage")
        node.name = "BakeTarget"
        node.image = image
        for n in nt.nodes:
            n.select = False
        node.select = True
        nt.nodes.active = node


def bake_outfit(obj, size: int, samples: int, name: str):
    """Unwraps one outfit and bakes its fabrics (colour × AO) and a normal map."""
    me = obj.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="UVMap")
    bpy.context.scene.tool_settings.use_uv_select_sync = True  # UV ops act on every face
    select_only([obj])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.015, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.01, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.bake.margin = 4
    scene.render.bake.use_clear = True
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = 0.18

    color = new_image(f"{name}Color", size)
    set_bake_target(obj, color)
    scene.cycles.samples = 4
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
    ao = new_image(f"{name}AO", size, non_color=True)
    set_bake_target(obj, ao)
    scene.cycles.samples = samples
    bpy.ops.object.bake(type="AO")
    normal = new_image(f"{name}Normal", size, non_color=True)
    set_bake_target(obj, normal)
    scene.cycles.samples = 4
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")

    px = np.empty(size * size * 4, dtype=np.float32)
    color.pixels.foreach_get(px)
    ao_px = np.empty_like(px)
    ao.pixels.foreach_get(ao_px)
    rgba = px.reshape(-1, 4)
    rgba[:, :3] *= 0.38 + 0.62 * ao_px.reshape(-1, 4)[:, :1]
    color.pixels.foreach_set(rgba.ravel())
    color.update()
    bpy.data.images.remove(ao)

    mat = bpy.data.materials.new(name)
    enable_nodes(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.9
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = color
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    ntex = nt.nodes.new("ShaderNodeTexImage")
    ntex.image = normal
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.6
    nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    mat.use_backface_culling = False  # see into sleeves and collars without holes
    me.materials.clear()
    me.materials.append(mat)


# ---- Body assembly ----------------------------------------------------------


def interior(covered: set[int], face_verts: dict[int, list[int]]) -> set[int]:
    """Covered faces with no corner on an uncovered face: what a garment fully hides.
    The ring of covered faces at its edge stays, tucked under the garment's hem."""
    bare = {v for i, vs in face_verts.items() if i not in covered for v in vs}
    return {i for i in covered if not any(v in bare for v in face_verts[i])}



def finish_body(b: "Body") -> list:
    tex_dir = os.path.join(b.args.vendor, UBC, "Base Characters", "Textures")
    # Materials: tinted skin / hair / brows, warm eyes.
    skin_img = load_image(os.path.join(tex_dir, b.cfg["skin"]), "SkinDetail", 512)
    whiten(skin_img)
    hair_imgs = {}
    for key, fname in (("1", "T_Hair_1_BaseColor.png"), ("2", "T_Hair_2_BaseColor.png")):
        img = load_image(os.path.join(tex_dir, fname), f"HairDetail{key}", 256)
        whiten(img, 0.95, 0.25, skin=False)
        hair_imgs[key] = img
    eye_img = load_image(os.path.join(tex_dir, "T_Eye_Brown.png"), "EyeBrown", 128)
    skin_mat = image_material("Skin", skin_img, 0.7)
    hair_mats = {k: image_material("Hair" if k == "1" else "Hair_B", img, 0.75, double_sided=True) for k, img in hair_imgs.items()}
    brow_mats = {k: image_material("Brow" if k == "1" else "Brow_B", img, 0.8, double_sided=True) for k, img in hair_imgs.items()}
    eye_mat = image_material("Eyes", eye_img, 0.3)

    def swap(obj, table):
        for slot in obj.material_slots:
            key = "2" if slot.material and slot.material.name.startswith("MI_Hair_2") else "1"
            slot.material = table[key]

    b.body.data.materials.clear()
    b.body.data.materials.append(skin_mat)
    b.eyes.data.materials.clear()
    b.eyes.data.materials.append(eye_mat)
    swap(b.brows, brow_mats)
    for h in b.hairs.values():
        swap(h, hair_mats)

    # Decimate: the face least, hands and feet (hidden in boots) most.
    decimate_regions(b.body, {"head": 0.68, "hand": 0.24, "foot": 0.3, "torso": 0.42, "upper": 0.42, "fore": 0.42, "hips": 0.45, "thigh": 0.42, "calf": 0.42})
    decimate_all(b.eyes, 0.6, symmetric=True)
    decimate_all(b.brows, 0.5 if b.key == "male" else 0.4, symmetric=True)
    for hid, ratio in (("long", 0.5), ("bun", 0.45), ("bob", 0.5), ("swept", 0.85)):
        decimate_all(b.hairs[hid], ratio)

    # Outfits: one smoothed, inflated shell per garment layer, joined and baked.
    bm = bmesh.new()
    bm.from_mesh(b.body.data)
    bm.faces.ensure_lookup_table()
    regions = bm_regions(bm, b.body)
    face_reg = {f.index: face_region(f, regions) for f in bm.faces}
    centres = {f.index: b.body.matrix_world @ f.calc_center_median() for f in bm.faces}
    always = {f.index for f in bm.faces if all(regions[v] in ("head", "hand") for v in f.verts)}
    face_verts = {f.index: [v.index for v in f.verts] for f in bm.faces}
    bm.free()

    # One smoothed copy of the body (muscle definition gone; head and hands pinned) that
    # every garment layer is inflated from.
    base = duplicate(b.body, "SmoothBase")
    bm = bmesh.new()
    bm.from_mesh(base.data)
    regions = bm_regions(bm, base)
    loose = [v for v in bm.verts if regions[v] not in ("head", "hand") and not v.is_boundary]
    for _ in range(5):
        bmesh.ops.smooth_vert(bm, verts=loose, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(base.data)
    bm.free()

    outfits: dict[str, bpy.types.Object] = {}
    hidden: dict[str, set[int]] = {}
    for oid, layers in outfit_layers(b).items():
        covered: set[int] = set()
        parts = []
        # Outermost first: an inner layer loses the faces an outer one fully hides
        # (keeping a rim under the outer layer's edge), so it can never poke through.
        for layer in sorted(layers, key=lambda l: -l.offset):
            faces = {i for i, r in face_reg.items() if r in layer.regions and (layer.keep is None or layer.keep(centres[i], r))}
            faces -= interior(covered, face_verts)
            covered |= faces
            parts.append(build_layer(base, layer, faces, f"{oid}_{layer.name}"))
        select_only(parts)
        if len(parts) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = obj.data.name = f"Outfit_{oid}"
        outfits[oid] = obj
        hidden[oid] = interior(covered, face_verts)

    # Bake each outfit alone (others hidden so they don't shadow it).
    for oid, obj in outfits.items():
        print(f"  · baking {oid}")
        for other in outfits.values():
            other.hide_render = other is not obj
        for h in b.hairs.values():
            h.hide_render = True
        b.body.hide_render = True  # it pokes through where the shell was smoothed
        bake_outfit(obj, 512, b.args.samples, f"Cloth_{oid}")
    for obj in [*outfits.values(), *b.hairs.values(), b.body]:
        obj.hide_render = False

    bpy.data.objects.remove(base)
    glasses = make_glasses(b)

    # Skin pieces: head + hands always; per outfit, the bare skin it leaves visible.
    def piece(name: str, keep: set[int]):
        o = duplicate(b.body, name)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
        bm.to_mesh(o.data)
        bm.free()
        return o

    skin = piece("Skin", always)
    skin["part"] = "skin"
    exported = [skin]
    every = set(face_reg)
    for oid in outfits:
        p = piece(f"Skin_{oid}", every - always - hidden[oid])
        p["part"] = "skinFor"
        p["outfit"] = oid
        exported.append(p)
    bpy.data.objects.remove(b.body)

    b.eyes.name = "Eyes"
    b.eyes["part"] = "eyes"
    b.brows.name = "Brows"
    b.brows["part"] = "brows"
    glasses["part"] = "glasses"
    exported += [b.eyes, b.brows, glasses]
    for hid, h in b.hairs.items():
        h.name = h.data.name = f"Hair_{hid}"
        h["part"] = "hair"
        h["variant"] = hid
        exported.append(h)
    for oid, o in outfits.items():
        o["part"] = "outfit"
        o["variant"] = oid
        exported.append(o)
    for o in exported:
        for poly in o.data.polygons:
            poly.use_smooth = True
    return exported


def report_body(b: "Body", objs) -> dict[str, int]:
    """Worst triangle count per outfit (with the biggest hairstyle and glasses)."""
    tris = {o.name: tri_count(o) for o in objs}
    base = sum(tri_count(o) for o in objs if o.get("part") in ("skin", "eyes", "brows", "glasses"))
    hair = max(tri_count(o) for o in objs if o.get("part") == "hair")
    out = {}
    for o in objs:
        if o.get("part") != "outfit":
            continue
        oid = o["variant"]
        bare = sum(tri_count(p) for p in objs if p.get("part") == "skinFor" and p.get("outfit") == oid)
        out[oid] = base + bare + hair + tri_count(o)
    print("  parts: " + ", ".join(f"{k} {v}" for k, v in tris.items()))
    print("  worst per outfit: " + ", ".join(f"{k} {v}" for k, v in out.items()))
    return out


def preview_body(b: "Body", objs, folder: str) -> None:
    by = {(o.get("part"), o.get("variant") or o.get("outfit")): o for o in objs}
    hairs = ["crop", "swept", "curly", "bob", "long", "bun"]
    for i, oid in enumerate(["flannel", "knit", "puffer", "overalls", "fleece"]):
        show = [by[("skin", None)], by[("skinFor", oid)], by[("eyes", None)], by[("brows", None)], by[("hair", hairs[i])], by[("outfit", oid)]]
        if i == 3:
            show.append(by[("glasses", None)])
        render_preview(show, os.path.join(folder, f"{b.key}_{oid}.png"))
        if i in (0, 3):
            render_preview(show, os.path.join(folder, f"{b.key}_{oid}_side.png"), side=True)
    render_preview([by[("skin", None)], by[("eyes", None)], by[("brows", None)], by[("hair", "curly")]], os.path.join(folder, f"{b.key}_curly_head.png"), height=0.5, centre=b.head()[0].z)


Body.finish = finish_body
Body.report = report_body
Body.previews = preview_body


# ---- Animation clips -----------------------------------------------------------


def channel_fcurves(action):
    """(container, fcurve) pairs for legacy and layered (Blender 4.4+) actions."""
    if hasattr(action, "layers") and len(action.layers):
        return [(cb.fcurves, fc) for layer in action.layers for strip in layer.strips for cb in strip.channelbags for fc in cb.fcurves]
    return [(action.fcurves, fc) for fc in action.fcurves]


def assign_action(arm, action) -> None:
    arm.animation_data_create()
    arm.animation_data.action = action
    if hasattr(arm.animation_data, "action_slot") and len(getattr(action, "slots", [])):
        arm.animation_data.action_slot = action.slots[0]


def ground_speed(arm, action) -> float:
    """Speed at which a planted foot slides back: the speed that matches the stride."""
    assign_action(arm, action)
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    f0, f1 = int(action.frame_range[0]), int(action.frame_range[1])
    samples = []
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        p = arm.matrix_world @ arm.pose.bones["foot_l"].head
        samples.append((f, p.y, p.z))
    lowest = min(z for _, _, z in samples)
    speeds = []
    for (fa, ya, za), (fb, yb, zb) in zip(samples, samples[1:]):
        if za < lowest + 0.02 and zb < lowest + 0.02:
            speeds.append(abs(yb - ya) * fps / (fb - fa))
    return float(np.median(speeds)) if speeds else 1.0


def build_anims(args, path: str) -> None:
    objs = import_gltf(os.path.join(args.vendor, UAL, "Unreal-Godot", "UAL1_Standard.glb"))
    arm = next(o for o in objs if o.type == "ARMATURE")
    arm.name = "Armature"
    for o in objs:
        if o.type == "MESH":
            bpy.data.objects.remove(o)
    for a in list(bpy.data.actions):
        if a.name not in CLIPS:
            bpy.data.actions.remove(a)
    arm["walkSpeed"] = round(ground_speed(arm, bpy.data.actions["Walk_Loop"]), 3)
    arm["jogSpeed"] = round(ground_speed(arm, bpy.data.actions["Jog_Fwd_Loop"]), 3)
    print(f"  walk {arm['walkSpeed']} m/s, jog {arm['jogSpeed']} m/s")
    # Only rotations travel (plus the pelvis height); the game retargets them.
    for a in bpy.data.actions:
        for container, fc in channel_fcurves(a):
            path_ = fc.data_path
            if path_.endswith("scale") or (path_.endswith("location") and '"pelvis"' not in path_):
                container.remove(fc)
        a.use_fake_user = True
    arm.animation_data.action = None
    export_glb([arm], path, animations=True)
    doc = glb_json(path)
    print(f"  ✔ wrote {os.path.relpath(path, REPO_ROOT)}: {[a['name'] for a in doc.get('animations', [])]} ({os.path.getsize(path) / 1024:.0f} KB)")


# ---------------------------------------------------------------------------
# Preview renders (Workbench, textured, orthographic)
# ---------------------------------------------------------------------------


def render_preview(objs, path: str, side: bool = False, height: float = 1.9, centre: float | None = None) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "TEXTURE"
    scene.display.shading.show_cavity = False
    scene.render.resolution_x = 600
    scene.render.resolution_y = 900 if centre is None else 600
    scene.render.film_transparent = False
    hidden = []
    for o in scene.objects:
        if o.type == "MESH" and o not in objs:
            hidden.append((o, o.hide_render))
            o.hide_render = True
    for o in objs:
        o.hide_render = False
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = height
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    if side:
        cam.location = (4.0, 0.0, height / 2 if centre is None else centre)
        cam.rotation_euler = (math.pi / 2, 0, math.pi / 2)
    else:
        cam.location = (0.0, -4.0, height / 2 if centre is None else centre)
        cam.rotation_euler = (math.pi / 2, 0, 0)
    scene.camera = cam
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    bpy.data.cameras.remove(cam_data)
    for o, h in hidden:
        o.hide_render = h


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def export_glb(objs, path: str, animations: bool = False) -> None:
    select_only(objs)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    opts = dict(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_extras=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=88,
        export_skins=True,
        export_all_influences=False,
        export_lights=False,
        export_cameras=False,
        export_animations=animations,
    )
    if animations:
        opts.update(
            export_animation_mode="ACTIONS",
            export_force_sampling=False,
            export_optimize_animation_size=True,
            export_anim_single_armature=True,
            export_reset_pose_bones=True,
        )
    else:
        opts.update(
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=7,
            export_draco_position_quantization=14,
            export_draco_normal_quantization=10,
            export_draco_texcoord_quantization=12,
            export_draco_generic_quantization=12,
        )
    bpy.ops.export_scene.gltf(**opts)


def glb_json(path: str) -> dict:
    with open(path, "rb") as f:
        header = f.read(20)
        json_len = struct.unpack_from("<I", header, 12)[0]
        return json.loads(f.read(json_len))


def main() -> None:
    args = parse_args()
    out_dir = os.path.abspath(args.out_dir)
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
    problems: list[str] = []
    if args.stage in ("all", "anims"):
        print("▸ anims")
        reset_scene()
        build_anims(args, os.path.join(out_dir, "anims.glb"))
    for key in args.bodies if args.stage != "anims" else []:
        print(f"▸ {key}")
        reset_scene()
        body = Body(key, args)
        hair_src = {"crop": body.cfg["crop"], "swept": "Hair_SimpleParted", "long": "Hair_Long", "bun": "Hair_Buns"}
        for hid, name in hair_src.items():
            body.hairs[hid] = body.import_hair(name)
        body.hairs["bob"] = make_bob(body)
        body.hairs["curly"] = make_curly(body)
        body.soften()
        print(f"  scale {body.scale:.3f}")
        body.push_out_hair()
        exported = body.finish()
        stats = body.report(exported)
        for outfit, tris in stats.items():
            if tris >= TRI_BUDGET:
                problems.append(f"{key}/{outfit}: worst combination {tris} triangles (budget {TRI_BUDGET})")
        if args.preview:
            body.previews(exported, args.preview)
        if args.blend:
            for img in bpy.data.images:
                if img.size[0]:
                    img.pack()
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
        path = os.path.join(out_dir, f"character_{key}.glb")
        export_glb([body.arm, *exported], path)
        doc = glb_json(path)
        if "KHR_draco_mesh_compression" not in doc.get("extensionsUsed", []):
            problems.append(f"{path}: written without Draco (use Blender.app, not the pip bpy module)")
        print(f"  ✔ wrote {os.path.relpath(path, REPO_ROOT)} ({os.path.getsize(path) / 1024:.0f} KB)")
    if problems:
        sys.exit("✖ " + "\n✖ ".join(problems))


if __name__ == "__main__":
    main()

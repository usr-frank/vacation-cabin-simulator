"""
Vacation Cabin Simulator — cozy, enterable A-frame cabin generator.

Builds a stylized timber A-frame cabin entirely from code (exterior, porch and
an enterable room with floorboards, a plank ceiling and built-in furniture),
bakes ONE shared 1024×1024 texture atlas (colour with ambient occlusion
multiplied in) plus a matching normal map, and exports a Draco-compressed GLB.

Run on a Mac with Blender installed (from the repo root):

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_cabin.py

or with the `bpy` Python module (pip install bpy):

    python tools/blender/build_cabin.py

Options (after `--` when using the Blender binary):

    --out PATH        output .glb      (default: public/assets/cabin.glb)
    --size N          atlas size px    (default: 1024, max 1024 for the iOS budget)
    --samples N       AO bake samples  (default: 64)
    --blend PATH      also save the generated .blend for hand-tweaking

Conventions (keep in sync with src/systems/layout.ts):
  * metres, 1 Blender unit = 1 m; origin at the floor centre of the cabin body
  * the front (door + porch) faces -Y in Blender, which becomes +Z in glTF/Three.js
  * body footprint: X -3..3, Y -3.5..3.5; porch to Y -5.7; steps to Y -6.4
  * the room inside: knee walls at X ±2.4, gable walls 0.12 m thick, a 1.2 m
    doorway in the front wall; the furniture matches FURNITURE in layout.ts
  * the door leaf is its own node, "Door", with its origin on the hinge
    (rotate it about +Y to swing it open, inwards)
  * the porch rocking chair is its own node, "RockingChair", with its origin on the
    deck under the seat (rock it about its own side-to-side axis)
  * exported marker empties: "Lantern", "ChimneyTop", "InteriorLamp"
  * glowing glass (windows, skylight, lamps) uses its own material, "WindowGlow"

Everything here is original work, MIT licensed like the rest of the repo.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import os
import sys

import bpy  # must come first: bmesh/mathutils load with it when using the bpy module
import bmesh
import numpy as np
from mathutils import Vector

# ---------------------------------------------------------------------------
# Arguments
# ---------------------------------------------------------------------------

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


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
    p.add_argument("--out", default=os.path.join(REPO_ROOT, "public", "assets", "cabin.glb"))
    p.add_argument("--size", type=int, default=1024)
    p.add_argument("--samples", type=int, default=64)
    p.add_argument("--blend", default=None)
    args = p.parse_args(argv)
    if args.size > 1024:
        p.error("--size must be <= 1024 (iOS memory budget)")
    return args


# ---------------------------------------------------------------------------
# Dimensions (metres)
# ---------------------------------------------------------------------------

HALF_W = 3.0  # body half-width (X)
HALF_D = 3.5  # body half-depth (Y)
FLOOR = 0.4  # top of stone plinth / porch deck
EAVE_X = 3.6  # roof eave half-width
EAVE_Z = 0.9  # roof underside height at the eave
RIDGE_Z = 6.4  # roof underside height at the ridge
ROOF_T = 0.18  # roof slab thickness
ROOF_OVERHANG = 0.55
PORCH_Y = -5.7  # front edge of the porch deck
STEP_DEPTH = 0.35


def roof_z(x: float) -> float:
    """Height of the roof underside above |x|."""
    return EAVE_Z + (EAVE_X - abs(x)) * (RIDGE_Z - EAVE_Z) / EAVE_X


# ---------------------------------------------------------------------------
# Scene helpers
# ---------------------------------------------------------------------------


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def new_object(name: str, bm: bmesh.types.BMesh, material: bpy.types.Material, bevel: float = 0.0) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
        mod.limit_method = "ANGLE"
    return obj


def box(name: str, mat, center, size, bevel: float = 0.015, rot_z: float = 0.0) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
        if rot_z:
            x, y = v.co.x, v.co.y
            v.co.x = x * math.cos(rot_z) - y * math.sin(rot_z)
            v.co.y = x * math.sin(rot_z) + y * math.cos(rot_z)
        v.co += Vector(center)
    return new_object(name, bm, mat, bevel)


def prism(name: str, mat, outline_xz, y0: float, y1: float, bevel: float = 0.0, skip_sides=(), caps: bool = True) -> bpy.types.Object:
    """Extrude a polygon drawn in the XZ plane between y0 and y1.

    skip_sides: indices of outline edges whose side faces are hidden and not built
    (saves atlas space and triangles). caps=False leaves the two ends open."""
    bm = bmesh.new()
    front = [bm.verts.new((x, y0, z)) for x, z in outline_xz]
    back = [bm.verts.new((x, y1, z)) for x, z in outline_xz]
    n = len(outline_xz)
    # Wind every face outward explicitly: an open shell (skipped sides, no caps) has
    # no inside, so recalculating normals could flip it.
    area = sum(x0 * z1 - x1 * z0 for (x0, z0), (x1, z1) in zip(outline_xz, outline_xz[1:] + outline_xz[:1]))
    if area < 0:  # make the outline counter-clockwise seen from -Y
        front.reverse()
        back.reverse()
        skip_sides = tuple(n - 2 - i if i < n - 1 else n - 1 for i in skip_sides)
    if caps:
        bm.faces.new(front)  # faces -Y
        bm.faces.new(list(reversed(back)))  # faces +Y
    for i in range(n):
        if i in skip_sides:
            continue
        j = (i + 1) % n
        bm.faces.new((back[i], back[j], front[j], front[i]))
    return new_object(name, bm, mat, bevel)


def prism_x(name: str, mat, outline_yz, x0: float, x1: float, bevel: float = 0.0) -> bpy.types.Object:
    """Extrude a polygon drawn in the YZ plane between x0 and x1 (e.g. curved rockers)."""
    bm = bmesh.new()
    a = [bm.verts.new((x0, y, z)) for y, z in outline_yz]
    b = [bm.verts.new((x1, y, z)) for y, z in outline_yz]
    n = len(outline_yz)
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, mat, bevel)


def cone(name: str, mat, center, r_bottom: float, r_top: float, depth: float, segments: int = 10) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r_bottom, radius2=r_top, depth=depth)
    for v in bm.verts:
        v.co += Vector(center)
    return new_object(name, bm, mat)


def blob(name: str, mat, center, scale, rot=(0.0, 0.0, 0.0)) -> bpy.types.Object:
    """A scaled, rotated low-poly icosphere (leaves, fronds, cushions)."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    from mathutils import Euler
    rmat = Euler(rot, "XYZ").to_matrix()
    for v in bm.verts:
        v.co = rmat @ Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + Vector(center)
    return new_object(name, bm, mat)


def place(objs, location, rot_z: float = 0.0) -> None:
    """Rotates a group of parts built around the origin about Z, then moves it."""
    from mathutils import Matrix
    m = Matrix.Translation(Vector(location)) @ Matrix.Rotation(rot_z, 4, "Z")
    for o in objs:
        o.matrix_world = m @ o.matrix_world


def cylinder(name: str, mat, center, radius: float, depth: float, segments: int = 10) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=depth)
    for v in bm.verts:
        v.co += Vector(center)
    return new_object(name, bm, mat)


def sphere(name: str, mat, center, radius: float) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=radius)
    for v in bm.verts:
        v.co += Vector(center)
    return new_object(name, bm, mat)


def roof_slab(name: str, mat, side: int) -> bpy.types.Object:
    """One sloped roof slab; side = +1 (right) or -1 (left)."""
    y0, y1 = -HALF_D - ROOF_OVERHANG, HALF_D + ROOF_OVERHANG
    slope = math.atan2(RIDGE_Z - EAVE_Z, EAVE_X)
    nx, nz = math.sin(slope) * side, math.cos(slope)  # outward normal of the slab
    inner = [(side * EAVE_X, EAVE_Z), (0.0, RIDGE_Z)]
    # Extend slightly past the ridge so the two slabs meet cleanly.
    inner[1] = (-side * 0.06, RIDGE_Z + 0.06 * (RIDGE_Z - EAVE_Z) / EAVE_X)
    outer = [(x + nx * ROOF_T, z + nz * ROOF_T) for x, z in inner]
    outline = [inner[0], inner[1], outer[1], outer[0]]
    if side < 0:
        outline = list(reversed(outline))
    return prism(name, mat, outline, y0, y1, bevel=0.02)


# ---------------------------------------------------------------------------
# Procedural materials (only used as bake sources)
# ---------------------------------------------------------------------------


def _material(name: str):
    mat = bpy.data.materials.new(name)
    enable_nodes(mat)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    coords = nt.nodes.new("ShaderNodeTexCoord")
    return mat, nt, bsdf, coords


def _ramp(nt, fac_socket, stops):
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    while len(els) > 2:
        els.remove(els[-1])
    for i, (pos, hex_color) in enumerate(stops):
        el = els[i] if i < len(els) else els.new(pos)
        el.position = pos
        el.color = hex_rgba(hex_color)
    nt.links.new(fac_socket, ramp.inputs["Fac"])
    return ramp


def _bump(nt, bsdf, height_socket, strength: float, distance: float = 0.02):
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = distance
    nt.links.new(height_socket, bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _mix_noise(nt, coords, scale: float, a_socket, amount: float):
    """Adds low-frequency colour variation (weathering) to a colour socket."""
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    nt.links.new(coords.outputs["Object"], noise.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = amount
    nt.links.new(a_socket, mix.inputs["A"])
    nt.links.new(noise.outputs["Color"], mix.inputs["B"])
    return mix.outputs["Result"]


def enable_nodes(mat: bpy.types.Material) -> None:
    """Materials always use nodes from Blender 5.0; older versions need the flag."""
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True


def hex_rgba(h: str):
    h = h.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


def planks_material(name: str, light: str, dark: str, axis: str, plank: float, bump: float = 0.6):
    """Wood planks/logs: bands along `axis` ('X', 'Y' or 'Z') every `plank` metres."""
    mat, nt, bsdf, coords = _material(name)
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coords.outputs["Object"], sep.inputs["Vector"])
    # Bands: fract(axis / plank) -> rounded plank profile.
    div = nt.nodes.new("ShaderNodeMath")
    div.operation = "DIVIDE"
    nt.links.new(sep.outputs[axis], div.inputs[0])
    div.inputs[1].default_value = plank
    frac = nt.nodes.new("ShaderNodeMath")
    frac.operation = "FRACT"
    nt.links.new(div.outputs[0], frac.inputs[0])
    sine = nt.nodes.new("ShaderNodeMath")
    sine.operation = "SINE"
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = math.pi
    nt.links.new(frac.outputs[0], mul.inputs[0])
    nt.links.new(mul.outputs[0], sine.inputs[0])
    profile = nt.nodes.new("ShaderNodeMath")
    profile.operation = "POWER"
    nt.links.new(sine.outputs[0], profile.inputs[0])
    profile.inputs[1].default_value = 0.35
    # Grain: stretched noise.
    grain = nt.nodes.new("ShaderNodeTexWave")
    grain.wave_type = "BANDS"
    grain.inputs["Scale"].default_value = 3.0
    grain.inputs["Distortion"].default_value = 6.0
    grain.inputs["Detail"].default_value = 3.0
    nt.links.new(coords.outputs["Object"], grain.inputs["Vector"])
    combo = nt.nodes.new("ShaderNodeMath")
    combo.operation = "MULTIPLY_ADD"
    nt.links.new(grain.outputs["Fac"], combo.inputs[0])
    combo.inputs[1].default_value = 0.25
    nt.links.new(profile.outputs[0], combo.inputs[2])
    ramp = _ramp(nt, combo.outputs[0], [(0.05, dark), (0.95, light)])
    color = _mix_noise(nt, coords, 0.8, ramp.outputs["Color"], 0.25)
    nt.links.new(color, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.8
    _bump(nt, bsdf, profile.outputs[0], bump, 0.03)
    return mat


def _moss(nt, coords, sep, color_socket):
    """Weathered moss: soft olive patches, thickest low on the roof where it stays damp."""
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.1
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(coords.outputs["Object"], noise.inputs["Vector"])
    patches = _ramp(nt, noise.outputs["Fac"], [(0.46, "#000000"), (0.62, "#ffffff")])
    # Fade out towards the ridge: (4.6 - z) / 3.2, clamped.
    low = nt.nodes.new("ShaderNodeMath")
    low.operation = "MULTIPLY_ADD"
    nt.links.new(sep.outputs["Z"], low.inputs[0])
    low.inputs[1].default_value = -1 / 3.2
    low.inputs[2].default_value = 4.6 / 3.2
    low.use_clamp = True
    amount = nt.nodes.new("ShaderNodeMath")
    amount.operation = "MULTIPLY"
    nt.links.new(patches.outputs["Color"], amount.inputs[0])
    nt.links.new(low.outputs[0], amount.inputs[1])
    speck = nt.nodes.new("ShaderNodeTexNoise")
    speck.inputs["Scale"].default_value = 9.0
    nt.links.new(coords.outputs["Object"], speck.inputs["Vector"])
    moss = _ramp(nt, speck.outputs["Fac"], [(0.35, "#4f5a2b"), (0.7, "#7d8443")])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(amount.outputs[0], mix.inputs["Factor"])
    nt.links.new(color_socket, mix.inputs["A"])
    nt.links.new(moss.outputs["Color"], mix.inputs["B"])
    return mix.outputs["Result"]


def lattice_material(name: str, slat: str, gap: str):
    """Diagonal lattice (porch skirt): two sets of slats at ±45° on any vertical face."""
    mat, nt, bsdf, coords = _material(name)
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coords.outputs["Object"], sep.inputs["Vector"])
    xy = nt.nodes.new("ShaderNodeMath")
    xy.operation = "ADD"
    nt.links.new(sep.outputs["X"], xy.inputs[0])
    nt.links.new(sep.outputs["Y"], xy.inputs[1])
    masks = []
    for sign in (1.0, -1.0):
        diag = nt.nodes.new("ShaderNodeMath")
        diag.operation = "MULTIPLY_ADD"
        nt.links.new(sep.outputs["Z"], diag.inputs[0])
        diag.inputs[1].default_value = sign
        nt.links.new(xy.outputs[0], diag.inputs[2])
        scaled = nt.nodes.new("ShaderNodeMath")
        scaled.operation = "MULTIPLY"
        nt.links.new(diag.outputs[0], scaled.inputs[0])
        scaled.inputs[1].default_value = 5.0
        frac = nt.nodes.new("ShaderNodeMath")
        frac.operation = "PINGPONG"
        nt.links.new(scaled.outputs[0], frac.inputs[0])
        frac.inputs[1].default_value = 0.5
        band = nt.nodes.new("ShaderNodeMath")
        band.operation = "LESS_THAN"
        nt.links.new(frac.outputs[0], band.inputs[0])
        band.inputs[1].default_value = 0.16
        masks.append(band)
    both = nt.nodes.new("ShaderNodeMath")
    both.operation = "MAXIMUM"
    nt.links.new(masks[0].outputs[0], both.inputs[0])
    nt.links.new(masks[1].outputs[0], both.inputs[1])
    ramp = _ramp(nt, both.outputs[0], [(0.0, gap), (1.0, slat)])
    color = _mix_noise(nt, coords, 2.5, ramp.outputs["Color"], 0.2)
    nt.links.new(color, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    _bump(nt, bsdf, both.outputs[0], 0.6, 0.02)
    return mat


def shingles_material(name: str, mossy: bool = True):
    mat, nt, bsdf, coords = _material(name)
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coords.outputs["Object"], sep.inputs["Vector"])
    vec = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(sep.outputs["Y"], vec.inputs["X"])  # columns along the ridge
    nt.links.new(sep.outputs["Z"], vec.inputs["Y"])  # rows up the slope
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.5
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Brick Width"].default_value = 0.42
    brick.inputs["Row Height"].default_value = 0.24
    brick.inputs["Mortar Size"].default_value = 0.012
    brick.inputs["Color1"].default_value = hex_rgba("#6a3f30")
    brick.inputs["Color2"].default_value = hex_rgba("#4d2e25")
    brick.inputs["Mortar"].default_value = hex_rgba("#241612")
    nt.links.new(vec.outputs["Vector"], brick.inputs["Vector"])
    color = _mix_noise(nt, coords, 1.5, brick.outputs["Color"], 0.3)
    if mossy:
        color = _moss(nt, coords, sep, color)
    nt.links.new(color, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    # Each shingle tilts: fract of row coordinate as a ramp.
    rows = nt.nodes.new("ShaderNodeMath")
    rows.operation = "DIVIDE"
    nt.links.new(sep.outputs["Z"], rows.inputs[0])
    rows.inputs[1].default_value = 0.24
    frac = nt.nodes.new("ShaderNodeMath")
    frac.operation = "FRACT"
    nt.links.new(rows.outputs[0], frac.inputs[0])
    height = nt.nodes.new("ShaderNodeMath")
    height.operation = "MULTIPLY"
    nt.links.new(frac.outputs[0], height.inputs[0])
    nt.links.new(brick.outputs["Fac"], height.inputs[1])
    _bump(nt, bsdf, height.outputs[0], 0.8, 0.04)
    return mat


def stone_material(name: str):
    mat, nt, bsdf, coords = _material(name)
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 4.0
    nt.links.new(coords.outputs["Object"], vor.inputs["Vector"])
    cells = nt.nodes.new("ShaderNodeTexVoronoi")
    cells.inputs["Scale"].default_value = 4.0
    nt.links.new(coords.outputs["Object"], cells.inputs["Vector"])
    tint = _ramp(nt, cells.outputs["Color"], [(0.0, "#6f6a63"), (1.0, "#a39a8c")])
    edge = nt.nodes.new("ShaderNodeMath")
    edge.operation = "MINIMUM"
    scale = nt.nodes.new("ShaderNodeMath")
    scale.operation = "MULTIPLY"
    nt.links.new(vor.outputs["Distance"], scale.inputs[0])
    scale.inputs[1].default_value = 12.0
    nt.links.new(scale.outputs[0], edge.inputs[0])
    edge.inputs[1].default_value = 1.0
    mortar = nt.nodes.new("ShaderNodeMix")
    mortar.data_type = "RGBA"
    nt.links.new(edge.outputs[0], mortar.inputs["Factor"])
    mortar.inputs["A"].default_value = hex_rgba("#3a332d")
    nt.links.new(tint.outputs["Color"], mortar.inputs["B"])
    color = _mix_noise(nt, coords, 2.0, mortar.outputs["Result"], 0.25)
    nt.links.new(color, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    _bump(nt, bsdf, edge.outputs[0], 1.0, 0.05)
    return mat


def paint_material(name: str, color: str, roughness: float = 0.6):
    mat, nt, bsdf, coords = _material(name)
    rgb = nt.nodes.new("ShaderNodeRGB")
    rgb.outputs[0].default_value = hex_rgba(color)
    c = _mix_noise(nt, coords, 3.0, rgb.outputs[0], 0.12)
    nt.links.new(c, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def glow_material(name: str):
    mat = bpy.data.materials.new(name)
    enable_nodes(mat)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba("#ffd49a")
    bsdf.inputs["Roughness"].default_value = 0.25
    bsdf.inputs["Emission Color"].default_value = hex_rgba("#ffb45e")
    bsdf.inputs["Emission Strength"].default_value = 2.0
    return mat


# ---------------------------------------------------------------------------
# Cabin construction
# ---------------------------------------------------------------------------


KNEE_X = 2.4  # inner knee walls (|x|), see layout.ts
WALL_T = 0.12  # gable wall thickness
DOOR_HALF = 0.6  # doorway half-width
DOOR_H = 2.1
DOOR_HINGE = (-0.58, -HALF_D + 0.06, FLOOR)  # left jamb, inside the wall
ROCKER_AT = (2.05, -4.55, FLOOR)  # porch rocking chair: deck point under the seat
ROCKER_ROT = -0.45  # angled toward the clearing
BED_AT = ((-KNEE_X + 0.02 - 0.45) / 2, HALF_D - WALL_T - 0.52, FLOOR)  # floor point under the bed's middle


def roof_normal(side: int) -> tuple[float, float]:
    slope = math.atan2(RIDGE_Z - EAVE_Z, EAVE_X)
    return math.sin(slope) * side, math.cos(slope)


def lining(name: str, mat, side: int) -> bpy.types.Object:
    """Plank ceiling under one roof slab, from the knee wall to the ridge."""
    nx, nz = roof_normal(side)
    x0, x1 = side * (KNEE_X + 0.05), -side * 0.02
    top = [(x0, roof_z(x0)), (x1, roof_z(x1))]
    bottom = [(x - nx * 0.04, z - nz * 0.04) for x, z in top]
    outline = [bottom[0], bottom[1], top[1], top[0]]
    if side < 0:
        outline = list(reversed(outline))
    y = HALF_D - WALL_T
    return prism(name, mat, outline, -y, y)


def on_slope(name: str, mat, side: int, x: float, y: float, size, offset: float) -> bpy.types.Object:
    """A box lying on a roof slope: centred above |x| on the roof underside, pushed
    `offset` metres along the outward normal; size = (along slope, along Y, thickness)."""
    nx, nz = roof_normal(side)
    slope = math.atan2(RIDGE_Z - EAVE_Z, EAVE_X)
    b = box(name, mat, (0, 0, 0), size, 0.01)
    b.rotation_euler = (0, side * slope, 0)
    b.location = (x + nx * offset, y, roof_z(x) + nz * offset)
    return b


def build(mats) -> tuple[list[bpy.types.Object], ...]:
    """Returns (atlas_objects, glass_objects, door_objects, chair_objects, bed_objects)."""
    solid: list[bpy.types.Object] = []
    glass: list[bpy.types.Object] = []
    door: list[bpy.types.Object] = []
    add = solid.append

    # Stone plinth (its top is hidden under the floorboards).
    add(box("Plinth", mats["stone"], (0, 0, (FLOOR - 0.04) / 2), (2 * HALF_W + 0.2, 2 * HALF_D + 0.2, FLOOR - 0.04), 0.03))

    # Body: the two log side walls under the eaves (the gable walls are built below).
    wall_top = roof_z(HALF_W) - 0.05
    outline = [(-HALF_W, FLOOR), (HALF_W, FLOOR), (HALF_W, wall_top), (0.0, RIDGE_Z - 0.05), (-HALF_W, wall_top)]
    for side in (-1, 1):
        add(box(f"SideWall{side}", mats["logs"], (side * (HALF_W - 0.03), 0, (FLOOR + wall_top) / 2), (0.06, 2 * HALF_D, wall_top - FLOOR), 0.0))

    # Gable walls: logs outside and in; the front one has the doorway.
    fy = -HALF_D
    front = [
        (-HALF_W, FLOOR), (-DOOR_HALF, FLOOR), (-DOOR_HALF, FLOOR + DOOR_H), (DOOR_HALF, FLOOR + DOOR_H),
        (DOOR_HALF, FLOOR), (HALF_W, FLOOR), (HALF_W, wall_top), (0.0, RIDGE_Z - 0.05), (-HALF_W, wall_top),
    ]
    add(prism("FrontWall", mats["logs"], front, fy, fy + WALL_T, skip_sides=(0, 4, 5, 6, 7, 8)))
    add(prism("BackWall", mats["logs"], outline, HALF_D - WALL_T, HALF_D, skip_sides=(0, 1, 2, 3, 4)))

    # Roof slabs + ridge cap.
    add(roof_slab("RoofL", mats["shingles"], -1))
    add(roof_slab("RoofR", mats["shingles"], +1))
    ridge = box("Ridge", mats["trim"], (0, 0, RIDGE_Z + 0.12), (0.24, 2 * (HALF_D + ROOF_OVERHANG) + 0.05, 0.14), 0.02)
    add(ridge)

    # Gable fascia boards (trim following the roof edge, front and back).
    slope = math.atan2(RIDGE_Z - EAVE_Z, EAVE_X)
    length = math.hypot(EAVE_X, RIDGE_Z - EAVE_Z) + 0.1
    for y in (-HALF_D - ROOF_OVERHANG - 0.03, HALF_D + ROOF_OVERHANG + 0.03):
        for side in (-1, 1):
            cx = side * EAVE_X / 2 + side * math.sin(slope) * (ROOF_T + 0.02)
            cz = (EAVE_Z + RIDGE_Z) / 2 + math.cos(slope) * (ROOF_T + 0.02)
            b = box(f"Fascia{side}{y:.0f}", mats["trim"], (0, 0, 0), (length, 0.06, 0.16), 0.01)
            b.rotation_euler = (0, side * slope, 0)
            b.location = (cx, y, cz)
            add(b)

    # Skylight on the right slope (glass outside, and a framed pane in the ceiling).
    sky_x, sky_y = 1.75, -1.4
    add(on_slope("SkylightFrame", mats["trim"], 1, sky_x, sky_y, (0.95, 0.75, 0.12), ROOF_T + 0.04))
    glass.append(on_slope("SkylightGlass", mats["glow"], 1, sky_x, sky_y, (0.74, 0.54, 0.02), ROOF_T + 0.105))
    add(on_slope("SkylightWell", mats["frame"], 1, sky_x, sky_y, (0.86, 0.66, 0.012), -0.047))
    glass.append(on_slope("SkylightPane", mats["glow"], 1, sky_x, sky_y, (0.72, 0.52, 0.01), -0.056))

    # Front door: the frame stays with the cabin; the leaf and knobs become the "Door" node.
    for side in (-1, 1):
        for y, label in ((fy - 0.03, "Out"), (fy + WALL_T + 0.03, "In")):
            add(box(f"Jamb{label}{side}", mats["trim"], (side * (DOOR_HALF + 0.05), y, FLOOR + DOOR_H / 2 + 0.03), (0.12, 0.06, DOOR_H + 0.06), 0.01))
    for y, label in ((fy - 0.03, "Out"), (fy + WALL_T + 0.03, "In")):
        add(box(f"DoorHead{label}", mats["trim"], (0, y, FLOOR + DOOR_H + 0.08), (2 * DOOR_HALF + 0.26, 0.06, 0.12), 0.01))
    leaf_y = fy + 0.06
    door.append(box("DoorLeaf", mats["door"], (0, leaf_y, FLOOR + (DOOR_H - 0.03) / 2), (2 * DOOR_HALF - 0.04, 0.06, DOOR_H - 0.03), 0.015))
    door.append(box("DoorBrace", mats["door"], (0, leaf_y - 0.035, FLOOR + 1.0), (2 * DOOR_HALF - 0.16, 0.02, 0.12), 0.005))
    door.append(sphere("KnobOut", mats["metal"], (0.42, leaf_y - 0.08, FLOOR + 1.0), 0.045))
    door.append(sphere("KnobIn", mats["metal"], (0.42, leaf_y + 0.08, FLOOR + 1.0), 0.045))
    add(box("Doorstep", mats["stone"], (0, fy - 0.15, FLOOR + 0.02), (1.4, 0.3, 0.06), 0.01))

    def window(name: str, cx: float, cz: float, w: float, h: float, y: float, facing: int, box_planter: bool):
        """Framed window on a gable wall face; facing -1 = toward -Y, +1 = toward +Y."""
        t = 0.08
        out = facing * 0.05
        glass.append(box(f"{name}Glass", mats["glow"], (cx, y + facing * 0.02, cz), (w, 0.02, h), 0.0))
        for dx, dz, sw, sh in (
            (0, h / 2 + t / 2, w + 2 * t, t),
            (0, -h / 2 - t / 2, w + 2 * t + 0.1, t * 1.3),
            (w / 2 + t / 2, 0, t, h),
            (-w / 2 - t / 2, 0, t, h),
            (0, 0, 0.04, h),  # muntins
            (0, 0, w, 0.04),
        ):
            solid.append(box(f"{name}Frame", mats["frame"], (cx + dx, y + out, cz + dz), (sw, 0.07, sh), 0.008))
        if box_planter:
            solid.append(box(f"{name}Planter", mats["door"], (cx, y + facing * 0.2, cz - h / 2 - 0.22), (w + 0.1, 0.25, 0.22), 0.015))
            for i in range(5):
                fx = cx - w / 2 + 0.08 + i * (w - 0.16) / 4
                col = mats["flower_a"] if i % 2 == 0 else mats["flower_b"]
                solid.append(sphere(f"{name}Leaf{i}", mats["leaf"], (fx, y + facing * 0.2, cz - h / 2 - 0.06), 0.09))
                solid.append(sphere(f"{name}Flower{i}", col, (fx + 0.03, y + facing * 0.26, cz - h / 2 + 0.0), 0.05))

    inner_front, inner_back = fy + WALL_T, HALF_D - WALL_T
    for x in (-1.85, 1.85):
        tag = "L" if x < 0 else "R"
        window(f"FrontWin{tag}", x, FLOOR + 1.35, 0.85, 1.0, fy, -1, True)
        window(f"FrontWinIn{tag}", x, FLOOR + 1.35, 0.85, 1.0, inner_front, +1, False)
    window("BackWin", 0, FLOOR + 1.5, 1.2, 1.0, HALF_D, +1, False)
    window("BackWinIn", 0, FLOOR + 1.5, 1.2, 1.0, inner_back, -1, False)

    # Triangle gable window (glass prism + frame bars), outside and in.
    tri_base_z, tri_top_z, tri_half = 3.15, 5.2, 1.15
    tri = [(-tri_half, tri_base_z), (tri_half, tri_base_z), (0.0, tri_top_z)]
    tri_slope = math.atan2(tri_top_z - tri_base_z, tri_half)
    tri_len = math.hypot(tri_half, tri_top_z - tri_base_z) + 0.08
    for label, gy, f in (("", fy, -1), ("In", inner_front, +1)):
        glass.append(prism(f"GableGlass{label}", mats["glow"], tri, gy + f * 0.03 if f < 0 else gy + 0.01, gy - 0.01 if f < 0 else gy + 0.03))
        solid.append(box(f"GableSill{label}", mats["frame"], (0, gy + f * 0.05, tri_base_z - 0.04), (2 * tri_half + 0.2, 0.07, 0.09), 0.008))
        solid.append(box(f"GableMullion{label}", mats["frame"], (0, gy + f * 0.05, (tri_base_z + tri_top_z) / 2), (0.05, 0.07, tri_top_z - tri_base_z), 0.006))
        for side in (-1, 1):
            b = box(f"GableEdge{label}{side}", mats["frame"], (0, 0, 0), (tri_len, 0.07, 0.08), 0.008)
            b.rotation_euler = (0, side * tri_slope, 0)
            b.location = (side * tri_half / 2, gy + f * 0.05, (tri_base_z + tri_top_z) / 2)
            solid.append(b)

    # Stone chimney on the right side, rising through the eave.
    cx, cy = HALF_W + 0.25, 1.0
    add(box("Chimney", mats["stone"], (cx, cy, 2.3), (0.9, 0.9, 4.6), 0.04))
    add(box("ChimneyCap", mats["stone"], (cx, cy, 4.66), (1.05, 1.05, 0.14), 0.02))
    add(box("ChimneyFlue", mats["metal"], (cx, cy, 4.82), (0.32, 0.32, 0.22), 0.01))

    # Porch deck, lattice skirt, posts and log railing.
    deck_depth = abs(PORCH_Y) - HALF_D
    deck_cy = -HALF_D - deck_depth / 2
    add(box("Deck", mats["deck"], (0, deck_cy, FLOOR - 0.06), (2 * HALF_W + 0.4, deck_depth, 0.12), 0.015))
    add(box("DeckSkirt", mats["lattice"], (0, deck_cy, (FLOOR - 0.12) / 2), (2 * HALF_W + 0.3, deck_depth - 0.1, FLOOR - 0.12), 0.01))
    rail_h = FLOOR + 0.9
    post_xs = (-HALF_W - 0.1, -0.85, 0.85, HALF_W + 0.1)
    for i, x in enumerate(post_xs):
        add(box(f"Post{i}", mats["trim"], (x, PORCH_Y + 0.08, (rail_h + 0.05) / 2), (0.14, 0.14, rail_h + 0.05), 0.015))
    for side in (-1, 1):
        x0, x1 = side * 0.85, side * (HALF_W + 0.1)
        mid, span = (x0 + x1) / 2, abs(x1 - x0)
        add(box(f"RailFront{side}", mats["trim"], (mid, PORCH_Y + 0.08, rail_h), (span, 0.09, 0.08), 0.01))
        add(box(f"RailSide{side}", mats["trim"], (x1, deck_cy, rail_h), (0.09, deck_depth, 0.08), 0.01))
        for k in range(1, 5):
            add(box(f"Baluster{side}{k}", mats["trim"], (x0 + (x1 - x0) * k / 5, PORCH_Y + 0.08, (FLOOR + rail_h) / 2), (0.05, 0.05, rail_h - FLOOR), 0.0))
        for k in range(1, 4):
            add(box(f"BalusterS{side}{k}", mats["trim"], (x1, -HALF_D - deck_depth * k / 4, (FLOOR + rail_h) / 2), (0.05, 0.05, rail_h - FLOOR), 0.0))

    # Climbing vine along the right-hand front rail.
    for i in range(9):
        t = i / 8
        x = 0.95 + t * (HALF_W - 0.9)
        z = rail_h + 0.05 - (0.35 if i % 3 == 1 else 0.0) * (0.5 + t)
        add(blob(f"Vine{i}", mats["leaf"] if i % 2 else mats["moss"], (x, PORCH_Y + 0.02 - 0.05 * (i % 2), z), (0.11, 0.07, 0.08), (0.3 * i, 0, 0.5 * i)))

    # Steps down from the porch opening.
    steps = 2
    for s in range(steps):
        top = FLOOR * (steps - s) / (steps + 1)
        y = PORCH_Y - STEP_DEPTH * (s + 0.5)
        add(box(f"Step{s}", mats["deck"], (0, y, top / 2), (1.5, STEP_DEPTH, top), 0.015))

    # Wall lantern beside the door, and a small lantern on the deck by the steps.
    lx, ly, lz = -0.95, fy - 0.16, FLOOR + 1.95
    add(box("LanternBracket", mats["metal"], (lx, fy - 0.07, lz + 0.2), (0.04, 0.16, 0.04), 0.0))
    add(box("LanternTop", mats["metal"], (lx, ly, lz + 0.16), (0.2, 0.2, 0.05), 0.01))
    add(box("LanternBase", mats["metal"], (lx, ly, lz - 0.14), (0.18, 0.18, 0.04), 0.01))
    glass.append(box("LanternGlass", mats["glow"], (lx, ly, lz), (0.13, 0.13, 0.24), 0.0))
    dx, dy = 1.15, PORCH_Y + 0.35
    add(box("DeckLanternBase", mats["metal"], (dx, dy, FLOOR + 0.02), (0.16, 0.16, 0.04), 0.005))
    add(box("DeckLanternTop", mats["metal"], (dx, dy, FLOOR + 0.25), (0.17, 0.17, 0.04), 0.005))
    add(cone("DeckLanternCap", mats["metal"], (dx, dy, FLOOR + 0.31), 0.09, 0.02, 0.08, 6))
    glass.append(box("DeckLanternGlass", mats["glow"], (dx, dy, FLOOR + 0.135), (0.11, 0.11, 0.19), 0.0))

    # Hanging fern on a wall bracket, left of the windows.
    hx, hy, hz = -2.62, fy - 0.42, FLOOR + 1.62
    add(box("FernBracket", mats["metal"], (hx, fy - 0.2, FLOOR + 2.22), (0.04, 0.44, 0.04), 0.0))
    add(box("FernChain", mats["metal"], (hx, hy, FLOOR + 2.0), (0.015, 0.015, 0.44), 0.0))
    add(cone("FernBasket", mats["basket"], (hx, hy, hz), 0.12, 0.19, 0.18, 10))
    for i in range(8):
        a = i * math.tau / 8
        add(blob(f"Frond{i}", mats["leaf"] if i % 2 else mats["fern"], (hx + 0.2 * math.cos(a), hy + 0.2 * math.sin(a), hz + 0.02),
                 (0.3, 0.07, 0.025), (0.0, 0.55, a)))
    add(blob("FernCrown", mats["fern"], (hx, hy, hz + 0.1), (0.17, 0.17, 0.09)))

    # Rocking chair on the porch, angled toward the view. Roomy enough (arms at ±0.3 m)
    # that a seated character's arms rest on the armrests instead of through them.
    chair: list[bpy.types.Object] = []
    seat_z = 0.35
    for x in (-0.3, 0.3):
        rocker = [(-0.42 + 0.84 * k / 8, 0.06 * ((k - 4) / 4) ** 2) for k in range(9)]
        outline = rocker + [(y, z + 0.05) for y, z in reversed(rocker)]
        chair.append(prism_x(f"Rocker{x}", mats["door"], outline, x - 0.025, x + 0.025))
        for y in (-0.2, 0.2):
            chair.append(box(f"Leg{x}{y}", mats["door"], (x, y, (seat_z + 0.05) / 2), (0.045, 0.045, seat_z), 0.005))
        chair.append(box(f"Arm{x}", mats["door"], (x, -0.02, seat_z + 0.35), (0.06, 0.5, 0.04), 0.008))
        chair.append(box(f"ArmPost{x}", mats["door"], (x, -0.22, seat_z + 0.175), (0.04, 0.04, 0.35), 0.0))
        back = box(f"BackPost{x}", mats["door"], (x, 0.27, seat_z + 0.42), (0.05, 0.05, 0.88), 0.006)
        back.rotation_euler = (-0.18, 0, 0)
        chair.append(back)
    chair.append(box("Seat", mats["door"], (0, 0, seat_z), (0.62, 0.48, 0.05), 0.01))
    chair.append(box("Cushion", mats["flower_a"], (0, -0.02, seat_z + 0.045), (0.52, 0.4, 0.05), 0.02))
    for k in range(5):
        slat = box(f"Slat{k}", mats["door"], (-0.2 + k * 0.1, 0.29, seat_z + 0.47), (0.05, 0.02, 0.66), 0.004)
        slat.rotation_euler = (-0.18, 0, 0)
        chair.append(slat)
    top = box("TopRail", mats["door"], (0, 0.35, seat_z + 0.82), (0.68, 0.04, 0.07), 0.008)
    top.rotation_euler = (-0.18, 0, 0)
    chair.append(top)
    place(chair, ROCKER_AT, rot_z=ROCKER_ROT)

    # --- The room ---------------------------------------------------------------
    inner_d = HALF_D - WALL_T
    add(box("Floorboards", mats["floor"], (0, 0, FLOOR - 0.02), (2 * KNEE_X + 0.1, 2 * HALF_D - 0.01, 0.04), 0.0))
    knee_top = roof_z(KNEE_X) + 0.02
    for side in (-1, 1):
        add(box(f"KneeWall{side}", mats["pine"], (side * (KNEE_X + 0.03), 0, (FLOOR + knee_top) / 2), (0.06, 2 * inner_d, knee_top - FLOOR), 0.0))
        add(box(f"Baseboard{side}", mats["trim"], (side * (KNEE_X - 0.01), 0, FLOOR + 0.05), (0.03, 2 * inner_d, 0.1), 0.004))
        add(lining(f"Ceiling{side}", mats["ceiling"], side))
    add(box("RidgeBeam", mats["beam"], (0, 0, RIDGE_Z - 0.18), (0.18, 2 * inner_d, 0.22), 0.01))
    collar_z = 4.25
    collar_half = EAVE_X - (collar_z - EAVE_Z) * EAVE_X / (RIDGE_Z - EAVE_Z) - 0.05
    for y in (-1.6, 1.6):
        add(box(f"Collar{y}", mats["beam"], (0, y, collar_z), (2 * collar_half, 0.14, 0.18), 0.01))

    # Bed along the back wall (left): frame, mattress, quilt and pillow. Its own node
    # ("Bed") so the game can give it the same soft highlight as the other props.
    bed: list[bpy.types.Object] = []
    bx0, bx1, by0, by1 = -KNEE_X + 0.02, -0.45, inner_d - 1.03, inner_d - 0.01
    bcx, bcy, bw, bd = (bx0 + bx1) / 2, (by0 + by1) / 2, bx1 - bx0, by1 - by0
    bed.append(box("BedFrame", mats["beam"], (bcx, bcy, FLOOR + 0.16), (bw, bd, 0.24), 0.02))
    bed.append(box("Headboard", mats["beam"], (bx0 + 0.04, bcy, FLOOR + 0.5), (0.07, bd, 0.9), 0.015))
    bed.append(box("Footboard", mats["beam"], (bx1 - 0.04, bcy, FLOOR + 0.36), (0.07, bd, 0.6), 0.015))
    bed.append(box("Mattress", mats["linen"], (bcx, bcy, FLOOR + 0.35), (bw - 0.14, bd - 0.06, 0.16), 0.04))
    bed.append(box("Quilt", mats["quilt"], (bcx + 0.22, bcy - 0.01, FLOOR + 0.44), (bw - 0.6, bd - 0.02, 0.05), 0.02))
    bed.append(blob("Pillow", mats["linen"], (bx0 + 0.32, bcy, FLOOR + 0.48), (0.18, 0.32, 0.07)))

    # Dresser with books under the wall calendar (back right).
    dx0, dx1, dy0 = 0.75, KNEE_X - 0.02, inner_d - 0.43
    dcx, dw = (dx0 + dx1) / 2, dx1 - dx0
    add(box("Dresser", mats["pine"], (dcx, (dy0 + inner_d) / 2, FLOOR + 0.42), (dw, inner_d - dy0, 0.84), 0.015))
    add(box("DresserTop", mats["beam"], (dcx, (dy0 + inner_d) / 2 - 0.01, FLOOR + 0.86), (dw + 0.05, inner_d - dy0 + 0.03, 0.04), 0.01))
    for row in range(2):
        z = FLOOR + 0.24 + row * 0.36
        add(box(f"Drawer{row}", mats["beam"], (dcx, dy0 - 0.005, z), (dw - 0.12, 0.02, 0.28), 0.008))
        for kx in (-0.35, 0.35):
            add(sphere(f"Pull{row}{kx}", mats["metal"], (dcx + kx, dy0 - 0.03, z), 0.022))
    book_colors = ("flower_a", "trim", "frame", "quilt", "flower_b", "door")
    bxk = dx0 + 0.12
    for i, c in enumerate(book_colors):
        h = 0.2 + 0.04 * ((i * 7) % 3)
        add(box(f"Book{i}", mats[c], (bxk, inner_d - 0.16, FLOOR + 0.88 + h / 2), (0.05, 0.18, h), 0.004))
        bxk += 0.058
    add(box("BookStack", mats["trim"], (dx1 - 0.3, inner_d - 0.18, FLOOR + 0.91), (0.24, 0.17, 0.05), 0.004))
    add(box("BookStack2", mats["flower_a"], (dx1 - 0.3, inner_d - 0.18, FLOOR + 0.955), (0.21, 0.15, 0.04), 0.004))

    # Side table with a kerosene lamp (left, toward the door).
    tx, ty = -2.05, -1.0
    add(box("TableTop", mats["beam"], (tx, ty, FLOOR + 0.6), (0.56, 0.56, 0.04), 0.01))
    for kx in (-0.22, 0.22):
        for ky in (-0.22, 0.22):
            add(box(f"TableLeg{kx}{ky}", mats["beam"], (tx + kx, ty + ky, FLOOR + 0.29), (0.04, 0.04, 0.58), 0.0))
    add(cylinder("LampBase", mats["brass"], (tx, ty, FLOOR + 0.67), 0.08, 0.1, 10))
    add(cylinder("LampCollar", mats["brass"], (tx, ty, FLOOR + 0.74), 0.045, 0.04, 8))
    glass.append(cone("LampChimney", mats["glow"], (tx, ty, FLOOR + 0.87), 0.06, 0.04, 0.22, 10))
    add(box("TableBook", mats["quilt"], (tx + 0.12, ty - 0.14, FLOOR + 0.635), (0.18, 0.13, 0.03), 0.004))

    return solid, glass, door, chair, bed


def add_marker(name: str, location) -> None:
    empty = bpy.data.objects.new(name, None)
    empty.location = location
    bpy.context.scene.collection.objects.link(empty)


# ---------------------------------------------------------------------------
# Atlas baking
# ---------------------------------------------------------------------------


def join(objects: list[bpy.types.Object], name: str) -> bpy.types.Object:
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.convert(target="MESH")  # applies bevel modifiers
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if len(objects) > 1:  # joining a lone object only logs "No mesh data to join"
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    return obj


def remove_ground_faces(obj: bpy.types.Object) -> None:
    """Deletes downward faces resting on the ground: invisible, so no atlas space for them."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    hidden = [
        f
        for f in bm.faces
        if f.normal.z < -0.98 and (f.calc_center_median().z < 0.05 or abs(f.calc_center_median().z - (FLOOR - 0.04)) < 0.01)
    ]  # ...and the bottom of the floorboards, resting on the plinth
    bmesh.ops.delete(bm, geom=hidden, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


def cabin_density(face, centre) -> float:
    """Texel density per face (1 = full). Faces seen rarely get less of the atlas,
    and faces nobody can see get almost none."""
    x, y, z = centre
    n = face.normal
    on_roof_underside = abs(z - roof_z(x)) < 0.02 and abs(x) < EAVE_X + 0.1
    if on_roof_underside and n.z < -0.3:
        return 0.12  # inside the roof, hidden by the plank ceiling (only the eaves show)
    if on_roof_underside and n.z > 0.3:
        return 0.04  # top of the ceiling lining
    if abs(abs(x) - (KNEE_X + 0.06)) < 0.01 and n.x * x > 0.9 * abs(x):
        return 0.04  # back of a knee wall
    if n.z > 0.98 and abs(z - (FLOOR - 0.04)) < 0.01 and face.calc_area() > 30:
        return 0.05  # plinth top, under the floorboards
    if n.z < -0.3:
        return 0.35  # undersides (eaves, soffits, the bottom of the porch)
    inside = abs(x) < KNEE_X + 0.05 and abs(y) < HALF_D - WALL_T + 0.02 and FLOOR - 0.05 < z < RIDGE_Z
    if inside and n.z > 0.98 and abs(z - FLOOR) < 0.01:
        return 1.0  # floorboards: right under the camera
    if inside:
        return 0.75  # the room: seen up close, but only from inside
    return 1.0


def unwrap(objs: list[bpy.types.Object], density=cabin_density, margin: float = 0.004) -> None:
    """Smart-UV unwrap all `objs` into ONE shared atlas, scaling each face's islands
    by density(face, world_centre) before packing."""
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    for obj in objs:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        uv = bm.loops.layers.uv.active
        for face in bm.faces:
            k = density(face, obj.matrix_world @ face.calc_center_median())
            if k >= 1.0:
                continue
            centre = sum((loop[uv].uv for loop in face.loops), Vector((0, 0))) / len(face.loops)
            for loop in face.loops:
                loop[uv].uv = centre + (loop[uv].uv - centre) * k
        bm.to_mesh(obj.data)
        bm.free()

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def new_image(name: str, size: int, non_color: bool = False) -> bpy.types.Image:
    img = bpy.data.images.new(name, size, size, alpha=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def set_bake_target(objs: list[bpy.types.Object], image: bpy.types.Image) -> None:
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


def bake_atlas(objs: list[bpy.types.Object], size: int, samples: int, prefix: str = "Cabin", ao_distance: float = 1.2) -> tuple[bpy.types.Image, bpy.types.Image]:
    """Bakes colour (× soft AO) and tangent-space normals of all `objs` into one atlas."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = True
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    color = new_image(f"{prefix}Color", size)
    set_bake_target(objs, color)
    scene.cycles.samples = 4
    print("· baking colour")
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})

    ao = new_image(f"{prefix}AO", size, non_color=True)
    set_bake_target(objs, ao)
    scene.cycles.samples = samples
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = ao_distance
    print(f"· baking ambient occlusion ({samples} samples)")
    bpy.ops.object.bake(type="AO")

    normal = new_image(f"{prefix}Normal", size, non_color=True)
    set_bake_target(objs, normal)
    scene.cycles.samples = 4
    print("· baking normal detail")
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")

    # Multiply AO into the colour atlas (softened so crevices stay warm, not black).
    px = np.empty(size * size * 4, dtype=np.float32)
    color.pixels.foreach_get(px)
    ao_px = np.empty_like(px)
    ao.pixels.foreach_get(ao_px)
    occlusion = 0.25 + 0.75 * ao_px.reshape(-1, 4)[:, :1]
    rgba = px.reshape(-1, 4)
    rgba[:, :3] *= occlusion
    color.pixels.foreach_set(rgba.ravel())
    color.update()
    color.name = f"{prefix}Atlas"
    bpy.data.images.remove(ao)
    return color, normal


def atlas_material(color: bpy.types.Image, normal: bpy.types.Image, name: str = "CabinAtlas") -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    enable_nodes(mat)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.82
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = color
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    ntex = nt.nodes.new("ShaderNodeTexImage")
    ntex.image = normal
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def use_material(obj: bpy.types.Object, mat: bpy.types.Material) -> None:
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.material_index = 0


def set_origin(obj: bpy.types.Object, origin) -> None:
    """Moves the object's origin to `origin` (world space) without moving its mesh."""
    from mathutils import Matrix
    # Bake the whole transform first: a joined object keeps its first part's location.
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)
    obj.data.transform(Matrix.Translation(-Vector(origin)))
    obj.location = Vector(origin)


def export_glb(path: str, quality: int = 88) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=quality,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_lights=False,
        export_extras=False,
    )
    if not glb_uses_draco(path):
        sys.exit(
            f"✖ {path} was written WITHOUT Draco compression: this Blender build has no Draco "
            "library (common with the pip `bpy` module). Use Blender.app, or compress it with:\n"
            f"    npx @gltf-transform/cli draco {path} {path}"
        )
    print(f"✔ wrote {path} ({os.path.getsize(path) / 1024:.0f} KB, Draco)")


def triangles(objs) -> int:
    return sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> None:
    args = parse_args()
    reset_scene()

    mats = {
        "logs": planks_material("Logs", "#b07443", "#6e3f22", "Z", 0.22, 0.7),
        "deck": planks_material("Deck", "#c08a55", "#7c5230", "X", 0.16, 0.5),
        "door": planks_material("Door", "#a3402c", "#5e2418", "X", 0.18, 0.4),
        "floor": planks_material("Floor", "#c29063", "#7d5534", "X", 0.14, 0.5),
        "pine": planks_material("Pine", "#d4a673", "#9b6d43", "Y", 0.16, 0.4),
        "ceiling": planks_material("Ceiling", "#d8ad7c", "#a27448", "Y", 0.14, 0.35),
        "beam": planks_material("Beam", "#8a5a35", "#5a3820", "Z", 0.5, 0.3),
        "shingles": shingles_material("Shingles"),
        "stone": stone_material("Stone"),
        "lattice": lattice_material("Lattice", "#8c6a48", "#231a14"),
        "trim": paint_material("Trim", "#3f5a45"),
        "frame": paint_material("Frame", "#efe2c6", 0.5),
        "metal": paint_material("Metal", "#2b2522", 0.4),
        "brass": paint_material("Brass", "#b08a3e", 0.35),
        "leaf": paint_material("Leaf", "#4f7a3c", 0.8),
        "fern": paint_material("Fern", "#6c8f3d", 0.8),
        "moss": paint_material("Moss", "#5f6b34", 0.9),
        "basket": paint_material("Basket", "#8a6a45", 0.9),
        "linen": paint_material("Linen", "#efe6d2", 0.9),
        "quilt": paint_material("Quilt", "#6d8a9c", 0.9),
        "flower_a": paint_material("FlowerA", "#e0604a", 0.7),
        "flower_b": paint_material("FlowerB", "#f2c14e", 0.7),
        "glow": glow_material("WindowGlow"),
    }

    solid, glass, door_parts, chair_parts, bed_parts = build(mats)
    add_marker("Lantern", (-0.95, -HALF_D - 0.35, FLOOR + 1.95))
    add_marker("ChimneyTop", (HALF_W + 0.25, 1.0, 4.95))
    add_marker("InteriorLamp", (-2.05, -1.0, FLOOR + 0.95))

    cabin = join(solid, "Cabin")
    door = join(door_parts, "Door")
    chair = join(chair_parts, "RockingChair")
    bed = join(bed_parts, "Bed")
    windows = join(glass, "WindowGlass")
    remove_ground_faces(cabin)
    unwrap([cabin, door, chair, bed])

    color, normal = bake_atlas([cabin, door, chair, bed], args.size, args.samples)
    final = atlas_material(color, normal)
    for o in (cabin, door, chair, bed):
        use_material(o, final)
    # Glass keeps only the emissive WindowGlow material (no UVs needed).
    use_material(windows, mats["glow"])

    for o in bpy.context.scene.objects:
        o.select_set(o in (cabin, door, chair, bed, windows))
    bpy.context.view_layer.objects.active = cabin
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    set_origin(door, DOOR_HINGE)
    set_origin(chair, ROCKER_AT)
    set_origin(bed, BED_AT)
    for name in list(bpy.data.materials.keys()):
        if name not in ("CabinAtlas", "WindowGlow"):
            bpy.data.materials.remove(bpy.data.materials[name])

    print(f"· {triangles((cabin, door, chair, bed, windows))} triangles")

    if args.blend:
        color.pack()
        normal.pack()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))

    export_glb(args.out)


def glb_uses_draco(path: str) -> bool:
    with open(path, "rb") as f:
        header = f.read(20)
        json_len = struct.unpack_from("<I", header, 12)[0]
        doc = json.loads(f.read(json_len))
    return "KHR_draco_mesh_compression" in doc.get("extensionsUsed", [])


if __name__ == "__main__":
    main()

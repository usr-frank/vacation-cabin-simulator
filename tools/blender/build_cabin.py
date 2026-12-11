"""
Vacation Cabin Simulator — cozy A-frame cabin exterior generator.

Builds a stylized timber A-frame cabin entirely from code, bakes ONE shared
1024×1024 texture atlas (colour with ambient occlusion multiplied in) plus a
matching normal map, and exports a Draco-compressed GLB for the game.

Run on a Mac with Blender installed (from the repo root):

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_cabin.py

or with the `bpy` Python module (pip install bpy):

    python tools/blender/build_cabin.py

Options (after `--` when using the Blender binary):

    --out PATH        output .glb      (default: public/assets/cabin.glb)
    --size N          atlas size px    (default: 1024, max 1024 for the iOS budget)
    --samples N       AO bake samples  (default: 64)
    --blend PATH      also save the generated .blend for hand-tweaking

Conventions (keep in sync with src/engine/environment/layout.ts):
  * metres, 1 Blender unit = 1 m; origin at the floor centre of the cabin body
  * the front (door + porch) faces -Y in Blender, which becomes +Z in glTF/Three.js
  * body footprint: X -3..3, Y -3.5..3.5; porch to Y -5.7; steps to Y -6.4
  * exported marker empties: "Lantern", "ChimneyTop"
  * glowing window glass uses its own material named "WindowGlow"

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


def prism(name: str, mat, outline_xz, y0: float, y1: float, bevel: float = 0.0, skip_sides=()) -> bpy.types.Object:
    """Extrude a polygon drawn in the XZ plane between y0 and y1.

    skip_sides: indices of outline edges whose side faces are hidden and not built
    (saves atlas space and triangles)."""
    bm = bmesh.new()
    front = [bm.verts.new((x, y0, z)) for x, z in outline_xz]
    back = [bm.verts.new((x, y1, z)) for x, z in outline_xz]
    n = len(outline_xz)
    bm.faces.new(list(reversed(front)))
    bm.faces.new(back)
    for i in range(n):
        if i in skip_sides:
            continue
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, mat, bevel)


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


def shingles_material(name: str):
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


def build(mats) -> tuple[list[bpy.types.Object], list[bpy.types.Object]]:
    """Returns (atlas_objects, glass_objects)."""
    solid: list[bpy.types.Object] = []
    glass: list[bpy.types.Object] = []
    add = solid.append

    # Stone plinth.
    add(box("Plinth", mats["stone"], (0, 0, FLOOR / 2), (2 * HALF_W + 0.2, 2 * HALF_D + 0.2, FLOOR), 0.03))

    # Body: pentagon prism under the roof, clad in horizontal logs.
    wall_top = roof_z(HALF_W) - 0.05
    outline = [(-HALF_W, FLOOR), (HALF_W, FLOOR), (HALF_W, wall_top), (0.0, RIDGE_Z - 0.05), (-HALF_W, wall_top)]
    # Bottom (on the plinth) and the two sloped sides (under the roof) are never seen.
    add(prism("Body", mats["logs"], outline, -HALF_D, HALF_D, bevel=0.02, skip_sides=(0, 2, 3)))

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

    # Front gable (-Y): door, two windows, big triangle window.
    fy = -HALF_D
    add(box("Door", mats["door"], (0, fy - 0.03, FLOOR + 1.05), (1.0, 0.08, 2.1), 0.02))
    add(box("DoorFrame", mats["trim"], (0, fy - 0.02, FLOOR + 1.1), (1.24, 0.05, 2.24), 0.01))
    add(sphere("Knob", mats["metal"], (0.36, fy - 0.1, FLOOR + 1.0), 0.045))
    add(box("Doorstep", mats["stone"], (0, fy - 0.15, FLOOR + 0.02), (1.3, 0.3, 0.06), 0.01))

    def window(name: str, cx: float, cz: float, w: float, h: float, y: float, facing: int, box_planter: bool):
        """Framed window on a gable wall; facing -1 = front (-Y), +1 = back (+Y)."""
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

    for x in (-1.85, 1.85):
        window(f"FrontWin{'L' if x < 0 else 'R'}", x, FLOOR + 1.35, 0.85, 1.0, fy, -1, True)
    window("BackWin", 0, FLOOR + 1.5, 1.2, 1.0, HALF_D, +1, False)

    # Triangle gable window (glass prism + frame bars).
    tri_base_z, tri_top_z, tri_half = 3.15, 5.2, 1.15
    tri = [(-tri_half, tri_base_z), (tri_half, tri_base_z), (0.0, tri_top_z)]
    glass.append(prism("GableGlass", mats["glow"], tri, fy - 0.03, fy - 0.01))
    tri_slope = math.atan2(tri_top_z - tri_base_z, tri_half)
    tri_len = math.hypot(tri_half, tri_top_z - tri_base_z) + 0.08
    solid.append(box("GableSill", mats["frame"], (0, fy - 0.05, tri_base_z - 0.04), (2 * tri_half + 0.2, 0.07, 0.09), 0.008))
    solid.append(box("GableMullion", mats["frame"], (0, fy - 0.05, (tri_base_z + tri_top_z) / 2), (0.05, 0.07, tri_top_z - tri_base_z), 0.006))
    for side in (-1, 1):
        b = box(f"GableEdge{side}", mats["frame"], (0, 0, 0), (tri_len, 0.07, 0.08), 0.008)
        b.rotation_euler = (0, side * tri_slope, 0)
        b.location = (side * tri_half / 2, fy - 0.05, (tri_base_z + tri_top_z) / 2)
        solid.append(b)

    # Stone chimney on the right side, rising through the eave.
    cx, cy = HALF_W + 0.25, 1.0
    add(box("Chimney", mats["stone"], (cx, cy, 2.3), (0.9, 0.9, 4.6), 0.04))
    add(box("ChimneyCap", mats["stone"], (cx, cy, 4.66), (1.05, 1.05, 0.14), 0.02))
    add(box("ChimneyFlue", mats["metal"], (cx, cy, 4.82), (0.32, 0.32, 0.22), 0.01))

    # Porch deck, posts and railing.
    deck_depth = abs(PORCH_Y) - HALF_D
    deck_cy = -HALF_D - deck_depth / 2
    add(box("Deck", mats["deck"], (0, deck_cy, FLOOR - 0.06), (2 * HALF_W + 0.4, deck_depth, 0.12), 0.015))
    add(box("DeckSkirt", mats["trim"], (0, deck_cy, (FLOOR - 0.12) / 2), (2 * HALF_W + 0.3, deck_depth - 0.1, FLOOR - 0.12), 0.01))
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

    # Steps down from the porch opening.
    steps = 2
    for s in range(steps):
        top = FLOOR * (steps - s) / (steps + 1)
        y = PORCH_Y - STEP_DEPTH * (s + 0.5)
        add(box(f"Step{s}", mats["deck"], (0, y, top / 2), (1.5, STEP_DEPTH, top), 0.015))

    # Porch lantern beside the door.
    lx, ly, lz = -0.95, fy - 0.16, FLOOR + 1.95
    add(box("LanternBracket", mats["metal"], (lx, fy - 0.07, lz + 0.2), (0.04, 0.16, 0.04), 0.0))
    add(box("LanternTop", mats["metal"], (lx, ly, lz + 0.16), (0.2, 0.2, 0.05), 0.01))
    add(box("LanternBase", mats["metal"], (lx, ly, lz - 0.14), (0.18, 0.18, 0.04), 0.01))
    glass.append(box("LanternGlass", mats["glow"], (lx, ly, lz), (0.13, 0.13, 0.24), 0.0))

    return solid, glass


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
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    return obj


def remove_ground_faces(obj: bpy.types.Object) -> None:
    """Deletes downward faces resting on the ground: invisible, so no atlas space for them."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    hidden = [f for f in bm.faces if f.normal.z < -0.98 and f.calc_center_median().z < 0.05]
    bmesh.ops.delete(bm, geom=hidden, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


def unwrap(obj: bpy.types.Object) -> None:
    """Smart-UV unwrap into one atlas. Undersides (eaves, soffits) and covered faces are
    seen rarely, so they get 35% of the texel density of everything else."""
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = bm.loops.layers.uv.active
    for face in bm.faces:
        # Undersides, and the plinth top that sits (mostly hidden) under the cabin body.
        underside = face.normal.z < -0.3
        covered = face.normal.z > 0.98 and abs(face.calc_center_median().z - FLOOR) < 0.03 and face.calc_area() > 30
        if underside or covered:
            centre = sum((loop[uv].uv for loop in face.loops), Vector((0, 0))) / len(face.loops)
            for loop in face.loops:
                loop[uv].uv = centre + (loop[uv].uv - centre) * 0.35
    bm.to_mesh(obj.data)
    bm.free()

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def new_image(name: str, size: int, non_color: bool = False) -> bpy.types.Image:
    img = bpy.data.images.new(name, size, size, alpha=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def set_bake_target(obj: bpy.types.Object, image: bpy.types.Image) -> None:
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.get("BakeTarget") or nt.nodes.new("ShaderNodeTexImage")
        node.name = "BakeTarget"
        node.image = image
        for n in nt.nodes:
            n.select = False
        node.select = True
        nt.nodes.active = node


def bake_atlas(obj: bpy.types.Object, size: int, samples: int) -> tuple[bpy.types.Image, bpy.types.Image]:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = True
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    color = new_image("CabinColor", size)
    set_bake_target(obj, color)
    scene.cycles.samples = 4
    print("· baking colour")
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})

    ao = new_image("CabinAO", size, non_color=True)
    set_bake_target(obj, ao)
    scene.cycles.samples = samples
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = 1.2
    print(f"· baking ambient occlusion ({samples} samples)")
    bpy.ops.object.bake(type="AO")

    normal = new_image("CabinNormal", size, non_color=True)
    set_bake_target(obj, normal)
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
    color.name = "CabinAtlas"
    bpy.data.images.remove(ao)
    return color, normal


def atlas_material(color: bpy.types.Image, normal: bpy.types.Image) -> bpy.types.Material:
    mat = bpy.data.materials.new("CabinAtlas")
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
        "shingles": shingles_material("Shingles"),
        "stone": stone_material("Stone"),
        "trim": paint_material("Trim", "#3f5a45"),
        "frame": paint_material("Frame", "#efe2c6", 0.5),
        "metal": paint_material("Metal", "#2b2522", 0.4),
        "leaf": paint_material("Leaf", "#4f7a3c", 0.8),
        "flower_a": paint_material("FlowerA", "#e0604a", 0.7),
        "flower_b": paint_material("FlowerB", "#f2c14e", 0.7),
        "glow": glow_material("WindowGlow"),
    }

    solid, glass = build(mats)
    add_marker("Lantern", (-0.95, -HALF_D - 0.35, FLOOR + 1.95))
    add_marker("ChimneyTop", (HALF_W + 0.25, 1.0, 4.95))

    cabin = join(solid, "Cabin")
    windows = join(glass, "WindowGlass")
    remove_ground_faces(cabin)
    unwrap(cabin)

    color, normal = bake_atlas(cabin, args.size, args.samples)
    final = atlas_material(color, normal)
    cabin.data.materials.clear()
    cabin.data.materials.append(final)
    for poly in cabin.data.polygons:
        poly.material_index = 0
    # Glass keeps only the emissive WindowGlow material (no UVs needed).
    windows.data.materials.clear()
    windows.data.materials.append(mats["glow"])

    for o in (cabin, windows):
        o.select_set(True)
    bpy.context.view_layer.objects.active = cabin
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for name in list(bpy.data.materials.keys()):
        if name not in ("CabinAtlas", "WindowGlow"):
            bpy.data.materials.remove(bpy.data.materials[name])

    tris = sum(len(p.vertices) - 2 for o in (cabin, windows) for p in o.data.polygons)
    print(f"· {tris} triangles")

    if args.blend:
        color.pack()
        normal.pack()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(args.out),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=88,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_lights=False,
        export_extras=False,
    )
    if not glb_uses_draco(args.out):
        sys.exit(
            f"✖ {args.out} was written WITHOUT Draco compression: this Blender build has no Draco "
            "library (common with the pip `bpy` module). Use Blender.app, or compress it with:\n"
            f"    npx @gltf-transform/cli draco {args.out} {args.out}"
        )
    print(f"✔ wrote {args.out} ({os.path.getsize(args.out) / 1024:.0f} KB, Draco)")


def glb_uses_draco(path: str) -> bool:
    with open(path, "rb") as f:
        header = f.read(20)
        json_len = struct.unpack_from("<I", header, 12)[0]
        doc = json.loads(f.read(json_len))
    return "KHR_draco_mesh_compression" in doc.get("extensionsUsed", [])


if __name__ == "__main__":
    main()

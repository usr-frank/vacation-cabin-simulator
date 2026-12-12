"""
Vacation Cabin Simulator — analog interior props generator.

Builds the cabin's tactile chore props entirely from code, bakes them into ONE
shared 512×512 atlas (colour with ambient occlusion multiplied in) plus a
matching normal map, and exports a single Draco-compressed GLB with one node
per prop:

    Woodstove      cast-iron stove on a stone hearth, stovepipe, enamel kettle
      FireGlow       the stove window (its own "FireGlow" material: the game
                     brightens it when the fire is lit)
      FireOrigin     empty: where the fire's warm light sits
    Skillet        cast-iron skillet on the stovetop with a simple supper in it
                   (origin: the stove's, so it is placed exactly like the stove)
      SizzleOrigin   empty: where the cooking steam rises
    CoffeeStation  pour-over counter: dripper, carafe, mug, hand grinder, shelf
      SteamOrigin    empty: where the coffee steam rises
    Radio          wooden radio-phonograph for the dresser top: speaker cloth, a
                   tuning dial, knobs and a little turntable (origin: base centre)
      DialGlow       the dial window (its own "DialGlow" material: lit when on)
      RadioRecord    the record on the platter (its own "Vinyl" material; origin
                     on the spindle, so the game can spin it)
    Broom          straw broom leaning on the wall, with a dustpan
    RagRug         oval braided rag rug
    Calendar       paper wall calendar on a string (origin: centre of the board,
                   on the wall surface)

Run on a Mac with Blender installed (from the repo root):

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_interior_props.py

or with the `bpy` Python module (pip install bpy):

    python tools/blender/build_interior_props.py

Options (after `--` when using the Blender binary):

    --out PATH        output .glb      (default: public/assets/props/interior.glb)
    --size N          atlas size px    (default: 512, max 512 for props)
    --samples N       AO bake samples  (default: 48)
    --blend PATH      also save the generated .blend for hand-tweaking

Conventions (keep in sync with PROPS in src/systems/layout.ts):
  * metres, 1 Blender unit = 1 m; each prop's origin is at the centre of its base
  * each prop's front faces -Y in Blender (+Z in glTF/Three.js); the game turns
    and places them, so every node is exported at the origin

Shares its mesh, material and baking helpers with build_cabin.py.
Everything here is original work, MIT licensed like the rest of the repo.
"""

from __future__ import annotations

import argparse
import math
import os
import sys

import bpy  # must come first: bmesh/mathutils load with it when using the bpy module

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_cabin as bc  # noqa: E402  (shared helpers; its main() does not run on import)
from mathutils import Matrix, Vector  # noqa: E402

REPO_ROOT = bc.REPO_ROOT


def parse_args() -> argparse.Namespace:
    if "--" in sys.argv:
        argv = sys.argv[sys.argv.index("--") + 1 :]
    elif os.path.basename(sys.argv[0]).lower().startswith("blender"):
        argv = []
    else:
        argv = sys.argv[1:]
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", default=os.path.join(REPO_ROOT, "public", "assets", "props", "interior.glb"))
    p.add_argument("--size", type=int, default=512)
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--blend", default=None)
    args = p.parse_args(argv)
    if args.size > 512:
        p.error("--size must be <= 512 (props texture budget)")
    return args


# ---------------------------------------------------------------------------
# Extra materials (bake sources only)
# ---------------------------------------------------------------------------


def rug_material(name: str):
    """Braided rag rug: concentric oval rings of rust, cream, sage and slate."""
    mat, nt, bsdf, coords = bc._material(name)
    scale = nt.nodes.new("ShaderNodeVectorMath")
    scale.operation = "MULTIPLY"
    scale.inputs[1].default_value = (1 / 1.1, 1 / 0.75, 0.0)
    nt.links.new(coords.outputs["Object"], scale.inputs[0])
    length = nt.nodes.new("ShaderNodeVectorMath")
    length.operation = "LENGTH"
    nt.links.new(scale.outputs[0], length.inputs[0])
    rings = nt.nodes.new("ShaderNodeMath")
    rings.operation = "MULTIPLY"
    rings.inputs[1].default_value = 3.0
    nt.links.new(length.outputs["Value"], rings.inputs[0])
    frac = nt.nodes.new("ShaderNodeMath")
    frac.operation = "FRACT"
    nt.links.new(rings.outputs[0], frac.inputs[0])
    ramp = bc._ramp(nt, frac.outputs[0], [(0.0, "#a8452f"), (0.25, "#e8d9b8"), (0.5, "#7d8f62"), (0.75, "#4f6274")])
    ramp.color_ramp.interpolation = "CONSTANT"
    # Braid texture: fine stripes across each ring.
    braid = nt.nodes.new("ShaderNodeTexWave")
    braid.wave_type = "RINGS"
    braid.inputs["Scale"].default_value = 14.0
    braid.inputs["Distortion"].default_value = 2.0
    nt.links.new(coords.outputs["Object"], braid.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.25
    nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
    nt.links.new(braid.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.95
    bc._bump(nt, bsdf, braid.outputs["Fac"], 0.5, 0.01)
    return mat


def page_material(name: str):
    """Calendar page: cream paper with a pencil grid (7 columns, 5 rows)."""
    mat, nt, bsdf, coords = bc._material(name)
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coords.outputs["Object"], sep.inputs["Vector"])
    lines = []
    for axis, origin, cell in (("X", 0.19, 0.38 / 7), ("Z", 0.26, 0.44 / 5)):
        u = nt.nodes.new("ShaderNodeMath")
        u.operation = "MULTIPLY_ADD"
        nt.links.new(sep.outputs[axis], u.inputs[0])
        u.inputs[1].default_value = 1 / cell
        u.inputs[2].default_value = origin / cell
        frac = nt.nodes.new("ShaderNodeMath")
        frac.operation = "FRACT"
        nt.links.new(u.outputs[0], frac.inputs[0])
        line = nt.nodes.new("ShaderNodeMath")
        line.operation = "LESS_THAN"
        nt.links.new(frac.outputs[0], line.inputs[0])
        line.inputs[1].default_value = 0.07
        lines.append(line)
    both = nt.nodes.new("ShaderNodeMath")
    both.operation = "MAXIMUM"
    nt.links.new(lines[0].outputs[0], both.inputs[0])
    nt.links.new(lines[1].outputs[0], both.inputs[1])
    ramp = bc._ramp(nt, both.outputs[0], [(0.0, "#f4ead2"), (1.0, "#8b7b66")])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    return mat


def dial_material(name: str):
    """Radio dial window: warm cream, glowing softly at runtime when the radio is on."""
    mat = bpy.data.materials.new(name)
    bc.enable_nodes(mat)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = bc.hex_rgba("#d9c49a")
    bsdf.inputs["Roughness"].default_value = 0.4
    bsdf.inputs["Emission Color"].default_value = bc.hex_rgba("#ffc46b")
    bsdf.inputs["Emission Strength"].default_value = 0.0
    return mat


def fire_material(name: str):
    """Stove window: deep ember red, brightened at runtime when the fire is lit."""
    mat = bpy.data.materials.new(name)
    bc.enable_nodes(mat)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = bc.hex_rgba("#2a120a")
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Emission Color"].default_value = bc.hex_rgba("#ff7a2e")
    bsdf.inputs["Emission Strength"].default_value = 0.2
    return mat


# ---------------------------------------------------------------------------
# Props (each built around its own origin, front facing -Y)
# ---------------------------------------------------------------------------


def pipe_y(name: str, mat, y0: float, y1: float, x: float, z: float, r: float):
    """A cylinder lying along Y."""
    c = bc.cylinder(name, mat, (0, 0, 0), r, y1 - y0, 12)
    c.rotation_euler = (math.pi / 2, 0, 0)
    c.location = (x, (y0 + y1) / 2, z)
    return c


def woodstove(m):
    parts = [bc.box("Hearth", m["stone"], (0, 0.05, 0.02), (0.92, 0.9, 0.04), 0.01)]
    add = parts.append
    for x in (-0.22, 0.22):
        for y in (-0.15, 0.19):
            add(bc.box(f"Leg{x}{y}", m["iron"], (x, y, 0.12), (0.06, 0.06, 0.16), 0.008))
    add(bc.box("Body", m["iron"], (0, 0.02, 0.45), (0.56, 0.46, 0.5), 0.03))
    add(bc.box("TopPlate", m["iron"], (0, 0.02, 0.715), (0.62, 0.52, 0.04), 0.01))
    add(bc.box("DoorFrame", m["iron"], (0, -0.22, 0.43), (0.38, 0.03, 0.3), 0.01))
    add(bc.box("Handle", m["brass"], (0.17, -0.25, 0.43), (0.03, 0.04, 0.1), 0.006))
    add(bc.box("AshLip", m["iron"], (0, -0.24, 0.235), (0.46, 0.05, 0.03), 0.006))
    for z in (0.3, 0.56):
        add(bc.box(f"Rib{z}", m["iron"], (0, -0.215, z), (0.5, 0.02, 0.02), 0.004))
    # Stovepipe: up, then back through the wall to the stone chimney.
    add(bc.cylinder("Pipe", m["iron"], (0, 0.12, 1.25), 0.075, 1.06, 12))
    add(bc.cylinder("Damper", m["brass"], (0, 0.12, 1.15), 0.083, 0.02, 12))
    add(bc.sphere("Elbow", m["iron"], (0, 0.12, 1.79), 0.085))
    add(pipe_y("PipeBack", m["iron"], 0.12, 0.66, 0, 1.79, 0.075))
    # Enamel kettle warming at the back of the stovetop (the skillet takes the front).
    kx, ky = 0.185, 0.13
    add(bc.cylinder("Kettle", m["enamel"], (kx, ky, 0.8), 0.1, 0.13, 14))
    add(bc.cone("KettleLid", m["enamel"], (kx, ky, 0.89), 0.08, 0.02, 0.05, 12))
    add(bc.sphere("KettleKnob", m["iron"], (kx, ky, 0.925), 0.018))
    spout = bc.cone("Spout", m["enamel"], (0, 0, 0), 0.025, 0.012, 0.12, 8)
    spout.rotation_euler = (0.9, 0, 0)
    spout.location = (kx, ky - 0.13, 0.85)
    add(spout)
    add(bc.box("KettleHandle", m["iron"], (kx, ky, 0.95), (0.02, 0.16, 0.02), 0.004))
    for y in (ky - 0.075, ky + 0.075):
        add(bc.box(f"HandlePost{y}", m["iron"], (kx, y, 0.91), (0.015, 0.015, 0.08), 0.0))
    stove = bc.join(parts, "Woodstove")
    glow = bc.box("FireGlow", m["fire"], (0, -0.237, 0.43), (0.28, 0.012, 0.2), 0.0)
    return stove, [glow], {"FireOrigin": (0, -0.35, 0.5)}


SKILLET = (-0.1, -0.08, 0.735)  # pan centre on the stovetop, stove-local (keep in sync with layout.ts)


def skillet(m):
    """A well-seasoned cast-iron skillet with crisp potatoes, onion and an egg."""
    sx, sy, sz = SKILLET
    parts = [bc.cylinder("Pan", m["iron"], (sx, sy, sz + 0.012), 0.125, 0.024, 18)]
    add = parts.append
    add(bc.cone("PanWall", m["iron"], (sx, sy, sz + 0.04), 0.122, 0.135, 0.034, 18))
    add(bc.cylinder("PanFloor", m["seared"], (sx, sy, sz + 0.027), 0.112, 0.006, 18))
    handle = bc.box("PanHandle", m["iron"], (sx - 0.21, sy, sz + 0.045), (0.17, 0.032, 0.02), 0.006)
    handle.rotation_euler = (0, -0.18, 0)
    add(handle)
    add(bc.box("PanLug", m["iron"], (sx + 0.145, sy, sz + 0.05), (0.04, 0.05, 0.014), 0.005))
    # Supper: golden potato cubes, onion slivers and a sunny egg.
    potatoes = ((-0.05, -0.04), (0.02, -0.06), (0.06, 0.0), (-0.06, 0.03), (0.0, 0.05), (0.07, 0.05), (-0.02, -0.0))
    for i, (px, py) in enumerate(potatoes):
        cube = bc.box(f"Potato{i}", m["potato"], (sx + px, sy + py, sz + 0.042), (0.03, 0.028, 0.024), 0.006)
        cube.rotation_euler = (0, 0, 0.6 * i)
        add(cube)
    for i in range(3):
        a = 1.3 + i * 1.9
        sliver = bc.box(f"Onion{i}", m["onion"], (sx + 0.05 * math.cos(a), sy + 0.05 * math.sin(a), sz + 0.034), (0.04, 0.008, 0.006), 0.002)
        sliver.rotation_euler = (0, 0, a + 1.2)
        add(sliver)
    add(bc.blob("EggWhite", m["ceramic"], (sx + 0.03, sy - 0.015, sz + 0.034), (0.05, 0.042, 0.006)))
    add(bc.sphere("EggYolk", m["pencil"], (sx + 0.03, sy - 0.015, sz + 0.04), 0.016))
    pan = bc.join(parts, "Skillet")
    return pan, [], {"SizzleOrigin": (sx, sy, sz + 0.08)}


def radio(m):
    """A wooden radio-phonograph: radio below, a small turntable under the lid on top."""
    w, d, h = 0.46, 0.27, 0.24
    parts = [bc.box("Cabinet", m["walnut"], (0, 0, h / 2), (w, d, h), 0.02)]
    add = parts.append
    add(bc.box("Plinth", m["walnut"], (0, 0, 0.012), (w + 0.02, d + 0.02, 0.024), 0.006))
    # Speaker cloth on the left of the front, framed, with a little brass badge.
    add(bc.box("Cloth", m["cloth"], (-0.09, -d / 2 - 0.004, h / 2 + 0.005), (0.22, 0.008, 0.15), 0.004))
    for k in range(4):
        add(bc.box(f"Slat{k}", m["walnut"], (-0.09, -d / 2 - 0.01, 0.07 + k * 0.04), (0.22, 0.008, 0.008), 0.0))
    add(bc.box("Badge", m["brass"], (-0.09, -d / 2 - 0.012, 0.215), (0.06, 0.004, 0.012), 0.0))
    # Dial bezel and knobs on the right.
    add(bc.box("Bezel", m["brass"], (0.12, -d / 2 - 0.004, 0.16), (0.16, 0.008, 0.07), 0.004))
    for k, x in enumerate((0.07, 0.17)):
        knob = bc.cylinder(f"Knob{k}", m["block"], (x, -d / 2 - 0.018, 0.075), 0.022, 0.026, 12)
        knob.rotation_euler = (math.pi / 2, 0, 0)
        add(knob)
    # Turntable on top: a recessed deck, the platter and a tonearm.
    add(bc.box("Deck", m["kraft"], (0, 0.0, h + 0.006), (w - 0.04, d - 0.04, 0.012), 0.0))
    add(bc.cylinder("Platter", m["iron"], (-0.05, 0.0, h + 0.017), 0.1, 0.012, 20))
    add(bc.cylinder("ArmBase", m["brass"], (0.15, 0.07, h + 0.025), 0.02, 0.026, 10))
    arm = bc.box("Tonearm", m["brass"], (0.1, 0.02, h + 0.04), (0.13, 0.008, 0.008), 0.0)
    arm.rotation_euler = (0, 0, 0.75)
    add(arm)
    # A folded-back lid behind the deck.
    lid = bc.box("Lid", m["walnut"], (0, d / 2 + 0.01, h + 0.12), (w - 0.02, 0.012, 0.24), 0.006)
    lid.rotation_euler = (-0.18, 0, 0)
    add(lid)
    cabinet = bc.join(parts, "Radio")
    dial = bc.box("DialGlow", m["dial"], (0.12, -d / 2 - 0.009, 0.16), (0.13, 0.004, 0.045), 0.0)
    # The record: its own node, origin on the spindle.
    disc = [bc.cylinder("Disc", m["vinyl"], (-0.05, 0.0, h + 0.026), 0.095, 0.004, 24)]
    disc.append(bc.cylinder("Label", m["rust"], (-0.05, 0.0, h + 0.0285), 0.032, 0.002, 14))
    disc.append(bc.box("Shine", m["kraft"], (-0.05 + 0.06, 0.0, h + 0.0285), (0.03, 0.006, 0.001), 0.0))
    record = bc.join(disc, "RadioRecord")
    bc.set_origin(record, (-0.05, 0.0, h + 0.026))
    return cabinet, [dial, record], {}


def coffee_station(m):
    parts = [bc.box("Cabinet", m["pine"], (0, 0.02, 0.43), (1.12, 0.58, 0.86), 0.012)]
    add = parts.append
    add(bc.box("Counter", m["block"], (0, 0.0, 0.885), (1.2, 0.66, 0.05), 0.01))
    for x in (-0.28, 0.28):
        add(bc.box(f"CabDoor{x}", m["sage"], (x, -0.275, 0.45), (0.5, 0.02, 0.68), 0.008))
        add(bc.sphere(f"CabKnob{x}", m["brass"], (x - 0.18 * (1 if x > 0 else -1), -0.295, 0.6), 0.018))
    add(bc.box("ToeKick", m["iron"], (0, -0.24, 0.03), (1.08, 0.04, 0.06), 0.0))
    top = 0.91
    add(bc.box("Board", m["block"], (0.12, -0.04, top + 0.008), (0.42, 0.3, 0.016), 0.004))
    add(bc.cylinder("Carafe", m["glass"], (0.12, -0.04, top + 0.085), 0.065, 0.14, 14))
    add(bc.cylinder("Coffee", m["beans"], (0.12, -0.04, top + 0.05), 0.06, 0.06, 14))
    add(bc.cone("Dripper", m["ceramic"], (0.12, -0.04, top + 0.2), 0.035, 0.078, 0.09, 14))
    add(bc.cylinder("Mug", m["mug"], (0.36, -0.12, top + 0.05), 0.046, 0.09, 12))
    add(bc.box("MugHandle", m["mug"], (0.415, -0.12, top + 0.05), (0.03, 0.012, 0.05), 0.004))
    add(bc.box("Grinder", m["block"], (-0.2, -0.02, top + 0.065), (0.1, 0.1, 0.13), 0.008))
    add(bc.cylinder("GrinderTop", m["iron"], (-0.2, -0.02, top + 0.15), 0.04, 0.04, 10))
    add(bc.box("Crank", m["iron"], (-0.16, -0.02, top + 0.18), (0.1, 0.012, 0.012), 0.0))
    add(bc.sphere("CrankKnob", m["block"], (-0.115, -0.02, top + 0.2), 0.016))
    # The near end of the counter is left free for the Welcome Binder.
    # Wall shelf with jars, mugs and a little herb pot.
    add(bc.box("Shelf", m["block"], (0, 0.22, 1.45), (1.0, 0.2, 0.03), 0.006))
    for x in (-0.4, 0.4):
        add(bc.box(f"Bracket{x}", m["iron"], (x, 0.29, 1.38), (0.03, 0.06, 0.12), 0.0))
    for i, x in enumerate((-0.38, -0.25, -0.12)):
        add(bc.cylinder(f"Jar{i}", m["glass"], (x, 0.22, 1.53), 0.045, 0.13 - 0.02 * i, 10))
        add(bc.cylinder(f"JarIn{i}", m["beans"] if i != 1 else m["oats"], (x, 0.22, 1.51), 0.04, 0.08 - 0.02 * i, 10))
    for k in range(2):
        add(bc.cylinder(f"ShelfMug{k}", m["mug"] if k else m["enamel"], (0.12 + 0.11 * k, 0.21, 1.51), 0.04, 0.08, 10))
    add(bc.cylinder("Pot", m["clay"], (0.38, 0.22, 1.51), 0.055, 0.09, 10))
    for i in range(5):
        a = i * math.tau / 5
        add(bc.blob(f"Herb{i}", m["leaf"], (0.38 + 0.03 * math.cos(a), 0.22 + 0.03 * math.sin(a), 1.6), (0.06, 0.03, 0.05), (0, 0.6, a)))
    station = bc.join(parts, "CoffeeStation")
    return station, [], {"SteamOrigin": (0.12, -0.04, top + 0.27)}


def broom(m):
    parts = [bc.box("PanFloor", m["green"], (0.3, -0.06, 0.005), (0.26, 0.22, 0.01), 0.0)]
    parts.append(bc.box("PanLip", m["green"], (0.3, 0.05, 0.04), (0.26, 0.01, 0.07), 0.0))
    for x in (0.18, 0.42):
        parts.append(bc.box(f"PanSide{x}", m["green"], (x, -0.01, 0.025), (0.01, 0.12, 0.04), 0.0))
    parts.append(pipe_y("PanHandle", m["green"], 0.05, 0.2, 0.3, 0.05, 0.012))
    leaning = [bc.cylinder("Handle", m["block"], (0, 0, 0.84), 0.016, 1.26, 8)]
    bristles = bc.cone("Bristles", m["straw"], (0, 0, 0.16), 0.14, 0.05, 0.32, 12)
    bristles.scale = (1, 0.35, 1)
    leaning.append(bristles)
    for z in (0.28, 0.315):
        band = bc.cylinder(f"Band{z}", m["rust"], (0, 0, z), 0.056, 0.015, 12)
        band.scale = (1, 0.55, 1)
        leaning.append(band)
    tilt = Matrix.Rotation(-0.12, 4, "X")
    for o in leaning:
        o.matrix_world = tilt @ o.matrix_world
    return bc.join(parts + leaning, "Broom"), [], {}


def rag_rug(m):
    rug = bc.cylinder("Rug", m["rug"], (0, 0, 0.006), 1.0, 0.012, 36)
    rug.scale = (1.1, 0.75, 1)
    return bc.join([rug], "RagRug"), [], {}


def calendar(m):
    parts = [bc.box("Board", m["kraft"], (0, -0.006, 0), (0.42, 0.012, 0.58), 0.004)]
    add = parts.append
    add(bc.box("Page", m["page"], (0, -0.015, -0.04), (0.38, 0.006, 0.44), 0.0))
    add(bc.box("Picture", m["sage"], (0, -0.015, 0.215), (0.38, 0.006, 0.12), 0.0))
    add(bc.cone("PicturePine", m["leaf"], (-0.1, -0.019, 0.2), 0.035, 0.0, 0.08, 6))
    add(bc.cone("PicturePine2", m["leaf"], (-0.05, -0.019, 0.21), 0.03, 0.0, 0.1, 6))
    add(bc.box("Binding", m["rust"], (0, -0.016, 0.28), (0.4, 0.012, 0.02), 0.002))
    add(bc.cylinder("Nail", m["iron"], (0, -0.01, 0.37), 0.01, 0.02, 6))
    for side in (-1, 1):
        s = bc.box(f"String{side}", m["straw"], (0, 0, 0), (0.006, 0.004, 0.2), 0.0)
        s.rotation_euler = (0, -side * 1.05, 0)
        s.location = (side * 0.08, -0.008, 0.33)
        add(s)
    pencil = bc.cylinder("Pencil", m["pencil"], (0, 0, 0), 0.008, 0.15, 6)
    pencil.rotation_euler = (0, 0.25, 0)
    pencil.location = (0.25, -0.02, -0.2)
    add(pencil)
    # A few days already crossed off.
    for i in range(3):
        mark = bc.box(f"Cross{i}", m["rust"], (0, 0, 0), (0.04, 0.003, 0.006), 0.0)
        mark.rotation_euler = (0, 0.7, 0)
        mark.location = (-0.19 + 0.38 / 14 + i * 0.38 / 7, -0.0185, -0.26 + 0.44 * 0.7)
        add(mark)
    return bc.join(parts, "Calendar"), [], {}


def welcome_binder(m):
    """A cloth ring binder lying on the counter (built at z=0; the game lifts it)."""
    w, d, t = 0.27, 0.34, 0.055
    parts = [bc.box("BackCover", m["rust"], (0, 0, 0.004), (w, d, 0.008), 0.003)]
    add = parts.append
    add(bc.box("Pages", m["page"], (0.008, 0, t / 2), (w - 0.03, d - 0.018, t - 0.016), 0.002))
    add(bc.box("FrontCover", m["rust"], (0, 0, t - 0.004), (w, d, 0.008), 0.003))
    add(bc.box("Spine", m["rust"], (-w / 2 + 0.006, 0, t / 2), (0.012, d, t), 0.004))
    for i, y in enumerate((-0.09, 0.0, 0.09)):
        ring = bc.cylinder(f"Ring{i}", m["brass"], (0, 0, 0), 0.016, 0.006, 10)
        ring.rotation_euler = (math.pi / 2, 0, 0)
        ring.location = (-w / 2 + 0.02, y, t / 2)
        add(ring)
    # A handwritten kraft label with a little pine doodle.
    add(bc.box("Label", m["kraft"], (0.01, 0.02, t + 0.001), (0.14, 0.1, 0.002), 0.0))
    add(bc.box("LabelLine", m["iron"], (0.01, 0.0, t + 0.0025), (0.09, 0.008, 0.001), 0.0))
    add(bc.box("LabelLine2", m["iron"], (0.0, -0.016, t + 0.0025), (0.06, 0.006, 0.001), 0.0))
    pine = bc.cone("LabelPine", m["leaf"], (0, 0, 0), 0.018, 0.0, 0.04, 6)
    pine.rotation_euler = (math.pi / 2, 0, 0)
    pine.location = (0.01, 0.055, t + 0.004)
    pine.scale = (1, 1, 0.2)
    add(pine)
    # Ribbon bookmark hanging over the front edge.
    add(bc.box("Ribbon", m["straw"], (0.05, -d / 2 - 0.02, t * 0.6), (0.014, 0.05, 0.003), 0.0))
    add(bc.box("RibbonTail", m["straw"], (0.05, -d / 2 - 0.044, t * 0.3), (0.014, 0.003, 0.03), 0.0))
    binder = bc.join(parts, "WelcomeBinder")
    binder.rotation_euler = (0, 0, 0.18)  # set down a little askew
    bpy.context.view_layer.objects.active = binder
    binder.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return binder, [], {}


def density(face, centre) -> float:
    if face.normal.z < -0.5:
        return 0.25  # undersides
    return 1.0


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> None:
    args = parse_args()
    bc.reset_scene()
    m = {
        "iron": bc.paint_material("Iron", "#2c2724", 0.55),
        "brass": bc.paint_material("Brass", "#b08a3e", 0.35),
        "stone": bc.stone_material("Hearth"),
        "enamel": bc.paint_material("Enamel", "#ece2cc", 0.35),
        "ceramic": bc.paint_material("Ceramic", "#f6f1e6", 0.3),
        "glass": bc.paint_material("Glass", "#c9dbd6", 0.15),
        "beans": bc.paint_material("Beans", "#4a2c1a", 0.7),
        "oats": bc.paint_material("Oats", "#d9c28e", 0.8),
        "mug": bc.paint_material("Mug", "#3d6a8a", 0.4),
        "clay": bc.paint_material("Clay", "#b0603c", 0.85),
        "green": bc.paint_material("Green", "#4d6b4f", 0.5),
        "sage": bc.paint_material("Sage", "#7d8f6e", 0.7),
        "rust": bc.paint_material("Rust", "#a8452f", 0.7),
        "straw": bc.paint_material("Straw", "#c9a15a", 0.9),
        "kraft": bc.paint_material("Kraft", "#a07a50", 0.9),
        "pencil": bc.paint_material("Pencil", "#e5b83a", 0.6),
        "leaf": bc.paint_material("Leaf", "#4f7a3c", 0.8),
        "seared": bc.paint_material("Seared", "#3a2416", 0.6),
        "walnut": bc.planks_material("Walnut", "#7a4a2a", "#4e2c17", "X", 0.05, 0.35),
        "cloth": bc.paint_material("Cloth", "#c9b48a", 0.95),
        "vinyl": bc.paint_material("Vinyl", "#151214", 0.25),
        "dial": dial_material("DialGlow"),
        "potato": bc.paint_material("Potato", "#d9a441", 0.6),
        "onion": bc.paint_material("Onion", "#efe0b8", 0.5),
        "pine": bc.planks_material("Pine", "#d4a673", "#9b6d43", "X", 0.14, 0.4),
        "block": bc.planks_material("Block", "#b98656", "#7e5332", "X", 0.06, 0.3),
        "rug": rug_material("Rug"),
        "page": page_material("Page"),
        "fire": fire_material("FireGlow"),
    }

    builders = (woodstove, skillet, radio, coffee_station, broom, rag_rug, welcome_binder, calendar)
    props, glows, markers = [], [], []
    for i, build in enumerate(builders):
        obj, glow_parts, marks = build(m)
        props.append(obj)
        for g in glow_parts:
            g.parent = obj
            glows.append(g)
        for name, loc in marks.items():
            empty = bpy.data.objects.new(name, None)
            empty.location = loc
            bpy.context.scene.collection.objects.link(empty)
            empty.parent = obj
            markers.append(empty)

    # Spread the props out for baking, with a floor and a wall for grounded AO.
    for i, obj in enumerate(props):
        obj.location = (i * 2.6, 0.0, 1.5 if obj.name == "Calendar" else 0.0)
    props[-1].location.y = 0.62
    bpy.ops.mesh.primitive_plane_add(size=30, location=(5, 0, 0))
    floor = bpy.context.active_object
    bpy.ops.mesh.primitive_plane_add(size=30, location=(5, 0.63, 5), rotation=(math.pi / 2, 0, 0))
    wall = bpy.context.active_object

    bc.unwrap(props, density=density, margin=0.006)
    color, normal = bc.bake_atlas(props, args.size, args.samples, prefix="Props", ao_distance=0.45)
    atlas = bc.atlas_material(color, normal, "PropsAtlas")
    for obj in props:
        bc.use_material(obj, atlas)
        obj.location = (0, 0, 0)
    for o in (floor, wall):
        bpy.data.objects.remove(o, do_unlink=True)
    for name in list(bpy.data.materials.keys()):
        if name not in ("PropsAtlas", "FireGlow", "DialGlow", "Vinyl"):
            bpy.data.materials.remove(bpy.data.materials[name])

    print(f"· {bc.triangles(props + glows)} triangles")
    if args.blend:
        color.pack()
        normal.pack()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
    bc.export_glb(args.out, quality=90)


if __name__ == "__main__":
    main()

"""
Vacation Cabin Simulator — Milestone 10 upgrades & guestbook prop generator.

Builds the guestbook and the Off-Grid Grit / Boutique Glamping upgrade props
entirely from code, bakes them into ONE shared 512×512 atlas (colour with
ambient occlusion multiplied in) plus a matching normal map, and exports a
single Draco-compressed GLB with one node per prop:

    Guestbook      the paper guestbook, lying flat with a pencil (table prop)
    HerbGarden     raised cedar planter with soil; the herb tufts are a child
                   node "HerbTufts" (origin at the soil, so the game can grow
                   them by scaling with the garden stage)
    HotTub         staved cedar tub, bands, rim and a little wood stove; the
                   water is a child node "HotTubWater" and "TubSteam" marks
                   where the steam rises
    BarrelSauna    wood-fired barrel sauna on cradle feet, door facing -Y,
                   stove chimney; "SaunaSmoke" marks the chimney top
    StringLights   a sagging wire with bulbs between the porch posts, authored
                   along X; the bulbs are a child node "BulbGlow" (its own
                   material: the game lights it at dusk)
    EspressoBar    little espresso machine with frother and cups

Run on a Mac with Blender installed (from the repo root):

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_upgrades.py

or with the `bpy` Python module (pip install bpy):

    python tools/blender/build_upgrades.py

Options (after `--` when using the Blender binary):

    --out PATH        output .glb      (default: public/assets/props/upgrades.glb)
    --size N          atlas size px    (default: 512, max 512 for props)
    --samples N       AO bake samples  (default: 48)
    --blend PATH      also save the generated .blend for hand-tweaking

Conventions (keep in sync with src/systems/layout.ts):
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

REPO_ROOT = bc.REPO_ROOT


def parse_args() -> argparse.Namespace:
    if "--" in sys.argv:
        argv = sys.argv[sys.argv.index("--") + 1 :]
    elif os.path.basename(sys.argv[0]).lower().startswith("blender"):
        argv = []
    else:
        argv = sys.argv[1:]
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument(
        "--out",
        default=os.path.join(REPO_ROOT, "public", "assets", "props", "upgrades.glb"),
    )
    p.add_argument("--size", type=int, default=512)
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--blend", default=None)
    args = p.parse_args(argv)
    if args.size > 512:
        p.error("--size must be <= 512 (props texture budget)")
    return args


# ---------------------------------------------------------------------------
# Extra materials (kept, not baked: the parts using them are child nodes)
# ---------------------------------------------------------------------------


def water_material(name: str):
    """Hot-tub water: calm blue-green with a slight sheen."""
    mat = bpy.data.materials.new(name)
    bc.enable_nodes(mat)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = bc.hex_rgba("#5f8a96")
    bsdf.inputs["Roughness"].default_value = 0.12
    return mat


def bulb_material(name: str):
    """String-light bulbs: warm glass, lit at runtime once dusk settles."""
    mat = bpy.data.materials.new(name)
    bc.enable_nodes(mat)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = bc.hex_rgba("#e8d9b8")
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Emission Color"].default_value = bc.hex_rgba("#ffbe6b")
    bsdf.inputs["Emission Strength"].default_value = 0.0
    return mat


def pipe_y(name: str, mat, y0: float, y1: float, x: float, z: float, r: float):
    """A cylinder lying along Y."""
    c = bc.cylinder(name, mat, (0, 0, 0), r, y1 - y0, 12)
    c.rotation_euler = (math.pi / 2, 0, 0)
    c.location = (x, (y0 + y1) / 2, z)
    return c


# ---------------------------------------------------------------------------
# Props (each built around its own origin, front facing -Y)
# ---------------------------------------------------------------------------


def guestbook(m):
    """The paper guestbook: a linen-bound book lying flat, pencil beside it."""
    w, d, t = 0.24, 0.3, 0.05
    parts = [bc.box("CoverB", m["linen"], (0, 0, 0.006), (w, d, 0.012), 0.003)]
    add = parts.append
    add(bc.box("Pages", m["page"], (0.006, 0, t / 2), (w - 0.024, d - 0.02, t - 0.014), 0.002))
    add(bc.box("CoverT", m["linen"], (0, 0, t - 0.006), (w, d, 0.012), 0.003))
    add(bc.box("Spine", m["linen"], (-w / 2 + 0.005, 0, t / 2), (0.01, d, t), 0.003))
    # A kraft title label and a ruled line, like the binder's.
    add(bc.box("Label", m["kraft"], (0.02, 0.03, t + 0.001), (0.13, 0.1, 0.002), 0.0))
    add(bc.box("LabelLine", m["iron"], (0.02, 0.02, t + 0.0025), (0.09, 0.008, 0.001), 0.0))
    add(bc.box("LabelLine2", m["iron"], (0.01, -0.014, t + 0.0025), (0.06, 0.006, 0.001), 0.0))
    # Ribbon bookmark over the front edge, and a pencil.
    add(bc.box("Ribbon", m["ribbon"], (0.06, -d / 2 - 0.02, t * 0.55), (0.016, 0.05, 0.003), 0.0))
    add(bc.box("RibbonTail", m["ribbon"], (0.06, -d / 2 - 0.044, t * 0.28), (0.016, 0.003, 0.03), 0.0))
    pencil = bc.cylinder("Pencil", m["pencil"], (0, 0, 0), 0.007, 0.15, 6)
    pencil.rotation_euler = (0, 0.3, 0.15)
    pencil.location = (0.16, 0.1, 0.012)
    add(pencil)
    return bc.join(parts, "Guestbook"), [], {}


def herb_garden(m):
    """Raised cedar planter box with dark soil; tufts grow from the soil node."""
    parts = []
    add = parts.append
    for x in (-0.5, 0.5):
        for y in (-0.15, 0.15):
            add(bc.box(f"Leg{x}{y}", m["cedar"], (x, y, 0.08), (0.07, 0.07, 0.16), 0.005))
    add(bc.box("Floor", m["cedar"], (0, 0, 0.18), (1.1, 0.4, 0.05), 0.005))
    for y in (-0.175, 0.175):
        for z in (0.27, 0.4):
            add(bc.box(f"Side{y}{z}", m["cedar"], (0, y, z), (1.1, 0.045, 0.13), 0.004))
    for x in (-0.525, 0.525):
        add(bc.box(f"End{x}", m["cedar"], (x, 0, 0.335), (0.05, 0.4, 0.26), 0.004))
    add(bc.box("RimF", m["cedar"], (0, -0.2, 0.49), (1.16, 0.06, 0.06), 0.008))
    add(bc.box("RimB", m["cedar"], (0, 0.2, 0.49), (1.16, 0.06, 0.06), 0.008))
    for x in (-0.56, 0.56):
        add(bc.box(f"RimE{x}", m["cedar"], (x, 0, 0.49), (0.06, 0.34, 0.06), 0.008))
    add(bc.box("Soil", m["soil"], (0, 0, 0.46), (1.0, 0.32, 0.05), 0.0))
    box_obj = bc.join(parts, "HerbGarden")
    # Thyme mounds, sage spikes and mint sprigs — one child node the game scales
    # from its origin at the soil surface (bare soil at stage 0, bushy at 3).
    herbs = [
        (-0.38, -0.07, 0.14, "leaf"),
        (-0.3, 0.06, 0.18, "herb"),
        (-0.42, 0.05, 0.11, "leaf"),
        (-0.13, 0.02, 0.2, "sage"),
        (-0.05, -0.08, 0.16, "sage"),
        (0.02, 0.08, 0.13, "sage"),
        (0.14, -0.03, 0.12, "mint"),
        (0.24, 0.06, 0.15, "mint"),
        (0.33, -0.07, 0.1, "mint"),
        (0.42, 0.03, 0.13, "herb"),
    ]
    tufts = []
    for i, (x, y, h, kind) in enumerate(herbs):
        tufts.append(
            bc.blob(f"Tuft{i}", m[kind], (x, y, 0.47 + h * 0.45), (0.09, 0.07, h), (0.15 * i, 0.1 * i, i))
        )
    tuft_obj = bc.join(tufts, "HerbTufts")
    bc.set_origin(tuft_obj, (0, 0, 0.47))
    return box_obj, [tuft_obj], {}


def hot_tub(m):
    """Staved cedar tub with iron bands, a stepped rim and a wood-fired stove."""
    parts = [bc.cylinder("Base", m["cedar"], (0, 0, 0.06), 0.98, 0.12, 20)]
    add = parts.append
    n = 18
    for i in range(n):
        a = i * math.tau / n
        stave = bc.box(f"Stave{i}", m["cedar"], (0, 0, 0), (0.31, 0.08, 0.68), 0.008)
        stave.rotation_euler = (0, 0, a)
        stave.location = (math.cos(a) * 0.86, math.sin(a) * 0.86, 0.46)
        add(stave)
    for z in (0.24, 0.66):
        add(bc.cylinder(f"Band{z}", m["iron"], (0, 0, z), 0.93, 0.045, 20))
    # Rim: short arc segments over the stave tops, leaving the water open.
    for i in range(10):
        a = i * math.tau / 10
        seg = bc.box(f"Rim{i}", m["cedar"], (0, 0, 0), (0.58, 0.14, 0.06), 0.01)
        seg.rotation_euler = (0, 0, a)
        seg.location = (math.cos(a) * 0.88, math.sin(a) * 0.88, 0.83)
        add(seg)
    # A bench across the inside, and the wood-fired stove at the back.
    add(bc.box("Seat", m["cedar"], (-0.42, 0, 0.6), (0.45, 0.7, 0.05), 0.005))
    add(bc.box("StoveBox", m["iron"], (0.6, 0.6, 0.55), (0.3, 0.3, 0.45), 0.01))
    add(bc.cylinder("StovePipe", m["iron"], (0.6, 0.6, 1.05), 0.05, 0.55, 10))
    add(bc.cylinder("StoveCap", m["iron"], (0.6, 0.6, 1.34), 0.08, 0.03, 10))
    tub = bc.join(parts, "HotTub")
    water = bc.cylinder("HotTubWater", m["water"], (0, 0, 0.74), 0.82, 0.02, 20)
    return tub, [water], {"TubSteam": (0, 0, 0.9)}


def barrel_sauna(m):
    """A wood-fired barrel sauna lying on cradle feet, door facing -Y."""
    parts = []
    add = parts.append
    for y in (-0.55, 0.55):
        for x in (-0.5, 0.5):
            add(bc.box(f"Foot{x}{y}", m["darkwood"], (x, y, 0.12), (0.14, 0.4, 0.24), 0.01))
    body = bc.cylinder("Barrel", m["cedar"], (0, 0, 1.0), 0.8, 1.9, 18)
    body.rotation_euler = (math.pi / 2, 0, 0)
    add(body)
    for y in (-0.6, 0.0, 0.6):
        band = bc.cylinder(f"Band{y}", m["iron"], (0, y, 1.0), 0.82, 0.05, 18)
        band.rotation_euler = (math.pi / 2, 0, 0)
        add(band)
    face = bc.cylinder("Front", m["darkwood"], (0, -0.96, 1.0), 0.78, 0.05, 18)
    face.rotation_euler = (math.pi / 2, 0, 0)
    add(face)
    back = bc.cylinder("Back", m["darkwood"], (0, 0.96, 1.0), 0.78, 0.05, 18)
    back.rotation_euler = (math.pi / 2, 0, 0)
    add(back)
    add(bc.box("Door", m["cedar"], (0, -1.0, 0.85), (0.55, 0.05, 0.95), 0.01))
    knob = bc.cylinder("Knob", m["brass"], (0.19, -1.05, 0.85), 0.035, 0.04, 10)
    knob.rotation_euler = (math.pi / 2, 0, 0)
    add(knob)
    add(bc.box("DoorFrame", m["darkwood"], (0, -0.99, 0.85), (0.65, 0.03, 1.05), 0.008))
    add(bc.box("Step", m["darkwood"], (0, -1.35, 0.14), (0.6, 0.45, 0.1), 0.01))
    for x in (-0.25, 0.25):
        add(bc.box(f"StepLeg{x}", m["darkwood"], (x, -1.35, 0.05), (0.06, 0.4, 0.1), 0.0))
    # Stove chimney poking out of the back shoulder.
    add(bc.cylinder("Chimney", m["iron"], (0.38, 0.55, 1.85), 0.06, 0.5, 10))
    add(bc.cylinder("ChimCap", m["iron"], (0.38, 0.55, 2.12), 0.09, 0.03, 10))
    return bc.join(parts, "BarrelSauna"), [], {"SaunaSmoke": (0.38, 0.55, 2.2)}


def string_lights(m):
    """A wire sagging between the porch posts, warm bulbs on little drops."""
    parts = []
    add = parts.append
    bulbs = []
    spans = ((-3.1, -0.85), (-0.85, 0.85), (0.85, 3.1))
    seg_n = 8
    k = 0
    for x0, x1 in spans:
        for i in range(seg_n):
            t0, t1 = i / seg_n, (i + 1) / seg_n
            xa, za = x0 + (x1 - x0) * t0, -0.24 * math.sin(math.pi * t0)
            xb, zb = x0 + (x1 - x0) * t1, -0.24 * math.sin(math.pi * t1)
            mx, mz = (xa + xb) / 2, (za + zb) / 2
            seg = bc.box(
                f"Wire{k}",
                m["wire"],
                (mx, 0, mz),
                (math.hypot(xb - xa, zb - za) + 0.015, 0.012, 0.012),
                0.0,
            )
            seg.rotation_euler = (0, -math.atan2(zb - za, xb - xa), 0)
            add(seg)
            k += 1
            # Every other joint gets a bulb on a short drop.
            if i % 2 == 1:
                bx, bz = xa, za
                add(bc.box(f"Drop{k}", m["wire"], (bx, 0, bz - 0.035), (0.008, 0.008, 0.06), 0.0))
                bulbs.append(bc.sphere(f"Bulb{k}", m["bulb"], (bx, 0, bz - 0.085), 0.026))
    glow = bc.join(bulbs, "BulbGlow")
    return bc.join(parts, "StringLights"), [glow], {}


def espresso_bar(m):
    """A little espresso machine with a frother pitcher and cups on top."""
    parts = [bc.box("Body", m["steel"], (0, 0.02, 0.17), (0.24, 0.3, 0.34), 0.01)]
    add = parts.append
    add(bc.box("Face", m["iron"], (0, -0.14, 0.2), (0.2, 0.02, 0.24), 0.005))
    add(bc.box("GroupHead", m["brass"], (0, -0.15, 0.13), (0.1, 0.05, 0.07), 0.005))
    add(pipe_y("Portafilter", m["iron"], -0.16, -0.27, 0, 0.11, 0.024))
    add(bc.box("DripTray", m["iron"], (0, -0.12, 0.03), (0.2, 0.16, 0.02), 0.0))
    wand = pipe_y("Wand", m["brass"], -0.04, -0.15, 0.11, 0.22, 0.008)
    wand.rotation_euler = (0.3, 0, 0)
    add(wand)
    for x in (-0.06, 0.06):
        add(bc.cylinder(f"Cup{x}", m["ceramic"], (x, 0.02, 0.4), 0.035, 0.06, 10))
    add(bc.box("Hopper", m["iron"], (0, 0.05, 0.45), (0.16, 0.16, 0.14), 0.005))
    add(bc.cylinder("Pitcher", m["steel"], (0.21, -0.02, 0.05), 0.04, 0.1, 12))
    add(bc.cylinder("Tamper", m["darkwood"], (-0.21, -0.02, 0.03), 0.03, 0.06, 10))
    return bc.join(parts, "EspressoBar"), [], {}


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
        "cedar": bc.planks_material("Cedar", "#c98d5a", "#8a5a34", "X", 0.09, 0.4),
        "darkwood": bc.planks_material("DarkWood", "#7a5033", "#4e3320", "X", 0.09, 0.35),
        "soil": bc.paint_material("Soil", "#3a2a1c", 0.95),
        "leaf": bc.paint_material("Leaf", "#4f7a3c", 0.8),
        "herb": bc.paint_material("Herb", "#7d9a52", 0.8),
        "sage": bc.paint_material("SageLeaf", "#8ba07a", 0.8),
        "mint": bc.paint_material("Mint", "#3f6b34", 0.8),
        "iron": bc.paint_material("Iron", "#2c2724", 0.55),
        "brass": bc.paint_material("Brass", "#b08a3e", 0.35),
        "steel": bc.paint_material("Steel", "#9aa0a4", 0.3),
        "ceramic": bc.paint_material("Ceramic", "#f6f1e6", 0.3),
        "page": bc.paint_material("Page", "#f0e6cc", 0.9),
        "linen": bc.paint_material("Linen", "#6b4a30", 0.85),
        "kraft": bc.paint_material("Kraft", "#a07a50", 0.9),
        "pencil": bc.paint_material("Pencil", "#e5b83a", 0.6),
        "ribbon": bc.paint_material("Ribbon", "#a8452f", 0.8),
        "wire": bc.paint_material("Wire", "#2a2422", 0.6),
        "water": water_material("TubWater"),
        "bulb": bulb_material("BulbGlow"),
    }

    builders = (guestbook, herb_garden, hot_tub, barrel_sauna, string_lights, espresso_bar)
    props, extras, markers = [], [], []
    for build in builders:
        obj, extra_parts, marks = build(m)
        props.append(obj)
        for g in extra_parts:
            g.parent = obj
            extras.append(g)
        for name, loc in marks.items():
            empty = bpy.data.objects.new(name, None)
            empty.location = loc
            bpy.context.scene.collection.objects.link(empty)
            empty.parent = obj
            markers.append(empty)

    # Spread the props out for baking, with a floor and a wall for grounded AO.
    for i, obj in enumerate(props):
        obj.location = (i * 2.8, 0.0, 0.0)
    bpy.ops.mesh.primitive_plane_add(size=30, location=(7, 0, 0))
    floor = bpy.context.active_object
    bpy.ops.mesh.primitive_plane_add(
        size=30, location=(7, 0.63, 5), rotation=(math.pi / 2, 0, 0)
    )
    wall = bpy.context.active_object

    bc.unwrap(props, density=density, margin=0.006)
    color, normal = bc.bake_atlas(
        props, args.size, args.samples, prefix="Upgrades", ao_distance=0.45
    )
    atlas = bc.atlas_material(color, normal, "UpgradesAtlas")
    for obj in props:
        bc.use_material(obj, atlas)
        obj.location = (0, 0, 0)
    for o in (floor, wall):
        bpy.data.objects.remove(o, do_unlink=True)
    # Child nodes keep their flat materials (they animate at runtime).
    keep = {"UpgradesAtlas", "TubWater", "BulbGlow", "Leaf", "Herb", "SageLeaf", "Mint"}
    for name in list(bpy.data.materials.keys()):
        if name not in keep:
            bpy.data.materials.remove(bpy.data.materials[name])

    print(f"· {bc.triangles(props + extras)} triangles")
    if args.blend:
        color.pack()
        normal.pack()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
    bc.export_glb(args.out, quality=90)


if __name__ == "__main__":
    main()

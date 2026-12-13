"""Builds public/assets/props/wildlife.glb: the ambient wildlife (loon, deer, bird).

Run with Blender 5.x:
    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_wildlife.py

Nodes: Loon (origin at the waterline, floats), Deer (origin at its feet),
DeerHead (child of Deer, pivots at the neck so it can graze), Bird (origin at
its belly) and WingL/WingR (children of Bird, pivots at the shoulders so they
flap). Every mesh shares one baked 512x512 atlas and exports Draco-compressed.
"""

import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_cabin as bc  # noqa: E402
from build_grounds import parse_args, rod, tilted_box  # noqa: E402

# Child-node pivots, in each parent's model space: the view rotates the child
# around its own origin, so the deer's head dips from the neck and a bird's
# wings flap from the shoulders.
PIVOTS = {
    "DeerHead": (0, -0.46, 1.16),
    "WingL": (0.028, -0.01, 0.035),
    "WingR": (-0.028, -0.01, 0.035),
}


def loon(m):
    """A loon sitting low on the water, facing -Y; the origin is the waterline."""
    parts = []
    add = parts.append
    # Body: dark back, white breast peeking over the waterline.
    add(bc.blob("Body", m["loon_back"], (0, 0.04, 0.09), (0.17, 0.30, 0.115)))
    add(bc.blob("Breast", m["loon_white"], (0, -0.21, 0.105), (0.115, 0.11, 0.085)))
    add(bc.blob("Tail", m["loon_back"], (0, 0.31, 0.115), (0.09, 0.11, 0.05), (0.35, 0, 0)))
    # Neck, its thin white collar band, head and the long straight bill.
    add(rod("Neck", m["loon_back"], (0, -0.24, 0.13), (0, -0.33, 0.27), 0.058, 8))
    add(rod("Collar", m["loon_white"], (0, -0.262, 0.165), (0, -0.295, 0.215), 0.062, 8))
    add(bc.blob("Head", m["loon_back"], (0, -0.35, 0.285), (0.075, 0.10, 0.07)))
    bill = bc.cone("Bill", m["bill"], (0, -0.45, 0.272), 0.014, 0.003, 0.15, 6)
    bill.rotation_euler = (math.radians(82), 0, 0)
    bill.location = (0, -0.45, 0.272)
    add(bill)
    for s in (-1, 1):
        add(bc.sphere(f"Eye{s}", m["loon_eye"], (s * 0.048, -0.385, 0.30), 0.012))
    return bc.join(parts, "Loon"), [], 0.9


def deer(m):
    """A quiet doe at the meadow edge; the head is a child that dips to graze."""
    parts = []
    add = parts.append
    add(bc.blob("Body", m["deer_coat"], (0, 0.02, 0.78), (0.24, 0.46, 0.27)))
    add(bc.blob("Belly", m["deer_cream"], (0, -0.01, 0.68), (0.20, 0.37, 0.19)))
    add(bc.blob("Tail", m["deer_cream"], (0, 0.445, 0.84), (0.06, 0.05, 0.09)))
    for sx in (-1, 1):
        for sy in (-0.26, 0.30):
            add(bc.cylinder(f"Leg{sx}{sy}", m["deer_leg"], (sx * 0.12, sy, 0.31), 0.045, 0.62, 8))
    add(rod("Neck", m["deer_coat"], (0, -0.36, 0.82), (0, -0.46, 1.16), 0.085, 8))
    body = bc.join(parts, "Deer")

    # Head parts, built around the neck pivot so a small rotation grazes.
    hx, hy, hz = PIVOTS["DeerHead"]
    head_parts = [
        bc.blob("Head", m["deer_coat"], (hx, hy - 0.06, hz + 0.06), (0.10, 0.13, 0.10)),
        bc.blob("Muzzle", m["deer_cream"], (hx, hy - 0.15, hz + 0.01), (0.055, 0.075, 0.05)),
    ]
    for s in (-1, 1):
        ear = bc.cone(f"Ear{s}", m["deer_coat"], (hx + s * 0.095, hy - 0.01, hz + 0.12), 0.045, 0.008, 0.15, 6)
        ear.rotation_euler = (0, s * 0.5, -s * 0.25)
        ear.location = (hx + s * 0.095, hy - 0.01, hz + 0.12)
        head_parts.append(ear)
    head = bc.join(head_parts, "DeerHead")
    return body, [head], 0.85


def bird(m):
    """A small songbird; the wings are children that flap from the shoulders."""
    parts = []
    add = parts.append
    add(bc.blob("Body", m["bird_back"], (0, 0, 0.015), (0.052, 0.085, 0.06)))
    add(bc.blob("Breast", m["bird_breast"], (0, -0.05, -0.008), (0.04, 0.045, 0.045)))
    add(bc.blob("Head", m["bird_back"], (0, -0.075, 0.055), (0.04, 0.048, 0.04)))
    beak = bc.cone("Beak", m["bird_beak"], (0, -0.125, 0.055), 0.009, 0.001, 0.038, 6)
    beak.rotation_euler = (math.pi / 2, 0, 0)
    beak.location = (0, -0.125, 0.055)
    add(beak)
    add(tilted_box("Tail", m["bird_back"], (0, 0.09, 0.015), (0.045, 0.10, 0.012), (-0.25, 0, 0)))
    body = bc.join(parts, "Bird")

    wings = []
    for s, name in ((1, "WingL"), (-1, "WingR")):
        px, py, pz = PIVOTS[name]
        wing = bc.join(
            [bc.blob(name, m["bird_back"], (px + s * 0.035, py, pz - 0.005), (0.045, 0.06, 0.012))],
            name,
        )
        wings.append(wing)
    return body, wings, 0.5


def main() -> None:
    args = parse_args()
    args.out = args.out.replace("grounds.glb", "wildlife.glb")
    bc.reset_scene()
    m = {
        "loon_back": bc.paint_material("LoonBack", "#2c3238", 0.55),
        "loon_white": bc.paint_material("LoonWhite", "#e9e7df", 0.6),
        "loon_eye": bc.paint_material("LoonEye", "#a8362a", 0.4),
        "bill": bc.paint_material("LoonBill", "#22201d", 0.5),
        "deer_coat": bc.paint_material("DeerCoat", "#9a6f4a", 0.85),
        "deer_cream": bc.paint_material("DeerCream", "#d9c9a8", 0.85),
        "deer_leg": bc.paint_material("DeerLeg", "#7c5837", 0.9),
        "bird_back": bc.paint_material("BirdBack", "#5a6f85", 0.7),
        "bird_breast": bc.paint_material("BirdBreast", "#b36a45", 0.75),
        "bird_beak": bc.paint_material("BirdBeak", "#2e2a26", 0.6),
    }

    builds = [loon(m), deer(m), bird(m)]
    # Lift each model so it rests on the bake floor (the loon floats at its
    # waterline, the bird's origin is its belly).
    lift = {"Loon": 0.06, "Bird": 0.16}

    # Spread the models out along X for baking, each in its own strip.
    props, children, strips = [], [], []
    x = 0.0
    for obj, kids, density in builds:
        lo = min((obj.matrix_world @ Vector(c)).x for c in obj.bound_box)
        hi = max((obj.matrix_world @ Vector(c)).x for c in obj.bound_box)
        offset = x - lo + 0.8
        for o in [obj, *kids]:
            o.location = (offset, 0.0, lift.get(obj.name, 0.0))
        strips.append((x, x + (hi - lo) + 1.6, density))
        x += (hi - lo) + 1.6
        props.append(obj)
        children.append(kids)
    everything = props + [k for kids in children for k in kids]

    def density(face, centre) -> float:
        k = next((d for a, b, d in strips if a <= centre.x < b), 1.0)
        if face.normal.z < -0.5:
            k *= 0.25  # undersides
        return k

    bpy.ops.mesh.primitive_plane_add(size=1, location=(x / 2, 0, 0))
    floor = bpy.context.active_object
    floor.scale = (x + 4, 20, 1)

    bc.unwrap(everything, density=density, margin=0.005)
    color, normal = bc.bake_atlas(everything, args.size, args.samples, prefix="Wildlife", ao_distance=0.5)
    atlas = bc.atlas_material(color, normal, "WildlifeAtlas")
    for obj in everything:
        bc.use_material(obj, atlas)
        obj.location = (0, 0, 0)
    bpy.data.objects.remove(floor, do_unlink=True)
    # Rebase child origins onto their pivots, then parent them.
    for obj, kids in zip(props, children):
        for k in kids:
            bc.set_origin(k, PIVOTS[k.name])
            k.parent = obj
    for name in list(bpy.data.materials.keys()):
        if name != "WildlifeAtlas":
            bpy.data.materials.remove(bpy.data.materials[name])

    for obj in everything:
        print(f"  {obj.name:12s} {bc.triangles([obj]):6d} triangles")
    print(f"· {bc.triangles(everything)} triangles")
    if args.blend:
        color.pack()
        normal.pack()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
    bc.export_glb(args.out, quality=90)


if __name__ == "__main__":
    main()

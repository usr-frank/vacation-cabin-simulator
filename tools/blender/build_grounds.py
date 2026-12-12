"""
Vacation Cabin Simulator — the grounds round the clearing.

Builds the outdoor props entirely from code, bakes them into ONE shared 512×512
atlas (colour with ambient occlusion multiplied in) plus a matching normal map,
and exports a single Draco-compressed GLB. Models placed once each:

    Shed           timber tool shed (board and batten, cedar shingles, a little
                   window) with a lean-to on its +X side (origin: floor centre)
      ShedDoor       the red plank door (its own node: the game glows it when in reach)
    ATV            a parked, well-used green ATV with racks (origin: ground centre)
    Mower          a push lawn mower with its grass bag
    ToolRack       a wall rack: shovel, rake, pitchfork, an axe, a crate with gloves
                   and a watering can (origin: ground centre; its back goes on the wall)
    Dock           weathered plank dock on posts, running out along -Y from its origin
                   (the top of the deck at the shore end), with mooring posts and rope
    Canoe          a red canvas canoe with thwarts, seats and a paddle (origin: the
                   waterline, centre; bow toward -Y)
    Firepit        a ring of field stones round an ash bed with charred logs
    FlatStones     a little pile of flat, smooth skipping stones on a flagstone

and small templates the game scatters as instances (origins at the base):

    LogBench       a split-log bench on two stumps (1.6 m along X)
    Fern           an arching fern
    Wildflowers    a clump of daisies, lupines and buttercups
    FallenLog      a mossy fallen log (2.1 m along Y)
    Reeds          reeds and cattails for the shallows
    ShoreRock      a rounded shore rock (origin: its centre, about 0.4 m across)

Nothing here has a screen: the shed is for tools, the ATV and mower are plain
machines, and the dock is for sitting, fishing and (one day) skipping stones.

Run on a Mac with Blender installed (from the repo root):

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_grounds.py

or with the `bpy` Python module (pip install bpy):

    python tools/blender/build_grounds.py

Options (after `--` when using the Blender binary):

    --out PATH        output .glb      (default: public/assets/props/grounds.glb)
    --size N          atlas size px    (default: 512, max 512 for props)
    --samples N       AO bake samples  (default: 48)
    --blend PATH      also save the generated .blend for hand-tweaking

Conventions (keep in sync with src/systems/layout.ts and src/engine/environment/grounds.ts):
  * metres, 1 Blender unit = 1 m
  * each model's front faces -Y in Blender (+Z in glTF/Three.js); the game turns
    and places them, so every node is exported at the origin

Shares its mesh, material and baking helpers with build_cabin.py.
Everything here is original work, MIT licensed like the rest of the repo.
"""

from __future__ import annotations

import argparse
import math
import os
import random
import sys

import bpy  # must come first: bmesh/mathutils load with it when using the bpy module
import bmesh  # noqa: I001

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_cabin as bc  # noqa: E402  (shared helpers; its main() does not run on import)
from mathutils import Vector  # noqa: E402

REPO_ROOT = bc.REPO_ROOT

# Keep in sync with SHED, LEAN_TO, DOCK and BENCH in src/systems/layout.ts.
SHED_HALF_W, SHED_HALF_D = 1.5, 1.2
LEAN_OUT = 4.3  # lean-to reaches this far along +X from the shed's centre
DOCK_LEN, DOCK_HALF_W = 8.6, 0.8
BENCH_HALF_LEN = 0.8


def parse_args() -> argparse.Namespace:
    if "--" in sys.argv:
        argv = sys.argv[sys.argv.index("--") + 1 :]
    elif os.path.basename(sys.argv[0]).lower().startswith("blender"):
        argv = []
    else:
        argv = sys.argv[1:]
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", default=os.path.join(REPO_ROOT, "public", "assets", "props", "grounds.glb"))
    p.add_argument("--size", type=int, default=512)
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--blend", default=None)
    args = p.parse_args(argv)
    if args.size > 512:
        p.error("--size must be <= 512 (props texture budget)")
    return args


# ---------------------------------------------------------------------------
# Small mesh helpers
# ---------------------------------------------------------------------------


def rod(name: str, mat, a, b, radius: float, segments: int = 6) -> bpy.types.Object:
    """A cylinder from point a to point b (handles, tubes, stems, posts)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    c = bc.cylinder(name, mat, (0, 0, 0), radius, d.length, segments)
    c.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    c.location = (a + b) / 2
    return c


def tilted_box(name: str, mat, center, size, rot, bevel: float = 0.0) -> bpy.types.Object:
    b = bc.box(name, mat, (0, 0, 0), size, bevel)
    b.rotation_euler = rot
    b.location = center
    return b


def rock(name: str, mat, center, size, seed: int, rot=(0.0, 0.0, 0.0)) -> bpy.types.Object:
    """A lumpy low-poly stone: a jittered icosphere."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    from mathutils import Euler

    r = Euler(rot, "XYZ").to_matrix()
    for v in bm.verts:
        k = 0.82 + 0.3 * rnd.random()
        p = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2] * k))
        v.co = r @ p + Vector(center)
    return bc.new_object(name, bm, mat)


def frond(name: str, mat, base, length: float, width: float, yaw: float, rise: float, droop: float) -> bpy.types.Object:
    """An arching leaf: a tapered, two-sided strip in 4 segments, rising then drooping."""
    bm = bmesh.new()
    d = Vector((math.cos(yaw), math.sin(yaw), 0))
    side = Vector((-math.sin(yaw), math.cos(yaw), 0))
    base = Vector(base)
    rows = []
    n = 4
    for i in range(n + 1):
        t = i / n
        centre = base + d * (length * t) + Vector((0, 0, rise * math.sin(t * math.pi * 0.75) - droop * t * t))
        w = width * math.sin(math.pi * min(0.95, 0.15 + t)) * (1 - 0.85 * t)
        rows.append((bm.verts.new(centre - side * w), bm.verts.new(centre + Vector((0, 0, 0.012))), bm.verts.new(centre + side * w)))
    under = [(bm.verts.new(l.co - Vector((0, 0, 0.008))), bm.verts.new(m.co - Vector((0, 0, 0.02))), bm.verts.new(r.co - Vector((0, 0, 0.008)))) for l, m, r in rows]
    for i in range(n):
        (l0, m0, r0), (l1, m1, r1) = rows[i], rows[i + 1]
        bm.faces.new((l0, l1, m1, m0))
        bm.faces.new((m0, m1, r1, r0))
        (ul0, um0, ur0), (ul1, um1, ur1) = under[i], under[i + 1]
        bm.faces.new((um0, um1, ul1, ul0))
        bm.faces.new((ur0, ur1, um1, um0))
    return bc.new_object(name, bm, mat)


# ---------------------------------------------------------------------------
# Placed models
# ---------------------------------------------------------------------------


def shed(m):
    """Board-and-batten tool shed, gable roof running along X, door on the front."""
    hw, hd, wall_h, ridge = SHED_HALF_W, SHED_HALF_D, 2.1, 2.78
    parts = []
    add = parts.append
    add(bc.box("Skids", m["post"], (0, 0, 0.06), (2 * hw + 0.12, 2 * hd + 0.12, 0.12), 0.01))
    add(bc.box("FrontBack", m["boards"], (0, 0, 0.12 + wall_h / 2), (2 * hw, 2 * hd - 0.04, wall_h), 0.0))
    for s in (-1, 1):
        add(bc.box(f"Side{s}", m["boards_y"], (s * (hw - 0.01), 0, 0.12 + wall_h / 2), (0.04, 2 * hd, wall_h), 0.0))
    # Gable ends above the walls.
    add(bc.prism_x("Gable", m["boards_y"], [(-hd, 0.12 + wall_h), (hd, 0.12 + wall_h), (0, ridge)], -hw + 0.02, hw - 0.02))
    # Battens on the front and back, corner boards in the cabin's trim green.
    for y in (-hd - 0.012, hd + 0.012):
        for k in range(8):
            x = -hw + 0.18 + k * 0.38
            if y < 0 and -0.15 < x < 0.85:  # the doorway
                continue
            add(bc.box(f"Batten{y}{k}", m["boards"], (x, y, 0.12 + wall_h / 2), (0.05, 0.025, wall_h), 0.0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            add(bc.box(f"Corner{sx}{sy}", m["trim"], (sx * (hw + 0.005), sy * (hd + 0.005), 0.12 + wall_h / 2), (0.09, 0.09, wall_h), 0.004))
    # Roof: two shingled slabs, ridge cap, fascia.
    pitch = math.atan2(ridge - 0.12 - wall_h, hd)
    slab_w = math.hypot(hd, ridge - 0.12 - wall_h) + 0.3
    for s in (-1, 1):
        cy = s * (slab_w / 2 - 0.12) * math.cos(pitch)
        cz = ridge + 0.05 - (slab_w / 2 - 0.12) * math.sin(pitch)
        add(tilted_box(f"Roof{s}", m["shingles"], (0, cy, cz), (2 * hw + 0.4, slab_w, 0.08), (-s * pitch, 0, 0)))
    add(bc.box("RidgeCap", m["trim"], (0, 0, ridge + 0.1), (2 * hw + 0.44, 0.16, 0.06), 0.01))
    # A small four-pane window left of the door.
    wx, wz = -0.78, 1.45
    add(bc.box("WindowGlass", m["glass"], (wx, -hd - 0.005, wz), (0.62, 0.02, 0.5), 0.0))
    add(bc.box("WindowFrame", m["frame"], (wx, -hd - 0.025, wz), (0.72, 0.03, 0.06), 0.004))
    add(bc.box("WindowMullion", m["frame"], (wx, -hd - 0.025, wz), (0.05, 0.03, 0.56), 0.004))
    for dz in (-0.28, 0.28):
        add(bc.box(f"WindowRail{dz}", m["frame"], (wx, -hd - 0.025, wz + dz), (0.74, 0.04, 0.06), 0.004))
    for dx in (-0.34, 0.34):
        add(bc.box(f"WindowStile{dx}", m["frame"], (wx + dx, -hd - 0.025, wz), (0.06, 0.04, 0.62), 0.004))
    add(bc.box("FlowerBox", m["trim"], (wx, -hd - 0.11, wz - 0.4), (0.7, 0.16, 0.14), 0.01))
    for i in range(5):
        add(bc.blob(f"Bloom{i}", m["flower_a" if i % 2 else "flower_b"], (wx - 0.26 + i * 0.13, -hd - 0.11, wz - 0.3), (0.07, 0.06, 0.06)))
    # Door frame (the door itself is its own node).
    add(bc.box("DoorHead", m["trim"], (0.35, -hd - 0.02, 0.12 + 1.93), (1.1, 0.05, 0.08), 0.004))
    for dx in (-0.51, 0.51):
        add(bc.box(f"DoorJamb{dx}", m["trim"], (0.35 + dx, -hd - 0.02, 0.12 + 0.95), (0.08, 0.05, 1.9), 0.004))

    # Lean-to on the +X side: a single-slope roof on two posts.
    y0, y1 = -1.45, 1.2  # its footprint along Y (three.js Z -1.2 … 1.45)
    z_in, z_out = 2.02, 1.68
    run = LEAN_OUT - hw
    slope = math.atan2(z_in - z_out, run)
    add(tilted_box("LeanRoof", m["shingles"], (hw + run / 2 + 0.05, (y0 + y1) / 2, (z_in + z_out) / 2 + 0.05), (run / math.cos(slope) + 0.25, y1 - y0 + 0.3, 0.07), (0, slope, 0)))
    add(bc.box("Ledger", m["post"], (hw + 0.07, (y0 + y1) / 2, z_in - 0.06), (0.1, y1 - y0, 0.14), 0.01))
    add(bc.box("Beam", m["post"], (LEAN_OUT - 0.12, (y0 + y1) / 2, z_out - 0.08), (0.12, y1 - y0 + 0.1, 0.14), 0.01))
    for y in (y0 + 0.12, y1 - 0.12):
        add(bc.box(f"LeanPost{y}", m["post"], (LEAN_OUT - 0.12, y, (z_out - 0.1) / 2), (0.12, 0.12, z_out - 0.1), 0.01))
        brace = tilted_box(f"Brace{y}", m["post"], (LEAN_OUT - 0.3, y, z_out - 0.3), (0.05, 0.05, 0.5), (0, -0.78, 0))
        add(brace)
    # A red fuel can and a stack of spare shingles under the lean-to, by the wall.
    add(bc.box("FuelCan", m["red"], (hw + 0.3, 0.9, 0.2), (0.18, 0.32, 0.4), 0.03))
    add(bc.box("FuelCap", m["iron"], (hw + 0.3, 0.8, 0.43), (0.05, 0.05, 0.06), 0.01))
    add(bc.box("Bundle", m["shingle_stack"], (hw + 0.35, 0.3, 0.12), (0.4, 0.5, 0.24), 0.01))
    body = bc.join(parts, "Shed")

    door_parts = [bc.box("DoorLeaf", m["door"], (0.35, -hd - 0.03, 0.12 + 0.93), (0.92, 0.05, 1.84), 0.01)]
    for z in (0.35, 1.0, 1.65):
        door_parts.append(bc.box(f"DoorBrace{z}", m["door"], (0.35, -hd - 0.065, 0.12 + z), (0.86, 0.03, 0.1), 0.006))
    door_parts.append(tilted_box("DoorZ", m["door"], (0.35, -hd - 0.065, 0.12 + 0.68), (0.08, 0.03, 0.9), (0, 0.85, 0)))
    for z in (0.35, 1.65):
        door_parts.append(bc.box(f"Hinge{z}", m["iron"], (0.08, -hd - 0.085, 0.12 + z), (0.28, 0.012, 0.05), 0.0))
    door_parts.append(bc.box("Latch", m["iron"], (0.7, -hd - 0.09, 0.12 + 1.0), (0.12, 0.03, 0.04), 0.005))
    door = bc.join(door_parts, "ShedDoor")
    return body, [door], 1.0


def wheel(name: str, m, x, y, r, w):
    tyre = bc.cylinder(f"{name}Tyre", m["tyre"], (0, 0, 0), r, w, 14)
    tyre.rotation_euler = (0, math.pi / 2, 0)
    tyre.location = (x, y, r)
    hub = bc.cylinder(f"{name}Hub", m["steel"], (0, 0, 0), r * 0.45, w + 0.02, 8)
    hub.rotation_euler = (0, math.pi / 2, 0)
    hub.location = (x, y, r)
    return [tyre, hub]


def atv(m):
    parts = []
    add = parts.append
    for x in (-0.5, 0.5):
        for y in (-0.55, 0.55):
            parts += wheel(f"W{x}{y}", m, x, y, 0.29, 0.25)
    add(bc.box("Frame", m["iron"], (0, 0, 0.36), (0.6, 1.3, 0.12), 0.02))
    add(bc.box("Body", m["green"], (0, 0.05, 0.55), (0.62, 0.9, 0.3), 0.06))
    for y in (-0.58, 0.58):
        add(bc.box(f"Fender{y}", m["green"], (0, y, 0.62), (1.18, 0.5, 0.08), 0.03))
    add(bc.box("Nose", m["green"], (0, -0.86, 0.55), (0.5, 0.22, 0.18), 0.05))
    add(bc.box("Seat", m["plastic"], (0, 0.22, 0.78), (0.36, 0.62, 0.13), 0.05))
    add(bc.box("Tank", m["green"], (0, -0.2, 0.78), (0.32, 0.32, 0.14), 0.05))
    add(rod("Column", m["iron"], (0, -0.38, 0.72), (0, -0.46, 0.98), 0.025))
    add(rod("Bars", m["iron"], (-0.36, -0.46, 1.0), (0.36, -0.46, 1.0), 0.02))
    for x in (-0.36, 0.36):
        add(rod(f"Grip{x}", m["plastic"], (x * 0.85, -0.46, 1.0), (x * 1.05, -0.46, 1.0), 0.026))
    for x in (-0.16, 0.16):
        add(bc.cylinder(f"Lamp{x}", m["frame"], (x, -0.98, 0.58), 0.045, 0.04, 8))
    # Front and rear tube racks, with a coil of rope strapped to the back one.
    for y0, y1, name in ((-0.62, -0.98, "Front"), (0.62, 1.05, "Rear")):
        for x in (-0.36, 0.36):
            add(rod(f"{name}Rail{x}", m["steel"], (x, y0, 0.72), (x, y1, 0.72), 0.018))
        for y in (y0, y1, (y0 + y1) / 2):
            add(rod(f"{name}Cross{y}", m["steel"], (-0.36, y, 0.72), (0.36, y, 0.72), 0.018))
    add(bc.cylinder("RopeCoil", m["rope"], (0, 0.82, 0.78), 0.18, 0.1, 12))
    add(bc.box("Hitch", m["iron"], (0, 0.86, 0.3), (0.06, 0.2, 0.05), 0.01))
    return bc.join(parts, "ATV"), [], 0.8


def mower(m):
    parts = []
    add = parts.append
    for x in (-0.27, 0.27):
        for y in (-0.22, 0.24):
            tyre = bc.cylinder(f"W{x}{y}", m["tyre"], (0, 0, 0), 0.09, 0.05, 10)
            tyre.rotation_euler = (0, math.pi / 2, 0)
            tyre.location = (x, y, 0.09)
            add(tyre)
    add(bc.box("Deck", m["red"], (0, 0, 0.2), (0.5, 0.58, 0.12), 0.04))
    add(bc.cylinder("Engine", m["iron"], (0, -0.02, 0.33), 0.12, 0.16, 12))
    add(bc.cylinder("EngineTop", m["red"], (0, -0.02, 0.43), 0.1, 0.05, 12))
    add(bc.sphere("PullHandle", m["plastic"], (0.1, 0.05, 0.47), 0.025))
    # Handle up and back to a cross bar.
    for x in (-0.2, 0.2):
        add(rod(f"Handle{x}", m["iron"], (x, 0.24, 0.24), (x, 0.66, 0.95), 0.014))
    add(rod("Crossbar", m["plastic"], (-0.21, 0.66, 0.95), (0.21, 0.66, 0.95), 0.022))
    add(bc.box("GrassBag", m["canvas"], (0, 0.5, 0.34), (0.38, 0.32, 0.3), 0.06))
    return bc.join(parts, "Mower"), [], 0.7


def tool_rack(m):
    parts = []
    add = parts.append
    # The rack: two rails on posts against the wall (+Y), pegs for the tools.
    for x in (-0.66, 0.66):
        add(bc.box(f"Post{x}", m["post"], (x, 0.12, 0.85), (0.08, 0.08, 1.7), 0.008))
    for z in (1.2, 1.55):
        add(bc.box(f"Rail{z}", m["handle"], (0, 0.12, z), (1.44, 0.05, 0.08), 0.008))
    tools = [("Shovel", -0.45), ("Rake", -0.12), ("Fork", 0.2)]
    for name, x in tools:
        add(rod(f"{name}Handle", m["handle"], (x, 0.02, 0.32), (x + 0.02, 0.06, 1.62), 0.017))
        add(bc.box(f"{name}Peg", m["iron"], (x + 0.02, 0.06, 1.45), (0.03, 0.1, 0.03), 0.0))
    # Shovel blade, rake head and tines, fork tines.
    add(tilted_box("ShovelBlade", m["steel"], (-0.45, 0.0, 0.2), (0.22, 0.03, 0.28), (0.12, 0, 0), 0.01))
    add(bc.box("RakeHead", m["steel"], (-0.12, 0.0, 0.3), (0.42, 0.04, 0.03), 0.0))
    for k in range(7):
        add(bc.box(f"Tine{k}", m["steel"], (-0.3 + k * 0.06, -0.01, 0.24), (0.012, 0.012, 0.11), 0.0))
    add(bc.box("ForkHead", m["steel"], (0.2, 0.0, 0.34), (0.2, 0.03, 0.03), 0.0))
    for k in range(4):
        add(bc.box(f"Prong{k}", m["steel"], (0.13 + k * 0.047, 0.0, 0.22), (0.014, 0.014, 0.24), 0.0))
    # An axe leaning on the post, a crate with gloves, a watering can.
    add(rod("AxeHandle", m["handle"], (0.5, -0.12, 0.02), (0.62, 0.06, 0.78), 0.02))
    add(tilted_box("AxeHead", m["iron"], (0.6, 0.02, 0.74), (0.04, 0.17, 0.09), (0.25, 0, 0), 0.008))
    add(bc.box("Crate", m["crate"], (0.38, -0.05, 0.14), (0.34, 0.3, 0.28), 0.01))
    add(bc.blob("Gloves", m["glove"], (0.36, -0.06, 0.3), (0.12, 0.07, 0.04)))
    add(bc.cylinder("Can", m["galv"], (-0.42, -0.14, 0.14), 0.11, 0.26, 12))
    add(rod("Spout", m["galv"], (-0.42, -0.24, 0.12), (-0.42, -0.42, 0.3), 0.015))
    add(rod("CanHandle", m["galv"], (-0.42, -0.06, 0.3), (-0.42, 0.06, 0.3), 0.012))
    return bc.join(parts, "ToolRack"), [], 0.8


def dock(m, rnd: random.Random):
    """Weathered planks over two stringers, on posts sunk into the lakebed."""
    parts = []
    add = parts.append
    k = 0
    y = -0.02
    while y > -DOCK_LEN + 0.1:
        w = 0.2
        jitter = (rnd.random() - 0.5) * 0.012
        board = bc.box(f"Board{k}", m["deck"], (0, y - w / 2, -0.025 + jitter), (2 * DOCK_HALF_W + 0.04 * (rnd.random() - 0.5), w - 0.025, 0.05), 0.006)
        board.rotation_euler = (0, (rnd.random() - 0.5) * 0.02, (rnd.random() - 0.5) * 0.015)
        add(board)
        y -= w
        k += 1
    for x in (-DOCK_HALF_W + 0.12, DOCK_HALF_W - 0.12):
        add(bc.box(f"Stringer{x}", m["post"], (x, -DOCK_LEN / 2, -0.12), (0.1, DOCK_LEN - 0.05, 0.14), 0.01))
    for y in (-0.35, -3.0, -5.7, -DOCK_LEN + 0.2):
        for x in (-DOCK_HALF_W + 0.05, DOCK_HALF_W - 0.05):
            top = 0.32 if y == -DOCK_LEN + 0.2 else -0.06
            add(bc.cylinder(f"Post{x}{y}", m["post"], (x, y, (top - 1.65) / 2), 0.085, top + 1.65, 8))
        add(bc.box(f"Cross{y}", m["post"], (0, y, -0.24), (2 * DOCK_HALF_W, 0.08, 0.12), 0.01))
    # Mooring: a cleat and a coil of rope at the end, a rope running to the canoe.
    add(bc.box("Cleat", m["iron"], (DOCK_HALF_W - 0.18, -DOCK_LEN + 1.8, 0.03), (0.06, 0.22, 0.04), 0.01))
    add(bc.cylinder("Coil", m["rope"], (-DOCK_HALF_W + 0.3, -DOCK_LEN + 0.6, 0.03), 0.16, 0.05, 12))
    add(rod("MooringRope", m["rope"], (DOCK_HALF_W - 0.15, -DOCK_LEN + 1.8, 0.04), (DOCK_HALF_W + 0.55, -DOCK_LEN + 1.6, -0.12), 0.015, 5))
    # A low step down onto the shore at the land end.
    add(bc.box("Step", m["post"], (0, 0.18, -0.12), (1.2, 0.3, 0.1), 0.01))
    return bc.join(parts, "Dock"), [], 0.9


def canoe(m):
    """A canvas canoe: lofted hull (outer and inner skins, a closed shell), thwarts, seats."""
    length, beam = 4.3, 0.42
    stations = 13
    angles = [0.0, 0.5, 0.95, 1.3, math.pi / 2]
    bm = bmesh.new()

    def ring(t: float, inset: float):
        w = beam * (1 - t * t) ** 0.55 - inset
        top = 0.2 + 0.16 * t**4 - inset * 0.3
        bottom = -0.12 * (1 - t * t) ** 0.35 + inset * 1.2
        pts = []
        for s in (-1, 1):
            order = angles if s < 0 else list(reversed(angles[:-1]))
            for a in order:
                pts.append((s * max(w, 0.0) * math.cos(a), top - (top - bottom) * math.sin(a)))
        return pts  # left gunwale … keel … right gunwale

    ys = [(-0.5 + i / (stations - 1)) * length for i in range(stations)]
    bow = bm.verts.new((0, ys[0], 0.4))
    stern = bm.verts.new((0, ys[-1], 0.4))
    outer, inner = [], []
    for i in range(1, stations - 1):
        t = 2 * ys[i] / length
        outer.append([bm.verts.new((x, ys[i], z)) for x, z in ring(abs(t), 0.0)])
        inner.append([bm.verts.new((x, ys[i], z)) for x, z in ring(abs(t), 0.025)])
    n = len(outer[0])
    for i in range(len(outer) - 1):
        for j in range(n - 1):
            bm.faces.new((outer[i][j], outer[i + 1][j], outer[i + 1][j + 1], outer[i][j + 1]))
            bm.faces.new((inner[i][j + 1], inner[i + 1][j + 1], inner[i + 1][j], inner[i][j]))
        for j in (0, n - 1):  # gunwale caps
            bm.faces.new((outer[i][j], inner[i][j], inner[i + 1][j], outer[i + 1][j]))
    for tip, r in ((bow, 0), (stern, len(outer) - 1)):
        for j in range(n - 1):
            bm.faces.new((tip, outer[r][j + 1], outer[r][j]))
            bm.faces.new((tip, inner[r][j], inner[r][j + 1]))
        for j in (0, n - 1):
            bm.faces.new((tip, outer[r][j], inner[r][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    hull = bc.new_object("Hull", bm, m["canoe"])
    parts = [hull]
    add = parts.append
    for y in (-1.2, 1.25):
        add(bc.box(f"Seat{y}", m["handle"], (0, y, 0.12), (0.5, 0.22, 0.03), 0.006))
    add(bc.box("Thwart", m["handle"], (0, 0, 0.19), (0.8, 0.06, 0.03), 0.006))
    # A paddle resting across the thwart.
    add(rod("PaddleShaft", m["handle"], (-0.55, 0.45, 0.24), (0.3, -0.2, 0.2), 0.018))
    add(tilted_box("PaddleBlade", m["handle"], (0.42, -0.3, 0.19), (0.14, 0.3, 0.015), (0, 0, 0.92), 0.006))
    obj = bc.join(parts, "Canoe")
    return obj, [], 0.9


def firepit(m, rnd: random.Random):
    parts = [bc.cylinder("Ash", m["ash"], (0, 0, 0.01), 0.62, 0.03, 14)]
    add = parts.append
    for i in range(12):
        a = i * math.tau / 12 + rnd.random() * 0.15
        add(rock(f"Stone{i}", m["stone"], (0.72 * math.cos(a), 0.72 * math.sin(a), 0.1), (0.19, 0.15, 0.13), 100 + i, (0, 0, a)))
    for i in range(7):
        a = i * math.tau / 7 + 0.3
        add(rock(f"Cap{i}", m["stone"], (0.7 * math.cos(a), 0.7 * math.sin(a), 0.24), (0.14, 0.11, 0.08), 200 + i, (0, 0, a)))
    # Charred logs leaning together, and a few coals.
    for i, a in enumerate((0.3, 2.2, 4.1)):
        add(rod(f"Charred{i}", m["char"], (0.42 * math.cos(a), 0.42 * math.sin(a), 0.05), (0.05 * math.cos(a), 0.05 * math.sin(a), 0.32), 0.055, 7))
    for i in range(6):
        add(rock(f"Coal{i}", m["char"], (0.25 * math.cos(i), 0.25 * math.sin(i * 1.7), 0.04), (0.06, 0.05, 0.035), 300 + i))
    return bc.join(parts, "Firepit"), [], 0.8


def flat_stones(m):
    parts = [rock("Flagstone", m["slate"], (0, 0, 0.03), (0.42, 0.32, 0.05), 400)]
    for i in range(7):
        a = i * 2.3
        r = 0.08 + 0.1 * (i % 3)
        parts.append(rock(f"Skipper{i}", m["slate2" if i % 2 else "slate"], (r * math.cos(a), r * math.sin(a), 0.08 + 0.022 * (i % 3)), (0.075, 0.06, 0.014), 410 + i, (0, 0.1 * (i % 2), a)))
    return bc.join(parts, "FlatStones"), [], 0.5


# ---------------------------------------------------------------------------
# Templates (scattered as instances)
# ---------------------------------------------------------------------------


def log_bench(m):
    arc = [(0.22 * math.cos(math.pi * k / 8), 0.43 - 0.17 * math.sin(math.pi * k / 8)) for k in range(9)]
    seat = bc.prism_x("SplitLog", m["bark"], arc, -BENCH_HALF_LEN, BENCH_HALF_LEN)
    top = bc.box("SeatTop", m["endgrain"], (0, 0, 0.425), (2 * BENCH_HALF_LEN, 0.42, 0.03), 0.006)
    parts = [seat, top]
    for x in (-0.55, 0.55):
        parts.append(bc.cylinder(f"Stump{x}", m["bark_z"], (x, 0, 0.17), 0.15, 0.34, 9))
    return bc.join(parts, "LogBench"), [], 0.8


def fern(m):
    parts = [bc.blob("Crown", m["fern_dark"], (0, 0, 0.05), (0.08, 0.08, 0.06))]
    for i in range(8):
        yaw = i * math.tau / 8 + (0.2 if i % 2 else 0)
        length = 0.55 if i % 2 else 0.68
        parts.append(frond(f"Frond{i}", m["fern" if i % 2 else "fern_dark"], (0, 0, 0.06), length, 0.13, yaw, 0.32, 0.38))
    return bc.join(parts, "Fern"), [], 0.6


def wildflowers(m, rnd: random.Random):
    parts = []
    kinds = ["daisy", "lupine", "buttercup", "daisy", "lupine", "daisy", "buttercup"]
    for i, kind in enumerate(kinds):
        a = i * 2.4
        r = 0.04 + 0.12 * rnd.random()
        x, y = r * math.cos(a), r * math.sin(a)
        h = 0.3 + 0.18 * rnd.random()
        tip = (x + 0.04 * math.cos(a), y + 0.04 * math.sin(a), h)
        parts.append(rod(f"Stem{i}", m["stem"], (x, y, 0), tip, 0.008, 4))
        if kind == "daisy":
            parts.append(bc.cylinder(f"Petals{i}", m["white"], tip, 0.05, 0.012, 8))
            parts.append(bc.sphere(f"Eye{i}", m["yellow"], (tip[0], tip[1], tip[2] + 0.01), 0.018))
        elif kind == "lupine":
            for k in range(4):
                parts.append(bc.blob(f"Lupine{i}{k}", m["purple"], (tip[0], tip[1], tip[2] - 0.02 + k * 0.035), (0.03 - k * 0.005, 0.03 - k * 0.005, 0.022)))
        else:
            parts.append(bc.cone(f"Cup{i}", m["yellow"], tip, 0.012, 0.035, 0.03, 6))
    for i in range(5):
        a = i * 1.3 + 0.4
        parts.append(rod(f"Blade{i}", m["stem"], (0.05 * math.cos(a), 0.05 * math.sin(a), 0), (0.16 * math.cos(a), 0.16 * math.sin(a), 0.24 + 0.06 * (i % 2)), 0.01, 3))
    return bc.join(parts, "Wildflowers"), [], 0.4


def fallen_log(m):
    body = bc.cone("Trunk", m["bark"], (0, 0, 0), 0.24, 0.2, 2.1, 10)
    body.rotation_euler = (math.pi / 2, 0, 0)
    body.location = (0, 0, 0.2)
    parts = [body]
    for y, r in ((1.051, 0.235), (-1.051, 0.195)):
        ring = bc.cylinder(f"End{y}", m["endgrain"], (0, 0, 0), r - 0.02, 0.006, 10)
        ring.rotation_euler = (math.pi / 2, 0, 0)
        ring.location = (0, y, 0.2)
        parts.append(ring)
    parts.append(rod("Stub", m["bark"], (0.12, -0.3, 0.32), (0.3, -0.42, 0.55), 0.04, 6))
    parts.append(rod("Stub2", m["bark"], (-0.15, 0.5, 0.3), (-0.32, 0.6, 0.42), 0.03, 6))
    for i, (y, x) in enumerate(((-0.6, 0.02), (0.1, -0.04), (0.65, 0.03))):
        parts.append(bc.blob(f"Moss{i}", m["moss"], (x, y, 0.38), (0.15, 0.28, 0.05)))
    return bc.join(parts, "FallenLog"), [], 0.8


def reeds(m):
    parts = []
    for i in range(7):
        a = i * 2.4
        r = 0.04 + 0.07 * (i % 3)
        x, y = r * math.cos(a), r * math.sin(a)
        h = 0.95 + 0.25 * ((i * 7) % 3) / 2
        lean = 0.12 * (1 if i % 2 else -1)
        parts.append(bc.cone(f"Reed{i}", m["reed"], (0, 0, 0), 0.018, 0.003, h, 4))
        parts[-1].location = (x, y, h / 2)
        parts[-1].rotation_euler = (lean * math.sin(a), lean * math.cos(a), 0)
    for i, (x, y, h) in enumerate(((0.05, 0.02, 1.15), (-0.06, -0.04, 1.0))):
        parts.append(rod(f"CattailStem{i}", m["reed"], (x, y, 0), (x, y, h), 0.007, 4))
        parts.append(bc.cylinder(f"Cattail{i}", m["cattail"], (x, y, h - 0.12), 0.025, 0.16, 6))
    return bc.join(parts, "Reeds"), [], 0.35


def shore_rock(m):
    return rock("ShoreRock", m["stone"], (0, 0, 0), (0.42, 0.38, 0.36), 500), [], 0.8


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> None:
    args = parse_args()
    bc.reset_scene()
    rnd = random.Random(8)
    m = {
        "boards": bc.planks_material("ShedBoards", "#8a5a36", "#5e3b22", "X", 0.19, 0.5),
        "boards_y": bc.planks_material("ShedBoardsSide", "#8a5a36", "#5e3b22", "Y", 0.19, 0.5),
        "shingles": bc.shingles_material("ShedShingles"),
        "shingle_stack": bc.planks_material("ShingleStack", "#9b7650", "#6b4c30", "Z", 0.04, 0.3),
        "door": bc.planks_material("ShedDoor", "#a3402c", "#5e2418", "X", 0.16, 0.4),
        "trim": bc.paint_material("Trim", "#3f5a45"),
        "frame": bc.paint_material("Frame", "#efe2c6", 0.5),
        "glass": bc.paint_material("Glass", "#3e4c55", 0.2),
        "post": bc.planks_material("Posts", "#6e5a45", "#4a3b2c", "Z", 0.5, 0.4),
        "deck": bc.planks_material("DockBoards", "#857868", "#5a4e41", "X", 0.08, 0.6),
        "iron": bc.paint_material("Iron", "#2c2724", 0.5),
        "steel": bc.paint_material("Steel", "#8d918f", 0.35),
        "galv": bc.paint_material("Galvanised", "#a7adb0", 0.4),
        "green": bc.paint_material("AtvGreen", "#4f6b3c", 0.45),
        "plastic": bc.paint_material("Plastic", "#2e2a26", 0.6),
        "tyre": bc.paint_material("Tyre", "#26221f", 0.9),
        "red": bc.paint_material("Red", "#a8452f", 0.45),
        "canvas": bc.paint_material("Canvas", "#7d8a6a", 0.9),
        "rope": bc.paint_material("Rope", "#c9b48a", 0.9),
        "handle": bc.planks_material("Handle", "#c49a62", "#94693f", "X", 0.03, 0.2),
        "crate": bc.planks_material("Crate", "#b98656", "#7e5332", "Z", 0.09, 0.3),
        "glove": bc.paint_material("Glove", "#c9a15a", 0.9),
        "canoe": bc.paint_material("CanoeRed", "#b5523a", 0.4),
        "stone": bc.paint_material("FieldStone", "#97918a", 0.85),
        "ash": bc.paint_material("Ash", "#57514c", 0.95),
        "char": bc.paint_material("Char", "#2b2420", 0.9),
        "slate": bc.paint_material("Slate", "#6f7378", 0.6),
        "slate2": bc.paint_material("Slate2", "#857f76", 0.6),
        "bark": bc.planks_material("Bark", "#6b4a30", "#3e2a1b", "X", 0.05, 0.8),
        "bark_z": bc.planks_material("BarkZ", "#6b4a30", "#3e2a1b", "X", 0.05, 0.8),
        "endgrain": bc.paint_material("EndGrain", "#c9a06b", 0.8),
        "moss": bc.paint_material("Moss", "#5f6b34", 0.9),
        "fern": bc.paint_material("Fern", "#6c8f3d", 0.8),
        "fern_dark": bc.paint_material("FernDark", "#4f7a3c", 0.8),
        "stem": bc.paint_material("Stem", "#5c7a3a", 0.8),
        "white": bc.paint_material("Daisy", "#f3efe4", 0.7),
        "yellow": bc.paint_material("Buttercup", "#f2c14e", 0.6),
        "purple": bc.paint_material("Lupine", "#8b6bb0", 0.7),
        "reed": bc.paint_material("Reed", "#7d8a4a", 0.8),
        "cattail": bc.paint_material("Cattail", "#5a3d27", 0.9),
        "flower_a": bc.paint_material("FlowerA", "#e0604a", 0.7),
        "flower_b": bc.paint_material("FlowerB", "#f2c14e", 0.7),
    }

    builds = [
        shed(m),
        atv(m),
        mower(m),
        tool_rack(m),
        dock(m, rnd),
        canoe(m),
        firepit(m, rnd),
        flat_stones(m),
        log_bench(m),
        fern(m),
        wildflowers(m, rnd),
        fallen_log(m),
        reeds(m),
        shore_rock(m),
    ]
    # Lift each model so it rests on the bake floor (the dock stands on its posts, the
    # canoe on its keel, the rock is centred on its origin).
    lift = {"Dock": 1.65, "Canoe": 0.12, "ShoreRock": 0.42}

    # Spread the models out along X for baking, each in its own strip, and remember
    # the strips: UV density follows how close up each model is seen.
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
    color, normal = bc.bake_atlas(everything, args.size, args.samples, prefix="Grounds", ao_distance=0.6)
    atlas = bc.atlas_material(color, normal, "GroundsAtlas")
    for obj in everything:
        bc.use_material(obj, atlas)
        obj.location = (0, 0, 0)
    bpy.data.objects.remove(floor, do_unlink=True)
    for obj, kids in zip(props, children):
        for k in kids:
            k.parent = obj
    for name in list(bpy.data.materials.keys()):
        if name != "GroundsAtlas":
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

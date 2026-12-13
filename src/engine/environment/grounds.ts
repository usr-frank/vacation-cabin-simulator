import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Vector3,
  AdditiveBlending,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ATV,
  BENCH,
  CANOE,
  DOCK,
  FALLEN_LOGS,
  FIREPIT,
  FIREPIT_BENCHES,
  LAKE_BOUNDS,
  MOWER,
  PATHS,
  SHED,
  shoreDistance,
  SKIP_STONES,
  terrainHeight,
  TOOL_RACK,
  WATER_Y,
  type Placement,
} from '../../systems/layout';
import type { PropId } from '../../systems/props';
import { loadModel } from '../assets';
import { disposeObject, type ResourceBag } from '../disposal';
import type { EnvLook } from './seasonBlend';
import { addSmoke } from './smoke';

export const GROUNDS_ASSET = 'props/grounds.glb';

/** Models placed once each (tools/blender/build_grounds.py), and where they go. */
const PLACED = {
  shed: 'Shed',
  atv: 'ATV',
  mower: 'Mower',
  rack: 'ToolRack',
  dock: 'Dock',
  canoe: 'Canoe',
  firepit: 'Firepit',
  stones: 'FlatStones',
} as const;
type Placed = keyof typeof PLACED;

/** Small models drawn many times over as instances (one draw call each). */
const TEMPLATES = {
  bench: 'LogBench',
  fern: 'Fern',
  flowers: 'Wildflowers',
  log: 'FallenLog',
  reeds: 'Reeds',
  rock: 'ShoreRock',
} as const;
type Template = keyof typeof TEMPLATES;

const SPARKS = 22;
const FLAMES = 4;
const GLOW = new Color('#ffb347');
const BLACK = new Color('#000000');

export interface GroundsView {
  /** The prop in reach (it glows softly), if any. */
  highlight: PropId | null;
  /** The firepit is burning. */
  firepitLit: boolean;
  /** 0 golden afternoon – 1 evening (the campfire shines brighter). */
  dusk: number;
  /** The canoe: moored at the dock, or out on the water carrying the player. */
  canoe: { x: number; z: number; heading: number; boarded: boolean };
  /** How fast it is moving (m/s): it leans and rocks a little more. */
  canoeSpeed: number;
}

export interface Grounds {
  /** Tap targets: the firepit, the dock and the tool shed. */
  readonly objects: Partial<Record<PropId, Object3D>>;
  readonly ready: Promise<void>;
  /** The campfire's heat (0 cold – 1 roaring), for sound. */
  readonly heat: number;
  update(time: number, dt: number, view: GroundsView): void;
  /** Ferns turn, wildflowers bloom or fade, and reeds dry with the season. */
  setLook(look: EnvLook): void;
  dispose(): void;
}

function place(obj: Object3D, p: Placement, y: number): void {
  obj.position.set(p.x, y, p.z);
  obj.rotation.set(0, p.rotation, 0);
}

/** Where each placed model goes. */
function placeModel(slot: Placed, obj: Object3D): void {
  switch (slot) {
    case 'shed':
      return place(obj, { x: SHED.x, z: SHED.z, rotation: 0 }, 0);
    case 'atv':
      return place(obj, ATV, 0);
    case 'mower':
      return place(obj, MOWER, 0);
    case 'rack':
      return place(obj, TOOL_RACK, 0);
    case 'dock':
      return place(obj, { x: DOCK.x, z: DOCK.z0, rotation: 0 }, DOCK.y);
    case 'canoe':
      return place(obj, CANOE, WATER_Y);
    case 'firepit':
      return place(obj, { x: FIREPIT.x, z: FIREPIT.z, rotation: 0 }, 0);
    case 'stones':
      return place(
        obj,
        { ...SKIP_STONES, rotation: 0.4 },
        terrainHeight(SKIP_STONES.x, SKIP_STONES.z),
      );
  }
}

/** Procedural stand-ins, shown until (or instead of) grounds.glb. Fronts face +Z. */
function standIn(slot: Placed, bag: ResourceBag): Group {
  const g = new Group();
  const m = (color: string): MeshStandardMaterial =>
    bag.track(new MeshStandardMaterial({ color, roughness: 0.85 }));
  const box = (w: number, h: number, d: number, mat: Material, x = 0, y = h / 2, z = 0): Mesh => {
    const mesh = new Mesh(bag.track(new BoxGeometry(w, h, d)), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  const wheel = (r: number, w: number, mat: Material, x: number, y: number, z: number): void => {
    const mesh = new Mesh(bag.track(new CylinderGeometry(r, r, w, 12)), mat);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
  };
  switch (slot) {
    case 'shed': {
      const timber = m('#8a5a36');
      box(2 * SHED.halfW, 2.1, 2 * SHED.halfD, timber);
      const roof = box(2 * SHED.halfW + 0.4, 0.12, 2 * SHED.halfD + 0.5, m('#5d4a3a'), 0, 2.3);
      roof.rotation.z = 0.05;
      const door = box(0.9, 1.8, 0.06, m('#a3402c'), 0.3, 0.9, SHED.halfD + 0.03);
      door.name = 'ShedDoor';
      // The lean-to: a sloped roof on two posts.
      const lean = box(2.9, 0.08, 2.8, m('#5d4a3a'), SHED.halfW + 1.4, 1.9, 0.1);
      lean.rotation.z = -0.18;
      for (const z of [-1.2, 1.35]) box(0.12, 1.65, 0.12, timber, SHED.halfW + 2.7, 0.82, z);
      break;
    }
    case 'atv': {
      const green = m('#4f6b3c');
      const tyre = m('#2a2522');
      box(0.95, 0.35, 1.55, green, 0, 0.62);
      box(0.4, 0.14, 0.6, m('#2e2a26'), 0, 0.86, -0.15);
      box(0.75, 0.05, 0.05, m('#3a3633'), 0, 1.02, 0.45);
      for (const x of [-0.5, 0.5]) for (const z of [-0.55, 0.55]) wheel(0.3, 0.26, tyre, x, 0.3, z);
      break;
    }
    case 'mower': {
      box(0.5, 0.2, 0.6, m('#a8452f'), 0, 0.22);
      box(0.22, 0.2, 0.22, m('#3a3633'), 0, 0.42);
      const handle = box(0.45, 0.04, 0.04, m('#3a3633'), 0, 0.95, -0.6);
      handle.rotation.x = 0.2;
      for (const x of [-0.27, 0.27])
        for (const z of [-0.24, 0.24]) wheel(0.09, 0.05, m('#2a2522'), x, 0.09, z);
      break;
    }
    case 'rack': {
      box(1.4, 0.06, 0.3, m('#7a5033'), 0, 1.5);
      for (let i = 0; i < 4; i++) box(0.04, 1.4, 0.04, m('#b98656'), -0.5 + i * 0.32, 0.75);
      box(0.4, 0.3, 0.3, m('#9b6d43'), 0.45, 0.15, 0.05);
      break;
    }
    case 'dock': {
      const deck = m('#8d7a62');
      const len = DOCK.z1 - DOCK.z0;
      box(2 * DOCK.halfWidth, 0.08, len, deck, 0, -0.04, len / 2);
      for (const z of [0.4, len / 2, len - 0.2]) {
        for (const x of [-DOCK.halfWidth + 0.08, DOCK.halfWidth - 0.08]) {
          box(0.14, 1.3, 0.14, m('#5e4a36'), x, -0.45, z);
        }
      }
      break;
    }
    case 'canoe': {
      // An open half-cylinder trough, lying along Z (alongside the dock).
      const red = m('#a8452f');
      red.side = DoubleSide;
      const hull = new Mesh(
        bag.track(new CylinderGeometry(0.42, 0.42, 4.3, 12, 1, true, -Math.PI / 2, Math.PI)),
        red,
      );
      hull.rotation.set(Math.PI / 2, 0, 0);
      hull.scale.set(1, 1, 0.75);
      hull.position.y = 0.2;
      g.add(hull);
      break;
    }
    case 'firepit': {
      const stone = m('#8d877d');
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const s = new Mesh(bag.track(new DodecahedronGeometry(0.2, 0)), stone);
        s.position.set(Math.cos(a) * 0.72, 0.1, Math.sin(a) * 0.72);
        s.scale.set(1, 0.7, 1);
        s.castShadow = true;
        g.add(s);
      }
      box(1.1, 0.04, 1.1, m('#3a302a'), 0, 0.02);
      for (const r of [0.5, -0.6]) {
        const log = box(0.85, 0.14, 0.14, m('#4e3a2a'), 0, 0.1);
        log.rotation.y = r;
      }
      break;
    }
    case 'stones': {
      const slate = m('#7d7a74');
      for (let i = 0; i < 6; i++) {
        const s = box(
          0.18,
          0.03,
          0.13,
          slate,
          Math.cos(i * 2.3) * 0.2,
          0.02 + (i % 3) * 0.025,
          Math.sin(i * 1.7) * 0.15,
        );
        s.rotation.y = i * 0.9;
      }
      break;
    }
  }
  return g;
}

/** Procedural stand-ins for the scattered decor. */
function standInTemplate(
  t: Template,
  bag: ResourceBag,
): { geometry: BufferGeometry; material: Material } {
  const mat = (color: string, side = false): MeshStandardMaterial => {
    const m = bag.track(new MeshStandardMaterial({ color, roughness: 0.9 }));
    if (side) m.side = DoubleSide;
    return m;
  };
  const merge = (parts: BufferGeometry[]): BufferGeometry => {
    const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
    parts.forEach((p) => p.dispose());
    if (!merged) throw new Error('Could not merge decor');
    return bag.track(merged);
  };
  switch (t) {
    case 'bench':
      return {
        geometry: bag.track(
          new CylinderGeometry(0.2, 0.2, 2 * BENCH.halfLength, 9)
            .rotateZ(Math.PI / 2)
            .translate(0, 0.3, 0),
        ),
        material: mat('#7a5033'),
      };
    case 'log':
      return {
        geometry: bag.track(
          new CylinderGeometry(0.2, 0.24, 2.1, 8).rotateX(Math.PI / 2).translate(0, 0.2, 0),
        ),
        material: mat('#6b4a30'),
      };
    case 'fern':
      return {
        geometry: merge(
          [0, 1, 2, 3, 4, 5].map((i) =>
            new PlaneGeometry(0.16, 0.7)
              .translate(0, 0.35, 0)
              .rotateX(-0.9)
              .rotateY((i * Math.PI) / 3),
          ),
        ),
        material: mat('#4f7a3c', true),
      };
    case 'flowers':
      return {
        geometry: merge(
          [0, 1, 2, 3].map((i) =>
            new ConeGeometry(0.05, 0.12, 5)
              .rotateX(Math.PI)
              .translate(Math.cos(i * 1.6) * 0.12, 0.3 + (i % 2) * 0.08, Math.sin(i * 1.6) * 0.12),
          ),
        ),
        material: mat('#e3b04b'),
      };
    case 'reeds':
      return {
        geometry: merge(
          [0, 1, 2, 3, 4].map((i) =>
            new CylinderGeometry(0.012, 0.02, 1.1 + (i % 3) * 0.2, 4)
              .translate(0, 0.55, 0)
              .rotateZ((i - 2) * 0.08)
              .translate(Math.cos(i * 2.4) * 0.1, 0, Math.sin(i * 2.4) * 0.1),
          ),
        ),
        material: mat('#7d8a4a'),
      };
    case 'rock':
      return { geometry: bag.track(new DodecahedronGeometry(0.4, 0)), material: mat('#8d877d') };
  }
}

/** Deterministic random numbers for the decor scatter. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function nearPaths(x: number, z: number, clearance: number): boolean {
  for (const { points, width } of PATHS) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (!a || !b) continue;
      const vx = b[0] - a[0];
      const vz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz)));
      if (Math.hypot(x - (a[0] + vx * t), z - (a[1] + vz * t)) < clearance + width / 2) return true;
    }
  }
  return false;
}

/** Instance transforms for each kind of decor: along the trails, the meadow and the shore. */
function decorLayout(): Record<Template, Matrix4[]> {
  const rand = seeded(2024);
  const out: Record<Template, Matrix4[]> = {
    bench: [],
    fern: [],
    flowers: [],
    log: [],
    reeds: [],
    rock: [],
  };
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const add = (
    t: Template,
    x: number,
    z: number,
    rot: number,
    scale: number,
    y = terrainHeight(x, z),
  ): void => {
    q.setFromAxisAngle(up, rot);
    out[t].push(new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(scale, scale, scale)));
  };
  const clear = (x: number, z: number): boolean =>
    !nearPaths(x, z, 0.5) &&
    shoreDistance(x, z) > 1.2 &&
    Math.hypot(x - FIREPIT.x, z - FIREPIT.z) > 3.2 &&
    !(Math.abs(x) < 5.5 && z > -18 && z < -4.5) && // the cabin and porch
    !(x > SHED.x - 2.6 && x < SHED.x + 5 && z > SHED.z - 2 && z < SHED.z + 2.6);

  for (const b of FIREPIT_BENCHES) add('bench', b.x, b.z, b.rotation, 1, 0);
  for (const l of FALLEN_LOGS) add('log', l.x, l.z, l.rotation, 1);

  // Ferns: in clumps beside the trails and at the edge of the pines.
  for (let n = 0; out.fern.length < 70 && n < 3000; n++) {
    const along = PATHS[Math.floor(rand() * PATHS.length)];
    const pts = along?.points;
    const a = pts?.[Math.floor(rand() * ((pts?.length ?? 1) - 1))];
    const nearEdge = rand() < 0.45;
    const x = nearEdge
      ? Math.cos(rand() * 6.283) * (16 + rand() * 5)
      : (a?.[0] ?? 0) + (rand() - 0.5) * 6;
    const z = nearEdge
      ? -5 + Math.sin(rand() * 6.283) * (16 + rand() * 5)
      : (a?.[1] ?? 0) + (rand() - 0.5) * 6;
    if (!clear(x, z)) continue;
    add('fern', x, z, rand() * 6.283, 0.8 + rand() * 0.6);
  }
  // Wildflowers: drifts across the meadow toward the lake.
  for (let n = 0; out.flowers.length < 90 && n < 4000; n++) {
    const cx = -6 + rand() * 16;
    const cz = 2 + rand() * 15;
    for (let k = 0; k < 4; k++) {
      const x = cx + (rand() - 0.5) * 2.2;
      const z = cz + (rand() - 0.5) * 2.2;
      if (!clear(x, z)) continue;
      add('flowers', x, z, rand() * 6.283, 0.8 + rand() * 0.5);
    }
  }
  // Reeds and rocks round the shore (reeds in the shallows, rocks just above them).
  const b = LAKE_BOUNDS;
  for (let n = 0; (out.reeds.length < 60 || out.rock.length < 34) && n < 20000; n++) {
    const x = b.minX + rand() * (b.maxX - b.minX);
    const z = b.minZ + rand() * (b.maxZ - b.minZ);
    if (Math.abs(x - DOCK.x) < 2.4 && z < DOCK.z1 + 1) continue; // keep the dock clear
    if (Math.hypot(x - SKIP_STONES.x, z - SKIP_STONES.z) < 1.5) continue;
    const s = shoreDistance(x, z);
    if (s > -0.9 && s < 0.2 && out.reeds.length < 60) {
      add(
        'reeds',
        x,
        z,
        rand() * 6.283,
        0.8 + rand() * 0.5,
        Math.max(terrainHeight(x, z), WATER_Y - 0.25),
      );
    } else if (s > 0.3 && s < 1.6 && out.rock.length < 34 && !nearPaths(x, z, 0.3)) {
      const k = 0.5 + rand() * 0.9;
      q.setFromAxisAngle(new Vector3(rand(), rand(), rand()).normalize(), rand() * Math.PI);
      out.rock.push(
        new Matrix4().compose(
          new Vector3(x, terrainHeight(x, z) + 0.06 * k, z),
          q,
          new Vector3(k, k * 0.6, k),
        ),
      );
    }
  }
  return out;
}

/**
 * The grounds round the clearing: the timber tool shed and its lean-to (ATV and lawn
 * mower parked under it, garden tools racked by the wall), the stone firepit and its
 * log benches, the dock and moored canoe, and ferns, wildflowers, fallen logs, reeds
 * and rocks along the trails and the shore. Draws grounds.glb when present, else
 * procedural stand-ins. The campfire has a flickering light, flames, sparks and smoke.
 */
export function addGrounds(scene: Scene, bag: ResourceBag): Grounds {
  const root = new Group();
  root.name = 'grounds';
  scene.add(root);
  const slots = Object.keys(PLACED) as Placed[];
  const current = {} as Record<Placed, Object3D>;
  for (const slot of slots) {
    current[slot] = standIn(slot, bag);
    placeModel(slot, current[slot]);
    root.add(current[slot]);
  }

  // Decor: one InstancedMesh per kind, rebuilt from the model's templates when loaded.
  const layout = decorLayout();
  const decor = new Group();
  decor.name = 'decor';
  root.add(decor);
  // The season's look, reapplied whenever the decor is rebuilt (the model loads late).
  let lookNow: EnvLook | undefined;
  const baseColors = new WeakMap<Material, Color>();
  const applyLook = (): void => {
    if (!lookNow) return;
    for (const child of decor.children) {
      const mesh = child as InstancedMesh;
      if (mesh.name === 'decor-flowers') mesh.visible = lookNow.flowers > 0.5;
      if (mesh.name !== 'decor-fern') continue;
      const mat = mesh.material as MeshStandardMaterial;
      const base = baseColors.get(mat) ?? mat.color.clone();
      baseColors.set(mat, base);
      mat.color.copy(base).multiply(lookNow.ferns);
    }
  };
  const buildDecor = (
    templates: Record<Template, { geometry: BufferGeometry; material: Material }>,
  ): void => {
    for (const old of [...decor.children]) {
      old.removeFromParent();
      (old as InstancedMesh).dispose();
    }
    for (const t of Object.keys(TEMPLATES) as Template[]) {
      const mats = layout[t];
      const { geometry, material } = templates[t];
      const mesh = new InstancedMesh(geometry, material, mats.length);
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = t === 'bench' || t === 'log' || t === 'rock';
      mesh.receiveShadow = true;
      mesh.name = `decor-${t}`;
      decor.add(mesh);
    }
    applyLook();
  };
  const fallbackTemplates = {} as Record<
    Template,
    { geometry: BufferGeometry; material: Material }
  >;
  for (const t of Object.keys(TEMPLATES) as Template[])
    fallbackTemplates[t] = standInTemplate(t, bag);
  buildDecor(fallbackTemplates);

  // Glow (when in reach) needs materials of their own.
  let tinted: [PropId, MeshStandardMaterial[]][] = [];
  const own = (obj: Object3D | undefined): MeshStandardMaterial[] => {
    const mats: MeshStandardMaterial[] = [];
    obj?.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const m = (mesh.material as MeshStandardMaterial).clone();
      mesh.material = m;
      mats.push(m);
    });
    return mats;
  };
  const clones: Material[] = [];
  const collect = (): void => {
    clones.forEach((c) => c.dispose());
    clones.length = 0;
    tinted = [
      ['firepit', own(current.firepit)],
      ['dock', own(current.dock)],
      ['shed', own(current.shed.getObjectByName('ShedDoor') ?? current.shed)],
      ['canoe', own(current.canoe)],
      ['stones', own(current.stones)],
    ];
    for (const [, mats] of tinted) clones.push(...mats);
  };
  collect();

  // The campfire: a warm light, licking flames, rising sparks and a little smoke.
  const fireTop = new Vector3(FIREPIT.x, 0.25, FIREPIT.z);
  const light = new PointLight('#ff9a4a', 0, 14, 1.8);
  light.position.set(FIREPIT.x, 0.9, FIREPIT.z);
  scene.add(light);
  const flameMat = bag.track(
    new MeshBasicMaterial({
      color: '#ffb14a',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  const flameGeo = bag.track(new ConeGeometry(0.16, 0.7, 7).translate(0, 0.35, 0));
  const flames: Mesh[] = [];
  for (let i = 0; i < FLAMES; i++) {
    const f = new Mesh(flameGeo, flameMat);
    const a = (i / FLAMES) * Math.PI * 2;
    f.position.set(FIREPIT.x + Math.cos(a) * 0.12, 0.12, FIREPIT.z + Math.sin(a) * 0.12);
    f.visible = false;
    flames.push(f);
    scene.add(f);
  }
  const sparkMat = bag.track(
    new MeshBasicMaterial({
      color: '#ffc46b',
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  const sparks = new InstancedMesh(bag.track(new IcosahedronGeometry(0.025, 0)), sparkMat, SPARKS);
  sparks.count = 0;
  sparks.frustumCulled = false;
  scene.add(sparks);
  const smoke = addSmoke(scene, bag);

  let heat = 0;
  const m4 = new Matrix4();
  const pos = new Vector3();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);

  const ready = loadModel(GROUNDS_ASSET).then((model) => {
    if (!model) return;
    for (const slot of slots) {
      const node = model.getObjectByName(PLACED[slot]);
      if (!node) continue;
      node.removeFromParent();
      node.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = slot !== 'stones';
      });
      placeModel(slot, node);
      root.remove(current[slot]);
      disposeObject(current[slot]);
      current[slot] = node;
      root.add(node);
    }
    const templates = { ...fallbackTemplates };
    for (const t of Object.keys(TEMPLATES) as Template[]) {
      const node = model.getObjectByName(TEMPLATES[t]);
      let mesh: Mesh | undefined;
      node?.traverse((o) => {
        if (!mesh && (o as Mesh).isMesh) mesh = o as Mesh;
      });
      if (mesh) {
        mesh.removeFromParent();
        bag.track(mesh.geometry);
        templates[t] = { geometry: mesh.geometry, material: mesh.material as Material };
      }
    }
    buildDecor(templates);
    disposeObject(model);
    collect();
    syncObjects();
  });

  const objects: Partial<Record<PropId, Object3D>> = {};
  const syncObjects = (): void => {
    objects.firepit = current.firepit;
    objects.dock = current.dock;
    objects.shed = current.shed;
    objects.stones = current.stones;
    objects.canoe = current.canoe;
  };
  syncObjects();

  return {
    objects,
    ready,
    get heat() {
      return heat;
    },
    setLook(look) {
      lookNow = look;
      applyLook();
    },
    update(time, dt, view) {
      // The fire takes a few seconds to catch, and burns down overnight.
      heat +=
        ((view.firepitLit ? 1 : 0) - heat) * (1 - Math.exp(-(view.firepitLit ? 0.8 : 0.5) * dt));
      const flicker =
        1 +
        Math.sin(time * 15.1) * 0.1 +
        Math.sin(time * 8.3 + 1.1) * 0.08 +
        Math.sin(time * 2.9) * 0.06;
      light.intensity = heat * (6 + 6 * view.dusk) * flicker;
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i];
        if (!f) continue;
        f.visible = heat > 0.05;
        const lick = 0.6 + 0.4 * Math.sin(time * (7 + i * 1.7) + i * 2.1);
        f.scale.set(1, heat * (0.6 + 0.5 * lick), 1);
        f.rotation.y = time * 0.5 + i;
      }
      flameMat.opacity = 0.75 * Math.min(1, heat * 1.5);

      // Sparks rise, drift and wink out, over and over.
      sparks.count = heat > 0.2 ? SPARKS : 0;
      for (let i = 0; i < sparks.count; i++) {
        const t = (time * 0.35 + ((i * 0.618) % 1)) % 1;
        const a = i * 2.39996 + time * 0.3;
        pos.set(
          FIREPIT.x + Math.cos(a) * (0.1 + t * 0.5),
          0.35 + t * 2.6,
          FIREPIT.z + Math.sin(a) * (0.1 + t * 0.5),
        );
        m4.compose(pos, q, one.setScalar(1 - t * 0.8));
        sparks.setMatrixAt(i, m4);
      }
      if (sparks.count) sparks.instanceMatrix.needsUpdate = true;
      smoke(time, fireTop, heat * 0.55);

      // The canoe bobs gently on its rope.
      const canoe = current.canoe;
      const afloat = view.canoe.boarded;
      // Out on the water the canoe follows the player's paddling; moored it rides its rope.
      if (afloat) canoe.position.set(view.canoe.x, canoe.position.y, view.canoe.z);
      else canoe.position.set(CANOE.x, canoe.position.y, CANOE.z);
      canoe.rotation.y = afloat ? view.canoe.heading : CANOE.rotation;
      const rock = afloat ? 0.6 + view.canoeSpeed * 0.5 : 1;
      canoe.position.y = WATER_Y + Math.sin(time * 0.9) * 0.025 * rock;
      canoe.rotation.z = Math.sin(time * 0.7 + 1) * 0.03 * rock;
      canoe.rotation.x =
        Math.sin(time * 0.55) * 0.015 * rock - (afloat ? view.canoeSpeed * 0.015 : 0);

      // Soft glow on whatever is in reach.
      const pulse = 0.18 + 0.12 * Math.sin(time * 4);
      for (const [id, mats] of tinted) {
        const glow = view.highlight === id ? pulse : 0;
        for (const m of mats) m.emissive.copy(BLACK).lerp(GLOW, glow);
      }
    },
    dispose() {
      light.removeFromParent();
      light.dispose();
      clones.forEach((c) => c.dispose());
      disposeObject(root);
      for (const f of flames) f.removeFromParent();
      disposeObject(sparks);
    },
  };
}

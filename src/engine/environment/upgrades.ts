// The Milestone 10 props: the paper guestbook on the side table (always there)
// and the Off-Grid Grit / Boutique Glamping upgrades, drawn only once owned.
// Loads props/upgrades.glb (Draco); procedural stand-ins until (or unless) it
// arrives. Pure view: it only reads the ECS.

import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import {
  COUNTER_TOP,
  FLOOR,
  HERB_GARDEN,
  HOT_TUB,
  PROPS,
  SAUNA,
  STRING_LIGHTS,
  STRING_Y,
  TABLE_TOP,
} from '../../systems/layout';
import type { PropId } from '../../systems/props';
import type { UpgradeId } from '../../systems/upgrades';
import { loadModel } from '../assets';
import { disposeObject, type ResourceBag } from '../disposal';

export const UPGRADES_ASSET = 'props/upgrades.glb';

/** Node names in upgrades.glb (tools/blender/build_upgrades.py). */
const NODES = {
  guestbook: 'Guestbook',
  garden: 'HerbGarden',
  sauna: 'BarrelSauna',
  'string-lights': 'StringLights',
  espresso: 'EspressoBar',
  'hot-tub': 'HotTub',
} as const;
type Slot = keyof typeof NODES;

/** Which upgrade each prop needs; the guestbook is always on the table. */
const GATED_BY: Record<Slot, UpgradeId | null> = {
  guestbook: null,
  garden: 'herb-garden',
  sauna: 'sauna',
  'string-lights': 'string-lights',
  espresso: 'espresso-bar',
  'hot-tub': 'hot-tub',
};

const PUFFS_PER_EMITTER = 11;
const GLOW = new Color('#ffb347');
const BLACK = new Color('#000000');

/** What the upgrade props show this frame (read from the ECS by the game view). */
export interface UpgradesView {
  /** Owned upgrades (only these props are drawn). */
  owned: readonly UpgradeId[];
  /** Herb bushiness 0–3 (the tufts grow with it). */
  gardenStage: number;
  /** 0 afternoon – 1 settled evening (the string lights come on). */
  dusk: number;
  /** The prop in reach (it glows softly), if any. */
  highlight: PropId | null;
}

export interface Upgrades {
  /** Tap targets for the props drawn here. */
  readonly objects: Partial<Record<PropId, Object3D>>;
  /** Resolves once upgrades.glb has replaced the stand-ins (or is absent). */
  readonly ready: Promise<void>;
  update(time: number, view: UpgradesView): void;
  dispose(): void;
}

/** Procedural stand-ins, shown until (or instead of) upgrades.glb. */
function standIn(slot: Slot, bag: ResourceBag): Group {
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
  const cyl = (r: number, h: number, mat: Material, x = 0, y = h / 2, z = 0, seg = 16): Mesh => {
    const mesh = new Mesh(bag.track(new CylinderGeometry(r, r, h, seg)), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  switch (slot) {
    case 'guestbook': {
      box(0.24, 0.05, 0.3, m('#6b4a30'), 0, 0.025);
      box(0.22, 0.036, 0.28, m('#f0e6cc'), 0.006, 0.026);
      box(0.014, 0.003, 0.06, m('#a8452f'), 0.06, 0.052, 0.17);
      break;
    }
    case 'garden': {
      const cedar = m('#8a5a34');
      box(1.1, 0.3, 0.4, cedar, 0, 0.33);
      box(1.16, 0.06, 0.5, m('#9b6d43'), 0, 0.49);
      box(1.0, 0.05, 0.32, m('#3a2a1c'), 0, 0.46);
      for (const x of [-0.5, 0.5])
        for (const z of [-0.15, 0.15]) box(0.07, 0.16, 0.07, cedar, x, 0.08, z);
      const tufts = new Group();
      tufts.name = 'HerbTufts';
      tufts.position.y = 0.47; // grows up from the soil
      const greens = ['#4f7a3c', '#7d9a52', '#8ba07a', '#3f6b34'];
      for (let i = 0; i < 8; i++) {
        const tuft = new Mesh(
          bag.track(new IcosahedronGeometry(0.055 + (i % 3) * 0.012, 0)),
          m(greens[i % greens.length] ?? '#4f7a3c'),
        );
        tuft.position.set(-0.4 + i * 0.11, 0.05 + (i % 3) * 0.02, (((i * 7) % 3) - 1) * 0.08);
        tuft.scale.set(1, 1.3 + (i % 3) * 0.4, 1);
        tuft.castShadow = true;
        tufts.add(tuft);
      }
      g.add(tufts);
      break;
    }
    case 'sauna': {
      const cedar = m('#8a5a34');
      const barrel = cyl(0.8, 1.9, cedar, 0, 1.0, 0, 18);
      barrel.rotation.x = Math.PI / 2;
      for (const z of [-0.6, 0, 0.6]) {
        const band = cyl(0.82, 0.05, m('#2c2724'), 0, 1.0, z, 18);
        band.rotation.x = Math.PI / 2;
      }
      const face = cyl(0.78, 0.05, m('#5e3f27'), 0, 1.0, 0.96, 18);
      face.rotation.x = Math.PI / 2;
      box(0.55, 0.95, 0.05, cedar, 0, 0.85, 1.0);
      box(0.6, 0.1, 0.45, m('#5e3f27'), 0, 0.14, 1.35);
      for (const z of [-0.55, 0.55])
        for (const x of [-0.5, 0.5]) box(0.14, 0.24, 0.4, m('#5e3f27'), x, 0.12, z);
      cyl(0.06, 0.5, m('#2c2724'), -0.38, 1.85, -0.55, 10);
      break;
    }
    case 'string-lights': {
      // A sagging wire with warm bulbs, matching the Blender layout.
      const wire = m('#2a2422');
      const bulbMat = bag.track(
        new MeshStandardMaterial({
          color: '#e8d9b8',
          roughness: 0.3,
          emissive: new Color('#ffbe6b'),
          emissiveIntensity: 0,
        }),
      );
      const bulbs = new Group();
      bulbs.name = 'BulbGlow';
      const spans: [number, number][] = [
        [-3.1, -0.85],
        [-0.85, 0.85],
        [0.85, 3.1],
      ];
      for (const [x0, x1] of spans) {
        const n = 8;
        for (let i = 0; i < n; i++) {
          const [t0, t1] = [i / n, (i + 1) / n];
          const xa = x0 + (x1 - x0) * t0;
          const xb = x0 + (x1 - x0) * t1;
          const za = -0.24 * Math.sin(Math.PI * t0);
          const zb = -0.24 * Math.sin(Math.PI * t1);
          const len = Math.hypot(xb - xa, zb - za) + 0.015;
          const seg = box(len, 0.012, 0.012, wire, (xa + xb) / 2, (za + zb) / 2, 0);
          seg.rotation.z = Math.atan2(zb - za, xb - xa);
          if (i % 2 === 1) {
            box(0.008, 0.06, 0.008, wire, xa, za - 0.035);
            const bulb = new Mesh(bag.track(new SphereGeometry(0.026, 8, 6)), bulbMat);
            bulb.position.set(xa, za - 0.085, 0);
            bulbs.add(bulb);
          }
        }
      }
      g.add(bulbs);
      break;
    }
    case 'espresso': {
      box(0.24, 0.34, 0.3, m('#9aa0a4'), 0, 0.17);
      box(0.2, 0.24, 0.02, m('#2c2724'), 0, 0.2, 0.16);
      box(0.1, 0.07, 0.05, m('#b08a3e'), 0, 0.13, 0.17);
      box(0.2, 0.02, 0.16, m('#2c2724'), 0, 0.03, 0.14);
      box(0.16, 0.14, 0.16, m('#2c2724'), 0, 0.45, -0.05);
      cyl(0.035, 0.06, m('#f6f1e6'), -0.06, 0.4, -0.02, 10);
      cyl(0.035, 0.06, m('#f6f1e6'), 0.06, 0.4, -0.02, 10);
      cyl(0.04, 0.1, m('#9aa0a4'), 0.21, 0.05, 0.02, 12);
      break;
    }
    case 'hot-tub': {
      const cedar = m('#8a5a34');
      cyl(0.9, 0.72, cedar, 0, 0.42, 0, 18);
      for (const y of [0.24, 0.66]) cyl(0.93, 0.045, m('#2c2724'), 0, y, 0, 18);
      cyl(0.95, 0.06, cedar, 0, 0.83, 0, 18);
      const water = cyl(0.82, 0.02, m('#5f8a96'), 0, 0.74, 0, 18);
      water.name = 'HotTubWater';
      box(0.3, 0.45, 0.3, m('#2c2724'), -0.6, 0.55, -0.6);
      cyl(0.05, 0.55, m('#2c2724'), -0.6, 1.05, -0.6, 10);
      break;
    }
  }
  return g;
}

/** Where each prop stands (all authored at their base origin). */
function placeProp(slot: Slot, obj: Object3D): void {
  switch (slot) {
    case 'guestbook':
      obj.position.set(PROPS.guestbook.x, FLOOR + TABLE_TOP, PROPS.guestbook.z);
      obj.rotation.y = PROPS.guestbook.rotation;
      return;
    case 'espresso':
      obj.position.set(PROPS.espresso.x, FLOOR + COUNTER_TOP, PROPS.espresso.z);
      obj.rotation.y = PROPS.espresso.rotation;
      return;
    case 'garden':
      obj.position.set(HERB_GARDEN.x, 0, HERB_GARDEN.z);
      obj.rotation.y = HERB_GARDEN.rotation;
      return;
    case 'sauna':
      obj.position.set(SAUNA.x, 0, SAUNA.z);
      obj.rotation.y = SAUNA.rotation;
      return;
    case 'string-lights':
      obj.position.set(STRING_LIGHTS.x, STRING_Y, STRING_LIGHTS.z);
      obj.rotation.y = STRING_LIGHTS.rotation;
      return;
    case 'hot-tub':
      obj.position.set(HOT_TUB.x, 0, HOT_TUB.z);
      obj.rotation.y = HOT_TUB.rotation;
      return;
  }
}

/**
 * The guestbook and the upgrade props. Gated props appear (drawn and tappable)
 * only while owned — a plain cabin shows nothing modern. The herb tufts grow
 * with the garden stage, the tub steams, and the string lights come on at dusk.
 */
export function addUpgrades(scene: Scene, bag: ResourceBag): Upgrades {
  const root = new Group();
  root.name = 'upgrades';
  scene.add(root);

  const slots = Object.keys(NODES) as Slot[];
  const current = {} as Record<Slot, Object3D>;
  for (const slot of slots) {
    current[slot] = standIn(slot, bag);
    placeProp(slot, current[slot]);
    current[slot].visible = slot === 'guestbook';
    root.add(current[slot]);
  }

  // Per-prop materials (cloned) so one prop can glow alone, plus the runtime
  // references: the herb tufts, the tub's water and the string-light bulbs.
  let tinted: [Slot, MeshStandardMaterial[]][] = [];
  let bulbMats: MeshStandardMaterial[] = [];
  let tufts: Object3D | undefined;
  let water: MeshStandardMaterial | undefined;
  const clones: Material[] = [];
  // Soft vapour emitters: steam off the tub, smoke off the sauna chimney.
  const emitters: { slot: Slot; origin: Vector3; rise: number }[] = [
    { slot: 'hot-tub', origin: new Vector3(HOT_TUB.x, 0.9, HOT_TUB.z), rise: 0.85 },
    { slot: 'sauna', origin: new Vector3(SAUNA.x + 0.4, 2.2, SAUNA.z - 0.5), rise: 1.5 },
  ];
  const collect = (): void => {
    clones.forEach((c) => c.dispose());
    clones.length = 0;
    tinted = [];
    bulbMats = [];
    water = undefined;
    tufts = current.garden.getObjectByName('HerbTufts');
    for (const slot of slots) {
      const mats: MeshStandardMaterial[] = [];
      current[slot].traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const own = (mesh.material as MeshStandardMaterial).clone();
        clones.push(own);
        mesh.material = own;
        mats.push(own);
        if (mesh.name === 'HotTubWater' || own.name === 'TubWater') {
          water = own;
          water.emissive.set('#20323a');
        }
        if (mesh.name === 'BulbGlow' || own.name === 'BulbGlow') bulbMats.push(own);
      });
      tinted.push([slot, mats]);
    }
    root.updateMatrixWorld(true);
    const marks: [number, string][] = [
      [0, 'TubSteam'],
      [1, 'SaunaSmoke'],
    ];
    for (const [i, name] of marks) {
      const emitter = emitters[i];
      if (!emitter) continue;
      const mark = current[emitter.slot].getObjectByName(name);
      if (mark) mark.getWorldPosition(emitter.origin);
    }
  };
  collect();

  // Vapour puffs rising off the water and the sauna chimney.
  const steamMat = bag.track(
    new MeshBasicMaterial({ color: '#f4efe6', transparent: true, opacity: 0, depthWrite: false }),
  );
  const steam = new InstancedMesh(
    bag.track(new IcosahedronGeometry(0.05, 0)),
    steamMat,
    emitters.length * PUFFS_PER_EMITTER,
  );
  steam.frustumCulled = false;
  steam.count = 0;
  scene.add(steam);

  const m4 = new Matrix4();
  const pos = new Vector3();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);

  const ready = loadModel(UPGRADES_ASSET).then((model) => {
    if (!model) return;
    for (const slot of slots) {
      const node = model.getObjectByName(NODES[slot]);
      if (!node) continue;
      node.removeFromParent();
      node.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
      });
      placeProp(slot, node);
      node.visible = current[slot].visible;
      root.remove(current[slot]);
      disposeObject(current[slot]);
      current[slot] = node;
      root.add(node);
    }
    disposeObject(model);
    collect();
    syncObjects();
  });

  const objects: Partial<Record<PropId, Object3D>> = {};
  const syncObjects = (): void => {
    for (const slot of slots) objects[slot] = current[slot];
  };
  syncObjects();

  let ownedNow: readonly UpgradeId[] = [];
  return {
    objects,
    ready,
    update(time, view) {
      if (view.owned !== ownedNow) {
        ownedNow = view.owned;
        for (const slot of slots) {
          const gate = GATED_BY[slot];
          current[slot].visible = gate === null || view.owned.includes(gate);
        }
      }

      // The herbs grow from the soil with the garden stage.
      if (tufts) {
        const s = 0.15 + 0.85 * Math.min(1, view.gardenStage / 3);
        tufts.scale.set(0.6 + 0.4 * s, s, 0.6 + 0.4 * s);
      }

      // String lights come on as evening settles (a hint of warmth by day).
      const lit = view.dusk * (1.5 + 0.12 * Math.sin(time * 2.2));
      for (const mat of bulbMats) mat.emissiveIntensity = lit;
      if (water) water.emissiveIntensity = 0.45 + 0.1 * Math.sin(time * 1.3);

      // Vapour curls off the tub and the sauna chimney while owned.
      let n = 0;
      for (const e of emitters) {
        if (!current[e.slot].visible) continue;
        for (let i = 0; i < PUFFS_PER_EMITTER; i++) {
          const t = (time * 0.3 + i / PUFFS_PER_EMITTER) % 1;
          pos.set(
            e.origin.x + Math.sin(time * 1.1 + i * 2.1) * 0.12 * (1 + t),
            e.origin.y + t * e.rise,
            e.origin.z + Math.cos(time * 0.9 + i * 1.6) * 0.12 * (1 + t),
          );
          m4.compose(pos, q.identity(), one.setScalar((0.7 + t * 2.4) * (1 - t * 0.55)));
          steam.setMatrixAt(n++, m4);
        }
      }
      steam.count = n;
      steamMat.opacity = n ? 0.34 : 0;
      if (n) steam.instanceMatrix.needsUpdate = true;

      // Gentle glow on the prop in reach (bulbs keep their own emissive).
      const pulse = 0.12 + 0.07 * Math.sin(time * 3);
      for (const [slot, mats] of tinted) {
        if (!current[slot].visible) continue;
        const glow = view.highlight === slot ? pulse : 0;
        for (const mat of mats) {
          if (mat === water || bulbMats.includes(mat)) continue;
          mat.emissive.copy(BLACK).lerp(GLOW, glow);
        }
      }
    },
    dispose() {
      clones.forEach((c) => c.dispose());
      disposeObject(steam);
      disposeObject(root);
    },
  };
}

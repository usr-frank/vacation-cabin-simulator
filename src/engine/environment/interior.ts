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
  PointLight,
  Quaternion,
  Vector3,
  type Material,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import { seededRandom } from '../../ecs/components';
import type { RadioStation } from '../../systems/interior';
import { CABIN, CALENDAR_Y, COUNTER_TOP, DRESSER_TOP, FLOOR, PROPS } from '../../systems/layout';
import type { PropId } from '../../systems/props';
import { loadModel } from '../assets';
import { disposeObject, type ResourceBag } from '../disposal';

export const INTERIOR_ASSET = 'props/interior.glb';

/** Node names in interior.glb (tools/blender/build_interior_props.py). */
const NODES = {
  stove: 'Woodstove',
  skillet: 'Skillet',
  coffee: 'CoffeeStation',
  broom: 'Broom',
  rug: 'RagRug',
  calendar: 'Calendar',
  binder: 'WelcomeBinder',
  radio: 'Radio',
} as const;
type Slot = keyof typeof NODES;

const STEAM_PUFFS = 10;
const SIZZLE_PUFFS = 8;
/** The skillet sits on the stovetop: its centre, stove-local (Blender SKILLET, Y-up). */
const SKILLET_AT = new Vector3(-0.1, 0.735, 0.08);
const NEEDLES = 70;
const FIRE = '#ff8a3d';
const DIAL = '#ffc46b';
/** A record turns at 33⅓ rpm. */
const RECORD_SPIN = (33.3 / 60) * Math.PI * 2;

/** What the props show this frame (read from the ECS by the game view). */
export interface InteriorView {
  /** Fire 0 (cold) – 1 (roaring). */
  heat: number;
  /** Seconds of coffee steam left. */
  steam: number;
  /** Floor dust 0–1. */
  dust: number;
  /** Seconds of skillet sizzle (and steam) left. */
  sizzle: number;
  /** What the radio plays: its dial glows when on, and a record spins. */
  radio: RadioStation;
  /** 0 (player outside) – 1 (inside). */
  indoors: number;
}

export interface Interior {
  /** Tap targets for the props drawn here. */
  readonly objects: Partial<Record<PropId, Object3D>>;
  /** Resolves once interior.glb has replaced the stand-ins (or is absent). */
  readonly ready: Promise<void>;
  update(time: number, view: InteriorView, highlight: PropId | null): void;
  dispose(): void;
}

/** Procedural stand-ins, shown until (or instead of) interior.glb. */
function standIn(slot: Slot, bag: ResourceBag): Group {
  const g = new Group();
  const m = (color: string): MeshStandardMaterial =>
    bag.track(new MeshStandardMaterial({ color, roughness: 0.8 }));
  const add = (w: number, h: number, d: number, mat: Material, x = 0, y = h / 2, z = 0): Mesh => {
    const mesh = new Mesh(bag.track(new BoxGeometry(w, h, d)), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  switch (slot) {
    case 'stove': {
      const iron = m('#2c2724');
      add(0.92, 0.04, 0.9, m('#8f877b'), 0, 0.02, -0.05);
      add(0.56, 0.62, 0.46, iron, 0, 0.42, -0.02);
      add(0.15, 1.2, 0.15, iron, 0, 1.3, -0.12);
      const glow = add(0.28, 0.2, 0.01, m('#2a120a'), 0, 0.43, 0.24);
      glow.name = 'FireGlow';
      break;
    }
    case 'skillet': {
      const iron = m('#2c2724');
      const pan = new Mesh(bag.track(new CylinderGeometry(0.13, 0.12, 0.05, 16)), iron);
      pan.position.set(SKILLET_AT.x, SKILLET_AT.y + 0.025, SKILLET_AT.z);
      g.add(pan);
      add(0.17, 0.02, 0.032, iron, SKILLET_AT.x - 0.21, SKILLET_AT.y + 0.045, SKILLET_AT.z);
      const food = new Mesh(bag.track(new CylinderGeometry(0.1, 0.1, 0.02, 12)), m('#d9a441'));
      food.position.set(SKILLET_AT.x, SKILLET_AT.y + 0.045, SKILLET_AT.z);
      g.add(food);
      break;
    }
    case 'coffee':
      add(1.12, 0.86, 0.58, m('#d4a673'));
      add(1.2, 0.05, 0.66, m('#b98656'), 0, 0.885);
      add(0.13, 0.22, 0.13, m('#f6f1e6'), 0.12, 1.02, 0.04);
      break;
    case 'broom':
      add(0.03, 1.3, 0.03, m('#b98656'), 0, 0.8);
      add(0.26, 0.3, 0.09, m('#c9a15a'), 0, 0.15);
      break;
    case 'rug': {
      const rug = new Mesh(bag.track(new CylinderGeometry(1, 1, 0.012, 28)), m('#a8452f'));
      rug.scale.set(1.1, 1, 0.75);
      rug.position.y = 0.006;
      rug.receiveShadow = true;
      g.add(rug);
      break;
    }
    case 'calendar':
      add(0.42, 0.58, 0.012, m('#a07a50'), 0, 0, 0.006);
      add(0.38, 0.44, 0.006, m('#f4ead2'), 0, -0.04, 0.015);
      break;
    case 'radio': {
      add(0.46, 0.24, 0.27, m('#7a4a2a'));
      add(0.22, 0.15, 0.01, m('#c9b48a'), -0.09, 0.125, 0.14);
      const dial = add(0.13, 0.045, 0.01, m('#d9c49a'), 0.12, 0.16, 0.14);
      dial.name = 'DialGlow';
      const disc = new Mesh(bag.track(new CylinderGeometry(0.095, 0.095, 0.006, 20)), m('#151214'));
      disc.name = 'RadioRecord';
      disc.position.set(-0.05, 0.25, 0);
      g.add(disc);
      break;
    }
    case 'binder':
      add(0.27, 0.055, 0.34, m('#a8452f'), 0, 0.028);
      add(0.14, 0.004, 0.1, m('#a07a50'), 0.01, 0.052, -0.02);
      break;
  }
  return g;
}

/** Where each prop stands (the calendar hangs on the back wall; the skillet is on the stove). */
function placeProp(slot: Slot, obj: Object3D): void {
  const p = PROPS[slot === 'skillet' ? 'stove' : slot];
  const y =
    slot === 'calendar'
      ? CALENDAR_Y
      : slot === 'binder'
        ? FLOOR + COUNTER_TOP
        : slot === 'radio'
          ? FLOOR + DRESSER_TOP
          : FLOOR;
  obj.position.set(p.x, y, p.z);
  obj.rotation.set(0, p.rotation, 0);
}

export function addInterior(scene: Scene, bag: ResourceBag): Interior {
  const root = new Group();
  root.name = 'interior';
  scene.add(root);

  const slots = Object.keys(NODES) as Slot[];
  const current = {} as Record<Slot, Object3D>;
  for (const slot of slots) {
    current[slot] = standIn(slot, bag);
    placeProp(slot, current[slot]);
    root.add(current[slot]);
  }

  /** Per-prop materials (cloned from the shared atlas) so one prop can glow alone. */
  let tinted = new Map<Slot, MeshStandardMaterial[]>();
  let fireGlow: MeshStandardMaterial | undefined;
  let dialGlow: MeshStandardMaterial | undefined;
  let record: Object3D | undefined;
  const fireOrigin = new Vector3();
  const steamOrigin = new Vector3();
  const sizzleOrigin = new Vector3();
  const clones: Material[] = [];

  const collect = (): void => {
    tinted = new Map();
    fireGlow = undefined;
    dialGlow = undefined;
    record = current.radio.getObjectByName('RadioRecord');
    for (const slot of slots) {
      const mats: MeshStandardMaterial[] = [];
      current[slot].traverse((obj) => {
        const mesh = obj as Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as MeshStandardMaterial;
        if (mesh.name === 'FireGlow' || mat.name === 'FireGlow') {
          fireGlow = mat;
          mat.emissive = new Color(FIRE);
          return;
        }
        if (mesh.name === 'DialGlow' || mat.name === 'DialGlow') {
          dialGlow = mat;
          mat.emissive = new Color(DIAL);
          return;
        }
        if (slot !== 'rug') {
          const own = mat.clone();
          clones.push(own);
          mesh.material = own;
          mats.push(own);
        }
      });
      tinted.set(slot, mats);
    }
    root.updateMatrixWorld(true);
    const stove = current.stove;
    const fo = stove.getObjectByName('FireOrigin');
    if (fo) fo.getWorldPosition(fireOrigin);
    else fireOrigin.copy(stove.localToWorld(new Vector3(0, 0.5, 0.35)));
    const so = current.coffee.getObjectByName('SteamOrigin');
    if (so) so.getWorldPosition(steamOrigin);
    else steamOrigin.copy(current.coffee.localToWorld(new Vector3(0.12, 1.18, 0.04)));
    const zo = current.skillet.getObjectByName('SizzleOrigin');
    if (zo) zo.getWorldPosition(sizzleOrigin);
    else sizzleOrigin.copy(current.skillet.localToWorld(SKILLET_AT.clone().setY(0.815)));
  };
  collect();

  // The fire's warm light: no shadows (cheap), sized by the heat.
  const fireLight = new PointLight(FIRE, 0, 6.5, 1.5);
  scene.add(fireLight);

  // Coffee steam: a few soft puffs rising from the pour-over.
  const steamMat = bag.track(
    new MeshBasicMaterial({ color: '#f7f1e8', transparent: true, opacity: 0, depthWrite: false }),
  );
  const steam = new InstancedMesh(
    bag.track(new IcosahedronGeometry(0.035, 0)),
    steamMat,
    STEAM_PUFFS,
  );
  steam.frustumCulled = false;
  steam.count = 0;
  scene.add(steam);

  // Skillet steam: quicker, wider puffs while a meal sizzles.
  const sizzleMat = bag.track(
    new MeshBasicMaterial({ color: '#fbf6ee', transparent: true, opacity: 0, depthWrite: false }),
  );
  const sizzle = new InstancedMesh(
    bag.track(new IcosahedronGeometry(0.04, 0)),
    sizzleMat,
    SIZZLE_PUFFS,
  );
  sizzle.frustumCulled = false;
  sizzle.count = 0;
  scene.add(sizzle);

  // Pine needles and dust flecks on the floorboards (count follows the dust level).
  const needles = new InstancedMesh(
    bag.track(new BoxGeometry(0.1, 0.006, 0.014)),
    bag.track(new MeshStandardMaterial({ color: '#a8622e', roughness: 0.9 })),
    NEEDLES,
  );
  const rand = seededRandom(77);
  const m = new Matrix4();
  const q = new Quaternion();
  const pos = new Vector3();
  const one = new Vector3(1, 1, 1);
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < NEEDLES; i++) {
    // Mostly tracked in by the door and around the rug.
    const nearDoor = i % 3 !== 0;
    pos.set(
      CABIN.x + (rand() - 0.5) * (nearDoor ? 2.2 : 3.8),
      FLOOR + 0.004,
      CABIN.z + (nearDoor ? 1.4 + rand() * 1.8 : -1.8 + rand() * 3.6),
    );
    q.setFromAxisAngle(up, rand() * Math.PI);
    m.compose(pos, q, one.setScalar(0.7 + rand() * 0.6));
    needles.setMatrixAt(i, m);
  }
  needles.receiveShadow = true;
  needles.count = 0;
  scene.add(needles);

  const highlightColor = new Color('#ffb347');
  const black = new Color('#000000');

  const ready = loadModel(INTERIOR_ASSET).then((model) => {
    if (!model) return;
    for (const slot of slots) {
      const node = model.getObjectByName(NODES[slot]);
      if (!node) continue;
      node.removeFromParent();
      node.traverse((obj) => {
        const mesh = obj as Mesh;
        if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = slot !== 'calendar';
      });
      placeProp(slot, node);
      root.remove(current[slot]);
      current[slot] = node;
      root.add(node);
    }
    disposeObject(model); // whatever is left (nothing, normally)
    collect();
  });

  const objects: Partial<Record<PropId, Object3D>> = {};
  /** Every slot except the rug (it is only floor) is something to tap. */
  const syncObjects = (): void => {
    for (const slot of slots) if (slot !== 'rug') objects[slot] = current[slot];
  };
  syncObjects();
  void ready.then(syncObjects);

  return {
    objects,
    ready,
    update(time, view, highlight) {
      // Fire: flickering light and stove window, both following the heat.
      const flicker =
        1 +
        Math.sin(time * 17.3) * 0.08 +
        Math.sin(time * 9.1 + 0.7) * 0.06 +
        Math.sin(time * 3.3) * 0.05;
      const indoorScale = 0.3 + 0.7 * view.indoors;
      fireLight.position.copy(fireOrigin);
      fireLight.intensity = view.heat * 7 * flicker * indoorScale;
      if (fireGlow) fireGlow.emissiveIntensity = 0.15 + view.heat * 3.2 * flicker;

      // Steam rises for a while after brewing.
      const amount = Math.min(1, view.steam / 4);
      steam.count = amount > 0 ? STEAM_PUFFS : 0;
      steamMat.opacity = 0.42 * amount;
      for (let i = 0; i < steam.count; i++) {
        const t = (time * 0.45 + i / STEAM_PUFFS) % 1;
        pos.set(
          steamOrigin.x + Math.sin(time * 1.3 + i * 2.4) * 0.03 * (1 + t * 2),
          steamOrigin.y + t * 0.5,
          steamOrigin.z + Math.cos(time * 1.1 + i * 1.7) * 0.03 * (1 + t * 2),
        );
        m.compose(pos, q.identity(), one.setScalar((0.6 + t * 1.8) * (1 - t * 0.6)));
        steam.setMatrixAt(i, m);
      }
      if (steam.count) steam.instanceMatrix.needsUpdate = true;

      // The skillet steams while it sizzles, fading over the last few seconds.
      const cooking = Math.min(1, view.sizzle / 3);
      sizzle.count = cooking > 0 ? SIZZLE_PUFFS : 0;
      sizzleMat.opacity = 0.5 * cooking;
      for (let i = 0; i < sizzle.count; i++) {
        const t = (time * 0.7 + i / SIZZLE_PUFFS) % 1;
        const a = i * 2.39996;
        pos.set(
          sizzleOrigin.x + Math.cos(a) * 0.07 + Math.sin(time * 1.7 + i) * 0.03 * t,
          sizzleOrigin.y + t * 0.42,
          sizzleOrigin.z + Math.sin(a) * 0.07 + Math.cos(time * 1.3 + i) * 0.03 * t,
        );
        m.compose(pos, q.identity(), one.setScalar((0.7 + t * 2) * (1 - t * 0.5)));
        sizzle.setMatrixAt(i, m);
      }
      if (sizzle.count) sizzle.instanceMatrix.needsUpdate = true;

      // The radio: a warm dial when it is on, and the record turns while it plays.
      const on = view.radio !== 'off';
      if (dialGlow) dialGlow.emissiveIntensity = on ? 1.4 + 0.08 * Math.sin(time * 2.1) : 0;
      if (record && view.radio === 'record') record.rotation.y = -time * RECORD_SPIN;

      needles.count = Math.round(Math.min(1, Math.max(0, view.dust)) * NEEDLES);

      // Gentle glow on the prop in reach (softer than outdoors: the room is dim).
      const pulse = 0.1 + 0.06 * Math.sin(time * 3);
      for (const [slot, mats] of tinted) {
        const glow = highlight === slot ? pulse : 0;
        for (const mat of mats) mat.emissive.copy(black).lerp(highlightColor, glow);
      }
    },
    dispose() {
      fireLight.removeFromParent();
      fireLight.dispose();
      clones.forEach((c) => c.dispose());
      disposeObject(root);
      disposeObject(steam);
      disposeObject(sizzle);
      disposeObject(needles);
    },
  };
}

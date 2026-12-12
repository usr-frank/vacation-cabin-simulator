import {
  BoxGeometry,
  Color,
  ConeGeometry,
  MeshBasicMaterial,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import type { Lamps } from '../../systems/interior';
import { loadModel } from '../assets';
import { disposeObject } from '../disposal';
import {
  CABIN,
  CHIMNEY_TOP,
  DOOR,
  FLOOR,
  INTERIOR_LAMP,
  KNEE_X,
  LANTERN,
  PROPS,
  RIDGE_Y,
} from '../../systems/layout';

export const CABIN_ASSET = 'cabin.glb';
const GLOW = '#ffb45e';
/**
 * How far the door swings open (radians, inwards): almost flat against the inside of
 * the front wall, so the open leaf never fills the side of the view on stepping in.
 */
const DOOR_SWING = 2.85;
/** Door hinge, cabin-local (left jamb, middle of the wall). */
const HINGE = { x: -0.58, z: 3.44 };
/** The rocking chair's side-to-side axis (it rocks about this, through its origin). */
const ROCK_AXIS = new Vector3(Math.cos(PROPS.rocker.rotation), 0, -Math.sin(PROPS.rocker.rotation));

export interface Cabin {
  /** Which cabin is showing: the procedural greybox, or the baked Blender model. */
  readonly source: 'greybox' | 'glb';
  /** World position of the chimney top (smoke emitter). Updated when the model swaps. */
  readonly chimneyTop: Vector3;
  /** Resolves once cabin.glb has replaced the greybox (or failed / is absent). */
  readonly ready: Promise<void>;
  /** The porch rocking chair (a tap target; it rocks while someone sits in it). */
  readonly rocker: Object3D | undefined;
  /** The bed (its own node in cabin.glb), for the focus glow and taps. */
  readonly bed: Object3D | undefined;
  update(time: number, dt: number, view: CabinView): void;
}

/** What the cabin shows this frame. */
export interface CabinView {
  /** 0 (shut) – 1 (open): the door eases toward it. */
  doorOpen: number;
  /** 0 (player outside) – 1 (inside): the room lamp reads brighter from inside. */
  indoors: number;
  /** The rocking chair's tilt, radians (+ leans back). */
  rock: number;
  /** Highlight on the rocking chair (0 – about 0.4). */
  chairGlow: number;
  /** Highlight on the bed (0 = none), when the player is beside it. */
  bedGlow: number;
  /** Which kerosene lamps are lit. */
  lamps: Lamps;
  /** 0 afternoon – 1 dusk: lamplight carries further in the evening. */
  dusk: number;
}

/** A small teardrop of flame for a kerosene lamp (shown while it is lit). */
function flame(): Mesh {
  const mesh = new Mesh(
    new ConeGeometry(0.014, 0.05, 8),
    new MeshBasicMaterial({ color: '#ffcf7a' }),
  );
  mesh.name = 'LampFlame';
  mesh.visible = false;
  return mesh;
}

/** A simple rocking chair for the greybox (the Blender one replaces it). */
function greyboxChair(m: Material): Group {
  const chair = new Group();
  chair.name = 'RockingChair';
  const part = (w: number, h: number, d: number, x: number, y: number, z: number): Mesh => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    chair.add(mesh);
    return mesh;
  };
  for (const x of [-0.3, 0.3]) {
    part(0.05, 0.05, 0.84, x, 0.03, 0); // rockers
    part(0.045, 0.68, 0.045, x, 0.37, 0.2); // front legs rise to hold the arms
    part(0.045, 0.35, 0.045, x, 0.21, -0.2);
    part(0.06, 0.04, 0.5, x, 0.7, 0.02); // arms
  }
  part(0.62, 0.05, 0.48, 0, 0.37, 0); // seat
  part(0.66, 0.78, 0.05, 0, 0.8, -0.3).rotation.x = -0.18; // back
  return chair;
}

/**
 * Simple procedural A-frame with the same footprint, doorway and room as
 * tools/blender/build_cabin.py. Shown immediately, and kept as the fallback when
 * public/assets/cabin.glb is absent.
 */
function greybox(): Group {
  const g = new Group();
  g.name = 'cabin-greybox';
  const mat = (color: string, roughness = 0.85): MeshStandardMaterial =>
    new MeshStandardMaterial({ color, roughness });
  const add = (
    geo: BufferGeometry,
    m: Material,
    x: number,
    y: number,
    z: number,
    parent: Object3D = g,
  ): Mesh => {
    const mesh = new Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const stone = mat('#8f877b', 0.95);
  const logs = mat('#a86c3e');
  const pine = mat('#d4a673');
  add(new BoxGeometry(6.2, FLOOR - 0.04, 7.2), stone, 0, (FLOOR - 0.04) / 2, 0);
  add(new BoxGeometry(2 * KNEE_X + 0.1, 0.04, 7), mat('#c29063', 0.8), 0, FLOOR - 0.02, 0);

  // Gable walls (pentagons; the front one has the doorway) and the low side walls.
  const wallTop = 0.9 + (5.5 * 0.6) / 3.6;
  const gable = (door: boolean): Shape => {
    const s = new Shape();
    s.moveTo(-3, FLOOR);
    if (door) {
      s.lineTo(-DOOR.halfWidth, FLOOR);
      s.lineTo(-DOOR.halfWidth, FLOOR + DOOR.height);
      s.lineTo(DOOR.halfWidth, FLOOR + DOOR.height);
      s.lineTo(DOOR.halfWidth, FLOOR);
    }
    s.lineTo(3, FLOOR);
    s.lineTo(3, wallTop);
    s.lineTo(0, RIDGE_Y - 0.25);
    s.lineTo(-3, wallTop);
    s.closePath();
    return s;
  };
  for (const [z, door] of [
    [3.5, true],
    [3.38, true],
    [-3.38, false],
    [-3.5, false],
  ] as const) {
    const wall = add(new ShapeGeometry(gable(door)), logs, 0, 0, z);
    wall.rotation.y = z === 3.5 || z === -3.38 ? 0 : Math.PI; // face outward / into the room
  }
  for (const side of [-1, 1]) {
    add(new BoxGeometry(0.06, wallTop - FLOOR, 7), logs, side * 2.97, (FLOOR + wallTop) / 2, 0);
    add(new BoxGeometry(0.06, 2.35, 6.76), pine, side * (KNEE_X + 0.03), FLOOR + 1.17, 0);
  }

  // Roof slabs.
  const rise = RIDGE_Y - 0.2 - 0.9;
  const slope = Math.atan2(rise, 3.6);
  const len = Math.hypot(3.6, rise) + 0.15;
  const roofMat = mat('#5b4a30', 0.9);
  for (const side of [-1, 1]) {
    const slab = add(new BoxGeometry(len, 0.18, 8.1), roofMat, side * 1.8, 0.9 + rise / 2 + 0.1, 0);
    slab.rotation.z = -side * slope;
  }

  // Porch, steps, chimney.
  const deck = mat('#b98653', 0.8);
  add(new BoxGeometry(6.4, FLOOR, 2.2), deck, 0, FLOOR / 2, 4.6);
  add(new BoxGeometry(1.5, FLOOR * 0.66, 0.35), deck, 0, FLOOR * 0.33, 5.875);
  add(new BoxGeometry(1.5, FLOOR * 0.33, 0.35), deck, 0, FLOOR * 0.165, 6.225);
  add(new BoxGeometry(0.9, 4.6, 0.9), stone, 3.25, 2.3, -1.0);

  // The door leaf on its hinge (named like the Blender node, so the same code swings it).
  const door = new Group();
  door.name = 'Door';
  door.position.set(HINGE.x, FLOOR, HINGE.z);
  add(new BoxGeometry(1.16, DOOR.height - 0.03, 0.06), mat('#8f3626', 0.7), 0.58, 1.04, 0, door);
  g.add(door);

  // Glowing windows + lantern.
  const glass = new MeshStandardMaterial({
    color: '#ffd49a',
    emissive: GLOW,
    emissiveIntensity: 1.6,
    roughness: 0.3,
  });
  glass.name = 'WindowGlow';
  for (const x of [-1.85, 1.85]) {
    add(new BoxGeometry(0.85, 1.0, 0.05), glass, x, FLOOR + 1.35, 3.53);
    add(new BoxGeometry(0.85, 1.0, 0.05), glass, x, FLOOR + 1.35, 3.35);
  }
  add(new BoxGeometry(1.6, 1.2, 0.05), glass, 0, 4.0, 3.53);
  add(
    new BoxGeometry(0.14, 0.24, 0.14),
    glass,
    LANTERN.x - CABIN.x,
    LANTERN.y,
    LANTERN.z - CABIN.z - 0.2,
  );

  const chair = greyboxChair(mat('#a3402c', 0.7));
  chair.position.set(PROPS.rocker.x - CABIN.x, FLOOR, PROPS.rocker.z - CABIN.z);
  chair.rotation.y = PROPS.rocker.rotation;
  g.add(chair);

  return g; // freed with disposeObject() when the baked model arrives
}

/** Tweak a loaded cabin for the scene: shadows, crisp atlas, and warm window glow. */
function prepareModel(model: Object3D): void {
  model.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as MeshStandardMaterial;
    if (mat.name === 'WindowGlow') {
      mat.emissive = new Color(GLOW);
      mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 1.6);
      mesh.castShadow = false;
    } else {
      mesh.castShadow = true;
      if (mat.map) mat.map.anisotropy = 8;
    }
    mesh.receiveShadow = true;
  });
}

export function addCabin(scene: Scene): Cabin {
  let current: Object3D = greybox();
  current.position.set(CABIN.x, 0, CABIN.z);
  scene.add(current);
  let door = current.getObjectByName('Door');
  let swing = 0;
  let rocker = current.getObjectByName('RockingChair');
  /** The chair at rest, and its own material (so it can glow when in reach). */
  let rest = rocker?.quaternion.clone() ?? new Quaternion();
  let rockerMats: MeshStandardMaterial[] = [];
  const rockQ = new Quaternion();
  const glowColor = new Color('#ffb347');
  const black = new Color('#000000');
  const ownMaterials = (obj: Object3D | undefined): MeshStandardMaterial[] => {
    const mats: MeshStandardMaterial[] = [];
    obj?.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const own = (mesh.material as MeshStandardMaterial).clone();
      mesh.material = own;
      mats.push(own);
    });
    return mats;
  };
  rockerMats = ownMaterials(rocker);
  let bed = current.getObjectByName('Bed');
  let bedMats = ownMaterials(bed);

  const chimneyTop = new Vector3(CHIMNEY_TOP.x, CHIMNEY_TOP.y, CHIMNEY_TOP.z);
  // Kerosene lamps, lit by hand: the porch lantern by the door, and the lamp on the
  // side table inside (no shadows: cheap; dimmed while the player is outside so it
  // doesn't glow through the walls). Each shows a little flame while lit.
  const lantern = new PointLight('#ffb35c', 0, 10, 2);
  lantern.position.set(LANTERN.x, LANTERN.y, LANTERN.z);
  const lamp = new PointLight('#ffc27a', 0, 7, 1.6);
  lamp.position.set(INTERIOR_LAMP.x, INTERIOR_LAMP.y, INTERIOR_LAMP.z);
  const lanternFlame = flame();
  const lampFlame = flame();
  const placeFlames = (): void => {
    lanternFlame.position.copy(lantern.position).y -= 0.04;
    lampFlame.position.copy(lamp.position).y -= 0.1;
  };
  placeFlames();
  scene.add(lantern, lamp, lanternFlame, lampFlame);

  const cabin = {
    source: 'greybox' as Cabin['source'],
    chimneyTop,
    ready: Promise.resolve(),
    get rocker() {
      return rocker;
    },
    get bed() {
      return bed;
    },
    update(time: number, dt: number, view: CabinView) {
      const { doorOpen, indoors, rock, chairGlow: glow, bedGlow, lamps, dusk } = view;
      // Soft candle-like flicker.
      const flicker = Math.sin(time * 13.1) * 0.35 + Math.sin(time * 7.7 + 1.3) * 0.25;
      lantern.intensity = lamps.porch ? (5 + 1.5 * dusk + flicker) * (1 - 0.5 * indoors) : 0;
      lamp.intensity = lamps.table ? (0.8 + 2.6 * indoors + 0.4 * dusk) * (1 + flicker * 0.04) : 0;
      lanternFlame.visible = lamps.porch;
      lampFlame.visible = lamps.table;
      const lick = 1 + flicker * 0.15;
      lanternFlame.scale.set(1, lick, 1);
      lampFlame.scale.set(1, lick, 1);
      // The door eases open as someone walks up, and swings shut behind them.
      swing += (doorOpen - swing) * (1 - Math.exp(-(doorOpen > swing ? 3.2 : 2.2) * dt));
      if (door) door.rotation.y = swing * DOOR_SWING;
      if (rocker)
        rocker.quaternion.copy(rest).premultiply(rockQ.setFromAxisAngle(ROCK_AXIS, -rock));
      for (const mat of rockerMats) mat.emissive.copy(black).lerp(glowColor, glow);
      for (const mat of bedMats) mat.emissive.copy(black).lerp(glowColor, bedGlow);
    },
  };

  cabin.ready = loadModel(CABIN_ASSET).then((model) => {
    if (!model) return;
    prepareModel(model);
    model.position.set(CABIN.x, 0, CABIN.z);
    scene.add(model);
    model.updateMatrixWorld(true);
    model.getObjectByName('ChimneyTop')?.getWorldPosition(chimneyTop);
    model.getObjectByName('Lantern')?.getWorldPosition(lantern.position);
    model.getObjectByName('InteriorLamp')?.getWorldPosition(lamp.position);
    placeFlames();
    disposeObject(current);
    current = model;
    door = model.getObjectByName('Door');
    const chair = model.getObjectByName('RockingChair');
    if (chair) {
      rocker = chair;
      rest = chair.quaternion.clone();
      rockerMats = ownMaterials(chair);
    }
    const bedNode = model.getObjectByName('Bed');
    if (bedNode) {
      bed = bedNode;
      bedMats = ownMaterials(bedNode);
    }
    cabin.source = 'glb';
  });

  return cabin;
}

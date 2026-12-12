import {
  BoxGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Shape,
  ShapeGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Scene,
} from 'three/webgpu';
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

export interface Cabin {
  /** Which cabin is showing: the procedural greybox, or the baked Blender model. */
  readonly source: 'greybox' | 'glb';
  /** World position of the chimney top (smoke emitter). Updated when the model swaps. */
  readonly chimneyTop: Vector3;
  /** Resolves once cabin.glb has replaced the greybox (or failed / is absent). */
  readonly ready: Promise<void>;
  /**
   * @param doorOpen 0 (shut) – 1 (open): the door eases toward it.
   * @param indoors 0 (player outside) – 1 (inside): the room lamp brightens.
   */
  update(time: number, dt: number, doorOpen: number, indoors: number): void;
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

  const chimneyTop = new Vector3(CHIMNEY_TOP.x, CHIMNEY_TOP.y, CHIMNEY_TOP.z);
  const lantern = new PointLight('#ffb35c', 5, 10, 2);
  lantern.position.set(LANTERN.x, LANTERN.y, LANTERN.z);
  // The kerosene lamp on the side table: the room's soft, always-on light. No shadows
  // (cheap); dimmed while the player is outside so it doesn't glow through the walls.
  const lamp = new PointLight('#ffc27a', 0, 7, 1.6);
  lamp.position.set(INTERIOR_LAMP.x, INTERIOR_LAMP.y, INTERIOR_LAMP.z);
  scene.add(lantern, lamp);

  const cabin = {
    source: 'greybox' as Cabin['source'],
    chimneyTop,
    ready: Promise.resolve(),
    update(time: number, dt: number, doorOpen: number, indoors: number) {
      // Soft candle-like flicker.
      const flicker = Math.sin(time * 13.1) * 0.35 + Math.sin(time * 7.7 + 1.3) * 0.25;
      lantern.intensity = 5 + flicker;
      lamp.intensity = (0.6 + 2.4 * indoors) * (1 + flicker * 0.04);
      // The door eases open as someone walks up, and swings shut behind them.
      swing += (doorOpen - swing) * (1 - Math.exp(-(doorOpen > swing ? 3.2 : 2.2) * dt));
      if (door) door.rotation.y = swing * DOOR_SWING;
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
    disposeObject(current);
    current = model;
    door = model.getObjectByName('Door');
    cabin.source = 'glb';
  });

  return cabin;
}

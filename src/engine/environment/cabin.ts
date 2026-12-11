import {
  BoxGeometry,
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Shape,
  Vector3,
  type Material,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import { loadModel } from '../assets';
import { disposeObject } from '../disposal';
import { CABIN, CHIMNEY_TOP, FLOOR, LANTERN, RIDGE_Y } from '../../systems/layout';

export const CABIN_ASSET = 'cabin.glb';
const GLOW = '#ffb45e';

export interface Cabin {
  /** Which cabin is showing: the procedural greybox, or the baked Blender model. */
  readonly source: 'greybox' | 'glb';
  /** World position of the chimney top (smoke emitter). Updated when the model swaps. */
  readonly chimneyTop: Vector3;
  /** Resolves once cabin.glb has replaced the greybox (or failed / is absent). */
  readonly ready: Promise<void>;
  update(time: number): void;
}

/**
 * Simple procedural A-frame with the same footprint as tools/blender/build_cabin.py.
 * Shown immediately, and kept as the fallback when public/assets/cabin.glb is absent.
 */
function greybox(): Group {
  const g = new Group();
  g.name = 'cabin-greybox';
  const mat = (color: string, roughness = 0.85): MeshStandardMaterial =>
    new MeshStandardMaterial({ color, roughness });
  const add = (
    geo: BoxGeometry | ExtrudeGeometry,
    m: Material,
    x: number,
    y: number,
    z: number,
  ): Mesh => {
    const mesh = new Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  const stone = mat('#8f877b', 0.95);
  add(new BoxGeometry(6.2, FLOOR, 7.2), stone, 0, FLOOR / 2, 0);

  // Pentagon body extruded front-to-back.
  const wallTop = 0.9 + 0.6 * ((RIDGE_Y - 0.2 - 0.9) / 3.6);
  const shape = new Shape();
  shape.moveTo(-3, FLOOR);
  shape.lineTo(3, FLOOR);
  shape.lineTo(3, wallTop);
  shape.lineTo(0, RIDGE_Y - 0.25);
  shape.lineTo(-3, wallTop);
  shape.closePath();
  add(new ExtrudeGeometry(shape, { depth: 7, bevelEnabled: false }), mat('#a86c3e'), 0, 0, -3.5);

  // Roof slabs.
  const rise = RIDGE_Y - 0.2 - 0.9;
  const slope = Math.atan2(rise, 3.6);
  const len = Math.hypot(3.6, rise) + 0.15;
  const roofMat = mat('#5b3328', 0.9);
  for (const side of [-1, 1]) {
    const slab = add(new BoxGeometry(len, 0.18, 8.1), roofMat, side * 1.8, 0.9 + rise / 2 + 0.1, 0);
    slab.rotation.z = -side * slope;
  }

  // Porch, steps, chimney, door.
  const deck = mat('#b98653', 0.8);
  add(new BoxGeometry(6.4, FLOOR, 2.2), deck, 0, FLOOR / 2, 4.6);
  add(new BoxGeometry(1.5, FLOOR * 0.66, 0.35), deck, 0, FLOOR * 0.33, 5.875);
  add(new BoxGeometry(1.5, FLOOR * 0.33, 0.35), deck, 0, FLOOR * 0.165, 6.225);
  add(new BoxGeometry(0.9, 4.6, 0.9), stone, 3.25, 2.3, -1.0);
  add(new BoxGeometry(1.0, 2.1, 0.08), mat('#8f3626', 0.7), 0, FLOOR + 1.05, 3.53);

  // Glowing windows + lantern.
  const glass = new MeshStandardMaterial({
    color: '#ffd49a',
    emissive: GLOW,
    emissiveIntensity: 1.6,
    roughness: 0.3,
  });
  glass.name = 'WindowGlow';
  for (const x of [-1.85, 1.85])
    add(new BoxGeometry(0.85, 1.0, 0.05), glass, x, FLOOR + 1.35, 3.53);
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

  const chimneyTop = new Vector3(CHIMNEY_TOP.x, CHIMNEY_TOP.y, CHIMNEY_TOP.z);
  const lantern = new PointLight('#ffb35c', 5, 10, 2);
  lantern.position.set(LANTERN.x, LANTERN.y, LANTERN.z);
  scene.add(lantern);

  const cabin = {
    source: 'greybox' as Cabin['source'],
    chimneyTop,
    ready: Promise.resolve(),
    update(time: number) {
      // Soft candle-like flicker.
      lantern.intensity = 5 + Math.sin(time * 13.1) * 0.35 + Math.sin(time * 7.7 + 1.3) * 0.25;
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
    disposeObject(current);
    current = model;
    cabin.source = 'glb';
  });

  return cabin;
}

import {
  Box3,
  Color,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Scene,
  Vector3,
  type Object3D,
} from 'three/webgpu';
import type { ChoreId } from '../systems/chores';
import { disposeObject, ResourceBag } from './disposal';
import { addCabin, type Cabin } from './environment/cabin';
import { addForest } from './environment/forest';
import { addGround } from './environment/ground';
import {
  CABIN_BOUNDS,
  CABIN_COLLIDERS,
  heightAt,
  PLAYER_START,
  WOODPILE,
  type Rect,
} from './environment/layout';
import { addSky } from './environment/sky';
import { addSmoke } from './environment/smoke';

/** Tag a mesh as tappable. The interaction system reads this. */
export interface Interactable {
  chore: ChoreId;
  label: string;
}

export function getInteractable(obj: Object3D): Interactable | undefined {
  return obj.userData['interactable'] as Interactable | undefined;
}

/** Axis-aligned rectangle on the ground plane (XZ) that the player can't enter. */
export type BoxCollider = Rect;

export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

export interface World {
  scene: Scene;
  cabin: Cabin;
  interactables: Object3D[];
  boxes: BoxCollider[];
  circles: CircleCollider[];
  /** 3D boxes the camera should not pass through. */
  cameraBlockers: Box3[];
  /** Radius of the walkable area around the origin. */
  boundsRadius: number;
  playerStart: { x: number; z: number };
  /** Walkable ground height (porch deck, steps). */
  heightAt(x: number, z: number): number;
  update(focus: Vector3, time: number, highlighted: Object3D | null): void;
  dispose(): void;
}

/** Stacked log woodpile with a chopping stump (instanced logs: one draw call). */
function addWoodpile(
  scene: Scene,
  bag: ResourceBag,
): { logs: InstancedMesh; material: MeshStandardMaterial } {
  const material = bag.track(new MeshStandardMaterial({ color: '#7a5033', roughness: 0.85 }));
  const logs = new InstancedMesh(
    bag.track(new CylinderGeometry(0.13, 0.13, 1.2, 10)),
    material,
    12,
  );
  const m = new Matrix4();
  const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const one = new Vector3(1, 1, 1);
  let i = 0;
  for (const [row, count] of [4, 3, 2, 1].entries()) {
    for (let k = 0; k < count; k++) {
      m.compose(new Vector3((k - (count - 1) / 2) * 0.27, 0.13 + row * 0.23, 0), q, one);
      logs.setMatrixAt(i++, m);
    }
  }
  logs.count = i;
  logs.position.set(WOODPILE.x, 0, WOODPILE.z);
  logs.rotation.y = WOODPILE.rotation;
  logs.castShadow = true;
  logs.receiveShadow = true;
  logs.userData['interactable'] = {
    chore: 'stack-firewood',
    label: 'woodpile',
  } satisfies Interactable;

  const stump = new Mesh(
    bag.track(new CylinderGeometry(0.3, 0.36, 0.45, 12)),
    bag.track(new MeshStandardMaterial({ color: '#6b4a30', roughness: 0.9 })),
  );
  stump.position.set(WOODPILE.x - 1.2, 0.225, WOODPILE.z + 0.6);
  stump.castShadow = true;
  stump.receiveShadow = true;
  scene.add(logs, stump);
  return { logs, material };
}

export function createWorld(): World {
  const bag = new ResourceBag();
  const scene = new Scene();

  const sky = addSky(scene);
  addGround(scene, bag);
  const trees = addForest(scene, bag);
  const cabin = addCabin(scene);
  const updateSmoke = addSmoke(scene, bag);
  const { logs, material: logMat } = addWoodpile(scene, bag);

  const highlightColor = new Color('#ffb347');
  const black = new Color('#000000');
  const c = CABIN_BOUNDS;

  return {
    scene,
    cabin,
    interactables: [logs],
    boxes: [
      ...CABIN_COLLIDERS,
      {
        minX: WOODPILE.x - 0.8,
        maxX: WOODPILE.x + 0.8,
        minZ: WOODPILE.z - 0.8,
        maxZ: WOODPILE.z + 0.8,
      },
    ],
    circles: [...trees, { x: WOODPILE.x - 1.2, z: WOODPILE.z + 0.6, r: 0.36 }],
    cameraBlockers: [
      new Box3(new Vector3(c.min.x, c.min.y, c.min.z), new Vector3(c.max.x, c.max.y, c.max.z)),
    ],
    boundsRadius: 70,
    playerStart: PLAYER_START,
    heightAt,
    update(focus, time, highlighted) {
      sky.follow(focus);
      cabin.update(time);
      updateSmoke(time, cabin.chimneyTop);
      const glow = highlighted === logs ? 0.22 + 0.16 * Math.sin(time * 4) : 0;
      logMat.emissive.copy(black).lerp(highlightColor, glow);
    },
    dispose() {
      disposeObject(scene);
      bag.dispose();
    },
  };
}

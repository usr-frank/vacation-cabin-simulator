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
import type { CircleCollider } from '../ecs/components';
import { disposeObject, ResourceBag } from './disposal';
import { addCabin, type Cabin } from './environment/cabin';
import { addForest } from './environment/forest';
import { addGround } from './environment/ground';
import { CABIN_BOUNDS, WOODPILE } from '../systems/layout';
import { addSky } from './environment/sky';
import { addSmoke } from './environment/smoke';

/**
 * The clearing's Three.js scenery. Gameplay data (colliders, interactables, the
 * player and companion) lives in the ECS (src/ecs/); this is only what you see.
 */
export interface World {
  scene: Scene;
  cabin: Cabin;
  /** The woodpile mesh (tap target and highlight). */
  woodpile: Object3D;
  /** Tree trunks placed by the forest, for the ECS colliders. */
  trees: CircleCollider[];
  /** 3D boxes the camera should not pass through. */
  cameraBlockers: Box3[];
  /** @param highlightWoodpile glow the woodpile (the player is in reach of it). */
  update(focus: Vector3, time: number, highlightWoodpile: boolean): void;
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
    woodpile: logs,
    trees,
    cameraBlockers: [
      new Box3(new Vector3(c.min.x, c.min.y, c.min.z), new Vector3(c.max.x, c.max.y, c.max.z)),
    ],
    update(focus, time, highlightWoodpile) {
      sky.follow(focus);
      cabin.update(time);
      updateSmoke(time, cabin.chimneyTop);
      const glow = highlightWoodpile ? 0.22 + 0.16 * Math.sin(time * 4) : 0;
      logMat.emissive.copy(black).lerp(highlightColor, glow);
    },
    dispose() {
      disposeObject(scene);
      bag.dispose();
    },
  };
}

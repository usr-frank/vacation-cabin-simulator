import {
  Box3,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
} from 'three/webgpu';
import type { ChoreId } from '../systems/chores';
import { ResourceBag } from './disposal';

/** Tag a mesh as tappable. The interaction system reads this. */
export interface Interactable {
  chore: ChoreId;
  label: string;
}

export function getInteractable(obj: Object3D): Interactable | undefined {
  return obj.userData['interactable'] as Interactable | undefined;
}

/** Axis-aligned rectangle on the ground plane (XZ) that the player can't enter. */
export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

export interface World {
  scene: Scene;
  interactables: Object3D[];
  boxes: BoxCollider[];
  circles: CircleCollider[];
  /** 3D boxes the camera should not pass through. */
  cameraBlockers: Box3[];
  /** Radius of the walkable area around the origin. */
  boundsRadius: number;
  /** Keeps the shadow-casting sun centred on the player. */
  update(focus: Vector3, time: number, highlighted: Object3D | null): void;
  dispose(): void;
}

const SHADOW_SPAN = 14;

/** Placeholder greybox world: swap pieces for real CC0/original .glb assets later. */
export function createWorld(): World {
  const bag = new ResourceBag();
  const scene = new Scene();
  scene.background = new Color('#a9c8d6');
  scene.fog = new Fog('#a9c8d6', 28, 95);

  const mat = (color: string, roughness = 0.9): MeshStandardMaterial =>
    bag.track(new MeshStandardMaterial({ color, roughness }));

  scene.add(new HemisphereLight('#e6f1ff', '#4a5236', 1.25));
  const sun = new DirectionalLight('#ffe2b8', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_SPAN,
    right: SHADOW_SPAN,
    top: SHADOW_SPAN,
    bottom: -SHADOW_SPAN,
    near: 1,
    far: 80,
  });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  const sunOffset = new Vector3(18, 28, 12);
  scene.add(sun, sun.target);

  const ground = new Mesh(bag.track(new PlaneGeometry(200, 200)), mat('#5d774c'));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Cabin greybox.
  const cabin = new Group();
  const walls = new Mesh(bag.track(new BoxGeometry(8, 4, 6)), mat('#a8693f', 0.8));
  walls.position.y = 2;
  const roof = new Mesh(bag.track(new ConeGeometry(6.2, 3, 4)), mat('#7a3e2b', 0.85));
  roof.position.y = 5.5;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, 0.8);
  const door = new Mesh(bag.track(new BoxGeometry(1.2, 2.2, 0.1)), mat('#4a2a1c', 0.7));
  door.position.set(0, 1.1, 3.02);
  const windowMat = mat('#ffd27a', 0.4);
  windowMat.emissive = new Color('#ffb84d');
  windowMat.emissiveIntensity = 0.35;
  const windowGeo = bag.track(new BoxGeometry(1.1, 0.9, 0.1));
  for (const x of [-2.4, 2.4]) {
    const w = new Mesh(windowGeo, windowMat);
    w.position.set(x, 2.3, 3.02);
    cabin.add(w);
  }
  cabin.add(walls, roof, door);
  cabin.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  cabin.position.set(0, 0, -12);
  scene.add(cabin);

  // Woodpile: stacked instanced logs (the first interactable).
  const logMat = mat('#7a5033', 0.85);
  const logs = new InstancedMesh(bag.track(new CylinderGeometry(0.13, 0.13, 1.2, 10)), logMat, 12);
  const m = new Matrix4();
  const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const one = new Vector3(1, 1, 1);
  let i = 0;
  for (const [row, count] of [4, 3, 2, 1].entries()) {
    for (let k = 0; k < count; k++) {
      const x = (k - (count - 1) / 2) * 0.27;
      m.compose(new Vector3(x, 0.13 + row * 0.23, 0), q, one);
      logs.setMatrixAt(i++, m);
    }
  }
  logs.count = i;
  logs.position.set(5.5, 0, -8);
  logs.rotation.y = 0.4;
  logs.castShadow = true;
  logs.receiveShadow = true;
  logs.userData['interactable'] = {
    chore: 'stack-firewood',
    label: 'woodpile',
  } satisfies Interactable;
  scene.add(logs);

  // Forest: one InstancedMesh each for trunks and canopies (cheap on iOS).
  const TREE_COUNT = 160;
  const trunks = new InstancedMesh(
    bag.track(new CylinderGeometry(0.2, 0.3, 2)),
    mat('#5a3d28'),
    TREE_COUNT,
  );
  const canopies = new InstancedMesh(
    bag.track(new ConeGeometry(1.6, 5, 7)),
    mat('#2f4a38'),
    TREE_COUNT,
  );
  const circles: CircleCollider[] = [];
  let placed = 0;
  let seed = 7;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  while (placed < TREE_COUNT) {
    const x = (rand() - 0.5) * 160;
    const z = (rand() - 0.5) * 160;
    if (Math.hypot(x, z + 10) < 18) continue; // keep a clearing around the cabin
    const s = 0.7 + rand() * 0.8;
    m.makeScale(s, s, s).setPosition(x, 1 * s, z);
    trunks.setMatrixAt(placed, m);
    m.makeScale(s, s, s).setPosition(x, 4.2 * s, z);
    canopies.setMatrixAt(placed, m);
    circles.push({ x, z, r: 0.3 * s });
    placed++;
  }
  trunks.castShadow = true;
  canopies.castShadow = true;
  scene.add(trunks, canopies);

  const highlightColor = new Color('#ffb347');
  const black = new Color('#000000');

  return {
    scene,
    interactables: [logs],
    boxes: [
      { minX: -4, maxX: 4, minZ: -15, maxZ: -9 }, // cabin
      { minX: 4.7, maxX: 6.3, minZ: -8.8, maxZ: -7.2 }, // woodpile
    ],
    circles,
    cameraBlockers: [new Box3(new Vector3(-4, 0, -15), new Vector3(4, 7, -9))],
    boundsRadius: 70,
    update(focus, time, highlighted) {
      sun.target.position.set(focus.x, 0, focus.z);
      sun.position.copy(sun.target.position).add(sunOffset);
      const glow = highlighted === logs ? 0.25 + 0.2 * Math.sin(time * 4) : 0;
      logMat.emissive.copy(black).lerp(highlightColor, glow);
    },
    dispose() {
      trunks.dispose();
      canopies.dispose();
      logs.dispose();
      bag.dispose();
    },
  };
}

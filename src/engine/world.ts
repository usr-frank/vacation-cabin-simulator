import {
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
  PlaneGeometry,
  Scene,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three/webgpu';
import type { ChoreId } from '../systems/chores';

/** Tag a mesh as tappable. The interaction system reads this. */
export interface Interactable {
  chore: ChoreId;
  label: string;
}

export function getInteractable(obj: Object3D): Interactable | undefined {
  const data = obj.userData['interactable'] as Interactable | undefined;
  return data;
}

export interface World {
  scene: Scene;
  interactables: Object3D[];
  dispose(): void;
}

/** Placeholder greybox world: swap pieces for real CC0 .glb assets later. */
export function createWorld(): World {
  const scene = new Scene();
  scene.background = new Color('#9fc3d6');
  scene.fog = new Fog('#9fc3d6', 25, 90);

  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const geo = <T extends BufferGeometry>(g: T): T => (geometries.push(g), g);
  const mat = (color: string): MeshStandardMaterial => {
    const m = new MeshStandardMaterial({ color, roughness: 0.9 });
    materials.push(m);
    return m;
  };

  scene.add(new HemisphereLight('#dfefff', '#3b4a2f', 1.2));
  const sun = new DirectionalLight('#fff1d6', 2);
  sun.position.set(20, 30, 10);
  scene.add(sun);

  const ground = new Mesh(geo(new PlaneGeometry(200, 200)), mat('#56704a'));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // Cabin greybox.
  const cabin = new Group();
  const walls = new Mesh(geo(new BoxGeometry(8, 4, 6)), mat('#a8693f'));
  walls.position.y = 2;
  const roof = new Mesh(geo(new ConeGeometry(6.2, 3, 4)), mat('#7a3e2b'));
  roof.position.y = 5.5;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, 0.8);
  cabin.add(walls, roof);
  cabin.position.set(0, 0, -12);
  scene.add(cabin);

  // Woodpile: the first interactable.
  const woodpile = new Mesh(geo(new BoxGeometry(2, 1, 1)), mat('#6b4a2b'));
  woodpile.position.set(5.5, 0.5, -8);
  woodpile.userData['interactable'] = {
    chore: 'stack-firewood',
    label: 'Woodpile',
  } satisfies Interactable;
  scene.add(woodpile);

  // Forest: one InstancedMesh each for trunks and canopies (cheap on iOS).
  const TREE_COUNT = 160;
  const trunks = new InstancedMesh(
    geo(new CylinderGeometry(0.2, 0.3, 2)),
    mat('#5a3d28'),
    TREE_COUNT,
  );
  const canopies = new InstancedMesh(geo(new ConeGeometry(1.6, 5, 7)), mat('#2f4a38'), TREE_COUNT);
  const m = new Matrix4();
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
    placed++;
  }
  scene.add(trunks, canopies);

  return {
    scene,
    interactables: [woodpile],
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((mm) => mm.dispose());
      trunks.dispose();
      canopies.dispose();
    },
  };
}

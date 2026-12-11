import {
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Scene,
} from 'three/webgpu';
import type { ResourceBag } from '../disposal';

const PUFFS = 16;
const LIFETIME = 7; // seconds a puff takes to rise and fade
const WIND = new Vector3(0.35, 0, 0.12); // gentle drift (m/s)

/**
 * Gentle chimney smoke: one InstancedMesh of soft puffs that rise, grow and dissolve.
 * The returned update takes `amount` (0–1): no smoke from a cold stove, a full,
 * lazy plume once the fire is roaring.
 */
export function addSmoke(
  scene: Scene,
  bag: ResourceBag,
): (time: number, origin: Vector3, amount: number) => void {
  const mesh = new InstancedMesh(
    bag.track(new IcosahedronGeometry(0.32, 1)),
    bag.track(
      new MeshStandardMaterial({
        color: '#e6ddd2',
        roughness: 1,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      }),
    ),
    PUFFS,
  );
  mesh.frustumCulled = false; // instances move far from the mesh origin
  mesh.renderOrder = 2;
  scene.add(mesh);

  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const axis = new Vector3(0.3, 1, 0.2).normalize();

  return (time, origin, amount) => {
    mesh.visible = amount > 0.01;
    if (!mesh.visible) return;
    for (let i = 0; i < PUFFS; i++) {
      const t = (((time / LIFETIME + i / PUFFS) % 1) + 1) % 1; // 0 → 1 over a puff's life
      const life = t * LIFETIME;
      const wobble = Math.sin(time * 0.8 + i * 2.1) * 0.15 * t;
      p.set(
        origin.x + WIND.x * life + wobble,
        origin.y + life * 0.55 + t * t * 0.6,
        origin.z + WIND.z * life + wobble * 0.5,
      );
      // Grow quickly, then shrink away at the end (no per-instance opacity needed).
      const size = (0.35 + t * 1.6) * Math.min(1, t * 6) * (1 - Math.max(0, (t - 0.7) / 0.3));
      q.setFromAxisAngle(axis, time * 0.2 + i);
      m.compose(p, q, s.setScalar(Math.max(0.001, size * (0.35 + 0.65 * amount))));
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
}

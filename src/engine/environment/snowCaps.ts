import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Scene,
} from 'three/webgpu';
import type { ResourceBag } from '../disposal';
import { BENCH, CABIN, FALLEN_LOGS, FIREPIT_BENCHES } from '../../systems/layout';

/** Matches the cabin roof built in tools/blender/build_cabin.py. */
const EAVE_X = 3.6;
const EAVE_Y = 0.9;
const RIDGE_Y = 6.4;
const ROOF_T = 0.18;
const ROOF_HALF_D = 3.5 + 0.55;
const SLOPE = Math.atan2(RIDGE_Y - EAVE_Y, EAVE_X);
const ROOF_LEN = Math.hypot(EAVE_X, RIDGE_Y - EAVE_Y);

export interface SnowCaps {
  /** Snow on the cabin roof, benches and fallen logs (0 bare – 1 a full blanket). */
  setSnow(depth: number): void;
}

/**
 * Winter snow lying on the things the ground blanket can't reach: the cabin roof, the
 * firepit benches and the fallen logs. Procedural white slabs (a handful of meshes);
 * their thickness follows the snow depth, and they vanish once it melts.
 */
export function addSnowCaps(scene: Scene, bag: ResourceBag): SnowCaps {
  const material = bag.track(new MeshStandardMaterial({ color: '#f1f6fa', roughness: 1 }));
  const unit = bag.track(new BoxGeometry(1, 1, 1));

  // Roof: one slab per slope, resting on the shingles, leaving the eaves bare.
  const slabLen = ROOF_LEN - 0.9;
  const roofs = [-1, 1].map((side) => {
    const mesh = new Mesh(unit, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.rotation.z = -side * SLOPE;
    scene.add(mesh);
    return { mesh, side };
  });

  const benches = new InstancedMesh(unit, material, FIREPIT_BENCHES.length);
  const logs = new InstancedMesh(unit, material, FALLEN_LOGS.length);
  for (const mesh of [benches, logs]) {
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const up = new Vector3(0, 1, 0);
  let last = -1;

  return {
    setSnow(depth) {
      if (Math.abs(depth - last) < 0.005) return;
      last = depth;
      const on = depth > 0.12;
      const t = 0.05 + 0.13 * depth; // thickness
      for (const { mesh, side } of roofs) {
        mesh.visible = on;
        // Mid-slope point of the roof's top surface, lifted half a slab along the normal.
        const along = 0.55 + slabLen / 2; // from the ridge, down the slope
        const mx = side * ((along / ROOF_LEN) * EAVE_X);
        const my = RIDGE_Y - (along / ROOF_LEN) * (RIDGE_Y - EAVE_Y);
        const lift = ROOF_T + t / 2 + 0.01;
        mesh.position.set(
          CABIN.x + mx + side * Math.sin(SLOPE) * lift,
          my + Math.cos(SLOPE) * lift,
          CABIN.z,
        );
        mesh.scale.set(slabLen, t, ROOF_HALF_D * 2 - 0.1);
      }
      benches.visible = on;
      FIREPIT_BENCHES.forEach((b, i) => {
        q.setFromAxisAngle(up, b.rotation);
        // A bench is a log lying along its local X, 0.2 m round, centred 0.3 m up.
        m.compose(p.set(b.x, 0.5 + t / 2 - 0.02, b.z), q, s.set(2 * BENCH.halfLength, t, 0.3));
        benches.setMatrixAt(i, m);
      });
      benches.instanceMatrix.needsUpdate = true;
      logs.visible = on;
      FALLEN_LOGS.forEach((l, i) => {
        q.setFromAxisAngle(up, l.rotation);
        // A fallen log lies along its local Z, about 0.22 m round, centred 0.2 m up.
        m.compose(p.set(l.x, 0.42 + t / 2 - 0.02, l.z), q, s.set(0.3, t, 2));
        logs.setMatrixAt(i, m);
      });
      logs.instanceMatrix.needsUpdate = true;
    },
  };
}

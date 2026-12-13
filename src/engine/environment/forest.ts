import {
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three/webgpu';
import { float, instanceIndex, positionLocal, sin, time, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ResourceBag } from '../disposal';
import type { CircleCollider } from '../../ecs/components';
import { SNOW_COLOR, type EnvLook } from './seasonBlend';
import {
  CABIN,
  DOCK,
  FALLEN_LOGS,
  FIREPIT,
  PATHS,
  SHED,
  shoreDistance,
  WOODPILE,
} from '../../systems/layout';

const CANOPY_HEIGHT = 5.2;

function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Stylized three-tier pine canopy, base at y = 0. */
function pineGeometry(): BufferGeometry {
  const tiers = [
    new ConeGeometry(1.7, 2.6, 8).translate(0, 1.3, 0),
    new ConeGeometry(1.3, 2.2, 8).translate(0, 2.5, 0),
    new ConeGeometry(0.85, 1.9, 8).translate(0, 3.9, 0),
  ];
  const merged = mergeGeometries(tiers.map((g) => g.toNonIndexed()));
  tiers.forEach((g) => g.dispose());
  if (!merged) throw new Error('Could not merge pine tiers');
  return merged;
}

/** Gentle wind sway: bends more towards the top, each instance out of phase. */
function swayMaterial(
  amount: number,
  speed: number,
  height: number,
  roughness: number,
): MeshStandardNodeMaterial {
  const mat = new MeshStandardNodeMaterial({ roughness });
  const phase = float(instanceIndex).mul(1.37);
  const h = positionLocal.y.div(height).clamp(0, 1);
  const bend = h.mul(h);
  const t = time.mul(speed).add(phase);
  const sway = sin(t)
    .mul(amount)
    .add(sin(t.mul(2.3).add(phase)).mul(amount * 0.35));
  mat.positionNode = positionLocal.add(vec3(sway.mul(bend), 0, sway.mul(0.6).mul(bend)));
  return mat;
}

function nearPath(x: number, z: number, clearance: number): boolean {
  for (const { points: pts } of PATHS) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (!a || !b) continue;
      const vx = b[0] - a[0];
      const vz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz)));
      if (Math.hypot(x - (a[0] + vx * t), z - (a[1] + vz * t)) < clearance) return true;
    }
  }
  return false;
}

/**
 * Keeps scenery off the cabin, woodpile, tool shed, firepit, dock and the lake (and
 * within `pathClearance` m of the paths).
 */
function blocked(
  x: number,
  z: number,
  pathClearance = 1.2,
  shoreClearance = 2.5,
  keepMeadowOpen = true,
): boolean {
  const inCabin = Math.abs(x - CABIN.x) < 5.5 && z > CABIN.z - 5.5 && z < CABIN.z + 7.5;
  const inWoodpile = Math.hypot(x - WOODPILE.x, z - WOODPILE.z) < 1.8;
  const inShed = x > SHED.x - 3.2 && x < SHED.x + 5.6 && z > SHED.z - 2.6 && z < SHED.z + 3.4;
  const byFire = Math.hypot(x - FIREPIT.x, z - FIREPIT.z) < 4.2;
  const byDock = Math.abs(x - DOCK.x) < 3 && z > DOCK.z0 - 3 && z < DOCK.z1 + 2;
  const onLog = FALLEN_LOGS.some((l) => Math.hypot(x - l.x, z - l.z) < 1.6);
  // The meadow running down to the lake stays open, so the porch looks out over the water.
  const inMeadow = keepMeadowOpen && z > 6 && z < 64 && x > -22 && x < 18;
  return (
    inMeadow ||
    inCabin ||
    inWoodpile ||
    inShed ||
    byFire ||
    byDock ||
    onLog ||
    shoreDistance(x, z) < shoreClearance ||
    nearPath(x, z, pathClearance)
  );
}

export interface Forest {
  /** Tree trunks and big rocks, for the ECS colliders. */
  colliders: CircleCollider[];
  /** Pines, grass and snow follow the season (call each frame; cheap). */
  setLook(look: EnvLook): void;
}

export function addForest(scene: Scene, bag: ResourceBag): Forest {
  const rand = seeded(7);
  const colliders: CircleCollider[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const tint = new Color();
  const yAxis = new Vector3(0, 1, 0);

  // --- Pines ------------------------------------------------------------------
  const TREES = 190;
  const canopyMat = bag.track(swayMaterial(0.09, 0.9, CANOPY_HEIGHT, 0.85));
  const trunks = new InstancedMesh(
    bag.track(new CylinderGeometry(0.16, 0.26, 1.6, 7).translate(0, 0.8, 0)),
    bag.track(new MeshStandardMaterial({ color: '#5b3b26', roughness: 0.95 })),
    TREES,
  );
  const canopies = new InstancedMesh(bag.track(pineGeometry()), canopyMat, TREES);
  const greens = ['#2f5138', '#365c3c', '#2b4a35', '#3d6340', '#44663f', '#2d4f3f'];
  let placed = 0;
  while (placed < TREES) {
    // Denser ring at the clearing edge, sparser further out.
    const ring = rand() < 0.55;
    const angle = rand() * Math.PI * 2;
    const dist = ring ? 19 + rand() * 12 : 30 + rand() * 50;
    const x = Math.cos(angle) * dist;
    const z = -5 + Math.sin(angle) * dist;
    if (blocked(x, z)) continue;
    const scale = 0.75 + rand() * 0.75;
    q.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
    m.compose(p.set(x, 0, z), q, s.setScalar(scale));
    trunks.setMatrixAt(placed, m);
    m.compose(p.set(x, 1.15 * scale, z), q, s.set(scale, scale * (0.9 + rand() * 0.3), scale));
    canopies.setMatrixAt(placed, m);
    canopies.setColorAt(placed, tint.set(greens[Math.floor(rand() * greens.length)] ?? '#2f5138'));
    colliders.push({ x, z, r: 0.25 * scale });
    placed++;
  }
  for (const mesh of [trunks, canopies]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // --- Grass tufts --------------------------------------------------------------
  // Five tapered blades fanned around the centre read as a soft clump rather than a 'V'.
  const blades = [0, 1, 2, 3, 4].map((i) =>
    new PlaneGeometry(0.06, 0.34 + (i % 3) * 0.07)
      .translate(0, 0.17 + (i % 3) * 0.035, 0)
      .rotateZ(((i % 2) * 2 - 1) * (0.18 + i * 0.05))
      .rotateY((i * Math.PI * 2) / 5),
  );
  const merged = mergeGeometries(blades);
  blades.forEach((b) => b.dispose());
  if (!merged) throw new Error('Could not merge grass blades');
  const tuftGeo = bag.track(merged);
  const tuftMat = bag.track(swayMaterial(0.05, 1.8, 0.42, 1));
  tuftMat.side = DoubleSide;
  const TUFTS = 1100;
  const tufts = new InstancedMesh(tuftGeo, tuftMat, TUFTS);
  const grassTints = ['#6f8a3e', '#7f9446', '#5f7a38', '#93984f', '#6b8440'];
  for (let i = 0; i < TUFTS;) {
    const x = (rand() - 0.5) * 56;
    const z = -2 + (rand() - 0.5) * 56;
    // Tufts may line the path edges and the shore, and grow in the open meadow.
    if (blocked(x, z, 0.95, 0.8, false)) continue;
    if (Math.hypot(x, z + 2) > 28) continue;
    q.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
    m.compose(p.set(x, 0, z), q, s.setScalar(0.7 + rand() * 0.8));
    tufts.setMatrixAt(i, m);
    tufts.setColorAt(i, tint.set(grassTints[Math.floor(rand() * grassTints.length)] ?? '#8a9a4a'));
    i++;
  }
  tufts.receiveShadow = true;
  scene.add(tufts);

  // --- Rocks ---------------------------------------------------------------------
  const ROCKS = 36;
  const rocks = new InstancedMesh(
    bag.track(new DodecahedronGeometry(0.35, 0)),
    // White base so the per-instance colour below is the rock's actual tint.
    bag.track(new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true })),
    ROCKS,
  );
  for (let i = 0; i < ROCKS;) {
    const angle = rand() * Math.PI * 2;
    const dist = 7 + rand() * 18;
    const x = Math.cos(angle) * dist;
    const z = -5 + Math.sin(angle) * dist;
    if (blocked(x, z)) continue;
    q.setFromAxisAngle(new Vector3(rand(), rand(), rand()).normalize(), rand() * Math.PI);
    const k = 0.5 + rand() * 1.1;
    m.compose(p.set(x, 0.08 * k, z), q, s.set(k, k * 0.6, k));
    rocks.setMatrixAt(i, m);
    rocks.setColorAt(i, tint.set('#8d877d').offsetHSL(0, 0, (rand() - 0.5) * 0.12));
    if (k > 1.1) colliders.push({ x, z, r: 0.3 * k });
    i++;
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  scene.add(rocks);

  return {
    colliders,
    setLook(look) {
      // Pines keep their green; snow only dusts them. Grass dries, browns and whitens.
      canopyMat.color.copy(look.pines).lerp(SNOW_COLOR, look.snow * 0.4);
      tuftMat.color.copy(look.groundMult).lerp(SNOW_COLOR, look.snow * 0.85);
      // Deep snow buries most of the grass (instances are in random order, so thinning is even).
      tufts.count = Math.round(TUFTS * (1 - 0.8 * look.snow));
    },
  };
}

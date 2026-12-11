import { Raycaster, Vector2, Vector3, type Box3, type Camera, type Object3D } from 'three/webgpu';
import type { Entity } from '../ecs/world';

const raycaster = new Raycaster();
const ndc = new Vector2();
const hit = new Vector3();
const projected = new Vector3();

/**
 * Half of Apple's 44 pt minimum tap target: a tap this close (CSS px) to a target's
 * on-screen anchor still counts, even if the ray just misses a thin or distant mesh.
 */
const TOUCH_SLOP = 22;

/** Something tappable on screen, linked to its ECS entity. */
export interface PickTarget {
  entity: Entity;
  /** Precise mesh to raycast against… */
  object?: Object3D;
  /** …or a cheap bounding box (characters). */
  box?: Box3;
  /** World point used for the touch-slop fallback (roughly the target's centre). */
  anchor: Vector3;
}

/** Tap-to-interact: raycast from the tapped point; fall back to the nearest anchor. */
export function pickTarget(
  clientX: number,
  clientY: number,
  camera: Camera,
  targets: readonly PickTarget[],
): Entity | undefined {
  ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  raycaster.far = 60;

  let best: Entity | undefined;
  let bestDist = Infinity;
  for (const t of targets) {
    let d = Infinity;
    if (t.object) {
      const first = raycaster.intersectObject(t.object, true)[0];
      if (first) d = first.distance;
    } else if (t.box && raycaster.ray.intersectBox(t.box, hit)) {
      d = hit.distanceTo(raycaster.ray.origin);
    }
    if (d < bestDist && d <= raycaster.far) {
      bestDist = d;
      best = t.entity;
    }
  }
  if (best !== undefined) return best;

  let bestPx = TOUCH_SLOP;
  for (const t of targets) {
    projected.copy(t.anchor).project(camera);
    if (projected.z > 1 || projected.z < -1) continue; // behind the camera / clipped
    const sx = ((projected.x + 1) / 2) * window.innerWidth;
    const sy = ((1 - projected.y) / 2) * window.innerHeight;
    const px = Math.hypot(sx - clientX, sy - clientY);
    if (px < bestPx) {
      bestPx = px;
      best = t.entity;
    }
  }
  return best;
}

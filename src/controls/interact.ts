import { Raycaster, Vector2, type Camera, type Object3D } from 'three/webgpu';
import { getInteractable, type Interactable } from '../engine/world';

const MAX_REACH = 6; // metres

const raycaster = new Raycaster();
const ndc = new Vector2();

/** Tap-to-interact: raycast from the tapped screen point into the scene. */
export function pickInteractable(
  clientX: number,
  clientY: number,
  camera: Camera,
  targets: Object3D[],
): Interactable | undefined {
  ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  raycaster.far = MAX_REACH;
  const hit = raycaster.intersectObjects(targets, false)[0];
  return hit ? getInteractable(hit.object) : undefined;
}

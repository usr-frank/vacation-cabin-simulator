import { Raycaster, Vector2, type Camera, type Object3D } from 'three/webgpu';
import { getInteractable, type Interactable } from '../engine/world';

const raycaster = new Raycaster();
const ndc = new Vector2();

export interface Pick {
  object: Object3D;
  interactable: Interactable;
}

/** Tap-to-interact: raycast from the tapped screen point into the scene. */
export function pickInteractable(
  clientX: number,
  clientY: number,
  camera: Camera,
  targets: Object3D[],
): Pick | undefined {
  ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  raycaster.far = 60;
  for (const hit of raycaster.intersectObjects(targets, false)) {
    const interactable = getInteractable(hit.object);
    if (interactable) return { object: hit.object, interactable };
  }
  return undefined;
}

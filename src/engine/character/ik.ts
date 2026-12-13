import { Quaternion, Vector3, type Object3D } from 'three/webgpu';

/**
 * Small pose helpers layered over the AnimationMixer: a two-bone reach (an arm
 * bringing a mug to the lips) and world-space bone turns (glances, a stoop).
 */

const EPS = 1e-4;
const tmpDir = new Vector3();
const tmpBend = new Vector3();

/**
 * Where the middle joint (elbow) of a two-bone chain a→b→c goes so that the end
 * reaches `target` (or as near as the bones allow), bending toward `pole`.
 * Writes the elbow into `out` and returns it; bone lengths are kept exactly.
 */
export function twoBoneElbow(
  a: Vector3,
  b: Vector3,
  c: Vector3,
  target: Vector3,
  pole: Vector3,
  out: Vector3,
): Vector3 {
  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  const dir = tmpDir.subVectors(target, a);
  let d = dir.length();
  if (d < EPS) dir.set(0, -1, 0);
  dir.normalize();
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + EPS), l1 + l2 - EPS);
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // The bend direction: the pole's part perpendicular to the reach.
  const bend = tmpBend.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (bend.lengthSq() < EPS) {
    // Pole along the reach: bend toward any perpendicular.
    bend.set(dir.y, -dir.x, 0);
    if (bend.lengthSq() < EPS) bend.set(1, 0, 0);
  }
  bend.normalize();
  return out
    .copy(a)
    .addScaledVector(dir, l1 * cosA)
    .addScaledVector(bend, l1 * sinA);
}

const parentQ = new Quaternion();
const parentInv = new Quaternion();
const delta = new Quaternion();
const full = new Quaternion();
const fromN = new Vector3();
const toN = new Vector3();
const IDENTITY = new Quaternion();

/**
 * Turns `bone` (about its own origin) by the world-space rotation that takes
 * direction `from` to `to`, blended by `weight` (0 = unchanged, 1 = all the way).
 * The bone's parent world matrix must be current.
 */
export function aimBone(bone: Object3D, from: Vector3, to: Vector3, weight = 1): void {
  if (weight <= 0) return;
  fromN.copy(from).normalize();
  toN.copy(to).normalize();
  full.setFromUnitVectors(fromN, toN);
  // (slerpQuaternions copies its first argument into the target first, so never
  // pass the target itself as the second.)
  if (weight < 1) delta.slerpQuaternions(IDENTITY, full, weight);
  else delta.copy(full);
  turnBoneWorld(bone, delta);
}

/**
 * Applies a world-space rotation to `bone` about its own origin:
 * local' = parent⁻¹ · rotation · parent · local. The parent's world matrix must be current.
 */
export function turnBoneWorld(bone: Object3D, rotation: Quaternion): void {
  if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
  else parentQ.identity();
  parentInv.copy(parentQ).invert();
  bone.quaternion.premultiply(parentQ).premultiply(rotation).premultiply(parentInv);
}

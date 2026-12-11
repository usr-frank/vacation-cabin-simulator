import { Group } from 'three/webgpu';
import type { CharacterConfig } from '../../systems/character';

/**
 * The character rig: a small hierarchy of named pivots ("sockets") that both the
 * procedural fallback parts and the Blender-authored .glb parts attach to.
 *
 * Socket names and rest positions are shared with
 * tools/blender/build_character_parts.py; keep the two in sync.
 *
 *   root (feet, facing +Z)
 *   └─ body (overall scale)
 *      ├─ hips ─ legL/legR ─ shinL/shinR (knees)
 *      └─ spine ─ chest (breathing; torso parts live here)
 *               ├─ head
 *               └─ armL/armR ─ foreL/foreR (elbows)
 */
export const SOCKETS = [
  'hips',
  'spine',
  'head',
  'armL',
  'armR',
  'foreL',
  'foreR',
  'legL',
  'legR',
  'shinL',
  'shinR',
] as const;
export type SocketName = (typeof SOCKETS)[number];

export function isSocketName(value: unknown): value is SocketName {
  return typeof value === 'string' && (SOCKETS as readonly string[]).includes(value);
}

export const HIP_HEIGHT = 0.74;
export const SPINE_HEIGHT = 0.78;
export const NECK_HEIGHT = 0.6; // head socket above the spine socket
export const SHOULDER_HEIGHT = 0.44; // arm sockets above the spine socket
export const ELBOW_DROP = 0.27;
export const KNEE_DROP = 0.36;

export interface Proportions {
  scale: number;
  shoulderX: number;
  torsoW: number;
  hipW: number;
  legX: number;
  headScale: number;
  eyeScale: number;
  stoop: number;
  /** Width scale for .glb torso parts (authored for the male torso). */
  partTorso: number;
  /** Width scale for .glb hip/seat parts. */
  partHips: number;
}

export function proportionsFor(c: CharacterConfig): Proportions {
  const male = c.body === 'male';
  const p: Proportions = {
    scale: male ? 1 : 0.95,
    shoulderX: male ? 0.235 : 0.2,
    torsoW: male ? 1.2 : 1.04,
    hipW: male ? 1.06 : 1.14,
    legX: male ? 0.088 : 0.09,
    headScale: 1,
    eyeScale: 1,
    stoop: 0,
    partTorso: male ? 1 : 0.94,
    partHips: male ? 1 : 1.04,
  };
  if (c.age === 'young') {
    p.scale *= 0.98;
    p.headScale = 1.06;
    p.eyeScale = 1.12;
    p.torsoW *= 0.95;
    p.partTorso *= 0.985;
  } else if (c.age === 'older') {
    p.scale *= 0.97;
    p.torsoW *= 1.06;
    p.hipW *= 1.03;
    p.partTorso *= 1.04;
    p.partHips *= 1.02;
    p.stoop = 0.1;
  }
  return p;
}

export interface Skeleton {
  readonly root: Group;
  readonly body: Group;
  /** Child of the spine that breathes; torso parts attach here, not to `spine`. */
  readonly chest: Group;
  readonly sockets: Readonly<Record<SocketName, Group>>;
  readonly p: Proportions;
}

function pivot(name: string, x = 0, y = 0, z = 0): Group {
  const g = new Group();
  g.name = name;
  g.position.set(x, y, z);
  return g;
}

export function createSkeleton(config: CharacterConfig): Skeleton {
  const p = proportionsFor(config);
  const root = pivot('character');
  const body = pivot('body');
  body.scale.setScalar(p.scale);
  root.add(body);

  const hips = pivot('hips', 0, HIP_HEIGHT);
  const spine = pivot('spine', 0, SPINE_HEIGHT);
  spine.rotation.x = p.stoop;
  const chest = pivot('chest');
  const head = pivot('head', 0, NECK_HEIGHT);
  head.rotation.x = -p.stoop * 0.8;
  head.scale.setScalar(p.headScale);
  spine.add(chest, head);
  body.add(hips, spine);

  const armL = pivot('armL', p.shoulderX, SHOULDER_HEIGHT);
  const armR = pivot('armR', -p.shoulderX, SHOULDER_HEIGHT);
  const foreL = pivot('foreL', 0, -ELBOW_DROP);
  const foreR = pivot('foreR', 0, -ELBOW_DROP);
  armL.add(foreL);
  armR.add(foreR);
  spine.add(armL, armR);

  const legL = pivot('legL', p.legX);
  const legR = pivot('legR', -p.legX);
  const shinL = pivot('shinL', 0, -KNEE_DROP);
  const shinR = pivot('shinR', 0, -KNEE_DROP);
  legL.add(shinL);
  legR.add(shinR);
  hips.add(legL, legR);

  return {
    root,
    body,
    chest,
    sockets: { hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR },
    p,
  };
}

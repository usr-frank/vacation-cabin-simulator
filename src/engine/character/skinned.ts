import {
  AnimationClip,
  AnimationMixer,
  Group,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  type AnimationAction,
  type KeyframeTrack,
  type Material,
  type Object3D,
  type SkinnedMesh,
} from 'three/webgpu';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { CharacterConfig } from '../../systems/character';
import type { ResourceBag } from '../disposal';
import type { RigPose } from './animate';
import { aimBone, turnBoneWorld, twoBoneElbow } from './ik';
import type { PartSet } from './parts';

/**
 * Skinned characters (Milestone 11): the Quaternius-based meshes from
 * character_<body>.glb animated by an AnimationMixer with the shared clips from
 * anims.glb, retargeted by bone name onto each body's skeleton.
 *
 * Mesh nodes carry a `part` extra (tools/blender/build_character_skinned.py):
 *   skin      head + hands, always shown
 *   skinFor   the bare skin one outfit leaves visible (`outfit` extra)
 *   eyes, brows, glasses (older adults only)
 *   hair      one per hairstyle (`variant` extra = HairStyleId)
 *   outfit    one per outfit (`variant` extra = OutfitId)
 * Materials named Skin, Hair* and Brow* are tinted per character.
 */

export const CLIP_NAMES = {
  idle: 'Idle_Loop',
  walk: 'Walk_Loop',
  jog: 'Jog_Fwd_Loop',
  sit: 'Sitting_Idle_Loop',
} as const;
type ClipKey = keyof typeof CLIP_NAMES;

/** Where the pelvis sits (character space, metres) on the rocking chair or canoe seat. */
export const SEAT_PELVIS = new Vector3(0, 0.5, -0.02);

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Smooth 1D value noise in [-1, 1], for idle glances. */
function wander(t: number, seed: number): number {
  return (
    Math.sin(t * 0.31 + seed) * 0.6 +
    Math.sin(t * 0.73 + seed * 2.1) * 0.3 +
    Math.sin(t * 1.37 + seed * 3.7) * 0.1
  );
}

// --- Retargeting -------------------------------------------------------------------

/** Rest-pose local rotation/position of every named node under a root. */
export interface RestPose {
  readonly rotations: ReadonlyMap<string, Quaternion>;
  readonly positions: ReadonlyMap<string, Vector3>;
}

export function restPoseOf(root: Object3D): RestPose {
  const rotations = new Map<string, Quaternion>();
  const positions = new Map<string, Vector3>();
  root.traverse((o) => {
    if (!o.name) return;
    const name = PropertyBinding.sanitizeNodeName(o.name);
    rotations.set(name, o.quaternion.clone());
    positions.set(name, o.position.clone());
  });
  return { rotations, positions };
}

/**
 * Re-expresses a clip made for one skeleton on another with the same bone names:
 * each rotation key keeps its offset from the source rest pose
 * (target = targetRest · sourceRest⁻¹ · key); only the `rootBone` keeps a
 * position track, its offset from rest scaled by `ratio` (the bodies' size
 * ratio). Scale tracks and other position tracks are dropped, so bone lengths
 * stay the target body's own.
 */
export function retargetClip(
  clip: AnimationClip,
  source: RestPose,
  target: RestPose,
  ratio: number,
  rootBone = 'pelvis',
): AnimationClip {
  const tracks: KeyframeTrack[] = [];
  const corr = new Quaternion();
  const q = new Quaternion();
  for (const track of clip.tracks) {
    const { nodeName, propertyName } = PropertyBinding.parseTrackName(track.name);
    const tRot = target.rotations.get(nodeName);
    const sRot = source.rotations.get(nodeName);
    if (!tRot || !sRot) continue;
    if (propertyName === 'quaternion') {
      corr.copy(sRot).invert().premultiply(tRot);
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < values.length; i += 4) {
        q.fromArray(track.values, i).premultiply(corr).normalize();
        q.toArray(values, i);
      }
      tracks.push(
        new QuaternionKeyframeTrack(track.name, Array.from(track.times), Array.from(values)),
      );
    } else if (propertyName === 'position' && nodeName === rootBone) {
      const tPos = target.positions.get(nodeName);
      const sPos = source.positions.get(nodeName);
      if (!tPos || !sPos) continue;
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < values.length; i += 3) {
        values[i] = tPos.x + ((track.values[i] ?? 0) - sPos.x) * ratio;
        values[i + 1] = tPos.y + ((track.values[i + 1] ?? 0) - sPos.y) * ratio;
        values[i + 2] = tPos.z + ((track.values[i + 2] ?? 0) - sPos.z) * ratio;
      }
      tracks.push(new VectorKeyframeTrack(track.name, Array.from(track.times), Array.from(values)));
    }
  }
  return new AnimationClip(clip.name, clip.duration, tracks);
}

// --- Per-body templates (retargeted clips, cached) ------------------------------

interface Template {
  readonly anims: PartSet;
  readonly clips: Readonly<Record<ClipKey, AnimationClip>>;
  /** Metres covered by one walk cycle at the clip's natural speed (this body's size). */
  readonly walkCycle: number;
  /** Pelvis position (model space) in the sitting clip. */
  readonly sitPelvis: Vector3;
}

const templates = new WeakMap<Group, Template>();

function worldY(root: Object3D, name: string): number {
  const node = root.getObjectByName(name);
  if (!node) return 1;
  root.updateMatrixWorld(true);
  return node.getWorldPosition(new Vector3()).y;
}

function templateFor(body: PartSet, anims: PartSet): Template | undefined {
  const cached = templates.get(body.scene);
  if (cached && cached.anims === anims) return cached;
  const source = restPoseOf(anims.scene);
  const target = restPoseOf(body.scene);
  const ratio = worldY(body.scene, 'pelvis') / worldY(anims.scene, 'pelvis');
  const clips: Partial<Record<ClipKey, AnimationClip>> = {};
  for (const key of Object.keys(CLIP_NAMES) as ClipKey[]) {
    const clip = anims.animations.find((c) => c.name === CLIP_NAMES[key]);
    if (!clip) return undefined;
    clips[key] = retargetClip(clip, source, target, ratio);
  }
  const full = clips as Record<ClipKey, AnimationClip>;
  const armature = anims.scene.getObjectByName('Armature');
  const walkSpeed = Number(armature?.userData['walkSpeed'] ?? 0.98) * ratio;

  // Measure the seated pelvis once on a throwaway clone (never rendered).
  const probe = cloneSkinned(body.scene);
  const mixer = new AnimationMixer(probe);
  mixer.clipAction(full.sit).play();
  mixer.update(0);
  probe.updateMatrixWorld(true);
  const sitPelvis =
    probe.getObjectByName('pelvis')?.getWorldPosition(new Vector3()) ?? new Vector3(0, 0.55, 0);
  mixer.stopAllAction();
  mixer.uncacheRoot(probe);

  const template: Template = {
    anims,
    clips: full,
    walkCycle: walkSpeed * full.walk.duration,
    sitPelvis,
  };
  templates.set(body.scene, template);
  return template;
}

// --- The rig -------------------------------------------------------------------

export interface SkinnedRig {
  readonly root: Group;
  readonly hand: Object3D;
  readonly head: Object3D;
  readonly sipAmount: number;
  update(dt: number, speed: number, pose: RigPose): void;
  dispose(): void;
}

function isSkinned(o: Object3D): o is SkinnedMesh {
  return (o as SkinnedMesh).isSkinnedMesh === true;
}

/** Which tagged parts this character shows. */
export function keepsPart(data: Record<string, unknown>, config: CharacterConfig): boolean {
  switch (data['part']) {
    case 'skin':
    case 'eyes':
    case 'brows':
      return true;
    case 'glasses':
      return config.age === 'older';
    case 'skinFor':
      return data['outfit'] === config.outfit;
    case 'hair':
      return data['variant'] === config.hairStyle;
    case 'outfit':
      return data['variant'] === config.outfit;
    default:
      return true; // armature, bones
  }
}

const AGE_SCALE = { young: 0.98, adult: 1, older: 0.97 } as const;
/** Idle softening (radians / blend): legs in, arms closer, fingers relaxed. */
const STANCE_IN = 0.065;
const ARMS_IN = 0.12;
const FINGERS_RELAX = 0.45;

/**
 * Builds a skinned character, or undefined if the files don't hold what it needs
 * (the caller then falls back to the procedural rig).
 */
export function buildSkinnedRig(
  config: CharacterConfig,
  body: PartSet,
  anims: PartSet,
  tint: (m: Material) => Material,
  bag: ResourceBag,
): SkinnedRig | undefined {
  const tpl = templateFor(body, anims);
  if (!tpl) return undefined;

  const model = cloneSkinned(body.scene);
  const drop: Object3D[] = [];
  model.traverse((o) => {
    if (!keepsPart(o.userData, config)) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  const meshes: SkinnedMesh[] = [];
  model.traverse((o) => {
    if (!isSkinned(o)) return;
    meshes.push(o);
    o.castShadow = true;
    o.frustumCulled = false; // bounds are the bind pose; animation moves past them
    o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
  });

  const find = (name: string): Object3D => model.getObjectByName(name) ?? model;
  const bones = {
    pelvis: find('pelvis'),
    spine: find('spine_02'),
    neck: find('neck_01'),
    head: find('Head'),
    upper: find('upperarm_r'),
    lower: find('lowerarm_r'),
    hand: find('hand_r'),
    thighL: find('thigh_l'),
    thighR: find('thigh_r'),
    footL: find('foot_l'),
    footR: find('foot_r'),
    armL: find('upperarm_l'),
  };
  // Fingers and their bind pose, to relax the clips' half-clenched hands.
  const fingers: { bone: Object3D; rest: Quaternion; right: boolean }[] = [];
  model.traverse((o) => {
    const m = /^(thumb|index|middle|ring|pinky)_0[123]_([lr])$/.exec(o.name);
    if (m) fingers.push({ bone: o, rest: o.quaternion.clone(), right: m[2] === 'r' });
  });
  if (config.age === 'young') bones.head.scale.setScalar(1.04);

  // root (placed by the game) → seat (sitting offset) → scaler (age) → model
  const root = new Group();
  root.name = 'character';
  const seat = new Group();
  const scaler = new Group();
  const scale = AGE_SCALE[config.age];
  scaler.scale.setScalar(scale);
  scaler.add(model);
  seat.add(scaler);
  root.add(seat);

  // The mug's anchor: in the palm, a little toward the knuckles.
  const palm = new Group();
  palm.name = 'palm';
  const knuckle = bones.hand.getObjectByName('middle_01_r');
  if (knuckle) palm.position.copy(knuckle.position).multiplyScalar(0.6);
  bones.hand.add(palm);

  const mixer = new AnimationMixer(model);
  const actions = {} as Record<ClipKey, AnimationAction>;
  for (const key of Object.keys(CLIP_NAMES) as ClipKey[]) {
    const action = mixer.clipAction(tpl.clips[key]);
    action.enabled = true;
    action.setEffectiveWeight(key === 'idle' ? 1 : 0);
    action.play();
    actions[key] = action;
  }
  actions.idle.time = Math.random() * tpl.clips.idle.duration; // companions don't breathe in step
  // Walk and jog share one phase (both clips start on the left foot).
  const walkDur = tpl.clips.walk.duration;
  const jogDur = tpl.clips.jog.duration;
  const seatDelta = new Vector3().copy(SEAT_PELVIS).addScaledVector(tpl.sitPelvis, -scale);

  let time = Math.random() * 20;
  const seed = Math.random() * 10;
  let move = 0;
  let jogW = 0;
  let sitting = 0;
  let sipping = 0;

  // Scratch vectors for the overlays.
  const rootQ = new Quaternion();
  const turn = new Quaternion();
  const axis = new Vector3();
  const up = new Vector3();
  const fwd = new Vector3();
  const right = new Vector3();
  const shoulder = new Vector3();
  const elbow = new Vector3();
  const wrist = new Vector3();
  const anchor = new Vector3();
  const target = new Vector3();
  const pole = new Vector3();
  const elbowTo = new Vector3();
  const v1 = new Vector3();
  const v2 = new Vector3();

  const update = (dt: number, speed: number, pose: RigPose): void => {
    time += dt;
    const k = 1 - Math.exp(-8 * dt);
    move += (smoothstep(0.05, 0.6, speed) - move) * k;
    jogW += (smoothstep(1.7, 2.7, speed) - jogW) * k;
    sitting += ((pose.sit ? 1 : 0) - sitting) * (1 - Math.exp(-5 * dt));
    sipping += ((pose.sip ? 1 : 0) - sipping) * (1 - Math.exp(-3.5 * dt));
    const s = smoothstep(0, 1, sitting);
    const stand = 1 - s;

    // Locomotion: one shared cycle rate. Walking matches its stride to the ground
    // speed; the jog clip's stride is longer than our top speed, so it runs at a
    // natural cadence instead.
    const rateWalk = speed / (tpl.walkCycle * scale);
    const rateJog = (0.8 + 0.2 * clamp01((speed - 2.4) / 0.8)) / jogDur;
    const rate = Math.max(lerp(rateWalk, rateJog, jogW), 0.5 / walkDur);
    actions.walk.timeScale = rate * walkDur;
    actions.jog.timeScale = rate * jogDur;
    actions.idle.setEffectiveWeight((1 - move) * stand);
    actions.walk.setEffectiveWeight(move * (1 - jogW) * stand);
    actions.jog.setEffectiveWeight(move * jogW * stand);
    actions.sit.setEffectiveWeight(s);
    mixer.update(dt);

    seat.position.copy(seatDelta).multiplyScalar(s);

    // Overlays, in the character's own frame (it may be turned and rocking).
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(rootQ);
    up.set(0, 1, 0).applyQuaternion(rootQ);
    fwd.set(0, 0, 1).applyQuaternion(rootQ);
    right.set(-1, 0, 0).applyQuaternion(rootQ);

    // A softer standing idle: the Quaternius idle is a wide "ready" stance, so bring
    // the feet and arms in a little and let the fingers relax.
    const calm = (1 - move) * stand;
    if (calm > 0.01) {
      for (const [thigh, foot, side] of [
        [bones.thighL, bones.footL, -1],
        [bones.thighR, bones.footR, 1],
      ] as const) {
        turn.setFromAxisAngle(fwd, side * STANCE_IN * calm);
        turnBoneWorld(thigh, turn);
        turnBoneWorld(foot, turn.invert()); // feet stay flat
      }
      turnBoneWorld(bones.armL, turn.setFromAxisAngle(fwd, -ARMS_IN * calm));
      turnBoneWorld(bones.upper, turn.setFromAxisAngle(fwd, ARMS_IN * calm * (1 - sipping)));
    }
    for (const f of fingers) {
      const w = FINGERS_RELAX * calm * (f.right ? 1 - sipping : 1);
      if (w > 0.01) f.bone.quaternion.slerp(f.rest, w);
    }

    if (config.age === 'older') {
      // A gentle stoop, head kept level.
      axis.set(1, 0, 0).applyQuaternion(rootQ);
      turnBoneWorld(bones.spine, turn.setFromAxisAngle(axis, 0.1 * (1 - 0.5 * s)));
      turnBoneWorld(bones.neck, turn.setFromAxisAngle(axis, -0.07 * (1 - 0.5 * s)));
    }

    // Idle glances (calmer while walking or sipping).
    const idle = (1 - move) * (1 - sipping);
    if (idle > 0.01) {
      turnBoneWorld(bones.head, turn.setFromAxisAngle(up, idle * 0.22 * wander(time, seed)));
    }

    // Sipping: bring the palm (and its mug) up in front of the lips.
    const q = smoothstep(0, 1, sipping);
    if (q > 0.001) {
      const sip = 0.5 + 0.5 * Math.sin(time * 2.2);
      bones.upper.getWorldPosition(shoulder);
      bones.lower.getWorldPosition(elbow);
      bones.hand.getWorldPosition(wrist);
      palm.getWorldPosition(anchor);
      bones.head.getWorldPosition(target);
      target
        .addScaledVector(fwd, 0.15 * scale)
        .addScaledVector(up, (-0.085 - 0.02 * sip) * scale)
        .sub(v1.subVectors(anchor, wrist)); // where the wrist must be
      pole.copy(right).multiplyScalar(0.7).addScaledVector(up, -1).addScaledVector(fwd, -0.3);
      twoBoneElbow(shoulder, elbow, wrist, target, pole, elbowTo);
      aimBone(bones.upper, v1.subVectors(elbow, shoulder), v2.subVectors(elbowTo, shoulder), q);
      bones.lower.getWorldPosition(elbow);
      bones.hand.getWorldPosition(wrist);
      aimBone(bones.lower, v1.subVectors(wrist, elbow), v2.subVectors(target, elbow), q);
      // Head dips to the mug on each sip.
      axis.set(1, 0, 0).applyQuaternion(rootQ);
      turnBoneWorld(bones.head, turn.setFromAxisAngle(axis, 0.08 * q * sip));
    }
  };

  update(0, 0, { sit: false, sip: false });

  let disposed = false;
  return {
    root,
    hand: palm,
    head: bones.head,
    get sipAmount() {
      return sipping;
    },
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      root.removeFromParent();
      for (const m of meshes) m.skeleton.dispose();
      void bag; // tinted materials are released by the caller's bag
    },
  };
}

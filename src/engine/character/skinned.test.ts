import { describe, expect, it } from 'vitest';
import {
  AnimationClip,
  Bone,
  Group,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three/webgpu';
import { defaultCharacter, type CharacterConfig } from '../../systems/character';
import { aimBone, twoBoneElbow } from './ik';
import { keepsPart, restPoseOf, retargetClip } from './skinned';

const close = (a: Vector3, b: Vector3, eps = 1e-5): boolean => a.distanceTo(b) < eps;

describe('twoBoneElbow', () => {
  const a = new Vector3(0, 1.4, 0);
  const b = new Vector3(0, 1.1, 0);
  const c = new Vector3(0, 0.85, 0);
  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);

  it('keeps both bone lengths and reaches a reachable target', () => {
    const target = new Vector3(0.1, 1.45, 0.25);
    const elbow = twoBoneElbow(a, b, c, target, new Vector3(0, -1, 0), new Vector3());
    expect(elbow.distanceTo(a)).toBeCloseTo(l1, 5);
    expect(elbow.distanceTo(target)).toBeCloseTo(l2, 4);
  });

  it('bends toward the pole', () => {
    const target = new Vector3(0, 1.4, 0.3);
    const down = twoBoneElbow(a, b, c, target, new Vector3(0, -1, 0), new Vector3());
    const up = twoBoneElbow(a, b, c, target, new Vector3(0, 1, 0), new Vector3());
    expect(down.y).toBeLessThan(1.4);
    expect(up.y).toBeGreaterThan(1.4);
  });

  it('straightens toward a target out of reach', () => {
    const target = new Vector3(0, 1.4, 2);
    const elbow = twoBoneElbow(a, b, c, target, new Vector3(0, -1, 0), new Vector3());
    expect(elbow.distanceTo(a)).toBeCloseTo(l1, 5);
    expect(elbow.z).toBeCloseTo(l1, 2); // almost straight along the reach
  });
});

describe('aimBone', () => {
  it('turns a bone so its child points at the new direction, partly when weighted', () => {
    const parent = new Bone();
    parent.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.7); // an arbitrary parent turn
    const bone = new Bone();
    const child = new Bone();
    child.position.set(0, -0.3, 0);
    parent.add(bone);
    bone.add(child);
    const dir = (): Vector3 => {
      const p0 = bone.getWorldPosition(new Vector3());
      return child.getWorldPosition(new Vector3()).sub(p0).normalize();
    };
    const from = dir();
    const to = new Vector3(0, 0, 1);
    const start = bone.quaternion.clone();
    aimBone(bone, from, to, 0.5);
    const half = dir();
    expect(half.angleTo(from)).toBeCloseTo(from.angleTo(to) / 2, 4);
    bone.quaternion.copy(start);
    aimBone(bone, from, to, 1);
    expect(close(dir(), to)).toBe(true);
  });
});

describe('retargetClip', () => {
  /** A two-bone "skeleton": pelvis → spine. */
  function skeleton(pelvisY: number, spineRest: Quaternion): Group {
    const root = new Group();
    const pelvis = new Bone();
    pelvis.name = 'pelvis';
    pelvis.position.set(0, pelvisY, 0);
    const spine = new Bone();
    spine.name = 'spine_01';
    spine.quaternion.copy(spineRest);
    pelvis.add(spine);
    root.add(pelvis);
    return root;
  }

  it('keeps each key’s offset from rest and scales the pelvis motion', () => {
    const srcRest = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.2);
    const tgtRest = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.35);
    const source = skeleton(1, srcRest);
    const target = skeleton(0.9, tgtRest);
    const bend = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.5);
    const key = srcRest.clone().multiply(bend); // bent in the bone's own frame
    const clip = new AnimationClip('Test', 1, [
      new QuaternionKeyframeTrack('spine_01.quaternion', [0], key.toArray()),
      new VectorKeyframeTrack('pelvis.position', [0], [0, 0.8, 0.1]),
      new VectorKeyframeTrack('spine_01.position', [0], [5, 5, 5]),
      new VectorKeyframeTrack('spine_01.scale', [0], [2, 2, 2]),
    ]);
    const out = retargetClip(clip, restPoseOf(source), restPoseOf(target), 0.9);
    expect(out.tracks.map((t) => t.name)).toEqual(['spine_01.quaternion', 'pelvis.position']);
    const q = new Quaternion().fromArray(out.tracks[0]?.values ?? []);
    const want = tgtRest.clone().multiply(bend);
    expect(q.angleTo(want)).toBeLessThan(1e-5);
    const p = Array.from(out.tracks[1]?.values ?? []);
    expect(p[1]).toBeCloseTo(0.9 + (0.8 - 1) * 0.9, 5);
    expect(p[2]).toBeCloseTo(0.1 * 0.9, 5);
  });
});

describe('keepsPart', () => {
  const config: CharacterConfig = {
    ...defaultCharacter(),
    hairStyle: 'bob',
    outfit: 'knit',
    age: 'adult',
  };

  it('picks one hairstyle, one outfit and its bare skin; glasses only for older adults', () => {
    expect(keepsPart({ part: 'skin' }, config)).toBe(true);
    expect(keepsPart({ part: 'hair', variant: 'bob' }, config)).toBe(true);
    expect(keepsPart({ part: 'hair', variant: 'long' }, config)).toBe(false);
    expect(keepsPart({ part: 'outfit', variant: 'knit' }, config)).toBe(true);
    expect(keepsPart({ part: 'outfit', variant: 'puffer' }, config)).toBe(false);
    expect(keepsPart({ part: 'skinFor', outfit: 'knit' }, config)).toBe(true);
    expect(keepsPart({ part: 'skinFor', outfit: 'overalls' }, config)).toBe(false);
    expect(keepsPart({ part: 'glasses' }, config)).toBe(false);
    expect(keepsPart({ part: 'glasses' }, { ...config, age: 'older' })).toBe(true);
    expect(keepsPart({}, config)).toBe(true); // bones, armature
  });
});

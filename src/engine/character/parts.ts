import type { AnimationClip, Group } from 'three/webgpu';
import type { BodyType, CharacterConfig } from '../../systems/character';
import { hasAsset, loadGltf } from '../assets';
import { disposeObject } from '../disposal';

/**
 * Blender-built skinned character files (public/assets/characters/*.glb), made by
 * tools/blender/build_character_skinned.py from the CC0 Quaternius packs:
 *
 *   character_male.glb / character_female.glb  a skeleton plus every skinned part
 *     (skin, bare skin per outfit, eyes, brows, glasses, 6 hairstyles, 5 outfits),
 *     each mesh tagged with a `part` extra (see skinned.ts)
 *   anims.glb  the shared Idle / Walk / Jog / Sitting clips on the Quaternius rig
 *
 * Sets are loaded on demand and shared by every character that uses them
 * (reference counted). Unused sets stay cached for quick switching, but at most
 * MAX_IDLE of them: older ones are disposed (geometry + textures).
 */
export type PartSetId = `character_${BodyType}` | 'anims';

export interface PartSet {
  readonly id: PartSetId;
  /** Template scene: clone it (SkeletonUtils), never add it to a scene. */
  readonly scene: Group;
  readonly animations: readonly AnimationClip[];
}

const MAX_IDLE = 2;
const EVICT_DELAY_MS = 1500;

interface Entry {
  set: PartSet | undefined;
  /** Settles once the set is loaded or known to be unavailable. */
  pending: Promise<void> | undefined;
  settled: boolean;
  users: number;
  lastUsed: number;
}

const entries = new Map<PartSetId, Entry>();

export function partSetPath(id: PartSetId): string {
  return `characters/${id}.glb`;
}

export function partSetsFor(config: CharacterConfig): PartSetId[] {
  return [`character_${config.body}`, 'anims'];
}

function entryFor(id: PartSetId): Entry {
  let entry = entries.get(id);
  if (!entry) {
    entry = { set: undefined, pending: undefined, settled: false, users: 0, lastUsed: 0 };
    entries.set(id, entry);
  }
  return entry;
}

/** Starts loading a set (once). Resolves when it is ready or known to be missing. */
export function loadPartSet(id: PartSetId): Promise<void> {
  const entry = entryFor(id);
  if (entry.settled) return Promise.resolve();
  entry.pending ??= (async () => {
    const path = partSetPath(id);
    const gltf = hasAsset(path) ? await loadGltf(path) : undefined;
    // The entry may have been evicted while loading; only keep it if still current.
    if (entries.get(id) !== entry) {
      if (gltf) disposeObject(gltf.scene);
      return;
    }
    if (gltf) {
      entry.set = { id, scene: gltf.scene, animations: gltf.animations };
      entry.lastUsed = performance.now();
    }
    entry.settled = true;
    // No eviction here: a set that just arrived is about to be used. Eviction only
    // runs when a character releases its sets.
  })();
  return entry.pending;
}

/** True when every set this character needs is loaded or known to be unavailable. */
export function partSetsReady(config: CharacterConfig): boolean {
  return partSetsFor(config).every((id) => entries.get(id)?.settled === true);
}

export async function preparePartSets(config: CharacterConfig): Promise<void> {
  await Promise.all(partSetsFor(config).map(loadPartSet));
}

/** Takes a reference to a loaded set. Pair every successful call with `releasePartSet`. */
export function acquirePartSet(id: PartSetId): PartSet | undefined {
  const entry = entries.get(id);
  if (!entry?.set) {
    void loadPartSet(id); // for next time
    return undefined;
  }
  entry.users++;
  entry.lastUsed = performance.now();
  return entry.set;
}

export function releasePartSet(id: PartSetId): void {
  const entry = entries.get(id);
  if (!entry || entry.users === 0) return;
  entry.users--;
  entry.lastUsed = performance.now();
  scheduleEviction();
}

let evictTimer: ReturnType<typeof setTimeout> | undefined;

/** Evicts shortly after a release, so swapping one character for another
 * (release, then acquire) never throws away a set that is about to be reused. */
function scheduleEviction(): void {
  if (evictTimer !== undefined) return;
  evictTimer = setTimeout(() => {
    evictTimer = undefined;
    evictIdle();
  }, EVICT_DELAY_MS);
}

/** Disposes the least recently used unused sets beyond MAX_IDLE. */
function evictIdle(): void {
  const idle = [...entries.entries()]
    .filter(([, e]) => e.set && e.users === 0)
    .sort(([, a], [, b]) => a.lastUsed - b.lastUsed);
  while (idle.length > MAX_IDLE) {
    const next = idle.shift();
    if (!next) break;
    const [id, entry] = next;
    if (entry.set) disposeObject(entry.set.scene);
    entries.delete(id);
  }
}

/** Debug/test helper: what is cached and who uses it. */
export function partSetStats(): { id: PartSetId; loaded: boolean; users: number }[] {
  return [...entries.entries()].map(([id, e]) => ({
    id,
    loaded: Boolean(e.set),
    users: e.users,
  }));
}

import type { Object3D } from 'three/webgpu';
import type { CharacterConfig, OutfitId } from '../../systems/character';
import { hasAsset, loadModel } from '../assets';
import { disposeObject } from '../disposal';
import { isSocketName, type SocketName } from './rig';

/**
 * Blender-authored character parts (public/assets/characters/*.glb), made by
 * tools/blender/build_character_parts.py.
 *
 * Each file is a "set" with one shared texture atlas: body (male/female), hair
 * (6 styles) and one file per outfit. A set's variants are empties carrying
 * `slot` and `variant` extras; their children are parts with a `socket` extra
 * (and optionally `optional`: "glasses" | "bareArms").
 *
 * Sets are loaded on demand and shared by every character that uses them
 * (reference counted). Unused sets stay cached for quick switching, but at most
 * MAX_IDLE of them: older ones are disposed (geometry + textures).
 */
export type PartSetId = 'body' | 'hair' | `outfit_${OutfitId}`;

export interface PartTemplate {
  readonly socket: SocketName;
  readonly optional: string | undefined;
  /** Template object, posed at its socket's origin. Clone it; never add it to a scene. */
  readonly object: Object3D;
}

export interface PartVariant {
  readonly extras: Readonly<Record<string, unknown>>;
  readonly parts: readonly PartTemplate[];
}

export interface PartSet {
  readonly id: PartSetId;
  readonly variants: ReadonlyMap<string, PartVariant>;
}

const MAX_IDLE = 2;
const EVICT_DELAY_MS = 1500;

interface Entry {
  set: PartSet | undefined;
  root: Object3D | undefined;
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
  return ['body', 'hair', `outfit_${config.outfit}`];
}

function entryFor(id: PartSetId): Entry {
  let entry = entries.get(id);
  if (!entry) {
    entry = {
      set: undefined,
      root: undefined,
      pending: undefined,
      settled: false,
      users: 0,
      lastUsed: 0,
    };
    entries.set(id, entry);
  }
  return entry;
}

function parse(id: PartSetId, root: Object3D): PartSet {
  const variants = new Map<string, PartVariant>();
  root.traverse((node) => {
    const variant: unknown = node.userData['variant'];
    if (typeof variant !== 'string') return;
    const parts: PartTemplate[] = [];
    for (const child of node.children) {
      const socket: unknown = child.userData['socket'];
      if (!isSocketName(socket)) continue;
      const optional: unknown = child.userData['optional'];
      parts.push({
        socket,
        optional: typeof optional === 'string' ? optional : undefined,
        object: child,
      });
    }
    variants.set(variant, { extras: { ...node.userData }, parts });
  });
  return { id, variants };
}

/** Starts loading a set (once). Resolves when it is ready or known to be missing. */
export function loadPartSet(id: PartSetId): Promise<void> {
  const entry = entryFor(id);
  if (entry.settled) return Promise.resolve();
  entry.pending ??= (async () => {
    const path = partSetPath(id);
    const root = hasAsset(path) ? await loadModel(path) : undefined;
    // The entry may have been evicted while loading; only keep it if still current.
    if (entries.get(id) !== entry) {
      if (root) disposeObject(root);
      return;
    }
    if (root) {
      entry.root = root;
      entry.set = parse(id, root);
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
    if (entry.root) disposeObject(entry.root);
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

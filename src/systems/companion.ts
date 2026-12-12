// The first companion NPC: pure, deterministic rules. No Three.js imports.
//
// The companion always uses the opposite body type to the player, and a name,
// haircut, skin tone, outfit and hair colour the player isn't using. The choice is
// derived from the player's config (no Math.random), so a save migration produces
// the same companion every time.

import {
  HAIR_COLORS,
  NAMES,
  OUTFITS,
  SKIN_TONES,
  isCharacterConfig,
  type BodyType,
  type CharacterConfig,
  type HairStyleId,
} from './character';

/** Scenic stops on the companion's stroll, in loop order (two indoors, two by the lake). */
export const NPC_STOPS = [
  'porch_view',
  'stove_warmup', // inside: warming up by the woodstove
  'admire_interior', // inside: taking in the cabin
  'woodpile_check',
  'clearing_stroll',
  'firepit_warmth', // by the stone firepit, looking out over the lake
  'dock_view', // at the end of the dock
  'pine_edge',
] as const;
export type NpcStopId = (typeof NPC_STOPS)[number];

export function isNpcStop(value: unknown): value is NpcStopId {
  return typeof value === 'string' && (NPC_STOPS as readonly string[]).includes(value);
}

export function nextStop(stop: NpcStopId): NpcStopId {
  const i = NPC_STOPS.indexOf(stop);
  return NPC_STOPS[(i + 1) % NPC_STOPS.length] ?? 'porch_view';
}

/** What the save file keeps about the companion. */
export interface CompanionSave {
  character: CharacterConfig;
  /** The stop they were last at (they resume their stroll from there). */
  stop: NpcStopId;
}

/** Cozy haircut presets per body type (any style is allowed; these just suit them). */
const HAIR_PRESETS: Record<BodyType, readonly HairStyleId[]> = {
  male: ['swept', 'crop', 'curly'],
  female: ['long', 'bun', 'bob', 'curly'],
};

/** FNV-1a over the player's config: a stable seed. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function choose<T>(list: readonly T[], seed: number, salt: number): T {
  const item = list[(seed + salt * 2654435761) % list.length];
  if (item === undefined) throw new Error('choose() from an empty list');
  return item;
}

/** A companion for this player: opposite body, nothing else shared. */
export function createCompanion(player: CharacterConfig): CharacterConfig {
  const seed = hash(JSON.stringify(player));
  const body: BodyType = player.body === 'male' ? 'female' : 'male';
  const hairStyles = HAIR_PRESETS[body].filter((h) => h !== player.hairStyle);
  // Silver hair only for older companions; never the player's colour.
  const hairColors = HAIR_COLORS.filter(
    (c) => c.id !== player.hairColor && (c.id !== 'silver' || player.age === 'older'),
  );
  return {
    body,
    age: player.age, // a peer of the player
    skin: choose(
      SKIN_TONES.filter((s) => s.id !== player.skin),
      seed,
      1,
    ).id,
    hairStyle: choose(hairStyles, seed, 2),
    hairColor: choose(hairColors, seed, 3).id,
    outfit: choose(
      OUTFITS.filter((o) => o.id !== player.outfit),
      seed,
      4,
    ).id,
    name: choose(
      NAMES.filter((n) => n !== player.name),
      seed,
      5,
    ),
  };
}

/** True if `companion` is a valid config that still contrasts with `player`. */
export function companionFits(player: CharacterConfig, companion: unknown): boolean {
  if (!isCharacterConfig(companion)) return false;
  return (
    companion.body !== player.body &&
    companion.name !== player.name &&
    companion.hairStyle !== player.hairStyle &&
    companion.skin !== player.skin &&
    companion.outfit !== player.outfit
  );
}

/**
 * Keeps the existing companion if it still fits the player (e.g. after the player
 * only changed hair colour); otherwise generates a new one.
 */
export function ensureCompanion(
  player: CharacterConfig,
  existing: CompanionSave | null | undefined,
): CompanionSave {
  if (existing && companionFits(player, existing.character) && isNpcStop(existing.stop)) {
    return existing;
  }
  return { character: createCompanion(player), stop: existing?.stop ?? 'porch_view' };
}

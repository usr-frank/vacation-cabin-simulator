// Pure, serializable character definition. No Three.js imports in src/systems/.
// The engine turns a CharacterConfig into meshes (src/engine/character/).

export type BodyType = 'male' | 'female';
export type AgeGroup = 'young' | 'adult' | 'older';

export interface Option<Id extends string = string> {
  id: Id;
  label: string;
}

export interface Swatch extends Option {
  color: string;
}

export const BODY_TYPES: readonly Option<BodyType>[] = [
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' },
];

export const AGE_GROUPS: readonly Option<AgeGroup>[] = [
  { id: 'young', label: 'Young Adult' },
  { id: 'adult', label: 'Adult' },
  { id: 'older', label: 'Older Adult' },
];

export const SKIN_TONES: readonly Swatch[] = [
  { id: 'porcelain', label: 'Porcelain', color: '#f6d9c6' },
  { id: 'peach', label: 'Peach', color: '#efc3a2' },
  { id: 'honey', label: 'Honey', color: '#dfa77f' },
  { id: 'golden', label: 'Golden', color: '#c98d63' },
  { id: 'caramel', label: 'Caramel', color: '#a96f49' },
  { id: 'chestnut', label: 'Chestnut', color: '#8a5537' },
  { id: 'cocoa', label: 'Cocoa', color: '#6a3f28' },
  { id: 'espresso', label: 'Espresso', color: '#4b2b1b' },
];

export type HairStyleId = 'crop' | 'swept' | 'curly' | 'bob' | 'long' | 'bun';
export const HAIR_STYLES: readonly Option<HairStyleId>[] = [
  { id: 'crop', label: 'Short Crop' },
  { id: 'swept', label: 'Swept Quiff' },
  { id: 'curly', label: 'Curls' },
  { id: 'bob', label: 'Bob' },
  { id: 'long', label: 'Long' },
  { id: 'bun', label: 'Top Bun' },
];

export const HAIR_COLORS: readonly Swatch[] = [
  { id: 'black', label: 'Black', color: '#211a16' },
  { id: 'dark-brown', label: 'Dark Brown', color: '#3e2819' },
  { id: 'chestnut', label: 'Chestnut', color: '#6e3c22' },
  { id: 'auburn', label: 'Auburn', color: '#94401f' },
  { id: 'honey', label: 'Honey Blonde', color: '#c79a5a' },
  { id: 'silver', label: 'Silver', color: '#b8b3ab' },
];

export type OutfitId = 'flannel' | 'knit' | 'puffer' | 'overalls' | 'fleece';
export interface Outfit extends Option<OutfitId> {
  /** Representative colours, also used for the UI preview dots. */
  top: string;
  bottom: string;
}
export const OUTFITS: readonly Outfit[] = [
  { id: 'flannel', label: 'Flannel & Jeans', top: '#b23a2e', bottom: '#3f5f86' },
  { id: 'knit', label: 'Knit Sweater', top: '#e9dcc2', bottom: '#6b4a33' },
  { id: 'puffer', label: 'Puffer Vest', top: '#cf6a2f', bottom: '#b59b74' },
  { id: 'overalls', label: 'Overalls', top: '#e2b445', bottom: '#4a6d8c' },
  { id: 'fleece', label: 'Fleece', top: '#3f6b4f', bottom: '#3a3d42' },
];

export const NAMES: readonly string[] = [
  'Juniper',
  'Rowan',
  'Hazel',
  'Alder',
  'Wren',
  'Maple',
  'Birch',
  'Clover',
  'Sage',
  'Aspen',
];

export interface CharacterConfig {
  body: BodyType;
  age: AgeGroup;
  skin: string;
  hairStyle: HairStyleId;
  hairColor: string;
  outfit: OutfitId;
  name: string;
}

export function defaultCharacter(): CharacterConfig {
  return {
    body: 'female',
    age: 'adult',
    skin: 'honey',
    hairStyle: 'bob',
    hairColor: 'chestnut',
    outfit: 'flannel',
    name: 'Hazel',
  };
}

function pick<T>(list: readonly T[], rand: () => number): T | undefined {
  return list[Math.floor(rand() * list.length)];
}

export function randomCharacter(rand: () => number = Math.random): CharacterConfig {
  const d = defaultCharacter();
  return {
    body: pick(BODY_TYPES, rand)?.id ?? d.body,
    age: pick(AGE_GROUPS, rand)?.id ?? d.age,
    skin: pick(SKIN_TONES, rand)?.id ?? d.skin,
    hairStyle: pick(HAIR_STYLES, rand)?.id ?? d.hairStyle,
    hairColor: pick(HAIR_COLORS, rand)?.id ?? d.hairColor,
    outfit: pick(OUTFITS, rand)?.id ?? d.outfit,
    name: pick(NAMES, rand) ?? d.name,
  };
}

const hasId = (list: readonly Option[], id: unknown): boolean =>
  typeof id === 'string' && list.some((o) => o.id === id);

/** Runtime guard for saved/imported character data. */
export function isCharacterConfig(value: unknown): value is CharacterConfig {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    hasId(BODY_TYPES, v['body']) &&
    hasId(AGE_GROUPS, v['age']) &&
    hasId(SKIN_TONES, v['skin']) &&
    hasId(HAIR_STYLES, v['hairStyle']) &&
    hasId(HAIR_COLORS, v['hairColor']) &&
    hasId(OUTFITS, v['outfit']) &&
    typeof v['name'] === 'string' &&
    NAMES.includes(v['name'])
  );
}

export function swatchColor(list: readonly Swatch[], id: string): string {
  return (list.find((s) => s.id === id) ?? list[0])?.color ?? '#888888';
}

export function outfitById(id: OutfitId): Outfit {
  const found = OUTFITS.find((o) => o.id === id) ?? OUTFITS[0];
  if (!found) throw new Error('OUTFITS is empty');
  return found;
}

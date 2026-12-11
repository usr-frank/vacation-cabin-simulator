import { describe, expect, it } from 'vitest';
import type { CharacterConfig } from '../systems/character';
import { companionFits, createCompanion } from '../systems/companion';
import { createInitialState } from '../systems/state';
import {
  detectVersion,
  migrateSave,
  migrateV1toV2,
  migrateV2toV3,
  SCHEMA_VERSION,
  type SaveV1,
  type SaveV2,
} from './schema';

const hazel: CharacterConfig = {
  body: 'female',
  age: 'adult',
  skin: 'honey',
  hairStyle: 'bob',
  hairColor: 'chestnut',
  outfit: 'flannel',
  name: 'Hazel',
};

/** A Milestone 1 save, as IndexedDB stored it. */
const v1: SaveV1 = {
  version: 1,
  day: 12,
  money: 40,
  cabin: { condition: 61, firewood: 7 },
  guestbook: [{ day: 3, guest: 'Pip', note: 'Loved the porch.' }],
};

/** A Milestone 2–4 save. */
const v2: SaveV2 = { ...v1, version: 2, character: hazel };

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('detectVersion', () => {
  it('reads every known version', () => {
    expect(detectVersion({ ...v1 })).toBe(1);
    expect(detectVersion({ ...v2 })).toBe(2);
    expect(detectVersion({ schemaVersion: 3 })).toBe(3);
  });

  it('treats unversioned saves as v1 and rejects unknown markers', () => {
    expect(detectVersion({ day: 1 })).toBe(1);
    expect(detectVersion({ version: 7 })).toBeUndefined();
    expect(detectVersion({ schemaVersion: '3' })).toBeUndefined();
  });
});

describe('migration steps', () => {
  it('v1 → v2 adds an empty character', () => {
    expect(migrateV1toV2(deepFreeze({ ...v1 }))).toEqual({
      day: 12,
      money: 40,
      cabin: { condition: 61, firewood: 7 },
      guestbook: [{ day: 3, guest: 'Pip', note: 'Loved the porch.' }],
      version: 2,
      character: null,
    });
  });

  it('v2 → v3 renames version and derives a companion from the character', () => {
    const out = migrateV2toV3(deepFreeze(structuredClone(v2)));
    expect(out.schemaVersion).toBe(3);
    expect('version' in out).toBe(false);
    expect(out.character).toEqual(hazel);
    expect(out.companion).toEqual({ character: createCompanion(hazel), stop: 'porch_view' });
  });

  it('v2 → v3 gives no companion to a player without a character', () => {
    expect(migrateV2toV3({ ...v2, character: null }).companion).toBeNull();
  });

  it('never mutates its input (frozen inputs would throw)', () => {
    expect(() => migrateSave(deepFreeze(structuredClone(v1)))).not.toThrow();
    expect(() => migrateSave(deepFreeze(structuredClone(v2)))).not.toThrow();
  });
});

describe('migrateSave', () => {
  it('v1 → v3: keeps progress, no character or companion yet', () => {
    const out = migrateSave(structuredClone(v1));
    expect(out).toEqual({
      schemaVersion: SCHEMA_VERSION,
      day: 12,
      money: 40,
      cabin: { condition: 61, firewood: 7 },
      guestbook: [{ day: 3, guest: 'Pip', note: 'Loved the porch.' }],
      character: null,
      companion: null,
    });
  });

  it('v2 → v3: keeps the character and adds a fitting companion', () => {
    const out = migrateSave(structuredClone(v2));
    expect(out?.character).toEqual(hazel);
    expect(out?.cabin.firewood).toBe(7);
    expect(out?.companion?.stop).toBe('porch_view');
    expect(companionFits(hazel, out?.companion?.character)).toBe(true);
  });

  it('is deterministic: migrating the same save twice gives identical results', () => {
    expect(migrateSave(structuredClone(v2))).toEqual(migrateSave(structuredClone(v2)));
  });

  it('is idempotent: a migrated save loads back unchanged', () => {
    const once = migrateSave(structuredClone(v2));
    expect(migrateSave(structuredClone(once))).toEqual(once);
    const fresh = createInitialState();
    expect(migrateSave(structuredClone(fresh))).toEqual(fresh);
  });

  it('survives a JSON export → import round trip', () => {
    const once = migrateSave(structuredClone(v2));
    expect(migrateSave(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });

  it('keeps a stored companion and its stop when it still fits', () => {
    const saved = migrateSave(structuredClone(v2));
    if (!saved?.companion) throw new Error('expected a companion');
    const moved = { ...saved, companion: { ...saved.companion, stop: 'pine_edge' } };
    expect(migrateSave(moved)?.companion).toEqual({ ...saved.companion, stop: 'pine_edge' });
  });

  it('repairs a companion that clashes with the player instead of rejecting the save', () => {
    const saved = migrateSave(structuredClone(v2));
    const clash = { ...saved, companion: { character: hazel, stop: 'woodpile_check' } };
    const out = migrateSave(clash);
    expect(out?.companion?.character.body).toBe('male');
    expect(out?.companion?.stop).toBe('woodpile_check');
  });

  it('rejects data that is not a save', () => {
    expect(migrateSave(undefined)).toBeUndefined();
    expect(migrateSave(null)).toBeUndefined();
    expect(migrateSave('save')).toBeUndefined();
    expect(migrateSave({ ...v1, day: 'twelve' })).toBeUndefined();
    expect(migrateSave({ ...v1, cabin: { condition: 1 } })).toBeUndefined();
    expect(migrateSave({ ...v1, guestbook: [{ day: 1 }] })).toBeUndefined();
    expect(migrateSave({ ...v2, character: { ...hazel, name: 'Mallory' } })).toBeUndefined();
  });

  it('rejects saves from a newer version of the game', () => {
    expect(migrateSave({ ...createInitialState(), schemaVersion: SCHEMA_VERSION + 1 })).toBe(
      undefined,
    );
  });
});

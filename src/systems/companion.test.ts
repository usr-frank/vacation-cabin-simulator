import { describe, expect, it } from 'vitest';
import {
  AGE_GROUPS,
  BODY_TYPES,
  HAIR_COLORS,
  HAIR_STYLES,
  NAMES,
  OUTFITS,
  SKIN_TONES,
  isCharacterConfig,
  type CharacterConfig,
} from './character';
import {
  companionFits,
  createCompanion,
  ensureCompanion,
  nextStop,
  NPC_STOPS,
  type NpcStopId,
} from './companion';

/** Every body × age × skin × hair × outfit, cycling hair colour and name. */
function allPlayers(): CharacterConfig[] {
  const out: CharacterConfig[] = [];
  let i = 0;
  for (const body of BODY_TYPES)
    for (const age of AGE_GROUPS)
      for (const skin of SKIN_TONES)
        for (const hair of HAIR_STYLES)
          for (const outfit of OUTFITS) {
            out.push({
              body: body.id,
              age: age.id,
              skin: skin.id,
              hairStyle: hair.id,
              hairColor: HAIR_COLORS[i % HAIR_COLORS.length]?.id ?? 'black',
              outfit: outfit.id,
              name: NAMES[i % NAMES.length] ?? 'Hazel',
            });
            i++;
          }
  return out;
}

describe('createCompanion', () => {
  const players = allPlayers();

  it(`gives every one of ${players.length} players a valid, contrasting companion`, () => {
    for (const p of players) {
      const c = createCompanion(p);
      expect(isCharacterConfig(c)).toBe(true);
      expect(c.body).not.toBe(p.body);
      expect(c.name).not.toBe(p.name);
      expect(c.hairStyle).not.toBe(p.hairStyle);
      expect(c.skin).not.toBe(p.skin);
      expect(c.outfit).not.toBe(p.outfit);
      expect(c.hairColor).not.toBe(p.hairColor);
      expect(companionFits(p, c)).toBe(true);
    }
  });

  it('only gives silver hair to older companions', () => {
    for (const p of players) {
      const c = createCompanion(p);
      if (c.hairColor === 'silver') expect(c.age).toBe('older');
    }
  });

  it('is deterministic and varied', () => {
    const p = players[123];
    if (!p) throw new Error('no player');
    expect(createCompanion({ ...p })).toEqual(createCompanion(p));
    const names = new Set(players.map((x) => createCompanion(x).name));
    expect(names.size).toBeGreaterThan(5);
  });
});

describe('ensureCompanion', () => {
  const player: CharacterConfig = {
    body: 'male',
    age: 'older',
    skin: 'cocoa',
    hairStyle: 'crop',
    hairColor: 'silver',
    outfit: 'knit',
    name: 'Birch',
  };

  it('keeps a companion that still fits (and their stop)', () => {
    const existing = { character: createCompanion(player), stop: 'pine_edge' as const };
    expect(ensureCompanion({ ...player, hairColor: 'black' }, existing)).toBe(existing);
  });

  it('replaces a companion that now shares the player’s body type', () => {
    const existing = { character: createCompanion(player), stop: 'woodpile_check' as const };
    const out = ensureCompanion({ ...player, body: 'female' }, existing);
    expect(out.character.body).toBe('male');
    expect(out.stop).toBe('woodpile_check');
  });

  it('starts a new companion at the porch', () => {
    expect(ensureCompanion(player, null).stop).toBe('porch_view');
  });
});

describe('stops', () => {
  it('loop through every stop and back', () => {
    let s: NpcStopId = NPC_STOPS[0];
    const seen: string[] = [];
    for (let i = 0; i < NPC_STOPS.length; i++) {
      seen.push(s);
      s = nextStop(s);
    }
    expect(seen).toEqual([...NPC_STOPS]);
    expect(s).toBe(NPC_STOPS[0]);
  });
});

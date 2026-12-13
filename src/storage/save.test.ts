import { describe, expect, it } from 'vitest';
import { createInitialState } from '../systems/state';
import { importSave } from './save';
import { SCHEMA_VERSION } from './schema';

const file = (text: string) => ({ text: () => Promise.resolve(text) });

describe('importing a save file', () => {
  it('loads a good save', async () => {
    const state = createInitialState();
    await expect(importSave(file(JSON.stringify({ ...state, day: 9 })))).resolves.toMatchObject({
      day: 9,
      schemaVersion: SCHEMA_VERSION,
    });
  });

  it('turns a truncated or non-JSON file into a short, friendly message', async () => {
    await expect(importSave(file('{"day": 3, "mon'))).rejects.toThrow(
      'That file isn’t a cabin save (it couldn’t be read).',
    );
    await expect(importSave(file(''))).rejects.toThrow('couldn’t be read');
  });

  it('says when a save comes from a newer version of the game', async () => {
    const newer = { ...createInitialState(), schemaVersion: SCHEMA_VERSION + 1 };
    await expect(importSave(file(JSON.stringify(newer)))).rejects.toThrow('newer version');
  });

  it('rejects valid JSON that is not a save', async () => {
    await expect(importSave(file('[1, 2, 3]'))).rejects.toThrow('Not a valid');
    await expect(importSave(file('{"day": 2}'))).rejects.toThrow('Not a valid');
  });
});

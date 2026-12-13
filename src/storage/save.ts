import type { GameState } from '../systems/state';
import { classifySave, migrateSave, type SaveKind } from './schema';

const DB_NAME = 'vacation-cabin-simulator';
const STORE = 'saves';
const SLOT = 'slot-1';
/** Where an unreadable save is kept aside before a fresh cabin takes the slot. */
const BACKUP_SLOT = 'slot-1-unreadable';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
    });
  } finally {
    db.close();
  }
}

export async function saveGame(state: GameState): Promise<void> {
  await tx('readwrite', (s) => s.put(state, SLOT));
}

export interface LoadedGame {
  /** The save, upgraded to the current schema ('ok' only). */
  state: GameState | undefined;
  /** What was stored: a 'newer' save must not be overwritten by this (older) page. */
  kind: SaveKind;
}

export async function loadGame(): Promise<LoadedGame> {
  const raw = await tx<unknown>('readonly', (s) => s.get(SLOT));
  const kind = classifySave(raw);
  if (kind === 'invalid') {
    // Keep the unreadable blob aside before a fresh cabin is saved over it.
    await tx('readwrite', (s) => s.put(raw, BACKUP_SLOT)).catch(() => undefined);
  }
  return { state: kind === 'ok' ? migrateSave(raw) : undefined, kind };
}

/** Download the save as a JSON file (the user's own backup; never uploaded anywhere). */
export function exportSave(state: GameState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cabin-save-day-${state.day}.json`;
  a.rel = 'noopener';
  // iOS Safari cancels a download whose blob URL is revoked straight after the click, and
  // some browsers ignore clicks on a detached link: attach it, and revoke a while later.
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Reads an imported file. Throws a short, friendly message if it can't be used. */
export async function importSave(file: Pick<File, 'text'>): Promise<GameState> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('That file isn’t a cabin save (it couldn’t be read).');
  }
  if (classifySave(parsed) === 'newer') {
    throw new Error(
      'That save is from a newer version of the game. Reload to update, then import.',
    );
  }
  const state = migrateSave(parsed);
  if (!state) throw new Error('Not a valid Vacation Cabin Simulator save file.');
  return state;
}

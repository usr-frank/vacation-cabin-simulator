import type { GameState } from '../systems/state';
import { migrateSave } from './schema';

const DB_NAME = 'vacation-cabin-simulator';
const STORE = 'saves';
const SLOT = 'slot-1';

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

export async function loadGame(): Promise<GameState | undefined> {
  const raw = await tx<unknown>('readonly', (s) => s.get(SLOT));
  return migrateSave(raw);
}

/** Download the save as a JSON file (the user's own backup; never uploaded anywhere). */
export function exportSave(state: GameState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cabin-save-day-${state.day}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importSave(file: File): Promise<GameState> {
  const parsed: unknown = JSON.parse(await file.text());
  const state = migrateSave(parsed);
  if (!state) throw new Error('Not a valid Vacation Cabin Simulator save file.');
  return state;
}

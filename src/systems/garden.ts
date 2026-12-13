// The porch herb & kitchen garden box: thyme, sage and mint in a cedar planter.
// Water it and it grows a stage overnight; bushy herbs are snipped for the shelf
// jars, then they grow back. Never wilts, never nags — a small ritual, like the
// rest of the chores. Pure, serializable rules: no Three.js, no DOM.
//
// Saved as `garden` since schema v11. The planter only exists once the
// 'herb-garden' upgrade is built (upgrades.ts); the state is kept regardless.

/** Growth stages: 0 freshly planted … GARDEN_READY (bushy, ready to snip). */
export const GARDEN_READY = 3;
/** After a snip, the herbs grow back from this stage. */
const REGROW_FROM = 1;

export interface GardenState {
  /** How bushy the herbs are, 0–GARDEN_READY. */
  stage: number;
  /** Watered today (it grows a stage overnight). */
  wateredToday: boolean;
  /** Bunches snipped today (for the bedtime recap). */
  snippedToday: number;
  /** Bunches snipped for the shelf jars, all time. */
  cuttings: number;
}

export function createGarden(): GardenState {
  return { stage: 1, wateredToday: false, snippedToday: 0, cuttings: 0 };
}

export type GardenOutcome = 'watered' | 'moist' | 'snipped';

/**
 * One tap on the planter does the next sensible thing: snip the herbs if they
 * are bushy, else water them (once a day is plenty).
 */
export function tendGarden(garden: GardenState): { garden: GardenState; outcome: GardenOutcome } {
  if (garden.stage >= GARDEN_READY) {
    return {
      garden: {
        stage: REGROW_FROM,
        wateredToday: false,
        snippedToday: garden.snippedToday + 1,
        cuttings: garden.cuttings + 1,
      },
      outcome: 'snipped',
    };
  }
  if (garden.wateredToday) return { garden, outcome: 'moist' };
  return { garden: { ...garden, wateredToday: true }, outcome: 'watered' };
}

/** Overnight: a watered box grows a stage (bushy stays bushy); the soil dries off. */
export function overnightGarden(garden: GardenState): GardenState {
  return {
    stage: garden.wateredToday ? Math.min(GARDEN_READY, garden.stage + 1) : garden.stage,
    wateredToday: false,
    snippedToday: 0,
    cuttings: garden.cuttings,
  };
}

/** Warm lines for the bedtime recap (empty on a day without garden work). */
export function gardenRecap(garden: GardenState): string[] {
  const lines: string[] = [];
  if (garden.wateredToday) lines.push('You watered the herb box.');
  if (garden.snippedToday > 0) {
    lines.push(
      garden.snippedToday === 1
        ? 'You snipped a bunch of herbs for the shelf jars.'
        : `You snipped ${garden.snippedToday} bunches of herbs for the shelf jars.`,
    );
  }
  return lines;
}

/** Repairs garden state from an untrusted save. */
export function sanitizeGarden(raw: unknown): GardenState {
  const g = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown, hi: number, fallback = 0): number =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(hi, Math.max(0, Math.floor(v)))
      : fallback;
  return {
    stage: int(g['stage'], GARDEN_READY, 1),
    wateredToday: g['wateredToday'] === true,
    snippedToday: int(g['snippedToday'], 99),
    cuttings: int(g['cuttings'], 9999),
  };
}

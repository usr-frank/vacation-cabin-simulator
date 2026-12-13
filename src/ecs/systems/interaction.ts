import type { ChoreId } from '../../systems/chores';
import type { NoteId } from '../../systems/grounds';
import { insideCabin } from '../../systems/layout';
import type { YardPatchId } from '../../systems/yard';
import { playerOf, type ClearingWorld, type InteractAction } from '../components';
import type { Entity } from '../world';
import { greet } from './npcLoop';

function distanceToPlayer(world: ClearingWorld, e: Entity): number {
  const player = playerOf(world);
  const p = player === undefined ? undefined : world.get(player, 'transform');
  const t = world.get(e, 'transform');
  if (!p || !t) return Infinity;
  return Math.hypot(t.x - p.x, t.z - p.z);
}

/** True if `e` is in the same room as the player (both inside the cabin, or both out). */
export function besidePlayer(world: ClearingWorld, e: Entity): boolean {
  const player = playerOf(world);
  const p = player === undefined ? undefined : world.get(player, 'transform');
  const t = world.get(e, 'transform');
  if (!p || !t) return false;
  return insideCabin(p.x, p.z) === insideCabin(t.x, t.z);
}

/**
 * The skillet sits right on the stove, so it only takes the highlight when it is the
 * next cozy thing to do: the fire is lit and supper hasn't been cooked today.
 */
function invites(world: ClearingWorld, e: Entity): boolean {
  if (world.get(e, 'prop')?.id !== 'skillet') return true;
  let lit = false;
  for (const [, h] of world.each('hearth')) lit = h.lit;
  return lit && !world.res.today.ate;
}

/**
 * Tracks the nearest interactable within reach of the player (for highlighting). The
 * chair the player is sitting in, and the canoe they are paddling, never take the
 * highlight: they're already in it.
 */
export function interactionSystem(world: ClearingWorld): void {
  let best: Entity | null = null;
  let bestDist = Infinity;
  const player = playerOf(world);
  const seat = player === undefined ? undefined : world.get(player, 'seated')?.seat;
  const paddling = player !== undefined && world.has(player, 'paddling');
  for (const e of world.query('interactable', 'transform')) {
    if (e === seat) continue;
    if (paddling && world.get(e, 'interactable')?.action.type === 'paddle') continue;
    if (!besidePlayer(world, e)) continue; // nothing through the cabin walls
    if (!invites(world, e)) continue;
    const reach = world.get(e, 'interactable')?.reach ?? 0;
    const d = distanceToPlayer(world, e);
    if (d <= reach && d < bestDist) {
      best = e;
      bestDist = d;
    }
  }
  world.res.focus = best;
}

export type InteractOutcome =
  | { type: 'too-far'; label: string; action: InteractAction['type'] }
  | { type: 'chore'; chore: ChoreId }
  | { type: 'greet'; npc: Entity }
  | { type: 'calendar' }
  | { type: 'rest' }
  | { type: 'binder' }
  | { type: 'guestbook' }
  | { type: 'sit'; seat: Entity }
  | { type: 'skip' }
  | { type: 'paddle' }
  | { type: 'fish' }
  | { type: 'note'; note: NoteId }
  | { type: 'yard'; patch: YardPatchId }
  | { type: 'none' };

/** The player tapped `target`. Pure rules; the app applies chores to the save state. */
export function interact(world: ClearingWorld, target: Entity): InteractOutcome {
  const it = world.get(target, 'interactable');
  if (!it || !besidePlayer(world, target)) return { type: 'none' };
  if (distanceToPlayer(world, target) > it.reach)
    return { type: 'too-far', label: it.label, action: it.action.type };
  switch (it.action.type) {
    case 'chore':
      return { type: 'chore', chore: it.action.chore };
    case 'greet':
      greet(world, target, 'tap');
      return { type: 'greet', npc: target };
    case 'calendar':
      return { type: 'calendar' };
    case 'rest':
      return { type: 'rest' };
    case 'binder':
      return { type: 'binder' };
    case 'guestbook':
      return { type: 'guestbook' };
    case 'sit':
      return { type: 'sit', seat: target };
    case 'skip':
      return { type: 'skip' };
    case 'paddle':
      return { type: 'paddle' };
    case 'fish':
      return { type: 'fish' };
    case 'note':
      return { type: 'note', note: it.action.note };
    case 'yard':
      return { type: 'yard', patch: it.action.patch };
  }
}

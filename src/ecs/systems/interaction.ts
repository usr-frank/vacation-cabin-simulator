import type { ChoreId } from '../../systems/chores';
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

/** Tracks the nearest interactable within reach of the player (for highlighting). */
export function interactionSystem(world: ClearingWorld): void {
  let best: Entity | null = null;
  let bestDist = Infinity;
  for (const e of world.query('interactable', 'transform')) {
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
  | { type: 'none' };

/** The player tapped `target`. Pure rules; the app applies chores to the save state. */
export function interact(world: ClearingWorld, target: Entity): InteractOutcome {
  const it = world.get(target, 'interactable');
  if (!it) return { type: 'none' };
  if (distanceToPlayer(world, target) > it.reach)
    return { type: 'too-far', label: it.label, action: it.action.type };
  switch (it.action.type) {
    case 'chore':
      return { type: 'chore', chore: it.action.chore };
    case 'greet':
      greet(world, target, 'tap');
      return { type: 'greet', npc: target };
  }
}

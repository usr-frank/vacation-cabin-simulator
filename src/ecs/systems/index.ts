import type { ClearingWorld } from '../components';
import { hearthSystem } from '../interior';
import type { System } from '../world';
import { collisionSystem } from './collision';
import { dawnSystem, fishingSystem } from './fishing';
import { interactionSystem } from './interaction';
import { movementSystem } from './movement';
import { npcLoopSystem } from './npcLoop';
import { paddleSystem } from './paddle';
import { playerControlSystem } from './playerControl';
import { stoneSkipSystem } from './stoneSkip';
import { wildlifeSystem } from './wildlife';

function clockSystem(world: ClearingWorld, dt: number): void {
  world.res.time += dt;
}

/** Fixed-step order for the clearing: clock → hearth → intent → AI → motion → collision → focus. */
export const CLEARING_SYSTEMS: readonly System<ClearingWorld>[] = [
  clockSystem,
  hearthSystem,
  playerControlSystem,
  npcLoopSystem,
  movementSystem,
  collisionSystem,
  paddleSystem,
  fishingSystem,
  dawnSystem,
  wildlifeSystem,
  stoneSkipSystem,
  interactionSystem,
];

import { describe, expect, it } from 'vitest';
import type { CharacterConfig } from '../systems/character';
import { CABIN_COLLIDERS, FLOOR, PLAYER_START, WOODPILE } from '../systems/layout';
import {
  companionOf,
  createClearing,
  setPlayerAppearance,
  spawnCompanion,
  teleport,
  type Clearing,
} from './clearing';
import type { BoxCollider, GameEvent, Transform } from './components';
import { STOPS, stopPoint } from './npcRoutes';
import { CLEARING_SYSTEMS } from './systems';
import { interact } from './systems/interaction';
import { GREET_RADIUS } from './systems/npcLoop';
import { SystemRunner, type Entity } from './world';

const player: CharacterConfig = {
  body: 'female',
  age: 'adult',
  skin: 'honey',
  hairStyle: 'bob',
  hairColor: 'chestnut',
  outfit: 'flannel',
  name: 'Hazel',
};
const friend: CharacterConfig = {
  body: 'male',
  age: 'adult',
  skin: 'cocoa',
  hairStyle: 'swept',
  hairColor: 'black',
  outfit: 'knit',
  name: 'Rowan',
};

interface Sim {
  c: Clearing;
  runner: SystemRunner<Clearing['world']>;
  events: GameEvent[];
  /** Runs `seconds` of simulation, calling `each` after every step. */
  run(seconds: number, each?: () => void): void;
  pos(e: Entity): Transform;
}

function sim(opts: Parameters<typeof createClearing>[0] = {}): Sim {
  const c = createClearing(opts);
  setPlayerAppearance(c, player);
  const runner = new SystemRunner(c.world, CLEARING_SYSTEMS);
  const events: GameEvent[] = [];
  return {
    c,
    runner,
    events,
    run(seconds, each) {
      const steps = Math.round(seconds / runner.step);
      for (let i = 0; i < steps; i++) {
        runner.tick();
        events.push(...c.world.drain());
        each?.();
      }
    },
    pos(e) {
      const t = c.world.get(e, 'transform');
      if (!t) throw new Error(`entity ${e} has no transform`);
      return t;
    },
  };
}

function insideBox(t: Transform, b: BoxCollider, margin: number): boolean {
  return (
    t.x > b.minX + margin && t.x < b.maxX - margin && t.z > b.minZ + margin && t.z < b.maxZ - margin
  );
}

describe('player movement', () => {
  it('starts at the trailhead and walks where the intent points', () => {
    const s = sim();
    expect(s.pos(s.c.player)).toMatchObject({ x: PLAYER_START.x, z: PLAYER_START.z });
    s.c.world.res.intent.x = 1;
    s.run(1);
    const p = s.pos(s.c.player);
    expect(p.x).toBeGreaterThan(2.4); // ~3.2 m/s once up to speed
    expect(s.c.world.get(s.c.player, 'mover')?.speed).toBeCloseTo(3.2, 1);
    expect(p.heading).toBeCloseTo(Math.PI / 2, 1); // turned to face +X
  });

  it('climbs the porch steps but cannot walk through the cabin', () => {
    const s = sim();
    s.c.world.res.intent.z = -1; // straight up the path toward the door
    s.run(8);
    const p = s.pos(s.c.player);
    expect(p.y).toBeCloseTo(FLOOR, 2); // standing on the porch deck
    for (const box of CABIN_COLLIDERS) expect(insideBox(p, box, 0)).toBe(false);
  });

  it('stays inside the clearing bounds', () => {
    const s = sim();
    s.c.world.res.intent.x = 1;
    teleport(s.c.world, s.c.player, 60, -5);
    s.run(10);
    const p = s.pos(s.c.player);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(s.c.world.res.boundsRadius + 1e-6);
  });
});

describe('woodpile interaction', () => {
  it('asks the player to walk closer, then offers the chore within reach', () => {
    const s = sim();
    expect(interact(s.c.world, s.c.woodpile)).toEqual({
      type: 'too-far',
      label: 'woodpile',
      action: 'chore',
    });
    teleport(s.c.world, s.c.player, WOODPILE.x - 1.6, WOODPILE.z + 1.6);
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(s.c.woodpile);
    expect(interact(s.c.world, s.c.woodpile)).toEqual({ type: 'chore', chore: 'stack-firewood' });
  });

  it('blocks the player from walking into the woodpile', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, WOODPILE.x, WOODPILE.z + 3);
    s.c.world.res.intent.z = -1;
    s.run(3);
    expect(s.pos(s.c.player).z).toBeGreaterThan(WOODPILE.z + 0.8);
  });
});

describe('companion NPC loop', () => {
  /** Player parked well away from every route so they never interrupt. */
  const parked = (s: Sim) => teleport(s.c.world, s.c.player, 12, 10);

  it('strolls porch → woodpile → clearing → pines → porch, pausing at each stop', () => {
    const s = sim();
    parked(s);
    const npc = spawnCompanion(s.c.world, friend, 'porch_view');
    const boxes = [...s.c.world.each('box')].map(([, b]) => b);
    let insideAny = false;
    s.run(240, () => {
      const t = s.pos(npc);
      if (boxes.some((b) => insideBox(t, b, 0.05))) insideAny = true;
    });
    const arrivals = s.events.filter((e) => e.type === 'npc-arrived').map((e) => e.stop);
    expect(arrivals.slice(0, 5)).toEqual([
      'woodpile_check',
      'clearing_stroll',
      'pine_edge',
      'porch_view',
      'woodpile_check',
    ]);
    expect(insideAny).toBe(false);
  });

  it('arrives close to each stop and faces its view', () => {
    const s = sim();
    parked(s);
    const npc = spawnCompanion(s.c.world, friend, 'clearing_stroll');
    let checked = 0;
    s.run(60, () => {
      const loop = s.c.world.get(npc, 'npc');
      if (loop?.mode !== 'pausing' || loop.timer > 0.5) return;
      const at = stopPoint(loop.stop);
      const t = s.pos(npc);
      expect(Math.hypot(t.x - at.x, t.z - at.z)).toBeLessThan(0.6);
      const look = STOPS[loop.stop].lookAt;
      const want = Math.atan2(look.x - t.x, look.z - t.z);
      expect(
        Math.abs(Math.atan2(Math.sin(want - t.heading), Math.cos(want - t.heading))),
      ).toBeLessThan(0.2);
      checked++;
    });
    expect(checked).toBeGreaterThan(0);
  });

  it('walks onto the porch deck at the porch stop', () => {
    const s = sim();
    parked(s);
    const npc = spawnCompanion(s.c.world, friend, 'pine_edge');
    let yAtPorch: number | undefined;
    s.run(30, () => {
      const last = s.events[s.events.length - 1];
      if (yAtPorch === undefined && last?.type === 'npc-arrived') yAtPorch = s.pos(npc).y;
    });
    expect(s.events.find((e) => e.type === 'npc-arrived')).toMatchObject({ stop: 'porch_view' });
    expect(yAtPorch).toBeCloseTo(FLOOR, 1);
  });

  it('steps around a tree in the way', () => {
    // A trunk right on the clearing_stroll → pine_edge leg.
    const s = sim({ trees: [{ x: -11, z: -4, r: 0.35 }] });
    parked(s);
    const npc = spawnCompanion(s.c.world, friend, 'clearing_stroll');
    let closest = Infinity;
    s.run(40, () => {
      const t = s.pos(npc);
      closest = Math.min(closest, Math.hypot(t.x + 11, t.z + 4));
    });
    expect(s.events.some((e) => e.type === 'npc-arrived' && e.stop === 'pine_edge')).toBe(true);
    expect(closest).toBeGreaterThanOrEqual(0.35 + 0.3 - 1e-6);
  });

  it('is reproducible with the same seed', () => {
    const run = () => {
      const s = sim({ seed: 9 });
      parked(s);
      const npc = spawnCompanion(s.c.world, friend, 'porch_view');
      s.run(45);
      const t = s.pos(npc);
      return [t.x, t.z, s.c.world.get(npc, 'npc')?.mode];
    };
    expect(run()).toEqual(run());
  });
});

describe('companion greetings', () => {
  it('turns to greet the player once per approach', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'clearing_stroll');
    s.run(0.2);
    const at = s.pos(npc);
    teleport(s.c.world, s.c.player, at.x + GREET_RADIUS - 0.6, at.z);
    s.run(1.5);
    const greets = () => s.events.filter((e) => e.type === 'greet');
    expect(greets()).toHaveLength(1);
    expect(greets()[0]).toMatchObject({ name: 'Rowan', reason: 'near' });
    expect(s.c.world.get(npc, 'npc')?.mode).toBe('greeting');
    // Faces the player (+X of the NPC → heading ≈ π/2).
    expect(s.pos(npc).heading).toBeCloseTo(Math.PI / 2, 1);

    s.run(6); // lingering nearby doesn't repeat the greeting
    expect(greets()).toHaveLength(1);

    teleport(s.c.world, s.c.player, 12, 10); // walk away…
    s.run(12);
    const npcNow = s.pos(npc);
    teleport(s.c.world, s.c.player, npcNow.x, npcNow.z + 1.5); // …and come back after the cooldown
    s.run(0.5);
    expect(greets()).toHaveLength(2);
  });

  it('greets when tapped within reach, and resumes the stroll afterwards', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'woodpile_check');
    teleport(s.c.world, s.c.player, 12, 10);
    expect(interact(s.c.world, npc)).toMatchObject({
      type: 'too-far',
      label: 'Rowan',
      action: 'greet',
    });
    const at = s.pos(npc);
    teleport(s.c.world, s.c.player, at.x + 2.9, at.z);
    expect(interact(s.c.world, npc)).toEqual({ type: 'greet', npc });
    const greet = s.c.world.drain().find((e) => e.type === 'greet');
    expect(greet).toMatchObject({ reason: 'tap', name: 'Rowan' });
    expect(greet?.type === 'greet' && greet.line.length).toBeGreaterThan(5);
    teleport(s.c.world, s.c.player, 12, 10);
    s.run(30);
    expect(s.events.some((e) => e.type === 'npc-arrived' && e.stop === 'clearing_stroll')).toBe(
      true,
    );
  });

  it('never overlaps the player', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'porch_view');
    // Stand on the path right where the companion walks down the steps.
    teleport(s.c.world, s.c.player, 0, -4.3);
    let minGap = Infinity;
    s.run(30, () => {
      const a = s.pos(npc);
      const b = s.pos(s.c.player);
      minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z));
    });
    expect(minGap).toBeGreaterThan(0.6 - 0.02);
    expect(companionOf(s.c.world)).toBe(npc);
  });
});

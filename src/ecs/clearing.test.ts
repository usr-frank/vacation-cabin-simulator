import { describe, expect, it } from 'vitest';
import type { CharacterConfig } from '../systems/character';
import { performChore } from '../systems/chores';
import { createInterior } from '../systems/interior';
import {
  CABIN,
  CABIN_COLLIDERS,
  DOCK,
  DOOR,
  FIREPIT,
  FLOOR,
  insideCabin,
  inWater,
  INTERIOR,
  onDock,
  PATH_LAKE,
  PLAYER_START,
  PROPS,
  ROCKER_SEAT,
  ROCKER_STAND,
  SHED,
  shoreDistance,
  WOODPILE,
} from '../systems/layout';
import { createInitialState } from '../systems/state';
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
import {
  canSip,
  chairTilt,
  lampsWanted,
  fireHeat,
  isSeated,
  ROCK_ANGLE,
  rockAngle,
  SIP_TIME,
  sitDown,
  SIZZLE,
  sizzleLeft,
  startBrew,
  syncGrounds,
  startCooking,
  startSip,
  syncHousehold,
} from './interior';
import { greet, GREET_RADIUS, react } from './systems/npcLoop';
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

  it('walks up the steps, in through the front door, and stops at the back wall', () => {
    const s = sim();
    s.c.world.res.intent.z = -1; // straight up the path toward the door
    s.run(8);
    const p = s.pos(s.c.player);
    expect(p.y).toBeCloseTo(FLOOR, 2); // on the floorboards
    expect(insideCabin(p.x, p.z)).toBe(true);
    expect(p.z).toBeGreaterThan(INTERIOR.minZ);
    for (const box of CABIN_COLLIDERS) expect(insideBox(p, box, 0)).toBe(false);
  });

  it('slides into the doorway when slightly off-centre', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, DOOR.x + 0.4, DOOR.z + 1.2);
    s.c.world.res.intent.z = -1;
    s.run(2);
    expect(insideCabin(s.pos(s.c.player).x, s.pos(s.c.player).z)).toBe(true);
  });

  it('cannot walk through the cabin walls', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, CABIN.x + 1.8, DOOR.z + 1.2); // beside a front window
    s.c.world.res.intent.z = -1;
    s.run(3);
    expect(insideCabin(s.pos(s.c.player).x, s.pos(s.c.player).z)).toBe(false);
    teleport(s.c.world, s.c.player, CABIN.x, CABIN.z); // inside, then walk at the side wall
    s.c.world.res.intent.z = 0;
    s.c.world.res.intent.x = 1;
    s.run(3);
    expect(s.pos(s.c.player).x).toBeLessThan(INTERIOR.maxX);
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
    teleport(s.c.world, s.c.player, WOODPILE.x + 0.4, WOODPILE.z + 1.6);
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

  it('strolls porch → stove → room → woodpile → clearing → firepit → dock → pines → porch', () => {
    const s = sim();
    parked(s);
    const npc = spawnCompanion(s.c.world, friend, 'porch_view');
    const boxes = [...s.c.world.each('box')].map(([, b]) => b);
    let insideAny = false;
    let wet = false;
    s.run(480, () => {
      const t = s.pos(npc);
      if (boxes.some((b) => insideBox(t, b, 0.05))) insideAny = true;
      if (inWater(t.x, t.z)) wet = true;
    });
    const arrivals = s.events.filter((e) => e.type === 'npc-arrived').map((e) => e.stop);
    expect(arrivals.slice(0, 9)).toEqual([
      'stove_warmup',
      'admire_interior',
      'woodpile_check',
      'clearing_stroll',
      'firepit_warmth',
      'dock_view',
      'pine_edge',
      'porch_view',
      'stove_warmup',
    ]);
    expect(insideAny).toBe(false);
    expect(wet).toBe(false);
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
    // A trunk right on the clearing_stroll → firepit_warmth leg.
    const s = sim({ trees: [{ x: -1.8, z: 4.9, r: 0.35 }] });
    parked(s);
    const npc = spawnCompanion(s.c.world, friend, 'clearing_stroll');
    let closest = Infinity;
    s.run(40, () => {
      const t = s.pos(npc);
      closest = Math.min(closest, Math.hypot(t.x + 1.8, t.z - 4.9));
    });
    expect(s.events.some((e) => e.type === 'npc-arrived' && e.stop === 'firepit_warmth')).toBe(
      true,
    );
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

describe('cabin interior', () => {
  const inside = (s: Sim, x: number, z: number) => teleport(s.c.world, s.c.player, x, z);

  it('spawns every prop indoors except the woodpile, porch props and the grounds', () => {
    const s = sim();
    const outdoors = [
      'woodpile',
      'rocker',
      'lantern',
      'firepit',
      'dock',
      'shed',
      'stones',
      'canoe',
      'rod',
      'garden',
      'sauna',
      'string-lights',
      'hot-tub',
    ];
    for (const [id, e] of Object.entries(s.c.props)) {
      const t = s.pos(e);
      expect(insideCabin(t.x, t.z), id).toBe(!outdoors.includes(id));
    }
  });

  it('offers indoor chores only from inside the room', () => {
    const s = sim();
    const stove = s.c.props.stove;
    // Right outside the wall, within reach as the crow flies: still nothing.
    inside(s, PROPS.stove.x + 1.6, PROPS.stove.z);
    s.run(0.1);
    expect(s.c.world.res.focus).not.toBe(stove);
    expect(interact(s.c.world, stove)).toEqual({ type: 'none' });
    inside(s, PROPS.stove.x - 1.0, PROPS.stove.z + 0.3);
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(stove);
    expect(interact(s.c.world, stove)).toEqual({ type: 'chore', chore: 'tend-stove' });
    expect(interact(s.c.world, s.c.woodpile)).toEqual({ type: 'none' }); // through the wall
  });

  it('maps each prop to its chore or action', () => {
    const s = sim();
    const near = (id: keyof typeof s.c.props) => {
      const t = s.pos(s.c.props[id]);
      inside(s, CABIN.x + (t.x - CABIN.x) * 0.5, CABIN.z + (t.z - CABIN.z) * 0.6);
      return interact(s.c.world, s.c.props[id]);
    };
    expect(near('coffee')).toEqual({ type: 'chore', chore: 'brew-coffee' });
    expect(near('broom')).toEqual({ type: 'chore', chore: 'sweep-floor' });
    expect(near('calendar')).toEqual({ type: 'calendar' });
    expect(near('bed')).toEqual({ type: 'rest' });
  });

  it('warms the fire up gently after it is lit, and keeps it lit (no timers)', () => {
    const s = sim();
    let state = { ...createInitialState(), cabin: { condition: 35, firewood: 4 } };
    state = performChore(state, 'tend-stove').state; // lay a log
    state = performChore(state, 'tend-stove').state; // light it
    syncHousehold(s.c.world, state.interior, state.day);
    expect(fireHeat(s.c.world)).toBe(0);
    s.run(1);
    const early = fireHeat(s.c.world);
    expect(early).toBeGreaterThan(0.1);
    s.run(10);
    expect(fireHeat(s.c.world)).toBeGreaterThan(early);
    s.run(300);
    expect(fireHeat(s.c.world)).toBeCloseTo(0.45, 2); // one log: a small, steady fire
  });

  it('starts a loaded save warm, and lets the coffee steam fade', () => {
    const interior = createInterior(3);
    interior.stove = { logs: 3, lit: true };
    const s = sim({ interior, day: 3 });
    expect(fireHeat(s.c.world)).toBe(1);
    expect(s.c.world.res.day).toBe(3);
    startBrew(s.c.world);
    s.run(20);
    expect(s.c.world.get(s.c.props.coffee, 'brewer')?.steam).toBe(0);
  });
});

describe('companion reactions', () => {
  it('reacts warmly to the fire when in the room together', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'stove_warmup');
    const at = s.pos(npc);
    teleport(s.c.world, s.c.player, at.x - 1.2, at.z + 1.5);
    s.run(4); // let the hello pass
    s.events.length = 0;
    expect(react(s.c.world, npc, 'fire-lit')).toBe(true);
    const ev = s.c.world.drain().find((e) => e.type === 'greet');
    expect(ev).toMatchObject({ reason: 'react', name: 'Rowan' });
  });

  it('does not hear chores through the walls or from far away', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'pine_edge');
    teleport(s.c.world, s.c.player, PROPS.coffee.x + 1, PROPS.coffee.z); // inside
    expect(react(s.c.world, npc, 'coffee')).toBe(false);
    teleport(s.c.world, s.c.player, 12, 10); // outside, but far
    expect(react(s.c.world, npc, 'coffee')).toBe(false);
  });

  it('suggests lighting a cold stove, and is happy by a lit one', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'stove_warmup');
    const at = s.pos(npc);
    teleport(s.c.world, s.c.player, at.x - 1.0, at.z + 1.2);
    s.run(0.2);
    const cold = s.events.find((e) => e.type === 'greet');
    expect(cold?.type === 'greet' && cold.line).toMatch(/stove|fire/i);
    expect(cold?.type === 'greet' && cold.line).toMatch(/light|chilly|could use/i);
  });

  it('does not greet the player through the cabin wall', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'stove_warmup');
    teleport(s.c.world, s.c.player, CABIN.x + 3.5, PROPS.stove.z + 0.4); // outside the wall
    s.run(1);
    expect(s.events.some((e) => e.type === 'greet' && e.npc === npc)).toBe(false);
  });
});

describe('skillet, rocking chair and a slow sip', () => {
  const litState = () => {
    let state = { ...createInitialState(), cabin: { condition: 35, firewood: 3 } };
    state = performChore(state, 'tend-stove').state;
    return performChore(state, 'tend-stove').state;
  };

  it('maps the skillet to cooking and the rocker to sitting', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, PROPS.stove.x - 1.0, PROPS.stove.z);
    expect(interact(s.c.world, s.c.props.skillet)).toEqual({ type: 'chore', chore: 'cook-meal' });
    teleport(s.c.world, s.c.player, ROCKER_STAND.x, ROCKER_STAND.z + 0.4);
    expect(interact(s.c.world, s.c.props.rocker)).toEqual({ type: 'sit', seat: s.c.props.rocker });
  });

  it('the skillet only takes the highlight once the fire is lit, until supper', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, PROPS.skillet.x - 0.9, PROPS.skillet.z);
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(s.c.props.stove);
    const lit = litState();
    syncHousehold(s.c.world, lit.interior, lit.day, lit.cabin.firewood);
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(s.c.props.skillet);
    const fed = performChore(lit, 'cook-meal').state;
    syncHousehold(s.c.world, fed.interior, fed.day, fed.cabin.firewood);
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(s.c.props.stove);
  });

  it('a meal sizzles for a while, then goes quiet', () => {
    const s = sim();
    startCooking(s.c.world);
    expect(sizzleLeft(s.c.world)).toBe(SIZZLE);
    s.run(SIZZLE + 0.5);
    expect(sizzleLeft(s.c.world)).toBe(0);
  });

  it('sits in the rocker, stays put while rocking, and stands up on a push', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, ROCKER_STAND.x, ROCKER_STAND.z);
    sitDown(s.c.world, s.c.player, s.c.props.rocker);
    s.run(4);
    const seated = s.pos(s.c.player);
    expect(isSeated(s.c.world, s.c.player)).toBe(true);
    expect(seated.x).toBeCloseTo(ROCKER_SEAT.x);
    expect(seated.z).toBeCloseTo(ROCKER_SEAT.z);
    expect(seated.y).toBeCloseTo(FLOOR, 2);
    expect(Math.abs(chairTilt(s.c.world))).toBeGreaterThan(0);
    expect(Math.abs(chairTilt(s.c.world))).toBeLessThanOrEqual(ROCK_ANGLE);
    // A brush of the thumbstick isn't enough; a real push gets up.
    s.c.world.res.intent.x = 0.2;
    s.run(0.5);
    expect(isSeated(s.c.world, s.c.player)).toBe(true);
    s.c.world.res.intent.x = -1; // along the porch, toward the steps
    s.run(0.1);
    expect(isSeated(s.c.world, s.c.player)).toBe(false);
    expect(s.events.some((e) => e.type === 'stood')).toBe(true);
    expect(chairTilt(s.c.world)).toBe(0);
    s.run(1);
    expect(s.pos(s.c.player).x).toBeLessThan(ROCKER_STAND.x - 1);
  });

  it('the rock eases in gently and never jolts', () => {
    expect(rockAngle(0)).toBe(0);
    expect(Math.abs(rockAngle(0.1))).toBeLessThan(0.002);
    let max = 0;
    for (let t = 0; t < 20; t += 0.05) max = Math.max(max, Math.abs(rockAngle(t)));
    expect(max).toBeLessThanOrEqual(ROCK_ANGLE);
    expect(max).toBeGreaterThan(ROCK_ANGLE * 0.9);
  });

  it('a companion walking by steps around someone sitting', () => {
    const s = sim();
    sitDown(s.c.world, s.c.player, s.c.props.rocker);
    const npc = spawnCompanion(s.c.world, friend, 'porch_view');
    teleport(s.c.world, npc, ROCKER_SEAT.x + 0.1, ROCKER_SEAT.z);
    s.run(0.2);
    expect(s.pos(s.c.player).x).toBeCloseTo(ROCKER_SEAT.x);
    expect(isSeated(s.c.world, s.c.player)).toBe(true);
  });

  it('offers a sip only with fresh coffee, on the porch or by the stove', () => {
    const s = sim();
    const brewed = performChore(createInitialState(), 'brew-coffee').state;
    teleport(s.c.world, s.c.player, ROCKER_STAND.x, ROCKER_STAND.z);
    expect(canSip(s.c.world, s.c.player)).toBe(false); // nothing brewed yet
    syncHousehold(s.c.world, brewed.interior, brewed.day);
    expect(s.c.world.res.today.brewed).toBe(1);
    expect(canSip(s.c.world, s.c.player)).toBe(true); // on the porch
    teleport(s.c.world, s.c.player, PROPS.stove.x - 1.2, PROPS.stove.z);
    expect(canSip(s.c.world, s.c.player)).toBe(true); // by the stove
    teleport(s.c.world, s.c.player, PLAYER_START.x, PLAYER_START.z);
    expect(canSip(s.c.world, s.c.player)).toBe(false); // out in the clearing
    teleport(s.c.world, s.c.player, CABIN.x, CABIN.z + 5);
    startSip(s.c.world, s.c.player);
    expect(canSip(s.c.world, s.c.player)).toBe(false); // already sipping
    s.run(SIP_TIME + 0.2);
    expect(s.c.world.has(s.c.player, 'sipping')).toBe(false);
    const sipped = performChore(brewed, 'sip-coffee').state;
    syncHousehold(s.c.world, sipped.interior, sipped.day);
    expect(canSip(s.c.world, s.c.player)).toBe(false); // savoured today
  });
});

describe('kerosene lamps, the radio and dusk', () => {
  const evening = () => {
    let state = { ...createInitialState(), cabin: { condition: 35, firewood: 3 } };
    state = performChore(state, 'tend-stove').state;
    state = performChore(state, 'tend-stove').state;
    return performChore(state, 'cook-meal').state;
  };

  it('maps the lamps and the radio to their chores, each from its own side of the wall', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, PROPS.lamp.x + 1.0, PROPS.lamp.z);
    expect(interact(s.c.world, s.c.props.lamp)).toEqual({ type: 'chore', chore: 'lamp-table' });
    expect(interact(s.c.world, s.c.props.lantern)).toEqual({ type: 'none' }); // outside
    teleport(s.c.world, s.c.player, PROPS.radio.x - 0.3, PROPS.radio.z + 1.2);
    expect(interact(s.c.world, s.c.props.radio)).toEqual({ type: 'chore', chore: 'tune-radio' });
    teleport(s.c.world, s.c.player, PROPS.lantern.x + 0.6, PROPS.lantern.z + 1.0); // porch
    expect(interact(s.c.world, s.c.props.lantern)).toEqual({ type: 'chore', chore: 'lamp-porch' });
  });

  it('mirrors the lamps and the radio into the simulation', () => {
    const s = sim();
    const state = performChore(performChore(evening(), 'lamp-porch').state, 'tune-radio').state;
    syncHousehold(s.c.world, state.interior, state.day);
    expect(s.c.world.res.lamps).toEqual({ table: false, porch: true });
    expect(s.c.world.res.radio).toBe('folk');
  });

  it('at dusk, with the lamps still dark, the companion suggests lighting one', () => {
    const s = sim();
    const npc = spawnCompanion(s.c.world, friend, 'admire_interior');
    const dusk = evening();
    syncHousehold(s.c.world, dusk.interior, dusk.day);
    expect(lampsWanted(s.c.world)).toBe(true);
    const lines = new Set<string>();
    for (let i = 0; i < 4; i++) {
      s.c.world.drain();
      greet(s.c.world, npc, 'tap');
      for (const e of s.c.world.drain()) if (e.type === 'greet') lines.add(e.line);
    }
    expect([...lines].some((l) => /lamp/i.test(l))).toBe(true);
    const lit = performChore(dusk, 'lamp-table').state;
    syncHousehold(s.c.world, lit.interior, lit.day);
    expect(lampsWanted(s.c.world)).toBe(false);
  });
});

describe('the grounds: lake, dock, firepit and tool shed', () => {
  it('keeps everyone out of the lake, sliding along the shore', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, -12, 18);
    s.c.world.res.intent.z = 1; // straight for the water
    let wet = false;
    s.run(8, () => {
      const t = s.pos(s.c.player);
      if (inWater(t.x, t.z)) wet = true;
    });
    expect(wet).toBe(false);
    expect(shoreDistance(s.pos(s.c.player).x, s.pos(s.c.player).z)).toBeLessThan(1.2);
  });

  it('lets the player walk the dock out over the water, at deck height', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, DOCK.x, DOCK.z0 + 0.3);
    s.c.world.res.intent.z = 1;
    s.run(4);
    const t = s.pos(s.c.player);
    expect(t.z).toBeGreaterThan(DOCK.z1 - 1);
    expect(t.z).toBeLessThanOrEqual(DOCK.z1);
    expect(shoreDistance(t.x, t.z)).toBeLessThan(-2); // really over the water
    expect(t.y).toBeCloseTo(DOCK.y, 5);
    expect(onDock(t.x, t.z)).toBe(true);
  });

  it('walls off the shed, its lean-to and the benches, but not the path to the dock', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, SHED.x, SHED.z + 4);
    s.c.world.res.intent.z = -1; // into the shed's door
    s.run(4);
    expect(s.pos(s.c.player).z).toBeGreaterThan(SHED.z + SHED.halfD);
    for (const [x, z] of PATH_LAKE) expect(inWater(x, z)).toBe(false);
  });

  it('lights the firepit with two logs, mirrors it and starts the companion talking', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, FIREPIT.x, FIREPIT.z - 1.6);
    expect(interact(s.c.world, s.c.props.firepit)).toEqual({
      type: 'chore',
      chore: 'light-firepit',
    });
    const start = createInitialState();
    const cold = performChore(start, 'light-firepit');
    expect(cold.state).toBe(start); // no firewood yet: nothing changes
    expect(cold.effect).toBeUndefined();
    const stocked = { ...createInitialState(), cabin: { condition: 35, firewood: 3 } };
    const lit = performChore(stocked, 'light-firepit');
    expect(lit.effect).toBe('campfire');
    expect(lit.state.cabin.firewood).toBe(1);
    syncGrounds(s.c.world, lit.state.grounds);
    expect(s.c.world.res.firepitLit).toBe(true);

    const npc = spawnCompanion(s.c.world, friend, 'firepit_warmth');
    const lines = new Set<string>();
    for (let i = 0; i < 4; i++) {
      s.c.world.drain();
      greet(s.c.world, npc, 'tap');
      for (const e of s.c.world.drain()) if (e.type === 'greet') lines.add(e.line);
    }
    expect([...lines].some((l) => /fire|log|sparks/i.test(l))).toBe(true);
  });

  it('offers friendly notes at the dock and the shed, and highlights them in reach', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, DOCK.x, DOCK.z0 + 0.6);
    expect(interact(s.c.world, s.c.props.dock)).toEqual({ type: 'note', note: 'dock' });
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(s.c.props.dock);
    teleport(s.c.world, s.c.player, SHED.x, SHED.z + SHED.halfD + 1.2);
    expect(interact(s.c.world, s.c.props.shed)).toEqual({ type: 'note', note: 'shed' });
  });

  it('never highlights the rocking chair the player is sitting in', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, ROCKER_STAND.x, ROCKER_STAND.z);
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(s.c.props.rocker);
    sitDown(s.c.world, s.c.player, s.c.props.rocker);
    s.run(0.5);
    expect(s.c.world.res.focus).not.toBe(s.c.props.rocker);
  });

  it('highlights the bed when standing beside it', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, PROPS.bed.x + 0.4, PROPS.bed.z + 1.1);
    s.run(0.1);
    expect(s.c.world.res.focus).toBe(s.c.props.bed);
  });
});

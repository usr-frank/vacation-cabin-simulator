// Lightweight Entity-Component-System. Pure TypeScript: no Three.js, no DOM.
//
// - Entities are plain numbers.
// - Components are plain data objects, stored per component name.
// - Resources are world-wide singletons (input intent, ground height, the player id).
// - Systems are functions run in order at a fixed time step by `SystemRunner`.
// - Events are queued by systems and drained by the app once per frame.

export type Entity = number;

/** A system advances the simulation by one fixed step of `dt` seconds. */
export type System<W> = (world: W, dt: number) => void;

export class EcsWorld<C extends object, R extends object, E = never> {
  private nextId = 1;
  private readonly alive = new Set<Entity>();
  private readonly stores = new Map<keyof C, Map<Entity, unknown>>();
  private queue: E[] = [];

  constructor(readonly res: R) {}

  create(): Entity {
    const e = this.nextId++;
    this.alive.add(e);
    return e;
  }

  destroy(e: Entity): void {
    if (!this.alive.delete(e)) return;
    for (const store of this.stores.values()) store.delete(e);
  }

  isAlive(e: Entity): boolean {
    return this.alive.has(e);
  }

  get entityCount(): number {
    return this.alive.size;
  }

  add<K extends keyof C>(e: Entity, key: K, value: C[K]): C[K] {
    if (!this.alive.has(e)) throw new Error(`Entity ${e} does not exist`);
    this.store(key).set(e, value);
    return value;
  }

  get<K extends keyof C>(e: Entity, key: K): C[K] | undefined {
    return this.stores.get(key)?.get(e) as C[K] | undefined;
  }

  has(e: Entity, key: keyof C): boolean {
    return this.stores.get(key)?.has(e) ?? false;
  }

  remove(e: Entity, key: keyof C): void {
    this.stores.get(key)?.delete(e);
  }

  /** Entities that have every listed component, in creation order. */
  query(...keys: (keyof C)[]): Entity[] {
    const first = keys[0];
    if (first === undefined) return [...this.alive];
    // Walk the smallest store, check the rest.
    let smallest = this.stores.get(first);
    for (const k of keys) {
      const s = this.stores.get(k);
      if (!s || s.size === 0) return [];
      if (smallest === undefined || s.size < smallest.size) smallest = s;
    }
    const out: Entity[] = [];
    for (const e of smallest?.keys() ?? []) {
      if (keys.every((k) => this.stores.get(k)?.has(e))) out.push(e);
    }
    return out.sort((a, b) => a - b);
  }

  /** Every value of one component, with its entity. */
  *each<K extends keyof C>(key: K): IterableIterator<[Entity, C[K]]> {
    const store = this.stores.get(key);
    if (!store) return;
    for (const [e, v] of store) yield [e, v as C[K]];
  }

  emit(event: E): void {
    this.queue.push(event);
  }

  /** Returns and clears the queued events. */
  drain(): E[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  private store(key: keyof C): Map<Entity, unknown> {
    let s = this.stores.get(key);
    if (!s) {
      s = new Map();
      this.stores.set(key, s);
    }
    return s;
  }
}

/**
 * Runs systems at a fixed step (default 60 Hz) however irregular the frame times
 * are, so the simulation is deterministic and testable. `advance()` returns the
 * interpolation factor (0–1) views use to blend the last two steps smoothly.
 */
export class SystemRunner<W> {
  private acc = 0;

  constructor(
    private readonly world: W,
    private readonly systems: readonly System<W>[],
    readonly step = 1 / 60,
    /** Cap on catch-up steps per frame (after a stall, drop time rather than spiral). */
    private readonly maxSteps = 5,
  ) {}

  advance(dt: number): number {
    this.acc += Math.max(0, dt);
    let steps = 0;
    while (this.acc >= this.step && steps < this.maxSteps) {
      this.tick();
      this.acc -= this.step;
      steps++;
    }
    if (steps === this.maxSteps) this.acc = Math.min(this.acc, this.step);
    return this.acc / this.step;
  }

  /** Runs exactly one fixed step (tests use this directly). */
  tick(): void {
    for (const system of this.systems) system(this.world, this.step);
  }
}

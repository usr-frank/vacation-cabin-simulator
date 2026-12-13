import {
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Fog,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Scene,
  Vector3,
  type Object3D,
} from 'three/webgpu';
import type { CircleCollider } from '../ecs/components';
import { CABIN_BOUNDS, LEAN_TO, SHED, STUMP, WOODPILE } from '../systems/layout';
import type { Lamps } from '../systems/interior';
import type { PropId } from '../systems/props';
import { disposeObject, ResourceBag } from './disposal';
import { addCabin, type Cabin } from './environment/cabin';
import { addForest } from './environment/forest';
import { resolveLook, SeasonBlend } from './environment/seasonBlend';
import { addSnowCaps } from './environment/snowCaps';
import { addWeatherFx } from './environment/weatherFx';
import { addYardPiles } from './environment/yardPiles';
import type { YardPatchId } from '../systems/yard';
import type { Season } from '../systems/season';
import type { Weather } from '../systems/weather';
import { addGround } from './environment/ground';
import { addGrounds, type Grounds } from './environment/grounds';
import { addLake } from './environment/lake';
import { addMountains } from './environment/mountains';
import { addInterior, type Interior, type InteriorView } from './environment/interior';
import { addSkipping, type Skipping } from './environment/skipping';
import { addSky } from './environment/sky';
import { addSmoke } from './environment/smoke';
import { addFishingGear, type FishingGear } from './environment/fishing';
import { addUpgrades, type Upgrades } from './environment/upgrades';
import { addWildlife, type Wildlife } from './environment/wildlife';
import type { UpgradeId } from '../systems/upgrades';

/** What the scenery shows this frame, read from the simulation by the game view. */
export interface WorldView extends InteriorView {
  /** The prop in reach (glows), if any. */
  highlight: PropId | null;
  /** Split logs at the woodpile (the stack grows and shrinks with it). */
  firewood: number;
  /** Front door: 0 shut – 1 open. */
  doorOpen: number;
  /** The porch rocking chair's tilt, radians (+ leans back; 0 when empty). */
  rock: number;
  /** Which kerosene lamps are lit. */
  lamps: Lamps;
  /** Evening has settled in (supper is cooked): the sky eases toward dusk. */
  dusk: boolean;
  /** The first light after sleep: rose-and-gold, misty, until the coffee or the dock. */
  dawn: boolean;
  /** The canoe (moored, or out on the water) and how fast it moves, for its bob and lean. */
  canoe: { x: number; z: number; heading: number; boarded: boolean };
  canoeSpeed: number;
  /** The lakeside firepit is burning. */
  firepitLit: boolean;
  /** The calendar's season and the day's weather, and which in-world day it is. */
  season: Season;
  weather: Weather;
  day: number;
  /** Yard patches with leaves or snow still on them, and the one in reach. */
  pendingPatches: readonly YardPatchId[];
  focusPatch: YardPatchId | null;
  /** Owned upgrades (only those props are drawn) and the herb garden's stage. */
  owned: readonly UpgradeId[];
  gardenStage: number;
}

/**
 * The clearing's Three.js scenery. Gameplay data (colliders, interactables, the
 * player and companion) lives in the ECS (src/ecs/); this is only what you see.
 */
export interface World {
  scene: Scene;
  cabin: Cabin;
  interior: Interior;
  grounds: Grounds;
  /** Thrown stones, ripple rings and the pull-back aim arc (updated by the game view). */
  skipping: Skipping;
  /** Loons, deer, birds and fireflies (updated by the game view). */
  wildlife: Wildlife;
  /** The cane rod, line and bobber off the end of the dock. */
  fishing: FishingGear;
  /** The guestbook and the upgrade props (updated by the game view). */
  upgrades: Upgrades;
  /** Tap targets for the props, by id (the bed is picked by a box instead). */
  props: Partial<Record<PropId, Object3D>>;
  /** Tree trunks placed by the forest, for the ECS colliders. */
  trees: CircleCollider[];
  /** 3D boxes the follow camera should not pass through while outside. */
  cameraBlockers: Box3[];
  update(focus: Vector3, time: number, dt: number, view: WorldView): void;
  dispose(): void;
}

/** Logs the stack shows at most (5 across, 4 high). */
const STACK = 20;
/** Rounds waiting to be split always lie by the stump, so the pile is never empty. */
const ROUNDS = 3;

/**
 * Split firewood stacked against the cabin wall in a simple rack, with a chopping
 * stump and a few unsplit rounds (instanced logs: one draw call). The stack shows
 * the player's firewood.
 */
function addWoodpile(
  scene: Scene,
  bag: ResourceBag,
): { group: Group; logs: InstancedMesh; material: MeshStandardMaterial } {
  const material = bag.track(new MeshStandardMaterial({ color: '#7a5033', roughness: 0.85 }));
  const group = new Group();
  group.name = 'woodpile';
  group.position.set(WOODPILE.x, 0, WOODPILE.z);
  group.rotation.y = WOODPILE.rotation;

  const logs = new InstancedMesh(
    bag.track(new CylinderGeometry(0.13, 0.13, 1.2, 10)),
    material,
    STACK + ROUNDS,
  );
  const m = new Matrix4();
  const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const one = new Vector3(1, 1, 1);
  let i = 0;
  // Rounds first (always shown), then the stack bottom-up so it grows naturally.
  const round = new Quaternion();
  for (let r = 0; r < ROUNDS; r++) {
    m.compose(
      new Vector3(1.05 + r * 0.05, 0.2, 0.95 - r * 0.42),
      round,
      new Vector3(1.9, 0.33, 1.9),
    );
    logs.setMatrixAt(i++, m);
  }
  for (let row = 0; row < 4; row++) {
    for (let k = 0; k < 5; k++) {
      const jitter = ((k * 7 + row * 3) % 5) * 0.012;
      m.compose(new Vector3((k - 2) * 0.27, 0.13 + row * 0.235, jitter), q, one);
      logs.setMatrixAt(i++, m);
    }
  }
  logs.count = ROUNDS;
  logs.castShadow = true;
  logs.receiveShadow = true;
  group.add(logs);

  // The rack: two end posts and base rails.
  const wood = bag.track(new MeshStandardMaterial({ color: '#5e3f27', roughness: 0.9 }));
  const post = bag.track(new BoxGeometry(0.09, 1.05, 0.09));
  const rail = bag.track(new BoxGeometry(1.55, 0.08, 0.09));
  for (const x of [-0.75, 0.75]) {
    for (const z of [-0.45, 0.45]) {
      const p = new Mesh(post, wood);
      p.position.set(x, 0.525, z);
      p.castShadow = p.receiveShadow = true;
      group.add(p);
    }
  }
  for (const z of [-0.45, 0.45]) {
    const r = new Mesh(rail, wood);
    r.position.set(0, 0.04, z);
    r.castShadow = r.receiveShadow = true;
    group.add(r);
  }

  const stump = new Mesh(
    bag.track(new CylinderGeometry(0.3, 0.36, 0.45, 12)),
    bag.track(new MeshStandardMaterial({ color: '#6b4a30', roughness: 0.9 })),
  );
  stump.position.set(STUMP.x, 0.225, STUMP.z);
  stump.castShadow = true;
  stump.receiveShadow = true;
  scene.add(group, stump);
  return { group, logs, material };
}

export function createWorld(): World {
  const bag = new ResourceBag();
  const scene = new Scene();

  const sky = addSky(scene);
  const mountains = addMountains(scene, bag);
  const ground = addGround(scene, bag);
  const lake = addLake(scene, bag);
  const forest = addForest(scene, bag);
  const seasons = new SeasonBlend();
  const weatherFx = addWeatherFx(scene, bag);
  const piles = addYardPiles(scene, bag);
  const snowCaps = addSnowCaps(scene, bag);
  const grounds = addGrounds(scene, bag);
  const cabin = addCabin(scene);
  const interior = addInterior(scene, bag);
  const skipping = addSkipping(scene, bag);
  const wildlife = addWildlife(scene, bag);
  const fishing = addFishingGear(scene, bag);
  const upgrades = addUpgrades(scene, bag);
  const updateSmoke = addSmoke(scene, bag);
  const { group: woodpile, logs, material: logMat } = addWoodpile(scene, bag);

  const highlightColor = new Color('#ffb347');
  const black = new Color('#000000');
  const c = CABIN_BOUNDS;
  const props: Partial<Record<PropId, Object3D>> = { woodpile, rod: fishing.rod };
  let duskLevel = 0;
  let dawnLevel = 0;
  const syncProps = (): void => {
    Object.assign(props, interior.objects, grounds.objects, upgrades.objects);
    if (cabin.rocker) props.rocker = cabin.rocker;
    if (cabin.bed) props.bed = cabin.bed;
  };
  syncProps();
  void interior.ready.then(syncProps);
  void cabin.ready.then(syncProps);
  void grounds.ready.then(syncProps);
  void upgrades.ready.then(syncProps);

  return {
    scene,
    cabin,
    interior,
    grounds,
    skipping,
    wildlife,
    fishing,
    upgrades,
    props,
    trees: forest.colliders,
    cameraBlockers: [
      new Box3(new Vector3(c.min.x, c.min.y, c.min.z), new Vector3(c.max.x, c.max.y, c.max.z)),
      // The tool shed and its lean-to.
      new Box3(
        new Vector3(SHED.x - SHED.halfW - 0.1, 0, SHED.z - SHED.halfD - 0.1),
        new Vector3(LEAN_TO.maxX + 0.1, 2.7, SHED.z + SHED.halfD + 0.1),
      ),
    ],
    update(focus, time, dt, view) {
      sky.follow(focus);
      // The season's and weather's look eases in over a few seconds, never pops.
      // First light eases in over a few seconds after sleep, and clears just as gently.
      dawnLevel += ((view.dawn ? 1 : 0) - dawnLevel) * (1 - Math.exp(-0.5 * dt));
      const look = seasons.update(resolveLook(view.season, view.weather, view.day, dawnLevel), dt);
      sky.setLook(look);
      mountains.setLook(look);
      lake.setLook(look);
      ground.setLook(look);
      forest.setLook(look);
      grounds.setLook(look);
      snowCaps.setSnow(look.snow);
      piles.update(time, dt, view.pendingPatches, view.season, view.focusPatch);
      weatherFx.update(focus, time, view);
      // Dusk eases in over several seconds once evening settles (and out by morning).
      duskLevel += ((view.dusk ? 1 : 0) - duskLevel) * (1 - Math.exp(-0.35 * dt));
      sky.setDusk(duskLevel);
      // Stars come out once the evening has settled, but only under a clear sky.
      const night = Math.min(1, Math.max(0, (duskLevel - 0.55) / 0.4));
      sky.setStars(view.weather.starry ? night : 0);
      mountains.setDusk(duskLevel);
      lake.setDusk(duskLevel);
      lake.update(time, scene.fog instanceof Fog ? scene.fog.color : undefined);
      grounds.update(time, dt, {
        highlight: view.highlight,
        firepitLit: view.firepitLit,
        dusk: duskLevel,
        canoe: view.canoe,
        canoeSpeed: view.canoeSpeed,
      });
      const chairGlow = view.highlight === 'rocker' ? 0.14 + 0.08 * Math.sin(time * 3) : 0;
      cabin.update(time, dt, {
        doorOpen: view.doorOpen,
        indoors: view.indoors,
        rock: view.rock,
        chairGlow,
        bedGlow: view.highlight === 'bed' ? 0.1 + 0.06 * Math.sin(time * 3) : 0,
        lamps: view.lamps,
        dusk: duskLevel,
      });
      interior.update(time, view, view.highlight);
      upgrades.update(time, {
        owned: view.owned,
        gardenStage: view.gardenStage,
        dusk: duskLevel,
        highlight: view.highlight,
      });
      updateSmoke(time, cabin.chimneyTop, view.heat);
      logs.count = ROUNDS + Math.min(STACK, Math.max(0, Math.floor(view.firewood)));
      const glow = view.highlight === 'woodpile' ? 0.22 + 0.16 * Math.sin(time * 4) : 0;
      logMat.emissive.copy(black).lerp(highlightColor, glow);
    },
    dispose() {
      interior.dispose();
      grounds.dispose();
      upgrades.dispose();
      skipping.dispose();
      wildlife.dispose();
      disposeObject(scene);
      bag.dispose();
    },
  };
}

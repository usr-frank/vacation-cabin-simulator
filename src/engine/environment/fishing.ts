import {
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three/webgpu';
import { playerOf, type ClearingWorld } from '../../ecs/components';
import type { ResourceBag } from '../disposal';
import { DOCK, ROD_SPOT, WATER_Y } from '../../systems/layout';

const ROD_LENGTH = 1.9;
/** How long the bobber takes to fly out after a cast (seconds). */
const CAST_TIME = 0.75;
const UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);

export interface FishingGear {
  /** The cane rod (tap target and highlight), leaning on the dock rail when nobody is fishing. */
  readonly rod: Group;
  /** Poses the rod in the player's hand, and draws the line and the bobber from the ECS. */
  update(ecs: ClearingWorld, alpha: number, time: number, highlight: boolean): void;
}

/**
 * The cane fishing rod, its line and a red-and-white bobber: procedural, a handful of
 * meshes. Resting, the rod leans on the dock rail; fishing, it is held out over the lake.
 */
export function addFishingGear(scene: Scene, bag: ResourceBag): FishingGear {
  const cane = bag.track(new MeshStandardMaterial({ color: '#b8935a', roughness: 0.8 }));
  const cork = bag.track(new MeshStandardMaterial({ color: '#8a6a45', roughness: 0.9 }));
  const metal = bag.track(
    new MeshStandardMaterial({ color: '#5a5a58', roughness: 0.5, metalness: 0.5 }),
  );
  const lineMat = bag.track(new MeshStandardMaterial({ color: '#efece0', roughness: 1 }));
  const red = bag.track(new MeshStandardMaterial({ color: '#c8402f', roughness: 0.6 }));
  const white = bag.track(new MeshStandardMaterial({ color: '#f1eee4', roughness: 0.6 }));

  const rod = new Group();
  rod.name = 'rod';
  const body = new Mesh(
    bag.track(
      new CylinderGeometry(0.006, 0.017, ROD_LENGTH, 6).translate(0, ROD_LENGTH / 2 + 0.28, 0),
    ),
    cane,
  );
  const handle = new Mesh(
    bag.track(new CylinderGeometry(0.02, 0.022, 0.3, 8).translate(0, 0.15, 0)),
    cork,
  );
  const reel = new Mesh(
    bag.track(
      new CylinderGeometry(0.035, 0.035, 0.03, 10).rotateZ(Math.PI / 2).translate(0.045, 0.34, 0),
    ),
    metal,
  );
  rod.add(body, handle, reel);
  rod.traverse((o) => (o.castShadow = true));
  scene.add(rod);

  const line = new Mesh(bag.track(new CylinderGeometry(0.0025, 0.0025, 1, 4)), lineMat);
  line.visible = false;
  const bobber = new Group();
  const top = new Mesh(bag.track(new SphereGeometry(0.045, 8, 6)), red);
  top.position.y = 0.025;
  const bottom = new Mesh(bag.track(new SphereGeometry(0.04, 8, 6)), white);
  bottom.position.y = -0.03;
  bobber.add(top, bottom);
  bobber.visible = false;
  scene.add(line, bobber);

  const glowMats = [cane, cork];
  const tip = new Vector3();
  const base = new Vector3();
  const dir = new Vector3();
  const aim = new Vector3();
  const from = new Vector3();
  const q = new Quaternion();
  const target = new Vector3();

  const restPose = (): void => {
    rod.position.set(ROD_SPOT.x, DOCK.y, ROD_SPOT.z);
    rod.quaternion.setFromAxisAngle(X_AXIS, -0.32); // leans out over the water
    rod.rotateY(0.3);
  };
  restPose();

  return {
    rod,
    update(ecs, alpha, time, highlight) {
      for (const m of glowMats)
        m.emissive.setScalar(highlight ? 0.18 + 0.1 * Math.sin(time * 4) : 0);
      const player = playerOf(ecs);
      const f = player === undefined ? undefined : ecs.get(player, 'fishing');
      const t = player === undefined ? undefined : ecs.get(player, 'transform');
      if (!f || !t) {
        restPose();
        line.visible = false;
        bobber.visible = false;
        return;
      }
      // Held out over the lake: up and forward from the player's hand.
      const heading = t.prevHeading + (t.heading - t.prevHeading) * alpha;
      const fx = Math.sin(heading);
      const fz = Math.cos(heading);
      base.set(t.x + fx * 0.32 - fz * 0.18, t.y + 0.95, t.z + fz * 0.32 + fx * 0.18);
      const pitch = 0.9; // radians above the horizon
      dir.set(fx * Math.cos(pitch), Math.sin(pitch), fz * Math.cos(pitch)).normalize();
      rod.position.copy(base);
      rod.quaternion.setFromUnitVectors(UP, dir);
      // Gentle sway while waiting.
      rod.rotateZ(Math.sin(time * 0.8) * 0.01);
      tip.copy(base).addScaledVector(dir, ROD_LENGTH + 0.28);

      if (f.phase === 'idle') {
        line.visible = false;
        bobber.visible = false;
        return;
      }
      // Cast: the bobber arcs out to the water, then floats.
      const flight = Math.min(1, (ecs.res.time - f.since) / CAST_TIME);
      target.set(f.x, WATER_Y + 0.02, f.z);
      if (flight < 1) {
        bobber.position.lerpVectors(tip, target, flight);
        bobber.position.y += Math.sin(Math.PI * flight) * 1.4;
      } else {
        bobber.position.copy(target);
        const bob = Math.sin(time * 1.6) * 0.012;
        const tug = f.phase === 'bite' ? -0.045 - 0.03 * Math.sin(time * 9) : 0;
        bobber.position.y += bob + tug;
        if (f.phase === 'bite') bobber.position.x += Math.sin(time * 7) * 0.015;
      }
      bobber.visible = true;
      // The line: a thin cylinder from the rod tip to the bobber.
      from.copy(bobber.position);
      aim.subVectors(from, tip);
      const len = Math.max(0.01, aim.length());
      line.position.copy(tip).addScaledVector(aim, 0.5);
      line.quaternion.copy(q.setFromUnitVectors(UP, aim.normalize()));
      line.scale.set(1, len, 1);
      line.visible = true;
    },
  };
}

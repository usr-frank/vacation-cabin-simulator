import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three/webgpu';
import type { AmbientMix } from '../audio/ambient';
import { pickTarget, type PickTarget } from '../controls/interact';
import type { InputController } from '../controls/input';
import type { Clearing } from '../ecs/clearing';
import type { ClearingWorld } from '../ecs/components';
import { dustLevel, fireHeat, PROP_HEIGHT, steamLeft } from '../ecs/interior';
import { angleDiff } from '../ecs/math';
import { besidePlayer } from '../ecs/systems/interaction';
import type { Entity, SystemRunner } from '../ecs/world';
import type { CharacterConfig } from '../systems/character';
import { ceilingAt, DOOR, FLOOR, insideCabin, INTERIOR, PROPS } from '../systems/layout';
import { CharacterMount, type CharacterRig } from './character/build';
import type { View } from './view';
import type { World } from './world';

// Closer than Milestone 4's 5 m so outfits and the walk/idle animation read on a phone.
const CAM_DISTANCE = 3.6;
const CAM_HEIGHT = 1.15; // look-at point above the feet
const CAM_MIN_PITCH = 0.04;
const CAM_MAX_PITCH = 1.1;
const CAM_START_PITCH = 0.26;
const LOOK_SENSITIVITY = 0.0065; // radians per CSS pixel
/** Speech bubbles sit just above a character's head. */
const HEAD_TOP = 1.95;
/** Inside the cabin: a closer, higher camera that stays within the room. */
const ROOM_DISTANCE = 2.7;
const ROOM_MIN_PITCH = 0.34;
const ROOM_START_PITCH = 0.5;
/** Keep the camera this far from the walls and under the sloped ceiling. */
const ROOM_MARGIN = 0.28;
/** Closer than this (back to a wall) the player's own figure is hidden: a first-person view. */
const ROOM_CLOSE = 0.8;
const ROOM_NEAREST = 0.2;
/** Anyone this close to the doorway swings the door open. */
const DOOR_RADIUS = 2.0;

interface CharacterView {
  mount: CharacterMount;
  config: CharacterConfig | undefined;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

/**
 * Third-person view of the clearing. The simulation (movement, collision, the
 * companion's stroll, interactions) runs in the ECS; this view turns input into
 * the player's move intent, then draws every character entity at its
 * interpolated Transform and follows the player with an orbit camera.
 */
export class GameView implements View {
  readonly camera = new PerspectiveCamera(58, 1, 0.1, 220);
  private readonly views = new Map<Entity, CharacterView>();
  private camYaw = 0;
  /** The room camera is right at the player's head (their figure hidden). */
  private closeUp = false;
  private camPitch = CAM_START_PITCH;
  private readonly focus = new Vector3();
  private readonly tmp = new Vector3();
  private readonly ray = new Ray();
  private readonly hit = new Vector3();
  private alpha = 1;
  private indoors = false;
  private indoorBlend = 0;
  private snapCamera = true;
  /** Called when the player steps in or out of the cabin (the UI plays a soft fade). */
  onRoomChange: ((indoors: boolean) => void) | undefined;

  constructor(
    private readonly world: World,
    private readonly input: InputController,
    readonly clearing: Clearing,
    private readonly runner: SystemRunner<ClearingWorld>,
  ) {
    const p = this.ecs.get(clearing.player, 'transform');
    this.focus.set(p?.x ?? 0, CAM_HEIGHT, p?.z ?? 0);
  }

  get scene(): World['scene'] {
    return this.world.scene;
  }

  get ecs(): ClearingWorld {
    return this.clearing.world;
  }

  /** Builds rigs for new or changed appearances now (rather than next frame). */
  refreshCharacters(): void {
    this.syncViews();
  }

  /** The player's character (for tests and debugging). */
  get characterRig(): CharacterRig | undefined {
    return this.rigOf(this.clearing.player);
  }

  rigOf(e: Entity): CharacterRig | undefined {
    return this.views.get(e)?.mount.current;
  }

  /** True while the player is inside the cabin. */
  get inside(): boolean {
    return this.indoors;
  }

  /** Which entity (a prop, the companion…) the tap landed on, if any. */
  tap(clientX: number, clientY: number): Entity | undefined {
    const targets: PickTarget[] = [];
    for (const e of this.ecs.query('interactable', 'transform')) {
      if (e === this.clearing.player) continue;
      if (!besidePlayer(this.ecs, e)) continue; // nothing through the cabin walls
      const t = this.ecs.get(e, 'transform');
      if (!t) continue;
      const prop = this.ecs.get(e, 'prop')?.id;
      if (prop) {
        const y = prop === 'calendar' || prop === 'woodpile' ? 0 : FLOOR;
        const anchor = new Vector3(t.x, y + PROP_HEIGHT[prop], t.z);
        const object = this.world.props[prop];
        if (object) {
          targets.push({ entity: e, object, anchor });
        } else if (prop === 'bed') {
          const b = PROPS.bed;
          targets.push({
            entity: e,
            box: new Box3(
              new Vector3(b.x - 0.97, FLOOR, b.z - 0.52),
              new Vector3(b.x + 0.97, FLOOR + 0.95, b.z + 0.52),
            ),
            anchor,
          });
        }
      } else {
        const p = this.lerped(e, new Vector3());
        targets.push({
          entity: e,
          box: new Box3(
            new Vector3(p.x - 0.4, p.y, p.z - 0.4),
            new Vector3(p.x + 0.4, p.y + 1.9, p.z + 0.4),
          ),
          anchor: new Vector3(p.x, p.y + 1.0, p.z),
        });
      }
    }
    return pickTarget(clientX, clientY, this.camera, targets);
  }

  /** Where above a character's head a speech bubble should sit, in CSS pixels. */
  headOnScreen(e: Entity): ScreenPoint {
    const p = this.lerped(e, this.tmp);
    const scale = this.rigOf(e)?.root.scale.y ?? 1;
    p.y += HEAD_TOP * scale;
    p.project(this.camera);
    return {
      x: ((p.x + 1) / 2) * window.innerWidth,
      y: ((1 - p.y) / 2) * window.innerHeight,
      visible: p.z > -1 && p.z < 1,
    };
  }

  update(dt: number): void {
    const input = this.input.consume();

    // Orbit camera from drag.
    this.camYaw -= input.look.x * LOOK_SENSITIVITY;
    this.camPitch += input.look.y * LOOK_SENSITIVITY;
    this.camPitch = Math.min(CAM_MAX_PITCH, Math.max(CAM_MIN_PITCH, this.camPitch));

    // Move intent relative to the camera, in world space.
    const fx = -Math.sin(this.camYaw);
    const fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw);
    const rz = -Math.sin(this.camYaw);
    this.ecs.res.intent.x = rx * input.move.x + fx * input.move.y;
    this.ecs.res.intent.z = rz * input.move.x + fz * input.move.y;

    this.alpha = this.runner.advance(dt);

    this.syncViews();
    for (const [e, view] of this.views) {
      const rig = view.mount.current;
      if (!rig) continue;
      this.place(e, rig);
      view.mount.update(dt, this.ecs.get(e, 'mover')?.speed ?? 0);
    }

    this.updateRoom(dt);
    this.updateCamera(dt);
    const focus = this.ecs.res.focus;
    this.world.update(this.focus, this.ecs.res.time, dt, {
      highlight: focus === null ? null : (this.ecs.get(focus, 'prop')?.id ?? null),
      firewood: this.ecs.res.firewood,
      heat: fireHeat(this.ecs),
      steam: steamLeft(this.ecs),
      dust: dustLevel(this.ecs),
      indoors: this.indoorBlend,
      doorOpen: this.doorWanted() ? 1 : 0,
    });
  }

  /** In or out of the cabin, with a little hysteresis at the threshold. */
  private updateRoom(dt: number): void {
    const p = this.lerped(this.clearing.player, this.tmp);
    const now = this.indoors ? insideCabin(p.x, p.z - 0.15) : insideCabin(p.x, p.z + 0.2);
    if (now !== this.indoors) {
      this.indoors = now;
      this.snapCamera = true;
      // Turn the camera to look the way the player is walking.
      const heading = this.ecs.get(this.clearing.player, 'transform')?.heading ?? 0;
      this.camYaw = heading + Math.PI;
      if (now) this.camPitch = Math.max(this.camPitch, ROOM_START_PITCH);
      else this.camPitch = CAM_START_PITCH;
      this.onRoomChange?.(now);
    }
    this.indoorBlend += ((now ? 1 : 0) - this.indoorBlend) * (1 - Math.exp(-3 * dt));
  }

  /** How loud the fire and wind should be, from the fire's heat and where the player is. */
  ambientMix(): AmbientMix {
    const p = this.ecs.get(this.clearing.player, 'transform');
    const d = p ? Math.hypot(p.x - PROPS.stove.x, p.z - PROPS.stove.z) : Infinity;
    const near = Math.min(1, Math.max(0, (9 - d) / 7.5));
    return {
      fire: fireHeat(this.ecs) * near * (0.2 + 0.8 * this.indoorBlend),
      indoors: this.indoorBlend,
    };
  }

  /** Someone (the player or the companion) is at the door. */
  private doorWanted(): boolean {
    for (const e of this.ecs.query('mover', 'transform')) {
      const t = this.ecs.get(e, 'transform');
      if (t && Math.hypot(t.x - DOOR.x, t.z - DOOR.z) < DOOR_RADIUS) return true;
    }
    return false;
  }

  resize(width: number, height: number): void {
    this.camera.clearViewOffset();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Creates, updates and removes character rigs to match the ECS. */
  private syncViews(): void {
    for (const e of this.ecs.query('appearance', 'transform')) {
      const look = this.ecs.get(e, 'appearance')?.character;
      if (!look) continue;
      let view = this.views.get(e);
      if (!view) {
        const mount = new CharacterMount((rig) => {
          this.world.scene.add(rig.root);
          this.place(e, rig);
        });
        view = { mount, config: undefined };
        this.views.set(e, view);
      }
      if (view.config !== look) {
        view.config = look;
        view.mount.set(look);
      }
    }
    for (const [e, view] of this.views) {
      if (!this.ecs.has(e, 'appearance')) {
        view.mount.dispose();
        this.views.delete(e);
      }
    }
  }

  /** Transform position blended between the last two fixed steps. */
  private lerped(e: Entity, out: Vector3): Vector3 {
    const t = this.ecs.get(e, 'transform');
    if (!t) return out.set(0, 0, 0);
    const a = this.alpha;
    return out.set(
      t.prevX + (t.x - t.prevX) * a,
      t.prevY + (t.y - t.prevY) * a,
      t.prevZ + (t.z - t.prevZ) * a,
    );
  }

  private place(e: Entity, rig: CharacterRig): void {
    const t = this.ecs.get(e, 'transform');
    if (!t) return;
    this.lerped(e, rig.root.position);
    rig.root.rotation.y = t.prevHeading + angleDiff(t.prevHeading, t.heading) * this.alpha;
  }

  private updateCamera(dt: number): void {
    // Smoothly follow the player (snapping when stepping through the door).
    this.lerped(this.clearing.player, this.tmp);
    this.tmp.y += CAM_HEIGHT;
    if (this.snapCamera) this.focus.copy(this.tmp);
    else this.focus.lerp(this.tmp, 1 - Math.exp(-10 * dt));
    this.snapCamera = false;
    if (this.indoors) this.camPitch = Math.max(this.camPitch, ROOM_MIN_PITCH);

    const cp = Math.cos(this.camPitch);
    const dir = this.tmp.set(
      Math.sin(this.camYaw) * cp,
      Math.sin(this.camPitch),
      Math.cos(this.camYaw) * cp,
    );

    let close = false;
    if (this.indoors) {
      // Inside: a closer camera that slides in along its own line of sight to stay in the
      // room and under the sloped ceiling, so it never clips a wall on a small screen.
      // Backed right up to a wall, it ends up at the player's eyes: hide their figure.
      const distance = this.roomDistance(dir);
      this.camera.position.copy(this.focus).addScaledVector(dir, distance);
      close = distance < (this.closeUp ? ROOM_CLOSE + 0.15 : ROOM_CLOSE);
    } else {
      // Pull the camera in front of walls (e.g. the cabin) instead of clipping through.
      let distance = CAM_DISTANCE;
      this.ray.set(this.focus, dir);
      for (const box of this.world.cameraBlockers) {
        if (this.ray.intersectBox(box, this.hit)) {
          distance = Math.min(distance, Math.max(0.8, this.hit.distanceTo(this.focus) - 0.25));
        }
      }
      this.camera.position.copy(this.focus).addScaledVector(dir, distance);
      if (this.camera.position.y < 0.3) this.camera.position.y = 0.3;
    }
    this.closeUp = close;
    const rig = this.characterRig;
    if (rig) rig.root.visible = !close;
    this.camera.lookAt(this.focus);
  }

  /** How far the room camera can sit along `dir` from the focus, inside the room. */
  private roomDistance(dir: Vector3): number {
    const fits = (t: number): boolean => {
      const x = this.focus.x + dir.x * t;
      const z = this.focus.z + dir.z * t;
      const y = this.focus.y + dir.y * t;
      return (
        x > INTERIOR.minX + ROOM_MARGIN &&
        x < INTERIOR.maxX - ROOM_MARGIN &&
        z > INTERIOR.minZ + ROOM_MARGIN &&
        z < INTERIOR.maxZ - ROOM_MARGIN &&
        y < ceilingAt(x) - ROOM_MARGIN
      );
    };
    if (fits(ROOM_DISTANCE)) return ROOM_DISTANCE;
    // The focus itself is inside the room, so step out until the line leaves it.
    let t = ROOM_NEAREST;
    while (t + 0.05 <= ROOM_DISTANCE && fits(t + 0.05)) t += 0.05;
    return t;
  }
}

import {
  Box3,
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Quaternion,
  Ray,
  Vector3,
} from 'three/webgpu';
import type { AmbientMix } from '../audio/ambient';
import { seasonSounds } from '../systems/seasonAmbience';
import { pickTarget, type PickTarget } from '../controls/interact';
import type { InputController } from '../controls/input';
import type { Clearing } from '../ecs/clearing';
import type { ClearingWorld } from '../ecs/components';
import {
  chairTilt,
  dustLevel,
  fireHeat,
  PROP_HEIGHT,
  sizzleLeft,
  steamLeft,
} from '../ecs/interior';
import { angleDiff } from '../ecs/math';
import { besidePlayer } from '../ecs/systems/interaction';
import { throwFromDrag, throwStone } from '../ecs/systems/stoneSkip';
import type { Entity, SystemRunner } from '../ecs/world';
import type { CharacterConfig } from '../systems/character';
import { isDawn, isDusk } from '../systems/interior';
import { canoeSpeed } from '../ecs/systems/paddle';
import type { PropId } from '../systems/props';
import {
  ceilingAt,
  DOOR,
  FIREPIT,
  FLOOR,
  heightAt,
  insideCabin,
  INTERIOR,
  INTERIOR_LAMP,
  LANTERN,
  PROPS,
  ROCKER_SEAT,
  SKIP_THROW,
} from '../systems/layout';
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
/** Pick boxes for props that are part of cabin.glb rather than their own node. */
const TAP_BOXES: Partial<Record<PropId, Box3>> = {
  bed: new Box3(
    new Vector3(PROPS.bed.x - 0.97, FLOOR, PROPS.bed.z - 0.52),
    new Vector3(PROPS.bed.x + 0.97, FLOOR + 0.95, PROPS.bed.z + 0.52),
  ),
  // Generous boxes round the small lamps, so they're easy to tap on a phone.
  lamp: new Box3(
    new Vector3(INTERIOR_LAMP.x - 0.18, FLOOR + 0.55, INTERIOR_LAMP.z - 0.18),
    new Vector3(INTERIOR_LAMP.x + 0.18, FLOOR + 1.05, INTERIOR_LAMP.z + 0.18),
  ),
  lantern: new Box3(
    new Vector3(LANTERN.x - 0.2, LANTERN.y - 0.3, LANTERN.z - 0.25),
    new Vector3(LANTERN.x + 0.2, LANTERN.y + 0.3, LANTERN.z + 0.15),
  ),
};

/** Anyone this close to the doorway swings the door open. */
const DOOR_RADIUS = 2.0;
/**
 * Sitting in the porch rocker, the camera eases out to a wide, low three-quarter view
 * from the porch's open side: the player rocking, with the woodpile and pines beyond.
 */
const SEAT_YAW = ROCKER_SEAT.heading + Math.PI + 2.2;
const SEAT_PITCH = 0.16;
const SEAT_DISTANCE = 4.6;
const SEAT_HEIGHT = 0.85;
/** Seconds the camera takes to settle after sitting down (then dragging looks around). */
const SEAT_EASE = 2.6;
/**
 * First person in the rocker (the default): out over the meadow and the lake to the
 * mountains, eyes swaying with the chair. Dragging looks around within a comfy range.
 */
const SEAT_FP_YAW = ROCKER_SEAT.heading + Math.PI;
const SEAT_FP_PITCH = 0.02;
const FP_MIN_PITCH = -0.45;
const FP_MAX_PITCH = 0.7;
const FP_MAX_TURN = 1.9;
/**
 * At the skipping stones, the camera settles behind the player's shoulder, looking
 * out over the lake along the throw line.
 */
const SKIP_YAW = SKIP_THROW.heading + Math.PI;
const SKIP_PITCH = 0.14;
const SKIP_DISTANCE = 3.1;
/** Seconds the camera takes to settle after stepping up to the stones. */
const SKIP_EASE = 1.8;
/** Eyes a touch in front of the head's pivot, so the face never fills the view. */
const EYE_FORWARD = 0.12;
const EYE_UP = 0.1;
/** Seated, which way the camera looks: from the player's eyes or from behind. */
export type SeatView = 'first' | 'third';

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
  // Far enough for the mountain ridges round the horizon (they are drawn without fog).
  readonly camera = new PerspectiveCamera(58, 1, 0.1, 420);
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
  /** Follow distance and look-at height outdoors (eased when sitting down or getting up). */
  private camDistance = CAM_DISTANCE;
  private camHeight = CAM_HEIGHT;
  private seated = false;
  private seatEase = 0;
  private seatView: SeatView = 'first';
  private skipping = false;
  private skipEase = 0;
  private readonly eye = new Vector3();
  /** A mug for the player's hand while they sip (made once, shown when sipping). */
  private readonly mug = makeMug();
  private readonly mugQ = new Quaternion();
  private readonly mugTurn = new Quaternion();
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
        const y = prop === 'calendar' ? 0 : heightAt(t.x, t.z);
        const anchor = new Vector3(t.x, y + PROP_HEIGHT[prop], t.z);
        const object = this.world.props[prop];
        if (object) {
          targets.push({ entity: e, object, anchor });
        } else {
          const box = TAP_BOXES[prop];
          if (box) targets.push({ entity: e, box, anchor });
        }
      } else if (this.ecs.get(e, 'yardPatch')) {
        // A pile of leaves or snow: a generous low box, easy to tap on a phone.
        targets.push({
          entity: e,
          box: new Box3(
            new Vector3(t.x - 0.8, t.y, t.z - 0.8),
            new Vector3(t.x + 0.8, t.y + 0.7, t.z + 0.8),
          ),
          anchor: new Vector3(t.x, t.y + 0.3, t.z),
        });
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
    const fpLook = this.seated && this.seatView === 'first';
    this.camPitch = Math.min(
      fpLook ? FP_MAX_PITCH : CAM_MAX_PITCH,
      Math.max(fpLook ? FP_MIN_PITCH : CAM_MIN_PITCH, this.camPitch),
    );

    // Move intent relative to the camera, in world space.
    const fx = -Math.sin(this.camYaw);
    const fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw);
    const rz = -Math.sin(this.camYaw);
    this.ecs.res.intent.x = rx * input.move.x + fx * input.move.y;
    this.ecs.res.intent.z = rz * input.move.x + fz * input.move.y;

    this.alpha = this.runner.advance(dt);

    this.syncViews();
    const tilt = chairTilt(this.ecs);
    for (const [e, view] of this.views) {
      const rig = view.mount.current;
      if (!rig) continue;
      this.place(e, rig, tilt);
      view.mount.update(dt, this.ecs.get(e, 'mover')?.speed ?? 0, {
        sit: this.ecs.has(e, 'seated') || this.ecs.has(e, 'paddling'),
        sip: this.ecs.has(e, 'sipping'),
      });
    }
    this.holdMug();

    this.updateRoom(dt);
    this.updateSeat(input.look.x !== 0 || input.look.y !== 0, dt);
    this.updateSkip(input, dt);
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
      sizzle: sizzleLeft(this.ecs),
      rock: tilt,
      radio: this.ecs.res.radio,
      lamps: this.ecs.res.lamps,
      dusk: isDusk(this.ecs.res.today),
      dawn: isDawn(this.ecs.res.today),
      canoe: this.ecs.res.canoe,
      canoeSpeed: canoeSpeed(this.ecs),
      firepitLit: this.ecs.res.firepitLit,
      season: this.ecs.res.season,
      weather: this.ecs.res.weather,
      day: this.ecs.res.day,
      pendingPatches: this.ecs.res.yardPending,
      focusPatch: focus === null ? null : (this.ecs.get(focus, 'yardPatch')?.id ?? null),
      owned: this.ecs.res.upgrades,
      gardenStage: this.ecs.res.gardenStage,
    });
    this.world.fishing.update(
      this.ecs,
      this.alpha,
      this.ecs.res.time,
      focus !== null && this.ecs.get(focus, 'prop')?.id === 'rod',
    );
    this.world.skipping.update(this.ecs, this.alpha, this.ecs.res.time, input.pull);
    this.world.wildlife.update(
      this.ecs,
      this.alpha,
      this.ecs.res.time,
      dt,
      isDusk(this.ecs.res.today),
    );
  }

  /** Sitting in the rocker: from the player's eyes ('first', the default) or from behind. */
  get seatViewMode(): SeatView {
    return this.seatView;
  }

  /** Switches the seated view between first and third person (eases over). */
  toggleSeatView(): SeatView {
    this.seatView = this.seatView === 'first' ? 'third' : 'first';
    this.seatEase = SEAT_EASE;
    return this.seatView;
  }

  /** True while the player sits in the rocker looking out through their own eyes. */
  private get firstPerson(): boolean {
    return this.seated && this.seatView === 'first' && !this.indoors;
  }

  /** Puts the mug in the player's hand while it is raised, and takes it away after. */
  private holdMug(): void {
    const rig = this.characterRig;
    const show = rig !== undefined && rig.sipAmount > 0.12;
    if (!show) {
      if (this.mug.parent) this.mug.removeFromParent();
      return;
    }
    if (this.mug.parent !== rig.hand) rig.hand.add(this.mug);
    // Keep it upright, handle out to the side, whatever the hand's own angle:
    // local = hand⁻¹ · character.
    rig.hand.getWorldQuaternion(this.mugQ).invert();
    rig.root.getWorldQuaternion(this.mugTurn);
    this.mug.quaternion.copy(this.mugQ).multiply(this.mugTurn);
  }

  /**
   * The skipping stance: while the player stands at the stones, drags pull back a
   * throw instead of turning the camera, and releasing sends the stone out over
   * the lake. Stepping in eases the camera behind the throw line once.
   */
  private updateSkip(input: ReturnType<InputController['consume']>, dt: number): void {
    const skipping = this.ecs.has(this.clearing.player, 'skipping');
    this.input.setThrowMode(skipping);
    if (skipping !== this.skipping) {
      this.skipping = skipping;
      if (skipping) this.skipEase = SKIP_EASE;
    }
    if (this.skipEase > 0 && skipping) {
      this.skipEase -= dt;
      const k = 1 - Math.exp(-2.2 * dt);
      this.camYaw += angleDiff(this.camYaw, SKIP_YAW) * k;
      this.camPitch += (SKIP_PITCH - this.camPitch) * k;
      this.camDistance += (SKIP_DISTANCE - this.camDistance) * k;
    }
    if (input.release && skipping) {
      const spec = throwFromDrag(input.release.dx, input.release.dy, input.release.flick);
      throwStone(this.ecs, this.clearing.player, spec);
    }
  }

  /** Sitting down eases the camera out to the porch view; getting up eases it back. */
  private updateSeat(looking: boolean, dt: number): void {
    const seated = this.ecs.has(this.clearing.player, 'seated');
    if (seated !== this.seated) {
      this.seated = seated;
      this.seatEase = seated ? SEAT_EASE : 0;
      if (seated) this.seatView = 'first';
      else if (this.camPitch < CAM_MIN_PITCH) this.camPitch = CAM_START_PITCH;
    }
    const k = 1 - Math.exp(-2.2 * dt);
    const fp = this.seatView === 'first';
    if (this.seatEase > 0) {
      this.seatEase = looking ? 0 : this.seatEase - dt; // a drag takes over the camera
      this.camYaw += angleDiff(this.camYaw, fp ? SEAT_FP_YAW : SEAT_YAW) * k;
      this.camPitch += ((fp ? SEAT_FP_PITCH : SEAT_PITCH) - this.camPitch) * k;
    }
    if (seated && fp) {
      // Look around from the chair, but not over your own shoulder.
      const turn = angleDiff(SEAT_FP_YAW, this.camYaw);
      if (Math.abs(turn) > FP_MAX_TURN) this.camYaw = SEAT_FP_YAW + Math.sign(turn) * FP_MAX_TURN;
      this.camPitch = Math.min(FP_MAX_PITCH, Math.max(FP_MIN_PITCH, this.camPitch));
    }
    this.camDistance += ((seated ? SEAT_DISTANCE : CAM_DISTANCE) - this.camDistance) * k;
    this.camHeight += ((seated ? SEAT_HEIGHT : CAM_HEIGHT) - this.camHeight) * k;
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

  /** Rain, wind, birds and crickets for today's weather (the mixer softens them indoors). */
  private seasonalMix(): Pick<AmbientMix, 'rain' | 'windScale' | 'birds' | 'crickets'> {
    const sounds = seasonSounds(
      this.ecs.res.weather,
      isDusk(this.ecs.res.today),
      isDawn(this.ecs.res.today),
    );
    return {
      rain: sounds.rain,
      windScale: sounds.wind,
      birds: sounds.birds * (1 - 0.7 * this.indoorBlend),
      crickets: sounds.crickets * (1 - 0.6 * this.indoorBlend),
    };
  }

  /** The ambient mix: fire, wind, the skillet and the rocking chair, from where the player is. */
  ambientMix(): AmbientMix {
    const p = this.ecs.get(this.clearing.player, 'transform');
    const d = p ? Math.hypot(p.x - PROPS.stove.x, p.z - PROPS.stove.z) : Infinity;
    const near = Math.min(1, Math.max(0, (9 - d) / 7.5));
    const pan = p ? Math.hypot(p.x - PROPS.skillet.x, p.z - PROPS.skillet.z) : Infinity;
    return {
      fire: fireHeat(this.ecs) * near * (0.2 + 0.8 * this.indoorBlend),
      indoors: this.indoorBlend,
      sizzle:
        Math.min(1, sizzleLeft(this.ecs) / 3) *
        Math.min(1, Math.max(0, (7 - pan) / 5)) *
        (0.15 + 0.85 * this.indoorBlend),
      rock: chairTilt(this.ecs),
      radio: this.ecs.res.radio,
      ...this.seasonalMix(),
      // Clear in the room, faint from the porch through the open door, gone further out.
      campfire: p
        ? this.world.grounds.heat *
          Math.min(1, Math.max(0, (14 - Math.hypot(p.x - FIREPIT.x, p.z - FIREPIT.z)) / 11)) *
          (1 - 0.8 * this.indoorBlend)
        : 0,
      radioLevel: p
        ? Math.min(1, Math.max(0, (9 - Math.hypot(p.x - PROPS.radio.x, p.z - PROPS.radio.z)) / 6)) *
          (0.25 + 0.75 * this.indoorBlend)
        : 0,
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

  private place(e: Entity, rig: CharacterRig, tilt = 0): void {
    const t = this.ecs.get(e, 'transform');
    if (!t) return;
    this.lerped(e, rig.root.position);
    // Heading first, then the chair's rock about the hips' side-to-side axis (+ = back).
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.y = t.prevHeading + angleDiff(t.prevHeading, t.heading) * this.alpha;
    rig.root.rotation.x = this.ecs.has(e, 'seated') ? -tilt : 0;
  }

  private updateCamera(dt: number): void {
    // Smoothly follow the player (snapping when stepping through the door).
    this.lerped(this.clearing.player, this.tmp);
    this.tmp.y += this.indoors ? CAM_HEIGHT : this.camHeight;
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
    const rig = this.characterRig;
    if (this.firstPerson && rig) {
      // From the player's own eyes: the head sways with the chair; look along -dir.
      rig.head.getWorldPosition(this.eye);
      const heading = ROCKER_SEAT.heading;
      this.eye.x += Math.sin(heading) * EYE_FORWARD;
      this.eye.z += Math.cos(heading) * EYE_FORWARD;
      this.eye.y += EYE_UP;
      this.camera.position.copy(this.eye);
      this.camera.lookAt(this.eye.x - dir.x, this.eye.y - dir.y, this.eye.z - dir.z);
      rig.root.visible = false;
      this.closeUp = false;
      return;
    }
    if (this.indoors) {
      // Inside: a closer camera that slides in along its own line of sight to stay in the
      // room and under the sloped ceiling, so it never clips a wall on a small screen.
      // Backed right up to a wall, it ends up at the player's eyes: hide their figure.
      const distance = this.roomDistance(dir);
      this.camera.position.copy(this.focus).addScaledVector(dir, distance);
      close = distance < (this.closeUp ? ROOM_CLOSE + 0.15 : ROOM_CLOSE);
    } else {
      // Pull the camera in front of walls (e.g. the cabin) instead of clipping through.
      let distance = this.camDistance;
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

/** A small enamel camp mug, centred on the palm (the game keeps it upright). */
function makeMug(): Group {
  const g = new Group();
  g.name = 'HeldMug';
  const enamel = new MeshStandardMaterial({ color: '#3d6a8a', roughness: 0.4 });
  const cup = new Mesh(new CylinderGeometry(0.042, 0.038, 0.085, 12), enamel);
  const handle = new Mesh(new BoxGeometry(0.012, 0.05, 0.028), enamel);
  handle.position.x = -0.05; // toward the character's right, out of the hand
  g.add(cup, handle);
  return g;
}

import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three/webgpu';
import { pickTarget, type PickTarget } from '../controls/interact';
import type { InputController } from '../controls/input';
import type { Clearing } from '../ecs/clearing';
import type { ClearingWorld } from '../ecs/components';
import { angleDiff } from '../ecs/math';
import type { Entity, SystemRunner } from '../ecs/world';
import type { CharacterConfig } from '../systems/character';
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
  private camPitch = CAM_START_PITCH;
  private readonly focus = new Vector3();
  private readonly tmp = new Vector3();
  private readonly ray = new Ray();
  private readonly hit = new Vector3();
  private alpha = 1;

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

  /** Which entity (woodpile, companion…) the tap landed on, if any. */
  tap(clientX: number, clientY: number): Entity | undefined {
    const targets: PickTarget[] = [];
    for (const e of this.ecs.query('interactable', 'transform')) {
      if (e === this.clearing.player) continue;
      const t = this.ecs.get(e, 'transform');
      if (!t) continue;
      if (e === this.clearing.woodpile) {
        targets.push({
          entity: e,
          object: this.world.woodpile,
          anchor: new Vector3(t.x, 0.45, t.z),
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

    this.updateCamera(dt);
    const focus = this.ecs.res.focus;
    this.world.update(this.focus, this.ecs.res.time, focus === this.clearing.woodpile);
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
    // Smoothly follow the player.
    this.lerped(this.clearing.player, this.tmp);
    this.tmp.y += CAM_HEIGHT;
    this.focus.lerp(this.tmp, 1 - Math.exp(-10 * dt));

    const cp = Math.cos(this.camPitch);
    const dir = this.tmp.set(
      Math.sin(this.camYaw) * cp,
      Math.sin(this.camPitch),
      Math.cos(this.camYaw) * cp,
    );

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
    this.camera.lookAt(this.focus);
  }
}

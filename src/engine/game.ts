import { PerspectiveCamera, Ray, Vector3, type Object3D } from 'three/webgpu';
import { pickInteractable, type Pick } from '../controls/interact';
import type { InputController } from '../controls/input';
import type { CharacterConfig } from '../systems/character';
import { CharacterMount, type CharacterRig } from './character/build';
import type { View } from './view';
import type { World } from './world';

const WALK_SPEED = 3.2; // m/s
const ACCEL = 10;
const TURN_RATE = 11;
const PLAYER_RADIUS = 0.3;
const REACH = 3.2; // metres from the character to an interactable's centre

const CAM_DISTANCE = 5;
const CAM_HEIGHT = 1.3; // look-at point above the feet
const CAM_MIN_PITCH = 0.04;
const CAM_MAX_PITCH = 1.15;
const LOOK_SENSITIVITY = 0.0065; // radians per CSS pixel

export interface TapResult {
  pick: Pick;
  inReach: boolean;
}

/** Third-person exploration: character controller + smooth orbit/follow camera. */
export class GameView implements View {
  readonly camera = new PerspectiveCamera(60, 1, 0.1, 220);
  readonly position = new Vector3(0, 0, 2);
  private readonly character = new CharacterMount((rig) => {
    this.world.scene.add(rig.root);
    this.syncRig();
  });
  private heading = Math.PI; // facing the cabin (-Z)
  private readonly velocity = new Vector3();
  private camYaw = 0;
  private camPitch = 0.32;
  private readonly focus = new Vector3();
  private time = 0;
  private highlighted: Object3D | null = null;
  private readonly tmp = new Vector3();
  private readonly ray = new Ray();
  private readonly hit = new Vector3();

  constructor(
    private readonly world: World,
    private readonly input: InputController,
  ) {
    this.position.set(world.playerStart.x, 0, world.playerStart.z);
    this.focus.copy(this.position).setY(CAM_HEIGHT);
  }

  get scene(): World['scene'] {
    return this.world.scene;
  }

  setCharacter(config: CharacterConfig): void {
    this.character.set(config);
  }

  /** The character currently shown (for tests and debugging). */
  get characterRig(): CharacterRig | undefined {
    return this.character.current;
  }

  /** Called by the input controller's tap handler. */
  tap(clientX: number, clientY: number): TapResult | undefined {
    const pick = pickInteractable(clientX, clientY, this.camera, this.world.interactables);
    if (!pick) return undefined;
    pick.object.getWorldPosition(this.tmp);
    const inReach = Math.hypot(this.tmp.x - this.position.x, this.tmp.z - this.position.z) <= REACH;
    return { pick, inReach };
  }

  update(dt: number): void {
    this.time += dt;
    const input = this.input.consume();

    // Orbit camera from drag.
    this.camYaw -= input.look.x * LOOK_SENSITIVITY;
    this.camPitch += input.look.y * LOOK_SENSITIVITY;
    this.camPitch = Math.min(CAM_MAX_PITCH, Math.max(CAM_MIN_PITCH, this.camPitch));

    // Movement relative to the camera.
    const fx = -Math.sin(this.camYaw);
    const fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw);
    const rz = -Math.sin(this.camYaw);
    const wantX = (rx * input.move.x + fx * input.move.y) * WALK_SPEED;
    const wantZ = (rz * input.move.x + fz * input.move.y) * WALK_SPEED;
    const k = 1 - Math.exp(-ACCEL * dt);
    this.velocity.x += (wantX - this.velocity.x) * k;
    this.velocity.z += (wantZ - this.velocity.z) * k;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.collide();
    // Step smoothly up onto the porch / steps.
    const ground = this.world.heightAt(this.position.x, this.position.z);
    this.position.y += (ground - this.position.y) * (1 - Math.exp(-14 * dt));

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (Math.hypot(wantX, wantZ) > 0.05) {
      const target = Math.atan2(wantX, wantZ);
      let diff = target - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff)); // shortest way round
      this.heading += diff * (1 - Math.exp(-TURN_RATE * dt));
    }
    this.character.update(dt, speed);
    this.syncRig();

    this.updateCamera(dt);
    this.highlighted = this.nearestInteractable();
    this.world.update(this.position, this.time, this.highlighted);
  }

  resize(width: number, height: number): void {
    this.camera.clearViewOffset();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private syncRig(): void {
    const rig = this.character.current;
    if (!rig) return;
    rig.root.position.copy(this.position);
    rig.root.rotation.y = this.heading;
  }

  private collide(): void {
    const p = this.position;
    for (const b of this.world.boxes) {
      const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d < PLAYER_RADIUS) {
        if (d > 1e-5) {
          p.x = cx + (dx / d) * PLAYER_RADIUS;
          p.z = cz + (dz / d) * PLAYER_RADIUS;
        } else {
          // Centre inside the box: push out through the nearest edge.
          const exits = [p.x - b.minX, b.maxX - p.x, p.z - b.minZ, b.maxZ - p.z];
          const i = exits.indexOf(Math.min(...exits));
          if (i === 0) p.x = b.minX - PLAYER_RADIUS;
          else if (i === 1) p.x = b.maxX + PLAYER_RADIUS;
          else if (i === 2) p.z = b.minZ - PLAYER_RADIUS;
          else p.z = b.maxZ + PLAYER_RADIUS;
        }
      }
    }
    for (const c of this.world.circles) {
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const min = c.r + PLAYER_RADIUS;
      const d = Math.hypot(dx, dz);
      if (d < min && d > 1e-5) {
        p.x = c.x + (dx / d) * min;
        p.z = c.z + (dz / d) * min;
      }
    }
    const r = Math.hypot(p.x, p.z);
    const max = this.world.boundsRadius;
    if (r > max) {
      p.x *= max / r;
      p.z *= max / r;
    }
  }

  private updateCamera(dt: number): void {
    // Smoothly follow the character.
    this.tmp.set(this.position.x, this.position.y + CAM_HEIGHT, this.position.z);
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

  private nearestInteractable(): Object3D | null {
    let best: Object3D | null = null;
    let bestDist = REACH;
    for (const obj of this.world.interactables) {
      obj.getWorldPosition(this.tmp);
      const d = Math.hypot(this.tmp.x - this.position.x, this.tmp.z - this.position.z);
      if (d < bestDist) {
        bestDist = d;
        best = obj;
      }
    }
    return best;
  }
}

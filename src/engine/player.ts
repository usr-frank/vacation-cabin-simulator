import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import type { InputState } from '../controls/input';

const WALK_SPEED = 3.2; // m/s
const EYE_HEIGHT = 1.65;
const LOOK_SENSITIVITY = 0.0045; // radians per CSS pixel
const MAX_PITCH = Math.PI / 2 - 0.05;

export class Player {
  readonly camera: PerspectiveCamera;
  private yaw = 0;
  private pitch = 0;
  private readonly forward = new Vector3();
  private readonly right = new Vector3();

  constructor() {
    this.camera = new PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 200);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, EYE_HEIGHT, 4);
  }

  update(input: InputState, dt: number): void {
    this.yaw -= input.look.x * LOOK_SENSITIVITY;
    this.pitch -= input.look.y * LOOK_SENSITIVITY;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const step = WALK_SPEED * dt;
    this.camera.position
      .addScaledVector(this.forward, input.move.y * step)
      .addScaledVector(this.right, input.move.x * step);
    this.camera.position.y = EYE_HEIGHT;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}

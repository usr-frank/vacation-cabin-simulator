import type { PerspectiveCamera, Scene } from 'three/webgpu';

/** One renderable screen (character creator, game world). Only one is active at a time. */
export interface View {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  update(dt: number): void;
  resize(width: number, height: number): void;
}

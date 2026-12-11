import {
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  TorusGeometry,
} from 'three/webgpu';
import { capturePointer } from '../controls/pointer';
import type { CharacterConfig } from '../systems/character';
import { CharacterMount, type CharacterRig } from './character/build';
import { disposeLights, ResourceBag } from './disposal';
import type { View } from './view';

/** Screen-space area covered by the creator's HTML panel, in CSS pixels. */
export interface ScreenInset {
  right: number;
  bottom: number;
}

const FRAME_HEIGHT = 2.2; // metres of world visible vertically around the character
const FRAME_WIDTH = 1.35;
const FOCUS_Y = 0.86;
const FOV = 28;
const MAX_SPIN = 9; // rad/s, so a hard flick can't send it spinning wildly

/**
 * Warmly lit turntable for character creation. Swipe anywhere on the canvas
 * (outside the panel) to spin it; it keeps a little momentum.
 */
export class CreatorStage implements View {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 40);
  private readonly bag = new ResourceBag();
  private readonly turntable = new Group();
  private readonly character = new CharacterMount((rig) => {
    rig.root.position.y = 0.1;
    this.turntable.add(rig.root);
  });
  private yaw = 0.45;
  private velocity = 0;
  private drag: { id: number; x: number; t: number } | undefined;
  private readonly abort = new AbortController();

  constructor(
    private readonly surface: HTMLElement,
    private readonly getInset: () => ScreenInset,
  ) {
    const s = this.scene;
    s.background = new Color('#2a201b');

    const floor = new Mesh(
      this.bag.track(new CircleGeometry(7, 48)),
      this.bag.track(new MeshStandardMaterial({ color: '#3b2d25', roughness: 0.95 })),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);

    const wood = this.bag.track(new MeshStandardMaterial({ color: '#8c5e3c', roughness: 0.55 }));
    const pedestal = new Mesh(this.bag.track(new CylinderGeometry(0.72, 0.78, 0.1, 48)), wood);
    pedestal.position.y = 0.05;
    pedestal.receiveShadow = true;
    pedestal.castShadow = true;
    const rug = new Mesh(
      this.bag.track(new CircleGeometry(0.6, 40)),
      this.bag.track(new MeshStandardMaterial({ color: '#a4473a', roughness: 1 })),
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.y = 0.102;
    rug.receiveShadow = true;
    const trim = new Mesh(
      this.bag.track(new TorusGeometry(0.6, 0.012, 6, 64)),
      this.bag.track(new MeshStandardMaterial({ color: '#e2b445', roughness: 0.8 })),
    );
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.103;
    this.turntable.add(pedestal, rug, trim);
    s.add(this.turntable);

    // Cozy lighting: warm key, soft fill, a fireplace glow, and two warm rim lights
    // behind the pedestal that outline hair, shoulders and fabric against the dark room.
    s.add(new HemisphereLight('#fff0e0', '#3a2a20', 1.05));
    const key = new DirectionalLight('#ffe2c2', 2.7);
    key.position.set(1.4, 4.5, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -2.5;
    key.shadow.camera.right = 2.5;
    key.shadow.camera.top = 2.5;
    key.shadow.camera.bottom = -2.5;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 10;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    const rimL = new DirectionalLight('#ffb36b', 3.2);
    rimL.position.set(-2.6, 2.4, -3.2);
    const rimR = new DirectionalLight('#ffc98f', 2.4);
    rimR.position.set(2.8, 1.6, -3);
    const fire = new PointLight('#ff8a3d', 7, 7, 2);
    fire.position.set(-2.2, 0.9, 1.4);
    // A soft warm bounce off the rug, lifting faces and the undersides of hair.
    const bounce = new PointLight('#ffb27a', 1.6, 2.4, 2);
    bounce.position.set(0, 0.25, 0.75);
    s.add(key, rimL, rimR, fire, bounce);

    this.listen();
  }

  setCharacter(config: CharacterConfig): void {
    this.character.set(config);
  }

  /** The character currently shown (for tests and debugging). */
  get characterRig(): CharacterRig | undefined {
    return this.character.current;
  }

  update(dt: number): void {
    if (!this.drag) {
      this.yaw += this.velocity * dt;
      this.velocity *= Math.exp(-3.5 * dt);
    }
    this.turntable.rotation.y = this.yaw;
    this.character.update(dt, 0);
  }

  /**
   * Frames the character in the part of the screen not covered by the panel
   * (below it in landscape, above it in portrait) using a camera view offset.
   */
  resize(width: number, height: number): void {
    const inset = this.getInset();
    const visW = Math.max(1, width - inset.right);
    const visH = Math.max(1, height - inset.bottom);
    const fullW = width + inset.right;
    const fullH = height + inset.bottom;
    this.camera.aspect = fullW / fullH;
    this.camera.setViewOffset(fullW, fullH, inset.right, inset.bottom, width, height);

    const metresPerPx = Math.max(FRAME_HEIGHT / visH, FRAME_WIDTH / visW);
    const halfFov = ((FOV / 2) * Math.PI) / 180;
    const distance = (metresPerPx * fullH) / 2 / Math.tan(halfFov);
    this.camera.position.set(0, FOCUS_Y + distance * 0.06, distance);
    this.camera.lookAt(0, FOCUS_Y, 0);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.abort.abort();
    this.character.dispose();
    disposeLights(this.scene); // the key light's shadow map (2 GPU textures)
    this.bag.dispose();
  }

  private listen(): void {
    const { signal } = this.abort;
    const el = this.surface;
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (this.drag) return;
        capturePointer(el, e.pointerId);
        this.drag = { id: e.pointerId, x: e.clientX, t: performance.now() };
        this.velocity = 0;
      },
      { signal },
    );
    el.addEventListener(
      'pointermove',
      (e) => {
        if (this.drag?.id !== e.pointerId) return;
        const now = performance.now();
        const delta = (e.clientX - this.drag.x) * 0.011;
        const dt = Math.max(1, now - this.drag.t) / 1000;
        this.yaw += delta;
        const v = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, delta / dt));
        this.velocity = this.velocity * 0.6 + v * 0.4;
        this.drag.x = e.clientX;
        this.drag.t = now;
      },
      { signal },
    );
    const end = (e: PointerEvent): void => {
      if (this.drag?.id !== e.pointerId) return;
      if (performance.now() - this.drag.t > 80) this.velocity = 0; // held still before lifting
      this.drag = undefined;
    };
    el.addEventListener('pointerup', end, { signal });
    el.addEventListener('pointercancel', end, { signal });
  }
}

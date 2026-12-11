import { Color, DirectionalLight, Fog, HemisphereLight, Vector3, type Scene } from 'three/webgpu';
import { color, dot, max, mix, positionWorldDirection, pow, smoothstep, uniform } from 'three/tsl';

/** Golden-hour palette. Fog colour == horizon colour so distant trees melt into the sky. */
export const HORIZON = '#f3c48f';
const ZENITH = '#7ea4c8';
const SUN_HAZE = '#ffd7a0';
const SUN_CORE = '#fff1d2';

/** Low sun behind the player's start, so the cabin front is lit warmly. */
const SUN_OFFSET = new Vector3(30, 15, 24);
const SHADOW_SPAN = 20; // half-size of the shadow box around the player (m)
const SHADOW_MAP = 2048;

export interface Sky {
  sun: DirectionalLight;
  /** Keep the shadow box centred on `focus`, snapped to shadow texels (no shimmer). */
  follow(focus: Vector3): void;
}

export function addSky(scene: Scene): Sky {
  // Gradient sky + sun glow, built with TSL so it runs on WebGPU and WebGL 2 alike.
  const sunDir = uniform(SUN_OFFSET.clone().normalize());
  const dir = positionWorldDirection;
  const gradient = mix(color(HORIZON), color(ZENITH), smoothstep(-0.02, 0.55, dir.y));
  const toward = max(dot(dir, sunDir), 0);
  const haze = color(SUN_HAZE).mul(pow(toward, 6).mul(0.45));
  const core = color(SUN_CORE).mul(pow(toward, 600).mul(3));
  scene.backgroundNode = gradient.add(haze).add(core);
  scene.fog = new Fog(HORIZON, 30, 105);

  // Cool sky fill + warm bounce from the ground; the sun does the golden work.
  scene.add(new HemisphereLight('#bcd0ea', '#7a5a3a', 1.05));

  const sun = new DirectionalLight('#ffb978', 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  const cam = sun.shadow.camera;
  cam.left = -SHADOW_SPAN;
  cam.right = SHADOW_SPAN;
  cam.top = SHADOW_SPAN;
  cam.bottom = -SHADOW_SPAN;
  cam.near = 1;
  cam.far = 110;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);

  // Light-space basis for texel snapping.
  const forward = SUN_OFFSET.clone().normalize().negate();
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), forward).normalize();
  const up = new Vector3().crossVectors(forward, right).normalize();
  const texel = (2 * SHADOW_SPAN) / SHADOW_MAP;
  const snapped = new Vector3();

  return {
    sun,
    follow(focus) {
      const r = Math.round(focus.dot(right) / texel) * texel;
      const u = Math.round(focus.dot(up) / texel) * texel;
      const f = focus.dot(forward);
      snapped.copy(right).multiplyScalar(r).addScaledVector(up, u).addScaledVector(forward, f);
      sun.target.position.copy(snapped);
      sun.position.copy(snapped).add(SUN_OFFSET);
    },
  };
}

export const SKY_HORIZON = new Color(HORIZON);

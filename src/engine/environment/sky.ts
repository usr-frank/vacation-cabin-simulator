import { Color, DirectionalLight, Fog, HemisphereLight, Vector3, type Scene } from 'three/webgpu';
import {
  color,
  dot,
  floor,
  fract,
  length,
  max,
  mix,
  positionWorldDirection,
  pow,
  sin,
  smoothstep,
  time,
  uniform,
  vec3,
} from 'three/tsl';
import type { EnvLook } from './seasonBlend';

/** Golden-hour palette. Fog colour == horizon colour so distant trees melt into the sky. */
export const HORIZON = '#f3c48f';
const ZENITH = '#7ea4c8';
const SUN_HAZE = '#ffd7a0';
const SUN_CORE = '#fff1d2';
/** Dusk: a rosy horizon under a deepening blue, a low ember sun and dimmer light. */
const DUSK_HORIZON = '#e0906e';
const DUSK_ZENITH = '#4a5784';
const DUSK_SUN = '#ff8a52';
const NIGHT_ZENITH = '#1b2350';

/** Low sun behind the player's start, so the cabin front is lit warmly. */
const SUN_OFFSET = new Vector3(30, 15, 24);
const SHADOW_SPAN = 20; // half-size of the shadow box around the player (m)
const SHADOW_MAP = 2048;

export interface Sky {
  sun: DirectionalLight;
  /** Blend toward dusk: 0 golden afternoon – 1 evening settled in. */
  setDusk(amount: number): void;
  /** Stars: 0 none – 1 a full clear night (the sky also deepens). */
  setStars(amount: number): void;
  /** The season's and weather's colours and light (call each frame; cheap). */
  setLook(look: EnvLook): void;
  /** Keep the shadow box centred on `focus`, snapped to shadow texels (no shimmer). */
  follow(focus: Vector3): void;
}

export function addSky(scene: Scene): Sky {
  // Gradient sky + sun glow, built with TSL so it runs on WebGPU and WebGL 2 alike.
  const sunDir = uniform(SUN_OFFSET.clone().normalize());
  const dusk = uniform(0);
  const horizonDay = uniform(new Color(HORIZON));
  const zenithDay = uniform(new Color(ZENITH));
  const dir = positionWorldDirection;
  const horizon = mix(horizonDay, color(DUSK_HORIZON), dusk);
  const stars = uniform(0);
  // A deeper, bluer zenith when the stars are out.
  const zenith = mix(
    mix(zenithDay, color(DUSK_ZENITH), dusk),
    color(NIGHT_ZENITH),
    stars.mul(0.75),
  );
  const gradient = mix(horizon, zenith, smoothstep(-0.02, 0.55, dir.y));
  const toward = max(dot(dir, sunDir), 0);
  const haze = mix(color(SUN_HAZE), color(DUSK_SUN), dusk).mul(pow(toward, 6).mul(0.45));
  const core = color(SUN_CORE).mul(pow(toward, 600).mul(dusk.oneMinus().mul(2).add(1)));
  // Stars: sparse points on a cube grid over the sky, each twinkling on its own beat.
  const cell = floor(dir.mul(120));
  const rand = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
  const local = fract(dir.mul(120)).sub(0.5);
  const twinkle = sin(time.mul(1.6).add(rand.mul(60)))
    .mul(0.25)
    .add(0.75);
  const point = smoothstep(0.988, 0.994, rand).mul(smoothstep(0.34, 0.12, length(local)));
  const high = smoothstep(0.08, 0.4, dir.y);
  const starlight = vec3(1, 0.97, 0.9).mul(point.mul(twinkle).mul(high).mul(stars).mul(2.2));
  scene.backgroundNode = gradient.add(haze).add(core).add(starlight);
  const fog = new Fog(HORIZON, 30, 105);
  scene.fog = fog;

  // Cool sky fill + warm bounce from the ground; the sun does the golden work.
  const fill = new HemisphereLight('#bcd0ea', '#7a5a3a', 1.05);
  scene.add(fill);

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

  const day = { horizon: new Color(HORIZON), sun: new Color('#ffb978'), sky: new Color('#bcd0ea') };
  const eve = {
    horizon: new Color(DUSK_HORIZON),
    sun: new Color(DUSK_SUN),
    sky: new Color('#8a93c0'),
  };
  let dayLight = 3.4;
  let dayFill = 1.05;
  let fogNear = 30;
  let fogFar = 105;
  let amount = 0;
  const apply = (): void => {
    fog.color.copy(day.horizon).lerp(eve.horizon, amount);
    fog.near = fogNear;
    fog.far = fogFar;
    sun.color.copy(day.sun).lerp(eve.sun, amount);
    sun.intensity = dayLight - 2.0 * amount * (dayLight / 3.4);
    fill.color.copy(day.sky).lerp(eve.sky, amount);
    fill.intensity = dayFill - 0.4 * amount * (dayFill / 1.05);
  };

  return {
    sun,
    setDusk(next) {
      const t = Math.min(1, Math.max(0, next));
      if (Math.abs(t - amount) < 0.002) return;
      amount = t;
      dusk.value = t;
      apply();
    },
    setStars(next) {
      stars.value = Math.min(1, Math.max(0, next));
    },
    setLook(look) {
      horizonDay.value.copy(look.horizon);
      zenithDay.value.copy(look.zenith);
      day.horizon.copy(look.horizon);
      day.sun.copy(look.sun);
      day.sky.copy(look.fill);
      dayLight = look.sunIntensity;
      dayFill = look.fillIntensity;
      fogNear = look.fogNear;
      fogFar = look.fogFar;
      apply();
    },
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

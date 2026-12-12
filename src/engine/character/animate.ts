import { HIP_HEIGHT, type Skeleton } from './rig';

const TAU = Math.PI * 2;
/** Speed (m/s) at which the walk is at full stride; the game's top speed. */
const FULL_STRIDE_SPEED = 3.2;
/** Seconds per breath while idle. */
const BREATH_PERIOD = 3.8;

/** Held poses layered over idle/walk: sitting (the rocking chair) and sipping a mug. */
export interface RigPose {
  sit: boolean;
  sip: boolean;
}
const STANDING: RigPose = { sit: false, sip: false };

/**
 * Sitting (the rocking chair): thighs forward, knees bent, the hips just above the
 * cushion (0.42 m), whatever the character's height, and the forearms resting along
 * the armrests (0.72 m up, 0.3 m out) instead of through them.
 */
const SIT_THIGH = -1.42;
const SIT_KNEE = 1.38;
const SIT_HIP = 0.49;
const SIT_ARM_OUT = 0.3;
const SIT_ARM = 0.08;
const SIT_FORE = -1.5;
/** Sipping: the right hand brings the mug up to the mouth. */
const SIP_ARM = -0.62;
const SIP_ELBOW = -2.05;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Smooth 1D value noise in [-1, 1], for idle glances. */
function wander(t: number, seed: number): number {
  return (
    Math.sin(t * 0.31 + seed) * 0.6 +
    Math.sin(t * 0.73 + seed * 2.1) * 0.3 +
    Math.sin(t * 1.37 + seed * 3.7) * 0.1
  );
}

/**
 * Procedural, frame-rate independent animation on the shared rig:
 * - idle: breathing (chest swell, shoulder rise), gentle weight shift and glances
 * - walk: the cycle advances with distance travelled, so steps stay in time with the
 *   thumbstick/WASD speed (a light push gives a slow stroll, full push a brisk walk);
 *   knees bend in the swing phase, arms counter-swing with soft elbows, the hips bob
 *   and twist against the shoulders.
 * Idle and walk cross-fade, so starting and stopping never pops; sitting down and
 * raising a mug blend in over the top the same way.
 */
export class CharacterAnimator {
  private time = Math.random() * 20;
  private readonly seed = Math.random() * 10;
  private phase = 0;
  private walk = 0; // 0 idle … 1 walking (smoothed)
  private stride = 0; // stride intensity (smoothed)
  private sitting = 0; // 0 standing … 1 seated (smoothed)
  private sipping = 0; // 0 arm down … 1 mug at the lips (smoothed)

  constructor(private readonly sk: Skeleton) {}

  /** Right hand's holding blend: 0 (arm down) – 1 (mug raised). */
  get sipAmount(): number {
    return this.sipping;
  }

  /** @param speed horizontal speed in metres per second. */
  update(dt: number, speed: number, pose: RigPose = STANDING): void {
    const { sk } = this;
    const { body, chest } = sk;
    const { hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR } = sk.sockets;
    const p = sk.p;
    this.time += dt;
    const t = this.time;

    const k = 1 - Math.exp(-8 * dt);
    this.walk += (smoothstep(0.05, 0.7, speed) - this.walk) * k;
    this.stride += (clamp01(speed / FULL_STRIDE_SPEED) - this.stride) * k;
    const w = this.walk;
    const idle = 1 - w;
    const amp = 0.3 + 0.7 * this.stride;

    // Distance-driven cycle: longer strides at higher speed, scaled to body size.
    const cycleLength = (1.05 + 0.32 * speed) * p.scale; // metres per two steps
    if (speed > 0.01) this.phase = (this.phase + ((speed * dt) / cycleLength) * TAU) % TAU;

    const sinL = Math.sin(this.phase); // >0: left foot ahead
    const cosL = Math.cos(this.phase); // >0: left leg swinging forward
    const sinR = -sinL;
    const cosR = -cosL;

    // --- Legs: thigh swing + knee bend during swing --------------------------------
    const thigh = 0.28 + 0.3 * amp;
    const knee = 0.25 + 0.65 * amp;
    legL.rotation.x = -thigh * sinL * w;
    legR.rotation.x = -thigh * sinR * w;
    shinL.rotation.x = w * (0.06 + knee * Math.max(0, cosL) ** 1.5);
    shinR.rotation.x = w * (0.06 + knee * Math.max(0, cosR) ** 1.5);

    // --- Breathing -----------------------------------------------------------------
    const breath = Math.sin((t * TAU) / BREATH_PERIOD);
    const depth = 0.4 + 0.6 * idle; // shallower while walking
    chest.scale.set(
      1 + 0.006 * breath * depth,
      1 + 0.008 * breath * depth,
      1 + 0.02 * breath * depth,
    );

    // --- Arms: counter-swing, soft elbows, a little lift on each breath -----------------
    const swing = 0.22 + 0.3 * amp;
    const rest = 0.07 + 0.012 * breath * idle;
    armL.rotation.x = swing * sinL * w; // left arm forward when the right foot is
    armR.rotation.x = swing * sinR * w;
    armL.rotation.z = rest + 0.03 * w;
    armR.rotation.z = -armL.rotation.z;
    armL.position.y = armR.position.y = 0.44 + 0.004 * breath * depth;
    foreL.rotation.x = -(0.1 + w * (0.12 + 0.35 * amp * Math.max(0, -sinL)));
    foreR.rotation.x = -(0.1 + w * (0.12 + 0.35 * amp * Math.max(0, -sinR)));

    // --- Body: bob, hip twist and sway; idle weight shift ------------------------------------
    const shift = Math.sin(t * 0.42 + this.seed);
    body.position.y = w * (0.012 + 0.02 * amp) * Math.cos(2 * this.phase);
    body.position.x = -w * 0.012 * amp * cosL + idle * 0.008 * shift; // over the stance foot
    hips.rotation.y = -0.12 * amp * sinL * w;
    hips.rotation.z = -0.035 * amp * cosL * w + idle * 0.02 * shift; // swing side drops
    spine.rotation.y = 0.08 * amp * sinL * w;
    spine.rotation.z = -0.5 * hips.rotation.z;
    spine.rotation.x = p.stoop + 0.07 * amp * w - 0.01 * breath * idle;

    // --- Head: steadies against the walk, glances around when idle -------------------------
    head.rotation.x = -p.stoop * 0.8 - 0.05 * amp * w + 0.012 * breath * idle;
    head.rotation.y = -spine.rotation.y * 0.7 + idle * 0.22 * wander(t, this.seed);
    head.rotation.z = idle * 0.04 * wander(t * 0.8, this.seed + 4);

    // --- Sitting (eases down over about half a second) -----------------------------------
    this.sitting += ((pose.sit ? 1 : 0) - this.sitting) * (1 - Math.exp(-6 * dt));
    const s = smoothstep(0, 1, this.sitting);
    if (s > 0.001) {
      legL.rotation.x = lerp(legL.rotation.x, SIT_THIGH, s);
      legR.rotation.x = lerp(legR.rotation.x, SIT_THIGH, s);
      shinL.rotation.x = lerp(shinL.rotation.x, SIT_KNEE, s);
      shinR.rotation.x = lerp(shinR.rotation.x, SIT_KNEE, s);
      body.position.y = lerp(body.position.y, SIT_HIP - HIP_HEIGHT * p.scale, s);
      body.position.z = lerp(body.position.z, -0.05, s);
      hips.rotation.y *= 1 - s;
      spine.rotation.x = lerp(spine.rotation.x, p.stoop - 0.12, s); // settle back
      spine.rotation.y *= 1 - s;
      // Elbows out over the armrests, forearms along them.
      armL.rotation.x = lerp(armL.rotation.x, SIT_ARM, s);
      armR.rotation.x = lerp(armR.rotation.x, SIT_ARM, s);
      armL.rotation.z = lerp(armL.rotation.z, SIT_ARM_OUT, s);
      armR.rotation.z = lerp(armR.rotation.z, -SIT_ARM_OUT, s);
      foreL.rotation.x = lerp(foreL.rotation.x, SIT_FORE, s);
      foreR.rotation.x = lerp(foreR.rotation.x, SIT_FORE, s);
    } else {
      body.position.z = 0;
    }

    // --- Sipping: raise the mug, small slow sips, lower it again ------------------------
    this.sipping += ((pose.sip ? 1 : 0) - this.sipping) * (1 - Math.exp(-3.5 * dt));
    const q = smoothstep(0, 1, this.sipping);
    if (q > 0.001) {
      const sip = 0.5 + 0.5 * Math.sin(t * 2.2);
      armR.rotation.x = lerp(armR.rotation.x, SIP_ARM, q);
      armR.rotation.z = lerp(armR.rotation.z, 0.32, q);
      foreR.rotation.x = lerp(foreR.rotation.x, SIP_ELBOW - 0.18 * sip, q);
      head.rotation.x -= 0.1 * q * sip;
      head.rotation.y *= 1 - q;
    }
  }
}

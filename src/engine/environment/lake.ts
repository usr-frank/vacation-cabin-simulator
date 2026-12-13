import {
  BufferAttribute,
  CanvasTexture,
  Color,
  Mesh,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Scene,
} from 'three/webgpu';
import {
  attribute,
  dot,
  float,
  mix,
  normalView,
  positionView,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  time,
  uniform,
} from 'three/tsl';
import type { ResourceBag } from '../disposal';
import { HORIZON } from './sky';
import type { EnvLook } from './seasonBlend';
import { LAKE_BOUNDS, shoreDistance, WATER_Y } from '../../systems/layout';

const SHALLOW = '#5f8c82'; // clear, green-teal water over the sandy margin
const DEEP = '#2b5a6a'; // the deep, still middle
/** What the still surface mirrors at a glance: the cool sky above the ridges. */
const REFLECT_DAY = '#a7b9cd';
const REFLECT_DUSK = '#c4928c';
const MIST_PUFFS = 16;

export interface Lake {
  /** Blend toward dusk (0–1): the reflected sky warms and dims. */
  setDusk(amount: number): void;
  /** Water colour and mist follow the season and weather. */
  setLook(look: EnvLook): void;
  /** `fogColor`: the scene's current fog colour, which the far water fades into. */
  update(time: number, fogColor?: Color): void;
}

/**
 * The lake: one still, gently shimmering sheet of water over the dipped lakebed, with
 * soft mist drifting low over it. Standard (TSL) materials only: the water mixes from
 * shallow to deep by how far it is from shore, and reflects the sky toward the horizon
 * (a Fresnel blend), plus the sun's own specular glint.
 */
export function addLake(scene: Scene, bag: ResourceBag): Lake {
  const b = LAKE_BOUNDS;
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  const geo = new PlaneGeometry(w, d, Math.round(w / 2), Math.round(d / 2));
  geo.rotateX(-Math.PI / 2);
  geo.translate((b.minX + b.maxX) / 2, WATER_Y, (b.minZ + b.maxZ) / 2);
  // Per-vertex depth (0 at the shore – 1 well out) drives the colour.
  const pos = geo.attributes.position;
  const count = pos?.count ?? 0;
  const depth = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const s = shoreDistance(pos?.getX(i) ?? 0, pos?.getZ(i) ?? 0);
    depth[i] = Math.min(1, Math.max(0, -s / 7));
  }
  geo.setAttribute('depth', new BufferAttribute(depth, 1));

  const sky = uniform(new Color(REFLECT_DAY));
  const deepness = attribute<'float'>('depth', 'float');
  const shallow = uniform(new Color(SHALLOW));
  const deep = uniform(new Color(DEEP));
  const base = mix(shallow, deep, pow(deepness, 0.6));
  // Fresnel: grazing angles mirror the sky, looking straight down shows the water.
  const facing = dot(normalView, positionViewDirection).clamp(0, 1);
  const fresnel = pow(float(1).sub(facing), 3).mul(0.6);
  // Slow, faint ripples of light across the surface.
  const p = positionWorld;
  const ripple = sin(p.x.mul(0.9).add(time.mul(0.6)))
    .mul(sin(p.z.mul(1.3).sub(time.mul(0.45))))
    .mul(0.035);
  const mat = bag.track(
    new MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0.0, transparent: true }),
  );
  // Its own, lighter fog: the scene fog would wash the water out to a pale band seen
  // from the porch, so it keeps its colour further out (the mist puffs soften it).
  const haze = uniform(new Color(HORIZON));
  const far = smoothstep(float(38), float(170), positionView.length()).mul(0.8);
  mat.colorNode = mix(mix(base, sky, fresnel).add(ripple), haze, far);
  mat.fog = false;
  mat.opacityNode = mix(float(0.72), float(0.95), deepness);
  mat.depthWrite = false;
  const water = new Mesh(bag.track(geo), mat);
  water.name = 'Lake';
  water.renderOrder = 1;
  water.receiveShadow = true;
  scene.add(water);

  // Mist: soft, low clouds of light drifting slowly over the water.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const mistTex = bag.track(new CanvasTexture(canvas));
  mistTex.colorSpace = SRGBColorSpace;
  const mistMat = bag.track(
    new SpriteMaterial({
      map: mistTex,
      color: '#f4ead8',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );
  const puffs: { sprite: Sprite; home: Vector3; phase: number }[] = [];
  let seed = 77;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let tries = 0; puffs.length < MIST_PUFFS && tries < 400; tries++) {
    const x = b.minX + rand() * w;
    const z = b.minZ + rand() * d;
    if (shoreDistance(x, z) > -3) continue; // only well out over the water
    const sprite = new Sprite(mistMat);
    const sx = 9 + rand() * 10;
    sprite.scale.set(sx, sx * 0.16, 1);
    sprite.renderOrder = 2;
    const home = new Vector3(x, WATER_Y + 0.35 + rand() * 0.6, z);
    sprite.position.copy(home);
    puffs.push({ sprite, home, phase: rand() * Math.PI * 2 });
    scene.add(sprite);
  }

  const day = new Color(REFLECT_DAY);
  const eve = new Color(REFLECT_DUSK);
  let duskAmount = 0;
  let extraMist = 0;
  return {
    setDusk(amount) {
      duskAmount = amount;
      sky.value
        .copy(day)
        .lerp(eve, amount)
        .multiplyScalar(1 - 0.25 * amount);
      mistMat.opacity = 0.2 + 0.14 * amount + 0.2 * extraMist; // mist thickens toward evening
    },
    setLook(look) {
      shallow.value.copy(look.lakeShallow);
      deep.value.copy(look.lakeDeep);
      extraMist = look.mist;
      mistMat.opacity = 0.2 + 0.14 * duskAmount + 0.2 * extraMist;
    },
    update(t, fogColor) {
      if (fogColor) haze.value.copy(fogColor);
      for (const { sprite, home, phase } of puffs) {
        sprite.position.set(
          home.x + Math.sin(t * 0.03 + phase) * 4,
          home.y + Math.sin(t * 0.2 + phase) * 0.12,
          home.z + Math.cos(t * 0.025 + phase) * 2.5,
        );
      }
    },
  };
}

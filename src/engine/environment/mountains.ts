import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  type Scene,
} from 'three/webgpu';
import { attribute, dot, mix, normalWorld, uniform, vec3 } from 'three/tsl';
import type { ResourceBag } from '../disposal';
import { HORIZON } from './sky';
import type { EnvLook } from './seasonBlend';

/**
 * A ridge of the horizon ring: its distance (m), height range, colour and how many
 * facets go round. Nearer ridges are darker and greener (forested); the far ones fade
 * to blue-violet and haze, like a painted backdrop.
 */
interface Ridge {
  radius: number;
  height: number;
  rise: number;
  color: string;
  dusk: string;
  segments: number;
  seed: number;
}

const RIDGES: readonly Ridge[] = [
  { radius: 240, height: 46, rise: 34, color: '#a6a4c6', dusk: '#9a7fa0', segments: 96, seed: 3 },
  { radius: 185, height: 30, rise: 26, color: '#7d84a9', dusk: '#6d6487', segments: 110, seed: 11 },
  { radius: 135, height: 16, rise: 15, color: '#4c6866', dusk: '#3f4a5c', segments: 120, seed: 29 },
];

/** Sun direction for the stylized facet shading (matches the sky's low sun). */
const LIGHT = vec3(0.6, 0.45, 0.66).normalize();

export interface Mountains {
  setDusk(amount: number): void;
  /** Haze at their feet follows the season's horizon colour. */
  setLook(look: EnvLook): void;
}

/** Height profile round the ring: a few broad swells plus smaller peaks (deterministic). */
function profile(angle: number, seed: number): number {
  const a = angle + seed;
  const v =
    0.5 +
    0.3 * Math.sin(a * 2 + seed * 0.7) +
    0.2 * Math.sin(a * 5.3 + seed * 1.9) +
    0.12 * Math.sin(a * 11.7 + seed * 3.1) +
    0.06 * Math.sin(a * 23.1 + seed);
  return Math.max(0, Math.min(1, v));
}

/**
 * One ridge: a ring of faceted triangles from below the horizon up to a jagged crest
 * that leans away from the clearing, with a mid row so the slopes break into facets.
 * A per-vertex "haze" fades the foot of each ridge into the sky colour.
 */
function ridgeGeometry(r: Ridge): BufferGeometry {
  const rows = [
    { lean: 0, lift: -12, haze: 1 },
    { lean: 0.06, lift: 0.5, haze: 0.45 },
    { lean: 0.12, lift: 1, haze: 0 },
  ];
  const ring = (row: (typeof rows)[number], i: number): [number, number, number, number] => {
    const angle = (i / r.segments) * Math.PI * 2;
    const h = r.height + r.rise * profile(angle, r.seed);
    const jitter = Math.sin(i * 12.9898 + r.seed) * 0.5 + 0.5; // stable per-vertex wobble
    const y = row.lift < 0 ? row.lift : h * row.lift * (row.lean ? 0.92 + 0.16 * jitter : 1);
    const rad = r.radius * (1 + row.lean);
    return [Math.cos(angle) * rad, y, Math.sin(angle) * rad, row.haze];
  };
  const positions: number[] = [];
  const haze: number[] = [];
  const push = (v: [number, number, number, number]): void => {
    positions.push(v[0], v[1], v[2]);
    haze.push(v[3]);
  };
  for (let k = 0; k < rows.length - 1; k++) {
    const lo = rows[k];
    const hi = rows[k + 1];
    if (!lo || !hi) continue;
    for (let i = 0; i < r.segments; i++) {
      const a = ring(lo, i);
      const b = ring(lo, i + 1);
      const c = ring(hi, i);
      const d = ring(hi, i + 1);
      // Faces point back toward the clearing (inward).
      push(a);
      push(b);
      push(c);
      push(b);
      push(d);
      push(c);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('haze', new BufferAttribute(new Float32Array(haze), 1));
  geo.computeVertexNormals(); // non-indexed: flat facets
  return geo;
}

/**
 * Layered low-poly mountains round the horizon, so the sky fades over real depth.
 * Unlit (they are far beyond the fog and the shadows): a stylized facet shade toward
 * the sun, and haze at their feet that follows the sky into dusk.
 */
export function addMountains(scene: Scene, bag: ResourceBag): Mountains {
  const horizon = uniform(new Color(HORIZON));
  const layers = RIDGES.map((r) => {
    const tint = uniform(new Color(r.color));
    const mat = bag.track(new MeshBasicNodeMaterial({ fog: false }));
    const shade = dot(normalWorld, LIGHT).mul(0.16).add(0.9);
    const haze = attribute<'float'>('haze', 'float');
    mat.colorNode = mix(tint.mul(shade), horizon, haze.mul(0.85));
    const mesh = new Mesh(bag.track(ridgeGeometry(r)), mat);
    mesh.name = `Ridge${r.radius}`;
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    scene.add(mesh);
    return { tint, day: new Color(r.color), eve: new Color(r.dusk) };
  });
  const day = new Color(HORIZON);
  const eve = new Color('#e0906e');
  let dusk = 0;
  const apply = (): void => {
    horizon.value.copy(day).lerp(eve, dusk);
    for (const l of layers) l.tint.value.copy(l.day).lerp(l.eve, dusk);
  };
  return {
    setDusk(amount) {
      dusk = amount;
      apply();
    },
    setLook(look) {
      day.copy(look.horizon);
      apply();
    },
  };
}

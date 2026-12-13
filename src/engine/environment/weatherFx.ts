import {
  Color,
  CylinderGeometry,
  DoubleSide,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Scene,
} from 'three/webgpu';
import type { ResourceBag } from '../disposal';
import type { Season } from '../../systems/season';
import type { Weather } from '../../systems/weather';

/** Each pool follows the player inside a box this wide and tall (m). */
const BOX = 26;
const TOP = 11;
const RAIN = 600;
const SNOW = 700;
const LEAVES = 120;

export interface WeatherFxView {
  weather: Weather;
  season: Season;
  /** 0 outside – 1 inside the cabin: no weather indoors. */
  indoors: number;
}

export interface WeatherFx {
  update(focus: Vector3, time: number, view: WeatherFxView): void;
}

/** Stateless hash in [0, 1): every particle's path is a closed-form function of time. */
function rnd(i: number, salt: number): number {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Wraps a coordinate into [-half, half) around the focus so the pool follows the player. */
function wrap(v: number, centre: number, half: number): number {
  const w = (((v - centre + half) % (2 * half)) + 2 * half) % (2 * half);
  return centre + w - half;
}

/**
 * Rain, snow and autumn leaves: three small InstancedMesh pools that follow the player.
 * Only the pool the day needs is shown, and only part of it in light weather. Paths are
 * closed-form in time (no per-particle state), and nothing falls indoors.
 */
export function addWeatherFx(scene: Scene, bag: ResourceBag): WeatherFx {
  const rain = new InstancedMesh(
    bag.track(new CylinderGeometry(0.008, 0.008, 0.55, 3)),
    bag.track(new MeshBasicMaterial({ color: '#cfdbe6', transparent: true, opacity: 0.5 })),
    RAIN,
  );
  const snow = new InstancedMesh(
    bag.track(new IcosahedronGeometry(0.045, 0)),
    bag.track(new MeshBasicMaterial({ color: '#ffffff' })),
    SNOW,
  );
  const leaves = new InstancedMesh(
    bag.track(new PlaneGeometry(0.16, 0.1)),
    bag.track(new MeshBasicMaterial({ color: '#ffffff', side: DoubleSide })),
    LEAVES,
  );
  const palette = ['#c8561f', '#d98a2b', '#b8431c', '#e0a640', '#9c5a24'];
  const tint = new Color();
  for (let i = 0; i < LEAVES; i++) {
    leaves.setColorAt(i, tint.set(palette[Math.floor(rnd(i, 9) * palette.length)] ?? '#c8561f'));
  }
  for (const mesh of [rain, snow, leaves]) {
    mesh.frustumCulled = false; // instances live far from the mesh origin
    mesh.visible = false;
    scene.add(mesh);
  }

  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3(1, 1, 1);
  const axis = new Vector3();
  const slant = new Quaternion();
  const half = BOX / 2;

  return {
    update(focus, time, view) {
      const w = view.weather;
      const outdoors = view.indoors < 0.5;
      const rainCount = outdoors && w.sky === 'rain' ? (w.intensity === 2 ? RAIN : 280) : 0;
      const snowCount = outdoors && w.sky === 'snow' ? (w.intensity === 2 ? SNOW : 300) : 0;
      const leafCount =
        outdoors && view.season === 'autumn' && w.sky !== 'rain' ? (w.windy ? LEAVES : 45) : 0;
      rain.visible = rainCount > 0;
      snow.visible = snowCount > 0;
      leaves.visible = leafCount > 0;
      const gust = w.windy ? 1.6 : 0.5;

      if (rain.visible) {
        rain.count = rainCount;
        // Rain slants a little downwind.
        slant.setFromAxisAngle(axis.set(0, 0, 1), -0.12 - 0.08 * gust);
        for (let i = 0; i < rainCount; i++) {
          const speed = 15 + rnd(i, 3) * 4;
          const y = TOP - ((time * speed + rnd(i, 4) * TOP) % TOP);
          const x = wrap(rnd(i, 1) * 977 + time * gust * 0.6, focus.x, half);
          const z = wrap(rnd(i, 2) * 983, focus.z, half);
          m.compose(p.set(x, y, z), slant, s);
          rain.setMatrixAt(i, m);
        }
        rain.instanceMatrix.needsUpdate = true;
      }

      if (snow.visible) {
        snow.count = snowCount;
        for (let i = 0; i < snowCount; i++) {
          const speed = 0.9 + rnd(i, 3) * 0.7;
          const y = TOP - ((time * speed + rnd(i, 4) * TOP) % TOP);
          const sway = Math.sin(time * 0.7 + rnd(i, 5) * 6.28) * 0.5;
          const x = wrap(rnd(i, 1) * 977 + sway + time * gust * 0.25, focus.x, half);
          const z = wrap(rnd(i, 2) * 983 + Math.cos(time * 0.5 + i) * 0.4, focus.z, half);
          m.compose(p.set(x, y, z), q.identity(), s);
          snow.setMatrixAt(i, m);
        }
        snow.instanceMatrix.needsUpdate = true;
      }

      if (leaves.visible) {
        leaves.count = leafCount;
        for (let i = 0; i < leafCount; i++) {
          const speed = 0.7 + rnd(i, 3) * 0.6;
          const y = TOP - ((time * speed + rnd(i, 4) * TOP) % TOP);
          const x = wrap(
            rnd(i, 1) * 977 + time * gust * 0.9 + Math.sin(time + i) * 0.6,
            focus.x,
            half,
          );
          const z = wrap(rnd(i, 2) * 983 + Math.cos(time * 0.8 + i) * 0.5, focus.z, half);
          axis.set(rnd(i, 6) - 0.5, 1, rnd(i, 7) - 0.5).normalize();
          q.setFromAxisAngle(axis, time * (1 + rnd(i, 8) * 2) + i);
          m.compose(p.set(x, y, z), q, s);
          leaves.setMatrixAt(i, m);
        }
        leaves.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

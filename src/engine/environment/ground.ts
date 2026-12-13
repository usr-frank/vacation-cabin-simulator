import {
  CanvasTexture,
  Color,
  Mesh,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  Path,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
  type Scene,
} from 'three/webgpu';
import { mix, positionWorld, smoothstep, texture, uniform, uv } from 'three/tsl';
import { SNOW_COLOR, type EnvLook } from './seasonBlend';
import type { ResourceBag } from '../disposal';
import { PATHS, shoreDistance, terrainHeight } from '../../systems/layout';

/**
 * The painted grounds: the clearing, the paths and the lake's shore and bed, as one
 * 1024² canvas (~11 cm/px) draped over a gently shaped heightfield. Plain grass runs
 * on to the horizon beyond it.
 */
const AREA = { minX: -56, maxX: 56, minZ: -48, maxZ: 74 };
const WIDTH = AREA.maxX - AREA.minX;
const DEPTH = AREA.maxZ - AREA.minZ;
/** Heightfield cell size (m): fine enough for a smooth shoreline. */
const CELL = 1.2;
const SIZE = 1024;
const GRASS = '#6d7a3f'; // outer grass colour; the canvas fades to it at its edges

function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function toCanvas(x: number, z: number): [number, number] {
  return [((x - AREA.minX) / WIDTH) * SIZE, ((z - AREA.minZ) / DEPTH) * SIZE];
}

const PX_PER_M = SIZE / Math.max(WIDTH, DEPTH);

function strokePath(ctx: CanvasRenderingContext2D, pts: [number, number][], widthM: number): void {
  const p = pts.map(([x, z]) => toCanvas(x, z));
  const first = p[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i];
    const b = p[i + 1];
    if (!a || !b) continue;
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  const last = p[p.length - 1];
  if (last) ctx.lineTo(last[0], last[1]);
  ctx.lineWidth = widthM * PX_PER_M;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function paintGround(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const rand = seeded(42);

  ctx.fillStyle = GRASS;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Soft patches: lush, sun-dried and clover-dark grass.
  const patches = ['#7c8a45', '#8b8f4a', '#5f6e38', '#9a9651', '#6a7c40', '#a39a5c'];
  for (let i = 0; i < 520; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const r = 12 + rand() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = patches[Math.floor(rand() * patches.length)] ?? GRASS;
    g.addColorStop(0, `${c}aa`);
    g.addColorStop(1, `${c}00`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Fine blade speckle.
  for (let i = 0; i < 26000; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(40,52,20,0.22)' : 'rgba(190,190,110,0.16)';
    ctx.fillRect(rand() * SIZE, rand() * SIZE, 1.5, 1.5 + rand() * 2.5);
  }

  paintShore(ctx);

  // Dirt paths: soft worn edge, then packed centre, then grit.
  ctx.strokeStyle = 'rgba(120, 92, 58, 0.55)';
  for (const p of PATHS) strokePath(ctx, p.points, p.width + 0.8);
  ctx.strokeStyle = '#9b7a52';
  for (const p of PATHS) strokePath(ctx, p.points, p.width);
  ctx.strokeStyle = 'rgba(176, 142, 100, 0.55)';
  for (const p of PATHS) if (p.width > 1.2) strokePath(ctx, p.points, p.width * 0.45);
  // Grit and pebbles scattered along the path polylines.
  for (const [pts, halfWidth] of PATHS.map((p) => [p.points, p.width / 2] as const)) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (!a || !b) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let k = 0; k < len * 70; k++) {
        const t = rand();
        const [x, y] = toCanvas(
          a[0] + (b[0] - a[0]) * t + (rand() - 0.5) * 2 * halfWidth,
          a[1] + (b[1] - a[1]) * t + (rand() - 0.5) * 2 * halfWidth,
        );
        ctx.fillStyle = rand() < 0.5 ? 'rgba(80,58,36,0.22)' : 'rgba(215,190,150,0.3)';
        const s = 1 + rand() * 1.6;
        ctx.fillRect(x, y, s, s);
      }
    }
  }

  // Fade the edges to the outer grass colour so the seam is invisible.
  const band = SIZE * 0.08;
  for (const [x0, y0, x1, y1] of [
    [0, 0, band, 0],
    [SIZE, 0, SIZE - band, 0],
    [0, 0, 0, band],
    [0, SIZE, 0, SIZE - band],
  ] as const) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, GRASS);
    g.addColorStop(1, `${GRASS}00`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
  return canvas;
}

/**
 * The lake's shore: a sandy, pebbly margin, dark wet mud at the waterline and a deep
 * lakebed below, from the layout's shore distance (sampled coarsely, drawn smoothly).
 */
function paintShore(ctx: CanvasRenderingContext2D): void {
  const n = 256;
  const mask = document.createElement('canvas');
  mask.width = mask.height = n;
  const mctx = mask.getContext('2d');
  if (!mctx) return;
  const img = mctx.createImageData(n, n);
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = AREA.minX + ((i + 0.5) / n) * WIDTH;
      const z = AREA.minZ + ((j + 0.5) / n) * DEPTH;
      const s = shoreDistance(x, z);
      const k = (j * n + i) * 4;
      if (s > 3.2) continue; // grass: leave transparent
      let rgb: [number, number, number];
      let alpha: number;
      if (s > 0.6) {
        // Dry sand and pebbles, blending into the grass.
        const t = (s - 0.6) / 2.6;
        rgb = [168, 146, 104];
        alpha = 1 - t * t;
      } else if (s > -1.2) {
        // Wet mud at the waterline.
        const t = (s + 1.2) / 1.8;
        rgb = [mix(78, 120, t), mix(70, 100, t), mix(52, 70, t)];
        alpha = 1;
      } else {
        // The lakebed, darkening as it deepens.
        const t = Math.min(1, (-1.2 - s) / 6);
        rgb = [mix(78, 44, t), mix(76, 54, t), mix(56, 48, t)];
        alpha = 1;
      }
      img.data[k] = rgb[0];
      img.data[k + 1] = rgb[1];
      img.data[k + 2] = rgb[2];
      img.data[k + 3] = Math.round(alpha * 255);
    }
  }
  mctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mask, 0, 0, SIZE, SIZE);
}

/** Metres covered by one repeat of the detail tile. */
const DETAIL_TILE_M = 2;
/** How strongly the grain lightens/darkens the painted map. */
const DETAIL_CONTRAST = 3;

/**
 * Small tiling grain (pebbles, blade strokes) centred on mid-grey, multiplied over the
 * large painted map so the ground stays crisp right under the camera.
 */
function paintDetail(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.fillStyle = 'rgb(128,128,128)';
  ctx.fillRect(0, 0, size, size);
  let seed = 4242;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const shade = (v: number, a: number): string => `rgba(${v},${v},${v},${a})`;
  // Draw each mark at every wrapped offset so the tile repeats seamlessly.
  const wrapped = (x: number, y: number, draw: (x: number, y: number) => void): void => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy);
  };
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 7;
    const ang = rand() * Math.PI;
    ctx.strokeStyle = shade(rand() < 0.5 ? 92 : 168, 0.45);
    ctx.lineWidth = 1;
    wrapped(x, y, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
      ctx.stroke();
    });
  }
  for (let i = 0; i < 260; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 2.2;
    ctx.fillStyle = shade(rand() < 0.6 ? 150 + Math.floor(rand() * 40) : 80, 0.7);
    wrapped(x, y, (px, py) => {
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * 0.75, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  return canvas;
}

export interface Ground {
  /** The ground follows the season: autumn browns, then a blanket of snow. */
  setLook(look: EnvLook): void;
}

export function addGround(scene: Scene, bag: ResourceBag): Ground {
  const tex = bag.track(new CanvasTexture(paintGround()));
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;

  const detail = bag.track(new CanvasTexture(paintDetail()));
  detail.wrapS = detail.wrapT = RepeatWrapping;
  detail.anisotropy = 8;

  // TSL (no custom GLSL): painted map × tiling grain, where mid-grey grain = ×1.
  const mat = bag.track(new MeshStandardNodeMaterial({ roughness: 1 }));
  const grain = texture(detail, uv().mul(Math.max(WIDTH, DEPTH) / DETAIL_TILE_M))
    .r.sub(0.5)
    .mul(DETAIL_CONTRAST)
    .add(1);
  const mult = uniform(new Color(1, 1, 1));
  const snow = uniform(0);
  const snowColor = uniform(SNOW_COLOR.clone());
  const painted = texture(tex).mul(grain).mul(mult);
  // Snow lies on land only (not on the lakebed), a touch grainy so it isn't flat white.
  const cover = snow.mul(smoothstep(-0.35, 0.05, positionWorld.y));
  mat.colorNode = mix(painted, snowColor.mul(grain.sub(1).mul(0.35).add(1)), cover);

  // The heightfield: flat land that slopes gently down into the lake basin.
  const geo = new PlaneGeometry(WIDTH, DEPTH, Math.round(WIDTH / CELL), Math.round(DEPTH / CELL));
  geo.rotateX(-Math.PI / 2);
  geo.translate((AREA.minX + AREA.maxX) / 2, 0, (AREA.minZ + AREA.maxZ) / 2);
  const pos = geo.attributes.position;
  if (pos) {
    for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)));
    pos.needsUpdate = true;
  }
  geo.computeVertexNormals();
  const ground = new Mesh(bag.track(geo), mat);
  ground.receiveShadow = true;

  // Plain grass to the horizon, with a hole where the painted grounds lie.
  const far = 420;
  const outline = new Shape();
  outline.moveTo(-far, -far);
  outline.lineTo(far, -far);
  outline.lineTo(far, far);
  outline.lineTo(-far, far);
  outline.closePath();
  // Shape space is (x, -z) once laid flat.
  const hole = new Path();
  hole.moveTo(AREA.minX, -AREA.maxZ);
  hole.lineTo(AREA.minX, -AREA.minZ);
  hole.lineTo(AREA.maxX, -AREA.minZ);
  hole.lineTo(AREA.maxX, -AREA.maxZ);
  hole.closePath();
  outline.holes.push(hole);
  const outerMat = bag.track(new MeshStandardMaterial({ color: GRASS, roughness: 1 }));
  const outer = new Mesh(bag.track(new ShapeGeometry(outline).rotateX(-Math.PI / 2)), outerMat);
  outer.receiveShadow = true;
  scene.add(ground, outer);

  const grass = new Color(GRASS);
  return {
    setLook(look) {
      mult.value.copy(look.groundMult);
      snow.value = look.snow;
      outerMat.color
        .copy(grass)
        .multiply(look.groundMult)
        .lerp(SNOW_COLOR, look.snow * 0.9);
    },
  };
}

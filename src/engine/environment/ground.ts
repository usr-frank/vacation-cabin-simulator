import {
  CanvasTexture,
  CircleGeometry,
  Mesh,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  RepeatWrapping,
  RingGeometry,
  SRGBColorSpace,
  type Scene,
} from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import type { ResourceBag } from '../disposal';
import { PATH_BRANCH, PATH_MAIN } from '../../systems/layout';

/** Textured clearing: a 64 m disc painted on a 1024² canvas (~6 cm/px), ringed by plain grass. */
const CENTER = { x: 0, z: -5 };
const RADIUS = 32;
const SIZE = 1024;
const GRASS = '#6d7a3f'; // outer ring colour; the canvas fades to it at the rim

function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function toCanvas(x: number, z: number): [number, number] {
  return [
    ((x - (CENTER.x - RADIUS)) / (2 * RADIUS)) * SIZE,
    ((z - (CENTER.z - RADIUS)) / (2 * RADIUS)) * SIZE,
  ];
}

const PX_PER_M = SIZE / (2 * RADIUS);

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

  // Dirt path: soft worn edge, then packed centre, then grit.
  ctx.strokeStyle = 'rgba(120, 92, 58, 0.55)';
  strokePath(ctx, PATH_MAIN, 2.4);
  strokePath(ctx, PATH_BRANCH, 1.9);
  ctx.strokeStyle = '#9b7a52';
  strokePath(ctx, PATH_MAIN, 1.55);
  strokePath(ctx, PATH_BRANCH, 1.15);
  ctx.strokeStyle = 'rgba(176, 142, 100, 0.55)';
  strokePath(ctx, PATH_MAIN, 0.7);
  // Grit and pebbles scattered along the path polyline.
  for (const [pts, halfWidth] of [
    [PATH_MAIN, 0.75],
    [PATH_BRANCH, 0.55],
  ] as const) {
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

  // Fade the rim to the outer grass colour so the disc edge is invisible.
  const fade = ctx.createRadialGradient(
    SIZE / 2,
    SIZE / 2,
    SIZE * 0.36,
    SIZE / 2,
    SIZE / 2,
    SIZE / 2,
  );
  fade.addColorStop(0, `${GRASS}00`);
  fade.addColorStop(1, GRASS);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, SIZE, SIZE);
  return canvas;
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

export function addGround(scene: Scene, bag: ResourceBag): void {
  const tex = bag.track(new CanvasTexture(paintGround()));
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;

  const detail = bag.track(new CanvasTexture(paintDetail()));
  detail.wrapS = detail.wrapT = RepeatWrapping;
  detail.anisotropy = 8;

  // TSL (no custom GLSL): painted map × tiling grain, where mid-grey grain = ×1.
  const discMat = bag.track(new MeshStandardNodeMaterial({ roughness: 1 }));
  const repeats = (RADIUS * 2) / DETAIL_TILE_M;
  const grain = texture(detail, uv().mul(repeats)).r.sub(0.5).mul(DETAIL_CONTRAST).add(1);
  discMat.colorNode = texture(tex).mul(grain);
  const disc = new Mesh(bag.track(new CircleGeometry(RADIUS, 96)), discMat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(CENTER.x, 0, CENTER.z);
  disc.receiveShadow = true;

  const ring = new Mesh(
    bag.track(new RingGeometry(RADIUS, 260, 96, 1)),
    bag.track(new MeshStandardMaterial({ color: GRASS, roughness: 1 })),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.copy(disc.position);
  ring.receiveShadow = true;
  scene.add(disc, ring);
}

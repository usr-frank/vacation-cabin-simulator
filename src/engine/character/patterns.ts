import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three/webgpu';

/**
 * Tiny procedural fabric textures (64×64 px, a few KB of GPU memory each).
 * Generated at runtime so no image assets need licensing.
 */
function makeTexture(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeatX: number,
  repeatY: number,
): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  draw(ctx, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/** Buffalo-check flannel: base colour with dark overlapping bands. */
export function plaidTexture(base: string, dark: string, light: string): CanvasTexture {
  return makeTexture(
    (ctx, s) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, s, s);
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = dark;
      ctx.fillRect(0, 0, s / 2, s);
      ctx.fillRect(0, 0, s, s / 2);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = light;
      ctx.fillRect(s * 0.72, 0, 2, s);
      ctx.fillRect(0, s * 0.72, s, 2);
      ctx.globalAlpha = 1;
    },
    3,
    2,
  );
}

/** Vertical knit ribs. */
export function knitTexture(base: string, shade: string): CanvasTexture {
  return makeTexture(
    (ctx, s) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = shade;
      for (let x = 0; x < s; x += 8) {
        ctx.globalAlpha = 0.35;
        ctx.fillRect(x, 0, 3, s);
        // Little "V" stitches.
        ctx.globalAlpha = 0.18;
        for (let y = 0; y < s; y += 8) ctx.fillRect(x + 4, y, 3, 4);
      }
      ctx.globalAlpha = 1;
    },
    6,
    3,
  );
}

/** Subtle denim twill. */
export function denimTexture(base: string): CanvasTexture {
  return makeTexture(
    (ctx, s) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 2;
      for (let i = -s; i < s * 2; i += 6) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + s, s);
        ctx.stroke();
      }
    },
    2,
    4,
  );
}

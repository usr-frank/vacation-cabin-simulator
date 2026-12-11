import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three/webgpu';
import { type CharacterConfig, type HairStyleId, type OutfitId } from '../../systems/character';
import { ResourceBag } from '../disposal';
import { denimTexture, knitTexture, plaidTexture } from './patterns';
import type { Proportions, Skeleton } from './rig';

/**
 * Procedural fallback parts, built from Three.js primitives. Used for any slot
 * whose Blender .glb set (public/assets/characters/) is missing or still loading.
 * Every builder attaches to the shared rig sockets (see rig.ts).
 */

const HEAD_R = 0.15;

/** Small factory that tracks every geometry/material/texture for disposal. */
export class Kit {
  readonly bag = new ResourceBag();
  private readonly mats = new Map<string, MeshStandardMaterial>();

  mat(
    color: string,
    opts: { roughness?: number; map?: Texture; doubleSide?: boolean } = {},
  ): MeshStandardMaterial {
    const key = `${color}|${opts.roughness ?? 0.8}|${opts.map?.uuid ?? ''}|${opts.doubleSide ?? false}`;
    const cached = this.mats.get(key);
    if (cached) return cached;
    const m = new MeshStandardMaterial({
      color: opts.map ? '#ffffff' : color,
      roughness: opts.roughness ?? 0.8,
      metalness: 0,
    });
    if (opts.map) m.map = opts.map;
    if (opts.doubleSide) m.side = DoubleSide;
    this.mats.set(key, this.bag.track(m));
    return m;
  }

  tex<T extends Texture>(t: T): T {
    return this.bag.track(t);
  }

  mesh(
    geometry: BufferGeometry,
    material: Material,
    parent: Object3D,
    pos: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
    rot: [number, number, number] = [0, 0, 0],
  ): Mesh {
    const m = new Mesh(this.bag.track(geometry), material);
    m.position.set(...pos);
    m.scale.set(...scale);
    m.rotation.set(...rot);
    m.castShadow = true;
    parent.add(m);
    return m;
  }
}

export function mixHex(a: string, b: string, t: number): string {
  return `#${new Color(a).lerp(new Color(b), t).getHexString()}`;
}

/** Head, face, neck and hands (+ bare arms under short sleeves). */
export function buildProceduralBody(
  kit: Kit,
  sk: Skeleton,
  c: CharacterConfig,
  skin: string,
  hair: string,
  bareArms: boolean,
): void {
  const skinMat = kit.mat(skin, { roughness: 0.62 });
  buildFace(kit, sk.sockets.head, skin, hair, c, sk.p);
  const { armL, armR, foreL, foreR } = sk.sockets;
  for (const fore of [foreL, foreR])
    kit.mesh(new SphereGeometry(0.052, 10, 7), skinMat, fore, [0, -0.26, 0.01]);
  if (bareArms) {
    for (const arm of [armL, armR])
      kit.mesh(new CapsuleGeometry(0.048, 0.2, 4, 10), skinMat, arm, [0, -0.15, 0]);
    for (const fore of [foreL, foreR])
      kit.mesh(new CapsuleGeometry(0.045, 0.17, 4, 10), skinMat, fore, [0, -0.1, 0.005]);
  }
}

export function buildProceduralHair(
  kit: Kit,
  sk: Skeleton,
  style: HairStyleId,
  hair: string,
): void {
  buildHair(kit, sk.sockets.head, style, kit.mat(hair, { roughness: 0.72, doubleSide: true }));
}

/** Torso (in the breathing chest), sleeves, trousers and boots. */
export function buildProceduralOutfit(kit: Kit, sk: Skeleton, id: OutfitId): void {
  buildOutfit(kit, sk, id, sk.p);
}

// ---------------------------------------------------------------------------
// Face
// ---------------------------------------------------------------------------
function buildFace(
  kit: Kit,
  head: Object3D,
  skin: string,
  hair: string,
  c: CharacterConfig,
  p: Proportions,
): void {
  const skinMat = kit.mat(skin, { roughness: 0.62 });
  const R = HEAD_R;
  kit.mesh(new CylinderGeometry(0.055, 0.06, 0.12, 12), skinMat, head, [0, -0.06, 0]); // neck
  kit.mesh(new SphereGeometry(R, 22, 16), skinMat, head, [0, 0.14, 0], [1, 1.04, 0.98]);

  const face = new Group();
  face.position.y = 0.14;
  head.add(face);

  // Ears.
  for (const s of [1, -1]) {
    kit.mesh(
      new SphereGeometry(0.034, 10, 8),
      skinMat,
      face,
      [s * R * 0.97, 0, -0.005],
      [0.5, 1, 0.8],
    );
  }

  // Eyes with a tiny catch-light for a crisp, friendly look.
  const eyeMat = kit.mat('#2a1c15', { roughness: 0.3 });
  const glintMat = kit.mat('#ffffff', { roughness: 0.2 });
  const e = p.eyeScale;
  for (const s of [1, -1]) {
    kit.mesh(
      new SphereGeometry(0.019, 10, 8),
      eyeMat,
      face,
      [s * 0.05, 0.005, R * 0.92],
      [e, 1.25 * e, 0.6],
    );
    kit.mesh(new SphereGeometry(0.0055, 6, 6), glintMat, face, [
      s * 0.05 + 0.006,
      0.014,
      R * 0.92 + 0.012,
    ]);
    // Brows.
    kit.mesh(
      new BoxGeometry(0.05, 0.011, 0.012),
      kit.mat(hair, { roughness: 0.8 }),
      face,
      [s * 0.052, 0.052, R * 0.91],
      [1, 1, 1],
      [0, 0, s * -0.12],
    );
  }

  // Nose, cheeks, smile.
  kit.mesh(
    new SphereGeometry(0.022, 10, 8),
    kit.mat(mixHex(skin, '#a0523c', 0.15)),
    face,
    [0, -0.025, R * 0.98],
    [1, 0.9, 0.8],
  );
  const blush = kit.mat(mixHex(skin, '#e2736a', 0.35), { roughness: 0.7 });
  for (const s of [1, -1]) {
    kit.mesh(
      new SphereGeometry(0.028, 10, 8),
      blush,
      face,
      [s * 0.083, -0.038, 0.118],
      [1, 0.6, 0.35],
    );
  }
  kit.mesh(
    new TorusGeometry(0.028, 0.0055, 6, 14, Math.PI),
    kit.mat('#7a3b2e', { roughness: 0.6 }),
    face,
    [0, -0.058, 0.134],
    [1, 0.8, 1],
    [0, 0, Math.PI],
  );

  // Age detail: reading glasses.
  if (c.age === 'older') {
    const frame = kit.mat('#3b3230', { roughness: 0.4 });
    for (const s of [1, -1]) {
      kit.mesh(new TorusGeometry(0.031, 0.0055, 6, 18), frame, face, [
        s * 0.05,
        0.004,
        R * 0.98 + 0.012,
      ]);
      kit.mesh(
        new CylinderGeometry(0.004, 0.004, 0.13, 5),
        frame,
        face,
        [s * 0.083, 0.006, 0.08],
        [1, 1, 1],
        [Math.PI / 2, 0, 0],
      );
    }
    kit.mesh(
      new CylinderGeometry(0.004, 0.004, 0.04, 5),
      frame,
      face,
      [0, 0.01, R * 0.98 + 0.014],
      [1, 1, 1],
      [0, 0, Math.PI / 2],
    );
  }
}

// ---------------------------------------------------------------------------
// Hair: 6 silhouettes built from spheres/shells around the head centre.
// ---------------------------------------------------------------------------
function buildHair(kit: Kit, head: Object3D, style: HairStyleId, mat: Material): void {
  const R = HEAD_R;
  const hair = new Group();
  hair.position.y = 0.14;
  head.add(hair);

  const cap = (thetaLength: number): Mesh =>
    kit.mesh(
      new SphereGeometry(R * 1.07, 22, 10, 0, Math.PI * 2, 0, thetaLength),
      mat,
      hair,
      [0, 0.004, -0.004],
      [1.02, 1.04, 1.04],
      [-0.38, 0, 0],
    );

  /** Open-fronted shell that frames the face (sides + back). */
  const shell = (thetaEnd: number, radius = R * 1.12): Mesh => {
    const faceGap = Math.PI * 0.6;
    return kit.mesh(
      new SphereGeometry(
        radius,
        22,
        10,
        Math.PI / 2 + faceGap / 2,
        Math.PI * 2 - faceGap,
        Math.PI * 0.22,
        thetaEnd - Math.PI * 0.22,
      ),
      mat,
      hair,
      [0, 0, -0.01],
      [1.04, 1, 1.04],
    );
  };

  switch (style) {
    case 'crop':
      cap(Math.PI * 0.5);
      break;
    case 'swept':
      cap(Math.PI * 0.48);
      kit.mesh(
        new SphereGeometry(0.09, 16, 10),
        mat,
        hair,
        [0.025, 0.125, 0.06],
        [1.2, 0.6, 1.1],
        [0.3, 0, -0.25],
      );
      break;
    case 'curly': {
      cap(Math.PI * 0.46);
      const curl = new SphereGeometry(0.05, 8, 6);
      // Fibonacci-sphere points over the upper head, skipping the face.
      const n = 34;
      for (let i = 0; i < n; i++) {
        const y = 1 - (i / (n - 1)) * 1.35;
        if (y < -0.3) continue;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const t = i * 2.39996;
        const x = Math.cos(t) * r;
        const z = Math.sin(t) * r;
        if (z > 0.55 && y < 0.5) continue; // keep the face clear
        const m = new Mesh(curl, mat);
        m.position.set(x * R * 1.06, y * R * 1.06 + 0.01, z * R * 1.06 - 0.005);
        m.castShadow = true;
        hair.add(m);
      }
      kit.bag.track(curl);
      break;
    }
    case 'bob':
      cap(Math.PI * 0.5);
      shell(Math.PI * 0.74);
      break;
    case 'long':
      cap(Math.PI * 0.5);
      shell(Math.PI * 0.8);
      kit.mesh(
        new CapsuleGeometry(0.11, 0.3, 4, 12),
        mat,
        hair,
        [0, -0.27, -0.085],
        [1.35, 1, 0.5],
        [0.12, 0, 0],
      );
      break;
    case 'bun':
      cap(Math.PI * 0.5);
      kit.mesh(new SphereGeometry(0.068, 16, 12), mat, hair, [0, 0.165, -0.07]);
      kit.mesh(
        new TorusGeometry(0.035, 0.012, 6, 14),
        kit.mat('#c2553a', { roughness: 0.6 }),
        hair,
        [0, 0.13, -0.055],
        [1, 1, 1],
        [Math.PI / 2 - 0.5, 0, 0],
      );
      break;
  }
}

// ---------------------------------------------------------------------------
// Outfits: torso, arms, pelvis, legs and boots, plus per-outfit details.
// ---------------------------------------------------------------------------
interface OutfitLook {
  top: Material;
  /** Undefined for short sleeves (the body slot adds bare forearms). */
  sleeveLower: Material | undefined;
  bottom: Material;
}

function buildOutfit(kit: Kit, sk: Skeleton, id: OutfitId, p: Proportions): void {
  const look = outfitLook(kit, id);
  const pv = sk.sockets;

  // Torso.
  kit.mesh(
    new CapsuleGeometry(0.16, 0.28, 6, 16),
    look.top,
    sk.chest,
    [0, 0.26, 0],
    [p.torsoW, 1, 0.75],
  );

  // Arms: upper sleeve on the shoulder, lower sleeve on the elbow (bare for short sleeves).
  for (const arm of [pv.armL, pv.armR])
    kit.mesh(new CapsuleGeometry(0.058, 0.18, 4, 10), look.top, arm, [0, -0.14, 0]);
  if (look.sleeveLower) {
    for (const fore of [pv.foreL, pv.foreR])
      kit.mesh(new CapsuleGeometry(0.05, 0.17, 4, 10), look.sleeveLower, fore, [0, -0.1, 0.005]);
  }

  // Pelvis, thighs, shins, boots.
  kit.mesh(
    new SphereGeometry(0.16, 16, 10),
    look.bottom,
    pv.hips,
    [0, 0.02, 0],
    [p.hipW, 0.55, 0.76],
  );
  const boot = kit.mat('#5a3a24', { roughness: 0.7 });
  const sole = kit.mat('#2e221a', { roughness: 0.9 });
  for (const leg of [pv.legL, pv.legR])
    kit.mesh(new CapsuleGeometry(0.08, 0.24, 4, 12), look.bottom, leg, [0, -0.2, 0]);
  for (const shin of [pv.shinL, pv.shinR]) {
    kit.mesh(new CapsuleGeometry(0.074, 0.22, 4, 12), look.bottom, shin, [0, -0.12, 0]);
    kit.mesh(
      new CapsuleGeometry(0.07, 0.11, 4, 10),
      boot,
      shin,
      [0, -0.33, 0.035],
      [1, 0.85, 1],
      [Math.PI / 2, 0, 0],
    );
    kit.mesh(new BoxGeometry(0.13, 0.025, 0.25), sole, shin, [0, -0.375, 0.035]);
  }

  // Per-outfit details.
  const s = sk.chest;
  const tw = p.torsoW;
  switch (id) {
    case 'flannel': {
      // Open collar + under-tee.
      kit.mesh(
        new TorusGeometry(0.075, 0.022, 8, 18),
        look.top,
        s,
        [0, 0.5, 0.01],
        [1.1, 1, 0.9],
        [Math.PI / 2, 0, 0],
      );
      kit.mesh(
        new SphereGeometry(0.05, 10, 8),
        kit.mat('#ece4d6'),
        s,
        [0, 0.45, 0.085],
        [1, 1, 0.4],
      );
      const button = kit.mat('#efe6d4', { roughness: 0.4 });
      for (let i = 0; i < 3; i++)
        kit.mesh(new SphereGeometry(0.009, 6, 6), button, s, [
          0,
          0.36 - i * 0.1,
          0.122 - i * 0.002,
        ]);
      break;
    }
    case 'knit':
      // Rolled turtleneck.
      kit.mesh(new CylinderGeometry(0.072, 0.082, 0.1, 16), look.top, s, [0, 0.53, 0]);
      kit.mesh(
        new TorusGeometry(0.075, 0.022, 8, 18),
        look.top,
        s,
        [0, 0.58, 0],
        [1, 1, 1],
        [Math.PI / 2, 0, 0],
      );
      break;
    case 'puffer': {
      const vest = kit.mat('#cf6a2f', { roughness: 0.42 });
      const seam = kit.mat('#a5501f', { roughness: 0.5 });
      kit.mesh(
        new CapsuleGeometry(0.16, 0.24, 6, 16),
        vest,
        s,
        [0, 0.27, 0],
        [tw * 1.1, 0.95, 0.85],
      );
      for (const y of [0.12, 0.26, 0.4]) {
        kit.mesh(
          new TorusGeometry(0.17, 0.012, 6, 24),
          seam,
          s,
          [0, y, 0],
          [tw * 1.06, 0.85, 1],
          [Math.PI / 2, 0, 0],
        );
      }
      kit.mesh(
        new TorusGeometry(0.08, 0.028, 8, 18),
        vest,
        s,
        [0, 0.52, 0],
        [1, 1, 1],
        [Math.PI / 2, 0, 0],
      );
      kit.mesh(
        new BoxGeometry(0.01, 0.38, 0.01),
        kit.mat('#d9d4cc', { roughness: 0.3 }),
        s,
        [0, 0.31, 0.137],
      );
      break;
    }
    case 'overalls': {
      const denim = look.bottom;
      kit.mesh(new BoxGeometry(0.2, 0.2, 0.05), denim, s, [0, 0.14, 0.1]);
      const gold = kit.mat('#d8b25a', { roughness: 0.3 });
      for (const side of [1, -1]) {
        kit.mesh(
          new BoxGeometry(0.04, 0.34, 0.025),
          denim,
          s,
          [side * 0.08, 0.36, 0.11],
          [1, 1, 1],
          [-0.12, 0, 0],
        );
        kit.mesh(
          new BoxGeometry(0.04, 0.32, 0.025),
          denim,
          s,
          [side * 0.07, 0.34, -0.11],
          [1, 1, 1],
          [0.12, 0, 0],
        );
        kit.mesh(new SphereGeometry(0.014, 8, 6), gold, s, [side * 0.08, 0.22, 0.13]);
      }
      kit.mesh(new BoxGeometry(0.09, 0.06, 0.01), denim, s, [0, 0.16, 0.128]); // bib pocket
      break;
    }
    case 'fleece': {
      const collar = kit.mat('#5d8a6c', { roughness: 0.95 });
      kit.mesh(new CylinderGeometry(0.078, 0.088, 0.08, 16), collar, s, [0, 0.53, 0]);
      kit.mesh(
        new BoxGeometry(0.012, 0.36, 0.012),
        kit.mat('#c9ccc6', { roughness: 0.3 }),
        s,
        [0, 0.33, 0.124],
      );
      kit.mesh(
        new SphereGeometry(0.014, 6, 6),
        kit.mat('#c9ccc6', { roughness: 0.3 }),
        s,
        [0, 0.5, 0.115],
      );
      break;
    }
  }
}

function outfitLook(kit: Kit, id: OutfitId): OutfitLook {
  switch (id) {
    case 'flannel': {
      const top = kit.mat('', {
        map: kit.tex(plaidTexture('#b23a2e', '#2a1713', '#e9c9a0')),
        roughness: 0.9,
      });
      return {
        top,
        sleeveLower: top,
        bottom: kit.mat('', { map: kit.tex(denimTexture('#3f5f86')), roughness: 0.85 }),
      };
    }
    case 'knit': {
      const top = kit.mat('', { map: kit.tex(knitTexture('#e9dcc2', '#b9a98d')), roughness: 0.95 });
      return {
        top,
        sleeveLower: top,
        bottom: kit.mat('', { map: kit.tex(knitTexture('#6b4a33', '#4c3322')), roughness: 0.9 }),
      };
    }
    case 'puffer': {
      const top = kit.mat('#8c9a8a', { roughness: 0.85 });
      return { top, sleeveLower: top, bottom: kit.mat('#b59b74', { roughness: 0.85 }) };
    }
    case 'overalls':
      return {
        top: kit.mat('#e2b445', { roughness: 0.85 }),
        sleeveLower: undefined,
        bottom: kit.mat('', { map: kit.tex(denimTexture('#4a6d8c')), roughness: 0.85 }),
      };
    case 'fleece': {
      const top = kit.mat('#3f6b4f', { roughness: 0.95 });
      return { top, sleeveLower: top, bottom: kit.mat('#3a3d42', { roughness: 0.9 }) };
    }
  }
}

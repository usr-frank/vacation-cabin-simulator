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
import {
  HAIR_COLORS,
  SKIN_TONES,
  swatchColor,
  type CharacterConfig,
  type HairStyleId,
  type OutfitId,
} from '../../systems/character';
import { ResourceBag } from '../disposal';
import { denimTexture, knitTexture, plaidTexture } from './patterns';

/**
 * Modular, stylized procedural character (~5.6k–9.1k triangles depending on options).
 *
 * The rig is a small hierarchy of named pivots (hips, spine, head, arms, legs).
 * Each visual slot (body, face, hair, outfit) is built by its own function, so a
 * slot can later be swapped for a baked Blender .glb part (< 10k tris total)
 * attached to the same pivot without touching the controller or animation code.
 */
export interface CharacterRig {
  /** Origin at the feet, facing +Z. */
  readonly root: Group;
  /** @param speed01 0 = idle, 1 = full walk speed. */
  update(dt: number, speed01: number): void;
  dispose(): void;
}

const HEAD_R = 0.15;

interface Pivots {
  body: Group;
  hips: Group;
  spine: Group;
  head: Group;
  armL: Group;
  armR: Group;
  legL: Group;
  legR: Group;
}

interface Proportions {
  scale: number;
  shoulderX: number;
  torsoW: number;
  hipW: number;
  legX: number;
  headScale: number;
  eyeScale: number;
  stoop: number;
}

function proportionsFor(c: CharacterConfig): Proportions {
  const male = c.body === 'male';
  const p: Proportions = {
    scale: male ? 1 : 0.95,
    shoulderX: male ? 0.235 : 0.2,
    torsoW: male ? 1.2 : 1.04,
    hipW: male ? 1.06 : 1.14,
    legX: male ? 0.088 : 0.095,
    headScale: 1,
    eyeScale: 1,
    stoop: 0,
  };
  if (c.age === 'young') {
    p.scale *= 0.98;
    p.headScale = 1.06;
    p.eyeScale = 1.12;
    p.torsoW *= 0.95;
  } else if (c.age === 'older') {
    p.scale *= 0.97;
    p.torsoW *= 1.06;
    p.hipW *= 1.03;
    p.stoop = 0.1;
  }
  return p;
}

/** Small factory that tracks every geometry/material/texture for disposal. */
class Kit {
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

function mixHex(a: string, b: string, t: number): string {
  return `#${new Color(a).lerp(new Color(b), t).getHexString()}`;
}

export function buildCharacter(config: CharacterConfig): CharacterRig {
  const kit = new Kit();
  const p = proportionsFor(config);
  const skin = swatchColor(SKIN_TONES, config.skin);
  let hair = swatchColor(HAIR_COLORS, config.hairColor);
  if (config.age === 'older' && config.hairColor !== 'silver') hair = mixHex(hair, '#b8b3ab', 0.4);

  // ---- Rig pivots -------------------------------------------------------
  const root = new Group();
  root.name = 'character';
  const body = new Group();
  body.scale.setScalar(p.scale);
  root.add(body);

  const hips = new Group();
  hips.position.y = 0.74;
  const spine = new Group();
  spine.position.y = 0.78;
  spine.rotation.x = p.stoop;
  const head = new Group();
  head.position.y = 0.6;
  head.rotation.x = -p.stoop * 0.8;
  head.scale.setScalar(p.headScale);
  spine.add(head);
  body.add(hips, spine);

  const armL = new Group();
  const armR = new Group();
  armL.position.set(p.shoulderX, 0.44, 0);
  armR.position.set(-p.shoulderX, 0.44, 0);
  spine.add(armL, armR);

  const legL = new Group();
  const legR = new Group();
  legL.position.set(p.legX, 0, 0);
  legR.position.set(-p.legX, 0, 0);
  hips.add(legL, legR);

  const pivots: Pivots = { body, hips, spine, head, armL, armR, legL, legR };

  // ---- Slots --------------------------------------------------------------
  const skinMat = kit.mat(skin, { roughness: 0.62 });
  buildFace(kit, head, skin, hair, config, p);
  buildHair(kit, head, config.hairStyle, kit.mat(hair, { roughness: 0.72, doubleSide: true }));
  const torso = buildOutfit(kit, pivots, config.outfit, skinMat, p);

  // Hands, always skin.
  for (const arm of [armL, armR])
    kit.mesh(new SphereGeometry(0.052, 10, 7), skinMat, arm, [0, -0.53, 0.01]);

  // ---- Animation ------------------------------------------------------------
  let phase = 0;
  let time = Math.random() * 10;
  let walk = 0;
  return {
    root,
    update(dt, speed01) {
      time += dt;
      walk += (speed01 - walk) * Math.min(1, dt * 10);
      if (walk > 0.02) phase += dt * (3 + 6 * walk);
      const swing = Math.sin(phase) * 0.6 * walk;
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      const sway = 1 - walk;
      armL.rotation.x = -swing * 0.8;
      armR.rotation.x = swing * 0.8;
      armL.rotation.z = 0.07 + Math.sin(time * 1.6) * 0.02 * sway;
      armR.rotation.z = -armL.rotation.z;
      body.position.y = Math.abs(Math.sin(phase)) * 0.035 * walk;
      torso.scale.y = 1 + Math.sin(time * 2.1) * 0.012 * sway;
      head.rotation.y = Math.sin(time * 0.45) * 0.12 * sway;
      spine.rotation.y = Math.sin(phase) * 0.06 * walk;
    },
    dispose() {
      root.removeFromParent();
      kit.bag.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Face
// ---------------------------------------------------------------------------
function buildFace(
  kit: Kit,
  head: Group,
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
function buildHair(kit: Kit, head: Group, style: HairStyleId, mat: Material): void {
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
  sleeveLower: Material;
  bottom: Material;
}

function buildOutfit(kit: Kit, pv: Pivots, id: OutfitId, skin: Material, p: Proportions): Mesh {
  const look = outfitLook(kit, id, skin);

  // Torso.
  const torso = kit.mesh(
    new CapsuleGeometry(0.16, 0.28, 6, 16),
    look.top,
    pv.spine,
    [0, 0.26, 0],
    [p.torsoW, 1, 0.75],
  );

  // Arms: upper (sleeve) + lower (sleeve or skin).
  for (const arm of [pv.armL, pv.armR]) {
    kit.mesh(new CapsuleGeometry(0.058, 0.18, 4, 10), look.top, arm, [0, -0.14, 0]);
    kit.mesh(new CapsuleGeometry(0.05, 0.17, 4, 10), look.sleeveLower, arm, [0, -0.37, 0.005]);
  }

  // Pelvis, legs, boots.
  kit.mesh(
    new SphereGeometry(0.16, 16, 10),
    look.bottom,
    pv.hips,
    [0, 0.02, 0],
    [p.hipW, 0.55, 0.76],
  );
  const boot = kit.mat('#5a3a24', { roughness: 0.7 });
  const sole = kit.mat('#2e221a', { roughness: 0.9 });
  for (const leg of [pv.legL, pv.legR]) {
    kit.mesh(new CapsuleGeometry(0.08, 0.5, 4, 12), look.bottom, leg, [0, -0.33, 0]);
    kit.mesh(
      new CapsuleGeometry(0.07, 0.11, 4, 10),
      boot,
      leg,
      [0, -0.69, 0.035],
      [1, 0.85, 1],
      [Math.PI / 2, 0, 0],
    );
    kit.mesh(new BoxGeometry(0.13, 0.025, 0.25), sole, leg, [0, -0.735, 0.035]);
  }

  // Per-outfit details.
  const s = pv.spine;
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
  return torso;
}

function outfitLook(kit: Kit, id: OutfitId, skin: Material): OutfitLook {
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
        sleeveLower: skin,
        bottom: kit.mat('', { map: kit.tex(denimTexture('#4a6d8c')), roughness: 0.85 }),
      };
    case 'fleece': {
      const top = kit.mat('#3f6b4f', { roughness: 0.95 });
      return { top, sleeveLower: top, bottom: kit.mat('#3a3d42', { roughness: 0.9 }) };
    }
  }
}

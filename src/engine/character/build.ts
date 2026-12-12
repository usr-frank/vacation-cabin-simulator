import type { Material, Mesh, Object3D } from 'three/webgpu';
import {
  HAIR_COLORS,
  SKIN_TONES,
  swatchColor,
  type CharacterConfig,
} from '../../systems/character';
import { CharacterAnimator, type RigPose } from './animate';
import {
  acquirePartSet,
  partSetsReady,
  preparePartSets,
  releasePartSet,
  type PartSetId,
  type PartTemplate,
  type PartVariant,
} from './parts';
import {
  buildProceduralBody,
  buildProceduralHair,
  buildProceduralOutfit,
  Kit,
  mixHex,
} from './procedural';
import { createSkeleton, type Skeleton } from './rig';

/**
 * A character assembled on the shared rig from three slots (body, hair, outfit).
 * Each slot uses its Blender .glb part set when loaded and falls back to
 * procedural parts otherwise. Budget: under 10,000 triangles per combination.
 */
export interface CharacterRig {
  /** Origin at the feet, facing +Z. */
  readonly root: Object3D;
  /** Visible triangles. */
  readonly triangles: number;
  /** Which slots use Blender parts (true) or procedural fallbacks (false). */
  readonly sources: Readonly<Record<'body' | 'hair' | 'outfit', 'glb' | 'procedural'>>;
  /** The right forearm (a held mug attaches here; the hand is ~0.25 m down it). */
  readonly hand: Object3D;
  /** The head (a first-person camera sits at its eyes). */
  readonly head: Object3D;
  /** How far the right hand is raised to sip, 0–1 (for showing a mug in it). */
  readonly sipAmount: number;
  /** @param speed horizontal speed in metres per second (0 = idle). */
  update(dt: number, speed: number, pose?: RigPose): void;
  dispose(): void;
}

/** Loads the part sets this character needs (resolves even if some are missing). */
export function prepareCharacter(config: CharacterConfig): Promise<void> {
  return preparePartSets(config);
}

export { partSetsReady as characterReady };

function isMesh(o: Object3D): o is Mesh {
  return (o as Mesh).isMesh === true;
}

export function countTriangles(root: Object3D): number {
  let tris = 0;
  root.traverseVisible((o) => {
    if (!isMesh(o)) return;
    const g = o.geometry;
    const count = g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0);
    tris += count / 3;
  });
  return Math.round(tris);
}

export function buildCharacter(config: CharacterConfig): CharacterRig {
  const sk = createSkeleton(config);
  const kit = new Kit(); // procedural parts + per-character tinted materials
  const held: PartSetId[] = [];

  const skin = swatchColor(SKIN_TONES, config.skin);
  let hair = swatchColor(HAIR_COLORS, config.hairColor);
  if (config.age === 'older' && config.hairColor !== 'silver') hair = mixHex(hair, '#b8b3ab', 0.4);

  // Materials named Skin / Brow / Hair carry a near-white atlas; tint a per-character copy.
  const tinted = new Map<Material, Material>();
  const tint = (m: Material): Material => {
    const color =
      m.name === 'Skin' ? skin : m.name === 'Brow' || m.name === 'Hair' ? hair : undefined;
    if (!color) return m;
    let copy = tinted.get(m);
    if (!copy) {
      copy = kit.bag.track(m.clone());
      (copy as Material & { color?: { set(c: string): void } }).color?.set(color);
      tinted.set(m, copy);
    }
    return copy;
  };

  const variantOf = (id: PartSetId, variant: string): PartVariant | undefined => {
    const set = acquirePartSet(id);
    if (!set) return undefined;
    const found = set.variants.get(variant);
    if (found) held.push(id);
    else releasePartSet(id);
    return found;
  };

  const attach = (part: PartTemplate, s: Skeleton): void => {
    const obj = part.object.clone(true); // shares geometry; the set owns it
    obj.position.set(0, 0, 0);
    obj.quaternion.identity();
    obj.scale.set(1, 1, 1);
    obj.traverse((o) => {
      if (!isMesh(o)) return;
      o.castShadow = true;
      o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
    });
    if (part.socket === 'spine') {
      obj.scale.x = s.p.partTorso;
      s.chest.add(obj);
    } else {
      if (part.socket === 'hips') obj.scale.x = s.p.partHips;
      s.sockets[part.socket].add(obj);
    }
  };

  const outfit = variantOf(`outfit_${config.outfit}`, config.outfit);
  const bareArms = outfit ? outfit.extras['bareArms'] === true : config.outfit === 'overalls';

  const body = variantOf('body', config.body);
  if (body) {
    for (const part of body.parts) {
      if (part.optional === 'glasses' && config.age !== 'older') continue;
      if (part.optional === 'bareArms' && !bareArms) continue;
      attach(part, sk);
    }
  } else {
    buildProceduralBody(kit, sk, config, skin, hair, bareArms);
  }

  const hairParts = variantOf('hair', config.hairStyle);
  if (hairParts) hairParts.parts.forEach((part) => attach(part, sk));
  else buildProceduralHair(kit, sk, config.hairStyle, hair);

  if (outfit) outfit.parts.forEach((part) => attach(part, sk));
  else buildProceduralOutfit(kit, sk, config.outfit);

  const animator = new CharacterAnimator(sk);
  animator.update(0, 0);
  const triangles = countTriangles(sk.root);
  const sources = {
    body: body ? 'glb' : 'procedural',
    hair: hairParts ? 'glb' : 'procedural',
    outfit: outfit ? 'glb' : 'procedural',
  } as const;
  if (import.meta.env.DEV) {
    console.info(
      `[character] ${config.body}/${config.age}/${config.hairStyle}/${config.outfit}: ${triangles} triangles`,
      sources,
    );
  }

  let disposed = false;
  return {
    root: sk.root,
    triangles,
    sources,
    hand: sk.sockets.foreR,
    head: sk.sockets.head,
    get sipAmount() {
      return animator.sipAmount;
    },
    update: (dt, speed, pose) => animator.update(dt, speed, pose),
    dispose() {
      if (disposed) return;
      disposed = true;
      sk.root.removeFromParent();
      kit.bag.dispose(); // procedural geometry/materials + tinted copies (atlas textures stay with the set)
      held.forEach(releasePartSet);
      held.length = 0;
    },
  };
}

/**
 * Holds the character shown by a view and swaps it when the config changes.
 * While a new part set is still loading, the previous character stays on screen
 * (no flash of fallback parts); the first character appears immediately.
 */
export class CharacterMount {
  private rig: CharacterRig | undefined;
  private token = 0;
  private disposed = false;

  constructor(private readonly onShow: (rig: CharacterRig) => void) {}

  get current(): CharacterRig | undefined {
    return this.rig;
  }

  set(config: CharacterConfig): void {
    const token = ++this.token;
    const ready = partSetsReady(config);
    if (ready || !this.rig) this.show(config);
    if (!ready) {
      void prepareCharacter(config).then(() => {
        if (token === this.token && !this.disposed) this.show(config);
      });
    }
  }

  update(dt: number, speed: number, pose?: RigPose): void {
    this.rig?.update(dt, speed, pose);
  }

  dispose(): void {
    this.disposed = true;
    this.rig?.dispose();
    this.rig = undefined;
  }

  private show(config: CharacterConfig): void {
    const next = buildCharacter(config);
    this.rig?.dispose();
    this.rig = next;
    this.onShow(next);
  }
}

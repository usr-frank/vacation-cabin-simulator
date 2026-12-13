import { Group, type Material, type Mesh, type Object3D } from 'three/webgpu';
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
} from './parts';
import {
  buildProceduralBody,
  buildProceduralHair,
  buildProceduralOutfit,
  Kit,
  mixHex,
} from './procedural';
import { createSkeleton } from './rig';
import { buildSkinnedRig } from './skinned';

/**
 * A character: the skinned Quaternius-based model (character_<body>.glb +
 * anims.glb, animated by an AnimationMixer) when its files are loaded, else the
 * procedural fallback on the simple socket rig. Budget: under 10,000 triangles.
 */
export interface CharacterRig {
  /** Origin at the feet, facing +Z. */
  readonly root: Object3D;
  /** Visible triangles. */
  readonly triangles: number;
  /** Whether each slot came from the Blender files or the procedural fallback. */
  readonly sources: Readonly<Record<'body' | 'hair' | 'outfit', 'glb' | 'procedural'>>;
  /** The palm of the right hand: a held mug goes at its origin (kept upright by the caller). */
  readonly hand: Object3D;
  /** The head (a first-person camera sits at its eyes). */
  readonly head: Object3D;
  /** How far the right hand is raised to sip, 0–1 (for showing a mug in it). */
  readonly sipAmount: number;
  /** @param speed horizontal speed in metres per second (0 = idle). */
  update(dt: number, speed: number, pose?: RigPose): void;
  dispose(): void;
}

const STANDING: RigPose = { sit: false, sip: false };

/** Loads the files this character needs (resolves even if some are missing). */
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

/** Skin tone and hair colour (hair greys a little for older adults). */
function colours(config: CharacterConfig): { skin: string; hair: string } {
  const skin = swatchColor(SKIN_TONES, config.skin);
  let hair = swatchColor(HAIR_COLORS, config.hairColor);
  if (config.age === 'older' && config.hairColor !== 'silver') hair = mixHex(hair, '#b8b3ab', 0.4);
  return { skin, hair };
}

export function buildCharacter(config: CharacterConfig): CharacterRig {
  const kit = new Kit(); // tinted materials (and procedural parts, if used)
  const { skin, hair } = colours(config);

  // Materials named Skin / Hair* / Brow* carry a near-white map: tint a per-character copy.
  const tinted = new Map<Material, Material>();
  const tint = (m: Material): Material => {
    const color = m.name === 'Skin' ? skin : /^(Hair|Brow)/.test(m.name) ? hair : undefined;
    if (!color) return m;
    let copy = tinted.get(m);
    if (!copy) {
      copy = kit.bag.track(m.clone());
      (copy as Material & { color?: { set(c: string): void } }).color?.set(color);
      tinted.set(m, copy);
    }
    return copy;
  };

  const held: PartSetId[] = [];
  const bodyId: PartSetId = `character_${config.body}`;
  const body = acquirePartSet(bodyId);
  const anims = body ? acquirePartSet('anims') : undefined;
  if (body) held.push(bodyId);
  if (anims) held.push('anims');
  const skinned = body && anims ? buildSkinnedRig(config, body, anims, tint, kit.bag) : undefined;

  let root: Object3D;
  let hand: Object3D;
  let head: Object3D;
  let sip: () => number;
  let animate: (dt: number, speed: number, pose: RigPose) => void;
  let release: () => void;
  if (skinned) {
    root = skinned.root;
    hand = skinned.hand;
    head = skinned.head;
    sip = () => skinned.sipAmount;
    animate = skinned.update;
    release = () => skinned.dispose();
  } else {
    held.forEach(releasePartSet);
    held.length = 0;
    const sk = createSkeleton(config);
    const bareArms = config.outfit === 'overalls';
    buildProceduralBody(kit, sk, config, skin, hair, bareArms);
    buildProceduralHair(kit, sk, config.hairStyle, hair);
    buildProceduralOutfit(kit, sk, config.outfit);
    const animator = new CharacterAnimator(sk);
    animator.update(0, 0);
    root = sk.root;
    // The mug sits about a hand's length down the right forearm.
    hand = new Group();
    hand.position.set(0, -0.27, 0.05);
    sk.sockets.foreR.add(hand);
    head = sk.sockets.head;
    sip = () => animator.sipAmount;
    animate = (dt, speed, pose) => animator.update(dt, speed, pose);
    release = () => sk.root.removeFromParent();
  }

  const triangles = countTriangles(root);
  const source = skinned ? 'glb' : 'procedural';
  const sources = { body: source, hair: source, outfit: source } as const;
  if (import.meta.env.DEV) {
    console.info(
      `[character] ${config.body}/${config.age}/${config.hairStyle}/${config.outfit}: ${triangles} triangles (${source})`,
    );
  }

  let disposed = false;
  return {
    root,
    triangles,
    sources,
    hand,
    head,
    get sipAmount() {
      return sip();
    },
    update: (dt, speed, pose = STANDING) => animate(dt, speed, pose),
    dispose() {
      if (disposed) return;
      disposed = true;
      release();
      kit.bag.dispose(); // tinted copies + procedural geometry (shared files stay with their set)
      held.forEach(releasePartSet);
      held.length = 0;
    },
  };
}

/**
 * Holds the character shown by a view and swaps it when the config changes.
 * While a new file is still loading, the previous character stays on screen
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

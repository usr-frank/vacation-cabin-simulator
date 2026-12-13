import {
  Color,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ResourceBag } from '../disposal';
import { heightAt, YARD_PATCHES } from '../../systems/layout';
import type { Season } from '../../systems/season';
import { YARD_PATCH_IDS, yardKind, type YardPatchId } from '../../systems/yard';

export interface YardPiles {
  /**
   * Shows a leaf pile or snow mound on each pending patch (the pile shrinks away when
   * cleared). `focus`: the patch in reach, which glows softly.
   */
  update(
    time: number,
    dt: number,
    pending: readonly YardPatchId[],
    season: Season,
    focus: YardPatchId | null,
  ): void;
}

/** A lumpy heap: one flattened blob and a few smaller ones around it. */
function heap(detail: number, lumps: number): BufferGeometry {
  const parts: BufferGeometry[] = [new IcosahedronGeometry(0.55, detail).scale(1, 0.42, 1)];
  for (let i = 0; i < lumps; i++) {
    const a = (i / lumps) * Math.PI * 2 + 0.6;
    parts.push(
      new IcosahedronGeometry(0.3, detail)
        .scale(1, 0.45, 1)
        .translate(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45),
    );
  }
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('Could not merge pile');
  return merged;
}

const LEAF_COLORS = ['#c8561f', '#d98a2b', '#b8431c', '#e0a640', '#9c5a24', '#c9732a'];
const GLOW = new Color('#ffd9a0');

/**
 * Autumn leaf piles and winter snow mounds, one InstancedMesh each (six instances,
 * cheap). Each patch's pile eases in and out, so raking or shovelling visibly shrinks it.
 */
export function addYardPiles(scene: Scene, bag: ResourceBag): YardPiles {
  const leaves = new InstancedMesh(
    bag.track(heap(1, 5)),
    bag.track(new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true })),
    YARD_PATCH_IDS.length,
  );
  const snow = new InstancedMesh(
    bag.track(heap(2, 4)),
    bag.track(new MeshStandardMaterial({ color: '#f1f6fa', roughness: 1 })),
    YARD_PATCH_IDS.length,
  );
  for (const mesh of [leaves, snow]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  const tint = new Color();
  const baseColors = YARD_PATCH_IDS.map((_, i) => new Color(LEAF_COLORS[i % LEAF_COLORS.length]));
  const size = YARD_PATCH_IDS.map(() => 0);
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();

  return {
    update(time, dt, pending, season, focus) {
      const kind = yardKind(season);
      const ease = 1 - Math.exp(-6 * dt);
      YARD_PATCH_IDS.forEach((id, i) => {
        const spot = YARD_PATCHES[id];
        const want = kind !== null && pending.includes(id) ? 1 : 0;
        size[i] = (size[i] ?? 0) + (want - (size[i] ?? 0)) * ease;
        const k = Math.max(0.001, (size[i] ?? 0) * (spot.r / 0.8));
        q.setFromAxisAngle(new Vector3(0, 1, 0), i * 1.7);
        p.set(spot.x, heightAt(spot.x, spot.z) + 0.02, spot.z);
        s.set(k, k * (kind === 'shovel' ? 1.15 : 0.9), k);
        m.compose(p, q, s);
        const glow = focus === id ? 0.3 + 0.2 * Math.sin(time * 4) : 0;
        if (kind === 'rake') {
          leaves.setMatrixAt(i, m);
          leaves.setColorAt(i, tint.copy(baseColors[i] ?? GLOW).lerp(GLOW, glow));
          snow.setMatrixAt(i, m.makeScale(0.001, 0.001, 0.001));
        } else {
          snow.setMatrixAt(i, m);
          snow.setColorAt(i, tint.set('#f1f6fa').lerp(GLOW, glow));
          leaves.setMatrixAt(i, m.clone().makeScale(0.001, 0.001, 0.001));
        }
      });
      for (const mesh of [leaves, snow]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}

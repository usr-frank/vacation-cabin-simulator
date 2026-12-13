// The ambient wildlife view: one little mesh per `critter` entity (loons on the
// lake, deer at the meadow edge, birds flitting between the pines) and a single
// THREE.Points for the fireflies winking round the firepit at dusk.
// Draws wildlife.glb when present, else procedural stand-ins; views only read the ECS.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  Vector3,
  type Material,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import { angleDiff } from '../../ecs/math';
import type { ClearingWorld, CritterKind, Transform } from '../../ecs/components';
import type { Entity } from '../../ecs/world';
import { loadModel } from '../assets';
import { disposeObject, type ResourceBag } from '../disposal';

export const WILDLIFE_ASSET = 'props/wildlife.glb';
const FIREFLIES = 32;
/** Seconds a deer takes to step out of the pines (fades in). */
const DEER_FADE = 1.6;

export interface Wildlife {
  readonly ready: Promise<void>;
  update(ecs: ClearingWorld, alpha: number, time: number, dt: number, dusk: boolean): void;
  dispose(): void;
}

interface CritterView {
  root: Group;
  kind: CritterKind;
  /** Seconds since the mesh appeared (deer fade in). */
  age: number;
  /** Cloned materials to fade (deer) or to free on removal. */
  mats: MeshStandardMaterial[];
}

function lerped(t: Transform, alpha: number, out: Vector3): Vector3 {
  return out.set(
    t.prevX + (t.x - t.prevX) * alpha,
    t.prevY + (t.y - t.prevY) * alpha,
    t.prevZ + (t.z - t.prevZ) * alpha,
  );
}

// ---------------------------------------------------------------------------
// Procedural stand-ins (same child-node names as the .glb, so posing matches)
// ---------------------------------------------------------------------------

function standIn(kind: CritterKind, bag: ResourceBag): Group {
  const g = new Group();
  const m = (color: string, roughness = 0.8): MeshStandardMaterial =>
    bag.track(new MeshStandardMaterial({ color, roughness }));
  const blob = (
    sx: number,
    sy: number,
    sz: number,
    mat: Material,
    x = 0,
    y = 0,
    z = 0,
    parent: Group = g,
  ): Mesh => {
    const mesh = new Mesh(bag.track(new SphereGeometry(1, 10, 8)), mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  switch (kind) {
    case 'loon': {
      const back = m('#2c3238');
      blob(0.17, 0.115, 0.3, back, 0, 0.09, -0.04); // Blender -Y → three +Z
      blob(0.115, 0.085, 0.11, m('#e9e7df'), 0, 0.105, 0.21);
      const neck = new Mesh(bag.track(new CylinderGeometry(0.05, 0.06, 0.18, 8)), back);
      neck.position.set(0, 0.2, 0.28);
      neck.rotation.x = 0.5;
      g.add(neck);
      blob(0.075, 0.07, 0.1, back, 0, 0.285, 0.35);
      const bill = new Mesh(bag.track(new ConeGeometry(0.014, 0.15, 6)), m('#22201d'));
      bill.position.set(0, 0.272, 0.45);
      bill.rotation.x = Math.PI / 2 - 0.15;
      g.add(bill);
      break;
    }
    case 'deer': {
      const coat = m('#9a6f4a', 0.9);
      blob(0.24, 0.27, 0.46, coat, 0, 0.78, -0.02);
      blob(0.06, 0.09, 0.05, m('#d9c9a8'), 0, 0.84, -0.44);
      const leg = m('#7c5837');
      for (const sx of [-1, 1])
        for (const sz of [0.26, -0.3]) {
          const l = new Mesh(bag.track(new CylinderGeometry(0.045, 0.045, 0.62, 8)), leg);
          l.position.set(sx * 0.12, 0.31, sz);
          g.add(l);
        }
      const neck = new Mesh(bag.track(new CylinderGeometry(0.07, 0.09, 0.4, 8)), coat);
      neck.position.set(0, 0.99, 0.41);
      neck.rotation.x = 0.28;
      g.add(neck);
      const head = new Group();
      head.name = 'DeerHead';
      head.position.set(0, 1.16, 0.46);
      blob(0.1, 0.1, 0.13, coat, 0, 0.06, 0.06, head);
      blob(0.055, 0.05, 0.075, m('#d9c9a8'), 0, 0.01, 0.15, head);
      for (const s of [-1, 1]) {
        const ear = new Mesh(bag.track(new ConeGeometry(0.04, 0.15, 6)), coat);
        ear.position.set(s * 0.095, 0.14, 0.01);
        ear.rotation.z = -s * 0.45;
        head.add(ear);
      }
      g.add(head);
      break;
    }
    case 'bird': {
      const back = m('#5a6f85');
      blob(0.052, 0.06, 0.085, back);
      blob(0.04, 0.045, 0.045, m('#b36a45'), 0, -0.008, 0.05);
      blob(0.04, 0.04, 0.048, back, 0, 0.055, 0.075);
      const beak = new Mesh(bag.track(new ConeGeometry(0.009, 0.038, 6)), m('#2e2a26'));
      beak.position.set(0, 0.055, 0.125);
      beak.rotation.x = Math.PI / 2;
      g.add(beak);
      for (const [s, name] of [
        [1, 'WingL'],
        [-1, 'WingR'],
      ] as const) {
        const wing = new Group();
        wing.name = name;
        wing.position.set(s * 0.028, 0.035, 0.01);
        blob(0.045, 0.012, 0.06, back, s * 0.035, -0.005, 0, wing);
        g.add(wing);
      }
      break;
    }
    case 'firefly':
      break; // drawn as points, not meshes
  }
  return g;
}

/** A soft round glow sprite for the fireflies. */
function glowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255, 235, 170, 1)');
    g.addColorStop(0.4, 'rgba(255, 210, 110, 0.55)');
    g.addColorStop(1, 'rgba(255, 190, 90, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(c);
}

/**
 * Ambient wildlife, drawn from the ECS. Meshes per loon/deer/bird entity (cloned
 * from wildlife.glb or built procedurally); the fireflies are one Points cloud
 * whose per-vertex glow blinks with each critter's seed.
 */
export function addWildlife(scene: Scene, bag: ResourceBag): Wildlife {
  const root = new Group();
  root.name = 'wildlife';
  scene.add(root);

  const views = new Map<Entity, CritterView>();
  /** The glb's nodes, once loaded (kept as clone sources). */
  const templates = new Map<CritterKind, Group>();

  const ready = loadModel(WILDLIFE_ASSET).then((model) => {
    if (!model) return;
    for (const kind of ['loon', 'deer', 'bird'] as const) {
      const name = kind === 'loon' ? 'Loon' : kind === 'deer' ? 'Deer' : 'Bird';
      const node = model.getObjectByName(name);
      if (!node) continue;
      node.removeFromParent();
      node.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) mesh.castShadow = kind === 'deer';
      });
      templates.set(kind, node as Group);
    }
    disposeObject(model);
    // Already-standing critters upgrade from stand-in to glb next sync via resync.
    resync = true;
  });
  let resync = false;

  // Fireflies: one Points cloud, per-vertex warm glow.
  const glowMap = glowTexture();
  bag.track(glowMap);
  const flyGeo = bag.track(new BufferGeometry());
  const flyPos = new Float32Array(FIREFLIES * 3);
  const flyCol = new Float32Array(FIREFLIES * 3);
  flyGeo.setAttribute('position', new BufferAttribute(flyPos, 3));
  flyGeo.setAttribute('color', new BufferAttribute(flyCol, 3));
  const flyMat = bag.track(
    new PointsMaterial({
      size: 0.14,
      map: glowMap,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexColors: true,
      sizeAttenuation: true,
    }),
  );
  const fireflies = new Points(flyGeo, flyMat);
  fireflies.frustumCulled = false;
  root.add(fireflies);
  const warm = new Color('#ffd98a');
  const col = new Color();
  const pos = new Vector3();
  let glow = 0;

  const makeView = (kind: CritterKind): CritterView => {
    const template = templates.get(kind);
    const node = template ? (template.clone(true) as Group) : standIn(kind, bag);
    const mats: MeshStandardMaterial[] = [];
    if (kind === 'deer') {
      // Each deer fades in on its own materials (the pines slip it in quietly).
      node.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const m = (mesh.material as MeshStandardMaterial).clone();
        m.transparent = true;
        mesh.material = m;
        mats.push(m);
      });
    }
    root.add(node);
    return { root: node, kind, age: 0, mats };
  };

  return {
    ready,
    update(ecs, alpha, time, dt, dusk) {
      if (resync) {
        resync = false;
        for (const [e, v] of views) {
          if (!ecs.has(e, 'critter')) continue;
          v.root.removeFromParent();
          views.delete(e);
        }
      }
      glow += ((dusk ? 1 : 0) - glow) * (1 - Math.exp(-0.7 * dt));

      const live = new Set<Entity>();
      let flies = 0;
      for (const e of ecs.query('critter', 'transform')) {
        const c = ecs.get(e, 'critter');
        const t = ecs.get(e, 'transform');
        if (!c || !t) continue;
        live.add(e);
        if (c.kind === 'firefly') {
          // A vertex of the points cloud: winking on and off at dusk.
          if (flies < FIREFLIES) {
            lerped(t, alpha, pos);
            flyPos[flies * 3] = pos.x;
            flyPos[flies * 3 + 1] = pos.y;
            flyPos[flies * 3 + 2] = pos.z;
            const wink =
              c.mode === 'glow'
                ? glow *
                  Math.pow(Math.max(0, Math.sin(time * (1.6 + c.seed * 0.23) + c.seed * 7)), 3)
                : 0;
            col.copy(warm).multiplyScalar(wink);
            flyCol[flies * 3] = col.r;
            flyCol[flies * 3 + 1] = col.g;
            flyCol[flies * 3 + 2] = col.b;
            flies++;
          }
          continue;
        }
        let v = views.get(e);
        if (!v) {
          v = makeView(c.kind);
          views.set(e, v);
        }
        v.age += dt;
        lerped(t, alpha, v.root.position);
        v.root.rotation.y = t.prevHeading + angleDiff(t.prevHeading, t.heading) * alpha;
        switch (c.kind) {
          case 'loon':
            v.root.position.y += Math.sin(time * 1.4 + c.seed) * 0.02;
            break;
          case 'deer': {
            const fade = Math.min(1, v.age / DEER_FADE);
            for (const m of v.mats) m.opacity = fade;
            const head = v.root.getObjectByName('DeerHead');
            if (head) {
              const want = c.mode === 'graze' ? 0.85 : 0;
              head.rotation.x += (want - head.rotation.x) * (1 - Math.exp(-2.5 * dt));
            }
            break;
          }
          case 'bird': {
            const flap =
              c.mode === 'flying' ? Math.sin(time * 26 + c.seed * 4) * 0.85 + 0.1 : -0.18;
            const wl = v.root.getObjectByName('WingL');
            const wr = v.root.getObjectByName('WingR');
            if (wl) wl.rotation.z = flap;
            if (wr) wr.rotation.z = -flap;
            break;
          }
        }
      }
      for (const [e, v] of views) {
        if (live.has(e)) continue;
        v.root.removeFromParent();
        for (const m of v.mats) m.dispose();
        views.delete(e);
      }
      // Black vertices render invisible under additive blending.
      for (let i = flies; i < FIREFLIES; i++) {
        flyCol[i * 3] = flyCol[i * 3 + 1] = flyCol[i * 3 + 2] = 0;
      }
      flyGeo.setDrawRange(0, FIREFLIES);
      (flyGeo.getAttribute('position') as BufferAttribute).needsUpdate = true;
      (flyGeo.getAttribute('color') as BufferAttribute).needsUpdate = true;
    },
    dispose() {
      for (const v of views.values()) {
        for (const m of v.mats) m.dispose();
      }
      views.clear();
      disposeObject(root as Object3D);
    },
  };
}

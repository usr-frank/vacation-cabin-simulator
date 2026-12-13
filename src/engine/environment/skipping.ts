// The stone-skipping view: a little slate stone for every `stone` entity, soft
// translucent ripple rings that bloom where it touches the water, and a faint arc
// of dots previewing the pull-back aim. Instanced (one draw call per pool), no GLSL.

import {
  AdditiveBlending,
  Color,
  DodecahedronGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import { angleDiff } from '../../ecs/math';
import { playerOf, type ClearingWorld, type Transform } from '../../ecs/components';
import { stoneArc, throwFromDrag } from '../../ecs/systems/stoneSkip';
import { WATER_Y } from '../../systems/layout';
import { disposeObject, type ResourceBag } from '../disposal';
import type { Entity } from '../../ecs/world';

const RIPPLES = 26;
const AIM_DOTS = 14;
/** Seconds a ripple ring blooms for. */
const RIPPLE_LIFE = 1.6;

export interface Skipping {
  update(
    ecs: ClearingWorld,
    alpha: number,
    time: number,
    pull: { dx: number; dy: number } | null,
  ): void;
  /** A ring on the water (a skip, or the final splash — `big`). */
  splash(x: number, z: number, big?: boolean): void;
  dispose(): void;
}

function lerped(t: Transform, alpha: number, out: Vector3): Vector3 {
  return out.set(
    t.prevX + (t.x - t.prevX) * alpha,
    t.prevY + (t.y - t.prevY) * alpha,
    t.prevZ + (t.z - t.prevZ) * alpha,
  );
}

/** A flat slate skipping stone, spinning as it flies. */
function stoneMesh(bag: ResourceBag): Mesh {
  const mesh = new Mesh(
    bag.track(new DodecahedronGeometry(0.075, 0)),
    bag.track(new MeshStandardMaterial({ color: '#6d7178', roughness: 0.7 })),
  );
  mesh.scale.set(1, 0.5, 0.85);
  mesh.castShadow = true;
  return mesh;
}

export function addSkipping(scene: Scene, bag: ResourceBag): Skipping {
  const root = new Group();
  root.name = 'skipping';
  scene.add(root);

  // --- Thrown stones ------------------------------------------------------
  const stones = new Map<Entity, Mesh>();

  // --- Ripple rings --------------------------------------------------------
  const ringGeo = bag.track(new RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2));
  const ringMat = bag.track(
    new MeshBasicMaterial({
      color: '#cfeef6',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  const ripples = new InstancedMesh(ringGeo, ringMat, RIPPLES);
  ripples.count = RIPPLES;
  ripples.frustumCulled = false;
  root.add(ripples);
  const rippleAt: ({ x: number; z: number; born: number; strength: number } | undefined)[] =
    new Array<undefined>(RIPPLES);
  let rippleNext = 0;

  // --- Aim arc --------------------------------------------------------------
  const dotGeo = bag.track(new IcosahedronGeometry(0.035, 0));
  const dotMat = bag.track(
    new MeshBasicMaterial({ color: '#ffe9c9', transparent: true, opacity: 0.6, depthWrite: false }),
  );
  const dots = new InstancedMesh(dotGeo, dotMat, AIM_DOTS);
  dots.count = 0;
  dots.frustumCulled = false;
  root.add(dots);

  const m4 = new Matrix4();
  const q = new Quaternion();
  const pos = new Vector3();
  const scl = new Vector3();
  const col = new Color();
  const dim = new Color();

  return {
    splash(x, z, big = false) {
      rippleAt[rippleNext] = { x, z, born: -1, strength: big ? 1.5 : 1 };
      // `born` is stamped on the next update (which knows the sim time).
      rippleNext = (rippleNext + 1) % RIPPLES;
    },
    update(ecs, alpha, time, pull) {
      // Stones: one mesh per `stone` entity, interpolated between fixed steps.
      const live = new Set<Entity>();
      for (const e of ecs.query('stone', 'transform')) {
        const t = ecs.get(e, 'transform');
        if (!t) continue;
        live.add(e);
        let mesh = stones.get(e);
        if (!mesh) {
          mesh = stoneMesh(bag);
          stones.set(e, mesh);
          root.add(mesh);
        }
        lerped(t, alpha, mesh.position);
        mesh.rotation.y = t.prevHeading + angleDiff(t.prevHeading, t.heading) * alpha;
      }
      for (const [e, mesh] of stones) {
        if (live.has(e)) continue;
        mesh.removeFromParent();
        disposeObject(mesh);
        stones.delete(e);
      }

      // Ripples: each ring grows and fades on the lake surface.
      let n = 0;
      for (const r of rippleAt) {
        if (!r) continue;
        if (r.born < 0) r.born = time;
        const age = time - r.born;
        if (age >= RIPPLE_LIFE) continue;
        const t01 = age / RIPPLE_LIFE;
        const s = (0.18 + t01 * 2.6) * r.strength;
        pos.set(r.x, WATER_Y + 0.015 + t01 * 0.002, r.z);
        scl.set(s, 1, s);
        m4.compose(pos, q.identity(), scl);
        ripples.setMatrixAt(n, m4);
        col.setScalar(1 - t01);
        ripples.setColorAt(n, col);
        n++;
      }
      for (let i = n; i < RIPPLES; i++) {
        m4.makeScale(0, 0, 0);
        ripples.setMatrixAt(i, m4);
        ripples.setColorAt(i, dim.setScalar(0));
      }
      ripples.instanceMatrix.needsUpdate = true;
      if (ripples.instanceColor) ripples.instanceColor.needsUpdate = true;

      // Aim arc: while the player pulls back, dots trace where the stone will go.
      const player = playerOf(ecs);
      if (pull && player !== undefined && ecs.has(player, 'skipping')) {
        const spec = throwFromDrag(pull.dx, pull.dy, 0);
        const arc = stoneArc(ecs, player, spec, AIM_DOTS);
        let i = 0;
        for (const p of arc) {
          pos.set(p.x, Math.max(p.y, WATER_Y + 0.02), p.z);
          const s = 1 - (i / AIM_DOTS) * 0.5;
          scl.set(s, s, s);
          m4.compose(pos, q.identity(), scl);
          dots.setMatrixAt(i++, m4);
        }
        dots.count = i;
      } else {
        dots.count = 0;
      }
      dots.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      for (const mesh of stones.values()) disposeObject(mesh);
      stones.clear();
      disposeObject(root as Object3D);
    },
  };
}

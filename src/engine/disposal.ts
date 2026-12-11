import type { BufferGeometry, Light, Material, Object3D, Texture } from 'three/webgpu';

/**
 * Tracks GPU resources created for one object so they can all be released at
 * once (iOS memory ceiling: always dispose what you remove).
 */
export class ResourceBag {
  private readonly items = new Set<BufferGeometry | Material | Texture>();

  track<T extends BufferGeometry | Material | Texture>(item: T): T {
    this.items.add(item);
    return item;
  }

  dispose(): void {
    for (const item of this.items) item.dispose();
    this.items.clear();
  }
}

function isTexture(value: unknown): value is Texture {
  return typeof value === 'object' && value !== null && (value as Texture).isTexture === true;
}

/**
 * Removes a loaded model (e.g. a .glb scene) from its parent and disposes every
 * geometry, material and texture it uses. Use when swapping or unloading models.
 */
export function disposeObject(root: Object3D): void {
  root.removeFromParent();
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse((obj) => {
    const mesh = obj as Partial<{ geometry: BufferGeometry; material: Material | Material[] }>;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const m of mats) {
      materials.add(m);
      for (const value of Object.values(m)) if (isTexture(value)) textures.add(value);
    }
    if ('dispose' in obj && typeof obj.dispose === 'function')
      (obj as { dispose(): void }).dispose(); // InstancedMesh etc.
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}

/**
 * Frees the shadow maps of every light under `root` (each shadow-casting light owns
 * a depth + colour render target). Leaves meshes alone, so shared assets survive.
 */
export function disposeLights(root: Object3D): void {
  root.traverse((obj) => {
    if ((obj as Light).isLight) (obj as Light).dispose();
  });
}

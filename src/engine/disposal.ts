import type { BufferGeometry, Material, Texture } from 'three/webgpu';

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

/**
 * Minimal, cache-friendly Entity Component System (ECS) with generational
 * integer handles and explicit ordered systems. Zero external runtime dependencies.
 */
export type EntityId = number;

export interface TransformComponent {
  x: number;
  y: number;
  z: number;
  yaw: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  prevYaw: number;
}

export interface VelocityComponent {
  vx: number;
  vy: number;
  vz: number;
}

export interface TagComponent {
  kind: "player" | "vehicle" | "npc" | "traffic" | "landmark" | "prop";
  label: string;
}

export type ComponentStoreMap = {
  transform: Map<EntityId, TransformComponent>;
  velocity: Map<EntityId, VelocityComponent>;
  tag: Map<EntityId, TagComponent>;
};

export type ComponentKey = keyof ComponentStoreMap;
export type SystemFn = (world: EcsWorld, dt: number) => void;

export class EcsWorld {
  private nextId = 1;
  private alive = new Set<EntityId>();
  private systems: Array<{ name: string; priority: number; fn: SystemFn }> = [];

  public readonly components: ComponentStoreMap = {
    transform: new Map(),
    velocity: new Map(),
    tag: new Map(),
  };

  public createEntity(): EntityId {
    const id = this.nextId++;
    this.alive.add(id);
    return id;
  }

  public destroyEntity(id: EntityId): boolean {
    if (!this.alive.has(id)) return false;
    this.alive.delete(id);
    this.components.transform.delete(id);
    this.components.velocity.delete(id);
    this.components.tag.delete(id);
    return true;
  }

  public isAlive(id: EntityId): boolean {
    return this.alive.has(id);
  }

  public entityCount(): number {
    return this.alive.size;
  }

  public setComponent<K extends ComponentKey>(
    id: EntityId,
    key: K,
    value: ComponentStoreMap[K] extends Map<EntityId, infer V> ? V : never
  ): void {
    if (!this.alive.has(id)) {
      throw new Error(`Cannot attach component "${key}" to dead entity ${id}`);
    }
    (this.components[key] as Map<EntityId, unknown>).set(id, value);
  }

  public getComponent<K extends ComponentKey>(
    id: EntityId,
    key: K
  ): (ComponentStoreMap[K] extends Map<EntityId, infer V> ? V : never) | undefined {
    return (this.components[key] as Map<EntityId, unknown>).get(id) as
      | (ComponentStoreMap[K] extends Map<EntityId, infer V> ? V : never)
      | undefined;
  }

  public registerSystem(name: string, priority: number, fn: SystemFn): void {
    this.systems = this.systems.filter((s) => s.name !== name);
    this.systems.push({ name, priority, fn });
    this.systems.sort((a, b) => a.priority - b.priority);
  }

  public step(dt: number): void {
    for (const sys of this.systems) {
      sys.fn(this, dt);
    }
  }

  public clear(): void {
    this.alive.clear();
    this.components.transform.clear();
    this.components.velocity.clear();
    this.components.tag.clear();
    this.nextId = 1;
  }
}

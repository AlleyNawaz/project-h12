export type NotificationCategory =
  | "vehicle"
  | "mission"
  | "combat"
  | "system"
  | "discovery";

export type NotificationTone = "info" | "success" | "warning";

export interface TimedNotification {
  id: number;
  category: NotificationCategory;
  title: string;
  body: string;
  tone: NotificationTone;
  remainingSec: number;
}

const SINGLETON_CATEGORIES: ReadonlySet<NotificationCategory> = new Set([
  "vehicle",
  "combat",
]);

export const DEFAULT_NOTIFICATION_TTL_SEC = 4.2;
export const DEFAULT_NOTIFICATION_MAX_ITEMS = 4;

/**
 * Timed HUD notification queue with category deduplication and TTL eviction.
 * Prevents stale contradictory toasts (e.g., BUG-01 "Vehicle Boarded" while on foot).
 */
export class NotificationQueue {
  private readonly maxItems: number;
  private readonly defaultTtlSec: number;
  private items: TimedNotification[] = [];
  private nextId = 1;

  constructor(
    maxItems = DEFAULT_NOTIFICATION_MAX_ITEMS,
    defaultTtlSec = DEFAULT_NOTIFICATION_TTL_SEC
  ) {
    this.maxItems =
      Number.isFinite(maxItems) && maxItems >= 1
        ? Math.floor(maxItems)
        : DEFAULT_NOTIFICATION_MAX_ITEMS;
    this.defaultTtlSec =
      Number.isFinite(defaultTtlSec) && defaultTtlSec > 0
        ? defaultTtlSec
        : DEFAULT_NOTIFICATION_TTL_SEC;
  }

  /**
   * Pushes a new notification onto the queue (newest first).
   * Replaces existing notifications in singleton state categories ("vehicle", "combat")
   * so contradictory statuses can never coexist, and caps total length to maxItems.
   */
  public push(
    category: NotificationCategory,
    title: string,
    body: string,
    tone: NotificationTone = "info",
    ttlSec = this.defaultTtlSec
  ): TimedNotification {
    const resolvedTtl = Number.isFinite(ttlSec) ? ttlSec : this.defaultTtlSec;
    const item: TimedNotification = {
      id: this.nextId++,
      category,
      title,
      body,
      tone,
      remainingSec: Math.max(0, resolvedTtl),
    };

    if (SINGLETON_CATEGORIES.has(category)) {
      this.items = this.items.filter((existing) => existing.category !== category);
    }

    if (item.remainingSec > 0) {
      this.items = [item, ...this.items].slice(0, this.maxItems);
    }

    return { ...item };
  }

  /**
   * Immediately removes all notifications matching the given category.
   * Call with "vehicle" upon exiting a vehicle to guarantee zero stale vehicle toasts.
   */
  public clearCategory(category: NotificationCategory): number {
    const before = this.items.length;
    this.items = this.items.filter((item) => item.category !== category);
    return before - this.items.length;
  }

  /**
   * Advances all notification timers by dt seconds and evicts expired items (<= 0).
   */
  public tick(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || this.items.length === 0) {
      return;
    }

    const next: TimedNotification[] = [];
    for (const item of this.items) {
      const remaining = item.remainingSec - dt;
      if (remaining > 0) {
        next.push({
          ...item,
          remainingSec: remaining,
        });
      }
    }
    this.items = next;
  }

  /**
   * Returns a defensive snapshot of currently active notifications (newest first).
   */
  public list(): TimedNotification[] {
    return this.items.map((item) => ({ ...item }));
  }

  public clear(): void {
    this.items = [];
  }
}

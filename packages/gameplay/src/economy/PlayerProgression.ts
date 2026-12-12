import { OUTFIT_PRESETS } from "@h12/content";

export interface InventoryItem {
  id: string;
  name: string;
  category: "gear" | "pass" | "photo" | "collectible";
  quantity: number;
}

export interface EconomyStateSnapshot {
  credits: number;
  activeOutfitId: string;
  unlockedOutfits: string[];
  inventory: InventoryItem[];
  photosTaken: number;
  discoveredLandmarks: string[];
}

export class PlayerProgression {
  private credits = 120;
  private activeOutfitId = "outfit_campus_default";
  private unlockedOutfits = new Set<string>(
    OUTFIT_PRESETS.filter((o) => o.unlockedByDefault).map((o) => o.id)
  );
  private inventory = new Map<string, InventoryItem>([
    [
      "item_campus_pass",
      { id: "item_campus_pass", name: "H-12 Student Explorer Pass", category: "pass", quantity: 1 },
    ],
    [
      "item_camera",
      { id: "item_camera", name: "Mirrorless Field Camera", category: "gear", quantity: 1 },
    ],
  ]);
  private photosTaken = 0;
  private discoveredLandmarks = new Set<string>();

  public getCredits(): number {
    return this.credits;
  }

  public awardCredits(amount: number): void {
    if (amount > 0 && Number.isFinite(amount)) {
      this.credits += Math.floor(amount);
    }
  }

  public spendCredits(amount: number): boolean {
    const clean = Math.floor(amount);
    if (clean < 0 || !Number.isFinite(clean) || this.credits < clean) {
      return false;
    }
    this.credits -= clean;
    return true;
  }

  public unlockOutfit(outfitId: string): boolean {
    const exists = OUTFIT_PRESETS.some((o) => o.id === outfitId);
    if (!exists) return false;
    this.unlockedOutfits.add(outfitId);
    return true;
  }

  public purchaseAndEquipOutfit(outfitId: string): { ok: boolean; reason?: string } {
    const preset = OUTFIT_PRESETS.find((o) => o.id === outfitId);
    if (!preset) return { ok: false, reason: "Unknown outfit" };
    if (!this.unlockedOutfits.has(outfitId)) {
      if (!this.spendCredits(preset.costCredits)) {
        return { ok: false, reason: `Requires ${preset.costCredits} Campus Credits` };
      }
      this.unlockedOutfits.add(outfitId);
    }
    this.activeOutfitId = outfitId;
    return { ok: true };
  }

  public getActiveOutfitId(): string {
    return this.activeOutfitId;
  }

  public getUnlockedOutfits(): string[] {
    return Array.from(this.unlockedOutfits).sort();
  }

  public addItem(item: InventoryItem): void {
    const existing = this.inventory.get(item.id);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      this.inventory.set(item.id, { ...item });
    }
  }

  public recordPhoto(): void {
    this.photosTaken += 1;
    this.addItem({
      id: "item_photo_archive",
      name: "Sector H-12 Photo Frames",
      category: "photo",
      quantity: 1,
    });
  }

  public discoverLandmark(landmarkId: string): boolean {
    if (this.discoveredLandmarks.has(landmarkId)) return false;
    this.discoveredLandmarks.add(landmarkId);
    this.awardCredits(25);
    return true;
  }

  public exportSnapshot(): EconomyStateSnapshot {
    return {
      credits: this.credits,
      activeOutfitId: this.activeOutfitId,
      unlockedOutfits: Array.from(this.unlockedOutfits).sort(),
      inventory: Array.from(this.inventory.values()),
      photosTaken: this.photosTaken,
      discoveredLandmarks: Array.from(this.discoveredLandmarks).sort(),
    };
  }

  public restoreSnapshot(snap: EconomyStateSnapshot): void {
    this.credits = Math.max(0, Math.floor(snap.credits));
    this.unlockedOutfits = new Set(snap.unlockedOutfits);
    for (const o of OUTFIT_PRESETS) {
      if (o.unlockedByDefault) this.unlockedOutfits.add(o.id);
    }
    this.activeOutfitId = this.unlockedOutfits.has(snap.activeOutfitId)
      ? snap.activeOutfitId
      : "outfit_campus_default";
    this.inventory = new Map(snap.inventory.map((item) => [item.id, { ...item }]));
    this.photosTaken = Math.max(0, snap.photosTaken);
    this.discoveredLandmarks = new Set(snap.discoveredLandmarks);
  }
}

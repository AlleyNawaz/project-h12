/**
 * Pure TypeScript food stall catalog and Campus Credits economy helpers (WO-04).
 * Anchored to original fictional campus and district vendors with transparent
 * in-game Campus Credits pricing, stamina recovery, and temporary sprint buffs.
 * Zero real-world brands, zero real-money purchases, zero DOM/Three.js imports.
 */

export type FoodStallId = "stall_naveed_canteen" | "stall_mehr_bazaar_chai";

export type FoodMenuItemId =
  | "zeera_biscuit_refresh"
  | "doodh_patti_chai"
  | "fresh_lime_soda"
  | "samosa_plate"
  | "bun_kabab"
  | "aloo_paratha_roll";

export interface FoodStallDefinition {
  readonly id: FoodStallId;
  readonly vendorId: string;
  readonly proprietorName: string;
  readonly name: string;
  readonly districtId: "h12_campus_core" | "mehr_bazaar";
  readonly position: readonly [number, number];
  readonly interactionRadiusM: number;
  readonly description: string;
  readonly menuItemIds: readonly FoodMenuItemId[];
  readonly currency: "campus_credits";
  readonly realMoneyPurchase: false;
}

export interface FoodMenuItem {
  readonly id: FoodMenuItemId;
  readonly name: string;
  readonly category: "hot_drink" | "cold_drink" | "snack" | "meal";
  readonly priceCredits: number;
  readonly staminaRecovery: number;
  readonly buffLabel: string;
  readonly buffDurationSec: number;
  /** Temporary sprint stamina drain multiplier (< 1.0 means improved efficiency). */
  readonly sprintDrainMultiplier: number;
  readonly description: string;
  readonly availableAtStalls: readonly FoodStallId[];
  readonly currency: "campus_credits";
  readonly realMoneyPurchase: false;
}

export type FoodPurchaseFailureReason =
  | "unknown_item"
  | "insufficient_credits"
  | "invalid_balances";

export interface FoodPurchaseResult {
  readonly ok: boolean;
  readonly itemId: string;
  readonly priceCredits: number;
  readonly nextCredits: number;
  readonly nextStamina: number;
  readonly staminaDelta: number;
  readonly buffLabel?: string;
  readonly buffDurationSec?: number;
  readonly sprintDrainMultiplier?: number;
  readonly reason?: FoodPurchaseFailureReason;
}

export const FOOD_STALLS: readonly FoodStallDefinition[] = [
  {
    id: "stall_naveed_canteen",
    vendorId: "npc_naveed",
    proprietorName: "Naveed Ansari",
    name: "Chai & Courtyard Canteen",
    districtId: "h12_campus_core",
    position: [205.5, 324.5],
    interactionRadiusM: 4.5,
    description:
      "Shaded student courtyard canteen beside Knowledge Commons serving fresh doodh patti, bun kababs, and samosas for Campus Credits.",
    menuItemIds: [
      "zeera_biscuit_refresh",
      "doodh_patti_chai",
      "fresh_lime_soda",
      "samosa_plate",
      "bun_kabab",
      "aloo_paratha_roll",
    ],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
  {
    id: "stall_mehr_bazaar_chai",
    vendorId: "npc_mehr_chai_vendor",
    proprietorName: "Irfan Qadri",
    name: "Mehr Bazaar Chai Cart",
    districtId: "mehr_bazaar",
    position: [-16.0, 268.0],
    interactionRadiusM: 4.5,
    description:
      "Corner street chai cart in Mehr Bazaar offering quick hot tea, crisp samosas, and paratha rolls for commuters and workshop crews.",
    menuItemIds: [
      "zeera_biscuit_refresh",
      "doodh_patti_chai",
      "fresh_lime_soda",
      "samosa_plate",
      "aloo_paratha_roll",
    ],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
];

export const FOOD_MENU_ITEMS: readonly FoodMenuItem[] = [
  {
    id: "zeera_biscuit_refresh",
    name: "Zeera Biscuits & Mint Water",
    category: "snack",
    priceCredits: 15,
    staminaRecovery: 20,
    buffLabel: "Light Campus Refresh",
    buffDurationSec: 30,
    sprintDrainMultiplier: 0.9,
    description:
      "Warm cumin bakery biscuits paired with chilled mint water for a quick walk between lectures.",
    availableAtStalls: ["stall_naveed_canteen", "stall_mehr_bazaar_chai"],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
  {
    id: "doodh_patti_chai",
    name: "Doodh Patti Chai",
    category: "hot_drink",
    priceCredits: 20,
    staminaRecovery: 25,
    buffLabel: "Warm Chai Focus",
    buffDurationSec: 45,
    sprintDrainMultiplier: 0.85,
    description:
      "Slow-simmered cardamom milk tea poured fresh from the kettle. Restores 25 stamina and trims sprint drain for 45 seconds.",
    availableAtStalls: ["stall_naveed_canteen", "stall_mehr_bazaar_chai"],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
  {
    id: "fresh_lime_soda",
    name: "Fresh Lime Soda",
    category: "cold_drink",
    priceCredits: 25,
    staminaRecovery: 30,
    buffLabel: "Citrus Hydration",
    buffDurationSec: 60,
    sprintDrainMultiplier: 0.82,
    description:
      "Cold sparkling lime with a pinch of black salt. Restores 30 stamina and keeps your stride steady for 60 seconds.",
    availableAtStalls: ["stall_naveed_canteen", "stall_mehr_bazaar_chai"],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
  {
    id: "samosa_plate",
    name: "Crisp Samosa Plate (2 pcs)",
    category: "snack",
    priceCredits: 30,
    staminaRecovery: 35,
    buffLabel: "Courtyard Snack Boost",
    buffDurationSec: 50,
    sprintDrainMultiplier: 0.86,
    description:
      "Two spiced potato samosas served with mint and tamarind chutney. Restores 35 stamina with a 50-second efficiency boost.",
    availableAtStalls: ["stall_naveed_canteen", "stall_mehr_bazaar_chai"],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
  {
    id: "bun_kabab",
    name: "Toasted Bun Kabab",
    category: "meal",
    priceCredits: 55,
    staminaRecovery: 55,
    buffLabel: "Hearty Meal Pace",
    buffDurationSec: 75,
    sprintDrainMultiplier: 0.8,
    description:
      "Griddled lentil and herb patty on a toasted bun with crisp onions and green chutney. Restores 55 stamina and lowers sprint drain for 75 seconds.",
    availableAtStalls: ["stall_naveed_canteen"],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
  {
    id: "aloo_paratha_roll",
    name: "Aloo Paratha Roll",
    category: "meal",
    priceCredits: 65,
    staminaRecovery: 65,
    buffLabel: "Sustained Stamina",
    buffDurationSec: 90,
    sprintDrainMultiplier: 0.75,
    description:
      "Flaky whole-wheat paratha wrapped around seasoned potato masala and yogurt raita. Restores 65 stamina with a 90-second sprint efficiency buff.",
    availableAtStalls: ["stall_naveed_canteen", "stall_mehr_bazaar_chai"],
    currency: "campus_credits",
    realMoneyPurchase: false,
  },
];

const MENU_BY_ID: ReadonlyMap<string, FoodMenuItem> = new Map(
  FOOD_MENU_ITEMS.map((item) => [item.id, item])
);

const STALL_BY_ID: ReadonlyMap<string, FoodStallDefinition> = new Map(
  FOOD_STALLS.map((stall) => [stall.id, stall])
);

export function getMenuItemById(itemId: string): FoodMenuItem | undefined {
  return MENU_BY_ID.get(itemId);
}

export function getFoodStallById(stallId: string): FoodStallDefinition | undefined {
  return STALL_BY_ID.get(stallId);
}

export function getMenuForStall(stallId: FoodStallId): readonly FoodMenuItem[] {
  const stall = STALL_BY_ID.get(stallId);
  if (!stall) return [];
  return stall.menuItemIds
    .map((id) => MENU_BY_ID.get(id))
    .filter((item): item is FoodMenuItem => item !== undefined);
}

export function findNearestFoodStall(
  x: number,
  z: number,
  maxRangeM = Number.POSITIVE_INFINITY
): { readonly stall: FoodStallDefinition; readonly distanceM: number } | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  let best: { stall: FoodStallDefinition; distanceM: number } | null = null;
  for (const stall of FOOD_STALLS) {
    const distanceM = Math.hypot(x - stall.position[0], z - stall.position[1]);
    if (distanceM <= maxRangeM && (!best || distanceM < best.distanceM)) {
      best = { stall, distanceM };
    }
  }
  return best;
}

/**
 * Pure Campus Credits food stall purchase reducer.
 * Deducts exact credits, clamps recovered stamina to [0, maxStamina], and
 * returns buff metadata without mutating external state.
 */
export function purchaseMenuItem(
  itemId: string,
  currentCredits: number,
  currentStamina: number,
  maxStamina = 100
): FoodPurchaseResult {
  const item = MENU_BY_ID.get(itemId);
  const finiteBalances =
    Number.isFinite(currentCredits) &&
    currentCredits >= 0 &&
    Number.isFinite(currentStamina) &&
    Number.isFinite(maxStamina) &&
    maxStamina > 0;

  if (!finiteBalances) {
    return {
      ok: false,
      itemId,
      priceCredits: item?.priceCredits ?? 0,
      nextCredits: Number.isFinite(currentCredits) ? currentCredits : 0,
      nextStamina: Number.isFinite(currentStamina) ? currentStamina : 0,
      staminaDelta: 0,
      reason: "invalid_balances",
    };
  }

  const cleanCredits = Math.floor(currentCredits);
  const clampedStartStamina = Math.max(0, Math.min(maxStamina, currentStamina));

  if (!item) {
    return {
      ok: false,
      itemId,
      priceCredits: 0,
      nextCredits: cleanCredits,
      nextStamina: clampedStartStamina,
      staminaDelta: 0,
      reason: "unknown_item",
    };
  }

  if (cleanCredits < item.priceCredits) {
    return {
      ok: false,
      itemId: item.id,
      priceCredits: item.priceCredits,
      nextCredits: cleanCredits,
      nextStamina: clampedStartStamina,
      staminaDelta: 0,
      reason: "insufficient_credits",
    };
  }

  const nextCredits = cleanCredits - item.priceCredits;
  const nextStamina = Math.min(maxStamina, clampedStartStamina + item.staminaRecovery);
  const staminaDelta = nextStamina - clampedStartStamina;

  return {
    ok: true,
    itemId: item.id,
    priceCredits: item.priceCredits,
    nextCredits,
    nextStamina,
    staminaDelta,
    buffLabel: item.buffLabel,
    buffDurationSec: item.buffDurationSec,
    sprintDrainMultiplier: item.sprintDrainMultiplier,
  };
}

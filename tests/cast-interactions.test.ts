import { describe, expect, it } from "vitest";
import {
  getH12World,
  MISSION_CATALOG,
  NpcModelKeySchema,
  STORY_NPCS,
  StoryNpcSchema,
  type WorldBuilding,
} from "@h12/content";
import { ACTION_ARENA_BOUNDS } from "@h12/gameplay";

type Point2D = readonly [number, number];

function cross2D(o: Point2D, a: Point2D, b: Point2D): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function computeConvexHull(points: readonly Point2D[]): Point2D[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross2D(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross2D(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function isPointInPolygon(x: number, z: number, poly: readonly Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isInsideBuildingCollider(x: number, z: number, building: WorldBuilding): boolean {
  if (isPointInPolygon(x, z, building.footprint)) {
    return true;
  }
  // Mirror PhysicsWorld.ts: convexHull for <= 24 vertices, OBB cuboid fallback for > 24 vertices
  if (building.footprint.length >= 3 && building.footprint.length <= 24) {
    const hull = computeConvexHull(building.footprint);
    if (isPointInPolygon(x, z, hull)) {
      return true;
    }
  } else {
    const halfW = Math.max(2.0, (building.bbox.maxX - building.bbox.minX) * 0.48);
    const halfD = Math.max(2.0, (building.bbox.maxZ - building.bbox.minZ) * 0.48);
    if (
      Math.abs(x - building.centroid[0]) <= halfW &&
      Math.abs(z - building.centroid[1]) <= halfD
    ) {
      return true;
    }
  }
  return false;
}

const REAL_PUBLIC_ANCHORS = [
  "Knowledge Commons Plaza",
  "Naveed's Chai & Courtyard Canteen",
  "Civic Hall",
  "Athletics Sports Lawn",
  "Mehr Bazaar Connector",
  "Concordia West Pavilion",
  "South Ring Quarry Arena",
] as const;

describe("Reachable 8-character adult cast, facing, directions, and language honesty (T025..T028)", () => {
  it("T025: validates all 8 STORY_NPCS have unique IDs/names, age >= 18, valid modelKey, and unobstructed in-bounds H-12 footing", () => {
    const world = getH12World();
    expect(STORY_NPCS).toHaveLength(8);

    const ids = STORY_NPCS.map((npc) => npc.id);
    const names = STORY_NPCS.map((npc) => npc.name);
    const firstNames = STORY_NPCS.map((npc) => npc.name.split(" ")[0]);

    expect(new Set(ids).size).toBe(8);
    expect(new Set(names).size).toBe(8);
    expect(new Set(firstNames).size).toBe(8);

    for (const npc of STORY_NPCS) {
      expect(npc.age).toBeGreaterThanOrEqual(18);
      expect(NpcModelKeySchema.safeParse(npc.modelKey).success).toBe(true);

      const [x, y, z] = npc.position;
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      expect(Number.isFinite(npc.yawRad)).toBe(true);

      expect(x).toBeGreaterThanOrEqual(world.boundsLocalMeters.minX);
      expect(x).toBeLessThanOrEqual(world.boundsLocalMeters.maxX);
      expect(z).toBeGreaterThanOrEqual(world.boundsLocalMeters.minZ);
      expect(z).toBeLessThanOrEqual(world.boundsLocalMeters.maxZ);

      // Must NOT spawn inside any building footprint or Rapier building collider
      for (const building of world.buildings) {
        expect(
          isInsideBuildingCollider(x, z, building),
          `${npc.id} at [${x}, ${z}] must not overlap building "${building.name || building.id}"`
        ).toBe(false);
      }

      // Action District Isolation: only South Ring Quarry characters stand inside the arena bounds
      const inArena =
        x >= ACTION_ARENA_BOUNDS.minX &&
        x <= ACTION_ARENA_BOUNDS.maxX &&
        z >= ACTION_ARENA_BOUNDS.minZ &&
        z <= ACTION_ARENA_BOUNDS.maxZ;
      if (npc.district === "south_ring_quarry") {
        expect(inArena).toBe(true);
      } else {
        expect(inArena).toBe(false);
      }
    }

    // Adults-only invariant enforced by Zod schema
    expect(() => StoryNpcSchema.parse({ ...STORY_NPCS[0], age: 17 })).toThrow();
  });

  it("T026: orients Bilal (yawRad: 0.25) and all arrival-plaza cast members outward toward the public arrival plaza", () => {
    const world = getH12World();
    const [spawnX, , spawnZ] = world.spawnPoint;

    const bilal = STORY_NPCS.find((npc) => npc.id === "npc_bilal");
    expect(bilal).toBeDefined();
    expect(bilal!.position).toEqual([221.5, 0.0, 297.0]);
    expect(bilal!.yawRad).toBe(0.25);

    const plazaCastIds = ["npc_tariq", "npc_bilal", "npc_amina", "npc_naveed"] as const;
    for (const id of plazaCastIds) {
      const npc = STORY_NPCS.find((entry) => entry.id === id);
      expect(npc, `Missing plaza NPC ${id}`).toBeDefined();

      const [nx, , nz] = npc!.position;
      const toPlazaX = spawnX - nx;
      const toPlazaZ = spawnZ - nz;
      const dist = Math.hypot(toPlazaX, toPlazaZ);
      expect(dist).toBeGreaterThan(1);

      const fwdX = Math.sin(npc!.yawRad);
      const fwdZ = Math.cos(npc!.yawRad);
      const facingDot = (fwdX * toPlazaX + fwdZ * toPlazaZ) / dist;

      // Positive dot product > 0.85 confirms character faces cleanly into the open arrival plaza
      expect(
        facingDot,
        `${id} (yawRad=${npc!.yawRad}) should face outward into arrival plaza [${spawnX}, ${spawnZ}], got dot=${facingDot.toFixed(3)}`
      ).toBeGreaterThan(0.85);
    }
  });

  it("T027: verifies branching dialogue integrity, non-blocking decline paths, distinct voices, and zero em dashes", () => {
    const greetings = new Set<string>();
    const personalities = new Set<string>();
    const missionIds = new Set(MISSION_CATALOG.map((m) => m.id));

    for (const npc of STORY_NPCS) {
      greetings.add(npc.greeting);
      personalities.add(npc.personalityNotes);

      const nodes = npc.dialogueNodes ?? [];
      expect(nodes.length).toBeGreaterThanOrEqual(1);

      const nodeIds = new Set(nodes.map((node) => node.id));
      let hasDeclineChoice = false;
      let hasAnyChoice = false;

      for (const node of nodes) {
        expect(node.text).not.toContain("\u2014");
        if (node.urduDraftText) {
          expect(node.urduDraftText).not.toContain("\u2014");
        }
        for (const choice of node.choices ?? []) {
          hasAnyChoice = true;
          if (choice.nextNodeId) {
            expect(
              nodeIds.has(choice.nextNodeId),
              `${npc.id} choice "${choice.id}" points to missing node "${choice.nextNodeId}"`
            ).toBe(true);
          }
          if (choice.missionAction === "decline") {
            hasDeclineChoice = true;
          }
          expect(choice.label).not.toContain("\u2014");
          expect(choice.replyText).not.toContain("\u2014");
        }
      }

      expect(hasAnyChoice, `${npc.id} should offer interactive dialogue choices`).toBe(true);

      if (npc.missionId) {
        expect(missionIds.has(npc.missionId)).toBe(true);
        expect(
          hasDeclineChoice,
          `Mission-offering NPC ${npc.id} (${npc.missionId}) must include a non-blocking decline choice`
        ).toBe(true);
      }

      // Audit remaining user-facing copy for zero em dashes
      const copyToAudit = [
        npc.name,
        npc.role,
        npc.greeting,
        npc.directionsHint ?? "",
        ...npc.dialogueLines,
        npc.relationshipGreetings?.warm ?? "",
        npc.relationshipGreetings?.neutral ?? "",
        npc.relationshipGreetings?.cool ?? "",
      ];
      for (const text of copyToAudit) {
        expect(text).not.toContain("\u2014");
      }
    }

    // Distinct character voices
    expect(greetings.size).toBe(8);
    expect(personalities.size).toBe(8);
  });

  it("T028: verifies honest draft_pending_reviewer language tags and real public directionsHint anchors (backwards-compatible schema)", () => {
    const hints = new Set<string>();

    for (const npc of STORY_NPCS) {
      // Honest language status: every node carrying urduDraftText belongs to an NPC tagged draft_pending_reviewer
      const hasUrduDraft = (npc.dialogueNodes ?? []).some(
        (node) => typeof node.urduDraftText === "string" && node.urduDraftText.length > 0
      );
      if (hasUrduDraft) {
        expect(npc.languageReviewStatus).toBe("draft_pending_reviewer");
      }
      expect(npc.languageReviewStatus).not.toBe("reviewed");

      // Context-rich directionsHint pointing to real reachable public anchors (zero ghost destinations)
      expect(typeof npc.directionsHint).toBe("string");
      expect(npc.directionsHint!.length).toBeGreaterThan(25);
      expect(npc.directionsHint!).not.toContain("\u2014");
      hints.add(npc.directionsHint!);

      const matchedAnchors = REAL_PUBLIC_ANCHORS.filter((anchor) =>
        npc.directionsHint!.includes(anchor)
      );
      expect(
        matchedAnchors.length,
        `${npc.id} directionsHint must reference at least one real public H-12 anchor`
      ).toBeGreaterThanOrEqual(1);
    }

    expect(hints.size).toBe(8);

    // Schema backwards compatibility: omitting optional directionsHint still validates cleanly
    const withoutHint = { ...STORY_NPCS[0] };
    delete withoutHint.directionsHint;
    const parsedWithoutHint = StoryNpcSchema.safeParse(withoutHint);
    expect(parsedWithoutHint.success).toBe(true);
  });
});

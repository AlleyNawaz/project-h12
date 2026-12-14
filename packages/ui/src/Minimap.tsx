"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  FINITE_CAMPUS_BOUNDS,
  FINITE_CAMPUS_POLYGON,
  mapNormToWorld,
  resolveLandmarkQuery,
  UNVERIFIED_LOCATION_LABEL,
  VERIFIED_CAMPUS_LANDMARKS,
  worldToMapNorm,
  type H12WorldData,
  type LandmarkCategory,
  type LandmarkSearchResult,
  type VerifiedLandmark,
} from "@h12/content";
import { SHUTTLE_LOOP_STOPS } from "@h12/gameplay";

export type MapPoiFilterId =
  | "all"
  | "school"
  | "library"
  | "dining"
  | "shuttle"
  | "sports"
  | "health";

export type MapOrientationMode = "north_up" | "heading_up";

export interface MapPoiFilterOption {
  readonly id: MapPoiFilterId;
  readonly label: string;
}

export const MAP_POI_FILTER_OPTIONS: readonly MapPoiFilterOption[] = [
  { id: "all", label: "All" },
  { id: "school", label: "Schools" },
  { id: "library", label: "Library" },
  { id: "dining", label: "Dining" },
  { id: "shuttle", label: "Shuttle" },
  { id: "sports", label: "Sports" },
  { id: "health", label: "Health" },
];

export interface MinimapShuttlePosition {
  readonly id: string;
  readonly name: string;
  readonly position: readonly [number, number];
  readonly phase: string;
  readonly nextStopName: string;
}

export interface MinimapShuttleStop {
  readonly id: string;
  readonly name: string;
  readonly position: readonly [number, number];
}

export interface MinimapRouteGuidance {
  readonly destinationName: string;
  readonly targetPosition: readonly [number, number];
  readonly waypoints?: ReadonlyArray<readonly [number, number]>;
}

export interface MapLabelCandidate {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly priority: number;
  readonly width?: number;
  readonly height?: number;
}

export interface PlacedMapLabel {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly priority: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export interface MinimapProps {
  world: H12WorldData;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  objectivePos: [number, number, number] | null;
  vehicles: Array<{ id: string; name: string; x: number; z: number }>;
  traffic: Array<[number, number]>;
  size?: number;
  rangeMeters?: number;
  interactive?: boolean;
  onSelectLandmark?: (x: number, z: number, name: string) => void;
  showArenaZone?: boolean;
  arenaCheckpointPos?: [number, number, number] | null;
  shuttlePositions?: ReadonlyArray<MinimapShuttlePosition>;
  shuttleStops?: ReadonlyArray<MinimapShuttleStop>;
  routeGuidance?: MinimapRouteGuidance | null;
  onSetRouteGuidance?: (landmarkId: string | null) => void;
  onTravelToArcade?: () => void;
  reducedMotion?: boolean;
}

const MIN_MAP_ZOOM = 1.0;
const MAX_MAP_ZOOM = 3.0;
const ZOOM_STEP = 0.5;
const LABEL_PADDING_PX = 2;

const CATEGORY_PIN_COLORS: Record<LandmarkCategory, string> = {
  school: "#f3efe6",
  library: "#7cc8c4",
  auditorium: "#e6d5b8",
  dining: "#e0a44c",
  sports: "#7fc98c",
  health: "#ef8d7a",
  civic: "#d8c7a0",
};

const CATEGORY_LABELS: Record<LandmarkCategory, string> = {
  school: "School",
  library: "Library",
  auditorium: "Auditorium",
  dining: "Dining",
  sports: "Sports",
  health: "Health",
  civic: "Civic",
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rotate2D(dx: number, dy: number, angleRad: number): [number, number] {
  if (angleRad === 0) return [dx, dy];
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return [dx * c - dy * s, dx * s + dy * c];
}

function estimateLabelWidth(text: string): number {
  return Math.max(30, Math.ceil(text.length * 6.5 + 12));
}

/**
 * Pure deterministic greedy label placement with axis-aligned bounding box collision avoidance (M13-T03).
 * Sorts candidates by `(priority asc, id asc)` and evaluates overlaps in zoomed screen space so
 * lower-priority colliding labels hide cleanly at low zoom and appear as zoom increases.
 */
export function layoutMapLabels(
  items: ReadonlyArray<MapLabelCandidate>,
  zoom = 1
): PlacedMapLabel[] {
  const safeZoom = Number.isFinite(zoom) ? Math.max(0.5, zoom) : 1;

  const sorted = [...items]
    .filter(
      (item) =>
        item.text.trim().length > 0 && Number.isFinite(item.x) && Number.isFinite(item.y)
    )
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });

  const placed: PlacedMapLabel[] = [];

  for (const item of sorted) {
    const width =
      typeof item.width === "number" && Number.isFinite(item.width) && item.width > 0
        ? item.width
        : estimateLabelWidth(item.text);
    const height =
      typeof item.height === "number" && Number.isFinite(item.height) && item.height > 0
        ? item.height
        : 16;

    const sx = item.x * safeZoom;
    const sy = item.y * safeZoom;
    const minX = sx + 6 - LABEL_PADDING_PX;
    const minY = sy - height * 0.5 - LABEL_PADDING_PX;
    const maxX = sx + 6 + width + LABEL_PADDING_PX;
    const maxY = sy + height * 0.5 + LABEL_PADDING_PX;

    let collides = false;
    for (const existing of placed) {
      const disjoint =
        maxX <= existing.minX ||
        minX >= existing.maxX ||
        maxY <= existing.minY ||
        minY >= existing.maxY;
      if (!disjoint) {
        collides = true;
        break;
      }
    }

    if (!collides) {
      placed.push({
        id: item.id,
        text: item.text,
        x: item.x,
        y: item.y,
        priority: item.priority,
        minX,
        minY,
        maxX,
        maxY,
        width,
        height,
      });
    }
  }

  return placed;
}

/**
 * Pure helper filtering verified NUST campus landmarks for map POI filter pills (M13-T02).
 */
export function filterMapLandmarksByCategory(
  filter: MapPoiFilterId,
  landmarks: ReadonlyArray<VerifiedLandmark> = VERIFIED_CAMPUS_LANDMARKS
): VerifiedLandmark[] {
  if (filter === "all") {
    return [...landmarks];
  }
  if (filter === "shuttle") {
    return [];
  }
  return landmarks.filter((lm) => lm.category === filter);
}

export function Minimap({
  world,
  playerX,
  playerZ,
  playerYaw,
  objectivePos,
  vehicles,
  traffic,
  size = 176,
  rangeMeters = 240,
  interactive = false,
  onSelectLandmark,
  arenaCheckpointPos = null,
  shuttlePositions = [],
  shuttleStops,
  routeGuidance = null,
  onSetRouteGuidance,
  onTravelToArcade,
  reducedMotion = false,
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    startPanU: number;
    startPanV: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    startPanU: 0,
    startPanV: 0,
    moved: false,
  });

  const [zoom, setZoom] = useState<number>(1.0);
  const [panNorm, setPanNorm] = useState<{ u: number; v: number }>({ u: 0, v: 0 });
  const [orientation, setOrientation] = useState<MapOrientationMode>("north_up");
  const [activeFilter, setActiveFilter] = useState<MapPoiFilterId>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [focusedLandmarkId, setFocusedLandmarkId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const motionClass = reducedMotion ? "transition-none" : "transition";

  const resolvedShuttleStops: ReadonlyArray<MinimapShuttleStop> = useMemo(() => {
    if (shuttleStops !== undefined) {
      return shuttleStops;
    }
    return SHUTTLE_LOOP_STOPS.map((stop) => ({
      id: stop.id,
      name: stop.name,
      position: stop.position,
    }));
  }, [shuttleStops]);

  const searchResult: LandmarkSearchResult | null = useMemo(() => {
    if (!interactive || searchQuery.trim().length === 0) return null;
    return resolveLandmarkQuery(searchQuery);
  }, [interactive, searchQuery]);

  const visibleLandmarks = useMemo(
    () => filterMapLandmarksByCategory(activeFilter, VERIFIED_CAMPUS_LANDMARKS),
    [activeFilter]
  );

  const focusedLandmark = useMemo(() => {
    if (!focusedLandmarkId) return null;
    return VERIFIED_CAMPUS_LANDMARKS.find((lm) => lm.id === focusedLandmarkId) ?? null;
  }, [focusedLandmarkId]);

  const effectiveZoom = interactive ? zoom : 1.0;
  const effectiveOrientation: MapOrientationMode = interactive ? orientation : "north_up";
  const maxPanOffset = Math.max(0, (effectiveZoom - 1) / (2 * effectiveZoom));

  const clampPan = (u: number, v: number, z: number): { u: number; v: number } => {
    const limit = Math.max(0, (z - 1) / (2 * z));
    return {
      u: clamp(u, -limit, limit),
      v: clamp(v, -limit, limit),
    };
  };

  const campusSpanM = FINITE_CAMPUS_BOUNDS.maxX - FINITE_CAMPUS_BOUNDS.minX;
  const rotationRad = effectiveOrientation === "heading_up" ? playerYaw : 0;

  const focusOnLandmark = (lm: VerifiedLandmark, nextZoom = 2.0) => {
    const targetZoom = clamp(nextZoom, MIN_MAP_ZOOM, MAX_MAP_ZOOM);
    const norm = worldToMapNorm(lm.position[0], lm.position[2], FINITE_CAMPUS_BOUNDS);
    setZoom(targetZoom);
    setPanNorm(clampPan(norm.u - 0.5, norm.v - 0.5, targetZoom));
    setFocusedLandmarkId(lm.id);
  };

  const handleZoomDelta = (delta: number) => {
    setZoom((prev) => {
      const next = clamp(Number((prev + delta).toFixed(2)), MIN_MAP_ZOOM, MAX_MAP_ZOOM);
      setPanNorm((p) => clampPan(p.u, p.v, next));
      return next;
    });
  };

  const handleResetView = () => {
    setZoom(1.0);
    setPanNorm({ u: 0, v: 0 });
    setFocusedLandmarkId(null);
  };

  const handleNudgePan = (du: number, dv: number) => {
    const step = 0.12 / Math.max(1, effectiveZoom);
    const [rdu, rdv] = rotate2D(du * step, dv * step, -rotationRad);
    setPanNorm((prev) => clampPan(prev.u + rdu, prev.v + rdv, effectiveZoom));
  };

  const routeDistanceM = useMemo(() => {
    if (!routeGuidance) return null;
    return Math.round(
      Math.hypot(
        routeGuidance.targetPosition[0] - playerX,
        routeGuidance.targetPosition[1] - playerZ
      )
    );
  }, [routeGuidance, playerX, playerZ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const playerNorm = worldToMapNorm(playerX, playerZ, FINITE_CAMPUS_BOUNDS);
    const centerU = interactive ? 0.5 + panNorm.u : playerNorm.u;
    const centerV = interactive ? 0.5 + panNorm.v : playerNorm.v;
    const viewZoom = interactive ? effectiveZoom : campusSpanM / Math.max(1, rangeMeters * 2);
    const pixelsPerMeter = (size * viewZoom) / campusSpanM;

    const toPx = (wx: number, wz: number): [number, number] => {
      const norm = worldToMapNorm(wx, wz, FINITE_CAMPUS_BOUNDS);
      const dx = (norm.u - centerU) * size;
      const dy = (norm.v - centerV) * size;
      const [rx, ry] = rotate2D(dx, dy, rotationRad);
      return [size * 0.5 + rx * viewZoom, size * 0.5 + ry * viewZoom];
    };

    const toBase1x = (wx: number, wz: number): [number, number] => {
      const norm = worldToMapNorm(wx, wz, FINITE_CAMPUS_BOUNDS);
      const dx = (norm.u - centerU) * size;
      const dy = (norm.v - centerV) * size;
      return rotate2D(dx, dy, rotationRad);
    };

    // Outer background outside finite campus perimeter
    ctx.fillStyle = "#111512";
    ctx.fillRect(0, 0, size, size);

    // Finite Sector H-12 campus polygon interior fill (M13-T01)
    ctx.save();
    ctx.beginPath();
    FINITE_CAMPUS_POLYGON.forEach(([x, z], idx) => {
      const [px, py] = toPx(x, z);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = "#171c18";
    ctx.fill();
    ctx.restore();

    // Green zones & sports pitches
    ctx.fillStyle = "#263626";
    for (const g of world.greenZones) {
      ctx.beginPath();
      g.polygon.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = "#2c4930";
    for (const p of world.sportsPitches) {
      ctx.beginPath();
      p.polygon.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Water bodies
    ctx.fillStyle = "#24546b";
    for (const w of world.waterBodies) {
      ctx.beginPath();
      w.polygon.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Footways
    ctx.strokeStyle = "rgba(182, 175, 160, 0.25)";
    ctx.lineWidth = Math.max(1, 2.2 * pixelsPerMeter);
    for (const fw of world.footways) {
      ctx.beginPath();
      fw.points.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Campus roads
    ctx.strokeStyle = "#5a6063";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const r of world.roads) {
      ctx.lineWidth = Math.max(1.5, r.width * pixelsPerMeter);
      ctx.beginPath();
      r.points.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Public campus buildings
    ctx.fillStyle = "#3b403c";
    ctx.strokeStyle = "rgba(225, 218, 204, 0.35)";
    ctx.lineWidth = 0.8;
    for (const b of world.buildings) {
      ctx.beginPath();
      b.footprint.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Finite Sector H-12 campus polygon perimeter border (M13-T01)
    ctx.save();
    ctx.beginPath();
    FINITE_CAMPUS_POLYGON.forEach(([x, z], idx) => {
      const [px, py] = toPx(x, z);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = "rgba(166, 208, 162, 0.72)";
    ctx.lineWidth = interactive ? 2 : 1.5;
    ctx.setLineDash([7, 4]);
    ctx.stroke();
    ctx.restore();

    // Electric shuttle stops (crisp emerald stop markers)
    const showShuttleLayer = !interactive || activeFilter === "all" || activeFilter === "shuttle";
    if (showShuttleLayer && resolvedShuttleStops.length > 0) {
      for (const stop of resolvedShuttleStops) {
        const [sx, sy] = toPx(stop.position[0], stop.position[1]);
        if (sx < -16 || sx > size + 16 || sy < -16 || sy > size + 16) continue;
        ctx.save();
        ctx.fillStyle = "#12261b";
        ctx.strokeStyle = "#48b87d";
        ctx.lineWidth = activeFilter === "shuttle" ? 2 : 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, activeFilter === "shuttle" ? 5 : interactive ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#a8f0c8";
        ctx.beginPath();
        ctx.arc(sx, sy, activeFilter === "shuttle" ? 2.1 : 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Autonomous traffic dots
    ctx.fillStyle = "rgba(205, 212, 218, 0.65)";
    for (const [tx, tz] of traffic) {
      const [px, py] = toPx(tx, tz);
      if (px < -8 || px > size + 8 || py < -8 || py > size + 8) continue;
      ctx.beginPath();
      ctx.arc(px, py, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drivable vehicle pins
    ctx.fillStyle = "#91c2a2";
    for (const v of vehicles) {
      const [px, py] = toPx(v.x, v.z);
      if (px < -8 || px > size + 8 || py < -8 || py > size + 8) continue;
      ctx.fillRect(px - 2.5, py - 2.5, 5, 5);
    }

    // Live electric shuttle markers
    if (showShuttleLayer && shuttlePositions.length > 0) {
      for (const shuttle of shuttlePositions) {
        const [sx, sy] = toPx(shuttle.position[0], shuttle.position[1]);
        if (sx < -18 || sx > size + 18 || sy < -18 || sy > size + 18) continue;
        const w = interactive ? 11 : 8;
        const h = interactive ? 7 : 5;
        ctx.save();
        ctx.fillStyle = "#26a664";
        ctx.strokeStyle = "#e8fff2";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(sx - w * 0.5, sy - h * 0.5, w, h, 2.5);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Route guidance dashed emerald/gold polyline (M13-T04)
    if (routeGuidance) {
      const routePoints: Array<readonly [number, number]> = [
        [playerX, playerZ],
        ...(routeGuidance.waypoints ?? []),
        routeGuidance.targetPosition,
      ];
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Soft dark backing stroke for contrast over roads and buildings
      ctx.strokeStyle = "rgba(15, 20, 17, 0.85)";
      ctx.lineWidth = interactive ? 5 : 3.5;
      ctx.beginPath();
      routePoints.forEach(([rx, rz], idx) => {
        const [px, py] = toPx(rx, rz);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      // Primary emerald-gold dashed route line
      ctx.strokeStyle = "#5ee09b";
      ctx.lineWidth = interactive ? 2.6 : 2.0;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      routePoints.forEach(([rx, rz], idx) => {
        const [px, py] = toPx(rx, rz);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      // Destination marker ring
      const [destX, destY] = toPx(
        routeGuidance.targetPosition[0],
        routeGuidance.targetPosition[1]
      );
      const clampedDestX = clamp(destX, 10, size - 10);
      const clampedDestY = clamp(destY, 10, size - 10);
      ctx.setLineDash([]);
      ctx.strokeStyle = "#f2be6b";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(clampedDestX, clampedDestY, interactive ? 8 : 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#5ee09b";
      ctx.beginPath();
      ctx.arc(clampedDestX, clampedDestY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Verified public NUST landmarks with deterministic collision-free labels (M13-T01, M13-T03)
    const matchedSearchId =
      searchResult && searchResult.status === "found" ? searchResult.landmark.id : null;
    const ambiguousCandidateIds = new Set(
      searchResult && searchResult.status === "ambiguous"
        ? searchResult.candidateLandmarks.map((c) => c.id)
        : []
    );

    if (interactive) {
      const labelCandidates: MapLabelCandidate[] = [];
      const screenCoordsById = new Map<string, [number, number]>();

      for (const lm of visibleLandmarks) {
        const [px, py] = toPx(lm.position[0], lm.position[2]);
        const isHighlighted =
          lm.id === focusedLandmarkId ||
          lm.id === matchedSearchId ||
          ambiguousCandidateIds.has(lm.id);

        if (px >= -20 && px <= size + 20 && py >= -20 && py <= size + 20) {
          ctx.save();
          ctx.fillStyle = isHighlighted ? "#f2be6b" : CATEGORY_PIN_COLORS[lm.category];
          ctx.strokeStyle = "#141614";
          ctx.lineWidth = isHighlighted ? 1.8 : 1.1;
          ctx.beginPath();
          ctx.arc(px, py, isHighlighted ? 5.2 : 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (isHighlighted) {
            ctx.strokeStyle = "rgba(242, 190, 107, 0.85)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(px, py, 9, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();

          screenCoordsById.set(lm.id, [px, py]);
          const [baseX, baseY] = toBase1x(lm.position[0], lm.position[2]);
          const labelText = lm.shortName.slice(0, 22);
          ctx.font = isHighlighted ? "bold 11px sans-serif" : "11px sans-serif";
          const measuredWidth = Math.ceil(ctx.measureText(labelText).width + 10);

          labelCandidates.push({
            id: lm.id,
            text: labelText,
            x: baseX,
            y: baseY,
            priority: isHighlighted ? 0 : lm.priority,
            width: measuredWidth,
            height: 16,
          });
        }
      }

      // Include shuttle stop labels when Shuttle filter is selected or zoomed in >= 1.5x
      if (
        (activeFilter === "shuttle" || effectiveZoom >= 1.5) &&
        showShuttleLayer &&
        resolvedShuttleStops.length > 0
      ) {
        for (const stop of resolvedShuttleStops) {
          const [px, py] = toPx(stop.position[0], stop.position[1]);
          if (px < -20 || px > size + 20 || py < -20 || py > size + 20) continue;
          const stopKey = `shuttle_${stop.id}`;
          screenCoordsById.set(stopKey, [px, py]);
          const [baseX, baseY] = toBase1x(stop.position[0], stop.position[1]);
          const labelText = stop.name.replace(/\s+Stop$/, "");
          ctx.font = "10px monospace";
          const measuredWidth = Math.ceil(ctx.measureText(labelText).width + 10);
          labelCandidates.push({
            id: stopKey,
            text: labelText,
            x: baseX,
            y: baseY,
            priority: activeFilter === "shuttle" ? 1 : 3,
            width: measuredWidth,
            height: 15,
          });
        }
      }

      const placedLabels = layoutMapLabels(labelCandidates, effectiveZoom);
      for (const placed of placedLabels) {
        const pos = screenCoordsById.get(placed.id);
        if (!pos) continue;
        const [px, py] = pos;
        const isShuttleLabel = placed.id.startsWith("shuttle_");
        const isHighlighted = placed.priority === 0;

        ctx.save();
        ctx.font = isShuttleLabel
          ? "10px monospace"
          : isHighlighted
            ? "bold 11px sans-serif"
            : "11px sans-serif";
        const boxX = clamp(px + 6, 4, size - placed.width - 4);
        const boxY = clamp(py - placed.height * 0.5, 4, size - placed.height - 4);

        ctx.fillStyle = isShuttleLabel
          ? "rgba(14, 30, 22, 0.9)"
          : isHighlighted
            ? "rgba(38, 30, 17, 0.94)"
            : "rgba(18, 21, 18, 0.86)";
        ctx.fillRect(boxX, boxY, placed.width, placed.height);

        if (isShuttleLabel || isHighlighted) {
          ctx.strokeStyle = isShuttleLabel
            ? "rgba(72, 184, 125, 0.75)"
            : "rgba(242, 190, 107, 0.85)";
          ctx.lineWidth = 1;
          ctx.strokeRect(boxX, boxY, placed.width, placed.height);
        }

        ctx.fillStyle = isShuttleLabel
          ? "#a8f0c8"
          : isHighlighted
            ? "#f7d493"
            : "#f3efe6";
        ctx.fillText(placed.text, boxX + 5, boxY + placed.height - 4.5);
        ctx.restore();
      }
    } else {
      // Compact minimap: subtle dots for priority-1 verified landmarks inside view
      for (const lm of VERIFIED_CAMPUS_LANDMARKS) {
        if (lm.priority !== 1) continue;
        const [px, py] = toPx(lm.position[0], lm.position[2]);
        if (px < 4 || px > size - 4 || py < 4 || py > size - 4) continue;
        ctx.fillStyle = "rgba(243, 239, 230, 0.65)";
        ctx.beginPath();
        ctx.arc(px, py, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Active mission objective marker
    if (objectivePos) {
      const [ox, oy] = toPx(objectivePos[0], objectivePos[2]);
      const clampedX = clamp(ox, 8, size - 8);
      const clampedY = clamp(oy, 8, size - 8);
      ctx.strokeStyle = "#d4923a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(clampedX, clampedY, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#d4923a";
      ctx.beginPath();
      ctx.arc(clampedX, clampedY, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active arena checkpoint diamond marker only when visible near current viewport (disconnected off-campus arcade)
    if (arenaCheckpointPos) {
      const [rawCx, rawCy] = toPx(arenaCheckpointPos[0], arenaCheckpointPos[2]);
      const withinViewport =
        rawCx >= -24 && rawCx <= size + 24 && rawCy >= -24 && rawCy <= size + 24;
      if (withinViewport) {
        const cpx = clamp(rawCx, 10, size - 10);
        const cpy = clamp(rawCy, 10, size - 10);
        const outerR = interactive ? 8 : 6;
        const innerR = interactive ? 3.5 : 2.5;
        ctx.save();
        ctx.translate(cpx, cpy);
        ctx.strokeStyle = "#f5bd58";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -outerR);
        ctx.lineTo(outerR, 0);
        ctx.lineTo(0, outerR);
        ctx.lineTo(-outerR, 0);
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = "#ffe0a3";
        ctx.beginPath();
        ctx.moveTo(0, -innerR);
        ctx.lineTo(innerR, 0);
        ctx.lineTo(0, innerR);
        ctx.lineTo(-innerR, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Player heading cone + marker
    const [ppx, ppy] = toPx(playerX, playerZ);
    if (ppx >= -16 && ppx <= size + 16 && ppy >= -16 && ppy <= size + 16) {
      ctx.save();
      ctx.translate(ppx, ppy);
      const coneRot = effectiveOrientation === "heading_up" ? 0 : -playerYaw;
      ctx.rotate(coneRot);
      ctx.fillStyle = "rgba(243, 239, 230, 0.28)";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-9, -18);
      ctx.lineTo(9, -18);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = "#f3efe6";
      ctx.beginPath();
      ctx.arc(ppx, ppy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#141614";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Compass North badge & OSM attribution micro-label
    ctx.save();
    const compassX = size - 16;
    const compassY = 16;
    ctx.fillStyle = "rgba(18, 21, 18, 0.86)";
    ctx.beginPath();
    ctx.arc(compassX, compassY, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(243, 239, 230, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.translate(compassX, compassY);
    ctx.rotate(rotationRad);
    ctx.fillStyle = "#f2be6b";
    ctx.font = "bold 9px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", 0, 0.5);
    ctx.restore();

    ctx.font = "9px sans-serif";
    ctx.fillStyle = "rgba(243, 239, 230, 0.62)";
    ctx.fillText("© OSM", 6, size - 6);
  }, [
    world,
    playerX,
    playerZ,
    playerYaw,
    objectivePos,
    vehicles,
    traffic,
    size,
    rangeMeters,
    interactive,
    arenaCheckpointPos,
    shuttlePositions,
    resolvedShuttleStops,
    routeGuidance,
    effectiveZoom,
    panNorm,
    effectiveOrientation,
    rotationRad,
    visibleLandmarks,
    activeFilter,
    focusedLandmarkId,
    searchResult,
    campusSpanM,
  ]);

  const unprojectCanvasClick = (clientX: number, clientY: number, rect: DOMRect): [number, number] => {
    const clickX = ((clientX - rect.left) / rect.width) * size;
    const clickY = ((clientY - rect.top) / rect.height) * size;
    const rx = (clickX - size * 0.5) / effectiveZoom;
    const ry = (clickY - size * 0.5) / effectiveZoom;
    const [dx, dy] = rotate2D(rx, ry, -rotationRad);
    const u = 0.5 + panNorm.u + dx / size;
    const v = 0.5 + panNorm.v + dy / size;
    return mapNormToWorld(u, v, FINITE_CAMPUS_BOUNDS);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanU: panNorm.u,
      startPanV: panNorm.v,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !dragStateRef.current.active) return;
    const dxPx = e.clientX - dragStateRef.current.startClientX;
    const dyPx = e.clientY - dragStateRef.current.startClientY;
    if (!dragStateRef.current.moved && Math.hypot(dxPx, dyPx) > 5) {
      dragStateRef.current.moved = true;
      setIsDragging(true);
    }
    if (!dragStateRef.current.moved || effectiveZoom <= 1.0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = size / Math.max(1, rect.width);
    const scaleY = size / Math.max(1, rect.height);
    const deltaU = (-dxPx * scaleX) / (size * effectiveZoom);
    const deltaV = (-dyPx * scaleY) / (size * effectiveZoom);
    const [rdu, rdv] = rotate2D(deltaU, deltaV, -rotationRad);
    setPanNorm(
      clampPan(
        dragStateRef.current.startPanU + rdu,
        dragStateRef.current.startPanV + rdv,
        effectiveZoom
      )
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !dragStateRef.current.active) return;
    const wasMoved = dragStateRef.current.moved;
    dragStateRef.current.active = false;
    setIsDragging(false);
    if (dragStateRef.current.pointerId !== null) {
      try {
        e.currentTarget.releasePointerCapture(dragStateRef.current.pointerId);
      } catch {
        // Ignore if capture was already released
      }
      dragStateRef.current.pointerId = null;
    }

    if (wasMoved) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const [worldX, worldZ] = unprojectCanvasClick(e.clientX, e.clientY, rect);

    const candidates = visibleLandmarks.length > 0 ? visibleLandmarks : VERIFIED_CAMPUS_LANDMARKS;
    let nearest: VerifiedLandmark | null = null;
    let bestD2 = Infinity;
    for (const lm of candidates) {
      const d2 = (lm.position[0] - worldX) ** 2 + (lm.position[2] - worldZ) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = lm;
      }
    }

    if (nearest) {
      if (focusedLandmarkId === nearest.id && onSelectLandmark) {
        onSelectLandmark(
          nearest.entrancePosition[0],
          nearest.entrancePosition[2],
          nearest.displayName
        );
      } else {
        setFocusedLandmarkId(nearest.id);
      }
    }
  };

  if (!interactive) {
    return (
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        aria-label="Sector H-12 Minimap"
        className="block rounded border border-[#f3efe6]/20"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div className="flex w-full flex-col gap-3">
      {/* Verified Landmark Search Bar (M13-T02, M12-T03) */}
      <div className="space-y-2">
        <label htmlFor="h12-map-landmark-search" className="sr-only">
          Search verified NUST H-12 landmarks
        </label>
        <div className="flex items-center gap-2">
          <input
            id="h12-map-landmark-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search verified NUST landmarks (e.g. SEECS, Central Library, SNS)..."
            className="min-h-[40px] w-full rounded border border-[#f3efe6]/25 bg-[#111411] px-3 py-2 text-xs text-[#f3efe6] placeholder:text-[#a8a397] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className={`min-h-[40px] shrink-0 cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs font-medium text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
            >
              Clear
            </button>
          )}
        </div>

        {/* Live Search Result: Found / Ambiguous Notice / Unverified Location */}
        {searchResult && searchResult.status === "found" && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#48b87d]/55 bg-[#132019] px-3 py-2 text-xs"
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-[#f3efe6]">
                {searchResult.landmark.displayName}{" "}
                <span className="font-mono text-[11px] text-[#9be4bc]">
                  [{searchResult.landmark.acronym}]
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#d4cec2]">
                {searchResult.landmark.description}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => focusOnLandmark(searchResult.landmark, 2.0)}
                className={`min-h-[34px] cursor-pointer rounded border border-[#f3efe6]/25 px-2.5 py-1 text-[11px] font-medium text-[#f3efe6] ${motionClass} hover:border-[#f2be6b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
              >
                Focus
              </button>
              {onSetRouteGuidance && (
                <button
                  type="button"
                  onClick={() => {
                    focusOnLandmark(searchResult.landmark, 2.0);
                    onSetRouteGuidance(searchResult.landmark.id);
                  }}
                  className={`min-h-[34px] cursor-pointer rounded border border-[#48b87d]/70 bg-[#193326] px-2.5 py-1 text-[11px] font-semibold text-[#b8f3d2] ${motionClass} hover:border-[#8be0b0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0]`}
                >
                  Set Route
                </button>
              )}
              {onSelectLandmark && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectLandmark(
                      searchResult.landmark.entrancePosition[0],
                      searchResult.landmark.entrancePosition[2],
                      searchResult.landmark.displayName
                    )
                  }
                  className={`min-h-[34px] cursor-pointer rounded bg-[#d4923a] px-2.5 py-1 text-[11px] font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
                >
                  Fast Travel
                </button>
              )}
            </div>
          </div>
        )}

        {searchResult && searchResult.status === "ambiguous" && (
          <div
            role="status"
            aria-live="polite"
            className="space-y-2 rounded border border-[#d4923a]/75 bg-[#292114] px-3 py-2.5 text-xs"
          >
            <p className="font-mono text-[11px] font-semibold text-[#f2be6b]">
              [AMBIGUOUS QUERY] {searchResult.reason}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {searchResult.candidateLandmarks.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  onClick={() => {
                    setSearchQuery(candidate.acronym);
                    focusOnLandmark(candidate, 2.0);
                  }}
                  className={`min-h-[34px] cursor-pointer rounded border border-[#d4923a]/65 bg-[#1b160d] px-2.5 py-1 text-[11px] font-medium text-[#f3efe6] ${motionClass} hover:border-[#f2be6b] hover:bg-[#2f2515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                >
                  <span className="font-mono font-semibold text-[#f2be6b]">
                    {candidate.acronym}
                  </span>{" "}
                  <span>
                    {candidate.shortName.toLowerCase() === candidate.acronym.toLowerCase()
                      ? candidate.displayName
                      : candidate.shortName}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {searchResult && searchResult.status === "not_found" && (
          <div
            role="status"
            aria-live="polite"
            className="rounded border border-[#df7857]/60 bg-[#241916] px-3 py-2 text-xs text-[#f5c8bc]"
          >
            <span className="font-mono font-semibold text-[#f5b9a8]">
              {UNVERIFIED_LOCATION_LABEL}
            </span>
            <span className="ml-1.5 text-[#e4ddd0]">
              No verified public NUST H-12 landmark matched &quot;{searchResult.query.trim()}&quot;.
            </span>
          </div>
        )}
      </div>

      {/* POI Category Filter Pills */}
      <div
        role="group"
        aria-label="Campus map landmark category filters"
        className="flex flex-wrap items-center gap-1.5"
      >
        {MAP_POI_FILTER_OPTIONS.map((option) => {
          const active = activeFilter === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveFilter(option.id)}
              className={`min-h-[32px] cursor-pointer rounded border px-2.5 py-1 text-[11px] font-medium ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
                active
                  ? option.id === "shuttle"
                    ? "border-[#48b87d] bg-[#1b3628] text-[#b8f3d2]"
                    : "border-[#d4923a] bg-[#d4923a] font-semibold text-[#141614]"
                  : "border-[#f3efe6]/20 bg-[#1a1e1a] text-[#e4ddd0] hover:border-[#f3efe6]/45"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {/* Zoom, Pan & Orientation Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#f3efe6]/15 bg-[#131613] px-2.5 py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Zoom out campus map"
            disabled={effectiveZoom <= MIN_MAP_ZOOM}
            onClick={() => handleZoomDelta(-ZOOM_STEP)}
            className={`min-h-[32px] min-w-[32px] cursor-pointer rounded border border-[#f3efe6]/25 bg-[#1c201c] px-2 py-1 font-mono text-xs font-semibold text-[#f3efe6] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-45`}
          >
            -
          </button>
          <span className="min-w-[42px] text-center font-mono text-[11px] text-[#f2be6b]">
            {effectiveZoom.toFixed(1)}x
          </span>
          <button
            type="button"
            aria-label="Zoom in campus map"
            disabled={effectiveZoom >= MAX_MAP_ZOOM}
            onClick={() => handleZoomDelta(ZOOM_STEP)}
            className={`min-h-[32px] min-w-[32px] cursor-pointer rounded border border-[#f3efe6]/25 bg-[#1c201c] px-2 py-1 font-mono text-xs font-semibold text-[#f3efe6] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-45`}
          >
            +
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className={`min-h-[32px] cursor-pointer rounded border border-[#f3efe6]/20 bg-[#1c201c] px-2.5 py-1 text-[11px] font-medium text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
          >
            Reset
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label="Pan campus map" className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Pan West"
              disabled={maxPanOffset === 0}
              onClick={() => handleNudgePan(-1, 0)}
              className={`min-h-[30px] min-w-[28px] cursor-pointer rounded border border-[#f3efe6]/20 bg-[#1c201c] px-1.5 font-mono text-[10px] text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-40`}
            >
              W
            </button>
            <button
              type="button"
              aria-label="Pan North"
              disabled={maxPanOffset === 0}
              onClick={() => handleNudgePan(0, -1)}
              className={`min-h-[30px] min-w-[28px] cursor-pointer rounded border border-[#f3efe6]/20 bg-[#1c201c] px-1.5 font-mono text-[10px] text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-40`}
            >
              N
            </button>
            <button
              type="button"
              aria-label="Pan South"
              disabled={maxPanOffset === 0}
              onClick={() => handleNudgePan(0, 1)}
              className={`min-h-[30px] min-w-[28px] cursor-pointer rounded border border-[#f3efe6]/20 bg-[#1c201c] px-1.5 font-mono text-[10px] text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-40`}
            >
              S
            </button>
            <button
              type="button"
              aria-label="Pan East"
              disabled={maxPanOffset === 0}
              onClick={() => handleNudgePan(1, 0)}
              className={`min-h-[30px] min-w-[28px] cursor-pointer rounded border border-[#f3efe6]/20 bg-[#1c201c] px-1.5 font-mono text-[10px] text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-40`}
            >
              E
            </button>
          </div>

          <button
            type="button"
            aria-pressed={orientation === "heading_up"}
            onClick={() =>
              setOrientation((prev) => (prev === "north_up" ? "heading_up" : "north_up"))
            }
            className={`min-h-[32px] cursor-pointer rounded border px-2.5 py-1 font-mono text-[11px] font-medium ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
              orientation === "heading_up"
                ? "border-[#48b87d] bg-[#193024] text-[#b8f3d2]"
                : "border-[#f3efe6]/25 bg-[#1c201c] text-[#f3efe6] hover:border-[#d4923a]"
            }`}
          >
            {orientation === "north_up" ? "North-Up" : "Heading-Up"}
          </button>
        </div>
      </div>

      {/* Active Route Guidance Summary Bar (M13-T04) */}
      {routeGuidance && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#48b87d]/60 bg-[#122219] px-3 py-2 text-xs">
          <div className="min-w-0">
            <span className="font-mono text-[10px] font-semibold uppercase text-[#7de4ac]">
              [ROUTE]
            </span>{" "}
            <span className="font-semibold text-[#f3efe6]">{routeGuidance.destinationName}</span>
            {routeDistanceM !== null && (
              <span className="ml-2 font-mono text-[11px] text-[#c7edd8]">{routeDistanceM} m</span>
            )}
          </div>
          {onSetRouteGuidance && (
            <button
              type="button"
              onClick={() => onSetRouteGuidance(null)}
              className={`min-h-[30px] cursor-pointer rounded border border-[#48b87d]/55 px-2.5 py-1 text-[11px] font-medium text-[#d5f8e5] ${motionClass} hover:border-[#f2be6b] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0]`}
            >
              Clear Route
            </button>
          )}
        </div>
      )}

      {/* Main Vector Map Canvas */}
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        aria-label="Interactive Sector H-12 Verified Campus Map"
        className={`mx-auto block h-auto max-w-full rounded border border-[#f3efe6]/20 shadow-lg ${
          isDragging ? "cursor-grabbing" : effectiveZoom > 1 ? "cursor-grab" : "cursor-pointer"
        }`}
        style={{ width: size, aspectRatio: "1 / 1", touchAction: "none" }}
      />

      {/* Focused Landmark Action Bar */}
      {focusedLandmark && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#f2be6b]/55 bg-[#201c14] px-3 py-2 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[#f3efe6]">
              {focusedLandmark.displayName}{" "}
              <span className="font-mono text-[11px] text-[#f2be6b]">
                [{focusedLandmark.acronym}]
              </span>{" "}
              <span className="font-mono text-[10px] uppercase text-[#c8c2b6]">
                {CATEGORY_LABELS[focusedLandmark.category]}
              </span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#d4cec2]">{focusedLandmark.description}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {onSetRouteGuidance && (
              <button
                type="button"
                onClick={() => onSetRouteGuidance(focusedLandmark.id)}
                className={`min-h-[34px] cursor-pointer rounded border border-[#48b87d]/70 bg-[#193326] px-2.5 py-1 text-[11px] font-semibold text-[#b8f3d2] ${motionClass} hover:border-[#8be0b0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0]`}
              >
                Set Route
              </button>
            )}
            {onSelectLandmark && (
              <button
                type="button"
                onClick={() =>
                  onSelectLandmark(
                    focusedLandmark.entrancePosition[0],
                    focusedLandmark.entrancePosition[2],
                    focusedLandmark.displayName
                  )
                }
                className={`min-h-[34px] cursor-pointer rounded bg-[#d4923a] px-2.5 py-1 text-[11px] font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
              >
                Fast Travel
              </button>
            )}
          </div>
        </div>
      )}

      {/* Legend & Optional Disconnected Fictional Arcade District Travel Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f3efe6]/12 pt-2 text-[11px] text-[#c8c2b6]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#f3efe6]" aria-hidden="true" />
            <span>Verified Landmarks ({visibleLandmarks.length})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#48b87d]" aria-hidden="true" />
            <span>Electric Shuttle Stops ({resolvedShuttleStops.length})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2 w-3 border border-dashed border-[#a6d0a2]"
              aria-hidden="true"
            />
            <span>Finite H-12 Perimeter</span>
          </span>
        </div>

        {onTravelToArcade && (
          <button
            type="button"
            onClick={onTravelToArcade}
            className={`min-h-[36px] cursor-pointer rounded border border-[#d4923a]/70 bg-[#292115] px-3 py-1.5 text-xs font-semibold text-[#f2be6b] ${motionClass} hover:border-[#f2be6b] hover:bg-[#352a19] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
          >
            Visit Fictional Arcade District
          </button>
        )}
      </div>
    </div>
  );
}

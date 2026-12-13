"use client";

import { useEffect, useRef } from "react";
import type { H12WorldData } from "@h12/content";
import { ACTION_ARENA_BOUNDS, ACTION_ARENA_ENTRY, isInActionArena } from "@h12/gameplay";

const ARENA_FAST_TRAVEL_NAME = "South Ring Quarry Arena (Fictional)";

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
  showArenaZone = true,
  arenaCheckpointPos = null,
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = interactive ? 0 : playerX;
    const cz = interactive ? 0 : playerZ;
    const span = interactive ? 1040 : rangeMeters * 2;
    const scale = size / span;
    const toPx = (wx: number, wz: number): [number, number] => [
      size * 0.5 + (wx - cx) * scale,
      size * 0.5 + (wz - cz) * scale,
    ];

    // Background slate-olive campus ground
    ctx.fillStyle = "#171c18";
    ctx.fillRect(0, 0, size, size);

    // Green zones & pitches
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

    // Water pond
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

    // Isolated fictional South Ring Quarry Arena boundary
    const [arenaMinX, arenaMinY] = toPx(ACTION_ARENA_BOUNDS.minX, ACTION_ARENA_BOUNDS.minZ);
    const [arenaMaxX, arenaMaxY] = toPx(ACTION_ARENA_BOUNDS.maxX, ACTION_ARENA_BOUNDS.maxZ);
    const arenaW = arenaMaxX - arenaMinX;
    const arenaH = arenaMaxY - arenaMinY;
    const arenaVisible =
      showArenaZone &&
      arenaMaxX >= -20 &&
      arenaMinX <= size + 20 &&
      arenaMaxY >= -20 &&
      arenaMinY <= size + 20;

    if (arenaVisible) {
      ctx.save();
      ctx.fillStyle = "rgba(212, 146, 58, 0.16)";
      ctx.fillRect(arenaMinX, arenaMinY, arenaW, arenaH);

      // Subtle industrial hatch clipped inside arena bounds
      ctx.beginPath();
      ctx.rect(arenaMinX, arenaMinY, arenaW, arenaH);
      ctx.clip();
      ctx.strokeStyle = "rgba(224, 159, 67, 0.16)";
      ctx.lineWidth = 1;
      const stripeStep = interactive ? 10 : 8;
      for (let d = -arenaH; d < arenaW + arenaH; d += stripeStep) {
        ctx.beginPath();
        ctx.moveTo(arenaMinX + d, arenaMinY);
        ctx.lineTo(arenaMinX + d - arenaH, arenaMinY + arenaH);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "#e09f43";
      ctx.lineWidth = interactive ? 2 : 1.5;
      ctx.setLineDash(interactive ? [6, 4] : [4, 3]);
      ctx.strokeRect(arenaMinX, arenaMinY, arenaW, arenaH);
      ctx.restore();
    }

    // Footways
    ctx.strokeStyle = "rgba(182, 175, 160, 0.25)";
    ctx.lineWidth = Math.max(1, 2.2 * scale);
    for (const fw of world.footways) {
      ctx.beginPath();
      fw.points.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Campus Roads
    ctx.strokeStyle = "#5a6063";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const r of world.roads) {
      ctx.lineWidth = Math.max(1.5, r.width * scale);
      ctx.beginPath();
      r.points.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Public Campus Buildings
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

    // Autonomous traffic dots
    ctx.fillStyle = "rgba(205, 212, 218, 0.7)";
    for (const [tx, tz] of traffic) {
      const [px, py] = toPx(tx, tz);
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drivable vehicle pins
    ctx.fillStyle = "#91c2a2";
    for (const v of vehicles) {
      const [px, py] = toPx(v.x, v.z);
      ctx.fillRect(px - 2.5, py - 2.5, 5, 5);
    }

    // Landmark pins in full map view
    if (interactive) {
      ctx.font = "11px sans-serif";
      for (const lm of world.landmarks) {
        const [px, py] = toPx(lm.position[0], lm.position[2]);
        ctx.fillStyle = "#f3efe6";
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(20, 22, 20, 0.82)";
        const label = lm.name.slice(0, 22);
        const w = ctx.measureText(label).width + 8;
        ctx.fillRect(px + 6, py - 8, w, 15);
        ctx.fillStyle = "#f3efe6";
        ctx.fillText(label, px + 10, py + 3);
      }
    }

    // South Ring Arena callout label and entry pin
    if (arenaVisible) {
      if (interactive) {
        const [entryPx, entryPy] = toPx(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2]);
        ctx.save();
        ctx.fillStyle = "#f5bd58";
        ctx.beginPath();
        ctx.arc(entryPx, entryPy, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#141614";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.font = "bold 10px monospace";
        const arenaLabel = "SOUTH RING ARENA";
        const textWidth = ctx.measureText(arenaLabel).width;
        const padX = 6;
        const boxW = textWidth + padX * 2;
        const boxH = 16;
        const labelX = Math.max(6, Math.min(size - boxW - 6, arenaMinX + arenaW * 0.5 - boxW * 0.5));
        const labelY = Math.max(6, arenaMinY - boxH - 5);

        ctx.fillStyle = "rgba(20, 22, 20, 0.92)";
        ctx.fillRect(labelX, labelY, boxW, boxH);
        ctx.strokeStyle = "rgba(224, 159, 67, 0.85)";
        ctx.lineWidth = 1;
        ctx.strokeRect(labelX, labelY, boxW, boxH);
        ctx.fillStyle = "#f5c572";
        ctx.fillText(arenaLabel, labelX + padX, labelY + 11.5);
        ctx.restore();
      } else {
        const tagX = Math.max(6, Math.min(size - 46, arenaMinX + 4));
        const tagY = Math.max(12, Math.min(size - 14, arenaMinY + 11));
        ctx.save();
        ctx.font = "bold 8px monospace";
        ctx.fillStyle = "rgba(20, 22, 20, 0.85)";
        ctx.fillRect(tagX - 2, tagY - 8, 34, 10);
        ctx.fillStyle = "#f5c572";
        ctx.fillText("ARENA", tagX, tagY);
        ctx.restore();
      }
    }

    // Active mission objective marker
    if (objectivePos) {
      const [ox, oy] = toPx(objectivePos[0], objectivePos[2]);
      const clampedX = Math.max(8, Math.min(size - 8, ox));
      const clampedY = Math.max(8, Math.min(size - 8, oy));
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

    // Active arena checkpoint marker (glowing amber diamond ring)
    if (arenaCheckpointPos) {
      const [rawCx, rawCy] = toPx(arenaCheckpointPos[0], arenaCheckpointPos[2]);
      const cpx = Math.max(10, Math.min(size - 10, rawCx));
      const cpy = Math.max(10, Math.min(size - 10, rawCy));
      const outerR = interactive ? 9 : 7;
      const innerR = interactive ? 4 : 3;

      ctx.save();
      ctx.translate(cpx, cpy);
      ctx.shadowColor = "rgba(245, 179, 66, 0.9)";
      ctx.shadowBlur = interactive ? 12 : 9;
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

    // Player heading cone + dot
    const [ppx, ppy] = toPx(playerX, playerZ);
    ctx.save();
    ctx.translate(ppx, ppy);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = "rgba(243, 239, 230, 0.25)";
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

    // North indicator & OSM attribution micro-label
    ctx.fillStyle = "rgba(243, 239, 230, 0.78)";
    ctx.font = "bold 10px monospace";
    ctx.fillText("N", size - 15, 14);
    ctx.font = "9px sans-serif";
    ctx.fillStyle = "rgba(243, 239, 230, 0.58)";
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
    showArenaZone,
    arenaCheckpointPos,
  ]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!interactive || !onSelectLandmark) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * size;
    const clickY = ((e.clientY - rect.top) / rect.height) * size;
    const scale = size / 1040;
    const worldX = (clickX - size * 0.5) / scale;
    const worldZ = (clickY - size * 0.5) / scale;

    if (showArenaZone && isInActionArena(worldX, worldZ)) {
      onSelectLandmark(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2], ARENA_FAST_TRAVEL_NAME);
      return;
    }

    let nearest = world.landmarks[0];
    let bestD2 = Infinity;
    for (const lm of world.landmarks) {
      const d2 = (lm.position[0] - worldX) ** 2 + (lm.position[2] - worldZ) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = lm;
      }
    }
    if (nearest) {
      onSelectLandmark(nearest.position[0], nearest.position[2], nearest.name);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      onClick={handleClick}
      aria-label={
        interactive
          ? "Interactive Sector H-12 Campus and South Ring Arena Map"
          : "Sector H-12 Minimap"
      }
      className={
        interactive
          ? "block h-auto max-w-full cursor-pointer rounded border border-[#f3efe6]/20 shadow-lg"
          : "block rounded border border-[#f3efe6]/20"
      }
      style={interactive ? { width: size, aspectRatio: "1 / 1" } : { width: size, height: size }}
    />
  );
}

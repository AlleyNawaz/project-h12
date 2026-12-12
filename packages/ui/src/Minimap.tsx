"use client";

import { useEffect, useRef } from "react";
import type { H12WorldData } from "@h12/content";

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
  }, [world, playerX, playerZ, playerYaw, objectivePos, vehicles, traffic, size, rangeMeters, interactive]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!interactive || !onSelectLandmark) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const scale = size / 1040;
    const worldX = (clickX - size * 0.5) / scale;
    const worldZ = (clickY - size * 0.5) / scale;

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
      aria-label={interactive ? "Interactive Sector H-12 Campus Map" : "Sector H-12 Minimap"}
      className={
        interactive
          ? "block cursor-pointer rounded border border-[#f3efe6]/20 shadow-lg"
          : "block rounded border border-[#f3efe6]/20"
      }
      style={{ width: size, height: size }}
    />
  );
}

"use client";

import { useState } from "react";
import type { MissionDef, VehicleSpec, WorldLandmark } from "@h12/content";

export interface DistrictExplorerProps {
  landmarks: WorldLandmark[];
  vehicles: readonly VehicleSpec[];
  missions: readonly MissionDef[];
}

type TabKey = "landmarks" | "vehicles" | "missions";

export function DistrictExplorer({ landmarks, vehicles, missions }: DistrictExplorerProps) {
  const [tab, setTab] = useState<TabKey>("landmarks");

  return (
    <section className="mx-auto max-w-6xl border-t border-[#f3efe6]/12 px-5 py-16">
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <div className="max-w-xl">
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
            Playable World Inventory
          </p>
          <h2 className="font-editorial mt-2 text-3xl text-[#f3efe6] sm:text-4xl">
            Built from real Sector H-12 geometry and original campus stories.
          </h2>
        </div>

        <div role="tablist" aria-label="World Inventory Categories" className="flex gap-2">
          {(
            [
              { id: "landmarks", label: `Landmarks (${landmarks.length})` },
              { id: "vehicles", label: `Vehicles (${vehicles.length})` },
              { id: "missions", label: `Missions (${missions.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[44px] rounded border px-4 py-2 text-sm font-medium transition ${
                tab === t.id
                  ? "border-[#d4923a] bg-[#25221a] text-[#f3efe6]"
                  : "border-[#f3efe6]/15 bg-[#191d19] text-[#c8c2b6] hover:border-[#f3efe6]/35"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8">
        {tab === "landmarks" && (
          <div className="divide-y divide-[#f3efe6]/10 border-y border-[#f3efe6]/12">
            {landmarks.map((lm) => (
              <div
                key={lm.id}
                className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-12 sm:items-center"
              >
                <p className="text-base font-medium text-[#f3efe6] sm:col-span-5">{lm.name}</p>
                <p className="text-xs uppercase tracking-wide text-[#a8bf9d] sm:col-span-3">
                  {lm.role}
                </p>
                <p className="font-mono-tabular text-xs text-[#b8b2a6] sm:col-span-4 sm:text-right">
                  Local X {Math.round(lm.position[0])}m, Z {Math.round(lm.position[2])}m
                </p>
              </div>
            ))}
          </div>
        )}

        {tab === "vehicles" && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {vehicles.map((v) => (
              <article
                key={v.id}
                className="flex flex-col justify-between rounded border border-[#f3efe6]/15 bg-[#191d19] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-[#f3efe6]">{v.name}</h3>
                    <span className="font-mono-tabular text-xs uppercase text-[#d4923a]">
                      {v.vehicleClass}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[#c8c2b6]">{v.description}</p>
                </div>
                <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-[#f3efe6]/10 pt-3 font-mono-tabular text-xs">
                  <div>
                    <dt className="text-[#9b9588]">Mass</dt>
                    <dd className="text-[#f3efe6]">{v.massKg} kg</dd>
                  </div>
                  <div>
                    <dt className="text-[#9b9588]">Top Speed</dt>
                    <dd className="text-[#f3efe6]">{v.maxSpeedKmh} km/h</dd>
                  </div>
                  <div>
                    <dt className="text-[#9b9588]">Wheelbase</dt>
                    <dd className="text-[#f3efe6]">{v.wheelbaseM} m</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        )}

        {tab === "missions" && (
          <div className="space-y-3">
            {missions.map((m) => (
              <article
                key={m.id}
                className="flex flex-col justify-between gap-3 rounded border border-[#f3efe6]/15 bg-[#191d19] p-5 sm:flex-row sm:items-center"
              >
                <div className="max-w-2xl">
                  <p className="font-mono-tabular text-xs uppercase text-[#d4923a]">
                    {m.category === "story" ? `Story Chapter ${m.chapter}` : "Repeatable Side Activity"}
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-[#f3efe6]">{m.title}</h3>
                  <p className="mt-1 text-sm text-[#c8c2b6]">{m.summary}</p>
                </div>
                <div className="shrink-0 font-mono-tabular text-xs text-[#a8bf9d] sm:text-right">
                  <p>{m.objectives.length} Objectives</p>
                  <p className="mt-1 text-[#f3efe6]">{m.rewardCredits} Campus Credits</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

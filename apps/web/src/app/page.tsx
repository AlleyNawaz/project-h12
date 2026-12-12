import Link from "next/link";
import { getH12World, MISSION_CATALOG, VEHICLE_SPECS } from "@h12/content";
import { SiteShell } from "@/components/SiteShell";
import { LiveHeroCanvas } from "@/components/LiveHeroCanvas";
import { DistrictExplorer } from "@/components/DistrictExplorer";

export default function HomePage() {
  const world = getH12World();

  return (
    <SiteShell>
      {/* Full-Bleed Live 3D In-Engine Hero */}
      <section className="relative">
        <LiveHeroCanvas />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 mx-auto max-w-6xl px-5 pb-12">
          <div className="pointer-events-auto max-w-2xl space-y-5">
            <h1 className="font-editorial text-5xl font-normal leading-[1.06] tracking-tight text-[#f3efe6] sm:text-6xl">
              One Campus. An Entire World.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-[#e4ddd0] sm:text-lg">
              Walk tree-lined avenues, drive physics-backed campus vehicles, and explore a
              browser-native 3D world inspired by Sector H-12, Islamabad under the Margalla Hills.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/play"
                className="min-h-[48px] inline-flex items-center rounded bg-[#d4923a] px-6 py-3 text-sm font-semibold text-[#141614] transition hover:bg-[#e5a650]"
              >
                Launch Sector H-12
              </Link>
              <Link
                href="/controls"
                className="min-h-[48px] inline-flex items-center rounded border border-[#f3efe6]/35 bg-[#141614]/75 px-5 py-3 text-sm font-medium text-[#f3efe6] transition hover:border-[#d4923a]"
              >
                View Controls
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Asymmetric Split Editorial & Real GIS Dataset Ledger */}
      <section className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-5 py-20 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
            Geospatial Foundation
          </p>
          <h2 className="font-editorial text-3xl leading-snug text-[#f3efe6] sm:text-4xl">
            Projected offline to local metric meters, built for human-scale traversal.
          </h2>
          <p className="text-base leading-relaxed text-[#c8c2b6]">
            PROJECT H-12 ingests public exterior road and footprint outlines from OpenStreetMap
            through an offline UTM Zone 43N pipeline, strips private residential and security tags,
            and pairs the resulting metric street network with procedural Islamabad concrete,
            terracotta brick, travertine plazas, rooftop solar arrays, and five native tree species.
          </p>
          <p className="text-sm leading-relaxed text-[#a8a296]">
            All interior layouts, characters, dialogue, and missions are original fiction. Play
            offline-capable in a single browser tab with local IndexedDB save files and zero account
            requirements.
          </p>
        </div>

        <aside className="rounded border border-[#f3efe6]/15 bg-[#191d19] p-6 lg:col-span-5">
          <h3 className="font-mono-tabular text-xs uppercase tracking-wider text-[#a8bf9d]">
            Compiled World Manifest ({world.worldVersion})
          </h3>
          <dl className="mt-4 divide-y divide-[#f3efe6]/10 text-sm">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#c8c2b6]">Public Building Footprints</dt>
              <dd className="font-mono-tabular font-semibold text-[#f3efe6]">{world.stats.buildings}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#c8c2b6]">Campus Roads & Drives</dt>
              <dd className="font-mono-tabular font-semibold text-[#f3efe6]">{world.stats.roads}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#c8c2b6]">Pedestrian Footways</dt>
              <dd className="font-mono-tabular font-semibold text-[#f3efe6]">{world.stats.footways}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#c8c2b6]">Instanced Native Trees</dt>
              <dd className="font-mono-tabular font-semibold text-[#f3efe6]">{world.stats.trees}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#c8c2b6]">128 m Spatial World Tiles</dt>
              <dd className="font-mono-tabular font-semibold text-[#f3efe6]">{world.stats.tiles}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#c8c2b6]">Projected Datum</dt>
              <dd className="font-mono-tabular text-xs text-[#f3efe6]">
                {world.coordinateSystem.projectedCrs}
              </dd>
            </div>
          </dl>
          <p className="mt-4 text-[11px] text-[#9b9588]">{world.attribution}</p>
        </aside>
      </section>

      {/* Interactive Landmarks, Vehicles, and Missions Showcase */}
      <DistrictExplorer
        landmarks={world.landmarks}
        vehicles={VEHICLE_SPECS}
        missions={MISSION_CATALOG}
      />

      {/* Engineering Pillars (Two-Column Architectural Ledger, Varied Rhythm) */}
      <section className="border-t border-[#f3efe6]/12 bg-[#181c18] py-18">
        <div className="mx-auto max-w-6xl px-5">
          <div className="max-w-xl">
            <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
              Engine Architecture
            </p>
            <h2 className="font-editorial mt-2 text-3xl text-[#f3efe6]">
              Designed for real browser hardware, not static renders.
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-2">
            <div className="border-t border-[#f3efe6]/18 pt-4">
              <h3 className="text-lg font-semibold text-[#f3efe6]">
                WebGPU Rendering with WebGL 2 Fallback
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#c8c2b6]">
                Detects live browser GPU adapters via Three.js WebGPURenderer and drops cleanly to
                WebGL 2 with ACES Filmic tone mapping, procedural PBR normal and roughness maps,
                and five selectable quality presets.
              </p>
            </div>
            <div className="border-t border-[#f3efe6]/18 pt-4">
              <h3 className="text-lg font-semibold text-[#f3efe6]">
                Fixed 60 Hz Rapier3D WebAssembly Physics
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#c8c2b6]">
                Kinematic character capsule stepping handles slopes and curbs smoothly, while four
                drivable vehicles run dynamic rigid bodies with four-point raycast suspension and
                obstacle-aware chase cameras.
              </p>
            </div>
            <div className="border-t border-[#f3efe6]/18 pt-4">
              <h3 className="text-lg font-semibold text-[#f3efe6]">
                Islamabad Atmosphere and Dynamic Weather
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#c8c2b6]">
                Shift seamlessly from crisp daylight to golden hour, winter morning haze, monsoon
                rain with wet reflective asphalt, and clear nights lit by pooled street lamps and
                vehicle headlights.
              </p>
            </div>
            <div className="border-t border-[#f3efe6]/18 pt-4">
              <h3 className="text-lg font-semibold text-[#f3efe6]">
                Local IndexedDB Saves and Zero Telemetry
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#c8c2b6]">
                Progress, unlocked outfits, mission state, and custom keybindings stay on your own
                device with checksum-verified JSON export and import. No login wall and no tracker
                scripts.
              </p>
            </div>
          </div>

          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-[#f3efe6]/12 pt-8">
            <p className="text-sm text-[#e4ddd0]">
              Ready to step onto Knowledge Commons Plaza and start Chapter 1?
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/system-requirements"
                className="min-h-[44px] inline-flex items-center rounded border border-[#f3efe6]/25 px-4 py-2 text-sm text-[#f3efe6] hover:border-[#d4923a]"
              >
                Check Compatibility
              </Link>
              <Link
                href="/play"
                className="min-h-[44px] inline-flex items-center rounded bg-[#d4923a] px-5 py-2 text-sm font-semibold text-[#141614] hover:bg-[#e3a34e]"
              >
                Enter Sector H-12
              </Link>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

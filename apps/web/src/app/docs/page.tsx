import type { Metadata } from "next";
import { getH12World } from "@h12/content";
import { SiteShell } from "@/components/SiteShell";

export const metadata: Metadata = {
  title: "Architecture Documentation | PROJECT H-12",
  description: "Technical architecture, coordinate projection contract, and workspace modules for PROJECT H-12.",
};

export default function DocsPage() {
  const world = getH12World();

  return (
    <SiteShell>
      <div className="mx-auto max-w-4xl space-y-10 px-5 py-16">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
            Engineering Notes
          </p>
          <h1 className="font-editorial mt-2 text-4xl text-[#f3efe6]">
            Engine and Geospatial Architecture
          </h1>
        </div>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-[#f3efe6]">Coordinate System Contract</h2>
          <p className="text-sm leading-relaxed text-[#c8c2b6]">
            Source WGS84 coordinates are projected offline in Python into UTM Zone 43N (
            {world.coordinateSystem.projectedCrs}) and shifted relative to local campus origin (
            {world.coordinateSystem.originLat} N, {world.coordinateSystem.originLon} E). Keeping
            vertex coordinates near zero eliminates Float32 GPU precision jitter across the entire
            1 km campus basin.
          </p>
          <div className="rounded border border-[#f3efe6]/15 bg-[#191d19] p-4 font-mono-tabular text-xs text-[#e4ddd0]">
            Axes: {world.coordinateSystem.axes}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-[#f3efe6]">Workspace Package Boundaries</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              ["@h12/content", "Zod schemas, compiled deterministic H-12 world JSON, vehicle specs, missions, and NPC rosters."],
              ["@h12/gameplay", "Zero-DOM deterministic simulation: 60 Hz clock, ECS, environment/weather state, mission FSM, progression, and checksum-verified save serialization."],
              ["@h12/engine", "Three.js WebGPU/WebGL 2 renderer, procedural PBR material atlas, Rapier3D physics, world builder, vehicles, traffic/NPC agents, and Web Audio synthesizer."],
              ["@h12/ui & @h12/web", "Compact HUD, vector minimap, pause/settings drawer, photo mode, and Next.js 16 editorial website."],
            ].map(([pkg, desc]) => (
              <div key={pkg} className="rounded border border-[#f3efe6]/15 bg-[#191d19] p-4">
                <p className="font-mono-tabular text-xs font-semibold text-[#d4923a]">{pkg}</p>
                <p className="mt-2 text-xs leading-relaxed text-[#c8c2b6]">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-[#f3efe6]">Data Confidence Classes</h2>
          <ul className="space-y-2 text-sm text-[#c8c2b6]">
            <li>
              <strong className="text-[#f3efe6]">licensed_map_feature:</strong> Road polylines,
              footways, pitches, pond, and public exterior building footprints derived offline from
              OpenStreetMap (ODbL 1.0).
            </li>
            <li>
              <strong className="text-[#f3efe6]">inferred_geometry:</strong> Building story heights,
              roof mechanical arrays, and smoothed Potohar terrain undulation.
            </li>
            <li>
              <strong className="text-[#f3efe6]">fictional_design:</strong> Original landmark
              signage, architectural facade modules, characters, dialogue, vehicles, and missions.
            </li>
          </ul>
        </section>
      </div>
    </SiteShell>
  );
}

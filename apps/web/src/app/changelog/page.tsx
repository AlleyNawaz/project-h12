import type { Metadata } from "next";
import { SiteShell } from "@/components/SiteShell";

export const metadata: Metadata = {
  title: "Changelog | PROJECT H-12",
  description: "Verified development milestones and commit history for PROJECT H-12.",
};

const RELEASES = [
  {
    phase: "M4 / M5",
    title: "Editorial Website, Missions, Weather, Wardrobe, Photo Mode, and Local Saves",
    items: [
      "Built Next.js 16 editorial website with live in-engine Golden Hour 3D hero camera and full sub-routes.",
      "Implemented interactive vector minimap and fast-travel campus map rendered from compiled H-12 data.",
      "Added 5 playable Story and Side missions, dialogue trees, Campus Credits economy, 4 outfits, and IndexedDB save/load with checksum validation.",
    ],
  },
  {
    phase: "M2 / M3",
    title: "H-12 District Geometry, Procedural PBR Atlas, Vehicles, NPCs, Traffic, and Audio",
    items: [
      "Rendered 62 public H-12 buildings with metric window UVs, rooftop solar arrays, and emissive night illumination.",
      "Added 4 physics-backed vehicles with 4-wheel raycast suspension, autonomous campus traffic, walking student NPCs, and Web Audio spatial soundscape.",
      "Sculpted northern Margalla Hills range silhouette, 566 instanced native trees across 5 species, and Monsoon Rain wetness modulation.",
    ],
  },
  {
    phase: "M0 / M1",
    title: "Offline OSM GIS Pipeline, Strict Monorepo, WebGPU/WebGL 2 Core, and Rapier3D Physics",
    items: [
      "Implemented exact WGS84 to EPSG:32643 (UTM 43N) local-meter projection with strict offline privacy filtering.",
      "Configured pnpm strict TypeScript monorepo, Vitest test suite, GitHub Actions CI, and 100-module traceability index.",
      "Built 60 Hz fixed-timestep simulation clock, ECS, WebGPURenderer with WebGL 2 fallback, and Rapier WASM character controller.",
    ],
  },
];

export default function ChangelogPage() {
  return (
    <SiteShell>
      <div className="mx-auto max-w-4xl space-y-8 px-5 py-16">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
            Development History
          </p>
          <h1 className="font-editorial mt-2 text-4xl text-[#f3efe6]">Changelog</h1>
        </div>

        <div className="space-y-6">
          {RELEASES.map((rel) => (
            <article
              key={rel.phase}
              className="rounded border border-[#f3efe6]/15 bg-[#191d19] p-6"
            >
              <p className="font-mono-tabular text-xs uppercase text-[#d4923a]">{rel.phase}</p>
              <h2 className="mt-1 text-xl font-semibold text-[#f3efe6]">{rel.title}</h2>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-[#c8c2b6]">
                {rel.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </SiteShell>
  );
}

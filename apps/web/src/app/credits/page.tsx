import type { Metadata } from "next";
import { getH12World } from "@h12/content";
import { SiteShell } from "@/components/SiteShell";

export const metadata: Metadata = {
  title: "Credits and Licenses | PROJECT H-12",
  description: "Open-data attribution, third-party software licenses, and legal disclaimers for PROJECT H-12.",
};

export default function CreditsPage() {
  const world = getH12World();

  return (
    <SiteShell>
      <div className="mx-auto max-w-4xl space-y-10 px-5 py-16">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
            Provenance and Attribution
          </p>
          <h1 className="font-editorial mt-2 text-4xl text-[#f3efe6]">Credits and Data Licenses</h1>
        </div>

        <section className="space-y-3 rounded border border-[#f3efe6]/15 bg-[#191d19] p-6">
          <h2 className="text-lg font-semibold text-[#f3efe6]">Unofficial Campus-Inspired Fictional Work</h2>
          <p className="text-sm leading-relaxed text-[#c8c2b6]">
            PROJECT H-12 is an independent, unofficial open-world browser game inspired by the
            public landscape of Sector H-12, Islamabad. It is not endorsed by, sponsored by, or
            affiliated with NUST or Rockstar Games. All characters (Tariq Ilyas, Amina Rauf,
            Hira Shah, Bilal Qureshi, Sana Mirza, Faraz Nadeem, Zoya Malik, Naveed Ansari),
            missions, dialogue, vendors, surrounding fictional districts (South Ring Quarry,
            Mehr Bazaar, Darya Works), and narratives are original adult fiction. Private
            residences, hostels, security posts, and restricted zones are intentionally excluded.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-[#f3efe6]">CC0 Visual Assets &amp; Realism Provenance</h2>
          <div className="rounded border border-[#f3efe6]/15 bg-[#191d19] p-5 text-sm text-[#c8c2b6] space-y-2">
            <p>
              External textures, sky HDRIs, and 3D models are verified CC0 1.0 Public Domain assets
              indexed with SHA-256 digests in <code className="text-[#f3efe6]">assets-manifests/assets-cc0.json</code>:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs text-[#b8b2a6]">
              <li>Poly Haven (CC0 1.0): 1K PBR surface maps (asphalt, pavers, concrete, brick, bark, grass) and 4 HDRI skies.</li>
              <li>Quaternius (CC0 1.0): Ultimate Modular Men/Women character rigs, branching nature foliage, buildings, and street props (disclosed temporary stylized fixtures tracked in <code className="text-[#f3efe6]">docs/corrective/ASSET_GAPS.md</code>).</li>
              <li>Kenney (CC0 1.0): Car Kit and City Roads Kit models (disclosed temporary fixtures for fleet development).</li>
              <li>Procedural Web Audio &amp; Signage (MIT Original): Synthesized vehicle, footstep, weather, and courtyard soundscape.</li>
            </ul>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-[#f3efe6]">Geographic Data Attribution</h2>
          <div className="rounded border border-[#f3efe6]/15 bg-[#191d19] p-5 text-sm text-[#c8c2b6]">
            <p className="font-semibold text-[#f3efe6]">{world.attribution}</p>
            <p className="mt-2">
              Base road polylines, footpaths, parks, sports pitches, reflection pond, and public
              exterior academic footprints were processed offline from OpenStreetMap v0.6 API data
              under the Open Database License (ODbL 1.0).
            </p>
            <p className="mt-2 font-mono-tabular text-xs text-[#9c968a]">
              Source ref: {world.sourceRef} | Content SHA-256: {world.contentHash.slice(0, 24)}...
            </p>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-[#f3efe6]">Open-Source Software Stack</h2>
          <ul className="divide-y divide-[#f3efe6]/10 rounded border border-[#f3efe6]/15 bg-[#191d19] text-sm">
            {[
              ["Three.js (0.187.0)", "MIT License", "WebGPU and WebGL 2 3D rendering engine"],
              ["Rapier3D (@dimforge/rapier3d-compat 0.21.0)", "Apache-2.0 License", "Deterministic WebAssembly 3D physics"],
              ["Next.js (16.5.1) & React (19.3.1)", "MIT License", "Web application routing and UI runtime"],
              ["Zod (4.6.7)", "MIT License", "Runtime schema validation for world data and saves"],
              ["Tailwind CSS (4.3.5)", "MIT License", "Design system styling utilities"],
              ["Procedural PBR Textures & Spatial Audio", "MIT License (Original)", "Seeded canvas textures and Web Audio synthesis"],
            ].map(([name, lic, role]) => (
              <li key={name} className="flex flex-col justify-between gap-1 px-5 py-3 sm:flex-row sm:items-center">
                <div>
                  <p className="font-medium text-[#f3efe6]">{name}</p>
                  <p className="text-xs text-[#b8b2a6]">{role}</p>
                </div>
                <span className="font-mono-tabular text-xs text-[#a8bf9d]">{lic}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </SiteShell>
  );
}

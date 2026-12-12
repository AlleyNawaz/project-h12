"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GRAPHICS_PRESETS } from "@h12/content";
import { SiteShell } from "@/components/SiteShell";

export default function SystemRequirementsPage() {
  const [caps, setCaps] = useState<{
    webgpuSupported: boolean;
    webgl2Supported: boolean;
    adapterInfo: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void import("@h12/engine").then(async ({ detectGpuCapabilities }) => {
      const res = await detectGpuCapabilities();
      if (active) setCaps(res);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <SiteShell>
      <div className="mx-auto max-w-5xl px-5 py-16">
        <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
          Browser Compatibility
        </p>
        <h1 className="font-editorial mt-2 text-4xl text-[#f3efe6]">
          System Requirements and Quality Tiers
        </h1>
        <p className="mt-3 max-w-2xl text-base text-[#c8c2b6]">
          PROJECT H-12 selects WebGPU automatically when exposed by your browser and falls back to
          WebGL 2 without breaking physics or missions.
        </p>

        <section className="mt-8 rounded border border-[#f3efe6]/18 bg-[#191d19] p-5">
          <h2 className="font-mono-tabular text-xs uppercase text-[#a8bf9d]">
            Live Check on This Browser
          </h2>
          {caps ? (
            <dl className="mt-3 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-[#9c968a]">WebGPU API</dt>
                <dd className="mt-1 font-mono-tabular text-[#f3efe6]">
                  {caps.webgpuSupported ? "Available (Primary)" : "Unavailable (Using WebGL 2)"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#9c968a]">WebGL 2 Context</dt>
                <dd className="mt-1 font-mono-tabular text-[#f3efe6]">
                  {caps.webgl2Supported ? "Available" : "Unavailable"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#9c968a]">Detected Adapter</dt>
                <dd className="mt-1 font-mono-tabular text-xs text-[#f3efe6]">{caps.adapterInfo}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-[#c8c2b6]">Probing browser GPU adapter...</p>
          )}
        </section>

        <section className="mt-10 overflow-x-auto rounded border border-[#f3efe6]/15 bg-[#191d19]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#f3efe6]/15 text-xs uppercase text-[#a8bf9d]">
                <th className="px-4 py-3">Preset</th>
                <th className="px-4 py-3">Render Scale</th>
                <th className="px-4 py-3">Shadow Map</th>
                <th className="px-4 py-3">Draw Distance</th>
                <th className="px-4 py-3">Trees</th>
                <th className="px-4 py-3">NPCs / Traffic</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f3efe6]/10 font-mono-tabular text-xs">
              {Object.values(GRAPHICS_PRESETS).map((tier) => (
                <tr key={tier.preset}>
                  <td className="px-4 py-3 font-sans text-sm font-semibold uppercase text-[#d4923a]">
                    {tier.preset}
                  </td>
                  <td className="px-4 py-3">{Math.round(tier.renderScale * 100)}%</td>
                  <td className="px-4 py-3">{tier.shadowMapSize}px</td>
                  <td className="px-4 py-3">{tier.drawDistanceM} m</td>
                  <td className="px-4 py-3">{Math.round(tier.vegetationDensity * 100)}%</td>
                  <td className="px-4 py-3">
                    {tier.pedestrianCount} / {tier.trafficCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <div className="mt-8">
          <Link
            href="/play"
            className="inline-flex min-h-[44px] items-center rounded bg-[#d4923a] px-5 py-2.5 text-sm font-semibold text-[#141614]"
          >
            Launch Sector H-12
          </Link>
        </div>
      </div>
    </SiteShell>
  );
}

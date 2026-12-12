import type { Metadata } from "next";
import { SiteShell } from "@/components/SiteShell";

export const metadata: Metadata = {
  title: "Privacy | PROJECT H-12",
  description: "Offline-first privacy policy and campus data boundaries for PROJECT H-12.",
};

export default function PrivacyPage() {
  return (
    <SiteShell>
      <div className="mx-auto max-w-3xl space-y-6 px-5 py-16">
        <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
          Privacy Commitment
        </p>
        <h1 className="font-editorial text-4xl text-[#f3efe6]">Local-First, Zero Telemetry</h1>
        <div className="space-y-4 text-sm leading-relaxed text-[#c8c2b6]">
          <p>
            PROJECT H-12 runs locally inside your browser. No account registration, login, analytics
            beacon, advertising tracker, or third-party telemetry service is required or embedded.
          </p>
          <p>
            Game progress, unlocked outfits, mission checkpoints, audio settings, and remapped
            controls are written exclusively to your browser&apos;s local IndexedDB storage. Exported
            save backups are plain checksum-verified JSON files that never leave your device unless
            you choose to move them.
          </p>
          <p>
            Our offline GIS pipeline explicitly strips private residences, hostels, security posts,
            access barriers, and utility facilities before compiling world tiles. No real student
            identities, personal photos, or private indoor plans appear in the game.
          </p>
        </div>
      </div>
    </SiteShell>
  );
}

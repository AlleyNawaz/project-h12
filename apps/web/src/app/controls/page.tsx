import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_KEY_BINDINGS } from "@h12/content";
import { SiteShell } from "@/components/SiteShell";

export const metadata: Metadata = {
  title: "Controls | PROJECT H-12",
  description: "Keyboard, mouse, and gamepad controls for exploring and driving across Sector H-12.",
};

const CONTROL_ROWS = [
  { action: "Move Forward / Throttle", key: DEFAULT_KEY_BINDINGS.forward, detail: "Also supports Arrow Up and Gamepad Left Stick" },
  { action: "Move Back / Brake & Reverse", key: DEFAULT_KEY_BINDINGS.backward, detail: "Also supports Arrow Down" },
  { action: "Strafe / Steer Left", key: DEFAULT_KEY_BINDINGS.left, detail: "Also supports Arrow Left" },
  { action: "Strafe / Steer Right", key: DEFAULT_KEY_BINDINGS.right, detail: "Also supports Arrow Right" },
  { action: "Look Around", key: "Mouse (Click to Lock or Drag)", detail: "Sensitivity and Invert Y adjustable in Pause Menu" },
  { action: "Sprint", key: DEFAULT_KEY_BINDINGS.sprint, detail: "Increases on-foot traversal speed across avenues" },
  { action: "Jump / Vehicle Handbrake", key: DEFAULT_KEY_BINDINGS.jump, detail: "Vault curbs on foot; rear brake drift in vehicles" },
  { action: "Crouch", key: DEFAULT_KEY_BINDINGS.crouch, detail: "Lowers stance while walking" },
  { action: "Interact / Talk to NPC", key: DEFAULT_KEY_BINDINGS.interact, detail: "Start dialogue or trigger campus interactions" },
  { action: "Enter / Exit Vehicle", key: DEFAULT_KEY_BINDINGS.vehicle, detail: "Checks left/right clearance before dismounting" },
  { action: "Switch Camera View", key: DEFAULT_KEY_BINDINGS.camera, detail: "Cycles third-person follow and first-person view" },
  { action: "Toggle World Map", key: DEFAULT_KEY_BINDINGS.map, detail: "Click any landmark on the map to fast-travel" },
  { action: "Toggle Photo Mode", key: DEFAULT_KEY_BINDINGS.photo, detail: "Freeze simulation, orbit freely, export PNG" },
  { action: "Recover Position", key: DEFAULT_KEY_BINDINGS.recover, detail: "Restores player or vehicle safely if wedged" },
  { action: "Developer Performance Stats", key: "F3", detail: "Displays live GPU backend, FPS, p50/p95 ms, draw calls" },
  { action: "Pause & Settings Menu", key: "Escape", detail: "Access saves, missions, weather, wardrobe, and key rebinding" },
];

export default function ControlsPage() {
  return (
    <SiteShell>
      <div className="mx-auto max-w-4xl px-5 py-16">
        <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
          Input Reference
        </p>
        <h1 className="font-editorial mt-2 text-4xl text-[#f3efe6]">Controls and Accessibility</h1>
        <p className="mt-3 max-w-2xl text-base text-[#c8c2b6]">
          Every action key below can be remapped live inside the in-game Pause Menu (Esc, then
          Settings). Standard browser gamepads are also supported automatically.
        </p>

        <div className="mt-10 overflow-x-auto rounded border border-[#f3efe6]/15 bg-[#191d19]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#f3efe6]/15 text-xs uppercase text-[#a8bf9d]">
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Default Input</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f3efe6]/10">
              {CONTROL_ROWS.map((row) => (
                <tr key={row.action}>
                  <td className="px-4 py-3 font-medium text-[#f3efe6]">{row.action}</td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-[#d4923a]">{row.key}</td>
                  <td className="px-4 py-3 text-xs text-[#c8c2b6]">{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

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

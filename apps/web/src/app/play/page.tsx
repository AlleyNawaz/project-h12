import type { Metadata } from "next";
import { PlayExperience } from "@/components/PlayExperience";

export const metadata: Metadata = {
  title: "Play | PROJECT H-12",
  description:
    "Launch PROJECT H-12 directly in your browser with WebGPU/WebGL 2 rendering and Rapier3D physics.",
};

export default function PlayPage() {
  return <PlayExperience />;
}

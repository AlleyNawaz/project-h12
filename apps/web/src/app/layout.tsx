import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import "./globals.css";

const editorial = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-editorial",
  display: "swap",
});

const sans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PROJECT H-12: One Campus. An Entire World.",
  description:
    "An unofficial, browser-native 3D open-world exploration game inspired by Sector H-12 in Islamabad, built with WebGPU, WebGL 2, and Rapier3D physics.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${editorial.variable} ${sans.variable} ${mono.variable}`}>
      <body className="min-h-screen antialiased selection:bg-[#d4923a] selection:text-[#141614]">
        {children}
      </body>
    </html>
  );
}

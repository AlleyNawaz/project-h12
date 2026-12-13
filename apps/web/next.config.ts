import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function resolveBuildSha(): string {
  const fromEnv = process.env.NEXT_PUBLIC_H12_BUILD_SHA ?? process.env.GITHUB_SHA;
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.trim().slice(0, 12);
  }
  try {
    return execSync("git rev-parse --short=12 HEAD", {
      cwd: path.resolve(__dirname, "../.."),
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString("utf8")
      .trim();
  } catch {
    return "local-dev";
  }
}

function resolveAssetManifestHash(): string {
  const fromEnv = process.env.NEXT_PUBLIC_H12_ASSET_MANIFEST_HASH;
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.trim();
  }
  try {
    const manifestPath = path.resolve(__dirname, "../../assets-manifests/assets-cc0.json");
    const raw = fs.readFileSync(manifestPath);
    return createHash("sha256").update(raw).digest("hex").slice(0, 16);
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  transpilePackages: ["@h12/content", "@h12/gameplay", "@h12/engine", "@h12/ui"],
  reactStrictMode: true,
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_H12_BUILD_SHA: resolveBuildSha(),
    NEXT_PUBLIC_H12_ASSET_MANIFEST_HASH: resolveAssetManifestHash(),
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;

import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@h12/content": path.resolve(__dirname, "packages/content/src/index.ts"),
      "@h12/gameplay": path.resolve(__dirname, "packages/gameplay/src/index.ts"),
      "@h12/engine": path.resolve(__dirname, "packages/engine/src/index.ts"),
      "@h12/ui": path.resolve(__dirname, "packages/ui/src/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts", "packages/**/src/**/*.test.ts"],
    environment: "node",
    globals: false,
  },
});

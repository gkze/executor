import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["e2e/tests/*.spec.ts"],
    passWithNoTests: false,
    fileParallelism: false,
    testTimeout: 300_000,
    experimental: { viteModuleRunner: false, nodeLoader: false, preParse: false },
  },
});

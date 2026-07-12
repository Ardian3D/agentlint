import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/target-guard/**/*.ts", "src/safe-http/**/*.ts", "src/openapi/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/testing/**"],
    },
  },
});

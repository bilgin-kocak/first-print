import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // For `pnpm coverage`, which reads the report and knows how much each package needs.
    coverage: {
      include: ["packages/*/src/**/*.ts", "apps/*/src/**/*.{ts,tsx}", "scripts/**/*.ts"],
      exclude: ["packages/bindings/**", "**/*.test.{ts,tsx}"],
      reporter: ["lcovonly"],
      reportsDirectory: "target/coverage/typescript",
    },
    projects: [
      {
        test: {
          name: "node",
          include: [
            "packages/*/test/**/*.test.ts",
            "apps/*/test/**/*.test.ts",
            "scripts/**/*.test.ts",
          ],
          exclude: ["apps/web/**", "**/node_modules/**"],
          testTimeout: 60_000,
        },
      },
      "apps/web/vite.config.ts",
    ],
  },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts", "scripts/**/*.test.ts"],
          exclude: ["apps/web/**", "**/node_modules/**"],
          testTimeout: 60_000,
        },
      },
      "apps/web/vite.config.ts",
    ],
  },
});

import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: `${path.resolve("apps/web/src")}/` }],
  },
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/web/test/**/*.test.{ts,tsx}"],
    environment: "node",
    coverage: {
      provider: "v8",
      // Logic that unit tests target. Pages and interactive components are covered by Playwright.
      include: [
        "packages/api/src/**",
        "packages/auth/src/**",
        "apps/web/src/lib/**",
        "apps/web/src/app/[[]slug]/**",
        "apps/web/src/app/dashboard/{scans-chart,bar-list,geo-format,copy-button}.*",
      ],
      exclude: ["**/*.d.ts", "apps/web/src/lib/auth-client.ts"],
      reporter: ["text", "lcov", "json-summary"],
      thresholds: { statements: 90, branches: 80, functions: 90, lines: 90 },
    },
  },
});

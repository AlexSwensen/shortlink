import { defineConfig, devices } from "@playwright/test";

// Two isolated production servers, each with its own fresh database, so the API and browser
// suites can both exercise the "first sign-up becomes the admin" flow.
const API_PORT = 3100;
const UI_PORT = 3101;

const server = (port: number, name: string) => ({
  command: `rm -rf ../../.data/${name} && pnpm exec next start --port ${port}`,
  url: `http://localhost:${port}/api/trpc/healthCheck`,
  reuseExistingServer: false,
  timeout: 120_000,
  stdout: "pipe" as const,
  env: {
    BETTER_AUTH_URL: `http://localhost:${port}`,
    DATABASE_URL: `file:../../.data/${name}/local.db`,
    // Left empty so the app creates and persists its own secret on first launch.
    BETTER_AUTH_SECRET: "",
  },
});

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  // The suites are serial and each starts from a fresh database, so a retry would re-run them
  // against a database that already has the admin account.
  retries: 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    {
      name: "api",
      testMatch: "api/**/*.spec.ts",
      use: { baseURL: `http://localhost:${API_PORT}` },
    },
    {
      name: "browser",
      testMatch: "ui/**/*.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${UI_PORT}` },
    },
  ],
  webServer: [server(API_PORT, "e2e-api"), server(UI_PORT, "e2e-ui")],
});

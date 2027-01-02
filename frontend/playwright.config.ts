import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PLAYWRIGHT_PORT || 4173);
const RESOLVER_PORT = Number(process.env.PLAYWRIGHT_RESOLVER_PORT || 4174);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
const start = `npm run start -- -H 127.0.0.1 -p ${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(executablePath && { launchOptions: { executablePath } }),
      },
    },
  ],
  webServer: {
    command: process.env.PLAYWRIGHT_SKIP_BUILD ? start : `npm run build && ${start}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 240000,
    env: {
      NEXT_PUBLIC_API_BASE_URL: "https://shortly.pixelatlas.online",
      SHORTLY_RESOLVER_ORIGIN: `http://127.0.0.1:${RESOLVER_PORT}`,
      PLAYWRIGHT_RESOLVER_PORT: String(RESOLVER_PORT),
      PORT: String(PORT),
    },
  },
});

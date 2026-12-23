import { defineConfig } from "@playwright/test";

const chrome = process.env.CHROME || "/run/current-system/sw/bin/google-chrome-stable";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 240_000,
  reporter: "line",
  use: { baseURL: "http://localhost:3302", launchOptions: { executablePath: chrome } },
  webServer: {
    command: "rm -rf .e2e && mkdir -p .e2e && cd .. && CGO_ENABLED=0 go build -o web/.e2e/formsette . && FORMSETTE_DB=web/.e2e/db FORMSETTE_ADDR=127.0.0.1:3302 FORMSETTE_BASE_URL=http://localhost:3302 web/.e2e/formsette",
    url: "http://localhost:3302/api/me",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});

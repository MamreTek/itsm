import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 35000,
  use: {
    actionTimeout: 8000,
    baseURL: "http://127.0.0.1:15295",
    viewport: { width: 1440, height: 960 },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "mvn -B -ntp compile exec:java",
    url: "http://127.0.0.1:15295/api/v1/state",
    env: { ITSM_PORT: "15295", ITSM_DB: "./target/e2e-" + Date.now() },
    timeout: 180000,
  },
});

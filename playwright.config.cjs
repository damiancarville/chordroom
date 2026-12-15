const { defineConfig } = require("@playwright/test");
const path = require("node:path");

module.exports = defineConfig({
  testDir: path.join(__dirname, "e2e"),
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: "list",
  use: {
    channel: "msedge",
    headless: true,
    launchOptions: { chromiumSandbox: true },
    viewport: { width: 1440, height: 1100 },
    screenshot: "only-on-failure",
  },
});

const { chromium } = require("@playwright/test");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

async function main() {
  const svg = await readFile(path.join(__dirname, "..", "icons", "icon.svg"), "utf8");
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const [size, name] of [[180, "apple-touch-icon"], [192, "icon-192"], [512, "icon-512"]]) {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<style>html,body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
      await page.screenshot({ path: path.join(__dirname, "..", "icons", `${name}.png`) });
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error("Could not generate Chordroom icons:", error);
  process.exitCode = 1;
});

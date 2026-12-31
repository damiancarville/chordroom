const { test, expect } = require("@playwright/test");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { createServer } = require("../tools/serve.cjs");

let server;
let appUrl;
let revision;
let failIcon;
let pageErrors;

test.beforeAll(async () => {
  const workerSource = await readFile(path.join(__dirname, "..", "sw.js"), "utf8");
  server = createServer("/chordroom/");
  const serveApp = server.listeners("request")[0];
  server.removeListener("request", serveApp);
  server.on("request", (request, response) => {
    if (request.url === "/chordroom/sw.js") {
      response.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
      response.end(workerSource.replace(/const VERSION = "[^"]+";/, `const VERSION = "${revision}";`));
    } else if (failIcon && request.url === "/chordroom/icons/icon-512.png") {
      response.writeHead(503);
      response.end("Offline test: icon download failed");
    } else {
      void serveApp(request, response);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  appUrl = `http://127.0.0.1:${server.address().port}/chordroom/`;
});

test.afterAll(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test.beforeEach(async ({ page }) => {
  revision = "v1";
  failIcon = false;
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

async function openReady(page) {
  await page.goto(appUrl);
  await expect(page.locator("#startup-notice")).toBeHidden();
  await expect(page.locator("#offline-status")).toContainText("Ready for offline use");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.locator("#footer-help").click();
  await page.getByRole("button", { name: "All tools", exact: true }).click();
}

test("installed app opens at the repository path, saves and plays offline with valid icons", async ({ page, context, request }) => {
  await openReady(page);
  const manifestUrl = await page.locator('link[rel="manifest"]').evaluate((link) => link.href);
  const manifest = await (await request.get(manifestUrl)).json();
  expect(new URL(manifest.start_url, manifestUrl).href).toBe(appUrl);
  expect(new URL(manifest.scope, manifestUrl).href).toBe(appUrl);
  expect(manifest.display).toBe("standalone");
  for (const [asset, size] of [["icons/apple-touch-icon.png", 180], ["icons/icon-192.png", 192], ["icons/icon-512.png", 512]]) {
    const response = await request.get(new URL(asset, appUrl).href);
    expect(response.ok()).toBe(true);
    const png = await response.body();
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
  }
  await page.locator("#tempo-number").fill("111");
  await page.locator("#tempo-number").press("Tab");
  await page.locator("#drum-clear").click();
  await page.getByRole("button", { name: "Kick, count 1 a", exact: true }).click();
  await page.locator("#key-select").selectOption("F");
  await page.locator(".melody-step").first().click();
  await page.locator('[data-melody-note="70"]').click();
  await page.locator("#melody-note-apply").click();
  await page.locator("#lyric-name").fill("Offline verse");
  await page.locator("#lyric-name").press("Tab");
  await page.locator("#lyrics").fill("Words saved offline");
  await page.locator("#song-notes").fill("Try this on the train");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#offline-status")).toContainText("Offline - using the downloaded app");
  await expect(page.locator("#tempo-number")).toHaveValue("111");
  await expect(page.getByRole("button", { name: "Kick, count 1 a", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#key-select")).toHaveValue("F");
  await expect(page.locator("#lyric-name")).toHaveValue("Offline verse");
  await expect(page.locator("#lyrics")).toHaveValue("Words saved offline");
  await expect(page.locator("#song-notes")).toHaveValue("Try this on the train");
  await page.locator("#melody-listen").click();
  await expect(page.locator("#melody-listen-status")).toContainText("Listening");
  await page.locator("#melody-stop").click();
  await expect(page.locator(".melody-step").first()).toHaveAttribute("data-midi", "70");
  await page.locator("#melody-copy").click();
  await page.locator("#melody-select-all").check();
  await page.locator("#melody-paste").click();
  await expect(page.locator('[data-melody-step="0"][data-midi="70"]')).toHaveCount(4);
  await page.locator("#play-button").click();
  await expect(page.locator("#session-elapsed")).toHaveText("0:01", { timeout: 5000 });
  await page.locator("#stop-button").click();
  await page.locator("#sound-help summary").click();
  await page.locator("#test-sound").click();
  await expect(page.locator("#sound-test-status")).toContainText("Engine: running.");
  const download = page.waitForEvent("download");
  await page.locator("#export-button").click();
  const file = await download;
  const session = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(session.tempo).toBe(111);
  expect(session.progressions[0].band.drums.grid["4/4"].kick[3]).toBe(true);
  expect(session.progressions[0].key).toBe("F");
  expect(session.progressions[0].chords[3].melody[0][0]).toBe(70);
  await page.locator("#import-file").setInputFiles({
    name: "offline-song.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(session)),
  });
  await page.locator("#confirm-action").click();
  await expect(page.locator("#session-picker option")).toHaveCount(2);
  await page.goto(new URL("index.html", appUrl).href);
  await expect(page.locator("#startup-notice")).toBeHidden();
  await expect(page.locator("#tempo-number")).toHaveValue("111");
  await expect(page.locator("#key-select")).toHaveValue("F");
  await expect(page.locator(".melody-step").first()).toHaveAttribute("data-midi", "70");
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("an update waits for open songs to close, then activates without deleting saves or other caches", async ({ page, context }) => {
  await openReady(page);
  await page.locator("#tempo-number").fill("117");
  await page.locator("#tempo-number").press("Tab");
  await page.evaluate(() => caches.open("another-app:keep-me"));
  revision = "v2";
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await expect(page.locator("#offline-status")).toContainText("Update downloaded");
  await expect(page.locator("#tempo-number")).toHaveValue("117");
  const before = await page.evaluate(() => caches.keys());
  expect(before).toContain(`chordroom:${appUrl}:v1`);
  expect(before).toContain(`chordroom:${appUrl}:v2`);
  const reopened = await context.newPage();
  reopened.on("pageerror", (error) => pageErrors.push(error.message));
  await reopened.goto(new URL("../", appUrl).href);
  await page.close();
  await expect.poll(() => reopened.evaluate(async () =>
    (await caches.keys()).some((name) => name.endsWith(":v1")))).toBe(false);
  await reopened.goto(appUrl);
  await expect(reopened.locator("#offline-status")).toContainText("Ready for offline use");
  await expect(reopened.locator("#tempo-number")).toHaveValue("117");
  expect(await reopened.evaluate(() => caches.keys())).toEqual(expect.arrayContaining(["another-app:keep-me", `chordroom:${appUrl}:v2`]));
});

test("the focused Words workspace reopens offline with writing preserved and advanced controls collapsed", async ({ page, context }) => {
  await openReady(page);
  await page.getByRole("button", { name: "Words", exact: true }).click();
  await page.locator("#lyrics").fill("Words for the journey");
  await page.locator("#notes-panel > summary").click();
  await page.locator("#song-notes").fill("Try a slower chorus");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-view="words"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#lyrics")).toHaveValue("Words for the journey");
  await expect(page.locator("#lyric-copy")).toBeHidden();
  await expect(page.locator("#vocal-offset")).toBeHidden();
  await expect(page.locator("#song-notes")).toBeHidden();
  await page.locator("#notes-panel > summary").click();
  await expect(page.locator("#song-notes")).toHaveValue("Try a slower chorus");
  await expect(page.locator("#offline-status")).toContainText("Offline");
});

test("a failed offline update is reported and leaves the working version intact", async ({ page, context }) => {
  await openReady(page);
  revision = "v3";
  failIcon = true;
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await expect(page.locator("#offline-status")).toContainText("offline download did not finish");
  await expect(page.locator("#offline-status")).toContainText("previously downloaded version remains available");
  const names = await page.evaluate(() => caches.keys());
  expect(names).toContain(`chordroom:${appUrl}:v1`);
  expect(names).not.toContain(`chordroom:${appUrl}:v3`);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#startup-notice")).toBeHidden();
  await expect(page.locator(".chord-card")).toHaveCount(4);
});

test("phone layout provides readable inputs and touch-sized drum steps without page overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openReady(page);
  await page.locator("#install-help summary").click();
  await expect(page.locator("#install-help")).toContainText("Add to Home Screen");
  for (const selector of ["#tap-tempo", "#play-button", "#stop-button", ".drum-step", "#meter-select", "#key-select", ".melody-step", "#melody-listen", "#vocal-record", "#lyric-add"]) {
    const box = await page.locator(selector).first().boundingBox();
    expect(box.height, selector).toBeGreaterThanOrEqual(44);
  }
  const drum = await page.locator(".drum-step").first().boundingBox();
  expect(drum.width).toBeGreaterThanOrEqual(44);
  for (const selector of ["#meter-select", "#key-select", "#session-picker", "#lyrics", "#lyric-name", "#song-notes"]) {
    expect(await page.locator(selector).evaluate((element) => parseFloat(getComputedStyle(element).fontSize)), selector).toBeGreaterThanOrEqual(16);
  }
  await page.getByRole("button", { name: "Kick, count 4 a", exact: true }).click();
  await expect(page.getByRole("button", { name: "Kick, count 4 a", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

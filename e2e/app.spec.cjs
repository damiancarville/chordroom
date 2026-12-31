const { test, expect } = require("@playwright/test");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const fs = require("node:fs/promises");
const Music = require("../music.js");

const appUrl = process.env.CHORDROOM_URL || pathToFileURL(path.resolve(__dirname, "..", "index.html")).href;
const storageKey = "chordroom.session.v1";
const libraryKey = "chordroom.library.v1";
let pageErrors;

async function seed(page, session) {
  await page.evaluate(({ key, library, value }) => {
    localStorage.removeItem(library);
    localStorage.setItem(key, value);
  }, { key: storageKey, library: libraryKey, value: JSON.stringify(session) });
  await page.reload();
  await expect(page.locator("#progression-name")).toHaveValue(session.progressions[0].name);
}

async function nameSession(page, name, create = false) {
  await page.locator(create ? "#new-session" : "#rename-session").click();
  await page.getByLabel("Session name", { exact: true }).fill(name);
  await page.locator("#save-session-name").click();
  await expect(page.locator("#session-dialog")).toBeHidden();
}

function melodyNote(page, bar, count) {
  return page.locator("[data-melody-bar]").nth(bar - 1).locator(`[data-melody-step="${count - 1}"]`);
}

async function setMelodyNote(page, bar, count, midi) {
  await melodyNote(page, bar, count).click();
  await page.locator(`#melody-note-options [data-melody-note="${midi}"]`).click();
  await page.locator("#melody-note-apply").click();
  await expect(page.locator("#melody-note-dialog")).toBeHidden();
}

async function checkMelodyBars(page, bars) {
  const none = page.locator("#melody-select-none");
  if (await none.isEnabled()) await none.click();
  for (const bar of bars) await page.getByLabel(`Select melody bar ${bar}`, { exact: true }).check();
}

async function syntheticMicrophone(page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const oscillator = context.createOscillator();
      const output = context.createMediaStreamDestination();
      oscillator.frequency.value = 220;
      oscillator.connect(output);
      oscillator.start();
      return output.stream;
    };
  });
}

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(appUrl);
  await expect(page.locator(".chord-card")).toHaveCount(4);
  await expect(page.locator("#startup-notice")).toBeHidden();
  await page.locator("#help-button").click();
  await page.getByRole("button", { name: "All tools", exact: true }).click();
});

test.afterEach(async () => {
  expect(pageErrors).toEqual([]);
});

test("focused phone workspace switches tools without interrupting playback or losing song context", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => { sessionStorage.removeItem("chordroom.view"); sessionStorage.removeItem("chordroom.workspace"); });
  await page.reload();
  await expect(page.locator("#arrangement")).not.toHaveAttribute("open", "");
  await expect(page.locator("#chords-panel")).toBeVisible();
  await expect(page.locator("#band-parts")).toBeHidden();
  await expect(page.locator("#save-status")).toBeVisible();
  await page.locator("#band-panel > summary").click();
  await expect(page.locator("#chords-panel")).toBeVisible();
  await page.locator("#enable-band").click();
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await page.getByRole("button", { name: "Words", exact: true }).click();
  await expect(page.locator("#progression-name")).toHaveValue("Sunday morning");
  await page.locator("#lyrics").fill("A song written on my phone");
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await expect(page.locator("#playing-lyrics")).toHaveText("A song written on my phone");
  await page.locator("#stop-button").click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Words", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#lyrics")).toHaveValue("A song written on my phone");
  await page.getByRole("button", { name: "Edit tempo and time signature", exact: true }).click();
  await expect(page.getByRole("button", { name: "Music", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#timing-panel")).toHaveAttribute("open", "");
  await page.locator("#tempo-number").fill("120");
  await page.locator("#tempo-number").press("Tab");
  await expect(page.locator("#tempo-hint")).toContainText("0.50 seconds");
  await expect(page.locator("#transport-tempo")).toHaveText("120 BPM / 4/4");
  await page.getByRole("button", { name: "Melody", exact: true }).click();
  await setMelodyNote(page, 1, 1, "72");
  await page.getByRole("button", { name: "Music", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("focused-phone-workspace.png"), fullPage: true });
});

test("Undo and Redo preserve later tempo, volume, looping, metronome and lyrics in the UI and save", async ({ page }) => {
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await page.locator("#tempo-number").fill("137");
  await page.locator("#tempo-number").press("Tab");
  await page.locator("#volume").focus();
  await page.locator("#volume").press("Home");
  await expect(page.locator("#mix-warning")).toContainText("Master volume is at zero");
  await page.locator("#volume").press("ArrowRight");
  await expect(page.locator("#mix-warning")).toBeHidden();
  await page.locator("#metronome").check();
  await page.locator("#continuous").check();
  await page.locator("#lyrics").fill("Keep these words");
  await page.locator("#undo-button").click();
  await expect(page.getByLabel("Bars for chord 1", { exact: true })).toHaveValue("1");
  await expect(page.locator("#tempo-number")).toHaveValue("137");
  await expect(page.locator("#volume")).toHaveValue("1");
  await expect(page.locator("#metronome")).toBeChecked();
  await expect(page.locator("#continuous")).toBeChecked();
  await page.locator("#redo-button").click();
  await expect(page.getByLabel("Bars for chord 1", { exact: true })).toHaveValue("2");
  await page.reload();
  await expect(page.locator("#tempo-number")).toHaveValue("137");
  await expect(page.locator("#lyrics")).toHaveValue("Keep these words");
  await expect(page.locator("#volume")).toHaveValue("1");
});

test("keyboard focus survives melody, mixer, duration and chord-reorder edits", async ({ page }) => {
  const note = melodyNote(page, 1, 1);
  await setMelodyNote(page, 1, 1, "72");
  await expect(note).toBeFocused();
  const bass = page.getByLabel("Bass level", { exact: true });
  await bass.focus();
  await bass.press("ArrowRight");
  await bass.press("ArrowRight");
  await expect(bass).toBeFocused();
  await expect(bass).toHaveValue("72");
  const duration = page.getByLabel("Bars for chord 1", { exact: true });
  await duration.focus();
  await duration.selectOption("2");
  await expect(duration).toBeFocused();
  const first = await page.locator(".chord-card").first().getAttribute("data-chord-id");
  await page.getByRole("button", { name: "Move chord 1 right", exact: true }).click();
  await expect(page.locator(`[data-chord-id="${first}"] [data-action="right"]`)).toBeFocused();
});

test("large exported sessions can be reopened after explicit read confirmation", async ({ page }, testInfo) => {
  const song = Music.defaultSession();
  song.progressions[0].lyrics = "A".repeat(1_010_000);
  await seed(page, song);
  const download = page.waitForEvent("download");
  await page.locator("#export-button").click();
  const filename = testInfo.outputPath("large-song.json");
  await (await download).saveAs(filename);
  await page.locator("#import-file").setInputFiles(filename);
  await expect(page.locator("#confirm-title")).toHaveText("Read this large session file?");
  await page.locator("#confirm-action").click();
  await expect(page.locator("#confirm-title")).toHaveText("Open this session?");
  await page.locator("#confirm-action").click();
  await expect(page.locator("#session-picker option")).toHaveCount(2);
  expect(await page.locator("#lyrics").inputValue()).toBe(song.progressions[0].lyrics);
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("audio startup timeout releases Play and a subsequent user tap can recover", async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    const NativeContext = globalThis.AudioContext;
    globalThis.holdAudioStart = true;
    globalThis.AudioContext = class extends NativeContext {
      get state() { return globalThis.holdAudioStart ? "suspended" : super.state; }
      resume() { return globalThis.holdAudioStart ? new Promise(() => {}) : super.resume(); }
    };
  });
  await page.locator("#play-button").click();
  await expect(page.locator("#play-button")).toBeDisabled();
  await page.clock.fastForward(8001);
  await expect(page.locator("#play-button")).toBeEnabled();
  await expect(page.locator("#error-banner")).toContainText("Audio took too long to start");
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await page.evaluate(() => { globalThis.holdAudioStart = false; });
  await page.locator("#dismiss-error").click();
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await page.locator("#stop-button").click();
});

test("every editing view fits narrow phones, tablets and desktops with visible save feedback", async ({ page }) => {
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const view of ["Music", "Melody", "Words"]) {
      await page.getByRole("button", { name: view, exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${view} at ${width}px`).toBe(true);
      await expect(page.locator("#save-status")).toBeInViewport();
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Storage is full", "QuotaExceededError"); };
  });
  await page.locator("#lyrics").fill("Keep my unsaved song");
  await expect(page.locator("#save-status")).toHaveText("Not saved locally");
  await expect(page.locator("#save-status")).toBeInViewport();
  await expect(page.locator("#export-button")).toBeInViewport();
});

test("the focused workspace exposes three choices and puts notes and words ahead of advanced controls", async ({ page }, testInfo) => {
  await page.evaluate(() => {
    sessionStorage.removeItem("chordroom.workspace");
    sessionStorage.setItem("chordroom.view", "all");
  });
  await page.reload();
  await expect(page.locator("#song-navigation button")).toHaveText(["Music", "Melody", "Words"]);
  await expect(page.locator('[data-view="music"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#band-parts")).toBeHidden();
  await expect(page.locator("#tempo-number")).toBeHidden();
  await expect(page.locator("#preset-list")).toBeHidden();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("button", { name: "Melody", exact: true }).click();
    await expect(page.locator("#melody-copy")).toBeHidden();
    await expect(page.locator("#melody-volume")).toBeHidden();
    await expect(page.locator("#melody-follow")).toBeHidden();
    await expect(page.locator("#melody-stop")).toBeHidden();
    await expect(page.locator("#melody-listen")).toHaveText("Listen to bar 1");
    const sheet = await page.locator("#melody-sheet").boundingBox();
    const panel = await page.locator("#melody-panel").boundingBox();
    expect(sheet.y - panel.y).toBeLessThan(width < 400 ? 230 : 180);
    await page.screenshot({ path: testInfo.outputPath(`simplified-melody-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Words", exact: true }).click();
    await expect(page.locator("#lyrics")).toBeVisible();
    expect((await page.locator("#lyrics").boundingBox()).height).toBeGreaterThanOrEqual(240);
    await expect(page.locator("#lyric-copy")).toBeHidden();
    await expect(page.locator("#lyric-links")).toBeHidden();
    await expect(page.locator("#song-notes")).toBeHidden();
    await expect(page.locator("#vocal-offset")).toBeHidden();
    await expect(page.locator("#vocal-more")).toBeHidden();
    await expect(page.locator("#vocal-record")).toHaveText("Record a vocal");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`simplified-words-${width}.png`), fullPage: true });
  }
  await page.locator("#lyric-name").fill("Verse 1");
  await page.locator("#lyric-name").press("Tab");
  await page.locator("#lyrics").fill("A simpler space to write");
  await page.locator("#notes-panel > summary").focus();
  await page.keyboard.press("Enter");
  await page.locator("#song-notes").fill("Keep this idea");
  await page.locator("#lyric-section-options > summary").click();
  await page.locator("#lyric-copy").click();
  await expect(page.locator("#lyric-outline button")).toHaveText(["Verse 1", "Verse 1 copy"]);
  await page.locator("#lyric-backing-options > summary").click();
  await expect(page.locator("#lyric-links input:checked")).toHaveCount(1);
  await page.reload();
  await expect(page.locator('[data-view="words"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#song-notes")).toHaveValue("Keep this idea");
  await expect(page.locator("#song-notes")).toBeHidden();
  await expect(page.locator("#lyrics")).toHaveValue("A simpler space to write");
});

test("phrase listening clearly names the selected bars without expanding editing controls", async ({ page }) => {
  await page.getByRole("button", { name: "Melody", exact: true }).click();
  await page.getByLabel("Select melody bar 1", { exact: true }).uncheck();
  await page.getByLabel("Select melody bar 2", { exact: true }).check();
  await page.getByLabel("Select melody bar 3", { exact: true }).check();
  await expect(page.locator("#melody-listen")).toHaveText("Listen to bars 2-3");
  await page.locator("#melody-listen").click();
  await expect(page.locator("#playback-target")).toContainText("Melody preview / Sunday morning / bars 2-3");
  await expect(page.locator("#melody-stop")).toBeVisible();
  await expect(page.locator("#melody-copy")).toBeHidden();
  await page.locator("#melody-stop").click();
  await expect(page.locator("#melody-stop")).toBeHidden();
  await expect(page.locator("#playback-target")).toHaveText("Song / from Sunday morning");
  await page.locator("#melody-edit-options > summary").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#melody-suggest")).toBeVisible();
  await page.locator("#melody-suggest").click();
  await expect(melodyNote(page, 2, 1)).toHaveAttribute("data-midi", "65");
});

test("Words shows one vocal take at a time without dropping older takes from playback or backups", async ({ page }) => {
  await page.getByRole("button", { name: "Words", exact: true }).click();
  await page.evaluate(async (key) => {
    const library = JSON.parse(localStorage.getItem(key));
    const song = library.sessions.find((item) => item.id === library.activeId).session;
    const section = song.progressions[0];
    const buffer = { numberOfChannels: 1, length: 4410, sampleRate: 44100, getChannelData: () => new Float32Array(4410) };
    const blob = ChordVocals.wav(buffer);
    await new ChordVocals.TakeStore().putAll(["First idea", "Second idea"].map((name, index) => ({
      id: `take-${index}`, sessionId: library.activeId, progressionId: section.id,
      signature: ChordVocals.signature(song, section), duration: 0.1, offset: 0, name, blob,
    })));
  }, libraryKey);
  const savedSong = await page.evaluate((key) => localStorage.getItem(key), libraryKey);
  await page.locator("#vocal-settings > summary").click();
  await page.locator("#vocal-refresh").click();
  await expect(page.locator("#vocal-more")).toBeVisible();
  await expect(page.locator("#vocal-takes article")).toHaveCount(1);
  await expect(page.locator("#vocal-takes")).toContainText("Second idea");
  await expect(page.locator('[data-take-action="download"]')).toBeHidden();
  await expect(page.locator("#vocal-record")).toHaveText("Record again");
  await page.locator("#vocal-more > summary").click();
  await page.locator("#vocal-take-picker").focus();
  await page.locator("#vocal-take-picker").selectOption("take-0");
  await expect(page.locator("#vocal-takes")).toContainText("First idea");
  await expect(page.locator("#vocal-take-picker")).toBeFocused();
  await page.locator('[data-take-action="play"]').click();
  await expect(page.locator("#vocal-status")).toContainText("Listening to voice");
  await page.locator("#vocal-stop").click();
  await page.locator("#vocal-takes summary").click();
  const [voice] = await Promise.all([page.waitForEvent("download"), page.locator('[data-take-action="download"]').click()]);
  expect((await fs.readFile(await voice.path())).subarray(0, 4).toString()).toBe("RIFF");
  const [backup] = await Promise.all([page.waitForEvent("download"), page.locator("#export-button").click()]);
  const exported = JSON.parse(await fs.readFile(await backup.path(), "utf8"));
  expect(exported.takes.map((take) => take.name)).toEqual(["First idea", "Second idea"]);
  expect(await page.evaluate((key) => localStorage.getItem(key), libraryKey)).toBe(savedSong);
  await page.locator('[data-take-action="delete"]').click();
  await page.locator("#confirm-action").click();
  await expect(page.locator("#vocal-takes")).toContainText("Second idea");
  await expect(page.locator("#vocal-more")).toBeHidden();
  expect(await page.evaluate(async () => (await new ChordVocals.TakeStore().list(JSON.parse(localStorage.getItem("chordroom.library.v1")).activeId)).length)).toBe(1);
});

test("edit chords, bar lengths, order, instrument and play count, then undo", async ({ page }) => {
  await page.getByRole("button", { name: "Edit chord 1: C", exact: true }).click();
  await page.getByRole("button", { name: "Choose D minor: D, F, A", exact: true }).click();
  await page.getByRole("button", { name: "Update chord", exact: true }).click();
  await expect(page.locator(".chord-name").first()).toHaveText("Dm");
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await expect(page.locator("#session-duration")).toHaveText("0:52");
  await page.getByRole("button", { name: "Move chord 1 right", exact: true }).click();
  await expect(page.locator(".chord-name").nth(1)).toHaveText("Dm");
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await expect(page.getByRole("button", { name: "Piano", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator("#repeat-count").fill("2");
  await page.locator("#repeat-count").press("Tab");
  await expect(page.locator("#session-duration")).toHaveText("0:26");
  await page.getByRole("button", { name: "Remove chord 4", exact: true }).click();
  await expect(page.locator(".chord-card")).toHaveCount(3);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".chord-card")).toHaveCount(4);
  await expect(page.locator("#repeat-count")).toHaveValue("2");
});

test("add, rename, duplicate, arrange, and delete progressions without losing the last one", async ({ page }) => {
  await page.locator("#add-progression").click();
  await expect(page.locator(".progression-item")).toHaveCount(2);
  await expect(page.locator(".chord-card")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Remove chord 1", exact: true })).toBeDisabled();
  await page.locator("#progression-name").fill("My chorus");
  await page.locator("#progression-name").press("Tab");
  await page.locator("#duplicate-progression").click();
  await expect(page.locator("#progression-name")).toHaveValue("My chorus copy");
  await page.getByRole("button", { name: "Move My chorus copy earlier", exact: true }).click();
  await expect(page.locator(".progression-title").nth(1)).toHaveText("My chorus copy");
  await page.locator("#delete-progression").click();
  await page.locator("#confirm-action").click();
  await expect(page.locator(".progression-item")).toHaveCount(2);
  await page.locator("#add-chord").click();
  await page.getByRole("button", { name: "Choose G major: G, B, D", exact: true }).click();
  await page.locator("#apply-chord").click();
  await expect(page.locator(".chord-card")).toHaveCount(2);
  await expect(page.locator(".chord-name").last()).toHaveText("G");
});

test("local saving survives reload with meter, tempo, name, style and instrument intact", async ({ page }) => {
  await page.locator("#progression-name").fill("Quiet practice");
  await page.locator("#progression-name").press("Tab");
  await page.locator("#meter-select").selectOption("6/8");
  await page.locator("#tempo-number").fill("123");
  await page.locator("#tempo-number").press("Tab");
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.locator("#pattern-select").selectOption("arpeggio");
  await page.locator("#metronome").check();
  await page.locator("#continuous").check();
  await page.reload();
  await expect(page.locator("#progression-name")).toHaveValue("Quiet practice");
  await expect(page.locator("#tempo-number")).toHaveValue("123");
  await expect(page.locator("#meter-select")).toHaveValue("6/8");
  await expect(page.locator("#pattern-select")).toHaveValue("arpeggio");
  await expect(page.locator("#beat-dots .beat-dot")).toHaveCount(6);
  await expect(page.locator("#metronome")).toBeChecked();
  await expect(page.locator("#continuous")).toBeChecked();
  await expect(page.getByRole("button", { name: "Piano", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#save-status")).toHaveText("Saved on this device");
});

test("exported session files import after confirmation; malformed files leave the session unchanged", async ({ page }, testInfo) => {
  await nameSession(page, "Evening & ideas");
  await page.locator("#progression-name").fill("A keeper");
  await page.locator("#progression-name").press("Tab");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export-button").click(),
  ]);
  const exportPath = testInfo.outputPath("session.json");
  await download.saveAs(exportPath);
  const saved = await fs.readFile(exportPath, "utf8");
  expect(Music.validateSession(JSON.parse(saved)).progressions[0].name).toBe("A keeper");
  expect(JSON.parse(saved).name).toBe("Evening & ideas");
  expect(download.suggestedFilename()).toBe("Evening-ideas.json");
  const originalId = await page.locator("#session-picker").inputValue();
  await page.locator("#progression-name").fill("A different idea");
  await page.locator("#progression-name").press("Tab");
  await page.locator("#import-file").setInputFiles({ name: "session.json", mimeType: "application/json", buffer: Buffer.from(saved) });
  await expect(page.locator("#confirm-dialog")).toBeVisible();
  await expect(page.locator("#progression-name")).toHaveValue("A different idea");
  await page.locator("#confirm-action").click();
  await expect(page.locator("#progression-name")).toHaveValue("A keeper");
  await expect(page.locator("#session-picker option")).toHaveCount(2);
  await page.locator("#import-file").setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from('{"version":1,"tempo":0}') });
  await expect(page.locator("#error-banner")).toBeVisible();
  await expect(page.locator("#progression-name")).toHaveValue("A keeper");
  await page.locator("#session-picker").selectOption(originalId);
  await expect(page.locator("#progression-name")).toHaveValue("A different idea");
});

test("corrupt local data is reported and preserved instead of overwritten by autosave", async ({ page }) => {
  await page.evaluate(({ key, library }) => {
    localStorage.removeItem(library);
    localStorage.setItem(key, "{bad json");
  }, { key: storageKey, library: libraryKey });
  await page.reload();
  await expect(page.locator("#error-banner")).toContainText("has not been overwritten");
  await expect(page.locator("#save-status")).toHaveText("Not saved locally");
  await page.locator("#add-progression").click();
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe("{bad json");
});

test("legacy music migrates intact; named sessions keep independent edits across switches and reloads", async ({ page }) => {
  const legacy = Music.defaultSession();
  delete legacy.name;
  legacy.tempo = 117;
  legacy.meter = "3/4";
  legacy.progressions[0].name = "Original verse";
  legacy.progressions[0].instrument = "piano";
  await seed(page, legacy);
  await expect(page.locator("#session-picker option:checked")).toHaveText("My first session");
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(JSON.stringify(legacy));
  await nameSession(page, "First song");
  const firstId = await page.locator("#session-picker").inputValue();
  await page.locator("#new-session").click();
  await page.locator("#session-name").fill("   ");
  await page.locator("#save-session-name").click();
  await expect(page.locator("#session-dialog")).toBeVisible();
  await expect(page.locator("#session-picker option")).toHaveCount(1);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await nameSession(page, "Second song", true);
  await expect(page.locator("#session-picker option")).toHaveCount(2);
  await expect(page.locator("#tempo-number")).toHaveValue("92");
  await page.locator("#add-progression").click();
  await page.locator("#progression-name").fill("New chorus");
  await page.locator("#progression-name").press("Tab");
  await page.locator("#tempo-number").fill("140");
  await page.locator("#tempo-number").press("Tab");
  const secondId = await page.locator("#session-picker").inputValue();
  await page.reload();
  await expect(page.locator("#session-picker")).toHaveValue(secondId);
  await expect(page.locator("#tempo-number")).toHaveValue("140");
  await expect(page.locator(".progression-item")).toHaveCount(2);
  await page.locator("#add-progression").click();
  await expect(page.locator("#undo-button")).toBeEnabled();
  await page.locator("#play-button").click();
  await expect(page.locator("#session-elapsed")).not.toHaveText("0:00", { timeout: 3500 });
  await page.locator("#session-picker").selectOption(firstId);
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await expect(page.locator("#session-elapsed")).toHaveText("0:00");
  await expect(page.locator("#undo-button")).toBeDisabled();
  await expect(page.locator("#tempo-number")).toHaveValue("117");
  await expect(page.locator("#meter-select")).toHaveValue("3/4");
  await expect(page.locator("#progression-name")).toHaveValue("Original verse");
  await expect(page.getByRole("button", { name: "Piano", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator("#session-picker").selectOption(secondId);
  await expect(page.locator(".progression-title").nth(1)).toHaveText("New chorus");
  await expect(page.locator(".progression-item")).toHaveCount(3);
  await expect(page.locator("#tempo-number")).toHaveValue("140");
  await page.reload();
  await expect(page.locator("#session-picker option")).toHaveText(["First song", "Second song"]);
});

test("renaming does not stop playback and progression Undo does not revert the session name", async ({ page }) => {
  await page.locator("#add-progression").click();
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await nameSession(page, "<Evening & ideas>");
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await expect(page.locator("#session-picker option:checked")).toHaveText("<Evening & ideas>");
  await page.locator("#undo-button").click();
  await expect(page.locator(".progression-item")).toHaveCount(1);
  await expect(page.locator("#session-picker option:checked")).toHaveText("<Evening & ideas>");
  await page.reload();
  await expect(page.locator("#session-picker option:checked")).toHaveText("<Evening & ideas>");
});

test("storage failure blocks switching and creation without losing open edits", async ({ page }) => {
  const firstId = await page.locator("#session-picker").inputValue();
  await nameSession(page, "Second song", true);
  const secondId = await page.locator("#session-picker").inputValue();
  const saved = await page.evaluate((key) => localStorage.getItem(key), libraryKey);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Storage is full", "QuotaExceededError"); };
  });
  await page.locator("#progression-name").fill("Unsaved work");
  await page.locator("#progression-name").press("Tab");
  await expect(page.locator("#save-status")).toHaveText("Not saved locally");
  await page.locator("#session-picker").selectOption(firstId);
  await expect(page.locator("#session-picker")).toHaveValue(secondId);
  await expect(page.locator("#progression-name")).toHaveValue("Unsaved work");
  await page.locator("#new-session").click();
  await page.locator("#session-name").fill("Third song");
  await page.locator("#save-session-name").click();
  await expect(page.locator("#session-form-error")).toContainText("Could not save");
  await expect(page.locator("#session-dialog")).toBeVisible();
  await expect(page.locator("#session-picker option")).toHaveCount(2);
  expect(await page.evaluate((key) => localStorage.getItem(key), libraryKey)).toBe(saved);
});

test("a corrupt library remains untouched when editing or previewing an imported file", async ({ page }) => {
  await page.evaluate((key) => localStorage.setItem(key, "{broken library"), libraryKey);
  await page.reload();
  await expect(page.locator("#error-banner")).toContainText("has not been overwritten");
  await page.locator("#add-progression").click();
  const imported = { ...Music.defaultSession(), name: "Rescued file" };
  await page.locator("#import-file").setInputFiles({
    name: "rescue.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(imported)),
  });
  await page.locator("#confirm-action").click();
  await expect(page.locator("#session-picker option:checked")).toHaveText("Rescued file");
  await expect(page.locator("#save-status")).toHaveText("Not saved locally");
  expect(await page.evaluate((key) => localStorage.getItem(key), libraryKey)).toBe("{broken library");
});

test("another window's saved library is not overwritten by stale edits", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto(appUrl);
  await nameSession(other, "Saved in other window", true);
  const saved = await other.evaluate((key) => localStorage.getItem(key), libraryKey);
  await page.locator("#progression-name").fill("Edits still open");
  await page.locator("#progression-name").press("Tab");
  await expect(page.locator("#error-banner")).toContainText("changed in another window");
  await expect(page.locator("#progression-name")).toHaveValue("Edits still open");
  expect(await page.evaluate((key) => localStorage.getItem(key), libraryKey)).toBe(saved);
  await page.reload();
  await expect(page.locator("#session-picker option:checked")).toHaveText("Saved in other window");
});

test("the beginner chord picker shows notes and prevents out-of-key variations", async ({ page }) => {
  await expect(page.locator(".chord-tones").first()).toHaveText("Notes: C \u00b7 E \u00b7 G");
  await page.getByRole("button", { name: "Edit chord 1: C", exact: true }).click();
  await expect(page.locator("#root-picker button")).toHaveCount(7);
  await expect(page.locator("#root-picker strong")).toHaveText(["C", "Dm", "Em", "F", "G", "Am", "Bdim"]);
  await expect(page.locator("#preview-chord-notes")).toHaveText("Notes: C + E + G");
  await page.locator("#chord-colors summary").click();
  await expect(page.locator('[data-quality="minor"]')).toBeDisabled();
  await expect(page.locator('[data-quality="7"]')).toBeDisabled();
  await page.locator('[data-quality="maj7"]').click();
  await expect(page.locator("#preview-chord-notes")).toHaveText("Notes: C + E + G + B");
  await page.getByRole("button", { name: "Choose D minor: D, F, A", exact: true }).click();
  await expect(page.locator("#preview-chord-name")).toHaveText("Dm");
  await expect(page.locator('[data-quality="major"]')).toBeDisabled();
  await expect(page.locator('[data-quality="m7"]')).toBeEnabled();
  await page.getByRole("button", { name: "Choose G major: G, B, D", exact: true }).click();
  await page.locator('[data-quality="7"]').click();
  await expect(page.locator("#preview-chord-notes")).toHaveText("Notes: G + B + D + F");
  await page.locator("#apply-chord").click();
  await expect(page.locator(".chord-name").first()).toHaveText("G7");
  await expect(page.locator("#key-warning")).toBeHidden();
});

test("F-major chords and Bb melody can be edited, played, saved and imported", async ({ page }, testInfo) => {
  await page.locator("#key-select").selectOption("F");
  await expect(page.locator("#key-badge")).toHaveText("Key: F major");
  await expect(page.locator("#key-chords")).toContainText("F \u00b7 Gm \u00b7 Am \u00b7 Bb \u00b7 C \u00b7 Dm \u00b7 Edim");
  for (const [index, root, name] of [[0, 7, "Gm"], [1, 10, "Bb"], [2, 4, "Edim"], [3, 0, "C7"]]) {
    await page.locator(".chord-edit").nth(index).click();
    await expect(page.locator("#root-picker strong")).toHaveText(["F", "Gm", "Am", "Bb", "C", "Dm", "Edim"]);
    await page.locator(`#root-picker [data-root="${root}"]`).click();
    if (name === "C7") {
      await page.locator("#chord-colors summary").click();
      await expect(page.locator('[data-quality="maj7"]')).toBeDisabled();
      await page.locator('[data-quality="7"]').click();
      await expect(page.locator("#preview-chord-notes")).toHaveText("Notes: C + E + G + Bb");
    }
    await page.locator("#apply-chord").click();
    await expect(page.locator(".chord-name").nth(index)).toHaveText(name);
  }
  await expect(page.locator("#key-warning")).toBeHidden();
  await page.locator("#melody-select-all").check();
  await page.locator("#melody-suggest").click();
  for (const [bar, count] of [[1, 2], [2, 1], [3, 3], [4, 4]]) {
    await expect(melodyNote(page, bar, count)).toHaveAttribute("data-midi", "70");
  }
  await melodyNote(page, 1, 1).click();
  await expect(page.locator('[data-melody-note="71"]')).toHaveCount(0);
  await expect(page.locator('[data-melody-note="70"]')).toHaveText("Bb4");
  await page.locator('[data-melody-note="82"]').click();
  await page.locator("#melody-note-apply").click();
  await page.reload();
  await expect(page.locator("#key-select")).toHaveValue("F");
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "82");
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await expect(page.locator("#session-elapsed")).not.toHaveText("0:00", { timeout: 3500 });
  await page.locator("#stop-button").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export-button").click()]);
  const exported = testInfo.outputPath("f-major-song.json");
  await download.saveAs(exported);
  const saved = JSON.parse(await fs.readFile(exported, "utf8"));
  expect(saved.progressions[0].key).toBe("F");
  expect(saved.progressions[0].chords[0].melody[0][0]).toBe(82);
  await nameSession(page, "Another song", true);
  await expect(page.locator("#key-select")).toHaveValue("C");
  await page.locator("#import-file").setInputFiles(exported);
  await page.locator("#confirm-action").click();
  await expect(page.locator("#key-select")).toHaveValue("F");
  await expect(page.locator(".chord-name")).toHaveText(["Gm", "Bb", "Edim", "C7"]);
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "82");
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("key changes preserve existing chords and visible or hidden melody through Keep, Undo and reload", async ({ page }) => {
  const song = Music.defaultSession();
  delete song.progressions[0].key;
  song.progressions[0].chords[0].melody = [[71, null, null, null, 83, null], [82, null, null, null, null, null]];
  await seed(page, song);
  await expect(page.locator("#key-select")).toHaveValue("C");
  await page.locator("#key-select").selectOption("F");
  await expect(page.locator("#key-warning")).toContainText("1 saved chord uses notes outside F major");
  await expect(page.locator("#melody-key-warning")).toContainText("2 saved melody notes are outside F major");
  await expect(melodyNote(page, 1, 1)).toHaveClass(/out-of-key/);
  await melodyNote(page, 1, 1).click();
  await expect(page.locator('[data-melody-note="71"]')).toHaveText("Keep B4");
  await expect(page.locator('[data-melody-note="71"]')).toBeFocused();
  await page.locator('[data-melody-note="71"]').click();
  await page.locator("#melody-note-apply").click();
  await expect(page.locator("#melody-enabled")).not.toBeChecked();
  await page.locator("#undo-button").click();
  await expect(page.locator("#key-select")).toHaveValue("C");
  await expect(melodyNote(page, 1, 1)).not.toHaveClass(/out-of-key/);
  await page.locator("#redo-button").click();
  await expect(page.locator("#key-select")).toHaveValue("F");
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).sessions[0].session, libraryKey);
  expect(stored.progressions[0].chords).toEqual(song.progressions[0].chords);
  await setMelodyNote(page, 1, 1, "70");
  await page.locator("#key-select").selectOption("C");
  await page.reload();
  await expect(page.locator("#key-select")).toHaveValue("C");
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "70");
  await expect(page.locator("#melody-key-warning")).toContainText("2 saved melody notes are outside C major");
  await melodyNote(page, 1, 1).click();
  await expect(page.locator('[data-melody-note="70"]')).toHaveText("Keep Bb4");
  await expect(page.locator('[data-melody-note="71"]')).toHaveText("B4");
  await page.keyboard.press("Escape");
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "70");
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("progression keys stay independent while blank additions inherit, copies preserve and presets use C", async ({ page }) => {
  await page.locator("#key-select").selectOption("F");
  await page.locator("#add-progression").click();
  await expect(page.locator("#key-select")).toHaveValue("F");
  await expect(page.locator(".chord-name")).toHaveText(["F"]);
  await page.locator("#add-chord").click();
  await expect(page.locator("#preview-chord-name")).toHaveText("F");
  await page.keyboard.press("Escape");
  await setMelodyNote(page, 1, 1, "70");
  await page.locator("#melody-copy").click();
  await page.locator("#duplicate-progression").click();
  await expect(page.locator("#key-select")).toHaveValue("F");
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "70");
  await page.locator("#key-select").selectOption("C");
  await page.locator(".select-progression").nth(1).click();
  await expect(page.locator("#key-select")).toHaveValue("F");
  await expect(page.locator("#melody-key-warning")).toBeHidden();
  await expect(page.locator(".progression-item").nth(1).locator(".chord-key-warning")).toHaveCount(0);
  await page.getByRole("button", { name: "Add After hours progression", exact: true }).click();
  await expect(page.locator("#key-select")).toHaveValue("C");
  await expect(page.locator("#key-warning")).toBeHidden();
  await page.locator("#melody-paste").click();
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "70");
  await expect(page.locator("#melody-key-warning")).toContainText("outside C major");
  const keys = await page.evaluate((key) =>
    JSON.parse(localStorage.getItem(key)).sessions[0].session.progressions.map((item) => item.key), libraryKey);
  expect(keys).toEqual(["F", "F", "C", "C"]);
});

test("an existing out-of-key chord is preserved, flagged and corrected only on request", async ({ page }) => {
  const session = Music.defaultSession();
  session.progressions[0].chords[0] = Music.chord(0, "minor");
  await seed(page, session);
  await expect(page.locator("#key-warning")).toContainText("1 saved chord uses notes outside C major");
  await expect(page.locator(".chord-card.out-of-key")).toHaveCount(1);
  await expect(page.locator(".chord-name").first()).toHaveText("Cm");
  await page.getByRole("button", { name: "Edit chord 1: Cm", exact: true }).click();
  await expect(page.locator("#preview-chord-notes")).toHaveText("Notes: C + Eb + G");
  await expect(page.locator("#apply-chord")).toBeDisabled();
  await page.getByRole("button", { name: "Choose C major: C, E, G", exact: true }).click();
  await expect(page.locator("#apply-chord")).toBeEnabled();
  await page.locator("#apply-chord").click();
  await expect(page.locator(".chord-name").first()).toHaveText("C");
  await expect(page.locator("#key-warning")).toBeHidden();
});

test("real Web Audio produces finite, distinct, non-clipping piano and guitar signals", async ({ page }) => {
  const audio = await page.evaluate(async () => {
    const result = {};
    const signals = {};
    for (const instrument of ["piano", "guitar"]) {
      const context = new OfflineAudioContext(1, 44100 * 2, 44100);
      const output = context.createGain();
      output.gain.value = 0.65;
      output.connect(context.destination);
      const notes = ChordMusic.notes(ChordMusic.chord(), instrument);
      notes.forEach((note, index) => {
        ChordAudio.playNote(context, output, note, instrument, 0.01 + index * (instrument === "guitar" ? 0.013 : 0.002), 1.25, 0.9);
      });
      const buffer = await context.startRendering();
      const samples = buffer.getChannelData(0);
      let sum = 0;
      let peak = 0;
      let tail = 0;
      let valid = true;
      samples.forEach((value, index) => {
        sum += value * value;
        peak = Math.max(peak, Math.abs(value));
        if (index > samples.length - 4000) tail += Math.abs(value);
        if (!Number.isFinite(value)) valid = false;
      });
      result[instrument] = { rms: Math.sqrt(sum / samples.length), peak, tail, valid };
      const singleNote = new OfflineAudioContext(1, 44100, 44100);
      ChordAudio.playNote(singleNote, singleNote.destination, 60, instrument, 0, 0.9, 0.8);
      signals[instrument] = (await singleNote.startRendering()).getChannelData(0);
    }
    let difference = 0;
    let reference = 0;
    signals.piano.forEach((value, index) => {
      difference += (value - signals.guitar[index]) ** 2;
      reference += value * value;
    });
    result.normalizedDifference = Math.sqrt(difference / reference);
    return result;
  });
  for (const instrument of ["piano", "guitar"]) {
    expect(audio[instrument].valid).toBe(true);
    expect(audio[instrument].rms).toBeGreaterThan(0.01);
    expect(audio[instrument].peak).toBeLessThan(0.95);
    expect(audio[instrument].tail).toBe(0);
  }
  expect(audio.normalizedDifference).toBeGreaterThan(0.1);
});

test("rendered audio pulses match the displayed BPM in every meter", async ({ page }) => {
  const measurements = await page.evaluate(async () => {
    const results = [];
    for (const tempo of [60, 92, 120, 180, 220]) {
      for (const meter of ["4/4", "3/4", "6/8"]) {
        const session = ChordMusic.defaultSession();
        session.tempo = tempo;
        session.meter = meter;
        session.metronome = true;
        session.progressions[0].band.chords.enabled = false;
        const context = new OfflineAudioContext(1, Math.ceil((ChordMusic.barSeconds(session) * 2 + 0.2) * 44100), 44100);
        const transport = new ChordAudio.Transport();
        transport.context = context;
        transport.master = context.destination;
        transport.session = session;
        const counts = ChordMusic.METERS[meter].steps;
        for (let index = 0; index < counts * 2; index += 1) {
          transport.schedule({ ...ChordMusic.firstCursor(), bar: Math.floor(index / counts), step: index % counts },
            0.05 + index * ChordMusic.stepSeconds(session), false);
        }
        const data = (await context.startRendering()).getChannelData(0);
        const onsets = [];
        for (let index = 0; index < data.length; index += 1) {
          if (Math.abs(data[index]) > 0.005 && (!onsets.length || index - onsets.at(-1) > 44100 * 0.06)) onsets.push(index);
        }
        const interval = (onsets.at(-1) - onsets[0]) / (onsets.length - 1) / 44100;
        results.push({ tempo, meter, count: onsets.length, expectedCount: counts * 2,
          measured: 60 / (interval * ChordMusic.METERS[meter].subdivision) });
      }
    }
    return results;
  });
  for (const result of measurements) {
    expect(result.count, JSON.stringify(result)).toBe(result.expectedCount);
    expect(Math.abs(result.measured - result.tempo), JSON.stringify(result)).toBeLessThan(0.1);
  }
  console.log("Rendered pulse BPM:", measurements.map(({ tempo, meter, measured }) => `${meter} ${tempo} -> ${measured.toFixed(2)}`).join("; "));
});

test("live playback audio clock keeps real time and 120 BPM after device startup", async ({ page }) => {
  const session = Music.defaultSession();
  session.tempo = 120;
  Object.values(session.progressions[0].band).forEach((part) => { part.enabled = true; });
  await seed(page, session);
  await page.evaluate(() => {
    window.clockSamples = [];
    window.scheduledCounts = [];
    const originalPump = ChordAudio.Transport.prototype.pump;
    const originalSchedule = ChordAudio.Transport.prototype.schedule;
    ChordAudio.Transport.prototype.pump = function () {
      const result = originalPump.call(this);
      if (this.status === "playing") window.clockSamples.push({ audio: this.context.currentTime, wall: performance.now() });
      return result;
    };
    ChordAudio.Transport.prototype.schedule = function (cursor, time, forceChord) {
      window.scheduledCounts.push(time);
      return originalSchedule.call(this, cursor, time, forceChord);
    };
  });
  await page.locator("#play-button").click();
  await expect(page.locator("#session-elapsed")).toHaveText("0:04", { timeout: 6500 });
  await page.locator("#stop-button").click();
  const result = await page.evaluate(() => {
    // Opening the output device can hold currentTime at zero; measure tempo after it starts.
    const first = window.clockSamples.find((sample) => sample.audio >= 1);
    const last = window.clockSamples.at(-1);
    const audio = last.audio - first.audio;
    const wall = (last.wall - first.wall) / 1000;
    const times = window.scheduledCounts;
    return { ratio: audio / wall, measured: 60 * (times.length - 1) / (times.at(-1) - times[0]), count: times.length };
  });
  expect(result.count).toBeGreaterThanOrEqual(8);
  expect(result.ratio).toBeGreaterThan(0.97);
  expect(result.ratio).toBeLessThan(1.03);
  expect(result.measured).toBeCloseTo(120, 6);
  await expect(page.locator("#error-banner")).toBeHidden();
  console.log(`Live playback: ${result.measured.toFixed(2)} BPM; audio/wall clock ratio ${result.ratio.toFixed(4)}`);
});

test("drum grid edits save, undo, survive meter changes and export without altering other progressions", async ({ page }, testInfo) => {
  await page.locator("#drum-clear").click();
  await expect(page.getByLabel("Drums playing style", { exact: true })).toHaveValue("custom");
  await expect(page.getByLabel("Enable drums part", { exact: true })).toBeChecked();
  const kick = page.getByRole("button", { name: "Kick, count 1 a", exact: true });
  await kick.focus();
  await page.keyboard.press("Space");
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#tempo-hint")).toContainText("0.65 seconds");
  await expect(kick).toBeFocused();
  await page.getByRole("button", { name: "Snare, count 2 &", exact: true }).click();
  await page.locator("#undo-button").click();
  await expect(page.getByRole("button", { name: "Snare, count 2 &", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  await page.locator("#meter-select").selectOption("6/8");
  await expect(page.locator("[data-drum-sound='kick']")).toHaveCount(12);
  await page.getByRole("button", { name: "Kick, count 6 &", exact: true }).click();
  await page.locator("#meter-select").selectOption("4/4");
  await expect(page.locator("[data-drum-sound='kick']")).toHaveCount(16);
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Drums playing style", { exact: true }).selectOption("soft");
  await page.getByLabel("Drums playing style", { exact: true }).selectOption("custom");
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  await page.locator("#duplicate-progression").click();
  await kick.click();
  await page.locator(".select-progression").first().click();
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export-button").click()]);
  const exportPath = testInfo.outputPath("drum-session.json");
  await download.saveAs(exportPath);
  const saved = await fs.readFile(exportPath, "utf8");
  const grid = Music.validateSession(JSON.parse(saved)).progressions[0].band.drums.grid;
  expect(grid["4/4"].kick[3]).toBe(true);
  expect(grid["6/8"].kick[11]).toBe(true);
  await page.locator("#import-file").setInputFiles({ name: "drums.json", mimeType: "application/json", buffer: Buffer.from(saved) });
  await page.locator("#confirm-action").click();
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await kick.click();
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("audible playback runs each progression's count in order and stops at the end", async ({ page }) => {
  const session = Music.defaultSession();
  session.tempo = 220;
  session.meter = "6/8";
  session.progressions = [
    { ...Music.progression(), name: "First", repeats: 2, chords: [Music.chord()] },
    { ...Music.progression(Music.PRESETS[1]), name: "Second", repeats: 1, chords: [Music.chord(7)] },
  ];
  await seed(page, session);
  await page.evaluate(() => {
    window.playedSections = [];
    new MutationObserver(() => window.playedSections.push(document.getElementById("playing-detail").textContent))
      .observe(document.getElementById("playing-detail"), { childList: true });
  });

  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await expect(page.locator("#playback-state")).toHaveText("ONE GOOD SESSION", { timeout: 6000 });
  const heard = await page.evaluate(() => window.playedSections);
  expect(heard).toContain("First / Play 1 of 2");
  expect(heard).toContain("First / Play 2 of 2");
  expect(heard).toContain("Second / Play 1 of 1");
  expect(heard.indexOf("First / Play 2 of 2")).toBeLessThan(heard.indexOf("Second / Play 1 of 1"));
  await expect(page.locator(".session-progress")).toHaveAttribute("aria-valuenow", "100");
  await expect(page.locator(".chord-card.is-playing")).toHaveCount(0);
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("editing the second progression starts there and continues to the end without replaying the first", async ({ page }) => {
  const song = Music.defaultSession();
  song.tempo = 220;
  song.meter = "6/8";
  song.progressions = ["Intro", "Verse", "Ending"].map((name, index) => ({
    ...Music.progression(), name, repeats: index === 1 ? 2 : 1,
    chords: [Music.chord([0, 5, 7][index])], lyrics: `${name} words`,
  }));
  await seed(page, song);
  await page.getByRole("button", { name: "Select Verse", exact: true }).click();
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await expect(page.locator("#play-button")).toHaveText("Play from here");
  await expect(page.locator("#play-button")).toHaveAttribute("title", /Verse/);
  await page.evaluate(() => {
    globalThis.scheduledProgressions = [];
    const schedule = ChordAudio.Transport.prototype.schedule;
    ChordAudio.Transport.prototype.schedule = function (cursor, ...args) {
      globalThis.scheduledProgressions.push({ ...cursor });
      return schedule.call(this, cursor, ...args);
    };
  });
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-detail")).toHaveText("Verse / Play 1 of 2");
  await expect(page.locator("#playing-lyrics")).toHaveText("Verse words");
  await expect(page.locator("#playing-chord")).toHaveText("F");
  await expect(page.locator(".chord-card.is-playing")).toHaveCount(1);
  await expect(page.locator("#playback-state")).toHaveText("ONE GOOD SESSION", { timeout: 6000 });
  const scheduled = await page.evaluate(() => globalThis.scheduledProgressions);
  expect(scheduled.map((cursor) => cursor.progression)).toEqual([...Array(24).fill(1), ...Array(6).fill(2)]);
  expect(scheduled[0]).toEqual({ ...Music.firstCursor(), progression: 1 });
  expect(scheduled[12].repeat).toBe(1);
  await expect(page.locator(".session-progress")).toHaveAttribute("aria-valuenow", "100");
  await expect(page.locator("#progression-name")).toHaveValue("Verse");
  await expect(page.locator("#session-elapsed")).toHaveText("0:02");
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-detail")).toHaveText("Verse / Play 1 of 2");
  await page.locator("#stop-button").click();
  await expect(page.locator("#session-elapsed")).toHaveText("0:00");
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("Resume holds its position after selection changes; explicit beginning and keyboard Play use the right starts", async ({ page }) => {
  const song = Music.defaultSession();
  song.progressions = ["First", "Second", "Third"].map((name, index) => ({
    ...Music.progression(), name, repeats: 1, chords: [Music.chord([0, 5, 7][index])],
  }));
  await seed(page, song);
  await page.getByRole("button", { name: "Select Second", exact: true }).click();
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-detail")).toHaveText("Second / Play 1 of 1");
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("PAUSED");
  const position = await page.locator("#playback-time").textContent();
  await page.getByRole("button", { name: "Select Third", exact: true }).click();
  await expect(page.locator("#play-button")).toHaveText("Resume");
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-detail")).toHaveText("Second / Play 1 of 1");
  await expect(page.locator("#playback-time")).toHaveText(position);
  await page.getByRole("button", { name: "Play from beginning", exact: true }).click();
  await expect(page.locator("#playing-detail")).toHaveText("First / Play 1 of 1");
  await expect(page.locator("#progression-name")).toHaveValue("Third");
  await page.locator("#stop-button").click();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("Space");
  await expect(page.locator("#playing-detail")).toHaveText("Third / Play 1 of 1");
  await page.locator("#stop-button").click();
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("guitar plucks stay in tune and lose their bright pick transient as the string decays", async ({ page }) => {
  const plucks = await page.evaluate(async () => {
    const results = [];
    for (const sampleRate of [44100, 48000]) {
      for (const midi of [40, 48, 60, 76]) {
        const context = new OfflineAudioContext(1, sampleRate * 2, sampleRate);
        ChordAudio.playNote(context, context.destination, midi, "guitar", 0, 1.5, 0.9);
        const data = (await context.startRendering()).getChannelData(0);
        const period = sampleRate / (440 * 2 ** ((midi - 69) / 12));
        const start = Math.floor(sampleRate * 0.2);
        const end = Math.floor(sampleRate * 0.4);
        const correlations = {};
        let bestLag = 0;
        let best = -Infinity;
        for (let lag = Math.floor(period) - 3; lag <= Math.ceil(period) + 3; lag += 1) {
          let sum = 0;
          let left = 0;
          let right = 0;
          for (let index = start; index < end; index += 1) {
            sum += data[index] * data[index + lag];
            left += data[index] ** 2;
            right += data[index + lag] ** 2;
          }
          const correlation = sum / Math.sqrt(left * right);
          correlations[lag] = correlation;
          if (correlation > best) { best = correlation; bestLag = lag; }
        }
        const left = correlations[bestLag - 1];
        const right = correlations[bestLag + 1];
        const offset = (left - right) / (2 * (left - 2 * best + right));
        const measuredPeriod = bestLag + offset;
        const window = (from, to) => {
          let energy = 0;
          let difference = 0;
          const first = Math.floor(from * sampleRate);
          const last = Math.floor(to * sampleRate);
          for (let index = first; index < last; index += 1) {
            energy += data[index] ** 2;
            difference += (data[index] - data[index - 1]) ** 2;
          }
          return { rms: Math.sqrt(energy / (last - first)), brightness: difference / energy };
        };
        results.push({
          midi, sampleRate, cents: 1200 * Math.log2(period / measuredPeriod),
          attack: window(0.002, 0.012), early: window(0.05, 0.15),
          later: window(0.8, 0.9), tail: window(1.7, 1.9),
        });
      }
    }
    return results;
  });
  for (const pluck of plucks) {
    expect(Math.abs(pluck.cents), `${pluck.midi} at ${pluck.sampleRate} Hz`).toBeLessThan(8);
    expect(pluck.attack.brightness).toBeGreaterThan(pluck.later.brightness * 3);
    expect(pluck.later.rms).toBeLessThan(pluck.early.rms * 0.7);
    expect(pluck.tail.rms).toBe(0);
  }
});

test("tempo changes live, pause holds position, and structural edits stop playback", async ({ page }) => {
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await expect(page.locator(".chord-card.is-playing")).toHaveCount(1);
  await page.locator("#tempo-number").fill("180");
  await page.locator("#tempo-number").press("Tab");
  await expect(page.locator("#tempo-slider")).toHaveValue("180");
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("PAUSED");
  const pausedTime = await page.locator("#playback-time").textContent();
  await page.waitForTimeout(300);
  await expect(page.locator("#playback-time")).toHaveText(pausedTime);
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await expect(page.locator("#toast")).toContainText("Playback stopped");
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("music playback mode is requested within the tap before opening audio, including sound tests", async ({ page }) => {
  await page.addInitScript(() => {
    const events = [];
    window.audioModeEvents = events;
    let mode = "auto";
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: {
        get type() { return mode; },
        set type(value) {
          events.push({ action: "mode", value, userTap: navigator.userActivation.isActive });
          mode = value;
        },
      },
    });
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext {
      constructor(...args) {
        events.push({ action: "context", mode });
        super(...args);
      }
    };
  });
  await page.reload();
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  expect(await page.evaluate(() => window.audioModeEvents.slice(0, 2))).toEqual([
    { action: "mode", value: "playback", userTap: true },
    { action: "context", mode: "playback" },
  ]);
  await page.locator("#play-button").click();
  await page.evaluate(() => {
    navigator.audioSession.type = "auto";
    window.audioModeEvents.length = 0;
  });
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  expect(await page.evaluate(() => window.audioModeEvents)).toEqual([
    { action: "mode", value: "playback", userTap: true },
  ]);
  await page.locator("#stop-button").click();
  const muted = Music.defaultSession();
  muted.volume = 0;
  Object.values(muted.progressions[0].band).forEach((part) => { part.enabled = false; });
  await seed(page, muted);
  const saved = await page.evaluate((key) => localStorage.getItem(key), libraryKey);
  await page.evaluate(() => {
    window.testNotes = [];
    const addNote = ChordAudio.Transport.prototype.addNote;
    ChordAudio.Transport.prototype.addNote = function (...args) {
      window.testNotes.push({ instrument: args[1], volume: this.volume });
      return addNote.apply(this, args);
    };
  });
  await page.locator("#sound-help summary").click();
  await page.locator("#test-sound").click();
  await expect(page.locator("#sound-test-status")).toContainText("Engine: running. Audio mode: playback.");
  expect(await page.evaluate(() => window.audioModeEvents.slice(0, 2))).toEqual([
    { action: "mode", value: "playback", userTap: true },
    { action: "context", mode: "playback" },
  ]);
  const notes = await page.evaluate(() => window.testNotes);
  expect(notes.length).toBeGreaterThan(0);
  expect(notes.every((note) => note.instrument === "piano" && note.volume === 0.65)).toBe(true);
  expect(await page.evaluate((key) => localStorage.getItem(key), libraryKey)).toBe(saved);
  await expect(page.locator("#volume")).toHaveValue("0");
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("a rejected playback-mode request reports an error instead of pretending sound started", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: {
        get type() { return "auto"; },
        set type(value) { throw new Error("Audio session unavailable on this device"); },
      },
    });
  });
  await page.reload();
  await page.locator("#sound-help summary").click();
  await page.locator("#test-sound").click();
  await expect(page.locator("#error-banner")).toContainText("Audio session unavailable");
  await expect(page.locator("#sound-test-status")).toContainText("could not start");
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
});

test("keyboard shortcuts work without stealing space from text inputs or disclosures", async ({ page }) => {
  await page.locator("h1").click();
  await page.keyboard.press("Space");
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await page.keyboard.press("Escape");
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await page.locator("#progression-name").focus();
  await page.keyboard.press("End");
  await page.keyboard.type(" idea");
  await expect(page.locator("#progression-name")).toHaveValue("Sunday morning idea");
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await page.getByRole("button", { name: "Music", exact: true }).click();
  await page.locator("#band-panel > summary").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#band-panel")).toHaveAttribute("open", "");
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await page.locator("#play-button").click();
  await page.locator("#band-panel > summary").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#band-panel")).not.toHaveAttribute("open", "");
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
});

test("session timer counts up, pauses with playback, resumes and resets on Stop", async ({ page }) => {
  await expect(page.locator("#session-elapsed")).toHaveText("0:00");
  await page.locator("#play-button").click();
  await expect(page.locator("#session-elapsed")).toHaveText("0:01", { timeout: 3500 });
  await page.locator("#play-button").click();
  const paused = await page.locator("#session-elapsed").textContent();
  await page.waitForTimeout(1100);
  await expect(page.locator("#session-elapsed")).toHaveText(paused);
  await page.locator("#play-button").click();
  await expect(page.locator("#session-elapsed")).toHaveText("0:02", { timeout: 2500 });
  await page.locator("#stop-button").click();
  await expect(page.locator("#session-elapsed")).toHaveText("0:00");
  await expect(page.locator("#session-duration")).toHaveText("0:42");
});

test("desktop and narrow layouts keep controls on screen", async ({ page }, testInfo) => {
  await page.screenshot({ path: testInfo.outputPath("desktop.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator("#play-button")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const cards = await page.locator(".chord-card").evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, right: rect.right };
  }));
  expect(cards[0].y).toBe(cards[1].y);
  expect(cards[0].right).toBeLessThan(cards[1].x);
  expect(cards[2].y).toBeGreaterThan(cards[0].y);
  await page.screenshot({ path: testInfo.outputPath("mobile.png"), fullPage: true });
  await page.getByRole("button", { name: "Edit chord 1: C", exact: true }).click();
  await expect(page.locator("#chord-dialog")).toBeInViewport();
  await expect(page.locator("#apply-chord")).toBeInViewport();
});

test("full band, melody and lyrics survive saving, file export and import together", async ({ page }, testInfo) => {
  await nameSession(page, "My layered song");
  await page.locator("#enable-band").click();
  await expect(page.locator('#band-parts input[type="checkbox"]:checked')).toHaveCount(4);
  await page.locator('[data-part="bass"][data-part-field="pattern"]').selectOption("fifths");
  await page.locator('[data-part="drums"][data-part-field="pattern"]').selectOption("driving");
  await page.locator('[data-part="harmony"][data-part-field="pattern"]').selectOption("arpeggio");
  await page.getByLabel("Bass level", { exact: true }).press("End");
  await page.getByLabel("Bass level", { exact: true }).press("ArrowLeft");
  await page.locator("#melody-suggest").click();
  await setMelodyNote(page, 1, 1, "72");
  await setMelodyNote(page, 2, 2, "76");
  const lyrics = "A little song of my own\nA chorus to remember <not markup>";
  await page.locator("#lyrics").fill(lyrics);
  await page.reload();
  await expect(page.locator('#band-parts input[type="checkbox"]:checked')).toHaveCount(4);
  await expect(page.getByLabel("Bass level", { exact: true })).toHaveValue("99");
  await expect(page.locator('[data-part="drums"][data-part-field="pattern"]')).toHaveValue("driving");
  await expect(page.locator("#melody-enabled")).toBeChecked();
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "72");
  await expect(melodyNote(page, 2, 2)).toHaveAttribute("data-midi", "76");
  await expect(page.locator("#lyrics")).toHaveValue(lyrics);
  await page.locator("#play-button").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await expect(page.locator("#playing-parts")).toHaveText("Guitar + Piano + Bass + Drums + Melody");
  await expect(page.locator("#session-elapsed")).not.toHaveText("0:00", { timeout: 3500 });
  await expect(page.locator("#error-banner")).toBeHidden();
  await page.locator("#stop-button").click();
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.locator("#export-button").click(),
  ]);
  const exported = testInfo.outputPath("layered-song.json");
  await download.saveAs(exported);
  const saved = JSON.parse(await fs.readFile(exported, "utf8"));
  const section = saved.progressions[0];
  expect(section.band.bass).toEqual({ enabled: true, volume: 0.99, pattern: "fifths" });
  expect(section.chords[0].melody[0][0]).toBe(72);
  expect(section.chords[1].melody[0][1]).toBe(76);
  expect(section.lyrics).toBe(lyrics);
  await nameSession(page, "Clean slate", true);
  await expect(page.locator('#band-parts input[type="checkbox"]:checked')).toHaveCount(1);
  await expect(page.locator("#lyrics")).toHaveValue("");
  await page.locator("#import-file").setInputFiles(exported);
  await page.locator("#confirm-action").click();
  await expect(page.locator('#band-parts input[type="checkbox"]:checked')).toHaveCount(4);
  await expect(page.locator("#lyrics")).toHaveValue(lyrics);
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "72");
});

test("melody stays with reordered chords and preserves notes when bars or meter temporarily shrink", async ({ page }) => {
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await page.locator("#meter-select").selectOption("6/8");
  await setMelodyNote(page, 2, 6, "79");
  await page.locator("#meter-select").selectOption("3/4");
  await expect(page.locator("[data-melody-bar]").nth(1).locator("[data-melody-step]")).toHaveCount(3);
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("1");
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await page.locator("#meter-select").selectOption("6/8");
  await expect(melodyNote(page, 2, 6)).toHaveAttribute("data-midi", "79");
  await checkMelodyBars(page, [2]);
  await page.getByRole("button", { name: "Move chord 1 right", exact: true }).click();
  await expect(page.getByLabel("Select melody bar 3", { exact: true })).toBeChecked();
  await expect(melodyNote(page, 3, 6)).toHaveAttribute("data-midi", "79");
  await page.locator("#melody-clear").click();
  await expect(melodyNote(page, 3, 6)).toHaveAttribute("data-midi", "");
  await page.locator("#undo-button").click();
  await expect(melodyNote(page, 3, 6)).toHaveAttribute("data-midi", "79");
  await page.locator("#duplicate-progression").click();
  await setMelodyNote(page, 3, 6, "81");
  await page.getByRole("button", { name: "Select Sunday morning", exact: true }).click();
  await expect(melodyNote(page, 3, 6)).toHaveAttribute("data-midi", "79");
});

test("melody sheet shows neighbouring bars and supports direct notes, arrow navigation and cancelling the picker", async ({ page }) => {
  await page.getByRole("button", { name: "Melody", exact: true }).click();
  const rows = page.locator("[data-melody-bar]");
  await expect(rows).toHaveCount(4);
  for (let index = 0; index < 4; index += 1) {
    await expect(rows.nth(index)).toContainText(`Bar ${index + 1}`);
    await expect(rows.nth(index).locator("[data-melody-step]")).toHaveCount(4);
  }
  const visible = await rows.evaluateAll((elements) => {
    const sheet = elements[0].parentElement.getBoundingClientRect();
    return elements.every((row) => {
      const box = row.getBoundingClientRect();
      return box.top >= sheet.top && box.bottom <= sheet.bottom;
    });
  });
  expect(visible).toBe(true);
  await setMelodyNote(page, 2, 3, "76");
  await expect(melodyNote(page, 2, 3)).toHaveAttribute("data-midi", "76");
  await expect(melodyNote(page, 1, 3)).toHaveAttribute("data-midi", "");
  await expect(melodyNote(page, 2, 3)).toBeFocused();
  await expect(page.getByLabel("Select melody bar 1", { exact: true })).toBeChecked();
  await expect(page.getByLabel("Select melody bar 2", { exact: true })).not.toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(melodyNote(page, 3, 3)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(melodyNote(page, 3, 4)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#melody-note-title")).toHaveText("Bar 3, count 4");
  await page.keyboard.press("Escape");
  await expect(page.locator("#melody-note-dialog")).toBeHidden();
  await expect(melodyNote(page, 3, 4)).toHaveAttribute("data-midi", "");
  await expect(melodyNote(page, 3, 4)).toBeFocused();
  await page.locator("#undo-button").click();
  await expect(melodyNote(page, 2, 3)).toHaveAttribute("data-midi", "");
});

test("melody copy, paste, clear and chord-tone batches preserve unchecked and hidden notes with one-step Undo", async ({ page }) => {
  const song = Music.defaultSession();
  song.progressions[0].chords.forEach((chord) => { chord.melody = [[60, 64, 67, 72, 83, 84]]; });
  song.progressions[0].chords[0].melody[0] = [72, 74, null, 76, 79, 81];
  await seed(page, song);
  await page.locator("#melody-copy").click();
  await checkMelodyBars(page, [2, 4]);
  await expect(page.locator("#melody-copy")).toBeDisabled();
  await expect(page.locator("#melody-selection")).toHaveText("2 of 4 bars checked");
  await page.locator("#melody-paste").click();
  for (const bar of [2, 4]) {
    await expect(melodyNote(page, bar, 1)).toHaveAttribute("data-midi", "72");
    await expect(melodyNote(page, bar, 3)).toHaveAttribute("data-midi", "");
  }
  await expect(page.locator("#melody-enabled")).toBeChecked();
  await expect(melodyNote(page, 3, 1)).toHaveAttribute("data-midi", "60");
  await page.locator("#undo-button").click();
  for (const bar of [2, 4]) await expect(melodyNote(page, bar, 1)).toHaveAttribute("data-midi", "60");
  await page.locator("#redo-button").click();
  for (const bar of [2, 4]) await expect(melodyNote(page, bar, 1)).toHaveAttribute("data-midi", "72");
  await page.locator("#melody-clear").click();
  for (const bar of [2, 4]) await expect(melodyNote(page, bar, 1)).toHaveAttribute("data-midi", "");
  await expect(melodyNote(page, 3, 1)).toHaveAttribute("data-midi", "60");
  await page.locator("#undo-button").click();
  await page.locator("#meter-select").selectOption("6/8");
  await expect(page.locator("#melody-paste")).toBeDisabled();
  await expect(page.locator("#melody-clipboard")).toContainText("Switch to 4/4 to paste");
  for (const bar of [2, 4]) {
    await expect(melodyNote(page, bar, 1)).toHaveAttribute("data-midi", "72");
    await expect(melodyNote(page, bar, 5)).toHaveAttribute("data-midi", "83");
    await expect(melodyNote(page, bar, 6)).toHaveAttribute("data-midi", "84");
  }
  await page.locator("#meter-select").selectOption("4/4");
  await page.locator("#melody-select-all").check();
  await page.locator("#melody-suggest").click();
  for (let index = 0; index < 4; index += 1) {
    await expect(melodyNote(page, index + 1, 1)).toHaveAttribute("data-midi", String(60 + song.progressions[0].chords[index].root));
  }
  await page.locator("#undo-button").click();
  await expect(melodyNote(page, 3, 1)).toHaveAttribute("data-midi", "60");
  await expect(melodyNote(page, 4, 1)).toHaveAttribute("data-midi", "72");
  await page.locator("#meter-select").selectOption("3/4");
  await checkMelodyBars(page, [2, 4]);
  await page.locator("#melody-clear").click();
  await page.locator("#meter-select").selectOption("6/8");
  await expect(melodyNote(page, 4, 1)).toHaveAttribute("data-midi", "");
  await expect(melodyNote(page, 4, 4)).toHaveAttribute("data-midi", "76");
  await expect(melodyNote(page, 4, 6)).toHaveAttribute("data-midi", "84");
  await page.locator("#undo-button").click();
  await page.locator("#undo-button").click();
  await expect(melodyNote(page, 4, 1)).toHaveAttribute("data-midi", "72");
  await page.locator("#meter-select").selectOption("4/4");
  await page.reload();
  await expect(melodyNote(page, 4, 4)).toHaveAttribute("data-midi", "76");
  await expect(page.locator("#melody-paste")).toBeDisabled();
  await page.locator("#melody-select-none").click();
  for (const id of ["melody-copy", "melody-paste", "melody-clear", "melody-suggest"]) {
    await expect(page.locator(`#${id}`)).toBeDisabled();
  }
});

test("melody chord-tone batches flag out-of-key bars and copied notes carry across progressions independently", async ({ page }) => {
  const song = Music.defaultSession();
  song.progressions[0].chords[1].root = 1;
  song.progressions[0].chords[1].quality = "major";
  song.progressions.push({ ...Music.progression(), name: "Chorus" });
  await seed(page, song);
  await page.locator("#melody-select-all").check();
  await expect(page.locator("#melody-suggest")).toBeDisabled();
  await expect(page.locator("#melody-action-hint")).toContainText("outside C major");
  await checkMelodyBars(page, [1]);
  await expect(page.locator("#melody-suggest")).toBeEnabled();
  await setMelodyNote(page, 1, 1, "72");
  await page.locator("#melody-copy").click();
  await page.getByRole("button", { name: "Select Chorus", exact: true }).click();
  await page.locator("#melody-paste").click();
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "72");
  await setMelodyNote(page, 1, 1, "76");
  await page.getByRole("button", { name: "Select Sunday morning", exact: true }).click();
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "72");
});

test("melody playback follows within the sheet only, preserves selection and yields to manual interaction", async ({ page }) => {
  const song = Music.defaultSession();
  song.tempo = 220;
  song.meter = "6/8";
  song.continuous = true;
  song.progressions[0].repeats = 1;
  song.progressions[0].chords = Array.from({ length: 16 }, () => Music.chord());
  await seed(page, song);
  await page.getByRole("button", { name: "Melody", exact: true }).click();
  await expect(page.locator("#melody-follow")).not.toBeChecked();
  await page.locator("#melody-settings > summary").click();
  await page.locator("#melody-follow").check();
  await page.locator("#play-button").click();
  await expect(page.locator(".melody-step.is-playing")).toHaveCount(1);
  const pageScroll = await page.evaluate(() => scrollY);
  const sheet = page.locator("#melody-sheet");
  await expect.poll(() => sheet.evaluate((element) => element.scrollTop), { timeout: 8000 }).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollY)).toBe(pageScroll);
  expect(await page.locator(".melody-row.is-playing").evaluate((row) => {
    const box = row.getBoundingClientRect();
    const container = row.parentElement.getBoundingClientRect();
    return box.top >= container.top && box.bottom <= container.bottom;
  })).toBe(true);
  await expect(page.getByLabel("Select melody bar 1", { exact: true })).toBeChecked();
  await expect(page.locator("[data-melody-select]:checked")).toHaveCount(1);
  await sheet.focus();
  await expect(page.locator("#melody-follow")).not.toBeChecked();
  await sheet.evaluate((element) => { element.scrollTop = 0; });
  const position = await page.locator("#melody-position").textContent();
  await expect(page.locator("#melody-position")).not.toHaveText(position);
  expect(await sheet.evaluate((element) => element.scrollTop)).toBe(0);
  await page.locator("#melody-edit-options > summary").click();
  await page.locator("#melody-copy").click();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await page.locator("#stop-button").click();
  await expect(page.locator(".melody-row.is-playing")).toHaveCount(0);
});

test("a 256-bar melody stays editable on a narrow phone with grouped counts, stable scroll and batch Undo", async ({ page }, testInfo) => {
  const song = Music.defaultSession();
  song.meter = "6/8";
  song.progressions[0].chords = Array.from({ length: 32 }, () => ({ ...Music.chord(), bars: 8 }));
  await seed(page, song);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.getByRole("button", { name: "Melody", exact: true }).click();
  await expect(page.locator("[data-melody-bar]")).toHaveCount(256);
  await expect(page.locator("[data-melody-step]")).toHaveCount(1536);
  const first = page.locator("[data-melody-bar]").first();
  const groups = await first.locator(".melody-count-group").all();
  expect(groups.length).toBe(2);
  expect((await groups[1].boundingBox()).y).toBeGreaterThan((await groups[0].boundingBox()).y);
  for (const cell of await first.locator("[data-melody-step]").all()) {
    const box = await cell.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const cell = melodyNote(page, 200, 6);
  await cell.scrollIntoViewIfNeeded();
  const sheet = page.locator("#melody-sheet");
  const scroll = await sheet.evaluate((element) => element.scrollTop);
  await setMelodyNote(page, 200, 6, "79");
  await expect(cell).toBeFocused();
  expect(Math.abs(await sheet.evaluate((element) => element.scrollTop) - scroll)).toBeLessThanOrEqual(1);
  await page.locator("#melody-edit-options > summary").click();
  await page.locator("#melody-select-all").check();
  await page.locator("#melody-suggest").click();
  await expect(melodyNote(page, 256, 1)).toHaveAttribute("data-midi", "60");
  await page.locator("#undo-button").click();
  await expect(melodyNote(page, 256, 1)).toHaveAttribute("data-midi", "");
  await expect(cell).toHaveAttribute("data-midi", "79");
  await sheet.evaluate((element) => { element.scrollTop = 0; });
  await page.screenshot({ path: testInfo.outputPath("melody-sheet-phone.png"), fullPage: true });
  await page.reload();
  await expect(melodyNote(page, 200, 6)).toHaveAttribute("data-midi", "79");
});

test("lyrics can be written during playback and display with the currently playing progression", async ({ page }) => {
  const song = Music.defaultSession();
  song.tempo = 120;
  song.progressions = [
    { ...Music.progression(), name: "Verse", repeats: 1, chords: [Music.chord()], lyrics: "Verse words" },
    { ...Music.progression(), name: "Chorus", repeats: 2, chords: [Music.chord(7)], lyrics: "Chorus words" },
  ];
  await seed(page, song);
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-lyrics")).toHaveText("Verse words");
  await page.locator("#lyrics").fill("Words written while listening");
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await expect(page.locator("#playing-lyrics")).toHaveText("Words written while listening");
  await expect(page.locator("#playing-lyrics")).toHaveText("Chorus words", { timeout: 4500 });
  await expect(page.locator("#live-lyrics-title")).toHaveText("Playback lyrics - Chorus");
  await expect(page.locator("#lyrics")).toHaveValue("Words written while listening");
  await page.locator("#stop-button").click();
  await page.locator("#enable-band").click();
  await page.locator("#lyrics").fill("Final verse words");
  await page.locator("#undo-button").click();
  await expect(page.locator("#lyrics")).toHaveValue("Final verse words");
  await page.reload();
  await expect(page.locator("#lyrics")).toHaveValue("Final verse words");
});

test("auditioning notes is non-destructive and checked phrases loop while saved melody edits continue", async ({ page }) => {
  await page.locator("#tempo-number").fill("220");
  await page.locator("#tempo-number").press("Tab");
  await melodyNote(page, 1, 1).click();
  await page.locator("#melody-audition-chord").check();
  await page.locator('[data-melody-note="60"]').click();
  await expect(page.locator("#melody-audition-status")).toContainText("C4 selected for preview");
  await page.locator('[data-melody-note="67"]').click();
  await expect(page.locator("#melody-note-dialog")).toBeVisible();
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "");
  await page.keyboard.press("Escape");
  await expect(melodyNote(page, 1, 1)).toHaveAttribute("data-midi", "");
  await setMelodyNote(page, 1, 1, "60");
  await page.locator("#melody-loop").check();
  await page.locator("#melody-backing").check();
  await page.locator("#melody-listen").click();
  await expect(page.locator("#melody-listen-status")).toContainText("loop 1");
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await setMelodyNote(page, 1, 1, "67");
  await expect(page.locator("#melody-stop")).toBeEnabled();
  await expect(page.locator("#melody-listen-status")).toContainText("loop 2", { timeout: 5000 });
  await page.locator("#melody-stop").click();
  await expect(page.locator(".melody-row.is-previewing")).toHaveCount(0);
  await page.getByRole("button", { name: "Listen to melody bar 3", exact: true }).click();
  await expect(page.locator("[data-melody-bar]").nth(2)).toHaveClass(/is-previewing/);
  await page.locator("#play-beginning").click();
  await expect(page.locator("#melody-stop")).toBeDisabled();
  await expect(page.locator("#playback-state")).toHaveText("NOW PLAYING");
  await page.locator("#stop-button").click();
});

test("lyric sections reuse backing independently and song notes survive editing, reload and file transfer", async ({ page }, testInfo) => {
  await page.locator("#lyrics").fill("The original words");
  await page.locator("#lyric-name").fill("Verse 1");
  await page.locator("#lyric-name").press("Tab");
  await expect(page.locator("#lyrics")).toHaveValue("The original words");
  await page.locator("#song-notes").fill("Try a softer second chorus");
  await page.locator("#lyric-add").click();
  await page.locator("#lyric-name").fill("Chorus");
  await page.locator("#lyric-name").press("Tab");
  await page.locator("#lyrics").fill("Sing this again\nAnd again");
  await page.locator("#lyric-copy").click();
  await page.locator("#lyric-name").fill("Verse 2");
  await page.locator("#lyric-name").press("Tab");
  await page.locator("#lyrics").fill("Different words, same backing");
  await page.locator("#lyric-up").click();
  await expect(page.locator("#lyric-outline button")).toHaveText(["Verse 1", "Verse 2", "Chorus"]);
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-lyrics")).toHaveText("Different words, same backing");
  await page.locator("#lyric-outline").getByRole("button", { name: "Chorus", exact: true }).click();
  await expect(page.locator("#playing-lyrics")).toHaveText("Sing this again\nAnd again");
  await page.locator("#stop-button").click();
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await page.locator("#undo-button").click();
  await expect(page.locator("#lyrics")).toHaveValue("Sing this again\nAnd again");
  await page.reload();
  await expect(page.locator("#lyric-outline button")).toHaveText(["Verse 1", "Verse 2", "Chorus"]);
  await expect(page.locator("#song-notes")).toHaveValue("Try a softer second chorus");
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export-button").click()]);
  const file = testInfo.outputPath("structured-lyrics.json");
  await download.saveAs(file);
  await nameSession(page, "Empty song", true);
  await page.locator("#import-file").setInputFiles(file);
  await page.locator("#confirm-action").click();
  await expect(page.locator("#lyric-outline button")).toHaveText(["Verse 1", "Verse 2", "Chorus"]);
  await expect(page.locator("#song-notes")).toHaveValue("Try a softer second chorus");
  await page.locator("#lyric-outline").getByRole("button", { name: "Verse 2", exact: true }).click();
  await expect(page.locator("#lyrics")).toHaveValue("Different words, same backing");
});

test("vocal takes record a synthetic microphone, survive portable backup, and preserve takes after permission denial", async ({ page }, testInfo) => {
  await syntheticMicrophone(page);
  const song = Music.defaultSession();
  song.tempo = 220;
  song.progressions[0].chords = [Music.chord()];
  song.progressions[0].repeats = 1;
  await seed(page, song);
  await page.locator("#vocal-record").click();
  await expect(page.locator("#vocal-status")).toContainText("Take saved", { timeout: 10000 });
  await expect(page.locator("[data-take-id]")).toHaveCount(1);
  await page.getByRole("button", { name: "Listen with band", exact: true }).click();
  await expect(page.locator("#vocal-status")).toContainText("Listening to voice");
  await page.locator("#vocal-muted").check();
  await page.locator("#vocal-stop").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export-button").click()]);
  const file = testInfo.outputPath("vocal-song.json");
  await download.saveAs(file);
  const backup = JSON.parse(await fs.readFile(file, "utf8"));
  expect(backup.type).toBe("chordroom-backup");
  expect(backup.takes).toHaveLength(1);
  expect(backup.takes[0].audio).toMatch(/^data:audio\/wav;base64,/);
  expect(backup.takes[0].offset).toBeGreaterThan(1);
  expect(backup.takes[0].duration).toBeGreaterThan(0.5);
  await page.reload();
  await expect(page.locator("[data-take-id]")).toHaveCount(1);
  await nameSession(page, "Without vocals", true);
  await expect(page.locator("[data-take-id]")).toHaveCount(0);
  await page.locator("#import-file").setInputFiles(file);
  await page.locator("#confirm-action").click();
  await expect(page.locator("[data-take-id]")).toHaveCount(1);
  await page.getByRole("button", { name: "Listen with band", exact: true }).click();
  await expect(page.locator("#vocal-status")).toContainText("Listening to voice");
  await page.locator("#vocal-stop").click();
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Microphone denied", "NotAllowedError"); }; });
  await page.locator("#vocal-record").click();
  await expect(page.locator("#error-banner")).toContainText("Microphone denied");
  await expect(page.locator("#vocal-record")).toBeEnabled();
  await expect(page.locator("[data-take-id]")).toHaveCount(1);
});

test("cancelling a pending microphone request returns control immediately and closes late tracks", async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise((resolve) => { globalThis.resolveMicrophone = resolve; });
  });
  await page.locator("#vocal-record").click();
  await expect.poll(() => page.evaluate(() => typeof globalThis.resolveMicrophone)).toBe("function");
  await page.locator("#vocal-stop").click();
  await expect(page.locator("#vocal-record")).toBeEnabled();
  await expect(page.locator("#vocal-status")).toContainText("cancelled");
  await page.evaluate(() => {
    const context = new AudioContext();
    const stream = context.createMediaStreamDestination().stream;
    globalThis.lateTracks = stream.getTracks();
    globalThis.resolveMicrophone(stream);
  });
  await expect.poll(() => page.evaluate(() => globalThis.lateTracks.every((track) => track.readyState === "ended"))).toBe(true);
  await expect(page.locator("[data-take-id]")).toHaveCount(0);
});

test("failed vocal storage keeps the take downloadable and retry saves it without losing audio", async ({ page }) => {
  await syntheticMicrophone(page);
  const song = Music.defaultSession();
  song.tempo = 220;
  song.progressions[0].chords = [Music.chord()];
  await seed(page, song);
  await page.evaluate(() => {
    globalThis.originalTakePut = ChordVocals.TakeStore.prototype.put;
    ChordVocals.TakeStore.prototype.put = async () => { throw new Error("Recording storage is full"); };
  });
  await page.locator("#vocal-record").click();
  await expect(page.locator("#error-banner")).toContainText("Recording storage is full", { timeout: 10000 });
  await expect(page.locator("[data-take-id]")).toContainText("Not saved locally");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download voice", exact: true }).click()]);
  const bytes = await fs.readFile(await download.path());
  expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
  expect(bytes.length).toBeGreaterThan(10000);
  await page.evaluate(() => { ChordVocals.TakeStore.prototype.put = globalThis.originalTakePut; });
  await page.getByRole("button", { name: "Retry save", exact: true }).click();
  await expect(page.locator("[data-take-action='save']")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-take-id]")).toHaveCount(1);
  await page.locator("#tempo-number").fill("120");
  await page.locator("#tempo-number").press("Tab");
  await expect(page.getByRole("button", { name: "Listen with band", exact: true })).toBeDisabled();
});

test("unavailable recording storage requires explicit consent before exporting an arrangement-only backup", async ({ page }) => {
  await page.locator("#song-notes").fill("Do not lose these notes");
  await page.evaluate(() => { ChordVocals.TakeStore.prototype.list = async () => { throw new Error("Audio storage unavailable"); }; });
  await page.locator("#export-button").click();
  await expect(page.locator("#confirm-description")).toContainText("NO vocal takes");
  await expect(page.locator("#error-banner")).toContainText("Audio storage unavailable");
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#confirm-action").click()]);
  const saved = JSON.parse(await fs.readFile(await download.path(), "utf8"));
  expect(saved.notes).toBe("Do not lose these notes");
  expect(download.suggestedFilename()).toBe("chordroom-arrangement-only.json");
});

test("muting every part warns about silence; adding notes enables melody and mix edits stop cleanly", async ({ page }) => {
  await page.locator('[data-part="chords"][data-part-field="enabled"]').uncheck();
  await expect(page.locator("#silent-warning")).toBeVisible();
  await setMelodyNote(page, 1, 1, "72");
  await expect(page.locator("#silent-warning")).toBeHidden();
  await expect(page.locator("#melody-enabled")).toBeChecked();
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-parts")).toHaveText("Melody");
  await expect(page.locator(".melody-step.is-playing")).toHaveCount(1);
  await page.locator("#enable-band").click();
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await expect(page.locator("#session-elapsed")).toHaveText("0:00");
  await page.locator("#play-button").click();
  await expect(page.locator("#playing-parts")).toContainText("Guitar + Piano + Bass + Drums");
  await page.locator('[data-part="drums"][data-part-field="enabled"]').uncheck();
  await expect(page.locator("#playback-state")).toHaveText("READY WHEN YOU ARE");
  await expect(page.locator("#error-banner")).toBeHidden();
});

test("real bass, percussion and the full layered mix render audible non-clipping audio", async ({ page }) => {
  const results = await page.evaluate(async () => {
    const output = {};
    for (const mode of ["bass", "drums", "full", "silent"]) {
      const context = new OfflineAudioContext(1, 44100 * 3, 44100);
      const transport = new ChordAudio.Transport();
      transport.context = context;
      transport.master = context.createGain();
      transport.master.gain.value = 1;
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 20;
      compressor.ratio.value = 4;
      transport.master.connect(compressor);
      compressor.connect(context.destination);
      const song = ChordMusic.defaultSession();
      song.tempo = 120;
      const section = song.progressions[0];
      section.chords = [ChordMusic.chord()];
      section.repeats = 1;
      Object.entries(section.band).forEach(([key, part]) => {
        part.enabled = mode === "full" || mode === key;
        part.volume = 1;
      });
      section.band.drums.pattern = "driving";
      section.band.bass.pattern = "fifths";
      section.melody.enabled = mode === "full";
      section.melody.volume = 1;
      section.chords[0].melody = [[72, 74, 76, 79, null, null]];
      transport.session = ChordMusic.validateSession(song);
      for (let count = 0; count < 4; count += 1) {
        transport.schedule({ ...ChordMusic.firstCursor(), step: count }, 0.03 + count * 0.5, false);
      }
      const data = (await context.startRendering()).getChannelData(0);
      let sum = 0;
      let peak = 0;
      let tail = 0;
      let finite = true;
      data.forEach((value, index) => {
        sum += value * value;
        peak = Math.max(peak, Math.abs(value));
        if (index >= data.length - 4000) tail += Math.abs(value);
        finite = finite && Number.isFinite(value);
      });
      output[mode] = { rms: Math.sqrt(sum / data.length), peak, tail, finite };
    }
    return output;
  });
  for (const mode of ["bass", "drums", "full"]) {
    expect(results[mode].finite).toBe(true);
    expect(results[mode].rms).toBeGreaterThan(0.005);
    expect(results[mode].peak).toBeLessThan(0.97);
    expect(results[mode].tail).toBeLessThan(0.001);
  }
  expect(results.full.rms).toBeGreaterThan(results.drums.rms);
  expect(results.silent.peak).toBe(0);
});

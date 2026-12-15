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

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(appUrl);
  await expect(page.locator(".chord-card")).toHaveCount(4);
  await expect(page.locator("#startup-notice")).toBeHidden();
});

test.afterEach(async () => {
  expect(pageErrors).toEqual([]);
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

test("keyboard shortcuts work without stealing space from text inputs", async ({ page }) => {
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
  await page.getByLabel("Melody note for count 1", { exact: true }).selectOption("72");
  await page.locator("#melody-bar").selectOption("1");
  await page.getByLabel("Melody note for count 2", { exact: true }).selectOption("76");
  const lyrics = "A little song of my own\nA chorus to remember <not markup>";
  await page.locator("#lyrics").fill(lyrics);
  await page.reload();
  await expect(page.locator('#band-parts input[type="checkbox"]:checked')).toHaveCount(4);
  await expect(page.getByLabel("Bass level", { exact: true })).toHaveValue("99");
  await expect(page.locator('[data-part="drums"][data-part-field="pattern"]')).toHaveValue("driving");
  await expect(page.locator("#melody-enabled")).toBeChecked();
  await expect(page.getByLabel("Melody note for count 1", { exact: true })).toHaveValue("72");
  await page.locator("#melody-bar").selectOption("1");
  await expect(page.getByLabel("Melody note for count 2", { exact: true })).toHaveValue("76");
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
  await expect(page.getByLabel("Melody note for count 1", { exact: true })).toHaveValue("72");
});

test("melody stays with reordered chords and preserves notes when bars or meter temporarily shrink", async ({ page }) => {
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await page.locator("#meter-select").selectOption("6/8");
  await page.locator("#melody-bar").selectOption("1");
  await page.getByLabel("Melody note for count 6", { exact: true }).selectOption("79");
  await page.locator("#meter-select").selectOption("3/4");
  await expect(page.locator("[data-melody-step]")).toHaveCount(3);
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("1");
  await page.getByLabel("Bars for chord 1", { exact: true }).selectOption("2");
  await page.locator("#meter-select").selectOption("6/8");
  await page.locator("#melody-bar").selectOption("1");
  await expect(page.getByLabel("Melody note for count 6", { exact: true })).toHaveValue("79");
  await page.getByRole("button", { name: "Move chord 1 right", exact: true }).click();
  await page.locator("#melody-bar").selectOption("2");
  await expect(page.getByLabel("Melody note for count 6", { exact: true })).toHaveValue("79");
  await page.locator("#melody-clear").click();
  await expect(page.getByLabel("Melody note for count 6", { exact: true })).toHaveValue("");
  await page.locator("#undo-button").click();
  await expect(page.getByLabel("Melody note for count 6", { exact: true })).toHaveValue("79");
  await page.locator("#duplicate-progression").click();
  await page.locator("#melody-bar").selectOption("2");
  await page.getByLabel("Melody note for count 6", { exact: true }).selectOption("81");
  await page.getByRole("button", { name: "Select Sunday morning", exact: true }).click();
  await page.locator("#melody-bar").selectOption("2");
  await expect(page.getByLabel("Melody note for count 6", { exact: true })).toHaveValue("79");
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

test("muting every part warns about silence; adding notes enables melody and mix edits stop cleanly", async ({ page }) => {
  await page.locator('[data-part="chords"][data-part-field="enabled"]').uncheck();
  await expect(page.locator("#silent-warning")).toBeVisible();
  await page.getByLabel("Melody note for count 1", { exact: true }).selectOption("72");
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

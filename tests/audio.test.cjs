const { test } = require("node:test");
const assert = require("node:assert/strict");
const Music = require("../music.js");
const { Transport } = require("../audio.js");

function parameter() {
  return {
    value: 0,
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    cancelScheduledValues() {}, setTargetAtTime(value) { this.value = value; },
  };
}

function harness(session = Music.defaultSession()) {
  const oscillators = [];
  const context = {
    currentTime: 0, state: "running", destination: {}, sampleRate: 44100,
    async resume() { this.state = "running"; },
    createGain() { return { gain: parameter(), connect() {}, disconnect() {} }; },
    createDynamicsCompressor() { return { threshold: {}, knee: {}, ratio: {}, connect() {} }; },
    createBuffer(channels, size) { return { getChannelData: () => new Float32Array(size) }; },
    createBufferSource() { return this.createOscillator(); },
    createBiquadFilter() { return { frequency: parameter(), Q: parameter(), gain: parameter(), connect() {}, disconnect() {} }; },
    createOscillator() {
      const source = {
        frequency: parameter(), connect() {}, disconnect() {},
        start(time) { this.startAt = time; }, stop(time) { this.stopAt = time; },
      };
      oscillators.push(source);
      return source;
    },
  };
  let callback = null;
  const clock = {
    setInterval(fn) { callback = fn; return 1; },
    clearInterval() { callback = null; },
  };
  const beats = [];
  const errors = [];
  const transport = new Transport({
    contextFactory: () => context, clock,
    onBeat: (cursor) => beats.push({ ...cursor, at: context.currentTime }),
    onError: (error) => errors.push(error),
  });
  function advance(seconds) {
    const target = context.currentTime + seconds;
    while (context.currentTime < target - 1e-10) {
      context.currentTime = Math.min(target, context.currentTime + 0.02);
      if (callback) callback();
    }
  }
  return { context, oscillators, transport, beats, errors, advance, session };
}

test("elapsed timer follows actual playback time, freezes on pause, and resets on Stop", async () => {
  const h = harness();
  await h.transport.play(h.session);
  assert.equal(h.transport.getElapsedSeconds(), 0);
  h.advance(1.56);
  assert.ok(Math.abs(h.transport.getElapsedSeconds() - 1.5) < 1e-8);
  h.transport.setTempo(180);
  h.advance(1);
  assert.ok(Math.abs(h.transport.getElapsedSeconds() - 2.5) < 1e-8);
  h.transport.pause();
  const pausedTime = h.transport.getElapsedSeconds();
  h.advance(3);
  assert.equal(h.transport.getElapsedSeconds(), pausedTime);
  await h.transport.play(h.session);
  h.advance(1.06);
  assert.ok(Math.abs(h.transport.getElapsedSeconds() - 3.5) < 1e-8);
  h.transport.stop();
  assert.equal(h.transport.getElapsedSeconds(), 0);
  assert.deepEqual(h.errors, []);
});

test("elapsed timer continues across loop passes and holds its final duration when finished", async () => {
  const h = harness();
  h.session.tempo = 120;
  h.session.continuous = true;
  h.session.progressions = [{ ...Music.progression(), repeats: 1, chords: [Music.chord()] }];
  await h.transport.play(h.session);
  h.advance(4.56);
  assert.equal(h.transport.currentCursor.cycle, 2);
  assert.ok(Math.abs(h.transport.getElapsedSeconds() - 4.5) < 1e-8);
  h.transport.setContinuous(false);
  h.advance(2);
  assert.equal(h.transport.status, "finished");
  assert.ok(Math.abs(h.transport.getElapsedSeconds() - 6) < 1e-8);
  h.advance(10);
  assert.ok(Math.abs(h.transport.getElapsedSeconds() - 6) < 1e-8);
  await h.transport.play(h.session);
  assert.equal(h.transport.getElapsedSeconds(), 0);
  h.transport.stop();
});

test("the audio clock finishes exactly the requested plays without an extra chord", async () => {
  const session = Music.defaultSession();
  session.tempo = 120;
  session.progressions[0].repeats = 2;
  session.progressions[0].chords = [Music.chord(), Music.chord(7)];
  const h = harness(session);
  await h.transport.play(session);
  h.advance(Music.sessionSeconds(session) + 0.2);
  assert.equal(h.transport.status, "finished");
  assert.equal(h.beats.length, 16);
  assert.equal(h.beats.at(-1).repeat, 1);
  assert.equal(h.beats.at(-1).chord, 1);
  assert.equal(h.transport.voices.size, 0);
  assert.deepEqual(h.errors, []);
});

test("pause cancels scheduled notes; resume returns to the current count; stop resets", async () => {
  const h = harness();
  await h.transport.play(h.session);
  h.advance(3);
  const pausedCursor = { ...h.transport.currentCursor };
  h.transport.pause();
  assert.equal(h.transport.status, "paused");
  assert.ok(h.oscillators.every((source) => source.stopAt <= h.context.currentTime + 0.03));
  const count = h.beats.length;
  h.advance(2);
  assert.equal(h.beats.length, count);
  await h.transport.play(h.session);
  h.advance(0.1);
  assert.deepEqual(h.transport.currentCursor, pausedCursor);
  h.transport.stop();
  assert.equal(h.transport.currentCursor, null);
  await h.transport.play(h.session);
  h.advance(0.1);
  assert.deepEqual(h.transport.currentCursor, Music.firstCursor());
});

test("starting at a progression skips earlier audio and plays all remaining bars and repeats in every meter", async () => {
  for (const meter of Object.keys(Music.METERS)) {
    for (const start of [1, 2]) {
      const session = Music.defaultSession();
      session.tempo = 120;
      session.meter = meter;
      session.progressions = [0, 5, 7].map((root, index) => ({
        ...Music.progression(), repeats: index === 1 ? 2 : 1,
        chords: [{ ...Music.chord(root), bars: index === 1 ? 2 : 1 }],
      }));
      const h = harness(session);
      const scheduled = [];
      const schedule = h.transport.schedule;
      h.transport.schedule = function (cursor, ...args) {
        scheduled.push({ ...cursor });
        return schedule.call(this, cursor, ...args);
      };
      await h.transport.play(session, start);
      assert.equal(h.transport.getElapsedSeconds(), 0);
      const expectedBars = session.progressions.slice(start).reduce((sum, item) => sum + Music.bars(item) * item.repeats, 0);
      const duration = expectedBars * Music.barSeconds(session);
      h.advance(duration + 0.2);
      assert.deepEqual(scheduled[0], { ...Music.firstCursor(), progression: start });
      assert.ok(scheduled.every((cursor) => cursor.progression >= start));
      assert.equal(scheduled.length, expectedBars * Music.METERS[meter].steps);
      assert.equal(scheduled.at(-1).progression, 2);
      if (start === 1) assert.ok(scheduled.some((cursor) => cursor.progression === 1 && cursor.repeat === 1 && cursor.bar === 1));
      assert.equal(h.transport.status, "finished");
      assert.ok(Math.abs(h.transport.getElapsedSeconds() - duration) < 1e-8);
      assert.equal(h.transport.voices.size, 0);
      assert.deepEqual(h.errors, []);
    }
  }
});

test("a later start resumes its own count even when paused before the first sound, and Stop permits restarting at zero", async () => {
  for (const beforePause of [0, 0.8]) {
    const h = harness();
    h.session.progressions.push(Music.progression());
    await h.transport.play(h.session, 1);
    h.advance(beforePause);
    h.transport.pause();
    const paused = { ...h.transport.currentCursor };
    const elapsed = h.transport.getElapsedSeconds();
    assert.equal(paused.progression, 1);
    h.advance(2);
    assert.equal(h.transport.getElapsedSeconds(), elapsed);
    await h.transport.play(h.session);
    h.advance(0.1);
    assert.deepEqual(h.transport.currentCursor, paused);
    h.transport.stop();
    await h.transport.play(h.session);
    h.advance(0.1);
    assert.deepEqual(h.transport.currentCursor, Music.firstCursor());
    h.transport.stop();
    assert.deepEqual(h.errors, []);
  }
});

test("looping after a later start returns to the whole song and still stops at the session boundary", async () => {
  const h = harness();
  h.session.tempo = 120;
  h.session.continuous = true;
  h.session.progressions = [0, 5, 7].map((root) => ({
    ...Music.progression(), repeats: 1, chords: [Music.chord(root)],
  }));
  await h.transport.play(h.session, 2);
  h.advance(2.2);
  assert.equal(h.beats[0].progression, 2);
  assert.equal(h.transport.currentCursor.progression, 0);
  assert.equal(h.transport.currentCursor.cycle, 1);
  h.transport.setContinuous(false);
  h.advance(6.2);
  assert.equal(h.transport.status, "finished");
  assert.equal(h.beats.length, 16);
  assert.ok(Math.abs(h.transport.getElapsedSeconds() - 8) < 1e-8);
  assert.deepEqual(h.errors, []);
});

test("invalid progression starts report an error without scheduling audio", async () => {
  for (const start of [-1, 0.5, 1]) {
    const h = harness();
    await h.transport.play(h.session, start);
    assert.equal(h.transport.status, "stopped");
    assert.match(h.errors[0].message, /existing progression/);
    assert.equal(h.oscillators.length, 0);
  }
});

test("Stop cancels a Play request that is still waiting for audio permission", async () => {
  const h = harness();
  h.session.progressions.push(Music.progression());
  let resume;
  h.context.state = "suspended";
  h.context.resume = () => new Promise((resolve) => {
    resume = () => { h.context.state = "running"; resolve(); };
  });
  const request = h.transport.play(h.session, 1);
  assert.equal(h.transport.status, "loading");
  h.transport.stop();
  resume();
  await request;
  h.advance(1);
  assert.equal(h.transport.status, "stopped");
  assert.equal(h.beats.length, 0);
  assert.equal(h.oscillators.length, 0);
});

test("changing tempo during playback changes subsequent spacing without resetting the chord", async () => {
  const h = harness();
  h.session.tempo = 60;
  await h.transport.play(h.session);
  h.advance(0.2);
  h.transport.setTempo(120);
  h.advance(2.5);
  assert.equal(h.transport.status, "playing");
  assert.ok(Math.abs((h.beats[2].at - h.beats[1].at) - 0.5) < 0.025);
  assert.equal(h.beats[1].step, 1);
  assert.equal(h.beats[2].step, 2);
  assert.deepEqual(h.errors, []);
});

test("a hung audio resume times out, ignores late completion, and permits a fresh Play", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness();
  let release;
  h.context.state = "suspended";
  h.context.resume = () => new Promise((resolve) => { release = resolve; });
  const pending = h.transport.play(h.session);
  assert.equal(h.transport.status, "loading");
  t.mock.timers.tick(8000);
  await pending;
  assert.equal(h.transport.status, "stopped");
  assert.match(h.errors[0].message, /too long/);
  h.context.state = "running";
  release();
  await Promise.resolve();
  assert.equal(h.oscillators.length, 0);
  await h.transport.play(h.session);
  h.advance(0.1);
  assert.equal(h.transport.status, "playing");
  assert.ok(h.oscillators.length > 0);
  h.transport.stop();
});

test("a cancelled sound test cannot schedule notes after an audio-start timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness();
  h.context.state = "suspended";
  h.context.resume = () => new Promise(() => {});
  const pending = h.transport.preview(Music.chord(), "piano", 0.65);
  h.transport.stop();
  t.mock.timers.tick(8000);
  assert.equal(await pending, false);
  assert.equal(h.oscillators.length, 0);
  assert.deepEqual(h.errors, []);
});

test("6/8 steady rhythm sounds twice per bar while arpeggios sound six times", async () => {
  const h = harness();
  h.session.meter = "6/8";
  h.session.tempo = 120;
  await h.transport.play(h.session);
  const notes = [];
  h.transport.addNote = (...args) => notes.push(args);
  for (const [pattern, expected] of [["hold", 1], ["pulse", 2], ["arpeggio", 6]]) {
    h.transport.session.progressions[0].pattern = pattern;
    notes.length = 0;
    for (let step = 0; step < 6; step += 1) h.transport.schedule({ ...Music.firstCursor(), step }, step / 6, false);
    const chordSize = Music.notes(h.session.progressions[0].chords[0], "guitar").length;
    assert.equal(notes.length, pattern === "arpeggio" ? expected : expected * chordSize);
  }
  h.transport.stop();
});

test("continuous mode can be turned off and ends at the next session boundary", async () => {
  const h = harness();
  h.session.tempo = 120;
  h.session.continuous = true;
  h.session.progressions[0].repeats = 1;
  h.session.progressions[0].chords = [Music.chord()];
  await h.transport.play(h.session);
  h.advance(2.5);
  assert.equal(h.transport.status, "playing");
  assert.equal(h.transport.currentCursor.cycle, 1);
  h.transport.setContinuous(false);
  h.advance(2);
  assert.equal(h.transport.status, "finished");
  assert.equal(h.beats.length, 8);
});

test("enabling continuous mode during the final count avoids a premature stop", async () => {
  const h = harness();
  h.session.tempo = 120;
  h.session.progressions[0].repeats = 1;
  h.session.progressions[0].chords = [Music.chord()];
  await h.transport.play(h.session);
  h.advance(1.8);
  assert.equal(h.transport.cursor, null);
  h.transport.setContinuous(true);
  h.advance(0.5);
  assert.equal(h.transport.status, "playing");
  assert.equal(h.transport.currentCursor.cycle, 1);
  h.transport.stop();
});

test("turning looping off just before a boundary cancels the next pass already in lookahead", async () => {
  const h = harness();
  h.session.tempo = 120;
  h.session.continuous = true;
  h.session.progressions[0].repeats = 1;
  h.session.progressions[0].chords = [Music.chord()];
  await h.transport.play(h.session);
  h.advance(2);
  assert.ok(h.transport.pending.some((event) => event.cursor.cycle === 1));
  const futureNotes = h.oscillators.filter((source) => source.startAt > h.context.currentTime);
  assert.ok(futureNotes.length > 0);
  h.transport.setContinuous(false);
  assert.ok(futureNotes.every((source) => source.stopAt <= h.context.currentTime));
  h.advance(0.2);
  assert.equal(h.transport.status, "finished");
  assert.equal(h.beats.length, 4);
});

test("a long timer interruption pauses instead of playing missed notes in a burst", async () => {
  const h = harness();
  await h.transport.play(h.session);
  h.context.currentTime = 20;
  h.transport.pump();
  assert.equal(h.transport.status, "paused");
  assert.equal(h.errors.length, 1);
  assert.match(h.errors[0].message, /inactive/);
  assert.equal(h.transport.voices.size, 0);
});

test("chord layers, bass, drums and melody share the same count and honor mutes and levels", () => {
  const h = harness();
  const section = h.session.progressions[0];
  Object.values(section.band).forEach((part) => { part.enabled = true; });
  section.melody.enabled = true;
  section.chords[0].melody = [[72, null, null, null, null, null]];
  h.transport.session = Music.validateSession(h.session);
  const notes = [];
  const drums = [];
  h.transport.addNote = (...args) => { notes.push(args); return {}; };
  h.transport.addDrum = (...args) => { drums.push(args); return {}; };
  h.transport.schedule(Music.firstCursor(), 5, false);
  assert.ok(notes.some(([midi, instrument, time]) => instrument === "guitar" && time === 5));
  assert.ok(notes.some(([midi, instrument, time]) => instrument === "piano" && midi === 48 && time === 5));
  assert.ok(notes.some(([midi, instrument, time, duration, velocity]) => instrument === "bass" && midi === 36 && time === 5 && velocity === 0.7));
  assert.ok(notes.some(([midi, instrument, time]) => instrument === "piano" && midi === 72 && time === 5));
  assert.ok(drums.some(([sound, time]) => sound === "kick" && time === 5));
  Object.values(h.transport.session.progressions[0].band).forEach((part) => { part.enabled = false; });
  notes.length = 0;
  drums.length = 0;
  h.transport.schedule(Music.firstCursor(), 6, false);
  assert.equal(notes.length, 1);
  assert.equal(notes[0][0], 72);
  assert.equal(drums.length, 0);
  notes.length = 0;
  h.transport.session.progressions[0].melody.volume = 0;
  h.transport.schedule(Music.firstCursor(), 7, false);
  assert.equal(notes.length, 0);
});

test("bass and drums follow 4/4, 3/4 and 6/8 rather than running on a separate timer", () => {
  for (const [meter, kicks, snares, bassNotes] of [
    ["4/4", [0, 2], [1, 3], [36, 43, 36, 43]],
    ["3/4", [0], [1, 2], [36, 43, 36]],
    ["6/8", [0], [3], [36, 43]],
  ]) {
    const h = harness();
    h.session.meter = meter;
    h.session.tempo = 60;
    const section = h.session.progressions[0];
    section.band.chords.enabled = false;
    section.band.bass.enabled = true;
    section.band.bass.pattern = "fifths";
    section.band.drums.enabled = true;
    h.transport.session = Music.validateSession(h.session);
    const notes = [];
    const drums = [];
    h.transport.addNote = (...args) => { notes.push(args); return {}; };
    h.transport.addDrum = (...args) => { drums.push(args); return {}; };
    for (let step = 0; step < Music.METERS[meter].steps; step += 1) {
      h.transport.schedule({ ...Music.firstCursor(), step }, step, false);
    }
    assert.deepEqual(notes.map(([midi]) => midi), bassNotes);
    assert.deepEqual(drums.filter(([sound]) => sound === "kick").map(([, time]) => time), kicks);
    assert.deepEqual(drums.filter(([sound]) => sound === "snare").map(([, time]) => time), snares);
    h.transport.session.progressions[0].band.drums.pattern = "driving";
    drums.length = 0;
    h.transport.schedule(Music.firstCursor(), 10, false);
    assert.ok(drums.some(([sound, time]) => sound === "hat" && time === 10 + Music.stepSeconds(h.session) / 2));
  }
});

test("melody stays attached to its chord and bar; hidden notes do not play in shorter meters", () => {
  const h = harness();
  const section = h.session.progressions[0];
  section.band.chords.enabled = false;
  section.melody.enabled = true;
  section.chords = [Music.chord(0, "major", 2)];
  section.chords[0].melody = [[60, null, 64, 67, 69, 71], [72, null, null, null, null, null]];
  h.transport.session = Music.validateSession(h.session);
  const notes = [];
  h.transport.addNote = (...args) => { notes.push(args); return {}; };
  for (const meter of ["4/4", "3/4", "6/8"]) {
    h.transport.session.meter = meter;
    notes.length = 0;
    for (let bar = 0; bar < 2; bar += 1) {
      for (let step = 0; step < Music.METERS[meter].steps; step += 1) {
        h.transport.schedule({ ...Music.firstCursor(), bar, step }, bar * 6 + step, false);
      }
    }
    assert.deepEqual(notes.map(([midi]) => midi), meter === "6/8" ? [60, 64, 67, 69, 71, 72]
      : meter === "4/4" ? [60, 64, 67, 72] : [60, 64, 72]);
  }
});

test("custom drum subdivisions stay on the audio clock across bars, tempo changes and mutes", () => {
  for (const meter of ["4/4", "3/4", "6/8"]) {
    const h = harness();
    h.session.meter = meter;
    h.session.tempo = 120;
    const drums = h.session.progressions[0].band.drums;
    drums.enabled = true;
    drums.pattern = "custom";
    drums.grid = Music.createDrumGrid();
    Object.values(drums.grid[meter]).forEach((row) => row.fill(false));
    drums.grid[meter].kick[1] = true;
    drums.grid[meter].snare[2] = true;
    h.session.progressions[0].band.chords.enabled = false;
    h.transport.session = Music.validateSession(h.session);
    const hits = [];
    h.transport.addDrum = (sound, time) => { hits.push([sound, time]); return {}; };
    for (let bar = 0; bar < 2; bar += 1) {
      for (let step = 0; step < Music.METERS[meter].steps; step += 1) {
        h.transport.schedule({ ...Music.firstCursor(), bar, step },
          5 + bar * Music.barSeconds(h.session) + step * Music.stepSeconds(h.session), false);
      }
    }
    const interval = Music.stepSeconds(h.session) / Music.DRUM_DIVISIONS[meter];
    assert.deepEqual(hits, [
      ["kick", 5 + interval], ["snare", 5 + 2 * interval],
      ["kick", 5 + Music.barSeconds(h.session) + interval], ["snare", 5 + Music.barSeconds(h.session) + 2 * interval],
    ]);
    hits.length = 0;
    h.transport.setTempo(60);
    h.transport.schedule(Music.firstCursor(), 10, false);
    assert.equal(hits[0][1], 10 + interval * 2);
    hits.length = 0;
    h.transport.session.progressions[0].band.drums.enabled = false;
    h.transport.schedule(Music.firstCursor(), 11, false);
    assert.deepEqual(hits, []);
  }
});

test("F-major playback schedules Bb melody notes and preserves borrowed notes rather than transposing", () => {
  const h = harness();
  const section = h.session.progressions[0];
  section.key = "F";
  section.band.chords.enabled = false;
  section.melody.enabled = true;
  section.chords = [Music.chord(10)];
  section.chords[0].melody = [[70, 82, 71, null, null, null]];
  h.transport.session = Music.validateSession(h.session);
  const notes = [];
  h.transport.addNote = (...args) => { notes.push(args); return {}; };
  for (let step = 0; step < 4; step += 1) h.transport.schedule({ ...Music.firstCursor(), step }, step, false);
  assert.deepEqual(notes.map(([midi]) => midi), [70, 82, 71]);
  assert.ok(notes.every(([, instrument]) => instrument === "piano"));
});

test("phrase note edits take effect on the next loop without restarting or changing the current pass", async () => {
  const h = harness();
  const section = h.session.progressions[0];
  section.chords = [Music.chord()];
  section.chords[0].melody = [[60, null, null, 64, null, null]];
  h.session.tempo = 120;
  const phrase = Music.phraseSession(h.session, section.id, [`${section.chords[0].id}:0`], false, true);
  const notes = [];
  h.transport.addNote = (midi, instrument, time) => { notes.push({ midi, time }); return { stop() {} }; };
  await h.transport.play(phrase);
  h.advance(0.3);
  const changed = structuredClone(phrase);
  changed.progressions[0].chords[0].melody[0] = [70, null, null, 72, null, null];
  h.transport.queueSession(changed);
  h.advance(3.5);
  assert.deepEqual(notes.map(({ midi }) => midi), [60, 64, 70, 72]);
  assert.ok(Math.abs(notes[2].time - notes[0].time - 2) < 1e-8);
  assert.equal(h.transport.status, "playing");
  h.transport.stop();
  assert.equal(h.transport.voices.size, 0);
});

test("recording count-in uses the same audio clock and ends after exactly one backing pass", async () => {
  const h = harness();
  h.session.tempo = 120;
  h.session.progressions[0].chords = [Music.chord()];
  h.session.progressions[0].repeats = 1;
  let startsAt;
  await h.transport.play(h.session, 0, { countIn: true, onStart: (time) => { startsAt = time; } });
  assert.ok(Math.abs(startsAt - 2.06) < 1e-8);
  h.advance(1.9);
  assert.equal(h.beats.length, 0);
  assert.equal(h.transport.getElapsedSeconds(), 0);
  h.advance(2.3);
  assert.equal(h.beats.length, 4);
  assert.equal(h.transport.status, "finished");
  assert.deepEqual(h.errors, []);
});

test("a late phrase edit replaces the next loop's notes already queued in lookahead", async () => {
  const h = harness();
  const section = h.session.progressions[0];
  h.session.tempo = 120;
  section.chords = [Music.chord()];
  section.chords[0].melody = [[60, null, null, null, null, null]];
  const phrase = Music.phraseSession(h.session, section.id, [`${section.chords[0].id}:0`], false, true);
  const notes = [];
  h.transport.addNote = (midi, instrument, time) => {
    const voice = { midi, time, cancelled: false, stop() { this.cancelled = true; } };
    notes.push(voice);
    return voice;
  };
  await h.transport.play(phrase);
  h.advance(1.98);
  assert.equal(notes.length, 2);
  const update = structuredClone(phrase);
  update.progressions[0].chords[0].melody[0][0] = 72;
  h.transport.queueSession(update);
  h.advance(0.2);
  assert.deepEqual(notes.filter((note) => !note.cancelled).map(({ midi }) => midi), [60, 72]);
  assert.ok(Math.abs(notes.at(-1).time - 2.06) < 1e-8);
});

test("layered playback stops every instrument on pause, Stop and loop boundaries", async () => {
  const h = harness();
  h.session.tempo = 120;
  h.session.continuous = true;
  const section = h.session.progressions[0];
  section.repeats = 1;
  section.chords = [Music.chord()];
  Object.values(section.band).forEach((part) => { part.enabled = true; });
  section.band.drums.pattern = "driving";
  section.melody.enabled = true;
  section.chords[0].melody = [[72, 74, 76, 79, null, null]];
  await h.transport.play(h.session);
  h.advance(0.7);
  h.transport.pause();
  assert.equal(h.transport.voices.size, 0);
  assert.ok(h.oscillators.every((source) => source.stopAt <= h.context.currentTime + 0.03));
  await h.transport.play(h.session);
  h.advance(0.2);
  h.transport.stop();
  assert.equal(h.transport.voices.size, 0);
  assert.ok(h.oscillators.every((source) => source.stopAt <= h.context.currentTime + 0.03));
  await h.transport.play(h.session);
  h.advance(2);
  const future = h.oscillators.filter((source) => source.startAt > h.context.currentTime);
  assert.ok(future.length > 0);
  h.transport.setContinuous(false);
  assert.ok(future.every((source) => source.stopAt <= h.context.currentTime));
  h.advance(0.2);
  assert.equal(h.transport.status, "finished");
  assert.equal(h.transport.voices.size, 0);
  assert.deepEqual(h.errors, []);
});

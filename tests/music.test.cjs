const { test } = require("node:test");
const assert = require("node:assert/strict");
const Music = require("../music.js");

function timeline(session) {
  const events = [];
  for (let cursor = Music.firstCursor(); cursor; cursor = Music.advanceCursor(session, cursor)) {
    events.push(cursor);
    if (events.length > 10_000) throw new Error("Timeline did not finish.");
  }
  return events;
}

test("the beginner palette contains the seven C-major chords and their actual notes", () => {
  assert.deepEqual(Music.C_MAJOR_CHORDS.map((chord) => [Music.chordName(chord), Music.chordTones(chord)]), [
    ["C", ["C", "E", "G"]], ["Dm", ["D", "F", "A"]], ["Em", ["E", "G", "B"]],
    ["F", ["F", "A", "C"]], ["G", ["G", "B", "D"]], ["Am", ["A", "C", "E"]],
    ["Bdim", ["B", "D", "F"]],
  ]);
  assert.ok(Music.C_MAJOR_CHORDS.every(Music.inCMajor));
  assert.ok(Music.PRESETS.every((preset) => preset.chords.every(([root, quality]) => Music.inCMajor({ root, quality }))));
});

test("richer chords are allowed only when every note belongs to C major", () => {
  for (const [root, quality] of [[0, "maj7"], [2, "m7"], [7, "7"], [5, "maj7"], [9, "sus4"]]) {
    assert.equal(Music.inCMajor(Music.chord(root, quality)), true);
  }
  for (const [root, quality] of [[0, "minor"], [2, "major"], [4, "major"], [5, "7"], [1, "major"]]) {
    assert.equal(Music.inCMajor(Music.chord(root, quality)), false);
  }
  const legacySession = Music.defaultSession();
  legacySession.progressions[0].chords[0] = Music.chord(0, "minor");
  assert.equal(Music.validateSession(legacySession).progressions[0].chords[0].quality, "minor");
});

test("all chord qualities produce the right pitch classes on both instruments", () => {
  for (let root = 0; root < 12; root += 1) {
    for (const [quality, definition] of Object.entries(Music.QUALITIES)) {
      const expected = [...new Set(definition.intervals.map((interval) => (root + interval) % 12))].sort();
      for (const instrument of ["piano", "guitar"]) {
        const notes = Music.notes(Music.chord(root, quality), instrument);
        assert.deepEqual([...new Set(notes.map((note) => note % 12))].sort(), expected, `${root} ${quality} ${instrument}`);
        assert.ok(notes.every((note) => note >= 40 && note <= 83));
      }
    }
  }
});

test("F-major choices include Bb, Gm, Edim and only matching variations and melody pitches", () => {
  assert.deepEqual(Music.keyChords("F").map((chord) => [Music.chordName(chord), Music.chordTones(chord)]), [
    ["F", ["F", "A", "C"]], ["Gm", ["G", "Bb", "D"]], ["Am", ["A", "C", "E"]],
    ["Bb", ["Bb", "D", "F"]], ["C", ["C", "E", "G"]], ["Dm", ["D", "F", "A"]],
    ["Edim", ["E", "G", "Bb"]],
  ]);
  for (const [root, quality] of [[0, "7"], [7, "m7"], [10, "maj7"], [5, "maj7"]]) {
    assert.equal(Music.inKey(Music.chord(root, quality), "F"), true);
  }
  for (const [root, quality] of [[7, "major"], [4, "minor"], [0, "maj7"], [5, "7"]]) {
    assert.equal(Music.inKey(Music.chord(root, quality), "F"), false);
  }
  assert.deepEqual(Music.melodyNotes("F").map(({ midi }) => midi),
    [60, 62, 64, 65, 67, 69, 70, 72, 74, 76, 77, 79, 81, 82, 84]);
  assert.deepEqual(Music.melodyNotes("C").filter(({ midi }) => midi % 12 >= 10).map(({ label }) => label), ["B4", "B5"]);
});

test("legacy keys default to C and F-major songs round-trip without rewriting borrowed or hidden notes", () => {
  const song = Music.defaultSession();
  delete song.progressions[0].key;
  assert.equal(Music.validateSession(song).progressions[0].key, "C");
  assert.equal(song.progressions[0].key, undefined);
  song.progressions[0].key = "F";
  song.progressions[0].chords = [Music.chord(10), Music.chord(7)];
  song.progressions[0].chords[0].melody = [[70, 82, 71, null, 83, null], [82, null, null, null, null, null]];
  const restored = Music.validateSession(JSON.parse(JSON.stringify(song)));
  assert.deepEqual(restored, song);
  restored.progressions[0].key = "C";
  const changed = Music.validateSession(restored);
  assert.deepEqual(changed.progressions[0].chords, song.progressions[0].chords);
  changed.progressions[0].chords[0].melody[0][0] = 60;
  assert.equal(song.progressions[0].chords[0].melody[0][0], 70);
  for (const key of ["G", "F major", "__proto__", null, 5]) {
    const invalid = structuredClone(song);
    invalid.progressions[0].key = key;
    assert.throws(() => Music.validateSession(invalid), /supported progression key/);
  }
});

test("a repeat count is total plays, not extra plays, and sections advance in order", () => {
  const session = Music.defaultSession();
  session.progressions = [
    { ...Music.progression(), repeats: 2, chords: [Music.chord(0, "major", 2), Music.chord(9, "minor", 1)] },
    { ...Music.progression(), repeats: 1, chords: [Music.chord(5, "major", 1)] },
  ];
  const events = timeline(session);
  assert.equal(events.length, (3 * 2 + 1) * 4);
  assert.deepEqual(events.filter((event) => event.step === 0).map((event) =>
    [event.progression, event.repeat, event.chord, event.bar]), [
    [0, 0, 0, 0], [0, 0, 0, 1], [0, 0, 1, 0],
    [0, 1, 0, 0], [0, 1, 0, 1], [0, 1, 1, 0],
    [1, 0, 0, 0],
  ]);
});

test("4/4 and 3/4 use quarter-note tempo; 6/8 uses dotted-quarter tempo", () => {
  const session = Music.defaultSession();
  session.tempo = 120;
  for (const [meter, duration, count] of [["4/4", 2, 4], ["3/4", 1.5, 3], ["6/8", 1, 6]]) {
    session.meter = meter;
    session.progressions = [{ ...Music.progression(), repeats: 1, chords: [Music.chord()] }];
    assert.equal(Music.barSeconds(session), duration);
    assert.equal(Music.sessionSeconds(session), duration);
    const events = timeline(session);
    assert.equal(events.length, count);
    assert.ok(Math.abs(Music.position(session, events.at(-1)) + Music.stepSeconds(session) - duration) < 1e-10);
  }
});

test("continuous playback wraps only after every section and its repeats", () => {
  const session = Music.defaultSession();
  session.continuous = true;
  session.progressions = [
    { ...Music.progression(), repeats: 2, chords: [Music.chord()] },
    { ...Music.progression(), repeats: 1, chords: [Music.chord(7)] },
  ];
  let cursor = Music.firstCursor();
  for (let step = 0; step < 12; step += 1) cursor = Music.advanceCursor(session, cursor);
  assert.deepEqual(cursor, { ...Music.firstCursor(), cycle: 1 });
  session.continuous = false;
  for (let step = 0; step < 12; step += 1) cursor = Music.advanceCursor(session, cursor);
  assert.equal(cursor, null);
});

test("custom drums preserve separate meter grids through save/load and reject damaged steps", () => {
  const session = Music.defaultSession();
  const drums = session.progressions[0].band.drums;
  drums.pattern = "custom";
  drums.grid = Music.createDrumGrid("driving");
  drums.grid["4/4"].kick[3] = true;
  const restored = Music.validateSession(JSON.parse(JSON.stringify(session)));
  assert.deepEqual(restored, session);
  restored.progressions[0].band.drums.grid["4/4"].kick[3] = false;
  assert.equal(drums.grid["4/4"].kick[3], true);
  assert.notDeepEqual(drums.grid["4/4"].kick, drums.grid["3/4"].kick);
  for (const damage of [
    (part) => { delete part.grid; },
    (part) => { delete part.grid["6/8"]; },
    (part) => { part.grid["4/4"].kick.pop(); },
    (part) => { part.grid["3/4"].snare[0] = 1; },
    (part) => { delete part.grid["4/4"].hat[1]; },
  ]) {
    const invalid = structuredClone(session);
    damage(invalid.progressions[0].band.drums);
    assert.throws(() => Music.validateSession(invalid), /grid/i);
  }
});

test("copying drum presets keeps their hit positions and custom grids add only selected subdivisions", () => {
  for (const pattern of ["steady", "soft", "driving"]) {
    const grid = Music.createDrumGrid(pattern);
    for (const [meter, { steps }] of Object.entries(Music.METERS)) {
      for (let step = 0; step < steps; step += 1) {
        const positions = (hits) => hits.map(({ sound, offset }) => `${sound}:${offset}`).sort();
        assert.deepEqual(positions(Music.drumHits("custom", meter, step, grid)),
          positions(Music.drumHits(pattern, meter, step)));
      }
    }
  }
  const grid = Music.createDrumGrid();
  Object.values(grid["4/4"]).forEach((row) => row.fill(false));
  grid["4/4"].kick[3] = true;
  grid["4/4"].snare[3] = true;
  assert.deepEqual(Music.drumHits("custom", "4/4", 0, grid).map(({ sound, offset }) => [sound, offset]),
    [["kick", 0.75], ["snare", 0.75]]);
  assert.deepEqual(Music.drumHits("custom", "4/4", 1, grid), []);
});

test("saved sessions round-trip without losing instruments, bar lengths or repeats", () => {
  const session = Music.defaultSession();
  session.meter = "6/8";
  session.volume = 0;
  session.progressions.push(Music.progression(Music.PRESETS[1]));
  session.progressions[1].repeats = 32;
  session.progressions[1].chords[0].bars = 8;
  const loaded = Music.validateSession(JSON.parse(JSON.stringify(session)));
  assert.deepEqual(loaded, session);
  loaded.progressions[0].chords[0].root = 5;
  assert.equal(session.progressions[0].chords[0].root, 0);
});

test("invalid or hostile session files are rejected instead of silently repaired", () => {
  const invalidEdits = [
    (session) => { session.name = " "; },
    (session) => { session.name = "x".repeat(61); },
    (session) => { session.name = null; },
    (session) => { session.tempo = 0; },
    (session) => { session.tempo = "92"; },
    (session) => { session.tempo = 92.5; },
    (session) => { session.meter = "__proto__"; },
    (session) => { session.volume = NaN; },
    (session) => { session.continuous = "true"; },
    (session) => { session.progressions = []; },
    (session) => { session.progressions[0].name = " "; },
    (session) => { session.progressions[0].instrument = "violin"; },
    (session) => { session.progressions[0].repeats = 0; },
    (session) => { session.progressions[0].chords = []; },
    (session) => { session.progressions[0].chords[0].quality = "toString"; },
    (session) => { session.progressions[0].chords[0].bars = 9; },
    (session) => { session.progressions[0].chords[0].root = 12; },
    (session) => { session.progressions[0].chords[0].id = '"><script>'; },
    (session) => { session.progressions[0].chords[1].id = session.progressions[0].chords[0].id; },
    (session) => { session.progressions = Array.from({ length: 21 }, () => Music.progression()); },
  ];
  for (const change of invalidEdits) {
    const session = Music.defaultSession();
    change(session);
    assert.throws(() => Music.validateSession(session));
  }
  assert.throws(() => Music.validateSession(null));
});

test("legacy files gain a session name while named files preserve it", () => {
  const session = Music.defaultSession();
  delete session.name;
  assert.equal(Music.validateSession(session).name, "My first session");
  session.name = "  Evening & ideas  ";
  assert.equal(Music.validateSession(JSON.parse(JSON.stringify(session))).name, "Evening & ideas");
});

test("legacy progressions keep their sound while new parts and lyrics default to off or empty", () => {
  const legacy = Music.defaultSession();
  for (const section of legacy.progressions) {
    delete section.band;
    delete section.melody;
    delete section.lyrics;
    section.chords.forEach((chord) => { delete chord.melody; });
  }
  const restored = Music.validateSession(legacy);
  const section = restored.progressions[0];
  assert.equal(section.instrument, legacy.progressions[0].instrument);
  assert.equal(section.pattern, legacy.progressions[0].pattern);
  assert.deepEqual(section.band.chords, { enabled: true, volume: 1 });
  assert.ok(["harmony", "bass", "drums"].every((key) => !section.band[key].enabled));
  assert.equal(section.melody.enabled, false);
  assert.equal(section.lyrics, "");
  assert.ok(section.chords.every((chord) => chord.melody.length === 0));
  assert.equal(legacy.progressions[0].band, undefined);
});

test("layered songs round-trip notes, hidden counts and lyrics without sharing editable arrays", () => {
  const song = Music.defaultSession();
  const section = song.progressions[0];
  Object.values(section.band).forEach((part) => { part.enabled = true; });
  section.band.bass.pattern = "fifths";
  section.band.drums.pattern = "driving";
  section.melody.enabled = true;
  section.chords[0].melody = [[60, null, 64, 67, 69, 71], [72, null, null, null, null, null]];
  section.lyrics = "A quiet verse\nA little room for a chorus";
  const restored = Music.validateSession(JSON.parse(JSON.stringify(song)));
  assert.deepEqual(restored, song);
  restored.progressions[0].chords[0].melody[0][0] = 72;
  restored.progressions[0].band.bass.volume = 0;
  assert.equal(section.chords[0].melody[0][0], 60);
  assert.equal(section.band.bass.volume, 0.7);
  for (const change of [
    (value) => { value.band.drums.pattern = "unknown"; },
    (value) => { value.band.bass.volume = 2; },
    (value) => { value.band = null; },
    (value) => { value.melody.enabled = "yes"; },
    (value) => { value.chords[0].melody[0][0] = 61; },
    (value) => { value.chords[0].melody[0].pop(); },
    (value) => { value.lyrics = {}; },
  ]) {
    const invalid = structuredClone(song);
    change(invalid.progressions[0]);
    assert.throws(() => Music.validateSession(invalid));
  }
});

test("session libraries round-trip independent arrangements and reject damaged entries", () => {
  const library = {
    version: 1, activeId: "second",
    sessions: [
      { id: "first", session: Music.defaultSession() },
      { id: "second", session: { ...Music.defaultSession(), name: "Evening", tempo: 128 } },
    ],
  };
  const restored = Music.validateLibrary(JSON.parse(JSON.stringify(library)));
  assert.deepEqual(restored, library);
  restored.sessions[1].session.progressions[0].chords[0].root = 7;
  assert.equal(library.sessions[1].session.progressions[0].chords[0].root, 0);
  for (const change of [
    (value) => { value.activeId = "missing"; },
    (value) => { value.sessions[1].id = "first"; },
    (value) => { value.sessions[1].id = '"><script>'; },
    (value) => { value.sessions[1].session.tempo = 0; },
    (value) => { value.sessions = []; },
  ]) {
    const invalid = structuredClone(library);
    change(invalid);
    assert.throws(() => Music.validateLibrary(invalid));
  }
});

test("phrase previews select only checked bars in song order without mutating hidden notes or band settings", () => {
  const song = Music.defaultSession();
  const section = song.progressions[0];
  section.chords[0].bars = 3;
  section.chords[0].melody = [[60, null, null, null, 71, null], [64, null, null, null, null, null], [67, null, null, null, null, null]];
  const original = JSON.stringify(song);
  const keys = [`${section.chords[1].id}:0`, `${section.chords[0].id}:2`, `${section.chords[0].id}:0`];
  const phrase = Music.phraseSession(song, section.id, keys, false, true);
  assert.deepEqual(phrase.progressions[0].chords.map((item) => item.bars), [2, 1]);
  assert.deepEqual(phrase.progressions[0].chords[0].melody, [section.chords[0].melody[0], section.chords[0].melody[2]]);
  assert.equal(phrase.progressions[0].repeats, 1);
  assert.equal(phrase.progressions[0].melody.enabled, true);
  assert.equal(phrase.continuous, true);
  assert.ok(Object.values(phrase.progressions[0].band).every((part) => !part.enabled));
  assert.deepEqual(Music.phraseSession(song, section.id, keys, true).progressions[0].band, section.band);
  assert.equal(JSON.stringify(song), original);
  assert.throws(() => Music.phraseSession(song, section.id, ["missing:0"]), /no longer exist/);
});

test("structured lyrics and song notes preserve legacy words, survive backups and reject invalid sections", () => {
  const song = Music.defaultSession();
  song.progressions[0].lyrics = "Legacy verse\nKeep every word";
  song.notes = "Try a gentler chorus";
  song.lyricSections = [
    { id: "verse", name: "Verse 1", text: song.progressions[0].lyrics, progressionIds: [song.progressions[0].id] },
    { id: "chorus", name: "Chorus", text: "Something new", progressionIds: [song.progressions[0].id, "deleted-progression"] },
  ];
  assert.deepEqual(Music.validateSession(JSON.parse(JSON.stringify(song))), song);
  const restored = Music.validateSession(song);
  restored.lyricSections[0].progressionIds.push("another");
  assert.equal(song.lyricSections[0].progressionIds.length, 1);
  for (const change of [
    (input) => { input.notes = []; },
    (input) => { input.lyricSections[0].text = {}; },
    (input) => { input.lyricSections[0].name = ""; },
    (input) => { input.lyricSections[1].id = "verse"; },
    (input) => { input.lyricSections[0].progressionIds = ["bad id"]; },
  ]) {
    const invalid = structuredClone(song);
    change(invalid);
    assert.throws(() => Music.validateSession(invalid));
  }
});

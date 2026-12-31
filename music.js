(function (root, factory) {
  const music = factory();
  if (typeof module === "object" && module.exports) module.exports = music;
  else root.ChordMusic = music;
})(globalThis, function () {
  "use strict";

  const ROOTS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const QUALITIES = {
    major: { label: "Major", suffix: "", intervals: [0, 4, 7] },
    minor: { label: "Minor", suffix: "m", intervals: [0, 3, 7] },
    "7": { label: "Dominant 7", suffix: "7", intervals: [0, 4, 7, 10] },
    maj7: { label: "Major 7", suffix: "maj7", intervals: [0, 4, 7, 11] },
    m7: { label: "Minor 7", suffix: "m7", intervals: [0, 3, 7, 10] },
    sus2: { label: "Sus 2", suffix: "sus2", intervals: [0, 2, 7] },
    sus4: { label: "Sus 4", suffix: "sus4", intervals: [0, 5, 7] },
    dim: { label: "Diminished", suffix: "dim", intervals: [0, 3, 6] },
  };
  const METERS = {
    "4/4": { steps: 4, subdivision: 1, label: "4/4", hint: "4 quarter-note beats per bar", feel: "A familiar, steady groove." },
    "3/4": { steps: 3, subdivision: 1, label: "3/4", hint: "3 quarter-note beats per bar", feel: "A gentle, waltz-like sway." },
    "6/8": { steps: 6, subdivision: 3, label: "6/8", hint: "2 dotted-quarter beats per bar", feel: "Two rolling groups of three." },
  };
  const LIMITS = { progressions: 20, chords: 32, repeats: 32, minTempo: 40, maxTempo: 220 };
  const KEYS = {
    C: { label: "C major", notes: [0, 2, 4, 5, 7, 9, 11] },
    F: { label: "F major", notes: [5, 7, 9, 10, 0, 2, 4] },
  };
  const C_MAJOR_NOTES = KEYS.C.notes;
  const BASS_PATTERNS = { roots: "Root on each bar", pulse: "Steady roots", fifths: "Root and fifth" };
  const DRUM_PATTERNS = { steady: "Steady beat", soft: "Soft beat", driving: "Driving beat", custom: "My beat grid" };
  const DRUM_SOUNDS = { kick: "Kick", snare: "Snare", hat: "Hi-hat" };
  const DRUM_DIVISIONS = { "4/4": 4, "3/4": 4, "6/8": 2 };
  const MELODY_NOTES = Array.from({ length: 25 }, (_, index) => 60 + index)
    .filter((midi) => Object.values(KEYS).some((key) => key.notes.includes(midi % 12)))
    .map((midi) => ({ midi, label: `${ROOTS[midi % 12]}${Math.floor(midi / 12) - 1}` }));
  const C_MAJOR_CHORDS = keyChords("C");
  const PRESETS = [
    { id: "easy", name: "Sunday morning", description: "C, F, G, C: an easy way to hear C as home.", tag: "START HERE", instrument: "guitar", pattern: "pulse", chords: [[0, "major"], [5, "major"], [7, "major"], [0, "major"]] },
    { id: "soft", name: "After hours", description: "A softer place to land.", tag: "DREAMY", instrument: "piano", pattern: "hold", chords: [[5, "maj7"], [9, "m7"], [0, "maj7"], [7, "major"]] },
    { id: "minor", name: "A little bittersweet", description: "A little mood. A little movement.", tag: "REFLECTIVE", instrument: "guitar", pattern: "arpeggio", chords: [[9, "minor"], [5, "major"], [0, "major"], [7, "major"]] },
  ];
  const OPEN_GUITAR = {
    C: [48, 52, 55, 60, 64], Cm: [48, 55, 60, 63, 67],
    D: [50, 57, 62, 66], Dm: [50, 57, 62, 65],
    E: [40, 47, 52, 56, 59, 64], Em: [40, 47, 52, 55, 59, 64],
    F: [41, 48, 53, 57, 60, 65], G: [43, 47, 50, 55, 59, 67],
    A: [45, 52, 57, 61, 64], Am: [45, 52, 57, 60, 64],
    B: [47, 54, 59, 63, 66], Bm: [47, 54, 59, 62, 66],
  };

  function id() {
    return globalThis.crypto?.randomUUID?.() || `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function chord(root = 0, quality = "major", bars = 1) {
    return { id: id(), root, quality, bars, melody: [] };
  }

  function defaultBand() {
    return {
      chords: { enabled: true, volume: 1 },
      harmony: { enabled: false, volume: 0.55, pattern: "hold" },
      bass: { enabled: false, volume: 0.7, pattern: "roots" },
      drums: { enabled: false, volume: 0.55, pattern: "steady" },
    };
  }

  function progression(preset = PRESETS[0]) {
    return {
      id: id(), name: preset.name, key: "C", instrument: preset.instrument,
      pattern: preset.pattern, repeats: 4,
      band: defaultBand(), melody: { enabled: false, volume: 0.7 }, lyrics: "",
      chords: preset.chords.map(([note, quality]) => chord(note, quality)),
    };
  }

  function defaultSession() {
    return {
      version: 1, name: "My first session", notes: "", tempo: 92, meter: "4/4", volume: 0.65,
      metronome: false, continuous: false, progressions: [progression()],
    };
  }

  function chordName(value) {
    return ROOTS[value.root] + QUALITIES[value.quality].suffix;
  }

  function chordTones(value) {
    return QUALITIES[value.quality].intervals.map((interval) => ROOTS[(value.root + interval) % 12]);
  }

  function inCMajor(value) {
    return inKey(value, "C");
  }

  function inKey(value, key) {
    return QUALITIES[value.quality].intervals.every((interval) => KEYS[key].notes.includes((value.root + interval) % 12));
  }

  function keyChords(key) {
    const qualities = ["major", "minor", "minor", "major", "major", "minor", "dim"];
    return KEYS[key].notes.map((root, index) => ({ root, quality: qualities[index] }));
  }

  function melodyNotes(key) {
    return MELODY_NOTES.filter(({ midi }) => KEYS[key].notes.includes(midi % 12));
  }

  function phraseSession(input, progressionId, barKeys, backing = false, loop = false) {
    const session = validateSession(input);
    const section = session.progressions.find((item) => item.id === progressionId);
    if (!section || !barKeys.length) throw new Error("Choose melody bars to listen to.");
    const found = [];
    section.chords = section.chords.flatMap((chord) => {
      const melody = [];
      for (let bar = 0; bar < chord.bars; bar += 1) {
        const key = `${chord.id}:${bar}`;
        if (barKeys.includes(key)) {
          found.push(key);
          melody.push(chord.melody[bar] ?? Array(6).fill(null));
        }
      }
      return melody.length ? [{ ...chord, bars: melody.length, melody }] : [];
    });
    if (found.length !== barKeys.length) throw new Error("Some preview bars no longer exist. Check the bars again.");
    section.repeats = 1;
    section.melody.enabled = true;
    if (!backing) Object.values(section.band).forEach((part) => { part.enabled = false; });
    session.progressions = [section];
    session.continuous = loop;
    session.metronome = false;
    return session;
  }

  function notes(value, instrument) {
    const intervals = QUALITIES[value.quality].intervals;
    if (instrument === "bass") return [36 + value.root];
    if (instrument === "piano") {
      const bass = 48 + value.root;
      return [bass, ...intervals.map((interval) => bass + 12 + interval)];
    }
    const open = OPEN_GUITAR[chordName(value)];
    if (open) return [...open];
    const bass = 40 + ((value.root - 4 + 12) % 12);
    return [
      bass, bass + intervals[2], bass + 12, bass + 12 + intervals[1],
      bass + 12 + intervals[2], bass + (intervals[3] === undefined ? 24 : 12 + intervals[3]),
    ].sort((a, b) => a - b);
  }

  function stepSeconds(session) {
    return 60 / session.tempo / METERS[session.meter].subdivision;
  }

  function barSeconds(session) {
    return stepSeconds(session) * METERS[session.meter].steps;
  }

  function bars(value) {
    return value.chords.reduce((total, item) => total + item.bars, 0);
  }

  function sessionSeconds(session) {
    return session.progressions.reduce((total, item) => total + bars(item) * item.repeats, 0) * barSeconds(session);
  }

  function firstCursor() {
    return { progression: 0, repeat: 0, chord: 0, bar: 0, step: 0, cycle: 0 };
  }

  function advanceCursor(session, current) {
    const next = { ...current, step: current.step + 1 };
    const section = session.progressions[next.progression];
    if (next.step < METERS[session.meter].steps) return next;
    next.step = 0;
    next.bar += 1;
    if (next.bar < section.chords[next.chord].bars) return next;
    next.bar = 0;
    next.chord += 1;
    if (next.chord < section.chords.length) return next;
    next.chord = 0;
    next.repeat += 1;
    if (next.repeat < section.repeats) return next;
    next.repeat = 0;
    next.progression += 1;
    if (next.progression < session.progressions.length) return next;
    return session.continuous ? { ...firstCursor(), cycle: current.cycle + 1 } : null;
  }

  function position(session, cursor) {
    const section = session.progressions[cursor.progression];
    let elapsedBars = session.progressions.slice(0, cursor.progression)
      .reduce((total, item) => total + bars(item) * item.repeats, 0);
    elapsedBars += cursor.repeat * bars(section);
    elapsedBars += section.chords.slice(0, cursor.chord).reduce((total, item) => total + item.bars, 0);
    elapsedBars += cursor.bar;
    return elapsedBars * barSeconds(session) + cursor.step * stepSeconds(session);
  }

  function drumHits(pattern, meterName, step, grid) {
    if (pattern === "custom") {
      const divisions = DRUM_DIVISIONS[meterName];
      return Object.keys(DRUM_SOUNDS).flatMap((sound) =>
        Array.from({ length: divisions }, (_, index) => ({
          sound, offset: index / divisions, velocity: sound === "kick" ? 0.9 : sound === "snare" ? 0.75 : 0.55,
        })).filter((hit, index) => grid[meterName][sound][step * divisions + index]));
    }
    const meter = METERS[meterName];
    const isBeat = step % meter.subdivision === 0;
    const backbeat = meterName === "3/4" ? step > 0
      : meterName === "6/8" ? step === 3 : step % 2 === 1;
    const hits = [];
    if (pattern !== "soft" || isBeat) hits.push({ sound: "hat", offset: 0, velocity: isBeat ? 0.65 : 0.4 });
    if (step === 0 || (pattern !== "soft" && meterName === "4/4" && step === 2)) {
      hits.push({ sound: "kick", offset: 0, velocity: 0.9 });
    }
    if (backbeat) hits.push({ sound: "snare", offset: 0, velocity: pattern === "soft" ? 0.4 : 0.75 });
    if (pattern === "driving") hits.push({ sound: "hat", offset: 0.5, velocity: 0.35 });
    return hits;
  }

  function createDrumGrid(pattern = "steady") {
    return Object.fromEntries(Object.entries(METERS).map(([name, meter]) => {
      const divisions = DRUM_DIVISIONS[name];
      const rows = Object.fromEntries(Object.keys(DRUM_SOUNDS).map((sound) =>
        [sound, Array(meter.steps * divisions).fill(false)]));
      for (let step = 0; step < meter.steps; step += 1) {
        drumHits(pattern, name, step).forEach(({ sound, offset }) => {
          rows[sound][step * divisions + offset * divisions] = true;
        });
      }
      return [name, rows];
    }));
  }

  function validateSession(input) {
    const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
    const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
    const fail = (message) => { throw new Error(message); };
    if (!object(input) || input.version !== 1) fail("This is not a supported Chordroom session file.");
    if (input.name !== undefined && (typeof input.name !== "string" || !input.name.trim() || input.name.length > 60)) fail("Session names must contain 1 to 60 characters.");
    if (!integer(input.tempo, LIMITS.minTempo, LIMITS.maxTempo)) fail("Tempo must be a whole number from 40 to 220.");
    if (typeof input.meter !== "string" || !Object.hasOwn(METERS, input.meter)) fail("Choose a supported time signature: 4/4, 3/4 or 6/8.");
    if (typeof input.volume !== "number" || !Number.isFinite(input.volume) || input.volume < 0 || input.volume > 1) fail("Volume must be between 0 and 1.");
    if (typeof input.continuous !== "boolean" || typeof input.metronome !== "boolean") fail("Loop and metronome settings must be on or off.");
    if (!Array.isArray(input.progressions) || !integer(input.progressions.length, 1, LIMITS.progressions)) fail("A session needs 1 to 20 progressions.");
    const ids = new Set();
    const checkId = (value) => {
      if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value) || ids.has(value)) fail("The session contains an invalid or duplicate item ID.");
      ids.add(value);
      return value;
    };
    const part = (value, label, patterns) => {
      if (!object(value) || typeof value.enabled !== "boolean" ||
          typeof value.volume !== "number" || !Number.isFinite(value.volume) || value.volume < 0 || value.volume > 1) {
        fail(`${label} needs an on/off setting and a volume between 0 and 1.`);
      }
      if (patterns && !patterns.includes(value.pattern)) fail(`${label} has an unsupported playing style.`);
      return { enabled: value.enabled, volume: value.volume, ...(patterns ? { pattern: value.pattern } : {}) };
    };
    const drumPart = (value) => {
      const drums = part(value, "Drums", Object.keys(DRUM_PATTERNS));
      if (value.grid === undefined && drums.pattern !== "custom") return drums;
      if (!object(value.grid)) fail("A custom drum pattern needs a beat grid.");
      drums.grid = Object.fromEntries(Object.entries(METERS).map(([name, meter]) => {
        const rows = value.grid[name];
        if (!object(rows)) fail(`The drum grid is missing its ${name} pattern.`);
        return [name, Object.fromEntries(Object.keys(DRUM_SOUNDS).map((sound) => {
          const hits = rows[sound];
          if (!Array.isArray(hits) || hits.length !== meter.steps * DRUM_DIVISIONS[name] ||
              Array.from(hits).some((hit) => typeof hit !== "boolean")) {
            fail(`The ${name} ${DRUM_SOUNDS[sound]} grid needs ${meter.steps * DRUM_DIVISIONS[name]} on/off steps.`);
          }
          return [sound, [...hits]];
        }))];
      }));
      return drums;
    };
    if (input.notes !== undefined && typeof input.notes !== "string") fail("Song notes must be plain text.");
    let lyricSections;
    if (input.lyricSections !== undefined) {
      if (!Array.isArray(input.lyricSections) || input.lyricSections.length > 100) fail("Use up to 100 lyric sections.");
      const sectionIds = new Set();
      lyricSections = input.lyricSections.map((section) => {
        if (!object(section) || typeof section.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(section.id) || sectionIds.has(section.id) ||
            typeof section.name !== "string" || !section.name.trim() || section.name.length > 60 || typeof section.text !== "string" ||
            !Array.isArray(section.progressionIds) || section.progressionIds.length > LIMITS.progressions ||
            section.progressionIds.some((id) => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) ||
            new Set(section.progressionIds).size !== section.progressionIds.length) fail("A lyric section has invalid names, words or progression links.");
        sectionIds.add(section.id);
        return { id: section.id, name: section.name.trim(), text: section.text, progressionIds: [...section.progressionIds] };
      });
    }
    return {
      version: 1, name: input.name?.trim() ?? "My first session",
      notes: input.notes ?? "", ...(lyricSections === undefined ? {} : { lyricSections }),
      tempo: input.tempo, meter: input.meter, volume: input.volume,
      metronome: input.metronome, continuous: input.continuous,
      progressions: input.progressions.map((item) => {
        if (!object(item)) fail("A progression is missing its settings.");
        if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 60) fail("Progression names must contain 1 to 60 characters.");
        if (item.key !== undefined && (typeof item.key !== "string" || !Object.hasOwn(KEYS, item.key))) fail("Choose a supported progression key: C or F major.");
        if (!["guitar", "piano"].includes(item.instrument)) fail("Choose guitar or piano.");
        if (!["hold", "pulse", "arpeggio"].includes(item.pattern)) fail("The playing style is not supported.");
        if (!integer(item.repeats, 1, LIMITS.repeats)) fail("A progression must play between 1 and 32 times.");
        if (!Array.isArray(item.chords) || !integer(item.chords.length, 1, LIMITS.chords)) fail("Each progression needs 1 to 32 chords.");
        const band = item.band === undefined ? defaultBand() : item.band;
        if (!object(band)) fail("The instrument layers are missing their settings.");
        if (item.lyrics !== undefined && typeof item.lyrics !== "string") fail("Lyrics must be plain text.");
        return {
          id: checkId(item.id), name: item.name.trim(), key: item.key ?? "C", instrument: item.instrument,
          pattern: item.pattern, repeats: item.repeats,
          band: {
            chords: part(band.chords, "Main chords"),
            harmony: part(band.harmony, "Second chords", ["hold", "pulse", "arpeggio"]),
            bass: part(band.bass, "Bass", Object.keys(BASS_PATTERNS)),
            drums: drumPart(band.drums),
          },
          melody: part(item.melody === undefined ? { enabled: false, volume: 0.7 } : item.melody, "Melody"),
          lyrics: item.lyrics ?? "",
          chords: item.chords.map((itemChord) => {
            if (!object(itemChord) || !integer(itemChord.root, 0, 11) || typeof itemChord.quality !== "string" || !Object.hasOwn(QUALITIES, itemChord.quality)) fail("A chord has an unrecognized note or quality.");
            if (!integer(itemChord.bars, 1, 8)) fail("Each chord must last 1 to 8 bars.");
            const melody = itemChord.melody === undefined ? [] : itemChord.melody;
            if (!Array.isArray(melody) || melody.length > 8 || melody.some((bar) =>
              !Array.isArray(bar) || bar.length !== 6 || bar.some((note) => note !== null && !MELODY_NOTES.some(({ midi }) => midi === note)))) {
              fail("A melody needs up to 8 bars of 6 counts, using notes from C or F major between C4 and C6, or rests.");
            }
            return {
              id: checkId(itemChord.id), root: itemChord.root, quality: itemChord.quality, bars: itemChord.bars,
              melody: melody.map((bar) => [...bar]),
            };
          }),
        };
      }),
    };
  }

  function validateLibrary(input) {
    if (!input || input.version !== 1 || !Array.isArray(input.sessions) || input.sessions.length === 0) {
      throw new Error("This is not a supported Chordroom session library.");
    }
    const ids = new Set();
    const sessions = input.sessions.map((entry) => {
      if (!entry || typeof entry.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(entry.id) || ids.has(entry.id)) {
        throw new Error("The library contains an invalid or duplicate session ID.");
      }
      ids.add(entry.id);
      return { id: entry.id, session: validateSession(entry.session) };
    });
    if (!ids.has(input.activeId)) throw new Error("The current session is missing from the library.");
    return { version: 1, activeId: input.activeId, sessions };
  }

  return {
    ROOTS, QUALITIES, METERS, LIMITS, KEYS, C_MAJOR_NOTES, C_MAJOR_CHORDS, BASS_PATTERNS, DRUM_PATTERNS,
    MELODY_NOTES, PRESETS, id, chord, progression, defaultBand, defaultSession, drumHits,
    DRUM_SOUNDS, DRUM_DIVISIONS, createDrumGrid,
    chordName, chordTones, inCMajor, inKey, keyChords, melodyNotes, notes, stepSeconds, barSeconds, bars, sessionSeconds, firstCursor,
    advanceCursor, position, validateSession, validateLibrary, phraseSession,
  };
});

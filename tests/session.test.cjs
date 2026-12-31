const { test } = require("node:test");
const assert = require("node:assert/strict");
const Music = require("../music.js");
const { LibraryStore, EditHistory, LIBRARY_KEY, LEGACY_KEY } = require("../session.js");

function storage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
}

test("library migration preserves legacy data and prevents writes after corruption", () => {
  const disk = storage();
  const legacy = JSON.stringify({ ...Music.defaultSession(), tempo: 117 });
  disk.setItem(LEGACY_KEY, legacy);
  const store = new LibraryStore(() => disk);
  assert.equal(store.restore().tempo, 117);
  store.write(store.library);
  assert.equal(disk.getItem(LEGACY_KEY), legacy);
  disk.setItem(LIBRARY_KEY, "{broken");
  const damaged = new LibraryStore(() => disk);
  assert.throws(() => damaged.restore());
  assert.throws(() => damaged.write(damaged.library), /saving is paused/);
  assert.equal(disk.getItem(LIBRARY_KEY), "{broken");
});

test("failed and conflicting writes never advance the committed library or snapshot", () => {
  const disk = storage();
  const store = new LibraryStore(() => disk);
  store.restore();
  store.write(store.library);
  const snapshot = store.snapshot;
  const next = structuredClone(store.library);
  next.sessions[0].session.name = "New idea";
  const write = disk.setItem;
  disk.setItem = () => { throw new Error("Quota exceeded"); };
  assert.throws(() => store.write(next), /Quota/);
  assert.equal(store.snapshot, snapshot);
  assert.notEqual(store.activeSession().name, "New idea");
  disk.setItem = write;
  store.write(next);
  const committed = store.snapshot;
  disk.setItem(LIBRARY_KEY, snapshot);
  assert.throws(() => store.write(store.library), /another window/);
  assert.equal(store.snapshot, committed);
  assert.equal(disk.getItem(LIBRARY_KEY), snapshot);
});

test("undo and redo restore arrangements and meter without rewinding live controls or later lyrics", () => {
  const history = new EditHistory();
  const initial = Music.defaultSession();
  const selectedId = initial.progressions[0].id;
  history.record(initial, selectedId);
  const edited = structuredClone(initial);
  edited.meter = "6/8";
  edited.progressions[0].chords[0].bars = 2;
  edited.progressions[0].lyrics = "Words typed after the edit";
  Object.assign(edited, { tempo: 123, volume: 0.21, metronome: true, continuous: true, name: "Keep my name" });
  const undone = history.undo(edited, selectedId);
  assert.equal(undone.state.meter, "4/4");
  assert.equal(undone.state.progressions[0].chords[0].bars, 1);
  for (const key of ["tempo", "volume", "metronome", "continuous", "name"]) {
    assert.equal(undone.state[key], edited[key], key);
  }
  assert.equal(undone.state.progressions[0].lyrics, edited.progressions[0].lyrics);
  undone.state.progressions[0].lyrics = "More words";
  const redone = history.redo(undone.state, selectedId);
  assert.equal(redone.state.progressions[0].lyrics, "More words");
  assert.equal(redone.state.progressions[0].chords[0].bars, 2);
  assert.equal(redone.state.meter, "6/8");
  assert.equal(redone.state.tempo, 123);
  history.undo(redone.state, selectedId);
  history.record(undone.state, selectedId);
  assert.equal(history.redo(undone.state, selectedId), null);
});

test("undo restores deleted progression data and does not share editable arrays with history", () => {
  const history = new EditHistory();
  const state = Music.defaultSession();
  const section = Music.progression();
  section.lyrics = "Keep the deleted verse";
  section.chords[0].melody = [[60, null, null, null, null, null]];
  state.progressions.push(section);
  history.record(state, section.id);
  state.progressions.pop();
  const restored = history.undo(state, state.progressions[0].id);
  assert.equal(restored.selectedId, section.id);
  assert.equal(restored.state.progressions[1].lyrics, section.lyrics);
  restored.state.progressions[1].chords[0].melody[0][0] = 72;
  assert.equal(section.chords[0].melody[0][0], 60);
});

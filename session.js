(function (root, factory) {
  const api = factory(typeof module === "object" && module.exports ? require("./music.js") : root.ChordMusic);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChordSession = api;
})(globalThis, function (Music) {
  "use strict";

  const LIBRARY_KEY = "chordroom.library.v1";
  const LEGACY_KEY = "chordroom.session.v1";
  const clone = (value) => JSON.parse(JSON.stringify(value));

  class LibraryStore {
    constructor(getStorage) {
      this.getStorage = getStorage;
      this.snapshot = null;
      this.enabled = true;
      const id = Music.id();
      this.library = { version: 1, activeId: id, sessions: [{ id, session: Music.defaultSession() }] };
    }

    restore() {
      try {
        const storage = this.getStorage();
        const snapshot = storage.getItem(LIBRARY_KEY);
        const legacy = snapshot === null ? storage.getItem(LEGACY_KEY) : null;
        const library = snapshot !== null ? Music.validateLibrary(JSON.parse(snapshot)) : this.library;
        if (legacy !== null) library.sessions[0].session = Music.validateSession(JSON.parse(legacy));
        this.library = library;
        this.snapshot = snapshot;
        return this.activeSession();
      } catch (error) {
        this.enabled = false;
        throw error;
      }
    }

    activeSession() {
      return Music.validateSession(this.library.sessions.find((entry) => entry.id === this.library.activeId).session);
    }

    write(next) {
      if (!this.enabled) throw new Error("Local saving is paused to protect your previous data. Use Save file to keep this session.");
      const validated = Music.validateLibrary(next);
      const storage = this.getStorage();
      if (storage.getItem(LIBRARY_KEY) !== this.snapshot) {
        throw new Error("Saved sessions changed in another window. Save a file of these edits, then reload before continuing.");
      }
      const snapshot = JSON.stringify(validated);
      storage.setItem(LIBRARY_KEY, snapshot);
      this.library = validated;
      this.snapshot = snapshot;
    }
  }

  // Arrangement history must not rewind live mixer settings, names, or later lyric typing.
  class EditHistory {
    constructor() {
      this.clear();
    }

    clear() {
      this.past = [];
      this.future = [];
    }

    capture(state, selectedId) {
      return { progressions: clone(state.progressions), meter: state.meter, selectedId };
    }

    record(state, selectedId) {
      this.past.push(this.capture(state, selectedId));
      if (this.past.length > 30) this.past.shift();
      this.future.length = 0;
    }

    move(source, target, state, selectedId) {
      if (!source.length) return null;
      const snapshot = source[source.length - 1];
      const lyrics = new Map(state.progressions.map((item) => [item.id, item.lyrics]));
      const next = Music.validateSession({ ...state, meter: snapshot.meter, progressions: snapshot.progressions });
      next.progressions.forEach((item) => {
        if (lyrics.has(item.id)) item.lyrics = lyrics.get(item.id);
      });
      target.push(this.capture(state, selectedId));
      source.pop();
      return { state: next, selectedId: snapshot.selectedId };
    }

    undo(state, selectedId) { return this.move(this.past, this.future, state, selectedId); }
    redo(state, selectedId) { return this.move(this.future, this.past, state, selectedId); }
  }

  return { LibraryStore, EditHistory, LIBRARY_KEY, LEGACY_KEY };
});

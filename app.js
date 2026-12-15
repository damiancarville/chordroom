(() => {
  "use strict";

  const Music = globalThis.ChordMusic;
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = "chordroom.session.v1";
  const LIBRARY_KEY = "chordroom.library.v1";
  const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  const formatTime = (seconds) => {
    const rounded = Math.round(seconds);
    return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
  };
  let state = Music.defaultSession();
  let library;
  let librarySnapshot = null;
  let savingEnabled = true;
  let startupError = null;
  try {
    librarySnapshot = localStorage.getItem(LIBRARY_KEY);
    if (librarySnapshot !== null) {
      library = Music.validateLibrary(JSON.parse(librarySnapshot));
      state = Music.validateSession(library.sessions.find((entry) => entry.id === library.activeId).session);
    } else {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved !== null) state = Music.validateSession(JSON.parse(saved));
    }
  } catch (error) {
    console.error("Could not restore local sessions:", error);
    savingEnabled = false;
    startupError = "Your saved music could not be opened and has not been overwritten. Local saving is paused. Use Save file to keep new work. Open can preview a valid session file without replacing the stored data.";
  }
  if (!library) {
    const id = Music.id();
    library = { version: 1, activeId: id, sessions: [{ id, session: Music.validateSession(state) }] };
  }

  let selectedId = state.progressions[0].id;
  let currentCursor = null;
  let lastPlayingId = null;
  let toastTimer;
  let confirmation = null;
  let chordDraft = null;
  let editingChordId = null;
  let editingProgressionId = null;
  let sessionDialogMode = "new";
  let melodyBarIndex = 0;
  const history = [];
  const taps = [];
  const transport = new globalThis.ChordAudio.Transport({
    onTime: renderElapsed,
    onBeat(cursor) {
      currentCursor = cursor;
      const playingId = state.progressions[cursor.progression].id;
      if (playingId !== lastPlayingId) {
        lastPlayingId = playingId;
        renderProgressions();
      }
      renderPlayback();
    },
    onState(status) {
      if (status === "stopped") currentCursor = null;
      if (status !== "playing") {
        lastPlayingId = null;
        renderProgressions();
      }
      renderPlayback();
    },
    onError(error) { showError(error); },
  });
  transport.setVolume(state.volume);

  function selected() {
    return state.progressions.find((item) => item.id === selectedId);
  }

  function notify(message) {
    clearTimeout(toastTimer);
    $("toast").textContent = message;
    $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3400);
  }

  function showError(error, message = error.message) {
    console.error("Chordroom:", error);
    $("error-message").textContent = message;
    $("error-banner").hidden = false;
  }

  function saveStatus(saved) {
    $("save-status").classList.toggle("unsaved", !saved);
    $("save-status").innerHTML = `<span class="status-dot"></span>${saved ? "Saved on this device" : "Not saved locally"}`;
  }

  function writeLibrary(next) {
    if (!savingEnabled) {
      saveStatus(false);
      showError(new Error("Local saving is paused to protect your previous data. Use Save file to keep this session."));
      return false;
    }
    try {
      const validated = Music.validateLibrary(next);
      if (localStorage.getItem(LIBRARY_KEY) !== librarySnapshot) {
        throw new Error("Saved sessions changed in another window. Save a file of these edits, then reload before continuing.");
      }
      const snapshot = JSON.stringify(validated);
      localStorage.setItem(LIBRARY_KEY, snapshot);
      library = validated;
      librarySnapshot = snapshot;
      saveStatus(true);
      return true;
    } catch (error) {
      saveStatus(false);
      showError(error, `Could not save on this device. ${error.message} Your current edits are still open; use Save file to keep a backup.`);
      return false;
    }
  }

  function persist() {
    return writeLibrary({
      ...library,
      sessions: library.sessions.map((entry) => entry.id === library.activeId ? { ...entry, session: state } : entry),
    });
  }

  function renderLibrary() {
    $("session-picker").innerHTML = library.sessions.map((entry) =>
      `<option value="${entry.id}">${escape(entry.id === library.activeId ? state.name : entry.session.name)}</option>`).join("");
    $("session-picker").value = library.activeId;
  }

  function changeSession(update) {
    if (!persist() || !writeLibrary(update(library))) {
      renderLibrary();
      return false;
    }
    transport.stop();
    state = Music.validateSession(library.sessions.find((entry) => entry.id === library.activeId).session);
    selectedId = state.progressions[0].id;
    melodyBarIndex = 0;
    history.length = 0;
    taps.length = 0;
    transport.setVolume(state.volume);
    render();
    return true;
  }

  function openSessionDialog(mode) {
    sessionDialogMode = mode;
    $("session-dialog-title").textContent = mode === "new" ? "Start a new session" : "Rename this session";
    $("session-dialog-description").textContent = mode === "new"
      ? "Your current music stays saved. Give your next idea its own space."
      : "This names the whole session, including all its progressions.";
    $("session-name").value = mode === "new" ? "" : state.name;
    $("session-name").setCustomValidity("");
    $("session-form-error").hidden = true;
    $("save-session-name").textContent = mode === "new" ? "Create session" : "Save name";
    $("session-dialog").showModal();
    $("session-name").focus();
    $("session-name").select();
  }

  function edit(change, message) {
    const previous = { state: JSON.stringify(state), selectedId };
    const wasPlaying = ["playing", "paused", "loading"].includes(transport.status);
    transport.stop();
    try {
      change();
      state = Music.validateSession(state);
      if (!state.progressions.some((item) => item.id === selectedId)) selectedId = state.progressions[0].id;
    } catch (error) {
      state = JSON.parse(previous.state);
      selectedId = previous.selectedId;
      showError(error);
      render();
      return;
    }
    history.push(previous);
    if (history.length > 30) history.shift();
    persist();
    render();
    if (wasPlaying) notify("Playback stopped for your edit. Press Play to start again.");
    else if (message) notify(message);
  }

  function renderProgressions() {
    $("section-count").textContent = state.progressions.length;
    $("progression-list").innerHTML = state.progressions.map((item, index) => `
      <li class="progression-item${item.id === selectedId ? " selected" : ""}" data-progression-id="${item.id}">
        <button class="select-progression" data-select="${item.id}" aria-current="${item.id === selectedId}" aria-label="Select ${escape(item.name)}">
          <span class="progression-number">${String(index + 1).padStart(2, "0")}</span>
          <span class="progression-copy">
            <span class="progression-title">${escape(item.name)}</span>
            <span class="progression-chords">${item.chords.map(Music.chordName).join(" &middot; ")}</span>
            <span class="progression-meta">${icon(item.instrument)}${Music.bars(item)} bars &middot; ${item.repeats} ${item.repeats === 1 ? "play" : "plays"}</span>
            ${item.chords.every(Music.inCMajor) ? "" : '<span class="chord-key-warning">Contains a chord outside C major</span>'}
          </span>
        </button>
        <div class="progression-order">
          <span class="playing-badge"${item.id === lastPlayingId ? "" : " hidden"}>PLAYING</span>
          <button class="icon-button" data-order="up" data-id="${item.id}" aria-label="Move ${escape(item.name)} earlier"${index === 0 ? " disabled" : ""}>${icon("up")}</button>
          <button class="icon-button" data-order="down" data-id="${item.id}" aria-label="Move ${escape(item.name)} later"${index === state.progressions.length - 1 ? " disabled" : ""}>${icon("down")}</button>
        </div>
      </li>`).join("");
    $("add-progression").disabled = state.progressions.length >= Music.LIMITS.progressions;
    $("add-progression").title = `Up to ${Music.LIMITS.progressions} progressions per session`;
    document.querySelectorAll("[data-preset]").forEach((button) => {
      button.disabled = state.progressions.length >= Music.LIMITS.progressions;
    });
  }

  function renderChords() {
    const item = selected();
    $("progression-name").value = item.name;
    document.querySelectorAll("[data-instrument]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.instrument === item.instrument));
    });
    $("chord-grid").innerHTML = item.chords.map((chord, index) => `
      <article class="chord-card${Music.inCMajor(chord) ? "" : " out-of-key"}" data-chord-id="${chord.id}" aria-label="${escape(Music.chordName(chord))}, notes ${Music.chordTones(chord).join(", ")}, ${chord.bars} ${chord.bars === 1 ? "bar" : "bars"}">
        <div class="chord-card-top"><span class="chord-number">${String(index + 1).padStart(2, "0")}</span><button class="icon-button" data-action="preview" data-index="${index}" aria-label="Listen to ${escape(Music.chordName(chord))}" title="Listen to this chord">${icon("volume")}</button></div>
        <button class="chord-edit" data-action="edit" data-index="${index}" aria-label="Edit chord ${index + 1}: ${escape(Music.chordName(chord))}">
          <span class="chord-name">${Music.chordName(chord)}</span><span class="chord-quality">${Music.QUALITIES[chord.quality].label}</span>
          <span class="chord-tones"><span class="sr-only">Notes: </span>${Music.chordTones(chord).join(" &middot; ")}</span>
          ${Music.inCMajor(chord) ? "" : '<span class="chord-key-warning">Outside C major</span>'}
        </button>
        <select class="duration-select" data-duration="${index}" aria-label="Bars for chord ${index + 1}">
          ${Array.from({ length: 8 }, (_, offset) => offset + 1).map((count) => `<option value="${count}"${count === chord.bars ? " selected" : ""}>${count} ${count === 1 ? "bar" : "bars"}</option>`).join("")}
        </select>
        <div class="chord-tools">
          <button class="icon-button" data-action="left" data-index="${index}" aria-label="Move chord ${index + 1} left" title="Move left"${index === 0 ? " disabled" : ""}>${icon("left")}</button>
          <button class="icon-button" data-action="right" data-index="${index}" aria-label="Move chord ${index + 1} right" title="Move right"${index === item.chords.length - 1 ? " disabled" : ""}>${icon("right")}</button>
          <button class="icon-button" data-action="remove" data-index="${index}" aria-label="Remove chord ${index + 1}" title="Remove chord"${item.chords.length === 1 ? " disabled" : ""}>${icon("trash")}</button>
        </div>
      </article>`).join("");
    $("chord-count").textContent = `${item.chords.length} / ${Music.LIMITS.chords}`;
    $("add-chord").disabled = item.chords.length >= Music.LIMITS.chords;
    $("add-chord").title = `Up to ${Music.LIMITS.chords} chords per progression`;
    $("repeat-count").value = item.repeats;
    $("repeat-down").disabled = item.repeats <= 1;
    $("repeat-up").disabled = item.repeats >= Music.LIMITS.repeats;
    $("delete-progression").disabled = state.progressions.length <= 1;
    $("duplicate-progression").disabled = state.progressions.length >= Music.LIMITS.progressions;
    $("undo-button").disabled = history.length === 0;
    $("pattern-select").value = item.pattern;
    $("pattern-hint").textContent = {
      hold: "Let the chord ring for a whole bar.",
      pulse: "A fresh chord on every main beat.",
      arpeggio: "The chord unfolds, one note at a time.",
    }[item.pattern];
    $("pattern-art").dataset.pattern = item.pattern;
    const outsideKey = state.progressions.reduce((count, section) => count + section.chords.filter((chord) => !Music.inCMajor(chord)).length, 0);
    $("key-warning").hidden = outsideKey === 0;
    $("key-warning").textContent = `${outsideKey} saved ${outsideKey === 1 ? "chord uses" : "chords use"} notes outside C major. Your music is unchanged; edit the marked chords to bring them into the key.`;
  }

  function partNames(item) {
    return {
      chords: item.instrument === "guitar" ? "Guitar" : "Piano",
      harmony: item.instrument === "guitar" ? "Piano" : "Guitar",
      bass: "Bass", drums: "Drums",
    };
  }

  function soundingParts(item) {
    const names = partNames(item);
    const parts = Object.entries(item.band).filter(([key, part]) => part.enabled && part.volume > 0 &&
      (key !== "drums" || part.pattern !== "custom" || Object.values(part.grid[state.meter]).some((row) => row.some(Boolean))))
      .map(([key]) => names[key]);
    if (item.melody.enabled && item.melody.volume > 0 && item.chords.some((chord) =>
      chord.melody.slice(0, chord.bars).some((bar) => bar.slice(0, Music.METERS[state.meter].steps).some((note) => note !== null)))) {
      parts.push("Melody");
    }
    return parts;
  }

  function melodyBars() {
    return selected().chords.flatMap((chord, chordIndex) =>
      Array.from({ length: chord.bars }, (_, bar) => ({ chord, chordIndex, bar })));
  }

  function renderBand() {
    const item = selected();
    $("band-caption").textContent = `Parts for "${item.name}" play together over its chords. Each progression can have a different band.`;
    const names = partNames(item);
    const styles = {
      harmony: { hold: "Let it ring", pulse: "Steady rhythm", arpeggio: "One note at a time" },
      bass: Music.BASS_PATTERNS, drums: Music.DRUM_PATTERNS,
    };
    $("band-parts").innerHTML = Object.entries(item.band).map(([key, part]) => `
      <div class="band-part${part.enabled ? " enabled" : ""}">
        <label class="part-toggle"><input type="checkbox" data-part="${key}" data-part-field="enabled"${part.enabled ? " checked" : ""} aria-label="Enable ${names[key].toLowerCase()} ${key === "chords" ? "main chords" : key === "harmony" ? "second chords" : "part"}">
          <span><strong>${names[key]}</strong><small>${key === "chords" ? "Main chords" : key === "harmony" ? "Second chords" : key === "bass" ? "Low notes under your chords" : "Kick, snare and hi-hat"}</small></span>
        </label>
        ${styles[key] ? `<select data-part="${key}" data-part-field="pattern" aria-label="${names[key]} playing style">${Object.entries(styles[key]).map(([value, label]) => `<option value="${value}"${part.pattern === value ? " selected" : ""}>${label}</option>`).join("")}</select>` : '<span class="main-style-hint">Uses Playing style above</span>'}
        <label class="part-level"><span class="sr-only">${names[key]} level</span><input class="range" type="range" data-part="${key}" data-part-field="volume" min="0" max="100" value="${Math.round(part.volume * 100)}" aria-label="${names[key]} level"><output>${Math.round(part.volume * 100)}%</output></label>
      </div>`).join("");
    $("band-parts").querySelectorAll('input[type="range"]').forEach(fillRange);
    $("enable-band").disabled = Object.values(item.band).every((part) => part.enabled && part.volume > 0);
    renderDrums();
    renderSilentWarning();
  }

  function renderDrums() {
    const drums = selected().band.drums;
    const divisions = Music.DRUM_DIVISIONS[state.meter];
    const rows = (drums.pattern === "custom" ? drums.grid : Music.createDrumGrid(drums.pattern))[state.meter];
    const labels = Array.from({ length: Music.METERS[state.meter].steps * divisions }, (_, index) => {
      const count = Math.floor(index / divisions) + 1;
      const suffix = (divisions === 4 ? ["", "e", "&", "a"] : ["", "&"])[index % divisions];
      return { short: suffix || count, full: `${count}${suffix ? ` ${suffix}` : ""}`, start: index % divisions === 0 };
    });
    $("drum-grid").innerHTML = `<table><caption class="sr-only">${state.meter} drum pattern, one repeating bar</caption>
      <thead><tr><th scope="col">Sound</th>${labels.map((label) => `<th scope="col">${escape(label.short)}</th>`).join("")}</tr></thead>
      <tbody>${Object.entries(Music.DRUM_SOUNDS).map(([sound, name]) => `<tr><th scope="row">${name}</th>
        ${labels.map((label, index) => `<td><button class="drum-step${label.start ? " count-start" : ""}" data-drum-sound="${sound}" data-drum-step="${index}" aria-label="${name}, count ${escape(label.full)}" aria-pressed="${rows[sound][index]}">${rows[sound][index] ? "x" : "-"}</button></td>`).join("")}
      </tr>`).join("")}</tbody></table>`;
    $("drum-grid-hint").textContent = `${state.meter}: ${labels.length} steps per bar. ${
      state.meter === "6/8" ? "Each of the six counts is split in two." : "Each beat is split into 1 e & a."
    } Click to add or remove a hit. Editing a preset copies it into My beat grid and turns drums on. This bar repeats throughout this progression.`;
  }

  function customizeDrums() {
    const drums = selected().band.drums;
    if (drums.pattern !== "custom") drums.grid = Music.createDrumGrid(drums.pattern);
    drums.pattern = "custom";
    drums.enabled = true;
    if (drums.volume === 0) drums.volume = Music.defaultBand().drums.volume;
    return drums;
  }

  function renderTempoHint() {
    $("tempo-hint").textContent = `One main beat every ${(60 / state.tempo).toFixed(2)} seconds. Turn on Metronome to compare; a held chord can last several beats.`;
  }

  function renderSilentWarning() {
    const silent = soundingParts(selected()).length === 0;
    $("silent-warning").hidden = !silent;
    $("silent-warning").textContent = silent ? "This progression has no audible parts. Turn on a band part with its level above zero, or add and enable melody notes." : "";
  }

  function renderMelody() {
    const item = selected();
    const bars = melodyBars();
    melodyBarIndex = Math.min(melodyBarIndex, bars.length - 1);
    const current = bars[melodyBarIndex];
    $("melody-enabled").checked = item.melody.enabled;
    $("melody-volume").value = Math.round(item.melody.volume * 100);
    $("melody-volume-value").textContent = `${Math.round(item.melody.volume * 100)}%`;
    fillRange($("melody-volume"));
    $("melody-bar").innerHTML = bars.map(({ chord }, index) =>
      `<option value="${index}">Bar ${index + 1} - ${Music.chordName(chord)}</option>`).join("");
    $("melody-bar").value = melodyBarIndex;
    const notes = current.chord.melody[current.bar] ?? Array(6).fill(null);
    $("melody-steps").innerHTML = Array.from({ length: Music.METERS[state.meter].steps }, (_, step) => `
      <label class="melody-step" data-melody-count="${step}"><span>Count ${step + 1}</span>
        <select data-melody-step="${step}" aria-label="Melody note for count ${step + 1}">
          <option value=""${notes[step] === null ? " selected" : ""}>Rest</option>
          ${Music.MELODY_NOTES.map(({ midi, label }) => `<option value="${midi}"${notes[step] === midi ? " selected" : ""}>${label}</option>`).join("")}
        </select>
      </label>`).join("");
    $("melody-suggest").disabled = !Music.inCMajor(current.chord);
    $("melody-suggest").title = Music.inCMajor(current.chord) ? "Fill this bar with the chord's notes" : "Bring this chord into C major first";
    $("lyrics").value = item.lyrics;
    $("lyrics-label").textContent = `Lyrics for "${item.name}"`;
    renderMelodyPosition();
  }

  function renderMelodyPosition() {
    const bars = melodyBars();
    const current = bars[melodyBarIndex];
    const cursor = currentCursor && transport.status !== "stopped" && transport.status !== "finished" ? currentCursor : null;
    const inSection = cursor && state.progressions[cursor.progression].id === selectedId;
    const visibleBar = inSection && cursor.chord === current.chordIndex && cursor.bar === current.bar;
    $("melody-steps").querySelectorAll("[data-melody-count]").forEach((element) => {
      element.classList.toggle("is-playing", Boolean(visibleBar && Number(element.dataset.melodyCount) === cursor.step));
    });
    const playingBar = inSection ? bars.findIndex(({ chordIndex, bar }) => chordIndex === cursor.chord && bar === cursor.bar) : -1;
    $("melody-position").textContent = playingBar >= 0
      ? `Playing bar ${playingBar + 1} of ${bars.length}, count ${cursor.step + 1}. Editing bar ${melodyBarIndex + 1}.`
      : `Editing bar ${melodyBarIndex + 1} of ${bars.length}. Press Play session to hear it with your band.`;
  }

  function editMelody(change) {
    edit(() => {
      const { chord, bar } = melodyBars()[melodyBarIndex];
      while (chord.melody.length <= bar) chord.melody.push(Array(6).fill(null));
      change(chord.melody[bar], chord);
    });
  }

  function fillRange(element) {
    const amount = (Number(element.value) - Number(element.min)) / (Number(element.max) - Number(element.min)) * 100;
    element.style.setProperty("--range-fill", `${amount}%`);
  }

  function renderSettings() {
    $("tempo-number").value = state.tempo;
    renderTempoHint();
    $("tempo-slider").value = state.tempo;
    $("meter-select").value = state.meter;
    $("meter-hint").textContent = Music.METERS[state.meter].hint;
    $("tempo-unit").title = state.meter === "6/8" ? "Dotted-quarter beats per minute" : "Quarter-note beats per minute";
    $("tempo-number").setAttribute("aria-label", `Tempo, ${state.meter === "6/8" ? "dotted-quarter" : "quarter-note"} beats per minute`);
    $("bar-description").textContent = state.meter === "6/8" ? "1 bar = 2 beats, 3 counts each" : `1 bar = ${Music.METERS[state.meter].steps} beats`;
    $("metronome").checked = state.metronome;
    $("continuous").checked = state.continuous;
    $("volume").value = Math.round(state.volume * 100);
    $("volume-value").textContent = `${Math.round(state.volume * 100)}%`;
    fillRange($("tempo-slider"));
    fillRange($("volume"));
    $("beat-dots").innerHTML = Array.from({ length: Music.METERS[state.meter].steps }, (_, index) =>
      `<span class="beat-dot${index % Music.METERS[state.meter].subdivision === 0 ? " accent group-start" : ""}" data-beat="${index}"></span>`).join("");
  }

  function renderSummary() {
    $("session-duration").textContent = formatTime(Music.sessionSeconds(state));
    renderPlayback();
  }

  function renderElapsed(seconds) {
    const text = formatTime(Math.floor(seconds));
    if ($("session-elapsed").textContent !== text) $("session-elapsed").textContent = text;
  }

  function renderPlayback() {
    const status = transport.status;
    const playing = status === "playing";
    const finished = status === "finished";
    renderElapsed(transport.getElapsedSeconds());
    document.querySelector(".session-summary").classList.toggle("is-running", playing);
    $("play-button").disabled = status === "loading";
    $("play-button").innerHTML = `${icon(playing ? "pause" : "play")}<span>${{
      playing: "Pause", paused: "Resume", loading: "Starting...", stopped: "Play session", finished: "Play again",
    }[status]}</span>`;
    $("stop-button").disabled = status === "stopped";
    $("playback-state").textContent = {
      playing: "NOW PLAYING", paused: "PAUSED", loading: "WAKING UP THE SOUND", stopped: "READY WHEN YOU ARE", finished: "ONE GOOD SESSION",
    }[status];
    let seconds = 0;
    const total = Music.sessionSeconds(state);
    let activeChordId = null;
    if (currentCursor && status !== "stopped") {
      const item = state.progressions[currentCursor.progression];
      const chord = item.chords[currentCursor.chord];
      $("playing-chord").textContent = Music.chordName(chord);
      $("playing-detail").textContent = `${item.name} / Play ${currentCursor.repeat + 1} of ${item.repeats}`;
      seconds = finished ? total : Music.position(state, currentCursor);
      if (!finished) activeChordId = chord.id;
    } else {
      $("playing-chord").textContent = "Let's hear it.";
      $("playing-detail").textContent = "Your next idea is one play away.";
    }
    if (finished) $("playing-detail").textContent = "All done. Play it again, or try something new.";
    const playingSection = currentCursor && status !== "stopped" ? state.progressions[currentCursor.progression] : null;
    $("playing-parts").textContent = playingSection ? soundingParts(playingSection).join(" + ") || "All parts are off" : "";
    $("live-lyrics").hidden = !playingSection?.lyrics;
    if (playingSection?.lyrics) {
      $("live-lyrics-title").textContent = `Playback lyrics - ${playingSection.name}`;
      if ($("playing-lyrics").textContent !== playingSection.lyrics) $("playing-lyrics").textContent = playingSection.lyrics;
    }
    renderMelodyPosition();
    $("playback-time").textContent = `${formatTime(seconds)} / ${formatTime(total)}`;
    $("playback-time").title = "Session position and length at the current tempo";
    const progress = finished ? 100 : Math.min(100, seconds / total * 100);
    $("session-progress-fill").style.width = `${progress}%`;
    document.querySelector(".session-progress").setAttribute("aria-valuenow", String(Math.round(progress)));
    document.querySelectorAll(".chord-card").forEach((card) => {
      card.classList.toggle("is-playing", card.dataset.chordId === activeChordId);
    });
    document.querySelectorAll("[data-beat]").forEach((dot) => {
      dot.classList.toggle("active", !finished && currentCursor !== null && Number(dot.dataset.beat) === currentCursor.step);
    });
    $("beat-dots").setAttribute("aria-label", currentCursor && !finished ? `Count ${currentCursor.step + 1} of ${Music.METERS[state.meter].steps}` : "Beat indicator");
  }

  function render() {
    renderLibrary();
    renderProgressions();
    renderChords();
    renderSettings();
    renderBand();
    renderMelody();
    renderSummary();
  }

  function uniqueName(base) {
    let name = base.slice(0, 60);
    let suffix = 2;
    while (state.progressions.some((item) => item.name === name)) {
      name = `${base.slice(0, 55)} ${suffix++}`;
    }
    return name;
  }

  function addProgression(preset) {
    if (state.progressions.length >= Music.LIMITS.progressions) {
      notify("This session already has 20 progressions.");
      return;
    }
    edit(() => {
      const item = preset ? Music.progression(preset) : {
        id: Music.id(), name: "New progression", instrument: selected().instrument,
        pattern: selected().pattern, repeats: 4, chords: [Music.chord()],
      };
      item.name = uniqueName(item.name);
      state.progressions.push(item);
      selectedId = item.id;
    }, "Progression added. Make it yours.");
  }

  function openChord(index = null) {
    const existing = index === null ? null : selected().chords[index];
    chordDraft = existing ? { ...existing } : Music.chord();
    editingChordId = existing?.id ?? null;
    editingProgressionId = selectedId;
    $("chord-dialog-title").textContent = existing ? "Make this chord your own" : "Choose your next chord";
    $("apply-chord").textContent = existing ? "Update chord" : "Add chord";
    $("chord-colors").open = existing !== null && !Music.C_MAJOR_CHORDS.some((chord) => chord.root === existing.root && chord.quality === existing.quality);
    renderChordPicker();
    $("chord-dialog").showModal();
  }

  function renderChordPicker() {
    $("preview-chord-name").textContent = Music.chordName(chordDraft);
    $("preview-chord-quality").textContent = Music.QUALITIES[chordDraft.quality].label;
    $("preview-chord-notes").textContent = `Notes: ${Music.chordTones(chordDraft).join(" + ")}`;
    const fitsKey = Music.inCMajor(chordDraft);
    $("apply-chord").disabled = !fitsKey;
    $("dialog-key-message").classList.toggle("out-of-key", !fitsKey);
    $("dialog-key-message").textContent = fitsKey
      ? "Every note in this chord belongs to C major."
      : "This saved chord is outside C major. Choose a chord above to bring it into the key.";
    document.querySelectorAll("[data-root]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.root) === chordDraft.root && button.dataset.baseQuality === chordDraft.quality));
    });
    document.querySelectorAll("[data-quality]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.quality === chordDraft.quality));
      button.disabled = !Music.inCMajor({ ...chordDraft, quality: button.dataset.quality });
      button.title = button.disabled ? "This variation contains notes outside C major" : Music.chordTones({ ...chordDraft, quality: button.dataset.quality }).join(", ");
    });
  }

  function confirm(title, description, label, action) {
    $("confirm-title").textContent = title;
    $("confirm-description").textContent = description;
    $("confirm-action").textContent = label;
    confirmation = action;
    $("confirm-dialog").showModal();
  }

  function setTempo(raw) {
    const value = Number(raw);
    if (!Number.isInteger(value) || value < Music.LIMITS.minTempo || value > Music.LIMITS.maxTempo) {
      showError(new Error("Choose a whole-number tempo from 40 to 220 BPM."));
      $("tempo-number").value = state.tempo;
      return;
    }
    state.tempo = value;
    transport.setTempo(value);
    $("tempo-number").value = value;
    $("tempo-slider").value = value;
    fillRange($("tempo-slider"));
    renderTempoHint();
    renderSummary();
    persist();
  }

  function setRepeats(raw) {
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > Music.LIMITS.repeats) {
      showError(new Error("Choose a play count from 1 to 32."));
      $("repeat-count").value = selected().repeats;
      return;
    }
    if (value !== selected().repeats) edit(() => { selected().repeats = value; });
  }

  function togglePlayback() {
    if (transport.status === "playing") transport.pause();
    else if (transport.status !== "loading") void transport.play(state);
  }

  $("root-picker").innerHTML = Music.C_MAJOR_CHORDS.map((chord) => `<button data-root="${chord.root}" data-base-quality="${chord.quality}" aria-pressed="false" aria-label="Choose ${Music.ROOTS[chord.root]} ${Music.QUALITIES[chord.quality].label.toLowerCase()}: ${Music.chordTones(chord).join(", ")}"><strong>${Music.chordName(chord)}</strong><span>${Music.chordTones(chord).join(" &middot; ")}</span></button>`).join("");
  $("quality-picker").innerHTML = Object.entries(Music.QUALITIES).map(([key, value]) => `<button data-quality="${key}" aria-pressed="false">${value.label}</button>`).join("");
  $("preset-list").innerHTML = Music.PRESETS.map((preset) => `
    <button class="preset" data-preset="${preset.id}" aria-label="Add ${preset.name} progression" title="${preset.description}">
      <span class="preset-tag">${preset.tag}</span><strong class="preset-title">${preset.name}</strong>
      <span class="preset-chords">${preset.chords.map(([root, quality]) => Music.chordName({ root, quality })).join(" &middot; ")}</span>${icon("plus")}
    </button>`).join("");

  $("play-button").addEventListener("click", togglePlayback);
  $("test-sound").addEventListener("click", async () => {
    transport.stop();
    $("sound-test-status").textContent = "Starting a piano sound test...";
    const scheduled = await transport.preview(Music.chord(), "piano", 0.65);
    if (!scheduled) {
      $("sound-test-status").textContent = "The sound test was stopped or could not start. Check any error message above.";
      return;
    }
    const audioSession = globalThis.navigator?.audioSession;
    $("sound-test-status").textContent = `Piano test sent at 65% app volume. Engine: ${transport.context.state}. Audio mode: ${audioSession?.type ?? "browser default (Audio Session API unavailable)"}. Sample rate: ${transport.context.sampleRate} Hz. This reports the audio engine, not whether sound reached your speaker.`;
  });
  $("enable-band").addEventListener("click", () => {
    edit(() => {
      const defaults = Music.defaultBand();
      Object.entries(selected().band).forEach(([key, part]) => {
        part.enabled = true;
        if (part.volume === 0) part.volume = defaults[key].volume;
      });
    }, "Your full band is on. Press Play to hear the parts together.");
  });
  $("band-parts").addEventListener("change", (event) => {
    const input = event.target.closest("[data-part-field]");
    if (!input) return;
    edit(() => {
      const part = selected().band[input.dataset.part];
      const field = input.dataset.partField;
      if (input.dataset.part === "drums" && field === "pattern" && input.value === "custom" && !part.grid) {
        part.grid = Music.createDrumGrid(part.pattern);
      }
      part[field] = field === "enabled" ? input.checked : field === "volume" ? Number(input.value) / 100 : input.value;
    });
  });
  $("band-parts").addEventListener("input", (event) => {
    const input = event.target.closest('[data-part-field="volume"]');
    if (!input) return;
    input.parentElement.querySelector("output").textContent = `${input.value}%`;
    fillRange(input);
  });
  $("drum-grid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-drum-step]");
    if (!button) return;
    const { drumSound, drumStep } = button.dataset;
    edit(() => {
      const row = customizeDrums().grid[state.meter][drumSound];
      row[Number(drumStep)] = !row[Number(drumStep)];
    });
    $("drum-grid").querySelector(`[data-drum-sound="${drumSound}"][data-drum-step="${drumStep}"]`).focus({ preventScroll: true });
  });
  $("drum-clear").addEventListener("click", () => {
    edit(() => {
      Object.values(customizeDrums().grid[state.meter]).forEach((row) => row.fill(false));
    }, "This drum bar is empty. Click the grid to add hits; Undo restores it.");
  });
  $("melody-enabled").addEventListener("change", (event) => {
    edit(() => { selected().melody.enabled = event.target.checked; });
  });
  $("melody-volume").addEventListener("input", (event) => {
    $("melody-volume-value").textContent = `${event.target.value}%`;
    fillRange(event.target);
  });
  $("melody-volume").addEventListener("change", (event) => {
    edit(() => { selected().melody.volume = Number(event.target.value) / 100; });
  });
  $("melody-bar").addEventListener("change", (event) => {
    melodyBarIndex = Number(event.target.value);
    renderMelody();
  });
  $("melody-steps").addEventListener("change", (event) => {
    const input = event.target.closest("[data-melody-step]");
    if (!input) return;
    editMelody((notes) => {
      notes[Number(input.dataset.melodyStep)] = input.value === "" ? null : Number(input.value);
      if (input.value !== "") selected().melody.enabled = true;
    });
  });
  $("melody-suggest").addEventListener("click", () => {
    editMelody((notes, chord) => {
      const tones = Music.QUALITIES[chord.quality].intervals.map((interval) => 60 + chord.root + interval);
      for (let step = 0; step < Music.METERS[state.meter].steps; step += 1) notes[step] = tones[step % tones.length];
      selected().melody.enabled = true;
    });
  });
  $("melody-clear").addEventListener("click", () => editMelody((notes) => { notes.fill(null); }));
  $("lyrics").addEventListener("input", (event) => {
    selected().lyrics = event.target.value;
    persist();
    renderPlayback();
  });
  $("new-session").addEventListener("click", () => openSessionDialog("new"));
  $("rename-session").addEventListener("click", () => openSessionDialog("rename"));
  $("session-picker").addEventListener("change", (event) => {
    const id = event.target.value;
    if (id !== library.activeId && changeSession((current) => ({ ...current, activeId: id }))) {
      notify(`Opened "${state.name}". Press Play when you're ready.`);
    }
  });
  $("session-name").addEventListener("input", (event) => event.target.setCustomValidity(""));
  $("session-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("session-name").value.trim();
    if (!name) {
      $("session-name").setCustomValidity("Give your session a name.");
      $("session-name").reportValidity();
      return;
    }
    let saved;
    if (sessionDialogMode === "new") {
      const entry = { id: Music.id(), session: { ...Music.defaultSession(), name } };
      saved = changeSession((current) => ({
        ...current, activeId: entry.id, sessions: [...current.sessions, entry],
      }));
    } else {
      saved = persist() && writeLibrary({
        ...library,
        sessions: library.sessions.map((entry) => entry.id === library.activeId
          ? { ...entry, session: { ...state, name } } : entry),
      });
      if (saved) {
        state.name = name;
        renderLibrary();
      }
    }
    if (!saved) {
      $("session-form-error").textContent = $("error-message").textContent;
      $("session-form-error").hidden = false;
      return;
    }
    $("session-dialog").close();
    notify(sessionDialogMode === "new" ? "New session created. Your other music is saved." : "Session renamed.");
  });
  $("stop-button").addEventListener("click", () => transport.stop());
  $("add-progression").addEventListener("click", () => addProgression());
  $("add-chord").addEventListener("click", () => openChord());
  $("help-button").addEventListener("click", () => $("help-dialog").showModal());
  $("key-help").addEventListener("click", () => $("help-dialog").showModal());
  $("footer-help").addEventListener("click", () => $("help-dialog").showModal());
  $("dismiss-error").addEventListener("click", () => { $("error-banner").hidden = true; });
  $("preset-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-preset]");
    if (button) addProgression(Music.PRESETS.find((item) => item.id === button.dataset.preset));
  });
  $("progression-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-select], [data-order]");
    if (!button) return;
    if (button.dataset.select) {
      selectedId = button.dataset.select;
      melodyBarIndex = 0;
      render();
    } else {
      edit(() => {
        const index = state.progressions.findIndex((item) => item.id === button.dataset.id);
        const target = index + (button.dataset.order === "up" ? -1 : 1);
        [state.progressions[index], state.progressions[target]] = [state.progressions[target], state.progressions[index]];
      });
    }
  });
  $("chord-grid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    const index = Number(button.dataset.index);
    if (button.dataset.action === "edit") openChord(index);
    else if (button.dataset.action === "preview") {
      void transport.preview(selected().chords[index], selected().instrument, state.volume);
    } else {
      edit(() => {
        const chords = selected().chords;
        if (button.dataset.action === "remove") chords.splice(index, 1);
        else {
          const target = index + (button.dataset.action === "left" ? -1 : 1);
          [chords[index], chords[target]] = [chords[target], chords[index]];
        }
      });
    }
  });
  $("chord-grid").addEventListener("change", (event) => {
    const input = event.target.closest("[data-duration]");
    if (input) edit(() => { selected().chords[Number(input.dataset.duration)].bars = Number(input.value); });
  });
  $("progression-name").addEventListener("change", (event) => {
    const name = event.target.value.trim();
    if (!name) {
      event.target.value = selected().name;
      showError(new Error("Give your progression a name before continuing."));
    } else if (name !== selected().name) edit(() => { selected().name = name; });
  });
  document.querySelectorAll("[data-instrument]").forEach((button) => {
    button.addEventListener("click", () => {
      if (selected().instrument !== button.dataset.instrument) edit(() => { selected().instrument = button.dataset.instrument; });
    });
  });
  $("pattern-select").addEventListener("change", (event) => {
    const pattern = event.target.value;
    edit(() => { selected().pattern = pattern; });
  });
  $("meter-select").addEventListener("change", (event) => {
    const meter = event.target.value;
    edit(() => { state.meter = meter; });
  });
  $("repeat-count").addEventListener("change", (event) => setRepeats(event.target.value));
  $("repeat-down").addEventListener("click", () => setRepeats(selected().repeats - 1));
  $("repeat-up").addEventListener("click", () => setRepeats(selected().repeats + 1));
  $("tempo-number").addEventListener("change", (event) => setTempo(event.target.value));
  $("tempo-slider").addEventListener("input", (event) => setTempo(event.target.value));
  $("metronome").addEventListener("change", (event) => {
    state.metronome = event.target.checked;
    transport.setMetronome(state.metronome);
    persist();
  });
  $("continuous").addEventListener("change", (event) => {
    state.continuous = event.target.checked;
    transport.setContinuous(state.continuous);
    persist();
  });
  $("volume").addEventListener("input", (event) => {
    state.volume = Number(event.target.value) / 100;
    $("volume-value").textContent = `${event.target.value}%`;
    fillRange(event.target);
    transport.setVolume(state.volume);
    persist();
  });
  $("tap-tempo").addEventListener("click", () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0;
    taps.push(now);
    if (taps.length > 6) taps.shift();
    if (taps.length > 1) {
      const average = (now - taps[0]) / (taps.length - 1);
      setTempo(Math.min(Music.LIMITS.maxTempo, Math.max(Music.LIMITS.minTempo, Math.round(60000 / average))));
    } else notify("Keep tapping to set your tempo.");
    $("tap-tempo").classList.add("tapped");
    setTimeout(() => $("tap-tempo").classList.remove("tapped"), 130);
  });
  $("duplicate-progression").addEventListener("click", () => {
    edit(() => {
      const source = selected();
      const copy = {
        ...source, id: Music.id(), name: uniqueName(`${source.name} copy`),
        chords: source.chords.map((chord) => ({ ...chord, id: Music.id() })),
      };
      const index = state.progressions.indexOf(source);
      state.progressions.splice(index + 1, 0, copy);
      selectedId = copy.id;
    }, "A fresh copy, ready to experiment.");
  });
  $("delete-progression").addEventListener("click", () => {
    const item = selected();
    confirm(`Delete "${item.name}"?`, "The other progressions will stay right where they are. You can undo this edit.", "Delete progression", () => {
      edit(() => {
        const index = state.progressions.indexOf(item);
        state.progressions.splice(index, 1);
        selectedId = state.progressions[Math.min(index, state.progressions.length - 1)].id;
      });
    });
  });
  $("undo-button").addEventListener("click", () => {
    const previous = history.pop();
    if (!previous) return;
    transport.stop();
    const lyrics = new Map(state.progressions.map((item) => [item.id, item.lyrics]));
    state = { ...Music.validateSession(JSON.parse(previous.state)), name: state.name };
    state.progressions.forEach((item) => {
      if (lyrics.has(item.id)) item.lyrics = lyrics.get(item.id);
    });
    selectedId = previous.selectedId;
    transport.setVolume(state.volume);
    persist();
    render();
    notify("Last progression edit undone.");
  });
  $("root-picker").addEventListener("click", (event) => {
    const button = event.target.closest("[data-root]");
    if (!button) return;
    chordDraft.root = Number(button.dataset.root);
    chordDraft.quality = button.dataset.baseQuality;
    renderChordPicker();
  });
  $("quality-picker").addEventListener("click", (event) => {
    const button = event.target.closest("[data-quality]");
    if (!button) return;
    chordDraft.quality = button.dataset.quality;
    renderChordPicker();
  });
  $("audition-chord").addEventListener("click", () => {
    const section = state.progressions.find((item) => item.id === editingProgressionId);
    void transport.preview(chordDraft, section.instrument, state.volume);
  });
  $("apply-chord").addEventListener("click", () => {
    $("chord-dialog").close();
    edit(() => {
      if (!Music.inCMajor(chordDraft)) throw new Error("Choose a chord whose notes belong to C major.");
      const section = state.progressions.find((item) => item.id === editingProgressionId);
      if (editingChordId) section.chords[section.chords.findIndex((item) => item.id === editingChordId)] = { ...chordDraft };
      else section.chords.push({ ...chordDraft });
    });
  });
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => $(button.dataset.closeDialog).close());
  });
  $("confirm-action").addEventListener("click", () => {
    const action = confirmation;
    $("confirm-dialog").close();
    if (action) action();
  });
  $("confirm-dialog").addEventListener("close", () => { confirmation = null; });

  $("export-button").addEventListener("click", () => {
    try {
      const blob = new Blob([JSON.stringify(Music.validateSession(state), null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const filename = state.name.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
      link.download = `${filename || "chordroom-session"}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("Session file ready. Check your downloads.");
    } catch (error) {
      showError(error, `Could not export this session: ${error.message}`);
    }
  });
  $("import-button").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw new Error("This file is too large. Choose a Chordroom JSON session smaller than 1 MB.");
      const imported = Music.validateSession(JSON.parse(await file.text()));
      confirm("Open this session?", savingEnabled
        ? "This adds a separate session to your library. Your current session stays saved."
        : "Local saving is paused. This opens the file for preview only; stored data will not be overwritten. Use Save file first to keep any unsaved edits.",
      "Open session", () => {
        if (!savingEnabled) {
          transport.stop();
          state = imported;
          selectedId = state.progressions[0].id;
          history.length = 0;
          taps.length = 0;
          transport.setVolume(state.volume);
          render();
          notify("File opened for preview. Local saving is still paused.");
          return;
        }
        const entry = { id: Music.id(), session: imported };
        if (changeSession((current) => ({
          ...current, activeId: entry.id, sessions: [...current.sessions, entry],
        }))) notify("Session added to your library. Welcome back.");
      });
    } catch (error) {
      showError(error, `Could not open this session: ${error.message}`);
    } finally {
      event.target.value = "";
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.repeat || event.defaultPrevented || document.querySelector("dialog[open]")) return;
    if (event.key === "Escape") {
      transport.stop();
      return;
    }
    if (event.target.closest("input, select, textarea, button, a, [contenteditable='true']")) return;
    if (event.code === "Space" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      togglePlayback();
    }
  });
  window.addEventListener("pagehide", () => transport.stop());

  render();
  if (startupError) {
    saveStatus(false);
    $("error-message").textContent = startupError;
    $("error-banner").hidden = false;
  } else persist();
  $("startup-notice").hidden = true;
})();

(() => {
  "use strict";

  const Music = globalThis.ChordMusic;
  const Session = globalThis.ChordSession;
  const Vocals = globalThis.ChordVocals;
  const $ = (id) => document.getElementById(id);
  const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  const formatTime = (seconds) => {
    const rounded = Math.round(seconds);
    return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
  };
  const store = new Session.LibraryStore(() => localStorage);
  let state = store.activeSession();
  let unsaved = false;
  let startupError = null;
  try {
    state = store.restore();
  } catch (error) {
    console.error("Could not restore local sessions:", error);
    startupError = "Your saved music could not be opened and has not been overwritten. Local saving is paused. Use Save file to keep new work. Open can preview a valid session file without replacing the stored data.";
  }
  let library = store.library;

  let selectedId = state.progressions[0].id;
  let currentCursor = null;
  let lastPlayingId = null;
  let toastTimer;
  let confirmation = null;
  let chordDraft = null;
  let editingChordId = null;
  let editingProgressionId = null;
  let sessionDialogMode = "new";
  let melodyProgressionId = null;
  const selectedMelodyBars = new Set();
  let melodyClipboard = null;
  let melodyNoteDraft = null;
  let selectedLyricId = null;
  let lyricProgressionId = null;
  let visibleMelodyBars = [];
  let melodyRows = [];
  let playingMelodyRow = null;
  let playingMelodyStep = null;
  let phrase = null;
  let recorder = null;
  let recordingBusy = false;
  let vocalTakes = [];
  let vocalListSession = null;
  let selectedTakeId = null;
  let currentView = "music";
  let vocalSource = null;
  let vocalGain = null;
  let vocalGeneration = 0;
  const pendingTakes = new Map();
  const takeStore = new Vocals.TakeStore();
  const audioSessionType = () => recorder?.active ? "play-and-record" : "playback";
  const history = new Session.EditHistory();
  const taps = [];
  const transport = new globalThis.ChordAudio.Transport({
    audioSessionType,
    onTime: renderElapsed,
    onBeat(cursor) {
      currentCursor = cursor;
      const playingId = state.progressions[cursor.progression].id;
      if (playingId !== lastPlayingId) {
        lastPlayingId = playingId;
        renderPlayingProgression();
      }
      renderPlayback();
    },
    onState(status) {
      if (status === "stopped") currentCursor = null;
      if (status !== "playing") {
        lastPlayingId = null;
        renderPlayingProgression();
      }
      renderPlayback();
    },
    onError(error) { showError(error); },
  });
  transport.setVolume(state.volume);
  const audition = new globalThis.ChordAudio.Transport({ audioSessionType, onError: showError });
  const phrasePlayer = new globalThis.ChordAudio.Transport({
    audioSessionType,
    onBeat(cursor) {
      if (!phrase) return;
      const section = phrasePlayer.session.progressions[0];
      const index = section.chords.slice(0, cursor.chord).reduce((sum, chord) => sum + chord.bars, 0) + cursor.bar;
      document.querySelectorAll(".melody-row.is-previewing").forEach((row) => row.classList.remove("is-previewing"));
      document.querySelector(`[data-melody-bar="${phrase.keys[index]}"]`)?.classList.add("is-previewing");
      $("melody-listen-status").textContent = `Listening: bar ${index + 1} of ${phrase.keys.length}, count ${cursor.step + 1}${phrase.loop ? ` / loop ${cursor.cycle + 1}` : ""}.`;
    },
    onState(status) {
      $("melody-stop").disabled = !["playing", "paused", "loading"].includes(status);
      $("melody-stop").hidden = $("melody-stop").disabled;
      if (status === "playing" && phrase) {
        phrasePlayer.queueSession(Music.phraseSession(state, phrase.progressionId, phrase.keys, phrase.backing, phrase.loop));
      }
      if (["stopped", "finished"].includes(status)) {
        phrase = null;
        document.querySelectorAll(".melody-row.is-previewing").forEach((row) => row.classList.remove("is-previewing"));
        $("melody-listen-status").textContent = status === "finished" ? "Phrase finished. Change notes or listen again." : "Phrase stopped.";
      }
      renderPlayback();
    },
    onError: showError,
  });
  const vocalPlayer = new globalThis.ChordAudio.Transport({
    audioSessionType,
    onTime(seconds) {
      if (recorder?.active) $("vocal-status").textContent = vocalPlayer.context.currentTime < vocalPlayer.startedAt
        ? "Count in... get ready to sing." : `Recording ${formatTime(Math.floor(seconds))}. Stop keeps this take.`;
    },
    onState(status) {
      if (["finished", "paused", "stopped"].includes(status)) {
        recorder?.stop();
        stopVocalSource();
        if (!recordingBusy) $("vocal-status").textContent = status === "finished" ? "Take playback finished."
          : status === "paused" ? "Take interrupted. Listen again." : "Take playback stopped.";
      }
      $("vocal-stop").disabled = !recordingBusy && !["loading", "playing", "paused"].includes(status);
      $("vocal-stop").hidden = $("vocal-stop").disabled;
      renderPlayback();
    },
    onError(error) { recorder?.stop(); showError(error); },
  });

  function recordingLocked() {
    if (!recordingBusy) return false;
    showError(new Error("Finish the recording and let it save before changing the music or switching songs."));
    return true;
  }

  function stopVocalSource() {
    if (vocalSource) { vocalSource.stop(); vocalSource.disconnect(); vocalSource = null; }
    if (vocalGain) { vocalGain.disconnect(); vocalGain = null; }
  }

  function stopVocals() {
    ++vocalGeneration;
    recorder?.stop();
    stopVocalSource();
    vocalPlayer.stop();
  }

  async function loadTakes() {
    const sessionId = library.activeId;
    try {
      const saved = await takeStore.list(sessionId);
      if (sessionId !== library.activeId) return;
      vocalTakes = [...saved.filter((take) => !pendingTakes.has(take.id)), ...Array.from(pendingTakes.values()).filter((take) => take.sessionId === sessionId)];
      vocalListSession = sessionId;
      renderTakes();
    } catch (error) { showError(error, `Could not read recordings: ${error.message}`); }
  }

  function renderTakes() {
    const focus = captureFocus();
    const optionsOpen = $("vocal-takes").querySelector("details")?.open;
    const takes = vocalTakes.filter((take) => take.sessionId === library.activeId);
    if (!takes.some((take) => take.id === selectedTakeId)) selectedTakeId = takes.at(-1)?.id ?? null;
    $("vocal-record").disabled = recordingBusy || !store.enabled;
    $("vocal-record").textContent = takes.length ? "Record again" : "Record a vocal";
    $("vocal-backing").textContent = `One pass of "${selected().name}", after a count-in. Use headphones.`;
    $("vocal-refresh").disabled = recordingBusy;
    $("vocal-more").hidden = takes.length < 2;
    $("vocal-more-label").textContent = `More takes (${takes.length})`;
    $("vocal-take-picker").innerHTML = takes.map((take) => `<option value="${take.id}">${escape(take.name)}</option>`).join("");
    $("vocal-take-picker").value = selectedTakeId ?? "";
    $("vocal-take-picker").disabled = recordingBusy;
    const unsavedCount = takes.filter((take) => pendingTakes.has(take.id)).length;
    $("vocal-unsaved").hidden = !unsavedCount;
    $("vocal-unsaved").textContent = `${unsavedCount} ${unsavedCount === 1 ? "take is" : "takes are"} not saved locally. Download the voice or retry saving; use More takes to check each recording.`;
    $("vocal-takes").innerHTML = takes.filter((take) => take.id === selectedTakeId).map((take) => {
      const section = state.progressions.find((item) => item.id === take.progressionId);
      const fits = section && take.signature === Vocals.signature(state, section);
      return `<article class="vocal-take" data-take-id="${take.id}">
        <strong>${escape(take.name)}</strong><span>${formatTime(take.duration)}${fits ? "" : " / Backing changed or removed; download the voice or record again."}</span>
        <div class="melody-bar-tools">
          <button class="button outlined" data-take-action="play"${fits && !recordingBusy ? "" : " disabled"}>Listen with band</button>
          ${pendingTakes.has(take.id) ? '<button class="button outlined" data-take-action="download">Download voice</button><button class="button outlined" data-take-action="save">Retry save</button><span class="key-warning">Not saved locally. Download this voice now.</span>' : ""}
          <details class="inline-disclosure take-options"${optionsOpen || currentView === "expanded" ? " open" : ""}>
            <summary>Take options</summary>
            ${pendingTakes.has(take.id) ? "" : '<button class="button outlined" data-take-action="download">Download voice</button>'}
            <button class="button subtle" data-take-action="delete"${recordingBusy ? " disabled" : ""}>Delete take</button>
          </details>
        </div></article>`;
    }).join("");
    restoreFocus(focus);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function recordVocal() {
    if (recordingLocked() || !store.enabled || !persist()) return;
    transport.stop();
    stopPractice();
    stopVocals();
    const song = Music.validateSession(state);
    const section = song.progressions.find((item) => item.id === selectedId);
    song.progressions = [section];
    section.repeats = 1;
    song.continuous = false;
    song.metronome = false;
    const sessionId = library.activeId;
    recordingBusy = true;
    recorder = new Vocals.Recorder();
    renderTakes();
    renderPlayback();
    $("vocal-stop").disabled = false;
    $("vocal-stop").hidden = false;
    $("vocal-status").hidden = false;
    $("vocal-status").textContent = "Waiting for microphone permission. Stop cancels.";
    try {
      const started = await recorder.start(async () => { await vocalPlayer.ready(); return vocalPlayer.context; });
      if (!started) { $("vocal-status").textContent = "Recording cancelled. No take was saved."; return; }
      let offset = 0;
      await vocalPlayer.play(song, 0, { countIn: true, onStart: (time) => { offset = time - recorder.startedAt; } });
      if (vocalPlayer.status !== "playing") throw new Error("The backing could not start. No take was saved.");
      const raw = await recorder.finished;
      vocalPlayer.stop();
      $("vocal-status").textContent = "Preparing and saving your take...";
      const buffer = await vocalPlayer.context.decodeAudioData(await raw.arrayBuffer());
      const duration = Math.min(Music.sessionSeconds(song), buffer.duration - offset);
      if (duration <= 0) throw new Error("Recording stopped before the count-in finished. No take was saved.");
      const take = { id: Music.id(), sessionId, progressionId: section.id, name: `${section.name} - ${new Date().toLocaleString()}`,
        signature: Vocals.signature(song, section), offset, duration, blob: Vocals.wav(buffer) };
      pendingTakes.set(take.id, take);
      vocalTakes.push(take);
      selectedTakeId = take.id;
      await takeStore.put(take);
      pendingTakes.delete(take.id);
      $("vocal-status").textContent = "Take saved on this device. Listen with band, record another take, or Save file for a portable backup.";
    } catch (error) {
      $("vocal-status").textContent = "Recording or saving did not finish. Check the message above; any unsaved take below can be downloaded.";
      showError(error, `Vocal recording: ${error.message}`);
    } finally {
      recorder.stop();
      vocalPlayer.stop();
      recordingBusy = false;
      try {
        if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback";
      } catch (error) { showError(error, `Could not restore playback audio mode: ${error.message}`); }
      renderTakes();
      renderPlayback();
      $("vocal-stop").disabled = true;
      $("vocal-stop").hidden = true;
    }
  }

  async function playTake(take) {
    if (recordingLocked()) return;
    transport.stop(); stopPractice(); stopVocals();
    $("vocal-status").hidden = false;
    const generation = vocalGeneration;
    try {
      const song = Music.validateSession(state);
      const section = song.progressions.find((item) => item.id === take.progressionId);
      if (!section || take.signature !== Vocals.signature(song, section)) throw new Error("This take no longer matches the backing. Download the voice or make a new take.");
      await vocalPlayer.ready();
      const buffer = await vocalPlayer.context.decodeAudioData(await take.blob.arrayBuffer());
      if (generation !== vocalGeneration) return;
      const shift = Number($("vocal-offset").value) / 1000;
      if (!Number.isFinite(shift) || Math.abs(shift) > 2) throw new Error("Use a timing adjustment between -2000 and 2000 milliseconds.");
      song.progressions = [{ ...section, repeats: 1 }];
      song.continuous = false;
      song.metronome = false;
      await vocalPlayer.play(song, 0, { onStart(time) {
        vocalGain = vocalPlayer.context.createGain();
        vocalGain.gain.value = $("vocal-muted").checked ? 0 : Number($("vocal-level").value) / 100;
        vocalGain.connect(vocalPlayer.master);
        vocalSource = vocalPlayer.context.createBufferSource();
        vocalSource.buffer = buffer;
        vocalSource.connect(vocalGain);
        const skip = Math.max(0, -shift);
        if (take.offset + skip >= buffer.duration || take.duration <= skip) throw new Error("This timing adjustment skips the entire take.");
        vocalSource.start(time + Math.max(0, shift), take.offset + skip, Math.min(take.duration - skip, buffer.duration - take.offset - skip));
      } });
      if (vocalPlayer.status === "playing") $("vocal-status").textContent = "Listening to voice with its backing. Adjust Voice level or mute to compare.";
    } catch (error) { stopVocals(); showError(error); }
  }

  $("vocal-record").addEventListener("click", () => void recordVocal());
  $("vocal-stop").addEventListener("click", stopVocals);
  $("vocal-refresh").addEventListener("click", () => void loadTakes());
  $("vocal-take-picker").addEventListener("change", (event) => {
    if (recordingLocked()) return;
    stopVocals();
    selectedTakeId = event.target.value;
    renderTakes();
  });
  for (const id of ["vocal-level", "vocal-muted"]) $(id).addEventListener("input", () => {
    if (vocalGain) vocalGain.gain.setTargetAtTime($("vocal-muted").checked ? 0 : Number($("vocal-level").value) / 100, vocalPlayer.context.currentTime, 0.02);
  });
  $("vocal-takes").addEventListener("click", (event) => {
    const button = event.target.closest("[data-take-action]");
    if (!button) return;
    const take = vocalTakes.find((item) => item.id === button.closest("[data-take-id]").dataset.takeId);
    if (button.dataset.takeAction === "play") void playTake(take);
    if (button.dataset.takeAction === "download") downloadBlob(take.blob, `chordroom-voice-${take.id}.wav`);
    if (button.dataset.takeAction === "save") void takeStore.put(take).then(() => {
      pendingTakes.delete(take.id);
      renderTakes();
      $("vocal-status").textContent = "Take saved on this device. Save file keeps a portable backup.";
    }).catch(showError);
    if (button.dataset.takeAction === "delete") confirm("Delete this vocal take?", "This permanently removes the recording from this device. Save file or Download voice first if you want to keep a copy.", "Delete take", () => {
      stopVocals();
      void takeStore.remove(take.id).then(() => { pendingTakes.delete(take.id); vocalTakes = vocalTakes.filter((item) => item.id !== take.id); renderTakes(); }).catch(showError);
    });
  });

  function stopPractice() {
    phrasePlayer.stop();
    audition.stop();
  }

  function listenToBars(keys) {
    if (recordingLocked()) return;
    stopVocals();
    transport.stop();
    stopPractice();
    try {
      const input = Music.phraseSession(state, selectedId, keys, $("melody-backing").checked, $("melody-loop").checked);
      phrase = { keys, progressionId: selectedId, backing: $("melody-backing").checked, loop: $("melody-loop").checked,
        label: melodyBarLabel(keys), name: selected().name };
      $("melody-listen-status").hidden = false;
      $("melody-listen-status").textContent = "Starting phrase...";
      void phrasePlayer.play(input);
    } catch (error) { showError(error); }
  }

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
    unsaved = !saved;
    $("save-status").classList.toggle("unsaved", !saved);
    $("save-status").innerHTML = `<span class="status-dot"></span>${saved ? "Saved on this device" : "Not saved locally"}`;
  }

  function writeLibrary(next) {
    try {
      store.write(next);
      library = store.library;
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
    $("session-title").textContent = state.name;
    $("session-picker").innerHTML = library.sessions.map((entry) =>
      `<option value="${entry.id}">${escape(entry.id === library.activeId ? state.name : entry.session.name)}</option>`).join("");
    $("session-picker").value = library.activeId;
  }

  function changeSession(update) {
    if (recordingLocked()) { renderLibrary(); return false; }
    if (!persist() || !writeLibrary(update(library))) {
      renderLibrary();
      return false;
    }
    transport.stop();
    stopPractice();
    stopVocals();
    state = store.activeSession();
    selectedId = state.progressions[0].id;
    melodyProgressionId = null;
    history.clear();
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

  function edit(change, message, keepPhrase = false) {
    if (recordingLocked()) { render(); return; }
    const previous = { state: JSON.stringify(state), selectedId };
    const wasPlaying = ["playing", "paused", "loading"].includes(transport.status);
    transport.stop();
    stopVocals();
    if (!keepPhrase) stopPractice();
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
    if (previous.state !== JSON.stringify(state)) history.record(JSON.parse(previous.state), previous.selectedId);
    persist();
    render();
    if (keepPhrase && phrase && phrasePlayer.status === "playing") {
      phrasePlayer.queueSession(Music.phraseSession(state, phrase.progressionId, phrase.keys, phrase.backing, phrase.loop));
    }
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
            <span class="progression-meta">${icon(item.instrument)}${Music.bars(item)} bars &middot; ${item.repeats} ${item.repeats === 1 ? "play" : "plays"} &middot; ${Music.KEYS[item.key].label}</span>
            ${item.chords.every((chord) => Music.inKey(chord, item.key)) ? "" : `<span class="chord-key-warning">Contains a chord outside ${Music.KEYS[item.key].label}</span>`}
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

  function renderPlayingProgression() {
    document.querySelectorAll("[data-progression-id]").forEach((element) => {
      element.querySelector(".playing-badge").hidden = element.dataset.progressionId !== lastPlayingId;
    });
  }

  function renderChords() {
    const item = selected();
    const key = Music.KEYS[item.key];
    $("progression-name").value = item.name;
    $("key-select").value = item.key;
    $("key-badge").textContent = `Key: ${key.label}`;
    $("key-chords").textContent = Music.keyChords(item.key).map(Music.chordName).join(" \u00b7 ");
    document.querySelectorAll("[data-instrument]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.instrument === item.instrument));
    });
    $("chord-grid").innerHTML = item.chords.map((chord, index) => `
      <article class="chord-card${Music.inKey(chord, item.key) ? "" : " out-of-key"}" data-chord-id="${chord.id}" aria-label="${escape(Music.chordName(chord))}, notes ${Music.chordTones(chord).join(", ")}, ${chord.bars} ${chord.bars === 1 ? "bar" : "bars"}">
        <div class="chord-card-top"><span class="chord-number">${String(index + 1).padStart(2, "0")}</span><button class="icon-button" data-action="preview" data-index="${index}" aria-label="Listen to ${escape(Music.chordName(chord))}" title="Listen to this chord">${icon("volume")}</button></div>
        <button class="chord-edit" data-action="edit" data-index="${index}" aria-label="Edit chord ${index + 1}: ${escape(Music.chordName(chord))}">
          <span class="chord-name">${Music.chordName(chord)}</span><span class="chord-quality">${Music.QUALITIES[chord.quality].label}</span>
          <span class="chord-tones"><span class="sr-only">Notes: </span>${Music.chordTones(chord).join(" &middot; ")}</span>
          ${Music.inKey(chord, item.key) ? "" : `<span class="chord-key-warning">Outside ${key.label}</span>`}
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
    $("undo-button").disabled = history.past.length === 0;
    $("redo-button").disabled = history.future.length === 0;
    $("pattern-select").value = item.pattern;
    $("pattern-hint").textContent = {
      hold: "Let the chord ring for a whole bar.",
      pulse: "A fresh chord on every main beat.",
      arpeggio: "The chord unfolds, one note at a time.",
    }[item.pattern];
    $("pattern-art").dataset.pattern = item.pattern;
    const outsideKey = item.chords.filter((chord) => !Music.inKey(chord, item.key)).length;
    $("key-warning").hidden = outsideKey === 0;
    $("key-warning").textContent = `${outsideKey} saved ${outsideKey === 1 ? "chord uses" : "chords use"} notes outside ${key.label}. Your music is unchanged; you can keep them or edit the marked chords to bring them into the key.`;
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
      Array.from({ length: chord.bars }, (_, bar) => ({ key: `${chord.id}:${bar}`, chord, chordIndex, bar })));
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
    $("transport-tempo").textContent = `${state.tempo} BPM / ${state.meter}`;
  }

  function renderSilentWarning() {
    const silent = soundingParts(selected()).length === 0;
    $("silent-warning").hidden = !silent;
    $("silent-warning").textContent = silent ? "This progression has no audible parts. Turn on a band part with its level above zero, or add and enable melody notes." : "";
    renderMixWarning();
  }

  function renderMixWarning() {
    const item = currentCursor && transport.status !== "stopped" ? state.progressions[currentCursor.progression] : selected();
    const silent = soundingParts(item).length === 0 && !state.metronome;
    $("mix-warning").hidden = state.volume > 0 && !silent;
    $("mix-warning").textContent = state.volume === 0
      ? "Master volume is at zero. Raise Volume to hear your song."
      : `"${item.name}" is silent. Open Music > Band settings or Melody settings to enable a part with its level above zero.`;
  }

  function renderMelody() {
    const item = selected();
    const scale = Music.KEYS[item.key];
    const bars = visibleMelodyBars = melodyBars();
    const sheet = $("melody-sheet");
    const sameProgression = melodyProgressionId === item.id;
    const scrollTop = sameProgression ? sheet.scrollTop : 0;
    if (!sameProgression) {
      melodyProgressionId = item.id;
      selectedMelodyBars.clear();
      selectedMelodyBars.add(bars[0].key);
    }
    const visibleKeys = new Set(bars.map(({ key }) => key));
    selectedMelodyBars.forEach((key) => {
      if (!visibleKeys.has(key)) selectedMelodyBars.delete(key);
    });
    $("melody-enabled").checked = item.melody.enabled;
    $("melody-volume").value = Math.round(item.melody.volume * 100);
    $("melody-volume-value").textContent = `${Math.round(item.melody.volume * 100)}%`;
    fillRange($("melody-volume"));
    sheet.classList.toggle("six-eight", state.meter === "6/8");
    const groups = state.meter === "6/8" ? [[0, 1, 2], [3, 4, 5]]
      : [Array.from({ length: Music.METERS[state.meter].steps }, (_, step) => step)];
    sheet.innerHTML = bars.map(({ key, chord, bar }, index) => {
      const notes = chord.melody[bar] ?? Array(6).fill(null);
      return `<section class="melody-row${bar === 0 ? " chord-start" : ""}" data-melody-bar="${key}" aria-label="Bar ${index + 1}, ${escape(Music.chordName(chord))}">
        <div class="melody-bar-heading">
          <label><input type="checkbox" data-melody-select="${key}" aria-label="Select melody bar ${index + 1}"><strong>Bar ${index + 1}</strong></label>
          <span class="melody-chord">${escape(Music.chordName(chord))}</span><span class="melody-playing-label">Playing</span>
          <button class="button subtle small" data-listen-bar="${key}" aria-label="Listen to melody bar ${index + 1}">Listen</button>
        </div>
        <div class="melody-counts">${groups.map((steps, group) => `<div class="melody-count-group" role="group" aria-label="${state.meter === "6/8" ? `Main beat ${group + 1}` : "Counts"}" style="--counts:${steps.length}">
          ${steps.map((step) => `<button class="melody-step${notes[step] !== null && !scale.notes.includes(notes[step] % 12) ? " out-of-key" : ""}" data-melody-step="${step}" data-midi="${notes[step] ?? ""}" aria-haspopup="dialog" aria-label="Melody note for bar ${index + 1}, count ${step + 1}: ${melodyNoteName(notes[step])}${notes[step] !== null && !scale.notes.includes(notes[step] % 12) ? `, outside ${scale.label}` : ""}">
            <span>Count ${step + 1}</span><strong>${melodyNoteName(notes[step])}</strong>
          </button>`).join("")}
        </div>`).join("")}</div>
      </section>`;
    }).join("");
    melodyRows = Array.from(sheet.querySelectorAll("[data-melody-bar]"));
    sheet.scrollTop = scrollTop;
    renderMelodySelection();
    const outsideNotes = item.chords.reduce((total, chord) => total + chord.melody.flat().filter((note) => note !== null && !scale.notes.includes(note % 12)).length, 0);
    $("melody-key-warning").hidden = outsideNotes === 0;
    $("melody-key-warning").textContent = `${outsideNotes} saved melody ${outsideNotes === 1 ? "note is" : "notes are"} outside ${scale.label}, including any hidden bars or counts. These notes are kept and still play when visible; nothing was transposed.`;
    renderMelodyPosition();
  }

  function lyricSections() {
    return state.lyricSections ?? state.progressions.map((item) => ({
      id: item.id, name: item.name, text: item.lyrics, progressionIds: [item.id],
    }));
  }

  function currentLyric() {
    return lyricSections().find((item) => item.id === selectedLyricId);
  }

  function renderLyrics() {
    const sections = lyricSections();
    if (lyricProgressionId !== selectedId || !sections.some((item) => item.id === selectedLyricId)) {
      selectedLyricId = (sections.find((item) => item.progressionIds.includes(selectedId)) ?? sections[0])?.id ?? null;
      lyricProgressionId = selectedId;
    }
    const current = currentLyric();
    $("lyric-outline").innerHTML = sections.map((item) => `<button class="button outlined" data-lyric-id="${item.id}" aria-pressed="${item.id === selectedLyricId}">${escape(item.name)}</button>`).join("");
    $("lyric-name").value = current?.name ?? "";
    $("lyrics").value = current?.text ?? "";
    $("lyrics-label").textContent = current ? `Lyrics for "${current.name}"` : "Add a section to start writing";
    $("lyric-links").innerHTML = state.progressions.map((item) => `<label><input type="checkbox" data-lyric-link="${item.id}"${current?.progressionIds.includes(item.id) ? " checked" : ""}${current ? "" : " disabled"}>${escape(item.name)}</label>`).join("");
    const backingNames = current?.progressionIds.map((id) => state.progressions.find((item) => item.id === id)?.name ?? "Missing progression") ?? [];
    $("lyric-backing-summary").textContent = `Backing: ${backingNames.join(", ") || "none (draft)"}`;
    const missing = current?.progressionIds.filter((id) => !state.progressions.some((item) => item.id === id)).length ?? 0;
    $("lyric-link-warning").textContent = missing ? `${missing} linked progression is missing. Your words are kept; use Change to relink or undo the arrangement deletion.` : "";
    $("lyric-link-warning").hidden = !missing;
    ["lyric-name", "lyrics", "lyric-copy", "lyric-delete"].forEach((id) => { $(id).disabled = !current; });
    const index = sections.findIndex((item) => item.id === selectedLyricId);
    $("lyric-up").disabled = index <= 0;
    $("lyric-down").disabled = index < 0 || index === sections.length - 1;
    $("lyric-add").disabled = sections.length >= 100;
    $("lyric-copy").disabled = !current || sections.length >= 100;
    $("song-notes").value = state.notes;
  }

  function editLyrics(change) {
    const previous = JSON.stringify(state);
    try {
      state.lyricSections ??= lyricSections();
      change(state.lyricSections);
      state = Music.validateSession(state);
      persist();
      renderLyrics();
      renderPlayback();
    } catch (error) {
      state = JSON.parse(previous);
      showError(error);
      renderLyrics();
    }
  }

  function melodyNoteName(midi) {
    return midi === null ? "Rest" : Music.MELODY_NOTES.find((note) => note.midi === midi).label;
  }

  function melodyBarLabel(keys) {
    const numbers = visibleMelodyBars.flatMap((bar, index) => keys.includes(bar.key) ? [index + 1] : []);
    if (!numbers.length) return "checked bars";
    if (numbers.length === 1) return `bar ${numbers[0]}`;
    if (numbers.at(-1) - numbers[0] + 1 === numbers.length) return `bars ${numbers[0]}-${numbers.at(-1)}`;
    return numbers.length <= 4 ? `bars ${numbers.join(", ")}` : `${numbers.length} checked bars`;
  }

  function renderMelodySelection() {
    const key = selected().key;
    const targets = visibleMelodyBars.filter(({ key }) => selectedMelodyBars.has(key));
    melodyRows.forEach((row) => {
      const checked = selectedMelodyBars.has(row.dataset.melodyBar);
      row.classList.toggle("is-selected", checked);
      row.querySelector("input").checked = checked;
    });
    $("melody-select-all").checked = targets.length === visibleMelodyBars.length;
    $("melody-select-all").indeterminate = targets.length > 0 && targets.length < visibleMelodyBars.length;
    $("melody-select-none").disabled = targets.length === 0;
    $("melody-selection").textContent = `${targets.length} of ${visibleMelodyBars.length} bars checked`;
    const outsideKey = targets.some(({ chord }) => !Music.inKey(chord, key));
    $("melody-suggest").disabled = !targets.length || outsideKey;
    $("melody-clear").disabled = !targets.length;
    $("melody-listen").disabled = !targets.length;
    $("melody-listen").textContent = `Listen to ${melodyBarLabel(targets.map(({ key }) => key))}`;
    $("melody-copy").disabled = targets.length !== 1;
    $("melody-paste").disabled = !targets.length || !melodyClipboard || melodyClipboard.meter !== state.meter;
    $("melody-action-hint").textContent = !targets.length ? "Check bars to use the actions above. You can edit any note without checking its bar."
      : `Actions replace visible counts in the ${targets.length} checked ${targets.length === 1 ? "bar" : "bars"}. Hidden counts stay intact. Undo restores the whole action.${outsideKey ? ` Chord tones are unavailable: a checked chord is outside ${Music.KEYS[key].label}.` : ""}`;
    $("melody-clipboard").textContent = melodyClipboard
      ? `Copied ${melodyClipboard.meter} bar: ${melodyClipboard.notes.map(melodyNoteName).join(", ")}. ${melodyClipboard.meter === state.meter ? "Paste keeps these exact pitches." : `Switch to ${melodyClipboard.meter} to paste.`}`
      : "Check one bar to copy it, then check one or more bars to paste into.";
  }

  function renderMelodyPosition() {
    const bars = visibleMelodyBars;
    if (!bars.length) return;
    const cursor = currentCursor && transport.status === "playing" ? currentCursor : null;
    const inSection = cursor && state.progressions[cursor.progression].id === selectedId;
    const playingBar = inSection ? bars.findIndex(({ chordIndex, bar }) => chordIndex === cursor.chord && bar === cursor.bar) : -1;
    playingMelodyRow?.classList.remove("is-playing");
    playingMelodyStep?.classList.remove("is-playing");
    playingMelodyStep?.removeAttribute("aria-current");
    playingMelodyRow = melodyRows[playingBar] ?? null;
    playingMelodyStep = playingMelodyRow?.querySelector(`[data-melody-step="${cursor.step}"]`) ?? null;
    playingMelodyRow?.classList.add("is-playing");
    playingMelodyStep?.classList.add("is-playing");
    playingMelodyStep?.setAttribute("aria-current", "step");
    const sheet = $("melody-sheet");
    if (playingMelodyRow && $("melody-follow").checked && !document.querySelector("dialog[open]") && sheet.clientHeight) {
      const rowTop = playingMelodyRow.offsetTop;
      const rowBottom = rowTop + playingMelodyRow.offsetHeight;
      if (rowTop < sheet.scrollTop || rowBottom > sheet.scrollTop + sheet.clientHeight) sheet.scrollTop = rowTop;
    }
    $("melody-position").textContent = playingBar >= 0
      ? `Playing bar ${playingBar + 1} of ${bars.length}, count ${cursor.step + 1}.`
      : `${bars.length} bars in "${selected().name}". Tap any note to edit it. Press Play to hear your band.`;
  }

  function editMelody(keys, change, message) {
    edit(() => {
      const bars = new Map(melodyBars().map((entry) => [entry.key, entry]));
      if (!keys.length || keys.some((key) => !bars.has(key))) throw new Error("Choose visible melody bars before editing.");
      keys.forEach((key) => {
        const { chord, bar } = bars.get(key);
        while (chord.melody.length <= bar) chord.melody.push(Array(6).fill(null));
        change(chord.melody[bar], chord);
      });
    }, message, true);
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
    renderMixWarning();
    const playing = status === "playing";
    const finished = status === "finished";
    renderElapsed(transport.getElapsedSeconds());
    document.querySelector(".session-summary").classList.toggle("is-running", playing);
    const fromHere = selectedId !== state.progressions[0].id;
    $("playback-target").textContent = recordingBusy ? `Recording voice / ${selected().name}`
      : ["playing", "loading", "paused"].includes(vocalPlayer.status) ? "Listening to vocal take with band"
      : phrase ? `Melody preview / ${phrase.name} / ${phrase.label}`
      : `Song / ${["playing", "paused", "loading"].includes(status) ? "arrangement playback" : `from ${selected().name}`}`;
    $("play-button").disabled = status === "loading" || recordingBusy;
    $("play-button").innerHTML = `${icon(playing ? "pause" : "play")}<span>${{
      playing: "Pause", paused: "Resume", loading: "Starting...",
      stopped: fromHere ? "Play from here" : "Play session",
      finished: fromHere ? "Play from here" : "Play again",
    }[status]}</span>`;
    $("play-button").title = playing ? "Pause playback" : status === "paused"
      ? "Resume from the paused count"
      : `Start at "${selected().name}" and continue through the rest of the session`;
    $("play-beginning").disabled = status === "loading" || recordingBusy;
    $("stop-button").disabled = status === "stopped" && !recordingBusy && phrasePlayer.status !== "playing" && vocalPlayer.status !== "playing";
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
    const lyric = playingSection && (currentLyric()?.progressionIds.includes(playingSection.id) ? currentLyric()
      : lyricSections().find((item) => item.progressionIds.includes(playingSection.id)));
    $("live-lyrics").hidden = !lyric?.text;
    if (lyric?.text) {
      $("live-lyrics-title").textContent = `Playback lyrics - ${lyric.name}`;
      if ($("playing-lyrics").textContent !== lyric.text) $("playing-lyrics").textContent = lyric.text;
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
    const focus = captureFocus();
    renderLibrary();
    renderProgressions();
    renderChords();
    renderSettings();
    renderBand();
    renderMelody();
    renderLyrics();
    renderTakes();
    if (vocalListSession !== library.activeId) {
      vocalListSession = library.activeId;
      void loadTakes();
    }
    renderSummary();
    restoreFocus(focus);
  }

  function captureFocus() {
    const element = document.activeElement;
    if (!element || element === document.body) return null;
    if (element.id) return { selector: `#${CSS.escape(element.id)}`, element };
    const melodyRow = element.closest("[data-melody-bar]");
    if (melodyRow) {
      const control = element.hasAttribute("data-melody-step") ? `[data-melody-step="${element.dataset.melodyStep}"]` : "input";
      return { element, selector: `[data-melody-bar="${melodyRow.dataset.melodyBar}"] ${control}` };
    }
    const card = element.closest("[data-chord-id]");
    const attributes = card
      ? ["data-action", "data-duration"]
      : ["data-select", "data-order", "data-id", "data-part", "data-part-field", "data-drum-sound", "data-drum-step", "data-lyric-id", "data-take-action"];
    const selector = attributes.filter((name) => element.hasAttribute(name)).map((name) =>
      name === "data-duration" ? `[${name}]` : `[${name}="${CSS.escape(element.getAttribute(name))}"]`).join("");
    if (!selector) return null;
    return { element, selector: card ? `[data-chord-id="${card.dataset.chordId}"] ${selector}` : selector };
  }

  function restoreFocus(focus) {
    if (!focus || focus.element.isConnected) return;
    const replacement = document.querySelector(focus.selector);
    if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
    else $("editor-context").focus({ preventScroll: true });
  }

  function setView(view) {
    if (currentView === "expanded" || view === "expanded") {
      document.querySelectorAll(".studio .tool-disclosure, .studio .inline-disclosure").forEach((details) => { details.open = view === "expanded"; });
    }
    currentView = view;
    if (view === "expanded") $("arrangement").open = true;
    $("workspace-mode").hidden = view !== "expanded";
    document.querySelectorAll("[data-view]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.view === view));
    });
    document.querySelectorAll("[data-panel]").forEach((panel) => {
      panel.hidden = view !== "expanded" && panel.dataset.panel !== view;
    });
    try { sessionStorage.setItem("chordroom.workspace", view); }
    catch (error) { console.warn("Chordroom: could not remember the editing view:", error); }
  }

  $("song-navigation").addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (button) setView(button.dataset.view);
  });
  $("transport-tempo").addEventListener("click", () => {
    setView("music");
    $("timing-panel").open = true;
    $("tempo-number").focus();
    $("timing-panel").scrollIntoView({ block: "start" });
  });
  $("show-all-tools").addEventListener("click", () => {
    $("help-dialog").close();
    setView("expanded");
    $("song-navigation").querySelector("button").focus();
  });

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
        id: Music.id(), name: "New progression", key: selected().key, instrument: selected().instrument,
        pattern: selected().pattern, repeats: 4, chords: [Music.chord(Music.KEYS[selected().key].notes[0])],
      };
      item.name = uniqueName(item.name);
      state.progressions.push(item);
      selectedId = item.id;
    }, "Progression added. Make it yours.");
  }

  function openChord(index = null) {
    const key = selected().key;
    const existing = index === null ? null : selected().chords[index];
    chordDraft = existing ? { ...existing } : Music.chord(Music.KEYS[key].notes[0]);
    editingChordId = existing?.id ?? null;
    editingProgressionId = selectedId;
    $("chord-dialog-title").textContent = existing ? "Make this chord your own" : "Choose your next chord";
    $("apply-chord").textContent = existing ? "Update chord" : "Add chord";
    $("chord-colors").open = existing !== null && !Music.keyChords(key).some((chord) => chord.root === existing.root && chord.quality === existing.quality);
    $("root-picker").innerHTML = Music.keyChords(key).map((chord) => `<button data-root="${chord.root}" data-base-quality="${chord.quality}" aria-pressed="false" aria-label="Choose ${Music.ROOTS[chord.root]} ${Music.QUALITIES[chord.quality].label.toLowerCase()}: ${Music.chordTones(chord).join(", ")}"><strong>${Music.chordName(chord)}</strong><span>${Music.chordTones(chord).join(" &middot; ")}</span></button>`).join("");
    $("chord-root-legend").textContent = `Choose a chord that fits ${Music.KEYS[key].label}`;
    $("chord-colors-summary").textContent = `Try a richer sound, still in ${Music.KEYS[key].label}`;
    $("chord-picker-tip").textContent = key === "F"
      ? "Start with F, Bb and C. Dm adds a softer mood. Edim adds tension; you can leave it for later. Bb means B-flat."
      : "Start with C, F and G. Am adds a softer mood. Bdim adds tension; you can leave it for later.";
    renderChordPicker();
    $("chord-dialog").showModal();
  }

  function renderChordPicker() {
    const key = state.progressions.find((item) => item.id === editingProgressionId).key;
    const keyName = Music.KEYS[key].label;
    $("preview-chord-name").textContent = Music.chordName(chordDraft);
    $("preview-chord-quality").textContent = Music.QUALITIES[chordDraft.quality].label;
    $("preview-chord-notes").textContent = `Notes: ${Music.chordTones(chordDraft).join(" + ")}`;
    const fitsKey = Music.inKey(chordDraft, key);
    $("apply-chord").disabled = !fitsKey;
    $("dialog-key-message").classList.toggle("out-of-key", !fitsKey);
    $("dialog-key-message").textContent = fitsKey
      ? `Every note in this chord belongs to ${keyName}.`
      : `This saved chord is outside ${keyName}. Choose a chord above to bring it into the key, or Cancel to keep it.`;
    document.querySelectorAll("[data-root]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.root) === chordDraft.root && button.dataset.baseQuality === chordDraft.quality));
    });
    document.querySelectorAll("[data-quality]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.quality === chordDraft.quality));
      button.disabled = !Music.inKey({ ...chordDraft, quality: button.dataset.quality }, key);
      button.title = button.disabled ? `This variation contains notes outside ${keyName}` : Music.chordTones({ ...chordDraft, quality: button.dataset.quality }).join(", ");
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
    if (recordingLocked()) { renderSettings(); return; }
    stopVocals();
    stopPractice();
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
    renderTakes();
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
    if (recordingLocked()) return;
    stopVocals();
    stopPractice();
    if (transport.status === "playing") transport.pause();
    else if (transport.status === "paused") void transport.play(state);
    else if (transport.status !== "loading") {
      startPlayback(state.progressions.findIndex((item) => item.id === selectedId));
    }
  }

  function startPlayback(progression) {
    if (recordingLocked()) return;
    stopPractice();
    stopVocals();
    transport.stop();
    void transport.play(state, progression);
  }

  $("quality-picker").innerHTML = Object.entries(Music.QUALITIES).map(([key, value]) => `<button data-quality="${key}" aria-pressed="false">${value.label}</button>`).join("");
  $("preset-list").innerHTML = Music.PRESETS.map((preset) => `
    <button class="preset" data-preset="${preset.id}" aria-label="Add ${preset.name} progression" title="${preset.description}">
      <span class="preset-tag">${preset.tag}</span><strong class="preset-title">${preset.name}</strong>
      <span class="preset-chords">${preset.chords.map(([root, quality]) => Music.chordName({ root, quality })).join(" &middot; ")}</span>${icon("plus")}
    </button>`).join("");

  $("play-button").addEventListener("click", togglePlayback);
  $("play-beginning").addEventListener("click", () => startPlayback(0));
  $("test-sound").addEventListener("click", async () => {
    if (recordingLocked()) return;
    stopPractice();
    stopVocals();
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
  $("melody-select-all").addEventListener("change", (event) => {
    selectedMelodyBars.clear();
    if (event.target.checked) visibleMelodyBars.forEach(({ key }) => selectedMelodyBars.add(key));
    renderMelodySelection();
  });
  $("melody-select-none").addEventListener("click", () => {
    selectedMelodyBars.clear();
    renderMelodySelection();
  });
  $("melody-sheet").addEventListener("change", (event) => {
    const input = event.target.closest("[data-melody-select]");
    if (!input) return;
    if (input.checked) selectedMelodyBars.add(input.dataset.melodySelect);
    else selectedMelodyBars.delete(input.dataset.melodySelect);
    renderMelodySelection();
  });
  $("melody-sheet").addEventListener("click", (event) => {
    const listen = event.target.closest("[data-listen-bar]");
    if (listen) {
      listenToBars([listen.dataset.listenBar]);
      return;
    }
    const button = event.target.closest("[data-melody-step]");
    if (!button) return;
    const key = button.closest("[data-melody-bar]").dataset.melodyBar;
    const index = visibleMelodyBars.findIndex((entry) => entry.key === key);
    const step = Number(button.dataset.melodyStep);
    melodyNoteDraft = { key, step, note: button.dataset.midi === "" ? null : Number(button.dataset.midi), original: button.dataset.midi };
    $("melody-note-title").textContent = `Bar ${index + 1}, count ${step + 1}`;
    const noteOptions = [{ midi: "", label: "Rest" }, ...Music.melodyNotes(selected().key)];
    const outsideKey = !noteOptions.some(({ midi }) => String(midi) === button.dataset.midi);
    if (outsideKey) noteOptions.push({ midi: Number(button.dataset.midi), label: `Keep ${melodyNoteName(Number(button.dataset.midi))}` });
    const keyName = Music.KEYS[selected().key].label;
    $("melody-note-context").textContent = `${selected().name} / ${Music.chordName(visibleMelodyBars[index].chord)} / ${keyName}. Choose a note or rest.${outsideKey ? " The current note is outside this key; Keep or Cancel leaves it unchanged." : ""}`;
    $("melody-note-options").setAttribute("aria-label", `${keyName} notes and rest`);
    $("melody-note-options").innerHTML = noteOptions.map(({ midi, label }) =>
      `<button data-melody-note="${midi}" aria-pressed="false">${label}</button>`).join("");
    $("melody-note-options").querySelectorAll("[data-melody-note]").forEach((option) => {
      option.setAttribute("aria-pressed", String(option.dataset.melodyNote === button.dataset.midi));
    });
    $("melody-note-dialog").showModal();
    $("melody-audition-status").textContent = "Tap notes to hear them. Nothing changes until you choose Use this note.";
    $("melody-note-options").querySelector('[aria-pressed="true"]').focus();
  });
  $("melody-note-options").addEventListener("click", (event) => {
    const button = event.target.closest("[data-melody-note]");
    if (!button) return;
    if (recordingLocked()) return;
    stopVocals();
    const note = button.dataset.melodyNote === "" ? null : Number(button.dataset.melodyNote);
    melodyNoteDraft.note = note;
    $("melody-note-options").querySelectorAll("button").forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
    if (transport.status !== "stopped") transport.stop();
    const chord = visibleMelodyBars.find((bar) => bar.key === melodyNoteDraft.key).chord;
    void audition.audition(note, $("melody-audition-chord").checked ? chord : null, state.volume).then((played) => {
      if (played && melodyNoteDraft) $("melody-audition-status").textContent = `${note === null ? "Rest" : melodyNoteName(note)} selected for preview. Use this note to save it.`;
    });
  });
  $("melody-note-apply").addEventListener("click", () => {
    const { key, step, note, original } = melodyNoteDraft;
    $("melody-note-dialog").close();
    if (String(note ?? "") === original) return;
    editMelody([key], (notes) => {
      notes[step] = note;
      if (note !== null) selected().melody.enabled = true;
    });
  });
  $("melody-note-dialog").addEventListener("close", () => { melodyNoteDraft = null; audition.stop(); });
  $("melody-listen").addEventListener("click", () => listenToBars(visibleMelodyBars.filter(({ key }) => selectedMelodyBars.has(key)).map(({ key }) => key)));
  $("melody-stop").addEventListener("click", stopPractice);
  $("melody-loop").addEventListener("change", stopPractice);
  $("melody-backing").addEventListener("change", stopPractice);
  $("melody-sheet").addEventListener("keydown", (event) => {
    const button = event.target.closest("[data-melody-step]");
    if (!button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const count = Music.METERS[state.meter].steps;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -count, ArrowDown: count };
    if (!(event.key in offsets)) return;
    const cells = Array.from($("melody-sheet").querySelectorAll("[data-melody-step]"));
    const next = cells[cells.indexOf(button) + offsets[event.key]];
    event.preventDefault();
    next?.focus();
  });
  for (const event of ["pointerdown", "focusin", "wheel", "keydown"]) {
    $("melody-sheet").addEventListener(event, () => { $("melody-follow").checked = false; }, { passive: true });
  }
  $("melody-follow").addEventListener("change", renderMelodyPosition);
  $("melody-copy").addEventListener("click", () => {
    const source = visibleMelodyBars.find(({ key }) => selectedMelodyBars.has(key));
    melodyClipboard = {
      meter: state.meter,
      notes: (source.chord.melody[source.bar] ?? Array(6).fill(null)).slice(0, Music.METERS[state.meter].steps),
    };
    renderMelodySelection();
    notify("Bar copied. Check the destination bars, then Paste notes.");
  });
  $("melody-paste").addEventListener("click", () => {
    editMelody([...selectedMelodyBars], (notes) => {
      if (!melodyClipboard || melodyClipboard.meter !== state.meter) throw new Error("Copy a bar in the current time signature before pasting.");
      melodyClipboard.notes.forEach((note, step) => { notes[step] = note; });
      if (melodyClipboard.notes.some((note) => note !== null)) selected().melody.enabled = true;
    }, "Notes pasted into the checked bars. Undo restores the whole paste.");
  });
  $("melody-suggest").addEventListener("click", () => {
    editMelody([...selectedMelodyBars], (notes, chord) => {
      if (!Music.inKey(chord, selected().key)) throw new Error(`Bring all checked chords into ${Music.KEYS[selected().key].label} before using chord tones.`);
      const tones = Music.QUALITIES[chord.quality].intervals.map((interval) => 60 + chord.root + interval);
      for (let step = 0; step < Music.METERS[state.meter].steps; step += 1) notes[step] = tones[step % tones.length];
      selected().melody.enabled = true;
    }, "Chord tones added to the checked bars. Undo restores the whole action.");
  });
  $("melody-clear").addEventListener("click", () => {
    editMelody([...selectedMelodyBars], (notes) => { notes.fill(null, 0, Music.METERS[state.meter].steps); },
      "Visible notes cleared from the checked bars. Undo restores them.");
  });
  $("lyrics").addEventListener("input", (event) => {
    if (state.lyricSections) currentLyric().text = event.target.value;
    else state.progressions.find((item) => item.id === selectedLyricId).lyrics = event.target.value;
    persist();
    renderPlayback();
  });
  $("song-notes").addEventListener("input", (event) => { state.notes = event.target.value; persist(); });
  $("lyric-outline").addEventListener("click", (event) => {
    const button = event.target.closest("[data-lyric-id]");
    if (button) { selectedLyricId = button.dataset.lyricId; renderLyrics(); renderPlayback(); }
  });
  $("lyric-name").addEventListener("change", (event) => {
    const name = event.target.value.trim();
    editLyrics(() => { currentLyric().name = name; });
  });
  $("lyric-links").addEventListener("change", () => {
    const ids = Array.from($("lyric-links").querySelectorAll(":checked"), (input) => input.dataset.lyricLink);
    editLyrics(() => { currentLyric().progressionIds = ids; });
  });
  $("lyric-add").addEventListener("click", () => editLyrics((sections) => {
    const item = { id: Music.id(), name: `Verse ${sections.length + 1}`, text: "", progressionIds: [selectedId] };
    sections.push(item);
    selectedLyricId = item.id;
  }));
  $("lyric-copy").addEventListener("click", () => editLyrics((sections) => {
    const item = { ...currentLyric(), id: Music.id(), name: `${currentLyric().name.slice(0, 55)} copy`, progressionIds: [...currentLyric().progressionIds] };
    sections.splice(sections.findIndex((section) => section.id === selectedLyricId) + 1, 0, item);
    selectedLyricId = item.id;
  }));
  for (const [id, offset] of [["lyric-up", -1], ["lyric-down", 1]]) {
    $(id).addEventListener("click", () => editLyrics((sections) => {
      const index = sections.findIndex((item) => item.id === selectedLyricId);
      [sections[index], sections[index + offset]] = [sections[index + offset], sections[index]];
    }));
  }
  $("lyric-delete").addEventListener("click", () => {
    const id = selectedLyricId;
    confirm("Delete this lyric section?", "Only this section's words and links are removed. Back up important lyrics with Save file first. Arrangement Undo does not restore lyric-section edits.", "Delete section",
      () => editLyrics((sections) => { sections.splice(sections.findIndex((item) => item.id === id), 1); }));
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
  $("stop-button").addEventListener("click", () => { transport.stop(); stopPractice(); stopVocals(); });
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
      if (recordingLocked()) return;
      stopPractice();
      stopVocals();
      const focus = captureFocus();
      selectedId = button.dataset.select;
      render();
      restoreFocus(focus);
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
      if (recordingLocked()) return;
      stopPractice();
      stopVocals();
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
  $("key-select").addEventListener("change", (event) => {
    const key = event.target.value;
    edit(() => { selected().key = key; }, "Key guide changed. Existing chords and melody notes are unchanged.");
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
    renderMixWarning();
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
    phrasePlayer.setVolume(state.volume);
    audition.setVolume(state.volume);
    vocalPlayer.setVolume(state.volume);
    persist();
    renderMixWarning();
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
  function travelHistory(direction) {
    if (recordingLocked()) return;
    const result = history[direction](state, selectedId);
    if (!result) return;
    transport.stop();
    stopPractice();
    stopVocals();
    state = result.state;
    selectedId = result.selectedId;
    persist();
    render();
    notify(direction === "undo" ? "Last progression edit undone." : "Progression edit restored.");
  }
  $("undo-button").addEventListener("click", () => travelHistory("undo"));
  $("redo-button").addEventListener("click", () => travelHistory("redo"));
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
    if (recordingLocked()) return;
    stopPractice();
    stopVocals();
    const section = state.progressions.find((item) => item.id === editingProgressionId);
    void transport.preview(chordDraft, section.instrument, state.volume);
  });
  $("apply-chord").addEventListener("click", () => {
    $("chord-dialog").close();
    edit(() => {
      const section = state.progressions.find((item) => item.id === editingProgressionId);
      if (!Music.inKey(chordDraft, section.key)) throw new Error(`Choose a chord whose notes belong to ${Music.KEYS[section.key].label}.`);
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

  $("export-button").addEventListener("click", async () => {
    if (recordingLocked()) return;
    try {
      const sessionId = library.activeId;
      const session = Music.validateSession(state);
      let saved;
      try { saved = await takeStore.list(sessionId); }
      catch (error) {
        showError(error, `Could not read vocal recordings for backup: ${error.message}`);
        confirm("Save the arrangement without recordings?", "Recording storage is unavailable. This export would contain chords, melody, lyrics and notes, but NO vocal takes. Download any unsaved voices separately. Cancel to leave everything unchanged.", "Save arrangement only", () => {
          downloadBlob(new Blob([JSON.stringify(session, null, 2)], { type: "application/json" }), "chordroom-arrangement-only.json");
        });
        return;
      }
      const takes = [...saved.filter((take) => !pendingTakes.has(take.id)), ...Array.from(pendingTakes.values()).filter((take) => take.sessionId === sessionId)];
      const payload = takes.length ? { type: "chordroom-backup", version: 1, session, takes: await Promise.all(takes.map(Vocals.encodeTake)) } : session;
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const filename = session.name.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
      downloadBlob(blob, `${filename || "chordroom-session"}.json`);
      notify(takes.length ? "Song and vocal takes exported together. Check your downloads." : "Session file ready. Check your downloads.");
    } catch (error) {
      showError(error, `Could not export this session: ${error.message}`);
    }
  });
  $("import-button").addEventListener("click", () => $("import-file").click());
  async function importSession(file) {
    try {
      const payload = JSON.parse(await file.text());
      const backup = payload?.type === "chordroom-backup";
      if (backup && (payload.version !== 1 || !Array.isArray(payload.takes))) throw new Error("Unsupported recording backup.");
      const imported = Music.validateSession(backup ? payload.session : payload);
      const entry = { id: Music.id(), session: imported };
      const takes = backup ? payload.takes.map((take) => Vocals.decodeTake(take, entry.id, Music.id())) : [];
      if (takes.length && !store.enabled) throw new Error("Local storage is protected. Keep this backup; restore access to your library before importing recordings.");
      confirm("Open this session?", store.enabled
        ? "This adds a separate session to your library. Your current session stays saved."
        : "Local saving is paused. This opens the file for preview only; stored data will not be overwritten. Use Save file first to keep any unsaved edits.",
      "Open session", () => { void (async () => {
        if (!store.enabled) {
          transport.stop();
          state = imported;
          selectedId = state.progressions[0].id;
          melodyProgressionId = null;
          history.clear();
          taps.length = 0;
          transport.setVolume(state.volume);
          render();
          notify("File opened for preview. Local saving is still paused.");
          return;
        }
        if (recordingLocked()) return;
        if (takes.length) await takeStore.putAll(takes);
        if (changeSession((current) => ({
          ...current, activeId: entry.id, sessions: [...current.sessions, entry],
        }))) notify("Session added to your library. Welcome back.");
        else if (takes.length) await Promise.all(takes.map((take) => takeStore.remove(take.id)));
      })().catch((error) => showError(error, `Could not import recordings: ${error.message}`));
      });
    } catch (error) {
      showError(error, `Could not open this session: ${error.message}`);
    }
  }
  $("import-file").addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 1_000_000) {
      confirm("Read this large session file?", `This file is ${(file.size / 1_000_000).toFixed(1)} MB. Reading a large file can take time and memory, especially on a phone. Your open song will not change until you confirm the imported session.`, "Read file", () => void importSession(file));
    } else void importSession(file);
  });
  document.addEventListener("keydown", (event) => {
    if (event.repeat || event.defaultPrevented || document.querySelector("dialog[open]")) return;
    if (event.key === "Escape") {
      transport.stop();
      stopPractice();
      stopVocals();
      return;
    }
    if (event.target.closest("input, select, textarea, button, summary, a, [contenteditable='true']")) return;
    if (event.code === "Space" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      togglePlayback();
    }
  });
  window.addEventListener("pagehide", () => { transport.stop(); stopPractice(); stopVocals(); });
  window.addEventListener("beforeunload", (event) => {
    if (!unsaved && !recordingBusy && !pendingTakes.size) return;
    event.preventDefault();
    event.returnValue = "";
  });

  let initialView = "music";
  $("arrangement").open = !matchMedia("(max-width: 650px)").matches;
  try {
    initialView = sessionStorage.getItem("chordroom.workspace") ||
      ({ melody: "melody", lyrics: "words", notes: "words", vocals: "words" }[sessionStorage.getItem("chordroom.view")] ?? "music");
  }
  catch (error) { console.warn("Chordroom: could not restore the editing view:", error); }
  if (!["music", "melody", "words", "expanded"].includes(initialView)) initialView = "music";
  setView(initialView);
  render();
  if (startupError) {
    saveStatus(false);
    $("error-message").textContent = startupError;
    $("error-banner").hidden = false;
  } else persist();
  $("startup-notice").hidden = true;
})();

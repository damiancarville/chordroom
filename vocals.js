(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChordVocals = api;
})(globalThis, function () {
  "use strict";

  function signature(session, section) {
    return JSON.stringify([session.tempo, session.meter, section.chords.map(({ root, quality, bars }) => [root, quality, bars])]);
  }

  function wav(buffer) {
    const channels = buffer.numberOfChannels;
    const bytes = new ArrayBuffer(44 + buffer.length * channels * 2);
    const view = new DataView(bytes);
    const text = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
    text(0, "RIFF"); view.setUint32(4, bytes.byteLength - 8, true); text(8, "WAVE");
    text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, channels, true); view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, bytes.byteLength - 44, true);
    const samples = Array.from({ length: channels }, (_, index) => buffer.getChannelData(index));
    for (let frame = 0; frame < buffer.length; frame += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        const sample = Math.max(-1, Math.min(1, samples[channel][frame]));
        if (!Number.isFinite(sample)) throw new Error("The recorded audio contains invalid samples.");
        view.setInt16(44 + (frame * channels + channel) * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      }
    }
    return new Blob([bytes], { type: "audio/wav" });
  }

  class TakeStore {
    async open() {
      if (!globalThis.indexedDB) throw new Error("This browser cannot save recordings. Use an updated browser at the published HTTPS address.");
      return new Promise((resolve, reject) => {
        const request = indexedDB.open("chordroom.audio.v1", 1);
        let blocked = false;
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore("takes", { keyPath: "id" });
          store.createIndex("sessionId", "sessionId");
        };
        request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
        request.onerror = () => reject(request.error);
        request.onblocked = () => { blocked = true; reject(new Error("Close other Chordroom windows to open recording storage.")); };
      });
    }

    async transaction(mode, action) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("takes", mode);
        let result;
        try { result = action(tx.objectStore("takes")); }
        catch (error) { db.close(); reject(error); return; }
        tx.oncomplete = () => { db.close(); resolve(result?.result); };
        tx.onabort = tx.onerror = () => { db.close(); reject(tx.error || new Error("Recording storage failed.")); };
      });
    }

    list(sessionId) { return this.transaction("readonly", (store) => store.index("sessionId").getAll(sessionId)); }
    put(take) { return this.transaction("readwrite", (store) => store.put(take)); }
    putAll(takes) { return this.transaction("readwrite", (store) => { takes.forEach((take) => store.put(take)); }); }
    remove(id) { return this.transaction("readwrite", (store) => store.delete(id)); }
  }

  class Recorder {
    constructor() { this.active = false; this.generation = 0; }

    async start(ready) {
      if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) throw new Error("Microphone recording is unavailable here. Open the published HTTPS app and allow microphone access.");
      const generation = ++this.generation;
      this.active = true;
      const cancelled = new Promise((resolve) => { this.cancelStart = () => resolve(null); });
      try {
        const context = await Promise.race([ready(), cancelled]);
        if (!context || generation !== this.generation) return false;
        const permission = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false }).then((stream) => {
          if (generation !== this.generation) { stream.getTracks().forEach((track) => track.stop()); return null; }
          return stream;
        });
        const stream = await Promise.race([permission, cancelled]);
        if (!stream) return false;
        this.stream = stream;
        const mimeType = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type));
        this.media = new MediaRecorder(stream, mimeType ? { mimeType } : {});
        const chunks = [];
        let failure = null;
        this.finished = new Promise((resolve, reject) => {
          this.media.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
          this.media.onerror = (event) => { failure = event.error || new Error("The microphone recording failed."); };
          this.media.onstop = () => {
            this.active = false;
            stream.getTracks().forEach((track) => track.stop());
            const blob = new Blob(chunks, { type: this.media.mimeType });
            if (failure || !blob.size) reject(failure || new Error("No microphone audio was recorded."));
            else resolve(blob);
          };
        });
        // Attach a handler immediately; permission and audio startup can finish on separate turns.
        this.finished.catch((error) => console.error("Chordroom recording:", error));
        await new Promise((resolve, reject) => {
          this.media.addEventListener("start", () => { this.startedAt = context.currentTime; resolve(); }, { once: true });
          this.media.addEventListener("error", () => reject(new Error("Could not start recording.")), { once: true });
          this.media.start(500);
        });
        stream.getAudioTracks().forEach((track) => { track.onended = () => this.stop(); });
        return true;
      } catch (error) {
        this.active = false;
        this.stream?.getTracks().forEach((track) => track.stop());
        throw error;
      }
    }

    stop() {
      ++this.generation;
      this.cancelStart?.();
      if (this.media?.state === "recording") this.media.stop();
      else if (!this.media || this.media.state === "inactive") this.active = false;
    }
  }

  function encodeTake(take) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => {
        const { blob, sessionId, ...metadata } = take;
        resolve({ ...metadata, audio: reader.result });
      };
      reader.readAsDataURL(take.blob);
    });
  }

  function decodeTake(input, sessionId, id) {
    if (!input || typeof input.name !== "string" || input.name.length > 120 ||
        typeof input.progressionId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.progressionId) ||
        typeof input.signature !== "string" || !Number.isFinite(input.offset) || input.offset < 0 ||
        !Number.isFinite(input.duration) || input.duration <= 0 ||
        typeof input.audio !== "string" || !/^data:audio\/wav;base64,[A-Za-z0-9+/]+={0,2}$/.test(input.audio)) {
      throw new Error("This backup contains an invalid vocal take.");
    }
    const data = atob(input.audio.split(",")[1]);
    const bytes = Uint8Array.from(data, (character) => character.charCodeAt(0));
    if (bytes.length < 44 || data.slice(0, 4) !== "RIFF" || data.slice(8, 12) !== "WAVE" ||
        data.slice(12, 16) !== "fmt " || data.slice(36, 40) !== "data") throw new Error("This backup does not contain portable WAV audio.");
    const header = new DataView(bytes.buffer);
    const channels = header.getUint16(22, true);
    const rate = header.getUint32(24, true);
    if (header.getUint32(4, true) !== bytes.length - 8 || header.getUint32(16, true) !== 16 ||
        header.getUint16(20, true) !== 1 || channels < 1 || channels > 32 || rate < 8000 || rate > 192000 ||
        header.getUint16(34, true) !== 16 || header.getUint16(32, true) !== channels * 2 ||
        header.getUint32(28, true) !== rate * channels * 2 || header.getUint32(40, true) !== bytes.length - 44 ||
        (bytes.length - 44) % (channels * 2) !== 0 ||
        input.offset + input.duration > (bytes.length - 44) / (rate * channels * 2) + 0.001) {
      throw new Error("This backup contains damaged WAV audio or invalid recording timing.");
    }
    return { id, sessionId, name: input.name, progressionId: input.progressionId, signature: input.signature,
      offset: input.offset, duration: input.duration, blob: new Blob([bytes], { type: "audio/wav" }) };
  }

  return { signature, wav, TakeStore, Recorder, encodeTake, decodeTake };
});

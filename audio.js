(function (root, factory) {
  const music = typeof module === "object" && module.exports ? require("./music.js") : root.ChordMusic;
  const audio = factory(music);
  if (typeof module === "object" && module.exports) module.exports = audio;
  else root.ChordAudio = audio;
})(globalThis, function (Music) {
  "use strict";

  function playGuitar(context, destination, midi, time, duration, velocity) {
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const period = context.sampleRate / frequency;
    const length = Math.floor(period - 0.5);
    const fraction = period - length - 0.5;
    // Compensate for the damping filter's half-sample delay, including fractional tuning.
    const allpass = (1 - fraction) / (1 + fraction);
    const string = new Float64Array(length);
    const noise = Float64Array.from({ length }, () => Math.random() * 2 - 1);
    const pickPosition = 0.22;
    const pickOffset = Math.max(1, Math.round(length * pickPosition));
    let mean = 0;
    for (let index = 0; index < length; index += 1) {
      const position = index / length;
      const displacement = position < pickPosition
        ? 2 * position / pickPosition - 1 : 2 * (1 - position) / (1 - pickPosition) - 1;
      string[index] = displacement * 0.45 + (noise[index] - noise[(index + pickOffset) % length]) * 0.35;
      mean += string[index] / length;
    }
    for (let index = 0; index < length; index += 1) string[index] -= mean;
    const seconds = Math.max(duration, 0.06);
    const buffer = context.createBuffer(1, Math.ceil((seconds + 0.055) * context.sampleRate), context.sampleRate);
    const samples = buffer.getChannelData(0);
    const decay = 2.3 - Math.min(1, Math.max(0, (midi - 40) / 43)) * 0.8;
    const damping = Math.exp(-3 / (frequency * decay));
    let position = 0;
    let previous = 0;
    let previousInput = 0;
    let previousOutput = 0;
    for (let index = 0; index < samples.length; index += 1) {
      const value = string[position];
      const filtered = (value + previous) * 0.5;
      const delayed = allpass * filtered + previousInput - allpass * previousOutput;
      samples[index] = value;
      string[position] = delayed * damping;
      previous = value;
      previousInput = filtered;
      previousOutput = delayed;
      if (++position === length) position = 0;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    const body = context.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 190;
    body.Q.value = 0.8;
    body.gain.value = 2.5;
    const gain = context.createGain();
    const peak = velocity * 0.24;
    const end = time + seconds;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.0015);
    gain.gain.setValueAtTime(peak, end);
    gain.gain.linearRampToValueAtTime(0, end + 0.045);
    source.connect(body);
    body.connect(gain);
    gain.connect(destination);
    let onEnd = () => {};
    source.onended = () => {
      source.disconnect();
      body.disconnect();
      gain.disconnect();
      onEnd();
    };
    source.start(time);
    source.stop(end + 0.05);
    return {
      set onended(callback) { onEnd = callback; },
      stop(when, immediately = false) {
        if (!immediately) {
          gain.gain.cancelScheduledValues(when);
          gain.gain.setValueAtTime(peak, when);
          gain.gain.linearRampToValueAtTime(0, when + 0.02);
        }
        source.stop(when + (immediately ? 0 : 0.025));
      },
    };
  }

  function playNote(context, destination, midi, instrument, time, duration, velocity = 1) {
    if (instrument === "guitar") return playGuitar(context, destination, midi, time, duration, velocity);
    const gain = context.createGain();
    gain.connect(destination);
    gain.gain.setValueAtTime(1, time);
    const sources = [];
    const amplitudes = instrument === "bass" ? [1, 0.3, 0.1, 0.035] : [1, 0.38, 0.17, 0.09, 0.045, 0.022];
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const end = time + Math.max(duration, 0.06);
    let remaining = amplitudes.length;
    let onEnd = () => {};
    for (let index = 0; index < amplitudes.length; index += 1) {
      const harmonic = index + 1;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      // Piano strings have slightly stretched overtones.
      const stretch = instrument === "piano" ? Math.sqrt(1 + 0.00012 * harmonic * harmonic) : 1;
      oscillator.frequency.setValueAtTime(frequency * harmonic * stretch, time);
      const peak = amplitudes[index] * velocity * (instrument === "bass" ? 0.2 : 0.095);
      const decay = (instrument === "piano" ? 2.8 : 2.1) / harmonic;
      envelope.gain.setValueAtTime(0, time);
      envelope.gain.linearRampToValueAtTime(peak, time + 0.005);
      envelope.gain.exponentialRampToValueAtTime(Math.max(0.00001, peak * Math.exp(-duration / decay)), end);
      envelope.gain.linearRampToValueAtTime(0, end + 0.045);
      oscillator.connect(envelope);
      envelope.connect(gain);
      oscillator.onended = () => {
        oscillator.disconnect();
        envelope.disconnect();
        remaining -= 1;
        if (remaining === 0) {
          gain.disconnect();
          onEnd();
        }
      };
      oscillator.start(time);
      oscillator.stop(end + 0.05);
      sources.push(oscillator);
    }
    return {
      set onended(callback) { onEnd = callback; },
      stop(when, immediately = false) {
        if (immediately) {
          sources.forEach((source) => source.stop(when));
          return;
        }
        gain.gain.cancelScheduledValues(when);
        gain.gain.setValueAtTime(1, when);
        gain.gain.linearRampToValueAtTime(0, when + 0.02);
        sources.forEach((source) => source.stop(when + 0.025));
      },
    };
  }

  const noiseBuffers = new WeakMap();

  function playDrum(context, destination, sound, time, velocity = 1) {
    const gain = context.createGain();
    const duration = sound === "kick" ? 0.28 : sound === "snare" ? 0.16 : 0.055;
    let source;
    let filter;
    if (sound === "kick") {
      source = context.createOscillator();
      source.frequency.setValueAtTime(135, time);
      source.frequency.exponentialRampToValueAtTime(45, time + 0.12);
      source.connect(gain);
    } else {
      if (!noiseBuffers.has(context)) {
        const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
        const samples = buffer.getChannelData(0);
        for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1;
        noiseBuffers.set(context, buffer);
      }
      source = context.createBufferSource();
      source.buffer = noiseBuffers.get(context);
      filter = context.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = sound === "snare" ? 1100 : 6500;
      source.connect(filter);
      filter.connect(gain);
    }
    gain.connect(destination);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(velocity * (sound === "kick" ? 0.5 : sound === "snare" ? 0.24 : 0.1), time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.00001, time + duration);
    gain.gain.linearRampToValueAtTime(0, time + duration + 0.01);
    let onEnd = () => {};
    source.onended = () => {
      source.disconnect();
      if (filter) filter.disconnect();
      gain.disconnect();
      onEnd();
    };
    source.start(time);
    source.stop(time + duration + 0.015);
    return {
      set onended(callback) { onEnd = callback; },
      stop(when, immediately = false) {
        if (!immediately) {
          gain.gain.cancelScheduledValues(when);
          gain.gain.setTargetAtTime(0, when, 0.005);
        }
        source.stop(when + (immediately ? 0 : 0.025));
      },
    };
  }

  class Transport {
    constructor({ onBeat = () => {}, onTime = () => {}, onState = () => {}, onError = () => {}, contextFactory, audioSessionType = () => "playback", clock = globalThis } = {}) {
      this.onBeat = onBeat;
      this.onTime = onTime;
      this.onState = onState;
      this.onError = onError;
      this.audioSessionType = audioSessionType;
      this.contextFactory = contextFactory || (() => {
        const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AudioContext) throw new Error("Audio is not available in this preview. Your session is still saved.");
        return new AudioContext();
      });
      this.clock = clock;
      this.status = "stopped";
      this.context = null;
      this.voices = new Set();
      this.pending = [];
      this.generation = 0;
      this.previewGeneration = 0;
      this.timer = null;
      this.currentCursor = null;
      this.session = null;
      this.elapsed = 0;
      this.startedAt = null;
    }

    async ready() {
      const audioSession = globalThis.navigator?.audioSession;
      if (audioSession && audioSession.type !== this.audioSessionType()) {
        // Declare music playback before opening/resuming iOS audio, within the user's tap.
        audioSession.type = this.audioSessionType();
      }
      if (!this.context) {
        this.context = this.contextFactory();
        const compressor = this.context.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.knee.value = 20;
        compressor.ratio.value = 4;
        this.master = this.context.createGain();
        this.master.gain.value = this.volume ?? 0.65;
        this.master.connect(compressor);
        compressor.connect(this.context.destination);
        this.context.onstatechange = () => {
          if (this.status === "playing" && this.context.state !== "running") {
            this.pause();
            this.onError(new Error("Audio was interrupted. Press Play to resume."));
          }
        };
      }
      if (this.context.state !== "running") {
        let timeout;
        try {
          await Promise.race([
            this.context.resume(),
            new Promise((resolve, reject) => {
              timeout = globalThis.setTimeout(() => reject(new Error("Audio took too long to start. Keep the app open and tap Play or Test sound again.")), 8000);
            }),
          ]);
        } finally {
          globalThis.clearTimeout(timeout);
        }
      }
      if (this.context.state !== "running") throw new Error("Audio could not start. Press Play again to enable sound.");
    }

    changeState(status) {
      this.status = status;
      this.onState(status);
    }

    getElapsedSeconds() {
      if (this.startedAt === null) return this.elapsed;
      const audibleUntil = Math.min(this.context.currentTime, this.endAt ?? this.nextTime);
      return this.elapsed + Math.max(0, audibleUntil - this.startedAt);
    }

    async play(input, startProgression = 0, { countIn = false, onStart = () => {} } = {}) {
      const session = Music.validateSession(input);
      const resumeCursor = this.status === "paused" ? this.currentCursor : null;
      if (this.status !== "paused") {
        this.elapsed = 0;
        this.currentCursor = null;
      }
      this.startedAt = null;
      const generation = ++this.generation;
      ++this.previewGeneration;
      this.changeState("loading");
      try {
        if (!Number.isInteger(startProgression) || !session.progressions[startProgression]) {
          throw new Error("Choose an existing progression to start playback.");
        }
        await this.ready();
        if (generation !== this.generation) return;
        this.clearTimer();
        this.stopVoices();
        this.session = session;
        this.setVolume(session.volume);
        this.cursor = resumeCursor ? { ...resumeCursor } : { ...Music.firstCursor(), progression: startProgression };
        this.pending = [];
        this.nextCycleSession = null;
        this.scheduledCycle = -1;
        this.endAt = null;
        this.nextTime = this.context.currentTime + 0.06;
        if (countIn) {
          const meter = Music.METERS[session.meter];
          for (let step = 0; step < meter.steps; step += 1) {
            this.click(this.nextTime + step * Music.stepSeconds(session), step % meter.subdivision === 0, step === 0);
          }
          this.nextTime += Music.barSeconds(session);
        }
        this.startedAt = this.nextTime;
        onStart(this.nextTime);
        this.forceChord = true;
        this.changeState("playing");
        this.pump();
        if (this.status === "playing") this.timer = this.clock.setInterval(() => this.pump(), 25);
      } catch (error) {
        if (generation !== this.generation) return;
        this.stop();
        this.onError(error);
      }
    }

    pump() {
      if (this.status !== "playing") return;
      try {
        const now = this.context.currentTime;
        this.onTime(this.getElapsedSeconds());
        // A throttled/sleeping tab must not burst a backlog of notes on return.
        if (this.nextTime < now - 0.3 && this.cursor !== null) {
          this.pause();
          this.onError(new Error("Playback paused because this window was inactive. Press Play to continue."));
          return;
        }
        while (this.pending.length && this.pending[0].time <= now) {
          const event = this.pending.shift();
          this.currentCursor = event.cursor;
          this.onBeat(event.cursor);
        }
        if (this.endAt !== null && now >= this.endAt) {
          this.elapsed = this.getElapsedSeconds();
          this.startedAt = null;
          this.clearTimer();
          this.stopVoices();
          this.changeState("finished");
          return;
        }
        while (this.cursor && this.nextTime < now + 0.12) {
          const cursor = { ...this.cursor };
          if (cursor.cycle !== this.scheduledCycle) {
            if (this.nextCycleSession) {
              this.session = this.nextCycleSession;
              this.nextCycleSession = null;
            }
            this.scheduledCycle = cursor.cycle;
          }
          const voices = this.schedule(cursor, this.nextTime, this.forceChord);
          this.forceChord = false;
          this.pending.push({ time: this.nextTime, cursor, voices });
          this.nextTime += Music.stepSeconds(this.session);
          this.cursor = Music.advanceCursor(this.session, cursor);
          if (this.cursor === null) this.endAt = this.nextTime;
        }
      } catch (error) {
        this.stop();
        this.onError(error);
      }
    }

    schedule(cursor, time, forceChord) {
      const section = this.session.progressions[cursor.progression];
      const chord = section.chords[cursor.chord];
      const meter = Music.METERS[this.session.meter];
      const step = Music.stepSeconds(this.session);
      const isBeat = cursor.step % meter.subdivision === 0;
      const voices = [];
      const scheduleChords = (instrument, pattern, part) => {
        if (!part.enabled || part.volume === 0) return;
        const notes = Music.notes(chord, instrument);
        if (pattern === "arpeggio") {
          const offset = (cursor.bar * meter.steps + cursor.step) % notes.length;
          voices.push(this.addNote(notes[offset], instrument, time, step * 1.8, 0.95 * part.volume));
        } else if (forceChord || (pattern === "hold" ? cursor.step === 0 : isBeat)) {
          const duration = pattern === "hold" ? Music.barSeconds(this.session) : step * meter.subdivision;
          notes.forEach((note, index) => {
            voices.push(this.addNote(note, instrument, time + index * (instrument === "guitar" ? 0.013 : 0.002),
              duration * 0.94, (cursor.step === 0 ? 0.9 : 0.72) * part.volume));
          });
        }
      };
      scheduleChords(section.instrument, section.pattern, section.band.chords);
      scheduleChords(section.instrument === "guitar" ? "piano" : "guitar", section.band.harmony.pattern, section.band.harmony);
      const bass = section.band.bass;
      if (bass.enabled && bass.volume > 0 && (forceChord || (bass.pattern === "roots" ? cursor.step === 0 : isBeat))) {
        const fifth = bass.pattern === "fifths" && Math.floor(cursor.step / meter.subdivision) % 2 === 1;
        const note = Music.notes(chord, "bass")[0] + (fifth ? Music.QUALITIES[chord.quality].intervals[2] : 0);
        const duration = bass.pattern === "roots" ? Music.barSeconds(this.session) : step * meter.subdivision;
        voices.push(this.addNote(note, "bass", time, duration * 0.88, bass.volume));
      }
      const drums = section.band.drums;
      if (drums.enabled && drums.volume > 0) {
        Music.drumHits(drums.pattern, this.session.meter, cursor.step, drums.grid).forEach((hit) => {
          voices.push(this.addDrum(hit.sound, time + hit.offset * step, hit.velocity * drums.volume));
        });
      }
      const melodyNote = chord.melody[cursor.bar]?.[cursor.step] ?? null;
      if (section.melody.enabled && section.melody.volume > 0 && melodyNote !== null) {
        voices.push(this.addNote(melodyNote, "piano", time, step * 0.9, section.melody.volume));
      }
      if (this.session.metronome) voices.push(this.click(time, isBeat, cursor.step === 0));
      return voices;
    }

    addNote(midi, instrument, time, duration, velocity) {
      const voice = playNote(this.context, this.master, midi, instrument, time, duration, velocity);
      this.voices.add(voice);
      voice.onended = () => this.voices.delete(voice);
      return voice;
    }

    addDrum(sound, time, velocity) {
      const voice = playDrum(this.context, this.master, sound, time, velocity);
      this.voices.add(voice);
      voice.onended = () => this.voices.delete(voice);
      return voice;
    }

    click(time, isBeat, isFirst) {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.frequency.value = isFirst ? 1400 : isBeat ? 1000 : 700;
      gain.gain.setValueAtTime(isFirst ? 0.12 : isBeat ? 0.08 : 0.045, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
      oscillator.connect(gain);
      gain.connect(this.master);
      const voice = { stop: (when) => oscillator.stop(when) };
      this.voices.add(voice);
      oscillator.onended = () => {
        this.voices.delete(voice);
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(time);
      oscillator.stop(time + 0.04);
      return voice;
    }

    async preview(chord, instrument, volume) {
      const request = ++this.previewGeneration;
      try {
        await this.ready();
        if (request !== this.previewGeneration) return false;
        if (this.status !== "playing") this.stopVoices();
        this.setVolume(volume);
        Music.notes(chord, instrument).forEach((note, index) => {
          this.addNote(note, instrument, this.context.currentTime + 0.025 + index * (instrument === "guitar" ? 0.013 : 0.002), 1.7, 0.85);
        });
        return true;
      } catch (error) {
        if (request === this.previewGeneration) this.onError(error);
        return false;
      }
    }

    queueSession(input) {
      const next = Music.validateSession(input);
      if (!this.session || next.meter !== this.session.meter ||
          next.progressions.length !== 1 || this.session.progressions.length !== 1 ||
          next.progressions[0].chords.length !== this.session.progressions[0].chords.length ||
          next.progressions[0].chords.some((chord, index) => chord.bars !== this.session.progressions[0].chords[index].bars)) {
        throw new Error("Restart the phrase after changing its arrangement.");
      }
      this.nextCycleSession = next;
      if (this.status === "playing") {
        const now = this.context.currentTime;
        const audible = this.pending.findLast((event) => event.time <= now)?.cursor ?? this.currentCursor;
        const cycle = audible?.cycle ?? 0;
        const boundary = this.pending.find((event) => event.time > now && event.cursor.cycle > cycle);
        if (boundary) {
          this.pending.filter((event) => event.time >= boundary.time).forEach((event) => {
            event.voices.forEach((voice) => { voice.stop(now, true); this.voices.delete(voice); });
          });
          this.pending = this.pending.filter((event) => event.time < boundary.time);
          this.cursor = { ...boundary.cursor };
          this.nextTime = boundary.time;
          this.scheduledCycle = cycle;
          this.endAt = null;
        }
      }
    }

    async audition(note, chord, volume) {
      const request = ++this.previewGeneration;
      try {
        await this.ready();
        if (request !== this.previewGeneration) return false;
        this.stopVoices();
        this.setVolume(volume);
        const time = this.context.currentTime + 0.025;
        if (chord) Music.notes(chord, "piano").forEach((midi) => this.addNote(midi, "piano", time, 0.75, 0.3));
        if (note !== null) this.addNote(note, "piano", time, 0.7, 0.8);
        return true;
      } catch (error) {
        if (request === this.previewGeneration) this.onError(error);
        return false;
      }
    }

    pause() {
      this.elapsed = this.getElapsedSeconds();
      this.startedAt = null;
      ++this.generation;
      ++this.previewGeneration;
      if (this.context) {
        while (this.pending.length && this.pending[0].time <= this.context.currentTime) {
          this.currentCursor = this.pending.shift().cursor;
        }
      }
      // Pause can arrive before the first audible count at the selected start point.
      if (!this.currentCursor && this.pending.length) this.currentCursor = { ...this.pending[0].cursor };
      this.clearTimer();
      this.stopVoices();
      this.pending = [];
      this.changeState("paused");
    }

    stop() {
      this.elapsed = 0;
      this.startedAt = null;
      ++this.generation;
      ++this.previewGeneration;
      this.clearTimer();
      this.stopVoices();
      this.pending = [];
      this.currentCursor = null;
      this.changeState("stopped");
    }

    clearTimer() {
      if (this.timer !== null) this.clock.clearInterval(this.timer);
      this.timer = null;
    }

    stopVoices() {
      if (!this.context) return;
      this.voices.forEach((voice) => voice.stop(this.context.currentTime));
      this.voices.clear();
    }

    setTempo(tempo) {
      if (this.session) this.session.tempo = tempo;
    }

    setMetronome(enabled) {
      if (this.session) this.session.metronome = enabled;
    }

    setContinuous(enabled) {
      if (!this.session) return;
      this.session.continuous = enabled;
      if (this.status !== "playing") return;
      const now = this.context.currentTime;
      const audibleCursor = this.pending.findLast((event) => event.time <= now)?.cursor ?? this.currentCursor;
      const cycle = audibleCursor?.cycle ?? 0;
      if (enabled && this.cursor === null) {
        this.cursor = { ...Music.firstCursor(), cycle: cycle + 1 };
        this.endAt = null;
      } else if (!enabled) {
        // The next pass may already be queued, but must not sound after looping is turned off.
        const boundary = this.pending.find((event) => event.cursor.cycle > cycle);
        if (boundary) {
          this.pending.filter((event) => event.cursor.cycle > cycle).forEach((event) => {
            event.voices.forEach((voice) => {
              voice.stop(now, true);
              this.voices.delete(voice);
            });
          });
          this.pending = this.pending.filter((event) => event.cursor.cycle <= cycle);
          this.cursor = null;
          this.nextTime = boundary.time;
          this.endAt = boundary.time;
        } else if (this.cursor?.cycle > cycle) {
          this.cursor = null;
          this.endAt = this.nextTime;
        }
      }
    }

    setVolume(volume) {
      this.volume = volume;
      if (this.master) this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.02);
    }
  }

  return { Transport, playNote, playDrum };
});

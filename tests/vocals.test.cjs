const { test } = require("node:test");
const assert = require("node:assert/strict");
const Vocals = require("../vocals.js");
const Music = require("../music.js");

test("portable vocal audio uses interleaved PCM WAV with clipped finite samples", async () => {
  const buffer = { numberOfChannels: 2, length: 3, sampleRate: 48000,
    getChannelData: (channel) => channel ? new Float32Array([1, 0, -2]) : new Float32Array([-1, 0.5, 2]) };
  const blob = Vocals.wav(buffer);
  const bytes = await blob.arrayBuffer();
  const view = new DataView(bytes);
  assert.equal(blob.type, "audio/wav");
  assert.equal(Buffer.from(bytes).subarray(0, 4).toString(), "RIFF");
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint32(40, true), 12);
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => view.getInt16(44 + index * 2, true)), [-32768, 32767, 16384, 0, 32767, -32768]);
});

test("vocal backups copy audio to a new song identity and reject malformed recordings", async () => {
  const wav = Vocals.wav({ numberOfChannels: 1, length: 44100 * 3, sampleRate: 44100, getChannelData: () => new Float32Array(44100 * 3) });
  const input = { name: "Verse take", progressionId: "verse", signature: "[120]", offset: 2, duration: 1,
    audio: `data:audio/wav;base64,${Buffer.from(await wav.arrayBuffer()).toString("base64")}` };
  const take = Vocals.decodeTake(input, "new-song", "new-take");
  assert.equal(take.sessionId, "new-song");
  assert.equal(take.id, "new-take");
  assert.deepEqual(Buffer.from(await take.blob.arrayBuffer()), Buffer.from(await wav.arrayBuffer()));
  assert.throws(() => Vocals.decodeTake({ ...input, offset: -1 }, "song", "take"));
  assert.throws(() => Vocals.decodeTake({ ...input, audio: "data:audio/wav;base64,SGVsbG8=" }, "song", "take"), /WAV/);
});

test("vocal alignment detects changed tempo, meter and chord order but permits level and instrument edits", () => {
  const song = Music.defaultSession();
  const section = song.progressions[0];
  const signature = Vocals.signature(song, section);
  section.band.chords.volume = 0.2;
  section.instrument = "piano";
  assert.equal(Vocals.signature(song, section), signature);
  song.tempo += 1;
  assert.notEqual(Vocals.signature(song, section), signature);
  song.tempo -= 1;
  section.chords.reverse();
  assert.notEqual(Vocals.signature(song, section), signature);
});

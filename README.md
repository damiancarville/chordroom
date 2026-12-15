# Chordroom

A local song sketchpad with guitar, piano, bass, drums, melody and lyrics.
No account, microphone, server, or internet connection is needed to use it.

## Open it

Double-click `index.html`, or use the in-app Browser preview. Press **Play session**
to start audio. Sound starts only after a click.

For an in-app preview that needs an HTTP origin to load the separate JavaScript
and stylesheet files, run:

```powershell
npm start
```

Open the printed `http://127.0.0.1:...` address in the in-app Browser. The server
uses only loopback, serves only the app's public assets, and disables caching.
Keep that process running while using this address. It uses an available port,
so a restarted server can have a new address with separate browser storage.
Export important sessions with **Save file** before changing addresses.
The startup message disappears and Play becomes available only when controls load.

For a quick start: choose **Band** at the top, click **Add full band**, then
**Play session**. Guitar, piano, bass and drums play together. **Pause** holds your
place; **Stop** returns to the beginning. Your earlier songs keep their original
sound until you enable extra parts.

## Use it on your iPhone

The published site is **https://damiancarville.github.io/chordroom/**.

1. Open that link in **Safari** while online.
2. Tap **Share**, then **Add to Home Screen**, then **Add**. If Safari offers
   **Open as Web App**, leave it on.
3. Open the new **Chordroom** icon while still online. Wait for **Ready for
   offline use** before disconnecting. Tap **Play session** to enable sound.

Keep the app visible and your screen unlocked during playback. iOS can interrupt
audio when you lock the phone or switch apps; uninterrupted background playback
is not supported. This is a Home Screen web app, not an App Store download.

The installed app can edit, play, save and open/export song files offline after
its initial download. Browser-managed storage can be cleared or evicted, so keep
file backups. Songs do not sync between the PC, Safari, the installed app, or
different site addresses. To transfer an idea, use **Save file** on the PC, move
the JSON file to your iPhone's **Files**, and use **Open** in Chordroom. Export
important Safari songs before installing too; do not assume storage is shared.
The public website contains the app, not your personal saved songs.

When an update is downloaded, the status message asks you to save your work and
close all Chordroom tabs and the Home Screen app. Reopen to use the update.
Updates do not reload a song in progress or delete saved songs.

### If your iPhone is silent

Open **No sound? Test audio**, then tap **Stop and test sound**. This sends a
short piano chord at 65% app volume regardless of the song's muted parts or
master level, without changing your saved settings. The status shows the audio
engine state and playback mode; it cannot confirm audible speaker output.

On browsers with the Audio Session API, Chordroom requests **playback** mode
before creating or resuming audio in your tap handler. This declares music
playback to iOS rather than leaving Web Audio in the browser's default mode;
it may pause other media. Browsers without that API retain normal Web Audio.
Errors starting audio appear in the app rather than being ignored.

If the test is silent, raise media volume during the test and check Control
Center's output selector for an unintended Bluetooth/AirPlay destination.
Older browsers may require Silent Mode off. Do not delete the app or clear
website data to troubleshoot; that could erase locally saved songs.
After an update downloads, close every Chordroom tab and the installed app,
then reopen. **Audio update 2** in the sound-help panel identifies this release.

## Make a progression

1. Click any chord and choose one that fits **C major**. The letters underneath
   show the notes in that chord. **Listen** previews it.
2. Choose **Guitar** or **Piano**, a playing style, and the number of bars per chord.
   The arrows reorder chords; the bin removes one. **Undo** restores the last edit.
3. Set the **tempo**, **time signature**, and how many times the progression plays.
   Add more progressions to build a simple arrangement.

### Layer your band

The **Guitar / Piano** switch chooses your main chord sound. **Playing style**
controls that part. In **Build your band**, turn on the other chord instrument,
bass, or drums. All enabled parts share the progression's chords, bar lengths,
repeat count, tempo and meter; they play simultaneously, not one after another.

- Each part has an on/off switch and its own level. **Add full band** enables all
  four; existing songs start with only the original main chord part enabled.
- The second chord instrument has its own playing style.
- Bass can play one root per bar, a root on each main beat, or alternate root and
  fifth. Diminished chords use their diminished fifth.
- Drums offer **Steady beat**, **Soft beat**, or **Driving beat**. Patterns adapt
  to 4/4, 3/4 and 6/8. Driving adds a quieter hi-hat between each displayed count.
- **Shape your drum beat** lets you place kick, snare and hi-hat independently.
  Click a step to toggle it, or focus it and press Space. Editing a preset copies
  it into **My beat grid** and enables drums. There are 16 steps in 4/4 and 12 in
  3/4 or 6/8 (sixteenth notes). One bar repeats throughout this progression.
  **Clear drum bar** clears the current meter's pattern; Undo restores edits.
  Each meter keeps its own grid, so changing time signature does not erase hits.
  Selecting a preset preserves your custom grid; choose **My beat grid** to return
  to it. Editing a preset's cells replaces that saved grid with a fresh copy.
  Grids are included in autosave and exported session files.
- Part settings belong to each progression, so a verse and chorus can have
  different arrangements. Editing parts or their levels stops playback, just
  like editing chords. The master volume remains adjustable during playback.

### Write a melody and lyrics

Use **Melody** at the top to jump to the note editor. Select a bar, then choose a
C-major note or a rest for each count. C4 is middle C; notes go up to C6.
**Use chord tones** fills that bar with a simple starting phrase.
Adding a note enables the melody automatically; **Play melody** mutes/unmutes it.
This is a single piano melody line, one note per count, not synthesized singing.

Melody notes follow their chord when you reorder chords and repeat along with
the progression. **Clear bar** clears just the selected bar. Undo restores melody
edits. Shortening a chord or changing meter keeps notes for temporarily hidden
bars/counts; those notes do not sound unless you restore that length/meter.
Deleting a chord removes its melody too; Undo can restore both.

Use **Lyrics** to write words for the selected progression. You can type while
listening without interrupting playback. The playback lyrics area shows the words
for the progression currently sounding, even if you are editing a different one.
Lyrics save as plain text, are not sung, and are not microphone recordings.
Progression Undo preserves later lyric edits in existing progressions; the text
box also supports normal text-editing undo.

### Stay in C major

The **key of C major** is the note family C, D, E, F, G, A, B. A **C major chord**
is just C, E, G played together. Other chords can belong to the same key.

| Chord | Notes |
| --- | --- |
| C | C, E, G |
| Dm | D, F, A |
| Em | E, G, B |
| F | F, A, C |
| G | G, B, D |
| Am | A, C, E |
| Bdim | B, D, F |

Start with **C - F - G - C** to hear C as home. **C - G - Am - F** also fits C major.
Bdim creates more tension and is optional, not something you need to use.

The picker starts with these seven chords. Expand **Try a richer sound** for
variations such as Cmaj7 or G7; only variations whose notes stay in C major are
enabled. Existing or imported chords outside C major are preserved and clearly
marked, not silently changed. Edit a marked card to bring it into the key.

Progressions play from top to bottom. A play count of **4** means four total plays,
not the first play plus four repeats. Playback stops after the last progression
unless **Loop session** is on. That switch loops the whole arrangement, preserving
each progression's play count.

- **Tempo:** 40-220 BPM. Tap tempo uses the average of your recent taps.
- **4/4 and 3/4:** BPM counts quarter notes.
- **6/8:** BPM counts dotted quarters: two main beats per bar, three subdivisions
  each. The beat lights and metronome show all six counts.
- **Let it ring:** one chord per bar, rearticulated for each additional bar.
- **Steady rhythm:** one chord per main beat.
- **One note at a time:** an arpeggio, one note per displayed count.
- **Pause** resumes from the current count; **Stop** returns to the beginning.
- The **Session timer** counts actual playing time from 0:00, including repeated
  session passes. It freezes on Pause, resumes with playback, and resets on Stop
  or a new playthrough. The estimated length of one pass stays underneath it.
- Tempo, volume, metronome, and session looping can change while playing.
  Chord, melody, band, arrangement, instrument, style, repeat-count, and meter edits stop playback
  so the edited version starts cleanly on the next Play.
- Up to 20 progressions, 32 chords per progression, 8 bars per chord, and 32 plays
  per progression.

**Space** plays/pauses and **Esc** stops when a dialog is not open. Space does not
intercept typing or native button and select controls.

## Keep your ideas

Use **New session** to start another idea without replacing your current music.
Give it a name, then use **Saved sessions** to switch between your ideas.
**Rename** changes the whole session's name, not a progression's name.
Each session saves automatically in this browser on this device, including which
session was last open. Switching or creating a session stops playback, resets the
timer, and clears progression Undo history. Renaming does not stop playback.

Your previous single saved session is brought into the library automatically as
**My first session**. Its original stored data is left untouched.

**Save file** exports the current named session as JSON; **Open** adds a separate
session after confirmation, without replacing existing sessions. Files preserve
the session name, chords, all instrument parts and levels, melody, lyrics,
playing styles, bar lengths, play counts, and session settings. Older files without
a session name or instrument layers still open without changing their sound.
This saves arrangements, not recorded audio.

Browser storage is not a permanent backup and is separate between the preview and
other browsers. Keep a session file for anything important. If local saving is
unavailable, the app shows a warning. A corrupt previous save is not overwritten
automatically. If previous data cannot be restored, local saving stays paused;
opening a valid file lets you preview it without overwriting the stored data.
If saving fails, switching and creating sessions are blocked so unsaved edits stay
open for file export. If another window changes the library, export any unsaved
edits and reload before continuing rather than overwriting that window's work.

## Sound and timing

The app generates piano-like, plucked-guitar-like and bass-like sounds with Web
Audio, plus synthesized kick, snare and hi-hat. These are synthesized instruments,
not recorded samples or microphone recordings.
Guitar uses a physically modeled plucked string: a pick-like excitation circulates
through a tuned, damped delay loop, losing bright overtones as the string rings.
A body resonance filter and staggered string attacks give it a different character
from the piano. It is still synthesized, not a recording of an acoustic guitar.
Guitar voicings use common open shapes where available. Other chords use
root-based voicings. There are no external fonts, samples, CDNs, or runtime packages.

Notes are scheduled ahead against the audio clock, not timed by visual animation.
Tempo is the main pulse, not the rate of chord changes or kick hits. At 120 BPM
the pulse is every 0.5 seconds; a 4/4 bar lasts 2 seconds. **Let it ring** strikes
once per bar and a steady drum kick falls on beats 1 and 3, so either can feel
slower than the displayed BPM. Turn on **Metronome** to hear the counts. In 6/8
there are two main pulses per bar, each split into three counts.
Tempo changes apply to upcoming, unscheduled counts. If the browser suspends audio
or heavily throttles the window, playback pauses with a message instead of
bursting missed notes. An embedded preview that does not allow Web Audio will show
an error; changing instruments or volume cannot override host restrictions.

## Change the app

The app uses plain HTML, CSS, and JavaScript. No build step is required.

| File | What to change |
| --- | --- |
| `index.html` | Layout, labels, and the short help guide |
| `styles.css` | Colors, spacing, and responsive styles; color variables are at the top |
| `music.js` | Chord choices, starting progressions, voicings, drum patterns, melody notes, meter math, session and library validation |
| `audio.js` | Instrument and percussion timbres, layered audio-clock scheduling |
| `app.js` | Chord/band/melody/lyrics controls, local saves, file import/export, playback display |
| `manifest.webmanifest`, `icons/` | Home Screen identity and icons |
| `pwa.js`, `sw.js` | Offline status, installation and versioned app caching |

### Publish updates

GitHub Pages serves the `main` branch at the repository root over HTTPS.
`.nojekyll` keeps the plain static files unchanged. No server, API, credentials,
or personal song data is required in the repository.

Whenever you change any asset listed in `sw.js`, increment its `VERSION` before
publishing, so installed copies receive the complete updated app. The worker
only caches the named app assets within this site's scope. A failed download
keeps the previous offline version; it does not activate a partial update.
To regenerate the PNG icons from the original SVG, run `npm run icons` with
Microsoft Edge and the existing test dependencies installed.

Add a starter in `Music.PRESETS` in `music.js`. Roots are chromatic pitch classes
(`0 = C`, `7 = G`, `9 = A`), paired with a quality such as `"major"` or `"m7"`.

### Tests

With Node.js installed:

```powershell
npm run check
npm test
```

Browser tests use the **already installed Microsoft Edge**, not a downloaded
browser. Installing test dependencies is optional and is not needed to use the app:

```powershell
npm install
npm run test:browser
```

The PWA tests start their own loopback server and check installation, offline
reload/playback/file transfer, safe updates and phone-sized layouts under the
same `/chordroom/` subpath used by Pages. These use Edge, not an iPhone simulator;
physical iPhone Safari installation, speaker output and interruption behavior
still need a device check.

To test the same running HTTP address used by the preview:

```powershell
$env:CHORDROOM_URL = "http://127.0.0.1:PORT"
npm run test:browser
```

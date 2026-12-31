# Chordroom

A local song sketchpad with guitar, piano, bass, drums, melody and lyrics.
No account or backend is needed. Composing works offline; optional vocal recording
requires microphone permission in a supported browser.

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

For a quick start: choose **Music**, open **Band settings**, click **Add full band**, then
**Play session**. Guitar, piano, bass and drums play together. **Pause** holds your
place; **Stop** resets playback. Your earlier songs keep their original
sound until you enable extra parts.

## Your workspace

The session title identifies the whole song. **Arrange progressions** selects and
orders its verses, choruses or other sections; it starts collapsed on phones.
The **Editing progression** name stays above every tool so you know which section
you are changing.

Play starts at the selected progression, then continues through the rest of the
song. For example, select your second progression, make a change, and press
**Play from here** to hear it without replaying the first. Each remaining
progression keeps its full play count. **Play from beginning** in Arrange
progressions always restarts the whole song without changing your editing
selection. Selecting a different progression while playing does not interrupt it;
stop first to start there. **Resume** always continues from the paused count.

Choose **Music**, **Melody**, or **Words**:

- **Music:** chords and arrangement. **Band settings**, **Tempo & feel** and
  starting points open only when needed. The drum grid is under **Edit drum beat**.
- **Melody:** the bars and a compact Listen / Loop / With band toolbar.
  **Edit bars** holds copy, paste, clear and chord tones; **Melody settings & help**
  holds level, mute and playback following.
- **Words:** lyric sections and a large writing area, followed by **Record a vocal**
  and collapsible **Song notes**. Section management, backing links and recording
  adjustments have their own labelled options.

The view is remembered for this tab; changing it does not interrupt playback.
The BPM button opens **Tempo & feel** directly. **Quick guide > All tools** is an
optional expanded workspace, no longer a main navigation choice. Choosing a main
tab returns to the focused layout. Old "All tools" preferences start in Music
after this update. No song data, notes, lyric links or recordings are migrated or
deleted by the layout change.

**Undo** and **Redo** cover the last 30 arrangement edits, including meter changes.
They preserve later tempo, master volume, metronome, looping, session-name and
lyric edits. A new arrangement edit clears Redo. Switching sessions clears both.
Keyboard focus follows edited controls and reordered chords instead of jumping
back to the page. The save status stays visible on phones, and the player warns
when the master volume is zero or a progression has no audible parts.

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

### Move a song from this PC to iPhone

1. Publish the updated app first, then reopen the iPhone app after its update
   downloads. **Studio update 8** identifies the simplified songwriting version.
2. On the PC, open the desired song and click **Save file**. The download includes
   all of that song's saved takes (and any pending take still held in memory).
3. Move the JSON file from Downloads to a folder in OneDrive or iCloud Drive.
4. On iPhone, make sure that provider is available in **Files > Browse**. For
   OneDrive, install/sign into OneDrive and enable its Files location if needed.
5. In Chordroom, tap **Open**, browse to the backup and select it. Confirm
   **Read file** if it is large, then **Open session**. It is added to Your songs.
6. To return phone edits to the PC, repeat Save file on the phone and Open on
   the PC. Imports are independent copies, not automatic replacements or merges.

Neither publishing code nor putting a backup in a cloud folder automatically
connects the app's local library to that folder. Nothing in this update uploads
your songs or recordings.

### Seamless sync options (researched, not enabled)

For personal use, **OneDrive app-folder sync** is a useful next step if you want
to use a Microsoft account you already own. Microsoft documents a dedicated
[app folder and least-privilege permission](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder),
`Files.ReadWrite.AppFolder`, for both home and work/school OneDrive. It requires
an app registration, sign-in and consent; organizational restrictions may apply.
Use a personal account for personal songs unless work-account use is approved.
The browser app would upload changes to its own folder and refresh when the
other device opens or checks for updates. Audio uses your OneDrive storage quota.

An alternative is **Supabase**: authenticated song records protected by
[row-level policies](https://supabase.com/docs/guides/database/postgres/row-level-security)
and voice files in [private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals).
This suits a dedicated live library, but needs a separately provisioned backend
and an offline upload queue. **Firebase** offers
[offline document synchronization](https://firebase.google.com/docs/firestore/manage-data/enable-offline),
but its default concurrent-write behavior is last-write-wins; voice storage
[requires the billing-enabled Blaze plan](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024).

Any implementation should sign both devices into the same account, first import
their existing local libraries explicitly, show Synced / Pending / Offline,
upload voice files separately, and retain conflict copies rather than silently
overwriting simultaneous edits. New songs would become available online on the
other device without file transfers. An offline or suspended iPhone cannot be
promised instant updates; it catches up when connected and open. No provider,
account, subscription or cloud storage has been configured by this update.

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
Errors starting audio appear in the app rather than being ignored. If audio
permission/resume does not finish within eight seconds, playback returns to a
stopped state with an error so you can retry instead of remaining on Starting.

If the test is silent, raise media volume during the test and check Control
Center's output selector for an unintended Bluetooth/AirPlay destination.
Older browsers may require Silent Mode off. Do not delete the app or clear
website data to troubleshoot; that could erase locally saved songs.
After an update downloads, close every Chordroom tab and the installed app,
then reopen. **Studio update 8** in the sound-help panel identifies this version.

## Make a progression

1. Choose **C major** or **F major** in **Progression key**, then click any chord
   and choose one that fits. The letters underneath
   show the notes in that chord. **Listen** previews it.
2. Choose **Guitar** or **Piano**, a playing style, and the number of bars per chord.
   The arrows reorder chords; the bin removes one. **Undo** restores the last edit.
3. Use **Music > Tempo & feel** for **tempo** and **time signature**, and the chord panel for how many times the progression plays.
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

Use **Melody** to open the melody sheet. Every bar in the selected progression
appears in order with its chord and notes; scroll within the sheet for longer
phrases. Tap a cell to open the note picker. Tap notes to hear them without
changing the song; **Hear with this chord** includes a quiet piano chord.
**Use this note** saves the choice. The picker stays open while experimenting.
C4 is middle C; notes go up to C6. Escape or Close leaves the note unchanged.
Note choices follow the progression's key. F major offers Bb4 and Bb5 instead
of B4 and B5. A saved note outside the chosen key remains visible and playable;
the picker offers **Keep** for that note, or you can cancel without changing it.
Arrow keys move between note cells; Enter opens the picker. On phones the bar
label sits above the notes, and 6/8 is grouped into two rows of three counts.
Adding a note enables the melody automatically; **Play melody** mutes/unmutes it.
This is a single piano melody line, one note per count, not synthesized singing.

Check the bars you want to change together, then open **Edit bars**. **Use chord tones** fills each checked
bar from its own chord; **Clear notes** clears their visible counts.
**Copy bar** requires exactly one checked bar. Then check one or more destination
bars and choose **Paste notes**. Pasting keeps the exact copied pitches and rests,
not a transposition to the destination chord. Source and destination meters must
match; changing meter disables Paste until they match again. The clipboard lasts
until you reload or close the page, and can be used across progressions.
Each batch is one Undo/Redo step. These actions change only visible counts;
temporarily hidden counts and bars stay intact. Direct note edits do not change
which bars are checked. Checked bars stay attached to their chords on reordering.

The playing bar and count are highlighted separately from checked bars.
**Follow playback**, under **Melody settings & help**, scrolls only the melody sheet, never the whole page. It is
off by default and switches off when you click, focus, scroll or use keys inside
the sheet, so it does not fight your editing. Selecting bars and copying notes do
not interrupt playback. Note edits stop normal song playback, but a phrase loop
continues and adopts the edited notes on its next pass.

**Listen** on a bar previews just that bar. The main Listen button names the
selected bars (for example **Listen to bars 2-3**) and plays the
checked bars in arrangement order, skipping unchecked bars and progression repeats.
**With band** includes the enabled accompaniment parts; otherwise only melody
is previewed, even if its Play melody switch is off. Preview still respects
melody level and master volume. **Loop phrase** repeats the phrase until stopped.
Changing selection does not change an already-playing phrase; press Listen again.
Structural edits, tempo changes, changing songs/progressions, or starting the
main player stop the phrase. Preview never rewrites chords or hidden notes.

Melody notes follow their chord when you reorder chords and repeat along with
the progression. Undo restores melody edits. Shortening a chord or changing meter keeps notes for temporarily hidden
bars/counts; those notes do not sound unless you restore that length/meter.
Deleting a chord removes its melody too; Undo can restore both.

### Lyrics and song notes

**Words** shows a song-wide section outline. Rename a section directly, or use
**+ Section** to add one. **Section options** contains duplicate, reorder and
delete actions. Each contains free-form lines. **Backing / Change** reveals
checkbox links to one or more accompanying progressions. A draft can be unlinked.
Different verses can share the same progression without sharing their words.
Choose the section to read during playback; if it is not linked to the sounding
progression, the first linked section is displayed. Sections do not automatically
advance on repeated passes and do not change the musical arrangement.

Old progression lyrics initially appear as sections. Structural section editing
migrates them to a separate song-wide list, retaining the original words.
Deleting a progression does not erase migrated sections: missing links are
flagged and can be reassigned. **Notes** is a separate free-text pad for the song.
Both words and notes are saved and backed up. Arrangement Undo preserves later
writing; deleting a lyric section requires confirmation and is not covered by
arrangement Undo. Text areas support ordinary text-editing undo.

### Record vocal takes

In **Words**, select the backing progression and press **Record a vocal** below
your lyrics (or **Record again** if the song already has takes).
Allow the microphone, listen to a one-bar count-in, then sing over one pass of
that progression (not its repeats). Recording stops automatically at the end;
Stop keeps a shorter take. Stop while permission is pending cancels the request
within the app and closes any microphone stream that arrives later.

Use headphones to avoid recording the backing through your microphone. No live
microphone monitoring is enabled. Keep the app visible and your phone unlocked.
The app requests playback-and-record audio mode where supported, restores playback
mode afterward, and releases microphone tracks on completion/cancellation.
Phone interruptions, Bluetooth latency and real iPhone microphone routing still
require device testing; desktop synthetic-microphone tests do not establish that.

Takes save separately as PCM WAV in IndexedDB. One take is displayed at a time;
**More takes** lets you choose any other recording without deleting or replacing
it. **Take options** contains download and delete. If saving fails, download and
retry remain visible and a warning reports all unsaved takes.
**Listen with band** aligns a take with its original progression; temporary
voice-level, mute and timing controls live in **Recording settings & help**.
Positive adjustment moves the voice later. Changing tempo, meter or chord
structure disables matched playback; **Download voice** still preserves the
recording, or record a new take. There is no automatic time-stretching, live
monitoring, full-song vocal mixing or mixed-audio export. Multiple takes are kept
until explicitly deleted. **Play session** remains the synthesized arrangement.

If saving a take fails, it remains in memory with **Download voice** and
**Retry save**. Download immediately before closing. Browser storage can be
evicted; **Save file** includes the song and all its takes in one portable JSON
backup containing WAV data. These files can be large.

### Choose C major or F major

Each progression has its own **Progression key**, available above the editing
tools. Changing it updates the basic chords, richer variations, melody choices
and chord-tone suggestions. It stops playback and supports Undo/Redo, but never
transposes, removes or replaces your existing chords or notes. Out-of-key chords
and melody notes are flagged, including hidden melody counts, so you can keep a
borrowed sound or edit it deliberately. Copy/paste keeps exact melody pitches,
even between progressions in different keys.

**F major** uses **F, G, A, Bb, C, D, E**. Bb means B-flat. Its basic chords are:

| Chord | Notes |
| --- | --- |
| F | F, A, C |
| Gm | G, Bb, D |
| Am | A, C, E |
| Bb | Bb, D, F |
| C | C, E, G |
| Dm | D, F, A |
| Edim | E, G, Bb |

Try **F - Bb - C - F**, or **F - C - Dm - Bb**. C7 is a matching richer choice
in F major. A new blank progression inherits the selected key and starts on its
tonic (C or F); duplicating preserves the key and all notes. The three
starting-point presets remain C-major progressions.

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

The picker starts with seven chords for the selected key. Expand **Try a richer
sound** for matching variations, such as Cmaj7 or G7 in C major, or C7 in F major.
Only variations whose notes stay in the selected key are enabled. Existing or
imported chords outside that key are preserved and clearly marked, not silently
changed. Edit a marked card to bring it into the key, or keep it as written.

Progressions play in order, starting at the selected progression when you press
Play. A play count of **4** means four total plays,
not the first play plus four repeats. Playback stops after the last progression
unless **Loop session** is on. That switch loops the whole arrangement, preserving
each progression's play count. After starting partway through the song, looping
returns to the first progression for subsequent passes.

- **Tempo:** 40-220 BPM. Tap tempo uses the average of your recent taps.
- **4/4 and 3/4:** BPM counts quarter notes.
- **6/8:** BPM counts dotted quarters: two main beats per bar, three subdivisions
  each. The beat lights and metronome show all six counts.
- **Let it ring:** one chord per bar, rearticulated for each additional bar.
- **Steady rhythm:** one chord per main beat.
- **One note at a time:** an arpeggio, one note per displayed count.
- **Pause** resumes from the current count; **Stop** resets the timer and makes
  the next Play start at the selected progression.
- The **Session timer** counts actual playing time from 0:00, including repeated
  session passes. It freezes on Pause, resumes with playback, and resets on Stop
  or a new playthrough. Starting partway through does not count the skipped
  sections as elapsed time. The position/progress display still shows your place
  in the whole song, and the estimated length remains the full song length.
- Tempo, volume, metronome, and session looping can change while playing.
  Chord, melody, band, arrangement, instrument, style, repeat-count, and meter edits stop playback
  so the edited version starts cleanly on the next Play.
- Up to 20 progressions, 32 chords per progression, 8 bars per chord, and 32 plays
  per progression.

**Space** plays/pauses and **Esc** stops when a dialog is not open. Space does not
intercept typing, native controls, or opening and closing an options section.

## Keep your ideas

Use **New song** to start another idea without replacing your current music.
Give it a name, then use **Your songs** to switch between your ideas.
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
Songs with vocal takes export a `chordroom-backup` wrapper containing the
arrangement and WAV takes. Songs without takes retain the ordinary session JSON.
Use the updated app on both devices; older releases do not support recording
backups or song-wide lyric sections.
Files larger than 1 MB ask for permission before being read; large valid exports
are no longer rejected solely for their size. Reading very large files can use
significant memory on a phone. Cancelling either import confirmation leaves your
current session unchanged.

Browser storage is not a permanent backup and is separate between the preview and
other browsers. Keep a session file for anything important. If local saving is
unavailable, the app shows a warning. A corrupt previous save is not overwritten
automatically. If previous data cannot be restored, local saving stays paused;
opening a valid file lets you preview it without overwriting the stored data.
If saving fails, switching and creating sessions are blocked so unsaved edits stay
open for file export. If another window changes the library, export any unsaved
edits and reload before continuing rather than overwriting that window's work.
When local saving fails, the app also requests the browser's leave-page warning.
Mobile browsers may not show that warning; use Save file immediately.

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
| `session.js` | Testable library restoration, guarded storage writes, and arrangement Undo/Redo |
| `app.js` | Editing views, chord/band/melody/lyrics controls, file import/export, playback display |
| `vocals.js` | Microphone lifecycle, PCM WAV conversion, local take storage and portable take validation |
| `manifest.webmanifest`, `icons/` | Home Screen identity and icons |
| `pwa.js`, `sw.js` | Offline status, installation and versioned app caching |

### Architecture and compatibility

`music.js` is the pure domain layer: it validates and copies saved data, defines
chords and instruments, and calculates musical timing. `audio.js` synthesizes
sound and schedules all parts on one audio clock. `session.js` owns persistence
and edit history independently of the DOM; `app.js` binds that model to the UI.
Playback updates badges without rebuilding the arrangement list, and melody-bar
metadata is rebuilt on edits rather than on every count. These modules support
both direct-file browser use and CommonJS unit tests without a build system.

The app retains version-1 JSON and storage keys, with an optional progression
`key` field (`"C"` or `"F"`). Older songs without it default to C major and keep
their original sound. Keys and Bb melody notes survive saving and file export;
open F-major exports in this updated app, since older releases cannot read Bb
melody notes.

The storage keys remain:
`chordroom.library.v1` contains `{ version, activeId, sessions: [{ id, session }] }`;
`chordroom.session.v1` is the preserved legacy source. Each session contains its
name, tempo, meter, master mix settings and ordered progressions. A progression
contains chords, instrument/style, repeats, band parts, melody settings and lyrics.
Melody notes belong to chord bars; custom drum grids belong to progressions and
retain a separate pattern for each meter. No saved-data migration is required.

The original design coupled persistence and broad state snapshots to rendering:
Undo could rewind unrelated live settings, full rerenders lost keyboard focus,
mobile layouts hid save feedback, and audio permission could wait indefinitely.
The separate storage/history layer, focused views, targeted playback updates and
bounded audio startup address those issues without changing existing song sounds.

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

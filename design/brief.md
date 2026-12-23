# Front-end brief: Tonewright (working name)

A standalone Mac app, window 1280 x 820. The user is a church guitarist who owns a Line 6 Helix Floor. They give a song name, a link (YouTube, Spotify, Apple Music) or an audio file. The app works out the song, researches the guitarist's real rig on the web, and builds a Helix patch to save and load. The client's words: "make the app look nice and elegant". Mooer pedals and other instruments come later, so the layout must have room for them.

## Screens to mock up (one self-contained index.html; `#home`, `#research`, `#rig` in the URL shows each one)

1. **Home**: one obvious place to type a song name or paste a link, and a place to drop an audio file. Saved rigs below or beside it. Saved rig: Lincoln Brewster, "Live lead rig", electric guitar.
2. **Research in progress**: song picked ("Today Is the Day", Lincoln Brewster), what was measured from audio (tempo 120 bpm, brighter than most mixes), live steps (searches run, pages being read), a way to stop.
3. **Rig**: the important screen. Shows the signal chain, snapshots, settings of the selected block, why it was chosen, and "Save patch".
   - Chain in order, real gear and its Helix model: Clean boost (Kinky Boost); Volume pedal; Overdrive, BOSS-style drive (Stupor OD); Amp, Marshall Plexi (Brit Plexi Brt); Cab, 4x12 Greenback 25, 57 Dynamic mic; Flanger (Courtesan Flange), off; Quarter-note delay (Simple Delay); Dotted-eighth delay (Vintage Digital); Reverb (Plateaux).
   - Snapshots: CLEAN, RHYTHM, LEAD, SOLO. Switching one visibly changes which blocks are on and where the knobs sit.
   - Selected block example, the amp: Drive 5.2, Bass 4.1, Mid 6.8, Treble 5.9, Presence 5.5, Master 8.0, Ch Vol 6.5. Reason: "Brewster's POD patch is described as a Plexi with Greenback 25s." Evidence is either "Documented" (with sources: Equipboard, BOSS, Roland, Fender) or "Our estimate".
   - "Your setup": pickups (single coil / humbucker), output (PA or headphones / guitar amp), tempo.
   - Free cabs found online: two, each with a link and a short note.
   - Be honest in copy: it is a starting point to refine by ear.

## Rules

- Clicking blocks, snapshots and the three screens must work. Everything else can be static.
- Vanilla HTML, CSS and JS. No frameworks, no network requests, no web fonts: use fonts that ship with macOS. Draw gear yourself in SVG or CSS: no photos, no Line 6 or other brand artwork or logos.
- Must work as a real tool: readable text (body at least 13px, contrast at least 4.5:1), visible keyboard focus, reduced motion respected, nothing clipped at 1280 x 820. The rig screen should show chain, snapshots, main settings and Save patch without scrolling.
- Avoid generated-looking defaults: cream background with serif and terracotta; near-black with one neon accent; identical rounded cards with soft grey shadows; gradient washes; ALL-CAPS tracked labels above headings; text joined by middle dots; monospace labels; arrows on buttons; one accented word in a headline; numbered markers that are not steps.
- Plain, short, sentence-case copy. Buttons say what happens. (Snapshot names may be capitals, as on the pedal.)
- Spend the boldness in one place: one memorable element, the rest quiet.

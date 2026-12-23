# Tonewright

A Mac app that builds guitar patches for the Line 6 Helix Floor. You pick your pedal, give it a song, and it puts together the amp, cab, effects, footswitches and snapshots as a patch you can load.

![Tonewright showing a finished patch](design/screens/5-patch-solo.jpg)

## What works today

- Line 6 Helix Floor patches (firmware 3.50 or newer)
- Two saved rigs: Lincoln Brewster's main live rig, and one voiced for "Miraculum"
- Settings for single coils and humbuckers
- Audio and video files, analysed on your own computer

## What to know first

- Patch settings are researched estimates. They are starting points to adjust by ear, not copies of an artist's own presets.
- Looking up a new song on the web uses the Claude API, needs your own key and costs money per search. That part has only been tested with stand-in answers so far.
- Mooer pedals and other instruments are planned and not built yet.

## Load a patch on your Helix

Ready-made patches are in [build/patches](build/patches). `Miraculum.hlx` is for single coils and `Miraculum HB.hlx` is for humbuckers.

1. Connect the Helix by USB and open HX Edit.
2. Click an empty preset slot.
3. Choose File, then Import, and pick the `.hlx` file.

The cab stays on in these patches, so they can go straight into a PA.

## Build the app

You need a Mac with Apple silicon, macOS 13.3 or newer, Apple's command line tools, and [HX Edit](https://line6.com/software/) installed. Tonewright reads the list of Helix models from your copy of HX Edit.

```bash
bash mac/build.sh
```

The app is saved as `build/Tonewright.app`.

## Work on it

You need Node.js. There are no packages to install.

Start the app in a browser at http://127.0.0.1:4173:

```bash
npm run dev
```

Run the tests (the ones that need HX Edit are skipped if it isn't installed):

```bash
npm test
```

Write the patch file for a saved rig, adding `humbucker` for that version:

```bash
node dev/make-patch.mjs lincoln-brewster-miraculum humbucker
```

| Folder | What's in it |
| --- | --- |
| `app` | The screens, the patch builder and the saved rigs |
| `mac` | The Mac app around them |
| `dev` | The development server and the patch-making script |
| `docs` | How the screens talk to the Mac app |
| `tests` | Automated tests |
| `design` | Design brief, early ideas and screenshots |

## Credits

Tonewright is an independent project. It is not connected to or endorsed by Line 6, TONE3000 or any artist named here, and it includes no Line 6 software or model data.

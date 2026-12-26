# Next App Store build (1.1.14)

Things that need a new native build (not an OTA). Last build: 1.1.13, build 24 (2026-12-05).

1. **Cook Mode sideways (landscape).** Add `expo-screen-orientation` back, `app.json` `orientation: default`, lock the app upright at start and unlock only in Cook Mode. Load the module once in a small file with try/catch (never a `require` inside a function), so a phone without it can't crash. See the 2026-11-19 / 11-20 rotation notes in CLAUDE.md.
2. **Age check:** switched on in 1.1.14 (2026-12-26).
3. **Spoken arrival notification sound.** Run `scripts/make-arrival-sound.sh` on the Mac first (makes `assets/sounds/fern_arrival_en.wav` / `_es.wav`), commit, then build. Not made yet.

`app.json` is at 1.1.14.

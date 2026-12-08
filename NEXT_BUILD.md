# Next App Store build (1.1.14)

Things that need a new native build (not an OTA). Last build: 1.1.13, build 24 (2026-12-05).

1. **Cook Mode sideways (landscape).** Add `expo-screen-orientation` back, `app.json` `orientation: default`, lock the app upright at start and unlock only in Cook Mode. Load the module once in a small file with try/catch (never a `require` inside a function), so a phone without it can't crash. See the 2026-11-19 / 11-20 rotation notes in CLAUDE.md.
2. **Age check (California, due 2027-01-01).** First tick "Declared Age Range" on the App ID com.clickpickandcook.app at developer.apple.com, then add the `com.apple.developer.declared-age-range` entitlement and `expo-age-range ~56.0.6` back, remove the App Store provisioning profile with `eas credentials` (iOS > production), then build. Code is already in (`src/services/ageCheck.js`, App.js).
3. **Spoken arrival notification sound.** Run `scripts/make-arrival-sound.sh` on the Mac first (makes `assets/sounds/fern_arrival_en.wav` / `_es.wav`), commit, then build. Not made yet.

Before building: bump `app.json` version to 1.1.14.

## Experimental branch: expo-56-latest-patch (not merged)

Expo 56.0.12 -> 56.0.24 with matching expo-* patch versions (versions taken from expo@56.0.24 bundledNativeModules.json; expo install --fix could not reach api.expo.dev from the cloud session). The iOS JS bundle exports cleanly. Purpose: try to fix a crash on iPhone Duo (iOS 27.2.1) that opens and closes within ~9 s, inside Hermes during a React Native JS call while a keyboard animation finishes (log from Fern 1.1.11 build 21, 2026-12-08). Not confirmed as the fix. Needs an EAS build installed on the Duo before it goes anywhere near the App Store. No version bump made.

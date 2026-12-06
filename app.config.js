// app.json holds the real settings. This file only adds the Meta glasses module for the special test build
// (eas.json profile "glasses", which sets FERN_GLASSES=1). Normal builds and OTA updates are unchanged.
// The glasses package is installed on the build server only (scripts/eas-pre-install.js), so on any other machine
// it cannot be found and is simply left out.
// The glasses add-on turns on CocoaPods "deterministic_uuids", which React Native deliberately turns off: with it on,
// same-named generated files (Props.cpp, EventEmitters.cpp... of react-native-screens, the picker, safe-area) collapse
// into one and the app fails to link (missing RNSScreenProps etc., glasses build 2026-12-01). This keeps it off. It works
// whichever mod runs first: the add-on skips its line when the Podfile already contains that text (here in a comment).
const EMWDAT_UUID_LINE = "install! 'cocoapods', installation_method.last.merge(:deterministic_uuids => true)";
function withRnUuidsOff(config) {
  let withPodfile;
  try { ({ withPodfile } = require('expo/config-plugins')); } catch (e) { return config; }
  return withPodfile(config, (c) => {
    const note = `# Fern: kept off, it breaks React Native codegen: ${EMWDAT_UUID_LINE}`;
    let s = c.modResults.contents;
    s = s.split('\n').map((l) => (l.trim() === EMWDAT_UUID_LINE ? note : l)).join('\n');
    if (!s.includes(EMWDAT_UUID_LINE)) {
      s = s.replace(/^prepare_react_native_project![ \t]*$/m, (m) => `${m}\n${note}`);
    }
    c.modResults.contents = s;
    return c;
  });
}

// The same app link once added twice made `eas update` fail ("associatedDomains must NOT have duplicate items",
// 2026-12-01), so the list is always de-duplicated here.
// Meta's toolkit (0.9.0+) checks the app's Info.plist before it lets a session use the glasses ("link availability");
// a missing Bluetooth / Wi-Fi entry makes every session fail with "No eligible device" even when the glasses are
// connected and compatible (field test 2026-12-05). Meta's iOS setup page lists: NSBluetoothAlwaysUsageDescription,
// UIBackgroundModes bluetooth-central, NSLocalNetworkUsageDescription, NSBonjourServices _bonjour._tcp and the
// Hotspot Configuration capability. The add-on only adds bluetooth-peripheral, so add the rest here (glasses build only).
function withDatLinkKeys(config) {
  // MWDAT.TeamID is written as $(DEVELOPMENT_TEAM); give the project the team so it can never be empty.
  const ios0 = config.ios || {};
  config = { ...config, ios: { ...ios0, appleTeamId: ios0.appleTeamId || 'C5ZH47GAYT', entitlements: { ...(ios0.entitlements || {}), 'com.apple.developer.networking.HotspotConfiguration': true } } };
  let withInfoPlist;
  try { ({ withInfoPlist } = require('expo/config-plugins')); } catch (e) { return config; }
  const add = (arr, v) => { const a = Array.isArray(arr) ? arr.slice() : []; if (!a.includes(v)) a.push(v); return a; };
  config = withInfoPlist(config, (c) => {
    const pl = c.modResults;
    pl.UIBackgroundModes = add(pl.UIBackgroundModes, 'bluetooth-central');
    pl.UIBackgroundModes = add(pl.UIBackgroundModes, 'bluetooth-peripheral');
    pl.UIBackgroundModes = add(pl.UIBackgroundModes, 'external-accessory');
    pl.UISupportedExternalAccessoryProtocols = add(pl.UISupportedExternalAccessoryProtocols, 'com.meta.ar.wearable');
    if (!pl.NSLocalNetworkUsageDescription) pl.NSLocalNetworkUsageDescription = 'Fern connects to your Meta glasses over Wi-Fi to get photos from their camera.';
    pl.NSBonjourServices = add(pl.NSBonjourServices, '_bonjour._tcp');
    return c;
  });
  return config;
}

function dedupeDomains(config) {
  const ios = config && config.ios;
  if (!ios || !Array.isArray(ios.associatedDomains)) return config;
  return { ...config, ios: { ...ios, associatedDomains: [...new Set(ios.associatedDomains)] } };
}

// Fern's spoken arrival notification sound (assets/sounds/fern_arrival_<lang>.wav, made by scripts/make-arrival-sound.sh).
// Added to the expo-notifications plugin only when the files exist, so a build without them still works.
// iOS plays the default sound when a named sound is not in the app, so older builds are unaffected.
function withArrivalSounds(config) {
  const fs = require('fs');
  const path = require('path');
  const files = ['en', 'es'].map((l) => `./assets/sounds/fern_arrival_${l}.wav`)
    .filter((f) => fs.existsSync(path.join(__dirname, f)));
  if (!files.length) return config;
  const plugins = (config.plugins || []).map((p) => {
    const name = Array.isArray(p) ? p[0] : p;
    if (name !== 'expo-notifications') return p;
    const opts = Array.isArray(p) && p[1] ? p[1] : {};
    return ['expo-notifications', { ...opts, sounds: files }];
  });
  return { ...config, plugins };
}

module.exports = ({ config: rawConfig }) => {
  const config = withArrivalSounds(dedupeDomains(rawConfig));
  if (process.env.FERN_GLASSES !== '1') return config;
  // "Share to Fern": a share extension so a picture can be sent to Fern from the Meta AI gallery or Photos
  // (glasses build only for now). Added even when the glasses package is not installed: EAS reads this config on
  // the owner's computer (where that package is never installed) to set up Apple signing for the extension and
  // the App Group; without it there the build fails with "No profiles for ...share-extension" (2026-12-04).
  // Target name must differ from the app's own target ("Fern"), so the extension is "Fern Recipes".
  // Switched OFF for now (2026-12-05): two glasses builds failed on the extension's Apple signing, so the glasses
  // themselves are tested first without it. Turn it back on with FERN_SHARE=1 in the eas.json "glasses" env AND remove
  // "expo-share-intent" from package.json expo.autolinking.exclude.
  const shareCfg = process.env.FERN_SHARE !== '1' ? config : {
    ...config,
    // The share extension target needs a signing team written into the project (EAS build failed 2026-12-04:
    // "requires setting the development team"); expo-share-intent copies it from the app target.
    ios: { ...(config.ios || {}), appleTeamId: 'C5ZH47GAYT' },
    plugins: [
      ...(config.plugins || []),
      ['expo-share-intent', {
        iosActivationRules: { NSExtensionActivationSupportsImageWithMaxCount: 1 },
        iosShareExtensionName: 'Fern Recipes',
        disableAndroid: true,
      }],
    ],
  };
  let found = false;
  try { require.resolve('@chrisgocode/expo-meta-wearables-dat/app.plugin.js'); found = true; } catch (e) { found = false; }
  // Signing is set up on the computer running `eas build`, where the glasses package is not installed, so the Hotspot
  // entitlement must be in the config there too (build failed 2026-12-06: profile lacked HotspotConfiguration).
  if (!found) return withDatLinkKeys(shareCfg);
  // Must happen before pod install; reading the app config during prebuild is that moment (see scripts/patch-emwdat.js).
  const path = require('path');
  require('./scripts/patch-emwdat').patchEmwdat(path.join(__dirname, 'node_modules', '@chrisgocode', 'expo-meta-wearables-dat'));
  return withDatLinkKeys(withRnUuidsOff({
    ...shareCfg,
    plugins: [
      ...(shareCfg.plugins || []),
      ['@chrisgocode/expo-meta-wearables-dat', {
        urlScheme: 'fern',
        // Developer Mode: Meta AI refuses to connect ("missing its project credentials", 2026-12-01) when MetaAppID is
        // empty and ClientToken is absent; the toolkit wants all four MWDAT keys non-empty, "0" meaning Developer Mode.
        metaAppId: '0',
        clientToken: '0',
        bluetoothUsageDescription: 'Fern connects to your Meta glasses over Bluetooth so it can see what you are holding while you shop.',
        crashReportingOptOut: true,
      }],
    ],
  }));
};

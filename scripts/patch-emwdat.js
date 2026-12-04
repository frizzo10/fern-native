// Patches the Meta glasses add-on (@chrisgocode/expo-meta-wearables-dat) so it uses Meta's ready-made
// .xcframework files instead of a Swift Package. Glasses test build only.
//
// Called from app.config.js while the app config is read during prebuild, i.e. after npm install and
// BEFORE pod install. (It used to be an eas-build-post-install hook, but on iOS that hook runs after
// pod install, so the patch came too late and the build still used the Swift Package: glasses build 3,
// 2026-12-01, Xcode built only the app target and none of the pods.)
//
// Why: the add-on's Swift Package (spm_dependency) needs CocoaPods deterministic_uuids on, which breaks
// React Native codegen (build 1: missing RNSScreenProps); with it off the Pods project collides and Xcode
// sees no pod targets (builds 2 and 3: "module map not found", "no such module 'Expo'").
//   1. download Meta's repo (tag MWDAT_VERSION, back to 1.0.1) and copy its 7 xcframeworks into the add-on's ios/Frameworks;
//   2. rewrite EMWDAT.podspec to use them as vendored frameworks (no spm_dependency);
//   3. stop the add-on's plugin adding its own "Embed MWDAT Frameworks" phase (CocoaPods embeds vendored
//      dynamic frameworks itself; two phases writing the same files fail) and its deterministic_uuids line.
// Safe to run many times: each step checks whether it is already done.
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Meta's toolkit version. 1.0.1 until 2026-12-03, when glasses updated in the Meta AI app stopped being
// "eligible" (newer firmware wants a newer toolkit). Override with env MWDAT_VERSION if needed.
const MWDAT_VERSION = process.env.MWDAT_VERSION || '1.0.1';
const FRAMEWORKS = ['MWDATCore', 'MWDATCamera', 'MWDATDisplay', 'MWDATInputs', 'MWDATMockDevice', 'MWDATMotion', 'MWDATSpeech'];

function patchEmwdat(pkgDir) {
  const iosDir = path.join(pkgDir, 'ios');
  const fwDir = path.join(iosDir, 'Frameworks');

  // 1. frameworks
  const marker = path.join(fwDir, '.mwdat-version');
  const have = FRAMEWORKS.every((fw) => fs.existsSync(path.join(fwDir, `${fw}.xcframework`, 'Info.plist')))
    && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === MWDAT_VERSION;
  if (!have) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mwdat-'));
    console.log(`[glasses] downloading Meta Wearables DAT ${MWDAT_VERSION}`);
    execSync(`git clone --quiet --depth 1 --branch ${MWDAT_VERSION} https://github.com/facebook/meta-wearables-dat-ios "${tmp}/sdk"`, { stdio: 'inherit' });
    fs.rmSync(fwDir, { recursive: true, force: true });
    fs.mkdirSync(fwDir, { recursive: true });
    for (const fw of FRAMEWORKS) {
      const src = path.join(tmp, 'sdk', `${fw}.xcframework`);
      if (!fs.existsSync(src)) throw new Error(`[glasses] missing ${fw}.xcframework in Meta's repo`);
      fs.cpSync(src, path.join(fwDir, `${fw}.xcframework`), { recursive: true });
    }
    fs.writeFileSync(marker, MWDAT_VERSION);
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // 2. podspec
  const podspecPath = path.join(iosDir, 'EMWDAT.podspec');
  let pod = fs.readFileSync(podspecPath, 'utf8');
  if (pod.includes('spm_dependency')) {
    pod = pod.replace(/# Load the spm_dependency helper[\s\S]*?require react_native_path\s*\n/, '');
    pod = pod.replace(/\n[ \t]*(#[^\n]*\n[ \t]*)?spm_dependency\(s,[\s\S]*?\n[ \t]*\)\n/, `\n  s.vendored_frameworks = [${FRAMEWORKS.map((f) => `'Frameworks/${f}.xcframework'`).join(', ')}]\n`);
    pod = pod.replace("s.source_files = '**/*.swift'", "s.source_files = '*.swift'");
    if (pod.includes('spm_dependency') || !pod.includes('vendored_frameworks')) throw new Error('[glasses] could not rewrite EMWDAT.podspec');
    fs.writeFileSync(podspecPath, pod);
  }

  // 3. add-on config plugin
  const pluginPath = path.join(pkgDir, 'plugin', 'build', 'index.js');
  let plug = fs.readFileSync(pluginPath, 'utf8');
  if (!plug.includes('if (false) project.addBuildPhase')) {
    plug = plug.replace('project.addBuildPhase([], "PBXShellScriptBuildPhase", EMBED_PHASE_NAME, target, {', 'if (false) project.addBuildPhase([], "PBXShellScriptBuildPhase", EMBED_PHASE_NAME, target, {');
    plug = plug.replace('if (!config.modResults.contents.includes(setting)) {', 'if (false) {');
    if (!plug.includes('if (false) project.addBuildPhase') || !plug.includes('if (false) {')) throw new Error('[glasses] could not patch the add-on plugin');
    fs.writeFileSync(pluginPath, plug);
  }
  console.log('[glasses] Meta frameworks vendored, podspec and plugin patched');
}

module.exports = { patchEmwdat };

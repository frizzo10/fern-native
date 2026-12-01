// EAS runs this after it installs packages (package.json "eas-build-post-install"), before prebuild and pod install.
// Only for the Meta glasses test build (FERN_GLASSES=1). Normal builds do nothing here.
//
// Why: the glasses add-on (@chrisgocode/expo-meta-wearables-dat) pulls Meta's SDK in as a Swift Package inside CocoaPods
// (spm_dependency). That needs CocoaPods "deterministic_uuids" on, which breaks React Native codegen (glasses build 1,
// missing RNSScreenProps), and with it off the Swift packages clash (glasses build 2, "module map not found",
// "no such module 'Expo'"). Meta's package is only a wrapper around ready-made .xcframework files, so here we:
//   1. download Meta's repo (tag 1.0.1) and copy its 7 xcframeworks into the add-on's ios/Frameworks folder;
//   2. rewrite the add-on's podspec to use them as normal vendored frameworks (no Swift Package at all);
//   3. take out the add-on's own "Embed MWDAT Frameworks" phase and its deterministic_uuids line
//      (CocoaPods embeds and signs vendored dynamic frameworks itself).
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

if (process.env.FERN_GLASSES !== '1') {
  console.log('[glasses] normal build, nothing to patch');
  process.exit(0);
}

const FRAMEWORKS = ['MWDATCore', 'MWDATCamera', 'MWDATDisplay', 'MWDATInputs', 'MWDATMockDevice', 'MWDATMotion', 'MWDATSpeech'];
const pkgDir = path.join(process.cwd(), 'node_modules', '@chrisgocode', 'expo-meta-wearables-dat');
if (!fs.existsSync(path.join(pkgDir, 'ios', 'EMWDAT.podspec'))) throw new Error('[glasses] glasses package not installed at ' + pkgDir);
const iosDir = path.join(pkgDir, 'ios');
const fwDir = path.join(iosDir, 'Frameworks');

// 1. Meta's ready-made frameworks
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mwdat-'));
console.log('[glasses] downloading Meta Wearables DAT 1.0.1');
execSync(`git clone --quiet --depth 1 --branch 1.0.1 https://github.com/facebook/meta-wearables-dat-ios "${tmp}/sdk"`, { stdio: 'inherit' });
fs.rmSync(fwDir, { recursive: true, force: true });
fs.mkdirSync(fwDir, { recursive: true });
for (const fw of FRAMEWORKS) {
  const src = path.join(tmp, 'sdk', `${fw}.xcframework`);
  if (!fs.existsSync(src)) throw new Error(`[glasses] missing ${fw}.xcframework in Meta's repo`);
  fs.cpSync(src, path.join(fwDir, `${fw}.xcframework`), { recursive: true });
}
fs.rmSync(tmp, { recursive: true, force: true });

// 2. podspec: no Swift Package, vendored frameworks instead
const podspecPath = path.join(iosDir, 'EMWDAT.podspec');
let pod = fs.readFileSync(podspecPath, 'utf8');
pod = pod.replace(/# Load the spm_dependency helper[\s\S]*?require react_native_path\s*\n/, '');
pod = pod.replace(/\n[ \t]*(#[^\n]*\n[ \t]*)?spm_dependency\(s,[\s\S]*?\n[ \t]*\)\n/, `\n  s.vendored_frameworks = [${FRAMEWORKS.map((f) => `'Frameworks/${f}.xcframework'`).join(', ')}]\n`);
pod = pod.replace("s.source_files = '**/*.swift'", "s.source_files = '*.swift'");
if (pod.includes('spm_dependency') || !pod.includes('vendored_frameworks')) throw new Error('[glasses] could not rewrite EMWDAT.podspec');
fs.writeFileSync(podspecPath, pod);

// 3. add-on config plugin: no own embed phase, no deterministic_uuids
const pluginPath = path.join(pkgDir, 'plugin', 'build', 'index.js');
let plug = fs.readFileSync(pluginPath, 'utf8');
plug = plug.replace('project.addBuildPhase([], "PBXShellScriptBuildPhase", EMBED_PHASE_NAME, target, {', 'if (false) project.addBuildPhase([], "PBXShellScriptBuildPhase", EMBED_PHASE_NAME, target, {');
plug = plug.replace('if (!config.modResults.contents.includes(setting)) {', 'if (false) {');
if (!plug.includes('if (false) project.addBuildPhase') || !plug.includes('if (false) {')) throw new Error('[glasses] could not patch the add-on plugin');
fs.writeFileSync(pluginPath, plug);

console.log('[glasses] Meta frameworks vendored, podspec and plugin patched');

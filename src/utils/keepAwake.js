// Keeps the screen on (Cook Mode). expo-keep-awake is one of Expo's own modules, so its native part is
// in every build; it is still loaded once here, at module load, inside try/catch, so a build without it
// just lets the phone sleep instead of showing "Fern hit a problem" (see the rotation-module notes).
let KA = null;
try { KA = require('expo-keep-awake'); } catch (_) { KA = null; }

export function keepScreenOn(tag) {
  try { const p = KA && KA.activateKeepAwakeAsync && KA.activateKeepAwakeAsync(tag); if (p && p.catch) p.catch(() => {}); } catch (_) {}
}

export function letScreenSleep(tag) {
  try { const p = KA && KA.deactivateKeepAwake && KA.deactivateKeepAwake(tag); if (p && p.catch) p.catch(() => {}); } catch (_) {}
}

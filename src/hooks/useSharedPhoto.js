// "Share to Fern" from the iPhone share sheet (Meta AI gallery, Photos, any app): the share extension added by
// expo-share-intent (glasses build only, see app.config.js) hands the picture to Fern.
//
// The package is only loaded when this app build contains both of its native modules. expo-share-intent imports
// expo-linking, whose JS calls requireNativeModule('ExpoLinking') the moment it loads, which would crash an older
// binary that gets this code by update. requireOptionalNativeModule never throws, so the check below is safe on
// every build, and the hook chosen here never changes during a run (no conditional hook calls).
import { requireOptionalNativeModule } from 'expo';

let realHook = null;
try {
  // EMWDAT check: the share extension is only in the glasses build, so stay off everywhere else.
  if (requireOptionalNativeModule('EMWDAT') && requireOptionalNativeModule('ExpoShareIntentModule') && requireOptionalNativeModule('ExpoLinking')) {
    // eslint-disable-next-line global-require
    realHook = require('expo-share-intent').useShareIntent;
  }
} catch (e) {
  realHook = null;
}

export const shareToFernAvailable = Boolean(realHook);

const NONE = { hasShareIntent: false, shareIntent: null, resetShareIntent: () => {} };
function noShare() { return NONE; }

const useShareIntentSafe = realHook || noShare;

// Returns { path, mimeType } of the first shared picture (or null) and clear() to forget it.
export default function useSharedPhoto() {
  const r = useShareIntentSafe({ resetOnBackground: true, disabled: false });
  const files = (r && r.hasShareIntent && r.shareIntent && Array.isArray(r.shareIntent.files)) ? r.shareIntent.files : [];
  const img = files.find((f) => f && f.path && /^image\//i.test(String(f.mimeType || 'image/jpeg')));
  return {
    photo: img ? { path: img.path, mimeType: img.mimeType || 'image/jpeg' } : null,
    clear: () => { try { r.resetShareIntent(); } catch (e) { /* ignore */ } },
  };
}

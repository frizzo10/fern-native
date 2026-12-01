// Shrinks a photo on the phone, only when this app build contains the image-manipulator native module.
// requireOptionalNativeModule returns null (never throws) on a build without it, and the JS package is only
// required when the native half is present, so this file is safe to load on every build.
import { requireOptionalNativeModule } from 'expo';

let Manip = null;
try {
  if (requireOptionalNativeModule('ExpoImageManipulator')) {
    // eslint-disable-next-line global-require
    Manip = require('expo-image-manipulator');
  }
} catch (e) {
  Manip = null;
}

export const canShrink = Boolean(Manip && Manip.manipulateAsync);

// Returns { uri, base64 } of a JPEG at most maxWidth wide, or null when shrinking is not available or fails.
export async function shrinkToJpeg(uri, maxWidth = 1024, compress = 0.6) {
  if (!canShrink || !uri) return null;
  try {
    const r = await Manip.manipulateAsync(uri, [{ resize: { width: maxWidth } }], {
      compress,
      format: Manip.SaveFormat ? Manip.SaveFormat.JPEG : 'jpeg',
      base64: true,
    });
    return r && r.base64 ? { uri: r.uri, base64: r.base64 } : null;
  } catch (e) {
    return null;
  }
}

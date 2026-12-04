// Reads the newest photo in the phone's Photos library (e.g. a picture the Meta glasses saved there),
// only when this app build contains the media-library native module. requireOptionalNativeModule returns
// null (never throws) on a build without it, and the JS package is only required when the native half is
// present, so this file is safe to load on every build (same pattern as imageShrink.js).
import { requireOptionalNativeModule } from 'expo';
import { shrinkToJpeg } from './imageShrink';

let ML = null;
try {
  if (requireOptionalNativeModule('ExpoMediaLibrary')) {
    // eslint-disable-next-line global-require
    ML = require('expo-media-library/legacy');
  }
} catch (e) {
  ML = null;
}

export const latestPhotoAvailable = Boolean(ML && ML.getAssetsAsync);

// Returns { base64, mimeType, uri, takenAt } of the newest photo, shrunk to a JPEG at most maxWidth wide.
// Throws an Error with a plain reason when it cannot.
export async function getLatestPhoto(maxWidth = 1800) {
  if (!latestPhotoAvailable) throw new Error('This version of Fern cannot read your photos yet.');
  const perm = await ML.requestPermissionsAsync(false);
  if (!perm || !perm.granted) throw new Error('perm');
  const page = await ML.getAssetsAsync({ first: 1, mediaType: [ML.MediaType.photo], sortBy: [[ML.SortBy.creationTime, false]] });
  const asset = page && page.assets && page.assets[0];
  if (!asset) throw new Error(perm.accessPrivileges === 'limited' ? 'limited' : 'none');
  const info = await ML.getAssetInfoAsync(asset, { shouldDownloadFromNetwork: true });
  const src = (info && (info.localUri || info.uri)) || asset.uri;
  const shrunk = await shrinkToJpeg(src, maxWidth, 0.7);
  if (!shrunk || !shrunk.base64) throw new Error('read');
  return {
    base64: shrunk.base64,
    mimeType: 'image/jpeg',
    uri: `data:image/jpeg;base64,${shrunk.base64}`,
    takenAt: Number(asset.creationTime) || 0,
  };
}

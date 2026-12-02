import * as ImagePicker from 'expo-image-picker';
import { canShrink, shrinkToJpeg } from '../utils/imageShrink';

function normalizeAsset(asset) {
    if (!asset) return null;

    return {
        uri: asset.uri,
        base64: asset.base64 || null,
        mimeType: asset.mimeType || 'image/jpeg',
        width: asset.width,
        height: asset.height,
    };
}

// Shrinks the picked photo to a JPEG at most maxWidth wide when this build has the image-manipulator
// native module (imageShrink.js checks with requireOptionalNativeModule, so older builds just skip it).
// Without this a full-size screenshot (PNG) is several MB and the server answers 413 (too large).
async function shrinkAsset(asset, maxWidth) {
    if (!asset || !maxWidth || !canShrink) return asset;
    const w = asset.width && asset.width < maxWidth ? asset.width : maxWidth;
    const out = await shrinkToJpeg(asset.uri, w, 0.6);
    if (!out) return asset;
    return { ...asset, uri: out.uri, base64: out.base64, mimeType: 'image/jpeg', width: w, height: undefined };
}

async function pickFromSource(launchFn, requestPermissionFn, { quality = 0.6, maxWidth, onStage } = {}) {
    // onStage (optional) reports each step so a picker that never opens can be located on the phone.
    onStage?.('2. asking permission');
    const { status } = await requestPermissionFn();
    onStage?.(`3. permission answer: ${status}`);
    if (status !== 'granted') {
        return { canceled: true, permissionDenied: true, photo: null };
    }

    onStage?.('4. opening camera/photos');
    const result = await launchFn({
        mediaTypes: ['images'],
        base64: true,
        quality,
        allowsEditing: false,
    });
    onStage?.(`5. picker closed (canceled: ${Boolean(result?.canceled)})`);

    if (result.canceled || !result.assets?.length) {
        return { canceled: true, permissionDenied: false, photo: null };
    }

    return { canceled: false, permissionDenied: false, photo: normalizeAsset(await shrinkAsset(result.assets[0], maxWidth)) };
}

export async function pickPhotoFromCamera(options = {}) {
    return pickFromSource(
        ImagePicker.launchCameraAsync,
        ImagePicker.requestCameraPermissionsAsync,
        options
    );
}

export async function pickPhotoFromLibrary(options = {}) {
    return pickFromSource(
        ImagePicker.launchImageLibraryAsync,
        ImagePicker.requestMediaLibraryPermissionsAsync,
        options
    );
}

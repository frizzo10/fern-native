// Meta glasses (test). Talks straight to the native "EMWDAT" module (from @chrisgocode/expo-meta-wearables-dat),
// which is only inside the special "glasses" test build (eas.json profile `glasses`). On every other build
// requireOptionalNativeModule returns null and everything here quietly reports "not available":
// the JS package itself is never imported, so normal builds and over-the-air updates do not need it.
import { requireOptionalNativeModule } from 'expo';
import * as FileSystem from 'expo-file-system/legacy';
import { shrinkToJpeg } from '../utils/imageShrink';

const native = requireOptionalNativeModule('EMWDAT');

export const glassesAvailable = Boolean(native);

let configured = null; // Promise once configure() has been called

export function ensureConfigured() {
  if (!native) return Promise.reject(new Error('glasses not in this build'));
  if (!configured) {
    configured = Promise.resolve(native.configure()).catch((e) => { configured = null; throw e; });
  }
  return configured;
}

export function onGlassesEvent(name, fn) {
  if (!native || typeof native.addListener !== 'function') return () => {};
  try {
    const sub = native.addListener(name, fn);
    return () => { try { sub && sub.remove && sub.remove(); } catch (e) { /* ignore */ } };
  } catch (e) {
    return () => {};
  }
}

export async function getGlassesStatus() {
  if (!native) return { available: false };
  await ensureConfigured();
  let registration = 'unavailable';
  let camera = 'denied';
  let devices = [];
  try { registration = await native.getRegistrationStateAsync(); } catch (e) { /* keep default */ }
  try { devices = (await native.getDevices()) || []; } catch (e) { /* keep default */ }
  if (registration === 'registered') {
    try { camera = await native.checkPermissionStatus('camera'); } catch (e) { /* keep default */ }
  }
  return { available: true, registration, camera, devices };
}

// Opens the Meta AI app so the person can allow Fern; the answer comes back through the app link.
export async function connectGlasses() {
  await ensureConfigured();
  return native.startRegistration();
}

export async function disconnectGlasses() {
  await ensureConfigured();
  return native.startUnregistration();
}

export async function allowGlassesCamera() {
  await ensureConfigured();
  return native.requestPermission('camera');
}

// One live camera session while shopping mode is open. Taps on the glasses (experimental "inputs") call onTap;
// if the glasses or SDK refuse inputs, the phone button still works.
export async function startLookSession({ onTap } = {}) {
  await ensureConfigured();
  const sessionId = await native.createSession(null);
  await native.startSession(sessionId);
  await native.addCameraToSession(sessionId, { resolution: 'medium', frameRate: 15 });
  let tapsOn = false;
  let unTap = () => {};
  if (onTap) {
    try {
      await native.addInputsToSession(sessionId, { sources: ['captouch', 'captureButton'], consumeBack: false });
      tapsOn = true;
      unTap = onGlassesEvent('onInputEvent', (e) => {
        if (!e || e.sessionId !== sessionId) return;
        if (e.type === 'select' || (e.type === 'capture' && e.pressType === 'shortPress')) onTap();
      });
    } catch (e) {
      tapsOn = false;
    }
  }
  return {
    sessionId,
    tapsOn,
    stop: async () => {
      unTap();
      try { await native.stopSession(sessionId); } catch (e) { /* already stopped */ }
    },
  };
}

// Takes one photo from the running glasses stream and returns it as a small base64 JPEG.
export async function captureLook(timeoutMs = 12000) {
  await ensureConfigured();
  const filePath = await new Promise((resolve, reject) => {
    let done = false;
    let off = () => {};
    let offErr = () => {};
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); off(); offErr(); fn(v); };
    const timer = setTimeout(() => finish(reject, new Error('the glasses did not send a photo')), timeoutMs);
    off = onGlassesEvent('onPhotoCaptured', (p) => finish(resolve, p && p.filePath));
    offErr = onGlassesEvent('onStreamError', (e) => {
      if (e && /photoCapture/i.test(String(e.type || e.error || ''))) finish(reject, new Error('photo capture failed'));
    });
    Promise.resolve(native.capturePhoto('jpeg')).catch((e) => finish(reject, e));
  });
  if (!filePath) throw new Error('the glasses did not send a photo');
  const uri = String(filePath).startsWith('file://') ? filePath : `file://${filePath}`;
  const small = await shrinkToJpeg(uri, 1024, 0.6);
  if (small) return small.base64;
  return FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
}

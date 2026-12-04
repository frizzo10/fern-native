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
// The SDK starts sessions and streams asynchronously and reports failures (e.g. noEligibleDevice) as events, not as
// thrown errors, so this waits for the session to be "started" and the stream to be "streaming" before saying ready.
// onStatus(text) gets each step for the on-screen line; onLost(reason) fires if the session or stream dies later.
// Plain reason why the toolkit will not use these glasses. Meta's rule: a session needs a device that is
// connected AND compatible (glasses firmware vs this app's toolkit version, 1.0.1 in the glasses build).
function explainDevice(d) {
  const c = String((d && d.compatibility) || '');
  const link = String((d && d.linkState) || '?');
  const worn = String((d && d.donState) || '?');
  const hinge = String((d && d.hingeState) || '?');
  let why = '';
  if (c === 'sdkUpdateRequired') why = 'your glasses are newer than Fern\'s glasses toolkit: Fern needs a new glasses build';
  else if (c === 'deviceUpdateRequired') why = 'your glasses need a software update in the Meta AI app';
  else if (c === 'undefined' || !c) why = 'the glasses have not told Fern their version yet';
  return `${why ? `${why}; ` : ''}link ${link}, compat ${c || '?'}, worn ${worn}, hinge ${hinge}`;
}

export async function startLookSession({ onTap, onStatus, onLost, resolution = 'medium' } = {}) {
  await ensureConfigured();
  const tell = (x) => { try { if (onStatus) onStatus(x); } catch (e) { /* ignore */ } };
  let sessionId = null;
  let sessState = 'idle';
  let sessErr = null;
  let streamState = '';
  let streamErr = null;
  let ready = false;
  let ended = false;
  const offs = [];
  const lose = (why) => {
    if (!ready || ended) return;
    ended = true;
    try { if (onLost) onLost(why); } catch (e) { /* ignore */ }
  };
  offs.push(onGlassesEvent('onDeviceSessionStateChange', (e) => {
    if (!e || e.sessionId !== sessionId) return;
    sessState = e.state;
    if (!ready) tell(`session ${e.state}`);
    if (e.state === 'stopped') lose('session stopped');
  }));
  offs.push(onGlassesEvent('onDeviceSessionError', (e) => {
    if (!e || e.sessionId !== sessionId) return;
    sessErr = e.error || e.message || 'session error';
    lose(sessErr);
  }));
  offs.push(onGlassesEvent('onStreamStateChange', (e) => {
    if (!e || (e.sessionId && e.sessionId !== sessionId)) return;
    streamState = e.state;
    if (!ready) tell(`camera ${e.state}`);
    if (e.state === 'stopped') lose('camera stopped');
  }));
  offs.push(onGlassesEvent('onStreamError', (e) => {
    const type = String((e && (e.type || e.error)) || 'stream error');
    if (/photoCapture/i.test(type)) return; // handled by captureLook
    streamErr = type;
    lose(type);
  }));
  const cleanup = () => { offs.forEach((f) => f()); };
  const waitFor = (ok, failed, ms, label) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const f = failed();
      if (f) { reject(new Error(f)); return; }
      if (ok()) { resolve(); return; }
      if (Date.now() - t0 > ms) { reject(new Error(`${label} timed out`)); return; }
      setTimeout(tick, 200);
    };
    tick();
  });
  try {
    tell('looking for your glasses');
    // The toolkit checks for glasses against its current device list the moment a session is created, and that list
    // can still be empty right after the app (or the toolkit) starts, or while the glasses wake up: that answers
    // "No eligible device available" (field test 2026-12-02, glasses on and connected). So wait for a device to show,
    // and retry the create a few times, for up to ~12 s.
    let devices = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      try { devices = (await native.getDevices()) || []; } catch (e) { devices = []; }
      // Wait for glasses that are actually linked (a listed but disconnected pair cannot take a photo).
      if (devices.some((d) => d && d.linkState === 'connected')) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    // Field test 2026-12-03 (Add a recipe with the glasses): "No eligible device available" with no device details,
    // i.e. the session was created but then failed with that error while starting (an event, not a throw), and the
    // old code gave up at once. Now the whole create + start is retried, alternating the automatic picker (what
    // worked before) and the named glasses, for up to 6 tries.
    let lastErr = null;
    let started = false;
    for (let i = 0; i < 6 && !started; i += 1) {
      sessionId = null;
      sessState = 'idle';
      sessErr = null;
      try {
        const pick = (devices || []).find((d) => d && d.identifier && d.linkState === 'connected' && d.compatibility === 'compatible')
          || (devices || []).find((d) => d && d.identifier);
        const useNamed = Boolean(pick) && i % 2 === 1;
        sessionId = await native.createSession(useNamed ? String(pick.identifier) : null);
        await native.startSession(sessionId);
        await waitFor(() => sessState === 'started', () => sessErr || (sessState === 'stopped' ? 'session stopped' : null), 20000, 'session start');
        started = true;
      } catch (e) {
        lastErr = e;
        if (sessionId) { try { await native.stopSession(sessionId); } catch (er) { /* ignore */ } }
        sessionId = null;
        const msg = String((e && e.message) || e);
        if (!/eligible|stopped|timed out/i.test(msg)) throw e;
        tell('waiting for your glasses');
        await new Promise((r) => setTimeout(r, 1500));
        try { devices = (await native.getDevices()) || []; } catch (er) { /* keep */ }
      }
    }
    if (!started) {
      let seen = '';
      try { seen = devices.length ? ` (${explainDevice(devices.find((d) => d && d.linkState === 'connected') || devices[0])})${devices.some((d) => d && d.linkState === 'connected') ? '' : ': your glasses are not connected to the phone right now. Open the Meta AI app, wait until it shows them connected, then try again'}` : ' (the toolkit sees no glasses: open the Meta AI app, check they are on, unfolded and connected)'; } catch (e) { /* ignore */ }
      throw new Error(`${String((lastErr && lastErr.message) || lastErr || 'No eligible device available')}${seen}`);
    }
    tell('starting the camera');
    try {
      await native.addCameraToSession(sessionId, { resolution, frameRate: 15 });
    } catch (e) {
      if (resolution === 'medium') throw e;
      await native.addCameraToSession(sessionId, { resolution: 'medium', frameRate: 15 }); // 'high' refused: use the usual size
    }
    await waitFor(() => streamState === 'streaming', () => streamErr || sessErr || (streamState === 'stopped' ? 'camera stopped' : null), 20000, 'camera start');
  } catch (e) {
    cleanup();
    if (sessionId) { try { await native.stopSession(sessionId); } catch (er) { /* ignore */ } }
    throw e;
  }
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
  ready = true;
  return {
    sessionId,
    tapsOn,
    stop: async () => {
      ended = true;
      unTap();
      cleanup();
      try { await native.stopSession(sessionId); } catch (e) { /* already stopped */ }
      purgeLookPhotos();
    },
  };
}

// Takes one photo from the running glasses stream and returns it as a small base64 JPEG.
export async function captureLook(timeoutMs = 12000, maxWidth = 1400) {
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
  pendingPhotos.add(uri);
  try {
    const small = await shrinkToJpeg(uri, maxWidth, 0.6);
    if (small) {
      if (small.uri) pendingPhotos.add(small.uri);
      return small.base64;
    }
    return await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  } finally {
    // The photo is only needed in memory to send it once: delete the files from the phone right away.
    purgeLookPhotos();
  }
}

// Every glasses photo file this app run has made and not yet deleted (the glasses' original and the shrunk copy).
const pendingPhotos = new Set();

// Deletes every glasses photo file still on the phone. Called after each photo and when a trip / session ends.
export async function purgeLookPhotos() {
  const list = Array.from(pendingPhotos);
  await Promise.all(list.map(async (u) => {
    try {
      await FileSystem.deleteAsync(u, { idempotent: true });
      pendingPhotos.delete(u);
    } catch (e) { /* try again at the next purge */ }
  }));
}

// One photo of a paper circular through the glasses (flyer scan): its own short session at the highest stream size,
// a spoken-free countdown so the person can look at the page, one photo, then the session is closed.
// onStatus({ step: 'connect' | 'look', n }) drives the on-screen line. Returns { base64, mimeType }.
export async function captureFlyerPhoto({ onStatus, countdown = 3 } = {}) {
  const tell = (x) => { try { if (onStatus) onStatus(x); } catch (e) { /* ignore */ } };
  tell({ step: 'connect' });
  const session = await startLookSession({ resolution: 'high' });
  try {
    for (let n = countdown; n > 0; n -= 1) {
      tell({ step: 'look', n });
      await new Promise((r) => setTimeout(r, 1000));
    }
    tell({ step: 'look', n: 0 });
    const base64 = await captureLook(15000, 1800);
    return { base64, mimeType: 'image/jpeg' };
  } finally {
    await session.stop();
  }
}

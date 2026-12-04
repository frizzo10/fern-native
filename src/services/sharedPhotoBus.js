// Holds the picture another app shared to Fern (share sheet) until the Find screen picks it up.
// Kept in memory only: the photo is not stored on the phone by Fern.
let pending = null;
export function setSharedPhoto(photo) { pending = photo ? { ...photo, at: Date.now() } : null; }
export function takeSharedPhoto() { const p = pending; pending = null; return p; }

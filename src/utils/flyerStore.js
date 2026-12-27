// Which saved store is the user at, and is that store's flyer already scanned this week?
// A saved store looks like "Publix - Blowing Rock" or "Harris Teeter # 1066"; a scan's store is whatever the
// flyer printed ("Lowes Foods"). We compare by chain name, so every Publix shares one flyer.
export function chainKey(name) {
  return String(name || '').toLowerCase().split(/ - |#/)[0].replace(/[^a-z0-9]/g, '');
}

// The same chain in another town is saved as its own store: "Harris Teeter · Morehead City". The town is part of the
// name everywhere (title, sale items, cleared marks, taps), so its chainKey differs from the plain "Harris Teeter".
export const TOWN_MARK = ' · ';
export const townOf = (name) => String(name || '').split(TOWN_MARK)[1]?.trim() || '';
// "Harris Teeter · Morehead City" -> "Harris Teeter" (to say it aloud, look up coupons, compare with an ad).
export const brandOf = (name) => String(name || '').split(TOWN_MARK)[0].split(/ - |#/)[0].trim();

// Same chain, whatever the town ("Lowes Foods" / "Lowes Foods #101" / "Harris Teeter · Morehead City").
export function sameBrand(a, b) {
  const x = chainKey(brandOf(a));
  const y = chainKey(brandOf(b));
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}
// Same chain AND same town.
export const sameStore = (a, b) => sameBrand(a, b) && chainKey(townOf(a)) === chainKey(townOf(b));

export function dealsForStore(deals, storeName) {
  if (!chainKey(storeName)) return [];
  return (deals || []).filter((d) => sameStore(d.store, storeName));
}

// An older "add a store" could save several chains as ONE entry ("Publix, Lowe's Foods, Walmart and Harris Teeter"),
// so Home showed a single unclear row. Split those into one entry per store. The first keeps the saved location;
// the others have none (no arrival alerts until "use my location" is tapped on that row) so they cannot all fire at once.
export function splitCombinedStores(stores) {
  let changed = false;
  const out = [];
  const seen = new Set();
  (stores || []).forEach((s) => {
    const parts = String(s?.name || '').split(/\s*,\s*|\s+and\s+/i).map((p) => p.trim()).filter(Boolean);
    const list = parts.length >= 2 && parts.every((p) => p.length >= 3)
      ? parts.map((p, i) => (i === 0 ? { ...s, name: p } : { name: p, address: s.address }))
      : [s];
    if (list.length > 1) changed = true;
    list.forEach((e) => {
      const k = String(e?.name || '').trim().toLowerCase();
      if (list.length > 1 && seen.has(k)) { changed = true; return; }
      seen.add(k);
      out.push(e);
    });
  });
  return { stores: out, changed };
}

export function meters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Saved store within `maxMeters` of the position, or null.
export function storeAtPosition(stores, coords, maxMeters = 400) {
  if (!coords) return null;
  let best = null;
  let bestD = Infinity;
  (stores || []).forEach((s) => {
    const lat = Number(s.lat);
    const lng = Number(s.lng ?? s.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const d = meters(coords.latitude, coords.longitude, lat, lng);
    if (d < bestD) { bestD = d; best = s; }
  });
  return best && bestD <= maxMeters ? best : null;
}

// Which saved store Home is about. pos = { lat, lng, zip, town } or null when the phone's place isn't known.
//   the store you just arrived at > the one picked on this visit > a store near you (picked before, else most tapped,
//   else nearest) > `away`: in the US but no saved store within reach > without a place: picked before, else most tapped.
export const NEAR_METERS = 80000;
export function pickMainStore({ stores, here, picked, chosen, taps, pos }) {
  const list = (stores || []).filter((s) => s && s.name);
  const find = (name, from = list) => (name ? from.find((s) => chainKey(s.name) && chainKey(s.name) === chainKey(name)) : null) || null;
  const mostTapped = (from) => {
    let best = null; let n = 0;
    from.forEach((s) => { const c = (taps && taps[String(s.name).split(/ - |#/)[0].trim().toLowerCase()]) || 0; if (c > n) { n = c; best = s; } });
    return best;
  };
  const at = find(here);
  if (at) return { store: at, isHere: true, away: false };
  const now = find(picked);
  if (now) return { store: now, isHere: false, away: false };
  if (pos) {
    const placed = list.map((s) => ({ s, lat: Number(s.lat ?? NaN), lng: Number(s.lng ?? s.lon ?? NaN) })).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng))
      .map((x) => ({ s: x.s, d: meters(pos.lat, pos.lng, x.lat, x.lng) })).sort((a, b) => a.d - b.d);
    const near = placed.filter((x) => x.d <= NEAR_METERS).map((x) => x.s);
    if (near.length) return { store: find(chosen, near) || mostTapped(near) || near[0], isHere: false, away: false };
    // Away from every saved store: keep showing the usual one (a town name in the store's place confused people);
    // `away` only adds a "scan a local ad" link.
    if (placed.length && pos.zip) return { store: find(chosen) || mostTapped(list) || list[0] || null, isHere: false, away: true };
  }
  return { store: find(chosen) || mostTapped(list) || list[0] || null, isHere: false, away: false };
}

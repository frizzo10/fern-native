// Scan first, store second (2026-12-25): the store's name is on the ad, so a scan adds the store by itself.
// scanCircular calls resolveScannedStore after it reads an ad; Home listens (subscribeStoresChanged) to show it and sync it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { NEAR_METERS, TOWN_MARK, brandOf, chainKey, meters, sameBrand, sameStore, townOf } from '../utils/flyerStore';
import { defaultScanZip, zipFromAddress } from '../utils/storeZip';
import { findStoreLocationByZip } from './storeLookupService';

let listener = null;
export function subscribeStoresChanged(fn) {
  listener = fn;
  return () => { if (listener === fn) listener = null; };
}

const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]).catch(() => null);
const loadStores = async () => {
  try { const v = JSON.parse((await AsyncStorage.getItem('cpc_user_stores')) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
};
async function saveStores(next) {
  await AsyncStorage.setItem('cpc_user_stores', JSON.stringify(next));
  try {
    const cache = JSON.parse((await AsyncStorage.getItem('fern_sync_cache')) || '{}');
    await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, userStores: next }));
  } catch (e) { /* the store list itself is saved */ }
  if (listener) listener(next);
}

// Where the phone is: { lat, lng, zip, town }, or null. Never asks for permission. zip/town are '' outside the US.
let placeMemo = null; // { at, value }: the town is looked up again only after an hour or 3 km
export async function whereAmI() {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm?.granted) return null;
    const pos = (await within(Location.getLastKnownPositionAsync({ maxAge: 1800000 }), 1500))
      || (await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 4000));
    if (!pos?.coords) return null;
    const { latitude: lat, longitude: lng } = pos.coords;
    if (placeMemo && Date.now() - placeMemo.at < 3600000 && meters(lat, lng, placeMemo.value.lat, placeMemo.value.lng) < 3000) return placeMemo.value;
    const [place] = (await within(Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }), 4000)) || [];
    const zip = String(place?.postalCode || '').slice(0, 5);
    const us = place?.isoCountryCode === 'US' && /^\d{5}$/.test(zip);
    const value = { lat, lng, zip: us ? zip : '', town: us ? String(place?.city || '').trim() : '' };
    if (place) placeMemo = { at: Date.now(), value };
    return value;
  } catch (e) { return null; }
}

// The ZIP a scan belongs to: the picked store's own, else where the phone is, else the first saved store's.
export async function scanZip(pickedStore) {
  if (pickedStore) {
    const mine = (await loadStores()).filter((x) => sameStore(x?.name, pickedStore));
    const s = mine.find((x) => zipFromAddress(x?.address));
    if (s) return zipFromAddress(s.address);
    // A saved store whose address has no ZIP is filed with the other saved stores, not wherever the phone is today.
    if (mine.length) { const z = await defaultScanZip(); if (z) return z; }
  }
  return (await whereAmI())?.zip || (await defaultScanZip());
}

const GENERIC = /^(unknown.*|store|grocery( store)?|supermarket|weekly ?ad|n\/?a|none|null)$/i;
const SAME_TOWN_METERS = 40000;
const region = (z) => String(z || '').slice(0, 3); // the server shares ads inside the same first 3 ZIP digits
// "5000 US-70, Morehead City, NC 28557, USA" -> "Morehead City"
const townFromAddress = (a) => (String(a || '').match(/([^,]+),\s*[A-Z]{2}\b(?:\s+\d{5})?/) || [])[1]?.trim() || '';

// Is this found store the same as one already saved, or the chain's store in another town? -> { match } or { name }
// (name = "Harris Teeter · Morehead City"; just the chain's name when none of the chain is saved).
export function placeInStores(stores, chain, found, zip, town) {
  const mine = (stores || []).filter((s) => sameBrand(s?.name, chain));
  if (!mine.length) return { name: chain };
  const far = (s) => {
    const la = Number(s?.lat ?? NaN); const lo = Number(s?.lng ?? s?.lon ?? NaN);
    if (found && Number.isFinite(la) && Number.isFinite(lo)) return meters(found.lat, found.lng ?? found.lon, la, lo);
    const z = zipFromAddress(s?.address);
    return z && zip && region(z) !== region(zip) ? Infinity : 0; // can't measure: same mail region = same store
  };
  const best = mine.map((s) => ({ s, d: far(s) })).sort((a, b) => a.d - b.d)[0];
  if (best.d <= SAME_TOWN_METERS) return { match: best.s };
  const where = townFromAddress(found?.address) || town || zip;
  if (!where) return { match: mine[0] };
  const name = `${brandOf(chain)}${TOWN_MARK}${where}`.slice(0, 60);
  const same = mine.find((s) => sameStore(s.name, name));
  return same ? { match: same } : { name };
}

// Works out which store an ad belongs to and saves it when it is new. -> { name, added }
// name = what the sale items are filed under; added = the new store, or null.
export async function resolveScannedStore({ name, zip, token, itemCount }) {
  const clean = brandOf(String(name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ')).slice(0, 60);
  const same = { name, added: null };
  if (chainKey(clean).length < 3 || GENERIC.test(clean) || !(itemCount >= 3)) return same;
  // Filed under the ad's own name for the plain store, or the full "chain · town" name for one in another town.
  const matched = (s) => ({ name: townOf(s.name) ? s.name : name, added: null, store: s });
  const mine = (await loadStores()).filter((s) => sameBrand(s?.name, clean));
  const us = /^\d{5}$/.test(zip || '');
  if (mine.length && !us) return matched(mine[0]);
  const sameZip = mine.find((s) => zipFromAddress(s?.address) === zip);
  if (sameZip) return matched(sameZip);
  let found = us ? await findStoreLocationByZip(clean, zip, token).catch(() => null) : null;
  const at = found && zipFromAddress(found.address);
  if (at && at.slice(0, 2) !== zip.slice(0, 2)) {
    // The nearest one is in another part of the country: an old or borrowed ad, not a store near this ZIP.
    if (!mine.length) return same;
    found = null;
  }
  const stores = await loadStores(); // again: the lookup took a few seconds
  // No address found: measure from the phone itself when the ad is from where it is.
  const me = found ? null : await whereAmI();
  const local = me?.zip === zip ? me : null;
  const spot = placeInStores(stores, clean, found || local, zip, local?.town || '');
  if (spot.match) return matched(spot.match);
  // Without a location the store still works; arrival alerts start once "Use my location" is tapped for it.
  const store = found ? { lat: found.lat, lng: found.lng, name: spot.name, address: found.address } : { name: spot.name, address: zip || '' };
  await saveStores([...stores, store]);
  return { name: townOf(spot.name) ? spot.name : name, added: store, store };
}

// The saved store of this chain that is nearest to where the phone is ("Harris Teeter" at the beach ->
// "Harris Teeter · Morehead City"); the name unchanged when there is only the plain one.
export async function localStoreName(name) {
  const mine = (await loadStores()).filter((s) => sameBrand(s?.name, name));
  if (!mine.some((s) => townOf(s.name))) return name;
  const zip = await scanZip();
  const s = mine.find((x) => region(zipFromAddress(x.address)) === region(zip));
  return s && townOf(s.name) ? s.name : name;
}

// About to scan with this store's page open, but the phone is far from it: { town, zip } of where the phone is, else null.
export async function farFromStore(store) {
  const la = Number(store?.lat ?? NaN); const lo = Number(store?.lng ?? store?.lon ?? NaN);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  const me = await whereAmI();
  return me?.zip && meters(me.lat, me.lng, la, lo) > NEAR_METERS ? { town: me.town || me.zip, zip: me.zip } : null;
}

export async function undoScannedStore(store) {
  const stores = await loadStores();
  const next = stores.filter((s) => !(s?.name === store?.name && s?.address === store?.address));
  if (next.length !== stores.length) await saveStores(next);
}

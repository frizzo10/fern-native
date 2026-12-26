// Scan first, store second (2026-12-25): the store's name is on the ad, so a scan adds the store by itself.
// scanCircular calls addScannedStore after it reads an ad; Home listens (subscribeStoresChanged) to show it and sync it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { chainKey } from '../utils/flyerStore';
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
const sameChain = (a, b) => { const x = chainKey(a); const y = chainKey(b); return !!x && !!y && (x === y || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y))); };

async function saveStores(next) {
  await AsyncStorage.setItem('cpc_user_stores', JSON.stringify(next));
  try {
    const cache = JSON.parse((await AsyncStorage.getItem('fern_sync_cache')) || '{}');
    await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, userStores: next }));
  } catch (e) { /* the store list itself is saved */ }
  if (listener) listener(next);
}

// The US ZIP the phone is in. Never asks for permission: '' when location isn't allowed, is slow, or is abroad.
async function zipHere() {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm?.granted) return '';
    const pos = (await within(Location.getLastKnownPositionAsync({ maxAge: 3600000 }), 1500))
      || (await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 4000));
    if (!pos?.coords) return '';
    const [place] = (await within(Location.reverseGeocodeAsync({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }), 4000)) || [];
    const zip = String(place?.postalCode || '').slice(0, 5);
    return place?.isoCountryCode === 'US' && /^\d{5}$/.test(zip) ? zip : '';
  } catch (e) { return ''; }
}

// The ZIP a scan belongs to: the picked store's own, else where the phone is, else the first saved store's.
export async function scanZip(pickedStore) {
  if (pickedStore) {
    const mine = (await loadStores()).filter((x) => sameChain(x?.name, pickedStore));
    const s = mine.find((x) => zipFromAddress(x?.address));
    if (s) return zipFromAddress(s.address);
    // A saved store whose address has no ZIP is filed with the other saved stores, not wherever the phone is today.
    if (mine.length) { const z = await defaultScanZip(); if (z) return z; }
  }
  return (await zipHere()) || (await defaultScanZip());
}

const GENERIC = /^(unknown.*|store|grocery( store)?|supermarket|weekly ?ad|n\/?a|none|null)$/i;

// Saves the store read off an ad when none of its chain is saved yet. -> the new store, or null.
export async function addScannedStore({ name, zip, token, itemCount }) {
  const clean = String(name || '').split(/ - |#/)[0].replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (chainKey(clean).length < 3 || GENERIC.test(clean) || !(itemCount >= 3)) return null;
  if ((await loadStores()).some((s) => sameChain(s?.name, clean))) return null;
  let found = null;
  if (/^\d{5}$/.test(zip || '')) {
    found = await findStoreLocationByZip(clean, zip, token).catch(() => null);
    const at = found && zipFromAddress(found.address);
    // The nearest one is in another part of the country: an old or borrowed ad, not this shopper's store.
    if (at && at.slice(0, 2) !== zip.slice(0, 2)) return null;
  }
  // Without a location the store still works; arrival alerts start once "Use my location" is tapped for it.
  const store = found ? { lat: found.lat, lng: found.lng, name: clean, address: found.address } : { name: clean, address: zip || '' };
  const stores = await loadStores(); // again: the lookup took a few seconds
  if (stores.some((s) => sameChain(s?.name, clean))) return null;
  await saveStores([...stores, store]);
  return store;
}

export async function undoScannedStore(store) {
  const stores = await loadStores();
  const next = stores.filter((s) => !(s?.name === store?.name && s?.address === store?.address));
  if (next.length !== stores.length) await saveStores(next);
}

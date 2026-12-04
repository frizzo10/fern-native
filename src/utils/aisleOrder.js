// The order of store sections for each store (every store is laid out differently: produce first, beer and wine
// first, deli first...). Device-only AsyncStorage `fern_aisle_order` = { [chain name lower-cased or '_any']: [aisle keys] }.
// orderedAisles(order) -> AISLES in that order (sections not in the saved list keep their usual place after it).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AISLES } from './aisles';

const KEY = 'fern_aisle_order';
const listeners = new Set();

export const storeOrderKey = (store) => String(store || '').split(/ - |#/)[0].trim().toLowerCase() || '_any';

async function readAll() {
  try { const v = JSON.parse((await AsyncStorage.getItem(KEY)) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}

export async function loadAisleOrder(store) {
  const all = await readAll();
  const k = storeOrderKey(store);
  const o = all[k] || (k !== '_any' ? all._any : null);
  return Array.isArray(o) ? o : null;
}

export async function saveAisleOrder(store, keys) {
  const all = await readAll();
  const k = storeOrderKey(store);
  if (keys && keys.length) all[k] = keys; else delete all[k];
  try { await AsyncStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* device-only, best effort */ }
  listeners.forEach((fn) => { try { fn(k); } catch (e) { /* ignore */ } });
}

export function subscribeAisleOrder(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function orderedAisles(order) {
  if (!Array.isArray(order) || !order.length) return AISLES;
  const pos = new Map(order.map((k, i) => [k, i]));
  const base = new Map(AISLES.map((a, i) => [a.key, i]));
  return [...AISLES].sort((a, b) => {
    const pa = pos.has(a.key) ? pos.get(a.key) : 1000 + base.get(a.key);
    const pb = pos.has(b.key) ? pos.get(b.key) : 1000 + base.get(b.key);
    return pa - pb;
  });
}

// Spoken / typed section names -> aisle key ("beer", "the deli", "vegetables", "cerveza"...).
const WORDS = [
  ['alcohol', /\b(beer|wine|alcohol|liquor|spirits|cerveza|vino|licor)/i],
  ['deli', /\b(deli|charcuter|prepared)/i],
  ['produce', /\b(produce|vegetable|veggie|fruit|frutas|verduras)/i],
  ['bakery', /\b(baker|bread|panader|pan\b)/i],
  ['meat', /\b(meat|seafood|fish|butcher|carne|mariscos)/i],
  ['dairy', /\b(dairy|milk|cheese|eggs|l[aá]cteos|leche)/i],
  ['frozen', /\b(frozen|freezer|congelad)/i],
  ['pantry', /\b(pantry|canned|dry goods|cereal|despensa)/i],
  ['beverages', /\b(drinks?|beverage|soda|juice|bebidas)/i],
  ['household', /\b(household|paper|cleaning|hogar|limpieza)/i],
  ['health', /\b(health|beauty|pharmacy|salud|belleza)/i],
  ['other', /\b(other|otros)\b/i],
];
export function aisleKeyFromWords(text) {
  const s = String(text || '');
  const hit = WORDS.find(([, re]) => re.test(s));
  return hit ? hit[0] : null;
}

// Move one section: to 'first', 'last', or before/after another section. Returns the new key list.
export function moveAisle(order, key, where, other) {
  const keys = orderedAisles(order).map((a) => a.key).filter((k) => k !== key);
  if (where === 'first') keys.unshift(key);
  else if (where === 'last') keys.splice(keys.indexOf('other') >= 0 ? keys.indexOf('other') : keys.length, 0, key);
  else if ((where === 'after' || where === 'before') && other && keys.includes(other)) keys.splice(keys.indexOf(other) + (where === 'after' ? 1 : 0), 0, key);
  else keys.push(key);
  return keys;
}

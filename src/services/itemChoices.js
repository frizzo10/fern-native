// "Tea" -> which tea? One card of optional choices (type, flavor, size, brand), and "your usual" next time.
// The choices are suggested by AI: they are what such a product usually comes in, not one store's shelf.
// Device-only: fern_item_options (cache of the choices), fern_usuals (what this person picked last).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { stapleKey } from '../utils/staples';

const OPTIONS_KEY = 'fern_item_options';
const USUALS_KEY = 'fern_usuals';
const MAX_KEPT = 120;

const PROMPT = 'You help a shopper in a US grocery store say which product they mean. Given a shopping list item, return ONLY JSON: {"types":[{"name":"","sizes":[""]}],"flavors":[""],"brands":[""]}. "types" are the forms it is sold in (tea: Tea bags, Bottled, K-Cups, Loose), each with 2-4 common package sizes for that form. "flavors" are up to 6 flavors or varieties. "brands" are up to 5 widely sold brands. At most 4 types. Keep every label under 20 characters. Use an empty array for anything that does not apply. If it is something people just pick up without choosing (fresh fruit, a vegetable, an herb), return three empty arrays. No markdown.';

async function readMap(key) {
  try {
    const m = JSON.parse((await AsyncStorage.getItem(key)) || '{}');
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  } catch (e) {
    return {};
  }
}

async function writeMap(key, map) {
  const kept = Object.entries(map).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, MAX_KEPT);
  try { await AsyncStorage.setItem(key, JSON.stringify(Object.fromEntries(kept))); } catch (e) { /* only a convenience */ }
}

// A short, plain item ("tea", "paper towels"); a full line with sizes or amounts already says what is wanted.
export function wantsChoices(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 3 && !/\d/.test(String(text));
}

const labels = (list, max) => (Array.isArray(list) ? list : [])
  .map((x) => String(x || '').replace(/[<>]/g, '').trim().slice(0, 24))
  .filter((x, i, all) => x && all.indexOf(x) === i)
  .slice(0, max);

export function parseChoices(raw) {
  const m = String(raw || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let o;
  try { o = JSON.parse(m[0]); } catch (e) { return null; }
  const types = (Array.isArray(o.types) ? o.types : [])
    .map((x) => ({ name: labels([x?.name], 1)[0] || '', sizes: labels(x?.sizes, 4) }))
    .filter((x) => x.name)
    .slice(0, 4);
  return { types, flavors: labels(o.flavors, 6), brands: labels(o.brands, 5) };
}

export const hasChoices = (o) => Boolean(o && (o.types.length || o.flavors.length || o.brands.length));

export async function fetchItemChoices({ text, locale, token }) {
  const key = `${locale === 'es' ? 'es' : 'en'}|${stapleKey(text)}`;
  const cache = await readMap(OPTIONS_KEY);
  if (cache[key]?.o) return cache[key].o;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch('https://app.clickpickandcook.com/.netlify/functions/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'FernApp/1.0 (myaifern.com)' },
      body: JSON.stringify({
        system: PROMPT + (locale === 'es' ? ' Write the labels in Spanish (keep brand names as they are).' : ''),
        messages: [{ role: 'user', content: `Item: ${text}` }],
        feature: 'fern_chat',
        locale: locale || 'en',
        token,
      }),
      signal: ctl.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const o = parseChoices((json?.content || []).filter((p) => p?.type === 'text').map((p) => p.text).join('') || json?.message || json?.reply);
    if (o) await writeMap(OPTIONS_KEY, { ...cache, [key]: { o, at: Date.now() } });
    return o;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// "Lipton · Green · Tea bags · 100 ct"
export function detailFrom({ brand, flavor, type, size } = {}) {
  return [brand, flavor, type, size].filter(Boolean).join(' · ').slice(0, 90);
}

// Sale items in this week's flyer that are this thing ("tea" -> "Lipton Tea Bags").
export function salePicks(text, deals) {
  const want = stapleKey(text).split(' ').filter(Boolean);
  if (!want.length) return [];
  return (deals || []).filter((d) => {
    const have = stapleKey(d?.name).split(' ');
    return want.every((w) => have.includes(w));
  }).slice(0, 3);
}

export function dealDetail(deal) {
  const name = String(deal?.name || '').trim();
  const brand = String(deal?.brand || '').trim();
  const full = brand && brand.toLowerCase() !== 'null' && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name;
  const unit = String(deal?.unit || '').trim();
  return [full, /\d/.test(unit) && !full.toLowerCase().includes(unit.toLowerCase()) ? unit : ''].filter(Boolean).join(' · ').slice(0, 90);
}

export async function loadUsuals() { return readMap(USUALS_KEY); }

export function usualFor(usuals, text) { return usuals?.[stapleKey(text)] || null; }

// Keeps (or, with an empty detail, forgets) the person's usual for this item.
export async function saveUsual(text, detail, picks) {
  const map = await readMap(USUALS_KEY);
  const key = stapleKey(text);
  if (!key) return map;
  if (detail) map[key] = { detail, picks: picks || null, at: Date.now() };
  else delete map[key];
  await writeMap(USUALS_KEY, map);
  return map;
}

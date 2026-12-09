// The "menu paper": the household's dinners for a few days written up as a newspaper front page.
// Builds the dinners from the phone's own copy of the plan, recipes and activities, asks the web
// `menu-paper` function to write it up (Fern writes the headline and a menu line per dish), and opens it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { normalizeRecipe } from '../utils/recipeNormalize';
import { buildDateKeys, normalizeSlot, parseDateKey } from '../utils/familyDates';

let WebBrowser = null;
try { WebBrowser = require('expo-web-browser'); } catch (e) { WebBrowser = null; }

const URL = 'https://app.clickpickandcook.com/.netlify/functions/menu-paper';
export const MENU_PAPER_NAME_KEY = 'fern_menu_paper_name';

const readJson = async (key, fallback) => {
  try { const v = JSON.parse((await AsyncStorage.getItem(key)) || 'null'); return v == null ? fallback : v; } catch (e) { return fallback; }
};
const isDinner = (m) => { const s = normalizeSlot(m); return !s || s === 'dinner'; };
const clean = (arr) => (Array.isArray(arr) ? arr : []).map((x) => String(typeof x === 'string' ? x : (x?.text || x?.item || x?.name || '')).trim())
  .filter((x) => x && !/^no (ingredients|method steps) listed/i.test(x));

// The next 30 days as local date keys, for the "starting" choice.
export function upcomingKeys(n = 14) { return buildDateKeys(n); }

// Dinners for `count` days from `startKey`: [{ dateKey, label, dinners: [{ title, time, ingredients, steps }] }].
export async function gatherDinners(startKey, count, locale) {
  const [plan, saved] = await Promise.all([readJson('rv4_meal_plan', {}), readJson('rv4_saved', [])]);
  const byTitle = new Map();
  (Array.isArray(saved) ? saved : []).forEach((r, i) => {
    const k = String(r?.title || '').trim().toLowerCase();
    if (k && !byTitle.has(k)) byTitle.set(k, normalizeRecipe(r, i));
  });
  const es = String(locale || '').startsWith('es');
  const start = parseDateKey(startKey);
  const out = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dinners = (Array.isArray(plan?.[key]) ? plan[key] : []).filter((m) => m && m.title && isDinner(m)).slice(0, 3).map((m) => {
      const r = byTitle.get(String(m.title).trim().toLowerCase());
      const own = m.recipe && typeof m.recipe === 'object' ? m.recipe : null;
      return {
        title: String(m.title),
        time: String(r?.time || own?.time || ''),
        ingredients: clean(r ? r.ingredients : own?.ingredients).slice(0, 16),
        steps: clean(r ? r.methodSteps : (own?.instructions || own?.steps)).slice(0, 6),
      };
    });
    const weekday = d.toLocaleDateString(es ? 'es' : 'en-US', { weekday: 'long' });
    const mon = d.toLocaleDateString(es ? 'es' : 'en-US', { month: 'short' });
    out.push({ dateKey: key, label: `${weekday} · ${mon} ${d.getDate()}`, dinners });
  }
  return out;
}

export async function gatherActivities(startKey, count) {
  const acts = await readJson('rv4_activities', []);
  const keys = new Set();
  const start = parseDateKey(startKey);
  for (let i = 0; i < count; i++) { const d = new Date(start); d.setDate(start.getDate() + i); keys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); }
  const seen = new Set();
  return (Array.isArray(acts) ? acts : []).filter((a) => a && keys.has(a.dateKey) && a.label)
    .map((a) => ({ dateKey: a.dateKey, label: String(a.label).slice(0, 60) }))
    .filter((a) => { const k = `${a.label}|${a.dateKey}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 30);
}

// -> { url, sent } or throws with a short reason.
export async function createMenuPaper({ token, name, days, activities, notify, locale }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, name, days, activities, notify: Boolean(notify), locale }),
      signal: ctl.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.url) throw new Error(json.error || `menu ${res.status}`);
    return json;
  } finally { clearTimeout(timer); }
}

// Opens a menu paper inside the app (Safari view), or the browser if that isn't available.
export async function openMenuPaper(url) {
  if (!url) return;
  try { if (WebBrowser?.openBrowserAsync) { await WebBrowser.openBrowserAsync(url); return; } } catch (e) { /* fall back */ }
  try { await Linking.openURL(url); } catch (e) { /* nothing else to do */ }
}

// Fern's dinner pick for tonight: once a day, when tonight has no dinner yet, Fern suggests one (a saved recipe or a new
// idea, with a reason). Yes puts it on tonight's dinner in Family Hub (and so on any calendar subscribed to the Fern link).
// A local notification at 4 PM brings it up; it is cancelled once tonight is answered or planned.
// Device-only keys: `fern_tonight_pick` { day, options, idx, answer } and `fern_tonight_pick_off` ('1' = turned off).
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { dateToKey } from '../utils/familyDates';
import { suggestAlternatives, askOptionsRaw, salvageOptions } from './autopilot';
import { loadWeekDeals } from '../utils/savings';
import { pickStarDeals } from '../utils/starDeals';
import { fetchStoreDeals, sharedStoresToDeals } from './storeDealsService';
import { zipsByStoreName } from '../utils/storeZip';

const KEY = 'fern_tonight_pick';
const OFF_KEY = 'fern_tonight_pick_off';
const PREFIX = 'fern-tonight-';
const HOUR = 16; // 4 PM
const DAYS = 7;

async function readJson(key, fallback) {
  try { const v = JSON.parse((await AsyncStorage.getItem(key)) || 'null'); return v == null ? fallback : v; } catch (e) { return fallback; }
}

export async function tonightPickOff() {
  try { return (await AsyncStorage.getItem(OFF_KEY)) === '1'; } catch (e) { return false; }
}

export async function setTonightPickOff(off) {
  try { await AsyncStorage.setItem(OFF_KEY, off ? '1' : '0'); } catch (e) { /* ignore */ }
  if (off) await cancelTonightNotices();
}

export async function tonightHasDinner() {
  const plan = await readJson('rv4_meal_plan', {});
  const today = Array.isArray(plan[dateToKey(new Date())]) ? plan[dateToKey(new Date())] : [];
  return today.some((m) => m?.title && String(m?.slot || 'Dinner').toLowerCase() === 'dinner');
}

// Today's saved state (options already fetched, which one is showing, the answer).
export async function getTodayState() {
  const s = await readJson(KEY, null);
  return s && s.day === dateToKey(new Date()) ? s : null;
}

export async function saveTodayState(patch) {
  const cur = (await getTodayState()) || { day: dateToKey(new Date()), options: [], idx: 0, answer: null };
  const next = { ...cur, ...patch, day: dateToKey(new Date()) };
  try { await AsyncStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
  return next;
}

const shortStore = (s) => String(s || '').split(/\s+-\s+|#/)[0].trim();
const chainOf = (s) => shortStore(s).toLowerCase().replace(/[^a-z0-9]/g, '');

// The best food deals on this week's circulars for the stores they saved: what is on the phone plus flyers other
// shoppers scanned (store-deals). Each keeps the store it is on sale at. [] when no saved store has a circular.
export async function saleCandidates(token) {
  const stores = (await readJson('cpc_user_stores', [])).filter((s) => s?.name);
  if (!stores.length) return [];
  const chains = new Set(stores.map((s) => chainOf(s.name)));
  let deals = (await loadWeekDeals()).filter((d) => chains.has(chainOf(d.store)));
  try {
    const shared = await fetchStoreDeals({ token, stores: stores.map((s) => s.name), zips: zipsByStoreName(stores) });
    deals = [...deals, ...sharedStoresToDeals(shared)];
  } catch (e) { /* phone's own deals are enough */ }
  return pickStarDeals(deals, 6).map((d) => ({ item: String(d.name || '').trim(), price: String(d.salePrice || '').trim(), bogo: !!d.isBogo, store: shortStore(d.store) }))
    .filter((d) => d.item && d.store);
}

// Ideas for tonight. When a saved store has a scanned circular, the first two ideas are each built around a sale
// item there and carry `sale: { item, price, bogo, store }` (taken from the circular, not from the AI). Otherwise
// (or if that fails) 2 saved recipes + 2 new ideas. Titles already shown are left out.
export async function fetchTonightOptions({ user, locale, exclude = [] }) {
  const sales = await saleCandidates(user?.token).catch(() => []);
  if (sales.length) {
    try {
      const [saved, plan, prefs, acts] = await Promise.all([
        readJson('rv4_saved', []), readJson('rv4_meal_plan', {}), readJson('fern_shopper_prefs', {}), readJson('rv4_activities', []),
      ]);
      const today = dateToKey(new Date());
      const planned = Object.values(plan || {}).flatMap((d) => (Array.isArray(d) ? d.map((m) => m?.title) : [])).filter(Boolean).slice(0, 30);
      const content = {
        saleItems: sales.map((s, i) => ({ n: i, item: s.item, price: s.price, store: s.store })),
        savedRecipeTitles: (Array.isArray(saved) ? saved : []).map((r) => r?.title).filter(Boolean).slice(0, 50),
        notThese: [...planned, ...exclude].slice(0, 40),
        activitiesTonight: (Array.isArray(acts) ? acts : []).filter((a) => a?.dateKey === today).map((a) => a.label),
        people: prefs?.householdSize || '', diet: prefs?.dietary || '',
      };
      const system = 'You are Fern, picking TONIGHT\'s dinner. Give 4 options. Options 1 and 2 must each be built around a DIFFERENT item from saleItems: set "sale" to that item\'s n, and make that item the star of the dish (prefer a title from savedRecipeTitles that really uses it, copied exactly). Option 3: a title copied exactly from savedRecipeTitles. Option 4: a new idea. Nothing from notThese. Return ONLY JSON: {"options":[{"title":"","emoji":"🍽️","sale":0,"sides":[""],"ingredients":["1 lb ..."],"instructions":["Step"],"why":"one short sentence"}]}. Use "sale": null for options 3 and 4. For saved titles leave ingredients and instructions empty; for new dishes give 5-8 buyable ingredients with amounts and 4-5 short steps. Quick dishes if there is an activity tonight. Respect people and diet strictly. No markdown.' + (locale === 'es' ? ' Titles and why in Spanish (saved titles stay exactly as they are).' : '');
      const raw = await askOptionsRaw(system, content, user, locale, 'recipe_search');
      const blocked = new Set(exclude.map((x) => String(x || '').toLowerCase()));
      const seen = new Set();
      const out = salvageOptions(raw).map((o) => {
        const n = Number.isInteger(o?.sale) ? o.sale : (o?.sale != null && /^\d+$/.test(String(o.sale)) ? Number(o.sale) : -1);
        return {
          title: String(o?.title || '').trim(), emoji: o?.emoji || '🍽️',
          sides: Array.isArray(o?.sides) ? o.sides.map(String).filter(Boolean).slice(0, 2) : [],
          ingredients: Array.isArray(o?.ingredients) ? o.ingredients.map(String).filter(Boolean) : [],
          instructions: Array.isArray(o?.instructions) ? o.instructions.map(String).filter(Boolean).slice(0, 10) : [],
          why: String(o?.why || '').trim().slice(0, 220),
          sale: sales[n] || null,
        };
      }).filter((o) => o.title && !blocked.has(o.title.toLowerCase()) && !seen.has(o.title.toLowerCase()) && seen.add(o.title.toLowerCase()));
      // Sale dinners first, so the card opens on one.
      out.sort((a, b) => (b.sale ? 1 : 0) - (a.sale ? 1 : 0));
      if (out.length >= 2) return out.slice(0, 5);
    } catch (e) { console.warn('[tonightPick] sale ideas', e?.message || e); }
  }
  return suggestAlternatives({ dayOffset: 0, currentTitle: '', otherTitles: exclude, user, locale });
}

export async function cancelTonightNotices(onlyToday = false) {
  try {
    const todayId = PREFIX + dateToKey(new Date());
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    for (const p of pending) {
      const id = String(p.identifier || '');
      if (!id.startsWith(PREFIX)) continue;
      if (onlyToday && id !== todayId) continue;
      try { await Notifications.cancelScheduledNotificationAsync(id); } catch (e) { /* gone */ }
    }
  } catch (e) { /* ignore */ }
}

// One 4 PM notice per day for the next week. Today's names the pick when there is one; it is skipped once tonight is
// answered or already has a dinner. Never asks for permission (the location-setup screen does).
export async function scheduleTonightNotices({ copy, todayTitle, todaySale, skipToday }) {
  try {
    if (await tonightPickOff()) { await cancelTonightNotices(); return; }
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return;
    await cancelTonightNotices();
    const now = Date.now();
    for (let i = 0; i < DAYS; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      d.setHours(HOUR, 0, 0, 0);
      if (d.getTime() <= now + 60000) continue;
      if (i === 0 && skipToday) continue;
      const body = i === 0 && todayTitle
        ? (todaySale && copy.bodySale ? copy.bodySale.replace('{title}', todayTitle).replace('{item}', todaySale.item).replace('{store}', todaySale.store) : copy.bodyTitle.replace('{title}', todayTitle))
        : copy.body;
      await Notifications.scheduleNotificationAsync({
        identifier: PREFIX + dateToKey(d),
        content: { title: copy.title, body, data: { type: 'tonight_pick' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes?.DATE || 'date', date: d },
      });
    }
  } catch (e) {
    console.warn('[tonightPick] could not schedule', e?.message || e);
  }
}

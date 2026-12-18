// Fern's dinner pick for tonight: once a day, when tonight has no dinner yet, Fern suggests one (a saved recipe or a new
// idea, with a reason). Yes puts it on tonight's dinner in Family Hub (and so on any calendar subscribed to the Fern link).
// A local notification at 4 PM brings it up; it is cancelled once tonight is answered or planned.
// Device-only keys: `fern_tonight_pick` { day, options, idx, answer } and `fern_tonight_pick_off` ('1' = turned off).
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { dateToKey } from '../utils/familyDates';
import { suggestAlternatives } from './autopilot';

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

// Fetches ideas for tonight (2 saved recipes + 2 new ideas, each with a reason), excluding titles already shown.
export async function fetchTonightOptions({ user, locale, exclude = [] }) {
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
export async function scheduleTonightNotices({ copy, todayTitle, skipToday }) {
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
      const body = i === 0 && todayTitle ? copy.bodyTitle.replace('{title}', todayTitle) : copy.body;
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

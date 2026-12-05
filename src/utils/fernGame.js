// Fern's weekly game (device-only). The score is real money saved (the savings ledger); the habit is one
// shopping cycle a week (scan or open the circular, plan dinners from the sale, shop the list).
// fern_game_weeks = { [adWeekKey]: { scan, circular, saleDinners, listDone, checked, cook, celebrated: [ids] } }
// (adWeekKey = Wednesday start, savings.weekKeyFor). Kept ~1 year. Nothing here leaves the phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { weekKeyFor, loadLedger } from './savings';
import { loadScanStats } from './scanStats';

const KEY = 'fern_game_weeks';
const WEEK_MS = 7 * 24 * 3600 * 1000;

export async function loadGameWeeks() {
  try {
    const raw = JSON.parse((await AsyncStorage.getItem(KEY)) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) { return {}; }
}

let queue = Promise.resolve();
// Count something the shopper did this week. Never throws, never blocks the caller.
export function logGame(kind, n = 1) {
  queue = queue.then(async () => {
    try {
      const weeks = await loadGameWeeks();
      const wk = weekKeyFor();
      const week = { ...(weeks[wk] || {}) };
      week[kind] = (Number(week[kind]) || 0) + (Number(n) || 0);
      const next = { ...weeks, [wk]: week };
      Object.keys(next).sort().slice(0, Math.max(0, Object.keys(next).length - 52)).forEach((k) => { delete next[k]; });
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
    } catch (e) { /* best effort */ }
  });
  return queue;
}

export async function markCelebrated(ids) {
  try {
    const weeks = await loadGameWeeks();
    const wk = weekKeyFor();
    const week = { ...(weeks[wk] || {}) };
    week.celebrated = [...new Set([...(week.celebrated || []), ...ids])];
    await AsyncStorage.setItem(KEY, JSON.stringify({ ...weeks, [wk]: week }));
  } catch (e) { /* best effort */ }
}

const parseKey = (k) => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d); };
const prevWeek = (date) => new Date(date.getTime() - WEEK_MS + 3600 * 1000); // +1h survives a DST change

// A week counts when the shopper did the weekly cycle in any form.
function weekActive(game, scanPages, ledgerWeek) {
  const g = game || {};
  if ((g.scan || 0) + (g.circular || 0) + (g.saleDinners || 0) + (g.listDone || 0) + (g.cook || 0) > 0) return true;
  if ((g.checked || 0) >= 3) return true;
  if (scanPages > 0) return true;
  return Object.keys(ledgerWeek || {}).length > 0;
}

// Consecutive active weeks. Missing ONE week is forgiven (the streak waits); two missed weeks in a row end it.
// thisWeekDone says whether this week already counts (else the shopper still has time).
export function computeStreak(gameWeeks, scanStats, ledger) {
  const active = (date) => {
    const k = weekKeyFor(date);
    const pages = Object.values(scanStats?.weeks?.[k] || {}).reduce((a, n) => a + (n || 0), 0);
    return weekActive(gameWeeks?.[k], pages, ledger?.[k]);
  };
  const now = parseKey(weekKeyFor());
  const thisWeekDone = active(now);
  let cursor = thisWeekDone ? now : prevWeek(now);
  let count = 0;
  let misses = 0;
  for (let i = 0; i < 60; i += 1) {
    if (active(cursor)) { count += 1; misses = 0; } else { misses += 1; if (misses >= 2) break; }
    cursor = prevWeek(cursor);
  }
  return { count, thisWeekDone };
}

// ── weekly challenges ────────────────────────────────────────────────────────
// Three a week, rotated by week. progress(ctx) -> number; done when >= goal.
const POOL = [
  { id: 'scan', emoji: '📰', goal: 1, key: 'game_ch_scan', progress: (c) => (c.game.scan || 0) + (c.game.circular || 0) + c.pages },
  { id: 'saleDinners', emoji: '🍽️', goal: 3, key: 'game_ch_sale_dinners', progress: (c) => c.game.saleDinners || 0 },
  { id: 'save', emoji: '💰', goal: 15, money: true, key: 'game_ch_save', progress: (c) => c.savedWeek },
  { id: 'listDone', emoji: '✅', goal: 1, key: 'game_ch_list_done', progress: (c) => c.game.listDone || 0 },
  { id: 'cook', emoji: '👩‍🍳', goal: 2, key: 'game_ch_cook', progress: (c) => c.game.cook || 0 },
  { id: 'coupon', emoji: '🎟️', goal: 1, key: 'game_ch_coupon', progress: (c) => c.couponsWeek },
];

export function challengesFor(weekKey) {
  const idx = Math.floor(parseKey(weekKey).getTime() / WEEK_MS) % POOL.length;
  const i = (idx + POOL.length) % POOL.length;
  return [POOL[i], POOL[(i + 1) % POOL.length], POOL[(i + 3) % POOL.length]];
}

// Everything the Home game card shows, computed from the phone's own records.
export async function loadGameSummary() {
  const [gameWeeks, scanStats, ledger] = await Promise.all([loadGameWeeks(), loadScanStats(), loadLedger()]);
  const wk = weekKeyFor();
  const game = gameWeeks[wk] || {};
  const ledgerWeek = Object.values(ledger[wk] || {});
  const savedWeek = Math.round(ledgerWeek.reduce((a, e) => a + (Number(e.amount) || 0), 0) * 100) / 100;
  const couponsWeek = ledgerWeek.filter((e) => e.type === 'coupon').length;
  const pages = Object.values(scanStats?.weeks?.[wk] || {}).reduce((a, n) => a + (n || 0), 0);
  const ctx = { game, savedWeek, couponsWeek, pages };
  const challenges = challengesFor(wk).map((c) => {
    const value = Math.max(0, Number(c.progress(ctx)) || 0);
    return { id: c.id, emoji: c.emoji, key: c.key, goal: c.goal, money: Boolean(c.money), value, done: value >= c.goal };
  });
  const year = new Date().getFullYear();
  let savedYear = 0;
  Object.values(ledger).forEach((week) => Object.values(week || {}).forEach((e) => {
    if (e && new Date(Number(e.at) || 0).getFullYear() === year) savedYear += Number(e.amount) || 0;
  }));
  return {
    savedYear: Math.round(savedYear * 100) / 100,
    savedWeek,
    streak: computeStreak(gameWeeks, scanStats, ledger),
    challenges,
    celebrated: game.celebrated || [],
  };
}

// Month recap (monthIndex 0-11 of `year`): what Fern saved and what the shopper did.
export async function loadMonthRecap(year, monthIndex) {
  const [gameWeeks, scanStats, ledger] = await Promise.all([loadGameWeeks(), loadScanStats(), loadLedger()]);
  let saved = 0; let circular = 0; let coupon = 0; let best = null; let items = 0;
  Object.values(ledger).forEach((week) => Object.values(week || {}).forEach((e) => {
    const d = new Date(Number(e?.at) || 0);
    if (d.getFullYear() !== year || d.getMonth() !== monthIndex) return;
    const amt = Number(e.amount) || 0;
    saved += amt; items += 1;
    if (e.type === 'coupon') coupon += amt; else circular += amt;
    if (!best || amt > best.amount) best = { label: e.label || '', amount: amt };
  }));
  const inMonth = (k) => { const d = parseKey(k); return d.getFullYear() === year && d.getMonth() === monthIndex; };
  let saleDinners = 0; let lists = 0; let cooked = 0;
  Object.keys(gameWeeks).filter(inMonth).forEach((k) => {
    saleDinners += gameWeeks[k].saleDinners || 0;
    lists += gameWeeks[k].listDone || 0;
    cooked += gameWeeks[k].cook || 0;
  });
  let pages = 0;
  Object.keys(scanStats?.weeks || {}).filter(inMonth).forEach((k) => {
    pages += Object.values(scanStats.weeks[k] || {}).reduce((a, n) => a + (n || 0), 0);
  });
  const r = (n) => Math.round(n * 100) / 100;
  return { year, monthIndex, saved: r(saved), circular: r(circular), coupon: r(coupon), items, best: best && best.amount > 0 ? { ...best, amount: r(best.amount) } : null, saleDinners, lists, cooked, pages };
}

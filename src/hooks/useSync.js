import { useState, useEffect, useCallback, useRef } from 'react';
import { setGrant } from '../services/grantStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HOUSEHOLD_KEY, HOUSEHOLD_HV_KEY } from '../services/householdService';

const SYNC_URL = 'https://app.clickpickandcook.com/.netlify/functions/sync';
const API_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent': 'FernApp/1.0 (myaifern.com)',
};

// Node/RN's console.log truncates nested objects/arrays past a shallow depth
// ("[Object]", "[Array]"), which is useless for a payload this nested (saved
// recipes, shopping items, meal plan, etc). JSON.stringify prints the full
// structure instead — but base64 blobs (recipe-card scans, uploaded photos)
// can be hundreds of KB, so any string over 200 chars is collapsed to a
// placeholder rather than dumped to the terminal. `token`/`refreshToken`/
// `userId` are exempted so the auth values stay fully visible even though a
// JWT can itself run past 200 chars.
const LOG_KEYS_NEVER_REDACTED = new Set(['token', 'refreshToken', 'userId']);
function logPayload(label, obj) {
  console.log(label, JSON.stringify(obj, (key, value) => (
    typeof value === 'string' && value.length > 200 && !LOG_KEYS_NEVER_REDACTED.has(key)
      ? `[string omitted, ${value.length} chars]`
      : value
  ), 2));
}


// Household "added by": a recipe saved while in a household is stamped with the saver's first name (`_addedBy`).
// `fern_known_titles` = recipe titles this phone had at its last pull (so only genuinely new saves get stamped);
// `fern_added_by` = { title: name } this phone stamped, re-applied if a screen's own save drops the field.
const KNOWN_TITLES_KEY = 'fern_known_titles';
const ADDED_BY_KEY = 'fern_added_by';
const titleKeyOf = (r) => String((r && (r.title || r.name)) || '').trim().toLowerCase();
async function stampAddedBy(saved, name, cacheRecipes) {
  try {
    if (!name || !Array.isArray(saved)) return { saved, stampedTitles: [] };
    let known = null;
    try { known = JSON.parse((await AsyncStorage.getItem(KNOWN_TITLES_KEY)) || 'null'); } catch (e) { known = null; }
    if (!Array.isArray(known)) known = (Array.isArray(cacheRecipes) ? cacheRecipes : []).map(titleKeyOf).filter(Boolean);
    const knownSet = new Set(known);
    let map = {};
    try { map = JSON.parse((await AsyncStorage.getItem(ADDED_BY_KEY)) || '{}') || {}; } catch (e) { map = {}; }
    let changed = false;
    const out = saved.map((r) => {
      if (!r || typeof r !== 'object' || r._addedBy) return r;
      const k = titleKeyOf(r);
      if (!k) return r;
      if (map[k]) { changed = true; return { ...r, _addedBy: map[k] }; }
      if (!knownSet.has(k)) { map[k] = name; changed = true; return { ...r, _addedBy: name }; }
      return r;
    });
    if (changed) {
      await AsyncStorage.setItem(ADDED_BY_KEY, JSON.stringify(map));
      await AsyncStorage.setItem('rv4_saved', JSON.stringify(out));
    }
    return { saved: changed ? out : saved, stampedTitles: out.map(titleKeyOf).filter(Boolean) };
  } catch (e) {
    return { saved, stampedTitles: [] };
  }
}

// Stamp _addedAt on recipes this phone adds, so the Recipes tab can show newest first.
// `fern_dated_titles` = titles already seen (seeded once from the current library, never stamped);
// `fern_added_at` = { title: ms } re-applied if a screen's own save drops the field.
async function stampAddedAt(saved) {
  try {
    if (!Array.isArray(saved)) return saved;
    let seen = null;
    try { seen = JSON.parse((await AsyncStorage.getItem('fern_dated_titles')) || 'null'); } catch (e) { seen = null; }
    let map = {};
    try { map = JSON.parse((await AsyncStorage.getItem('fern_added_at')) || '{}') || {}; } catch (e) { map = {}; }
    if (!Array.isArray(seen)) {
      await AsyncStorage.setItem('fern_dated_titles', JSON.stringify(saved.map(titleKeyOf).filter(Boolean)));
      return saved;
    }
    const seenSet = new Set(seen);
    const now = Date.now();
    let changed = false;
    const out = saved.map((r) => {
      if (!r || typeof r !== 'object' || r._addedAt) { if (r) seenSet.add(titleKeyOf(r)); return r; }
      const k = titleKeyOf(r);
      if (!k) return r;
      if (map[k]) { changed = true; return { ...r, _addedAt: map[k] }; }
      if (!seenSet.has(k)) { map[k] = now; seenSet.add(k); changed = true; return { ...r, _addedAt: now }; }
      return r;
    });
    const keys = Object.keys(map);
    if (keys.length > 400) keys.sort((a, b) => map[a] - map[b]).slice(0, keys.length - 400).forEach((k) => { delete map[k]; });
    await AsyncStorage.setItem('fern_dated_titles', JSON.stringify([...seenSet].filter(Boolean).slice(-3000)));
    if (changed) {
      await AsyncStorage.setItem('fern_added_at', JSON.stringify(map));
      await AsyncStorage.setItem('rv4_saved', JSON.stringify(out));
    }
    return changed ? out : saved;
  } catch (e) {
    return saved;
  }
}

// Result of the most recent push (status, server error text, payload size), so a caller can tell the
// person when a save did not reach the server. Read it right after awaiting pushChangedFromStorage.
export const lastPush = { status: null, error: null, bytes: 0 };

function fixCorruptedEmojis(recipes) {
  if (!Array.isArray(recipes)) return { fixed: recipes, hadCorruption: false };

  let hadCorruption = false;
  const fixed = recipes.map((recipe) => {
    if (recipe?.emoji?.includes?.('�')) {
      console.log('[sync] Fixed corrupted emoji in recipe:', recipe.title);
      hadCorruption = true;
      return { ...recipe, emoji: '🍽️' };
    }
    return recipe;
  });

  return { fixed, hadCorruption };
}

// One shared, time-limited pull request. Every screen has its own useSync, so
// a burst of screens used to fire a burst of identical requests with no time
// limit; now requests made while one is in flight share its answer, and a
// request that hangs gives up after 40 s instead of blocking forever.
let sharedPull = null;
let sharedPullKey = '';
function fetchPullShared(user) {
  const key = `${user.id}|${user.token}`;
  if (sharedPull && sharedPullKey === key) return sharedPull;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 40000) : null;
  sharedPullKey = key;
  const p = fetch(SYNC_URL, {
    method: 'POST',
    headers: API_HEADERS,
    body: JSON.stringify({ action: 'pull', userId: user.id, token: user.token }),
    signal: ctrl ? ctrl.signal : undefined,
  })
    .then((res) => res.json())
    .finally(() => {
      if (timer) clearTimeout(timer);
      if (sharedPull === p) { sharedPull = null; sharedPullKey = ''; }
    });
  sharedPull = p;
  return p;
}


// Device-only flag: holds the user id while a change made on the phone has not reached the server yet
// (so another account signed in later is never affected).
export const UNSENT_KEY = 'fern_sync_unsent';
let unsentMem = null; // the user id, '' for none, null = not read yet
async function hasUnsentChanges(userId) {
  if (unsentMem === null) {
    try { unsentMem = (await AsyncStorage.getItem(UNSENT_KEY)) || ''; } catch (e) { unsentMem = ''; }
  }
  return !!userId && unsentMem === String(userId);
}
async function setUnsentChanges(userId) {
  unsentMem = userId ? String(userId) : '';
  try { if (unsentMem) await AsyncStorage.setItem(UNSENT_KEY, unsentMem); else await AsyncStorage.removeItem(UNSENT_KEY); } catch (e) { /* best effort */ }
}
export function resetUnsentChanges() { unsentMem = ''; return AsyncStorage.removeItem(UNSENT_KEY).catch(() => {}); }
// Pushes run one after another, each reading the newest data from storage when its turn comes,
// so an older snapshot can never reach the server after a newer one.
let pushQueue = Promise.resolve();
// Bumped when a push starts and again when it ends. A household pull that began before a push is discarded when it
// lands: its snapshot lacks what the push just saved, and applying it would make the next push delete that change.
let pushGen = 0;
// Used by the household card after create/join so the next pull is a fresh request.
export function discardPendingPull() { sharedPull = null; sharedPullKey = ''; pushGen += 1; }

export function useSync(user) {
  const [data, setData] = useState({
    recipes: [],
    mealPlan: {},
    shopping: [],
    books: [],
    activities: [],
    followers: [],
    userProfile: {},
    userStores: [],
    walletCoupons: [],
    cbCovers: {},
    tier: 'free',
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  // pull() used to depend on `loading`, so finishing the first pull changed pull's
  // identity and re-ran the load effect, which pulled a second time.
  const loadingRef = useRef(true);
  useEffect(() => { loadingRef.current = loading; }, [loading]);

  // Changes saved on the phone whose upload failed (slow or no connection). Until they reach the server, a pull must
  // not overwrite them with the older server copy: it first retries the upload, and keeps the phone's copy if that fails.
  const pushRef = useRef(null);
  const pullRetryRef = useRef(false);
  const pullSelfRef = useRef(null);
  const pull = useCallback(async () => {
    if (!user?.id || !user?.token) return;
    if (await hasUnsentChanges(user.id)) {
      await pushRef.current?.();
      if (await hasUnsentChanges(user.id)) { setLoading(false); setRefreshing(false); return; }
    }
    if (loadingRef.current) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }

    try {
      const genAtStart = pushGen;
      const result = await fetchPullShared(user);
      const dd = result.data;
      if (!dd) return;
      if (dd.household && genAtStart !== pushGen) {
        // a push ran meanwhile: skip this older snapshot and ask again shortly
        if (!pullRetryRef.current) { pullRetryRef.current = true; setTimeout(() => { pullRetryRef.current = false; pullSelfRef.current?.(); }, 2500); }
        return;
      }

      const { fixed: fixedSaved, hadCorruption } = fixCorruptedEmojis(dd.saved || []);

      const next = {
        recipes: fixedSaved,
        mealPlan: dd.meal_plan || {},
        shopping: dd.shopping || [],
        books: dd.books || [],
        activities: dd.activities || [],
        followers: dd.followed_bloggers || [],
        userProfile: dd.remi_explicit || {},
        userStores: dd.user_stores || [],
        // Backend's pull response actually returns the user's wallet under
        // `coupons`, not `wallet_coupons` (confirmed from a live pull
        // sample) -- `wallet_coupons` is kept as a fallback in case that's
        // an older/alternate shape, but `coupons` is what's really there.
        walletCoupons: dd.coupons || dd.wallet_coupons || [],
        cbCovers: dd.cb_covers || {},
        tier: dd.tier || 'free',
      };

      // A save may have started while this pull was reading the server. Re-check right before
      // writing: an older copy must never be written over a change made on this phone.
      if (genAtStart !== pushGen) {
        if (!pullRetryRef.current) { pullRetryRef.current = true; setTimeout(() => { pullRetryRef.current = false; pullSelfRef.current?.(); }, 2500); }
        return;
      }

      setData(next);
      setLastSync(new Date());

      // Admin-granted plan (separate from RevenueCat's tier; see grantStore.js).
      // Absent/expired on the server = no grant, which also clears a revoked one.
      setGrant({ tier: dd.granted_tier || null, until: dd.granted_until || null });

      // Cache locally
      // All in one write (multiSet), so a save made on this phone a moment ago is not overwritten
      // key by key in the middle of it.
      if (genAtStart !== pushGen) return;
      await AsyncStorage.multiSet([
        ['fern_sync_cache', JSON.stringify(next)],
        ['rv4_saved', JSON.stringify(fixedSaved)],
        ['rv4_books', JSON.stringify(dd.books || [])],
        ['rv4_meal_plan', JSON.stringify(dd.meal_plan || {})],
        ['rv4_master_shop', JSON.stringify(dd.shopping || [])],
        ['remi_explicit', JSON.stringify(dd.remi_explicit || {})],
        ['cpc_followed_bloggers', JSON.stringify(dd.followed_bloggers || [])],
        ['cpc_user_stores', JSON.stringify(dd.user_stores || [])],
        ['rv4_activities', JSON.stringify(dd.activities || [])],
        // The server's coupon catalog (`available_coupons`) is not collected here (see couponsService.js).
        ['rv4_wallet_coupons', JSON.stringify(dd.coupons || dd.wallet_coupons || [])],
        ['rv4_cb_covers', JSON.stringify(dd.cb_covers || {})],
        ['fern_user_tier', JSON.stringify(dd.tier || 'free')],
      ]);

      // Household: remember which shared version this phone now holds (sent with every push so the server can tell
      // what this phone has seen), who the shopper is, and the shared cookbook chapter layouts.
      if (dd.household) {
        if (dd.book_chapters && typeof dd.book_chapters === 'object') {
          try {
            const local = JSON.parse((await AsyncStorage.getItem('fern_book_chapters')) || '{}') || {};
            const merged = { ...dd.book_chapters };
            Object.keys(local).forEach((id) => { if (!merged[id] || (local[id]?.at || 0) > (merged[id]?.at || 0)) merged[id] = local[id]; });
            await AsyncStorage.setItem('fern_book_chapters', JSON.stringify(merged));
          } catch (e) { /* layouts are derived; best effort */ }
        }
        await AsyncStorage.setItem(KNOWN_TITLES_KEY, JSON.stringify((fixedSaved || []).map(titleKeyOf).filter(Boolean))).catch(() => {});
        await AsyncStorage.setItem(HOUSEHOLD_KEY, JSON.stringify(dd.household));
        await AsyncStorage.setItem(HOUSEHOLD_HV_KEY, String(dd.household.hv || 0));
      } else {
        await AsyncStorage.multiRemove([HOUSEHOLD_KEY, HOUSEHOLD_HV_KEY]).catch(() => {});
      }

      if (hadCorruption) {
        console.log('[sync] Pushing fixed emoji back to backend');
        await fetch(SYNC_URL, {
          method: 'POST',
          headers: API_HEADERS,
          body: JSON.stringify({
            action: 'push',
            userId: user.id,
            token: user.token,
            data: {
              saved: fixedSaved,
              books: dd.books || [],
              meal_plan: dd.meal_plan || {},
              shopping: dd.shopping || [],
              remi_explicit: dd.remi_explicit || {},
              followed_bloggers: dd.followed_bloggers || [],
              user_stores: dd.user_stores || [],
              wallet_coupons: dd.coupons || dd.wallet_coupons || [],
              coupons: dd.coupons || dd.wallet_coupons || [],
              activities: dd.activities || [],
              cb_covers: dd.cb_covers || {},
              tier: dd.tier || 'free',
              ...(dd.household ? { hv: dd.household.hv || 0 } : {}),
            },
          }),
        });
      }
    } catch (e) {
      console.warn('Sync pull failed:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  pullSelfRef.current = pull;

  const loadCache = useCallback(async () => {
    try {
      const cached = await AsyncStorage.getItem('fern_sync_cache');
      if (cached) {
        setData(JSON.parse(cached));
        setLoading(false);
      }
    } catch (e) {
      console.warn('Load cache failed:', e);
    }
  }, []);

  const push = useCallback(async (payload) => {
    if (!user?.id || !user?.token) return;
    try {
      await fetch(SYNC_URL, {
        method: 'POST',
        headers: API_HEADERS,
        body: JSON.stringify({ action: 'push', userId: user.id, token: user.token, ...payload }),
      });
    } catch (e) {
      console.warn('Sync push failed:', e);
    }
  }, [user]);

  const pushChangedFromStorage = useCallback((changedData = {}) => {
    // A pull already in flight may predate this change; later pulls must ask again.
    sharedPull = null; sharedPullKey = ''; pushGen += 1;
    const turn = pushQueue.then(() => doPush(changedData)).finally(() => { pushGen += 1; });
    pushQueue = turn.catch(() => null);
    return turn;
  async function doPush(changedData) {
    if (!user?.id || !user?.token) return null;
    try {
      const saved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || '[]');
      const books = JSON.parse(await AsyncStorage.getItem('rv4_books') || '[]');
      const mealPlan = JSON.parse(await AsyncStorage.getItem('rv4_meal_plan') || '{}');
      const shopping = JSON.parse(await AsyncStorage.getItem('rv4_master_shop') || '[]');
      const remiExplicit = JSON.parse(await AsyncStorage.getItem('remi_explicit') || '{}');
      const followedBloggers = JSON.parse(await AsyncStorage.getItem('cpc_followed_bloggers') || '[]');
      const userStores = JSON.parse(await AsyncStorage.getItem('cpc_user_stores') || '[]');
      const walletCoupons = JSON.parse(await AsyncStorage.getItem('rv4_wallet_coupons') || '[]');
      const activities = JSON.parse(await AsyncStorage.getItem('rv4_activities') || '[]');
      const cbCovers = JSON.parse(await AsyncStorage.getItem('rv4_cb_covers') || '{}');
      const tier = JSON.parse(await AsyncStorage.getItem('fern_user_tier') || '"free"');
      // Household: the shared version this phone last pulled, and the chapter layouts (shared too).
      const hv = Number(await AsyncStorage.getItem(HOUSEHOLD_HV_KEY)) || 0;
      let dev = '';
      if (hv) {
        try {
          dev = (await AsyncStorage.getItem('fern_device_id')) || '';
          if (!dev) { dev = Math.random().toString(36).slice(2, 8); await AsyncStorage.setItem('fern_device_id', dev); }
        } catch (e) { dev = ''; }
      }
      // In a household: stamp recipes this phone just added with the saver's name (see stampAddedBy).
      // A screen may pass the list it just changed (changedData.saved); stamp that one, not the stored copy.
      let savedOut = changedData && Array.isArray(changedData.saved) ? changedData.saved : saved;
      if (hv) {
        const nm = String(remiExplicit?.userName || '').trim().split(/\s+/)[0] || '';
        let cacheRecipes = null;
        try { cacheRecipes = JSON.parse((await AsyncStorage.getItem('fern_sync_cache')) || 'null')?.recipes; } catch (e) { cacheRecipes = null; }
        savedOut = (await stampAddedBy(savedOut, nm, cacheRecipes)).saved;
      }
      savedOut = await stampAddedAt(savedOut);
      let bookChapters = null;
      if (hv) { try { bookChapters = JSON.parse((await AsyncStorage.getItem('fern_book_chapters')) || 'null'); } catch (e) { bookChapters = null; } }

      const dataToPush = {
        saved: savedOut,
        books,
        meal_plan: mealPlan,
        shopping,
        remi_explicit: remiExplicit,
        followed_bloggers: followedBloggers,
        user_stores: userStores,
        // Sent under both keys — the pull response's real field for this is
        // `coupons`, not `wallet_coupons` (see the naming-trap note in
        // DATAMODEL.md); the push side has never been confirmed against a
        // real response, so covering both avoids silently dropping the write.
        wallet_coupons: walletCoupons,
        coupons: walletCoupons,
        activities,
        cb_covers: cbCovers,
        tier,
        ...(hv ? { hv, dev } : {}),
        ...(bookChapters && typeof bookChapters === 'object' ? { book_chapters: bookChapters } : {}),
        ...changedData,
      };
      if (changedData && Array.isArray(changedData.saved)) dataToPush.saved = savedOut;

      const requestBody = {
        action: 'push',
        userId: user.id,
        token: user.token,
        data: dataToPush,
      };

      logPayload('[sync] push request body', requestBody);

      lastPush.status = null;
      lastPush.error = null;
      const bodyText = JSON.stringify(requestBody);
      lastPush.bytes = bodyText.length;
      // Give up after 60 s: a stalled upload used to keep every "Saving…" spinner up forever.
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 60000) : null;
      let res;
      try {
        res = await fetch(SYNC_URL, {
          method: 'POST',
          headers: API_HEADERS,
          body: bodyText,
          ...(ctrl ? { signal: ctrl.signal } : {}),
        });
      } finally {
        if (timer) clearTimeout(timer);
      }

      const responseJson = await res.json().catch(() => null);
      // Anything but success keeps the phone's copy as unsent (an expired sign-in, a 413, a 5xx…), so a pull never overwrites it.
      await setUnsentChanges(res.ok ? '' : user.id);
      if (res.ok && hv) { await AsyncStorage.setItem(KNOWN_TITLES_KEY, JSON.stringify((savedOut || []).map(titleKeyOf).filter(Boolean))).catch(() => {}); }
      lastPush.status = res.status;
      lastPush.error = responseJson?.error || responseJson?.message || null;
      console.log('[sync] push response status', res.status);
      logPayload('[sync] push response json', responseJson);

      setLastSync(new Date());
      return responseJson;
    } catch (e) {
      console.warn('Sync changed push failed:', e);
      await setUnsentChanges(user.id);
      lastPush.error = String(e?.message || e);
      return null;
    }
  }
  }, [user]);

  // Optional: pass the fields just changed (e.g. { saved }) so they are sent as they are now.
  const pushAllFromStorage = useCallback(async (changedData) => {
    await pushChangedFromStorage(changedData && typeof changedData === 'object' && !changedData.nativeEvent ? changedData : {});
  }, [pushChangedFromStorage]);
  pushRef.current = pushAllFromStorage;

  // Load cache first, then refresh from API silently
  useEffect(() => {
    loadCache().then(() => {
      pull();
    });
  }, [loadCache, pull]);

  return { data, loading, refreshing, lastSync, pull, push, pushAllFromStorage, pushChangedFromStorage };
}

import { useState, useEffect, useRef } from 'react';
import { Platform, AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { clearGrant } from '../services/grantStore';
import { setAuthToken } from '../services/authToken';
import { UNSENT_KEY, resetUnsentChanges } from './useSync';

// Native modules for Apple / Google sign-in. Guarded: an OTA that reaches an app binary built before
// these modules were added must not crash, it just hides the buttons.
let AppleAuthentication = null;
try { AppleAuthentication = require('expo-apple-authentication'); } catch (e) { AppleAuthentication = null; }
let WebBrowser = null;
try { WebBrowser = require('expo-web-browser'); } catch (e) { WebBrowser = null; }
const OAUTH_REDIRECT = 'fern://auth';

const AUTH_KEY = 'fern_user';

// SECURITY (2026-11-13): the second copy of the sign-in keys ('rv4_auth': id, email, token, refreshToken) used to sit in
// AsyncStorage, which is not encrypted. It now lives in the Keychain (SecureStore) under the same name, and any old
// AsyncStorage copy is removed the first time it is read or written.
const AUTH_MIRROR_KEY = 'rv4_auth';
async function saveAuthMirror(json) {
  try { await SecureStore.setItemAsync(AUTH_MIRROR_KEY, json); } catch (e) { /* the primary copy (AUTH_KEY) is still saved by the caller */ }
  await AsyncStorage.removeItem(AUTH_MIRROR_KEY).catch(() => {});
}
async function readAuthMirror() {
  let v = null;
  try { v = await SecureStore.getItemAsync(AUTH_MIRROR_KEY); } catch (e) { v = null; }
  if (v) return v;
  // Older builds kept it in AsyncStorage: move it over once.
  const old = await AsyncStorage.getItem(AUTH_MIRROR_KEY).catch(() => null);
  if (old) await saveAuthMirror(old);
  return old;
}
async function clearAuthMirror() {
  await SecureStore.deleteItemAsync(AUTH_MIRROR_KEY).catch(() => {});
  await AsyncStorage.removeItem(AUTH_MIRROR_KEY).catch(() => {});
}
const AUTH_URL = 'https://app.clickpickandcook.com/.netlify/functions/auth';

// ── Supabase ────────────────────────────────────────────────────────────────
const supabase = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  { auth: { storage: AsyncStorage } }
);

const refreshInflight = new Map();

// A fetch that gives up after `ms` (a stalled request on a slow connection used to hang sign-in forever).
async function fetchWithTimeout(url, opts, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    return await fetch(url, { ...opts, ...(ctrl ? { signal: ctrl.signal } : {}) });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('slow_connection');
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// After sign-up: send the name typed on the sign-up screen to the server (a full push from what syncPull
// just wrote, because a sync push replaces every field), so the next pull does not wipe it.
async function pushProfileName(authUser, profile) {
  try {
    const get = async (k, d) => { try { return JSON.parse((await AsyncStorage.getItem(k)) || 'null') ?? d; } catch (e) { return d; } };
    const coupons = await get('rv4_wallet_coupons', []);
    const data = {
      saved: await get('rv4_saved', []), books: await get('rv4_books', []), meal_plan: await get('rv4_meal_plan', {}),
      shopping: await get('rv4_master_shop', []), remi_explicit: profile, followed_bloggers: await get('cpc_followed_bloggers', []),
      user_stores: await get('cpc_user_stores', []), coupons, wallet_coupons: coupons, activities: await get('rv4_activities', []),
    };
    await fetchWithTimeout('https://app.clickpickandcook.com/.netlify/functions/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'push', userId: authUser.id, token: authUser.token, data }),
    }, 20000);
  } catch (e) { /* best effort; the name is still on the phone */ }
}

async function readJson(res) {
  try { return await res.json(); } catch (e) { return {}; }
}

export function useAuth() {
  const [user, setUserState] = useState(null);
  // Every change of user also updates the in-memory token that index.js attaches to our server calls (`x-fern-token`).
  const userRef = useRef(null);
  userRef.current = user;
  const lastRefreshRef = useRef(Date.now()); // when the access token was last known to be new
  const refreshingRef = useRef(false);
  const setUser = (next) => {
    setAuthToken(next && next.token ? next.token : '');
    if (next && next.token && next.token !== (userRef.current && userRef.current.token)) lastRefreshRef.current = Date.now();
    setUserState(next);
  };
  const [loading, setLoading] = useState(true);
  // Tracks whether the last cloud sync pull failed, so the UI can show a
  // visible "couldn't sync -- retry" banner instead of the failure being a
  // silent console.warn nobody sees (see syncPull below).
  const [syncError, setSyncError] = useState(false);
  // The saved sign-in can no longer be renewed (the server ended it): the person has to sign in again.
  const [sessionExpired, setSessionExpired] = useState(false);

  // Remembered across sign-outs: a phone that has signed in before opens the login screen on Sign In, a fresh install on Create account.
  useEffect(() => { if (user?.id) AsyncStorage.setItem('fern_has_signed_in', '1').catch(() => {}); }, [user?.id]);

  // ── Refresh token ────────────────────────────────────────────────────────────
  // Returns { token, refreshToken } on success, { dead: true } when the server says this refresh token can never work
  // again (already used / revoked: the person must sign in again), or null for a passing failure (offline, slow).
  // One request per refresh token at a time: two refreshes with the same token make Supabase treat the second as
  // reuse ("Possible abuse attempt") and end the whole session.
  const tryRefreshToken = (refreshToken) => {
    if (!refreshToken) return Promise.resolve(null);
    if (refreshInflight.has(refreshToken)) return refreshInflight.get(refreshToken);
    const p = (async () => {
      try {
        const res = await fetchWithTimeout(AUTH_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refresh', refreshToken }),
        }, 15000);
        const data = await readJson(res);
        if (data && data.success && data.token) {
          console.log('🔁✅ Refresh succeeded');
          return { token: data.token, refreshToken: data.refreshToken || refreshToken };
        }
        const msg = String((data && (data.error || data.code)) || '');
        console.warn('🔁❌ Refresh failed:', res.status, msg.slice(0, 120));
        // An older server answered a refused renewal as success with no token; that also means the sign-in is over.
        if (data && data.success && !data.token) return { dead: true };
        if (/already.?used|abuse|invalid refresh|refresh.?token.?not.?found|revoked|session.*not.*found|token refresh failed/i.test(msg)) return { dead: true };
        return null;
      } catch (e) {
        console.warn('🔁❌ Refresh request threw:', e.message);
        return null;
      } finally {
        setTimeout(() => refreshInflight.delete(refreshToken), 0);
      }
    })();
    refreshInflight.set(refreshToken, p);
    return p;
  };

  // Load persisted user on mount; attempt token refresh if we have a stored refreshToken
  //
  // IMPORTANT: this restore path re-authenticates the person from the
  // Keychain-backed AUTH_KEY, which survives an app deletion+reinstall.
  // AsyncStorage (where saved recipes, cookbooks, stores, etc. actually
  // live on-device) does NOT survive a reinstall -- it starts empty. If
  // this path doesn't re-pull from the server, a reinstalled app looks
  // completely empty even though the account's data is untouched on
  // Supabase. So every branch below re-syncs before finishing.
  useEffect(() => {
    SecureStore.getItemAsync(AUTH_KEY).then(async (val) => {
      if (val) {
        const savedUser = JSON.parse(val);
        // An account saved by an older build with no sign-in key at all can never sync: ask them to sign in again.
        if (!savedUser?.token && !savedUser?.refreshToken) {
          await SecureStore.deleteItemAsync(AUTH_KEY).catch(() => {});
          setLoading(false);
          return;
        }
        // Try to silently refresh the token so the session stays alive
        if (savedUser.refreshToken) {
          const refreshed = await tryRefreshToken(savedUser.refreshToken);
          if (refreshed?.dead) setSessionExpired(true);
          if (refreshed?.token) {
            const updatedUser = { ...savedUser, token: refreshed.token, refreshToken: refreshed.refreshToken };
            await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(updatedUser));
            await saveAuthMirror(JSON.stringify({
              id: updatedUser.id,
              email: updatedUser.email,
              token: updatedUser.token,
              refreshToken: updatedUser.refreshToken,
            }));
            await syncPull(updatedUser.id, updatedUser.token);
            setUser(updatedUser);
            console.log('🔁✅ Session restored via refresh token for user:', updatedUser.id);
          } else {
            // Refresh failed — still load the saved user; let individual API calls handle expiry.
            // Still attempt a sync pull with the (possibly stale) token: if it's
            // actually still valid this repopulates local data; if not, syncPull
            // just warns and leaves the empty defaults, same as it already does today.
            await syncPull(savedUser.id, savedUser.token);
            setUser(savedUser);
            lastRefreshRef.current = 0; // the saved key may already be expired: renew at the first chance
            console.warn('🔁⚠️  Refresh failed on startup — using cached session, may be expired');
          }
        } else {
          await syncPull(savedUser.id, savedUser.token);
          setUser(savedUser);
        }
      }
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sync pull after login ────────────────────────────────────────────────────
  const syncPull = async (userId, token) => {
    try {
      // Give up after 40 s: a stalled request used to hold the whole app on its
      // start-up screen and then show "Couldn't sync your data".
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 40000) : null;
      let res;
      let result;
      try {
        res = await fetch('https://app.clickpickandcook.com/.netlify/functions/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'pull', userId, token }),
          signal: ctrl ? ctrl.signal : undefined,
        });
        if (!res.ok) throw new Error(`Sync pull failed: HTTP ${res.status}`);
        result = await res.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
      // A non-2xx response used to fall straight through to `result.data`
      // being undefined, silently treated the same as "no data in the
      // cloud" instead of "the pull itself failed" -- route every failure
      // mode through the same catch() below.
      const d = result.data || {};
      // Changes made on this phone that never reached the server (slow or no connection) are kept, not overwritten
      // by the older server copy; the next useSync pull uploads them first.
      if (userId && (await AsyncStorage.getItem(UNSENT_KEY)) === String(userId)) { setSyncError(false); return; }
      await AsyncStorage.setItem('rv4_saved',            JSON.stringify(d.saved            || []));
      await AsyncStorage.setItem('rv4_books',            JSON.stringify(d.books            || []));
      await AsyncStorage.setItem('rv4_meal_plan',        JSON.stringify(d.meal_plan        || {}));
      await AsyncStorage.setItem('rv4_master_shop',      JSON.stringify(d.shopping         || []));
      await AsyncStorage.setItem('remi_explicit',        JSON.stringify(d.remi_explicit    || {}));
      await AsyncStorage.setItem('cpc_followed_bloggers',JSON.stringify(d.followed_bloggers|| []));
      await AsyncStorage.setItem('cpc_user_stores',      JSON.stringify(d.user_stores      || []));
      await AsyncStorage.setItem('rv4_wallet_coupons',   JSON.stringify(d.coupons || d.wallet_coupons || []));
      await AsyncStorage.setItem('rv4_activities',       JSON.stringify(d.activities        || []));
      await AsyncStorage.setItem('fern_user_tier',       JSON.stringify(d.tier              || 'free'));
      setSyncError(false);
    } catch (e) {
      // Previously this warning was the ONLY trace of a failed sync --
      // invisible to the person using the app, who'd just see whatever was
      // already in AsyncStorage (often nothing, right after a reinstall)
      // with no indication anything went wrong or that retrying might fix
      // it. Track it in state instead so the UI can show a real banner.
      console.warn('Sync pull failed:', e.message);
      setSyncError(true);
    }
  };

  // Lets the UI retry a failed sync without needing to know the user's id/
  // token itself -- just calls syncPull again with whatever's currently
  // signed in.
  const retrySync = () => {
    if (user) return syncPull(user.id, user.token);
  };

  // ── Sign in with REST API ───────────────────────────────────────────────────
  const signInWithSupabase = async (email, password) => {
    console.log('🔷 signInWithSupabase (REST API) called with email:', email);
    try {
      console.log('🔷 Calling REST API endpoint:', AUTH_URL);
      const res = await fetchWithTimeout(AUTH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', email, password }),
      }, 20000);
      console.log('🔷 REST API response status:', res.status);

      const data = await readJson(res);
      console.log('🔷 REST API response:', data && data.user ? 'user returned' : (data && data.error) || 'no user');

      // Login failed — attempt refresh token fallback before surfacing the error
      if (!data.user || !res.ok || data.error) {
        console.log('🔷 Login did not return a user (error:', data.error, ') — attempting refresh token fallback...');
        const stored = await readAuthMirror();
        const storedAuth = stored ? JSON.parse(stored) : null;
        // Only for the same email: a wrong password must never sign someone into the account last used on this phone.
        if (storedAuth?.refreshToken && String(storedAuth.email || '').trim().toLowerCase() === String(email || '').trim().toLowerCase()) {
          const refreshed = await tryRefreshToken(storedAuth.refreshToken);
          if (refreshed?.token) {
            console.log('🔷✅ Refresh token fallback succeeded — restoring session');
            const updatedUser = {
              ...storedAuth,
              token: refreshed.token,
              refreshToken: refreshed.refreshToken,
            };
            await saveAuthMirror(JSON.stringify(updatedUser));
            await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(updatedUser));
            await syncPull(updatedUser.id, updatedUser.token);
            setUser(updatedUser);
            return updatedUser;
          }
          console.log('🔷❌ Refresh token fallback also failed');
        } else {
          console.log('🔷 No stored refresh token available for fallback');
        }
        throw new Error(data.error || data.message || 'Login failed');
      }
      
      const token = data.access_token || data.token;
      const refreshToken = data.refresh_token || data.refreshToken;
      const authUser = {
        ...data.user,
        token,
        refreshToken,
      };
      console.log('🔷 Auth user ID:', authUser?.id, 'Token:', token ? 'exists' : 'missing');
      
      // Save auth tokens
      await saveAuthMirror(JSON.stringify({
        id: authUser.id,
        email: authUser.email,
        token: authUser.token,
        refreshToken: authUser.refreshToken,
      }));
      console.log('🔷 Saved auth tokens');
      
      // Sync data
      console.log('🔷 Starting syncPull...');
      await syncPull(authUser.id, authUser.token);
      console.log('🔷 syncPull completed');
      
      // Save to secure storage and update state
      await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(authUser));
      console.log('🔷 Saved to SecureStore, now updating state...');
      
      // Update state - this will trigger App component re-render
      setUser(authUser);
      console.log('🔷 State updated, returning user');
      
      // Wait a tick to ensure state has propagated
      await new Promise(resolve => setTimeout(resolve, 0));
      
      return authUser;
    } catch (e) {
      console.error('🔷 signInWithSupabase error:', e);
      throw new Error(e.message || 'Sign in failed');
    }
  };

  // ── Sign up with Supabase ────────────────────────────────────────────────────
  const signUpWithSupabase = async (email, password, name) => {
    try {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      
      const session = data.session;
      // An email that already has an account comes back with no identities and no session.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw new Error('account_exists');
      // No session = the account needs its email confirmed first; don't sign in without a token.
      if (!session || !data.user) throw new Error('check_email');
      const authUser = { ...data.user, token: session.access_token, refreshToken: session.refresh_token };
      
      // Save auth tokens
      await saveAuthMirror(JSON.stringify({
        id: authUser.id,
        email: authUser.email,
        token: session?.access_token,
        refreshToken: session?.refresh_token
      }));
      
      await syncPull(authUser.id, session.access_token);
      // The name is written after the pull, which would otherwise overwrite it with the empty server profile.
      try {
        const prof = JSON.parse((await AsyncStorage.getItem('remi_explicit')) || '{}') || {};
        if (name && !prof.userName) {
          await AsyncStorage.setItem('remi_explicit', JSON.stringify({ ...prof, userName: name }));
          pushProfileName(authUser, { ...prof, userName: name });
        }
      } catch (e) { /* the name is optional */ }
      
      // Save to secure storage and update state
      await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(authUser));
      setUser(authUser);
      
      return authUser;
    } catch (e) {
      throw new Error(e.message || 'Sign up failed');
    }
  };

  // ── Apple / Google sign-in ───────────────────────────────────────────────────
  // Both end the same way as email login: store the session, pull the cloud data, set the user.
  const finishSocialSignIn = async (authUser) => {
    await saveAuthMirror(JSON.stringify({
      id: authUser.id, email: authUser.email, token: authUser.token, refreshToken: authUser.refreshToken,
    }));
    await syncPull(authUser.id, authUser.token);
    await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(authUser));
    setUser(authUser);
    return authUser;
  };

  const appleAvailable = async () => {
    if (Platform.OS !== 'ios' || !AppleAuthentication) return false;
    try { return await AppleAuthentication.isAvailableAsync(); } catch (e) { return false; }
  };
  const googleAvailable = () => !!WebBrowser;

  // Apple: native sheet -> identity token -> Supabase signInWithIdToken (provider "apple").
  // Returns null if the person cancelled.
  const signInWithApple = async () => {
    if (!AppleAuthentication) throw new Error('Apple sign-in is not available in this version of the app.');
    let cred;
    try {
      cred = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
    } catch (e) {
      if (e && e.code === 'ERR_REQUEST_CANCELED') return null;
      throw e;
    }
    if (!cred?.identityToken) throw new Error('Apple did not return a sign-in token.');
    const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken });
    if (error) throw new Error(error.message || 'Apple sign-in failed');
    const session = data.session;
    const fullName = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ').trim();
    const authUser = {
      id: data.user.id,
      email: data.user.email || cred.email || '',
      name: fullName || data.user.user_metadata?.full_name || data.user.user_metadata?.name || (data.user.email || '').split('@')[0],
      token: session.access_token,
      refreshToken: session.refresh_token,
    };
    await finishSocialSignIn(authUser);
    // Apple only sends the name on the very first sign-in; keep it if the profile has none (after syncPull).
    if (fullName) {
      try {
        const raw = await AsyncStorage.getItem('remi_explicit');
        const prof = raw ? JSON.parse(raw) : {};
        if (!prof.userName) await AsyncStorage.setItem('remi_explicit', JSON.stringify({ ...prof, userName: fullName }));
      } catch (e) {}
    }
    return authUser;
  };

  // Google: the existing `auth` function builds the Supabase Google URL for our own redirect; we open it in the
  // system web sheet, Supabase sends the person back to fern://auth#access_token=..., and `oauth_user` turns the
  // token into the same user shape email login returns. Returns null if cancelled.
  const signInWithGoogle = async () => {
    if (!WebBrowser) throw new Error('Google sign-in is not available in this version of the app.');
    const startRes = await fetch(AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'google', redirectTo: OAUTH_REDIRECT }),
    });
    const start = await startRes.json();
    if (!start?.url) throw new Error(start?.error || 'Could not start Google sign-in.');
    // Open our own address first (it forwards to Supabase) so iOS's prompt names app.clickpickandcook.com, not the Supabase project address.
    const startAddress = `${AUTH_URL.replace(/auth$/, 'google-start')}?to=${encodeURIComponent(start.url)}`;
    const result = await WebBrowser.openAuthSessionAsync(startAddress, OAUTH_REDIRECT);
    if (result.type !== 'success' || !result.url) return null;
    const frag = result.url.includes('#') ? result.url.split('#')[1] : (result.url.split('?')[1] || '');
    const params = {};
    frag.split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) params[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
    if (params.error_description || params.error) throw new Error(params.error_description || params.error);
    if (!params.access_token) throw new Error('Google did not return a sign-in token.');
    const res = await fetch(AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'oauth_user', token: params.access_token, refreshToken: params.refresh_token || '' }),
    });
    const data = await res.json();
    if (!res.ok || data.error || !data.user) throw new Error(data.error || 'Google sign-in failed');
    return finishSocialSignIn({ ...data.user, token: data.token, refreshToken: data.refreshToken });
  };

  // ── Forgot password ─────────────────────────────────────────────────────────
  // Triggers the backend's Supabase-recovery-email flow. Never receives a
  // code back here -- the code only ever reaches the person via email.
  const forgotPassword = async (email) => {
    const res = await fetch(AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'forgot', email }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Could not send reset code');
    }
    return true;
  };

  // ── Reset password (with the code from the forgot-password email) ─────────
  // On success the backend returns the same {user, token, refreshToken}
  // shape as login, so this mirrors signInWithSupabase's tail end to land
  // the person back in the app already signed in with their new password.
  const resetPassword = async ({ email, code, newPassword }) => {
    const res = await fetch(AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reset', email, code, newPassword }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Password reset failed');
    }

    const token = data.token;
    const refreshToken = data.refreshToken;
    const authUser = { ...data.user, token, refreshToken };

    await saveAuthMirror(JSON.stringify({
      id: authUser.id,
      email: authUser.email,
      token: authUser.token,
      refreshToken: authUser.refreshToken,
    }));

    await syncPull(authUser.id, authUser.token);
    await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(authUser));
    setUser(authUser);

    return authUser;
  };

  // ── Keep the sign-in key fresh while the app stays open ────────────────────────
  // The access token lasts about an hour and was only renewed at launch, so a long session ended up sending an expired
  // one (the server then treats the person as a guest, and sync can fail). Renew it when it is older than 40 minutes:
  // checked every 5 minutes and whenever the app comes back to the front. One renewal at a time; a failed try
  // (offline) simply runs again at the next check.
  useEffect(() => {
    if (!user?.id) return undefined;
    const keepFresh = async () => {
      const u = userRef.current;
      if (!u?.refreshToken || refreshingRef.current) return;
      if (Date.now() - lastRefreshRef.current < 40 * 60 * 1000) return;
      refreshingRef.current = true;
      try {
        const refreshed = await tryRefreshToken(u.refreshToken);
        if (refreshed?.dead) { setSessionExpired(true); return; }
        const still = userRef.current;
        if (refreshed?.token && still && still.id === u.id) {
          const updated = { ...still, token: refreshed.token, refreshToken: refreshed.refreshToken || still.refreshToken };
          await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(updated)).catch(() => {});
          await saveAuthMirror(JSON.stringify({ id: updated.id, email: updated.email, token: updated.token, refreshToken: updated.refreshToken }));
          lastRefreshRef.current = Date.now();
          setUser(updated);
        }
      } catch (e) { /* try again at the next check */ } finally {
        refreshingRef.current = false;
      }
    };
    const timer = setInterval(keepFresh, 5 * 60 * 1000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') keepFresh(); });
    return () => { clearInterval(timer); sub?.remove?.(); };
  }, [user?.id]);

  // ── Delete account ───────────────────────────────────────────────────────────
  const deleteAccount = async () => {
    if (!user?.token && !user?.refreshToken) throw new Error('Not signed in');
    // A fresh sign-in key first: the saved one may have expired while the app was open.
    let token = user.token;
    if (user.refreshToken) {
      const refreshed = await tryRefreshToken(user.refreshToken);
      if (refreshed?.token) {
        token = refreshed.token;
        // Keep the renewed keys: the old refresh token is now used up, and losing the new one ends the sign-in.
        const updated = { ...user, token: refreshed.token, refreshToken: refreshed.refreshToken || user.refreshToken };
        await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(updated)).catch(() => {});
        await saveAuthMirror(JSON.stringify({ id: updated.id, email: updated.email, token: updated.token, refreshToken: updated.refreshToken }));
        setUser(updated);
      }
    }
    const res = await fetchWithTimeout(AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete_account', token }),
    }, 30000);
    const data = await readJson(res);
    if (!res.ok || !data.success) throw new Error(data.error || `delete failed (${res.status})`);
    await AsyncStorage.clear().catch(() => {});
    await resetUnsentChanges();
    await SecureStore.deleteItemAsync(AUTH_KEY).catch(() => {});
    try { await supabase.auth.signOut(); } catch (e) { /* already gone */ }
    clearGrant();
    setUser(null);
  };

  // ── Sign in again after the sign-in expired ──────────────────────────────────
  // Unlike signOut this keeps everything on the phone, including changes that never reached the server: after the
  // person signs in with the same account, syncPull keeps them (fern_sync_unsent) and the next push uploads them.
  const signInAgain = async () => {
    await SecureStore.deleteItemAsync(AUTH_KEY).catch(() => {});
    await clearAuthMirror();
    setSessionExpired(false);
    setSyncError(false);
    setUser(null);
  };

  // ── Sign out ─────────────────────────────────────────────────────────────────
  const signOut = async () => {
    try { await AsyncStorage.multiRemove(['fern_household', 'fern_household_hv']); } catch (e) { /* best effort */ }
    try { await supabase.auth.signOut(); } catch (e) { /* offline: still sign out on this phone */ }
    await SecureStore.deleteItemAsync(AUTH_KEY);
    await clearAuthMirror();
    await resetUnsentChanges();
    clearGrant(); // an admin-granted plan belongs to the account, not the device
    setUser(null);
  };

  return { 
    user, 
    loading, 
    signInWithSupabase, 
    signUpWithSupabase, 
    deleteAccount,
    forgotPassword,
    resetPassword,
    signInWithApple,
    signInWithGoogle,
    appleAvailable,
    googleAvailable,
    signOut, 
    syncPull,
    tryRefreshToken,
    syncError,
    retrySync,
    sessionExpired,
    signInAgain,
  };
}

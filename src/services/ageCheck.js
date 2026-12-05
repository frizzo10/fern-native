// Age check through the phone's own age signal (Apple's Declared Age Range on iOS 26+, Google Play Age Signals on
// Android), for California's Digital Age Assurance Act (from 2027-01-01) and the Utah / Louisiana / Texas style
// laws. The App Store / Play Store already know the account holder's age range; the law asks the app to request
// that signal and treat it as knowing the user's age. Fern's Terms say 13 and up, so an under-13 signal blocks use.
//
// The native module only exists in builds made after this change (1.1.13+). It is loaded with
// requireOptionalNativeModule, which never throws, so an older binary that gets this code by update simply skips it.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import AsyncStorage from '@react-native-async-storage/async-storage';

const AgeRange = requireOptionalNativeModule('ExpoAgeRange');
const KEY = 'fern_age_check'; // device-only: { at, lower, upper, how, under13 }
const RECHECK_MS = 24 * 60 * 60 * 1000;

export const MIN_AGE = 13;

export function ageCheckAvailable() {
  return !!AgeRange;
}

// On iOS older than 26 the module answers lowerBound 18 without asking anyone; that is "unknown", never "adult".
function iosVersionMajor() {
  const v = parseInt(String(Platform.Version || '0').split('.')[0], 10);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Asks the store for the user's age range (the OS shows its own "share your age range" sheet the first time and
 * caches the answer). Returns { under13, known, lower, upper, how }. Never throws: any failure counts as "unknown"
 * (allowed in), because blocking everyone whose phone cannot answer would lock out most adults.
 */
export async function checkAge({ force = false } = {}) {
  const unknown = { under13: false, known: false };
  if (!AgeRange || typeof AgeRange.requestAgeRangeAsync !== 'function') return unknown;
  if (Platform.OS === 'ios' && iosVersionMajor() < 26) return unknown;
  try {
    if (!force) {
      const saved = JSON.parse((await AsyncStorage.getItem(KEY)) || 'null');
      // A recent answer is reused; an under-13 answer is always asked again (the account may have changed).
      if (saved && !saved.under13 && Date.now() - (saved.at || 0) < RECHECK_MS) return { ...saved, known: true };
    }
    const r = await AgeRange.requestAgeRangeAsync({ threshold1: MIN_AGE, threshold2: 18 });
    const lower = typeof r?.lowerBound === 'number' ? r.lowerBound : null;
    const upper = typeof r?.upperBound === 'number' ? r.upperBound : null;
    // Under 13 only when the store says the top of the range is below 13.
    const under13 = upper != null && upper < MIN_AGE;
    const out = { at: Date.now(), lower, upper, how: r?.ageRangeDeclaration || r?.userStatus || null, under13 };
    try { await AsyncStorage.setItem(KEY, JSON.stringify(out)); } catch (e) { /* best effort */ }
    return { ...out, known: lower != null || upper != null };
  } catch (e) {
    // ERR_AGE_RANGE_USER_DECLINED / NOT_AVAILABLE / Play errors: unknown.
    return unknown;
  }
}

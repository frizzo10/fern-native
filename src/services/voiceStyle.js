// Which voice Fern speaks in (2026-12-18). Device-only `fern_voice_style`: 'fern' (her usual voice, default) or
// 'butler' (a calm British man, Kokoro bm_george on DeepInfra). English only: in Spanish she always keeps her usual
// voice. The chef and the puppet pass their own voice and are not affected. fern-speak falls back to an Azure British
// man (en-GB-RyanNeural) if DeepInfra fails.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const VOICE_STYLE_KEY = 'fern_voice_style';
export const BUTLER_VOICE = 'bm_george';

let cached = null; // 'fern' | 'butler' once read
const listeners = new Set();

export async function getVoiceStyle() {
  if (cached) return cached;
  try { cached = (await AsyncStorage.getItem(VOICE_STYLE_KEY)) === 'butler' ? 'butler' : 'fern'; } catch (e) { cached = 'fern'; }
  return cached;
}

export async function setVoiceStyle(style) {
  cached = style === 'butler' ? 'butler' : 'fern';
  try { await AsyncStorage.setItem(VOICE_STYLE_KEY, cached); } catch (e) { /* ignore */ }
  listeners.forEach((fn) => { try { fn(cached); } catch (e) { /* ignore */ } });
}

export function subscribeVoiceStyle(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Extra fern-speak body fields for Fern's own lines: {} for her usual voice, the butler voice in English.
export async function fernVoiceFields(locale) {
  if (!String(locale || 'en').toLowerCase().startsWith('en')) return {};
  return (await getVoiceStyle()) === 'butler' ? { voice: BUTLER_VOICE, provider: 'deepinfra' } : {};
}

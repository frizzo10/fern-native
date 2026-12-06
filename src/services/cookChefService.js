// Chef tips for Cook Mode, spoken in the chef voice (Echo): the trick on the key step, how to plate it, and an optional
// finishing touch. One `ai` call per recipe (fern_chat), cached on the phone in device-only `fern_cook_chef`
// { [key]: { tips: { keyStep, trick, plate, finish }, at } }. keyStep is a 0-based index into the recipe's own method steps.
import AsyncStorage from '@react-native-async-storage/async-storage';

const AI_URL = 'https://app.clickpickandcook.com/.netlify/functions/ai';
const CACHE_KEY = 'fern_cook_chef';
const MAX_CACHE = 60;
const inflight = {};

// Kokoro (DeepInfra) voice id picked by Frank on voices.html. English only; Spanish keeps Fern's voice.
export const CHEF_VOICE = 'am_echo';
export const chefVoiceFor = (locale) => (String(locale || 'en').startsWith('es') ? null : CHEF_VOICE);
// The chef's hand puppet tells the jokes in a squeaky voice: an Azure child voice pitched up (Kokoro has no pitch control).
export const puppetVoiceFor = (locale) => (String(locale || 'en').startsWith('es')
  ? { voice: 'es-MX-DaliaNeural', provider: 'azure', pitch: '+15%', rate: '-6%' }
  : { voice: 'en-US-AnaNeural', provider: 'azure', pitch: '+12%', rate: '-6%' });

const keyOf = (r, locale) => `v2|${locale || 'en'}|${String(r?.id || r?.title || '').slice(0, 100)}|${(r?.methodSteps || []).length}`;

async function readCache() {
  try { return JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) || '{}') || {}; } catch (e) { return {}; }
}

const clean = (s) => String(s || '').replace(/^\s*(here'?s the trick|the trick|tip|chef'?s tip)\s*[:.,-]\s*/i, '').trim().slice(0, 260);

async function askAi(steps, recipe, locale) {
  const es = String(locale || 'en').startsWith('es');
  const system =
    'You are a restaurant chef coaching a home cook through this recipe made with grocery-store ingredients. ' +
    'Reply with ONLY JSON: {"key_step":N,"trick":"...","plate":"...","finish":"..."}. ' +
    'key_step = the number of the ONE step where technique matters most (searing, not overcrowding, resting meat, emulsifying a sauce...). ' +
    'trick = one or two short spoken sentences with the real technique for that step (temperatures, times, what to look for). ' +
    'plate = one or two short sentences on how to plate THIS dish like a restaurant. ' +
    'finish = one short sentence with ONE finishing touch that is specific to THIS dish, or "". ' +
    'Pick it from what this dish really needs: a herb or cheese already in the recipe, flaky salt, a knob of butter, toasted nuts or crumbs for crunch, a drizzle of good olive oil, a spoon of the sauce, letting it rest. ' +
    'Do NOT suggest lime or lemon juice or zest unless lime or lemon is already in the ingredients or is truly classic for this dish (tacos, fish, pho...). Never a generic squeeze of citrus. ' +
    'Never use an ingredient that clashes with the dish (no citrus on desserts, creamy pasta, chocolate or breakfast). If nothing specific would help, return "" (empty is better than a generic tip). ' +
    'Talk like a friendly chef out loud: no lists, no emoji, no markdown, do not start with "Here\'s the trick" (that is added). ' +
    `Write in ${es ? 'Spanish' : 'English'}.`;
  const content =
    `Recipe: ${recipe?.title || ''}\nIngredients:\n${(recipe?.ingredients || []).slice(0, 40).join('\n')}\n\n` +
    `Steps:\n${steps.slice(0, 20).map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'FernApp/1.0 (myaifern.com)' },
      body: JSON.stringify({ system, messages: [{ role: 'user', content }], locale: locale || 'en', feature: 'fern_chat' }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error('ai ' + res.status);
    const json = await res.json();
    const text = (json?.content || []).filter((p) => p?.type === 'text').map((p) => p.text).join(' ') || json?.message || json?.reply || '';
    const m = String(text).match(/\{[\s\S]*\}/);
    const p = m ? JSON.parse(m[0]) : null;
    if (!p) return null;
    const n = Math.round(Number(p.key_step));
    const keyStep = Number.isFinite(n) && n >= 1 && n <= steps.length ? n - 1 : -1;
    const tips = { keyStep, trick: clean(p.trick), plate: clean(p.plate), finish: clean(p.finish) };
    return tips.trick || tips.plate ? tips : null;
  } finally {
    clearTimeout(timer);
  }
}

// `steps` = the recipe's own method steps (without the Get ready step). Null when the AI fails.
export async function getChefTips(recipe, steps, locale = 'en') {
  if (!recipe || !Array.isArray(steps) || steps.length < 2) return null;
  const key = keyOf(recipe, locale);
  const cache = await readCache();
  if (cache[key] && cache[key].tips) return cache[key].tips;
  if (!inflight[key]) {
    inflight[key] = askAi(steps, recipe, locale)
      .then(async (tips) => {
        if (tips) {
          const all = await readCache();
          all[key] = { tips, at: Date.now() };
          const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
          keys.slice(MAX_CACHE).forEach((k) => delete all[k]);
          try { await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(all)); } catch (e) { /* best effort */ }
        }
        return tips;
      })
      .catch(() => null)
      .finally(() => { delete inflight[key]; });
  }
  return inflight[key];
}

export function warmChefTips(recipe, locale) {
  const steps = Array.isArray(recipe?.methodSteps) ? recipe.methodSteps : [];
  getChefTips(recipe, steps, locale).catch(() => {});
}

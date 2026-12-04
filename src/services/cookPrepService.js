// "Get ready" step for Cook Mode: what to prepare before step 1 (preheat, pans to get out, what to chop/measure/thaw).
// One `ai` call per recipe (fern_chat), cached on the phone in device-only `fern_cook_prep` { [key]: { lines, at } }.
// localPrep() builds a plain version from the recipe text itself, used while offline or when the AI fails.
import AsyncStorage from '@react-native-async-storage/async-storage';

const AI_URL = 'https://app.clickpickandcook.com/.netlify/functions/ai';
const CACHE_KEY = 'fern_cook_prep';
const MAX_CACHE = 60;
const inflight = {};

const keyOf = (r, locale) => `${locale || 'en'}|${String(r?.id || r?.title || '').slice(0, 100)}|${(r?.methodSteps || []).length}`;

const PREP_WORDS = /\b(chopped|diced|minced|sliced|grated|shredded|peeled|cubed|julienned|zested|juiced|crushed|beaten|softened|melted|room temperature|drained|rinsed|thawed|toasted|trimmed|halved|quartered|picad[oa]s?|cortad[oa]s?|rallad[oa]s?|derretid[oa]s?)\b/i;

export function localPrep(recipe, locale = 'en') {
  const es = String(locale).startsWith('es');
  const lines = [];
  const steps = (recipe?.methodSteps || []).join(' ');
  const oven = steps.match(/(preheat|precalienta)[^.]*?(\d{3})\s*°?\s*([FC])?/i);
  if (oven) lines.push(es ? `Precalienta el horno a ${oven[2]}°${oven[3] || 'F'}.` : `Preheat the oven to ${oven[2]}°${oven[3] || 'F'}.`);
  (recipe?.ingredients || []).forEach((ing) => {
    const s = String(ing || '').trim();
    if (s && PREP_WORDS.test(s)) lines.push(s.replace(/^./, (c) => c.toUpperCase()));
  });
  lines.push(es ? 'Mide y aparta los demás ingredientes.' : 'Measure out the rest of the ingredients and set them by the stove.');
  return lines.slice(0, 10);
}

async function readCache() {
  try { return JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) || '{}') || {}; } catch (e) { return {}; }
}

async function askAi(recipe, locale) {
  const system =
    'You are Fern, a home-cooking helper. Write the "get ready" list a cook does BEFORE step 1 of this recipe (mise en place). ' +
    'Reply with ONLY JSON: {"prep":["..."]}. 4 to 9 short lines, in the order to do them: preheat oven or grill (with temperature) if used, ' +
    'the pans/tools to get out, everything to wash, chop, slice, mince, grate, measure or mix ahead (say the amount, e.g. "Mince 3 garlic cloves"), ' +
    'anything to thaw, soften or bring to room temperature, and liquids to separate or set aside. Only what THIS recipe needs; never repeat a cooking step. ' +
    `Write in ${String(locale || 'en').startsWith('es') ? 'Spanish' : 'English'}. No markdown.`;
  const content =
    `Recipe: ${recipe?.title || ''}\nIngredients:\n${(recipe?.ingredients || []).slice(0, 40).join('\n')}\n\n` +
    `Steps:\n${(recipe?.methodSteps || []).slice(0, 20).map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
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
    const parsed = m ? JSON.parse(m[0]) : null;
    const lines = (Array.isArray(parsed?.prep) ? parsed.prep : [])
      .map((x) => String(x || '').replace(/^[\s•\-\d.)]+/, '').trim())
      .filter(Boolean)
      .slice(0, 10);
    return lines.length >= 2 ? lines : null;
  } finally {
    clearTimeout(timer);
  }
}

// The prep lines for this recipe: cached, else one AI call (shared if already running). Null when the AI fails.
export async function getPrep(recipe, locale = 'en') {
  if (!recipe || !(recipe.methodSteps || []).length) return null;
  const key = keyOf(recipe, locale);
  const cache = await readCache();
  if (cache[key] && Array.isArray(cache[key].lines)) return cache[key].lines;
  if (!inflight[key]) {
    inflight[key] = askAi(recipe, locale)
      .then(async (lines) => {
        if (lines) {
          const all = await readCache();
          all[key] = { lines, at: Date.now() };
          const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
          keys.slice(MAX_CACHE).forEach((k) => delete all[k]);
          try { await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(all)); } catch (e) { /* best effort */ }
        }
        return lines;
      })
      .catch(() => null)
      .finally(() => { delete inflight[key]; });
  }
  return inflight[key];
}

// Fetch ahead (when a recipe is opened) so Cook Mode has the list right away.
export function warmPrep(recipe, locale) { getPrep(recipe, locale).catch(() => {}); }

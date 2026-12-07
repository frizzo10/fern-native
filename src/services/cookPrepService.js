// "Get ready" step for Cook Mode: what to prepare before step 1 (preheat, pans to get out, what to chop/measure/thaw).
// One `ai` call per recipe (fern_chat), cached on the phone in device-only `fern_cook_prep` { [key]: { lines, at } }.
// localPrep() builds a plain version from the recipe text itself, used while offline or when the AI fails.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeFractions } from '../utils/recipeNormalize';

const AI_URL = 'https://app.clickpickandcook.com/.netlify/functions/ai';
const CACHE_KEY = 'fern_cook_prep';
const MAX_CACHE = 60;
const inflight = {};

// The ingredient lines are part of the key, so a scaled recipe ("Use these amounts")
// gets its own Get ready list with the new amounts instead of the cached original.
const ingHash = (r) => {
  const txt = (r?.ingredients || []).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('|');
  let h = 0;
  for (let i = 0; i < txt.length; i += 1) h = ((h << 5) - h + txt.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};
const keyOf = (r, locale) => `v5|${locale || 'en'}|${String(r?.id || r?.title || '').slice(0, 100)}|${(r?.methodSteps || []).length}|${ingHash(r)}`;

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

// Safety net: drop lines the AI should not write (things the recipe does not need, hygiene filler).
const SKIP_LINE = /\b(if needed|if necessary|if desired|if using|not needed|not required|none for this|wash your hands|clean (the|your)|si es necesario|si lo deseas|no se necesita|lávate las manos)\b|\(none\b|\(ninguno/i;

// "to taste" seasonings are never measured ahead.
const BARE_SEASONING = /^(?:and\s+|y\s+)?(?:salt|pepper|black pepper|salt and pepper|sal|pimienta|sal y pimienta)\.?$/i;

// The AI sometimes ignores "at most 3 ingredients a line" and writes one long list.
// Split "Measure a, b, c, d, e" into lines of up to 3 items, each starting with the same verb,
// and drop bare salt / pepper from those lists.
export function splitLongLine(line) {
  const m = String(line).match(/^(\S+)\s+(.*)$/);
  if (!m) return [line];
  const verb = m[1];
  const items = m[2].split(/,\s*|\s+(?:and|y)\s+(?=\d)/).map((x) => x.trim().replace(/\.$/, '')).filter(Boolean);
  if (items.length <= 3) return [line];
  const kept = items.filter((x) => !BARE_SEASONING.test(x));
  const out = [];
  for (let i = 0; i < kept.length; i += 3) out.push(`${verb} ${kept.slice(i, i + 3).join(', ')}`);
  return out.length ? out : [line];
}

async function readCache() {
  try { return JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) || '{}') || {}; } catch (e) { return {}; }
}

async function askAi(recipe, locale) {
  const system =
    'You are Fern, a home-cooking helper. Write the "get ready" list a cook does BEFORE step 1 of this recipe (mise en place). ' +
    'Reply with ONLY JSON: {"prep":["..."]}. 3 to 8 short lines, in the order to do them. ' +
    'Include ONLY what this recipe really needs: preheating the oven or grill (with the temperature) ONLY if a step uses the oven or grill; ' +
    'the pans and tools to get out; each ingredient to cut, grate, measure or mix ahead, with the amount. ' +
    'Use the right word for each food: chop/dice/slice/mince only for things you cut (onion, garlic, herbs, meat); ' +
    'eggs are never minced or chopped; cheese is grated; liquids are measured. ' +
    'Every prep line must match what the STEPS do with that food. Only prep an ingredient when a step uses it cut, beaten, mashed, juiced or measured; ' +
    'if a step cooks it whole or as it comes (eggs fried or poached in a step, bacon or bread already in slices, a can opened in the pan), leave it OUT of the list. ' +
    'Crack and whisk eggs ONLY if a step beats, whisks or scrambles them. Never tell them to slice something that is already slices. ' +
    'Anything to thaw, soften or bring to room temperature if the recipe needs it. ' +
    'ONE task per line, at most 3 ingredients in a line, each with its amount; never one long line listing many ingredients. ' +
    'Say how to prepare whole foods the recipe uses in part: fruit to halve and scoop (passion fruit pulp), a lime or lemon to zest or juice, avocado to pit, citrus to segment. ' +
    'Never list salt or pepper (they go in to taste). Never write a line that only moves food without doing something to it (no "place the chicken in a bowl"); say what to do with it instead (pat dry, trim, season). ' +
    'Write amounts with plain fractions like 1/2 or 1 1/2 (no symbols like ½). ' +
    'NEVER write a line about something the recipe does not need, never write "if needed", "if desired" or "(none for this recipe)": just leave it out. ' +
    'No generic lines like "wash your hands" or "clean the pans". Never repeat a cooking step. ' +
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
      .map((x) => normalizeFractions(String(x || '').replace(/^\s*(?:[•\-*]\s*|\d+[.)]\s+)/, '').trim()))
      .filter(Boolean)
      .filter((x) => !SKIP_LINE.test(x) && !/^\s*slice\b.*\bslices\b/i.test(x))
      .flatMap(splitLongLine)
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

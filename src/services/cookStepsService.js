// Cook Mode steps that match the ingredients actually being used.
// When a recipe was scaled ("Use these amounts") or an ingredient was swapped, the method steps still
// carry the original amounts and names ("add 2 cups of broth", "melt the butter"). adaptSteps() asks the
// AI once to rewrite the steps for the new ingredient list, keeping the same number of steps.
// Cached on the phone in device-only `fern_cook_steps` { [key]: { steps, at } } (60 kept).
// Returns { steps, adapted: true } on success, { steps: original, adapted: false } when nothing changed
// or the AI could not do it.
import AsyncStorage from '@react-native-async-storage/async-storage';

const AI_URL = 'https://app.clickpickandcook.com/.netlify/functions/ai';
const CACHE_KEY = 'fern_cook_steps';
const MAX_CACHE = 60;
const inflight = {};

const lineOf = (x) => (typeof x === 'string' ? x : (x && (x.text || x.item || x.name)) || JSON.stringify(x || '')).trim();
const hash = (txt) => {
  let h = 0;
  for (let i = 0; i < txt.length; i += 1) h = ((h << 5) - h + txt.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

export function ingredientsDiffer(a, b) {
  const x = (a || []).map(lineOf);
  const y = (b || []).map(lineOf);
  if (x.length !== y.length) return true;
  return x.some((v, i) => v !== y[i]);
}

async function readCache() {
  try { return JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) || '{}') || {}; } catch (e) { return {}; }
}

async function askAi({ title, original, current, steps, servingsFrom, servingsTo, locale }) {
  const es = String(locale || 'en').startsWith('es');
  const system =
    'You are Fern, a home-cooking helper. A recipe method was written for the ORIGINAL ingredient list. ' +
    'The cook is now using the NEW ingredient list: amounts may be scaled and some ingredients may be swapped for substitutes. ' +
    'Rewrite every step so all amounts and ingredient names match the NEW list exactly. ' +
    'Change only what must change: amounts, ingredient names, and words that follow from a swap (for example "melt the butter" becomes "warm the olive oil"). ' +
    'If a swapped ingredient needs a different handling or time, say so briefly in that step. ' +
    'Pan size or cooking time may change for a much bigger or smaller batch; only then add a short note in that step. ' +
    'Keep EXACTLY the same number of steps in the same order. Do not number the steps. Use kitchen fractions (1/2, 1/4), never decimals; whole numbers for things you count (eggs, cloves, cans). ' +
    `Write in ${es ? 'Spanish' : 'English'}. Reply with ONLY JSON: {"steps":["..."]}. No markdown.`;
  const content =
    `Recipe: ${title || ''}\n` +
    (servingsFrom && servingsTo && String(servingsFrom) !== String(servingsTo) ? `Servings: ${servingsFrom} -> ${servingsTo}\n` : '') +
    `\nORIGINAL ingredients:\n${original.slice(0, 40).join('\n')}\n\nNEW ingredients:\n${current.slice(0, 40).join('\n')}\n\n` +
    `Steps (${steps.length}):\n${steps.slice(0, 25).map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'FernApp/1.0 (myaifern.com)' },
      body: JSON.stringify({ system, messages: [{ role: 'user', content }], locale: locale || 'en', feature: 'recipe_search' }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error('ai ' + res.status);
    const json = await res.json();
    const text = (json?.content || []).filter((p) => p?.type === 'text').map((p) => p.text).join(' ') || json?.message || json?.reply || '';
    const m = String(text).replace(/```json|```/g, '').match(/\{[\s\S]*\}/);
    const parsed = m ? JSON.parse(m[0]) : null;
    const out = (Array.isArray(parsed?.steps) ? parsed.steps : [])
      .map((x) => String(x || '').replace(/^\s*(step\s*\d+[:.)]?|paso\s*\d+[:.)]?|\d+[.)])\s*/i, '').trim());
    // Only accept a full, same-length answer; anything else would put the cook on the wrong step.
    if (out.length !== steps.length || out.some((s) => !s)) return null;
    return out;
  } finally {
    clearTimeout(timer);
  }
}

export async function adaptSteps({ title, id, original, current, steps, servingsFrom, servingsTo, locale }) {
  const stepList = (steps || []).map(lineOf).filter(Boolean);
  const orig = (original || []).map(lineOf);
  const cur = (current || []).map(lineOf);
  if (!stepList.length || !ingredientsDiffer(orig, cur)) return { steps: stepList, adapted: false };
  const key = `v1|${locale || 'en'}|${String(id || title || '').slice(0, 80)}|${hash(orig.join('|') + '#' + cur.join('|') + '#' + stepList.join('|'))}`;
  const cache = await readCache();
  if (cache[key]?.steps?.length === stepList.length) return { steps: cache[key].steps, adapted: true };
  if (!inflight[key]) {
    inflight[key] = askAi({ title, original: orig, current: cur, steps: stepList, servingsFrom, servingsTo, locale })
      .then(async (out) => {
        if (out) {
          const all = await readCache();
          all[key] = { steps: out, at: Date.now() };
          const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
          keys.slice(MAX_CACHE).forEach((k) => { delete all[k]; });
          try { await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(all)); } catch (e) { /* phone storage full: still use it now */ }
        }
        return out;
      })
      .catch(() => null)
      .finally(() => { setTimeout(() => { delete inflight[key]; }, 0); });
  }
  const out = await inflight[key];
  return out ? { steps: out, adapted: true } : { steps: stepList, adapted: false };
}

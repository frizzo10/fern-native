import { logApiResponse } from '../utils/apiLogger';

const SYSTEM_PROMPT = 'You are a helpful cooking assistant. The user gives a recipe and one ingredient from it. Suggest 3 to 4 realistic substitutes for that ingredient that work well in this specific recipe. Return ONLY a JSON array of objects: [{"name": string, "amount": string, "note": string}]. "amount" is how much to use in place of the original quantity. "note" is one short sentence on how it changes taste or texture. No markdown.';

function parseArray(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  try {
    const direct = JSON.parse(raw);
    return Array.isArray(direct) ? direct : [];
  } catch {
    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) return [];
    try {
      const parsed = JSON.parse(match[0]);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

// The person's own choice ("monk fruit" for sugar): one card with the right amount for this recipe.
const CUSTOM_PROMPT = 'You are a helpful cooking assistant. The user gives a recipe, one ingredient line from it, and what they want to use instead. Always accept their choice. Work out how much of it to use in place of the original quantity (account for strength or sweetness, e.g. pure monk fruit is far sweeter than sugar while 1:1 blends are not; say which kind you mean). Return ONLY a JSON object: {"name": string, "amount": string, "note": string}. "name" is their ingredient (tidy the wording, keep their choice), "amount" a kitchen quantity like "1/2 cup" or "2 tsp", "note" one or two short sentences on what changes and any tip (texture, browning, adding liquid). No markdown.';

export async function fetchCustomSubstitution({ recipeTitle, ingredient, wanted, locale, token }) {
  const language = locale === 'es' ? ' Respond in Spanish.' : '';
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch('https://app.clickpickandcook.com/.netlify/functions/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'FernApp/1.0 (myaifern.com)' },
      body: JSON.stringify({
        system: CUSTOM_PROMPT + language,
        messages: [{ role: 'user', content: `Recipe: ${recipeTitle || 'Untitled'}\nIngredient to replace: ${ingredient}\nI want to use instead: ${wanted}` }],
        feature: 'fern_chat',
        locale: locale || 'en',
        token,
      }),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`Substitution API failed (${res.status})`);
    const json = await res.json();
    const text = (json?.content || []).filter((p) => p?.type === 'text').map((p) => p.text).join('') || json?.message || json?.reply || '';
    const m = String(text).match(/\{[\s\S]*\}/);
    const o = m ? JSON.parse(m[0]) : null;
    if (!o || !o.name) throw new Error('no answer');
    return { name: String(o.name).trim(), amount: String(o.amount || '').trim(), note: String(o.note || '').trim() };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchIngredientSubstitutions({ recipeTitle, ingredient, locale, token }) {
  const language = locale === 'es' ? ' Respond in Spanish.' : '';
  const payload = {
    system: SYSTEM_PROMPT + language,
    messages: [{
      role: 'user',
      content: `Recipe: ${recipeTitle || 'Untitled'}\nIngredient to replace: ${ingredient}`,
    }],
    locale: locale || 'en',
    token,
  };

  const res = await fetch('https://app.clickpickandcook.com/.netlify/functions/ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'FernApp/1.0 (myaifern.com)',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) throw new Error(`Substitutions API failed (${res.status})`);

  const responseJson = await res.json();
  logApiResponse('ai (ingredient substitutions)', responseJson);

  const text = responseJson?.content?.find((part) => part?.type === 'text')?.text
    || responseJson?.message
    || responseJson?.reply
    || '';

  return parseArray(text)
    .map((s) => ({
      name: String(s?.name || '').trim(),
      amount: String(s?.amount || '').trim(),
      note: String(s?.note || '').trim(),
    }))
    .filter((s) => s.name);
}

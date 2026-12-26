import { say } from '../utils/lang';
// Backend contracts here mirror the web app's index.html doImport() exactly,
// so results and error handling stay consistent across platforms.

const BASE = 'https://app.clickpickandcook.com/.netlify/functions';

export async function importFromUrl(url, locale) {
  const res = await fetch(`${BASE}/fetch-recipe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, locale: locale || 'en' }),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(say(data.error || 'Could not fetch that URL.', 'No pude abrir esa página.'));
  return data.recipe;
}

export async function importFromVideo(url, locale) {
  const res = await fetch(`${BASE}/import-video`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, locale: locale || 'en' }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    let msg = data.error || 'Could not read that video.';
    if (say('en', 'es') === 'es') throw new Error('No pude leer ese video. Prueba con Pegar texto y pega la descripción.');
    if (/private|login|captions|caption/i.test(msg)) {
      msg += ' Try Paste Text instead and paste the caption directly.';
    }
    throw new Error(msg);
  }
  return data.recipe;
}

export async function importFromCard({ base64, mimeType, locale }) {
  const res = await fetch(`${BASE}/scan-recipe-card`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageData: base64, mediaType: mimeType || 'image/jpeg', locale: locale || 'en' }),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(say(data.error || 'Could not read the card. Try a clearer photo.', 'No pude leer la tarjeta. Prueba con una foto más clara.'));
  const recipe = data.recipe || (data.title ? data : null);
  if (!recipe || !recipe.title) throw new Error(say('Could not read a recipe from that photo. Try a clearer, closer photo of one page.', 'No pude leer una receta en esa foto. Prueba con una foto más clara y cercana de una sola página.'));
  return recipe;
}

// A photo of finished food (not a written recipe): the same scanner in 'dish' mode names
// the dish and writes a likely recipe for it. A photo with no food throws err.notFood.
export async function importFromDishPhoto({ base64, mimeType, locale }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 40000);
  let res;
  try {
    res = await fetch(`${BASE}/scan-recipe-card`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageData: base64, mediaType: mimeType || 'image/jpeg', locale: locale || 'en', mode: 'dish' }),
      signal: ctrl.signal,
    });
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(say('Fern took too long to look at that photo. Check your signal and try again.', 'Fern tardó demasiado en ver esa foto. Revisa tu señal e inténtalo de nuevo.'));
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (data && data.notFood) { const err = new Error('notFood'); err.notFood = true; throw err; }
  if (!res.ok || data.error) throw new Error(say(data.error || 'Could not make a recipe from that photo. Try a closer, brighter photo.', 'No pude hacer una receta con esa foto. Prueba con una foto más cercana y con más luz.'));
  const recipe = data.recipe || (data.title ? data : null);
  if (!recipe || !recipe.title) throw new Error(say('Could not make a recipe from that photo. Try a closer, brighter photo.', 'No pude hacer una receta con esa foto. Prueba con una foto más cercana y con más luz.'));
  return { ...recipe, fromDishPhoto: true };
}

// Text paste doesn't have its own dedicated function on the backend -- the
// web app sends it straight to the shared `ai` function with an extraction
// prompt, same pattern already used for recipe_search. Mirrored here rather
// than adding a new backend endpoint for what's already a one-off prompt.
export async function importFromText(text, locale) {
  const prompt = 'Extract and structure this recipe text into a recipe object.\n\nRecipe text:\n' + text +
    '\n\nReturn ONLY a single raw JSON object (no markdown, no backticks) with these fields: title, emoji (1 emoji), cuisine, mealType (Breakfast/Lunch/Dinner/Dessert/Snack/Appetizer), time (e.g. "40 min"), difficulty (Easy/Medium/Hard), description (2 sentences), ingredients (string[]), instructions (string[]), notes (string or "").';

  const res = await fetch(`${BASE}/ai`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system: 'You are a recipe extraction assistant. Extract and structure recipes from text. Always respond with ONLY a valid raw JSON object -- no markdown, no backticks, no explanation.',
      messages: [{ role: 'user', content: prompt }],
      feature: 'recipe_import_text',
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(say(data.error || 'Could not extract recipe. Check the text and try again.', 'No pude sacar la receta. Revisa el texto e inténtalo de nuevo.'));

  const raw = (data.content && data.content[0] && data.content[0].text) || '';
  const clean = raw.replace(/```json/g, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(clean);
  } catch (e) {
    throw new Error(say('Could not extract recipe. Check the text and try again.', 'No pude sacar la receta. Revisa el texto e inténtalo de nuevo.'));
  }
}

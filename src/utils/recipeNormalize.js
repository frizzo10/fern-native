import { canonTerm } from './terms';
import { say } from './lang';

function sanitizeEmoji(emoji) {
  const defaultEmoji = '🍽️';
  if (!emoji || typeof emoji !== 'string') return defaultEmoji;
  if (emoji.includes('�')) return defaultEmoji;
  return emoji;
}

export function pickFirst(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '');
}

export function getDifficultyLevel(difficulty) {
  const value = canonTerm(difficulty).toLowerCase();
  if (value.includes('hard')) return 3;
  if (value.includes('medium') || value.includes('med')) return 2;
  return 1;
}

export function toList(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          return pickFirst(item.name, item.title, item.text, item.ingredient, item.step, item.value, '').trim();
        }
        return '';
      })
      .filter(Boolean);
  }

  if (typeof value === 'string') {
    return value
      .split(/\n|,|;/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  return [];
}

// The AI sometimes returns the whole method as ONE string ("1. Wash... 2. Boil... 3. ...").
// Break that into separate steps and drop the leading "N." (the step circle already shows it).
function splitNumberedSteps(text) {
  const str = String(text || '').trim();
  if (!str) return [];
  if (/^\s*1[.)]\s/.test(str) && /\s2[.)]\s/.test(str)) {
    const parts = str.split(/(?:^|\s)\d{1,2}[.)]\s+(?=\S)/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
  }
  return [str.replace(/^\d{1,2}[.)]\s+/, '')];
}

// Drop a leading "2." / "Step 2:" / "Paso 2:" from a step that already carries its own number,
// so screens that add their own numbering do not show "2. 2. ...".
export function stripStepNumber(step) {
  return String(step == null ? '' : step).replace(/^\s*(?:(?:step|paso)\s*)?\d{1,2}\s*[.):]\s+/i, '');
}

// Saved text sometimes lost its degree sign and holds U+FFFD instead ("375 + ? + F"). Repair at display time.
export function fixDegrees(text) {
  if (typeof text !== 'string' || text.indexOf('\uFFFD') === -1) return text;
  return text.replace(/(\d)\s*\uFFFD+\s*([FC])\b/g, '$1\u00B0$2').replace(/\uFFFD+/g, '');
}

// Scaled ingredient lines must read like a recipe: no "8 eggs scaled to 20 eggs" sentences (an older
// scale reply was saved that way) and no "6.4 eggs". Keeps only the text after the last "scaled to",
// rounds things you count (eggs, cloves, cans...) to a whole number (at least 1) and turns other
// decimals into kitchen fractions (1/4, 1/3, 1/2, 2/3, 3/4).
const COUNTABLE = /\b(eggs?|huevos?|yolks?|yemas?|whites?|claras?|cloves?|dientes?|cans?|latas?|jars?|frascos?|lemons?|limes?|limones?|onions?|cebollas?|shallots?|potato(es)?|papas?|patatas?|tomato(es)?|tomates?|peppers?|pimientos?|chiles?|jalape[nñ]os?|bananas?|pl[aá]tanos?|apples?|manzanas?|tortillas?|slices?|rebanadas?|breasts?|pechugas?|thighs?|muslos?|carrots?|zanahorias?|avocados?|aguacates?|leaves|hojas?|sticks?|packages?|paquetes?|bags?|bolsas?|buns?|panes?|rolls?|links?|sausages?|salchichas?|fillets?|filetes?|chops?|chuletas?|ears?|mazorcas?|heads?|cabezas?|sprigs?|ramitas?|bunch(es)?|manojos?|pieces?|piezas?|whole|enteros?|enteras?)\b/i;
const FRACTIONS = [[0, ''], [0.25, '1/4'], [1 / 3, '1/3'], [0.5, '1/2'], [2 / 3, '2/3'], [0.75, '3/4'], [1, '']];
function kitchenAmount(n, countable) {
  if (countable) return String(Math.max(1, Math.round(n)));
  let whole = Math.floor(n);
  const rest = n - whole;
  let best = FRACTIONS[0];
  FRACTIONS.forEach((f) => { if (Math.abs(f[0] - rest) < Math.abs(best[0] - rest)) best = f; });
  if (best[0] === 1) { whole += 1; best = FRACTIONS[0]; }
  if (!whole && !best[1]) return '1/4';
  return [whole || '', best[1]].filter(Boolean).join(' ');
}
// "2 ½", "2 1/½", "½" -> "2 1/2", "1/2" (unicode fractions and the broken mixed form an AI sometimes writes).
const UFRAC = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8' };
export function normalizeFractions(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/\d+\s*\/\s*([½¼¾⅓⅔⅛])/g, '$1')
    .replace(/(\d)\s*([½¼¾⅓⅔⅛])/g, '$1 $2')
    .replace(/[½¼¾⅓⅔⅛]/g, (c) => UFRAC[c]);
}
// Oysters and clams are bought by the half dozen: a scaled count rounds up to 6, 12, 18...
const BY_HALF_DOZEN = /^\s*(\d+)\s+((?:fresh\s+|large\s+|small\s+)?(?:oysters?|ostras?|ostiones?|clams?|almejas?)\b)/i;
export function tidyScaledLine(text) {
  if (typeof text !== 'string') return text;
  let s = normalizeFractions(text);
  const m = s.match(/\s(?:scaled|escalad[oa]s?|ajustad[oa]s?)\s+(?:to|a)\s+/gi);
  if (m) { const at = s.toLowerCase().lastIndexOf(m[m.length - 1].toLowerCase()); s = s.slice(at + m[m.length - 1].length); }
  const countable = COUNTABLE.test(s);
  s = s.replace(/\d+[.,]\d+/g, (num) => kitchenAmount(parseFloat(num.replace(',', '.')), countable));
  s = s.replace(BY_HALF_DOZEN, (all, n, rest) => `${Math.max(6, Math.ceil(Number(n) / 6) * 6)} ${rest}`);
  return s.trim();
}

// A lost hyphen/dash in a title ("Herb-Marinated") shows as U+FFFD: between two letters it was a hyphen.
export function fixTitle(text) {
  if (typeof text !== 'string' || text.indexOf('\uFFFD') === -1) return text;
  return text.replace(/([A-Za-z])\s*\uFFFD+\s*([A-Za-z])/g, '$1-$2').replace(/\s*\uFFFD+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function toSteps(value) {
  if (Array.isArray(value)) {
    return toList(value).flatMap((item) => (typeof item === 'string' ? splitNumberedSteps(item) : [item]));
  }
  if (typeof value !== 'string') return [];
  const lines = value
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;
  return value
    .split(/\.(?:\s+|$)/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function firstNonEmptyArray(...arrays) {
  for (const arr of arrays) {
    if (Array.isArray(arr) && arr.length) return arr;
  }
  return [];
}

export function normalizeIdArray(value) {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => normalizeIdArray(item))
      .filter(Boolean);
  }

  if (value && typeof value === 'object') {
    return normalizeIdArray(
      pickFirst(
        value.id,
        value.uuid,
        value.recipe_id,
        value.recipeId,
        value._bookId,
      )
    );
  }

  if (value === undefined || value === null || value === '') return [];
  return [String(value)];
}

export function getRawRecipeId(item, index) {
  return String(pickFirst(item?.id, item?.uuid, item?.recipe_id, `${index}`));
}

// When a saved recipe was added: its _addedAt stamp, else a millisecond timestamp inside its id
// (import-<ms>-…, cb_<ms>…), else 0 (unknown).
function addedAtOf(item) {
  const n = Number(item?._addedAt);
  if (n > 1.4e12 && n < 2.2e12) return n;
  const m = String(item?.id || '').match(/(?:^|\D)(1[4-9]\d{11}|2[01]\d{11})(?:\D|$)/);
  return m ? Number(m[1]) : 0;
}

export function normalizeRecipe(item, index) {
  const title = fixTitle(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, 'Untitled recipe'));
  const emoji = sanitizeEmoji(pickFirst(item?.emoji, item?.icon, item?.symbol, '🍽'));
  const category = pickFirst(item?.cuisine, item?.category, item?.type, item?.mealType, 'Dinner');
  const meal = pickFirst(item?.slot, item?.meal, item?.mealType, item?.course, 'Dinner');
  const time = pickFirst(item?.time, item?.minutes ? `${item.minutes} min` : null, item?.duration, '');
  const difficulty = pickFirst(item?.difficulty, item?.skillLevel, item?.level, 'Easy');
  const image = pickFirst(
    Array.isArray(item?._cloudPhotos) ? item._cloudPhotos[0] : null,
    item?._cloudPhotos?.[0],
    item?._photoUrl,
    item?.image,
    item?.imageUrl,
    item?.photo,
    item?.thumbnail,
    item?.coverImage,
    item?.picture,
  );
  const id = pickFirst(item?.id, item?.uuid, item?.recipe_id, `${index}`);
  const description = pickFirst(item?.description, item?.summary, item?.blurb, item?.about, 'No description yet.');
  const servings = pickFirst(item?.servings, item?.serves, item?.yield, '4');
  const ingredients = firstNonEmptyArray(
    toList(item?.ingredients),
    toList(item?._ingredients),
    toList(item?.ingredientLines),
    toList(item?.shopping),
  );
  const methodSteps = firstNonEmptyArray(
    toSteps(item?.method),
    toSteps(item?.steps),
    toSteps(item?.instructions),
    toSteps(item?.directions),
  );
  // The old dish-photo import line ("Fern's version, made from a photo...") is dropped from notes saved before 2026-12-02.
  const note = String(pickFirst(item?.note, item?.myNote, item?.notes, '') || '')
    .replace(/^\s*(Fern['’]s version, made from a photo of the dish\.[^\n]*|Versión de Fern, hecha con una foto del plato\.[^\n]*)\s*/, '');
  const bookIds = Array.from(new Set([
    ...normalizeIdArray(item?._bookId),
    ...normalizeIdArray(item?._bookIds),
  ]));

  // Every photo on the recipe, in order (the web app keeps several in `_cloudPhotos`).
  let photos = Array.isArray(item?._cloudPhotos)
    ? item._cloudPhotos.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u))
    : [];
  // A recipe whose only picture is a looked-up/other URL still gets one tappable photo.
  if (!photos.length && typeof image === 'string' && /^https?:\/\//i.test(image)) photos = [image];

  return {
    id,
    title,
    category,
    meal,
    time,
    difficulty,
    emoji,
    image,
    photos,
    description,
    servings,
    ingredients: ingredients.length ? ingredients.map((x) => tidyScaledLine(fixDegrees(x))) : [say('No ingredients listed yet', 'Todavía no hay ingredientes')],
    methodSteps: methodSteps.length ? methodSteps.map(fixDegrees) : [say('No method steps listed yet', 'Todavía no hay pasos')],
    note,
    bookIds,
    shared: !!item?._shared || typeof item?._sharedBy === 'string' && item._sharedBy.length > 0,
    sharedBy: typeof item?._sharedBy === 'string' ? item._sharedBy : '',
    addedBy: typeof item?._addedBy === 'string' ? item._addedBy : '',
    addedAt: addedAtOf(item),
  };
}

// AI search results (from the recipe_search /ai endpoint) don't have a stable id,
// image, or servings yet — those only exist once the recipe is saved to the library.
export function normalizeAiRecipe(item, index) {
  const title = pickFirst(item?.title, 'Untitled recipe');
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '');
  const ingredients = toList(item?.ingredients);
  const methodSteps = toSteps(item?.instructions);

  return {
    id: `ai-${slug || 'recipe'}-${index}`,
    title,
    category: pickFirst(item?.cuisine, 'Dinner'),
    meal: pickFirst(item?.mealType, 'Dinner'),
    time: pickFirst(item?.time, ''),
    difficulty: pickFirst(item?.difficulty, 'Easy'),
    emoji: sanitizeEmoji(pickFirst(item?.emoji, '🍽')),
    image: null,
    description: pickFirst(item?.description, ''),
    servings: '4',
    ingredients: ingredients.length ? ingredients : [say('No ingredients listed yet', 'Todavía no hay ingredientes')],
    methodSteps: methodSteps.length ? methodSteps : [say('No method steps listed yet', 'Todavía no hay pasos')],
    note: '',
    bookIds: [],
    matchType: pickFirst(item?.matchType, 'variation'),
    photoSearch: pickFirst(item?.photoSearch, ''),
  };
}

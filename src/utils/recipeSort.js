// Quick-sort helpers (meal -> cuisine -> dish) for a list of normalized recipes.
// Same rules as the Recipes tab; used by the "Add a meal" picker.
import { canonTerm, termLabel } from './terms';
import { plain } from './lang';

export const DISH_WORDS = ['pasta', 'chicken', 'beef', 'pork', 'seafood', 'fish', 'shrimp', 'soup', 'salad', 'tacos', 'pizza', 'sandwich', 'burger', 'steak', 'rice', 'cake', 'cookie', 'bread', 'eggs', 'vegetarian'];
const DISH_MATCH = {
  pasta: /pasta|spaghetti|linguine|fettuccine|penne|lasagna|ravioli|gnocchi|macaroni|carbonara|rigatoni|tortellini/i,
  seafood: /seafood|salmon|shrimp|fish|cod|tuna|crab|lobster|scallop|flounder|tilapia/i,
  fish: /fish|salmon|cod|tuna|flounder|tilapia|trout/i,
  tacos: /taco|burrito|fajita|quesadilla|enchilada/i,
  sandwich: /sandwich|wrap|sub|panini|blt/i,
  burger: /burger/i,
  vegetarian: /vegetarian|veggie|vegan/i,
};
const NOT_A_CUISINE = /^(dinner|lunch|breakfast|brunch|dessert|snack|appetizer|main course|side dish|soup|salad|baking|sauce|drinks?|cocktails?|smoothies?|family)$/i;

export const mealOf = (r) => {
  const m = String((r && r.meal) || '').trim();
  if (!m || /^(main course|main|mains|entree|entrée|main dish)$/i.test(m)) return 'Dinner';
  // "Cena" and "Dinner" are one type; anything the family typed keeps its own word.
  const en = canonTerm(m);
  if (/^main course$/i.test(en)) return 'Dinner';
  if (en !== m) return en;
  return m.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
};
export const cuisineOf = (r) => canonTerm((r && r.category) || '');
// Spanish titles count too ("Pollo al limón" is chicken).
const DISH_ES = {
  pasta: /espagueti|fideos|tallarin|macarron|lasana|noquis|canelon/, chicken: /pollo/, beef: /\bres\b|carne (molida|asada|mechada)|ternera|bistec/, pork: /cerdo|puerco|lechon|chuleta/,
  seafood: /marisco|camaron|pescado|atun|bacalao|cangrejo|langosta|ceviche|ostra|gamba/, fish: /pescado|atun|bacalao|corvina|pargo|trucha|ceviche/, shrimp: /camaron|gamba/,
  soup: /sopa|caldo|crema de/, salad: /ensalada/, pizza: /pizza/, sandwich: /sandwich|emparedado|torta de/, burger: /hamburguesa/, steak: /bistec|filete de res|churrasco/, rice: /arroz|risotto|paella/,
  cake: /pastel|bizcocho|queque|torta de (chocolate|vainilla|zanahoria)/, cookie: /galleta/, bread: /\bpan\b|panecillo/, eggs: /huevo|tortilla espanola/, vegetarian: /vegetarian|vegan/,
};
export const dishMatches = (r, w) => {
  const title = (r && r.title) || '';
  return (DISH_MATCH[w] || new RegExp(w, 'i')).test(title) || Boolean(DISH_ES[w] && DISH_ES[w].test(plain(title)));
};
// What a search box looks through: the title plus the type words in both languages.
export const sortText = (r) => [r.title, r.category, r.meal, r.difficulty, termLabel(r.category), termLabel(r.meal), termLabel(r.difficulty)].filter(Boolean).join(' ').toLowerCase();

export function countBy(list, keyFn, skip) {
  const c = {};
  list.forEach((r) => { const k = keyFn(r); if (k && !(skip && skip.test(k))) c[k] = (c[k] || 0) + 1; });
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
}
export const cuisineCountsOf = (list) => countBy(list, cuisineOf, NOT_A_CUISINE);
export const mealCountsOf = (list) => countBy(list, mealOf);
export const dishCountsOf = (list) => DISH_WORDS.map((w) => [w, list.filter((r) => dishMatches(r, w)).length]).filter(([, n]) => n > 0);

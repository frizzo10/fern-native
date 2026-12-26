import { canonTerm } from '../utils/terms';

// Cuisine/meal-type option lists for the "Move to Cookbook" save flow.
// Confirmed against the web app's own dropdowns (app.clickpickandcook.com) —
// keep in sync with those exactly (the duplicate "Italian" entry is
// intentional, mirroring the web list as-is).
export const CUISINE_OPTIONS = [
    'American', 'Italian', 'Mexican', 'Asian', 'Chinese', 'Japanese', 'Thai', 'Indian',
    'French', 'Mediterranean', 'Greek', 'Middle Eastern', 'Spanish', 'Korean', 'Vietnamese',
    'Caribbean', 'African', 'Latin American', 'German', 'British', 'Italian',
];

export const CUISINE_OTHER_VALUE = '__other__';

export const MEAL_TYPE_OPTIONS = [
    'Breakfast', 'Brunch', 'Lunch', 'Dinner', 'Appetizer', 'Side Dish', 'Soup', 'Salad',
    'Snack', 'Dessert', 'Baking', 'Sauce', 'Drinks', 'Cocktails', 'Smoothie',
];

// Meal types the household already uses on saved recipes but that are not in the list above
// (typed with "Other / Type my own"), so they can be picked again. Main-course words count as Dinner.
export function customMealTypes(saved) {
    const known = new Set(MEAL_TYPE_OPTIONS.map((m) => m.toLowerCase()));
    const seen = new Map();
    (Array.isArray(saved) ? saved : []).forEach((r) => {
        const m = canonTerm((r && (r.mealType || r.meal || r.course)) || '');
        if (!m || m.length > 30) return;
        const k = m.toLowerCase();
        if (known.has(k) || /^(main course|main|mains|entree|entrée|main dish|family)$/i.test(m)) return;
        if (!seen.has(k)) seen.set(k, m);
    });
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

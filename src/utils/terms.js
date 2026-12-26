// Words that are stored in English (shared with the web app, Alexa and the household) but shown to people:
// meal types, cuisines, difficulty, dish chips, coupon sections. Recipes written in Spanish can hold the
// Spanish word instead, so canonTerm() turns either one into the English word and termLabel() shows it in
// the app's language. Anything not listed is shown as it is.
import { getLang, plain } from './lang';

const PAIRS = [
  // meals
  ['Breakfast', 'Desayuno'], ['Brunch', 'Brunch'], ['Lunch', 'Almuerzo', 'comida'], ['Dinner', 'Cena', 'plato principal', 'plato fuerte'],
  ['Appetizer', 'Entrada', 'aperitivo', 'entrante', 'entradas', 'aperitivos', 'appetizers'], ['Side Dish', 'Acompañamiento', 'guarnicion', 'side dishes', 'acompanamientos'], ['Side', 'Acompañamiento'],
  ['Soup', 'Sopa', 'sopas', 'soups'], ['Salad', 'Ensalada', 'ensaladas', 'salads'], ['Snack', 'Merienda', 'bocadillo', 'botana', 'snacks', 'meriendas'],
  ['Dessert', 'Postre', 'postres', 'desserts'], ['Baking', 'Repostería', 'horneado', 'horneados'], ['Sauce', 'Salsa', 'salsas', 'sauces'],
  ['Drinks', 'Bebidas', 'bebida', 'drink'], ['Cocktails', 'Cócteles', 'coctel', 'cocktail'], ['Smoothie', 'Batido', 'licuado', 'batidos', 'smoothies'],
  ['Main Course', 'Plato principal'], ['Family', 'Familia'],
  // cuisines
  ['American', 'Americana', 'estadounidense'], ['Italian', 'Italiana', 'italiano'], ['Mexican', 'Mexicana', 'mexicano'], ['Asian', 'Asiática', 'asiatico'],
  ['Chinese', 'China', 'chino'], ['Japanese', 'Japonesa', 'japones'], ['Thai', 'Tailandesa', 'tailandes'], ['Indian', 'India', 'indio', 'hindu'],
  ['French', 'Francesa', 'frances'], ['Mediterranean', 'Mediterránea', 'mediterraneo'], ['Greek', 'Griega', 'griego'], ['Middle Eastern', 'Medio Oriente', 'arabe'],
  ['Spanish', 'Española', 'espanol'], ['Korean', 'Coreana', 'coreano'], ['Vietnamese', 'Vietnamita'], ['Caribbean', 'Caribeña', 'caribeno'],
  ['African', 'Africana', 'africano'], ['Latin American', 'Latinoamericana', 'latina', 'latinoamericano', 'latin'], ['German', 'Alemana', 'aleman'], ['British', 'Británica', 'britanico'],
  ['Southern', 'Sureña', 'sureno'], ['Cajun', 'Cajún'], ['Moroccan', 'Marroquí'], ['Peruvian', 'Peruana'], ['Costa Rican', 'Costarricense'], ['Cuban', 'Cubana'], ['Brazilian', 'Brasileña'],
  ['Fusion', 'Fusión'], ['International', 'Internacional'], ['Seafood', 'Mariscos'], ['Comfort Food', 'Comida casera'], ['Other', 'Otro', 'otra', 'otros'],
  // difficulty
  ['Easy', 'Fácil'], ['Medium', 'Medio', 'media', 'intermedio', 'intermedia', 'moderado', 'moderate'], ['Hard', 'Difícil', 'dificil', 'avanzado', 'ambitious', 'ambicioso', 'ambiciosa'],
  // dish chips
  ['Pasta', 'Pasta'], ['Chicken', 'Pollo'], ['Beef', 'Res'], ['Pork', 'Cerdo'], ['Fish', 'Pescado'], ['Shrimp', 'Camarones'], ['Tacos', 'Tacos'], ['Pizza', 'Pizza'],
  ['Sandwich', 'Sándwich'], ['Burger', 'Hamburguesa'], ['Steak', 'Bistec'], ['Rice', 'Arroz'], ['Cake', 'Pastel'], ['Cookie', 'Galletas'], ['Bread', 'Pan'], ['Eggs', 'Huevos'], ['Vegetarian', 'Vegetariano'],
  // coupon and store sections
  ['Household & Cleaning', 'Hogar y limpieza'], ['Household', 'Hogar'], ['Health & Beauty', 'Salud y belleza'], ['Baby & Kids', 'Bebés y niños'], ['Pet Care', 'Mascotas'], ['Beverages', 'Bebidas'],
  ['Snacks & Candy', 'Botanas y dulces'], ['Dairy & Eggs', 'Lácteos y huevos'], ['Dairy', 'Lácteos'], ['Produce', 'Frutas y verduras'], ['Meat', 'Carnes'], ['Meat & Seafood', 'Carnes y mariscos'], ['Poultry', 'Aves'],
  ['Deli', 'Fiambres'], ['Bakery', 'Panadería'], ['Frozen', 'Congelados'], ['Frozen Foods', 'Congelados'], ['Pantry', 'Despensa'], ['Grocery', 'Abarrotes'], ['Food', 'Alimentos'],
  // where a shopping item came from (stored in English)
  ['Manual Add', 'Agregado a mano'], ['Fern Starter', 'Básicos de Fern'], ['Ask Fern', 'Pedido a Fern'], ['Fern suggestion', 'Idea de Fern'], ['Coupon deal', 'Oferta con cupón'],
  // stand-ins a recipe carries when something is missing (other code compares the English text)
  ['Untitled recipe', 'Receta sin título'], ['No description yet.', 'Sin descripción todavía.'], ['No ingredients listed yet', 'Todavía no hay ingredientes'], ['No method steps listed yet', 'Todavía no hay pasos'], ['No method steps listed yet.', 'Todavía no hay pasos.'],
];

const ES_OF = new Map();   // english (plain) -> spanish
const CANON = new Map();   // either language (plain) -> english
PAIRS.forEach(([en, es]) => { if (!ES_OF.has(plain(en))) ES_OF.set(plain(en), es); CANON.set(plain(en), en); });
PAIRS.forEach(([en, es, ...also]) => [es, ...also].forEach((w) => { if (!CANON.has(plain(w))) CANON.set(plain(w), en); }));
// "comida" alone means lunch in some countries and food in others: only trust it as a meal, see canonSlot.
CANON.delete('comida');

export function canonTerm(value) {
  const v = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return CANON.get(plain(v)) || v;
}
export function termLabel(value, locale = getLang()) {
  const v = String(value == null ? '' : value).trim();
  if (!v) return v;
  const en = canonTerm(v);
  if (locale !== 'es') return en === v || CANON.has(plain(v)) ? en : v;
  return ES_OF.get(plain(en)) || v;
}
// The three planner slots, from either language. null when it is none of them.
export function canonSlot(value) {
  const p = plain(value).trim();
  if (/^(breakfast|desayuno)$/.test(p)) return 'Breakfast';
  if (/^(lunch|almuerzo|comida)$/.test(p)) return 'Lunch';
  if (/^(dinner|supper|cena)$/.test(p)) return 'Dinner';
  return null;
}
// "cena" / "dinner" inside a sentence.
export const slotWord = (slot) => termLabel(slot || 'Dinner').toLowerCase();

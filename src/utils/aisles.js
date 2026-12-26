// Which part of the store an item is in, judged from its name ("Onions" -> Produce, "Chicken broth" -> Pantry).
// Used to group the shopping list in the order you walk the store.
//   aisleFor(text) -> { key, labelKey, emoji }     (always returns something; 'other' when unsure)
//   AISLES         -> the sections in walking order
import { getLang, plain } from './lang';

export const AISLES = [
  { key: 'produce', labelKey: 'aisle_produce', emoji: '🥬' },
  { key: 'bakery', labelKey: 'aisle_bakery', emoji: '🍞' },
  { key: 'deli', labelKey: 'aisle_deli', emoji: '🥪' },
  { key: 'meat', labelKey: 'aisle_meat', emoji: '🥩' },
  { key: 'dairy', labelKey: 'sale_cat_dairy', emoji: '🥛' },
  { key: 'frozen', labelKey: 'aisle_frozen', emoji: '🧊' },
  { key: 'pantry', labelKey: 'aisle_pantry', emoji: '🥫' },
  { key: 'beverages', labelKey: 'aisle_beverages', emoji: '🥤' },
  { key: 'alcohol', labelKey: 'aisle_alcohol', emoji: '🍷' },
  { key: 'household', labelKey: 'sale_cat_household', emoji: '🧻' },
  { key: 'health', labelKey: 'sale_cat_health', emoji: '🧴' },
  { key: 'other', labelKey: 'sale_list_other', emoji: '🛒' },
];

const BY_KEY = Object.fromEntries(AISLES.map((a) => [a.key, a]));

// Checked top to bottom; the first rule that matches wins, so specific phrases come before general words
// ("green beans" before "beans", "black pepper" before "pepper", "coconut milk" before "milk").
const RULES = [
  // Plant milks are in the dairy case ("almond" would otherwise read as a pantry nut; canned coconut milk stays pantry).
  ['dairy', /\b(almond|oat|soy|cashew|hemp|rice) milk\b/i],
  ['frozen', /\b(frozen|ice cream|sorbet|gelato|popsicles?|ice pops?)\b/i],
  // Deli counter / prepared foods (before meat, so salami and sliced turkey are not filed with raw meat).
  ['deli', /\b(deli|lunch ?meats?|cold cuts|sliced (turkey|ham|chicken|roast beef)|salami|prosciutto|bologna|pastrami|capicola|mortadella|rotisserie chicken|hummus|chicken salad|potato salad|egg salad|tuna salad|pasta salad|coleslaw|olive bar|sub rolls? from the deli)\b/i],
  ['health', /\b(deodorants?|antiperspirant|old spice|degree men|shampoo|conditioner|body wash|bar soap|hand soap|face wash|toothpaste|toothbrush(es)?|mouthwash|floss|lotion|moisturizer|sunscreen|razors?|shaving|shave gel|lip balm|chapstick|cotton (balls|swabs)|q-?tips|tampons?|pads|band-?aids?|bandages?|ibuprofen|tylenol|advil|aspirin|cough|cold medicine|allergy|vitamins?|supplements?|makeup|mascara|nail polish|perfume|cologne|feminine|diapers?|baby wipes)\b/i],
  ['household', /\b(paper towels?|bath tissue|toilet (paper|tissue)|tissues?|napkins?|detergent|laundry|bleach|trash bags?|garbage bags?|dish soap|soap|sponges?|aluminum foil|plastic wrap|parchment paper|wax paper|zip.?lock|baggies|batteries|light bulbs?|glade|febreze|air freshener|candles?|dishwasher|dish ?washing|cleaner|disinfectant|clorox|lysol|windex|wipes|fabric softener|dryer sheets?|mop|broom|scrub|pet food|dog food|cat food|litter)\b/i],
  // Fresh produce that shares a word with a pantry item.
  ['produce', /\b(green beans?|string beans?|snap peas?|sugar snap|bean sprouts?|bell peppers?|jalape[nñ]os?|chil[ie] peppers?|hot peppers?|poblanos?|serranos?|habaneros?|sweet potato(es)?|yams?|fresh (herbs?|basil|cilantro|parsley|mint|dill|thyme|rosemary))\b/i],
  // Shelf items that share a word with something fresh or refrigerated.
  ['pantry', /\b(roasted (red |yellow )?peppers?|fire.?roasted \w+|jarred \w+|pimientos?|pimentos?|sun.?dried tomato(es)?|artichoke hearts?|marinated \w+|canned \w+ peppers?|coconut milk|coconut cream|cream of \w+|peanut butter|almond butter|sunflower butter|black pepper|white pepper|red pepper flakes|pepper flakes|peppercorns?|garlic (powder|salt)|onion (powder|salt)|chil[ie] powder|tomato (sauce|paste|puree)|diced tomatoes|crushed tomatoes|canned \w+|(lemon|lime) juice|(chicken|beef|vegetable|bone) (broth|stock)|broth|stock|bouillon|beans?|chickpeas?|lentils?|rice|pasta|spaghetti|penne|noodles?|macaroni|couscous|quinoa|oats?|oatmeal|cereal|granola|flour|cornstarch|cornmeal|sugar|baking (soda|powder)|yeast|honey|maple syrup|syrup|molasses|vanilla|extract|cocoa|chocolate chips?|salt|oil|vinegar|soy sauce|worcestershire|hot sauce|sriracha|ketchup|mustard|mayo|mayonnaise|salsa|dressing|bbq sauce|barbecue sauce|teriyaki|hoisin|fish sauce|sauce|jam|jelly|nuts?|almonds?|walnuts?|pecans?|cashews?|peanuts?|pistachios?|raisins|breadcrumbs|panko|tortilla chips|chips|crackers?|pretzels?|popcorn|cumin|paprika|oregano|cinnamon|nutmeg|turmeric|cayenne|italian seasoning|seasoning|spices?|bay leaves|dried \w+|tahini|pesto|olives?|capers|pickles?|relish|water chestnuts?|tuna (can|pouch)|coriander|garam|masala|curry|cardamom|allspice|cloves|saffron|sumac|za.?atar|five spice|sesame|miso|soup|ramen|seaweed|nori|tofu broth)\b/i],
  ['meat', /\b(bone-in|skin-on|boneless|skinless|chicken|turkey|beef|steaks?|pork|bacon|sausages?|ham|lamb|veal|ribs?|roast|brisket|chops?|tenderloin|drumsticks?|thighs?|breasts?|wings?|hot dogs?|salami|pepperoni|prosciutto|chorizo|bratwurst|kielbasa|meatballs?|shrimp|prawns?|salmon|tuna|cod|tilapia|halibut|fish|crab|lobster|scallops?|mussels?|clams?|oysters?|anchov(y|ies)|sardines?|mahi|snapper|trout|catfish)\b/i],
  ['dairy', /\b(milk|butter|buttermilk|cheese|cheddar|mozzarella|parmesan|feta|ricotta|gouda|swiss|provolone|brie|queso|cream cheese|cottage cheese|sour cream|heavy cream|whipping cream|half (and|&) half|cream|yogurt|yoghurt|eggs?|creamer|kefir|margarine)\b/i],
  ['bakery', /\b(bread|buns?|rolls?|bagels?|tortillas?|pita|naan|baguette|croissants?|muffins?|cake|pie crust|pizza dough|dough|wraps?|brioche|sourdough|ciabatta)\b/i],
  // Drinks before fresh produce so "orange juice" isn't filed with the oranges.
  // Beer and wine have their own section in many stores (wine vinegar is caught by the pantry rule above).
  ['beverages', /\b(root beer|ginger beer|ginger ale|non-?alcoholic|sparkling cider|apple cider)\b/i],
  ['alcohol', /\b(beers?|wines?|ipas?|lagers?|ales?|stouts?|hard seltzers?|hard cider|ciders?|sake|vodka|whiske?y|rum|tequila|bourbon|gin|liquor|champagne|prosecco|ros[eé]|merlot|cabernet|chardonnay|pinot( noir| grigio)?|sauvignon|riesling|malbec|zinfandel|moscato)\b/i],
  ['beverages', /\b(juice|soda|cola|sparkling water|seltzer|coffee|tea|lemonade|kombucha|energy drinks?|sports drinks?|water|beer|wine|vodka|whiske?y|rum|tequila|bourbon|gin|liquor|champagne|prosecco)\b/i],
  ['produce', /\b(apples?|bananas?|oranges?|lemons?|limes?|grapes?|berries|strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|blackberr(y|ies)|cherr(y|ies)|peach(es)?|pears?|plums?|mango(es)?|pineapples?|melons?|watermelon|cantaloupe|avocados?|tomato(es)?|potato(es)?|onions?|shallots?|scallions?|green onions?|garlic|ginger|carrots?|celery|cucumbers?|zucchini|squash|pumpkin|eggplant|cauliflower|broccoli|cabbage|lettuce|romaine|spinach|kale|arugula|salad|greens|mushrooms?|corn|peas|asparagus|beets?|radish(es)?|turnips?|leeks?|fennel|herbs?|basil|cilantro|parsley|mint|rosemary|thyme|sage|dill|chives|peppers?|chiles?|brussels sprouts?|artichokes?|okra|sprouts|apricots?|figs?|kiwi|pomegranate|coconut|dates)\b/i],
];

// The same idea for Spanish names, matched without accents.
const RULES_ES = [
  ['dairy', /\bleche de (almendras?|avena|soya|soja|arroz|maranon)\b/],
  ['frozen', /\b(congelad[oa]s?|helados?|nieve de|paletas? de hielo|hielo)\b/],
  ['deli', /\b(fiambres?|embutidos?|salami|jamon serrano|prosciutto|mortadela|pastrami|pollo (rostizado|asado)|ensalada de (papa|pollo|atun|huevo))\b/],
  ['health', /\b(desodorante|champu|shampoo|acondicionador|gel de bano|pasta (de dientes|dental)|cepillos? de dientes|enjuague bucal|hilo dental|crema (corporal|de afeitar|hidratante)|protector solar|bloqueador|rasuradoras?|navajas?|toallas (sanitarias|femeninas)|tampones|curitas|vendas|ibuprofeno|aspirinas?|acetaminofen|vitaminas?|suplementos?|panales|toallitas (de|para) bebe|algodon|maquillaje|perfume)\b/],
  ['household', /\b(papel (higienico|de bano|toalla|aluminio|encerado|para hornear|de cocina)|toallas? de (papel|cocina)|servilletas?|panuelos|detergente|jabon|cloro|blanqueador|lavandina|suavizante|bolsas? (de|para) (la )?basura|esponjas?|limpiador\w*|desinfectante|lavaplatos|lavavajillas|escoba|trapeador|pilas|baterias|focos?|bombillos?|velas?|comida (de|para) (perros?|gatos?|mascotas?)|croquetas para|arena para gatos?|aluminio|plastico (adherente|para envolver))\b/],
  ['produce', /\b(ejotes?|judias verdes|vainicas?|pimientos?|pimentones|chiles? (dulces?|poblanos?|jalapenos?|serranos?|habaneros?|verdes?|frescos?)|jalapenos?|habaneros?|camotes?|batatas?|germinados?|brotes)\b/],
  ['pantry', /\b(leche (de coco|condensada|evaporada|en polvo)|crema de (coco|cacahuate|mani)|mantequilla de (mani|cacahuate|almendras?)|pasta de|salsas?|pure de|(caldo|consome) (de )?\w*|enlatad[oa]s?|en lata|en polvo|pimienta|ajo en polvo|cebolla en polvo|arroz|frijol(es)?|porotos?|habichuelas?|garbanzos?|lentejas?|pastas?|espaguetis?|espagueti|fideos?|macarrones|tallarines|cuscus|quinoa|quinua|avena|cereal(es)?|granola|harina|maicena|fecula|azucar|bicarbonato|polvo (de|para) hornear|levadura|miel|jarabe|sirope|melaza|vainilla|extracto|cacao|cocoa|chocolates?|chispas|sal|aceites?|vinagre|mostaza|mayonesa|aderezo|aceitunas?|alcaparras|encurtidos?|pepinillos|atun en|sardinas?|nueces|nuez|almendras?|maranones|cacahuates?|mani|pasas|semillas?|ajonjoli|especias?|comino|oregano|canela|paprika|pimenton|curcuma|curry|clavos?( de olor)?|laurel|nuez moscada|achiote|galletas? saladas?|galletas|pan (rallado|molido)|mermelada|jalea|sopa|gelatina|tapioca|miso|panko|tahini|cafe molido)\b/],
  ['meat', /\b(pollo|pavo|res|carnes?|bistecs?|bistec|filetes?|cerdo|puerco|tocino|tocineta|panceta|salchichas?|chorizo|jamon|cordero|ternera|costillas?|lomo|chuletas?|pechugas?|muslos?|alitas?|albondigas?|camaron(es)?|gambas?|langostinos?|salmon|atun|bacalao|tilapia|corvina|pargo|pescados?|cangrejo|langosta|vieiras?|mejillones|almejas?|ostras?|ostiones|pulpo|calamar(es)?|mariscos?|anchoas?|trucha)\b/],
  ['dairy', /\b(leche|mantequilla|margarina|quesos?|natilla|crema|nata|yogur(t|es)?|huevos?|claras?|yemas?|requeson|suero de leche|parmesano|mozzarella|ricota)\b/],
  ['bakery', /\b(pan(es)?|panecillos?|bollos?|tortillas?|pita|baguette|bagels?|croissants?|pastel|torta|bizcocho|masa|donas?|magdalenas?)\b/],
  ['beverages', /\b(cerveza sin alcohol|cerveza de (raiz|jengibre))\b/],
  ['alcohol', /\b(cervezas?|vinos?|vodka|whisky|ron|tequila|ginebra|champana|champan|cava|prosecco|sidra|licor|brandy|conac|mezcal|guaro)\b/],
  ['beverages', /\b(jugos?|zumos?|refrescos?|gaseosas?|sodas?|agua|cafe|te|tes|limonada|bebidas?|kombucha)\b/],
  ['produce', /\b(manzanas?|platanos?|bananos?|bananas?|guineos?|naranjas?|limon(es)?|limas?|toronjas?|uvas?|fresas?|frutillas?|arandanos?|frambuesas?|moras?|cerezas?|duraznos?|melocoton(es)?|peras?|ciruelas?|mangos?|pinas?|melon(es)?|sandias?|papayas?|maracuyas?|guayabas?|aguacates?|paltas?|tomates?|jitomates?|tomatillos?|papas?|patatas?|yucas?|name|chayotes?|cebollas?|cebollin(es)?|cebolletas?|chalotas?|ajos?|jengibre|zanahorias?|apio|pepinos?|calabacin(es)?|calabacitas?|zapallos?|calabazas?|ayote|berenjenas?|coliflor|brocoli|repollo|col(es)?|lechugas?|espinacas?|acelgas?|kale|rucula|verduras?|vegetales|hongos?|champinon(es)?|setas?|elotes?|maiz|choclos?|chicharos?|arvejas?|guisantes?|esparragos?|remolachas?|betabel(es)?|rabanos?|nabos?|puerros?|hinojo|hierbas?|albahaca|cilantro|culantro|perejil|menta|hierbabuena|romero|tomillo|salvia|eneldo|cebollino|chiles?|alcachofas?|higos?|kiwis?|granadas?|coco|datiles?|frutas?|ensalada|nopales?)\b/],
];

const pick = (rules, name) => { const hit = rules.find(([, re]) => re.test(name)); return hit ? BY_KEY[hit[0]] : null; };

export function aisleFor(text) {
  const name = String(text || '').replace(/[\u2010-\u2015\u2212]/g, '-');
  // Lists can hold both languages (a household, a shared recipe, an item from an English sale ad), so the
  // other language's rules are tried when the first finds nothing.
  const en = () => pick(RULES, name);
  const es = () => pick(RULES_ES, plain(name));
  return (getLang() === 'es' ? es() || en() : en() || es()) || BY_KEY.other;
}

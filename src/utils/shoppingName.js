// Turns a recipe ingredient line into something you can actually buy:
// "1/4 cup soy sauce" -> "Soy sauce", "3 cloves garlic, minced" -> "Garlic",
// "1 can (14 oz) coconut milk" -> "Coconut milk". Quantities, units, sizes and prep
// notes are dropped; the grocery name stays. Falls back to the original if nothing is left.

import { getLang, plain } from './lang';

const UNITS = '(?:cups?|c|tablespoons?|tbsps?|tbs|tsps?|teaspoons?|ounces?|oz|pounds?|lbs?|lb|grams?|g|kilograms?|kg|milliliters?|ml|liters?|litres?|l|quarts?|qt|pints?|pt|gallons?|gal|cans?|jars?|bottles?|packages?|pkgs?|packs?|bags?|boxes?|bunch(?:es)?|cloves?|heads?|sprigs?|stalks?|slices?|pieces?|sticks?|dashes|dash|pinch(?:es)?|handfuls?|splash(?:es)?|drizzles?|knobs?|cubes?)';
const NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?(?:\\s*(?:-|–|to)\\s*\\d+(?:\\.\\d+)?)?|[¼½¾⅓⅔⅛]|\\d+\\s*[¼½¾⅓⅔⅛])';
const PREP = /\b(?:finely|roughly|thinly|coarsely|freshly)?\s*(?:chopped|minced|diced|sliced|grated|shredded|crushed|peeled|melted|softened|cubed|halved|quartered|trimmed|drained|rinsed|beaten|toasted|mashed|julienned|torn|divided|packed)\b/gi;
const FILLER = /\b(?:to taste|for serving|for garnish|for frying|as needed|optional|plus more|or more|or less|about|approximately|a few|some)\b/gi;
const SIZE = /\b(?:large|medium|small|extra[- ]large|heaping|level|scant|generous|thick|thin)\b/gi;

// Words that only describe an ingredient. "Boneless, skinless chicken thighs" must not be cut at the first comma
// (that left just "Boneless"): keep the descriptors and the noun that follows, drop only the prep notes after it.
const DESCRIPTORS = new Set(['boneless', 'skinless', 'bone-in', 'skin-on', 'fresh', 'frozen', 'lean', 'extra', 'organic', 'whole', 'raw', 'dried', 'dry', 'ground', 'smoked', 'low-sodium', 'unsalted', 'salted', 'sweetened', 'unsweetened', 'plain', 'light', 'full-fat', 'fat-free', 'low-fat', 'reduced-fat', 'canned', 'cooked', 'uncooked', 'and']);
function keepNoun(str) {
    const parts = str.split(/\s*[,;]\s*/);
    let i = 0;
    const isDesc = (p) => { const w = p.toLowerCase().replace(/[^a-z\- ]/g, ' ').split(/\s+/).filter(Boolean); return w.length > 0 && w.every((x) => DESCRIPTORS.has(x)); };
    while (i < parts.length - 1 && isDesc(parts[i])) i += 1;
    return parts.slice(0, i + 1).join(' ');
}

// Spanish ingredient lines ("3 dientes de ajo, picados" -> "Ajo"). Accents are only ignored while matching.
const ES_UNIT = '(?:tazas?|tzas?|cucharaditas?|cdtas?|cditas?|cucharadas?|cdas?|gramos?|grs?|g|kilogramos?|kilos?|kg|mililitros?|ml|litros?|l|onzas?|oz|libras?|lbs?|latas?|frascos?|botellas?|paquetes?|bolsas?|cajas?|manojos?|atados?|ramas?|ramitas?|dientes?|cabezas?|tallos?|hojas?|rebanadas?|lonchas?|tajadas?|rodajas?|trozos?|pedazos?|piezas?|unidades|unidad|barras?|cubos?|sobres?|pizcas?|punados?|chorritos?|chorros?|gotas?|vasos?|copas?)';
const ES_NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*(?:-|a|o)\\s*\\d+(?:[.,]\\d+)?)?\\s*[¼½¾⅓⅔⅛]?|[¼½¾⅓⅔⅛]|(?:unos|unas|una|un|medio|media|dos|tres|cuatro)\\b)';
const ES_LEAD = new RegExp(`^\\s*(?:(?:aproximadamente|aprox\\.?|cerca de|alrededor de|unos|unas)\\s+)?(?:${ES_NUM}(?:\\s+y\\s+(?:media|medio|1\\/2|1\\/4|3\\/4))?\\s*)?(?:${ES_UNIT}\\b\\.?\\s*(?:y\\s+(?:media|medio)\\s+)?)?(?:(?:grandes?|medianas?|medianos?|pequenas?|pequenos?|colmadas?|rasas?)\\s+)?(?:de\\s+(?:la\\s+|el\\s+)?)?`);
const ES_FILLER = /\b(?:al gusto|a gusto|para servir|para decorar|para adornar|para freir|para engrasar|para espolvorear|segun sea necesario|si es necesario|cantidad necesaria|opcional(?:es)?|c\/n|o mas|y mas|mas extra)\b/g;
const ES_PREP = /\b(?:(?:finamente|bien|muy|recien|ligeramente|toscamente|en trozos grandes)\s+)?(?:picad|cortad|rebanad|rallad|triturad|machacad|pelad|derretid|ablandad|escurrid|enjuagad|batid|tostad|exprimid|lavad|desvenad|deshuesad|trocead|filetead|desmenuzad|despepitad|limpi)[oa]s?(?:\s+(?:finamente|en\s+(?:cubos|cubitos|rodajas|tiras|trozos|dados|juliana|cuartos|mitades|rebanadas|aros)(?:\s+(?:finos|finas|pequenos|pequenas|grandes))?))?\b/g;
const ES_CUTS = /\s+en\s+(?:cubos|cubitos|rodajas|tiras|trozos|dados|juliana|cuartos|mitades|rebanadas|aros)\b.*$/;
const ES_SIZE = /\b(?:grandes?|medianas?|medianos?|pequenas?|pequenos?)\b/g;
const ES_HINT = /\b(?:de|al|con|para|tazas?|cucharad\w*|cdas?|cdtas?|dientes?|libras?|latas?|gramos?|picad[oa]s?|jugo|zumo|ralladura)\b/;
const ES_CITRUS = { limon: 'Limones', limones: 'Limones', lima: 'Limas', limas: 'Limas', naranja: 'Naranjas', naranjas: 'Naranjas', toronja: 'Toronjas', toronjas: 'Toronjas' };

function spanishName(original) {
    let src = original.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().normalize('NFC');
    // Same length as src, so a match found without accents can be cut out of the real text.
    const flat = (x) => Array.from(x).map((ch) => plain(ch).charAt(0) || ch).join('');
    const cut = (re) => {
        const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
        const hits = [...flat(src).matchAll(r)].filter((m) => m[0].length);
        hits.reverse().forEach((m) => { src = `${src.slice(0, m.index)} ${src.slice(m.index + m[0].length)}`; });
        src = src.replace(/\s+/g, ' ').trim();
    };
    const f0 = flat(src);
    const fruit = f0.match(/\b(limon|limones|lima|limas|naranjas?|toronjas?)\b/);
    if (fruit && !/\b(embotellad|concentrad|congelad|botella|pimienta)/.test(f0)) {
        const juice = /\b(jugo|zumo)\b/.test(f0);
        const sour = /^lim/.test(fruit[1]);
        if (/\b(ralladura|cascara|piel)\b/.test(f0) || (juice && (sour || /\b(fresco|recien|exprimid|jugo de \d|zumo de \d)/.test(f0)))) return ES_CITRUS[fruit[1]];
    }
    cut(ES_FILLER);
    // Prep notes after a comma go; a comma between two descriptions stays with the noun.
    const comma = src.indexOf(',');
    if (comma > 0 && !/^\d+$/.test(src.slice(0, comma).trim()) && !/\d,\d/.test(src.slice(Math.max(0, comma - 1), comma + 2))) src = src.slice(0, comma);
    cut(ES_LEAD);
    cut(ES_PREP);
    cut(ES_CUTS);
    cut(ES_SIZE);
    src = src.replace(/^(?:de|del|y|o|un|una)\s+/i, '').replace(/\s+(?:y|o|de)$/i, '').replace(/[\s.,:;-]+$/, '').trim();
    if (src.length < 2) return original;
    return src.charAt(0).toUpperCase() + src.slice(1);
}

export function toShoppingName(line) {
    const original = String(line || '').trim();
    if (!original) return '';
    // The app in Spanish, or a Spanish recipe someone shared with an English phone.
    const p = plain(original);
    if (getLang() === 'es' ? !/\b(of|cups?|tbsp|tsp|teaspoons?|tablespoons?|chopped|minced|diced|sliced|and|fresh)\b/.test(p) : (ES_HINT.test(p) && !/\b(cups?|tbsp|tsp|teaspoons?|tablespoons?|ounces?|pounds?|chopped|minced|diced|sliced|and|fresh|or|with|cheese|sauce|pico de gallo|dulce de leche|creme de|herbes de|fleur de|coeur de|hearts?)\b/.test(p))) return spanishName(original);
    // AI text often uses a non-breaking or en dash ("bone\u2011in"), which split "bone-in, skin-on chicken thighs" down to "Bone-in".
    let s = original.replace(/[\u2010-\u2015\u2212]/g, '-');
    s = s.replace(/\([^)]*\)/g, ' ');                 // (14 oz), (about 2 cups)
    s = s.replace(FILLER, ' ');
    s = s.replace(new RegExp(`^\\s*(?:a|an|one)?\\s*(?:${NUM})?\\s*(?:${UNITS})\\b\\.?\\s*(?:of\\s+)?`, 'i'), ' ');
    s = s.replace(new RegExp(`^\\s*${NUM}\\s*(?:x\\s*)?`, 'i'), ' ');
    s = s.replace(new RegExp(`^\\s*(?:${UNITS})\\b\\.?\\s*(?:of\\s+)?`, 'i'), ' ');
    s = keepNoun(s);                                    // "garlic, minced" -> "garlic"; "boneless, skinless chicken" stays whole
    s = s.replace(SIZE, ' ').replace(PREP, ' ');
    s = s.replace(/\s+/g, ' ').replace(/^(?:of|and|or)\s+/i, '').replace(/[\s.:-]+$/, '').trim();
    // Zest or fresh juice of a citrus fruit is bought as the whole fruit: "lime zest" -> "Limes".
    const citrus = original.match(/\b(lime|lemon|orange|grapefruit)s?\b/i);
    if (citrus) {
        const fruit = citrus[1].toLowerCase();
        const zest = /\b(zest|zested|rind|peel)\b/i.test(original);
        const juice = /\b(juice|juiced)\b/i.test(original) && !/\b(bottled|concentrate|carton|frozen)\b/i.test(original);
        // Lime/lemon juice is squeezed from the fruit; orange/grapefruit juice only when fresh or "juice of".
        const freshJuice = juice && (fruit === 'lime' || fruit === 'lemon' || /\b(fresh|freshly|squeezed|juice of)\b/i.test(original));
        if (zest || freshJuice) return fruit.charAt(0).toUpperCase() + fruit.slice(1) + 's';
    }
    if (s.length < 2) return original;
    return s.charAt(0).toUpperCase() + s.slice(1);
}

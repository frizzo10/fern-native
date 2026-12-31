// Names the one tricky skill in a cooking step ("How to sear salmon"), without an AI call.
// Order matters: the first match wins. Only do-it-now verb forms, so "diced onion" alone does not count.
// [english, spanish, pattern (EN + ES), may name a food]
const SKILLS = [
  ['spatchcock', 'abrir en mariposa', /\bspatchcock/i, true],
  ['butterfly', 'abrir en mariposa', /\bbutterfly\b|\babre? en mariposa/i, true],
  ['devein', 'desvenar', /\bdevein|\bdesven/i, true],
  ['temper', 'templar', /\btemper(ing)?\b|\btempla(r)? (los|las|el|la) /i, false],
  ['deglaze', 'desglasar', /\bdeglaz|\bdesglas/i, false],
  ['make a roux', 'hacer un roux', /\broux\b/i, false],
  ['flambé', 'flambear', /\bflamb/i, false],
  ['emulsify', 'emulsionar', /\bemulsif|\bemulsion[ae]/i, false],
  ['knead', 'amasar', /\bknead|\bamas(a|ar|e)\b/i, false],
  ['fold in gently', 'incorporar con movimientos envolventes', /\b(gently fold|fold(ing)? (in|the .{0,30} into))\b|movimientos envolventes/i, false],
  ['separate eggs', 'separar huevos', /\bseparate (the )?(eggs?|yolks?)|\bsepara(r)? (las )?(yemas|claras)/i, false],
  ['julienne', 'cortar en juliana', /\bjulienne|\bjuliana\b/i, true],
  ['chiffonade', 'cortar en chiffonade', /\bchiffonade/i, true],
  ['fillet', 'filetear', /\bfill?et (the|each|a)\b|\bfiletea/i, true],
  ['poach', 'escalfar', /\bpoach(ing)?\b|\bescalf(a|ar|e)\b|\bpocha(r)?\b/i, true],
  ['blanch', 'blanquear', /\bblanch(ing)?\b|\bblanque(a|ar|e)\b|\bescald(a|ar|e)\b/i, true],
  ['braise', 'brasear', /\bbrais(e|ing)\b|\bbrase(a|ar|e)\b|\bestofa/i, true],
  ['caramelize', 'caramelizar', /\bcarameli[sz](e|ing)\b|\bcarameli(za|zar|ce)\b/i, true],
  ['sear', 'sellar', /\bsear(ing)?\b|\bsella(r)?\b|\bselle\b/i, true],
  ['roll out dough', 'estirar la masa', /\broll (out )?the (dough|pastry)|\bestira(r)? la masa/i, false],
  ['whip to peaks', 'montar a punto de nieve', /\b(soft|stiff|firm) peaks\b|punto de nieve/i, false],
  ['reduce a sauce', 'reducir una salsa', /\breduc(e|ing) (the |your )?(sauce|liquid|stock|broth|wine|glaze)|\bby half\b|\breduc(e|ir|a) (la salsa|el caldo|el vino|el líquido)/i, false],
  ['zest', 'rallar la cáscara', /\bzest the\b|\bralla(r)? la (cáscara|piel)/i, false],
  ['score', 'marcar con cortes', /\bscore the\b|\bhaz cortes\b/i, true],
  ['mince', 'picar fino', /\bmince (the|\d|a|some)\b|\bpica(r)? (muy )?fino/i, true],
  ['dice', 'cortar en cubos', /\bdice (the|\d|a|some)\b|\bcorta(r)? .{0,30}en (cubos|cubitos|dados)/i, true],
];

const FOODS = [
  ['salmon', 'salmón'], ['tuna', 'atún'], ['fish', 'pescado'], ['scallops', 'vieiras'], ['shrimp', 'camarones'],
  ['chicken', 'pollo'], ['turkey', 'pavo'], ['duck', 'pato'], ['steak', 'bistec'], ['beef', 'carne de res'],
  ['pork', 'cerdo'], ['lamb', 'cordero'], ['tofu', 'tofu'], ['onions?', 'cebolla'], ['garlic', 'ajo'],
  ['shallots?', 'chalota'], ['mushrooms?', 'champiñones'], ['peppers?', 'pimientos'], ['carrots?', 'zanahorias'],
  ['herbs', 'hierbas'], ['basil', 'albahaca'], ['tomato(es)?', 'tomates'], ['eggs?', 'huevos'],
];
const wordRe = (w) => new RegExp(`(^|[^a-záéíóúñ])(${w})(?![a-záéíóúñ])`, 'i');

// Returns { label, query } or null. `label` is for the button, `query` is what to search for.
export function findSkill(step, locale = 'en') {
  const text = String(step || '');
  const skill = SKILLS.find((s) => s[2].test(text));
  if (!skill) return null;
  const es = String(locale).startsWith('es');
  let food = '';
  if (skill[3]) {
    // The food named soonest after the verb ("sear the salmon"), else the first one in the step.
    const from = Math.max(0, text.search(skill[2]));
    const pick = (part) => {
      let best = null;
      FOODS.forEach(([en, spanish]) => {
        const m = wordRe(`${en}|${spanish}`).exec(part);
        if (m && (!best || m.index < best.at)) best = { at: m.index, word: m[2].toLowerCase(), en, spanish };
      });
      return best;
    };
    const hit = pick(text.slice(from, from + 70)) || pick(text);
    if (hit) food = es ? hit.spanish : (/^[a-z]+$/.test(hit.word) && new RegExp(`^(${hit.en})$`, 'i').test(hit.word) ? hit.word : hit.en.replace(/\(es\)\?|s\?/g, ''));
  }
  const name = `${es ? skill[1] : skill[0]}${food ? ` ${food}` : ''}`;
  const label = es ? `Cómo ${name}` : `How to ${name}`;
  return { label, query: label.toLowerCase() };
}

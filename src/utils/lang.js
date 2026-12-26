// The app's current language for code that is not a component (Fern's reports, dates, sorting the list).
// LanguageContext keeps it up to date; components should keep using t() from useLanguage.
let current = 'en';
export function setLang(l) { current = l === 'es' ? 'es' : 'en'; }
export function getLang() { return current; }
export const isEs = () => current === 'es';
// say('Planned dinner', 'Cena planeada') -> the one for the current language.
export const say = (en, es) => (current === 'es' ? es : en);
// For toLocaleDateString: the app's language, not the phone's.
export const dateLang = () => (current === 'es' ? 'es' : 'en-US');
// "Jalapeño" -> "jalapeno": lower case, no accents (word matching; \b does not work next to accented letters).
export const plain = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

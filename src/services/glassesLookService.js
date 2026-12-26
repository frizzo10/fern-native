import { say } from '../utils/lang';
// Sends one glasses photo + the open list + this store's sale items to the web `glasses-look` function.
// Returns { kind: 'item', seen, listId, listText, deal, say } for one product, or
// { kind: 'scene', area, spots: [{ listId, text, where }], missing, say } when a whole section is in view (see the web repo's glasses-look.js).
const URL = 'https://app.clickpickandcook.com/.netlify/functions/glasses-look';

// substituteFor { text, recipe }: "can't find it" mode -> { kind: 'sub', pick, why, say }; imageData may then be empty.
export async function lookAtItem({ imageData, list, deals, store, locale, substituteFor, timeoutMs = 25000 }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageData,
        list: (list || []).map((it) => ({ id: String(it.id), text: it.text, section: it.section || '' })),
        deals: (deals || []).slice(0, 120).map((d) => ({
          name: d.name,
          brand: d.brand || '',
          price: d.salePrice || d.price || '',
          unit: d.unit || '',
        })),
        store: store || '',
        locale: locale || 'en',
        ...(substituteFor ? { substituteFor } : {}),
      }),
      signal: ctrl.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `look failed ${res.status}`);
    return json;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error(say('Fern took too long to look', 'Fern tardó demasiado en mirar'));
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

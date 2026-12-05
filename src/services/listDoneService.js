// Tells the rest of the household that the shopping list was finished (every item checked off).
// The web `list-done-notify` function pushes "Shopping done" to the other members' phones; it does nothing
// outside a household and sends at most one alert per household every 2 hours. Fire-and-forget.
const URL = 'https://app.clickpickandcook.com/.netlify/functions/list-done-notify';

// bought / missed: item names (Finish sends both so the household sees what was not found).
export function notifyListDone({ token, store, count, bought, missed, final } = {}) {
  if (!token) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, store: store || '', count: count || 0, bought: (bought || []).slice(0, 60), missed: (missed || []).slice(0, 60), final: final === true }),
    signal: ctrl.signal,
  })
    .catch((e) => console.warn('[list-done] notify failed:', e?.message))
    .finally(() => clearTimeout(timer));
}

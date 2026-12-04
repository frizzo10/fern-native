// Tells the rest of the household that the shopping list was finished (every item checked off).
// The web `list-done-notify` function pushes "Shopping done" to the other members' phones; it does nothing
// outside a household and sends at most one alert per household every 2 hours. Fire-and-forget.
const URL = 'https://app.clickpickandcook.com/.netlify/functions/list-done-notify';

export function notifyListDone({ token, store, count } = {}) {
  if (!token) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, store: store || '', count: count || 0 }),
    signal: ctrl.signal,
  })
    .catch((e) => console.warn('[list-done] notify failed:', e?.message))
    .finally(() => clearTimeout(timer));
}

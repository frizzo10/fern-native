// The Alerts tab (2026-12-18): a device-only log of the notifications this phone has shown (store arrivals, sale alerts,
// reminders, household news). App.js logs each one as it arrives or is tapped; the Alerts screen also picks up any still
// sitting in the phone's notification list. Newest first, at most 60. Tapping an old alert goes through tapAlert, which
// App.js handles exactly like a tap on the notification itself.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const ALERTS_KEY = 'fern_alerts_log';
const MAX = 60;

export async function getAlerts() {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(ALERTS_KEY)) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

// request: an expo-notifications request ({ identifier, content: { title, body, data } }).
export async function logAlert(request, at = Date.now()) {
  try {
    const id = String(request?.identifier || '');
    const c = request?.content || {};
    if (!c.title && !c.body) return;
    const list = await getAlerts();
    if (id && list.some((a) => a.id === id)) return;
    const data = c.data && typeof c.data === 'object' ? c.data : {};
    list.unshift({ id: id || `a-${at}`, title: String(c.title || ''), body: String(c.body || ''), type: String(data.type || ''), data, at });
    await AsyncStorage.setItem(ALERTS_KEY, JSON.stringify(list.slice(0, MAX)));
  } catch (e) { /* best effort */ }
}

export async function clearAlerts() {
  try { await AsyncStorage.setItem(ALERTS_KEY, '[]'); } catch (e) { /* ignore */ }
}

let tapListener = null;
export function subscribeAlertTap(fn) {
  tapListener = fn;
  return () => { if (tapListener === fn) tapListener = null; };
}
export function tapAlert(data) {
  if (tapListener) tapListener(data || {});
}

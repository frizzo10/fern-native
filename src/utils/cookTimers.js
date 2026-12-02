// Cook Mode kitchen timers: find durations in a recipe step ("bake 25 minutes", "1 hour 15 minutes", "10-12 min"),
// and keep the running timers in one module-level list so they survive closing and reopening Cook Mode.
// Each timer also schedules a local notification for its end, so it still rings when the phone is locked or the
// app is in the background. Any notification failure is swallowed (the in-app alarm still works while open).
import * as Notifications from 'expo-notifications';

const NUM_WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90,
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
};

function unitSecs(u) {
  const s = String(u || '').toLowerCase();
  if (/^(h|hr|hrs|hour|hours|hora|horas)$/.test(s)) return 3600;
  if (/^(s|sec|secs|second|seconds|segundo|segundos)$/.test(s)) return 1;
  return 60;
}

function num(x) {
  const s = String(x || '').toLowerCase().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  return NUM_WORDS[s] || 0;
}

// Returns [{ secs, label }] (at most 3, no duplicates), in the order they appear.
export function findTimers(text) {
  let src = String(text || '');
  const out = [];
  const push = (secs, at) => {
    if (!(secs >= 10 && secs <= 12 * 3600)) return;
    out.push({ secs: Math.round(secs), at });
  };
  // "1 1/2 hours" / "1½ hours" / "1/2 hour" -> decimals, so "/2 hours" is not read as 2 hours.
  src = src.replace(/(\d+)\s*(?:1\/2|½)/g, '$1.5').replace(/(?:1\/2|½)/g, '0.5').replace(/(\d+)\s*(?:1\/4|¼)/g, '$1.25').replace(/(\d+)\s*(?:3\/4|¾)/g, '$1.75');
  // "half an hour" / "media hora" first, then blank them out so "an hour" isn't read as 1 hour.
  src = src.replace(/\b(half an hour|half hour|media hora)\b/gi, (m, _g, at) => { push(1800, at); return ' '.repeat(m.length); });
  // optional "10 -" / "10 to" / "20 a" range start, then the number (or number word), then the unit
  const re = /(?:^|[^a-záéíóúñ0-9])(?:(\d+(?:[.,]\d+)?)\s*(?:-|–|to|or|a|o)\s*)?(\d+(?:[.,]\d+)?|[a-záéíóúñ-]+)\s*(hours?|hrs?|horas?|minutes?|mins?|minutos?|seconds?|secs?|segundos?)(?![a-záéíóúñ])/gi;
  const hits = [];
  let m;
  while ((m = re.exec(src))) {
    const b = num(m[2]);
    if (!b) continue;
    const a = m[1] ? num(m[1]) : 0;
    const unit = unitSecs(m[3]);
    hits.push({ secs: Math.max(a, b) * unit, start: m.index, end: m.index + m[0].length, unit });
  }
  // Merge "1 hour 15 minutes" / "1 hora y 15 minutos" into one timer.
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const n = hits[i + 1];
    if (n && h.unit === 3600 && n.unit === 60 && /^\s*(,|and|y)?\s*$/i.test(src.slice(h.end, n.start))) {
      push(h.secs + n.secs, h.start);
      i++;
    } else {
      push(h.secs, h.start);
    }
  }
  out.sort((x, y) => x.at - y.at);
  const seen = {};
  return out.filter((x) => (seen[x.secs] ? false : (seen[x.secs] = true))).slice(0, 3).map((x) => ({ secs: x.secs, label: durationLabel(x.secs) }));
}

export function durationLabel(secs) {
  const s = Math.round(secs);
  if (s < 60) return `${s} sec`;
  const h = Math.floor(s / 3600);
  const mins = Math.round((s % 3600) / 60);
  if (!h) return `${mins} min`;
  return mins ? `${h} h ${mins} min` : `${h} h`;
}

export function clockText(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (v) => String(v).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

// ---- running timers (module level) ----
let timers = []; // { id, secs, label, recipe, endAt, notifId, done }
const listeners = new Set();
const emit = () => { const copy = timers.slice(); listeners.forEach((fn) => { try { fn(copy); } catch (e) { /* ignore */ } }); };

export function getTimers() { return timers.slice(); }
export function subscribeTimers(fn) { listeners.add(fn); return () => listeners.delete(fn); }

async function scheduleEnd(t, copy) {
  try {
    let perm = await Notifications.getPermissionsAsync();
    if (perm?.status === 'undetermined') perm = await Notifications.requestPermissionsAsync();
    if (!perm?.granted && perm?.status !== 'granted') return null;
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: copy?.title || '⏱ Timer done',
        body: (copy?.body || '{label} — {recipe}').replace('{label}', t.label).replace('{recipe}', t.recipe || ''),
        sound: true,
        data: { type: 'cook_timer' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes?.DATE || 'date', date: new Date(t.endAt) },
    });
  } catch (e) {
    console.warn('[cookTimers] could not schedule', e?.message || e);
    return null;
  }
}

export function addTimer(secs, { recipe, copy } = {}) {
  const t = { id: `ct-${Date.now()}-${Math.round(Math.random() * 1e6)}`, secs, label: durationLabel(secs), recipe: recipe || '', endAt: Date.now() + secs * 1000, notifId: null, done: false };
  timers = [...timers, t];
  emit();
  scheduleEnd(t, copy).then((nid) => {
    if (!nid) return;
    const still = timers.find((x) => x.id === t.id);
    if (still && !still.done) still.notifId = nid;
    else { try { Notifications.cancelScheduledNotificationAsync(nid); } catch (e) { /* ignore */ } }
  });
  return t;
}

function cancelNotif(t) {
  if (t?.notifId) { const nid = t.notifId; t.notifId = null; Notifications.cancelScheduledNotificationAsync(nid).catch(() => {}); }
}

// While the app is open the in-app alarm rings, so drop the notification just before it would also fire.
export function dropNotifSoon(id) { cancelNotif(timers.find((x) => x.id === id)); }

export function markDone(id) {
  const t = timers.find((x) => x.id === id);
  if (!t || t.done) return false;
  t.done = true;
  timers = timers.slice();
  emit();
  return true;
}

export function removeTimer(id) {
  const t = timers.find((x) => x.id === id);
  cancelNotif(t);
  timers = timers.filter((x) => x.id !== id);
  emit();
}

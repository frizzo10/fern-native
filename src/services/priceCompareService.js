import { scanZip } from './scanStore';
import { say } from '../utils/lang';

const URL = 'https://app.clickpickandcook.com/.netlify/functions/price-compare';

// Asks the server for the lowest scanned SALE price of an item. Returns the server answer or null.
export async function fetchPriceCompare({ token, item, store }) {
  let zip = '';
  try {
    zip = await scanZip(); // where the phone is, else the first saved store's
  } catch (e) { /* no ZIP: the server searches all regions */ }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ token, item, store: store || undefined, zip: zip || undefined }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) { return null; } finally { clearTimeout(timer); }
}

const unitLabel = (b) => (b === 'lb' ? '/lb' : b === 'floz' ? '/fl oz' : b === 'ea' ? say(' each', ' c/u') : '');
const money = (n) => `$${Number(n).toFixed(2)}`;
const short = (name) => String(name || '').split(/ - |#/)[0].trim();

// One report line per store, built in code so the numbers never come from the model.
export function priceLines(item, r) {
  if (!r) return [{ ok: false, text: say('I could not reach the price data right now.', 'No pude consultar los precios en este momento.') }];
  if (!r.found || !r.stores?.length) return [{ ok: false, text: say(r.note || `I have no scanned sale prices for ${item} yet.`, `Todavía no hay precios de oferta escaneados de ${item} cerca de ti.`) }];
  const lines = r.stores.slice(0, 3).map((s, i) => {
    const e = s.now || s.best;
    const p = e.unitPrice != null ? `${money(e.unitPrice)}${unitLabel(e.basis)}` : e.price;
    const when = s.now ? say('on sale now', 'en oferta ahora') : say(`sale seen ${e.date}`, `oferta vista el ${e.date}`);
    return { ok: true, text: `${i === 0 ? say('Lowest: ', 'El más bajo: ') : ''}${short(s.store)} ${p}${e.price && e.unitPrice != null && e.basis === 'ea' ? ` (${e.price})` : ''} — ${e.item}, ${when}` };
  });
  lines.push({ ok: true, text: say('Sale prices from scanned circulars, not everyday shelf prices.', 'Son precios de oferta de folletos escaneados, no los precios de todos los días.') });
  return lines;
}

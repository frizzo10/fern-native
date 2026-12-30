// Shopping mode: your list as a checklist, one store section at a time.
// Tap an item to check it off (Fern says so out loud in voice mode); finish a section and there is a short
// celebration before the next one appears. "Next section" moves on early: what is left in this section comes back
// at the end. The same item on the list twice (e.g. "Chicken" from two recipes) is one stop.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, SafeAreaView, Alert, Linking, Image, ActivityIndicator } from 'react-native';
import { colors, radius } from '../../constants/tokens';
import { AISLES, aisleFor } from '../../utils/aisles';
import { useFernVoice } from '../../hooks/useFernVoice';
import useLanguage from '../../hooks/useLanguage';
import Confetti from '../Confetti';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { STATIONERY_KEY, stationeryById } from '../../constants/stationery';
import { code128Widths } from '../../utils/code128';
import { glassesAvailable, getGlassesStatus, startLookSession, captureLook, purgeLookPhotos, allowGlassesCamera } from '../../services/glasses';
import { saleDealsFor, saleLabel } from '../../utils/savings';
import { lookAtItem } from '../../services/glassesLookService';
import { useContinuousMic } from '../../hooks/useContinuousMic';
import { createAudioPlayer } from 'expo-audio';
import { keepScreenOn, letScreenSleep } from '../../utils/keepAwake';
import MusicStationPicker from '../MusicStationPicker';
import { notifyListDone } from '../../services/listDoneService';
import { loadAisleOrder, saveAisleOrder, orderedAisles, subscribeAisleOrder, aisleKeyFromWords, moveAisle } from '../../utils/aisleOrder';
import { MUSIC_BASE, MUSIC_IDS, stationEmoji } from '../../constants/musicStations';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Fern's personality: each line has a few witty versions (translation keys <base>, <base>_v1..). The version is picked from
// the item/section name, so the same line is said the same way (and the line fetched ahead of time is the one played).
const WIT = { shopmode_checked: 6, shopmode_section_done: 4, shopmode_all_done: 3, shopmode_auto_none: 4 };
const pickWit = (base, seed) => {
  const n = WIT[base] || 1;
  let h = 0;
  String(seed || '').split('').forEach((c) => { h = (h * 31 + c.charCodeAt(0)) % 9973; });
  const i = h % n;
  return i ? `${base}_v${i}` : base;
};
// Shopping music: after a long quiet stretch Fern plays the chosen loop (same files as Cook Mode); it stops when she talks.
const SHOP_MUSIC_KEY = 'fern_shop_music';
const SHOP_MUSIC_ORDER = MUSIC_IDS;
const SHOP_MUSIC_BASE = MUSIC_BASE;
const MUSIC_FULL = 0.22;
const MUSIC_DUCKED = 0.05;
// Auto-look (glasses): one picture shortly after you move to a new section, else about once a minute.
const AUTO_LOOK_KEY = 'fern_shop_autolook';
const AUTO_LOOK_EVERY_MS = 60000;
const AUTO_LOOK_NEW_SECTION_MS = 12000;
const AUTO_LOOK_MAX = 50;
// Hands-free commands (glasses on, Shop with Fern). English and Spanish.
const LOOK_RE = /\b(take (a |the )?(picture|photo|pic|look)|look( at (this|that|it))?|what('?s| is) (this|that)|where('?s| is| are| do)|help me find|find (the |my |some )?|toma (una )?foto|mira|qu[eé] es esto|d[oó]nde)\b/i;
const GOT_RE = /^(?:ok(?:ay)?[,\s]+)?(?:i\s+)?(?:got|gotta|get|have|grabbed|found|bought|picked(?: up)?|pick(?:ed)? up|took|put in (?:the |my )?cart|check(?:ed)?(?: off)?|cross(?:ed)? off|tick(?:ed)? off|mark(?:ed)?(?: off)?|done with|tengo|ya tengo|agarr[eé]|compr[eé]|recog[ií]|cog[ií]|marca|tacha)\s+(.+)$/i;
const GOT_TAIL_RE = /^(.+?)\s+(?:is |are )?(?:done|checked|check|got it|in the cart|listo|lista)$/i;
const UNCHECK_RE = /^(?:un-?check|put back|undo|i don'?t have|desmarca|devuelve)\s+(.+)$/i;
// "Can't find X" / "what can I use instead of X": Fern suggests a substitute (from a glasses photo of the shelf when she can).
const CANT_RE = /(?:can'?t|cannot|couldn'?t|could not|don'?t) (?:find|see)\s+(?:the |any |my )?(.+)|they (?:don'?t|do not) (?:have|carry)\s+(?:any )?(.+)|(?:there'?s|there is) no\s+(.+)|(?:they'?re |they are )?out of\s+(.+)|(?:what can i use |what'?s a |what is a |any )?(?:substitute|sub|replacement) (?:for|instead of)\s+(.+)|what can i use instead of\s+(.+)|instead of\s+(.+)|no (?:encuentro|veo|hay|tienen)\s+(?:el |la |los |las )?(.+)|(?:qu[eé] uso en vez de|sustituto (?:de|para)|en vez de)\s+(.+)/i;
const CANT_BARE_RE = /^(?:i )?(?:can'?t|cannot|couldn'?t) find (?:it|this|that)|^(?:what('?s| is) a )?substitute|^no (?:lo|la) encuentro|^sustituto/i;
const YES_TAKE_RE = /^(?:ok(?:ay)?[,\s]*)?(?:yes|yeah|yep|sure|got it|take it|i'?ll take it|i took it|that one|perfect|s[ií]|lo tengo|me lo llevo|listo)\b/i;
const NEXT_RE = /\b(next section|move on|skip (this|the) section|siguiente secci[oó]n|sigamos)\b/i;
const LEFT_RE = /\b(what('?s| is) (left|next|my next item|the next item)|(the |my )?next item|what do i (get|need) next|what should i get( next)?|what now|qu[eé] sigue|qu[eé] m[aá]s|what('?s| is) left|what (do|else do) i (still )?need|read (me )?(my|the) list|qu[eé] (me )?falta)\b/i;
// "Move the deli first", "put beer and wine at the end", "move produce after bakery", "pon la panadería primero".
const MOVE_RE = /^(?:please |por favor )?(?:move|put|switch|pon(?:er)?|mueve|mover)\s+(?:the |el |la |los |las )?(.+?)\s+((?:first|to the (?:front|start|beginning|top)|at the (?:front|start|beginning|top)|last|to the (?:end|back|bottom)|at the (?:end|back|bottom)|primero|al principio|al (?:inicio|comienzo)|al final|de [uú]ltim[oa])|(?:after|before|despu[eé]s de|antes de)\s+(?:the |el |la |los |las )?(.+))\.?$/i;
const KEEP_RE = /^(?:yes|yeah|yep|sure|ok(?:ay)?|please|keep (?:going|shopping)|continue(?: shopping)?|go back|back to (?:shopping|the list)|s[ií]|claro|seguir(?: comprando)?|vamos)\b/i;
const FINISH_RE = /^(?:ok(?:ay)?[,\s]*)?(?:i'?m |i am |we'?re |we are )?(?:all )?(?:finish(?:ed)?|done)(?: shopping| here| with the list)?$|\b(?:finish(?:ed)? (?:shopping|up|the trip|the list)|i'?m (?:all )?(?:done|finished)|that'?s (?:it|everything|all)|done shopping|end (?:the )?(?:trip|shopping)|(?:i'?m |i am |we'?re |we are |i'?ve |i have |we'?ve |we have )?(?:all )?(?:complete[ds]?|finished|done)(?: with)?(?: (?:my|the|our))? (?:shopping|trip|shopping trip|list|groceries)|(?:my|the|our) (?:shopping|trip|shopping trip|list) is (?:done|over|finished|complete)|(?:i'?m |i am )?(?:complete|completed)$|ya termin[eé]|termin[eé]|eso es todo|acab[eé])\b/i;
// "Am I done?" -> show and read everything still to get.
const AMIDONE_RE = /\b(am i done|are we done|i'?m i done|did i (get|miss) (everything|anything)|did we get everything|anything left|is that everything|have i got everything|me falta algo|nos falta algo|falta algo|estoy list[oa])\b/i;
// "Deli", "start with produce", "take me to the deli", "let's do frozen", "empecemos con la panadería".
const PICK_PREFIX_RE = /^(?:(?:ok(?:ay)?|so|now|then|first|next)\s+)*(?:(?:let'?s\s+|lets\s+)?(?:start|begin)(?:\s+(?:with|in|at))?|let'?s do|lets do|let'?s go to|go to|take me to|head to|switch to|empecemos(?:\s+(?:con|en|por))?|empieza(?:\s+(?:con|en|por))?|vamos a|ve a|ir a)\s+/i;
const SECTION_ALIASES = {
  produce: ['produce', 'fruit', 'fruits', 'vegetables', 'veggies', 'fruits and vegetables', 'fruit and vegetables', 'frutas', 'verduras', 'frutas y verduras'],
  bakery: ['bakery', 'bread aisle', 'panaderia', 'panadería'],
  deli: ['deli', 'the deli', 'deli counter', 'charcuteria', 'charcutería', 'fiambres'],
  meat: ['meat', 'meats', 'seafood', 'meat and seafood', 'butcher', 'carne', 'carnes', 'mariscos', 'carnes y mariscos'],
  dairy: ['dairy', 'lacteos', 'lácteos'],
  frozen: ['frozen', 'frozen food', 'frozen foods', 'freezer', 'congelados'],
  pantry: ['pantry', 'canned goods', 'dry goods', 'center aisles', 'despensa'],
  beverages: ['drinks', 'beverages', 'bebidas'],
  alcohol: ['beer', 'wine', 'beer and wine', 'alcohol', 'liquor', 'cerveza', 'vino', 'cerveza y vino', 'licores'],
  household: ['household', 'cleaning', 'paper goods', 'hogar', 'limpieza'],
  health: ['health', 'beauty', 'health and beauty', 'pharmacy', 'salud', 'belleza', 'salud y belleza', 'farmacia'],
  other: ['other', 'otros'],
};
const STOP_RE = /\b(stop listening|be quiet|quiet|deja de escuchar|silencio)\b/i;
const STOPWORDS = new Set(['the', 'a', 'an', 'some', 'of', 'my', 'and', 'please', 'off', 'list', 'it', 'too', 'also', 'el', 'la', 'los', 'las', 'un', 'una', 'de', 'mi', 'y', 'por', 'favor']);
const keyWords = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9áéíóúñü\s]/g, ' ').split(/\s+/).filter((w) => w && !STOPWORDS.has(w))
  .map((w) => (w.length > 3 && w.endsWith('es') && /(ches|shes|oes|ses|xes)$/.test(w) ? w.slice(0, -2) : (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)));

// A real, scannable Code 128 barcode drawn with plain Views (no library). Bars stretch to the card width.
function Barcode({ value }) {
  const widths = useMemo(() => code128Widths(value), [value]);
  if (!widths) return null;
  return (
    <View style={styles.barcodeWrap}>
      <View style={styles.barcodeRow}>
        {widths.map((w, i) => <View key={i} style={{ flex: w, backgroundColor: i % 2 === 0 ? '#000' : '#fff' }} />)}
      </View>
      <Text style={styles.barcodeText}>{value}</Text>
    </View>
  );
}

// Stores reported to take Coupons.com digital coupons (loaded to the store account). Anything else gets a "check first" note.
const DIGITAL_OK = /publix|kroger|albertsons|safeway|food lion|meijer|walgreens|dollar general/i;

export default function ShoppingModeModal({ visible, items, onSetChecked, onClose, user, voice, coupons: allCoupons = [], listCoupons = [], usedIds, onToggleCouponUsed, onClearChecked, storeName = '', onPickVoice, deals = [], onAddItem }) {
  const { t, locale } = useLanguage();
  const { prepareSpeech, playPrepared, stopSpeaking, isSpeaking } = useFernVoice({
    // Show why a line was not spoken (diagnostic: her voice cut out in a store even on Wi-Fi).
    onError: (m) => { console.warn('[ShoppingMode] voice error:', m); setVoiceErr({ n: (voiceErrRef.current.n || 0) + 1, msg: String(m || '').slice(0, 90) }); },
    token: user?.token,
    enabled: Boolean(visible && voice),
  });
  // Hands-free (glasses connected + Shop with Fern): the phone listens between Fern's lines for "take a picture",
  // "got milk", "what's left", "next section". Recording stops whenever Fern starts to talk.
  const [hfOn, setHfOn] = useState(true);
  const [hfState, setHfState] = useState('idle'); // idle | listen
  const [hfHeard, setHfHeard] = useState('');
  const [hfErr, setHfErr] = useState('');
  const hfWaitRef = useRef(null);
  const hfResolve = (r) => { const w = hfWaitRef.current; hfWaitRef.current = null; if (w) w(r); };
  const onHfHeard = useCallback((text) => hfResolve({ text: String(text || '') }), []);
  const onHfSilent = useCallback(() => hfResolve({ text: '' }), []);
  const onHfErr = useCallback((e) => hfResolve({ text: '', err: String(e || 'mic error') }), []);
  const hfMic = useContinuousMic({ onTranscript: onHfHeard, onEmpty: onHfSilent, onError: onHfErr, noSpeechMs: 8000, silenceMs: 900, autoSpeakReply: false, skipIfSilent: true, locale, token: user?.token });
  const hfMicRef = useRef(hfMic);
  hfMicRef.current = hfMic;
  const [choosing, setChoosing] = useState(null); // 'start' | 'next': Fern asked "where do you want to go?"
  const [showLeft, setShowLeft] = useState(false); // "am I done?": everything still to get, by section
  const walkRef = useRef([]); // sections in the order this shopper picked them (becomes this store's layout)
  const [skipped, setSkipped] = useState([]); // group ids left behind with "Next section"
  const [focusKey, setFocusKey] = useState(null); // the section the glasses last saw you in; it wins over Fern's order
  const [status, setStatus] = useState('');
  const [voiceErr, setVoiceErrState] = useState(null);
  const voiceErrRef = useRef({});
  const setVoiceErr = (v) => { voiceErrRef.current = v || {}; setVoiceErrState(v); };
  const announced = useRef(false);
  const [celebrate, setCelebrate] = useState(null); // { section, next } while a finished section is celebrated
  const [confettiKey, setConfettiKey] = useState(0);
  const celebrateTimer = useRef(null);
  // Digital coupons (the catalog's "code" is only an offer id, not a register barcode) come off with the phone number / loyalty card.
  // Only coupons whose redemption is a real code get a barcode.
  const coupons = useMemo(() => (allCoupons || []).filter((m) => m && m.coupon), [allCoupons]);
  const [showCoupons, setShowCoupons] = useState(false); // the full-page coupon list for the register
  // Before shopping: coupons for anything on the list, so digital ones can be loaded in time.
  const beforeCoupons = useMemo(() => (listCoupons || []).filter((m) => m && m.coupon), [listCoupons]);
  // The paper picked for the Shopping list (device-only fern_stationery) also dresses this checklist.
  const [paperId, setPaperId] = useState('');
  useEffect(() => {
    if (!visible) return;
    AsyncStorage.getItem(STATIONERY_KEY).then((v) => setPaperId(v || '')).catch(() => {});
  }, [visible]);
  const paper = stationeryById(paperId);
  const pBg = paper ? { backgroundColor: paper.bg } : null;
  const pInk = paper ? { color: paper.ink } : null;
  const pHead = paper ? { color: paper.title } : null;
  const pSub = paper ? { color: paper.sub } : null;
  const pLine = paper ? { borderBottomColor: paper.accent } : null;
  const [picked, setPicked] = useState(false); // the "on my own or with Fern" choice has been made
  const [showRecap, setShowRecap] = useState(false); // the "what you bought + coupons for the register" screen

  // This store's section order (Store layout); every store is laid out differently.
  const [aisleOrder, setAisleOrder] = useState(null);
  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    const load = () => loadAisleOrder(storeName).then((o) => { if (alive) setAisleOrder(o); });
    load();
    const off = subscribeAisleOrder(load);
    return () => { alive = false; off(); };
  }, [visible, storeName]);

  const sections = useMemo(() => {
    const by = new Map(AISLES.map((a) => [a.key, []]));
    const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)
      .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
    (items || []).forEach((it) => {
      const bucket = by.get(aisleFor(it.text).key);
      const key = norm(it.text);
      const same = key ? bucket.find((g) => g.key === key) : null;
      if (same) {
        same.ids.push(it.id);
        same.checked = same.checked && Boolean(it.checked);
      } else {
        bucket.push({ ...it, key, ids: [it.id], checked: Boolean(it.checked) });
      }
    });
    return orderedAisles(aisleOrder).filter((a) => by.get(a.key).length)
      .map((a) => ({ key: a.key, emoji: a.emoji, name: t(a.labelKey), items: by.get(a.key) }));
  }, [items, t, aisleOrder]);

  const flat = useMemo(() => sections.flatMap((s) => s.items.map((it) => ({ ...it, sectionKey: s.key }))), [sections]);
  const open = flat.filter((i) => !i.checked);
  // The section you are in = the one the glasses last saw you in (while it still has something to get), else the
  // first section that still has something to get (and was not left behind).
  const current = (focusKey && open.find((i) => i.sectionKey === focusKey)) || open.find((i) => !skipped.includes(i.id)) || null;
  const sectionOf = (key) => sections.find((s) => s.key === key);
  const openIn = (key) => open.filter((i) => i.sectionKey === key).length;
  const nameOf = (key) => sectionOf(key)?.name || '';

  useEffect(() => () => { if (celebrateTimer.current) clearTimeout(celebrateTimer.current); }, []);

  // A short celebration when a section is finished, then the next section's items appear.
  const celebrateSection = (sectionName, nextName) => {
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    setConfettiKey((k) => k + 1);
    setCelebrate({ section: sectionName, next: nextName || '' });
    celebrateTimer.current = setTimeout(() => setCelebrate(null), 1900);
  };

  // Fern never talks over herself: a line that is being spoken (or fetched) is allowed to finish, and the next one
  // waits its turn. Before, every new line stopped the one before it, so a quick tap on the next item (or a second
  // announcement) cut the section change off mid-sentence. Only the newest plain line waits; lines flagged `keep`
  // (section changes, skipped items coming back) are never dropped.
  // Spoken lines are small, stable pieces ("Checked off Milk.", "3 left in Dairy.") that are fetched ahead of time while the
  // list is on screen, so a tap plays instantly from the phone instead of waiting on a round trip to the speech server.
  // lineCache: text -> Promise<uri>. A line nobody prefetched is simply fetched live (same as before).
  const prepareRef = useRef(prepareSpeech);
  prepareRef.current = prepareSpeech;
  const playPreparedRef = useRef(playPrepared);
  playPreparedRef.current = playPrepared;
  const lineCache = useRef(new Map());
  const getLine = useCallback((text) => {
    const cache = lineCache.current;
    if (cache.has(text)) return cache.get(text);
    const p = Promise.resolve(prepareRef.current(text)).then((uri) => { if (!uri) cache.delete(text); return uri; }).catch(() => { cache.delete(text); return null; });
    cache.set(text, p);
    return p;
  }, []);
  const speechRef = useRef({ busy: false, heard: false, pending: [], timer: null });
  const haltMicRef = useRef(null);
  const micStateRef = useRef('idle'); // 'idle' | 'starting' | 'on': Fern waits for the mic to be fully off before she speaks
  const musicStopRef = useRef(null);
  const lookBusyRef = useRef(false);
  const lastLookAtRef = useRef(0);
  const nextAutoAtRef = useRef(0);
  const spokenSpotsRef = useRef(new Set());
  const playNext = useRef(null);
  playNext.current = () => {
    const sp = speechRef.current;
    clearTimeout(sp.timer);
    const next = sp.pending.shift();
    if (!next) { sp.busy = false; return; }
    sp.busy = true;
    sp.heard = false;
    sp.lastPlayAt = Date.now();
    haltMicRef.current?.(); // never record while Fern talks (she would hear herself)
    musicStopRef.current?.(); // shopping music turns down while Fern talks
    sp.curSection = next.section || null;
    sp.seq = (sp.seq || 0) + 1;
    const seq = sp.seq;
    // Safety only: if a line never loads or never ends, move on (the normal hand-off is the audio's own end, below).
    sp.timer = setTimeout(() => { if (sp.seq === seq) playNext.current(); }, 25000);
    const gen = sp.gen || 0;
    getLine(next.text).then((uri) => {
      if ((sp.gen || 0) !== gen || sp.seq !== seq) return; // closed / reset / replaced while the line was loading
      // The next line starts when THIS audio actually ends (not by watching isSpeaking flip, which short lines can miss).
      // Play only once the mic is fully off: recording switches the phone's audio over and cuts her off mid-sentence.
      const play = () => {
        if ((sp.gen || 0) !== gen || sp.seq !== seq) return;
        const started = playPreparedRef.current(uri, () => { if (sp.seq === seq && (sp.gen || 0) === gen) playNext.current(); });
        if (!uri || !started) playNext.current();
      };
      if (micStateRef.current === 'idle') { play(); return; }
      haltMicRef.current?.();
      const t0 = Date.now();
      const wait = () => {
        if (micStateRef.current === 'idle' || Date.now() - t0 > 2000) setTimeout(play, 150);
        else setTimeout(wait, 100);
      };
      wait();
    }).catch(() => { if (sp.seq === seq) playNext.current(); });
  };
  const resetSpeech = () => {
    const sp = speechRef.current;
    clearTimeout(sp.timer);
    sp.busy = false;
    sp.heard = false;
    sp.pending = [];
    sp.gen = (sp.gen || 0) + 1;
    sp.seq = (sp.seq || 0) + 1;
  };

  // `lines` is one string or a list of short pieces that are spoken back to back (each piece is cached on its own).
  // `section` = the aisle section these lines are about. Anything still waiting (or playing) about a DIFFERENT section is
  // stale the moment you move on, so it is dropped instead of being spoken late.
  const say = useCallback((lines, { keep = false, section = null } = {}) => {
    const parts = (Array.isArray(lines) ? lines : [lines]).map((x) => String(x || '').trim()).filter(Boolean);
    const text = parts.join(' ');
    setStatus(text);
    if (!voice || !parts.length) return;
    const sp = speechRef.current;
    if (sp.lastText === text && Date.now() - (sp.lastAt || 0) < 3000) return; // same line twice in a row: say it once
    sp.lastText = text;
    sp.lastAt = Date.now();
    sp.pending = sp.pending.filter((p) => p.keep && (!section || !p.section || p.section === section));
    if (sp.busy && section && sp.curSection && sp.curSection !== section) {
      // A line about the section you already left is still playing: cut it off.
      sp.seq = (sp.seq || 0) + 1;
      clearTimeout(sp.timer);
      sp.busy = false;
      stopSpeaking?.();
    }
    parts.forEach((part) => sp.pending.push({ text: part, keep, section }));
    if (!sp.busy) playNext.current();
  }, [voice]);

  // Keep the phone awake the whole trip (like Cook Mode): a locked screen stops Fern's voice, the mic and the music.
  useEffect(() => {
    if (!visible) { setVoiceErr(null); return undefined; }
    keepScreenOn('fern-shop');
    return () => letScreenSleep('fern-shop');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const intro = (sectionKey) => t('shopmode_section_intro', { section: nameOf(sectionKey), n: openIn(sectionKey) });
  // Sections that still have something to get (layout order), and "Produce, Deli and Dairy".
  const openSectionKeys = (pool = open) => sections.map((x) => x.key).filter((k) => pool.some((i) => i.sectionKey === k));
  const sectionList = (keys) => {
    const names = keys.map(nameOf).filter(Boolean);
    if (names.length < 2) return names.join('');
    return `${names.slice(0, -1).join(', ')} ${t('shopmode_and')} ${names[names.length - 1]}`;
  };
  const itemsIn = (key, pool = open) => pool.filter((i) => i.sectionKey === key).map((i) => i.text);
  // Go to a section: show it and say what is on the list there.
  const pickSection = (key) => {
    const here = itemsIn(key);
    if (!here.length) {
      const rest = openSectionKeys();
      say(rest.length ? t('shopmode_section_empty', { section: nameOf(key) || t('sale_list_other'), sections: sectionList(rest) }) : t(pickWit('shopmode_all_done', storeName), {}));
      return;
    }
    setFocusKey(key);
    setChoosing(null);
    setShowLeft(false);
    setSkipped((prev) => prev.filter((id) => !open.some((i) => i.sectionKey === key && (i.id === id || (i.ids || []).includes(id)))));
    if (!walkRef.current.includes(key)) walkRef.current = [...walkRef.current, key];
    nextAutoAtRef.current = Date.now() + AUTO_LOOK_NEW_SECTION_MS;
    say([intro(key), t('shopmode_section_need', { items: here.slice(0, 8).join(', ') })], { keep: true, section: key });
  };
  // What a spoken phrase names as a section, or null ("deli", "go to frozen", "take me to the bakery").
  const sectionFromSpeech = (low) => {
    const prefixed = PICK_PREFIX_RE.test(low);
    let s2 = low.replace(PICK_PREFIX_RE, '').replace(/^(?:the|el|la|los|las)\s+/i, '')
      .replace(/\s+(?:section|aisle|area|secci[oó]n|pasillo|please|por favor|first|next|now)$/i, '').trim();
    s2 = s2.replace(/\s+(?:section|aisle|secci[oó]n|pasillo)$/i, '').trim();
    for (const a of AISLES) {
      const names = [...(SECTION_ALIASES[a.key] || []), String(t(a.labelKey) || '').toLowerCase()];
      if (names.includes(s2)) return a.key;
    }
    return prefixed ? aisleKeyFromWords(s2) : null;
  };

  // Start fresh each time it opens, and read the first section.
  useEffect(() => {
    if (!visible) {
      // The order they walked becomes this store's layout for next time.
      if (walkRef.current.length >= 2) {
        const walked = walkRef.current;
        saveAisleOrder(storeName, [...walked, ...orderedAisles(aisleOrder).map((a) => a.key).filter((k) => !walked.includes(k))]);
      }
      walkRef.current = [];
      announced.current = false; setPicked(false); setSkipped([]); setFocusKey(null); setChoosing(null); setShowLeft(false); setStatus(''); setCelebrate(null); setShowRecap(false); setShowCoupons(false); resetSpeech(); stopSpeaking?.(); return;
    }
    if (!picked || announced.current || !current) return;
    announced.current = true;
    const startLine = t(storeName ? 'shopmode_start_store' : 'shopmode_start', { store: storeName, n: open.length });
    const secs = openSectionKeys();
    if (voice && secs.length > 1) {
      // Fern asks where to start; the shopper names a section.
      hfIntroRef.current = true;
      hfCamToldRef.current = glassesReadyRef.current;
      setChoosing('start');
      say([startLine, glassesReadyRef.current ? t('shopmode_hf_intro') : glassesAvailable ? t('shopmode_hf_intro_phone') : t('shopmode_hf_intro_plain'), t('shopmode_where_start', { sections: sectionList(secs) })], { keep: true });
      return;
    }
    say([startLine, intro(current.sectionKey)], { keep: true, section: current.sectionKey });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, current?.id, picked]);

  // Only left-behind items remain: bring them back around.
  useEffect(() => {
    if (!visible || !picked || current || !open.length) return;
    setSkipped([]);
    say(t('shopmode_skipped_back'), { keep: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, picked, current, open.length]);

  // "Read the list ahead of time": when it opens with voice on, fetch every line Fern is likely to say (opening, each
  // section intro, each item's "checked off", the countdown, section done) a few at a time, in the order they will be needed.
  const prefetched = useRef(false);
  useEffect(() => {
    if (!visible) { prefetched.current = false; lineCache.current = new Map(); return; }
    if (!picked || !voice || prefetched.current || !flat.length) return;
    prefetched.current = true;
    const lines = [];
    const add = (x) => { if (x && !lines.includes(x)) lines.push(x); };
    const first = open[0];
    add(t(storeName ? 'shopmode_start_store' : 'shopmode_start', { store: storeName, n: open.length }));
    if (first) add(t('shopmode_section_intro', { section: nameOf(first.sectionKey), n: openIn(first.sectionKey) }));
    sections.forEach((s, si) => {
      const n = s.items.filter((i) => !i.checked).length;
      if (!n) return;
      s.items.filter((i) => !i.checked).forEach((i) => add(t(pickWit('shopmode_checked', i.text), { item: i.text })));
      for (let k = 1; k < n; k += 1) add(t('shopmode_remaining', { n: k, section: s.name }));
      add(t(pickWit('shopmode_section_done', s.name), { section: s.name }));
      const nextSec = sections.slice(si + 1).find((x) => x.items.some((i) => !i.checked));
      if (nextSec) add(t('shopmode_section_intro', { section: nextSec.name, n: nextSec.items.filter((i) => !i.checked).length }));
    });
    add(t(pickWit('shopmode_all_done', storeName), {}));
    const queue = lines.slice(0, 60);
    let idx = 0;
    const worker = async () => {
      while (idx < queue.length && prefetched.current) {
        const text = queue[idx]; idx += 1;
        await getLine(text);
      }
    };
    worker(); worker(); worker();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, voice, picked, flat.length]);

  const gotRef = useRef({});
  const got = async (item, extra = []) => {
    // A double tap / double event on the same item must announce it once.
    const key = item.id;
    if (gotRef.current[key]) return;
    gotRef.current[key] = true;
    setTimeout(() => { delete gotRef.current[key]; }, 1500);
    const others = open.filter((i) => i.id !== item.id);
    const sameSection = others.filter((i) => i.sectionKey === item.sectionKey);
    const msg = [t(pickWit('shopmode_checked', item.text), { item: item.text }), ...extra];
    let sectionChange = false;
    let speakSection = item.sectionKey;
    if (sameSection.length) {
      msg.push(t('shopmode_remaining', { n: sameSection.length, section: nameOf(item.sectionKey) }));
    } else {
      const next = others.find((i) => !skipped.includes(i.id));
      const restKeys = openSectionKeys(others.filter((i) => !skipped.includes(i.id)));
      if (next && voice && hfActiveRef.current && restKeys.length > 1) {
        // Hands-free: the shopper chooses where to go next.
        celebrateSection(nameOf(item.sectionKey), '');
        msg.push(t(pickWit('shopmode_section_done', nameOf(item.sectionKey)), { section: nameOf(item.sectionKey) }), t('shopmode_where_next', { sections: sectionList(restKeys) }));
        setFocusKey(null);
        setChoosing('next');
        sectionChange = true;
        speakSection = null;
      } else if (next) {
        celebrateSection(nameOf(item.sectionKey), nameOf(next.sectionKey));
        const nextCount = others.filter((i) => i.sectionKey === next.sectionKey).length;
        msg.push(t(pickWit('shopmode_section_done', nameOf(item.sectionKey)), { section: nameOf(item.sectionKey) }), t('shopmode_section_intro', { section: nameOf(next.sectionKey), n: nextCount }));
        sectionChange = true;
        speakSection = next.sectionKey;
        nextAutoAtRef.current = Math.min(nextAutoAtRef.current || Infinity, Date.now() + AUTO_LOOK_NEW_SECTION_MS);
      } else if (others.length) {
        // Only skipped items are left: the effect above says "now back to the ones you skipped" once, after this line.
      } else {
        celebrateSection(nameOf(item.sectionKey), '');
        msg.push(t(pickWit('shopmode_all_done', storeName), {}));
      }
    }
    say(msg, { keep: sectionChange, section: speakSection });
    // Save last: the announcement/celebration above must show first, otherwise the next section's list flashes
    // on screen while the save finishes.
    await onSetChecked(item.ids || [item.id], true);
  };

  // Meta glasses (test build only): while shopping mode is open, a tap on the glasses (or the Look button) takes one
  // photo; Fern says what it is, checks it off if it is on the list, and says if it is on sale here.
  const [glasses, setGlasses] = useState(null); // null = not available; else { phase: 'starting'|'ready'|'failed'|'setup', note, tapsOn }
  const [lookBusy, setLookBusy] = useState(false);
  const lookSessionRef = useRef(null);
  const lookRef = useRef(() => {});
  const glassesAliveRef = useRef(false);
  const glassesRetryRef = useRef(null);
  const glassesTriesRef = useRef(0);
  const startGlassesRef = useRef(() => {});
  startGlassesRef.current = async (manual) => {
    if (!glassesAliveRef.current) return;
    if (glassesRetryRef.current) { clearTimeout(glassesRetryRef.current); glassesRetryRef.current = null; }
    if (manual) glassesTriesRef.current = 0;
    const old = lookSessionRef.current;
    lookSessionRef.current = null;
    if (old) { try { await old.stop(); } catch (e) { /* ignore */ } }
    setGlasses({ phase: 'starting', note: '' });
    const retryLater = (why) => {
      if (!glassesAliveRef.current) return;
      glassesTriesRef.current += 1;
      setGlasses({ phase: 'failed', note: why });
      // No automatic retries: each attempt to reach the glasses disturbed Fern's voice and the mic (field report 12-06).
      // A failed start just shows the bar's "Try again" button.
    };
    try {
      const st = await getGlassesStatus();
      if (!glassesAliveRef.current) return;
      if (st.registration !== 'registered') {
        // Not registered yet (or the status read wrong for a moment): show what it said and check a few more times.
        glassesTriesRef.current += 1;
        setGlasses({ phase: 'setup', needCamera: false, note: `${st.registration || '?'}` });
        return;
      }
      // The camera check answers "denied" whenever the check itself fails (glasses asleep for a moment), even when the
      // camera is allowed, so never stop on it: just start the camera, and only ask for permission if that is refused.
      const sess = await startLookSession({
        onTap: () => lookRef.current(),
        onStatus: (x) => { if (glassesAliveRef.current) setGlasses((g) => (g && g.phase === 'starting' ? { ...g, note: x } : g)); },
        onLost: (why) => { const s0 = lookSessionRef.current; lookSessionRef.current = null; if (s0) s0.stop(); retryLater(why); },
      });
      if (!glassesAliveRef.current) { sess.stop(); return; }
      lookSessionRef.current = sess;
      glassesTriesRef.current = 0;
      setGlasses({ phase: 'ready', tapsOn: sess.tapsOn });
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/permission|unauthori[sz]ed|not allowed|denied/i.test(msg)) {
        setGlasses({ phase: 'setup', needCamera: true, note: msg.slice(0, 120) });
        return;
      }
      retryLater(msg);
    }
  };
  useEffect(() => {
    if (!glassesAvailable || !visible || !picked) return undefined;
    glassesAliveRef.current = true;
    glassesTriesRef.current = 0;
    startGlassesRef.current(false);
    return () => {
      glassesAliveRef.current = false;
      if (glassesRetryRef.current) { clearTimeout(glassesRetryRef.current); glassesRetryRef.current = null; }
      const sess = lookSessionRef.current;
      lookSessionRef.current = null;
      if (sess) sess.stop();
      purgeLookPhotos(); // trip over: no glasses photo stays on the phone
      setGlasses(null);
    };
  }, [visible, picked]);

  lookRef.current = async (opts = {}) => {
    const auto = Boolean(opts && opts.auto);
    if (lookBusy || lookBusyRef.current) return;
    if (!lookSessionRef.current) { if (!auto) startGlassesRef.current(true); return; }
    lookBusyRef.current = true;
    lastLookAtRef.current = Date.now();
    nextAutoAtRef.current = Date.now() + AUTO_LOOK_EVERY_MS;
    setLookBusy(true);
    if (!auto) setStatus(t('glasses_looking'));
    try {
      const imageData = await captureLook();
      const listForAi = open.map((i) => ({ id: i.id, text: i.text, section: nameOf(i.sectionKey) }));
      const r = await lookAtItem({ imageData, list: listForAi, deals, store: storeName, locale });
      const findOpen = (id) => (id ? open.find((i) => String(i.id) === String(id) || (i.ids || []).map(String).includes(String(id))) : null);
      if (auto) {
        // Auto-look: speak only when she spots list items she has not pointed out yet; never checks anything off.
        const fresh = r.kind === 'scene'
          ? (r.spots || []).filter((x) => { const it = findOpen(x && x.listId); return it && !spokenSpotsRef.current.has(String(it.id)); })
          : [];
        if (!fresh.length) {
          // Frank's call: always say she looked, even when nothing on the list is in view.
          const none = t(pickWit('shopmode_auto_none', String(autoCountRef.current)), {});
          setStatus(none);
          say(none);
          return;
        }
        fresh.forEach((x) => { const it = findOpen(x.listId); if (it) spokenSpotsRef.current.add(String(it.id)); });
        const first = findOpen(fresh[0].listId);
        if (first && (!current || first.sectionKey !== current.sectionKey)) setFocusKey(first.sectionKey);
        const line = fresh.length === 1 && fresh[0].where
          ? t('shopmode_auto_spot', { item: findOpen(fresh[0].listId)?.text || fresh[0].text || '', where: fresh[0].where })
          : (r.say || '');
        if (line) { setStatus(line); say(line); }
        return;
      }
      if (r.kind === 'scene') {
        (r.spots || []).forEach((x) => { const it = findOpen(x && x.listId); if (it) spokenSpotsRef.current.add(String(it.id)); });
        // A whole section in view: Fern says where the list items are; nothing is checked off. The screen jumps to
        // the section the photo shows (most of the list items she saw or expects there), so screen and voice match.
        const votes = {};
        [...(r.spots || []), ...(r.missing || [])].forEach((x) => {
          const it = findOpen(x && x.listId);
          if (it) votes[it.sectionKey] = (votes[it.sectionKey] || 0) + 1;
        });
        const seenKey = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
        if (seenKey) setFocusKey(seenKey);
        const line = r.say || t('glasses_unsure');
        setStatus(line);
        say(line);
        return;
      }
      const dealLine = r.deal && r.deal.price ? t('glasses_on_sale', { price: r.deal.price }) : '';
      const hit = findOpen(r.listId);
      if (hit) {
        if (current && hit.sectionKey !== current.sectionKey) setFocusKey(hit.sectionKey);
        await got(hit, dealLine ? [dealLine] : []);
      } else {
        say(r.say || t('glasses_unsure'));
      }
    } catch (e) {
      if (!auto) {
        say(t('glasses_failed'));
        setStatus(`${t('glasses_failed')} (${String((e && e.message) || e).slice(0, 80)})`);
      }
    } finally {
      lookBusyRef.current = false;
      setLookBusy(false);
    }
  };

  const tapRow = (item) => {
    nextAutoAtRef.current = Math.max(nextAutoAtRef.current || 0, Date.now() + AUTO_LOOK_EVERY_MS);
    if (item.checked) { onSetChecked(item.ids || [item.id], false); return; }
    got(flat.find((f) => f.id === item.id) || { ...item, sectionKey: aisleFor(item.text).key });
  };

  // "Can't find it": Fern suggests a substitute. With the glasses camera on she looks at the shelf first and picks one
  // that is really there; without it she names what to look for. "Got it" afterwards checks off the original item.
  const pendingSubRef = useRef(null);
  const [subBusyId, setSubBusyId] = useState(null);
  const [subCard, setSubCard] = useState(null); // { forText, pick, where, reason, avoid, tweaks: [{ tip, buy, added }] }
  // Looser match for "can't find X": any shared word with an open item's name or its recipe.
  const looseItem = (phrase) => {
    const want = keyWords(phrase);
    if (!want.length) return null;
    let best = null;
    open.forEach((it) => {
      const name = keyWords(it.text);
      const rec = keyWords(it.recipe);
      const s1 = want.filter((w) => name.includes(w)).length;
      const s2 = want.filter((w) => rec.includes(w)).length;
      const score = s1 * 3 + s2;
      if (score && (!best || score > best.score)) best = { it, score, s1 };
    });
    return best && best.s1 ? best.it : null;
  };

  const askSubstitute = async (item0, opts = {}) => {
    let item = item0;
    if (!item || subBusyId) return;
    nextAutoAtRef.current = Math.max(nextAutoAtRef.current || 0, Date.now() + AUTO_LOOK_EVERY_MS);
    setSubBusyId(item.id);
    const useCam = Boolean(lookSessionRef.current) && !lookBusyRef.current;
    say(useCam ? t('shopmode_sub_looking', { item: item.text }) : t('shopmode_sub_thinking', { item: item.text }));
    if (useCam) { lookBusyRef.current = true; setLookBusy(true); lastLookAtRef.current = Date.now(); }
    try {
      let imageData = '';
      if (useCam) { try { imageData = await captureLook(); } catch (e) { imageData = ''; } }
      const recipe = item.recipe && !/^(manual add|fern starter|fern suggestion|coupon deal)$/i.test(String(item.recipe).trim()) ? String(item.recipe) : '';
      const listForGuess = opts.guess ? open.slice(0, 60).map((i) => ({ id: i.id, text: i.text, recipe: i.recipe || '' })) : [];
      const r = await lookAtItem({ imageData, list: [], deals: [], store: storeName, locale, substituteFor: { text: item.text, recipe, list: listForGuess } });
      // Fern recognised which list item they meant: tie the answer (and "got it") to that item.
      const meant = r && r.listId ? open.find((i) => String(i.id) === String(r.listId)) : null;
      if (meant) item = meant;
      const line = r && r.say ? r.say : t('shopmode_sub_none', { item: item.text });
      pendingSubRef.current = { id: item.id, at: Date.now(), pick: (r && r.pick) || '' };
      if (r && (r.pick || r.reason || (r.tweaks || []).length)) {
        setSubCard({ itemId: item.id, forText: item.text, recipe: meant && meant.recipe && !/^(manual add|fern starter|fern suggestion|coupon deal)$/i.test(String(meant.recipe).trim()) ? String(meant.recipe) : recipe, pick: r.pick || '', where: r.where || '', reason: r.reason || '', avoid: r.avoid || '', tweaks: (r.tweaks || []).map((x) => ({ ...x, added: false })) });
      }
      say(line);
    } catch (e) {
      say(t('shopmode_sub_failed'));
      setStatus(`${t('shopmode_sub_failed')} (${String((e && e.message) || e).slice(0, 80)})`);
    } finally {
      if (useCam) { lookBusyRef.current = false; setLookBusy(false); }
      setSubBusyId(null);
    }
  };

  const addTweakItem = async (idx) => {
    const c = subCard;
    const tw = c && c.tweaks[idx];
    if (!tw || !tw.buy || tw.added || !onAddItem) return;
    setSubCard((cc) => (cc ? { ...cc, tweaks: cc.tweaks.map((x, i) => (i === idx ? { ...x, added: true } : x)) } : cc));
    try { await onAddItem(tw.buy, c.recipe || ''); } catch (e) { /* the list screen shows sync problems */ }
  };
  const takeSub = async () => {
    const c = subCard;
    setSubCard(null);
    pendingSubRef.current = null;
    const it = c && open.find((i) => i.id === c.itemId);
    if (it) await got(it);
  };

  const laterOpen = current ? open.some((i) => i.sectionKey !== current.sectionKey && !skipped.includes(i.id)) : false;

  const moveOn = () => {
    if (!current) return;
    const key = current.sectionKey;
    const left = open.filter((i) => i.sectionKey === key);
    const next = open.find((i) => i.sectionKey !== key && !skipped.includes(i.id));
    const go = () => {
      setSkipped((prev) => [...prev, ...left.map((i) => i.id)]);
      setFocusKey(null);
      if (next) say([t('shopmode_moving', { section: nameOf(next.sectionKey) }), intro(next.sectionKey)], { keep: true, section: next.sectionKey });
    };
    Alert.alert(
      t('shopmode_move_title'),
      t('shopmode_move_body', { n: left.length, section: nameOf(key) }),
      [
        { text: t('cancel_btn'), style: 'cancel' },
        { text: t('shopmode_move_yes'), onPress: go },
      ]
    );
  };

  const currentSection = current ? sectionOf(current.sectionKey) : null;
  const allDone = flat.length > 0 && !open.length;
  const bought = sections.map((s) => ({ ...s, items: s.items.filter((i) => i.checked) })).filter((s) => s.items.length);
  const boughtCount = bought.reduce((n, s) => n + s.items.reduce((m, i) => m + (i.ids ? i.ids.length : 1), 0), 0);
  const recapOn = showRecap || (allDone && !celebrate);

  // Finish (tap or voice) tells the rest of the household what was bought and what was not found. Once per open.
  const finishSentRef = useRef(false);
  useEffect(() => { if (visible) finishSentRef.current = false; }, [visible]);
  const sendFinished = () => {
    if (finishSentRef.current || boughtCount === 0) return;
    finishSentRef.current = true;
    notifyListDone({
      token: user?.token, store: storeName, count: flat.length,
      bought: flat.filter((i) => i.checked).map((i) => i.text),
      missed: open.map((i) => i.text),
      final: true,
    });
  };

  // Finish: with things checked off, show the recap + coupons first; the second tap closes.
  // "You still need X, Y. Want to keep shopping?"
  const missedLine = () => t('shopmode_missed_ask', {
    n: open.length,
    items: open.slice(0, 5).map((i) => i.text).join(', ') + (open.length > 5 ? '…' : ''),
  });
  // Back from the recap to the first section that still has something to get.
  const keepShopping = () => {
    setShowRecap(false);
    const keys = openSectionKeys();
    if (keys.length) pickSection(keys[0]);
  };
  const finish = () => {
    if (showCoupons) { setShowCoupons(false); return; }
    sendFinished();
    if (!recapOn && boughtCount > 0) {
      resetSpeech(); stopSpeaking?.(); setShowRecap(true);
      if (open.length) say(missedLine());
      return;
    }
    onClose();
  };

  const choose = (withFern) => { onPickVoice?.(withFern); setPicked(true); };

  // ---- Shopping music after a long quiet stretch (Shop with Fern only) ----
  const [shopMusic, setShopMusic] = useState('jazz');
  const [musicOn, setMusicOn] = useState(false);
  const musicPlayerRef = useRef(null);
  const lastNoiseRef = useRef(Date.now());
  useEffect(() => {
    AsyncStorage.getItem(SHOP_MUSIC_KEY).then((v) => { if (SHOP_MUSIC_ORDER.includes(v)) setShopMusic(v); }).catch(() => {});
  }, []);
  const stopMusic = () => {
    const pl = musicPlayerRef.current;
    musicPlayerRef.current = null;
    if (pl) { try { pl.pause(); } catch (e) { /* ignore */ } try { pl.remove(); } catch (e) { /* ignore */ } }
    setMusicOn(false);
  };
  // Fern starts a line: turn the music down at once (it keeps playing, so it never has to load again).
  musicStopRef.current = () => {
    lastNoiseRef.current = Date.now();
    const pl = musicPlayerRef.current;
    if (pl) { try { pl.volume = MUSIC_DUCKED; } catch (e) { /* ignore */ } }
  };
  const [musicPick, setMusicPick] = useState(false);
  const pickMusic = (next) => {
    setMusicPick(false);
    if (next === shopMusic) return;
    setShopMusic(next);
    AsyncStorage.setItem(SHOP_MUSIC_KEY, next).catch(() => {});
    stopMusic();
  };
  const musicAllowed = Boolean(visible && picked && voice && shopMusic !== 'off' && !recapOn && !showCoupons && !celebrate);
  useEffect(() => {
    if (!musicAllowed) { stopMusic(); return undefined; }
    // Music plays the whole trip: it starts a few seconds in, turns down while Fern talks and comes straight back after.
    const startAt = Date.now() + 3000;
    const iv = setInterval(() => {
      const sp = speechRef.current;
      const quietNow = !sp.busy && !lookBusyRef.current;
      const pl0 = musicPlayerRef.current;
      if (pl0) {
        const want = quietNow ? MUSIC_FULL : MUSIC_DUCKED;
        try { if (Math.abs((pl0.volume || 0) - want) > 0.01) pl0.volume = want; } catch (e) { /* ignore */ }
        // iOS pauses the music whenever the mic switches the phone's audio on or off; start it again.
        try { if (pl0.isLoaded && pl0.playing === false) pl0.play(); } catch (e) { /* ignore */ }
        return;
      }
      if (Date.now() < startAt) return;
      try {
        const pl = createAudioPlayer({ uri: SHOP_MUSIC_BASE + shopMusic + '.mp3' });
        pl.loop = true;
        pl.volume = quietNow ? MUSIC_FULL : MUSIC_DUCKED;
        musicPlayerRef.current = pl;
        pl.play();
        setMusicOn(true);
      } catch (e) { /* music is a nicety */ }
    }, 400);
    return () => { clearInterval(iv); stopMusic(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [musicAllowed, shopMusic]);

  // ---- Hands-free with the glasses ----
  // Voice commands work on the glasses test build even while the glasses camera is not connected (the phone's mic listens).
  const glassesReady = Boolean(glasses && glasses.phase === 'ready');
  const hfActive = Boolean(visible && picked && voice && hfOn && (!recapOn || open.length > 0) && !showCoupons);
  const hfActiveRef = useRef(false);
  const glassesReadyRef = useRef(false);
  glassesReadyRef.current = glassesReady;
  const hfCamToldRef = useRef(false);
  // The glasses camera came on after the voice intro: say so once.
  useEffect(() => {
    if (!glassesReady || !hfActive || !hfIntroRef.current || hfCamToldRef.current) return;
    hfCamToldRef.current = true;
    say(t('shopmode_hf_cam_on'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glassesReady, hfActive]);
  hfActiveRef.current = hfActive;
  const hfLoopRef = useRef(0);
  const hfIntroRef = useRef(false);

  const listenOnce = async () => {
    const heard = new Promise((resolve) => {
      hfWaitRef.current = resolve;
      setTimeout(() => { if (hfWaitRef.current === resolve) { hfWaitRef.current = null; resolve({ text: '' }); } }, 40000);
    });
    micStateRef.current = 'starting';
    const startedAt = Date.now();
    try { await hfMicRef.current.start(); } catch (e) { /* the wait above answers */ }
    // Fern began a line while the mic was still starting: turning the mic on now would cut into her voice.
    if (speechRef.current.busy || (speechRef.current.lastPlayAt || 0) >= startedAt) {
      try { await hfMicRef.current.stop(); } catch (e) { /* ignore */ }
      micStateRef.current = 'idle';
      if (hfWaitRef.current) hfResolve({ text: '', cancelled: true });
      return { text: '', cancelled: true };
    }
    micStateRef.current = 'on';
    const r = await heard;
    try { await hfMicRef.current.stop(); } catch (e) { /* ignore */ }
    micStateRef.current = 'idle';
    return r;
  };
  // Fern is about to speak: drop whatever is being recorded.
  haltMicRef.current = () => {
    if (!hfWaitRef.current) return;
    hfResolve({ text: '', cancelled: true });
    hfMicRef.current.stop().catch(() => {}).finally(() => { micStateRef.current = 'idle'; });
  };

  // "passion fruit" vs "Passionfruit", "olive oil" vs "oliveoil": compare with spaces and plural s removed.
  const squash = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9áéíóúñü]/g, '');
  const squashItem = (x) => squash(String(x || '').replace(/\s*\(.*?\)\s*/g, ' ')).replace(/(es|s)$/, '');
  const joinedHits = (phrase, pool) => {
    const said = squash(phrase);
    if (said.length < 4) return [];
    return pool.filter((it) => { const k = squashItem(it.text); return k.length >= 4 && said.includes(k); });
  };

  // One or more list items from what was said ("milk", "milk and eggs"); best word match, current section first.
  const findItems = (phrase, pool) => {
    const parts = String(phrase || '').split(/\s*(?:,|\band\b|\by\b|&)\s*/i).map((x) => x.trim()).filter(Boolean);
    const out = [];
    parts.forEach((part) => {
      const want = keyWords(part);
      if (!want.length) return;
      let best = null;
      pool.forEach((it) => {
        if (out.includes(it)) return;
        const have = keyWords(it.text);
        const shared = want.filter((w) => have.some((h) => h === w || (h.length > 4 && w.length > 4 && (h.startsWith(w) || w.startsWith(h))))).length;
        if (!shared) return;
        const full = shared === want.length || shared === have.length;
        const score = shared * 10 + (full ? 5 : 0) + (current && it.sectionKey === current.sectionKey ? 1 : 0);
        if (!best || score > best.score) best = { it, score, full };
      });
      if (best && best.full) { out.push(best.it); return; }
      const j = joinedHits(part, pool).find((it) => !out.includes(it));
      if (j) out.push(j); else out.push({ missing: part });
    });
    return out;
  };

  const goNextSection = () => {
    if (!current) return;
    const key = current.sectionKey;
    const left = open.filter((i) => i.sectionKey === key);
    const next = open.find((i) => i.sectionKey !== key && !skipped.includes(i.id));
    if (!next) { say(t('shopmode_hf_no_next')); return; }
    setSkipped((prev) => [...prev, ...left.map((i) => i.id)]);
    setFocusKey(null);
    const restKeys = openSectionKeys(open.filter((i) => i.sectionKey !== key && !skipped.includes(i.id)));
    if (restKeys.length > 1) { setChoosing('next'); say(t('shopmode_where_next', { sections: sectionList(restKeys) }), { keep: true }); return; }
    nextAutoAtRef.current = Date.now() + AUTO_LOOK_NEW_SECTION_MS;
    say([t('shopmode_moving', { section: nameOf(next.sectionKey) }), intro(next.sectionKey)], { keep: true, section: next.sectionKey });
  };

  const handleHeardRef = useRef(async () => {});
  handleHeardRef.current = async (raw) => {
    const text = String(raw || '').trim().replace(/[.!?]+$/, '');
    if (!text) return;
    const low = text.toLowerCase().replace(/^(hey |ok |okay )?(fern|vern|firn)[,\s]*/i, '');
    if (STOP_RE.test(low)) { setHfOn(false); say(t('shopmode_hf_off')); return; }
    // On the recap with things still to get: "yes" / "keep shopping" goes back to the list.
    if (recapOn && !showCoupons && open.length && KEEP_RE.test(low)) { keepShopping(); return; }
    // After a substitute suggestion: "got it" / "yes" checks off the item it replaces.
    const ps = pendingSubRef.current;
    if (ps && Date.now() - ps.at < 180000 && YES_TAKE_RE.test(low)) {
      pendingSubRef.current = null;
      setSubCard(null);
      const it = open.find((i) => i.id === ps.id);
      if (it) { await got(it); return; }
    }
    const cm = low.match(CANT_RE);
    if (cm || CANT_BARE_RE.test(low)) {
      const phrase = cm ? (cm.slice(1).find(Boolean) || '') : '';
      const hit = phrase ? (findItems(phrase, open).find((h) => !h.missing) || looseItem(phrase)) : null;
      const target = hit || (!phrase || CANT_BARE_RE.test(low) ? current : null);
      if (target) { await askSubstitute(target); return; }
      // No word match ("Thai sauce" for "Red curry paste"): Fern works out which list item they mean.
      if (phrase) { await askSubstitute({ id: `x-${phrase}`, text: phrase, recipe: '' }, { guess: true }); return; }
    }
    if (AMIDONE_RE.test(low)) {
      if (!open.length) { say(t(pickWit('shopmode_all_done', storeName), {})); setShowRecap(true); return; }
      setChoosing(null);
      setShowLeft(true);
      const keys = openSectionKeys();
      const parts = keys.map((k) => `${nameOf(k)}: ${itemsIn(k).slice(0, 5).join(', ')}`);
      say([t('shopmode_not_done', { n: open.length }), ...parts, t('shopmode_say_section')], { keep: true });
      return;
    }
    const mv = low.match(MOVE_RE);
    if (mv) {
      const key = aisleKeyFromWords(mv[1]);
      const tail = mv[2] || '';
      const where = /^(after|despu[eé]s)/i.test(tail) ? 'after' : /^(before|antes)/i.test(tail) ? 'before' : /(last|end|back|bottom|final)/i.test(tail) ? 'last' : 'first';
      const other = (where === 'after' || where === 'before') ? aisleKeyFromWords(mv[3] || '') : null;
      if (key) {
        const keys = moveAisle(aisleOrder, key, where, other);
        setAisleOrder(keys);
        saveAisleOrder(storeName, keys);
        const n = keys.indexOf(key) + 1;
        const pos = n === 1 ? t('aisle_order_pos_first') : n === keys.length || (keys[n] === 'other' && n === keys.length - 1) ? t('aisle_order_pos_last') : t('aisle_order_pos_n', { n });
        const label = t((AISLES.find((a) => a.key === key) || {}).labelKey || 'sale_list_other');
        const shortStore = String(storeName || '').split(/ - |#/)[0].trim();
        say(shortStore ? t('aisle_order_moved', { section: label, pos, store: shortStore }) : t('aisle_order_moved_any', { section: label, pos }));
        return;
      }
    }
    if (FINISH_RE.test(low)) {
      resetSpeech(); stopSpeaking?.();
      if (boughtCount > 0) { sendFinished(); setShowRecap(true); say(open.length ? missedLine() : t('shopmode_hf_finish')); }
      else say(t('shopmode_hf_finish_none'));
      return;
    }
    const un = low.match(UNCHECK_RE);
    if (un) {
      const done = flat.filter((i) => i.checked);
      const hits = findItems(un[1], done);
      for (const h of hits) {
        if (h.missing) say(t('shopmode_hf_notfound', { item: h.missing }));
        else { await onSetChecked(h.ids || [h.id], false); say(t('shopmode_hf_unchecked', { item: h.text })); }
      }
      return;
    }
    const g = low.match(GOT_RE) || low.match(GOT_TAIL_RE);
    if (g) {
      const hits = findItems(g[1], open);
      for (const h of hits) {
        if (h.missing) say(t('shopmode_hf_notfound', { item: h.missing }));
        else await got(h);
      }
      return;
    }
    if (NEXT_RE.test(low)) { goNextSection(); return; }
    if (LEFT_RE.test(low)) {
      const here = current ? open.filter((i) => i.sectionKey === current.sectionKey) : open;
      if (!here.length) { say(t('shopmode_all_done')); return; }
      say(t('shopmode_hf_left', { section: current ? nameOf(current.sectionKey) : '', items: here.slice(0, 6).map((i) => i.text).join(', ') }));
      return;
    }
    {
      const secKey = sectionFromSpeech(low);
      if (secKey) { pickSection(secKey); return; }
    }
    if (LOOK_RE.test(low)) {
      if (!lookSessionRef.current) { say(t('shopmode_hf_no_camera')); startGlassesRef.current(true); return; }
      await lookRef.current(); return;
    }
    // A bare item name ("milk") that is on the list counts as "got milk".
    const bare = findItems(low, open).filter((h) => !h.missing);
    if (bare.length && keyWords(low).length <= 4) { for (const h of bare) await got(h); return; }
    // Last try: a list item's full name anywhere in what was said ("I picked up the passion fruit").
    const joined = joinedHits(low, open);
    if (joined.length === 1) { await got(joined[0]); return; }
    say(t('shopmode_hf_unknown'));
  };

  const runHfLoop = async () => {
    const run = ++hfLoopRef.current;
    let errs = 0;
    setHfErr('');
    while (hfActiveRef.current && hfLoopRef.current === run) {
      // Wait until Fern has finished talking and no photo is being read.
      while ((speechRef.current.busy || lookBusyRef.current) && hfActiveRef.current && hfLoopRef.current === run) await sleep(250);
      if (!hfActiveRef.current || hfLoopRef.current !== run) break;
      // Wait for a real pause: a short gap between two of Fern's lines must not open the mic.
      await sleep(900);
      if (speechRef.current.busy || speechRef.current.pending.length) continue;
      const startedAt = Date.now();
      setHfState('listen');
      const r = await listenOnce();
      if (!hfActiveRef.current || hfLoopRef.current !== run) break;
      if (r.cancelled || (speechRef.current.lastPlayAt || 0) >= startedAt) continue; // Fern spoke over it
      if (r.err) {
        errs += 1;
        if (errs >= 3) { setHfErr(r.err); setHfOn(false); break; }
        await sleep(800);
        continue;
      }
      errs = 0;
      if (!r.text) continue;
      setHfHeard(r.text);
      lastNoiseRef.current = Date.now();
      // The person is talking to Fern: hold auto-look off for a minute (they are already getting help).
      nextAutoAtRef.current = Math.max(nextAutoAtRef.current || 0, Date.now() + AUTO_LOOK_EVERY_MS);
      try { await handleHeardRef.current(r.text); } catch (e) { /* keep listening */ }
    }
    if (hfLoopRef.current === run) setHfState('idle');
  };
  const runHfLoopRef = useRef(runHfLoop);
  runHfLoopRef.current = runHfLoop;

  // ---- Auto-look ----
  const [autoLook, setAutoLook] = useState(true);
  useEffect(() => {
    AsyncStorage.getItem(AUTO_LOOK_KEY).then((v) => { if (v === 'off') setAutoLook(false); }).catch(() => {});
  }, []);
  const toggleAutoLook = () => {
    const next = !autoLook;
    setAutoLook(next);
    AsyncStorage.setItem(AUTO_LOOK_KEY, next ? 'on' : 'off').catch(() => {});
    if (next) nextAutoAtRef.current = Date.now() + 3000;
  };
  const autoCountRef = useRef(0);
  const autoActive = Boolean(visible && picked && voice && autoLook && glasses && glasses.phase === 'ready' && !recapOn && !showCoupons && !celebrate && open.length > 0);
  useEffect(() => {
    if (!autoActive) return undefined;
    if (!nextAutoAtRef.current || nextAutoAtRef.current < Date.now()) nextAutoAtRef.current = Date.now() + 15000;
    const iv = setInterval(() => {
      if (lookBusyRef.current || speechRef.current.busy) return;
      if (autoCountRef.current >= AUTO_LOOK_MAX) return;
      if (Date.now() < (nextAutoAtRef.current || 0)) return;
      autoCountRef.current += 1;
      lookRef.current({ auto: true });
    }, 3000);
    return () => clearInterval(iv);
  }, [autoActive]);
  useEffect(() => {
    if (!visible) { autoCountRef.current = 0; spokenSpotsRef.current = new Set(); nextAutoAtRef.current = 0; }
  }, [visible]);

  useEffect(() => {
    if (!visible) { hfIntroRef.current = false; hfCamToldRef.current = false; setHfOn(true); setHfHeard(''); setHfErr(''); }
  }, [visible]);
  useEffect(() => {
    if (!hfActive) {
      hfLoopRef.current += 1;
      hfResolve({ text: '', cancelled: true });
      hfMicRef.current.stop().catch(() => {});
      setHfState('idle');
      return undefined;
    }
    if (!hfIntroRef.current) {
      hfIntroRef.current = true;
      hfCamToldRef.current = glassesReadyRef.current;
      say(glassesReadyRef.current ? t('shopmode_hf_intro') : glassesAvailable ? t('shopmode_hf_intro_phone') : t('shopmode_hf_intro_plain'), { keep: true });
    }
    runHfLoopRef.current();
    return () => {
      hfLoopRef.current += 1;
      hfResolve({ text: '', cancelled: true });
      hfMicRef.current.stop().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hfActive]);

  if (visible && !picked && !showCoupons) {
    return (
      <Modal visible animationType="slide" onRequestClose={onClose}>
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.title}>{`🌿 ${t('shopmode_title')}`}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={styles.close}>{t('shopmode_close')}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.choiceWrap}>
            <Text style={styles.choiceTitle}>{t('shopmode_choice_title')}</Text>
            <TouchableOpacity style={styles.choiceBtn} activeOpacity={0.85} onPress={() => choose(false)}>
              <Text style={styles.choiceBtnText}>{`🛒 ${t('shopmode_choice_own')}`}</Text>
              <Text style={styles.choiceBtnSub}>{t('shopmode_choice_own_sub')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.choiceBtn, styles.choiceBtnFern]} activeOpacity={0.85} onPress={() => choose(true)}>
              <Text style={[styles.choiceBtnText, { color: '#fff' }]}>{`🌿 ${t('shopmode_choice_fern')}`}</Text>
              <Text style={[styles.choiceBtnSub, { color: '#E8F0E4' }]}>{t('shopmode_choice_fern_sub')}</Text>
            </TouchableOpacity>
            {beforeCoupons.length ? (
              <View style={{ marginTop: 22 }}>
                <Text style={styles.sectionHeader}>{`🎟 ${t('shopmode_before_title')}`}</Text>
                <Text style={styles.status}>{t('shopmode_before_sub', { n: beforeCoupons.length })}</Text>
                <TouchableOpacity testID="shopmode-before-coupons" style={styles.nextBtn} activeOpacity={0.85} onPress={() => setShowCoupons(true)}>
                  <Text style={styles.nextBtnText}>{t('shopmode_open_coupons', { n: beforeCoupons.length })}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>
    );
  }

  return (
    <Modal visible={Boolean(visible)} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.container, pBg, paper ? paper.frame : null]}>
        <View style={[styles.header, pLine]}>
          <Text style={[styles.title, pHead, paper ? { fontFamily: paper.font } : null]}>{`${paper && paper.icon ? paper.icon : '🌿'} ${t('shopmode_title')}`}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            {voice ? (
              <TouchableOpacity onPress={() => setMusicPick((v) => !v)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={styles.musicChip}>
                <Text style={styles.musicChipText}>{`${shopMusic === 'off' ? '🔇' : stationEmoji(shopMusic)} ${t('cook_music_' + shopMusic)}`}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={finish} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={styles.close}>{t(!picked && showCoupons ? 'shopmode_back' : 'shopmode_close')}</Text>
            </TouchableOpacity>
          </View>
        </View>
        {voice && musicPick ? (
          <MusicStationPicker value={shopMusic} onPick={pickMusic} onClose={() => setMusicPick(false)} />
        ) : null}

        {glasses && !celebrate && !recapOn && !showCoupons ? (
          glasses.phase === 'ready' ? (
            <View style={styles.glassesBar}>
              <View style={{ flex: 1 }}>
                <Text style={styles.glassesText}>{voice ? t('shopmode_hf_bar') : (glasses.tapsOn ? t('glasses_bar_tap') : t('glasses_bar_phone'))}</Text>
                {voice ? (
                  <TouchableOpacity onPress={() => { setHfErr(''); setHfOn((v) => !v); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={styles.hfChip}>
                      {hfOn ? (hfState === 'listen' ? `🎙 ${t('shopmode_hf_listening')}` : `🎙 ${t('shopmode_hf_waiting')}`) : `🔇 ${t('shopmode_hf_mic_off')}`}
                      {hfOn && hfHeard ? `  ·  “${hfHeard.slice(0, 40)}”` : ''}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {voice ? (
                  <TouchableOpacity onPress={toggleAutoLook} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={styles.hfChip}>{autoLook ? `👀 ${t('shopmode_auto_on')}` : `👀 ${t('shopmode_auto_off')}`}</Text>
                  </TouchableOpacity>
                ) : null}
                {hfErr ? <Text style={styles.hfErr}>{t('shopmode_hf_mic_err', { err: hfErr.slice(0, 80) })}</Text> : null}
              </View>
              <TouchableOpacity style={styles.glassesBtn} activeOpacity={0.85} disabled={lookBusy} onPress={() => lookRef.current()}>
                {lookBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.glassesBtnText}>{`👓 ${t('glasses_look_btn')}`}</Text>}
              </TouchableOpacity>
            </View>
          ) : glasses.phase === 'setup' ? (
            <View style={styles.glassesBar}>
              <Text style={styles.glassesText}>{`${t('glasses_setup_hint')}${glasses.note ? ` (${glasses.note})` : ''}`}</Text>
              <TouchableOpacity
                onPress={async () => {
                  if (glasses.needCamera) {
                    try { await allowGlassesCamera(); } catch (e) { /* the check below shows the result */ }
                  }
                  startGlassesRef.current(true);
                }}
                style={styles.glassesBtn}
              >
                <Text style={styles.glassesBtnText}>{glasses.needCamera ? t('glasses_allow_camera') : t('glasses_retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.glassesBar}>
              {glasses.phase === 'starting' ? <ActivityIndicator color="#3F6845" /> : null}
              <Text style={styles.glassesText}>
                {glasses.phase === 'starting' ? t('glasses_starting') : t('glasses_lost')}
                {glasses.note ? ` (${String(glasses.note).slice(0, 220)})` : ''}
              </Text>
              {glasses.phase === 'failed' ? (
                <TouchableOpacity style={styles.glassesBtn} activeOpacity={0.85} onPress={() => startGlassesRef.current(true)}>
                  <Text style={styles.glassesBtnText}>{t('glasses_retry')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )
        ) : null}
        {voice && !glassesReady && !celebrate && !recapOn && !showCoupons ? (
          <View style={styles.glassesBar}>
            <View style={{ flex: 1 }}>
              <Text style={styles.glassesText}>{t('shopmode_hf_bar_phone')}</Text>
              <TouchableOpacity onPress={() => { setHfErr(''); setHfOn((v) => !v); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.hfChip}>
                  {hfOn ? (hfState === 'listen' ? `🎙 ${t('shopmode_hf_listening')}` : `🎙 ${t('shopmode_hf_waiting')}`) : `🔇 ${t('shopmode_hf_mic_off')}`}
                  {hfOn && hfHeard ? `  ·  “${hfHeard.slice(0, 40)}”` : ''}
                </Text>
              </TouchableOpacity>
              {hfErr ? <Text style={styles.hfErr}>{t('shopmode_hf_mic_err', { err: hfErr.slice(0, 80) })}</Text> : null}
            </View>
          </View>
        ) : null}

        <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {celebrate ? (
            <View style={styles.celebrate}>
              <Text style={styles.celebrateEmoji}>🎉</Text>
              <Text style={styles.celebrateTitle}>{t('shopmode_celebrate', { section: celebrate.section })}</Text>
              {celebrate.next ? <Text style={styles.celebrateSub}>{t('shopmode_next_up', { section: celebrate.next })}</Text> : null}
            </View>
          ) : showCoupons ? (
            <View>
              <Text style={styles.sectionHeader}>{`🎟 ${t('shopmode_register_title')}`}</Text>
              <Text style={styles.status}>{t('shopmode_coupons_hint')}</Text>
              {(picked ? coupons : beforeCoupons).map((m) => {
                const c = m.coupon;
                const used = Boolean(usedIds && usedIds.has(`k:${c.id}`));
                const hasCode = c.redemption === 'code' && Boolean(c.realCode) && Boolean(code128Widths(c.realCode));
                return (
                  <View key={c.id} style={[styles.couponCard, used && { opacity: 0.55 }]}>
                    <Text style={styles.couponTitle} numberOfLines={3}>{c.title || c.discountLabel}</Text>
                    <Text style={styles.couponMeta}>
                      {[c.discountLabel, c.store, t('sav_for_item', { item: m.itemText })].filter(Boolean).join(' · ')}
                    </Text>
                    {m.level === 'possible' ? <Text style={styles.couponMeta}>{t('sav_possible')}</Text> : null}
                    {hasCode ? <Barcode value={c.realCode} /> : (
                      <>
                        {c.image ? <Image source={{ uri: c.image }} style={styles.couponImg} resizeMode="contain" /> : null}
                        {c.redemption === 'link' && c.url ? (
                          <TouchableOpacity onPress={() => Linking.openURL(c.url)} activeOpacity={0.8}>
                            <Text style={styles.couponLink}>{t('sav_open_link')}</Text>
                          </TouchableOpacity>
                        ) : (
                          <>
                            <Text style={styles.couponMeta}>{t('sav_digital')}</Text>
                            {!storeName || !DIGITAL_OK.test(storeName) ? (
                              <Text style={styles.couponWarn}>{storeName ? t('shopmode_check_store', { store: storeName }) : t('shopmode_check_any')}</Text>
                            ) : null}
                          </>
                        )}
                      </>
                    )}
                    {m.value && m.value.percent && !m.value.amount ? <Text style={styles.couponMeta}>{t('sav_pct_note')}</Text> : null}
                    {onToggleCouponUsed ? (
                      <TouchableOpacity style={[styles.usedBtn, used && styles.usedBtnOn]} onPress={() => onToggleCouponUsed(m)} activeOpacity={0.85}>
                        <Text style={[styles.usedBtnText, used && { color: '#fff' }]}>{used ? t('sav_used') : t('sav_mark_used')}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                );
              })}
              <TouchableOpacity style={styles.backBtn} onPress={() => setShowCoupons(false)} activeOpacity={0.8}>
                <Text style={styles.backBtnText}>{t('shopmode_back_recap')}</Text>
              </TouchableOpacity>
            </View>
          ) : recapOn ? (
            <View>
              <View style={styles.recapHead}>
                <Text style={styles.celebrateEmoji}>🎉</Text>
                <Text style={styles.celebrateTitle}>{t('shopmode_recap_title', { n: boughtCount })}</Text>
                {!open.length ? <Text style={styles.celebrateSub}>{t('shopmode_all_done')}</Text> : null}
              </View>
              {open.length ? (
                <View style={styles.missedCard}>
                  <Text style={styles.missedTitle}>{t('shopmode_missed_title', { n: open.length })}</Text>
                  {openSectionKeys().map((k) => (
                    <TouchableOpacity key={`m-${k}`} activeOpacity={0.8} onPress={() => { setShowRecap(false); pickSection(k); }} style={styles.missedRow}>
                      <Text style={styles.missedSection}>{`${sectionOf(k)?.emoji || ''} ${nameOf(k)}`}</Text>
                      <Text style={styles.missedItems}>{itemsIn(k).join(' · ')}</Text>
                    </TouchableOpacity>
                  ))}
                  <Text style={styles.missedAsk}>{t('shopmode_missed_q')}</Text>
                  <TouchableOpacity style={styles.nextBtn} activeOpacity={0.85} onPress={keepShopping}>
                    <Text style={styles.nextBtnText}>{t('shopmode_keep_btn')}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              {bought.map((sec) => (
                <View key={sec.key} style={styles.recapSection}>
                  <Text style={styles.sectionHeader}>{`${sec.emoji} ${sec.name}`}</Text>
                  <Text style={styles.recapItems}>
                    {sec.items.map((i) => (i.ids && i.ids.length > 1 ? `${i.text} ×${i.ids.length}` : i.text)).join(' · ')}
                  </Text>
                </View>
              ))}
              <Text style={[styles.sectionHeader, { marginTop: 22 }]}>{`🎟 ${t('shopmode_register_title')}`}</Text>
              <Text style={styles.status}>
                {coupons.length ? t('shopmode_scan_sub', { n: coupons.length }) : t('shopmode_scan_none')}
              </Text>
              {coupons.length ? (
                <TouchableOpacity style={styles.nextBtn} activeOpacity={0.85} onPress={() => setShowCoupons(true)}>
                  <Text style={styles.nextBtnText}>{t('shopmode_open_coupons', { n: coupons.length })}</Text>
                </TouchableOpacity>
              ) : null}
              {onClearChecked && boughtCount > 0 ? (
                <TouchableOpacity style={styles.clearBtn} activeOpacity={0.85} onPress={() => Alert.alert(t('clear_list_title'), t('shopmode_clear_body'), [
                  { text: t('cancel_btn'), style: 'cancel' },
                  { text: t('shopmode_clear_yes'), style: 'destructive', onPress: async () => { await onClearChecked(); onClose(); } },
                ])}>
                  <Text style={styles.clearBtnText}>{`🗑 ${t('shopmode_clear_btn')}`}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (choosing || showLeft) && open.length ? (
            <View style={styles.pickCard}>
              <Text style={[styles.pickTitle, pHead]}>
                {showLeft ? t('shopmode_left_title', { n: open.length }) : choosing === 'next' ? t('shopmode_where_next_title') : t('shopmode_where_start_title')}
              </Text>
              <Text style={[styles.pickSub, pSub]}>{t('shopmode_pick_hint')}</Text>
              {voice && voiceErr ? <Text style={styles.voiceErr}>{t('shopmode_voice_missed', { n: voiceErr.n, reason: voiceErr.msg })}</Text> : null}
              {openSectionKeys().map((k) => (
                <TouchableOpacity key={k} style={styles.pickRow} activeOpacity={0.8} onPress={() => pickSection(k)}>
                  <Text style={styles.pickName}>{`${sectionOf(k)?.emoji || ''} ${nameOf(k)} · ${openIn(k)}`}</Text>
                  <Text style={[styles.pickItems, pInk]} numberOfLines={showLeft ? 6 : 2}>{itemsIn(k).join(' · ')}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : currentSection ? (
            <View>
              {openSectionKeys().length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.jumpRow}>
                  {openSectionKeys().map((k) => {
                    const on = k === currentSection.key;
                    return (
                      <TouchableOpacity key={`j-${k}`} activeOpacity={0.8} onPress={() => { if (!on) pickSection(k); }} style={[styles.jumpChip, on && styles.jumpChipOn]}>
                        <Text style={[styles.jumpText, on && styles.jumpTextOn]} numberOfLines={1}>{`${sectionOf(k)?.emoji || ''} ${nameOf(k)} ${openIn(k)}`}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : null}
              <Text style={[styles.sectionHeader, pHead]}>{`${currentSection.emoji} ${currentSection.name} · ${t('shopmode_left', { n: openIn(currentSection.key) })}`}</Text>
              {status ? <Text style={[styles.status, pSub]}>{status}</Text> : null}
              {voice && voiceErr ? <Text style={styles.voiceErr}>{t('shopmode_voice_missed', { n: voiceErr.n, reason: voiceErr.msg })}</Text> : null}
              {subCard ? (
                <View style={styles.subCard}>
                  <View style={styles.subHead}>
                    <Text style={styles.subTitle}>{t('shopmode_sub_title', { item: subCard.forText })}</Text>
                    <TouchableOpacity onPress={() => setSubCard(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <Text style={styles.subClose}>✕</Text>
                    </TouchableOpacity>
                  </View>
                  {subCard.pick ? <Text style={styles.subPick}>{`✅ ${subCard.pick}`}{subCard.where ? <Text style={styles.subWhere}>{`  ·  ${subCard.where}`}</Text> : null}</Text> : null}
                  {subCard.reason ? <Text style={styles.subBody}>{subCard.reason}</Text> : null}
                  {subCard.avoid ? <Text style={styles.subAvoid}>{`⚠️ ${subCard.avoid}`}</Text> : null}
                  {subCard.tweaks.length ? <Text style={styles.subLabel}>{t('shopmode_sub_tweaks')}</Text> : null}
                  {subCard.tweaks.map((tw, i) => (
                    <View key={`tw-${i}`} style={styles.subTweak}>
                      <Text style={styles.subBody}>{`• ${tw.tip}`}</Text>
                      {tw.buy && onAddItem ? (
                        <TouchableOpacity onPress={() => addTweakItem(i)} disabled={tw.added} style={[styles.subAddBtn, tw.added && styles.subAddBtnDone]}>
                          <Text style={[styles.subAddText, tw.added && styles.subAddTextDone]}>{tw.added ? t('shopmode_sub_added', { item: tw.buy }) : t('shopmode_sub_add', { item: tw.buy })}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ))}
                  {subCard.pick ? (
                    <TouchableOpacity onPress={takeSub} style={styles.subTakeBtn} activeOpacity={0.85}>
                      <Text style={styles.subTakeText}>{t('shopmode_sub_take', { item: subCard.pick })}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
              {currentSection.items.map((it) => (
                <TouchableOpacity key={it.id} style={styles.row} activeOpacity={0.7} onPress={() => tapRow(it)}>
                  <View style={[styles.checkbox, paper ? { borderColor: paper.accent, backgroundColor: paper.bg } : null, it.checked && styles.checkboxChecked, it.checked && paper ? { backgroundColor: paper.accent, borderColor: paper.accent } : null]}>
                    {it.checked ? <Text style={styles.checkmark}>✓</Text> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowText, pInk, it.checked && styles.rowTextChecked]} numberOfLines={2}>
                      {it.ids && it.ids.length > 1 ? `${it.text} ×${it.ids.length}` : it.text}
                    </Text>
                    {it.detail ? <Text style={[styles.rowFor, pInk]} numberOfLines={2}>{it.detail}</Text> : null}
                    {/* Where it came from: the recipe(s) that need it (not for plain manual adds). */}
                    {it.recipe && !/^(manual add|fern starter|fern suggestion|coupon deal)$/i.test(String(it.recipe).trim()) ? (
                      <Text style={[styles.rowFor, pSub]} numberOfLines={1}>{t('shopmode_for', { recipe: it.recipe })}</Text>
                    ) : null}
                    {!it.checked ? saleDealsFor(it.text, deals).slice(0, 2).map((d, di) => (
                      <Text key={`sale-${di}`} style={[styles.rowFor, pSub]} numberOfLines={2}>
                        {`🏷 ${t('shopmode_on_sale', { item: saleLabel(d) })}${!storeName && d.store ? ` · ${d.store}` : ''}`}
                      </Text>
                    )) : null}
                    {!it.checked ? (
                      <TouchableOpacity onPress={() => askSubstitute(it)} disabled={Boolean(subBusyId)} hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }} style={styles.cantFind}>
                        {subBusyId === it.id ? <ActivityIndicator size="small" color="#4E7A54" /> : <Text style={styles.cantFindText}>{`🔄 ${t('shopmode_cant_find')}`}</Text>}
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </ScrollView>

        {!celebrate && !recapOn && !showCoupons && laterOpen ? (
          <View style={styles.footer}>
            <TouchableOpacity style={styles.nextBtn} activeOpacity={0.85} onPress={moveOn}>
              <Text style={styles.nextBtnText}>{t('shopmode_next_section')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {celebrate ? <Confetti key={confettiKey} /> : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pickCard: { marginTop: 4 },
  jumpRow: { gap: 8, paddingBottom: 12, paddingRight: 8 },
  jumpChip: { borderWidth: 1.5, borderColor: '#C8D6BE', backgroundColor: '#FFFFFF', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  jumpChipOn: { backgroundColor: '#3F5645', borderColor: '#3F5645' },
  jumpText: { fontSize: 15, fontWeight: '700', color: '#3F5645' },
  jumpTextOn: { color: '#FFFFFF' },
  missedCard: { backgroundColor: '#FFF8EC', borderRadius: 14, borderWidth: 1.5, borderColor: '#E8C98A', padding: 14, marginBottom: 16 },
  missedTitle: { fontSize: 17, fontWeight: '800', color: '#7A4A1E', marginBottom: 6 },
  missedRow: { paddingVertical: 8 },
  missedSection: { fontSize: 15, fontWeight: '800', color: '#3F5645' },
  missedItems: { fontSize: 15, color: '#2F4535', marginTop: 2 },
  missedAsk: { fontSize: 15, fontWeight: '700', color: '#2F4535', marginTop: 8, marginBottom: 4 },
  pickTitle: { fontSize: 22, fontWeight: '800', color: '#2F4535', marginBottom: 4 },
  pickSub: { fontSize: 14, color: '#5C7262', marginBottom: 10 },
  pickRow: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#C8D6BE', padding: 14, marginBottom: 10 },
  pickName: { fontSize: 19, fontWeight: '800', color: '#3F5645' },
  pickItems: { fontSize: 15, color: '#2F4535', marginTop: 4 },
  choiceWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, gap: 14 },
  choiceTitle: { fontSize: 24, fontWeight: '800', color: '#2F4535', textAlign: 'center', marginBottom: 10 },
  choiceBtn: { backgroundColor: '#ECF2E6', borderWidth: 2, borderColor: '#C8D6BE', borderRadius: 18, paddingVertical: 22, paddingHorizontal: 18, alignItems: 'center' },
  choiceBtnFern: { backgroundColor: '#3F6845', borderColor: '#3F6845' },
  choiceBtnText: { fontSize: 20, fontWeight: '800', color: '#2F4535' },
  choiceBtnSub: { fontSize: 14, color: '#5C7262', marginTop: 6, textAlign: 'center' },
  container: { flex: 1, backgroundColor: '#F7FAF3' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#C8D6BE' },
  title: { fontSize: 20, fontWeight: '800', color: '#2F4535' },
  close: { fontSize: 15, fontWeight: '700', color: '#3F5645' },
  list: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 30, flexGrow: 1 },
  sectionHeader: { fontSize: 15, fontWeight: '800', color: '#5C7262', letterSpacing: 0.6, textTransform: 'uppercase' },
  status: { fontSize: 14, color: '#5C7262', marginTop: 6, marginBottom: 6, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 8 },
  checkbox: { width: 28, height: 28, borderRadius: radius.sm, borderWidth: 2, borderColor: '#C8D6BE', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ECF2E6' },
  checkboxChecked: { backgroundColor: '#3F5645', borderColor: '#3F5645' },
  checkmark: { color: '#fff', fontSize: 16, fontWeight: '900' },
  rowText: { fontSize: 18, color: '#2F4535' },
  rowFor: { fontSize: 13, color: '#5C7262', marginTop: 2 },
  voiceErr: { fontSize: 12, color: '#9A3B2E', marginHorizontal: 4, marginBottom: 8 },
  subCard: { backgroundColor: '#ECF2E6', borderRadius: 14, borderWidth: 1, borderColor: '#C8D6BE', padding: 14, marginHorizontal: 4, marginBottom: 10 },
  subHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  subTitle: { flex: 1, fontSize: 13, fontWeight: '800', color: '#5C7262', textTransform: 'uppercase', letterSpacing: 0.5 },
  subClose: { fontSize: 18, color: '#5C7262', fontWeight: '700' },
  subPick: { fontSize: 18, fontWeight: '800', color: '#2F4535', marginTop: 6 },
  subWhere: { fontSize: 14, fontWeight: '600', color: '#5C7262' },
  subBody: { fontSize: 15, lineHeight: 21, color: '#2F4535', marginTop: 6 },
  subAvoid: { fontSize: 14, lineHeight: 20, color: '#7A4A1E', marginTop: 8 },
  subLabel: { fontSize: 13, fontWeight: '800', color: '#3F5645', marginTop: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  subTweak: { marginTop: 2 },
  subAddBtn: { alignSelf: 'flex-start', marginTop: 6, marginLeft: 12, borderWidth: 1.5, borderColor: '#4E7A54', borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  subAddBtnDone: { borderColor: '#C8D6BE', backgroundColor: '#F7FAF3' },
  subAddText: { fontSize: 14, fontWeight: '700', color: '#4E7A54' },
  subAddTextDone: { color: '#6B7F66' },
  subTakeBtn: { marginTop: 14, backgroundColor: '#4E7A54', borderRadius: 12, paddingVertical: 12, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  subTakeText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  cantFind: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 4 },
  cantFindText: { fontSize: 14, fontWeight: '700', color: '#4E7A54', textDecorationLine: 'underline' },
  rowTextChecked: { color: '#5C7262', textDecorationLine: 'line-through' },
  celebrate: { alignItems: 'center', justifyContent: 'center', paddingVertical: 70 },
  celebrateEmoji: { fontSize: 56 },
  celebrateTitle: { fontSize: 24, fontWeight: '800', color: '#2F4535', marginTop: 10, textAlign: 'center' },
  celebrateSub: { fontSize: 16, color: '#5C7262', marginTop: 8, textAlign: 'center' },
  recapHead: { alignItems: 'center', paddingVertical: 14 },
  recapSection: { marginTop: 14 },
  recapItems: { fontSize: 16, color: '#2F4535', lineHeight: 23, marginTop: 4 },
  couponCard: { backgroundColor: '#ECF2E6', borderWidth: 1, borderColor: '#C8D6BE', borderRadius: radius.lg, padding: 14, marginTop: 10 },
  couponTitle: { fontSize: 16, fontWeight: '800', color: '#2F4535' },
  couponMeta: { fontSize: 13, color: '#5C7262', marginTop: 3 },
  couponCodeBig: { fontSize: 26, fontWeight: '900', color: '#2F4535', letterSpacing: 3, textAlign: 'center', marginTop: 10, paddingVertical: 10, backgroundColor: '#fff', borderRadius: radius.sm, borderWidth: 1, borderColor: '#C8D6BE', overflow: 'hidden' },
  couponWarn: { fontSize: 13, fontWeight: '700', color: '#B23A2A', marginTop: 6 },
  couponLink: { fontSize: 14, fontWeight: '800', color: '#3F5645', marginTop: 6 },
  usedBtn: { alignSelf: 'flex-start', marginTop: 10, borderWidth: 1.5, borderColor: '#3F6845', borderRadius: 999, paddingVertical: 7, paddingHorizontal: 14 },
  usedBtnOn: { backgroundColor: '#3F6845' },
  usedBtnText: { color: '#3F6845', fontSize: 13, fontWeight: '800' },
  clearBtn: { alignItems: 'center', marginTop: 22, paddingVertical: 14, borderRadius: radius.lg, borderWidth: 1.5, borderColor: '#B23A2A' },
  clearBtnText: { color: '#B23A2A', fontSize: 16, fontWeight: '800' },
  backBtn: { alignItems: 'center', paddingVertical: 18 },
  backBtnText: { color: '#3F5645', fontSize: 15, fontWeight: '700' },
  barcodeWrap: { backgroundColor: '#fff', borderRadius: radius.sm, borderWidth: 1, borderColor: '#C8D6BE', padding: 12, marginTop: 12 },
  barcodeRow: { flexDirection: 'row', height: 90 },
  barcodeText: { textAlign: 'center', fontSize: 15, fontWeight: '800', color: '#000', letterSpacing: 2, marginTop: 6 },
  couponImg: { width: '100%', height: 140, marginTop: 10 },
  glassesBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#ECF2E6', borderBottomWidth: 1, borderBottomColor: '#C8D6BE' },
  glassesText: { flex: 1, fontSize: 14, color: '#2F4535', lineHeight: 19 },
  musicChip: { borderWidth: 1.5, borderColor: '#C8D6BE', borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: '#ECF2E6' },
  musicChipText: { fontSize: 13, fontWeight: '800', color: '#3F6845' },
  hfChip: { fontSize: 13, fontWeight: '800', color: '#3F6845', marginTop: 4 },
  hfErr: { fontSize: 12, color: '#B23A2A', marginTop: 2 },
  glassesBtn: { backgroundColor: '#3F6845', borderRadius: 999, paddingVertical: 12, paddingHorizontal: 18, minWidth: 96, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  glassesBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  footer: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#C8D6BE', backgroundColor: '#F7FAF3' },
  nextBtn: { backgroundColor: '#4E7A54', paddingVertical: 15, borderRadius: radius.lg, alignItems: 'center' },
  nextBtnText: { color: '#fff', fontSize: 17, fontWeight: '800' },
});

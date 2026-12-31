import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  AppState,
  Image,
  ImageBackground,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import useLanguage from '../../hooks/useLanguage';
import TechniqueHelpModal from './TechniqueHelpModal';
import { findSkill } from '../../utils/techniques';
import { openVideo } from '../../utils/openVideo';
import { useFernVoice } from '../../hooks/useFernVoice';
import { askWhileCooking } from '../../services/cookAskService';
import { keepScreenOn, letScreenSleep } from '../../utils/keepAwake';
import { fetchIngredientSubstitutions } from '../../services/substitutionService';
import { useContinuousMic } from '../../hooks/useContinuousMic';
import { playWorkSound } from '../../utils/workSounds';
import { getPrep, localPrep } from '../../services/cookPrepService';
import { adaptSteps, ingredientsDiffer } from '../../services/cookStepsService';
import { getChefTips, chefVoiceFor, puppetVoiceFor } from '../../services/cookChefService';
import { showChefFor } from '../../constants/chefPortrait';
import ChefPopIn from '../ChefPopIn';
import ChefFace from '../ChefFace';
import { chefJoke, puppetHoller, jokeTime } from '../../utils/chefJokes';
import { logGame } from '../../utils/fernGame';
import MusicStationPicker from '../MusicStationPicker';
import { MUSIC_BASE as STATION_BASE, MUSIC_IDS, stationEmoji } from '../../constants/musicStations';
import { addTimer, clockText, dropNotifSoon, findTimers, getTimers, markDone, removeTimer, subscribeTimers } from '../../utils/cookTimers';

// Quiet background music while cooking (same three loops as the Alexa Cook Mode).
const MUSIC_BASE = STATION_BASE;
const MUSIC_ORDER = MUSIC_IDS;
const MUSIC_KEY = 'fern_cook_music';
const VOICE_KEY = 'fern_cook_voice'; // 'on' | 'off' (device-only): Fern reads each step aloud
const MUSIC_VOL = 0.3;
const MUSIC_VOL_DUCKED = 0.07;
const MUSIC_VOL_SOFT = 0.12; // with voice commands on: soft, so the mic still hears you
const HANDS_KEY = 'fern_cook_handsfree'; // 'on' | 'off' (device-only): Fern listens for next / back / timers / questions

// Hands-free voice commands (English + Spanish). Checked in this order.
const EXIT_RE = /\b(stop listening|deja de escuchar|hands[- ]?free off|goodbye|adi[oó]s)\b|^(stop|para|basta)[.!]?$/i;
const TIMER_STOP_RE = /\b(stop|cancel|turn off|dismiss|end|para|cancela|apaga|quita)\b.*\b(timer|alarm|temporizador|alarma)\b/i;
const RING_STOP_RE = /\b(stop|ok|okay|thanks|thank you|got it|listo|gracias|para|vale)\b/i;
const TIMER_RE = /\b(timer|temporizador|alarma|cron[oó]metro)\b/i;
const NEXT_RE = /\b(next|siguiente|continue|contin[uú]a|go on|done with this|sigue)\b/i;
const BACK_RE = /\b(back|previous|go back|anterior|atr[aá]s|regresa)\b/i;
const REPEAT_RE = /\b(repeat|again|say that again|what was that|repite|otra vez)\b/i;
const JUNK_RE = /^(thank you|thanks|thanks for watching|you|bye|okay|ok|yes|no|um+|uh+|hmm+|gracias|s[ií])[.!?]*$/i;
const NAME_RE = /^(hey |hi |ok |okay |oye )?(fern|vern|fernn|firn|fur?n)[,.!?]?\s*/i;
const PAUSE_RE = /\b(pause|wait|hold on|hang on|one (sec|second|minute)|pausa|espera|un momento)\b/i;
const SHOW_RE = /\b(show me|how[- ]?to video|help video|play (the |a )?video|mu[eé]strame|ens[eé][ñn]ame|pon (el|un) video)\b/i;
const SUB_RE = /\b(substitute|substitution|swap|replace|instead of|don'?t have|out of|ran out|sustitu\w*|reemplaz\w*|cambia\w*|en vez de|no tengo|se me acab\w*)\b/i;
const ORDINALS = [/\b(first|one|1st|primer[oa]?|uno|una)\b/i, /\b(second|two|2nd|segund[oa]|dos)\b/i, /\b(third|three|3rd|tercer[oa]?|tres)\b/i, /\b(fourth|four|4th|cuart[oa]|cuatro)\b/i];
const PROGRESS_KEY = 'fern_cook_progress'; // { [recipeKey]: { step, at } } (device-only): where you left off
const PROGRESS_MS = 3 * 24 * 3600 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (x) => String(x || '').toLowerCase().replace(/[^a-záéíóúñü ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
const STOPWORDS = new Set(['cup', 'cups', 'tbsp', 'tsp', 'teaspoon', 'tablespoon', 'and', 'the', 'for', 'fresh', 'large', 'small', 'medium', 'chopped', 'diced', 'minced', 'sliced', 'taza', 'tazas', 'cucharada', 'cucharadita', 'para', 'con']);
// Which ingredient line was spoken about ("I don't have butter" -> the butter line). -1 = none clear.
function findIngredientIndex(text, list) {
  const said = new Set(words(text));
  let best = -1; let bestScore = 0; let tie = false;
  (list || []).forEach((line, i) => {
    const score = words(line).filter((w) => !STOPWORDS.has(w) && (said.has(w) || said.has(w.replace(/s$/, '')) || said.has(w + 's'))).length;
    if (score > bestScore) { best = i; bestScore = score; tie = false; } else if (score && score === bestScore) tie = true;
  });
  return bestScore && !tie ? best : -1;
}
const recipeKeyOf = (r) => String(r?.id || r?.title || '').slice(0, 120);

// Every recipe starts with a "Get ready" step (what to preheat, get out, chop, measure, thaw) before step 1.
// The wrapper puts it in front of the method steps; until the list is ready that step shows a spinner and Fern waits.
function cleanStepText(text) {
  const s = String(text == null ? '' : text);
  const out = s
    .replace(/^\s*(?:step|paso)\s*#?\s*\d{1,2}\s*[.):\-\u2013\u2014]?\s*/i, '')
    .replace(/^\s*\d{1,2}\s*[.):\-\u2013\u2014]\s+/, '');
  return out.trim() ? out : s;
}

export default function CookModeModal(props) {
  const { visible, recipe } = props;
  const { locale } = useLanguage();
  const [prep, setPrep] = useState(null);
  const [prepLoading, setPrepLoading] = useState(false);
  const [chef, setChef] = useState(null);
  // Scaled or swapped ingredients: the method steps are rewritten to match (same number of steps).
  // Until the rewrite arrives (Get ready waits for it up to 9 s) the original steps are used.
  const needsAdapt = !!recipe && ingredientsDiffer(recipe.originalIngredients || recipe.ingredients, recipe.ingredients);
  const ingKey = (recipe?.ingredients || []).join('|');
  const [adapted, setAdapted] = useState(null); // { key, steps }
  const [adaptWaiting, setAdaptWaiting] = useState(false);
  useEffect(() => {
    if (!visible || !needsAdapt || !(recipe?.methodSteps || []).length) { setAdaptWaiting(false); return undefined; }
    let dead = false;
    setAdaptWaiting(true);
    const timer = setTimeout(() => { if (!dead) setAdaptWaiting(false); }, 9000);
    adaptSteps({ title: recipe.title, id: recipe.id, original: recipe.originalIngredients, current: recipe.ingredients, steps: recipe.methodSteps, servingsFrom: recipe.originalServings, servingsTo: recipe.servings, locale })
      .then((r) => { if (dead) return; if (r?.adapted) setAdapted({ key: ingKey, steps: r.steps }); setAdaptWaiting(false); })
      .catch(() => { if (!dead) setAdaptWaiting(false); });
    return () => { dead = true; clearTimeout(timer); };
  }, [visible, needsAdapt, ingKey, recipe?.id, recipe?.title, locale]); // eslint-disable-line
  useEffect(() => {
    if (!visible || !recipe || !(recipe.methodSteps || []).length) return undefined;
    let dead = false;
    setChef(null);
    getChefTips(recipe, recipe.methodSteps, locale).then((c) => { if (!dead) setChef(c || null); }).catch(() => {});
    return () => { dead = true; };
  }, [visible, recipe?.id, recipe?.title, locale]); // eslint-disable-line
  useEffect(() => {
    if (!visible || !recipe || !(recipe.methodSteps || []).length) return undefined;
    let dead = false;
    const local = localPrep(recipe, locale);
    setPrep(null);
    setPrepLoading(true);
    const done = (lines) => { if (dead) return; setPrep((p) => p || (lines && lines.length ? lines : local)); setPrepLoading(false); };
    const timer = setTimeout(() => done(null), 15000); // never hold Cook Mode longer than this; the AI list is still cached for next time
    getPrep(recipe, locale).then(done).catch(() => done(null));
    return () => { dead = true; clearTimeout(timer); };
  }, [visible, recipe?.id, recipe?.title, locale]); // eslint-disable-line
  const withPrep = useMemo(() => {
    const orig = Array.isArray(recipe?.methodSteps) ? recipe.methodSteps : [];
    if (!recipe || !orig.length) return recipe;
    const useAdapted = needsAdapt && adapted && adapted.key === ingKey && adapted.steps.length === orig.length;
    // Fern already says "Step N." and the screen shows "STEP N OF M", so drop a number the recipe text starts with
    // ("Step 2: Thread…", "2. Thread…", "Paso 2 - …"), or it is said and shown twice.
    const steps = (useAdapted ? adapted.steps : orig).map(cleanStepText);
    return { ...recipe, methodSteps: [(prep || []).join('\n') || '…', ...steps], hasPrep: true, prepLoading: prepLoading || !prep || (needsAdapt && adaptWaiting && !useAdapted), prepLines: prep || [], chef, stepsAdapted: !!useAdapted };
  }, [recipe, prep, prepLoading, chef, needsAdapt, adapted, adaptWaiting, ingKey]);
  return <CookModeInner {...props} recipe={withPrep} />;
}

function CookModeInner({ visible, recipe, user, onClose, onSubstitute, onFinish }) {
  const { t, locale } = useLanguage();
  const off = recipe?.hasPrep ? 1 : 0; // the Get ready step is not counted as a numbered step
  const insets = useSafeAreaInsets();
  // Where the Back / Next row starts on screen (window y). The leaf button, the round chef button and the popped-in
  // chef are placed just above it, so they can never cover Next (the panel's height changes with each step).
  const { height: winH } = useWindowDimensions();
  const controlsRef = useRef(null);
  const [controlsTop, setControlsTop] = useState(null);
  const measureControls = useCallback(() => {
    const node = controlsRef.current;
    if (!node || typeof node.measureInWindow !== 'function') return;
    node.measureInWindow((x, y) => { if (typeof y === 'number' && y > 0) setControlsTop(y); });
  }, []);
  const fabBottom = controlsTop != null ? Math.max(insets.bottom + 8, winH - controlsTop + 8) : insets.bottom + 90;
  const chefBottom = fabBottom + 56 + 6;
  const [stepIndex, setStepIndex] = useState(0);
  const cookPhotos = useMemo(() => {
    const list = (Array.isArray(recipe?.photos) ? recipe.photos : []).filter((u) => /^https?:/i.test(String(u || '')));
    if (!list.length && recipe?.image) list.push(recipe.image);
    return Array.from(new Set(list));
  }, [recipe?.photos, recipe?.image]); // eslint-disable-line
  useEffect(() => {
    if (!visible) return;
    cookPhotos.forEach((uri) => { try { Image.prefetch(uri); } catch (e) {} });
  }, [visible, cookPhotos.join('|')]); // eslint-disable-line
  // Measure again once the sheet has finished sliding in, and after each step change.
  useEffect(() => {
    if (!visible) return undefined;
    const a = setTimeout(measureControls, 450);
    const b = setTimeout(measureControls, 1100);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [visible, stepIndex, measureControls]);
  const [isIngredientsOpen, setIsIngredientsOpen] = useState(false);
  const [isHelpVisible, setIsHelpVisible] = useState(false);
  const [watching, setWatching] = useState(false); // a video is open over Cook Mode
  // While the help sheet or a video is up, Fern, the music and the mic are all quiet.
  const watchingHelp = isHelpVisible || watching;
  const watchRef = useRef(false);
  watchRef.current = watchingHelp;
  const skill = useMemo(
    () => findSkill(recipe?.hasPrep && stepIndex === 0 ? '' : recipe?.methodSteps?.[stepIndex], locale),
    [recipe?.methodSteps, recipe?.hasPrep, stepIndex, locale],
  );
  const watch = async (query) => {
    setWatching(true);
    watchRef.current = true;
    handsRef.current = false;
    try { await openVideo(query); } finally { setWatching(false); }
  };
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [askAnswer, setAskAnswer] = useState('');
  const [askChef, setAskChef] = useState(false); // the ask card is talking to the chef (answer spoken in his voice)
  const [music, setMusic] = useState('jazz');
  const [musicLoaded, setMusicLoaded] = useState(false);
  const playerRef = useRef(null);
  const [voiceOn, setVoiceOn] = useState(true);
  const [voiceLoaded, setVoiceLoaded] = useState(false);
  const voice = useFernVoice({});
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const rampRef = useRef(null);
  const prepCacheRef = useRef({});
  const jokeToldRef = useRef(false); // the chef tells at most one joke per cook
  const volRef = useRef(MUSIC_VOL);
  const [replay, setReplay] = useState(0);
  // True while the chef's voice is the one playing: the chef pops in on the right (ChefPopIn).
  const [chefTalking, setChefTalking] = useState(false);
  const [chefJoking, setChefJoking] = useState(false); // the line playing is a joke: he holds up his puppet
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [resumedAt, setResumedAt] = useState(0); // step number last time (0 = none)
  const [resumeIdx, setResumeIdx] = useState(0); // its index in the step list
  // ---- swap an ingredient while cooking ----
  const [subFor, setSubFor] = useState(null); // { idx, line }
  const [subRows, setSubRows] = useState([]);
  const [subBusy, setSubBusy] = useState(false);
  const [subErr, setSubErr] = useState('');
  const [subDone, setSubDone] = useState('');

  // ---- kitchen timers (module-level list, so they keep running if Cook Mode is closed) ----
  const [timers, setTimers] = useState(getTimers());
  const [now, setNow] = useState(Date.now());
  useEffect(() => subscribeTimers(setTimers), []);
  const hasRunning = timers.some((x) => !x.done);
  useEffect(() => {
    if (!visible || !timers.length) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [visible, timers.length, hasRunning]);

  // ---- hands-free voice ----
  const stepTalkingRef = useRef(false); // Fern is reading the step right now
  const pendingHelloRef = useRef(false); // say the voice-commands hello after she finishes the step
  const [handsFree, setHandsFree] = useState(false);
  const [hfState, setHfState] = useState('idle'); // idle | listen | think | talk
  const [hfHeard, setHfHeard] = useState('');
  const [hfNote, setHfNote] = useState('');
  const [hfErr, setHfErr] = useState('');
  const handsRef = useRef(false);
  handsRef.current = handsFree && visible && !paused && !watchingHelp;
  const fullVolRef = useRef(MUSIC_VOL);
  fullVolRef.current = handsFree ? MUSIC_VOL_SOFT : MUSIC_VOL;
  const voiceOnRef = useRef(true);
  voiceOnRef.current = voiceOn;
  const loopRef = useRef(0);
  const waitRef = useRef(null);
  const talkingRef = useRef(0);
  const stepRef = useRef(0);
  stepRef.current = stepIndex;
  const recipeRef = useRef(recipe);
  recipeRef.current = recipe;
  const chefRef = useRef(null);
  chefRef.current = recipe?.chef || null;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const tRef = useRef(t);
  tRef.current = t;
  const resolveWait = (r) => { const w = waitRef.current; waitRef.current = null; if (w) w(r); };
  const onHeard = useCallback((text) => resolveWait({ text: String(text || '') }), []);
  const onSilent = useCallback(() => resolveWait({ text: '' }), []);
  const onMicErr = useCallback((e) => resolveWait({ text: '', err: String(e || 'mic error') }), []);
  const mic = useContinuousMic({ onTranscript: onHeard, onEmpty: onSilent, onError: onMicErr, noSpeechMs: 8000, silenceMs: 900, autoSpeakReply: false, skipIfSilent: true, locale });
  const micRef = useRef(mic);
  micRef.current = mic;

  // Smoothly move the music volume (fade down when Fern talks, back up after).
  const rampMusic = (target) => {
    if (rampRef.current) clearInterval(rampRef.current);
    rampRef.current = setInterval(() => {
      const pl = playerRef.current;
      const cur = volRef.current;
      const diff = target - cur;
      const next = Math.abs(diff) < 0.02 ? target : cur + diff * 0.35;
      volRef.current = next;
      if (pl) { try { pl.volume = next; } catch (e) {} }
      if (next === target) { clearInterval(rampRef.current); rampRef.current = null; }
    }, 80);
  };

  // Keep the phone awake while cooking so the screen (and Fern's voice / music) never stops mid-recipe.
  useEffect(() => {
    if (!visible) return undefined;
    keepScreenOn('fern-cook');
    return () => letScreenSleep('fern-cook');
  }, [visible]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(VOICE_KEY)
      .then((v) => { if (alive && v === 'off') setVoiceOn(false); })
      .catch(() => {})
      .finally(() => { if (alive) setVoiceLoaded(true); });
    return () => { alive = false; };
  }, []);

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    AsyncStorage.setItem(VOICE_KEY, next ? 'on' : 'off').catch(() => {});
  };

  // Remembered choice (device-only)
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(MUSIC_KEY)
      .then((v) => { if (alive && MUSIC_ORDER.includes(v)) setMusic(v); })
      .catch(() => {})
      .finally(() => { if (alive) setMusicLoaded(true); });
    return () => { alive = false; };
  }, []);

  // Play the chosen loop while Cook Mode is open; stop on close, switch or off.
  useEffect(() => {
    const stopPlayer = () => {
      const pl = playerRef.current;
      playerRef.current = null;
      if (pl) {
        try { pl.pause(); } catch (e) {}
        try { pl.remove(); } catch (e) {}
      }
    };
    if (!visible || !musicLoaded || music === 'off' || paused || watchingHelp) {
      stopPlayer();
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'mixWithOthers' });
        if (cancelled) return;
        stopPlayer();
        const pl = createAudioPlayer({ uri: MUSIC_BASE + music + '.mp3' });
        pl.loop = true;
        pl.volume = volRef.current;
        playerRef.current = pl;
        pl.play();
      } catch (e) {
        // Music is a nicety: never break Cook Mode if it can't load.
      }
    })();
    return () => { cancelled = true; stopPlayer(); };
  }, [visible, music, musicLoaded, paused, watchingHelp]);

  // Voice commands on = music drops to a soft level; off = back to normal.
  useEffect(() => {
    if (talkingRef.current > 0) return;
    rampMusic(handsFree ? MUSIC_VOL_SOFT : MUSIC_VOL);
  }, [handsFree]);

  // ---- hands-free loop helpers ----
  const spokenDuration = (secs) => {
    const tt = tRef.current;
    if (secs < 60) return `${secs} ${tt('cook_unit_seconds')}`;
    const h = Math.floor(secs / 3600);
    const m = Math.round((secs % 3600) / 60);
    const parts = [];
    if (h) parts.push(`${h} ${tt(h === 1 ? 'cook_unit_hour' : 'cook_unit_hours')}`);
    if (m) parts.push(`${m} ${tt(m === 1 ? 'cook_unit_minute' : 'cook_unit_minutes')}`);
    return parts.join(' ');
  };

  // Say one line (music ducks); waits until she is done. Caption shown even with voice off.
  const speakLine = async (text, { caption = true } = {}) => {
    if (!text) return;
    if (caption) setHfNote(text);
    if (!voiceOnRef.current) return;
    talkingRef.current += 1;
    setHfState('talk');
    try {
      const uri = await voiceRef.current.prepareSpeech(text).catch(() => null);
      if (!uri) return;
      rampMusic(MUSIC_VOL_DUCKED);
      await new Promise((resolve) => {
        let done = false;
        const end = () => { if (!done) { done = true; resolve(); } };
        const ok = voiceRef.current.playPrepared(uri, end);
        if (!ok) end();
        setTimeout(end, 30000);
      });
      rampMusic(fullVolRef.current);
    } finally {
      talkingRef.current = Math.max(0, talkingRef.current - 1);
    }
  };

  const listenOnce = async () => {
    const heard = new Promise((resolve) => {
      waitRef.current = resolve;
      setTimeout(() => { if (waitRef.current === resolve) { waitRef.current = null; resolve({ text: '' }); } }, 40000);
    });
    try { await micRef.current.start(); } catch (e) { /* the wait above answers */ }
    const r = await heard;
    try { await micRef.current.stop(); } catch (e) { /* ignore */ }
    return r;
  };

  const stopListening = () => {
    loopRef.current += 1;
    resolveWait({ text: '', cancelled: true });
    const p = (async () => { try { await micRef.current.stop(); } catch (e) { /* ignore */ } })();
    if (!handsRef.current) setHfState('idle');
    return p;
  };

  const startTimerSecs = (secs) => {
    const tt = tRef.current;
    addTimer(secs, {
      recipe: recipeRef.current?.title || '',
      copy: { title: tt('cook_timer_notif_title'), body: tt('cook_timer_notif_body') },
    });
  };

  // One thing heard. Returns true to keep listening, false when a step change will restart the listener.
  const handleSpoken = async (raw, run) => {
    const tt = tRef.current;
    const text = String(raw || '').trim();
    setHfHeard(text);
    const low = text.toLowerCase();
    const steps = Array.isArray(recipeRef.current?.methodSteps) ? recipeRef.current.methodSteps : [];
    const ringing = getTimers().filter((x) => x.done);
    if (EXIT_RE.test(low) && !ringing.length) {
      setHandsFree(false);
      AsyncStorage.setItem(HANDS_KEY, 'off').catch(() => {});
      handsRef.current = false;
      await speakLine(tt('cook_hf_bye'));
      setHfState('idle');
      return false;
    }
    // Picking one of the substitutes Fern just read out.
    const pend = subPendingRef.current;
    if (pend) {
      subPendingRef.current = null;
      const rows = pend.rows;
      let pick = ORDINALS.findIndex((re, i) => i < rows.length && re.test(low));
      if (pick < 0) pick = rows.findIndex((r) => words(r.name).some((w) => low.includes(w)));
      if (pick >= 0) {
        applySub(pend.idx, rows[pick]);
        await speakLine(tt('cook_sub_said', { from: pend.short, to: rows[pick].name }));
        return true;
      }
      if (!/\b(no|cancel|never ?mind|keep|nada|no importa)\b/i.test(low)) { /* fall through to normal commands */ }
      else { await speakLine(tt('cook_sub_kept')); return true; }
    }
    if (PAUSE_RE.test(low) && !TIMER_RE.test(low)) {
      setPaused(true);
      pausedRef.current = true;
      handsRef.current = false;
      await speakLine(tt('cook_pause_say'));
      return false;
    }
    if (SHOW_RE.test(low)) {
      const s = findSkill(steps[stepRef.current], locale);
      const title = recipeRef.current?.title || '';
      await speakLine(tt('cook_show_say'));
      watch(s ? s.query : tt('technique_help_full_recipe_row_subtitle', { title }));
      return false;
    }
    if (SUB_RE.test(low)) {
      const list = Array.isArray(recipeRef.current?.ingredients) ? recipeRef.current.ingredients : [];
      const idx = findIngredientIndex(text, list);
      if (idx < 0) { await speakLine(tt('cook_sub_which')); return true; }
      setHfState('think');
      let rows = [];
      try {
        rows = await fetchIngredientSubstitutions({ recipeTitle: recipeRef.current?.title, ingredient: list[idx], locale, token: user?.token });
      } catch (e) { rows = []; }
      if (loopRef.current !== run) return false;
      rows = rows.slice(0, 3);
      if (!rows.length) { await speakLine(tt('substitution_error')); return true; }
      const short = words(list[idx]).filter((w) => !STOPWORDS.has(w)).slice(0, 3).join(' ') || list[idx];
      subPendingRef.current = { idx, rows, short };
      setSubFor({ idx, line: list[idx] });
      setSubRows(rows);
      setSubErr('');
      setSubDone('');
      const names = rows.map((r, i) => `${i + 1}, ${r.amount ? r.amount + ' ' : ''}${r.name}`).join('. ');
      await speakLine(tt('cook_sub_offer', { item: short, list: names }));
      return true;
    }
    if (TIMER_STOP_RE.test(low) || (ringing.length && RING_STOP_RE.test(low)) || (ringing.length && EXIT_RE.test(low))) {
      const list = getTimers();
      const target = ringing[0] || list.filter((x) => !x.done).slice(-1)[0];
      if (!target) { await speakLine(tt('cook_hf_no_timer')); return true; }
      removeTimer(target.id);
      await speakLine(tt('cook_hf_timer_stopped'));
      return true;
    }
    if (TIMER_RE.test(low)) {
      const found = findTimers(text)[0] || findTimers(steps[stepRef.current])[0];
      if (!found) { await speakLine(tt('cook_hf_timer_how_long')); return true; }
      startTimerSecs(found.secs);
      await speakLine(tt('cook_hf_timer_set', { label: spokenDuration(found.secs) }));
      return true;
    }
    if (NEXT_RE.test(low)) {
      if (stepRef.current >= steps.length - 1) { await speakLine(tt('cook_voice_done')); return true; }
      setStepIndex((i) => Math.min(steps.length - 1, i + 1));
      return false;
    }
    if (BACK_RE.test(low)) {
      if (stepRef.current <= 0) return true;
      setStepIndex((i) => Math.max(0, i - 1));
      return false;
    }
    if (REPEAT_RE.test(low)) { setReplay((n) => n + 1); return false; }
    // Anything else: a question for Fern ("Fern, can I use butter?"), unless it is noise Whisper made up.
    const named = NAME_RE.test(text);
    const q = text.replace(NAME_RE, '').trim();
    if (!q || JUNK_RE.test(q) || (!named && q.split(/\s+/).length < 3)) return true;
    setHfState('think');
    let answer = '';
    try {
      answer = await askWhileCooking({ recipe: recipeRef.current, stepIndex: stepRef.current, question: q, locale });
    } catch (e) {
      answer = tt('cook_ask_failed');
    }
    if (loopRef.current !== run) return false;
    await speakLine(answer);
    return true;
  };

  const subPendingRef = useRef(null);
  const applySub = (idx, row) => {
    const name = String(row?.name || '').trim();
    if (idx < 0 || !name) return;
    try { onSubstitute?.(idx, row); } catch (e) { /* ignore */ }
    setSubDone(t('cook_sub_done', { to: name }));
    setSubRows([]);
    setSubFor(null);
  };
  const openSub = async (idx, line) => {
    setSubFor({ idx, line });
    setSubRows([]);
    setSubErr('');
    setSubDone('');
    setSubBusy(true);
    try {
      const rows = await fetchIngredientSubstitutions({ recipeTitle: recipe?.title, ingredient: line, locale, token: user?.token });
      setSubRows(rows.slice(0, 4));
      if (!rows.length) setSubErr(t('substitution_empty'));
    } catch (e) {
      setSubErr(t('substitution_error'));
    } finally {
      setSubBusy(false);
    }
  };

  const startListening = async () => {
    if (!handsRef.current || talkingRef.current > 0) return;
    await stopListening();
    if (!handsRef.current || talkingRef.current > 0) return;
    const run = ++loopRef.current;
    let errs = 0;
    setHfErr('');
    while (handsRef.current && loopRef.current === run) {
      setHfState('listen');
      const r = await listenOnce();
      if (!handsRef.current || loopRef.current !== run) return;
      if (r.err) {
        errs += 1;
        if (errs >= 3) {
          setHfErr(r.err);
          setHandsFree(false);
          handsRef.current = false;
          setHfState('idle');
          return;
        }
        await sleep(800);
        continue;
      }
      errs = 0;
      if (!r.text) continue;
      const keep = await handleSpoken(r.text, run);
      if (!keep || loopRef.current !== run) return;
    }
  };
  const startListeningRef = useRef(startListening);
  startListeningRef.current = startListening;
  const stopListeningRef = useRef(stopListening);
  stopListeningRef.current = stopListening;

  // Voice commands always start OFF when Cook Mode opens (they used to come back on by themselves, which
  // silently paused the music and kept switching the mic on and off under Fern's voice).
  useEffect(() => {
    if (!visible) { setHandsFree(false); handsRef.current = false; }
  }, [visible]);

  const toggleHandsFree = async () => {
    const next = !handsFree;
    setHandsFree(next);
    setHfErr('');
    AsyncStorage.setItem(HANDS_KEY, next ? 'on' : 'off').catch(() => {});
    handsRef.current = next && visible;
    if (!next) { pendingHelloRef.current = false; await stopListening(); setHfState('idle'); return; }
    await stopListening();
    // Turned on while she is reading the step: don't talk over her; the hello and the mic wait until she finishes.
    if (stepTalkingRef.current) { pendingHelloRef.current = true; return; }
    await speakLine(t('cook_hf_hello'), { caption: false });
    startListeningRef.current();
  };

  // Stop the mic whenever Cook Mode closes.
  useEffect(() => {
    if (visible) return undefined;
    stopListeningRef.current();
    setHfState('idle');
    return undefined;
  }, [visible]);

  // A timer reaching zero: bell + Fern says so (the phone notification is dropped just before, so it doesn't ring twice).
  useEffect(() => {
    if (!visible) return;
    const active = AppState.currentState === 'active';
    timers.forEach((x) => {
      if (x.done) return;
      const left = x.endAt - now;
      if (left <= 2000 && active) dropNotifSoon(x.id);
      if (left <= 0 && markDone(x.id)) {
        playWorkSound('bell');
        setTimeout(() => playWorkSound('bell'), 1300);
        const line = tRef.current('cook_timer_done_say', { label: spokenDuration(x.secs) });
        (async () => {
          const wasListening = handsRef.current;
          if (wasListening) await stopListeningRef.current();
          await sleep(2400);
          await speakLine(line);
          if (wasListening && handsRef.current) startListeningRef.current();
        })();
      }
    });
  }, [now, visible, timers]);

  const pickTimer = () => {
    const mins = [5, 10, 15, 20, 30, 45, 60];
    Alert.alert(t('cook_timer_pick'), '', [
      ...mins.map((m) => ({ text: `${m} min`, onPress: () => startTimerSecs(m * 60) })),
      { text: t('cancel_btn'), style: 'cancel' },
    ]);
  };

  // Fern reads the current step aloud; the music fades down while she talks and back up when she is done.
  // In hands-free mode the mic opens as soon as she finishes (or right away with her voice off).
  const recipeId = recipe?.id;
  const recipeTitle = recipe?.title;
  const stepsKey = Array.isArray(recipe?.methodSteps) ? recipe.methodSteps.join('|') : '';
  useEffect(() => {
    const stepList = Array.isArray(recipe?.methodSteps) ? recipe.methodSteps : [];
    if (!visible || !voiceLoaded || !stepList.length || paused || watchingHelp || !progressLoaded || recipe?.prepLoading) return undefined;
    let cancelled = false;
    const after = () => {
      stepTalkingRef.current = false;
      if (cancelled || !handsRef.current) return;
      if (pendingHelloRef.current) {
        pendingHelloRef.current = false;
        speakLine(tRef.current('cook_hf_hello'), { caption: false }).then(() => { if (!cancelled && handsRef.current) startListeningRef.current(); });
        return;
      }
      startListeningRef.current();
    };
    if (!voiceOn) {
      after();
      return () => { cancelled = true; stopListeningRef.current(); };
    }
    // The chef (a second voice, English only) cuts in before the key step and closes the last step:
    // plating, an optional finishing touch, then a sign-off. Each time he pops in he first says a short hello
  // (chef_hello_*). Openers are picked at random per step.
    const chef = chefRef.current;
    const chefVoice = chefVoiceFor(localeRef.current);
    const pick = (base, n) => t(`${base}_${1 + Math.floor(Math.random() * n)}`);
    const segmentsFor = (i) => {
      const body = String(stepList[i] || '').trim();
      if (!body) return [];
      const real = i - off;
      const isLast = i === stepList.length - 1;
      const segs = [];
      if (chef && chef.trick && chef.keyStep === real) segs.push({ text: `${pick('chef_hello', 6)} ${pick('chef_trick', 4)} ${chef.trick}`, voice: chefVoice });
      // Every once in a while the chef adds a clean one-liner after his tip (at most one per cook).
      if (chef && chef.trick && chef.keyStep === real && !jokeToldRef.current && jokeTime(0.5)) {
        jokeToldRef.current = true;
        segs.push({ text: `${puppetHoller(t)} ${chefJoke(t)}`, voice: chefVoice, opts: puppetVoiceFor(localeRef.current), joke: true });
      }
      const parts = [];
      if (i === 0) parts.push(t('cook_voice_start', { title: recipeTitle || '' }));
      if (off && i === 0) { parts.push(t('cook_prep_say')); parts.push(body.split('\n').join('. ')); }
      else { parts.push(t('cook_voice_step', { n: i + 1 - off })); parts.push(body); }
      if (isLast && !(chef && chef.plate)) parts.push(t('cook_voice_done'));
      segs.push({ text: parts.join(' '), voice: null });
      if (isLast && chef && chef.plate) {
        segs.push({ text: `${pick('chef_hello', 6)} ${pick('chef_plate', 3)} ${chef.plate}`, voice: chefVoice });
        if (chef.finish) segs.push({ text: `${pick('chef_finish', 2)} ${chef.finish}`, voice: chefVoice });
        if (!jokeToldRef.current && jokeTime(0.5)) { jokeToldRef.current = true; segs.push({ text: `${puppetHoller(t)} ${chefJoke(t)}`, voice: chefVoice, opts: puppetVoiceFor(localeRef.current), joke: true }); }
        segs.push({ text: pick('chef_done', 3), voice: chefVoice });
      }
      return segs;
    };
    const getUris = (i) => {
      if (i < 0 || i >= stepList.length) return Promise.resolve([]);
      const cache = prepCacheRef.current;
      if (!cache[i]) {
        cache[i] = Promise.all(segmentsFor(i).map((sg) =>
          voiceRef.current.prepareSpeech(sg.text, sg.opts || (sg.voice ? { voice: sg.voice } : {}))
            .then((uri) => (uri ? { uri, chef: !!sg.voice, joke: !!sg.joke } : null)).catch(() => null))).then((u) => u.filter(Boolean));
      }
      return cache[i];
    };
    (async () => {
      await stopListeningRef.current();
      const uris = await getUris(stepIndex);
      getUris(stepIndex + 1); // have the next one ready
      if (cancelled) return;
      if (!uris.length) { after(); return; }
      rampMusic(MUSIC_VOL_DUCKED);
      setHfState((s) => (handsRef.current ? 'talk' : s));
      stepTalkingRef.current = true;
      const playFrom = (k) => {
        if (cancelled) { stepTalkingRef.current = false; setChefTalking(false); return; }
        if (k >= uris.length) { setChefTalking(false); rampMusic(fullVolRef.current); after(); return; }
        setChefTalking(!!uris[k].chef);
        setChefJoking(!!uris[k].joke);
        const started = voiceRef.current.playPrepared(uris[k].uri, () => playFrom(k + 1));
        if (!started) { setChefTalking(false); rampMusic(fullVolRef.current); after(); }
      };
      playFrom(0);
    })();
    return () => {
      cancelled = true;
      stepTalkingRef.current = false;
      setChefTalking(false);
      try { voiceRef.current.stopSpeaking(); } catch (e) {}
      rampMusic(fullVolRef.current);
      stopListeningRef.current();
    };
  }, [visible, voiceLoaded, voiceOn, stepIndex, recipeId, recipeTitle, stepsKey, replay, paused, watchingHelp, progressLoaded, recipe?.prepLoading]);

  // Fresh cache per recipe / each time Cook Mode opens; make sure the ramp timer never outlives the modal.
  useEffect(() => {
    prepCacheRef.current = {};
    jokeToldRef.current = false;
    return () => {
      if (rampRef.current) { clearInterval(rampRef.current); rampRef.current = null; }
      volRef.current = MUSIC_VOL;
    };
  }, [visible, recipeId]);

  const [musicPick, setMusicPick] = useState(false);
  const pickMusic = (next) => {
    setMusicPick(false);
    setMusic(next);
    AsyncStorage.setItem(MUSIC_KEY, next).catch(() => {});
  };

  // Open where you left off (a saved place under 3 days old), else step 1. Fern waits until this is known.
  useEffect(() => {
    if (!visible) { setProgressLoaded(false); return undefined; }
    let alive = true;
    setStepIndex(0);
    setPaused(false);
    setResumedAt(0);
    setResumeIdx(0);
    setSubFor(null);
    setSubRows([]);
    setSubDone('');
    subPendingRef.current = null;
    const key = recipeKeyOf(recipe);
    const total = Array.isArray(recipe?.methodSteps) ? recipe.methodSteps.length : 0;
    AsyncStorage.getItem(PROGRESS_KEY)
      .then((raw) => {
        if (!alive) return;
        const all = raw ? JSON.parse(raw) : {};
        const p = all && key ? all[key] : null;
        // Always open on Get ready; a saved place is only offered as a jump link, never skipped to.
        if (p && p.step > 0 && p.step < total && Date.now() - (p.at || 0) < PROGRESS_MS) {
          setResumeIdx(p.step);
          setResumedAt(Math.max(1, p.step + 1 - (recipe?.hasPrep ? 1 : 0)));
        }
      })
      .catch(() => {})
      .finally(() => { if (alive) setProgressLoaded(true); });
    return () => { alive = false; };
  }, [visible, recipe?.id, recipe?.title]); // eslint-disable-line

  // Remember the step so a closed or paused recipe opens at the same place next time.
  const saveProgress = (step) => {
    const key = recipeKeyOf(recipe);
    if (!key) return;
    AsyncStorage.getItem(PROGRESS_KEY).then((raw) => {
      let all = {};
      try { all = raw ? JSON.parse(raw) || {} : {}; } catch (e) { all = {}; }
      if (step == null) delete all[key];
      else all[key] = { step, at: Date.now() };
      Object.keys(all).forEach((k) => { if (Date.now() - (all[k]?.at || 0) > PROGRESS_MS) delete all[k]; });
      return AsyncStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
    }).catch(() => {});
  };
  useEffect(() => {
    // Opening on Get ready must not wipe a saved place the person has not jumped back to yet.
    if (visible && progressLoaded && !(stepIndex === 0 && resumeIdx > 0)) saveProgress(stepIndex);
  }, [visible, progressLoaded, stepIndex]); // eslint-disable-line

  const jumpToSaved = () => { const i = resumeIdx; setResumedAt(0); setResumeIdx(0); if (i > 0) setStepIndex(i); };
  const resume = () => { setPaused(false); };

  useEffect(() => {
    if (visible) {
      setIsIngredientsOpen(false);
      setIsHelpVisible(false);
      setAskOpen(false);
      setAskText('');
      setAskAnswer('');
    }
  }, [visible, recipe?.id]);

  const chefPlayRef = useRef(0);
  if (!visible || !recipe) return null;

  const steps = Array.isArray(recipe.methodSteps) ? recipe.methodSteps : [];
  const total = steps.length;
  const currentStep = steps[stepIndex] || '';
  // Each step shows the next of the recipe's photos, starting over after the last one.
  const stepPhoto = cookPhotos.length ? cookPhotos[stepIndex % cookPhotos.length] : null;
  const isLastStep = stepIndex >= total - 1;
  const progressPct = total ? ((stepIndex + 1) / total) * 100 : 0;
  const stepTimers = findTimers(currentStep);
  // The chef's words for this step, shown under it too (the trick on the key step; plating + finish on the last).
  const chefTips = recipe.chef;
  const chefNow = (() => {
    if (!chefTips) return null;
    const lines = [];
    if (chefTips.trick && chefTips.keyStep === stepIndex - off) lines.push(chefTips.trick);
    if (isLastStep && chefTips.plate) { lines.push(chefTips.plate); if (chefTips.finish) lines.push(chefTips.finish); }
    return lines.length ? lines : null;
  })();

  const hearChef = async () => {
    if (!chefNow) return;
    if (!voiceOn) return;
    const run = ++chefPlayRef.current;
    try { voiceRef.current.stopSpeaking(); } catch (e) {}
    const voice = chefVoiceFor(localeRef.current);
    const uris = (await Promise.all(chefNow.map((line) => voiceRef.current.prepareSpeech(line, { voice }).catch(() => null)))).filter(Boolean);
    if (run !== chefPlayRef.current || !uris.length) return;
    rampMusic(MUSIC_VOL_DUCKED);
    const playAt = (k) => {
      if (run !== chefPlayRef.current || k >= uris.length) { setChefTalking(false); rampMusic(fullVolRef.current); return; }
      setChefTalking(true);
      if (!voiceRef.current.playPrepared(uris[k], () => playAt(k + 1))) { setChefTalking(false); rampMusic(fullVolRef.current); }
    };
    playAt(0);
  };

  // The chef answers out loud: he pops in, waves, and his mouth moves while he talks.
  const speakAsChef = async (text) => {
    if (!voiceOnRef.current || !text) return;
    const run = ++chefPlayRef.current;
    try { voiceRef.current.stopSpeaking(); } catch (e) {}
    const uri = await voiceRef.current.prepareSpeech(text, { voice: chefVoiceFor(localeRef.current) }).catch(() => null);
    if (!uri || run !== chefPlayRef.current) return;
    rampMusic(MUSIC_VOL_DUCKED);
    setChefJoking(false);
    setChefTalking(true);
    const done = () => { if (run === chefPlayRef.current) { setChefTalking(false); rampMusic(fullVolRef.current); } };
    if (!voiceRef.current.playPrepared(uri, done)) done();
  };

  const openAsk = (chef) => {
    setAskChef(!!chef);
    setAskAnswer('');
    setAskOpen(true);
  };

  const sendAsk = async () => {
    const q = askText.trim();
    if (!q || askBusy) return;
    Keyboard.dismiss();
    setAskBusy(true);
    setAskAnswer('');
    try {
      const a = await askWhileCooking({ recipe, stepIndex, question: q, locale, asChef: askChef });
      setAskAnswer(a);
      setAskText('');
      if (askChef) speakAsChef(a);
    } catch (e) {
      setAskAnswer(t('cook_ask_failed'));
    } finally {
      setAskBusy(false);
    }
  };

  const handleClose = () => {
    setIsHelpVisible(false);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <ImageBackground
        source={stepPhoto ? { uri: stepPhoto } : require('../../../assets/icon.png')}
        style={styles.background}
      >
        <View style={[styles.darkPanel, { paddingTop: insets.top + 12 }]}>
          <View style={styles.headerRow}>
            <Text style={styles.headerTitle} numberOfLines={1}>{recipe.title}</Text>
            <TouchableOpacity style={styles.musicBtn} activeOpacity={0.85} onPress={() => setPaused(true)} accessibilityLabel={t('cook_pause_btn')}>
              <Text style={styles.musicBtnText}>⏸</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.musicBtn} activeOpacity={0.85} onPress={toggleVoice}>
              <Text style={styles.musicBtnText}>{voiceOn ? '🗣' : '🔇'} {t(voiceOn ? 'cook_voice_on' : 'cook_voice_off')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.musicBtn} activeOpacity={0.85} onPress={() => setMusicPick((v) => !v)}>
              <Text style={styles.musicBtnText}>{music === 'off' ? '🔇' : stationEmoji(music)} {t('cook_music_' + music)}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.85} onPress={handleClose}>
              <Text style={styles.closeText}>×</Text>
            </TouchableOpacity>
          </View>
          {musicPick ? (
            <MusicStationPicker dark value={music} onPick={pickMusic} onClose={() => setMusicPick(false)} />
          ) : null}

          <View style={styles.hfRow}>
            <TouchableOpacity
              style={[styles.hfChip, handsFree ? styles.hfChipOn : null]}
              activeOpacity={0.85}
              onPress={toggleHandsFree}
              accessibilityLabel={t('cook_hf_chip')}
            >
              <Text style={styles.hfChipText}>🎙 {handsFree ? t('cook_hf_chip_on') : t('cook_hf_chip_off')}</Text>
            </TouchableOpacity>
            {hfErr ? (
              <Text style={styles.hfStatus} numberOfLines={2}>{t('cook_hf_mic_problem', { msg: hfErr })}</Text>
            ) : null}
          </View>
          {handsFree && (hfHeard || hfNote) ? (
            <Text style={styles.hfCaption} numberOfLines={4}>
              {hfHeard ? `“${hfHeard}”  ` : ''}{hfNote ? `🌿 ${hfNote}` : ''}
            </Text>
          ) : null}

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
            indicatorStyle="white"
          >
          <TouchableOpacity
            style={styles.ingredientsBar}
            activeOpacity={0.85}
            onPress={() => setIsIngredientsOpen((prev) => !prev)}
          >
            <Text style={styles.ingredientsBarText}>📋 {t('ingredients_title').toUpperCase()} ({(recipe.ingredients || []).length})</Text>
            <Text style={styles.ingredientsChevron}>{isIngredientsOpen ? '▲' : '▼'}</Text>
          </TouchableOpacity>

          {isIngredientsOpen ? (
            <ScrollView style={styles.ingredientsList} nestedScrollEnabled showsVerticalScrollIndicator persistentScrollbar indicatorStyle="white">
              {(recipe.ingredients || []).map((ingredient, idx) => (
                <TouchableOpacity key={`cook-ing-${idx}`} activeOpacity={0.6} onPress={() => openSub(idx, ingredient)} style={styles.ingRow}>
                  <Text style={[styles.ingredientItemText, { flex: 1 }]}>- {ingredient}</Text>
                  <Text style={styles.ingSwap}>⇄</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}

          {resumedAt > 1 && resumeIdx > 0 && stepIndex === 0 ? (
            <View style={styles.resumeRow}>
              <Text style={styles.resumeText}>↩ {t('cook_was_on', { n: resumedAt })}</Text>
              <TouchableOpacity onPress={jumpToSaved} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.resumeLink}>{t('cook_jump_to', { n: resumedAt })}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {isIngredientsOpen ? <Text style={styles.subHint}>{t('cook_sub_hint')}</Text> : null}
          {subDone ? <Text style={styles.subDoneText}>✓ {subDone}</Text> : null}

          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
          </View>

          <Text style={styles.stepCounter}>{off && stepIndex === 0 ? t('cook_prep_label') : t('cook_mode_step_of', { current: stepIndex + 1 - off, total: total - off })}</Text>
          {recipe?.originalServings && recipe?.servings && String(recipe.servings) !== String(recipe.originalServings) ? (
            <Text style={styles.scaledNote}>↕ {t('scale_banner', { count: recipe.servings })}</Text>
          ) : null}
          {recipe?.stepsAdapted ? <Text style={styles.adaptedNote}>✓ {t('cook_steps_adapted')}</Text> : null}
          {off && stepIndex === 0 ? (
            recipe.prepLoading ? (
              <View style={styles.prepLoading}>
                <ActivityIndicator color="#ECF2E6" />
                <Text style={styles.prepLoadingText}>{t('cook_prep_loading')}</Text>
              </View>
            ) : (
              <View style={styles.prepList}>
                <Text style={styles.prepIntro}>{t('cook_prep_intro')}</Text>
                {(recipe.prepLines || []).map((line, i) => (
                  <View key={`prep-${i}`} style={styles.prepRow}>
                    <Text style={styles.prepBullet}>☐</Text>
                    <Text style={styles.prepText}>{line}</Text>
                  </View>
                ))}
              </View>
            )
          ) : (
            <Text style={styles.stepText}>{currentStep}</Text>
          )}

          <View style={styles.timerRow}>
            {stepTimers.map((x) => (
              <TouchableOpacity key={`st-${x.secs}`} style={styles.timerStartBtn} activeOpacity={0.85} onPress={() => startTimerSecs(x.secs)}>
                <Text style={styles.timerStartText}>⏱ {t('cook_timer_start', { label: x.label })}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.timerAddBtn} activeOpacity={0.85} onPress={pickTimer}>
              <Text style={styles.timerAddText}>{t('cook_timer_add')}</Text>
            </TouchableOpacity>
          </View>

          {timers.length ? (
            <View style={styles.timerList}>
              {timers.map((x) => (
                <View key={x.id} style={[styles.timerChip, x.done ? styles.timerChipDone : null]}>
                  <Text style={styles.timerChipText}>
                    ⏱ {x.done ? t('cook_timer_done') : clockText(x.endAt - now)}  ·  {x.label}
                  </Text>
                  <TouchableOpacity onPress={() => removeTimer(x.id)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('cancel_btn')}>
                    <Text style={styles.timerChipX}>×</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
          </ScrollView>

          <View ref={controlsRef} collapsable={false} onLayout={() => setTimeout(measureControls, 50)}>
          {skill ? (
            <TouchableOpacity style={styles.skillBtn} activeOpacity={0.85} onPress={() => setIsHelpVisible(true)}>
              <Text style={styles.skillBtnText} numberOfLines={1} adjustsFontSizeToFit>▶ {skill.label}</Text>
            </TouchableOpacity>
          ) : null}
          <View style={[styles.controlsRow, { paddingBottom: insets.bottom + 14 }]}>
            <TouchableOpacity
              style={[styles.controlBtn, stepIndex === 0 ? styles.controlBtnDisabled : null]}
              activeOpacity={0.85}
              disabled={stepIndex === 0}
              onPress={() => setStepIndex((prev) => Math.max(0, prev - 1))}
            >
              <Text style={styles.controlBtnText}>{t('cook_mode_back_btn')}</Text>
            </TouchableOpacity>

            <Text style={styles.stepFraction}>{off && stepIndex === 0 ? '✓' : `${stepIndex + 1 - off} / ${total - off}`}</Text>

            {!skill ? (
              <TouchableOpacity
                style={styles.helpBtn}
                activeOpacity={0.85}
                onPress={() => setIsHelpVisible(true)}
              >
                <Text style={styles.helpBtnText}>{t('cook_mode_help_video_btn')}</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={styles.finishBtn}
              activeOpacity={0.85}
              onPress={() => {
                if (isLastStep) {
                  saveProgress(null);
                  logGame('cook');
                  // Finishing goes straight on to the plating coach when the screen offers it.
                  if (onFinish) { setIsHelpVisible(false); onFinish(); } else handleClose();
                } else {
                  setStepIndex((prev) => Math.min(total - 1, prev + 1));
                }
              }}
            >
              <Text style={styles.finishBtnText}>
                {isLastStep ? t('cook_mode_finish_btn') : t('cook_mode_next_btn')}
              </Text>
            </TouchableOpacity>
          </View>
          </View>
        </View>
      </ImageBackground>

      {showChefFor(locale) ? <ChefPopIn talking={chefTalking} puppet={chefJoking} size={190} bottom={chefBottom} stayAfter={false} onPress={() => openAsk(true)} resetKey={`${visible ? 1 : 0}-${stepIndex}`} /> : null}

      {askOpen ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.askWrap}
          pointerEvents="box-none"
        >
          <View style={styles.askCard}>
            <View style={styles.askHead}>
              <Text style={styles.askTitle}>{askChef ? `👨‍🍳 ${t('cook_ask_chef_title')}` : `🌿 ${t('cook_ask_title')}`}</Text>
              <TouchableOpacity onPress={() => setAskOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={styles.askX}>×</Text>
              </TouchableOpacity>
            </View>
            {askBusy ? <ActivityIndicator color="#ECF2E6" style={{ marginVertical: 8 }} /> : null}
            {askAnswer ? <Text style={styles.askAnswer}>{askAnswer}</Text> : null}
            <View style={styles.askRow}>
              <TextInput
                style={styles.askInput}
                value={askText}
                onChangeText={setAskText}
                placeholder={t(askChef ? 'cook_ask_chef_ph' : 'cook_ask_placeholder')}
                placeholderTextColor="rgba(236,242,230,0.55)"
                maxLength={300}
                returnKeyType="send"
                onSubmitEditing={sendAsk}
              />
              <TouchableOpacity style={styles.askSend} onPress={sendAsk} disabled={askBusy} activeOpacity={0.85}>
                <Text style={styles.askSendText}>{t('cook_ask_send')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      ) : (
        <>
          <TouchableOpacity
            style={[styles.askFab, { bottom: fabBottom }]}
            activeOpacity={0.85}
            onPress={() => openAsk(false)}
            accessibilityLabel={t('cook_ask_title')}
          >
            <Text style={styles.askFabText}>🌿</Text>
          </TouchableOpacity>
          {showChefFor(locale) && !chefTalking ? (
            <TouchableOpacity
              style={[styles.askFab, styles.chefFab, { bottom: fabBottom }]}
              activeOpacity={0.85}
              onPress={() => openAsk(true)}
              accessibilityLabel={t('chef_ask_a11y')}
            >
              <ChefFace style={{ width: 96, height: 96, marginTop: 36 }} />
            </TouchableOpacity>
          ) : null}
        </>
      )}

      {subFor ? (
        <View style={styles.askWrap} pointerEvents="box-none">
          <View style={styles.askCard}>
            <View style={styles.askHead}>
              <Text style={styles.askTitle} numberOfLines={2}>⇄ {t('cook_sub_title', { item: subFor.line })}</Text>
              <TouchableOpacity onPress={() => { setSubFor(null); subPendingRef.current = null; }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={styles.askX}>×</Text>
              </TouchableOpacity>
            </View>
            {subBusy ? <ActivityIndicator color="#ECF2E6" style={{ marginVertical: 8 }} /> : null}
            {subErr ? <Text style={styles.askAnswer}>{subErr}</Text> : null}
            <ScrollView style={{ maxHeight: 320 }}>
              {subRows.map((row, i) => (
                <TouchableOpacity key={`sub-${i}`} style={styles.subRow} activeOpacity={0.8} onPress={() => { subPendingRef.current = null; applySub(subFor.idx, row); }}>
                  <Text style={styles.subName}>{i + 1}. {row.amount ? `${row.amount} ` : ''}{row.name}</Text>
                  {row.note ? <Text style={styles.subNote}>{row.note}</Text> : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
            {subRows.length ? <Text style={styles.subFoot}>{t('cook_sub_foot')}</Text> : null}
          </View>
        </View>
      ) : null}

      {paused ? (
        <View style={styles.pauseWrap}>
          <View style={styles.pauseCard}>
            <Text style={styles.pauseIcon}>⏸</Text>
            <Text style={styles.pauseTitle}>{t('cook_paused_title')}</Text>
            <Text style={styles.pauseBody}>{t('cook_paused_body', { n: Math.max(1, stepIndex + 1 - off), total: total - off })}</Text>
            {timers.some((x) => !x.done) ? <Text style={styles.pauseBody}>{t('cook_paused_timers')}</Text> : null}
            <TouchableOpacity style={styles.pauseResume} activeOpacity={0.85} onPress={resume}>
              <Text style={styles.pauseResumeText}>▶ {t('cook_resume_btn')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.pauseLeave} activeOpacity={0.85} onPress={() => { setPaused(false); handleClose(); }}>
              <Text style={styles.pauseLeaveText}>{t('cook_leave_btn')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <TechniqueHelpModal
        visible={isHelpVisible}
        recipeTitle={recipe.title}
        step={currentStep}
        user={user}
        skill={skill}
        onOpenVideo={watch}
        onClose={() => setIsHelpVisible(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  ingRow: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  ingSwap: { color: '#C8D6BE', fontSize: 16, paddingHorizontal: 8 },
  subHint: { color: '#C8D6BE', fontSize: 12, marginTop: 6 },
  subDoneText: { color: '#B5E3A8', fontSize: 14, fontWeight: '700', marginTop: 8 },
  subRow: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 8 },
  subName: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  subNote: { color: '#C8D6BE', fontSize: 13, lineHeight: 18, marginTop: 3 },
  subFoot: { color: '#C8D6BE', fontSize: 12, marginTop: 10 },
  resumeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(78,122,84,0.45)' },
  resumeText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', flex: 1 },
  resumeLink: { color: '#ECF2E6', fontSize: 14, fontWeight: '700', textDecorationLine: 'underline', marginLeft: 10 },
  pauseWrap: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(10,16,10,0.9)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  pauseCard: { width: '100%', maxWidth: 420, padding: 24, borderRadius: 22, backgroundColor: '#2F4535', alignItems: 'center' },
  pauseIcon: { fontSize: 44 },
  pauseTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', marginTop: 8 },
  pauseBody: { color: '#ECF2E6', fontSize: 16, lineHeight: 22, textAlign: 'center', marginTop: 10 },
  pauseResume: { marginTop: 22, alignSelf: 'stretch', height: 54, borderRadius: 27, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center' },
  pauseResumeText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  pauseLeave: { marginTop: 12, alignSelf: 'stretch', height: 48, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  pauseLeaveText: { color: '#ECF2E6', fontSize: 16, fontWeight: '700' },
  hfRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  hfChip: { paddingHorizontal: 14, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  hfChipOn: { backgroundColor: '#4E7A54' },
  hfChipText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  hfStatus: { flex: 1, color: '#C8D6BE', fontSize: 12, lineHeight: 16 },
  hfCaption: { color: '#ECF2E6', fontSize: 14, lineHeight: 20, marginTop: 8 },
  timerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  timerStartBtn: { paddingHorizontal: 14, height: 40, borderRadius: 20, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center' },
  timerStartText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  timerAddBtn: { paddingHorizontal: 14, height: 40, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  timerAddText: { color: '#ECF2E6', fontSize: 14, fontWeight: '700' },
  timerList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  timerChip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)' },
  timerChipDone: { backgroundColor: '#C0392B' },
  timerChipText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timerChipX: { color: '#FFFFFF', fontSize: 22, lineHeight: 24 },
  askFab: { position: 'absolute', right: 18, width: 56, height: 56, borderRadius: 28, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  askFabText: { fontSize: 26 },
  chefFab: { right: 82, backgroundColor: '#FFF8EC', borderWidth: 2, borderColor: '#FFD27A', overflow: 'hidden' },
  askWrap: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end' },
  askCard: { margin: 12, padding: 14, borderRadius: 18, backgroundColor: 'rgba(30,50,36,0.96)' },
  askHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  askTitle: { color: '#ECF2E6', fontSize: 16, fontWeight: '700' },
  askX: { color: '#ECF2E6', fontSize: 24, lineHeight: 26 },
  askAnswer: { color: '#FFFFFF', fontSize: 16, lineHeight: 22, marginVertical: 8 },
  askRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  askInput: { flex: 1, height: 44, borderRadius: 12, paddingHorizontal: 12, color: '#FFFFFF', backgroundColor: 'rgba(255,255,255,0.14)', fontSize: 16 },
  askSend: { paddingHorizontal: 16, height: 44, borderRadius: 12, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center' },
  askSendText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  musicBtn: {
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  musicBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  background: {
    flex: 1,
    backgroundColor: '#000000',
  },
  darkPanel: {
    maxHeight: '100%',
    backgroundColor: 'rgba(10,16,10,0.86)',
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    flex: 1,
    color: '#ECF2E6',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 20,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: '#ECF2E6',
    fontSize: 20,
    lineHeight: 22,
  },
  ingredientsBar: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    paddingVertical: 12,
  },
  ingredientsBarText: {
    color: '#C8D6BE',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
    letterSpacing: 1,
  },
  ingredientsChevron: {
    color: '#C8D6BE',
    fontSize: 12,
  },
  ingredientsList: {
    maxHeight: 320,
    marginTop: 4,
  },
  ingredientItemText: {
    color: '#C8D6BE',
    fontFamily: 'Jost-Regular',
    fontSize: 13,
    lineHeight: 22,
  },
  progressTrack: {
    marginTop: 22,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.14)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#3F9142',
    borderRadius: 2,
  },
  stepCounter: {
    marginTop: 14,
    textAlign: 'center',
    color: '#5FBF63',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
    letterSpacing: 2,
  },
  scaledNote: { color: '#F1E9D8', fontFamily: 'Jost-Bold', fontSize: 13, textAlign: 'center', marginTop: 4 },
  adaptedNote: { color: '#C8D6BE', fontFamily: 'Jost-SemiBold', fontSize: 12, textAlign: 'center', marginTop: 2 },
  prepLoading: { marginTop: 16, alignItems: 'center', gap: 8 },
  prepLoadingText: { color: '#ECF2E6', fontFamily: 'Jost-SemiBold', fontSize: 15 },
  prepList: { marginTop: 10 },
  prepIntro: { color: '#ECF2E6', fontFamily: 'PlayfairDisplay-Bold', fontSize: 19, textAlign: 'center', marginBottom: 10 },
  prepRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 7 },
  prepBullet: { color: '#5FBF63', fontSize: 16, width: 24, lineHeight: 22 },
  prepText: { flex: 1, color: '#ECF2E6', fontFamily: 'Jost-SemiBold', fontSize: 16, lineHeight: 22 },
  chefBadge: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, borderWidth: 1.5, borderColor: 'rgba(255,201,77,0.7)', backgroundColor: 'rgba(255,201,77,0.12)', paddingVertical: 9, paddingHorizontal: 16 },
  chefBadgeOn: { backgroundColor: 'rgba(255,201,77,0.28)', borderColor: '#FFD27A' },
  chefBadgeIcon: { fontSize: 20 },
  chefBadgeFace: { width: 48, height: 48, marginVertical: -12, marginLeft: -8 },
  chefBadgeText: { color: '#FFD27A', fontSize: 15, fontFamily: 'Jost-Bold' },
  chefDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#FF6B5B' },
  chefCard: { marginTop: 14, backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,201,77,0.55)', padding: 12 },
  chefLabel: { color: '#FFD27A', fontSize: 12, fontFamily: 'Jost-Bold', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 4 },
  chefText: { color: '#F7FAF3', fontSize: 16, fontFamily: 'Jost-Medium', lineHeight: 22, marginTop: 4 },
  stepText: {
    marginTop: 10,
    textAlign: 'center',
    color: '#ECF2E6',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 20,
    lineHeight: 28,
  },
  bodyScroll: { flexGrow: 0, flexShrink: 1 },
  bodyScrollContent: { paddingBottom: 76 },
  controlsRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  controlBtn: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  controlBtnDisabled: {
    opacity: 0.4,
  },
  controlBtnText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
  },
  stepFraction: {
    color: '#66795F',
    fontFamily: 'Jost-Regular',
    fontSize: 13,
  },
  skillBtn: { marginBottom: 10, height: 46, borderRadius: 23, borderWidth: 1, borderColor: '#C8D6BE', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  skillBtnText: { color: '#FFFFFF', fontFamily: 'Jost-Bold', fontSize: 15 },
  helpBtn: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  helpBtnText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
  },
  finishBtn: {
    borderRadius: 999,
    backgroundColor: '#4E7A54',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  finishBtnText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
  },
});

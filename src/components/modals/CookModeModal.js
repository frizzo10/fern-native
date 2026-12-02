import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import useLanguage from '../../hooks/useLanguage';
import TechniqueHelpModal from './TechniqueHelpModal';
import { useFernVoice } from '../../hooks/useFernVoice';
import { askWhileCooking } from '../../services/cookAskService';
import { keepScreenOn, letScreenSleep } from '../../utils/keepAwake';
import { useContinuousMic } from '../../hooks/useContinuousMic';
import { playWorkSound } from '../../utils/workSounds';
import { addTimer, clockText, dropNotifSoon, findTimers, getTimers, markDone, removeTimer, subscribeTimers } from '../../utils/cookTimers';

// Quiet background music while cooking (same three loops as the Alexa Cook Mode).
const MUSIC_BASE = 'https://app.clickpickandcook.com/assets/music/';
const MUSIC_ORDER = ['jazz', 'acoustic', 'lofi', 'off'];
const MUSIC_KEY = 'fern_cook_music';
const VOICE_KEY = 'fern_cook_voice'; // 'on' | 'off' (device-only): Fern reads each step aloud
const MUSIC_VOL = 0.3;
const MUSIC_VOL_DUCKED = 0.07;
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function CookModeModal({ visible, recipe, user, onClose }) {
  const { t, locale } = useLanguage();
  const insets = useSafeAreaInsets();
  const [stepIndex, setStepIndex] = useState(0);
  const [isIngredientsOpen, setIsIngredientsOpen] = useState(false);
  const [isHelpVisible, setIsHelpVisible] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [askAnswer, setAskAnswer] = useState('');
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
  const volRef = useRef(MUSIC_VOL);
  const [replay, setReplay] = useState(0);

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
  const [handsFree, setHandsFree] = useState(false);
  const [hfState, setHfState] = useState('idle'); // idle | listen | think | talk
  const [hfHeard, setHfHeard] = useState('');
  const [hfNote, setHfNote] = useState('');
  const [hfErr, setHfErr] = useState('');
  const handsRef = useRef(false);
  handsRef.current = handsFree && visible;
  const voiceOnRef = useRef(true);
  voiceOnRef.current = voiceOn;
  const loopRef = useRef(0);
  const waitRef = useRef(null);
  const talkingRef = useRef(0);
  const stepRef = useRef(0);
  stepRef.current = stepIndex;
  const recipeRef = useRef(recipe);
  recipeRef.current = recipe;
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
    if (!visible || !musicLoaded || music === 'off' || handsFree) {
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
  }, [visible, music, musicLoaded, handsFree]);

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
  const speakLine = async (text) => {
    if (!text) return;
    setHfNote(text);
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
      rampMusic(MUSIC_VOL);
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

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(HANDS_KEY).then((v) => { if (alive && v === 'on') setHandsFree(true); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const toggleHandsFree = async () => {
    const next = !handsFree;
    setHandsFree(next);
    setHfErr('');
    AsyncStorage.setItem(HANDS_KEY, next ? 'on' : 'off').catch(() => {});
    handsRef.current = next && visible;
    if (!next) { await stopListening(); setHfState('idle'); return; }
    await stopListening();
    await speakLine(t('cook_hf_hello')); // ends the step being read (talkingRef keeps its end from opening the mic)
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
    if (!visible || !voiceLoaded || !stepList.length) return undefined;
    let cancelled = false;
    const after = () => { if (!cancelled && handsRef.current) startListeningRef.current(); };
    if (!voiceOn) {
      after();
      return () => { cancelled = true; stopListeningRef.current(); };
    }
    const lineFor = (i) => {
      const body = String(stepList[i] || '').trim();
      if (!body) return '';
      const parts = [];
      if (i === 0) parts.push(t('cook_voice_start', { title: recipeTitle || '' }));
      parts.push(t('cook_voice_step', { n: i + 1 }));
      parts.push(body);
      if (i === stepList.length - 1) parts.push(t('cook_voice_done'));
      return parts.join(' ');
    };
    const getUri = (i) => {
      if (i < 0 || i >= stepList.length) return Promise.resolve(null);
      const cache = prepCacheRef.current;
      if (!cache[i]) cache[i] = voiceRef.current.prepareSpeech(lineFor(i)).catch(() => null);
      return cache[i];
    };
    (async () => {
      await stopListeningRef.current();
      const uri = await getUri(stepIndex);
      getUri(stepIndex + 1); // have the next one ready
      if (cancelled) return;
      if (!uri) { after(); return; }
      rampMusic(MUSIC_VOL_DUCKED);
      setHfState((s) => (handsRef.current ? 'talk' : s));
      const started = voiceRef.current.playPrepared(uri, () => { if (!cancelled) { rampMusic(MUSIC_VOL); after(); } });
      if (!started) { rampMusic(MUSIC_VOL); after(); }
    })();
    return () => {
      cancelled = true;
      try { voiceRef.current.stopSpeaking(); } catch (e) {}
      rampMusic(MUSIC_VOL);
      stopListeningRef.current();
    };
  }, [visible, voiceLoaded, voiceOn, stepIndex, recipeId, recipeTitle, stepsKey, replay]);

  // Fresh cache per recipe / each time Cook Mode opens; make sure the ramp timer never outlives the modal.
  useEffect(() => {
    prepCacheRef.current = {};
    return () => {
      if (rampRef.current) { clearInterval(rampRef.current); rampRef.current = null; }
      volRef.current = MUSIC_VOL;
    };
  }, [visible, recipeId]);

  const cycleMusic = () => {
    const next = MUSIC_ORDER[(MUSIC_ORDER.indexOf(music) + 1) % MUSIC_ORDER.length];
    setMusic(next);
    AsyncStorage.setItem(MUSIC_KEY, next).catch(() => {});
  };

  useEffect(() => {
    if (visible) {
      setStepIndex(0);
      setIsIngredientsOpen(false);
      setIsHelpVisible(false);
      setAskOpen(false);
      setAskText('');
      setAskAnswer('');
    }
  }, [visible, recipe?.id]);

  if (!visible || !recipe) return null;

  const steps = Array.isArray(recipe.methodSteps) ? recipe.methodSteps : [];
  const total = steps.length;
  const currentStep = steps[stepIndex] || '';
  const isLastStep = stepIndex >= total - 1;
  const progressPct = total ? ((stepIndex + 1) / total) * 100 : 0;
  const stepTimers = findTimers(currentStep);

  const sendAsk = async () => {
    const q = askText.trim();
    if (!q || askBusy) return;
    Keyboard.dismiss();
    setAskBusy(true);
    setAskAnswer('');
    try {
      const a = await askWhileCooking({ recipe, stepIndex, question: q, locale });
      setAskAnswer(a);
      setAskText('');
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
        source={recipe.image ? { uri: recipe.image } : require('../../../assets/icon.png')}
        style={styles.background}
      >
        <View style={[styles.darkPanel, { paddingTop: insets.top + 12 }]}>
          <View style={styles.headerRow}>
            <Text style={styles.headerTitle} numberOfLines={1}>{recipe.title}</Text>
            <TouchableOpacity style={styles.musicBtn} activeOpacity={0.85} onPress={toggleVoice}>
              <Text style={styles.musicBtnText}>{voiceOn ? '🗣' : '🔇'} {t(voiceOn ? 'cook_voice_on' : 'cook_voice_off')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.musicBtn} activeOpacity={0.85} onPress={cycleMusic}>
              <Text style={styles.musicBtnText}>{music === 'off' ? '🔇' : '🎵'} {handsFree && music !== 'off' ? t('cook_music_paused') : t('cook_music_' + music)}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.85} onPress={handleClose}>
              <Text style={styles.closeText}>×</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.hfRow}>
            <TouchableOpacity
              style={[styles.hfChip, handsFree ? styles.hfChipOn : null]}
              activeOpacity={0.85}
              onPress={toggleHandsFree}
              accessibilityLabel={t('cook_hf_chip')}
            >
              <Text style={styles.hfChipText}>🎙 {t('cook_hf_chip')} {handsFree ? t('cook_hf_on') : t('cook_hf_off')}</Text>
            </TouchableOpacity>
            <Text style={styles.hfStatus} numberOfLines={2}>
              {hfErr
                ? t('cook_hf_mic_problem', { msg: hfErr })
                : !handsFree
                  ? t('cook_hf_off_hint')
                  : hfState === 'think'
                    ? t('cook_hf_think')
                    : hfState === 'talk'
                      ? t('cook_hf_talk')
                      : t('cook_hf_listen')}
            </Text>
          </View>
          {handsFree && (hfHeard || hfNote) ? (
            <Text style={styles.hfCaption} numberOfLines={4}>
              {hfHeard ? `“${hfHeard}”  ` : ''}{hfNote ? `🌿 ${hfNote}` : ''}
            </Text>
          ) : null}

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
                <Text key={`cook-ing-${idx}`} style={styles.ingredientItemText}>- {ingredient}</Text>
              ))}
            </ScrollView>
          ) : null}

          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
          </View>

          <Text style={styles.stepCounter}>{t('cook_mode_step_of', { current: stepIndex + 1, total })}</Text>
          <Text style={styles.stepText}>{currentStep}</Text>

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

          <View style={[styles.controlsRow, { paddingBottom: insets.bottom + 14 }]}>
            <TouchableOpacity
              style={[styles.controlBtn, stepIndex === 0 ? styles.controlBtnDisabled : null]}
              activeOpacity={0.85}
              disabled={stepIndex === 0}
              onPress={() => setStepIndex((prev) => Math.max(0, prev - 1))}
            >
              <Text style={styles.controlBtnText}>{t('cook_mode_back_btn')}</Text>
            </TouchableOpacity>

            <Text style={styles.stepFraction}>{stepIndex + 1} / {total}</Text>

            <TouchableOpacity
              style={styles.helpBtn}
              activeOpacity={0.85}
              onPress={() => setIsHelpVisible(true)}
            >
              <Text style={styles.helpBtnText}>{t('cook_mode_help_video_btn')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.finishBtn}
              activeOpacity={0.85}
              onPress={() => {
                if (isLastStep) {
                  handleClose();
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
      </ImageBackground>

      {askOpen ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.askWrap}
          pointerEvents="box-none"
        >
          <View style={styles.askCard}>
            <View style={styles.askHead}>
              <Text style={styles.askTitle}>🌿 {t('cook_ask_title')}</Text>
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
                placeholder={t('cook_ask_placeholder')}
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
        <TouchableOpacity
          style={[styles.askFab, { bottom: insets.bottom + 90 }]}
          activeOpacity={0.85}
          onPress={() => setAskOpen(true)}
          accessibilityLabel={t('cook_ask_title')}
        >
          <Text style={styles.askFabText}>🌿</Text>
        </TouchableOpacity>
      )}

      <TechniqueHelpModal
        visible={isHelpVisible}
        recipeTitle={recipe.title}
        step={currentStep}
        user={user}
        onClose={() => setIsHelpVisible(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  stepText: {
    marginTop: 10,
    textAlign: 'center',
    color: '#ECF2E6',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 20,
    lineHeight: 28,
  },
  controlsRow: {
    marginTop: 22,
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

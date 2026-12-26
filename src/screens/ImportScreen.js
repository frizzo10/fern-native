// ImportScreen.js — Fern Native
// Import a recipe from a URL, a video link, pasted text, or a photo of a
// recipe card. Matches the web app's Import feature (index.html doImport())
// method-for-method -- this is the same feature, just previously missing
// from the native app entirely.

import React, { useRef, useState } from 'react';
import { termLabel } from '../utils/terms';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useLanguage from '../hooks/useLanguage';
import { useSync } from '../hooks/useSync';
import { pickPhotoFromCamera, pickPhotoFromLibrary } from '../services/photoPickerService';
import { captureFlyerPhoto, glassesAvailable } from '../services/glasses';
import { takeSharedPhoto } from '../services/sharedPhotoBus';
import { useContinuousMic } from '../hooks/useContinuousMic';
import { useFernVoice } from '../hooks/useFernVoice';

// Hands-free with the glasses: what counts as "take the picture" and as "stop listening" (EN + ES).
const SNAP_RE = /\b(take (a |the )?(picture|photo|pic|shot)|snap( it| this)?|find (me )?a recipe|recipe for (this|that|it)|what can i make|scan (this|it)|toma (una |la )?foto|saca (una )?foto|busca (una )?receta|receta (de|para) (esto|eso))\b/i;
const STOP_LISTEN_RE = /\b(stop listening|stop|never ?mind|cancel|be quiet|deja de escuchar|para|cancela)\b/i;
import { fetchRecipeImage } from '../utils/recipeImage';
import SaveToCookbookModal from '../components/modals/SaveToCookbookModal';
import UpgradeGateModal from '../components/UpgradeGateModal';
import useEntitlement from '../hooks/useEntitlement';
import { TIERS } from '../constants/tiers';
import { recipeLimitReached } from '../utils/freeLimits';
import { importFromUrl, importFromVideo, importFromCard, importFromText, importFromDishPhoto } from '../services/importService';
import { uploadPhoto } from '../services/uploadPhotoService';

const C = {
  forest: '#3F5645',
  orange: '#4E7A54',
  parch: '#F7FAF3',
  ink: '#2F4535',
  brown: '#6B7F66',
  card: '#FFFFFF',
  border: '#E8E0D0',
};

// Ingredients/steps can come back as plain strings or as {amount, unit, item} objects.
const lineText = (x) => {
  if (x == null) return '';
  if (typeof x === 'string') return x;
  return [x.amount, x.unit, x.item || x.name || x.text].filter(Boolean).join(' ');
};

// Opened from the Find tab: initialMode picks one method (no tab row then), initialUrl + autoStart
// import a pasted link straight away.
export default function ImportScreen({ user, onBack, onImported, initialMode, initialUrl, autoStart, sharedAt }) {
  const { t, locale } = useLanguage();
  const { pushChangedFromStorage, pull, data } = useSync(user);
  const [pickerOpen, setPickerOpen] = useState(false);
  const { hasAccess } = useEntitlement();
  const [limitGate, setLimitGate] = useState(false);
  async function openSavePicker() {
    if (!hasAccess(TIERS.PRO) && (await recipeLimitReached())) { setLimitGate(true); return; }
    // The cookbook choice is a panel on the page (a native sheet on top froze on iOS).
    setBookPick((v) => !v);
    setTimeout(() => scrollRef.current?.scrollToEnd?.({ animated: true }), 300);
  }
  const [bookPick, setBookPick] = useState(false);
  const scrollRef = useRef(null);

  const [mode, setMode] = useState(initialMode || 'url'); // 'url' | 'video' | 'text' | 'card' | 'dish'
  const lockMode = !!initialMode;
  const [url, setUrl] = useState(initialMode === 'url' ? (initialUrl || '') : '');
  const [videoUrl, setVideoUrl] = useState(initialMode === 'video' ? (initialUrl || '') : '');
  const [text, setText] = useState('');
  const [cardPhoto, setCardPhoto] = useState(null); // {uri, base64, mimeType}
  const [dishPhoto, setDishPhoto] = useState(null); // a photo of finished food
  const [loading, setLoading] = useState(false);
  const [previewRecipe, setPreviewRecipe] = useState(null);
  // "Edit before saving": a draft of the read recipe; one line per ingredient / step.
  const [draft, setDraft] = useState(null);
  const startEdit = () => {
    const r = previewRecipe || {};
    setDraft({
      title: r.title || '',
      time: r.time || '',
      servings: r.servings ? String(r.servings) : '',
      ingredients: (r.ingredients || []).map(lineText).filter(Boolean).join('\n'),
      instructions: (r.instructions || []).map(lineText).filter(Boolean).join('\n'),
      notes: r.notes || '',
    });
  };
  // A new or cleared preview always starts out of edit mode.
  React.useEffect(() => { setDraft(null); }, [previewRecipe === null]);
  const splitLines = (txt) => String(txt || '').split('\n').map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  const finishEdit = () => {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) { Alert.alert(t('import_edit_need_title')); return; }
    const sv = parseInt(draft.servings, 10);
    setPreviewRecipe((r) => ({
      ...r,
      title,
      time: draft.time.trim(),
      servings: sv > 0 ? sv : undefined,
      ingredients: splitLines(draft.ingredients),
      instructions: splitLines(draft.instructions),
      notes: draft.notes.trim(),
    }));
    setDraft(null);
  };
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const t0Ref = useRef(0);
  const [trace, setTrace] = useState([]);
  const tr = (label) => setTrace((prev) => [...prev, `${((Date.now() - t0Ref.current) / 1000).toFixed(1)}s ${label}`]);
  const pendingRef = useRef(false); // set the moment Save is tapped in the picker
  const savingRef = useRef(false); // blocks a second tap while the first save is still starting
  const [syncState, setSyncState] = useState('ok'); // 'syncing' | 'ok' | 'failed' (after a save)
  const [savedInfo, setSavedInfo] = useState(null); // { title, book } once a save really finished

  async function handleImport() {
    setLoading(true);
    setSavedInfo(null);
    try {
      let recipe;
      if (mode === 'url') {
        if (!url.trim()) return Alert.alert(t('import_enter_url'));
        let u = url.trim();
        if (!u.startsWith('http')) u = 'https://' + u;
        recipe = await importFromUrl(u, locale);
        recipe.sourceUrl = recipe.sourceUrl || u;
      } else if (mode === 'video') {
        if (!videoUrl.trim()) return Alert.alert(t('import_enter_video'));
        let u = videoUrl.trim();
        if (!u.startsWith('http')) u = 'https://' + u;
        recipe = await importFromVideo(u, locale);
        recipe.sourceUrl = recipe.sourceUrl || u;
      } else if (mode === 'dish') {
        if (!dishPhoto) return Alert.alert(t('import_take_photo_first'));
        recipe = await importFromDishPhoto({ base64: dishPhoto.base64, mimeType: dishPhoto.mimeType, locale });
        recipe.notes = ''; // My Note stays empty: no auto disclaimer or AI tips (Frank, 2026-12-02)
        // The person's own photo is the recipe's picture. Best-effort: a failed upload
        // falls through to the usual looked-up photo below.
        try {
          const ext = /png/i.test(dishPhoto.mimeType || '') ? 'png' : 'jpg';
          const url = await uploadPhoto(`data:${dishPhoto.mimeType || 'image/jpeg'};base64,${dishPhoto.base64}`, `dish_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`, 45000);
          if (url) { recipe.image = url; recipe._cloudPhotos = [url]; }
        } catch (upErr) {
          console.warn('[import] dish photo upload failed', upErr?.message);
        }
      } else if (mode === 'card') {
        if (!cardPhoto) return Alert.alert(t('import_take_photo_first'));
        recipe = await importFromCard({ base64: cardPhoto.base64, mimeType: cardPhoto.mimeType, locale });
        // The photo the person took is the recipe's picture (never swapped for a looked-up or AI one).
        try {
          const ext = /png/i.test(cardPhoto.mimeType || '') ? 'png' : 'jpg';
          const url = await uploadPhoto(`data:${cardPhoto.mimeType || 'image/jpeg'};base64,${cardPhoto.base64}`, `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`, 45000);
          if (url) { recipe.image = url; recipe._cloudPhotos = [url]; }
        } catch (upErr) {
          console.warn('[import] card photo upload failed', upErr?.message);
        }
      } else {
        if (!text.trim()) return Alert.alert(t('import_paste_text'));
        recipe = await importFromText(text.trim(), locale);
      }
      // Photo for the recipe (the web import does the same): keep one the source gave us,
      // else look one up by title. Best-effort; a missing photo never blocks the import.
      if (!recipe.image) {
        const img = await fetchRecipeImage(`${recipe.title || ''} ${recipe.mealType || ''} food`.trim(), user?.token);
        if (img) recipe.image = img;
      }
      setPreviewRecipe(recipe);
    } catch (e) {
      if (e && e.notFood) Alert.alert(t('import_dish_not_food_title'), t('import_dish_not_food'));
      else Alert.alert(t('import_failed_title'), e.message);
    } finally {
      setLoading(false);
    }
  }

  // A link pasted into Find's box starts importing as soon as this screen opens.
  const autoRanRef = useRef(false);
  React.useEffect(() => {
    if (autoStart && initialUrl && !autoRanRef.current) { autoRanRef.current = true; handleImport(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Meta glasses (glasses test build only): look at the recipe / the plate, a short countdown, one photo,
  // then the recipe is read straight away. The photo lives only in memory (the glasses file is deleted at once).
  const [glassStep, setGlassStep] = useState(null);
  const glassAutoRef = useRef(false);
  async function handleGlassesPhoto(forDish = false) {
    if (glassStep || loading) return;
    try {
      const photo = await captureFlyerPhoto({ onStatus: setGlassStep });
      setGlassStep(null);
      const p = { uri: `data:image/jpeg;base64,${photo.base64}`, base64: photo.base64, mimeType: 'image/jpeg' };
      glassAutoRef.current = true;
      if (forDish) setDishPhoto(p); else setCardPhoto(p);
    } catch (e) {
      setGlassStep(null);
      Alert.alert(t('glasses_flyer_failed_title'), String((e && e.message) || e).slice(0, 220));
    }
  }
  React.useEffect(() => {
    if (!glassAutoRef.current) return;
    if ((mode === 'card' && cardPhoto) || (mode === 'dish' && dishPhoto)) {
      glassAutoRef.current = false;
      handleImport();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardPhoto, dishPhoto]);

  // ---- Hands-free: "Fern, take a picture of this and find a recipe" ----
  // Glasses build only. One tap on the mic, then the phone listens while this screen is open; the phrase
  // takes the glasses picture and Fern works out whether it is a written recipe or a plate of food.
  const [listenOn, setListenOn] = useState(false);
  const [listenHeard, setListenHeard] = useState('');
  const [listenNote, setListenNote] = useState('');
  const listenOnRef = useRef(false);
  const voiceBusyRef = useRef(false);
  const listenWaitRef = useRef(null);
  const listenResolve = (r) => { const w = listenWaitRef.current; listenWaitRef.current = null; if (w) w(r); };
  const onHeard = React.useCallback((x) => listenResolve({ text: String(x || '') }), []);
  const onSilent = React.useCallback(() => listenResolve({ text: '' }), []);
  const onMicErr = React.useCallback((e) => listenResolve({ text: '', err: String(e || 'mic error') }), []);
  const mic = useContinuousMic({ onTranscript: onHeard, onEmpty: onSilent, onError: onMicErr, noSpeechMs: 8000, silenceMs: 900, autoSpeakReply: false, skipIfSilent: true, locale, token: user?.token });
  const micRef = useRef(mic);
  micRef.current = mic;
  const { prepareSpeech, playPrepared, stopSpeaking } = useFernVoice({ token: user?.token, allowFree: true });
  const sayAndWait = async (line) => {
    try {
      const uri = await prepareSpeech(line);
      if (!uri) return;
      await new Promise((resolve) => {
        const safety = setTimeout(resolve, 20000);
        playPrepared(uri, () => { clearTimeout(safety); resolve(); });
      });
    } catch (e) { /* speech is a bonus; the screen still shows what is happening */ }
  };
  const listenOnce = async () => {
    const heard = new Promise((resolve) => {
      listenWaitRef.current = resolve;
      setTimeout(() => { if (listenWaitRef.current === resolve) { listenWaitRef.current = null; resolve({ text: '' }); } }, 40000);
    });
    try { await micRef.current.start(); } catch (e) { /* the wait above answers */ }
    const r = await heard;
    try { await micRef.current.stop(); } catch (e) { /* ignore */ }
    return r;
  };

  // Read the photo: a written recipe first; if that fails, treat it as a plate of food.
  const readGlassesPhoto = async (photo) => {
    let recipe = null;
    let isDish = false;
    try {
      recipe = await importFromCard({ base64: photo.base64, mimeType: photo.mimeType, locale });
      if (!recipe || !recipe.title || !(recipe.ingredients || []).length) recipe = null;
    } catch (e) { recipe = null; }
    if (recipe) {
      try {
        const url = await uploadPhoto(`data:image/jpeg;base64,${photo.base64}`, `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`, 45000);
        if (url) { recipe.image = url; recipe._cloudPhotos = [url]; }
      } catch (upErr) { /* falls through to the looked-up photo */ }
    }
    if (!recipe) {
      recipe = await importFromDishPhoto({ base64: photo.base64, mimeType: photo.mimeType, locale });
      isDish = true;
      recipe.notes = '';
      try {
        const url = await uploadPhoto(`data:image/jpeg;base64,${photo.base64}`, `dish_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`, 45000);
        if (url) { recipe.image = url; recipe._cloudPhotos = [url]; }
      } catch (upErr) { /* falls through to the looked-up photo */ }
    }
    if (!recipe.image) {
      const img = await fetchRecipeImage(`${recipe.title || ''} ${recipe.mealType || ''} food`.trim(), user?.token);
      if (img) recipe.image = img;
    }
    return { recipe, isDish };
  };

  const voiceSnap = async () => {
    if (voiceBusyRef.current) return;
    voiceBusyRef.current = true;
    setListenNote('');
    try {
      await sayAndWait(t('import_voice_hold'));
      const photo = await captureFlyerPhoto({ onStatus: setGlassStep, countdown: 2 });
      setGlassStep(null);
      const p = { uri: `data:image/jpeg;base64,${photo.base64}`, base64: photo.base64, mimeType: 'image/jpeg' };
      setLoading(true);
      setSavedInfo(null);
      sayAndWait(t('import_voice_reading'));
      const { recipe, isDish } = await readGlassesPhoto(p);
      if (isDish) { setMode('dish'); setDishPhoto(p); } else { setMode('card'); setCardPhoto(p); }
      glassAutoRef.current = false;
      setPreviewRecipe(recipe);
      setLoading(false);
      // Saving needs a tap (where to keep it), so listening stops here.
      listenOnRef.current = false;
      setListenOn(false);
      await sayAndWait(t('import_voice_found', { title: recipe.title || '' }));
    } catch (e) {
      setGlassStep(null);
      setLoading(false);
      const msg = e && e.notFood ? t('import_dish_not_food') : String((e && e.message) || e).slice(0, 160);
      setListenNote(msg);
      await sayAndWait(t('import_voice_failed'));
    } finally {
      voiceBusyRef.current = false;
    }
  };

  const runListen = async () => {
    let errs = 0;
    await sayAndWait(t('import_voice_intro'));
    while (listenOnRef.current) {
      if (voiceBusyRef.current) { await new Promise((r) => setTimeout(r, 300)); continue; }
      const r = await listenOnce();
      if (!listenOnRef.current) break;
      if (r.cancelled) continue;
      if (r.err) {
        errs += 1;
        if (errs >= 3) { setListenNote(r.err); break; }
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      errs = 0;
      const said = String(r.text || '').trim();
      if (!said) continue;
      setListenHeard(said);
      if (SNAP_RE.test(said)) { await voiceSnap(); continue; }
      if (STOP_LISTEN_RE.test(said) && said.split(/\s+/).length <= 4) { await sayAndWait(t('import_voice_off')); break; }
    }
    listenOnRef.current = false;
    setListenOn(false);
  };
  const toggleListen = () => {
    if (listenOnRef.current) {
      listenOnRef.current = false;
      setListenOn(false);
      listenResolve({ text: '', cancelled: true });
      micRef.current.stop().catch(() => {});
      stopSpeaking?.();
      return;
    }
    listenOnRef.current = true;
    setListenOn(true);
    setListenHeard('');
    setListenNote('');
    setPreviewRecipe(null);
    runListen();
  };
  React.useEffect(() => () => {
    listenOnRef.current = false;
    listenResolve({ text: '', cancelled: true });
    try { micRef.current.stop().catch(() => {}); } catch (e) { /* ignore */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- A picture shared to Fern from another app (share sheet) ----
  // App.js already shrank it; Fern reads it as a written recipe first, else as a plate of food, and shows the preview.
  const sharedRunRef = useRef(null);
  React.useEffect(() => {
    if (!sharedAt || sharedRunRef.current === sharedAt) return;
    sharedRunRef.current = sharedAt;
    const p = takeSharedPhoto();
    if (!p || !p.base64) return;
    (async () => {
      setLoading(true);
      setSavedInfo(null);
      setPreviewRecipe(null);
      setDishPhoto(p);
      try {
        const { recipe, isDish } = await readGlassesPhoto(p);
        if (isDish) { setMode('dish'); setDishPhoto(p); } else { setMode('card'); setCardPhoto(p); setDishPhoto(null); }
        glassAutoRef.current = false;
        setPreviewRecipe(recipe);
      } catch (e) {
        const msg = e && e.notFood ? t('import_dish_not_food') : String((e && e.message) || e).slice(0, 200);
        Alert.alert(t('import_shared_failed_title'), msg);
      } finally {
        setLoading(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedAt]);

  const listenRow = !glassesAvailable ? null : (
    <View style={[s.glassBox, { alignItems: 'stretch' }]}>
      <TouchableOpacity style={[s.glassBtn, { marginTop: 0 }, listenOn && { backgroundColor: '#4E7A54' }]} onPress={toggleListen}>
        <Text style={[s.glassBtnText, listenOn && { color: '#fff' }]}>{listenOn ? t('import_voice_on') : t('import_voice_btn')}</Text>
      </TouchableOpacity>
      <Text style={s.glassHint}>{listenOn ? t('import_voice_say') : t('import_voice_sub')}</Text>
      {listenOn && listenHeard ? <Text style={s.glassHint}>“{listenHeard}”</Text> : null}
      {listenNote ? <Text style={[s.glassHint, { color: '#B3261E' }]}>{listenNote}</Text> : null}
    </View>
  );

  const glassesRow = (forDish) => (!glassesAvailable ? null : glassStep ? (
    <View style={s.glassBox}>
      <ActivityIndicator color="#4E7A54" />
      <Text style={s.glassBoxText}>
        {glassStep.step === 'connect' ? t('glasses_flyer_connecting')
          : glassStep.n > 0 ? t('glasses_flyer_look', { n: glassStep.n }) : t('glasses_flyer_snap')}
      </Text>
      <Text style={s.glassHint}>{forDish ? t('import_glasses_hint_dish') : t('import_glasses_hint_card')}</Text>
    </View>
  ) : (
    <TouchableOpacity style={s.glassBtn} onPress={() => handleGlassesPhoto(forDish)} disabled={loading}>
      <Text style={s.glassBtnText}>{t('import_glasses_btn')}</Text>
    </TouchableOpacity>
  ));

  async function handlePickPhoto(fromCamera, forDish = false) {
    const opts = forDish ? { maxWidth: 1600, quality: 0.6 } : { maxWidth: 2000, quality: 0.7 };
    const result = fromCamera ? await pickPhotoFromCamera(opts) : await pickPhotoFromLibrary(opts);
    if (result.permissionDenied) {
      Alert.alert(t('import_permission_needed'));
      return;
    }
    if (result.canceled || !result.photo) return;
    if (forDish) setDishPhoto(result.photo); else setCardPhoto(result.photo);
  }

  // Which cookbook / cuisine / meal type, like the web app's save dialog.
  async function handleSave({ bookId, cuisine, mealType } = {}) {
    if (savingRef.current) return;
    if (!previewRecipe) {
      setSaveError(t('import_save_lost'));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const storedSaved = JSON.parse((await AsyncStorage.getItem('rv4_saved')) || '[]');
      const baseSaved = Array.isArray(storedSaved) ? storedSaved : [];
      const dupe = baseSaved.some((r) => r && r.title === previewRecipe.title && (r._bookIds || []).join() === (bookId ? String(bookId) : ''));
      const newId = `import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const existingRow = dupe ? baseSaved.find((r) => r && r.title === previewRecipe.title && (r._bookIds || []).join() === (bookId ? String(bookId) : '')) : null;
      const savedId = existingRow && existingRow.id != null ? existingRow.id : newId;
      const updatedSaved = dupe ? baseSaved : [
        ...baseSaved,
        {
          id: newId,
          _addedAt: Date.now(),
          title: previewRecipe.title,
          emoji: previewRecipe.emoji || '🍽️',
          image: previewRecipe.image || null,
          ...(Array.isArray(previewRecipe._cloudPhotos) && previewRecipe._cloudPhotos.length ? { _cloudPhotos: previewRecipe._cloudPhotos } : {}),
          cuisine: cuisine || previewRecipe.cuisine,
          mealType: mealType || previewRecipe.mealType,
          ...(bookId ? { _bookIds: [bookId] } : {}),
          time: previewRecipe.time,
          difficulty: previewRecipe.difficulty,
          description: previewRecipe.description,
          ingredients: previewRecipe.ingredients || [],
          instructions: previewRecipe.instructions || [],
          servings: previewRecipe.servings || undefined,
          note: previewRecipe.notes || '',
          sourceUrl: previewRecipe.sourceUrl || '',
          photoSearch: previewRecipe.photoSearch || '',
        },
      ];
      tr('read done');
      await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
      tr('written to phone');

      // The recipe is on the phone: show the confirmation right now. Syncing the whole library
      // to the server is slow (it was holding the screen for 30 s), so it runs in the background.
      const bookRow = bookId ? (data?.books || []).find((b) => String(b?.id ?? b?.uuid ?? b?.book_id) === String(bookId)) : null;
      const bookName = (bookRow && (bookRow.title || bookRow.name || bookRow.book_title)) || t('my_recipes_option');
      setSavedInfo({ title: previewRecipe.title, book: bookName, id: savedId });
      setSyncState('syncing');
      setPreviewRecipe(null);
      setUrl(''); setVideoUrl(''); setText(''); setCardPhoto(null); setDishPhoto(null);

      (async () => {
        // Push, and only pull if the push worked: pulling after a failed push would replace the
        // phone's list with the server's old one and erase the new recipe.
        for (let attempt = 0; attempt < 2; attempt++) {
          // Send the new list itself (a refresh landing in between could otherwise drop the cookbook choice).
          const pushResult = await pushChangedFromStorage({ saved: updatedSaved });
          if (pushResult && !pushResult.error) {
            tr('server accepted');
            setSyncState('ok');
            pull().catch(() => {});
            return;
          }
        }
        tr('sync failed');
        setSyncState('failed');
      })();
    } catch (e) {
      // Shown on the page itself: iOS drops an Alert raised right after a Modal closes.
      setSaveError(String((e && e.message) || e));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  // Same look as the More menu: line icons instead of the emoji that the
  // translated labels start with (the labels themselves are unchanged).
  const stripEmoji = (label) => String(label).replace(/^[^\p{L}\p{N}]+/u, '').trim();
  const tabs = [
    { key: 'url', label: stripEmoji(t('import_tab_url')), icon: 'link-outline' },
    { key: 'video', label: stripEmoji(t('import_tab_video')), icon: 'videocam-outline' },
    { key: 'text', label: stripEmoji(t('import_tab_text')), icon: 'document-text-outline' },
    { key: 'card', label: stripEmoji(t('import_tab_scan')), icon: 'camera-outline' },
    { key: 'dish', label: stripEmoji(t('import_tab_dish')), icon: 'restaurant-outline' },
  ];

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} style={s.backBtn}>
          <Text style={s.backText} numberOfLines={1}>{'‹ ' + t('back')}</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>{lockMode ? (tabs.find((tb) => tb.key === mode)?.label || t('import_page_title')) : t('import_page_title')}</Text>
        <View style={{ width: 72 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {savedInfo ? (
            <View style={s.previewCard}>
              <Text style={s.savedCheck}>✓</Text>
              <Text style={s.previewTitle}>{t('import_saved_to', { book: savedInfo.book })}</Text>
              <Text style={s.previewMeta}>{savedInfo.title}</Text>
              {syncState === 'syncing' ? <Text style={s.savingText}>{t('import_syncing')}</Text> : null}
              {syncState === 'failed' ? <Text style={s.saveErrorText}>{t('import_sync_failed')}</Text> : null}
              <View style={s.previewActions}>
                <TouchableOpacity style={s.discardBtn} onPress={() => setSavedInfo(null)}>
                  <Text style={s.discardBtnText}>{t('import_another_btn')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.saveBtn} onPress={() => { const info = savedInfo; setSavedInfo(null); if (onImported) onImported(info); }}>
                  <Text style={s.saveBtnText}>{t('import_done_btn')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : previewRecipe && draft ? (
            <View style={s.previewCard}>
              <Text style={s.previewTitle}>{t('import_edit_title')}</Text>
              <Text style={s.editLabel}>{t('import_edit_name')}</Text>
              <TextInput style={s.editInput} value={draft.title} onChangeText={(v) => setDraft((d) => ({ ...d, title: v }))} maxLength={120} />
              <View style={s.editRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.editLabel}>{t('import_edit_time')}</Text>
                  <TextInput style={s.editInput} value={draft.time} onChangeText={(v) => setDraft((d) => ({ ...d, time: v }))} placeholder="30 min" placeholderTextColor={C.brown} maxLength={30} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.editLabel}>{t('import_edit_serves')}</Text>
                  <TextInput style={s.editInput} value={draft.servings} onChangeText={(v) => setDraft((d) => ({ ...d, servings: v.replace(/[^0-9]/g, '') }))} keyboardType="number-pad" placeholder="4" placeholderTextColor={C.brown} maxLength={3} />
                </View>
              </View>
              <Text style={s.editLabel}>{t('ingredientsHdr')}</Text>
              <Text style={s.editHint}>{t('import_edit_line_hint')}</Text>
              <TextInput style={[s.editInput, s.editArea]} value={draft.ingredients} onChangeText={(v) => setDraft((d) => ({ ...d, ingredients: v }))} multiline textAlignVertical="top" scrollEnabled={false} />
              <Text style={s.editLabel}>{t('instructionsHdr')}</Text>
              <Text style={s.editHint}>{t('import_edit_step_hint')}</Text>
              <TextInput style={[s.editInput, s.editArea]} value={draft.instructions} onChangeText={(v) => setDraft((d) => ({ ...d, instructions: v }))} multiline textAlignVertical="top" scrollEnabled={false} />
              <Text style={s.editLabel}>{t('import_edit_notes')}</Text>
              <TextInput style={[s.editInput, s.editNotes]} value={draft.notes} onChangeText={(v) => setDraft((d) => ({ ...d, notes: v }))} multiline textAlignVertical="top" scrollEnabled={false} />
              <View style={s.previewActions}>
                <TouchableOpacity style={s.discardBtn} onPress={() => setDraft(null)}>
                  <Text style={s.discardBtnText}>{t('cancel_btn')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.saveBtn} onPress={finishEdit}>
                  <Text style={s.saveBtnText}>{t('import_edit_done')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : previewRecipe ? (
            <View style={s.previewCard}>
              {previewRecipe.image ? (
                <Image source={{ uri: previewRecipe.image }} style={s.previewImg} />
              ) : (
                <Text style={s.previewEmoji}>{previewRecipe.emoji || '🍽️'}</Text>
              )}
              {previewRecipe.fromDishPhoto ? <Text style={s.dishBadge}>{t('import_dish_badge')}</Text> : null}
              <Text style={s.previewTitle}>{previewRecipe.title}</Text>
              {previewRecipe.fromDishPhoto && previewRecipe.description ? <Text style={s.previewMeta}>{previewRecipe.description}</Text> : null}
              <Text style={s.previewMeta}>
                {[termLabel(previewRecipe.cuisine), termLabel(previewRecipe.mealType), previewRecipe.time].filter(Boolean).join(' · ')}
              </Text>
              <Text style={s.previewCount}>
                {(previewRecipe.ingredients || []).length} {t('ingredientsHdr')} · {(previewRecipe.instructions || []).length} {t('instructionsHdr')}
              </Text>
              <Text style={s.listHdr}>{t('ingredientsHdr')}</Text>
              {(previewRecipe.ingredients || []).map((ing, i) => (
                <Text key={`ing-${i}`} style={s.listItem}>• {lineText(ing)}</Text>
              ))}
              <Text style={s.listHdr}>{t('instructionsHdr')}</Text>
              {(previewRecipe.instructions || []).map((step, i) => (
                <Text key={`step-${i}`} style={s.listItem}>{i + 1}. {lineText(step)}</Text>
              ))}
              {previewRecipe.notes ? <Text style={s.listNote}>{previewRecipe.notes}</Text> : null}
              {saving ? <Text style={s.savingText}>{t('import_saving')}</Text> : null}
              {saveError ? <Text style={s.saveErrorText}>{saveError}</Text> : null}
              <TouchableOpacity style={s.editBtn} onPress={startEdit} disabled={saving}>
                <Text style={s.editBtnText}>{t('import_edit_btn')}</Text>
              </TouchableOpacity>
              <View style={s.previewActions}>
                <TouchableOpacity style={s.discardBtn} onPress={() => { setDraft(null); setPreviewRecipe(null); }} disabled={saving}>
                  <Text style={s.discardBtnText}>{t('discard')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.saveBtn} onPress={openSavePicker} disabled={saving}>
                  {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveBtnText}>{t('saveToCookbookBtn')}</Text>}
                </TouchableOpacity>
              </View>
              {bookPick && !saving ? (
                <View style={s.bookPickPanel} testID="import-book-pick">
                  <Text style={s.bookPickTitle}>{t('save_recipe_where')}</Text>
                  {[{ id: null, name: `🏠 ${t('save_recipe_my_recipes')}` }, ...(data?.books || []).map((b) => ({
                    id: b?.id ?? b?.uuid ?? b?.book_id,
                    name: `📖 ${b?.title || b?.name || b?.book_title || ''}`,
                  })).filter((b) => b.id != null)].map((b) => (
                    <TouchableOpacity
                      key={String(b.id ?? 'mine')}
                      testID={`import-book-${b.id ?? 'mine'}`}
                      style={s.bookPickRow}
                      onPress={() => { setBookPick(false); handleSave({ bookId: b.id || null, cuisine: previewRecipe?.cuisine || '', mealType: previewRecipe?.mealType || '' }); }}
                    >
                      <Text style={s.bookPickRowText} numberOfLines={2}>{b.name}</Text>
                      <Text style={s.bookPickChevron}>›</Text>
                    </TouchableOpacity>
                  ))}
                  <View style={s.bookPickFoot}>
                    <TouchableOpacity onPress={() => { setBookPick(false); setTimeout(() => setPickerOpen(true), 250); }}>
                      <Text style={s.bookPickLink}>{t('save_more_options')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setBookPick(false)}>
                      <Text style={s.bookPickLink}>{t('cancel_btn')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>
          ) : (
            <>
              {!lockMode ? <View style={s.tabs}>
                {tabs.map((tb) => (
                  <TouchableOpacity
                    key={tb.key}
                    style={[s.tab, mode === tb.key && s.tabActive]}
                    onPress={() => setMode(tb.key)}
                  >
                    <Ionicons name={tb.icon} size={20} color={mode === tb.key ? '#ECF2E6' : C.orange} />
                    <Text style={[s.tabText, mode === tb.key && s.tabTextActive]}>{tb.label}</Text>
                  </TouchableOpacity>
                ))}
              </View> : null}

              {mode === 'url' && (
                <>
                  <Text style={s.helper}>{t('import_url_helper')}</Text>
                  <TextInput
                    style={s.input}
                    placeholder={t('import_url_placeholder')}
                    placeholderTextColor={C.brown}
                    value={url}
                    onChangeText={setUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                  />
                </>
              )}

              {mode === 'video' && (
                <>
                  <Text style={s.helper}>{t('import_video_helper')}</Text>
                  <TextInput
                    style={s.input}
                    placeholder={t('import_video_placeholder')}
                    placeholderTextColor={C.brown}
                    value={videoUrl}
                    onChangeText={setVideoUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                  />
                </>
              )}

              {mode === 'text' && (
                <>
                  <Text style={s.helper}>{t('import_text_helper')}</Text>
                  <TextInput
                    style={[s.input, s.textArea]}
                    placeholder={t('import_text_placeholder')}
                    placeholderTextColor={C.brown}
                    value={text}
                    onChangeText={setText}
                    multiline
                    textAlignVertical="top"
                  />
                </>
              )}

              {mode === 'card' && (
                <>
                  <Text style={s.helper}>{t('import_card_helper')}</Text>
                  {cardPhoto ? (
                    <Image source={{ uri: cardPhoto.uri }} style={s.cardPreviewImg} />
                  ) : (
                    <View style={s.cardPlaceholder}>
                      <Text style={s.cardPlaceholderText}>📷</Text>
                    </View>
                  )}
                  <View style={s.photoBtnRow}>
                    <TouchableOpacity style={s.photoBtn} onPress={() => handlePickPhoto(true)}>
                      <Text style={s.photoBtnText}>{t('takeAPhotoBtn')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={s.photoBtnOutline} onPress={() => handlePickPhoto(false)}>
                      <Text style={s.photoBtnOutlineText}>{t('uploadFromLibraryBtn')}</Text>
                    </TouchableOpacity>
                  </View>
                  {glassesRow(false)}
                  {listenRow}
                </>
              )}

              {mode === 'dish' && (
                <>
                  <Text style={s.helper}>{t('import_dish_helper')}</Text>
                  {dishPhoto ? (
                    <Image source={{ uri: dishPhoto.uri }} style={s.cardPreviewImg} />
                  ) : (
                    <View style={s.cardPlaceholder}>
                      <Text style={s.cardPlaceholderText}>🍽️</Text>
                    </View>
                  )}
                  <View style={s.photoBtnRow}>
                    <TouchableOpacity style={s.photoBtn} onPress={() => handlePickPhoto(true, true)}>
                      <Text style={s.photoBtnText}>{t('takeAPhotoBtn')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={s.photoBtnOutline} onPress={() => handlePickPhoto(false, true)}>
                      <Text style={s.photoBtnOutlineText}>{t('uploadFromLibraryBtn')}</Text>
                    </TouchableOpacity>
                  </View>
                  {glassesRow(true)}
                  {listenRow}
                </>
              )}

              <TouchableOpacity style={s.importBtn} onPress={handleImport} disabled={loading}>
                {loading
                  ? <ActivityIndicator color="#fff" />
                  : <Text style={s.importBtnText}>{mode === 'dish' ? t('import_dish_go') : t('importRecipeBtn')}</Text>
                }
              </TouchableOpacity>
              {loading && mode === 'dish' ? <Text style={s.savingText}>{t('import_dish_working')}</Text> : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveToCookbookModal
        visible={pickerOpen && !!previewRecipe}
        books={data?.books || []}
        initialCuisine={previewRecipe?.cuisine || ''}
        initialMealType={previewRecipe?.mealType || ''}
        isSaving={saving}
        keepMounted
        onCancel={() => setPickerOpen(false)}
        // iOS drops an Alert shown while a Modal is still closing, so close first, then save.
        onSave={(choice) => { if (pendingRef.current || savingRef.current) return; pendingRef.current = true; t0Ref.current = Date.now(); setTrace([]); tr('Save tapped'); setPickerOpen(false); setSaving(true); pendingRef.current = false; handleSave(choice); }}
      />
      <UpgradeGateModal
        visible={limitGate}
        onClose={() => setLimitGate(false)}
        tier={TIERS.PRO}
        title={t('recipe_limit_title')}
        desc={t('recipe_limit_desc')}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  glassBtn: { marginTop: 10, minHeight: 48, borderRadius: 14, borderWidth: 2, borderColor: '#4E7A54', backgroundColor: '#ECF2E6', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  glassBtnText: { color: '#2F4535', fontSize: 16, fontWeight: '700' },
  glassBox: { marginTop: 10, borderRadius: 14, borderWidth: 2, borderColor: '#4E7A54', backgroundColor: '#ECF2E6', padding: 14, alignItems: 'center' },
  glassBoxText: { color: '#2F4535', fontSize: 18, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  glassHint: { color: '#5C7262', fontSize: 14, marginTop: 6, textAlign: 'center' },
  previewImg: { width: '100%', height: 180, borderRadius: 12, marginBottom: 12 },
  safe: { flex: 1, backgroundColor: C.parch },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  backBtn: { minWidth: 72 },
  backText: { color: C.forest, fontSize: 15, fontFamily: 'Jost-SemiBold' },
  headerTitle: { color: C.ink, fontSize: 16, fontFamily: 'Playfair-Bold' },
  content: { padding: 20, paddingBottom: 60 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
  tab: {
    width: '48%', minHeight: 48, borderRadius: 16, borderWidth: 1, borderColor: '#C8D6BE', backgroundColor: '#FFF',
    paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  tabActive: { backgroundColor: C.forest, borderColor: C.forest },
  tabText: { fontSize: 13, color: '#2F4535', fontFamily: 'Jost-Bold' },
  tabTextActive: { color: '#ECF2E6' },
  helper: { color: C.brown, fontSize: 13, fontFamily: 'Jost-Regular', marginBottom: 10, lineHeight: 18 },
  input: {
    backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: C.ink, marginBottom: 16,
  },
  textArea: { minHeight: 140 },
  cardPreviewImg: { width: '100%', height: 220, borderRadius: 12, marginBottom: 12 },
  cardPlaceholder: {
    width: '100%', height: 180, borderRadius: 12, backgroundColor: '#F1EBDD',
    alignItems: 'center', justifyContent: 'center', marginBottom: 12,
  },
  cardPlaceholderText: { fontSize: 40 },
  photoBtnRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  photoBtn: { flex: 1, backgroundColor: C.forest, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  photoBtnText: { color: '#fff', fontFamily: 'Jost-Bold', fontSize: 13 },
  photoBtnOutline: { flex: 1, borderWidth: 1, borderColor: C.forest, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  photoBtnOutlineText: { color: C.forest, fontFamily: 'Jost-Bold', fontSize: 13 },
  importBtn: { backgroundColor: C.orange, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  importBtnText: { color: '#fff', fontFamily: 'Jost-Bold', fontSize: 15 },
  previewCard: {
    backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border,
    padding: 20, alignItems: 'center',
  },
  dishBadge: { alignSelf: 'center', backgroundColor: '#ECF2E6', color: C.forest, fontFamily: 'Jost-Bold', fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden', marginBottom: 8, textAlign: 'center' },
  previewEmoji: { fontSize: 40, marginBottom: 8 },
  previewTitle: { fontSize: 18, fontFamily: 'Playfair-Bold', color: C.ink, textAlign: 'center', marginBottom: 6 },
  previewMeta: { fontSize: 13, color: C.brown, fontFamily: 'Jost-Medium', marginBottom: 4 },
  listHdr: { alignSelf: 'stretch', fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase', color: C.forest, fontFamily: 'Jost-Bold', marginTop: 6, marginBottom: 8 },
  listItem: { alignSelf: 'stretch', fontSize: 15, lineHeight: 22, color: C.ink, fontFamily: 'Jost-Regular', marginBottom: 6 },
  listNote: { alignSelf: 'stretch', fontSize: 13, lineHeight: 19, color: C.brown, fontFamily: 'Jost-Regular', fontStyle: 'italic', marginTop: 6 },
  previewCount: { fontSize: 12, color: C.brown, fontFamily: 'Jost-Regular', marginBottom: 18 },
  previewActions: { flexDirection: 'row', gap: 12, width: '100%' },
  editBtn: { width: '100%', minHeight: 48, borderRadius: 12, borderWidth: 2, borderColor: C.orange, alignItems: 'center', justifyContent: 'center', marginBottom: 12, backgroundColor: '#ECF2E6' },
  editBtnText: { fontSize: 16, fontFamily: 'Jost-SemiBold', color: C.forest },
  editLabel: { alignSelf: 'stretch', fontSize: 13, fontFamily: 'Jost-SemiBold', color: C.ink, marginTop: 10, marginBottom: 4 },
  editHint: { alignSelf: 'stretch', fontSize: 12, fontFamily: 'Jost-Regular', color: C.brown, marginBottom: 4 },
  editInput: { alignSelf: 'stretch', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'Jost-Regular', color: C.ink, backgroundColor: '#fff' },
  editArea: { minHeight: 140 },
  editNotes: { minHeight: 70 },
  editRow: { flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  discardBtn: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  discardBtnText: { color: C.brown, fontFamily: 'Jost-SemiBold', fontSize: 13 },
  traceText: { color: C.brown, fontSize: 11, marginTop: 8, textAlign: 'center' },
  savedCheck: { fontSize: 44, color: C.forest, marginBottom: 8 },
  savingText: { color: C.brown, fontFamily: 'Jost-Bold', fontSize: 13, marginTop: 12, textAlign: 'center' },
  saveErrorText: { color: '#B8411A', fontFamily: 'Jost-Bold', fontSize: 13, marginTop: 12, textAlign: 'center' },
  saveBtn: { flex: 1, backgroundColor: C.forest, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontFamily: 'Jost-Bold', fontSize: 13 },
  bookPickPanel: { marginTop: 12, borderWidth: 2, borderColor: '#4E7A54', borderRadius: 14, backgroundColor: '#ECF2E6', padding: 12 },
  bookPickTitle: { fontFamily: 'Jost-Bold', fontSize: 16, color: '#2F4535', marginBottom: 8 },
  bookPickRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#C8D6BE', paddingHorizontal: 14, minHeight: 50, marginBottom: 8 },
  bookPickRowText: { flex: 1, fontFamily: 'Jost-SemiBold', fontSize: 16, color: '#2F4535' },
  bookPickChevron: { fontSize: 22, color: '#4E7A54', marginLeft: 8 },
  bookPickFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  bookPickLink: { fontFamily: 'Jost-SemiBold', fontSize: 14, color: '#3F6845', textDecorationLine: 'underline', paddingVertical: 8 },
});

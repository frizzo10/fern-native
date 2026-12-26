import { adaptSteps, ingredientsDiffer } from '../services/cookStepsService';
import { termLabel } from '../utils/terms';
import { warmPrep } from '../services/cookPrepService';
import { warmChefTips } from '../services/cookChefService';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRecipePhoto } from './RecipePhoto';
import { trackEvent } from '../services/track';
import {
  ActivityIndicator,
  Alert,
  Image,
  ImageBackground,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { getDifficultyLevel } from '../utils/recipeNormalize';
import useLanguage from '../hooks/useLanguage';
import { pickPhotoFromCamera, pickPhotoFromLibrary } from '../services/photoPickerService';
import { uploadPhoto } from '../services/uploadPhotoService';
import { createRecipeShareLink } from '../services/shareService';
import { translateRecipes } from '../services/translateService';
import ScaleRecipeModal, { ScaleSaveLinks } from './modals/ScaleRecipeModal';
import RecipeWinePairingModal from './modals/RecipeWinePairingModal';
import RecipePlatingCoachModal from './modals/RecipePlatingCoachModal';
import CookModeModal from './modals/CookModeModal';
import SaveToCookbookModal from './modals/SaveToCookbookModal';
import { lastPush } from '../hooks/useSync';
import IngredientSubstitutionModal from './modals/IngredientSubstitutionModal';
import UpgradeGateModal from './UpgradeGateModal';
import { ListAddPreviewBody } from './ListAddPreview';
import PlanOnDayPanel from './PlanOnDayPanel';
import RecipeFernHelper from './RecipeFernHelper';
import { planShoppingAdditions, setPendingSkip } from '../utils/shoppingListSync';
import AlexaHint from './AlexaHint';
import { showShoppingList } from '../services/listBus';
import { openRecipeLink } from '../services/recipeLinkBus';
import { copyAlexaPhrase } from '../services/alexaPromo';
import useEntitlement from '../hooks/useEntitlement';
import { TIERS } from '../constants/tiers';
import { recipeLimitReached } from '../utils/freeLimits';

// Magazine-style collage: blocks of [one big tile + two stacked] and [three across], repeating.
// Returns absolutely-positioned tiles { i, x, y, w, h } inside a column W wide, gap g.
function buildCollage(n, W, g) {
  const out = [];
  let i = 0;
  let y = 0;
  let feature = true;
  while (i < n) {
    const left = n - i;
    if (left === 1) {
      out.push({ i, x: 0, y, w: W, h: W * 0.62 }); i += 1; y += W * 0.62 + g;
    } else if (left === 2) {
      const w = (W - g) / 2;
      out.push({ i, x: 0, y, w, h: w * 1.15 });
      out.push({ i: i + 1, x: w + g, y, w, h: w * 1.15 });
      i += 2; y += w * 1.15 + g;
    } else if (feature) {
      const bigW = (W - g) * 0.62;
      const smallW = W - g - bigW;
      const h = W * 0.78;
      const smallH = (h - g) / 2;
      out.push({ i, x: 0, y, w: bigW, h });
      out.push({ i: i + 1, x: bigW + g, y, w: smallW, h: smallH });
      out.push({ i: i + 2, x: bigW + g, y: y + smallH + g, w: smallW, h: smallH });
      i += 3; y += h + g; feature = false;
    } else {
      const w = (W - g * 2) / 3;
      for (let k = 0; k < 3; k += 1) out.push({ i: i + k, x: k * (w + g), y, w, h: w * 1.2 });
      i += 3; y += w * 1.2 + g; feature = true;
    }
  }
  return out;
}
function collageHeight(n, W, g) {
  const tiles = buildCollage(n, W, g);
  return tiles.reduce((m, c) => Math.max(m, c.y + c.h), 0);
}

export default function RecipeDetailModal({
  onShown,
  recipe,
  onClose,
  noteText,
  onChangeNoteText,
  isSaving,
  onSaveNote,
  onSaveCopy,
  isAlreadySaved = true,
  showSavedIndicator = false,
  onDeleteRecipe,
  onAddToList,
  onSaveEdits,
  onUpdateImage,
  onSetPhotos,
  books,
  onSaveToCookbook,
  user,
}) {
  const { t, locale } = useLanguage();
  const photoUrl = useRecipePhoto(recipe?.title, recipe?.image);
  // Reader text size for ingredients + method (A-/A+ buttons). Device-only, remembered.
  const [textLevel, setTextLevel] = useState(0);
  useEffect(() => {
    AsyncStorage.getItem(TEXT_LEVEL_KEY).then((v) => {
      const n = parseInt(v, 10);
      if (n >= 0 && n < TEXT_SCALES.length) setTextLevel(n);
    }).catch(() => {});
  }, []);
  const changeTextLevel = (delta) => {
    const next = Math.max(0, Math.min(TEXT_SCALES.length - 1, textLevel + delta));
    setTextLevel(next);
    AsyncStorage.setItem(TEXT_LEVEL_KEY, String(next)).catch(() => {});
  };
  const textScale = TEXT_SCALES[textLevel];
  const [isScaleModalVisible, setIsScaleModalVisible] = useState(false);
  const [scaleAuto, setScaleAuto] = useState(null); // servings Fern asked for, scaled at once
  const [isWinePairingVisible, setIsWinePairingVisible] = useState(false);
  const [isPlatingCoachVisible, setIsPlatingCoachVisible] = useState(false);
  const [isCookModeVisible, setIsCookModeVisible] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const [isSavingEdits, setIsSavingEdits] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isSaveToCookbookVisible, setIsSaveToCookbookVisible] = useState(false);
  const [isSavingToCookbook, setIsSavingToCookbook] = useState(false);
  const [substitutionIngredient, setSubstitutionIngredient] = useState(null);
  const [substitutionIdx, setSubstitutionIdx] = useState(-1);
  // Ingredient lines the user swapped from the substitutions sheet, by index. Shown right away;
  // also saved into the recipe when this screen allows edits (onSaveEdits).
  const [ingredientOverrides, setIngredientOverrides] = useState({});
  useEffect(() => { setIngredientOverrides({}); }, [recipe?.id, recipe?.title]);
  // Scaled amounts the person chose to use ({ servings, ingredients }); stays while this recipe is open.
  const [scaledView, setScaledView] = useState(null);
  useEffect(() => { setScaledView(null); }, [recipe?.id, recipe?.title]);
  const shownIngredients = scaledView ? scaledView.ingredients : (Array.isArray(recipe?.ingredients) ? recipe.ingredients : []);
  const shownServings = scaledView ? scaledView.servings : recipe?.servings;
  // Cook Mode gets exactly the list the viewer shows: scaled amounts and swapped ingredients included.
  const cookRecipe = useMemo(() => {
    if (!recipe) return recipe;
    const base = scaledView ? scaledView.ingredients : (Array.isArray(recipe.ingredients) ? recipe.ingredients : []);
    return {
      ...recipe,
      ingredients: base.map((ing, i) => (ingredientOverrides[i] ?? ing)),
      servings: scaledView ? scaledView.servings : recipe.servings,
      // The list the method steps were written for; Cook Mode rewrites the steps when the two differ.
      originalIngredients: Array.isArray(recipe.ingredients) ? recipe.ingredients : [],
      originalServings: recipe.servings,
    };
  }, [recipe, scaledView, ingredientOverrides]);
  // Have Cook Mode's "Get ready" list waiting: fetched (and cached) once the recipe has been open a few seconds.
  useEffect(() => {
    if (!cookRecipe || !(cookRecipe.methodSteps || []).length) return undefined;
    const timer = setTimeout(() => { warmPrep(cookRecipe, locale); warmChefTips(cookRecipe, locale); }, 3000);
    return () => clearTimeout(timer);
  }, [cookRecipe?.id, cookRecipe?.title]); // eslint-disable-line
  // Scaled or swapped: get the rewritten Cook Mode steps ready now, so they are waiting when Cook Mode opens.
  const cookIngKey = (cookRecipe?.ingredients || []).join('|');
  // The Get ready list is cached per ingredient list, so a new scale needs its own list made ahead too.
  useEffect(() => {
    if (!cookRecipe || !(cookRecipe.methodSteps || []).length) return undefined;
    if (!ingredientsDiffer(cookRecipe.originalIngredients, cookRecipe.ingredients)) return undefined;
    const timer = setTimeout(() => { warmPrep(cookRecipe, locale); }, 800);
    return () => clearTimeout(timer);
  }, [cookIngKey]); // eslint-disable-line
  useEffect(() => {
    if (!cookRecipe || !(cookRecipe.methodSteps || []).length) return undefined;
    if (!ingredientsDiffer(cookRecipe.originalIngredients, cookRecipe.ingredients)) return undefined;
    const timer = setTimeout(() => {
      adaptSteps({ title: cookRecipe.title, id: cookRecipe.id, original: cookRecipe.originalIngredients, current: cookRecipe.ingredients, steps: cookRecipe.methodSteps, servingsFrom: cookRecipe.originalServings, servingsTo: cookRecipe.servings, locale }).catch(() => {});
    }, 800);
    return () => clearTimeout(timer);
  }, [cookIngKey]); // eslint-disable-line

  const applyScaled = (v) => { setIngredientOverrides({}); setScaledView(v); };
  useEffect(() => { if (recipe?.title) trackEvent('recipe_view', recipe.title); }, [recipe?.id, recipe?.title]);
  const [isSharing, setIsSharing] = useState(false);
  // Photo viewing: the hero swipes (heroIdx drives the dots); tapping it opens a full-screen
  // viewer drawn inside this same Modal (a second Modal would be dropped by iOS). viewer = null or
  // { index, grid }.
  const { width: screenW, height: screenH } = useWindowDimensions();
  // The note box sits near the bottom of a tall sheet; keep it above the keyboard while typing.
  const [kbH, setKbH] = useState(0);
  const sheetScrollRef = useRef(null);
  const scrollYRef = useRef(0);
  const noteBoxRef = useRef(null);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, (e) => setKbH(e?.endCoordinates?.height || 0));
    const s2 = Keyboard.addListener(hideEvt, () => setKbH(0));
    return () => { s1.remove(); s2.remove(); };
  }, []);
  const revealNote = () => {
    setTimeout(() => {
      try {
        noteBoxRef.current?.measureInWindow((x, y, w, h) => {
          const kb = Keyboard.metrics?.()?.height || kbH || 320;
          const visibleBottom = screenH - kb - 16;
          const over = y + h - visibleBottom;
          if (over > 0) sheetScrollRef.current?.scrollTo({ y: scrollYRef.current + over + 24, animated: true });
        });
      } catch (e) { /* ignore */ }
    }, 380);
  };
  const [heroIdx, setHeroIdx] = useState(0);
  const [viewer, setViewer] = useState(null);
  // Photo links that failed to load (a dead stock-photo link): show a plain tile instead of a blank space.
  const [badPhotos, setBadPhotos] = useState({});
  const markBad = (uri) => setBadPhotos((p) => (p[uri] ? p : { ...p, [uri]: true }));
  // Photos that have finished loading; until then a pale tile with a spinner shows, so a slow photo doesn't look like a broken app.
  const [loadedPhotos, setLoadedPhotos] = useState({});
  const markLoaded = (uri) => setLoadedPhotos((p) => (p[uri] ? p : { ...p, [uri]: true }));
  const photoSpinner = (uri) => (loadedPhotos[uri] || badPhotos[uri] ? null : (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#DDE7D5', alignItems: 'center', justifyContent: 'center' }]}>
      <ActivityIndicator color="#5C7262" />
    </View>
  ));
  useEffect(() => {
    setHeroIdx(0); setViewer(null);
    setBadPhotos((p) => (Object.keys(p).length ? {} : p));
    setLoadedPhotos((p) => (Object.keys(p).length ? {} : p));
  }, [recipe?.id, recipe?.title]);
  const gallery = Array.isArray(recipe?.photos) && recipe.photos.length > 0
    ? recipe.photos
    : (photoUrl ? [photoUrl] : []);
  const gallerySources = useMemo(() => gallery.map((uri) => ({ uri })), [gallery.join('|')]); // eslint-disable-line
  // Download every photo up front so swiping never shows a blank flash while one loads.
  useEffect(() => { gallery.forEach((uri) => { try { Image.prefetch(uri); } catch (e) {} }); }, [gallery.join('|')]); // eslint-disable-line
  const openViewer = (index) => { if (gallery.length) setViewer({ index: Math.max(0, Math.min(gallery.length - 1, index)), grid: false }); };

  // opts.save false = only for this cook (Cook Mode swaps don't change the saved recipe).
  const handleSubstitute = async (sub, idxArg, opts = {}) => {
    const idx = typeof idxArg === 'number' ? idxArg : substitutionIdx;
    const name = String(sub?.name || '').trim();
    if (idx < 0 || !name) return;
    const amount = String(sub?.amount || '').trim();
    // Use the amount only when it reads like a quantity ("1 cup", "1/2 tsp"); "same amount" etc. is dropped.
    const line = /^[\d½¼¾⅓⅔]/.test(amount) ? `${amount} ${name}` : name;
    const nextOverrides = { ...ingredientOverrides, [idx]: line };
    setIngredientOverrides(nextOverrides);
    setSubstitutionIngredient(null);
    setSubstitutionIdx(-1);
    if (onSaveEdits && opts.save !== false) {
      try {
        await onSaveEdits({
          title: (recipe.title || '').trim(),
          category: (recipe.category || '').trim(),
          meal: (recipe.meal || '').trim(),
          time: String(recipe.time || '').trim(),
          difficulty: (recipe.difficulty || '').trim(),
          description: (recipe.description || '').trim(),
          servings: String(shownServings ?? '').trim(),
          ingredients: shownIngredients.map((ing, i) => (nextOverrides[i] ?? ing)),
          methodSteps: recipe.methodSteps || [],
        });
      } catch (e) {
        console.warn('Save substitution failed:', e);
        setTimeout(() => Alert.alert(t('substitution_swapped_title'), t('substitution_save_failed')), 300);
        return;
      }
    }
    if (opts.save === false) return; // Cook Mode shows its own "swapped" line
    setTimeout(() => Alert.alert(t('substitution_swapped_title'), t('substitution_swapped_desc', { item: line })), 300);
  };

  const handleClose = () => {
    setSubstitutionIdx(-1);
    setIsScaleModalVisible(false);
    setIsWinePairingVisible(false);
    setIsPlatingCoachVisible(false);
    setIsCookModeVisible(false);
    setSubstitutionIngredient(null);
    setIsEditMode(false);
    setEditForm(null);
    setIsSaveToCookbookVisible(false);
    onClose();
  };

  // Creates a hosted share link (same `share` function the web app uses) and
  // hands it to the OS share sheet. No second <Modal> here on purpose —
  // nesting one inside this Modal is what broke touch handling on iOS before.
  const doShareRecipe = async (lang) => {
    if (isSharing || !recipe) return;
    setIsSharing(true);
    try {
      // Spanish: only the shared copy is translated; the saved recipe is untouched.
      const toShare = lang === 'es' ? (await translateRecipes([recipe], 'es', user?.token))[0] : recipe;
      const url = await createRecipeShareLink({ recipe: toShare, senderName: user?.name || '', message: '', token: user?.token });
      // iOS: share the bare link (same as cookbooks) so it stays a tappable
      // link when pasted; "Title: url" got pasted into Google as a search.
      if (Platform.OS === 'ios') await Share.share({ url });
      else await Share.share({ message: `${toShare.title}\n${url}` });
    } catch (e) {
      console.warn('Share recipe failed:', e);
      Alert.alert(t('share_link_error_title'), t('share_link_error'));
    } finally {
      setIsSharing(false);
    }
  };

  // Asks the language first with a native Alert (not a second Modal, see above).
  const handleShareRecipe = () => {
    if (isSharing || !recipe) return;
    Alert.alert(t('share_recipe_lang_title'), '', [
      { text: t('share_lang_orig'), onPress: () => doShareRecipe('') },
      { text: t('share_lang_es'), onPress: () => doShareRecipe('es') },
      { text: t('cancel_btn'), style: 'cancel' },
    ]);
  };

  // Free plan: a recipe that isn't saved yet can't be added once the box holds 20.
  const { hasAccess } = useEntitlement();
  const [limitGate, setLimitGate] = useState(false);
  // "List" button: show which ingredients will be added (un-tick what you already have) before anything is written.
  const [listReview, setListReview] = useState(null); // lines, or null
  const [listBusy, setListBusy] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  // In-page cookbook picker (not a layer on top): the layered sheet could not be used on some phones.
  const [bookPick, setBookPick] = useState(false);
  const [bookPickBusy, setBookPickBusy] = useState(null);
  useEffect(() => { setPlanOpen(false); setBookPick(false); setBookPickBusy(null); }, [recipe?.id, recipe?.title]);
  const openListReview = async () => {
    const ingredients = shownIngredients.map((ing, idx) => ingredientOverrides[idx] ?? ing);
    if (!ingredients.length) { onAddToList?.(); return; }
    let existing = [];
    try { existing = JSON.parse((await AsyncStorage.getItem('rv4_master_shop')) || '[]'); } catch (e) { existing = []; }
    setListReview(planShoppingAdditions([{ id: recipe?.id, title: recipe?.title, ingredients }], existing));
  };
  const confirmListReview = async (skip) => {
    if (listBusy) return;
    setListBusy(true);
    try {
      setPendingSkip(skip);
      await Promise.resolve(onAddToList?.());
      // No "added" popup: close the recipe and take the person to their list.
      onClose?.();
      showShoppingList();
    } finally {
      setPendingSkip(null);
      setListBusy(false);
      setListReview(null);
    }
  };
  useEffect(() => { setListReview(null); }, [recipe?.id, recipe?.title]);
  const blockedByLimit = async () => {
    if (isAlreadySaved || hasAccess(TIERS.PRO)) return false;
    if (!(await recipeLimitReached())) return false;
    setLimitGate(true);
    return true;
  };
  const guardedSaveNote = async () => {
    if (await blockedByLimit()) return;
    if (!isAlreadySaved) { onSaveNote?.(); return; }
    // Already saved: Save never silently adds a duplicate. Ask what to do (a copy is
    // only offered where the screen supplies onSaveCopy), otherwise just explain.
    const updateNote = () => {
      onSaveNote?.();
      // Delayed because iOS drops an Alert shown while a modal is still dismissing.
      setTimeout(() => Alert.alert(t('already_saved_title'), t('already_saved_note_updated')), 600);
    };
    if (!onSaveCopy) { updateNote(); return; }
    Alert.alert(t('already_saved_title'), t('already_saved_ask_copy'), [
      {
        text: t('save_second_copy_btn'),
        onPress: async () => {
          const ok = await onSaveCopy();
          if (ok) setTimeout(() => Alert.alert(t('copy_saved_title'), t('copy_saved_desc')), 400);
        },
      },
      { text: t('update_note_only_btn'), onPress: updateNote },
      { text: t('cancel_btn'), style: 'cancel' },
    ]);
  };

  const handleOpenSaveToCookbook = async () => {
    if (!onSaveToCookbook) return;
    if (await blockedByLimit()) return;
    setBookPick((v) => !v);
    setTimeout(() => sheetScrollRef.current?.scrollToEnd?.({ animated: true }), 300);
  };
  const pickBook = async (bookId) => {
    if (bookPickBusy != null) return;
    setBookPickBusy(bookId || '__mine__');
    try {
      await handleConfirmSaveToCookbook({ bookId: bookId || null, cuisine: recipe?.category || '', mealType: recipe?.meal || '' });
    } finally {
      setBookPickBusy(null);
      setBookPick(false);
    }
  };

  const handleConfirmSaveToCookbook = async (selection) => {
    setIsSavingToCookbook(true);
    try {
      lastPush.status = null; lastPush.error = null;
      await onSaveToCookbook(selection);
      setIsSaveToCookbookVisible(false);
      // Say where it went (and if the server did not take it), after the sheet has closed: iOS drops
      // an Alert shown while a Modal is still closing.
      const bid = selection && selection.bookId ? String(selection.bookId) : '';
      const row = bid ? (Array.isArray(books) ? books : []).find((b) => String(b?.id ?? b?.uuid ?? b?.book_id) === bid) : null;
      const bookName = (row && (row.title || row.name || row.book_title)) || t('my_recipes_option');
      const synced = lastPush.status == null || (lastPush.status >= 200 && lastPush.status < 300);
      setTimeout(() => {
        Alert.alert(
          t('move_cookbook_done_title'),
          synced
            ? t('move_cookbook_done', { title: recipe?.title || '', book: bookName })
            : `${t('move_cookbook_done', { title: recipe?.title || '', book: bookName })}\n\n${t('import_sync_failed')}`,
        );
      }, 600);
    } catch (e) {
      console.warn('Save to cookbook failed:', e);
    } finally {
      setIsSavingToCookbook(false);
    }
  };

  const handleToggleEdit = () => {
    if (!onSaveEdits) return;
    if (!isEditMode) {
      setEditForm({
        title: recipe.title || '',
        category: recipe.category || '',
        meal: recipe.meal || '',
        time: recipe.time || '',
        difficulty: recipe.difficulty || '',
        description: recipe.description || '',
        servings: String(shownServings ?? ''),
        ingredientsText: shownIngredients.map((ing, i) => ingredientOverrides[i] ?? ing).join('\n'),
        methodStepsText: (recipe.methodSteps || []).join('\n'),
      });
      setIsEditMode(true);
    } else {
      setIsEditMode(false);
      setEditForm(null);
    }
  };

  const updateEditField = (field, value) => {
    setEditForm((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleSaveEdits = async () => {
    if (!onSaveEdits || !editForm) return;
    setIsSavingEdits(true);
    try {
      await onSaveEdits({
        title: editForm.title.trim(),
        category: editForm.category.trim(),
        meal: editForm.meal.trim(),
        time: editForm.time.trim(),
        difficulty: editForm.difficulty.trim(),
        description: editForm.description.trim(),
        servings: editForm.servings.trim(),
        ingredients: editForm.ingredientsText.split('\n').map((line) => line.trim()).filter(Boolean),
        methodSteps: editForm.methodStepsText.split('\n').map((line) => line.trim()).filter(Boolean),
      });
      setIsEditMode(false);
      setEditForm(null);
    } catch (e) {
      console.warn('Save recipe edits failed:', e);
      Alert.alert(t('recipe_edit_save_failed_title'), t('recipe_edit_save_failed_desc'));
    } finally {
      setIsSavingEdits(false);
    }
  };

  const uploadAndSetRecipeImage = async (pickerResult) => {
    const why = (m) => Alert.alert(t('recipe_image_update_failed_title'), `${t('recipe_image_update_failed_desc')}\n\n${m}`);
    if (!pickerResult) return why('The photo picker gave no answer.');
    if (pickerResult.permissionDenied) return why('Photo permission is off. Turn it on in Settings > Fern.');
    if (pickerResult.canceled) return;
    if (!pickerResult.photo?.base64) return why('The picked photo had no picture data (try another photo, or take a new one).');
    setIsUploadingImage(true);
    try {
      const dataUri = `data:${pickerResult.photo.mimeType || 'image/jpeg'};base64,${pickerResult.photo.base64}`;
      const url = await uploadPhoto(dataUri, `recipe_${recipe.id}_${Date.now()}.jpg`);
      if (url) await onUpdateImage(url);
    } catch (e) {
      console.warn('Recipe image upload failed:', e);
      Alert.alert(t('recipe_image_update_failed_title'), `${t('recipe_image_update_failed_desc')}\n\n${String(e?.message || e)}`);
    } finally {
      setIsUploadingImage(false);
    }
  };

  // Tap a photo in the row: make it the main one, or remove it.
  const handlePhotoMenu = (photoIdx) => {
    const list = Array.isArray(recipe?.photos) ? recipe.photos : [];
    if (!onSetPhotos || !list[photoIdx]) return;
    const buttons = [];
    if (photoIdx > 0) {
      buttons.push({
        text: t('photo_make_main'),
        onPress: () => onSetPhotos([list[photoIdx], ...list.filter((_, i) => i !== photoIdx)]),
      });
    }
    buttons.push({
      text: t('photo_remove'),
      style: 'destructive',
      onPress: () => onSetPhotos(list.filter((_, i) => i !== photoIdx)),
    });
    buttons.push({ text: t('cancel_btn'), style: 'cancel' });
    Alert.alert(t('photo_menu_title'), '', buttons);
  };

  const handlePickRecipeImage = () => {
    if (!onUpdateImage || isUploadingImage) return;
    Alert.alert(
      t('recipe_image_picker_title'),
      '',
      [
        { text: t('take_photo_btn'), onPress: () => pickPhotoFromCamera({ maxWidth: 1600, quality: 0.6 }).then(uploadAndSetRecipeImage).catch((e) => Alert.alert(t('recipe_image_update_failed_title'), String(e?.message || e))) },
        { text: t('upload_image_btn'), onPress: () => pickPhotoFromLibrary({ maxWidth: 1600, quality: 0.6 }).then(uploadAndSetRecipeImage).catch((e) => Alert.alert(t('recipe_image_update_failed_title'), String(e?.message || e))) },
        { text: t('cancel_btn'), style: 'cancel' },
      ]
    );
  };
  // Cookbook(s) this recipe is in, shown next to "Added by".
  const recipeBooks = (() => {
    try {
      const ids = [
        ...(Array.isArray(recipe?.bookIds) ? recipe.bookIds : []),
        ...(Array.isArray(recipe?._bookIds) ? recipe._bookIds : []),
        recipe?._bookId,
      ].filter(Boolean).map(String);
      if (!ids.length || !Array.isArray(books)) return [];
      const out = [];
      books.forEach((b) => {
        const id = String(b?.id ?? b?.uuid ?? b?.book_id ?? '');
        const name = b?.title || b?.name || b?.book_title;
        if (id && name && ids.includes(id) && !out.some((o) => o.name === name)) out.push({ id, name });
      });
      return out;
    } catch (e) { return []; }
  })();
  const goToLink = (link) => { onClose?.(); openRecipeLink(link); };
  return (
    <Modal
      visible={!!recipe}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
      onShow={() => { try { onShown && onShown(); } catch (e) {} }}
    >
      <View style={styles.overlayBackdrop}>
        <TouchableOpacity
          style={styles.overlayBackdropTap}
          activeOpacity={1}
          onPress={handleClose}
        />

        {recipe ? (
          <KeyboardAvoidingView
            style={styles.overlaySheetKeyboardAvoid}
            behavior={Platform.OS === 'ios' ? undefined : 'height'}
          >
            <View style={[styles.overlaySheet, kbH > 0 && Platform.OS === 'ios' ? { maxHeight: screenH - kbH - 50, marginBottom: kbH } : null]}>
              <ScrollView
                ref={sheetScrollRef}
                onScroll={(e) => { scrollYRef.current = e.nativeEvent.contentOffset.y; }}
                scrollEventThrottle={32}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                contentContainerStyle={styles.overlayContent}
              >
                <View style={styles.overlayImageWrap}>
                  {gallery.length > 1 ? (
                    <ScrollView
                      horizontal
                      pagingEnabled
                      nestedScrollEnabled
                      showsHorizontalScrollIndicator={false}
                      onMomentumScrollEnd={(e) => {
                        const w = e.nativeEvent.layoutMeasurement.width || screenW;
                        setHeroIdx(Math.round(e.nativeEvent.contentOffset.x / w));
                      }}
                      style={styles.overlayImage}
                    >
                      {gallery.map((uri, i) => (
                        <TouchableOpacity key={`hero-${i}`} activeOpacity={0.95} onPress={() => openViewer(i)}>
                          <ImageBackground
                            source={gallerySources[i]}
                            style={{ width: screenW, height: 300 }}
                            imageStyle={styles.overlayImageInner}
                            onError={() => markBad(uri)}
                            onLoad={() => markLoaded(uri)}
                          >
                            {photoSpinner(uri)}
                          </ImageBackground>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  ) : (
                    <TouchableOpacity
                      style={styles.overlayImage}
                      activeOpacity={0.95}
                      disabled={!gallery.length}
                      onPress={() => openViewer(0)}
                    >
                      {(photoUrl || gallery[0]) && !badPhotos[photoUrl || gallery[0]] ? (
                        <ImageBackground
                          source={{ uri: photoUrl || gallery[0] }}
                          style={styles.overlayImage}
                          imageStyle={styles.overlayImageInner}
                          onError={() => markBad(photoUrl || gallery[0])}
                          onLoad={() => markLoaded(photoUrl || gallery[0])}
                        >
                          {photoSpinner(photoUrl || gallery[0])}
                        </ImageBackground>
                      ) : (
                        <View style={[styles.overlayImage, { backgroundColor: '#DDE7D5', alignItems: 'center', justifyContent: 'center' }]}>
                          <Text style={{ fontSize: 96 }}>{recipe.emoji || '🍽️'}</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  )}
                  {gallery.length > 1 ? (
                    <TouchableOpacity
                      style={styles.heroGridPill}
                      activeOpacity={0.85}
                      onPress={() => setViewer({ index: heroIdx, grid: true })}
                    >
                      <Text style={styles.heroGridPillText}>▦  {t('photo_view_grid')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {gallery.length > 1 ? (
                    <View style={styles.heroDots} pointerEvents="none">
                      {gallery.map((_, i) => (
                        <View key={`dot-${i}`} style={[styles.heroDot, i === heroIdx ? styles.heroDotOn : null]} />
                      ))}
                    </View>
                  ) : null}

                  <TouchableOpacity
                    style={styles.overlayCloseBtn}
                    onPress={handleClose}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.overlayCloseBtnText}>✕</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.overlayBody}>
                  <Text style={styles.overlayFoodEmoji}>{recipe.emoji}</Text>

                  {isEditMode ? (
                    <TextInput
                      value={editForm?.title}
                      onChangeText={(v) => updateEditField('title', v)}
                      style={styles.overlayTitleInput}
                      placeholder={t('edit_recipe_title_label')}
                      placeholderTextColor="#A9A9A9"
                    />
                  ) : (
                    <Text style={styles.overlayTitle}>{recipe.title}</Text>
                  )}
                  {!isEditMode && recipe.shared ? (
                    <Text style={styles.sharedByTag}>
                      {recipe.sharedBy ? t('shared_by_label', { name: recipe.sharedBy }) : t('shared_with_you')}
                    </Text>
                  ) : null}
                  {!isEditMode && (recipe.addedBy || recipeBooks.length > 0) ? (
                    <View style={styles.linkTagRow}>
                      {recipe.addedBy ? (
                        <TouchableOpacity activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} onPress={() => goToLink({ who: recipe.addedBy })}>
                          <Text style={[styles.sharedByTag, styles.linkTag]}>{t('added_by_label', { name: recipe.addedBy })}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {recipeBooks.map((b) => (
                        <TouchableOpacity key={b.id} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} onPress={() => goToLink({ bookId: b.id, fromId: recipe?.id ?? null, fromTitle: recipe?.title || '' })}>
                          <Text style={[styles.sharedByTag, styles.linkTag]}>{`📖 ${b.name}`}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}

                  {isEditMode ? (
                    <View style={styles.editFieldsGrid}>
                      <View style={styles.editFieldCol}>
                        <Text style={styles.editFieldLabel}>{t('edit_recipe_cuisine_label')}</Text>
                        <TextInput
                          value={editForm?.category}
                          onChangeText={(v) => updateEditField('category', v)}
                          style={styles.editFieldInput}
                          placeholderTextColor="#A9A9A9"
                        />
                      </View>
                      <View style={styles.editFieldCol}>
                        <Text style={styles.editFieldLabel}>{t('edit_recipe_meal_label')}</Text>
                        <TextInput
                          value={editForm?.meal}
                          onChangeText={(v) => updateEditField('meal', v)}
                          style={styles.editFieldInput}
                          placeholderTextColor="#A9A9A9"
                        />
                      </View>
                      <View style={styles.editFieldCol}>
                        <Text style={styles.editFieldLabel}>{t('edit_recipe_time_label')}</Text>
                        <TextInput
                          value={editForm?.time}
                          onChangeText={(v) => updateEditField('time', v)}
                          style={styles.editFieldInput}
                          placeholderTextColor="#A9A9A9"
                        />
                      </View>
                      <View style={styles.editFieldCol}>
                        <Text style={styles.editFieldLabel}>{t('edit_recipe_difficulty_label')}</Text>
                        <TextInput
                          value={editForm?.difficulty}
                          onChangeText={(v) => updateEditField('difficulty', v)}
                          style={styles.editFieldInput}
                          placeholderTextColor="#A9A9A9"
                        />
                      </View>
                      <View style={styles.editFieldCol}>
                        <Text style={styles.editFieldLabel}>{t('edit_recipe_servings_label')}</Text>
                        <TextInput
                          value={editForm?.servings}
                          onChangeText={(v) => updateEditField('servings', v)}
                          style={styles.editFieldInput}
                          keyboardType="numeric"
                          placeholderTextColor="#A9A9A9"
                        />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.overlayMetaRow}>
                      <Text style={styles.overlayMetaText}>🌍 {termLabel(recipe.category)}</Text>
                      <Text style={styles.overlayMetaText}>🍽 {termLabel(recipe.meal)}</Text>
                      {recipe.time ? <Text style={styles.overlayMetaText}>⏱ {recipe.time}</Text> : null}

                      <View style={styles.overlayDifficultyPill}>
                        {Array.from({ length: 3 }, (_, i) => {
                          const dotIdx = i + 1;
                          const isFilled = dotIdx <= getDifficultyLevel(recipe.difficulty);
                          return (
                            <View
                              key={`detail-dot-${dotIdx}`}
                              style={[
                                styles.difficultyDot,
                                isFilled ? styles.difficultyDotFilled : styles.difficultyDotEmpty,
                              ]}
                            />
                          );
                        })}
                        <Text style={styles.overlayDifficultyText}>{termLabel(recipe.difficulty)}</Text>
                      </View>
                    </View>
                  )}

                  {showSavedIndicator && isAlreadySaved ? (
                    <Text style={styles.alreadySavedText}>{t('already_saved_indicator')}</Text>
                  ) : null}

                  <View style={styles.overlayDivider} />

                  {isEditMode ? (
                    <View style={styles.editFieldFull}>
                      <Text style={styles.editFieldLabel}>{t('edit_recipe_description_label')}</Text>
                      <TextInput
                        multiline
                        value={editForm?.description}
                        onChangeText={(v) => updateEditField('description', v)}
                        style={[styles.editFieldInput, styles.editFieldInputMultiline]}
                        placeholderTextColor="#A9A9A9"
                      />
                    </View>
                  ) : (
                    <View style={styles.overlayDescriptionCard}>
                      <Text style={styles.overlayDescriptionText}>{termLabel(recipe.description)}</Text>
                    </View>
                  )}

                  <View style={styles.overlayThumbsRow}>
                    {Array.isArray(recipe?.photos) && recipe.photos.length > 0 ? (
                      recipe.photos.map((uri, photoIdx) => (
                        <TouchableOpacity
                          key={`recipe-photo-${photoIdx}`}
                          activeOpacity={0.7}
                          onPress={() => openViewer(photoIdx)}
                        >
                          <ImageBackground
                            source={{ uri }}
                            style={[styles.overlayThumbImage, badPhotos[uri] ? { backgroundColor: '#DDE7D5' } : null]}
                            imageStyle={styles.overlayThumbImageInner}
                            onError={() => markBad(uri)}
                            onLoad={() => markLoaded(uri)}
                          >
                            {photoSpinner(uri)}
                            {photoIdx === 0 && recipe.photos.length > 1 ? (
                              <View style={styles.photoMainTag}>
                                <Text style={styles.photoMainTagText}>{t('photo_main_tag')}</Text>
                              </View>
                            ) : null}
                            {onSetPhotos ? (
                              <TouchableOpacity
                                style={styles.photoMoreBtn}
                                activeOpacity={0.7}
                                onPress={() => handlePhotoMenu(photoIdx)}
                                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                              >
                                <Text style={styles.photoMoreBtnText}>⋯</Text>
                              </TouchableOpacity>
                            ) : null}
                          </ImageBackground>
                        </TouchableOpacity>
                      ))
                    ) : (
                      <ImageBackground
                        source={photoUrl ? { uri: photoUrl } : require('../../assets/icon.png')}
                        style={styles.overlayThumbImage}
                        imageStyle={styles.overlayThumbImageInner}
                      />
                    )}
                    <TouchableOpacity
                      style={styles.overlayCameraPlaceholder}
                      activeOpacity={onUpdateImage ? 0.7 : 1}
                      onPress={handlePickRecipeImage}
                      disabled={!onUpdateImage}
                    >
                      {isUploadingImage ? (
                        <ActivityIndicator color="#5C7262" />
                      ) : (
                        <Text style={styles.overlayCameraIcon}>📷</Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  {onSetPhotos && Array.isArray(recipe?.photos) && recipe.photos.length > 0 ? (
                    <Text style={styles.photoHint}>{t('photo_hint')}</Text>
                  ) : null}

                  <View style={styles.textSizeRow}>
                    <TouchableOpacity
                      style={[styles.textSizeBtn, textLevel === 0 ? styles.textSizeBtnOff : null]}
                      onPress={() => changeTextLevel(-1)}
                      disabled={textLevel === 0}
                      accessibilityLabel={t('text_smaller_a11y')}
                    >
                      <Text style={styles.textSizeBtnTextSmall}>A</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.textSizeBtn, textLevel === TEXT_SCALES.length - 1 ? styles.textSizeBtnOff : null]}
                      onPress={() => changeTextLevel(1)}
                      disabled={textLevel === TEXT_SCALES.length - 1}
                      accessibilityLabel={t('text_larger_a11y')}
                    >
                      <Text style={styles.textSizeBtnTextBig}>A</Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.overlaySectionTitle}>{t('ingredients_title')} <Text style={styles.overlayServings}>• {shownServings} {t('servings_label')}</Text></Text>
                  {scaledView ? (
                    <View style={styles.scaledBannerWrap}>
                      <View style={styles.scaledBanner}>
                        <Text style={styles.scaledBannerText}>↕ {t('scale_banner', { count: scaledView.servings })}</Text>
                        <TouchableOpacity onPress={() => applyScaled(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                          <Text style={styles.scaledBannerLink}>{t('scale_show_original')}</Text>
                        </TouchableOpacity>
                      </View>
                      <ScaleSaveLinks
                        recipe={recipe}
                        servings={scaledView.servings}
                        ingredients={scaledView.ingredients}
                        from={recipe?.servings || 4}
                        user={user}
                        canReplace={isAlreadySaved}
                      />
                    </View>
                  ) : null}

                  <View style={styles.overlayTopActionsRow}>
                    <TouchableOpacity
                      style={styles.overlayActionPill}
                      onPress={() => setIsScaleModalVisible(true)}
                    >
                      <Text style={styles.overlayActionText}>{t('action_scale')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.overlayActionPill}
                      onPress={() => setIsWinePairingVisible(true)}
                    >
                      <Text style={styles.overlayActionText}>{t('action_pair')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.overlayActionPill}
                      onPress={() => setIsPlatingCoachVisible(true)}
                    >
                      <Text style={styles.overlayActionText}>{t('action_plate')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.overlayActionPill, styles.overlayActionPillCook]}
                      onPress={() => setIsCookModeVisible(true)}
                    >
                      <Text style={styles.overlayActionText}>{t('action_cook')}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Not a second Modal: tapping copies the phrase and shows a native Alert (nested modals stick on iOS). */}
                  <AlexaHint
                    text={t('alexa_hint_cook')}
                    onPress={async () => { await copyAlexaPhrase(); Alert.alert(t('alexa_copied')); }}
                  />

                  <View style={styles.overlayDivider} />

                  {isEditMode ? (
                    <View style={styles.editFieldFull}>
                      <Text style={styles.editFieldHint}>{t('edit_recipe_ingredients_hint')}</Text>
                      <TextInput
                        multiline
                        value={editForm?.ingredientsText}
                        onChangeText={(v) => updateEditField('ingredientsText', v)}
                        style={[styles.editFieldInput, styles.editFieldInputMultiline]}
                        placeholderTextColor="#A9A9A9"
                      />
                    </View>
                  ) : (
                    <View style={styles.overlayIngredientsList}>
                      {shownIngredients.map((ingredient, idx) => (
                        <View key={`${recipe.id}-ing-${idx}`} style={styles.overlayIngredientItem}>
                          <TouchableOpacity activeOpacity={0.6} onPress={() => { setSubstitutionIdx(idx); setSubstitutionIngredient(ingredientOverrides[idx] ?? ingredient); }}>
                            <Text style={[styles.overlayIngredientText, { fontSize: 12 * textScale, lineHeight: 16 * textScale }]}>- {ingredientOverrides[idx] ?? ingredient}</Text>
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}

                  <Text style={styles.overlayTipText}>{t('ingredient_tip')}</Text>

                  <Text style={styles.overlaySectionTitle}>{t('method_title')}</Text>
                  <View style={styles.overlayDivider} />

                  {isEditMode ? (
                    <View style={styles.editFieldFull}>
                      <Text style={styles.editFieldHint}>{t('edit_recipe_steps_hint')}</Text>
                      <TextInput
                        multiline
                        value={editForm?.methodStepsText}
                        onChangeText={(v) => updateEditField('methodStepsText', v)}
                        style={[styles.editFieldInput, styles.editFieldInputMultiline]}
                        placeholderTextColor="#A9A9A9"
                      />
                    </View>
                  ) : (
                    recipe.methodSteps.map((step, idx) => (
                      <View key={`${recipe.id}-step-${idx}`} style={styles.overlayStepRow}>
                        <View style={styles.overlayStepNum}><Text style={styles.overlayStepNumText}>{idx + 1}</Text></View>
                        <Text style={[styles.overlayStepText, { fontSize: 12 * textScale, lineHeight: 18 * textScale }]}>{step}</Text>
                      </View>
                    ))
                  )}

                  {isEditMode ? (
                    <View style={styles.editActionsRow}>
                      <TouchableOpacity
                        style={[styles.editSaveBtn, isSavingEdits ? styles.disabledBtn : null]}
                        activeOpacity={0.85}
                        onPress={handleSaveEdits}
                        disabled={isSavingEdits}
                      >
                        {isSavingEdits ? (
                          <ActivityIndicator color="#ECF2E6" />
                        ) : (
                          <Text style={styles.overlayBottomBtnTextLight}>{t('save_changes_btn')}</Text>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.editCancelBtn}
                        activeOpacity={0.85}
                        onPress={handleToggleEdit}
                        disabled={isSavingEdits}
                      >
                        <Text style={styles.overlayBottomBtnTextDark}>{t('cancel_btn')}</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  <Text style={styles.overlaySectionTitle}>{t('my_note_title')}</Text>
                  <View style={styles.overlayDivider} />

                  <View style={styles.overlayNoteBox} ref={noteBoxRef} collapsable={false}>
                    <TextInput
                      onFocus={revealNote}
                      multiline
                      placeholder={t('own_note_placeholder')}
                      placeholderTextColor="#A9A9A9"
                      value={noteText}
                      onChangeText={onChangeNoteText}
                      style={styles.overlayNoteInput}
                    />
                  </View>

                  <TouchableOpacity
                    style={[styles.overlaySaveNoteBtn, isSaving ? styles.disabledBtn : null]}
                    activeOpacity={0.85}
                    onPress={guardedSaveNote}
                    disabled={isSaving}
                  >
                    <Text style={styles.overlaySaveNoteBtnText}>{t('save_note_caps_btn')}</Text>
                  </TouchableOpacity>

                  <View style={styles.overlayDivider} />

                  {listReview ? (
                    <ListAddPreviewBody
                      lines={listReview}
                      t={t}
                      busy={listBusy}
                      onConfirm={confirmListReview}
                      onCancel={() => setListReview(null)}
                    />
                  ) : null}

                  {planOpen ? <PlanOnDayPanel recipe={recipe} user={user} onClose={() => setPlanOpen(false)} /> : null}

                  {bookPick ? (
                    <View style={styles.bookPickPanel} testID="book-pick-panel">
                      <Text style={styles.bookPickTitle}>{t('save_recipe_where')}</Text>
                      {[{ id: '', title: `🏠 ${t('save_recipe_my_recipes')}` },
                        ...(Array.isArray(books) ? books : []).map((b, i) => ({
                          id: String(b?.id ?? b?.uuid ?? b?.book_id ?? `book-${i}`),
                          title: `📖 ${String(b?.title || b?.name || b?.book_title || '').trim() || '…'}`,
                        }))].map((row) => {
                        const busyHere = bookPickBusy === (row.id || '__mine__');
                        return (
                          <TouchableOpacity
                            key={row.id || 'mine'}
                            style={[styles.bookPickRow, busyHere ? styles.bookPickRowBusy : null]}
                            activeOpacity={0.75}
                            disabled={bookPickBusy != null}
                            onPress={() => pickBook(row.id)}
                            testID={`book-pick-${row.id || 'mine'}`}
                          >
                            <Text style={[styles.bookPickRowText, busyHere ? { color: '#FFFFFF' } : null]} numberOfLines={1}>{row.title}</Text>
                            {busyHere ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.bookPickChevron}>›</Text>}
                          </TouchableOpacity>
                        );
                      })}
                      <View style={styles.bookPickFoot}>
                        <TouchableOpacity onPress={() => { setBookPick(false); setTimeout(() => setIsSaveToCookbookVisible(true), 250); }} disabled={bookPickBusy != null}>
                          <Text style={styles.bookPickLink}>{t('save_more_options')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setBookPick(false)} disabled={bookPickBusy != null}>
                          <Text style={styles.bookPickLink}>{t('cancel_btn')}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : null}

                  <View style={styles.overlayBottomActionsWrap}>
                    {!isAlreadySaved ? (
                    <TouchableOpacity
                      style={[
                        styles.overlayBottomBtn,
                        styles.overlayBottomBtnDark,
                        onSaveToCookbook ? styles.overlayBottomBtnSplit : null,
                        isSaving ? styles.disabledBtn : null,
                      ]}
                      onPress={onSaveToCookbook ? handleOpenSaveToCookbook : guardedSaveNote}
                      onLongPress={onSaveToCookbook ? handleOpenSaveToCookbook : undefined}
                      disabled={isSaving}
                    >
                      <Text style={styles.overlayBottomBtnTextLight}>{t('save_to_recipes_btn')}</Text>
                      {onSaveToCookbook ? (
                        <>
                          <View style={styles.overlaySaveDropdownDivider} />
                          <TouchableOpacity
                            style={styles.overlaySaveDropdownChevronBtn}
                            hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
                            onPress={handleOpenSaveToCookbook}
                            disabled={isSaving}
                          >
                            <Text style={styles.overlaySaveDropdownChevron}>▾</Text>
                          </TouchableOpacity>
                        </>
                      ) : null}
                    </TouchableOpacity>
                    ) : onSaveToCookbook ? (
                      // Already saved: the note has its own Save button above, so this one moves the recipe to a cookbook.
                      <TouchableOpacity
                        style={[styles.overlayBottomBtn, styles.overlayBottomBtnDark, isSaving ? styles.disabledBtn : null]}
                        onPress={handleOpenSaveToCookbook}
                        disabled={isSaving}
                      >
                        <Text style={styles.overlayBottomBtnTextLight}>{t('move_cookbook_btn')}</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={[styles.overlayBottomBtn, styles.overlayBottomBtnGreen]}
                      onPress={() => setPlanOpen((o) => !o)}
                    >
                      <Text style={styles.overlayBottomBtnTextLight}>{t('plan_family_btn')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.overlayBottomBtn, styles.overlayBottomBtnGreen, isSharing ? styles.disabledBtn : null]}
                      onPress={handleShareRecipe}
                      disabled={isSharing}
                    >
                      <Text style={styles.overlayBottomBtnTextLight}>
                        {isSharing ? t('share_link_creating') : t('share_sparkle_btn')}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.overlayBottomBtn, styles.overlayBottomBtnDark]} onPress={openListReview}>
                      <Text style={styles.overlayBottomBtnTextLight}>{t('list_btn')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.overlayBottomBtn, styles.overlayBottomBtnInstacart]}><Text style={styles.overlayBottomBtnTextLight}>{t('instacart_btn')}</Text></TouchableOpacity>
                    {onSaveEdits ? (
                      <TouchableOpacity
                        style={[styles.overlayBottomBtn, styles.overlayBottomBtnEdit]}
                        onPress={handleToggleEdit}
                      >
                        <Text style={styles.overlayBottomBtnTextLight}>
                          {isEditMode ? t('cancel_btn') : t('edit_btn_recipes')}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={[styles.overlayBottomBtn, styles.overlayBottomBtnClose]}
                      onPress={handleClose}
                    >
                      <Text style={styles.overlayBottomBtnTextDark}>{t('close_btn')}</Text>
                    </TouchableOpacity>
                    {onDeleteRecipe ? (
                      <TouchableOpacity
                        style={[styles.overlayBottomBtn, styles.overlayBottomBtnDelete, isSaving ? styles.disabledBtn : null]}
                        onPress={onDeleteRecipe}
                        disabled={isSaving}
                      >
                        <Text style={styles.overlayBottomBtnTextDelete}>{t('delete_short_btn')}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <View style={styles.overlayLastDivider} />
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        ) : null}

        {recipe && viewer && gallery.length > 0 ? (
          <View style={styles.viewerWrap}>
            {viewer.grid ? (
              <ScrollView contentContainerStyle={styles.viewerGrid}>
                {buildCollage(gallery.length, screenW - 32, 6).map((c) => (
                  <TouchableOpacity
                    key={`grid-${c.i}`}
                    activeOpacity={0.85}
                    onPress={() => setViewer({ index: c.i, grid: false })}
                    style={{ position: 'absolute', left: c.x, top: c.y, width: c.w, height: c.h }}
                  >
                    <ImageBackground source={gallerySources[c.i]} style={styles.viewerGridImg} imageStyle={styles.viewerGridImgInner}>
                      {c.i === 0 && gallery.length > 1 ? (
                        <View style={styles.photoMainTag}>
                          <Text style={styles.photoMainTagText}>{t('photo_main_tag')}</Text>
                        </View>
                      ) : null}
                    </ImageBackground>
                  </TouchableOpacity>
                ))}
                <View style={{ width: screenW - 32, height: collageHeight(gallery.length, screenW - 32, 6) }} />
              </ScrollView>
            ) : (
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                contentOffset={{ x: viewer.index * screenW, y: 0 }}
                onMomentumScrollEnd={(e) => {
                  const i = Math.round(e.nativeEvent.contentOffset.x / (e.nativeEvent.layoutMeasurement.width || screenW));
                  setViewer((v) => (v && v.index !== i ? { ...v, index: i } : v));
                }}
              >
                {gallery.map((uri, i) => (
                  <ScrollView
                    key={`zoom-${i}`}
                    style={{ width: screenW }}
                    contentContainerStyle={{ width: screenW, height: screenH, justifyContent: 'center' }}
                    maximumZoomScale={3}
                    minimumZoomScale={1}
                    bouncesZoom
                    showsVerticalScrollIndicator={false}
                    showsHorizontalScrollIndicator={false}
                    centerContent
                  >
                    <ImageBackground source={gallerySources[i]} style={{ width: screenW, height: screenH * 0.8 }} imageStyle={{ resizeMode: 'contain' }} />
                  </ScrollView>
                ))}
              </ScrollView>
            )}
            <View style={styles.viewerTop} pointerEvents="box-none">
              <TouchableOpacity
                style={styles.viewerBtn}
                onPress={() => setViewer((v) => (v ? { ...v, grid: !v.grid } : v))}
                accessibilityLabel={t(viewer.grid ? 'photo_view_swipe' : 'photo_view_grid')}
              >
                <Text style={styles.viewerBtnText}>{viewer.grid ? `▭  ${t('photo_view_swipe')}` : `▦  ${t('photo_view_grid')}`}</Text>
              </TouchableOpacity>
              {!viewer.grid ? <Text style={styles.viewerCount}>{viewer.index + 1} / {gallery.length}</Text> : <View />}
              <TouchableOpacity style={styles.viewerBtn} onPress={() => setViewer(null)} accessibilityLabel={t('photo_viewer_close')}>
                <Text style={styles.viewerBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <RecipeFernHelper
          recipe={recipe}
          user={user}
          servings={shownServings}
          ingredients={shownIngredients.map((ing, idx) => ingredientOverrides[idx] ?? ing)}
          hidden={!!viewer || isScaleModalVisible || isCookModeVisible || isEditMode || isSaveToCookbookVisible || !!substitutionIngredient || isWinePairingVisible || isPlatingCoachVisible}
          bottom={40}
          onScale={(n) => { setScaleAuto(n); setTimeout(() => setIsScaleModalVisible(true), 250); }}
          onAddToList={() => { openListReview(); setTimeout(() => sheetScrollRef.current?.scrollToEnd?.({ animated: true }), 350); }}
          onCook={() => setTimeout(() => setIsCookModeVisible(true), 250)}
        />

        <ScaleRecipeModal
          autoTarget={scaleAuto}
          visible={isScaleModalVisible && !!recipe}
          recipe={cookRecipe}
          token={user?.token}
          user={user}
          canReplace={isAlreadySaved}
          onApply={applyScaled}
          onClose={() => { setIsScaleModalVisible(false); setScaleAuto(null); }}
        />

        <IngredientSubstitutionModal
          visible={!!substitutionIngredient && !!recipe}
          recipe={recipe}
          ingredient={substitutionIngredient}
          token={user?.token}
          onClose={() => { setSubstitutionIngredient(null); setSubstitutionIdx(-1); }}
          onSelect={handleSubstitute}
        />

        <RecipeWinePairingModal
          visible={isWinePairingVisible && !!recipe}
          recipe={recipe}
          user={user}
          onClose={() => setIsWinePairingVisible(false)}
        />

        <RecipePlatingCoachModal
          visible={isPlatingCoachVisible && !!recipe}
          recipe={recipe}
          user={user}
          onClose={() => setIsPlatingCoachVisible(false)}
        />

        <CookModeModal
          visible={isCookModeVisible && !!recipe}
          recipe={cookRecipe}
          user={user}
          onSubstitute={(idx, sub) => handleSubstitute(sub, idx, { save: false })}
          onClose={() => setIsCookModeVisible(false)}
          onFinish={() => { setIsCookModeVisible(false); setTimeout(() => setIsPlatingCoachVisible(true), 450); }}
        />

        <SaveToCookbookModal
          visible={isSaveToCookbookVisible && !!recipe}
          books={books}
          initialBookId={recipe?.bookIds?.[0] || ''}
          initialCuisine={recipe?.category || ''}
          initialMealType={recipe?.meal || ''}
          isSaving={isSavingToCookbook}
          onCancel={() => setIsSaveToCookbookVisible(false)}
          onSave={handleConfirmSaveToCookbook}
          inline
        />

        <UpgradeGateModal
          visible={limitGate}
          onClose={() => setLimitGate(false)}
          tier={TIERS.PRO}
          title={t('recipe_limit_title')}
          desc={t('recipe_limit_desc')}
        />
      </View>
    </Modal>
  );
}

const TEXT_LEVEL_KEY = 'fern_recipe_text_level';
const TEXT_SCALES = [1, 1.3, 1.6, 2];

const styles = StyleSheet.create({
  scaledBannerWrap: {
    marginTop: 6,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#DDE7D5',
  },
  scaledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  scaledBannerText: {
    flex: 1,
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
  },
  scaledBannerLink: {
    color: '#3F6845',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
    textDecorationLine: 'underline',
  },
  bookPickPanel: { marginHorizontal: 20, marginBottom: 14, padding: 14, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#4E7A54' },
  bookPickTitle: { fontFamily: 'Jost-Bold', fontSize: 16, color: '#2F4535', marginBottom: 10 },
  bookPickRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, marginBottom: 8, borderRadius: 12, borderWidth: 1, borderColor: '#C8D6BE', backgroundColor: '#ECF2E6' },
  bookPickRowBusy: { backgroundColor: '#4E7A54', borderColor: '#4E7A54' },
  bookPickRowText: { flex: 1, fontFamily: 'Jost-SemiBold', fontSize: 16, color: '#2F4535', marginRight: 8 },
  bookPickChevron: { fontSize: 22, color: '#4E7A54' },
  bookPickFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  bookPickLink: { fontFamily: 'Jost-SemiBold', fontSize: 14, color: '#3F6845', textDecorationLine: 'underline', paddingVertical: 8 },
  overlayBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.34)',
    justifyContent: 'flex-end',
  },
  overlaySheetKeyboardAvoid: {
    width: '100%',
    justifyContent: 'flex-end',
  },
  overlayBackdropTap: {
    ...StyleSheet.absoluteFillObject,
  },
  overlaySheet: {
    maxHeight: '92%',
    backgroundColor: '#ECF2E6',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    overflow: 'hidden',
  },
  overlayContent: {
    paddingBottom: 30,
  },
  overlayImageWrap: {
    overflow: 'hidden',
    height: 300,
  },
  overlayImage: {
    flex: 1,
  },
  overlayImageInner: {
    borderRadius: 22,
  },
  overlayCloseBtn: {
    position: 'absolute',
    right: 14,
    top: 14,
    width: 34,
    height: 34,
    borderRadius: 99,
    backgroundColor: 'rgba(26,14,5,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayCloseBtnText: {
    color: '#fff',
    fontSize: 19,
    lineHeight: 20,
    fontFamily: 'Jost-Regular',
  },
  overlayBody: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  overlayFoodEmoji: {
    fontSize: 30,
  },
  linkTagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  linkTag: {
    textDecorationLine: 'underline',
  },
  sharedByTag: {
    alignSelf: 'center',
    marginTop: 6,
    marginBottom: 2,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#ECF2E6',
    color: '#3F5645',
    fontSize: 12,
    fontWeight: '700',
  },
  overlayTitle: {
    marginTop: 8,
    color: '#2F4535',
    fontSize: 22,
    lineHeight: 30,
    fontFamily: 'PlayfairDisplay-Bold',
  },
  overlayTitleInput: {
    marginTop: 8,
    color: '#2F4535',
    fontSize: 20,
    lineHeight: 26,
    fontFamily: 'PlayfairDisplay-Bold',
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 10,
    backgroundColor: '#ECF2E6',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  editFieldsGrid: {
    marginTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  editFieldCol: {
    width: '31%',
  },
  editFieldFull: {
    marginTop: 14,
  },
  editFieldLabel: {
    marginBottom: 6,
    color: '#5C7262',
    fontSize: 10,
    letterSpacing: 0.6,
    fontFamily: 'Jost-Bold',
  },
  editFieldHint: {
    marginBottom: 6,
    color: '#6B7F66',
    fontSize: 11,
    fontFamily: 'Jost-Regular',
    fontStyle: 'italic',
  },
  editFieldInput: {
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 10,
    backgroundColor: '#ECF2E6',
    color: '#2F4535',
    fontSize: 13,
    fontFamily: 'Jost-Regular',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  editFieldInputMultiline: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
  editActionsRow: {
    marginTop: 16,
    flexDirection: 'row',
    gap: 10,
  },
  editSaveBtn: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: '#3F5645',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  editCancelBtn: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: '#C8D6BE',
    borderWidth: 1,
    borderColor: '#C8D6BE',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  overlayMetaRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  overlayMetaText: {
    color: '#5C7262',
    fontSize: 12,
    fontFamily: 'Jost-Regular',
  },
  overlayDifficultyPill: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 999,
    backgroundColor: '#ECF2E6',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  difficultyDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  difficultyDotFilled: {
    backgroundColor: '#3F6845',
  },
  difficultyDotEmpty: {
    borderWidth: 1,
    borderColor: '#3F6845',
    backgroundColor: 'transparent',
  },
  overlayDifficultyText: {
    marginLeft: 4,
    color: '#3F6845',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },
  alreadySavedText: {
    marginTop: 10,
    color: '#3F6845',
    fontSize: 12,
    fontFamily: 'Jost-Bold',
  },
  overlayDivider: {
    marginTop: 10,
    marginBottom: 14,
    height: 1,
    backgroundColor: '#C8D6BE',
  },
  overlayLastDivider: {
    height: 100,
    backgroundColor: 'transparent',
  },
  overlayDescriptionCard: {
    borderRadius: 8,
    borderLeftWidth: 6,
    borderLeftColor: '#3F5645',
    backgroundColor: '#DDE7D5',
    paddingHorizontal: 10,
    paddingVertical: 14,
  },
  overlayDescriptionText: {
    color: '#5C7262',
    fontSize: 10,
    lineHeight: 16,
    fontFamily: 'PlayfairDisplay-Italic',
  },
  overlayThumbsRow: {
    marginTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  overlayThumbImage: {
    width: 100,
    height: 100,
  },
  photoMainTag: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    backgroundColor: 'rgba(63,86,69,0.9)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  photoMainTagText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  photoMoreBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoMoreBtnText: { color: '#3F5645', fontSize: 18, fontWeight: '800', marginTop: -6 },
  heroGridPill: {
    position: 'absolute',
    left: 14,
    bottom: 26,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(26,14,16,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroGridPillText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  heroDots: {
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  heroDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginHorizontal: 3,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  heroDotOn: { backgroundColor: '#FFFFFF', width: 9, height: 9, borderRadius: 5 },
  viewerWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#1A0E10',
    zIndex: 50,
  },
  viewerTop: {
    position: 'absolute',
    top: 54,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  viewerBtn: {
    minWidth: 40,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  viewerCount: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  viewerGrid: {
    paddingHorizontal: 16,
    paddingTop: 110,
    paddingBottom: 40,
  },
  viewerGridImg: { flex: 1 },
  viewerGridImgInner: { borderRadius: 12 },
  photoHint: { marginTop: 8, color: '#4F6455', fontSize: 12 },
  overlayThumbImageInner: {
    borderRadius: 10,
  },
  overlayCameraPlaceholder: {
    width: 100,
    height: 100,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#C8D6BE',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayCameraIcon: {
    fontSize: 30,
    opacity: 0.65,
  },
  overlaySectionTitle: {
    marginTop: 26,
    color: '#3F5645',
    fontSize: 11,
    letterSpacing: 3,
    fontFamily: 'Jost-Bold',
  },
  overlayServings: {
    color: '#5C7262',
    letterSpacing: 0,
    fontFamily: 'Jost-Regular',
  },
  overlayTopActionsRow: {
    marginTop: 10,
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  overlayActionPill: {
    backgroundColor: '#3F5645',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  overlayActionPillCook: {
    backgroundColor: '#4E7A54',
  },
  overlayActionText: {
    color: '#ECF2E6',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },
  overlayIngredientsList: {
    gap: 8,
  },
  textSizeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 6,
  },
  textSizeBtn: {
    marginLeft: 8,
    minWidth: 44,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    backgroundColor: '#ECF2E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textSizeBtnOff: {
    opacity: 0.35,
  },
  textSizeBtnTextSmall: {
    color: '#3F5645',
    fontSize: 13,
    fontFamily: 'Jost-Bold',
  },
  textSizeBtnTextBig: {
    color: '#3F5645',
    fontSize: 22,
    fontFamily: 'Jost-Bold',
  },
  overlayIngredientItem: {
    borderBottomWidth: 1,
    borderBottomColor: '#C8D6BE',
    paddingBottom: 4,
  },
  overlayIngredientText: {
    color: '#5C7262',
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Jost-Regular',
  },
  overlayTipText: {
    marginTop: 14,
    color: '#2F4535',
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'PlayfairDisplay-BoldItalic',
  },
  overlayStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#C8D6BE',
  },
  overlayStepNum: {
    width: 28,
    height: 28,
    borderRadius: 99,
    backgroundColor: '#3F5645',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  overlayStepNumText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: 'Jost-Bold',
  },
  overlayStepText: {
    flex: 1,
    color: '#5C7262',
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Jost-Regular',
  },
  overlayNoteBox: {
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 10,
    borderLeftWidth: 6,
    borderLeftColor: '#3F5645',
    backgroundColor: '#ECF2E6',
    minHeight: 100,
    marginLeft: -5,
    padding: 10,
  },
  overlayNoteInput: {
    color: '#2F4535',
    fontSize: 12,
    lineHeight: 18,
    minHeight: 80,
    textAlignVertical: 'top',
    fontFamily: 'Jost-Regular',
  },
  overlaySaveNoteBtn: {
    marginTop: 14,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#66795F',
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: '#ECF2E6',
  },
  overlaySaveNoteBtnText: {
    color: '#5C7262',
    fontSize: 10,
    letterSpacing: 1,
    fontFamily: 'Jost-Bold',
  },
  overlayBottomActionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  overlayBottomBtn: {
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  overlayBottomBtnDark: {
    backgroundColor: '#3F5645',
  },
  overlayBottomBtnSplit: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  overlaySaveDropdownDivider: {
    width: 1,
    height: 14,
    marginHorizontal: 10,
    backgroundColor: 'rgba(241,241,232,0.4)',
  },
  overlaySaveDropdownChevronBtn: {
    paddingVertical: 2,
  },
  overlaySaveDropdownChevron: {
    color: '#ECF2E6',
    fontSize: 12,
  },
  overlayBottomBtnGreen: {
    backgroundColor: '#3F6845',
  },
  overlayBottomBtnInstacart: {
    backgroundColor: '#0B9A4B',
  },
  overlayBottomBtnEdit: {
    backgroundColor: '#5C7262',
  },
  overlayBottomBtnClose: {
    backgroundColor: '#C8D6BE',
    borderWidth: 1,
    borderColor: '#C8D6BE',
  },
  overlayBottomBtnDelete: {
    backgroundColor: '#F7E7E9',
    borderWidth: 1,
    borderColor: '#EEB7C0',
  },
  overlayBottomBtnTextLight: {
    color: '#ECF2E6',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },
  overlayBottomBtnTextDark: {
    color: '#2F4535',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },
  overlayBottomBtnTextDelete: {
    color: '#D34157',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },
  disabledBtn: {
    opacity: 0.55,
  },
});

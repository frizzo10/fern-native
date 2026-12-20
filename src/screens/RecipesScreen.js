import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TitleIconImage } from '../components/TitleIcon';
import {
  Alert,
  View,
  Text,
  StyleSheet,
  Image,
  ImageBackground,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Platform,
  Linking,
  Share,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import useLivePull from '../hooks/useLivePull';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, radius, shadow } from '../constants/tokens';
import { buildChapters, chapterNameById } from '../utils/cookbookChapters';
import { loadChapterMap, needsOrganizing, organizeBook, placeNewRecipes, LAYOUT_VERSION, LIBRARY_ID, libraryNeedsOrganizing } from '../services/cookbookOrganizer';
import { useSync, lastPush } from '../hooks/useSync';
import RecipeDetailModal from '../components/RecipeDetailModal';
import {
  pickFirst,
  getDifficultyLevel,
  firstNonEmptyArray,
  normalizeIdArray,
  normalizeRecipe,
  getRawRecipeId,
} from '../utils/recipeNormalize';
import { fetchRecipeImage } from '../utils/recipeImage';
import { addRecipeIngredientsToShoppingList } from '../utils/shoppingListSync';
import { uploadPhoto } from '../services/uploadPhotoService';
import NewCookbookModal from '../components/modals/NewCookbookModal';
import AddRecipesToCookbookModal from '../components/modals/AddRecipesToCookbookModal';
import ShareLinkModal from '../components/modals/ShareLinkModal';
import { translateRecipes, translateStrings } from '../services/translateService';
import AddSharedCookbookModal from '../components/modals/AddSharedCookbookModal';
import { createCookbookShareLink, fetchSharedCookbook, fetchSharedRecipe, parseShareLink, parseCookbookShareId } from '../services/shareService';
import { buildCookbookPdf } from '../services/cookbookPdfService';
import { getPublish, setPublish } from '../services/publishService';
import { openChat } from '../services/chatBus';
import PublishGuideModal from '../components/modals/PublishGuideModal';
import useLanguage from '../hooks/useLanguage';
import { useTour } from '../services/TourContext';
import useEntitlement from '../hooks/useEntitlement';
import { TIERS } from '../constants/tiers';
import UpgradeGateModal from '../components/UpgradeGateModal';
import SaveToCookbookModal from '../components/modals/SaveToCookbookModal';
import { cookbookCount, FREE_COOKBOOK_LIMIT, recipeLimitReached } from '../utils/freeLimits';

function resolveCoverUri(cover) {
  if (!cover || typeof cover !== 'string') return null;
  const trimmed = cover.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('data:')) {
    // Strip any embedded whitespace/newlines from the base64 payload —
    // a data URI with stray whitespace fails to decode in RN's Image,
    // often silently, even though the string "looks" well-formed.
    const commaIndex = trimmed.indexOf(',');
    if (commaIndex === -1) return trimmed;
    const header = trimmed.slice(0, commaIndex + 1);
    const payload = trimmed.slice(commaIndex + 1).replace(/\s/g, '');
    return `${header}${payload}`;
  }
  // Some older cb_covers entries were stored as bare base64 with no data: prefix.
  return `data:image/jpeg;base64,${trimmed.replace(/\s/g, '')}`;
}

// Same 12 binding colors (and the same pick rule) as the web app's
// SPINE_COLORS / getSpineColor. On the web a book only gets one of these when
// it has no saved colorId (and no cover photo); books with a colorId fall back
// to the default tan spine, so native does the same.
const SPINE_PALETTE = [
  { bg: '#A63145', dark: '#5C1520', tc: '#A8D5A2' },
  { bg: '#2E6040', dark: '#0F2A14', tc: '#E8C97A' },
  { bg: '#1A3A60', dark: '#050E1C', tc: '#F0D88A' },
  { bg: '#9B6A10', dark: '#3A2400', tc: '#F5E8B8' },
  { bg: '#6A2A7A', dark: '#1F0A28', tc: '#F5D8E8' },
  { bg: '#2A6060', dark: '#0A2020', tc: '#F0E8C0' },
  { bg: '#7A3A10', dark: '#1F0D03', tc: '#A8D5A2' },
  { bg: '#3D5260', dark: '#1A222A', tc: '#E8DCC0' },
  { bg: '#E8D9B8', dark: '#C4B696', tc: '#5C3A1E' },
  { bg: '#1A1A1A', dark: '#000000', tc: '#7DBD6A' },
  { bg: '#9B3A20', dark: '#3A1208', tc: '#F5D8B8' },
  { bg: '#5A5A30', dark: '#2A2A15', tc: '#E8D8A8' },
];

function getSpinePalette(id) {
  const key = String(id || '');
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) & 0xFFFFFF;
  }
  return SPINE_PALETTE[Math.abs(hash) % SPINE_PALETTE.length];
}

// Deterministic per-book pseudo-random size so the shelf reads as a real
// mixed bookshelf (varied widths/heights) instead of uniform tiles, while
// staying stable across re-renders — re-rolling on every render would make
// spines visibly resize any time unrelated screen state changes.
function hashSeed(value) {
  const str = String(value || '');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

const BOOK_SPINE_WIDTH_RANGE = [30, 46];
const BOOK_SPINE_HEIGHT_RANGE = [150, 190];

function getBookSpineSize(id) {
  const seed = hashSeed(id);
  const widthSpan = BOOK_SPINE_WIDTH_RANGE[1] - BOOK_SPINE_WIDTH_RANGE[0];
  const heightSpan = BOOK_SPINE_HEIGHT_RANGE[1] - BOOK_SPINE_HEIGHT_RANGE[0];
  const width = BOOK_SPINE_WIDTH_RANGE[0] + (seed % (widthSpan + 1));
  const height = BOOK_SPINE_HEIGHT_RANGE[0] + (Math.floor(seed / 7) % (heightSpan + 1));
  // Rotated title text runs the length of the spine — same ~46px margin
  // (padding + rules + sparkle) the spine's own paddingVertical/rule/sparkle sizes use.
  return { width, height, titleWidth: Math.max(90, height - 46) };
}

// Each editable recipe field may live under one of several legacy alias keys
// (see recipeNormalize.js's pickFirst chains). Editing should overwrite
// whichever alias key is already driving the displayed value rather than
// always writing the canonical key — otherwise a stale alias could keep
// winning pickFirst and the edit would silently not show up.
const RECIPE_FIELD_ALIASES = {
  title: { aliases: ['title', 'name', 'recipe_name', 'recipeTitle'], canonical: 'title' },
  category: { aliases: ['cuisine', 'category', 'type', 'mealType'], canonical: 'cuisine' },
  meal: { aliases: ['slot', 'meal', 'course'], canonical: 'meal' },
  time: { aliases: ['time'], canonical: 'time' },
  difficulty: { aliases: ['difficulty', 'skillLevel', 'level'], canonical: 'difficulty' },
  description: { aliases: ['description', 'summary', 'blurb', 'about'], canonical: 'description' },
  servings: { aliases: ['servings', 'serves', 'yield'], canonical: 'servings' },
  methodSteps: { aliases: ['method', 'steps', 'instructions', 'directions'], canonical: 'instructions' },
};

function applyRecipeFieldEdit(item, fieldKey, value) {
  const config = RECIPE_FIELD_ALIASES[fieldKey];
  if (!config) return { ...item, [fieldKey]: value };
  const existingKey = config.aliases.find((key) => item?.[key] !== undefined && item?.[key] !== null && item?.[key] !== '');
  const targetKey = existingKey || config.canonical;
  return { ...item, [targetKey]: value };
}

function normalizeBook(item, index) {
  const title = pickFirst(item?.title, item?.name, item?.book_title, item?.label, `Cookbook ${index + 1}`);
  const subtitle = pickFirst(item?.subtitle, item?.description, item?.author, item?.owner, 'My cookbook');
  const cover = pickFirst(
    Array.isArray(item?._cloudPhotos) ? item._cloudPhotos[0] : null,
    item?._cloudPhotos?.[0],
    item?._photoUrl,
    item?.image,
    item?.imageUrl,
    item?.cover,
    item?.coverImage,
    item?.thumbnail,
  );
  const recipes = firstNonEmptyArray(
    item?.recipes,
    item?.saved,
    item?.items,
    item?.recipe_ids,
  );
  const recipeCount = typeof item?.recipeCount === 'number'
    ? item.recipeCount
    : recipes.length;
  const recipeIds = Array.from(new Set([
    ...normalizeIdArray(item?.recipe_ids),
    ...normalizeIdArray(item?.recipeIds),
    ...normalizeIdArray(item?.recipeIDs),
    ...normalizeIdArray(item?.recipes),
    ...normalizeIdArray(item?.saved),
    ...normalizeIdArray(item?.items),
  ]));
  const color = pickFirst(item?.color, null);

  return {
    id: String(pickFirst(item?.id, item?.uuid, item?.book_id, `${index}`)),
    title,
    subtitle,
    cover,
    color,
    colorId: pickFirst(item?.colorId, null),
    theme: typeof item?.theme === 'string' ? item.theme : '',
    shared: !!item?.sharedFrom,
    sharedBy: typeof item?.sharedBy === 'string' ? item.sharedBy : '',
    recipeCount,
    recipeIds,
  };
}

export default function RecipesScreen({ user }) {
  const { t, locale } = useLanguage();
  const route = useRoute();
  const { maybeAutoStart } = useTour();
  const { data, loading: syncLoading, pull, pushAllFromStorage, pushChangedFromStorage } = useSync(user);

  useEffect(() => {
    maybeAutoStart('recipes');
  }, []);
  const [tab, setTab] = useState('recipes');
  const [query, setQuery] = useState('');
  // Quick sort: tap Meal, then Cuisine, then Dish to narrow the list step by step.
  const [fMeal, setFMeal] = useState('');
  const [newest, setNewest] = useState(false); // "Newest first": latest saved/imported recipes on top
  const [fCuisine, setFCuisine] = useState('');
  const [fDish, setFDish] = useState('');
  const [fWho, setFWho] = useState('');
  const [peekId, setPeekId] = useState(null); // shelf: tapped spine shows a preview card first
  const [bMeal, setBMeal] = useState('');
  const [bCuisine, setBCuisine] = useState('');
  const [bDish, setBDish] = useState('');
  const [selectedBook, setSelectedBook] = useState(null);
  const [selectedRecipe, setSelectedRecipe] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [noteByRecipeId, setNoteByRecipeId] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const [recipesLocal, setRecipesLocal] = useState([]);
  const [booksLocal, setBooksLocal] = useState([]);
  const [isNewCookbookVisible, setIsNewCookbookVisible] = useState(false);
  const { hasAccess } = useEntitlement();
  const [cookbookGate, setCookbookGate] = useState(false);
  const openNewCookbook = async () => {
    if (!hasAccess(TIERS.PRO) && (await cookbookCount()) >= FREE_COOKBOOK_LIMIT) { setCookbookGate(true); return; }
    setIsNewCookbookVisible(true);
  };
  const [isSharedCbVisible, setIsSharedCbVisible] = useState(false);
  const openSharedCookbook = async () => {
    if (!hasAccess(TIERS.PRO) && (await cookbookCount()) >= FREE_COOKBOOK_LIMIT) { setCookbookGate(true); return; }
    setIsSharedCbVisible(true);
  };
  // Pasted share link -> new cookbook + all its recipes, saved and synced like any other.
  const handleAddSharedCookbook = async (linkText) => {
    try {
      const { kind, id } = parseShareLink(linkText);
      if (!kind) return { ok: false, error: 'shared_cb_err_link' };
      if (kind === 'recipe' || kind === 'unknown') {
        // A shared recipe link (or a bare id that is not a cookbook): save it to My Recipes.
        let recipe = null;
        try {
          recipe = await fetchSharedRecipe(id);
        } catch (e) {
          if (kind === 'recipe' || String(e?.message) !== 'not_found') throw e;
        }
        if (recipe) {
          const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
          const baseSaved = Array.isArray(storedSaved) ? storedSaved : [];
          const key = recipe.title.trim().toLowerCase();
          if (baseSaved.some((r) => String(r?.title || '').trim().toLowerCase() === key)) return { ok: false, error: 'shared_rc_err_already' };
          if (!hasAccess(TIERS.PRO) && (await recipeLimitReached())) return { ok: false, error: 'shared_rc_err_limit' };
          const nextSaved = [...baseSaved, { ...recipe, id: `shared-${Date.now()}`, _bookIds: [] }];
          await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
          const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
          await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, recipes: nextSaved }));
          await pushChangedFromStorage({ saved: nextSaved });
          await pull();
          return { ok: true, recipe: true, name: recipe.title };
        }
      }
      const shared = await fetchSharedCookbook(linkText);
      const storedBooks = JSON.parse(await AsyncStorage.getItem('rv4_books') || 'null');
      const baseBooks = Array.isArray(storedBooks) ? storedBooks : (Array.isArray(booksLocal) ? booksLocal : []);
      if (baseBooks.some((b) => b?.sharedFrom === shared.id)) return { ok: false, error: 'shared_cb_err_already' };

      const stamp = Date.now();
      const bookId = `cb_${stamp}`;
      const newBook = {
        id: bookId, title: shared.name, name: shared.name, subtitle: 'Shared cookbook',
        color: '#1F5C3A', cover: shared.cover || '', recipeIds: [], sharedFrom: shared.id,
        sharedBy: shared.sharedBy || '',
      };
      const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const baseSaved = Array.isArray(storedSaved) ? storedSaved : [];
      const nextSaved = [
        ...baseSaved,
        ...shared.recipes.map((r, i) => ({ ...r, id: `shared-${stamp}-${i}`, _bookIds: [bookId], _shared: true, _sharedBy: shared.sharedBy || '' })),
      ];
      const nextBooks = [...baseBooks, newBook];

      await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
      await AsyncStorage.setItem('rv4_books', JSON.stringify(nextBooks));
      setBooksLocal(nextBooks);
      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, recipes: nextSaved, books: nextBooks }));
      await pushChangedFromStorage({ saved: nextSaved, books: nextBooks });
      await pull();
      return { ok: true, name: shared.name, count: shared.recipes.length };
    } catch (e) {
      const m = String(e?.message || '');
      if (m === 'not_a_link') return { ok: false, error: 'shared_cb_err_link' };
      if (m === 'not_found') return { ok: false, error: 'shared_cb_err_notfound' };
      return { ok: false, error: 'shared_cb_err_generic' };
    }
  };
  // A recipe opened from a share link. iOS can drop a Modal shown while the app is still
  // coming back from Messages (or while another sheet closes), so wait until the app is
  // active, show it, and if the viewer never reports it is on screen, show it again.
  const shownRef = useRef(false);
  const showRecipeSurely = (recipe) => {
    if (!recipe) return;
    let tries = 0;
    const attempt = () => {
      if (AppState.currentState !== 'active') { if (tries++ < 40) setTimeout(attempt, 300); return; }
      shownRef.current = false;
      setSelectedRecipe(null);
      setTimeout(() => {
        setSelectedRecipe(recipe);
        setNoteText(recipe.note || '');
        setTimeout(() => { if (!shownRef.current && tries++ < 4) attempt(); }, 1600);
      }, 120);
    };
    setTimeout(attempt, 900);
  };
  // Opened from a fern:// share link (App.js -> linkBus): import it straight away, no pasting.
  const handledImportRef = useRef('');
  useEffect(() => {
    const link = route?.params?.importLink;
    const nonce = String(route?.params?.importNonce || '');
    if (!link || !nonce || handledImportRef.current === nonce) return;
    handledImportRef.current = nonce;
    (async () => {
      setTab('cookbooks');
      setSelectedBook(null);
      if (/cookbook-share/i.test(link) && !hasAccess(TIERS.PRO) && (await cookbookCount()) >= FREE_COOKBOOK_LIMIT) { setCookbookGate(true); return; }
      // A shared RECIPE: ask where to keep it (My Recipes or a cookbook), then open it.
      try {
        const parsed = parseShareLink(link);
        if (parsed.kind === 'recipe' || parsed.kind === 'unknown') {
          let shared = null;
          try { shared = await fetchSharedRecipe(parsed.id); } catch (e) {
            if (parsed.kind === 'recipe' || String(e?.message) !== 'not_found') throw e;
          }
          if (shared) {
            const stored = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
            const list = Array.isArray(stored) ? stored : [];
            const key = shared.title.trim().toLowerCase();
            const dup = list.find((r) => String(r?.title || r?.name || '').trim().toLowerCase() === key);
            if (dup) {
              // Already own it: keep the copy, but bring over any photos it doesn't have yet.
              let opened = dup;
              try {
                const isWeb = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
                const have = (Array.isArray(dup._cloudPhotos) ? dup._cloudPhotos : []).filter(isWeb);
                if (!have.length && isWeb(dup._photoUrl)) have.push(dup._photoUrl);
                const merged = [...have];
                (shared._cloudPhotos || []).forEach((u) => { if (isWeb(u) && !merged.includes(u)) merged.push(u); });
                if (merged.length > have.length) {
                  opened = { ...dup, _cloudPhotos: merged };
                  const next = list.map((r) => (r === dup ? opened : r));
                  await AsyncStorage.setItem('rv4_saved', JSON.stringify(next));
                  const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
                  await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, recipes: next }));
                  pushChangedFromStorage({ saved: next }).then(() => pull()).catch(() => {});
                }
              } catch (e) {}
              setTab('recipes'); showRecipeSurely(normalizeRecipe(opened)); return;
            }
            if (!hasAccess(TIERS.PRO) && (await recipeLimitReached())) { Alert.alert(t('shared_cb_title'), t('shared_rc_err_limit')); return; }
            setPendingShared(shared);
            return;
          }
        }
      } catch (e) {
        Alert.alert(t('shared_cb_title'), t('shared_cb_err_generic'));
        return;
      }
      const r = await handleAddSharedCookbook(link);
      Alert.alert(
        t('shared_cb_title'),
        r.ok ? (r.recipe ? t('shared_rc_added', { name: r.name }) : t('shared_cb_added', { name: r.name, count: r.count })) : t(r.error),
      );
    })();
  }, [route?.params?.importLink, route?.params?.importNonce]);
  // Recipe that arrived from a share link, waiting for the person to pick where to save it.
  const [pendingShared, setPendingShared] = useState(null);
  const confirmPendingShared = async ({ bookId, cuisine, mealType }) => {
    const shared = pendingShared;
    if (!shared) return;
    try {
      const stored = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const base = Array.isArray(stored) ? stored : [];
      const entry = {
        ...shared, id: `shared-${Date.now()}`, _bookIds: bookId ? [bookId] : [],
        cuisine: cuisine || shared.cuisine, mealType: mealType || shared.mealType,
      };
      const next = [...base, entry];
      await AsyncStorage.setItem('rv4_saved', JSON.stringify(next));
      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, recipes: next }));
      setPendingShared(null);
      setTab('recipes');
      // iOS drops a Modal opened while another is still closing.
      showRecipeSurely(normalizeRecipe(entry));
      await pushChangedFromStorage({ saved: next });
      await pull();
    } catch (e) {
      setPendingShared(null);
      Alert.alert(t('shared_cb_title'), t('shared_cb_err_generic'));
    }
  };
  const [isCreatingCookbook, setIsCreatingCookbook] = useState(false);
  const [isEditCookbookVisible, setIsEditCookbookVisible] = useState(false);
  const [isSavingCookbookEdit, setIsSavingCookbookEdit] = useState(false);
  const [isAddRecipesVisible, setIsAddRecipesVisible] = useState(false);
  const [isShareCookbookVisible, setIsShareCookbookVisible] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pubOpen, setPubOpen] = useState(false);
  const [pubSaved, setPubSaved] = useState(null); // { pdfUrl, pages } once a PDF was made for the open cookbook
  useEffect(() => {
    let live = true;
    setPubSaved(null);
    if (selectedBook?.id != null) {
      getPublish(selectedBook.id).then((p) => { if (live && p?.pdfUrl) setPubSaved({ pdfUrl: p.pdfUrl, pages: p.pages, trim: p.trim, color: p.color }); });
    }
    return () => { live = false; };
  }, [selectedBook?.id]);
  const [isSavingAddRecipes, setIsSavingAddRecipes] = useState(false);
  const attemptedImageFetchIds = useRef(new Set());

  useLivePull(pull);

  React.useEffect(() => {
    setRecipesLocal(Array.isArray(data.recipes) ? data.recipes : []);
    setBooksLocal(Array.isArray(data.books) ? data.books : []);
  }, [data.books, data.recipes]);

  const openRecipeDetail = (recipe) => {
    setSelectedRecipe(recipe);
    setNoteText(noteByRecipeId[recipe.id] ?? recipe.note ?? '');
  };

  const syncRecipeCache = async (nextSaved) => {
    const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
    const nextCache = {
      ...cache,
      recipes: nextSaved,
    };
    await AsyncStorage.setItem('fern_sync_cache', JSON.stringify(nextCache));
  };

  const persistRecipeNote = async () => {
    if (!selectedRecipe) return;

    const trimmed = noteText.trim();
    setIsSaving(true);
    try {
      const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const baseSaved = Array.isArray(storedSaved)
        ? storedSaved
        : (Array.isArray(data.recipes) ? data.recipes : []);

      const selectedId = String(selectedRecipe.id);
      const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

      const updatedSaved = baseSaved.map((item, index) => {
        const itemId = getRawRecipeId(item, index);
        const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
        const isMatch = itemId === selectedId || (selectedTitle && itemTitle === selectedTitle);
        if (!isMatch) return item;

        // Keep one canonical note field to avoid sending duplicates to backend.
        const { notes, myNote, ...rest } = item;
        return {
          ...rest,
          note: trimmed,
        };
      });

      // A recipe opened here that is not in the library yet (e.g. from a share link): Save adds it.
      const wasFound = baseSaved.some((item, index) => {
        const itemId = getRawRecipeId(item, index);
        const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
        return itemId === selectedId || (selectedTitle && itemTitle === selectedTitle);
      });
      if (!wasFound) {
        if (!hasAccess(TIERS.PRO) && (await recipeLimitReached())) { setCookbookGate(false); Alert.alert(t('shared_cb_title'), t('shared_rc_err_limit')); setIsSaving(false); return; }
        updatedSaved.push({
          title: selectedRecipe.title,
          emoji: selectedRecipe.emoji,
          cuisine: selectedRecipe.category || selectedRecipe.cuisine || '',
          mealType: selectedRecipe.meal || selectedRecipe.mealType || '',
          time: selectedRecipe.time || '',
          difficulty: selectedRecipe.difficulty || '',
          description: selectedRecipe.description || '',
          ingredients: selectedRecipe.ingredients || [],
          instructions: selectedRecipe.methodSteps || selectedRecipe.instructions || [],
          _cloudPhotos: selectedRecipe._cloudPhotos || [],
          id: `shared-${Date.now()}`,
          note: trimmed,
          _bookIds: [],
        });
      }

      await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
      await syncRecipeCache(updatedSaved);

      setNoteByRecipeId((prev) => ({
        ...prev,
        [selectedId]: trimmed,
      }));

      await pushAllFromStorage();
      setSelectedRecipe(null);
    } catch (e) {
      console.warn('Save recipe note failed:', e);
    } finally {
      setIsSaving(false);
    }
  };

  // Deliberately does NOT close selectedRecipe on success (unlike
  // persistRecipeNote above) — this runs from inside SaveToCookbookModal, a
  // second Modal nested within RecipeDetailModal's own Modal. Closing the
  // outer detail view while that inner modal is still tearing down leaves
  // RN's native modal stack broken/unresponsive on iOS, so it patches
  // selectedRecipe in place instead.
  const persistSelectedRecipeToCookbook = async ({ bookId, cuisine, mealType }) => {
    if (!selectedRecipe) return;

    setIsSaving(true);
    try {
      const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const baseSaved = Array.isArray(storedSaved)
        ? storedSaved
        : (Array.isArray(data.recipes) ? data.recipes : []);

      const selectedId = String(selectedRecipe.id);
      const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

      const updatedSaved = baseSaved.map((item, index) => {
        const itemId = getRawRecipeId(item, index);
        const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
        const isMatch = itemId === selectedId || (selectedTitle && itemTitle === selectedTitle);
        if (!isMatch) return item;

        const { _bookId: _oldBook, ...rest } = item; // the old one-cookbook field would keep it in the old book
        return {
          ...rest,
          cuisine: cuisine || item.cuisine,
          mealType: mealType || item.mealType,
          _bookIds: bookId ? [bookId] : [],
        };
      });

      await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
      await syncRecipeCache(updatedSaved);

      // Send the changed list itself, so a refresh that lands in between can't undo the move.
      // In the background, so the cookbook sheet closes at once on a weak signal.
      pushChangedFromStorage({ saved: updatedSaved }).then(() => pull()).catch(() => {});

      setSelectedRecipe((current) => (
        current && String(current.id) === selectedId
          ? { ...current, category: cuisine || current.category, meal: mealType || current.meal, bookIds: bookId ? [String(bookId)] : [] }
          : current
      ));
    } catch (e) {
      console.warn('Save recipe to cookbook failed:', e);
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddSelectedRecipeToShoppingList = async () => {
    if (!selectedRecipe) return;

    const ingredients = Array.isArray(selectedRecipe.ingredients) ? selectedRecipe.ingredients : [];
    if (!ingredients.length) {
      Alert.alert(t('no_items'), t('no_items_desc'));
      return;
    }

    setIsSaving(true);
    try {
      const existingItems = Array.isArray(data.shopping) ? data.shopping : [];
      const { addedCount, checkedCount } = await addRecipeIngredientsToShoppingList(selectedRecipe, existingItems);

      await pushAllFromStorage();
      await pull();

      // (no success popup: the viewer closes and the app opens the list)
    } catch (e) {
      console.warn('Add to shopping list failed:', e);
      Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRecipe = async () => {
    if (!selectedRecipe) return;

    Alert.alert(
      t('delete_recipe_title'),
      t('delete_recipe_desc', { title: selectedRecipe.title }),
      [
        { text: t('cancel_btn'), style: 'cancel' },
        {
          text: t('delete_recipe_confirm'),
          style: 'destructive',
          onPress: async () => {
            setIsSaving(true);
            try {
              const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
              const baseSaved = Array.isArray(storedSaved)
                ? storedSaved
                : (Array.isArray(recipesLocal) ? recipesLocal : []);

              const selectedId = String(selectedRecipe.id || '').trim();
              const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

              const nextSaved = baseSaved.filter((recipe, index) => {
                const rawId = getRawRecipeId(recipe, index).trim();
                const rawTitle = String(pickFirst(recipe?.title, recipe?.name, recipe?.recipe_name, recipe?.recipeTitle, '')).trim().toLowerCase();
                const idMatches = selectedId && rawId === selectedId;
                const titleMatches = selectedTitle && rawTitle === selectedTitle;
                return !(idMatches || titleMatches);
              });

              await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
              await syncRecipeCache(nextSaved);
              setRecipesLocal(nextSaved);
              setNoteByRecipeId((prev) => {
                const nextNotes = { ...prev };
                delete nextNotes[selectedId];
                return nextNotes;
              });

              const response = await pushChangedFromStorage({ saved: nextSaved });
              console.log('[recipes-sync] deleted saved recipe', {
                selectedRecipeId: selectedId,
                selectedRecipeTitle: selectedRecipe.title,
                remainingCount: nextSaved.length,
              });
              console.log('[recipes-sync] backend response after delete', response);

              setSelectedRecipe(null);
              await pull();
            } catch (e) {
              console.warn('Delete recipe failed:', e);
              Alert.alert(t('delete_recipe_failed_title'), t('delete_recipe_failed_desc'));
            } finally {
              setIsSaving(false);
            }
          },
        },
      ]
    );
  };

  const handleDeleteBook = async () => {
    if (!selectedBook) return;

    Alert.alert(
      t('delete_cookbook_title'),
      t('delete_cookbook_desc', { title: selectedBook.title }),
      [
        { text: t('cancel_btn'), style: 'cancel' },
        {
          text: t('delete_recipe_confirm'),
          style: 'destructive',
          onPress: async () => {
            try {
              const storedBooks = JSON.parse(await AsyncStorage.getItem('rv4_books') || 'null');
              const baseBooks = Array.isArray(storedBooks)
                ? storedBooks
                : (Array.isArray(booksLocal) ? booksLocal : []);

              const selectedId = String(selectedBook.id || '').trim();
              const selectedTitle = String(selectedBook.title || '').trim().toLowerCase();

              const nextBooks = baseBooks.filter((book, index) => {
                const rawId = String(pickFirst(book?.id, book?.uuid, book?.book_id, `${index}`)).trim();
                const rawTitle = String(pickFirst(book?.title, book?.name, book?.book_title, '')).trim().toLowerCase();
                const idMatches = selectedId && rawId === selectedId;
                const titleMatches = selectedTitle && rawTitle === selectedTitle;
                return !(idMatches || titleMatches);
              });

              await AsyncStorage.setItem('rv4_books', JSON.stringify(nextBooks));
              setBooksLocal(nextBooks);

              const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
              await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({
                ...cache,
                books: nextBooks,
              }));

              const response = await pushChangedFromStorage({ books: nextBooks });
              console.log('[books-sync] deleted cookbook', {
                selectedBookId: selectedId,
                selectedBookTitle: selectedBook.title,
                remainingCount: nextBooks.length,
              });
              console.log('[books-sync] backend response after delete', response);

              setSelectedBook(null);
              await pull();
            } catch (e) {
              console.warn('Delete cookbook failed:', e);
              Alert.alert(t('delete_recipe_failed_title'), t('delete_cookbook_failed_desc'));
            }
          },
        },
      ]
    );
  };

  const handleCreateCookbook = async ({ name, photo, color, theme }) => {
    setIsCreatingCookbook(true);
    try {
      let coverUrl = null;
      const bookId = `cb_${Date.now()}`;

      if (photo?.base64) {
        const dataUri = `data:${photo.mimeType || 'image/jpeg'};base64,${photo.base64}`;
        try { coverUrl = await uploadPhoto(dataUri, `cover_${bookId}_${Date.now()}.jpg`); } catch (e) {
          // Never save a cookbook without the cover the person picked; say why and keep the sheet open.
          Alert.alert(t('cookbook_create_failed_title'), String(e?.message || e));
          return;
        }
      }

      const storedBooks = JSON.parse(await AsyncStorage.getItem('rv4_books') || 'null');
      const baseBooks = Array.isArray(storedBooks)
        ? storedBooks
        : (Array.isArray(booksLocal) ? booksLocal : []);

      const newBook = {
        id: bookId,
        title: name,
        name,
        subtitle: 'My cookbook',
        theme: theme || '',
        color,
        cover: coverUrl,
        recipeIds: [],
      };
      const nextBooks = [...baseBooks, newBook];

      await AsyncStorage.setItem('rv4_books', JSON.stringify(nextBooks));
      setBooksLocal(nextBooks);

      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, books: nextBooks }));

      // Saved on the phone: close the sheet now and upload in the background
      // (a slow sync used to keep the sheet spinning, so it looked frozen).
      setIsNewCookbookVisible(false);
      setIsCreatingCookbook(false);
      pushChangedFromStorage({ books: nextBooks }).then(() => pull()).catch((err) => console.warn('Cookbook sync failed:', err));
    } catch (e) {
      console.warn('Create cookbook failed:', e);
      Alert.alert(t('cookbook_create_failed_title'), t('cookbook_create_failed_desc'));
    } finally {
      setIsCreatingCookbook(false);
    }
  };

  const handleEditCookbook = async ({ name, photo, color, theme }) => {
    if (!selectedBook) return;
    setIsSavingCookbookEdit(true);
    try {
      let coverUrl = selectedBook.cover || null;
      if (photo?.base64) {
        const dataUri = `data:${photo.mimeType || 'image/jpeg'};base64,${photo.base64}`;
        try { coverUrl = await uploadPhoto(dataUri, `cover_${selectedBook.id}_${Date.now()}.jpg`); } catch (e) {
          Alert.alert(t('cookbook_edit_failed_title'), String(e?.message || e));
          return;
        }
      }

      const storedBooks = JSON.parse(await AsyncStorage.getItem('rv4_books') || 'null');
      const baseBooks = Array.isArray(storedBooks)
        ? storedBooks
        : (Array.isArray(booksLocal) ? booksLocal : []);

      const selectedId = String(selectedBook.id || '').trim();
      const selectedTitle = String(selectedBook.title || '').trim().toLowerCase();

      const nextBooks = baseBooks.map((book, index) => {
        const rawId = String(pickFirst(book?.id, book?.uuid, book?.book_id, `${index}`)).trim();
        const rawTitle = String(pickFirst(book?.title, book?.name, book?.book_title, '')).trim().toLowerCase();
        const isMatch = (selectedId && rawId === selectedId) || (selectedTitle && rawTitle === selectedTitle);
        if (!isMatch) return book;
        return {
          ...book,
          title: name,
          name,
          color,
          theme: theme || '',
          cover: coverUrl,
        };
      });

      await AsyncStorage.setItem('rv4_books', JSON.stringify(nextBooks));
      setBooksLocal(nextBooks);

      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, books: nextBooks }));

      await pushChangedFromStorage({ books: nextBooks });

      setSelectedBook((prev) => (prev ? { ...prev, title: name, color, theme: theme || '', cover: coverUrl } : prev));
      setIsEditCookbookVisible(false);
      await pull();
    } catch (e) {
      console.warn('Edit cookbook failed:', e);
      Alert.alert(t('cookbook_edit_failed_title'), t('cookbook_edit_failed_desc'));
    } finally {
      setIsSavingCookbookEdit(false);
    }
  };

  const handleSaveRecipeEdits = async (patch) => {
    if (!selectedRecipe) return;
    setIsSaving(true);
    try {
      const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const baseSaved = Array.isArray(storedSaved)
        ? storedSaved
        : (Array.isArray(recipesLocal) ? recipesLocal : []);

      const selectedId = String(selectedRecipe.id);
      const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

      const nextSaved = baseSaved.map((item, index) => {
        const itemId = getRawRecipeId(item, index);
        const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
        const isMatch = itemId === selectedId || (selectedTitle && itemTitle === selectedTitle);
        if (!isMatch) return item;

        let next = item;
        if (patch.title !== undefined) next = applyRecipeFieldEdit(next, 'title', patch.title);
        if (patch.category !== undefined) next = applyRecipeFieldEdit(next, 'category', patch.category);
        if (patch.meal !== undefined) next = applyRecipeFieldEdit(next, 'meal', patch.meal);
        if (patch.time !== undefined) next = applyRecipeFieldEdit(next, 'time', patch.time);
        if (patch.difficulty !== undefined) next = applyRecipeFieldEdit(next, 'difficulty', patch.difficulty);
        if (patch.description !== undefined) next = applyRecipeFieldEdit(next, 'description', patch.description);
        if (patch.servings !== undefined) next = applyRecipeFieldEdit(next, 'servings', patch.servings);
        if (patch.methodSteps !== undefined) next = applyRecipeFieldEdit(next, 'methodSteps', patch.methodSteps);
        if (patch.ingredients !== undefined) next = { ...next, ingredients: patch.ingredients };
        return next;
      });

      await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
      await syncRecipeCache(nextSaved);
      setRecipesLocal(nextSaved);
      setSelectedRecipe((prev) => (prev ? { ...prev, ...patch } : prev));

      await pushChangedFromStorage({ saved: nextSaved });
      await pull();
    } catch (e) {
      console.warn('Save recipe edits failed:', e);
      Alert.alert(t('recipe_edit_save_failed_title'), t('recipe_edit_save_failed_desc'));
      throw e;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateRecipeImage = async (url) => {
    if (!selectedRecipe || !url) return;
    try {
      const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const baseSaved = Array.isArray(storedSaved)
        ? storedSaved
        : (Array.isArray(recipesLocal) ? recipesLocal : []);

      const selectedId = String(selectedRecipe.id);
      const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

      const nextSaved = baseSaved.map((item, index) => {
        const itemId = getRawRecipeId(item, index);
        const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
        const isMatch = itemId === selectedId || (selectedTitle && itemTitle === selectedTitle);
        if (!isMatch) return item;
        // Add to the recipe's photos instead of replacing them (the web app keeps several here).
        let existing = Array.isArray(item?._cloudPhotos)
          ? item._cloudPhotos.filter((u) => typeof u === 'string' && u)
          : [];
        // Keep the recipe's current picture (e.g. a looked-up photo) as the first one.
        if (!existing.length && typeof item?._photoUrl === 'string' && /^https?:\/\//i.test(item._photoUrl)) existing = [item._photoUrl];
        return { ...item, _cloudPhotos: [...existing, url] };
      });

      await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
      await syncRecipeCache(nextSaved);
      setRecipesLocal(nextSaved);
      setSelectedRecipe((prev) => {
        if (!prev) return prev;
        const photos = [...(Array.isArray(prev.photos) ? prev.photos : []), url];
        return { ...prev, image: prev.image || url, photos };
      });

      const pushResult = await pushChangedFromStorage({ saved: nextSaved });
      // Diagnostic: a save that never reached the server is otherwise invisible (the next refresh
      // brings the old recipe back). Show the real status so the cause can be read off the phone.
      const pushOk = pushResult && lastPush.status >= 200 && lastPush.status < 300
        && pushResult.success !== false && !pushResult.error;
      if (!pushOk) {
        Alert.alert(
          t('recipe_image_update_failed_title'),
          `${t('recipe_image_update_failed_desc')}\n\nStatus: ${lastPush.status ?? 'none'}\nSize: ${Math.round((lastPush.bytes || 0) / 1024)} KB\n${lastPush.error || (pushResult && (pushResult.error || pushResult.message)) || ''}`
        );
      }
    } catch (e) {
      console.warn('Update recipe image failed:', e);
      Alert.alert(t('recipe_image_update_failed_title'), t('recipe_image_update_failed_desc'));
      throw e;
    }
  };

  // Make a photo the main one (move it first) or remove it: `photos` is the recipe's new full list.
  const handleSetRecipePhotos = async (photos) => {
    if (!selectedRecipe || !Array.isArray(photos)) return;
    try {
      const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const baseSaved = Array.isArray(storedSaved)
        ? storedSaved
        : (Array.isArray(recipesLocal) ? recipesLocal : []);
      const selectedId = String(selectedRecipe.id);
      const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();
      const nextSaved = baseSaved.map((item, index) => {
        const itemId = getRawRecipeId(item, index);
        const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
        const isMatch = itemId === selectedId || (selectedTitle && itemTitle === selectedTitle);
        return isMatch ? { ...item, _cloudPhotos: photos } : item;
      });
      await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
      await syncRecipeCache(nextSaved);
      setRecipesLocal(nextSaved);
      setSelectedRecipe((prev) => (prev ? { ...prev, image: photos[0] || null, photos } : prev));
      const pushResult = await pushChangedFromStorage({ saved: nextSaved });
      const pushOk = pushResult && lastPush.status >= 200 && lastPush.status < 300
        && pushResult.success !== false && !pushResult.error;
      if (!pushOk) {
        Alert.alert(
          t('recipe_image_update_failed_title'),
          `${t('recipe_image_update_failed_desc')}\n\nStatus: ${lastPush.status ?? 'none'}\n${lastPush.error || ''}`
        );
      }
    } catch (e) {
      console.warn('Set recipe photos failed:', e);
      Alert.alert(t('recipe_image_update_failed_title'), t('recipe_image_update_failed_desc'));
    }
  };

  const handleSaveRecipesToBook = async (selectedIds) => {
    if (!selectedBook) return;
    setIsSavingAddRecipes(true);
    try {
      const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
      const baseSaved = Array.isArray(storedSaved)
        ? storedSaved
        : (Array.isArray(recipesLocal) ? recipesLocal : []);

      const selectedSet = new Set(selectedIds.map(String));
      const bookId = selectedBook.id;

      const nextSaved = baseSaved.map((item, index) => {
        const itemId = getRawRecipeId(item, index);
        const existingBookIds = Array.from(new Set([
          ...normalizeIdArray(item?._bookId),
          ...normalizeIdArray(item?._bookIds),
        ]));
        const shouldHave = selectedSet.has(itemId);
        const alreadyHas = existingBookIds.includes(bookId);
        if (shouldHave === alreadyHas) return item;

        const nextBookIds = shouldHave
          ? Array.from(new Set([...existingBookIds, bookId]))
          : existingBookIds.filter((id) => id !== bookId);

        const { _bookId, ...rest } = item;
        return { ...rest, _bookIds: nextBookIds };
      });

      await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
      await syncRecipeCache(nextSaved);
      setRecipesLocal(nextSaved);

      await pushChangedFromStorage({ saved: nextSaved });

      setIsAddRecipesVisible(false);
      await pull();
    } catch (e) {
      console.warn('Add recipes to cookbook failed:', e);
      Alert.alert(t('add_recipes_failed_title'), t('add_recipes_failed_desc'));
    } finally {
      setIsSavingAddRecipes(false);
    }
  };

  // Every recipe in the open cookbook — unlike `selectedBookRecipes`, this
  // ignores the on-screen search filter, since a share should include them all.
  const getAllSelectedBookRecipes = () => {
    if (!selectedBook) return [];
    return recipes.filter((recipe) => (
      recipe.bookIds.includes(selectedBook.id) || selectedBook.recipeIds.includes(String(recipe.id))
    ));
  };

  const handlePressShareCookbook = () => {
    if (!selectedBook) return;
    if (!getAllSelectedBookRecipes().length) {
      Alert.alert(t('share_cookbook_empty_title'), t('share_cookbook_empty_desc'));
      return;
    }
    setIsShareCookbookVisible(true);
  };

  // Print-ready PDF (Amazon KDP interior / Lemon Squeezy download). The share link only carries the book to the server,
  // which builds the PDF; nothing is sent to the person's contacts.
  const runCookbookPdf = async (trim) => {
    if (pdfBusy || !selectedBook) return;
    setPdfBusy(true);
    try {
      const rawBook = (Array.isArray(booksLocal) ? booksLocal : []).find(
        (book) => String(book?.id ?? book?.uuid ?? book?.book_id ?? '') === String(selectedBook.id),
      );
      const all = getAllSelectedBookRecipes();
      const chapters = buildChapters(all, chapterMap[selectedBook.id]);
      const ordered = chapters ? chapters.flatMap((c) => c.items) : all;
      const link = await createCookbookShareLink({
        title: selectedBook.title,
        colorId: rawBook?.colorId,
        recipes: ordered,
        chapterById: chapters ? chapterNameById(chapters, t) : null,
        coverUrl: selectedBook.cover,
        senderName: user?.name || '',
        message: '',
        token: user?.token,
      });
      const shareId = parseCookbookShareId(link);
      const out = await buildCookbookPdf({ shareId, token: user?.token, author: user?.name || '', trim });
      await setPublish(selectedBook.id, { pdfUrl: out.url, pages: out.pages, trim: out.trim || trim, color: !!out.color, kdpCoverUrl: '' }); // a new interior means any saved KDP cover has the wrong spine
      setPubSaved({ pdfUrl: out.url, pages: out.pages, trim: out.trim || trim, color: !!out.color });
      Alert.alert(
        t('pdf_ready_title'),
        t('pdf_ready_desc', { pages: out.pages }),
        [
          { text: t('pub_open_btn'), onPress: () => setTimeout(() => setPubOpen(true), 450) },
          { text: t('pdf_open'), onPress: () => Linking.openURL(out.url) },
          { text: t('pdf_share_link'), onPress: () => Share.share(Platform.OS === 'ios' ? { url: out.url } : { message: out.url }) },
          { text: t('close_btn'), style: 'cancel' },
        ],
      );
    } catch (e) {
      console.log('[cookbook-pdf] failed', e?.message || e);
      Alert.alert(t('pdf_failed_title'), `${t('pdf_failed_desc')}\n\n${String(e?.message || e).slice(0, 160)}`);
    } finally {
      setPdfBusy(false);
    }
  };

  const handlePressCookbookPdf = () => {
    if (!selectedBook || pdfBusy) return;
    if (!getAllSelectedBookRecipes().length) {
      Alert.alert(t('share_cookbook_empty_title'), t('share_cookbook_empty_desc'));
      return;
    }
    Alert.alert(t('pdf_pick_title'), t('pdf_pick_desc'), [
      { text: t('pdf_size_8x10'), onPress: () => runCookbookPdf('8x10') },
      { text: t('pdf_size_6x9'), onPress: () => runCookbookPdf('6x9') },
      { text: t('cancel_btn'), style: 'cancel' },
    ]);
  };

  const handleCreateCookbookShareLink = async ({ senderName, message, translateTo }) => {
    const rawBook = (Array.isArray(booksLocal) ? booksLocal : []).find(
      (book) => String(book?.id ?? book?.uuid ?? book?.book_id ?? '') === String(selectedBook.id),
    );
    // Same chapters as the library view; recipes go out in chapter order so the page can rebuild them.
    const all = getAllSelectedBookRecipes();
    const chapters = buildChapters(all, chapterMap[selectedBook.id]);
    const ordered = chapters ? chapters.flatMap((c) => c.items) : all;
    let outTitle = selectedBook.title;
    let outRecipes = ordered;
    let outChapterById = chapters ? chapterNameById(chapters, t) : null;
    if (translateTo === 'es') {
      // Only the shared copy is translated; the library is untouched. Any failure throws, so nothing half-translated is sent.
      outRecipes = await translateRecipes(ordered, 'es', user?.token);
      const names = outChapterById ? Array.from(new Set(Object.values(outChapterById))) : [];
      const tr = await translateStrings([selectedBook.title, ...names], 'es', user?.token);
      outTitle = tr[0];
      if (outChapterById) {
        const map = {};
        names.forEach((n, i) => { map[n] = tr[i + 1]; });
        outChapterById = Object.fromEntries(Object.entries(outChapterById).map(([id, n]) => [id, map[n] || n]));
      }
    }
    return createCookbookShareLink({
      title: outTitle,
      colorId: rawBook?.colorId,
      recipes: outRecipes,
      chapterById: outChapterById,
      coverUrl: selectedBook.cover,
      senderName,
      message,
      token: user?.token,
    });
  };

  const recipes = useMemo(() => {
    const list = Array.isArray(recipesLocal) ? recipesLocal : [];
    const normalized = list.map((r, i) => ({ ...normalizeRecipe(r), order: i }));

    // Deduplicate by ID — backend may send same recipe multiple times
    const seen = new Set();
    return normalized.filter((recipe) => {
      if (seen.has(recipe.id)) return false;
      seen.add(recipe.id);
      return true;
    });
  }, [recipesLocal]);

  React.useEffect(() => {
    recipes.forEach((recipe) => {
      if (recipe.image || attemptedImageFetchIds.current.has(recipe.id)) return;
      attemptedImageFetchIds.current.add(recipe.id);

      fetchRecipeImage(recipe.title, user?.token).then((url) => {
        if (!url) return;
        setRecipesLocal((prev) => prev.map((item, index) => (
          getRawRecipeId(item, index) === String(recipe.id) ? { ...item, _cloudPhotos: [url] } : item
        )));
        setSelectedRecipe((prev) => (
          prev && prev.id === recipe.id ? { ...prev, image: url, _cloudPhotos: [url] } : prev
        ));
      });
    });
  }, [recipes]);

  // "Main Course" / "Entree" are the same thing as Dinner, so they count and sort together.
  const mealOf = (r) => {
    const m = String(r.meal || '').trim();
    if (!m || /^(main course|main|mains|entree|entrée|main dish)$/i.test(m)) return 'Dinner';
    return m.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  };
  const cuisineOf = (r) => String(r.category || '').trim();
  const DISH_WORDS = ['pasta', 'chicken', 'beef', 'pork', 'seafood', 'fish', 'shrimp', 'soup', 'salad', 'tacos', 'pizza', 'sandwich', 'burger', 'steak', 'rice', 'cake', 'cookie', 'bread', 'eggs', 'vegetarian'];
  const DISH_MATCH = {
    pasta: /pasta|spaghetti|linguine|fettuccine|penne|lasagna|ravioli|gnocchi|macaroni|carbonara|rigatoni|tortellini/i,
    seafood: /seafood|salmon|shrimp|fish|cod|tuna|crab|lobster|scallop|flounder|tilapia/i,
    fish: /fish|salmon|cod|tuna|flounder|tilapia|trout/i,
    tacos: /taco|burrito|fajita|quesadilla|enchilada/i,
    sandwich: /sandwich|wrap|sub|panini|blt/i,
    burger: /burger/i,
    vegetarian: /vegetarian|veggie|vegan/i,
  };
  const dishMatches = (r, w) => (DISH_MATCH[w] || new RegExp(w, 'i')).test(r.title || '');
  const WHO_FAMILY = '__family__';
  const whoLabel = (w) => (w === WHO_FAMILY ? t('sort_family') : w);
  const afterWho = useMemo(() => {
    if (!fWho) return recipes;
    if (fWho === WHO_FAMILY) return recipes.filter((r) => !r.addedBy);
    return recipes.filter((r) => r.addedBy === fWho);
  }, [recipes, fWho]);
  const whoCounts = useMemo(() => {
    const c = {};
    let unnamed = 0;
    recipes.forEach((r) => { if (r.addedBy) c[r.addedBy] = (c[r.addedBy] || 0) + 1; else unnamed += 1; });
    const list = Object.entries(c).sort((a, b) => b[1] - a[1]);
    // Recipes with no name on them (saved before names were stamped, or by a phone that
    // has not updated) belong to the whole family, so the row always adds up to the total.
    if (list.length > 0 && unnamed > 0) list.push([WHO_FAMILY, unnamed]);
    return list;
  }, [recipes]);
  const afterMeal = useMemo(() => (fMeal ? afterWho.filter((r) => mealOf(r) === fMeal) : afterWho), [afterWho, fMeal]);
  const afterCuisine = useMemo(() => (fCuisine ? afterMeal.filter((r) => cuisineOf(r) === fCuisine) : afterMeal), [afterMeal, fCuisine]);
  const cuisineCounts = useMemo(() => {
    const c = {};
    afterMeal.forEach((r) => { const k = cuisineOf(r); if (k && !/^(dinner|lunch|breakfast|brunch|dessert|snack|appetizer|main course|side dish|soup|salad|baking|sauce|drinks?|cocktails?|smoothies?|family)$/i.test(k)) c[k] = (c[k] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }, [afterMeal]);
  const dishCounts = useMemo(() => (
    DISH_WORDS.map((w) => [w, afterCuisine.filter((r) => dishMatches(r, w)).length]).filter(([, n]) => n > 0)
  ), [afterCuisine]);

  const filteredRecipes = useMemo(() => {
    const q = query.trim().toLowerCase();
    let base = afterCuisine;
    if (fDish) base = base.filter((r) => dishMatches(r, fDish));
    const out = !q ? base : base.filter((recipe) => {
      return [recipe.title, recipe.category, recipe.meal, recipe.difficulty]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    if (!newest) return out;
    // Dated recipes newest first; undated ones after, last-added (end of the list) first.
    return [...out].sort((a, b) => {
      if (a.addedAt && b.addedAt) return b.addedAt - a.addedAt;
      if (a.addedAt) return -1;
      if (b.addedAt) return 1;
      return (b.order || 0) - (a.order || 0);
    });
  }, [afterCuisine, fDish, query, newest]);
  const addedLabel = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    const diff = Math.round((today - day) / 86400000);
    if (diff <= 0) return t('recipes_added_today');
    if (diff === 1) return t('recipes_added_yesterday');
    return t('recipes_added_on', { date: d.toLocaleDateString(locale === 'es' ? 'es' : 'en-US', { month: 'short', day: 'numeric' }) });
  };

  // Total + per-meal-type counts for the summary line above the grid (all saved recipes).
  const mealTypeCounts = useMemo(() => {
    const counts = {};
    afterWho.forEach((recipe) => {
      const key = mealOf(recipe);
      counts[key] = (counts[key] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [afterWho]);

  const books = useMemo(() => {
    const list = Array.isArray(booksLocal) ? booksLocal : [];
    // Cookbook cover photos are synced separately from the books themselves
    // (cb_covers, keyed by book id) — that's where the web app keeps them, so
    // a cover set there is only found here. A cover on the book itself (set or
    // edited on native) wins, since native doesn't write cb_covers.
    const syncedCovers = data?.cbCovers && typeof data.cbCovers === 'object' ? data.cbCovers : {};
    const normalized = list.map((item, index) => {
      const book = normalizeBook(item, index);
      return { ...book, cover: pickFirst(book.cover, syncedCovers[book.id]) };
    });

    // Deduplicate by ID — backend may send the same book multiple times.
    // Merge duplicates instead of just keeping the first: an older
    // duplicate entry with no cover must not shadow a later one that has it.
    const byId = new Map();
    normalized.forEach((book) => {
      const existing = byId.get(book.id);
      if (!existing) {
        byId.set(book.id, book);
        return;
      }
      byId.set(book.id, {
        ...existing,
        ...book,
        cover: pickFirst(existing.cover, book.cover),
      });
    });
    return Array.from(byId.values());
  }, [booksLocal, data?.cbCovers]);

  const booksWithMatchedCounts = useMemo(() => {
    return books.map((book) => ({
      ...book,
      matchedRecipeCount: recipes.filter((recipe) => recipe.bookIds.includes(book.id)).length,
    }));
  }, [books, recipes]);

  // Chapters made by Fern in the background (device-only layout, see cookbookOrganizer).
  const [chapterMap, setChapterMap] = useState({});
  const [libOrganizing, setLibOrganizing] = useState(false);
  // Recipes tab: by chapter (like a cookbook) or one list. Device-only `fern_library_view`.
  const [libView, setLibView] = useState('chapters');
  useEffect(() => { AsyncStorage.getItem('fern_library_view').then((v) => { if (v === 'list' || v === 'chapters') setLibView(v); }).catch(() => {}); }, []);
  const toggleLibView = () => {
    const next = libView === 'chapters' ? 'list' : 'chapters';
    setLibView(next);
    AsyncStorage.setItem('fern_library_view', next).catch(() => {});
  };
  const organizingRef = useRef(false);
  const organizeTriedRef = useRef({});
  useEffect(() => { loadChapterMap().then(setChapterMap); }, []);
  useEffect(() => {
    if (organizingRef.current || !user?.token || !recipes.length) return;
    const hintOf = (r) => {
      const ings = (Array.isArray(r.ingredients) ? r.ingredients : []).slice(0, 5)
        .map((i) => String(typeof i === 'string' ? i : (i?.item || i?.name || i?.text || '')).replace(/\s+/g, ' ').trim().slice(0, 32))
        .filter(Boolean).join(', ');
      return { id: r.id, title: r.title, hint: [r.meal, ings].filter(Boolean).join(' | ') };
    };
    const afterSave = (changed) => (changed === false ? null : loadChapterMap().then((m) => { setChapterMap(m); AsyncStorage.getItem('fern_household_hv').then((v) => { if (Number(v)) pushChangedFromStorage?.(); }).catch(() => {}); }));
    // The whole library (Recipes tab) first: lay it out in chapters like a cookbook, then file new recipes into them.
    const libHint = (r) => {
      const ings = (Array.isArray(r.ingredients) ? r.ingredients : []).slice(0, 3)
        .map((i) => String(typeof i === 'string' ? i : (i?.item || i?.name || i?.text || '')).replace(/\s+/g, ' ').trim().slice(0, 24))
        .filter(Boolean).join(', ');
      return { id: r.id, title: r.title, hint: [r.meal, ings].filter(Boolean).join(' | ') };
    };
    const libEntry = chapterMap[LIBRARY_ID];
    if (libraryNeedsOrganizing(libEntry, recipes.length) && organizeTriedRef.current[LIBRARY_ID] !== recipes.length) {
      organizingRef.current = true;
      organizeTriedRef.current[LIBRARY_ID] = recipes.length;
      setLibOrganizing(true);
      organizeBook({ bookId: LIBRARY_ID, recipes: recipes.map(libHint), locale, token: user.token, feature: 'recipe_search' })
        .then(() => afterSave(true))
        .catch(() => {})
        .finally(() => { organizingRef.current = false; setLibOrganizing(false); });
      return;
    }
    if (libEntry && libEntry.v === LAYOUT_VERSION && Array.isArray(libEntry.chapters) && organizeTriedRef.current[`fill:${LIBRARY_ID}`] !== recipes.length) {
      const placedLib = new Set();
      libEntry.chapters.forEach((c) => (c.ids || []).forEach((id) => placedLib.add(String(id))));
      if (recipes.some((r) => !placedLib.has(String(r.id)))) {
        organizingRef.current = true;
        organizeTriedRef.current[`fill:${LIBRARY_ID}`] = recipes.length;
        placeNewRecipes({ bookId: LIBRARY_ID, entry: libEntry, recipes: recipes.map(libHint), locale, token: user.token, feature: 'recipe_search' })
          .then(afterSave)
          .catch(() => {})
          .finally(() => { organizingRef.current = false; });
        return;
      }
    }
    const withMembers = booksWithMatchedCounts.map((book) => ({
      book,
      members: recipes.filter((r) => r.bookIds.includes(book.id) || (book.recipeIds || []).includes(String(r.id))),
    }));
    const due = withMembers.find(({ book, members }) => (
      needsOrganizing(chapterMap[book.id], members.length)
      && organizeTriedRef.current[book.id] !== members.length
    ));
    if (!due) {
      // A saved layout with recipes added since (below the re-sort threshold): file them into the closest chapters.
      const fill = withMembers.find(({ book, members }) => {
        const e = chapterMap[book.id];
        if (!e || e.v !== LAYOUT_VERSION || !Array.isArray(e.chapters) || members.length < 8) return false;
        if (organizeTriedRef.current[`fill:${book.id}`] === members.length) return false;
        const placed = new Set();
        e.chapters.forEach((c) => (c.ids || []).forEach((id) => placed.add(String(id))));
        return members.some((r) => !placed.has(String(r.id)));
      });
      if (!fill) return;
      organizingRef.current = true;
      organizeTriedRef.current[`fill:${fill.book.id}`] = fill.members.length;
      placeNewRecipes({
        bookId: fill.book.id,
        entry: chapterMap[fill.book.id],
        recipes: fill.members.map(hintOf),
        locale,
        token: user.token,
      })
        .then((changed) => (changed ? loadChapterMap().then((m) => { setChapterMap(m); AsyncStorage.getItem('fern_household_hv').then((v) => { if (Number(v)) pushChangedFromStorage?.(); }).catch(() => {}); }) : null))
        .catch(() => {})
        .finally(() => { organizingRef.current = false; });
      return;
    }
    organizingRef.current = true;
    organizeTriedRef.current[due.book.id] = due.members.length; // one try per size; a failure is not retried in a loop
    organizeBook({
      bookId: due.book.id,
      recipes: due.members.map(hintOf),
      locale,
      token: user.token,
    })
      .then(() => loadChapterMap().then((m) => { setChapterMap(m); AsyncStorage.getItem('fern_household_hv').then((v) => { if (Number(v)) pushChangedFromStorage?.(); }).catch(() => {}); }))
      .catch(() => {})
      .finally(() => { organizingRef.current = false; });
  }, [booksWithMatchedCounts, recipes, chapterMap, user?.token, locale]);

  const selectedBookRecipes = useMemo(() => {
    if (!selectedBook) return [];

    const q = query.trim().toLowerCase();
    const filtered = recipes.filter((recipe) => {
      const matchesBookId = recipe.bookIds.includes(selectedBook.id);
      const matchesRecipeList = selectedBook.recipeIds.includes(String(recipe.id));
      if (!matchesBookId && !matchesRecipeList) return false;

      if (!q) return true;
      return [recipe.title, recipe.category, recipe.meal, recipe.difficulty]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

    return filtered;
  }, [selectedBook, recipes, query]);

  // Cookie-style cookbooks are laid out in chapters by cookie type (same grouping as the shared page); null = plain grid.
  const bookChapters = useMemo(
    () => buildChapters(selectedBookRecipes, selectedBook ? chapterMap[selectedBook.id] : null),
    [selectedBookRecipes, selectedBook, chapterMap],
  );

  // Recipes tab laid out in chapters like a cookbook (AI layout under LIBRARY_ID). Only the plain view:
  // a search or a sort chip shows the flat grid. Never the built-in cookie rules here.
  const libraryLayout = chapterMap[LIBRARY_ID];
  const libraryChapters = useMemo(() => {
    if (newest || libView !== 'chapters' || !libraryLayout || query.trim() || fWho || fMeal || fCuisine || fDish) return null;
    const chs = buildChapters(recipes, libraryLayout);
    if (!chs || chs.some((c) => c.key && c.key !== 'ch_more')) return null;
    return chs;
  }, [newest, libView, libraryLayout, recipes, query, fWho, fMeal, fCuisine, fDish]);

  // Contents chips jump to a chapter: wrapper y (in the scroll content) + chapter y (in the wrapper).
  const mainScrollRef = useRef(null);
  const libWrapY = useRef(0);
  const libChapterY = useRef({});
  const jumpToChapter = (ci) => {
    const y = libWrapY.current + (libChapterY.current[ci] || 0) - 8;
    mainScrollRef.current?.scrollTo({ y: Math.max(0, y), animated: true });
  };

  const renderLibraryCard = (recipe) => (
                <TouchableOpacity
                  key={recipe.id}
                  activeOpacity={0.9}
                  onPress={() => {
                    setSelectedRecipe(recipe);
                    setNoteText(noteByRecipeId[recipe.id] ?? recipe.note ?? '');
                  }}
                  style={[styles.recipeCard, shadow.card]}
                >
                  <View style={styles.imageWrap}>
                    <ImageBackground
                      source={recipe.image ? { uri: recipe.image } : require('../../assets/icon.png')}
                      style={styles.recipeImage}
                      imageStyle={styles.recipeImageInner}
                    >
                      <View style={styles.badgePill}>
                        <Text style={styles.badgePillText}>{t('my_recipes_badge')}</Text>
                      </View>
                    </ImageBackground>
                  </View>

                  <View style={styles.cardBody}>
                    <Text numberOfLines={2} style={styles.recipeTitle}>{recipe.title}</Text>
                    <Text numberOfLines={2} style={styles.recipeMeta}>
                      {recipe.category} • {recipe.meal}
                      {recipe.time ? ` • ${recipe.time}` : ''}
                    </Text>
                    {newest && recipe.addedAt ? <Text style={styles.addedText}>🕒 {addedLabel(recipe.addedAt)}</Text> : null}

                    <Text style={styles.noteHint}>
                      {(noteByRecipeId[recipe.id] ?? recipe.note)
                        ? t('note_saved_badge')
                        : ' '}
                    </Text>

                    <View style={styles.difficultyPill}>
                      {Array.from({ length: 3 }, (_, i) => {
                        const dotIdx = i + 1;
                        const isFilled = dotIdx <= getDifficultyLevel(recipe.difficulty);
                        return (
                          <View
                            key={`${recipe.id}-dot-${dotIdx}`}
                            style={[
                              styles.difficultyDot,
                              isFilled ? styles.difficultyDotFilled : styles.difficultyDotEmpty,
                            ]}
                          />
                        );
                      })}
                      <Text style={styles.difficultyText}>{recipe.difficulty}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
  );


  // Quick sort inside an open cookbook (meal -> cuisine -> dish), same idea as the Recipes tab.
  const bActive = !!(bMeal || bCuisine || bDish);
  const bAfterMeal = useMemo(() => (bMeal ? selectedBookRecipes.filter((r) => mealOf(r) === bMeal) : selectedBookRecipes), [selectedBookRecipes, bMeal]);
  const bAfterCuisine = useMemo(() => (bCuisine ? bAfterMeal.filter((r) => cuisineOf(r) === bCuisine) : bAfterMeal), [bAfterMeal, bCuisine]);
  const bShown = useMemo(() => (bDish ? bAfterCuisine.filter((r) => dishMatches(r, bDish)) : bAfterCuisine), [bAfterCuisine, bDish]);
  const bMealCounts = useMemo(() => {
    const c = {};
    selectedBookRecipes.forEach((r) => { const k = mealOf(r); c[k] = (c[k] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }, [selectedBookRecipes]);
  const bCuisineCounts = useMemo(() => {
    const c = {};
    bAfterMeal.forEach((r) => { const k = cuisineOf(r); if (k && !/^(dinner|lunch|breakfast|brunch|dessert|snack|appetizer|main course|side dish|soup|salad|baking|sauce|drinks?|cocktails?|smoothies?|family)$/i.test(k)) c[k] = (c[k] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }, [bAfterMeal]);
  const bDishCounts = useMemo(() => (
    DISH_WORDS.map((w) => [w, bAfterCuisine.filter((r) => dishMatches(r, w)).length]).filter(([, n]) => n > 0)
  ), [bAfterCuisine]);

  React.useEffect(() => {
    setBMeal(''); setBCuisine(''); setBDish('');
  }, [selectedBook?.id]);

  React.useEffect(() => {
    const debugBooks = (Array.isArray(data.books) ? data.books : []).map((book) => ({
      id: pickFirst(book?.id, book?.uuid, book?.book_id, null),
      name: pickFirst(book?.name, book?.title, book?.book_title, null),
      recipe_ids: pickFirst(book?.recipe_ids, book?.recipeIds, book?.recipes, book?.saved, null),
      raw: book,
    }));

    // Count raw occurrences per book id — if a cover exists in the data but
    // isn't showing, this reveals whether it's because the backend sent the
    // same book id more than once (dedup shadowing an older/coverless copy).
    const bookIdCounts = {};
    (Array.isArray(data.books) ? data.books : []).forEach((book) => {
      const id = String(pickFirst(book?.id, book?.uuid, book?.book_id, 'unknown'));
      bookIdCounts[id] = (bookIdCounts[id] || 0) + 1;
    });
    console.log('[RecipesScreen] book id occurrence counts:', JSON.stringify(bookIdCounts, null, 2));

    const debugRecipes = (Array.isArray(data.recipes) ? data.recipes : []).map((recipe, index) => ({
      id: pickFirst(recipe?.id, recipe?.uuid, recipe?.recipe_id, `${index}`),
      title: pickFirst(recipe?.title, recipe?.name, recipe?.recipe_name, null),
      _bookId: pickFirst(recipe?._bookId, recipe?._bookIds, null),
      raw: recipe,
    }));

    const normalizedMatches = booksWithMatchedCounts.map((book) => ({
      bookId: book.id,
      title: book.title,
      recipeIdsFromBook: book.recipeIds,
      matchedRecipeCount: book.matchedRecipeCount,
      matchedRecipes: recipes
        .filter((recipe) => recipe.bookIds.includes(book.id) || book.recipeIds.includes(String(recipe.id)))
        .map((recipe) => ({ id: recipe.id, title: recipe.title, bookIds: recipe.bookIds })),
    }));

    console.log('[RecipesScreen] latest API books raw:', JSON.stringify(debugBooks, null, 2));
    console.log('[RecipesScreen] latest API saved raw:', JSON.stringify(debugRecipes, null, 2));
    console.log('[RecipesScreen] resolved book covers:', JSON.stringify(
      booksWithMatchedCounts.map((book) => ({ id: book.id, title: book.title, cover: book.cover })),
      null, 2
    ));
    console.log('[RecipesScreen] normalized cookbook matches:', JSON.stringify(normalizedMatches, null, 2));
  }, [data.books, data.recipes, booksWithMatchedCounts, recipes]);

  // Opened with a recipe to show (e.g. right after an import): open its card once it is in the list.
  const openedRecipeKeyRef = useRef('');
  const [openingRecipe, setOpeningRecipe] = useState(false);
  React.useEffect(() => {
    const wantId = route?.params?.openRecipeId ?? route?.params?.openRecipeTitle;
    if (wantId == null || wantId === '') return;
    const key = `${wantId}:${route?.params?.requestKey || ''}`;
    if (openedRecipeKeyRef.current === key) return;
    setOpeningRecipe(true);
    setTimeout(() => setOpeningRecipe(false), 1500);
    const found = recipes.find((r) => r.id != null && String(r.id) === String(wantId))
      || recipes.find((r) => route?.params?.openRecipeTitle && r.title === route.params.openRecipeTitle);
    if (found) {
      openedRecipeKeyRef.current = key;
      openRecipeDetail(found);
      return;
    }
    // The list on screen can lag the phone's storage (the background sync has not come back yet),
    // so read the saved recipe straight from storage.
    openedRecipeKeyRef.current = key;
    AsyncStorage.getItem('rv4_saved').then((raw) => {
      const list = JSON.parse(raw || '[]');
      const row = (Array.isArray(list) ? list : []).find((r) => r && ((r.id != null && String(r.id) === String(wantId)) || r.title === route?.params?.openRecipeTitle));
      if (row) openRecipeDetail(normalizeRecipe(row));
    }).catch(() => {});
  }, [route?.params?.openRecipeId, route?.params?.requestKey, recipes]);

  React.useEffect(() => {
    const requestedTab = route?.params?.openTab;
    if (requestedTab === 'recipes' || requestedTab === 'cookbooks') {
      setTab(requestedTab);
      setSelectedBook(null);
      setQuery('');
    }
  }, [route?.params?.openTab, route?.params?.requestKey]);

  const bookLinkDoneRef = React.useRef('');
  // Set when a cookbook was opened from a recipe's "📖 Cookbook" link: Back returns to that recipe.
  const [backRecipe, setBackRecipe] = useState(null);
  // From a recipe's "Added by X" / "📖 Cookbook" links in the viewer.
  React.useEffect(() => {
    const who = route?.params?.filterWho;
    if (!who) return;
    setTab('recipes');
    setSelectedBook(null);
    setQuery('');
    setFWho(who); setFMeal(''); setFCuisine(''); setFDish('');
  }, [route?.params?.filterWho, route?.params?.requestKey]);

  React.useEffect(() => {
    const wantBook = route?.params?.openBookId;
    if (!wantBook) return;
    const key = `${wantBook}:${route?.params?.requestKey || ''}`;
    if (bookLinkDoneRef.current === key) return;
    const b = booksWithMatchedCounts.find((x) => String(x.id) === String(wantBook));
    if (!b) return;
    bookLinkDoneRef.current = key;
    const bId = route?.params?.backRecipeId;
    const bTitle = route?.params?.backRecipeTitle;
    setBackRecipe(bId != null || bTitle ? { id: bId, title: bTitle || '' } : null);
    setTab('cookbooks');
    setPeekId(null);
    setQuery('');
    setSelectedBook(b);
  }, [route?.params?.openBookId, route?.params?.requestKey, booksWithMatchedCounts.length]);

  React.useEffect(() => {
    if (!selectedBook && backRecipe) setBackRecipe(null);
  }, [selectedBook, backRecipe]);

  React.useEffect(() => {
    if (tab !== 'cookbooks' && selectedBook) {
      setSelectedBook(null);
    }
  }, [tab, selectedBook]);

  return (
    <View style={styles.container}>
      <ScrollView
        ref={mainScrollRef}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
      >
        {!selectedBook ? (
          <View style={styles.tabsRow}>
            <TitleIconImage name="recipes" size={36} />
            <View style={styles.tabsPill}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setTab('recipes')}
                style={[styles.tabButton, tab === 'recipes' ? styles.tabButtonActive : null]}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.tabButtonText, tab === 'recipes' ? styles.tabButtonTextActive : null]}>
                  {t('recipes_tab')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setTab('cookbooks')}
                style={[styles.tabButton, tab === 'cookbooks' ? styles.tabButtonActive : null]}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.tabButtonText, tab === 'cookbooks' ? styles.tabButtonTextActive : null]}>
                  {t('cookbooks_tab')}
                </Text>
              </TouchableOpacity>
            </View>

            {tab === 'recipes' ? (
              <View style={styles.searchBox}>
                <TextInput
                  placeholder={t('search_recipes_placeholder')}
                  placeholderTextColor="#AA9D8C"
                  value={query}
                  onChangeText={setQuery}
                  returnKeyType="search"
                  blurOnSubmit
                  style={[styles.searchInput, { flex: 1 }]}
                />
                {query.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => setQuery('')}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityLabel={t('search_clear_a11y')}
                    style={styles.searchClearBtn}
                  >
                    <Text style={styles.searchClearText}>✕</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {tab === 'recipes' && !selectedBook && recipes.length ? (
          <View style={styles.countWrap}>
            <Text style={styles.countTotal}>
              {query.trim()
                ? t('recipes_count_filtered', { shown: filteredRecipes.length, total: recipes.length })
                : t(recipes.length === 1 ? 'recipes_count_one' : 'recipes_count_many', { count: recipes.length })}
            </Text>
            {libOrganizing && !libraryLayout ? <Text style={styles.libNote}>{t('lib_organizing')}</Text> : null}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => { setNewest((v) => !v); try { mainScrollRef.current?.scrollTo({ y: 0, animated: true }); } catch (e) {} }}
              style={[styles.libToggle, newest && styles.newestOn]}
            >
              <Text style={[styles.libToggleText, newest && styles.newestOnText]}>{newest ? t('recipes_newest_on') : t('recipes_newest_btn')}</Text>
            </TouchableOpacity>
            {!newest && libraryLayout && !query.trim() && !fWho && !fMeal && !fCuisine && !fDish ? (
              <TouchableOpacity activeOpacity={0.8} onPress={toggleLibView} style={styles.libToggle}>
                <Text style={styles.libToggleText}>{libView === 'chapters' ? t('lib_view_list') : t('lib_view_chapters')}</Text>
              </TouchableOpacity>
            ) : null}
            {libraryChapters ? (
              <View style={styles.libContents}>
                <Text style={styles.libContentsTitle}>{t('lib_contents')}</Text>
                <View style={styles.countChips}>
                  {libraryChapters.map((c, ci) => (
                    <TouchableOpacity key={`toc-${ci}`} activeOpacity={0.8} onPress={() => jumpToChapter(ci)} style={styles.countChip}>
                      <Text style={styles.countChipText}>{ci + 1}. {c.name || t(c.key)} {c.items.length}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}
            {/* Nested sort: one level of chips at a time. Meal -> Cuisine -> Dish. The chosen path shows as tappable crumbs. */}
            {(fWho || fMeal || fCuisine || fDish) ? (
              <View style={styles.countChips}>
                <TouchableOpacity activeOpacity={0.8} onPress={() => { setFWho(''); setFMeal(''); setFCuisine(''); setFDish(''); }} style={styles.countChip}>
                  <Text style={styles.countChipText}>‹ {t('sort_all')}</Text>
                </TouchableOpacity>
                {fWho ? (
                  <TouchableOpacity activeOpacity={0.8} onPress={() => { setFMeal(''); setFCuisine(''); setFDish(''); }} style={[styles.countChip, styles.countChipOn]}>
                    <Text style={[styles.countChipText, styles.countChipTextOn]}>{whoLabel(fWho)}</Text>
                  </TouchableOpacity>
                ) : null}
                {fMeal ? (
                  <TouchableOpacity activeOpacity={0.8} onPress={() => { setFCuisine(''); setFDish(''); }} style={[styles.countChip, styles.countChipOn]}>
                    <Text style={[styles.countChipText, styles.countChipTextOn]}>{fMeal}</Text>
                  </TouchableOpacity>
                ) : null}
                {fCuisine ? (
                  <TouchableOpacity activeOpacity={0.8} onPress={() => setFDish('')} style={[styles.countChip, styles.countChipOn]}>
                    <Text style={[styles.countChipText, styles.countChipTextOn]}>{fCuisine}</Text>
                  </TouchableOpacity>
                ) : null}
                {fDish ? (
                  <View style={[styles.countChip, styles.countChipOn]}>
                    <Text style={[styles.countChipText, styles.countChipTextOn]}>{fDish.charAt(0).toUpperCase() + fDish.slice(1)}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            {!fWho && !fMeal && whoCounts.length > 0 ? (
              <View style={styles.countChips}>
                {whoCounts.map(([name, n]) => (
                  <TouchableOpacity key={name} activeOpacity={0.8} onPress={() => { setFWho(name); setFMeal(''); setFCuisine(''); setFDish(''); }} style={styles.countChip}>
                    <Text style={styles.countChipText}>{name === WHO_FAMILY ? '🏡' : '👤'} {whoLabel(name)} {n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
            {!fMeal ? (
              <View style={styles.countChips}>
                {mealTypeCounts.map(([type, n]) => (
                  <TouchableOpacity key={type} activeOpacity={0.8} onPress={() => { setFMeal(type); setFCuisine(''); setFDish(''); }} style={styles.countChip}>
                    <Text style={styles.countChipText}>{type} {n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : !fCuisine && cuisineCounts.length > 0 ? (
              <View style={styles.countChips}>
                {cuisineCounts.map(([type, n]) => (
                  <TouchableOpacity key={type} activeOpacity={0.8} onPress={() => { setFCuisine(type); setFDish(''); }} style={styles.countChip}>
                    <Text style={styles.countChipText}>{type} {n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : !fDish && dishCounts.length > 0 ? (
              <View style={styles.countChips}>
                {dishCounts.map(([w, n]) => (
                  <TouchableOpacity key={w} activeOpacity={0.8} onPress={() => setFDish(w)} style={styles.countChip}>
                    <Text style={styles.countChipText}>{w.charAt(0).toUpperCase() + w.slice(1)} {n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {tab === 'recipes' ? (
          filteredRecipes.length ? (
            <View style={libraryChapters ? null : styles.grid} onLayout={(e) => { libWrapY.current = e.nativeEvent.layout.y; }}>
              {libraryChapters ? (
                libraryChapters.map((chapter, ci) => (
                  <View key={`libch-${ci}`} style={styles.libChapter} onLayout={(e) => { libChapterY.current[ci] = e.nativeEvent.layout.y; }}>
                    <Text style={styles.bookChapterLabel}>{t('ch_label', { n: ci + 1 }).toUpperCase()}</Text>
                    <Text style={styles.libChapterTitle}>{chapter.name || t(chapter.key)}</Text>
                    <Text style={styles.libChapterCount}>
                      {t(chapter.items.length === 1 ? 'recipe_count_singular' : 'recipe_count_plural', { count: chapter.items.length })}
                    </Text>
                    <View style={styles.grid}>
                      {chapter.items.map((recipe) => renderLibraryCard(recipe))}
                    </View>
                  </View>
                ))
              ) : filteredRecipes.map((recipe) => renderLibraryCard(recipe))}
            </View>
          ) : (recipes.length === 0 && syncLoading) ? null : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>{t('no_saved_recipes_title')}</Text>
              <Text style={styles.emptySub}>{t('no_saved_recipes_sub')}</Text>
            </View>
          )
        ) : (
          selectedBook ? (
            <View style={styles.bookDetailWrap}>
              <View style={styles.bookDetailActionsTop}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    const back = backRecipe;
                    setBackRecipe(null);
                    setSelectedBook(null);
                    if (back) {
                      const r = recipes.find((x) => back.id != null && String(x.id) === String(back.id))
                        || recipes.find((x) => back.title && x.title === back.title);
                      if (r) setTimeout(() => openRecipeDetail(r), 350);
                    }
                  }}
                  style={[styles.bookActionBtn, styles.bookActionBtnMuted]}
                >
                  <Text style={styles.bookActionTextLight}>{t('back_btn')}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.bookDetailActionsRow}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setIsAddRecipesVisible(true)}
                  style={[styles.bookActionBtn, styles.bookActionBtnMuted, styles.bookActionBtnWide]}
                >
                  <Text style={styles.bookActionTextLight}>{t('add_recipes_btn')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setIsEditCookbookVisible(true)}
                  style={[styles.bookActionBtn, styles.bookActionBtnGreen]}
                >
                  <Text style={styles.bookActionTextLight}>{t('book_edit_btn')}</Text>
                </TouchableOpacity>
                <TouchableOpacity activeOpacity={0.85} style={[styles.bookActionBtn, styles.bookActionBtnShare]} onPress={handlePressShareCookbook}>
                  <Text style={styles.bookActionTextLight}>{t('share_btn')}</Text>
                </TouchableOpacity>
                {/* <TouchableOpacity activeOpacity={0.85} style={[styles.bookActionBtn, styles.bookActionBtnDarkGreen]}>
                  <Text style={styles.bookActionTextLight}>{t('ask_fern_recipes')}</Text>
                </TouchableOpacity> */}
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={pdfBusy}
                onPress={handlePressCookbookPdf}
                style={styles.bookPdfBtn}
                accessibilityRole="button"
              >
                {pdfBusy ? <ActivityIndicator color="#3F5645" style={{ marginRight: 8 }} /> : null}
                <Text style={styles.bookPdfBtnText}>{pdfBusy ? t('pdf_making') : t('pdf_btn')}</Text>
              </TouchableOpacity>
              {pdfBusy ? <Text style={styles.bookPdfHint}>{t('pdf_wait')}</Text> : null}
              {pubSaved && !pdfBusy ? (
                <TouchableOpacity activeOpacity={0.85} onPress={() => setPubOpen(true)} style={styles.bookPdfBtn} accessibilityRole="button">
                  <Text style={styles.bookPdfBtnText}>{t('pub_open_btn')}</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity activeOpacity={0.85} style={styles.bookTrashBtn} onPress={handleDeleteBook}>
                <Text style={styles.bookTrashText}>🗑</Text>
              </TouchableOpacity>

              <View style={styles.bookDetailCard}>
                <View style={[styles.bookDetailHeader, selectedBook.cover ? styles.bookDetailHeaderWithImage : null]}>
                  {selectedBook.cover ? (
                    <>
                      <Image
                        source={{ uri: resolveCoverUri(selectedBook.cover) }}
                        style={styles.bookDetailHeaderImage}
                        resizeMode="cover"
                      />
                      <View style={styles.bookDetailHeaderOverlay} />
                    </>
                  ) : null}
                  <View style={styles.bookDetailHeaderContent}>
                    <Text style={styles.bookDetailTitle}>{selectedBook.title}</Text>
                    {selectedBook.theme ? <Text style={styles.bookDetailTheme}>{selectedBook.theme}</Text> : null}
                    {selectedBook.shared ? (
                      <Text style={styles.bookDetailTheme}>
                        {selectedBook.sharedBy ? t('shared_by_label', { name: selectedBook.sharedBy }) : t('shared_with_you')}
                      </Text>
                    ) : null}
                    <Text style={styles.bookDetailCount}>
                      {t(selectedBookRecipes.length === 1 ? 'recipe_count_singular' : 'recipe_count_plural', { count: selectedBookRecipes.length })}
                    </Text>
                    <Text style={styles.bookDetailSparkle}>✦</Text>
                  </View>
                </View>

                <View style={styles.bookDetailPage}>
                  {selectedBookRecipes.length > 1 ? (
                    <View style={{ marginBottom: 10 }}>
                      {bActive ? (
                        <View style={styles.countChips}>
                          <TouchableOpacity activeOpacity={0.8} onPress={() => { setBMeal(''); setBCuisine(''); setBDish(''); }} style={styles.countChip}>
                            <Text style={styles.countChipText}>‹ {t('sort_all')}</Text>
                          </TouchableOpacity>
                          {bMeal ? (
                            <TouchableOpacity activeOpacity={0.8} onPress={() => { setBCuisine(''); setBDish(''); }} style={[styles.countChip, styles.countChipOn]}>
                              <Text style={[styles.countChipText, styles.countChipTextOn]}>{bMeal}</Text>
                            </TouchableOpacity>
                          ) : null}
                          {bCuisine ? (
                            <TouchableOpacity activeOpacity={0.8} onPress={() => setBDish('')} style={[styles.countChip, styles.countChipOn]}>
                              <Text style={[styles.countChipText, styles.countChipTextOn]}>{bCuisine}</Text>
                            </TouchableOpacity>
                          ) : null}
                          {bDish ? (
                            <View style={[styles.countChip, styles.countChipOn]}>
                              <Text style={[styles.countChipText, styles.countChipTextOn]}>{bDish.charAt(0).toUpperCase() + bDish.slice(1)}</Text>
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                      {!bMeal ? (
                        <View style={styles.countChips}>
                          {bMealCounts.map(([type, n]) => (
                            <TouchableOpacity key={type} activeOpacity={0.8} onPress={() => { setBMeal(type); setBCuisine(''); setBDish(''); }} style={styles.countChip}>
                              <Text style={styles.countChipText}>{type} {n}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : !bCuisine && bCuisineCounts.length > 0 ? (
                        <View style={styles.countChips}>
                          {bCuisineCounts.map(([type, n]) => (
                            <TouchableOpacity key={type} activeOpacity={0.8} onPress={() => { setBCuisine(type); setBDish(''); }} style={styles.countChip}>
                              <Text style={styles.countChipText}>{type} {n}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : !bDish && bDishCounts.length > 0 ? (
                        <View style={styles.countChips}>
                          {bDishCounts.map(([w, n]) => (
                            <TouchableOpacity key={w} activeOpacity={0.8} onPress={() => setBDish(w)} style={styles.countChip}>
                              <Text style={styles.countChipText}>{w.charAt(0).toUpperCase() + w.slice(1)} {n}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                  {selectedBookRecipes.length ? (
                    bookChapters && !bActive ? (
                      <View>
                        {bookChapters.map((chapter, ci) => (
                          <View key={`chapter-${chapter.key}`} style={ci > 0 ? styles.bookChapter : null}>
                            <Text style={styles.bookChapterLabel}>{t('ch_label', { n: ci + 1 }).toUpperCase()}</Text>
                            <Text style={styles.bookChapterTitle}>{chapter.name || t(chapter.key)}</Text>
                            <Text style={styles.bookChapterCount}>
                              {t(chapter.items.length === 1 ? 'recipe_count_singular' : 'recipe_count_plural', { count: chapter.items.length })}
                            </Text>
                            <View style={styles.bookRecipeGrid}>
                              {chapter.items.map((recipe, idx) => (
                                <TouchableOpacity
                                  key={`book-${selectedBook.id}-${recipe.id}`}
                                  activeOpacity={0.9}
                                  onPress={() => openRecipeDetail(recipe)}
                                  style={[styles.bookRecipeCard, shadow.card, idx % 2 === 0 ? { marginRight: '4%' } : null]}
                                >
                                  <ImageBackground
                                    source={recipe.image ? { uri: recipe.image } : require('../../assets/icon.png')}
                                    style={styles.bookRecipeImage}
                                    imageStyle={styles.bookRecipeImageInner}
                                  />
                                  <View style={styles.bookRecipeBody}>
                                    <Text numberOfLines={2} style={styles.bookRecipeTitle}>{recipe.title}</Text>
                                    <Text numberOfLines={1} style={styles.bookRecipeMeta}>{recipe.category} · {recipe.meal}</Text>
                                  </View>
                                </TouchableOpacity>
                              ))}
                            </View>
                          </View>
                        ))}
                      </View>
                    ) : (
                    <View style={styles.bookRecipeGrid}>
                      {bShown.map((recipe, idx) => (
                        <TouchableOpacity
                          key={`book-${selectedBook.id}-${recipe.id}`}
                          activeOpacity={0.9}
                          onPress={() => openRecipeDetail(recipe)}
                          style={[styles.bookRecipeCard, shadow.card, idx % 2 === 0 ? { marginRight: '4%' } : null]}
                        >
                          <ImageBackground
                            source={recipe.image ? { uri: recipe.image } : require('../../assets/icon.png')}
                            style={styles.bookRecipeImage}
                            imageStyle={styles.bookRecipeImageInner}
                          />
                          <View style={styles.bookRecipeBody}>
                            <Text numberOfLines={2} style={styles.bookRecipeTitle}>{recipe.title}</Text>
                            <Text numberOfLines={1} style={styles.bookRecipeMeta}>{recipe.category} · {recipe.meal}</Text>
                          </View>
                        </TouchableOpacity>
                      ))}
                    </View>
                    )
                  ) : (
                    <View style={styles.bookDetailEmpty}>
                      <Text style={styles.bookDetailEmptyTitle}>{t('no_recipes_cookbook')}</Text>
                      <Text style={styles.bookDetailEmptySub}>{t('no_recipes_cookbook_sub')}</Text>
                    </View>
                  )}
                </View>
              </View>

              {/* <View style={styles.bookPagerRow}>
                <TouchableOpacity activeOpacity={0.85} style={[styles.bookPagerBtn, styles.bookPagerBtnDisabled]}>
                  <Text style={styles.bookPagerBtnDisabledText}>‹ Prev</Text>
                </TouchableOpacity>
                <Text style={styles.bookPagerText}>Page 1 of 1</Text>
                <TouchableOpacity activeOpacity={0.85} style={[styles.bookPagerBtn, styles.bookPagerBtnNext]}>
                  <Text style={styles.bookPagerBtnText}>Next ›</Text>
                </TouchableOpacity>
              </View> */}
            </View>
          ) : booksWithMatchedCounts.length ? (
            <View style={styles.cookbooksWrap}>
              <View style={[styles.cookbooksHero, shadow.strong]}>
                <Text style={styles.cookbooksHeroTitle}>{t('my_cookbooks_title')}</Text>
                <Text style={styles.cookbooksHeroSub}>{t('tap_cookbook_browse')}</Text>

                <TouchableOpacity
                  style={styles.newBookBtn}
                  activeOpacity={0.85}
                  onPress={openNewCookbook}
                >
                  <Text style={styles.newBookBtnText}>{t('new_cookbook_btn')}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.newBookBtn, { marginTop: 8 }]}
                  activeOpacity={0.85}
                  onPress={openSharedCookbook}
                >
                  <Text style={styles.newBookBtnText}>{t('shared_cb_btn')}</Text>
                </TouchableOpacity>

                {(() => {
                  const pk = booksWithMatchedCounts.find((b) => b.id === peekId);
                  if (!pk) return null;
                  return (
                    <View style={styles.peekCard}>
                      {pk.cover ? (
                        <Image source={{ uri: resolveCoverUri(pk.cover) }} style={styles.peekCover} resizeMode="cover" />
                      ) : (
                        <View style={[styles.peekCover, styles.peekCoverEmpty]}><Text style={{ fontSize: 22 }}>📖</Text></View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.peekTitle} numberOfLines={2}>{pk.title}</Text>
                        {pk.theme ? <Text style={styles.peekTheme} numberOfLines={1}>{pk.theme}</Text> : null}
                        {pk.shared ? (
                          <Text style={styles.peekTheme} numberOfLines={1}>
                            {pk.sharedBy ? t('shared_by_label', { name: pk.sharedBy }) : t('shared_with_you')}
                          </Text>
                        ) : null}
                        <Text style={styles.peekCount}>
                          {t(pk.matchedRecipeCount === 1 ? 'recipes_count_one' : 'recipes_count_many', { count: pk.matchedRecipeCount })}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.peekOpenBtn}
                        activeOpacity={0.85}
                        onPress={() => {
                          setPeekId(null);
                          setSelectedBook(pk);
                          setQuery('');
                        }}
                      >
                        <Text style={styles.peekOpenText}>{t('home_open')}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })()}

                <View style={styles.bookshelfDeck}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.bookshelfRow}
                  >
                    {booksWithMatchedCounts.map((book) => {
                      const { width: spineWidth, height: spineHeight, titleWidth } = getBookSpineSize(book.id);
                      const spinePalette = !book.cover && !book.colorId ? getSpinePalette(book.id) : null;
                      return (
                        <TouchableOpacity
                          key={book.id}
                          activeOpacity={0.9}
                          onPress={() => setPeekId((p) => (p === book.id ? null : book.id))}
                          style={[
                            styles.bookSpine,
                            peekId === book.id ? styles.bookSpinePicked : null,
                            { width: spineWidth, height: spineHeight },
                            spinePalette ? { backgroundColor: spinePalette.bg, borderColor: spinePalette.dark } : null,
                          ]}
                        >
                          {book.cover ? (
                            <View style={[styles.bookSpineCover, { width: spineWidth, height: spineHeight }]}>
                              <Image
                                source={{ uri: resolveCoverUri(book.cover) }}
                                style={styles.bookSpineCoverImage}
                                resizeMode="cover"
                                onError={(e) => console.log('[RecipesScreen] SPINE2 cover image failed', book.id, e.nativeEvent)}
                                onLoad={(e) => console.log('[RecipesScreen] SPINE2 cover image loaded OK', book.id, e.nativeEvent?.source)}
                              />
                              <View style={styles.bookOverlay} />
                            </View>
                          ) : null}

                          <View style={styles.bookSpineLeftEdge} />
                          <View style={styles.bookSpineRightEdge} />

                          <View style={styles.bookSpineInner}>
                            <View style={styles.bookRuleTop} />

                            <View style={styles.bookLabelWrap}>
                              <Text numberOfLines={1} style={[styles.bookSpineTitle, { width: titleWidth }, spinePalette ? { color: spinePalette.tc } : null]}>{book.title}</Text>
                            </View>

                            <View style={styles.bookRuleBottom} />
                            <Text style={styles.bookSpineSparkle}>✦</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>{t('no_cookbooks_title')}</Text>
              <Text style={styles.emptySub}>{t('no_cookbooks_sub')}</Text>
              <TouchableOpacity style={styles.newBookBtn} activeOpacity={0.85} onPress={openNewCookbook}>
                <Text style={styles.newBookBtnText}>{t('new_cookbook_btn')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.newBookBtn, { marginTop: 8 }]} activeOpacity={0.85} onPress={openSharedCookbook}>
                <Text style={styles.newBookBtnText}>{t('shared_cb_btn')}</Text>
              </TouchableOpacity>
            </View>
          )
        )}
      </ScrollView>

      {pubOpen && selectedBook ? (() => {
        const all = getAllSelectedBookRecipes();
        const chs = buildChapters(all, chapterMap[selectedBook.id]);
        const names = chs ? chapterNameById(chs, t) : {};
        const recs = all.map((r) => ({ title: r.title, chapter: (names && names[String(r.id)]) || '' }));
        const firstPhoto = all.find((r) => /^https?:\/\//i.test(r.image || ''))?.image || '';
        return (
          <PublishGuideModal
            visible
            onClose={() => setPubOpen(false)}
            onStuck={() => { setPubOpen(false); setTimeout(() => openChat(), 450); }}
            book={{ id: selectedBook.id, title: selectedBook.title, author: user?.name || '', photoUrl: /^https?:\/\//i.test(selectedBook.cover || '') ? selectedBook.cover : firstPhoto, photoUrls: all.map((r) => r.image).filter((u) => /^https?:\/\//i.test(u || '')).slice(0, 24), recipes: recs }}
            pdf={pubSaved ? { url: pubSaved.pdfUrl, pages: pubSaved.pages, trim: pubSaved.trim, color: pubSaved.color } : null}
            token={user?.token}
          />
        );
      })() : null}
      <SaveToCookbookModal
        visible={!!pendingShared}
        books={data.books}
        initialBookId=""
        initialCuisine={pendingShared?.cuisine || ''}
        initialMealType={pendingShared?.mealType || ''}
        isSaving={false}
        onCancel={() => setPendingShared(null)}
        onSave={confirmPendingShared}
      />
      <RecipeDetailModal
        recipe={selectedRecipe}
        onShown={() => { shownRef.current = true; }}
        onClose={() => setSelectedRecipe(null)}
        noteText={noteText}
        onChangeNoteText={setNoteText}
        isSaving={isSaving}
        onSaveNote={persistRecipeNote}
        onDeleteRecipe={handleDeleteRecipe}
        onAddToList={handleAddSelectedRecipeToShoppingList}
        onSaveEdits={handleSaveRecipeEdits}
        onUpdateImage={handleUpdateRecipeImage}
        onSetPhotos={handleSetRecipePhotos}
        books={data.books}
        onSaveToCookbook={persistSelectedRecipeToCookbook}
        user={user}
      />

      <NewCookbookModal
        visible={isNewCookbookVisible}
        onClose={() => setIsNewCookbookVisible(false)}
        onCreate={handleCreateCookbook}
        isCreating={isCreatingCookbook}
      />

      <AddSharedCookbookModal
        visible={isSharedCbVisible}
        onClose={() => setIsSharedCbVisible(false)}
        onAdd={handleAddSharedCookbook}
      />

      <UpgradeGateModal
        visible={cookbookGate}
        onClose={() => setCookbookGate(false)}
        tier={TIERS.PRO}
        title={t('cookbook_limit_title')}
        desc={t('cookbook_limit_desc')}
      />

      <NewCookbookModal
        visible={isEditCookbookVisible}
        book={selectedBook}
        onClose={() => setIsEditCookbookVisible(false)}
        onSave={handleEditCookbook}
        isSaving={isSavingCookbookEdit}
      />

      <AddRecipesToCookbookModal
        visible={isAddRecipesVisible}
        book={selectedBook}
        recipes={recipes}
        onClose={() => setIsAddRecipesVisible(false)}
        onSave={handleSaveRecipesToBook}
        isSaving={isSavingAddRecipes}
      />

      <ShareLinkModal
        visible={isShareCookbookVisible}
        onClose={() => setIsShareCookbookVisible(false)}
        title={selectedBook ? t('share_cookbook_title', { title: selectedBook.title }) : ''}
        defaultSenderName={user?.name || ''}
        onCreateLink={handleCreateCookbookShareLink}
        allowTranslate
        buildShareText={(url) => t('share_cookbook_message', {
          title: selectedBook?.title || '',
          count: getAllSelectedBookRecipes().length,
          url,
        })}
      />
      {openingRecipe ? <View pointerEvents="auto" style={{ ...StyleSheet.absoluteFillObject, backgroundColor: '#F7FAF3' }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7FAF3',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 140,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  tabsPill: {
    flex: 1.5,
    flexDirection: 'row',
    backgroundColor: '#ECF2E6',
    borderColor: '#C8D6BE',
    borderWidth: 1,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
  },
  tabButtonActive: {
    backgroundColor: '#3F5645',
  },
  tabButtonText: {
    color: '#5C7262',
    fontSize: 12,
    fontFamily: 'Jost-Bold',
  },
  tabButtonTextActive: {
    color: '#F5EFE6',
  },
  searchBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    backgroundColor: '#ECF2E6',
    borderRadius: 10,
    paddingHorizontal: 16,
    height: 35,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchClearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#C8D6BE',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  searchClearText: {
    color: '#2F4535',
    fontSize: 11,
    fontWeight: '800',
  },
  searchInput: {
    color: '#2F4535',
    fontSize: 12,
    fontFamily: 'Jost-Medium',
    padding: 2,
  },
  countWrap: {
    marginTop: 14,
  },
  countTotal: {
    color: '#2F4535',
    fontSize: 14,
    fontFamily: 'Jost-SemiBold',
  },
  countChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6,
  },
  countChip: {
    borderWidth: 1,
    borderColor: '#C8D6BE',
    backgroundColor: '#ECF2E6',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginRight: 6,
    marginBottom: 6,
  },
  countChipOn: {
    backgroundColor: '#3F5645',
    borderColor: '#3F5645',
  },
  countChipTextOn: {
    color: '#FFFFFF',
  },
  countClear: {
    color: '#3F5645',
    fontSize: 13,
    fontFamily: 'Jost-SemiBold',
    marginTop: 2,
  },
  countChipText: {
    color: '#5C7262',
    fontSize: 12,
    fontFamily: 'Jost-Medium',
  },
  grid: {
    marginTop: 18,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
  },
  recipeCard: {
    width: '48%',
    backgroundColor: '#ECF2E6',
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#C8D6BE',
  },
  imageWrap: {
    height: 100,
  },
  recipeImage: {
    flex: 1,
    justifyContent: 'flex-start',
  },
  recipeImageInner: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  badgePill: {
    alignSelf: 'flex-start',
    marginTop: 8,
    marginLeft: 8,
    backgroundColor: 'rgba(30, 57, 30, 0.96)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  badgePillText: {
    color: '#F1F1E7',
    fontSize: 8,
    fontFamily: 'Jost-Bold',
    letterSpacing: 0.8,
  },
  cardBody: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
    minHeight: 96,
  },
  recipeTitle: {
    color: '#2F4535',
    fontSize: 14,
    lineHeight: 18,
    minHeight: 36,
    fontFamily: 'PlayfairDisplay-Bold',
    textAlignVertical: 'top',
  },
  recipeMeta: {
    marginTop: 6,
    color: '#6B7F66',
    fontSize: 10,
    lineHeight: 14,
    minHeight: 14,
    fontFamily: 'PlayfairDisplay-Medium',
    fontStyle: 'italic',
  },
  noteHint: {
    marginTop: 4,
    color: '#3F6845',
    fontSize: 9,
    fontFamily: 'Jost-Bold',
  },
  difficultyPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    backgroundColor: '#ECF2E6',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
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
  difficultyText: {
    marginLeft: 4,
    color: '#3F6845',
    fontSize: 12,
    fontFamily: 'Jost-Bold',
    fontStyle: 'italic',
  },
  emptyState: {
    marginTop: 36,
    padding: 18,
    borderRadius: 20,
    backgroundColor: '#ECF2E6',
    borderWidth: 1,
    borderColor: '#C8D6BE',
  },
  emptyTitle: {
    color: '#2F4535',
    fontSize: 18,
    fontFamily: 'Jost-Bold',
  },
  emptySub: {
    marginTop: 6,
    color: '#5C7262',
    fontSize: 13,
    fontFamily: 'Jost-Medium',
  },
  cookbooksWrap: {
    marginTop: 22,
  },
  bookDetailWrap: {
    marginTop: 14,
    paddingBottom: 14,
  },
  bookDetailActionsTop: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  bookDetailActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  bookActionBtn: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  bookActionBtnMuted: {
    backgroundColor: '#344337',
    borderColor: '#596B5B',
  },
  bookActionBtnWide: {
    paddingHorizontal: 12,
  },
  bookActionBtnGreen: {
    backgroundColor: '#356B29',
    borderColor: '#4B8A3D',
  },
  bookActionBtnShare: {
    backgroundColor: '#B2511C',
    borderColor: '#CC7032',
  },
  bookActionBtnDarkGreen: {
    backgroundColor: '#1E4B20',
    borderColor: '#2E6930',
  },
  bookActionTextLight: {
    color: '#F1EFE8',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },
  bookPdfBtn: {
    marginTop: 10,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    backgroundColor: '#ECF2E6',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookPdfBtnText: {
    color: '#3F5645',
    fontWeight: '700',
    fontSize: 14,
  },
  bookPdfHint: {
    marginTop: 6,
    color: '#5C7262',
    fontSize: 12,
    textAlign: 'center',
  },
  bookTrashBtn: {
    marginTop: 10,
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#ECF2E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookTrashText: {
    fontSize: 14,
  },
  bookDetailCard: {
    marginTop: 18,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#ECF2E6',
    borderWidth: 1,
    borderColor: '#C8D6BE',
  },
  bookDetailHeader: {
    height: 164,
    overflow: 'hidden',
    backgroundColor: '#A7C2E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookDetailHeaderWithImage: {
    position: 'relative',
    overflow: 'hidden',
  },
  bookDetailHeaderContent: {
    width: '100%',
    height: '100%',
    paddingHorizontal: 20,
    paddingTop: 36,
    paddingBottom: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookDetailHeaderImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  bookDetailHeaderOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(0, 0, 0, 0.60)',
  },
  bookDetailTitle: {
    color: '#F7F2E8',
    fontSize: 28,
    lineHeight: 34,
    fontFamily: 'PlayfairDisplay-Bold',
    textAlign: 'center',
    zIndex: 1,
  },
  bookDetailCount: {
    marginTop: 8,
    color: 'rgba(243, 239, 229, 0.88)',
    fontSize: 12,
    letterSpacing: 3,
    fontFamily: 'Jost-SemiBold',
    zIndex: 1,
  },
  bookDetailSparkle: {
    marginTop: 18,
    color: 'rgba(243, 239, 229, 0.72)',
    fontSize: 20,
    zIndex: 1,
  },
  bookDetailPage: {
    minHeight: 360,
    backgroundColor: '#F7FAF3',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#C8D6BE',
  },
  bookChapter: {
    marginTop: 26,
  },
  libChapter: {
    marginTop: 26,
  },
  libChapterTitle: {
    color: '#2F4535',
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'PlayfairDisplay-Bold',
  },
  libChapterCount: {
    color: '#6B7F66',
    fontSize: 13,
    fontStyle: 'italic',
    marginTop: 2,
  },
  libNote: {
    marginTop: 6,
    color: '#5C7262',
    fontSize: 13,
    fontStyle: 'italic',
  },
  addedText: { fontSize: 11, color: '#4E7A54', fontFamily: 'Jost-SemiBold', marginTop: 2 },
  newestOn: { backgroundColor: '#3F5645', borderColor: '#3F5645' },
  newestOnText: { color: '#FFFFFF' },
  libToggle: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#4E7A54',
    backgroundColor: '#FFFFFF',
  },
  libToggleText: {
    color: '#3F5645',
    fontSize: 13,
    fontWeight: '700',
  },
  libContents: {
    marginTop: 10,
  },
  libContentsTitle: {
    color: '#6B7F66',
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: '700',
  },
  bookChapterLabel: {
    color: '#6B7F66',
    fontSize: 11,
    letterSpacing: 2,
    marginBottom: 2,
  },
  bookChapterTitle: {
    color: '#9A3A1E',
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'PlayfairDisplay-Bold',
  },
  bookChapterCount: {
    color: '#6B7F66',
    fontSize: 13,
    fontStyle: 'italic',
    marginTop: 2,
    marginBottom: 12,
  },
  bookRecipeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 14,
  },
  bookRecipeCard: {
    width: '48%',
    backgroundColor: '#F7FAF3',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#C8D6BE',
  },
  bookRecipeImage: {
    height: 164,
    backgroundColor: '#C8D6BE',
  },
  bookRecipeImageInner: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
  },
  bookRecipeBody: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
  },
  bookRecipeTitle: {
    color: '#2F4535',
    fontSize: 16,
    lineHeight: 20,
    fontFamily: 'PlayfairDisplay-Bold',
  },
  bookRecipeMeta: {
    marginTop: 4,
    color: '#6B7F66',
    fontSize: 11,
    fontFamily: 'PlayfairDisplay-Italic',
  },
  bookDetailEmpty: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  bookDetailEmptyTitle: {
    color: '#2F4535',
    fontSize: 18,
    fontFamily: 'Jost-Bold',
    textAlign: 'center',
  },
  bookDetailEmptySub: {
    marginTop: 8,
    color: '#5C7262',
    fontSize: 13,
    lineHeight: 19,
    fontFamily: 'Jost-Regular',
    textAlign: 'center',
  },
  bookPagerRow: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bookPagerBtn: {
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  bookPagerBtnDisabled: {
    backgroundColor: '#2B3E36',
    opacity: 0.55,
  },
  bookPagerBtnNext: {
    backgroundColor: '#63402B',
  },
  bookPagerBtnDisabledText: {
    color: '#C4C7C3',
    fontSize: 14,
    fontFamily: 'Jost-Bold',
  },
  bookPagerBtnText: {
    color: '#F4ECDD',
    fontSize: 14,
    fontFamily: 'Jost-Bold',
  },
  bookPagerText: {
    color: '#977A4E',
    fontSize: 16,
    fontFamily: 'PlayfairDisplay-Bold',
  },
  cookbooksHero: {
    borderRadius: 28,
    backgroundColor: '#2B1107',
    paddingHorizontal: 16,
    paddingVertical: 22,
    overflow: 'hidden',
  },
  cookbooksHeroTitle: {
    color: '#E6D9C0',
    fontSize: 26,
    lineHeight: 32,
    fontFamily: 'PlayfairDisplay-Bold',
  },
  cookbooksHeroSub: {
    marginTop: 6,
    color: '#E6D9C0',
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Jost-Regular',
  },
  newBookBtn: {
    marginTop: 16,
    alignSelf: 'flex-start',
    borderRadius: 10,
    backgroundColor: '#3F5645',
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  newBookBtnText: {
    color: '#F3EEE4',
    fontSize: 8,
    letterSpacing: 1,
    fontFamily: 'Jost-Bold',
  },
  bookshelfDeck: {
    marginTop: 18,
    borderRadius: 16,
    backgroundColor: '#B68757',
    borderWidth: 1,
    borderColor: '#CAA47F',
    paddingVertical: 10,
  },
  bookshelfRow: {
    paddingHorizontal: 10,
    alignItems: 'flex-end',
  },
  bookSpine: {
    width: 36,
    height: 170,
    borderRadius: 5,
    backgroundColor: '#A97B4A',
    borderWidth: 1,
    borderColor: '#8E653E',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  bookSpineCover: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 36,
    height: 170,
  },
  bookSpineCoverImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    borderRadius: 5,
  },
  bookSpinePicked: {
    borderColor: '#D3AE52',
    borderWidth: 2,
  },
  peekCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F5ECE0',
    borderRadius: 14,
    padding: 10,
    marginTop: 14,
    marginHorizontal: 4,
  },
  peekCover: { width: 48, height: 64, borderRadius: 6 },
  peekCoverEmpty: { backgroundColor: '#E6D9C0', alignItems: 'center', justifyContent: 'center' },
  peekTitle: { fontSize: 17, fontFamily: 'PlayfairDisplay-Bold', color: '#3A2A1C' },
  peekTheme: { color: '#4E7A54', fontFamily: 'Jost-Bold', fontSize: 13, marginTop: 2 },
  bookDetailTheme: { color: '#F3EEE4', fontFamily: 'Jost-Bold', fontSize: 15, letterSpacing: 1, textAlign: 'center', marginTop: 4, marginBottom: 2 },
  peekCount: { fontSize: 13, color: '#6B5645', marginTop: 2 },
  peekOpenBtn: { backgroundColor: '#3F5645', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, minHeight: 44, justifyContent: 'center' },
  peekOpenText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  bookOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(54, 30, 14, 0.7)',
    borderRadius: 5,
  },
  bookSpineLeftEdge: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: 'rgba(229, 206, 165, 0.18)',
  },
  bookSpineRightEdge: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 5,
    backgroundColor: 'rgba(27, 13, 5, 0.65)',
  },
  bookSpineInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 5,
  },
  bookLabelWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bookSpineTitle: {
    color: '#F5ECE0',
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.1,
    fontFamily: 'PlayfairDisplay-Bold',
    transform: [{ rotate: '-90deg' }],
    width: 120,
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  bookRuleTop: {
    marginTop: 6,
    width: '74%',
    height: 2,
    borderRadius: 2,
    backgroundColor: '#D3AE52',
    borderWidth: 1,
    borderColor: '#B88E2E',
  },
  bookRuleBottom: {
    width: '74%',
    height: 2,
    borderRadius: 2,
    backgroundColor: '#D3AE52',
    borderWidth: 1,
    borderColor: '#B88E2E',
  },
  bookSpineSparkle: {
    marginTop: 5,
    color: '#E8E3DA',
    fontSize: 9,
    fontFamily: 'Jost-Bold',
  },

});

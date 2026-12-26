import React, { useEffect, useMemo, useRef, useState } from 'react';
import { subscribeAgentChange } from '../services/fernAgent';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { setTourStaticRect } from '../services/tourTargets';
import { trackEvent, couponMeta } from '../services/track';
import { loadWeekDeals, saveWeekDeals, isStoreCleared, couponItemName } from '../utils/savings';
import { logGame } from '../utils/fernGame';
import GameCard from '../components/home/GameCard';
import { claimArrival, storeKey, notifyArrival } from '../services/storeGeofencing';
import { dealsForStore, sameBrand, splitCombinedStores, storeAtPosition, chainKey } from '../utils/flyerStore';
import { fetchStoreDeals, sharedStoresToDeals } from '../services/storeDealsService';
import { fetchCircularStores } from '../services/circularsService';
import { loadScanStats, streakWeeks, pagesThisWeek, resetStorePages } from '../utils/scanStats';
import { zipFromAddress, zipsByStoreName } from '../utils/storeZip';
import { placeInStores, resolveScannedStore, scanZip, subscribeStoresChanged, undoScannedStore, whereAmI } from '../services/scanStore';
import * as Location from 'expo-location';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  AppState,
  Platform,
  TextInput,
  TouchableWithoutFeedback,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import buildStamp from '../buildStamp.json';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import useLivePull from '../hooks/useLivePull';
import { colors, radius, shadow } from '../constants/tokens';
import { STORE_PRESETS } from '../constants/storePresets';
import { useContinuousMic } from '../hooks/useContinuousMic';
import { useSync } from '../hooks/useSync';
import { findStoreLocationByZip } from '../services/storeLookupService';
import { fetchWinePairings } from '../services/winePairingService';
import { fetchCharcuterieBoard } from '../services/charcuterieService';
import { fetchLeftoverRecipes } from '../services/leftoverMagicService';
import { fetchFridgeChallengeRecipes } from '../services/fridgeChallengeService';
import { fetchQuickDinnerRecipes } from '../services/whatsForDinnerService';
import { pickPhotoFromCamera, pickPhotoFromLibrary } from '../services/photoPickerService';
import { scanCircular, fetchDealRecipeIdeas, fetchFullRecipeForDealIdea } from '../services/scanCircularService';
import { fetchBudgetMealPlan } from '../services/budgetPlannerService';
import { fetchSemiHomemadeRecipe } from '../services/semiHomemadeService';
import NewHome from '../components/home/NewHome';
import { openChat } from '../services/chatBus';
import { subscribeOpenTool } from '../services/toolBus';
import { fetchSuggestedRecipeGroups, fetchQuickSuggestions, buildSuggestionsPrompt } from '../services/suggestedRecipesService';
import { fetchRecipeImage } from '../utils/recipeImage';
import { addRecipeIngredientsToShoppingList } from '../utils/shoppingListSync';
import { useAiRecipeCollection } from '../hooks/useAiRecipeCollection';
import { fetchMealPlanRecipeDetail } from '../services/mealPlanRecipeService';
import AlexaSkillModal from '../components/modals/AlexaSkillModal';
import CharcuterieModal from '../components/modals/CharcuterieModal';
import WinePairingModal from '../components/modals/WinePairingModal';
import EventPlannerIntakeModal from '../components/modals/EventPlannerIntakeModal';
import LeftoverMagicModal from '../components/modals/LeftoverMagicModal';
import FridgeChallengeModal from '../components/modals/FridgeChallengeModal';
import ScanCircularModal from '../components/modals/ScanCircularModal';
import BudgetPlannerModal from '../components/modals/BudgetPlannerModal';
import NutritionTrackerModal from '../components/modals/NutritionTrackerModal';
import TwentyMinDinnerModal from '../components/modals/TwentyMinDinnerModal';
import SemiHomemadeModal from '../components/modals/SemiHomemadeModal';
import LoyaltyCardModal from '../components/modals/LoyaltyCardModal';
import { matchLoyaltyCard, fetchLinkedStoreCards, linkStoreCard, unlinkStoreCard } from '../services/loyaltyService';
import MealPlannerModal from '../components/modals/MealPlannerModal';
import { fetchMealPlan, generateMealPlan, saveMealPlan, regenerateMeal, fetchMealPlannerShoppingList } from '../services/mealPlannerService';
import RecipeDetailModal from '../components/RecipeDetailModal';
import SuggestedRecipesScreen from '../components/SuggestedRecipesScreen';
import CouponWalletScreen from '../components/CouponWalletScreen';
import ImportScreen from './ImportScreen';
import CouponDetailModal from '../components/modals/CouponDetailModal';
import { normalizeCoupons } from '../utils/couponNormalize';
import { fetchAllCoupons } from '../services/couponsService';
import FamilyWeeklyReviewModal from '../components/modals/FamilyWeeklyReviewModal';
import ChatSheetModal from '../components/modals/ChatSheetModal';
import FamilyRecipeVaultModal from '../components/modals/FamilyRecipeVaultModal';
import InsiderDealsModal from '../components/modals/InsiderDealsModal';
import CircularsBrowseModal from '../components/modals/CircularsBrowseModal';
import ScanBoardModal from '../components/modals/ScanBoardModal';
import PersonalShopperModal from '../components/modals/PersonalShopperModal';
import { addToSlot } from '../utils/onePerSlot';
import { buildWeeklyReviewData } from '../utils/buildWeeklyReviewData';
import { buildRollingWeekDateKeys, daysBetween, dateToKey, formatDayLabel, dayLabel as showDay, normalizeSlot, parseDateKey } from '../utils/familyDates';
import { FAMILY_PLAN_SYSTEM_PROMPT, FAMILY_PLAN_AUTO_OPENER } from '../constants/familyPlanPrompts';

const WEEKLY_REVIEW_LAST_SHOWN_KEY = 'fern_weekly_review_last_shown';
import useLanguage from '../hooks/useLanguage';
import LanguageModal from '../components/modals/LanguageModal';
import FamilyAddSavedMealModal from '../components/modals/FamilyAddSavedMealModal';
import FamilyAddActivityModal from '../components/modals/FamilyAddActivityModal';
import { useAccountModal } from '../services/AccountModalContext';
import { useTour } from '../services/TourContext';
import useEntitlement from '../hooks/useEntitlement';
import { TIERS } from '../constants/tiers';
import { FEATURE_TIERS } from '../constants/featureAccess';
import { emitLocationChanged, getLocationSetupStatus, subscribeLocationChanged, turnOnLocationWithHelp } from '../services/locationSetup';
import AlwaysLocationReminder from '../components/home/AlwaysLocationReminder';
import TonightPickCard from '../components/home/TonightPickCard';
import AutopilotCard from '../components/home/AutopilotCard';
import AlexaCard from '../components/home/AlexaCard';
import HouseholdHomeCard from '../components/home/HouseholdHomeCard';
import SimpleHome from '../components/home/SimpleHome';
import WheelHome from '../components/home/WheelHome';
import { FREE_RECIPE_LIMIT } from '../utils/freeLimits';

const FRIDGE_CHALLENGE_LAST_PLAYED_KEY = 'fern_fridge_challenge_last_played';
const DISMISSED_SUGGESTIONS_KEY = 'fern_dismissed_suggestions';
const LOYALTY_CARD_KEY = 'rv4_loyalty_card';

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

// Set to false to bring back the previous Home layout (kept below, untouched).
const USE_NEW_HOME = true;
// Simple Home (2026-12-18): one store card, the list, tonight, one nudge. Set to false for the busier NewHome layout.
const SIMPLE_HOME = true;
// Wheel Home (2026-12-18): the whole Home is one spinning wheel (Frank's mockup). Set to false for Simple Home.
const WHEEL_HOME = true;

function getGreeting(t) {
  const h = new Date().getHours();
  // 5 AM-noon morning, noon-5 PM afternoon, otherwise evening (midnight to 5 AM is still night, not morning)
  return h >= 5 && h < 12 ? t('good_morning') : h >= 12 && h < 17 ? t('good_afternoon') : t('good_evening');
}

function dateKey(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function sanitizeEmoji(emoji) {
  const defaultEmoji = '🍽️';
  if (!emoji || typeof emoji !== 'string') return defaultEmoji;
  if (emoji.includes('�')) return defaultEmoji;
  return emoji;
}

function toPlainStoreName(label) {
  return String(label || '')
    .replace(/^\s*[^\w]+\s*/u, '')
    .trim();
}

export default function HomeScreen({ user, route }) {
  const { t, locale, changeLanguage } = useLanguage();
  const [isLanguageModalOpen, setIsLanguageModalOpen] = useState(false);
  const navigation = useNavigation();

  useEffect(() => {
    if (route?.params?.openImport) {
      setIsImportOpen(true);
      navigation.setParams({ openImport: false });
    }
  }, [route?.params?.openImport]);

  // Store-arrival notification tap (Pro Max): App.js navigates here with this param.
  useEffect(() => {
    const arrival = route?.params?.openPersonalShopperArrival;
    if (!arrival) return;
    navigation.setParams({ openPersonalShopperArrival: undefined });
    navigation.navigate('Shopping', { tripStart: Date.now(), store: String(arrival.store || '') });
  }, [route?.params?.openPersonalShopperArrival]);
  const { open: openAccount } = useAccountModal();
  const { maybeAutoStart, tourKey: activeTourKey, stepIndex: activeTourStepIndex } = useTour();
  const { tier, hasAccess } = useEntitlement();
  const tierBadgeLabel = tier === TIERS.PRO_MAX ? t('pro_max') : tier === TIERS.PRO ? t('pro') : t('free');

  useEffect(() => {
    maybeAutoStart('home');
  }, []);

  // The Home tour's "tabs" step rings the real bottom tab bar: tell the tour how tall it is (it is glued to the window bottom).
  const tabBarHeight = useBottomTabBarHeight();
  useEffect(() => { setTourStaticRect('tabs', { height: tabBarHeight }); }, [tabBarHeight]);

  // "home" tour step -> scroll target: step 1 ("your whole week, day by
  // day") is the one step with a real distinct section (the THIS WEEK
  // panel); the rest (Ask Fern, tabs, profile icon) are fixed chrome that's
  // visible regardless of scroll position, so they just reset to top.
  const homeScrollRef = useRef(null);
  const homeSectionY = useRef({});
  const HOME_TOUR_STEP_TARGETS = ['top', 'top']; // one per Home tour step (2 since the Simple Home, 2026-12-18)

  useEffect(() => {
    if (activeTourKey !== 'home') return;
    const target = HOME_TOUR_STEP_TARGETS[activeTourStepIndex] || 'top';
    const y = target === 'top' ? 0 : (homeSectionY.current[target] ?? 0);
    homeScrollRef.current?.scrollTo({ y, animated: true });
  }, [activeTourKey, activeTourStepIndex]);

  const toolKeysMap = {
    'Alexa Skill': 'tool_alexa',
    'Charcuterie': 'tool_charcuterie',
    'Dinner Party': 'tool_dinner_party',
    'Wine Pairing': 'tool_wine_pairing',
    'Personal Shopper': 'tool_personal_shopper',
    'Weekly Nutrition': 'tool_weekly_nutrition',
    'Fridge Challenge': 'tool_fridge_challenge',
    'Leftover Magic': 'tool_leftover_magic',
    '20-Min Dinner': 'tool_20min_dinner',
    'Budget Planner': 'tool_budget_planner',
    'AI Meal Planner': 'tool_ai_meal_planner',
    'Semi-Homemade': 'tool_semi_homemade',
    'Family Vault': 'tool_family_vault',
    'Insider Deals': 'tool_insider_deals',
    'Circulars': 'tool_circulars'
  };

  const [fernReply, setFernReply] = useState('');
  const [lastTranscript, setLastTranscript] = useState('');
  const [voiceHistory, setVoiceHistory] = useState([]); // {role:'user'|'assistant', content}[] — last few turns, so a follow-up like "what about tomorrow?" has something to refer back to
  const [userStoresLocal, setUserStoresLocal] = useState([]);
  // Scan game: which saved stores already have a shared circular this week, and this shopper's scan stats.
  const [scanTick, setScanTick] = useState(0);
  // How often each store was tapped on this phone (device-only); the most-tapped store is shown first on Home.
  const [storeTaps, setStoreTaps] = useState({});
  useEffect(() => {
    AsyncStorage.getItem('fern_store_taps').then((v) => { try { const o = v ? JSON.parse(v) : {}; if (o && typeof o === 'object') setStoreTaps(o); } catch (e) {} }).catch(() => {});
  }, []);
  const [sharedChains, setSharedChains] = useState(null); // null = not known yet
  const [scanStatsState, setScanStatsState] = useState(null);
  // Simple Home: sale items on hand per store chain this week ({ chain: n }), and the store the phone says you are in.
  const [circularCounts, setCircularCounts] = useState(null);
  const [hereStore, setHereStore] = useState(null);
  // Where the phone is (only when location is already allowed), so Home shows the store in this town. Re-read when
  // Home comes to the front and when the app returns.
  const [myPlace, setMyPlace] = useState(null);
  useFocusEffect(
    React.useCallback(() => {
      let live = true;
      const read = () => { whereAmI().then((p) => { if (live) setMyPlace((old) => (p && old && p.lat === old.lat && p.lng === old.lng && p.zip === old.zip ? old : p)); }).catch(() => {}); };
      read();
      const sub = AppState.addEventListener('change', (st) => { if (st === 'active') read(); });
      const unsub = subscribeLocationChanged(read);
      return () => { live = false; sub.remove(); unsub(); };
    }, [])
  );
  const [isAddStoreModalOpen, setIsAddStoreModalOpen] = useState(false);
  const [storeNameInput, setStoreNameInput] = useState('');
  const [zipCodeInput, setZipCodeInput] = useState('');
  const [isFindingStore, setIsFindingStore] = useState(false);
  const [isSavingStore, setIsSavingStore] = useState(false);
  const [foundStoreCandidate, setFoundStoreCandidate] = useState(null);
  const [isAlexaModalOpen, setIsAlexaModalOpen] = useState(false);
  const [isWineModalOpen, setIsWineModalOpen] = useState(false);
  const [isCharcuterieModalOpen, setIsCharcuterieModalOpen] = useState(false);
  const [isEventPlannerOpen, setIsEventPlannerOpen] = useState(false);
  const [isFamilyVaultOpen, setIsFamilyVaultOpen] = useState(false);
  const [isInsiderDealsOpen, setIsInsiderDealsOpen] = useState(false);
  const [isCircularsOpen, setIsCircularsOpen] = useState(false);
  const [isScanBoardOpen, setIsScanBoardOpen] = useState(false);
  const [isPersonalShopperOpen, setIsPersonalShopperOpen] = useState(false);
  // Set when Personal Shopper was opened by tapping the store-arrival notification (Pro Max).
  const [personalShopperArrival, setPersonalShopperArrival] = useState(null);
  const [isLeftoverMagicOpen, setIsLeftoverMagicOpen] = useState(false);
  const [leftoverIngredientsInput, setLeftoverIngredientsInput] = useState('');
  const [isLeftoverSearching, setIsLeftoverSearching] = useState(false);
  const [leftoverPhoto, setLeftoverPhoto] = useState(null);
  const [isFridgeChallengeOpen, setIsFridgeChallengeOpen] = useState(false);
  const toolReturnRef = useRef(null); // tab to go back to when a tool opened from another tab closes
  const [fridgeChallengeStep, setFridgeChallengeStep] = useState('intro');
  const [fridgeChallengeIngredientsInput, setFridgeChallengeIngredientsInput] = useState('');
  const [fridgeChallengePhotos, setFridgeChallengePhotos] = useState([null, null, null]);
  const [isFridgeChallengeSearching, setIsFridgeChallengeSearching] = useState(false);
  const [hasPlayedFridgeChallengeToday, setHasPlayedFridgeChallengeToday] = useState(false);
  const [isScanCircularOpen, setIsScanCircularOpen] = useState(false);
  const [scanCircularStep, setScanCircularStep] = useState('select');
  const [scanCircularPhoto, setScanCircularPhoto] = useState(null);
  const [scanCircularResult, setScanCircularResult] = useState(null);
  const [scanCircularSelectedItem, setScanCircularSelectedItem] = useState(null);
  const [scanCircularDealIdeas, setScanCircularDealIdeas] = useState([]);
  const [isLoadingScanCircularIdeas, setIsLoadingScanCircularIdeas] = useState(false);
  const [isAddingScanCircularItemToList, setIsAddingScanCircularItemToList] = useState(false);
  const [isNutritionTrackerOpen, setIsNutritionTrackerOpen] = useState(false);
  const [isBudgetPlannerOpen, setIsBudgetPlannerOpen] = useState(false);
  const [budgetPlannerStep, setBudgetPlannerStep] = useState('form');
  const [budgetType, setBudgetType] = useState('weekly');
  const [budgetInput, setBudgetInput] = useState('75');
  const [budgetPeople, setBudgetPeople] = useState(4);
  const [budgetDietary, setBudgetDietary] = useState('No restrictions');
  const [budgetPlan, setBudgetPlan] = useState(null);
  const [budgetShoppingItems, setBudgetShoppingItems] = useState([]);
  const [isAddingBudgetItemRowOpen, setIsAddingBudgetItemRowOpen] = useState(false);
  const [budgetNewItemText, setBudgetNewItemText] = useState('');
  const [budgetConfirmItems, setBudgetConfirmItems] = useState(null);
  const [isAddingBudgetItemsToShoppingList, setIsAddingBudgetItemsToShoppingList] = useState(false);
  const [isQuickDinnerOpen, setIsQuickDinnerOpen] = useState(false);
  const [quickDinnerSelectedPicks, setQuickDinnerSelectedPicks] = useState([]);
  const [quickDinnerIngredientsInput, setQuickDinnerIngredientsInput] = useState('');
  const [isQuickDinnerSearching, setIsQuickDinnerSearching] = useState(false);
  const [quickDinnerHasError, setQuickDinnerHasError] = useState(false);
  const [wineDishInput, setWineDishInput] = useState('');
  const [isWineSearching, setIsWineSearching] = useState(false);
  const [wineSummary, setWineSummary] = useState('');
  const [winePairings, setWinePairings] = useState([]);
  const [selectedWinePairing, setSelectedWinePairing] = useState(null);
  const [isAddingWineToList, setIsAddingWineToList] = useState(false);
  const [charcuterieOccasion, setCharcuterieOccasion] = useState('Date Night');
  const [charcuterieBoardStyle, setCharcuterieBoardStyle] = useState('classic');
  const [charcuteriePeople, setCharcuteriePeople] = useState('6');
  const [charcuterieBudget, setCharcuterieBudget] = useState('60');
  const [charcuterieDietary, setCharcuterieDietary] = useState('None');
  const [isDietaryMenuOpen, setIsDietaryMenuOpen] = useState(false);
  const [isCharcuterieBuilding, setIsCharcuterieBuilding] = useState(false);
  const [charcuterieResult, setCharcuterieResult] = useState(null);
  const [isAddingCharcuterieToList, setIsAddingCharcuterieToList] = useState(false);
  const [isSavingCharcuterieBoard, setIsSavingCharcuterieBoard] = useState(false);
  const [isSemiHomemadeOpen, setIsSemiHomemadeOpen] = useState(false);
  const [semiHomemadeSelectedShortcuts, setSemiHomemadeSelectedShortcuts] = useState([]);
  const [semiHomemadeCustomItems, setSemiHomemadeCustomItems] = useState([]);
  const [semiHomemadeCustomItemInput, setSemiHomemadeCustomItemInput] = useState('');
  const [semiHomemadeVibeInput, setSemiHomemadeVibeInput] = useState('');
  const [semiHomemadeServings, setSemiHomemadeServings] = useState(4);
  const [isSemiHomemadeDesigning, setIsSemiHomemadeDesigning] = useState(false);
  const [semiHomemadeResult, setSemiHomemadeResult] = useState(null);
  const [isSavingSemiHomemadeRecipe, setIsSavingSemiHomemadeRecipe] = useState(false);
  const [isSemiHomemadeRecipeSaved, setIsSemiHomemadeRecipeSaved] = useState(false);
  const [isLoyaltyModalOpen, setIsLoyaltyModalOpen] = useState(false);
  const [loyaltyPhoneInput, setLoyaltyPhoneInput] = useState('');
  const [isLinkingLoyaltyCard, setIsLinkingLoyaltyCard] = useState(false);
  const [loyaltyCardError, setLoyaltyCardError] = useState('');
  const [linkedLoyaltyCard, setLinkedLoyaltyCard] = useState(null);
  const [storeLoyaltyCards, setStoreLoyaltyCards] = useState([]);
  const [isLoadingStoreLoyaltyCards, setIsLoadingStoreLoyaltyCards] = useState(false);
  const [storeCardNameInput, setStoreCardNameInput] = useState('');
  const [storeCardNumberInput, setStoreCardNumberInput] = useState('');
  const [isAddingStoreCard, setIsAddingStoreCard] = useState(false);
  const [removingStoreCardName, setRemovingStoreCardName] = useState(null);
  const [isSuggestedRecipesOpen, setIsSuggestedRecipesOpen] = useState(false);
  const [isCouponWalletOpen, setIsCouponWalletOpen] = useState(false);
  const [isMealPlannerOpen, setIsMealPlannerOpen] = useState(false);
  const [mealPlannerDays, setMealPlannerDays] = useState([]);
  const [isLoadingMealPlanner, setIsLoadingMealPlanner] = useState(false);
  const [isGeneratingMealPlan, setIsGeneratingMealPlan] = useState(false);
  const [selectedMealPlannerMeal, setSelectedMealPlannerMeal] = useState(null);
  const [isSwappingMeal, setIsSwappingMeal] = useState(false);
  // After a swap: null | 'saved' | 'failed' — shown on the meal detail so the
  // (automatic) save of the swapped plan is visible.
  const [mealSwapSaveStatus, setMealSwapSaveStatus] = useState(null);
  const [mealPlannerShoppingList, setMealPlannerShoppingList] = useState([]);
  const [isLoadingMealPlannerShoppingList, setIsLoadingMealPlannerShoppingList] = useState(false);
  const [isSavingMealPlannerShoppingList, setIsSavingMealPlannerShoppingList] = useState(false);
  const [mealPlannerPreferences, setMealPlannerPreferences] = useState({
    mealsPerDay: 1,
    whichMeals: ['dinner'],
    cookTimeMax: 45,
    servings: 4,
    dietary: [],
    disliked: [],
  });
  const [selectedCoupon, setSelectedCoupon] = useState(null);
  const [walletCouponsLocal, setWalletCouponsLocal] = useState([]);
  const [browseCoupons, setBrowseCoupons] = useState([]);
  const [isLoadingBrowseCoupons, setIsLoadingBrowseCoupons] = useState(false);
  const [browseCouponsLoadError, setBrowseCouponsLoadError] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [suggestedGroups, setSuggestedGroups] = useState([]);
  const [isLoadingSuggestedRecipes, setIsLoadingSuggestedRecipes] = useState(false);
  const [suggestedUpdatedAt, setSuggestedUpdatedAt] = useState(null);
  const [suggestedFilter, setSuggestedFilter] = useState('all');
  const [dismissedSuggestionIds, setDismissedSuggestionIds] = useState([]);
  const [quickSuggestions, setQuickSuggestions] = useState([]);
  const { data, loading, pull, pushAllFromStorage, pushChangedFromStorage } = useSync(user);
  // Meals/activities added or changed here show at once (the pull that follows can lag or come back stale);
  // the override is dropped as soon as freshly pulled data arrives.
  const [planOverride, setPlanOverride] = useState(null);
  const [actsOverride, setActsOverride] = useState(null);
  useEffect(() => { setPlanOverride(null); }, [data.mealPlan]);
  useEffect(() => { setActsOverride(null); }, [data.activities]);
  const planNow = planOverride || data.mealPlan;
  const actsNow = actsOverride || data.activities;
  const agentPullRef = React.useRef(pull);
  agentPullRef.current = pull;
  React.useEffect(() => subscribeAgentChange(() => { agentPullRef.current?.(); }), []);

  // Weekly Review: once every ~7 days, the first time Home mounts after
  // that gap, surface fresh meal/activity suggestions (moved here from
  // FamilyScreen.js — lives on Home now, not Family Hub).
  const [isWeeklyReviewOpen, setIsWeeklyReviewOpen] = useState(false);
  const [weeklyReviewData, setWeeklyReviewData] = useState({ suggestedMeals: [], recurringActivities: [] });
  const [addedReviewMealIds, setAddedReviewMealIds] = useState(new Set());
  const [addedReviewActivityKeys, setAddedReviewActivityKeys] = useState(new Set());
  const [isWeeklyReviewPlanWithFernOpen, setIsWeeklyReviewPlanWithFernOpen] = useState(false);
  const weeklyReviewCheckedRef = useRef(false);
  const weeklyReviewDateKeys = buildRollingWeekDateKeys();

  // Gated on `loading` so this evaluates against real (cached-or-network)
  // data rather than useSync's empty initial state, which would otherwise
  // build an empty, wrong-looking review on a cold app start.
  useEffect(() => {
    if (weeklyReviewCheckedRef.current || loading) return;
    weeklyReviewCheckedRef.current = true;

    (async () => {
      try {
        const lastShown = await AsyncStorage.getItem(WEEKLY_REVIEW_LAST_SHOWN_KEY);
        console.log('[home] fern_weekly_review_last_shown =', lastShown);
        const todayKey = dateToKey(new Date());
        if (!lastShown || daysBetween(lastShown, todayKey) >= 7) {
          setWeeklyReviewData(buildWeeklyReviewData(
            data.recipes,
            planNow || {},
            Array.isArray(actsNow) ? actsNow : [],
            weeklyReviewDateKeys
          ));
          setAddedReviewMealIds(new Set());
          setAddedReviewActivityKeys(new Set());
          setIsWeeklyReviewOpen(true);
        }
      } catch (e) {
        console.log('[home] weekly review check failed', e?.message || e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const persistFamilyMealPlan = (nextMealPlan) => {
    setPlanOverride(nextMealPlan);
    AsyncStorage.setItem('rv4_meal_plan', JSON.stringify(nextMealPlan))
      .then(() => pushChangedFromStorage({ meal_plan: nextMealPlan }))
      .catch((e) => console.log('[home] failed to sync meal plan', e?.message || e));
  };

  const persistFamilyActivities = (nextActivities) => {
    setActsOverride(nextActivities);
    AsyncStorage.setItem('rv4_activities', JSON.stringify(nextActivities))
      .then(() => pushChangedFromStorage({ activities: nextActivities }))
      .catch((e) => console.log('[home] failed to sync activities', e?.message || e));
  };

  // "Add a meal" / "Add an activity" / a tapped day on the new Home: the add happens
  // right here (same pickers as Family Hub, same save helpers) instead of navigating away.
  const [homeAddMeal, setHomeAddMeal] = useState(null); // { dateKey, slot, slotLabel } | null
  const [homeAddActivityDateKey, setHomeAddActivityDateKey] = useState(null); // dateKey | null
  const [homeEditActivity, setHomeEditActivity] = useState(null); // an existing activity being changed

  const handleHomeAddForDay = (dateKey, kind) => {
    // Wait for any sheet that was just dismissed (the day sheet) to finish closing --
    // presenting a native Modal/Alert mid-dismiss is silently dropped on iOS.
    setTimeout(() => {
      if (kind === 'activity') {
        setHomeAddActivityDateKey(dateKey);
        return;
      }
      const pick = (slot, slotLabel) => setTimeout(() => setHomeAddMeal({ dateKey, slot, slotLabel }), 400);
      Alert.alert(t('home_add_meal'), undefined, [
        { text: t('meal_planner_slot_breakfast'), onPress: () => pick('Breakfast', t('meal_planner_slot_breakfast')) },
        { text: t('meal_planner_slot_lunch'), onPress: () => pick('Lunch', t('meal_planner_slot_lunch')) },
        { text: t('meal_planner_slot_dinner'), onPress: () => pick('Dinner', t('meal_planner_slot_dinner')) },
        { text: t('cancel_btn'), style: 'cancel' },
      ]);
    }, 400);
  };

  // The three dots on a planned meal: change it to another saved recipe, or take it off the day.
  const handleHomeMealMenu = (dateKey, meal) => {
    const sameMeal = (m) => String(m.slot || 'Dinner').toLowerCase() === String(meal.slot || 'Dinner').toLowerCase() && m.title === meal.title;
    const slot = String(meal.slot || 'Dinner');
    const slotName = slot.charAt(0).toUpperCase() + slot.slice(1).toLowerCase();
    Alert.alert(meal.title || slotName, undefined, [
      { text: t('family_meal_change_btn'), onPress: () => setTimeout(() => setHomeAddMeal({ dateKey, slot: slotName, slotLabel: t('meal_planner_slot_' + slotName.toLowerCase()), replaceTitle: meal.title }), 400) },
      {
        text: t('family_meal_remove_btn'),
        style: 'destructive',
        onPress: () => {
          const mealPlan = planNow || {};
          persistFamilyMealPlan({ ...mealPlan, [dateKey]: (mealPlan[dateKey] || []).filter((m) => !sameMeal(m)) });
        },
      },
      { text: t('cancel_btn'), style: 'cancel' },
    ]);
  };

  const handleHomeSelectSavedMeal = (recipe) => {
    if (!homeAddMeal) return;
    const { dateKey, slot, replaceTitle } = homeAddMeal;
    const mealPlan = planNow || {};
    const dayMeals = mealPlan[dateKey] || [];
    const newEntry = { slot, title: recipe.title, emoji: recipe.emoji || '🍽️', image: recipe.image || null };
    const idx = replaceTitle ? dayMeals.findIndex((m) => m.title === replaceTitle && String(m.slot || 'Dinner').toLowerCase() === String(slot).toLowerCase()) : -1;
    persistFamilyMealPlan({ ...mealPlan, [dateKey]: idx >= 0 ? dayMeals.map((m, i) => (i === idx ? newEntry : m)) : addToSlot(dayMeals, newEntry) });
    setHomeAddMeal(null);
  };

  // A recipe found by voice/typing in the add-a-meal sheet: saved to My Recipes and put on the chosen day.
  const handleHomeAddFoundRecipe = async (recipe) => {
    if (!homeAddMeal) return;
    const { dateKey, slot } = homeAddMeal;
    try {
      let saved = [];
      try { saved = JSON.parse((await AsyncStorage.getItem('rv4_saved')) || '[]'); } catch (e) { saved = []; }
      if (!Array.isArray(saved)) saved = [];
      const titleKey = String(recipe.title || '').trim().toLowerCase();
      const freeFull = !hasAccess(TIERS.PRO) && saved.length >= FREE_RECIPE_LIMIT;
      if (!freeFull && !saved.some((item) => String(item?.title || '').trim().toLowerCase() === titleKey)) {
        saved = [...saved, {
          id: `find-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title: recipe.title,
          emoji: recipe.emoji,
          cuisine: recipe.category,
          mealType: recipe.meal,
          time: recipe.time,
          difficulty: recipe.difficulty,
          description: recipe.description,
          ingredients: recipe.ingredients,
          instructions: recipe.methodSteps,
          note: '',
          photoSearch: recipe.photoSearch || '',
          _cloudPhotos: [],
        }];
        await AsyncStorage.setItem('rv4_saved', JSON.stringify(saved));
        try {
          const cache = JSON.parse((await AsyncStorage.getItem('fern_sync_cache')) || '{}');
          await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, recipes: saved }));
        } catch (e) { /* cache is best effort */ }
      }
      const mealPlan = planNow || {};
      const dayMeals = mealPlan[dateKey] || [];
      const nextPlan = { ...mealPlan, [dateKey]: addToSlot(dayMeals, { slot, title: recipe.title, emoji: recipe.emoji || '🍽️', image: null }) };
      setPlanOverride(nextPlan);
      await AsyncStorage.setItem('rv4_meal_plan', JSON.stringify(nextPlan));
      await pushChangedFromStorage({ saved, meal_plan: nextPlan });
      setHomeAddMeal(null);
      pull();
    } catch (e) {
      console.log('[home] add found recipe failed', e?.message || e);
      Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
    }
  };

  const handleHomeAddActivity = (activity) => {
    persistFamilyActivities([...(Array.isArray(actsNow) ? actsNow : []), ...[].concat(activity || [])]);
    setHomeAddActivityDateKey(null);
  };

  const handleHomeSaveActivity = (updated) => {
    const original = homeEditActivity;
    const list = Array.isArray(actsNow) ? actsNow : [];
    const same = (a) => a === original || (a?.dateKey === original?.dateKey && a?.label === original?.label && (a?.time || '') === (original?.time || ''));
    let done = false;
    persistFamilyActivities(list.map((a) => { if (!done && same(a)) { done = true; return updated; } return a; }));
    setHomeEditActivity(null);
    setHomeAddActivityDateKey(null);
  };

  const handleWeeklyReviewDone = () => {
    setIsWeeklyReviewOpen(false);
    AsyncStorage.setItem(WEEKLY_REVIEW_LAST_SHOWN_KEY, dateToKey(new Date())).catch(() => { });
  };

  const handleWeeklyReviewSkip = () => {
    setIsWeeklyReviewOpen(false);
    AsyncStorage.setItem(WEEKLY_REVIEW_LAST_SHOWN_KEY, dateToKey(new Date())).catch(() => { });
  };

  const handleAddSuggestedMeal = (meal) => {
    // No slot picker in the review card (matches the mockup) — drop it into
    // the first upcoming day that doesn't have a Dinner yet, or today if
    // the whole week's already got dinners planned.
    const mealPlan = planNow || {};
    const targetDateKey = weeklyReviewDateKeys.find((key) => (
      !(mealPlan[key] || []).some((entry) => normalizeSlot(entry) === 'dinner')
    )) || weeklyReviewDateKeys[0];
    if (!targetDateKey) return;

    const dayMeals = mealPlan[targetDateKey] || [];
    const newEntry = { slot: 'Dinner', title: meal.title, emoji: meal.emoji, image: meal.image || null };
    persistFamilyMealPlan({ ...mealPlan, [targetDateKey]: addToSlot(dayMeals, newEntry) });
    setAddedReviewMealIds((prev) => new Set(prev).add(meal.id));
  };

  const handleAddRecurringActivity = (activity) => {
    const newActivity = {
      day: activity.dayLabel,
      time: '',
      emoji: activity.emoji,
      label: activity.label,
      dateKey: activity.targetDateKey,
      endTime: '',
      startTime: '',
      _origLabel: activity.label,
    };
    const nextActivities = [...(Array.isArray(actsNow) ? actsNow : []), newActivity];
    persistFamilyActivities(nextActivities);
    setAddedReviewActivityKeys((prev) => new Set(prev).add(activity.key));
  };

  const openWeeklyReviewPlanWithFern = () => {
    // Never flip both modals' `visible` in the same tick -- dismissing one
    // native Modal and presenting another simultaneously races their
    // transition animations (the same bug that froze Fridge Challenge, and
    // later Family Hub's own Plan-with-Fern-from-review, before this fix).
    // Let the review sheet's dismiss animation finish first.
    setIsWeeklyReviewOpen(false);
    setTimeout(() => setIsWeeklyReviewPlanWithFernOpen(true), 350);
  };

  // Applies whatever the Weekly Review's Plan-with-Fern conversation decided
  // to add. Mirrors the day_offset (0-6) the AI was asked to use back onto
  // weeklyReviewDateKeys, since asking a model to compute real calendar
  // dates is asking for mistakes.
  const handleWeeklyReviewPlanWithFernAction = (parsed) => {
    const mealsToAdd = Array.isArray(parsed?.add_meals) ? parsed.add_meals : [];
    const activitiesToAdd = Array.isArray(parsed?.add_activities) ? parsed.add_activities : [];
    if (!mealsToAdd.length && !activitiesToAdd.length) return undefined;

    const dayOffsetToDateKey = (offset) => weeklyReviewDateKeys[Math.max(0, Math.min(weeklyReviewDateKeys.length - 1, Number(offset) || 0))];

    if (mealsToAdd.length) {
      let nextMealPlan = planNow || {};
      mealsToAdd.forEach((m) => {
        const dateKey = dayOffsetToDateKey(m?.day_offset);
        const title = String(m?.title || '').trim();
        if (!dateKey || !title) return;
        const dayMeals = nextMealPlan[dateKey] || [];
        nextMealPlan = { ...nextMealPlan, [dateKey]: addToSlot(dayMeals, { slot: m?.slot || 'Dinner', title, emoji: m?.emoji || '🍽️' }) };
      });
      persistFamilyMealPlan(nextMealPlan);
    }

    if (activitiesToAdd.length) {
      const newActivities = activitiesToAdd
        .map((a) => {
          const dateKey = dayOffsetToDateKey(a?.day_offset);
          const label = String(a?.label || '').trim();
          if (!dateKey || !label) return null;
          return {
            day: formatDayLabel(dateKey),
            time: a?.time || '',
            emoji: a?.emoji || '🗓️',
            label,
            dateKey,
            endTime: '',
            startTime: '',
            _origLabel: label,
          };
        })
        .filter(Boolean);
      if (newActivities.length) persistFamilyActivities([...(Array.isArray(actsNow) ? actsNow : []), ...newActivities]);
    }

    const parts = [];
    if (mealsToAdd.length) parts.push(t('family_plan_fern_added_meals', { count: mealsToAdd.length }));
    if (activitiesToAdd.length) parts.push(t('family_plan_fern_added_activities', { count: activitiesToAdd.length }));
    return parts.join(' ');
  };

  const leftover = useAiRecipeCollection({ source: 'leftover', data, pushAllFromStorage, pull, t, token: user?.token });
  const fridgeChallenge = useAiRecipeCollection({ source: 'fridge', data, pushAllFromStorage, pull, t, token: user?.token });
  const quickDinner = useAiRecipeCollection({ source: 'quick-dinner', data, pushAllFromStorage, pull, t, token: user?.token });
  const scanCircularDeals = useAiRecipeCollection({ source: 'scan_circular', data, pushAllFromStorage, pull, t, token: user?.token });
  const budgetPlanner = useAiRecipeCollection({ source: 'budget_planner', data, pushAllFromStorage, pull, t, token: user?.token });
  const semiHomemade = useAiRecipeCollection({ source: 'semi_homemade', data, pushAllFromStorage, pull, t, token: user?.token });
  const suggestedRecipes = useAiRecipeCollection({ source: 'suggested', data, pushAllFromStorage, pull, t, token: user?.token });
  // A planned meal opened from the Home week strip: shows the recipe preview in place; closing returns to Home.
  const homeMealRecipes = useAiRecipeCollection({ source: 'family_meal_plan', data, pushAllFromStorage, pull, t, token: user?.token });
  const [mealOpening, setMealOpening] = useState(false);
  const handleOpenHomeMeal = async (entry) => {
    if (!entry?.title || mealOpening) return;
    setMealOpening(true);
    try {
      const detail = await fetchMealPlanRecipeDetail({ title: entry.title, locale, token: user?.token });
      await homeMealRecipes.viewRecipe({
        id: `meal-plan-${entry.title}`,
        title: detail.title || entry.title,
        cuisine: '',
        mealType: entry.slot || 'Dinner',
        time: detail.time,
        difficulty: 'Medium',
        emoji: entry.emoji,
        description: '',
        servings: detail.servings,
        ingredients: detail.ingredients,
        instructions: detail.directions,
        image: null,
      });
    } catch (e) {
      Alert.alert(t('save_failed'), t('save_error_desc'));
    } finally {
      setMealOpening(false);
    }
  };

  useLivePull(pull);
  const [storedShop, setStoredShop] = React.useState(null);
  React.useEffect(() => { setStoredShop(null); }, [data.shopping]);
  useFocusEffect(
    useMemo(() => () => {
      setScanTick((n) => n + 1);
      // Items added or deleted on Shopping are written to storage first; read the count from there so Home is never stale.
      AsyncStorage.getItem('rv4_master_shop').then((v) => {
        try { const a = JSON.parse(v || '[]'); if (Array.isArray(a)) setStoredShop(a); } catch (e) { /* ignore */ }
      }).catch(() => {});
    }, [pull])
  );

  useEffect(() => {
    AsyncStorage.getItem(FRIDGE_CHALLENGE_LAST_PLAYED_KEY).then((lastPlayed) => {
      setHasPlayedFridgeChallengeToday(lastPlayed === todayKey());
    });
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(DISMISSED_SUGGESTIONS_KEY).then((raw) => {
      try {
        const parsed = JSON.parse(raw || '[]');
        if (Array.isArray(parsed)) setDismissedSuggestionIds(parsed);
      } catch { }
    });
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(LOYALTY_CARD_KEY).then((raw) => {
      try {
        const parsed = JSON.parse(raw || 'null');
        if (parsed) setLinkedLoyaltyCard(parsed);
      } catch { }
    });
  }, []);

  useEffect(() => {
    fetchQuickSuggestions({ locale }).then(setQuickSuggestions).catch(() => { });
  }, [locale]);

  const { isListening, isProcessing, start, stop } = useContinuousMic({
    locale: locale,
    token: user?.token,
    onTranscript: async (text) => {
      setLastTranscript(text);
      try {
        // The family_hub endpoint only ever took a single `message` string
        // (no messages array like useFernVoice/ChatSheetModal use), so a
        // follow-up such as "what about tomorrow?" had nothing to refer
        // back to. Folding the last few turns into the message text keeps
        // the request shape (message/context/userId/locale) unchanged
        // while giving the model something to work with.
        const transcript = voiceHistory
          .map((turn) => `${turn.role === 'user' ? 'You' : 'Fern'}: ${turn.content}`)
          .join('\n');
        const message = transcript ? `${transcript}\nYou: ${text}` : text;

        const res = await fetch('https://app.clickpickandcook.com/.netlify/functions/ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'FernApp/1.0 (myaifern.com)',
          },
          body: JSON.stringify({ message, context: 'family_hub', userId: user?.id, token: user?.token, locale }),
        });
        const d = await res.json();
        const reply = d.reply || '';
        setFernReply(reply);
        setVoiceHistory((prev) => [...prev, { role: 'user', content: text }, { role: 'assistant', content: reply }].slice(-8));
      } catch { }
    },
    onError: (e) => console.warn('Mic error:', e),
  });

  // Build a rolling 7-day window starting from today.
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const key = dateKey(d);
    const dayMeals = {};
    const dayMealEmojis = {};
    const dayMealList = [];

    // Extract meals from mealPlan
    const planDay = planNow?.[key] || [];
    planDay.forEach(m => {
      if (m.slot) {
        const slotKey = normalizeSlot(m);
        dayMeals[slotKey] = m.title;
        dayMealEmojis[slotKey] = sanitizeEmoji(m.emoji);
        dayMealList.push({ slot: slotKey, title: m.title, emoji: sanitizeEmoji(m.emoji) });
      }
    });

    // Activities for this day
    const dayActivities = (actsNow || []).filter(a => a.dateKey === key);

    return {
      key,
      day: t('day_' + d.getDay()),
      date: d.getDate(),
      isToday: key === dateKey(today),
      meals: dayMeals,
      mealEmojis: dayMealEmojis,
      mealList: dayMealList,
      activities: dayActivities,
    };
  });

  const totalDinners = weekDays.filter(d => d.meals.dinner).length;
  const shoppingCount = (data.shopping || []).length;
  const recipesCount = (data.recipes || []).length;
  const booksCount = (data.books || []).length;
  const walletCoupons = normalizeCoupons(data.walletCoupons);
  const couponsCount = walletCouponsLocal.length;
  const followersCount = (data.followers || []).length;
  const rawStores =
    data.userStores ||
    data.user_stores ||
    data.stores ||
    data.userProfile?.user_stores ||
    [];
  const userStores = Array.isArray(rawStores)
    ? rawStores
    : Array.isArray(Object.values(rawStores))
      ? Object.values(rawStores)
      : [];

  const splitStoresSavedRef = useRef(false);
  useEffect(() => {
    const { stores: split, changed } = splitCombinedStores(userStores);
    setUserStoresLocal(split);
    if (!changed || splitStoresSavedRef.current) return;
    splitStoresSavedRef.current = true;
    (async () => {
      try {
        await AsyncStorage.setItem('cpc_user_stores', JSON.stringify(split));
        const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
        await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, userStores: split }));
        await pushAllFromStorage();
      } catch (e) { console.log('[stores-sync] split combined stores failed', e?.message || e); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userStores]);

  useEffect(() => {
    setWalletCouponsLocal(walletCoupons);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.walletCoupons]);

  // A scan added its store (or that was undone): show it here and send it to the server.
  useEffect(() => subscribeStoresChanged((next) => {
    setUserStoresLocal(next);
    pushAllFromStorage().then(() => pull()).catch((e) => console.log('[stores-sync] scanned store sync failed', e?.message || e));
  }), [pushAllFromStorage, pull]);

  const handleDeleteStore = async (indexToDelete) => {
    const nextStores = userStoresLocal.filter((_, index) => index !== indexToDelete);
    setUserStoresLocal(nextStores);

    try {
      await AsyncStorage.setItem('cpc_user_stores', JSON.stringify(nextStores));

      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({
        ...cache,
        userStores: nextStores,
      }));

      console.log('[stores-sync] deleted store', {
        index: indexToDelete,
        remainingCount: nextStores.length,
      });

      await pushAllFromStorage();
      await pull();
      console.log('[stores-sync] backend sync complete after delete');
    } catch (e) {
      console.log('[stores-sync] failed to delete/sync store', e?.message || e);
    }
  };

  // New Home: ask before removing (the ✕ is small and easy to hit by accident).
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        // A store cleared earlier (its Clear button is gone once the circular is empty) forgets its scanned pages here.
        for (const st0 of userStoresLocal) { if (await isStoreCleared(st0?.name)) await resetStorePages(st0?.name); }
        const st = await loadScanStats(); if (live) setScanStatsState(st);
      } catch (e) { /* ignore */ }
      // Simple Home: re-read the tap counts, the store you arrived at (last 3 hours) and this week's sale items on the phone.
      const counts = {};
      try {
        const taps = JSON.parse((await AsyncStorage.getItem('fern_store_taps')) || '{}');
        if (live && taps && typeof taps === 'object') setStoreTaps(taps);
        const trip = JSON.parse((await AsyncStorage.getItem('fern_trip_started')) || 'null');
        if (live) setHereStore(trip && trip.store && Date.now() - Number(trip.at || 0) < 3 * 3600 * 1000 ? trip.store : null);
        const deals = await loadWeekDeals();
        for (const st0 of userStoresLocal) {
          const k = chainKey(st0?.name);
          if (k && !(await isStoreCleared(st0?.name))) counts[k] = Math.max(counts[k] || 0, dealsForStore(deals, st0?.name).length);
        }
      } catch (e) { /* ignore */ }
      if (!user?.token || !userStoresLocal.length) { if (live) setCircularCounts(counts); return; }
      try {
        // One look per area (first 3 ZIP digits): a store in another town has its own ad.
        const firstZip = Object.values(zipsByStoreName(userStoresLocal))[0] || '';
        const areas = new Map();
        for (const st0 of userStoresLocal) {
          const z = zipFromAddress(st0?.address) || firstZip;
          const a = areas.get(z.slice(0, 3)) || { zip: z, stores: [] };
          a.stores.push(st0);
          areas.set(z.slice(0, 3), a);
        }
        const found = new Set();
        for (const a of [...areas.values()].slice(0, 4)) {
          const list = await fetchCircularStores({ token: user.token, zip: a.zip });
          for (const st0 of a.stores) {
            const k = chainKey(st0?.name);
            const x = k && list.find((l) => sameBrand(l.store, st0.name));
            if (!x || (await isStoreCleared(st0.name))) continue;
            counts[k] = Math.max(counts[k] || 0, Number(x.itemCount) || 0);
            found.add(k);
          }
        }
        if (live) setSharedChains(found);
      } catch (e) { /* offline: no badges */ }
      if (live) setCircularCounts(counts);
    })();
    return () => { live = false; };
  }, [user?.token, userStoresLocal.length, scanTick]);

  const confirmDeleteStore = (index) => {
    const store = userStoresLocal[index];
    if (!store) return;
    Alert.alert(t('store_remove_title'), t('store_remove_body', { store: store.name || t('store_fallback_label') }), [
      { text: t('cancel_btn'), style: 'cancel' },
      { text: t('store_remove_btn'), style: 'destructive', onPress: () => handleDeleteStore(index) },
    ]);
  };

  // Standing in the store? Save exactly where you are as that store's location, so arrival alerts fire.
  // (Address-based lookups can land blocks or miles away from the real front door.)
  const handleFixStoreLocation = (index) => {
    const store = userStoresLocal[index];
    if (!store) return;
    Alert.alert(t('store_here_title'), t('store_here_body', { store: store.name || '' }), [
      { text: t('cancel_btn'), style: 'cancel' },
      {
        text: t('store_here_btn'),
        onPress: async () => {
          try {
            const perm = await Location.requestForegroundPermissionsAsync();
            if (perm.status !== 'granted') { await turnOnLocationWithHelp(t); return; }
            const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
            const nextStores = userStoresLocal.map((s, i) => (i === index ? { ...s, lat: pos.coords.latitude, lng: pos.coords.longitude } : s));
            setUserStoresLocal(nextStores);
            await AsyncStorage.setItem('cpc_user_stores', JSON.stringify(nextStores));
            const cache = JSON.parse((await AsyncStorage.getItem('fern_sync_cache')) || '{}');
            await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, userStores: nextStores }));
            await pushAllFromStorage();
            await pull();
            // You are standing in it right now: send the arrival notification straight away so you can see it works.
            try {
              const fixed = nextStores[index];
              if (await claimArrival(storeKey(fixed))) await notifyArrival(fixed.name);
            } catch (e) { /* the notification is a bonus */ }
            Alert.alert(t('store_here_done', { store: store.name || '' }));
          } catch (e) {
            console.log('[stores] could not save store location', e?.message || e);
            Alert.alert(t('store_here_fail'));
          }
        },
      },
    ]);
  };

  const resetAddStoreForm = () => {
    setStoreNameInput('');
    setZipCodeInput('');
    setFoundStoreCandidate(null);
    setIsFindingStore(false);
    setIsSavingStore(false);
    findReqRef.current += 1; // a lookup still running from before is ignored
  };

  const openAddStoreModal = () => {
    resetAddStoreForm();
    setIsAddStoreModalOpen(true);
    // Fill in the ZIP: where the phone is, else the first saved store's.
    const req = findReqRef.current;
    scanZip().then((z) => { if (z && req === findReqRef.current) setZipCodeInput((v) => v || z); }).catch(() => {});
  };

  const closeAddStoreModal = () => {
    setIsAddStoreModalOpen(false);
    resetAddStoreForm();
  };

  // Store name and ZIP are checked on the phone: junk never reaches the lookup or the saved list.
  const cleanStoreName = (v) => String(v || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const findReqRef = useRef(0);
  const savingStoreRef = useRef(false);

  // Looks the store up and returns the found store (or null); also shows it in the sheet.
  const runStoreLookup = async () => {
    Keyboard.dismiss();
    const trimmedName = cleanStoreName(storeNameInput);
    const trimmedZip = zipCodeInput.trim();

    if (!trimmedName) {
      Alert.alert(t('dish_required'), t('store_name_req'));
      return null;
    }
    if (!/^\d{5}$/.test(trimmedZip)) {
      Alert.alert(t('dish_required'), t('zip_code_req'));
      return null;
    }

    const reqId = ++findReqRef.current;
    setIsFindingStore(true);
    setFoundStoreCandidate(null);

    try {
      const location = await findStoreLocationByZip(trimmedName, trimmedZip, user?.token);
      if (reqId !== findReqRef.current) return null; // the sheet was closed or a newer lookup started

      if (!location) {
        Alert.alert(t('not_found'), t('no_loc_found'));
        return null;
      }

      const candidate = {
        name: trimmedName,
        address: location.address,
        lat: location.lat,
        lng: location.lng,
        source: location.source,
      };
      setFoundStoreCandidate(candidate);
      return candidate;
    } catch (e) {
      if (reqId !== findReqRef.current) return null;
      console.log('[stores-sync] failed to find store', e?.message || e);
      Alert.alert(t('lookup_failed'), t('lookup_failed_desc'));
      return null;
    } finally {
      if (reqId === findReqRef.current) setIsFindingStore(false);
    }
  };

  const handleFindStore = () => { runStoreLookup(); };

  const handleAddStore = async () => {
    if (savingStoreRef.current || isFindingStore) return;
    // "Add this store" before "Find" just finds it first.
    const candidate = foundStoreCandidate || (await runStoreLookup());
    if (!candidate) return;
    const storeName = candidate.name;

    const w = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/)[0] || '';
    const addrOf = (a) => String(a || '').trim().toLowerCase();
    const metersBetween = (s) => {
      const la = Number(s?.lat), lo = Number(s?.lng ?? s?.lon), cl = Number(candidate.lat), cn = Number(candidate.lng);
      if (![la, lo, cl, cn].every(Number.isFinite)) return null;
      const dy = (la - cl) * 111000, dx = (lo - cn) * 111000 * Math.cos((cl * Math.PI) / 180);
      return Math.sqrt(dx * dx + dy * dy);
    };
    // Exact same store: same name and address, or the same first word within ~150 m ("Lowes Foods" vs "Lowe's").
    const exists = userStoresLocal.some((s) => {
      if (String(s?.name || '').trim().toLowerCase() === storeName.toLowerCase() && addrOf(s?.address) === addrOf(candidate.address)) return true;
      const d = metersBetween(s);
      return d !== null && w(s?.name) === w(storeName) && d < 150;
    });
    if (exists) {
      Alert.alert(t('already_added'), t('already_added_desc'));
      return;
    }

    // Probably a different place, but close enough to ask: same first word within ~2 km, or the very same address.
    const similar = userStoresLocal.find((s) => {
      const d = metersBetween(s);
      const sameWord = w(s?.name) === w(storeName);
      return (sameWord && d !== null && d < 2000) || (!!addrOf(candidate.address) && addrOf(s?.address) === addrOf(candidate.address));
    });
    if (similar) {
      const confirmed = await new Promise((resolve) => {
        Alert.alert(
          t('store_similar_title'),
          t('store_similar_desc', {
            saved: similar.name || '',
            savedAddress: similar.address || '',
            found: storeName,
            foundAddress: candidate.address || '',
          }),
          [
            { text: t('cancel_btn'), style: 'cancel', onPress: () => resolve(false) },
            { text: t('store_add_anyway'), onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) }
        );
      });
      if (!confirmed) return;
    }

    // The same chain in another town gets the town in its name, so its circular is kept apart.
    const place = placeInStores(userStoresLocal, storeName, candidate, zipFromAddress(candidate.address) || zipCodeInput.trim(), '');
    const nextStores = [
      ...userStoresLocal,
      { lat: candidate.lat, lng: candidate.lng, name: place.name || storeName, address: candidate.address },
    ];

    savingStoreRef.current = true;
    setIsSavingStore(true);
    setUserStoresLocal(nextStores);

    try {
      await AsyncStorage.setItem('cpc_user_stores', JSON.stringify(nextStores));
      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, userStores: nextStores }));
      // Saved on the phone: close the sheet now and send it to the server in the background
      // (a slow connection used to keep "Saving…" up for up to a minute).
      closeAddStoreModal();
      pushAllFromStorage().then(() => pull()).catch((e) => console.log('[stores-sync] background sync failed', e?.message || e));
    } catch (e) {
      console.log('[stores-sync] failed to add store', e?.message || e);
      Alert.alert(t('sync_error'), t('sync_error_desc'));
    } finally {
      savingStoreRef.current = false;
      setIsSavingStore(false);
    }
  };

  const resetWineModal = () => {
    setWineDishInput('');
    setWineSummary('');
    setWinePairings([]);
    setIsWineSearching(false);
    setSelectedWinePairing(null);
  };

  const openWineModal = () => {
    resetWineModal();
    setIsWineModalOpen(true);
  };

  const openAlexaModal = () => {
    setIsAlexaModalOpen(true);
  };

  const openCharcuterieModal = () => {
    setCharcuterieResult(null);
    setIsDietaryMenuOpen(false);
    setIsCharcuterieModalOpen(true);
  };

  const closeAlexaModal = () => {
    setIsAlexaModalOpen(false);
  };

  const closeCharcuterieModal = () => {
    setIsDietaryMenuOpen(false);
    setIsCharcuterieModalOpen(false);
  };

  const handleBuildCharcuterieBoard = async () => {
    const peopleCount = Math.max(1, Number.parseInt(charcuteriePeople, 10) || 1);
    const budgetValue = Math.max(1, Number.parseInt(charcuterieBudget, 10) || 1);

    setIsCharcuterieBuilding(true);

    try {
      const result = await fetchCharcuterieBoard({
        occasion: charcuterieOccasion,
        boardType: charcuterieBoardStyle,
        people: peopleCount,
        budget: budgetValue,
        dietary: charcuterieDietary,
        locale: locale,
        token: user?.token,
      });

      console.log('[charcuterie] request payload', result.payload);
      console.log('[charcuterie] response', result.responseJson);
      setCharcuterieResult(result.board);
      setIsDietaryMenuOpen(false);
    } catch (e) {
      console.log('[charcuterie] build failed', e?.message || e);
      Alert.alert(t('build_failed'), t('build_failed_desc'));
    } finally {
      setIsCharcuterieBuilding(false);
    }
  };

  const handleBuildAnotherCharcuterieBoard = () => {
    setCharcuterieResult(null);
  };

  const flattenCharcuterieShoppingItems = (board) => {
    if (!board || !Array.isArray(board.shoppingList)) return [];

    return board.shoppingList.flatMap((group) => {
      const category = String(group?.category || 'Board').trim();
      if (!Array.isArray(group?.items)) return [];
      return group.items
        .map((item) => String(item || '').trim())
        .filter(Boolean)
        .map((item) => ({
          item,
          category,
        }));
    });
  };

  const addCharcuterieItemsToShoppingList = async (itemsToAdd, successMessage) => {
    if (!itemsToAdd.length) {
      Alert.alert(t('no_items'), t('no_items_desc'));
      return;
    }

    const existingItems = Array.isArray(data.shopping) ? data.shopping : [];
    const existingSignatures = new Set(
      existingItems.map((entry) => `${String(entry?.text || '').trim().toLowerCase()}|${String(entry?.recipe || '').trim().toLowerCase()}`)
    );

    const additions = itemsToAdd
      .filter(({ item, category }) => {
        const signature = `${item.toLowerCase()}|charcuterie board (${category.toLowerCase()})`;
        return !existingSignatures.has(signature);
      })
      .map(({ item, category }, index) => ({
        id: `charcuterie-${Date.now()}-${index}`,
        text: item,
        recipe: `CHARCUTERIE BOARD (${category.toUpperCase()})`,
        checked: false,
      }));

    if (!additions.length) {
      Alert.alert(t('already_added'), t('charcuterie_items_already_added_desc'));
      return;
    }

    const nextShopping = [...existingItems, ...additions];

    setIsAddingCharcuterieToList(true);

    try {
      await AsyncStorage.setItem('rv4_master_shop', JSON.stringify(nextShopping));

      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({
        ...cache,
        shopping: nextShopping,
      }));

      await pushAllFromStorage();
      await pull();
      Alert.alert(t('added_title'), successMessage || t('items_added_success'));
    } catch (e) {
      console.log('[charcuterie] failed to add shopping items', e?.message || e);
      Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
    } finally {
      setIsAddingCharcuterieToList(false);
    }
  };

  const handleAddSingleCharcuterieItem = async (item, category) => {
    const trimmedItem = String(item || '').trim();
    const trimmedCategory = String(category || 'Board').trim();
    if (!trimmedItem) return;

    await addCharcuterieItemsToShoppingList(
      [{ item: trimmedItem, category: trimmedCategory }],
      `${trimmedItem} was added to your shopping list.`
    );
  };

  const handleAddAllCharcuterieItems = async () => {
    const items = flattenCharcuterieShoppingItems(charcuterieResult);
    await addCharcuterieItemsToShoppingList(items, 'Charcuterie shopping list was added to your shopping list.');
  };

  const handleSaveCharcuterieBoard = async () => {
    if (!charcuterieResult) return;

    setIsSavingCharcuterieBoard(true);

    try {
      const existingBoards = JSON.parse(await AsyncStorage.getItem('fern_saved_charcuterie_boards') || '[]');
      const nextBoards = [
        {
          id: `charcuterie-board-${Date.now()}`,
          createdAt: new Date().toISOString(),
          board: charcuterieResult,
        },
        ...(Array.isArray(existingBoards) ? existingBoards : []),
      ];

      await AsyncStorage.setItem('fern_saved_charcuterie_boards', JSON.stringify(nextBoards));
      Alert.alert(t('saved_title'), t('board_saved_success'));
    } catch (e) {
      console.log('[charcuterie] failed to save board', e?.message || e);
      Alert.alert(t('save_failed'), t('save_failed_desc'));
    } finally {
      setIsSavingCharcuterieBoard(false);
    }
  };

  const handleAskFernCharcuterie = () => {
    closeCharcuterieModal();
    if (!isListening) {
      start();
    }
  };

  const resetSemiHomemadeModal = () => {
    setSemiHomemadeSelectedShortcuts([]);
    setSemiHomemadeCustomItems([]);
    setSemiHomemadeCustomItemInput('');
    setSemiHomemadeVibeInput('');
    setSemiHomemadeServings(4);
    setIsSemiHomemadeDesigning(false);
    setSemiHomemadeResult(null);
    setIsSemiHomemadeRecipeSaved(false);
  };

  const openSemiHomemadeModal = () => {
    resetSemiHomemadeModal();
    setIsSemiHomemadeOpen(true);
  };

  const closeSemiHomemadeModal = () => {
    setIsSemiHomemadeOpen(false);
    resetSemiHomemadeModal();
  };

  const toggleSemiHomemadeShortcut = (value) => {
    setSemiHomemadeSelectedShortcuts((current) => (
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    ));
  };

  const addSemiHomemadeCustomItem = () => {
    const trimmed = semiHomemadeCustomItemInput.trim();
    if (!trimmed) return;

    setSemiHomemadeCustomItems((current) => (
      current.includes(trimmed) ? current : [...current, trimmed]
    ));
    setSemiHomemadeCustomItemInput('');
  };

  const removeSemiHomemadeCustomItem = (item) => {
    setSemiHomemadeCustomItems((current) => current.filter((entry) => entry !== item));
  };

  const handleDesignSemiHomemadeRecipe = async () => {
    const items = [...semiHomemadeSelectedShortcuts, ...semiHomemadeCustomItems];
    if (!items.length) {
      Alert.alert(t('dish_required'), t('semi_homemade_pick_one_hint'));
      return;
    }

    setIsSemiHomemadeDesigning(true);
    setSemiHomemadeResult(null);
    setIsSemiHomemadeRecipeSaved(false);

    try {
      const result = await fetchSemiHomemadeRecipe({
        userId: user?.id,
        items,
        vibe: semiHomemadeVibeInput.trim(),
        servings: semiHomemadeServings,
        locale,
        token: user?.token,
      });

      console.log('[semi-homemade] request payload', result.payload);
      console.log('[semi-homemade] response', result.responseJson);

      const image = await fetchRecipeImage(`${result.recipe.title} food`.trim(), user?.token);
      setSemiHomemadeResult({ ...result.recipe, image });
    } catch (e) {
      console.log('[semi-homemade] design failed', e?.message || e);
      Alert.alert(t('search_failed'), t('semi_homemade_load_failed'));
    } finally {
      setIsSemiHomemadeDesigning(false);
    }
  };

  const handleTryAgainSemiHomemade = () => {
    setSemiHomemadeResult(null);
    setIsSemiHomemadeRecipeSaved(false);
  };

  const handleSaveSemiHomemadeRecipe = async () => {
    if (!semiHomemadeResult || isSemiHomemadeRecipeSaved) return;

    setIsSavingSemiHomemadeRecipe(true);
    try {
      await semiHomemade.saveToLibrary({
        id: `semi-homemade-${Date.now()}`,
        title: semiHomemadeResult.title,
        emoji: semiHomemadeResult.emoji,
        category: semiHomemadeVibeInput.trim() || 'Semi-Homemade',
        meal: 'Dinner',
        time: semiHomemadeResult.time,
        difficulty: semiHomemadeResult.difficulty,
        description: semiHomemadeResult.tagline,
        ingredients: semiHomemadeResult.ingredients,
        methodSteps: semiHomemadeResult.instructions,
        image: semiHomemadeResult.image,
      });
      setIsSemiHomemadeRecipeSaved(true);
    } catch (e) {
      console.log('[semi-homemade] save failed', e?.message || e);
      Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
    } finally {
      setIsSavingSemiHomemadeRecipe(false);
    }
  };

  const handleAddSemiHomemadeToList = () => {
    if (!semiHomemadeResult) return;

    const ingredients = semiHomemadeResult.shoppingList.length
      ? semiHomemadeResult.shoppingList
      : semiHomemadeResult.ingredients;

    semiHomemade.addIngredientsToShoppingList({
      id: `semi-homemade-${Date.now()}`,
      title: semiHomemadeResult.title,
      ingredients,
    });
  };

  const handleAskFernSemiHomemade = () => {
    closeSemiHomemadeModal();
    if (!isListening) {
      start();
    }
  };

  const loadStoreLoyaltyCards = async () => {
    setIsLoadingStoreLoyaltyCards(true);
    try {
      const cards = await fetchLinkedStoreCards({ token: user?.token });
      setStoreLoyaltyCards(cards);
    } catch (e) {
      console.log('[loyalty] failed to load store cards', e?.message || e);
    } finally {
      setIsLoadingStoreLoyaltyCards(false);
    }
  };

  const openLoyaltyModal = () => {
    setLoyaltyPhoneInput('');
    setLoyaltyCardError('');
    setStoreCardNameInput('');
    setStoreCardNumberInput('');
    setIsLoyaltyModalOpen(true);
    loadStoreLoyaltyCards();
  };

  const closeLoyaltyModal = () => {
    setIsLoyaltyModalOpen(false);
    setLoyaltyCardError('');
  };

  const handleRelinkLoyaltyCard = () => {
    setLinkedLoyaltyCard(null);
    setLoyaltyPhoneInput('');
    setLoyaltyCardError('');
  };

  const handleLinkLoyaltyCard = async () => {
    if (!loyaltyPhoneInput.trim()) {
      setLoyaltyCardError(t('loyalty_modal_phone_required'));
      return;
    }

    setIsLinkingLoyaltyCard(true);
    setLoyaltyCardError('');
    try {
      const result = await matchLoyaltyCard({ phone: loyaltyPhoneInput });
      const record = { ...result, linkedAt: Date.now() };
      setLinkedLoyaltyCard(record);
      await AsyncStorage.setItem(LOYALTY_CARD_KEY, JSON.stringify(record));
    } catch (e) {
      setLoyaltyCardError(t('loyalty_modal_link_error'));
    } finally {
      setIsLinkingLoyaltyCard(false);
    }
  };

  const handleAddStoreCard = async () => {
    if (!storeCardNameInput.trim() || !storeCardNumberInput.trim()) {
      Alert.alert(t('loyalty_store_cards_title'), t('loyalty_store_card_name_required'));
      return;
    }

    setIsAddingStoreCard(true);
    try {
      const cards = await linkStoreCard({
        token: user?.token,
        storeName: storeCardNameInput,
        cardNumber: storeCardNumberInput,
      });
      setStoreLoyaltyCards(cards);
      setStoreCardNameInput('');
      setStoreCardNumberInput('');
    } catch (e) {
      console.log('[loyalty] failed to link store card', e?.message || e);
      Alert.alert(t('save_failed'), t('save_error_desc'));
    } finally {
      setIsAddingStoreCard(false);
    }
  };

  const handleRemoveStoreCard = async (storeName) => {
    setRemovingStoreCardName(storeName);
    try {
      const cards = await unlinkStoreCard({ token: user?.token, storeName });
      setStoreLoyaltyCards(cards);
    } catch (e) {
      console.log('[loyalty] failed to unlink store card', e?.message || e);
      Alert.alert(t('save_failed'), t('save_error_desc'));
    } finally {
      setRemovingStoreCardName(null);
    }
  };

  const resetLeftoverMagicModal = () => {
    setLeftoverIngredientsInput('');
    setIsLeftoverSearching(false);
    setLeftoverPhoto(null);
    leftover.reset();
  };

  // Only one <Modal> can be reliably presented at a time, so the results list modal is
  // hidden (not closed — its state stays intact) while the recipe detail modal is open.
  const closeLeftoverRecipeDetail = () => {
    leftover.setSelectedRecipe(null);
    setIsLeftoverMagicOpen(true);
  };

  const openLeftoverMagicModal = () => {
    resetLeftoverMagicModal();
    setIsLeftoverMagicOpen(true);
  };

  const closeLeftoverMagicModal = () => {
    setIsLeftoverMagicOpen(false);
    resetLeftoverMagicModal();
  };

  const handleAskFernLeftover = () => {
    closeLeftoverMagicModal();
    if (!isListening) {
      start();
    }
  };

  const handleSearchLeftoverRecipes = async () => {
    const input = leftoverIngredientsInput.trim();
    if (!input && !leftoverPhoto) {
      Alert.alert(t('dish_required'), t('leftover_ingredients_required_desc'));
      return;
    }

    setIsLeftoverSearching(true);
    leftover.setRecipes([]);

    try {
      const result = await fetchLeftoverRecipes({
        ingredients: input,
        photos: leftoverPhoto ? [leftoverPhoto] : [],
        locale,
        token: user?.token,
      });

      console.log('[leftover-magic] request payload', result.payload);
      console.log('[leftover-magic] response', result.responseJson);

      leftover.setRecipes(result.recipes);

      if (!result.recipes.length) {
        Alert.alert(t('no_results'), t('leftover_no_results_desc'));
      }
    } catch (e) {
      console.log('[leftover-magic] search failed', e?.message || e);
      Alert.alert(t('search_failed'), t('leftover_search_failed_desc'));
    } finally {
      setIsLeftoverSearching(false);
    }
  };

  const handleViewLeftoverRecipe = (recipe) => {
    leftover.viewRecipe(recipe, { onOpenDetail: () => setIsLeftoverMagicOpen(false) });
  };

  const pickLeftoverPhoto = async (fromCamera) => {
    const result = fromCamera ? await pickPhotoFromCamera() : await pickPhotoFromLibrary();
    if (result.permissionDenied) {
      Alert.alert(t('permission_needed_title'), t('photo_permission_denied_desc'));
      return;
    }
    if (!result.photo) return;
    setLeftoverPhoto(result.photo);
  };

  const resetFridgeChallengeModal = () => {
    setFridgeChallengeStep('intro');
    setFridgeChallengeIngredientsInput('');
    setFridgeChallengePhotos([null, null, null]);
    setIsFridgeChallengeSearching(false);
    fridgeChallenge.reset();
  };

  const closeFridgeChallengeRecipeDetail = () => {
    fridgeChallenge.setSelectedRecipe(null);
    setIsFridgeChallengeOpen(true);
  };

  const openFridgeChallengeModal = () => {
    resetFridgeChallengeModal();
    setIsFridgeChallengeOpen(true);
  };

  const closeFridgeChallengeModal = () => {
    setIsFridgeChallengeOpen(false);
    resetFridgeChallengeModal();
    const back = toolReturnRef.current;
    toolReturnRef.current = null;
    if (back) navigation.navigate(back);
  };

  const handleAskFernFridgeChallenge = () => {
    closeFridgeChallengeModal();
    if (!isListening) {
      start();
    }
  };

  const pickFridgeChallengePhoto = async (slotIndex, fromCamera) => {
    const result = fromCamera ? await pickPhotoFromCamera() : await pickPhotoFromLibrary();
    if (result.permissionDenied) {
      Alert.alert(t('permission_needed_title'), t('photo_permission_denied_desc'));
      return;
    }
    if (!result.photo) return;

    setFridgeChallengePhotos((current) => {
      const next = [...current];
      next[slotIndex] = result.photo;
      return next;
    });
  };

  const goToFridgeChallengePhotos = () => {
    setFridgeChallengeStep('photos');
  };

  const resetScanCircularModal = () => {
    setScanCircularStep('select');
    setScanCircularPhoto(null);
    setScanCircularResult(null);
    setScanCircularSelectedItem(null);
    setScanCircularDealIdeas([]);
    setIsLoadingScanCircularIdeas(false);
  };

  const openScanCircularModal = () => {
    resetScanCircularModal();
    setIsScanCircularOpen(true);
  };

  // New Home's "Scan a flyer": Pro Max starts the Personal Shopper agent (scan the flyer,
  // then Fern plans dinners around the sales, fills the week and builds the list) -- the same
  // flow the store-arrival notification opens. Other plans keep the plain flyer scan.
  // Scan a flyer right here: pick a photo, show Fern "reading" it for at least 3 seconds, say what was found,
  // then land on the Shopping page with the sales list.
  const [flyerScan, setFlyerScan] = useState(null); // null | { phase: 'working' } | { phase: 'done', count, store }
  // Seconds since the "reading your flyer" overlay started (same m:ss timer as the Shopping scan box).
  const [flyerSecs, setFlyerSecs] = useState(0);
  const flyerReading = Boolean(flyerScan) && !['already', 'looking', 'done'].includes(flyerScan?.phase);
  useEffect(() => {
    if (!flyerReading) { setFlyerSecs(0); return undefined; }
    const id = setInterval(() => setFlyerSecs((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [flyerReading]);
  // Diagnostic: shows which step the flyer photo picker reached (a plain banner, not a Modal, so iOS can't drop it).
  const [flyerTrace, setFlyerTrace] = useState('');
  const runHomeFlyerScan = async (fromCamera, forStore, zip) => {
    let picked;
    setFlyerTrace('1. tapped, starting');
    try {
      const traceOpts = { quality: 0.5, maxWidth: 1800, onStage: (s) => setFlyerTrace(s) };
      picked = fromCamera ? await pickPhotoFromCamera(traceOpts) : await pickPhotoFromLibrary(traceOpts);
    } catch (e) {
      setFlyerTrace(`ERROR: ${String(e?.message || e).slice(0, 120)}`);
      // A picker that throws used to vanish silently (this runs inside a setTimeout); show why.
      console.log('[home] flyer photo picker failed', e?.message || e);
      Alert.alert(t('scan_circular_scan_failed_title'), String(e?.message || e).slice(0, 200));
      return;
    }
    if (picked.permissionDenied) {
      Alert.alert(t('permission_needed_title'), t('photo_permission_denied_desc'));
      return;
    }
    if (picked.canceled) return;
    if (!picked.photo?.base64) {
      Alert.alert(t('scan_circular_scan_failed_title'), t('scan_circular_scan_failed_desc'));
      return;
    }
    // iOS silently drops a Modal opened while the camera / photo picker is still dismissing, so the
    // "reading your flyer" pop-up never appeared. Let the picker finish closing first.
    await new Promise((r) => setTimeout(r, 600));
    setFlyerTrace('');
    setFlyerScan({ phase: 'working' });
    const started = Date.now();
    try {
      const result = await scanCircular({ userId: user?.id, base64: picked.photo.base64, mimeType: picked.photo.mimeType, token: user?.token, storeName: String(forStore?.name || '').split(/ - |#/)[0].trim(), zipCode: zip || undefined });
      const items = (result.items || []).filter((i) => i.name);
      await new Promise((r) => setTimeout(r, Math.max(0, 3000 - (Date.now() - started))));
      if (!items.length) {
        setFlyerScan(null);
        Alert.alert(t('trip_flyer_none'));
        return;
      }
      setScanTick((n) => n + 1);
      setFlyerScan({ phase: 'done', count: items.length, store: String(result.store || '').trim(), game: result.game || null, added: result.addedStore || null });
      // Longer when a store was added, so there is time to read it and tap Undo.
      await new Promise((r) => setTimeout(r, result.addedStore ? 5000 : 1800));
      setFlyerScan(null);
      navigation.navigate('Shopping', { guide: Date.now(), guideStore: String(result.store || '').trim() });
    } catch (e) {
      console.log('[home] flyer scan failed', e?.message || e);
      setFlyerScan(null);
      Alert.alert(t('scan_circular_scan_failed_title'), t('scan_circular_scan_failed_desc'));
    }
  };

  const flyerSkipRef = useRef(false);
  const askFlyerPhoto = (store, zip) => {
    Alert.alert(t('trip_flyer_title'), undefined, [
      { text: t('trip_flyer_camera'), onPress: () => { setFlyerTrace('0. camera button pressed'); runHomeFlyerScan(true, store, zip); } },
      { text: t('trip_flyer_library'), onPress: () => { setFlyerTrace('0. photos button pressed'); runHomeFlyerScan(false, store, zip); } },
      // No flyer is fine: the store's list and trip still open, just without the sale items.
      { text: store?.name ? t('flyer_skip_shop') : t('cancel_btn'), style: 'cancel', onPress: () => {
        if (store?.name) navigation.navigate('Shopping', { guide: Date.now(), guideStore: String(store.name).split(/ - |#/)[0].trim() });
      } },
    ]);
  };

  // Other shoppers may have scanned ads in this town already: offer those stores first, one tap adds the store and
  // opens its ad. Nothing there (or the check is slow): straight to the photo.
  const offerSharedOrScan = async (zip) => {
    let list = [];
    if (zip && user?.token) {
      list = (await Promise.race([
        fetchCircularStores({ token: user.token, zip }).catch(() => []),
        new Promise((r) => setTimeout(() => r([]), 5000)),
      ])).filter((x) => Number(x.itemCount) >= 3 && !userStoresLocal.some((s) => sameBrand(s?.name, x.store) && (zipFromAddress(s?.address) || zip).slice(0, 3) === zip.slice(0, 3))).slice(0, 6);
    }
    if (!list.length) { askFlyerPhoto(null, zip); return; }
    Alert.alert(t('shared_near_title'), t('shared_near_body'), [
      ...list.map((x) => ({ text: x.store, onPress: async () => {
        setFlyerScan({ phase: 'looking', store: x.store });
        const r = await resolveScannedStore({ name: x.store, zip, token: user?.token, itemCount: Number(x.itemCount) }).catch(() => null);
        setFlyerScan(null);
        chooseFlyerStore(r?.store || { name: x.store, address: zip });
      } })),
      { text: t('shared_near_scan'), onPress: () => setTimeout(() => askFlyerPhoto(null, zip), 400) },
      { text: t('cancel_btn'), style: 'cancel' },
    ]);
  };

  // Scan an ad without picking a store: Fern reads the store's name off it and adds the store. The ZIP says which
  // town's store it is; it is only asked for when the phone can't tell (no location allowed, no store saved).
  const scanNewStore = async () => {
    // Never asked about location yet: this is the moment it helps most (it saves typing a ZIP), so ask now.
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.status === 'undetermined') {
        await Location.requestForegroundPermissionsAsync();
        emitLocationChanged(await getLocationSetupStatus());
        await new Promise((r) => setTimeout(r, 400));
      }
    } catch (e) { /* carry on: the ZIP is asked for instead */ }
    const zip = await scanZip();
    if (zip || Platform.OS !== 'ios') { offerSharedOrScan(zip); return; }
    const go = (v) => setTimeout(() => offerSharedOrScan(v), 400);
    Alert.prompt(t('scan_zip_title'), t('scan_zip_sub'), [
      { text: t('scan_zip_skip'), style: 'cancel', onPress: () => go('') },
      { text: t('scan_zip_next'), onPress: (v) => { const z = String(v || '').trim(); if (/^\d{5}$/.test(z)) go(z); else setTimeout(() => Alert.alert(t('zip_code_req'), undefined, [{ text: 'OK', onPress: () => setTimeout(scanNewStore, 300) }]), 300); } },
    ], 'plain-text', '', 'number-pad');
  };

  // Scan a flyer: work out which store this is for. At a saved store (GPS) -> that store; otherwise ask which store.
  // If that store's flyer is already scanned this week, say so, wait 3 seconds, then jump to the sales on Shopping.
  const showAlreadyScanned = async (storeName, storeDeals) => {
    flyerSkipRef.current = false;
    setFlyerScan({ phase: 'already', count: storeDeals.length, store: storeName });
    // No auto-jump: the flyer may be an old one, so the shopper picks "use it" or "scan a new one".
  };

  // Tap a store: if its circular is already on file (scanned on this phone, or by any other Fern shopper) go straight
  // to it on Shopping; only ask for a photo when nobody has scanned it this week.
  const lookRunRef = useRef(0);
  const chooseFlyerStore = async (store) => {
    const shortName = String(store?.name || '').split(/ - |#/)[0].trim();
    if (shortName) {
      const key = shortName.toLowerCase();
      setStoreTaps((prev) => {
        const next = { ...prev, [key]: (prev[key] || 0) + 1 };
        AsyncStorage.setItem('fern_store_taps', JSON.stringify(next)).catch(() => {});
        return next;
      });
    }
    const goToCircular = () => { setFlyerScan(null); navigation.navigate('Shopping', { guide: Date.now(), guideStore: shortName }); };
    const deals = await loadWeekDeals();
    if (dealsForStore(deals, store?.name).length) { logGame('circular'); goToCircular(); return; }
    // The shopper cleared this store's items on purpose: don't quietly bring another shopper's scan back, ask for a photo.
    if (await isStoreCleared(store?.name)) { goToCircular(); return; }
    // Only show the "looking" overlay if the check is slow; a quick "nobody scanned it" answer used to flash it
    // (and its fade-out) behind the photo prompt.
    const run = ++lookRunRef.current;
    const lookingTimer = setTimeout(() => setFlyerScan({ phase: 'looking', store: shortName }), 800);
    let shared = [];
    try {
      shared = await fetchStoreDeals({ token: user?.token, stores: [store?.name], zips: { ...zipsByStoreName(userStoresLocal), ...zipsByStoreName([store]) } });
    } catch (e) { shared = []; }
    clearTimeout(lookingTimer);
    if (run !== lookRunRef.current) return; // the shopper tapped Skip and already went on
    const sharedDeals = sharedStoresToDeals(shared);
    if (sharedDeals.length) {
      await saveWeekDeals(sharedDeals);
      logGame('circular');
      goToCircular();
      return;
    }
    // Nobody has scanned it: open the store's Shopping page, which already asks for the photo (Take photo / Choose photo).
    goToCircular();
  };

  // Store-arrival notification tap: App.js navigates here with the store's name -> start that store's flyer scan,
  // exactly like tapping the store on Home (this week's flyer if already scanned, else the photo prompt).
  const lastArrivalScanRef = useRef(null);
  useEffect(() => {
    const at = route?.params?.scanFlyerAt;
    if (!at || lastArrivalScanRef.current === at) return;
    const stores = (userStores || []).filter((s) => s && s.name);
    if (!stores.length) return; // stores still loading; this effect re-runs when they arrive
    lastArrivalScanRef.current = at;
    const wanted = String(route?.params?.scanFlyerStore || '').trim().toLowerCase();
    const store = stores.find((s) => String(s.name).trim().toLowerCase() === wanted) || { name: route?.params?.scanFlyerStore || '' };
    navigation.setParams({ scanFlyerStore: undefined, scanFlyerAt: undefined });
    setTimeout(() => chooseFlyerStore(store), 500);
  }, [route?.params?.scanFlyerAt, userStores]);

  const handleHomeScanFlyer = async () => {
    const stores = (userStores || []).filter((s) => s && s.name);
    if (!stores.length) { askFlyerPhoto(); return; }
    let here = null;
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.granted) {
        const pos = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
          new Promise((r) => setTimeout(() => r(null), 3000)),
        ]).catch(() => null) || await Location.getLastKnownPositionAsync().catch(() => null);
        here = storeAtPosition(stores, pos?.coords);
      }
    } catch (e) { /* no location: fall through to asking */ }
    if (here) { chooseFlyerStore(here); return; }
    // Not at a saved store: go straight to the photo prompt (the stores are already listed on Home to tap; the scan reads the store's name off the flyer).
    askFlyerPhoto();
  };

  const closeScanCircularModal = () => {
    setIsScanCircularOpen(false);
    resetScanCircularModal();
  };

  const pickScanCircularPhoto = async (fromCamera) => {
    const result = fromCamera ? await pickPhotoFromCamera() : await pickPhotoFromLibrary();
    if (result.permissionDenied) {
      Alert.alert(t('permission_needed_title'), t('photo_permission_denied_desc'));
      return;
    }
    if (!result.photo) return;
    setScanCircularPhoto(result.photo);
  };

  const handleScanCircularSubmit = async () => {
    if (!scanCircularPhoto?.base64) return;

    setScanCircularStep('loading');

    try {
      const result = await scanCircular({
        userId: user?.id || '7c36273e-07b1-410c-ad1b-4c2b0295e140',
        base64: scanCircularPhoto.base64,
        mimeType: scanCircularPhoto.mimeType,
        token: user?.token,
      });
      setScanCircularResult(result);
      setScanCircularStep('results');
    } catch (e) {
      console.log('[scan-circular] scan failed', e?.message || e);
      Alert.alert(t('scan_circular_scan_failed_title'), t('scan_circular_scan_failed_desc'));
      setScanCircularStep('select');
    }
  };

  const handleScanCircularAnother = () => {
    resetScanCircularModal();
  };

  const handleScanCircularAskFern = () => {
    closeScanCircularModal();
    if (!isListening) {
      start();
    }
  };

  const loadScanCircularDealIdeas = async (item) => {
    setScanCircularDealIdeas([]);
    setIsLoadingScanCircularIdeas(true);
    try {
      const ideas = await fetchDealRecipeIdeas({ itemName: item.name, locale, token: user?.token });
      setScanCircularDealIdeas(ideas);
      ideas.forEach((idea) => {
        fetchRecipeImage(idea.title, user?.token).then((url) => {
          if (!url) return;
          setScanCircularDealIdeas((prev) => prev.map((entry) => (entry.id === idea.id ? { ...entry, image: url } : entry)));
        });
      });
    } catch (e) {
      console.log('[scan-circular] deal ideas failed', e?.message || e);
      Alert.alert(t('scan_circular_ideas_failed_title'), t('scan_circular_ideas_failed_desc'));
    } finally {
      setIsLoadingScanCircularIdeas(false);
    }
  };

  const handleScanCircularFindRecipes = (item) => {
    setScanCircularSelectedItem(item);
    setScanCircularStep('item-detail');
    loadScanCircularDealIdeas(item);
  };

  const handleScanCircularBackToDeals = () => {
    setScanCircularStep('results');
  };

  const handleAddScanCircularItemToList = async () => {
    if (!scanCircularSelectedItem) return;

    setIsAddingScanCircularItemToList(true);
    try {
      const existingItems = Array.isArray(data.shopping) ? data.shopping : [];
      const syntheticRecipe = {
        id: scanCircularSelectedItem.id,
        title: scanCircularSelectedItem.name,
        ingredients: [scanCircularSelectedItem.name],
      };
      const { addedCount, checkedCount } = await addRecipeIngredientsToShoppingList(syntheticRecipe, existingItems);

      await pushAllFromStorage();
      await pull();

      Alert.alert(t('added_title'), t('shopping_list_updated_desc', { added: addedCount, checked: checkedCount }));
    } catch (e) {
      console.log('[scan-circular] add item to list failed', e?.message || e);
      Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
    } finally {
      setIsAddingScanCircularItemToList(false);
    }
  };

  const handleRegenerateScanCircularIdeas = () => {
    if (scanCircularSelectedItem) loadScanCircularDealIdeas(scanCircularSelectedItem);
  };

  const closeScanCircularRecipeDetail = () => {
    scanCircularDeals.setSelectedRecipe(null);
    setIsScanCircularOpen(true);
  };

  const handleChooseScanCircularIdea = async (idea) => {
    if (!scanCircularSelectedItem) return;

    try {
      const fullRecipe = await fetchFullRecipeForDealIdea({
        idea,
        itemName: scanCircularSelectedItem.name,
        locale,
        token: user?.token,
      });
      scanCircularDeals.viewRecipe(fullRecipe, { onOpenDetail: () => setIsScanCircularOpen(false) });
    } catch (e) {
      console.log('[scan-circular] full recipe failed', e?.message || e);
      Alert.alert(t('scan_circular_recipe_failed_title'), t('scan_circular_recipe_failed_desc'));
    }
  };

  const resetBudgetPlannerModal = () => {
    setBudgetPlannerStep('form');
    setBudgetType('weekly');
    setBudgetInput('75');
    setBudgetPeople(4);
    setBudgetDietary('No restrictions');
    setBudgetPlan(null);
    setBudgetShoppingItems([]);
    setIsAddingBudgetItemRowOpen(false);
    setBudgetNewItemText('');
    setBudgetConfirmItems(null);
  };

  const openBudgetPlannerModal = () => {
    resetBudgetPlannerModal();
    setIsBudgetPlannerOpen(true);
  };

  const closeBudgetPlannerModal = () => {
    setIsBudgetPlannerOpen(false);
    resetBudgetPlannerModal();
  };

  const handleAskFernBudgetPlanner = () => {
    closeBudgetPlannerModal();
    if (!isListening) {
      start();
    }
  };

  const handleChangeBudgetInput = (text) => {
    setBudgetInput(text.replace(/[^0-9]/g, ''));
  };

  const handleSelectBudgetPreset = (value) => {
    setBudgetInput(String(value));
  };

  const handleSelectBudgetPeople = (value) => {
    setBudgetPeople(value);
  };

  const handleSelectBudgetDietary = (value) => {
    setBudgetDietary(value);
  };

  const handlePlanBudgetWeek = async () => {
    const amount = Number.parseInt(budgetInput, 10) || 0;
    if (amount <= 0) {
      Alert.alert(t('budget_planner_budget_required_title'), t('budget_planner_budget_required_desc'));
      return;
    }

    const weeklyBudget = budgetType === 'per_person' ? amount * budgetPeople * 7 : amount;

    setBudgetPlannerStep('loading');

    try {
      const result = await fetchBudgetMealPlan({
        weeklyBudget,
        people: budgetPeople,
        dietary: budgetDietary,
        deals: [],
        locale,
        token: user?.token,
      });

      setBudgetPlan(result);
      setBudgetShoppingItems(result.shoppingItems);
      setBudgetPlannerStep('results');

      result.dinners.forEach((dinner) => {
        fetchRecipeImage(`${dinner.title} ${dinner.cuisine} food`.trim(), user?.token).then((url) => {
          if (!url) return;
          setBudgetPlan((current) => {
            if (!current) return current;
            return {
              ...current,
              dinners: current.dinners.map((entry) => (entry.id === dinner.id ? { ...entry, image: url } : entry)),
            };
          });
        });
      });
    } catch (e) {
      console.log('[budget-planner] plan failed', e?.message || e);
      Alert.alert(t('budget_planner_failed_title'), t('budget_planner_failed_desc'));
      setBudgetPlannerStep('form');
    }
  };

  const handleSaveBudgetDinner = (dinner) => {
    budgetPlanner.handleSaveFromCard(dinner);
  };

  const handleAddBudgetDinnerToList = (dinner) => {
    budgetPlanner.addIngredientsToShoppingList(dinner);
  };

  const closeBudgetPlannerRecipeDetail = () => {
    budgetPlanner.setSelectedRecipe(null);
    setIsBudgetPlannerOpen(true);
  };

  const handleViewBudgetDinner = (dinner) => {
    budgetPlanner.viewRecipe(dinner, { onOpenDetail: () => setIsBudgetPlannerOpen(false) });
  };

  const handleToggleBudgetShoppingItem = (id) => {
    setBudgetShoppingItems((current) => current.map((item) => (item.id === id ? { ...item, haveAlready: !item.haveAlready } : item)));
  };

  const handleRemoveBudgetShoppingItem = (id) => {
    setBudgetShoppingItems((current) => current.filter((item) => item.id !== id));
  };

  const handleToggleAddBudgetItemRow = () => {
    setIsAddingBudgetItemRowOpen((current) => !current);
    setBudgetNewItemText('');
  };

  const handleConfirmAddBudgetItem = () => {
    const text = budgetNewItemText.trim();
    if (!text) return;

    setBudgetShoppingItems((current) => [
      ...current,
      { id: `budget-shop-custom-${Date.now()}`, category: 'Other', text, haveAlready: false },
    ]);
    setBudgetNewItemText('');
    setIsAddingBudgetItemRowOpen(false);
  };

  const handleReviewBudgetShoppingList = () => {
    const confirmItems = budgetShoppingItems
      .filter((item) => !item.haveAlready)
      .map((item) => ({ id: item.id, text: item.text, selected: true }));
    setBudgetConfirmItems(confirmItems);
    setBudgetPlannerStep('confirm');
  };

  const handleToggleBudgetConfirmItem = (id) => {
    setBudgetConfirmItems((current) => current.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item)));
  };

  const handleBackToBudgetResults = () => {
    setBudgetPlannerStep('results');
  };

  const handleConfirmAddBudgetItemsToShoppingList = async () => {
    const selectedTexts = (budgetConfirmItems || []).filter((item) => item.selected).map((item) => item.text);
    if (!selectedTexts.length) return;

    setIsAddingBudgetItemsToShoppingList(true);
    try {
      const existingItems = Array.isArray(data.shopping) ? data.shopping : [];
      const syntheticRecipe = { id: 'budget-plan', title: 'Budget Plan', ingredients: selectedTexts };
      const { addedCount, checkedCount } = await addRecipeIngredientsToShoppingList(syntheticRecipe, existingItems);

      await pushAllFromStorage();
      await pull();

      Alert.alert(t('added_title'), t('shopping_list_updated_desc', { added: addedCount, checked: checkedCount }));
      setBudgetPlannerStep('results');
    } catch (e) {
      console.log('[budget-planner] add to shopping list failed', e?.message || e);
      Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
    } finally {
      setIsAddingBudgetItemsToShoppingList(false);
    }
  };

  const handleNewBudgetPlan = () => {
    setBudgetPlannerStep('form');
    setBudgetPlan(null);
    setBudgetShoppingItems([]);
    setBudgetConfirmItems(null);
  };

  const handleSearchFridgeChallengeRecipes = async () => {
    const input = fridgeChallengeIngredientsInput.trim();
    const photos = fridgeChallengePhotos.filter(Boolean);

    if (!input && !photos.length) {
      Alert.alert(t('dish_required'), t('fridge_challenge_ingredients_required_desc'));
      return;
    }

    setIsFridgeChallengeSearching(true);
    fridgeChallenge.setRecipes([]);

    try {
      const result = await fetchFridgeChallengeRecipes({
        photos,
        ingredients: input,
        locale,
        token: user?.token,
      });

      console.log('[fridge-challenge] request payload', result.payload);
      console.log('[fridge-challenge] response', result.responseJson);

      fridgeChallenge.setRecipes(result.recipes);
      setFridgeChallengeStep('results');

      await AsyncStorage.setItem(FRIDGE_CHALLENGE_LAST_PLAYED_KEY, todayKey());
      setHasPlayedFridgeChallengeToday(true);

      if (!result.recipes.length) {
        Alert.alert(t('no_results'), t('fridge_challenge_no_results_desc'));
      }
    } catch (e) {
      console.log('[fridge-challenge] search failed', e?.message || e);
      Alert.alert(t('search_failed'), t('fridge_challenge_search_failed_desc'));
    } finally {
      setIsFridgeChallengeSearching(false);
    }
  };

  const handleViewFridgeChallengeRecipe = (recipe) => {
    fridgeChallenge.viewRecipe(recipe, { onOpenDetail: () => setIsFridgeChallengeOpen(false) });
  };

  const resetQuickDinnerModal = () => {
    setQuickDinnerSelectedPicks([]);
    setQuickDinnerIngredientsInput('');
    setIsQuickDinnerSearching(false);
    setQuickDinnerHasError(false);
    quickDinner.reset();
  };

  const closeQuickDinnerRecipeDetail = () => {
    quickDinner.setSelectedRecipe(null);
    setIsQuickDinnerOpen(true);
  };

  const openQuickDinnerModal = () => {
    resetQuickDinnerModal();
    setIsQuickDinnerOpen(true);
  };

  const closeQuickDinnerModal = () => {
    setIsQuickDinnerOpen(false);
    resetQuickDinnerModal();
  };

  const handleAskFernQuickDinner = () => {
    closeQuickDinnerModal();
    if (!isListening) {
      start();
    }
  };

  const toggleQuickDinnerPick = (option) => {
    setQuickDinnerSelectedPicks((current) => (
      current.includes(option) ? current.filter((item) => item !== option) : [...current, option]
    ));
  };

  const goBackToQuickDinnerSelection = () => {
    quickDinner.setRecipes([]);
    setQuickDinnerHasError(false);
  };

  const runQuickDinnerSearch = async () => {
    if (!quickDinnerSelectedPicks.length && !quickDinnerIngredientsInput.trim()) {
      Alert.alert(t('dish_required'), t('quick_dinner_selection_required_desc'));
      return;
    }

    setIsQuickDinnerSearching(true);
    setQuickDinnerHasError(false);
    quickDinner.setRecipes([]);

    try {
      const result = await fetchQuickDinnerRecipes({
        quickPicks: quickDinnerSelectedPicks,
        ingredients: quickDinnerIngredientsInput.trim(),
        servings: 4,
        locale,
        token: user?.token,
      });

      console.log('[quick-dinner] request payload', result.payload);
      console.log('[quick-dinner] response', result.responseJson);

      const recipesWithImages = await Promise.all(result.recipes.map(async (recipe) => {
        const image = await fetchRecipeImage(`${recipe.title} ${recipe.cuisine} food`.trim(), user?.token);
        return { ...recipe, image };
      }));

      quickDinner.setRecipes(recipesWithImages);

      if (!recipesWithImages.length) {
        setQuickDinnerHasError(true);
      }
    } catch (e) {
      console.log('[quick-dinner] search failed', e?.message || e);
      setQuickDinnerHasError(true);
    } finally {
      setIsQuickDinnerSearching(false);
    }
  };

  const handleViewQuickDinnerRecipe = (recipe) => {
    quickDinner.viewRecipe(recipe, { onOpenDetail: () => setIsQuickDinnerOpen(false) });
  };

  const loadSuggestedRecipes = async () => {
    setIsLoadingSuggestedRecipes(true);
    try {
      const recentTitles = (data.recipes || [])
        .slice(-10)
        .map((r) => String(r?.title || r?.name || '').trim())
        .filter(Boolean);
      const storeNames = userStores.map((s) => s?.name).filter(Boolean);
      const prompt = buildSuggestionsPrompt({ dietary, household: 'solo', recentTitles, storeNames });

      const groups = await fetchSuggestedRecipeGroups({ prompt, locale, token: user?.token, userId: user?.id });
      setSuggestedGroups(groups);
      setSuggestedUpdatedAt(Date.now());

      groups.forEach((group) => {
        group.recipes.forEach((entry) => {
          const query = `${entry.recipe.title} ${entry.recipe.cuisine} food`.trim();
          fetchRecipeImage(query, user?.token).then((url) => {
            if (!url) return;
            setSuggestedGroups((current) => current.map((g) => (
              g.id !== group.id
                ? g
                : { ...g, recipes: g.recipes.map((r) => (r.id === entry.id ? { ...r, image: url } : r)) }
            )));
          });
        });
      });
    } catch (e) {
      console.log('[suggested-recipes] load failed', e?.message || e);
      Alert.alert(t('save_failed'), t('save_error_desc'));
    } finally {
      setIsLoadingSuggestedRecipes(false);
    }
  };

  const openSuggestedRecipes = () => {
    setIsSuggestedRecipesOpen(true);
    if (!suggestedGroups.length && !isLoadingSuggestedRecipes) {
      loadSuggestedRecipes();
    }
  };

  const handleViewSuggestedRecipe = (entry) => {
    suggestedRecipes.viewRecipe({ ...entry.recipe, image: entry.image }, {});
  };

  // Pulled out of openCouponWallet so a failed load can be retried later
  // (e.g. from the error state's Retry button) without re-running the
  // "open the screen" side effect too.
  const loadBrowseCoupons = () => {
    setIsLoadingBrowseCoupons(true);
    fetchAllCoupons()
      .then((list) => {
        setBrowseCoupons(normalizeCoupons(list));
        setBrowseCouponsLoadError(false);
      })
      .catch((e) => {
        // Previously this was the ONLY trace of a failed load -- a
        // console.log nobody sees, landing on the exact same empty list
        // as "genuinely no coupons today". A real provider outage (e.g. a
        // hit quota) looked identical to an ordinary quiet day.
        console.log('[coupons] failed to fetch coupons', e?.message || e);
        setBrowseCouponsLoadError(true);
      })
      .finally(() => setIsLoadingBrowseCoupons(false));
  };

  const openCouponWallet = () => {
    setIsCouponWalletOpen(true);
    loadBrowseCoupons();
  };

  // Finishing a feature tour (App.js launchAfterTour) opens that feature's page here. Ref because the tool list is built further down.
  const openToolRef = React.useRef(null);
  // opts.returnTo: the tab that asked (Find's "My fridge" button); closing the tool goes back there.
  useEffect(() => subscribeOpenTool((key, opts) => { toolReturnRef.current = opts?.returnTo || null; openToolRef.current?.(key); }), []);

  // The More sheet's "Coupon Wallet" button navigates here with this param.
  useEffect(() => {
    if (!route?.params?.openCouponWallet) return;
    navigation.setParams({ openCouponWallet: undefined });
    openCouponWallet();
  }, [route?.params?.openCouponWallet]);

  // Tapping Fern's 4 PM dinner-pick notification opens the wheel's Tonight sheet.
  const [tonightOpenAt, setTonightOpenAt] = useState(0);
  useEffect(() => {
    if (!route?.params?.openTonight) return;
    navigation.setParams({ openTonight: undefined });
    setTonightOpenAt(Date.now());
  }, [route?.params?.openTonight]);
  // The wheel needs the page to stay still (a drag on it spins it); scrolling comes back while the tools list is open.
  const [wheelScrollLock, setWheelScrollLock] = useState(true);

  // Tapping a circular sale alert (push) lands here and opens the store circulars list.
  useEffect(() => {
    if (!route?.params?.openCirculars) return;
    navigation.setParams({ openCirculars: undefined });
    setIsCircularsOpen(true);
  }, [route?.params?.openCirculars]);

  const openCouponDetail = (coupon) => {
    setSelectedCoupon(coupon);
  };

  const closeCouponDetail = () => {
    setSelectedCoupon(null);
  };

  // Updates local state first so the UI reacts instantly, then persists/pushes
  // in the background — waiting on the sync round-trip before updating made
  // "+ Add" feel slow, and a fresh pull() isn't needed since we already know
  // the resulting list. Also patches `fern_sync_cache` (not just the
  // individual `rv4_wallet_coupons` key) the same way every other synced
  // mutation in this screen does, so an app relaunch before the next
  // background pull() completes still hydrates the correct wallet/count
  // instead of flashing the stale cached one.
  const persistWalletCoupons = async (nextWallet) => {
    await AsyncStorage.setItem('rv4_wallet_coupons', JSON.stringify(nextWallet));

    const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
    await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({
      ...cache,
      walletCoupons: nextWallet,
    }));

    // Sent under both keys since the pull response's real field for this is
    // `coupons` (see the `rv4_wallet_coupons` naming-trap note in
    // DATAMODEL.md) but the push side has never been confirmed against a
    // real response — covering both avoids silently dropping the write if
    // the backend only persists one of them.
    await pushChangedFromStorage({ wallet_coupons: nextWallet, coupons: nextWallet });
  };

  const addCouponToWallet = (coupon) => {
    if (!coupon || walletCouponsLocal.some((item) => item.id === coupon.id)) return;
    trackEvent('coupon_add', coupon.id, couponMeta(coupon));

    const nextWallet = [...walletCouponsLocal, coupon];
    setWalletCouponsLocal(nextWallet);

    // Adding a coupon also puts its product on the shopping list (once), so it shows up when you shop.
    const addToList = async () => {
      try {
        const name = couponItemName(coupon);
        if (!name) return;
        const list = JSON.parse((await AsyncStorage.getItem('rv4_master_shop')) || '[]');
        if (list.some((it) => String(it.text || '').toLowerCase() === name.toLowerCase())) return;
        const next = [...list, { id: `deal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text: name, recipe: 'Coupon deal', checked: false }];
        await AsyncStorage.setItem('rv4_master_shop', JSON.stringify(next));
        const cache = JSON.parse((await AsyncStorage.getItem('fern_sync_cache')) || '{}');
        await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, shopping: next }));
      } catch (e) { console.log('[coupons] failed to add item to list', e?.message || e); }
    };

    addToList()
      .then(() => persistWalletCoupons(nextWallet))
      .then(() => pull())
      .catch((e) => console.log('[coupons] failed to save wallet coupon', e?.message || e));
  };

  const removeCouponFromWallet = (coupon) => {
    if (!coupon) return;

    const nextWallet = walletCouponsLocal.filter((item) => item.id !== coupon.id);
    setWalletCouponsLocal(nextWallet);

    persistWalletCoupons(nextWallet)
      .catch((e) => console.log('[coupons] failed to remove wallet coupon', e?.message || e));
  };

  const handleToggleCouponWallet = (coupon) => {
    const isInWallet = walletCouponsLocal.some((item) => item.id === coupon.id);
    if (isInWallet) {
      removeCouponFromWallet(coupon);
    } else {
      addCouponToWallet(coupon);
    }
  };

  const loadMealPlan = async () => {
    setIsLoadingMealPlanner(true);
    try {
      const result = await fetchMealPlan({ userId: user?.id, token: user?.token });
      setMealPlannerDays(result.days);
    } catch (e) {
      console.log('[meal-planner] load failed', e?.message || e);
      Alert.alert(t('save_failed'), t('save_error_desc'));
    } finally {
      setIsLoadingMealPlanner(false);
    }
  };

  const openMealPlannerModal = () => {
    setIsMealPlannerOpen(true);
    if (!mealPlannerDays.length && !isLoadingMealPlanner) {
      loadMealPlan();
    }
  };

  // Returns a promise resolving true/false so MealPlannerModal knows whether
  // to switch back from Preferences to the newly generated plan.
  const handleGenerateMealPlan = (preferencesFromUi) => new Promise((resolve) => {
    Alert.alert(
      t('meal_planner_regenerate_confirm_title'),
      t('meal_planner_regenerate_confirm_desc'),
      [
        { text: t('cancel_btn'), style: 'cancel', onPress: () => resolve(false) },
        {
          text: t('meal_planner_regenerate_confirm_btn'),
          onPress: async () => {
            setIsGeneratingMealPlan(true);
            try {
              const savedRecipeTitles = (data.recipes || [])
                .map((recipe) => recipe?.title)
                .filter(Boolean);
              const result = await generateMealPlan({
                userId: user?.id,
                locale,
                savedRecipes: savedRecipeTitles,
                currentDays: mealPlannerDays,
              });
              setMealPlannerDays(result.days);
              setMealPlannerShoppingList([]); // stale — refetch next time it's opened
              resolve(true);

              const preferencesToSave = preferencesFromUi || mealPlannerPreferences;
              if (preferencesFromUi) setMealPlannerPreferences(preferencesFromUi);

              saveMealPlan({
                userId: user?.id,
                token: user?.token,
                days: result.days,
                preferences: preferencesToSave,
              }).catch((e) => console.log('[meal-planner] save failed', e?.message || e));
            } catch (e) {
              console.log('[meal-planner] generate failed', e?.message || e);
              Alert.alert(t('save_failed'), t('save_error_desc'));
              resolve(false);
            } finally {
              setIsGeneratingMealPlan(false);
            }
          },
        },
      ],
    );
  });

  const handleSelectMealPlannerMeal = (meal, dayLabel, dayIndex) => {
    setMealSwapSaveStatus(null);
    setSelectedMealPlannerMeal({ ...meal, dayLabel, dayIndex });
  };

  const handleSwapMealPlannerMeal = async () => {
    if (!selectedMealPlannerMeal) return;

    const { dayIndex, slot, id, dayLabel } = selectedMealPlannerMeal;
    setIsSwappingMeal(true);
    setMealSwapSaveStatus(null);
    try {
      const newMeal = await regenerateMeal({
        userId: user?.id,
        locale,
        currentDays: mealPlannerDays,
        dayIndex,
        slot,
      });

      // dayIndex + slot are the only things that identify which meal to
      // replace (titles can repeat) — splice it back in by position, keep
      // the existing local `id` so the detail view doesn't remount oddly.
      const nextDays = mealPlannerDays.map((day, di) => {
        if (di !== dayIndex) return day;
        return {
          ...day,
          meals: day.meals.map((existingMeal) => (
            existingMeal.slot === slot ? { ...newMeal, id: existingMeal.id } : existingMeal
          )),
        };
      });

      setMealPlannerDays(nextDays);
      setSelectedMealPlannerMeal({ ...newMeal, id, dayLabel, dayIndex });
      setMealPlannerShoppingList([]); // stale — refetch next time it's opened

      saveMealPlan({
        userId: user?.id,
        token: user?.token,
        days: nextDays,
        preferences: mealPlannerPreferences,
      })
        .then((ok) => setMealSwapSaveStatus(ok ? 'saved' : 'failed'))
        .catch((e) => {
          console.log('[meal-planner] save after swap failed', e?.message || e);
          setMealSwapSaveStatus('failed');
        });
    } catch (e) {
      console.log('[meal-planner] swap meal failed', e?.message || e);
      Alert.alert(t('save_failed'), t('save_error_desc'));
    } finally {
      setIsSwappingMeal(false);
    }
  };

  const loadMealPlannerShoppingList = async () => {
    setIsLoadingMealPlannerShoppingList(true);
    try {
      const result = await fetchMealPlannerShoppingList({
        userId: user?.id,
        locale,
        currentDays: mealPlannerDays,
      });
      setMealPlannerShoppingList(result.groups);
    } catch (e) {
      console.log('[meal-planner] shopping list load failed', e?.message || e);
      Alert.alert(t('save_failed'), t('save_error_desc'));
    } finally {
      setIsLoadingMealPlannerShoppingList(false);
    }
  };

  const handleOpenMealPlannerShoppingList = () => {
    if (!mealPlannerShoppingList.length && !isLoadingMealPlannerShoppingList) {
      loadMealPlannerShoppingList();
    }
  };

  const handleShopMealPlannerWithFern = async () => {
    const allItems = mealPlannerShoppingList.flatMap((group) => group.items);
    if (!allItems.length) {
      Alert.alert(t('no_items'), t('no_items_desc'));
      return;
    }

    setIsSavingMealPlannerShoppingList(true);
    try {
      const existingItems = Array.isArray(data.shopping) ? data.shopping : [];
      const syntheticRecipe = { id: 'meal-planner-week', title: 'Meal Plan', ingredients: allItems };
      await addRecipeIngredientsToShoppingList(syntheticRecipe, existingItems);

      await pushAllFromStorage();
      await pull();

      setIsMealPlannerOpen(false);
      setSelectedMealPlannerMeal(null);
      navigation.navigate('Shopping');
    } catch (e) {
      console.log('[meal-planner] shop with fern failed', e?.message || e);
      Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
    } finally {
      setIsSavingMealPlannerShoppingList(false);
    }
  };

  const toggleDismissSuggestion = async (id) => {
    const next = dismissedSuggestionIds.includes(id)
      ? dismissedSuggestionIds.filter((x) => x !== id)
      : [...dismissedSuggestionIds, id];
    setDismissedSuggestionIds(next);
    await AsyncStorage.setItem(DISMISSED_SUGGESTIONS_KEY, JSON.stringify(next));
  };

  const handleAddQuickDinnerRecipeToList = (recipe) => {
    quickDinner.addIngredientsToShoppingList(recipe);
  };

  const selectedAiRecipe = homeMealRecipes.selectedRecipe || leftover.selectedRecipe || fridgeChallenge.selectedRecipe || quickDinner.selectedRecipe || scanCircularDeals.selectedRecipe || budgetPlanner.selectedRecipe || suggestedRecipes.selectedRecipe;
  const activeAiRecipeCollection = homeMealRecipes.selectedRecipe
    ? homeMealRecipes
    : leftover.selectedRecipe
    ? leftover
    : fridgeChallenge.selectedRecipe
      ? fridgeChallenge
      : quickDinner.selectedRecipe
        ? quickDinner
        : scanCircularDeals.selectedRecipe
          ? scanCircularDeals
          : budgetPlanner.selectedRecipe
            ? budgetPlanner
            : suggestedRecipes.selectedRecipe
              ? suggestedRecipes
              : null;
  const closeSelectedAiRecipeDetail = homeMealRecipes.selectedRecipe
    ? () => homeMealRecipes.setSelectedRecipe(null)
    : leftover.selectedRecipe
    ? closeLeftoverRecipeDetail
    : fridgeChallenge.selectedRecipe
      ? closeFridgeChallengeRecipeDetail
      : quickDinner.selectedRecipe
        ? closeQuickDinnerRecipeDetail
        : scanCircularDeals.selectedRecipe
          ? closeScanCircularRecipeDetail
          : suggestedRecipes.selectedRecipe
            ? () => suggestedRecipes.setSelectedRecipe(null)
            : closeBudgetPlannerRecipeDetail;

  const closeWineModal = () => {
    setIsWineModalOpen(false);
    resetWineModal();
  };

  const closeWineDetailModal = () => {
    setSelectedWinePairing(null);
  };

  const handleFindWinePairings = async () => {
    const dish = wineDishInput.trim();
    if (!dish) {
      Alert.alert(t('dish_required'), t('dish_required_desc'));
      return;
    }

    setIsWineSearching(true);
    setWineSummary('');
    setWinePairings([]);

    try {
      const result = await fetchWinePairings({
        userId: user?.id || '7c36273e-07b1-410c-ad1b-4c2b0295e140',
        dish, locale,
        token: user?.token,
      });
      console.log('[wine-pairing] request payload', result.payload);
      console.log('[wine-pairing] response', result.responseJson);

      setWineSummary(result.summary);
      setWinePairings(result.pairings);

      if (!result.summary && !result.pairings.length) {
        Alert.alert(t('no_results'), t('no_results_desc'));
      }
    } catch (e) {
      console.log('[wine-pairing] search failed', e?.message || e);
      Alert.alert(t('search_failed'), t('search_failed_desc'));
    } finally {
      setIsWineSearching(false);
    }
  };

  const getPairingIcon = (itemOrCategory) => {
    const rawValue = typeof itemOrCategory === 'object' && itemOrCategory !== null
      ? itemOrCategory.category || itemOrCategory.type || itemOrCategory.kind || ''
      : itemOrCategory;
    const normalized = String(rawValue || '').trim().toLowerCase();
    if (normalized.includes('wine')) return '🍷';
    if (normalized.includes('beer')) return '🍺';
    return '💧';
  };

  const getPairingTitle = (item, index) => {
    const parts = [];
    if (index === 0) {
      parts.push('✨');
    }
    parts.push(getPairingIcon(item));
    parts.push(item?.name || t('pairing_fallback_label'));
    if (item?.region) {
      parts.push(`• ${item.region}`);
    }
    return parts.join(' ');
  };

  const handleAddWineToShoppingList = async () => {
    if (!selectedWinePairing?.name) {
      return;
    }

    const itemName = String(selectedWinePairing.name).trim();
    if (!itemName) {
      return;
    }

    const existingItems = Array.isArray(data.shopping) ? data.shopping : [];
    const alreadyExists = existingItems.some((item) => {
      const text = String(item?.text || item?.name || item?.title || item?.item || '').trim().toLowerCase();
      const recipe = String(item?.recipe || item?.recipe_name || item?.sourceRecipe || '').trim().toLowerCase();
      return text === itemName.toLowerCase() && recipe === 'wine pairing';
    });

    if (alreadyExists) {
      Alert.alert(t('already_added'), t('pairing_already_added_desc'));
      return;
    }

    const nextShopping = [
      ...existingItems,
      {
        id: `wine-pairing-${Date.now()}`,
        text: itemName,
        recipe: 'WINE PAIRING',
        checked: false,
      },
    ];

    setIsAddingWineToList(true);

    try {
      await AsyncStorage.setItem('rv4_master_shop', JSON.stringify(nextShopping));

      const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
      await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({
        ...cache,
        shopping: nextShopping,
      }));

      await pushAllFromStorage();
      await pull();
      closeWineDetailModal();
      Alert.alert(t('added_title'), t('item_added_success', { item: itemName }));
    } catch (e) {
      console.log('[wine-pairing] failed to add shopping item', e?.message || e);
      Alert.alert(t('could_not_add_item_title'), t('save_error_desc'));
    } finally {
      setIsAddingWineToList(false);
    }
  };

  const userName = (user?.name || data?.userProfile?.userName || '').trim().split(' ')[0] || '';
  const dietary = data?.userProfile?.dietary || data?.profile?.dietary || user?.dietary || t('dietary_fallback_vegan');

  const handleAskFernPress = () => {
    if (isListening) {
      stop();
      return;
    }
    start();
  };

  // Rows for the new Home's collapsible list. Same handlers and tier gates as the
  // old tile grids -- only the presentation differs.
  const newHomeToolDefs = [
    { label: 'Dinner Party', icon: 'sparkles-outline', featureKey: 'dinner_party', onPress: () => setIsEventPlannerOpen(true) },
    { label: 'Charcuterie', icon: 'restaurant-outline', featureKey: 'charcuterie', onPress: () => setIsCharcuterieModalOpen(true) },
    { label: 'Wine Pairing', icon: 'wine-outline', featureKey: 'wine_pairing', onPress: () => setIsWineModalOpen(true) },
    { label: 'Personal Shopper', icon: 'cart-outline', onPress: () => navigation.navigate('Shopping', { tripStart: Date.now() }) },
    { label: 'Weekly Nutrition', icon: 'nutrition-outline', featureKey: 'nutrition', onPress: () => setIsNutritionTrackerOpen(true) },
    { label: 'Alexa Skill', icon: 'volume-high-outline', featureKey: 'alexa_skill', onPress: () => setIsAlexaModalOpen(true) },
    { label: 'Fridge Challenge', icon: 'snow-outline', featureKey: 'fridge_challenge', onPress: openFridgeChallengeModal },
    { label: 'Leftover Magic', icon: 'color-wand-outline', featureKey: 'leftover_magic', onPress: openLeftoverMagicModal },
    { label: '20-Min Dinner', icon: 'flash-outline', featureKey: 'quick_dinner', onPress: openQuickDinnerModal },
    { label: 'Budget Planner', icon: 'wallet-outline', featureKey: 'budget_planner', onPress: openBudgetPlannerModal },
    { label: 'AI Meal Planner', icon: 'calendar-outline', featureKey: 'meal_planner', onPress: openMealPlannerModal },
    { label: 'Semi-Homemade', icon: 'basket-outline', featureKey: 'semi_homemade', onPress: openSemiHomemadeModal },
    { label: 'Family Vault', icon: 'book-outline', featureKey: 'family_vault', onPress: () => setIsFamilyVaultOpen(true) },
    { label: 'Insider Deals', icon: 'diamond-outline', featureKey: 'insider_deals', onPress: () => setIsInsiderDealsOpen(true) },
    { label: 'Circulars', icon: 'newspaper-outline', featureKey: 'circulars', onPress: () => setIsCircularsOpen(true) },
  ];
  openToolRef.current = (key) => { newHomeToolDefs.find((d) => d.featureKey === key)?.onPress?.(); };
  // Fridge Challenge lives on the Find tab now ("My fridge"); kept in the defs so tours / Fern can still open it.
  const newHomeTools = newHomeToolDefs.filter((d) => d.featureKey !== 'fridge_challenge').map(({ label, icon, featureKey, onPress }) => {
    const requiredTier = FEATURE_TIERS[featureKey];
    const isLocked = requiredTier && requiredTier !== TIERS.FREE && !hasAccess(requiredTier);
    return {
      key: label,
      label: t(toolKeysMap[label] || label),
      icon,
      onPress,
      badge: null,
      badgeMax: false,
    };
  });
  const newHomeLibrary = [
    { key: 'recipes', label: t('stat_recipes_saved'), icon: 'book-outline', value: `${recipesCount}`, onPress: () => navigation.navigate('Recipes', { openTab: 'recipes', requestKey: Date.now() }) },
    { key: 'cookbooks', label: t('stat_cookbooks'), icon: 'library-outline', value: `${booksCount}`, onPress: () => navigation.navigate('Recipes', { openTab: 'cookbooks', openSection: 'cookbooks', requestKey: Date.now() }) },
    { key: 'bloggers', label: t('stat_bloggers'), icon: 'people-outline', value: `${followersCount}`, onPress: () => navigation.navigate('Find', { openBloggers: true, requestKey: Date.now() }) },
    { key: 'coupons', label: t('stat_coupons'), icon: 'pricetag-outline', value: `${couponsCount}`, onPress: openCouponWallet },
    { key: 'suggested', label: t('suggested_meals_title'), icon: 'bulb-outline', onPress: openSuggestedRecipes },
    { key: 'loyalty', label: t('loyalty_card_title'), icon: 'card-outline', value: linkedLoyaltyCard ? t('loyalty_card_linked_badge') : null, onPress: openLoyaltyModal },
  ];

  return (
    <View style={styles.container}>
      <ScrollView
        ref={homeScrollRef}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!(USE_NEW_HOME && WHEEL_HOME && wheelScrollLock && !isImportOpen && !isCouponWalletOpen && !isSuggestedRecipesOpen)}
        style={styles.screenScroll}
        contentContainerStyle={styles.screenContent}>

        {isImportOpen ? (
          <ImportScreen
            user={user}
            onBack={() => setIsImportOpen(false)}
            onImported={(info) => {
              setIsImportOpen(false);
              // Done opens the recipe card that was just saved (in the Recipes tab), not Home.
              if (info && info.id != null) {
                navigation.navigate('Recipes', { openTab: 'recipes', openRecipeId: String(info.id), openRecipeTitle: info.title, requestKey: Date.now() });
              }
            }}
          />
        ) : isCouponWalletOpen ? (
          <CouponWalletScreen
            onBack={() => setIsCouponWalletOpen(false)}
            availableCoupons={browseCoupons}
            isLoadingAvailableCoupons={isLoadingBrowseCoupons}
            browseLoadError={browseCouponsLoadError}
            onRetryBrowseLoad={loadBrowseCoupons}
            walletCoupons={walletCouponsLocal}
            onAddToWallet={addCouponToWallet}
            onViewCoupon={openCouponDetail}
          />
        ) : isSuggestedRecipesOpen ? (
          <SuggestedRecipesScreen
            groups={suggestedGroups}
            isLoading={isLoadingSuggestedRecipes}
            updatedAt={suggestedUpdatedAt}
            filter={suggestedFilter}
            onChangeFilter={setSuggestedFilter}
            onRefresh={loadSuggestedRecipes}
            onBack={() => setIsSuggestedRecipesOpen(false)}
            onViewRecipe={handleViewSuggestedRecipe}
            isRecipeSaved={suggestedRecipes.isRecipeSaved}
            dismissedIds={dismissedSuggestionIds}
            onToggleDismiss={toggleDismissSuggestion}
          />
        ) : (
          <>
            {USE_NEW_HOME && WHEEL_HOME ? (
              <WheelHome
                t={t}
                localeLabel={locale.toUpperCase()}
                tierBadgeLabel={tierBadgeLabel}
                onOpenLanguage={() => setIsLanguageModalOpen(true)}
                greeting={userName ? `${getGreeting(t)}, ${userName}` : getGreeting(t)}
                stores={userStoresLocal}
                storeTaps={storeTaps}
                myPlace={myPlace}
                hereStore={hereStore}
                circularCounts={circularCounts}
                sharedChains={sharedChains}
                scanStats={scanStatsState}
                onStorePress={chooseFlyerStore}
                onFixStoreLocation={handleFixStoreLocation}
                onRemoveStore={confirmDeleteStore}
                onAddStore={openAddStoreModal}
                onScanNew={scanNewStore}
                onScrollLock={setWheelScrollLock}
                previews={(() => {
                  const shopN = (storedShop || data.shopping || []).filter((it) => !it.checked).length;
                  const today = weekDays[0] || {};
                  const meals = Array.isArray(today.mealList) ? today.mealList : [];
                  const dinner = meals.find((m) => m.slot === 'dinner') || (today.meals?.dinner ? { title: today.meals.dinner } : null);
                  const acts = Array.isArray(today.activities) ? today.activities.length : 0;
                  const recipesN = (data.recipes || []).length;
                  return {
                    shopping: shopN ? t('wheel_prev_shopping', { n: shopN }) : t('wheel_prev_shopping_none'),
                    tonight: dinner?.title ? t('wheel_prev_tonight', { title: dinner.title }) : t('wheel_prev_tonight_none'),
                    family: (meals.length || acts) ? t('wheel_prev_family', { meals: meals.length, acts }) : t('wheel_prev_family_none'),
                    recipes: t('wheel_prev_recipes', { n: recipesN }),
                    coupons: couponsCount ? t('wheel_prev_coupons', { n: couponsCount }) : t('wheel_prev_coupons_none'),
                    find: t('wheel_prev_find'),
                    fern: t('wheel_prev_fern'),
                  };
                })()}
                onSlice={(key) => {
                  if (key === 'shopping') navigation.navigate('Shopping', { listOnly: Date.now() });
                  else if (key === 'family') navigation.navigate('Family');
                  else if (key === 'recipes') navigation.navigate('Recipes');
                  else if (key === 'coupons') openCouponWallet();
                  else if (key === 'find') navigation.navigate('Find');
                  else if (key === 'fern') openChat();
                }}
                hasTonightDinner={!!((weekDays[0]?.mealList || []).find((m) => m.slot === 'dinner') || weekDays[0]?.meals?.dinner)}
                onOpenTonightDinner={() => {
                  const d = (weekDays[0]?.mealList || []).find((m) => m.slot === 'dinner');
                  const title = d?.title || weekDays[0]?.meals?.dinner;
                  if (title) handleOpenHomeMeal({ title, slot: 'Dinner', emoji: d?.emoji || weekDays[0]?.mealEmojis?.dinner });
                }}
                onPlanTonightMyself={() => navigation.navigate('Family', { addAction: 'dinner', addDateKey: todayKey(), requestKey: Date.now() })}
                tonightOpenAt={tonightOpenAt}
                renderTonightPick={() => <TonightPickCard user={user} ready={!loading} pushChangedFromStorage={pushChangedFromStorage} pull={pull} />}
                tools={newHomeTools}
                libraryItems={newHomeLibrary}
                hiddenCards={<AutopilotCard user={user} ready={!loading} pushChangedFromStorage={pushChangedFromStorage} pull={pull} hidden />}
              />
            ) : USE_NEW_HOME && SIMPLE_HOME ? (
              <SimpleHome
                t={t}
                user={user}
                localeLabel={locale.toUpperCase()}
                tierBadgeLabel={tierBadgeLabel}
                onOpenAccount={openAccount}
                onOpenLanguage={() => setIsLanguageModalOpen(true)}
                greeting={userName ? `${getGreeting(t)}, ${userName}` : getGreeting(t)}
                shopCount={(storedShop || data.shopping || []).filter((it) => !it.checked).length}
                onOpenList={() => navigation.navigate('Shopping', { listOnly: Date.now() })}
                stores={userStoresLocal}
                storeTaps={storeTaps}
                hereStore={hereStore}
                circularCounts={circularCounts}
                sharedChains={sharedChains}
                scanStats={scanStatsState}
                onStorePress={chooseFlyerStore}
                onFixStoreLocation={handleFixStoreLocation}
                onRemoveStore={confirmDeleteStore}
                onAddStore={openAddStoreModal}
                weekDays={weekDays}
                onOpenFamily={() => navigation.navigate('Family')}
                onPlanTonight={() => navigation.navigate('Family')}
                onOpenMeal={handleOpenHomeMeal}
                onMealMenu={handleHomeMealMenu}
                mealOpening={mealOpening}
                onEditActivity={setHomeEditActivity}
                tools={newHomeTools}
                libraryItems={newHomeLibrary}
                renderTonightPick={({ onVisible }) => <TonightPickCard user={user} ready={!loading} pushChangedFromStorage={pushChangedFromStorage} pull={pull} onVisible={onVisible} />}
                nudges={[
                  { key: 'autopilot', render: (p) => <AutopilotCard user={user} ready={!loading} pushChangedFromStorage={pushChangedFromStorage} pull={pull} {...p} /> },
                  { key: 'location', render: (p) => <AlwaysLocationReminder {...p} /> },
                  { key: 'household', render: (p) => <HouseholdHomeCard user={user} pull={pull} onOpenAccount={openAccount} inviteOnly {...p} /> },
                  { key: 'alexa', render: (p) => <AlexaCard shopCount={(storedShop || data.shopping || []).filter((it) => !it.checked).length} onSetup={() => setIsAlexaModalOpen(true)} {...p} /> },
                ]}
              />
            ) : USE_NEW_HOME ? (
              <NewHome
                t={t}
                user={user}
                localeLabel={locale.toUpperCase()}
                tierBadgeLabel={tierBadgeLabel}
                onOpenAccount={openAccount}
                onOpenLanguage={() => setIsLanguageModalOpen(true)}
                greeting={userName ? `${getGreeting(t)}, ${userName}` : getGreeting(t)}
                shopCount={(storedShop || data.shopping || []).filter((it) => !it.checked).length}
                onOpenList={() => navigation.navigate('Shopping', { listOnly: Date.now() })}
                onOpenRecipes={() => navigation.navigate('Recipes')}
                recipeCount={(data.recipes || []).length}
                featuredRecipe={(() => {
                  const list = (data.recipes || []).filter((r) => r && r.title);
                  if (!list.length) return null;
                  const d = new Date();
                  const day = Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000);
                  return list[day % list.length];
                })()}
                onOpenFeatured={() => {
                  const list = (data.recipes || []).filter((r) => r && r.title);
                  if (!list.length) return;
                  const d = new Date();
                  const day = Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000);
                  const r = list[day % list.length];
                  navigation.navigate('Recipes', { openTab: 'recipes', openRecipeId: r.id, openRecipeTitle: r.title, requestKey: Date.now() });
                }}
                onStorePress={chooseFlyerStore}
                stores={userStoresLocal}
                sharedChains={sharedChains}
                storeTaps={storeTaps}
                scanStats={scanStatsState}
                onOpenScanBoard={() => setIsScanBoardOpen(true)}
                onFixStoreLocation={handleFixStoreLocation}
                onRemoveStore={confirmDeleteStore}
                onAddStore={openAddStoreModal}
                onAskFern={openChat}
                weekDays={weekDays}
                onOpenFamily={() => navigation.navigate('Family')}
                onOpenMeal={handleOpenHomeMeal}
                onMealMenu={handleHomeMealMenu}
                mealOpening={mealOpening}
                onPlanTonight={() => navigation.navigate('Family')}
                onFamilyLayout={(e) => { homeSectionY.current.weekPanel = e.nativeEvent.layout.y; }}
                onAddForDay={handleHomeAddForDay}
                onEditActivity={setHomeEditActivity}
                tools={newHomeTools}
                libraryItems={newHomeLibrary}
                notice={<><GameCard user={user} /><HouseholdHomeCard user={user} pull={pull} onOpenAccount={openAccount} /><TonightPickCard user={user} ready={!loading} pushChangedFromStorage={pushChangedFromStorage} pull={pull} /><AutopilotCard user={user} ready={!loading} pushChangedFromStorage={pushChangedFromStorage} pull={pull} /><AlwaysLocationReminder /><AlexaCard shopCount={(storedShop || data.shopping || []).filter((it) => !it.checked).length} onSetup={() => setIsAlexaModalOpen(true)} /></>}
              />
            ) : (
              <>
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <Text style={styles.greeting}>{userName ? <>{getGreeting(t)}, {"\n"}{userName}</> : getGreeting(t)}</Text>
                <Text style={styles.subheading}>{t('food_life_glance')}</Text>
              </View>

              <View style={styles.headerActions}>
                <View style={styles.proBadge}>
                  <Text style={styles.proBadgeText}>{tierBadgeLabel}</Text>
                </View>
                <TouchableOpacity
                  style={styles.iconBadge}
                  activeOpacity={0.85}
                  onPress={openAccount}
                >
                  <Text style={styles.iconBadgeText}>👤</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.langBadge}
                  activeOpacity={0.85}
                  onPress={() => setIsLanguageModalOpen(true)}
                >
                  <Text style={styles.langBadgeText}>🌍 {locale.toUpperCase()}</Text>
                </TouchableOpacity>
              </View>
            </View>

              </>
            )}

            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={'#3F5645'} />
                <Text style={styles.loadingText}>{t('syncing_data')}</Text>
              </View>
            ) : null}

            {lastTranscript ? (
              <View style={styles.voiceBar}>
                <Text style={styles.voiceTranscript}>{t('you')}: {lastTranscript}</Text>
                {fernReply ? <Text style={styles.voiceReply}>{t('fern')}: {fernReply}</Text> : null}
              </View>
            ) : null}

            {!USE_NEW_HOME ? (
              <>
            <View style={styles.mainCardRow}>
              {[
                { label: 'Alexa Skill', val: '🔊', color: 'rgb(30, 57, 30)', featureKey: 'alexa_skill' },
                { label: 'Charcuterie', val: '🧀', color: 'rgb(56, 89, 45)', featureKey: 'charcuterie' },
                { label: 'Dinner Party', val: `🎉`, color: 'rgb(216, 109, 51)', featureKey: 'dinner_party' },
                { label: 'Wine Pairing', val: '🍷', color: 'rgb(30, 57, 30)', featureKey: 'wine_pairing' },
                { label: 'Personal Shopper', val: '🛒', color: 'rgb(56, 89, 45)' },
                { label: 'Weekly Nutrition', val: '🥗', color: 'rgb(216, 109, 51)', featureKey: 'nutrition' },
              ].map(({ label, val, color, featureKey }) => {
                const requiredTier = FEATURE_TIERS[featureKey];
                const isLocked = requiredTier && requiredTier !== TIERS.FREE && !hasAccess(requiredTier);
                return (
                  <TouchableOpacity
                    key={label}
                    activeOpacity={0.88}
                    onPress={
                      label === 'Alexa Skill'
                        ? () => setIsAlexaModalOpen(true)
                        : label === 'Charcuterie'
                          ? () => setIsCharcuterieModalOpen(true)
                          : label === 'Dinner Party'
                            ? () => setIsEventPlannerOpen(true)
                            : label === 'Wine Pairing'
                              ? () => setIsWineModalOpen(true)
                              : label === 'Personal Shopper'
                                ? () => navigation.navigate('Shopping', { tripStart: Date.now() })
                                : label === 'Weekly Nutrition'
                                  ? () => setIsNutritionTrackerOpen(true)
                                  : undefined
                    }
                    style={[
                      styles.mainCard,
                      shadow.card,
                      { backgroundColor: color }
                    ]}
                  >
                    <Text style={styles.mainVal}>{val}</Text>
                    <Text style={styles.mainLabel}>{t(toolKeysMap[label] || label)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.statsRow}>
              {[
                { label: 'Recipes Saved', val: `${recipesCount}`, route: 'Recipes', params: { openTab: 'recipes' } },
                { label: 'Cookbooks', val: `${booksCount}`, route: 'Recipes', params: { openTab: 'cookbooks', openSection: 'cookbooks' } },
                { label: 'Bloggers Following', val: `${followersCount}`, color: 'rgb(216, 109, 51)', route: 'Find', params: { openBloggers: true } },
                { label: 'Coupons', val: `${couponsCount}`, onPress: openCouponWallet },
              ].map(({ label, val, color, route, params, onPress }) => {
                const statKeysMap = {
                  'Recipes Saved': 'stat_recipes_saved',
                  'Cookbooks': 'stat_cookbooks',
                  'Bloggers Following': 'stat_bloggers',
                  'Coupons': 'stat_coupons'
                };
                const handlePress = onPress || (route ? () => navigation.navigate(route, { ...params, requestKey: Date.now() }) : undefined);
                return (
                  <TouchableOpacity
                    key={label}
                    activeOpacity={handlePress ? 0.85 : 1}
                    disabled={!handlePress}
                    onPress={handlePress}
                    style={[styles.statCard, shadow.card]}
                  >
                    <Text style={[styles.statVal, { color: color }]}>{val}</Text>
                    <Text style={styles.statLabel}>{t(statKeysMap[label] || label)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.statsRow}>
              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.statCard, styles.suggestedMealsCard, shadow.card]}
                onPress={openSuggestedRecipes}
              >
                <Text style={styles.suggestedMealsText}>{t('suggested_meals_title')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.statCard, shadow.card]}
                onPress={openLoyaltyModal}
              >
                <Text style={styles.loyaltyCardTitle}>{t('loyalty_card_title')}</Text>
                <Text style={[styles.loyaltyCardIcon, linkedLoyaltyCard ? styles.loyaltyCardIconLinked : null]}>🛒</Text>
                {linkedLoyaltyCard ? (
                  <Text style={styles.loyaltyCardLinkedBadge}>{t('loyalty_card_linked_badge')}</Text>
                ) : (
                  <Text style={styles.loyaltyCardLink}>{t('link_card_btn')}</Text>
                )}
              </TouchableOpacity>
            </View>

            <View style={[styles.panelCard, shadow.card]}>
              <View style={styles.panelHeaderRow}>
                <Text style={styles.panelTitle}>{t('my_stores')}</Text>
                <View style={styles.headerActionsRow}>
                  <TouchableOpacity style={styles.scanCircularHeaderBtn} activeOpacity={0.85} onPress={openScanCircularModal}>
                    <Text style={styles.smallActionBtnText}>{t('scan_circular')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.smallActionBtn} activeOpacity={0.85} onPress={openAddStoreModal}>
                    <Text style={styles.smallActionBtnText}>{t('add_store_btn')}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {userStoresLocal.length ? (
                <View style={styles.storeList}>
                  {userStoresLocal.map((store, index) => (
                    <View key={`${store.name || 'store'}-${index}`}>
                      <View style={styles.storeRow}>
                        <View style={styles.storeIconWrap}>
                          <Text style={styles.storeIcon}>🏪</Text>
                        </View>

                        <View style={styles.storeInfo}>
                          <Text numberOfLines={2} style={styles.storeName}>
                            {store.name || t('store_fallback_label')}
                          </Text>
                          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.storeAddress}>
                            {store.address || t('address_unavailable_label')}
                          </Text>
                        </View>

                        <TouchableOpacity style={styles.scanCircularBtn} activeOpacity={0.85} onPress={openScanCircularModal}>
                          <Text style={styles.scanCircularBtnText}>{t('scan_circular')}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.storeDeleteBtn}
                          activeOpacity={0.85}
                          onPress={() => handleDeleteStore(index)}
                        >
                          <Text style={styles.storeDeleteBtnText}>✕</Text>
                        </TouchableOpacity>
                      </View>

                      {index < userStoresLocal.length - 1 ? <View style={styles.storeDivider} /> : null}
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.panelSubtleText}>{t('no_stores')}</Text>
              )}
            </View>

            <View
              style={[styles.panelCard, shadow.card]}
              onLayout={(e) => { homeSectionY.current.weekPanel = e.nativeEvent.layout.y; }}
            >
              <View style={styles.panelHeaderRow}>
                <Text style={styles.panelTitle}>{t('this_week')}</Text>
                <TouchableOpacity activeOpacity={0.8} onPress={() => navigation.navigate('Family')}>
                  <Text style={styles.panelLink}>{t('plan_link')}</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.weekCircleRow}>
                {weekDays.map((d) => (
                  <View key={`wk-${d.key}`} style={styles.weekCircleCol}>
                    <Text style={[styles.weekCircleLabel, d.isToday ? styles.weekCircleLabelToday : null]}>
                      {d.day}
                    </Text>
                    <View style={[
                      styles.weekCircle,
                      d.isToday ? styles.weekCircleToday : null,
                      d.meals.dinner ? styles.weekCircleFilled : null,
                    ]}>
                      {d.meals.dinner ? (
                        <Text style={styles.weekCircleEmoji}>{sanitizeEmoji(d.mealEmojis?.dinner)}</Text>
                      ) : (
                        <View style={styles.weekCircleInner} />
                      )}
                    </View>
                  </View>
                ))}
              </View>
            </View>

              </>
            ) : null}

            {!USE_NEW_HOME ? (
            <View style={[styles.panelCard, shadow.card]}>
              <View style={styles.panelHeaderRow}>
                <Text style={styles.panelTitle}>{t('shopping_list_title')}</Text>
                <TouchableOpacity activeOpacity={0.8} onPress={() => navigation.navigate('Shopping', { listOnly: Date.now() })}>
                  <Text style={styles.panelLink}>{t('view_link')}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.panelSubtleText}>
                {shoppingCount
                  ? (shoppingCount > 1
                    ? t('items_waiting_plural', { count: shoppingCount })
                    : t('items_waiting_singular', { count: shoppingCount }))
                  : t('shopping_empty')}
              </Text>
            </View>
            ) : null}

            {!USE_NEW_HOME ? (
              <>
            <View style={[styles.fernKnowledgeCard, shadow.card]}>
              <View style={styles.fernKnowledgeHeader}>
                <Text style={styles.fernKnowledgeTitle}>{t('fern_knows_title')}</Text>
                <TouchableOpacity style={styles.fernEditBtn} activeOpacity={0.85}>
                  <Text style={styles.fernEditText}>{t('edit_btn')}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.fernKnowledgeRow}>
                <View style={styles.fernKnowledgeItem}>
                  <Text style={styles.fernKnowledgeLabel}>{t('dietary_label')}</Text>
                  <Text style={styles.fernKnowledgeValue}>{dietary}</Text>
                </View>

                <View style={styles.fernKnowledgeItem}>
                  <Text style={styles.fernKnowledgeLabel}>{t('name_label')}</Text>
                  <Text style={styles.fernKnowledgeValue}>{userName}</Text>
                </View>
              </View>
            </View>

              </>
            ) : null}

            {!USE_NEW_HOME ? (
              <>
            <Text style={styles.toolsHeading}>{t('tool_your_tools')}</Text>

            <View style={styles.mainCardRow}>
              {[
                { label: 'Fridge Challenge', val: '🧊', color: 'rgb(30, 57, 30)', featureKey: 'fridge_challenge' },
                { label: 'Leftover Magic', val: '🧙‍♂️', color: 'rgb(56, 89, 45)', featureKey: 'leftover_magic' },
                { label: '20-Min Dinner', val: '⚡', color: 'rgb(216, 109, 51)', featureKey: 'quick_dinner' },
                { label: 'Budget Planner', val: '💰', color: 'rgb(30, 57, 30)', featureKey: 'budget_planner' },
                { label: 'AI Meal Planner', val: '🗓', color: 'rgb(56, 89, 45)', featureKey: 'meal_planner' },
                { label: 'Semi-Homemade', val: '🥫', color: 'rgb(30, 57, 30)', featureKey: 'semi_homemade' },
                { label: 'Family Vault', val: '📖', color: 'rgb(216, 109, 51)', featureKey: 'family_vault' },
                { label: 'Insider Deals', val: '💎', color: 'rgb(56, 89, 45)', featureKey: 'insider_deals' },
              ].map(({ label, val, color, featureKey }) => {
                const toolHandlers = {
                  'Leftover Magic': openLeftoverMagicModal,
                  'Fridge Challenge': openFridgeChallengeModal,
                  '20-Min Dinner': openQuickDinnerModal,
                  'Budget Planner': openBudgetPlannerModal,
                  'AI Meal Planner': openMealPlannerModal,
                  'Semi-Homemade': openSemiHomemadeModal,
                  'Family Vault': () => setIsFamilyVaultOpen(true),
                  'Insider Deals': () => setIsInsiderDealsOpen(true),
                };
                const onPress = toolHandlers[label];
                const requiredTier = FEATURE_TIERS[featureKey];
                const isLocked = requiredTier && requiredTier !== TIERS.FREE && !hasAccess(requiredTier);

                return (
                  <TouchableOpacity
                    key={label}
                    activeOpacity={onPress ? 0.88 : 1}
                    disabled={!onPress}
                    onPress={onPress}
                    style={[
                      styles.mainCard,
                      shadow.card,
                      { backgroundColor: color }
                    ]}
                  >
                    <Text style={styles.mainVal}>{val}</Text>
                    <Text style={styles.mainLabel}>{t(toolKeysMap[label] || label)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

              </>
            ) : null}

            <TouchableOpacity
              style={styles.versionTap}
              activeOpacity={0.6}
              onPress={() => Alert.alert(
                `Version ${buildStamp.commit || 'dev'}`,
                [buildStamp.subject, Updates.createdAt ? `Update published: ${Updates.createdAt.toLocaleString()}` : 'Running the built-in version (no update applied yet)', Updates.updateId ? `Update ID: ${Updates.updateId}` : ''].filter(Boolean).join('\n\n'),
              )}
            >
              <Text style={styles.versionText}>{`v ${buildStamp.commit || 'dev'}`}</Text>
            </TouchableOpacity>

            <View style={styles.bottomSpacer} />
          </>
        )}

      </ScrollView >

      <Modal
        transparent
        animationType="slide"
        visible={isAddStoreModalOpen}
        onRequestClose={closeAddStoreModal}
      >
        <KeyboardAvoidingView
          style={styles.addStoreBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.addStoreSheet}>
            {/* Scrolls on small phones with the keyboard up, and the first tap on a button is not lost. */}
            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
              <View style={styles.addStoreHeaderRow}>
                <Text style={styles.addStoreTitle}>{t('add_store_title')}</Text>
                <TouchableOpacity style={styles.addStoreCloseBtn} activeOpacity={0.85} onPress={closeAddStoreModal}>
                  <Text style={styles.addStoreCloseText}>×</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={[styles.addStoreSaveBtn, { marginTop: 0, marginBottom: 6 }]} activeOpacity={0.85} testID="add-store-scan" onPress={() => { closeAddStoreModal(); setTimeout(scanNewStore, 500); }}>
                <Text style={[styles.addStoreSaveBtnText, { fontSize: 16 }]}>{`📷 ${t('add_store_scan_btn')}`}</Text>
              </TouchableOpacity>
              <Text style={{ fontFamily: 'Jost-Medium', fontSize: 14, lineHeight: 19, color: '#55695A', textAlign: 'center', marginBottom: 14 }}>{t('add_store_scan_sub')}</Text>

              <Text style={styles.addStoreFieldLabel}>{t('pick_your_store')}</Text>
              <View style={styles.addStorePresetRow}>
                {STORE_PRESETS.map((label) => {
                  const plainName = toPlainStoreName(label);
                  const selected = storeNameInput.trim().toLowerCase() === plainName.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={label}
                      activeOpacity={0.85}
                      onPress={() => { setStoreNameInput(plainName); setFoundStoreCandidate(null); }}
                      style={[styles.addStorePresetChip, selected ? styles.addStorePresetChipActive : null]}
                    >
                      <Text style={[styles.addStorePresetText, selected ? styles.addStorePresetTextActive : null]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.addStoreFieldLabel}>{t('or_enter_store')}</Text>
              <TextInput
                value={storeNameInput}
                onChangeText={(v) => { setStoreNameInput(v); setFoundStoreCandidate(null); }}
                maxLength={60}
                placeholder={t('store_name_placeholder')}
                placeholderTextColor="#A3A3A3"
                style={styles.addStoreInput}
              />

              <Text style={styles.addStoreFieldLabel}>{t('your_zip_code')}</Text>
              <View style={styles.addStoreZipRow}>
                <TextInput
                  value={zipCodeInput}
                  onChangeText={(v) => { setZipCodeInput(v.replace(/[^0-9]/g, '').slice(0, 5)); setFoundStoreCandidate(null); }}
                  maxLength={5}
                  placeholder={t('zip_code_placeholder')}
                  placeholderTextColor="#A3A3A3"
                  style={[styles.addStoreInput, styles.addStoreZipInput]}
                  keyboardType="number-pad"
                />
                <TouchableOpacity
                  style={[styles.addStoreFindBtn, isFindingStore ? styles.addStoreFindBtnDisabled : null]}
                  activeOpacity={0.85}
                  onPress={handleFindStore}
                  disabled={isFindingStore}
                >
                  <Text style={styles.addStoreFindBtnText}>{isFindingStore ? t('finding_btn') : t('find_btn')}</Text>
                </TouchableOpacity>
              </View>

              {foundStoreCandidate ? (
                <View style={styles.addStoreResultCard}>
                  <Text style={styles.addStoreResultName}>{foundStoreCandidate.name}</Text>
                  <Text style={styles.addStoreResultAddress}>{foundStoreCandidate.address}</Text>
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.addStoreSaveBtn, isSavingStore ? styles.addStoreSaveBtnDisabled : null]}
                activeOpacity={0.85}
                onPress={handleAddStore}
                disabled={isSavingStore}
              >
                <Text style={styles.addStoreSaveBtnText}>{isSavingStore ? t('saving_btn') : isFindingStore ? t('finding_btn') : t('add_this_store_btn')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {String(flyerTrace).startsWith('ERROR') && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 64, left: 12, right: 12, zIndex: 999, elevation: 999, backgroundColor: 'rgba(0,0,0,0.85)', borderRadius: 10, padding: 10 }}>
          <Text style={{ color: '#fff', fontSize: 13 }}>{`Photo: ${flyerTrace}`}</Text>
        </View>
      )}

      <Modal visible={Boolean(flyerScan)} transparent animationType="none" onRequestClose={() => {}}>
        <View style={{ flex: 1, backgroundColor: 'rgba(20,45,20,0.92)', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
          {flyerScan?.phase === 'already' ? (
            <>
              <Text style={{ fontSize: 64 }}>✅</Text>
              <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 24, textAlign: 'center', marginTop: 12 }}>{t('flyer_already_title')}</Text>
              <Text style={{ color: '#DDE7D5', fontFamily: 'Jost-Medium', fontSize: 16, textAlign: 'center', marginTop: 8 }}>
                {flyerScan.store ? t('flyer_scanned_found_store', { n: flyerScan.count, store: flyerScan.store }) : t('flyer_scanned_found', { n: flyerScan.count })}
              </Text>
              {flyerScan.game ? (
                <Text style={{ color: '#F5C98B', fontFamily: 'Jost-Bold', fontSize: 16, textAlign: 'center', marginTop: 14, paddingHorizontal: 24 }}>
                  {flyerScan.game.streak > 1 ? t('scan_game_streak', { n: flyerScan.game.streak }) : t('scan_game_thanks')}
                  {flyerScan.game.pages > 1 ? `  ·  ${t('scan_game_pages', { n: flyerScan.game.pages })}` : ''}
                </Text>
              ) : null}
              <Text style={{ color: '#DDE7D5', fontFamily: 'Jost-Medium', fontSize: 14, textAlign: 'center', marginTop: 14 }}>{t('flyer_already_sub')}</Text>
              <TouchableOpacity
                style={{ marginTop: 28, paddingVertical: 12, paddingHorizontal: 26, borderRadius: 24, backgroundColor: '#DE6F2F' }}
                onPress={() => { flyerSkipRef.current = true; setFlyerScan(null); navigation.navigate('Shopping', { guide: Date.now(), guideStore: flyerScan.store || '' }); }}
              >
                <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 16 }}>{t('flyer_already_use')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ marginTop: 14, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 20, borderWidth: 1, borderColor: '#DDE7D5' }}
                onPress={() => { flyerSkipRef.current = true; setFlyerScan(null); setTimeout(askFlyerPhoto, 400); }}
              >
                <Text style={{ color: '#fff', fontFamily: 'Jost-Medium', fontSize: 14 }}>{t('flyer_already_rescan')}</Text>
              </TouchableOpacity>
            </>
          ) : flyerScan?.phase === 'looking' ? (
            <>
              <ActivityIndicator size="large" color="#4E7A54" />
              <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 22, textAlign: 'center', marginTop: 20 }}>{t('flyer_looking_title')}</Text>
              <TouchableOpacity
                onPress={() => { lookRunRef.current += 1; const st = flyerScan?.store; setFlyerScan(null); navigation.navigate('Shopping', { guide: Date.now(), guideStore: st }); }}
                style={{ marginTop: 28, minHeight: 44, paddingHorizontal: 22, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: '#DDE7D5' }}
              >
                <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 16 }}>{t('flyer_looking_skip')}</Text>
              </TouchableOpacity>
            </>
          ) : flyerScan?.phase === 'done' ? (
            <>
              <Text style={{ fontSize: 64 }}>✅</Text>
              <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 24, textAlign: 'center', marginTop: 12 }}>{t('flyer_scanned_title')}</Text>
              <Text style={{ color: '#DDE7D5', fontFamily: 'Jost-Medium', fontSize: 16, textAlign: 'center', marginTop: 8 }}>
                {flyerScan.store ? t('flyer_scanned_found_store', { n: flyerScan.count, store: flyerScan.store }) : t('flyer_scanned_found', { n: flyerScan.count })}
              </Text>
              {flyerScan.added ? (
                <View style={{ marginTop: 22, alignItems: 'center' }}>
                  <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 18, textAlign: 'center' }}>{t('store_auto_added', { store: flyerScan.added.name })}</Text>
                  {flyerScan.added.lat ? <Text style={{ color: '#DDE7D5', fontFamily: 'Jost-Medium', fontSize: 14, textAlign: 'center', marginTop: 4 }}>{flyerScan.added.address}</Text> : null}
                  <TouchableOpacity testID="store-added-undo" onPress={() => { const st = flyerScan.added; setFlyerScan((f) => (f ? { ...f, added: null } : f)); undoScannedStore(st).catch(() => {}); }} style={{ marginTop: 14, minHeight: 44, paddingHorizontal: 22, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: '#DDE7D5' }}>
                    <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 15 }}>{t('store_auto_undo')}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          ) : !flyerScan ? null : (
            <>
              <ActivityIndicator size="large" color="#4E7A54" />
              <Text style={{ color: '#fff', fontFamily: 'Jost-Bold', fontSize: 22, textAlign: 'center', marginTop: 20 }}>{t('flyer_scanning_title')}</Text>
              <Text style={{ color: '#4E7A54', fontFamily: 'Jost-Bold', fontSize: 28, textAlign: 'center', marginTop: 10 }}>{`${Math.floor(flyerSecs / 60)}:${String(flyerSecs % 60).padStart(2, '0')}`}</Text>
              <Text style={{ color: '#DDE7D5', fontFamily: 'Jost-Medium', fontSize: 15, textAlign: 'center', marginTop: 8 }}>{t('flyer_scanning_sub')}</Text>
              <Text style={{ color: '#DDE7D5', fontFamily: 'Jost-Medium', fontSize: 13, textAlign: 'center', marginTop: 14, paddingHorizontal: 30 }}>{t('trip_flyer_scanning_hint')}</Text>
            </>
          )}
        </View>
      </Modal>

      <FamilyAddSavedMealModal
        visible={Boolean(homeAddMeal)}
        slotLabel={homeAddMeal?.slotLabel}
        dayActivities={homeAddMeal ? (Array.isArray(actsNow) ? actsNow : []).filter((a) => a.dateKey === homeAddMeal.dateKey) : []}
        dayLabel={homeAddMeal ? (() => { const d = parseDateKey(homeAddMeal.dateKey); return `${t('day_' + d.getDay())} ${d.getDate()}`; })() : ''}
        savedRecipes={data.recipes}
        token={user?.token}
        userId={user?.id}
        onClose={() => setHomeAddMeal(null)}
        onSelect={handleHomeSelectSavedMeal}
        onAddFound={handleHomeAddFoundRecipe}
      />

      <FamilyAddActivityModal
        visible={Boolean(homeAddActivityDateKey) || Boolean(homeEditActivity)}
        dayOptions={weekDays.map((d) => ({ dateKey: d.key, label: showDay(d.key) }))}
        initialDateKey={homeAddActivityDateKey || homeEditActivity?.dateKey}
        onClose={() => { setHomeAddActivityDateKey(null); setHomeEditActivity(null); }}
        onAdd={handleHomeAddActivity}
        editing={homeEditActivity}
        onSave={handleHomeSaveActivity}
      />

      <LanguageModal
        visible={isLanguageModalOpen}
        onClose={() => setIsLanguageModalOpen(false)}
        currentLanguage={locale}
        onSelectLanguage={changeLanguage}
        t={t}
      />

      <CharcuterieModal
        visible={isCharcuterieModalOpen}
        onClose={closeCharcuterieModal}
        charcuterieOccasion={charcuterieOccasion}
        setCharcuterieOccasion={setCharcuterieOccasion}
        charcuterieBoardStyle={charcuterieBoardStyle}
        setCharcuterieBoardStyle={setCharcuterieBoardStyle}
        charcuteriePeople={charcuteriePeople}
        setCharcuteriePeople={setCharcuteriePeople}
        charcuterieBudget={charcuterieBudget}
        setCharcuterieBudget={setCharcuterieBudget}
        charcuterieDietary={charcuterieDietary}
        setCharcuterieDietary={setCharcuterieDietary}
        isDietaryMenuOpen={isDietaryMenuOpen}
        setIsDietaryMenuOpen={setIsDietaryMenuOpen}
        isCharcuterieBuilding={isCharcuterieBuilding}
        charcuterieResult={charcuterieResult}
        isAddingCharcuterieToList={isAddingCharcuterieToList}
        isSavingCharcuterieBoard={isSavingCharcuterieBoard}
        onBuild={handleBuildCharcuterieBoard}
        onBuildAnother={handleBuildAnotherCharcuterieBoard}
        onAddSingleShoppingItem={handleAddSingleCharcuterieItem}
        onAddAllShoppingItems={handleAddAllCharcuterieItems}
        onSaveBoard={handleSaveCharcuterieBoard}
        onAskFern={handleAskFernCharcuterie}
      />

      <SemiHomemadeModal
        visible={isSemiHomemadeOpen}
        onClose={closeSemiHomemadeModal}
        onAskFern={handleAskFernSemiHomemade}
        selectedShortcuts={semiHomemadeSelectedShortcuts}
        onToggleShortcut={toggleSemiHomemadeShortcut}
        customItems={semiHomemadeCustomItems}
        customItemInput={semiHomemadeCustomItemInput}
        setCustomItemInput={setSemiHomemadeCustomItemInput}
        onAddCustomItem={addSemiHomemadeCustomItem}
        onRemoveCustomItem={removeSemiHomemadeCustomItem}
        vibeInput={semiHomemadeVibeInput}
        setVibeInput={setSemiHomemadeVibeInput}
        servings={semiHomemadeServings}
        setServings={setSemiHomemadeServings}
        isDesigning={isSemiHomemadeDesigning}
        result={semiHomemadeResult}
        onDesign={handleDesignSemiHomemadeRecipe}
        onTryAgain={handleTryAgainSemiHomemade}
        isSaving={isSavingSemiHomemadeRecipe}
        isSaved={isSemiHomemadeRecipeSaved}
        onSaveRecipe={handleSaveSemiHomemadeRecipe}
        isAddingToList={semiHomemade.isSaving}
        onAddToList={handleAddSemiHomemadeToList}
      />

      <LoyaltyCardModal
        visible={isLoyaltyModalOpen}
        onClose={closeLoyaltyModal}
        phoneInput={loyaltyPhoneInput}
        setPhoneInput={setLoyaltyPhoneInput}
        isLinking={isLinkingLoyaltyCard}
        error={loyaltyCardError}
        linkedCard={linkedLoyaltyCard}
        onLinkCard={handleLinkLoyaltyCard}
        onRelink={handleRelinkLoyaltyCard}
        storeCards={storeLoyaltyCards}
        isLoadingStoreCards={isLoadingStoreLoyaltyCards}
        storeNameInput={storeCardNameInput}
        setStoreNameInput={setStoreCardNameInput}
        cardNumberInput={storeCardNumberInput}
        setCardNumberInput={setStoreCardNumberInput}
        isAddingStoreCard={isAddingStoreCard}
        onAddStoreCard={handleAddStoreCard}
        removingStoreName={removingStoreCardName}
        onRemoveStoreCard={handleRemoveStoreCard}
      />

      <CouponDetailModal
        visible={Boolean(selectedCoupon)}
        coupon={selectedCoupon}
        isInWallet={selectedCoupon ? walletCouponsLocal.some((item) => item.id === selectedCoupon.id) : false}
        onClose={closeCouponDetail}
        onToggleWallet={handleToggleCouponWallet}
      />

      <MealPlannerModal
        visible={isMealPlannerOpen}
        onClose={() => {
          setIsMealPlannerOpen(false);
          setSelectedMealPlannerMeal(null);
        }}
        isLoading={isLoadingMealPlanner}
        isGenerating={isGeneratingMealPlan}
        days={mealPlannerDays}
        savedRecipesCount={(data.recipes || []).length}
        onSelectMeal={handleSelectMealPlannerMeal}
        onGenerate={handleGenerateMealPlan}
        onOpenShoppingList={handleOpenMealPlannerShoppingList}
        shoppingListGroups={mealPlannerShoppingList}
        isLoadingShoppingList={isLoadingMealPlannerShoppingList}
        onShopWithFern={handleShopMealPlannerWithFern}
        isSavingShoppingList={isSavingMealPlannerShoppingList}
        selectedMeal={selectedMealPlannerMeal}
        onCloseMealDetail={() => setSelectedMealPlannerMeal(null)}
        onSwapMeal={handleSwapMealPlannerMeal}
        isSwapping={isSwappingMeal}
        swapSaveStatus={mealSwapSaveStatus}
      />

      <AlexaSkillModal
        visible={isAlexaModalOpen}
        onClose={closeAlexaModal}
      />

      <WinePairingModal
        visible={isWineModalOpen}
        onClose={closeWineModal}
        wineDishInput={wineDishInput}
        setWineDishInput={setWineDishInput}
        isWineSearching={isWineSearching}
        onFindWinePairings={handleFindWinePairings}
        wineSummary={wineSummary}
        winePairings={winePairings}
        selectedWinePairing={selectedWinePairing}
        setSelectedWinePairing={setSelectedWinePairing}
        onCloseWineDetail={closeWineDetailModal}
        getPairingIcon={getPairingIcon}
        getPairingTitle={getPairingTitle}
        isAddingWineToList={isAddingWineToList}
        onAddWineToShoppingList={handleAddWineToShoppingList}
      />

      <FamilyRecipeVaultModal
        visible={isFamilyVaultOpen}
        onClose={() => setIsFamilyVaultOpen(false)}
        user={user}
        data={data}
        pushAllFromStorage={pushAllFromStorage}
        pull={pull}
      />

      <PersonalShopperModal
        visible={isPersonalShopperOpen}
        onClose={() => { setIsPersonalShopperOpen(false); setPersonalShopperArrival(null); }}
        user={user}
        data={data}
        pushChangedFromStorage={pushChangedFromStorage}
        pull={pull}
        navigation={navigation}
        startWithCircular={Boolean(personalShopperArrival)}
        arrivedStoreName={personalShopperArrival?.store || ''}
      />

      <InsiderDealsModal
        visible={isInsiderDealsOpen}
        onClose={() => setIsInsiderDealsOpen(false)}
        user={user}
      />

      <ScanBoardModal visible={isScanBoardOpen} onClose={() => setIsScanBoardOpen(false)} user={user} />

      <CircularsBrowseModal
        visible={isCircularsOpen}
        onClose={() => setIsCircularsOpen(false)}
        user={user}
      />

      <LeftoverMagicModal
        visible={isLeftoverMagicOpen}
        onClose={closeLeftoverMagicModal}
        ingredientsInput={leftoverIngredientsInput}
        setIngredientsInput={setLeftoverIngredientsInput}
        isSearching={isLeftoverSearching}
        onSearch={handleSearchLeftoverRecipes}
        photo={leftoverPhoto}
        onTakePhoto={() => pickLeftoverPhoto(true)}
        onPickPhotoFromLibrary={() => pickLeftoverPhoto(false)}
        onRemovePhoto={() => setLeftoverPhoto(null)}
        recipes={leftover.recipes}
        onViewRecipe={handleViewLeftoverRecipe}
        onSaveRecipe={leftover.handleSaveFromCard}
        savingRecipeKey={leftover.savingKey}
        isRecipeSaved={leftover.isRecipeSaved}
        onAskFern={handleAskFernLeftover}
      />

      <FridgeChallengeModal
        visible={isFridgeChallengeOpen}
        onClose={closeFridgeChallengeModal}
        onAskFern={handleAskFernFridgeChallenge}
        step={fridgeChallengeStep}
        onGoToPhotos={goToFridgeChallengePhotos}
        onBackToIntro={() => setFridgeChallengeStep('intro')}
        ingredientsInput={fridgeChallengeIngredientsInput}
        setIngredientsInput={setFridgeChallengeIngredientsInput}
        isSearching={isFridgeChallengeSearching}
        onSearch={handleSearchFridgeChallengeRecipes}
        photos={fridgeChallengePhotos}
        onPickPhoto={pickFridgeChallengePhoto}
        onRemovePhoto={(slotIndex) => setFridgeChallengePhotos((current) => {
          const next = [...current];
          next[slotIndex] = null;
          return next;
        })}
        hasPlayedToday={false}
        recipes={fridgeChallenge.recipes}
        onViewRecipe={handleViewFridgeChallengeRecipe}
        onSaveRecipe={fridgeChallenge.handleSaveFromCard}
        savingRecipeKey={fridgeChallenge.savingKey}
        isRecipeSaved={fridgeChallenge.isRecipeSaved}
      />

      <ScanCircularModal
        visible={isScanCircularOpen}
        onClose={closeScanCircularModal}
        step={scanCircularStep}
        photo={scanCircularPhoto}
        onTakePhoto={() => pickScanCircularPhoto(true)}
        onPickFromLibrary={() => pickScanCircularPhoto(false)}
        onRemovePhoto={() => setScanCircularPhoto(null)}
        onSubmit={handleScanCircularSubmit}
        result={scanCircularResult}
        onScanAnother={handleScanCircularAnother}
        onAskFern={handleScanCircularAskFern}
        onFindRecipes={handleScanCircularFindRecipes}
        selectedItem={scanCircularSelectedItem}
        dealIdeas={scanCircularDealIdeas}
        isLoadingDealIdeas={isLoadingScanCircularIdeas}
        onBackToDeals={handleScanCircularBackToDeals}
        onAddItemToList={handleAddScanCircularItemToList}
        isAddingItemToList={isAddingScanCircularItemToList}
        onChooseIdea={handleChooseScanCircularIdea}
        onRegenerateIdeas={handleRegenerateScanCircularIdeas}
      />

      <BudgetPlannerModal
        visible={isBudgetPlannerOpen}
        onClose={closeBudgetPlannerModal}
        step={budgetPlannerStep}
        onAskFern={handleAskFernBudgetPlanner}
        budgetType={budgetType}
        onSelectBudgetType={setBudgetType}
        budgetInput={budgetInput}
        onChangeBudgetInput={handleChangeBudgetInput}
        onSelectPreset={handleSelectBudgetPreset}
        people={budgetPeople}
        onSelectPeople={handleSelectBudgetPeople}
        dietary={budgetDietary}
        onSelectDietary={handleSelectBudgetDietary}
        onPlan={handlePlanBudgetWeek}
        plan={budgetPlan}
        onSaveDinner={handleSaveBudgetDinner}
        onAddDinnerToList={handleAddBudgetDinnerToList}
        onViewDinner={handleViewBudgetDinner}
        isDinnerSaved={budgetPlanner.isRecipeSaved}
        savingDinnerKey={budgetPlanner.savingKey}
        shoppingItems={budgetShoppingItems}
        onToggleShoppingItem={handleToggleBudgetShoppingItem}
        onRemoveShoppingItem={handleRemoveBudgetShoppingItem}
        isAddingItemRowOpen={isAddingBudgetItemRowOpen}
        onToggleAddItemRow={handleToggleAddBudgetItemRow}
        newItemText={budgetNewItemText}
        onChangeNewItemText={setBudgetNewItemText}
        onConfirmAddItem={handleConfirmAddBudgetItem}
        onReviewShoppingList={handleReviewBudgetShoppingList}
        onNewPlan={handleNewBudgetPlan}
        confirmItems={budgetConfirmItems}
        onToggleConfirmItem={handleToggleBudgetConfirmItem}
        onConfirmAddToShoppingList={handleConfirmAddBudgetItemsToShoppingList}
        isAddingToShoppingList={isAddingBudgetItemsToShoppingList}
        onBackToResults={handleBackToBudgetResults}
      />

      <NutritionTrackerModal
        visible={isNutritionTrackerOpen}
        onClose={() => setIsNutritionTrackerOpen(false)}
        navigation={navigation}
        user={user}
      />

      <TwentyMinDinnerModal
        visible={isQuickDinnerOpen}
        onClose={closeQuickDinnerModal}
        onAskFern={handleAskFernQuickDinner}
        selectedQuickPicks={quickDinnerSelectedPicks}
        onToggleQuickPick={toggleQuickDinnerPick}
        ingredientsInput={quickDinnerIngredientsInput}
        setIngredientsInput={setQuickDinnerIngredientsInput}
        isSearching={isQuickDinnerSearching}
        hasError={quickDinnerHasError}
        onSearch={runQuickDinnerSearch}
        onRetry={runQuickDinnerSearch}
        recipes={quickDinner.recipes}
        onChangeSelection={goBackToQuickDinnerSelection}
        onViewRecipe={handleViewQuickDinnerRecipe}
        onAddToList={handleAddQuickDinnerRecipeToList}
      />

      <RecipeDetailModal
        recipe={selectedAiRecipe}
        onClose={closeSelectedAiRecipeDetail}
        noteText={activeAiRecipeCollection?.noteText ?? ''}
        onChangeNoteText={activeAiRecipeCollection?.setNoteText ?? (() => { })}
        isSaving={activeAiRecipeCollection?.isSaving ?? false}
        onSaveNote={() => activeAiRecipeCollection?.persistSelectedNote(closeSelectedAiRecipeDetail)}
        onSaveCopy={() => activeAiRecipeCollection?.saveSelectedCopy()}
        onUpdateImage={(url) => activeAiRecipeCollection?.addPhotoToSelected(url)}
        onSetPhotos={(list) => activeAiRecipeCollection?.setSelectedPhotos(list)}
        isAlreadySaved={selectedAiRecipe ? Boolean(activeAiRecipeCollection?.isRecipeSaved(selectedAiRecipe)) : false}
        showSavedIndicator
        onDeleteRecipe={selectedAiRecipe && activeAiRecipeCollection?.isRecipeSaved(selectedAiRecipe) ? () => activeAiRecipeCollection.handleDeleteSelected(closeSelectedAiRecipeDetail) : undefined}
        onAddToList={() => activeAiRecipeCollection?.handleAddToShoppingList()}
        books={data.books}
        onSaveToCookbook={(selection) => activeAiRecipeCollection?.saveSelectedToCookbook(selection)}
        user={user}
      />

      <EventPlannerIntakeModal
        visible={isEventPlannerOpen}
        onClose={() => setIsEventPlannerOpen(false)}
        user={user}
        locale={locale}
      />

      {/* <FamilyWeeklyReviewModal
        visible={isWeeklyReviewOpen}
        dayLabel={new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date())}
        suggestedMeals={weeklyReviewData.suggestedMeals}
        recurringActivities={weeklyReviewData.recurringActivities}
        addedMealIds={addedReviewMealIds}
        addedActivityKeys={addedReviewActivityKeys}
        onAddMeal={handleAddSuggestedMeal}
        onAddActivity={handleAddRecurringActivity}
        onPlanWithFern={openWeeklyReviewPlanWithFern}
        onDone={handleWeeklyReviewDone}
        onSkip={handleWeeklyReviewSkip}
      /> */}

      <ChatSheetModal
        visible={isWeeklyReviewPlanWithFernOpen}
        onClose={() => setIsWeeklyReviewPlanWithFernOpen(false)}
        user={user}
        systemPrompt={FAMILY_PLAN_SYSTEM_PROMPT}
        autoOpenerPrompt={FAMILY_PLAN_AUTO_OPENER}
        title={t('family_plan_fern_title')}
        emptyHintKey="family_plan_fern_empty_hint"
        onAction={handleWeeklyReviewPlanWithFernAction}
      />
    </View >
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7FAF3',
  },
  screenScroll: {
    flex: 1,
  },
  screenContent: {
    paddingBottom: 12,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 8
  },

  headerLeft: {
    flex: 1,
    paddingRight: 8,
  },

  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    flexShrink: 1,
    paddingTop: 2,
  },

  greeting: {
    fontSize: 22,
    lineHeight: 24,
    fontFamily: 'PlayfairDisplay-Bold',
    color: '#2C1D12',
  },

  subheading: {
    fontSize: 12,
    color: '#5C7262',
    marginTop: 2,
    fontFamily: 'Jost-Medium',
    fontStyle: 'italic',
  },

  proBadge: {
    borderWidth: 1,
    borderColor: '#DD8A4A',
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: '#F4EBDD',
  },

  iconBadge: {
    borderWidth: 1,
    borderColor: '#D4CABB',
    borderRadius: radius.full,
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EEE7DB',
  },

  iconBadgeText: {
    fontSize: 18,
  },

  langBadge: {
    borderWidth: 1,
    borderColor: '#D4CABB',
    borderRadius: radius.full,
    paddingHorizontal: 12,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EEE7DB',
  },

  askFernBadge: {
    borderRadius: radius.full,
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: '#4E7A54',
  },

  askFernBadgeActive: {
    backgroundColor: '#14502B',
  },

  askFernBadgeText: {
    color: '#ECF2E6',
    fontSize: 12,
    fontFamily: 'Jost-Bold',
    letterSpacing: 0.2,
  },

  langBadgeText: {
    color: '#2F4535',
    fontSize: 11,
    fontFamily: 'Jost-Medium',
    letterSpacing: 0.3,
  },

  proBadgeText: {
    color: '#D06F2E',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
    letterSpacing: 0.6,
  },

  voiceBar: {
    backgroundColor: '#1B3D20',
    marginHorizontal: 20,
    borderRadius: 16,
    padding: 14,
    marginBottom: 8,
  },

  voiceTranscript: {
    color: '#D8E7D0',
    fontSize: 12,
    fontStyle: 'italic',
    marginBottom: 4,
    fontFamily: 'Jost-Regular',
  },

  voiceReply: {
    color: '#ECF2E6',
    fontSize: 13,
    fontFamily: 'Jost-Medium',
  },

  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    marginBottom: 8,
  },
  loadingText: {
    fontSize: 12,
    color: '#5C7262',
    fontFamily: 'Jost-Regular',
  },

  mainCardRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
    marginTop: 6,
  },

  mainCard: {
    width: '31%',
    backgroundColor: '#ECF2E6',
    borderRadius: 22,
    minHeight: 50,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    marginBottom: 12,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },

  tierLockBadge: {
    position: 'absolute',
    top: 6,
    right: 5,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    zIndex: 2,
  },
  tierLockBadgeMax: {
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderWidth: 1,
    borderColor: '#4E7A54',
  },
  tierLockBadgePro: {
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  tierLockBadgeText: {
    color: '#F5EFE6',
    fontSize: 6,
    fontFamily: 'Jost-Bold',
    letterSpacing: 0.5,
  },
  tierLockBadgeTextMax: {
    color: '#4E7A54',
  },

  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 10,
    marginTop: -4,
  },

  statCard: {
    width: '48%',
    backgroundColor: '#C8D6BE',
    borderRadius: 18,
    padding: 14,
    minHeight: 100,
    borderWidth: 1,
    borderColor: '#C8D6BE',
  },

  panelCard: {
    marginHorizontal: 20,
    marginTop: 10,
    backgroundColor: '#C8D6BE',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    padding: 16,
  },

  panelHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  panelTitle: {
    color: '#55463A',
    fontSize: 12,
    fontFamily: 'Jost-Bold'
  },

  panelLink: {
    color: '#3F5645',
    fontSize: 14,
    fontFamily: 'Jost-Bold',
  },

  panelSubtleText: {
    marginTop: 10,
    color: '#7E7063',
    fontSize: 12,
    fontStyle: 'italic',
    fontFamily: 'Jost-Medium',
  },

  headerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  scanCircularHeaderBtn: {
    backgroundColor: '#3F5645',
    borderRadius: radius.full,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },

  smallActionBtn: {
    backgroundColor: '#4E7A54',
    borderRadius: radius.full,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },

  smallActionBtnText: {
    color: '#ECF2E6',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },

  storeList: {
    marginTop: 14,
  },

  storeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  storeIconWrap: {
    width: 35,
    height: 35,
    borderRadius: 10,
    backgroundColor: '#3F5645',
    alignItems: 'center',
    justifyContent: 'center',
  },

  storeIcon: {
    fontSize: 16,
  },

  storeInfo: {
    flex: 1,
    minWidth: 0,
  },

  storeName: {
    fontSize: 12,
    color: '#1F130A',
    fontFamily: 'Jost-Bold',
  },

  storeAddress: {
    color: '#866F54',
    fontSize: 8,
    fontFamily: 'Jost-Medium',
  },

  scanCircularBtn: {
    backgroundColor: '#4E7A54',
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  scanCircularBtnText: {
    color: '#ECF2E6',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
  },

  storeDeleteBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#E8BAC0',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4E7E7',
  },

  storeDeleteBtnText: {
    color: '#D2606E',
    fontSize: 12,
    lineHeight: 12,
    fontFamily: 'Jost-Medium',
  },

  storeDivider: {
    marginTop: 8,
    marginBottom: 8,
    height: 1,
    backgroundColor: '#DCCFBF',
  },

  weekCircleRow: {
    marginTop: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  weekCircleCol: {
    alignItems: 'center',
    width: '14.2%',
  },

  weekCircleLabel: {
    color: '#6F5E50',
    fontSize: 10,
    fontFamily: 'Jost-Bold',
    marginBottom: 6,
  },

  weekCircleLabelToday: {
    color: '#E4722A',
  },

  weekCircle: {
    width: 38,
    height: 38,
    borderRadius: 99,
    borderWidth: 2,
    borderColor: '#BFB6AA',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ECF2E6',
  },

  weekCircleToday: {
    borderColor: '#E4722A',
  },

  weekCircleFilled: {
    backgroundColor: '#3F5645',
    borderColor: '#3F5645',
  },

  weekCircleInner: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },

  weekCircleEmoji: {
    fontSize: 20,
    lineHeight: 24,
  },

  weekCircleInnerFilled: {
    backgroundColor: '#2A4E33',
  },

  fernKnowledgeCard: {
    marginHorizontal: 20,
    marginTop: 18,
    backgroundColor: '#3F5645',
    borderRadius: 18,
    padding: 16,
  },

  fernKnowledgeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  fernKnowledgeTitle: {
    color: '#A5C8A2',
    fontSize: 11,
    fontFamily: 'Jost-Bold',
    letterSpacing: 1.5,
  },

  fernEditBtn: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  fernEditText: {
    color: '#EAF3E8',
    fontSize: 11,
    fontFamily: 'Jost-Bold',
  },

  fernKnowledgeRow: {
    marginTop: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  fernKnowledgeItem: {
    width: '47%',
  },

  fernKnowledgeLabel: {
    color: '#B8D2B8',
    fontSize: 12,
    fontFamily: 'Jost-Bold',
  },

  fernKnowledgeValue: {
    color: '#F3F7F3',
    fontSize: 16,
    marginTop: 4,
    fontFamily: 'Jost-Bold',
  },

  toolsHeading: {
    marginTop: 20,
    paddingHorizontal: 20,
    color: '#372C22',
    fontSize: 13,
    fontFamily: 'Jost-Bold',
    letterSpacing: 1.5,
  },

  mainLabel: {
    textAlign: 'center',
    fontSize: 11,
    fontFamily: 'Jost-Bold',
    color: '#F7EFE2',
    lineHeight: 14,
  },

  mainVal: {
    textAlign: 'center',
    fontSize: 26,
    marginBottom: 6,
  },

  statLabel: {
    fontSize: 11,
    fontFamily: 'Jost-Bold',
    color: '#5C7262',
    marginTop: 4
  },

  statVal: {
    fontSize: 35,
    fontFamily: 'Playfair-Medium',
    color: 'rgb(56, 89, 45)',
    marginTop: 6
  },

  suggestedMealsCard: {
    justifyContent: 'center',
    alignItems: 'center',
  },

  suggestedMealsText: {
    fontSize: 13,
    fontFamily: 'Jost-Bold',
    color: 'rgb(56, 89, 45)',
    textAlign: 'center',
  },

  loyaltyCardTitle: {
    fontSize: 11,
    fontFamily: 'Jost-Bold',
    color: '#5C7262',
    letterSpacing: 1,
  },

  loyaltyCardIcon: {
    fontSize: 28,
    textAlign: 'center',
    marginVertical: 8,
    opacity: 0.5,
  },

  loyaltyCardIconLinked: {
    opacity: 1,
  },

  loyaltyCardLink: {
    fontSize: 13,
    fontFamily: 'Jost-Bold',
    color: 'rgb(216, 109, 51)',
    textAlign: 'center',
  },

  loyaltyCardLinkedBadge: {
    fontSize: 13,
    fontFamily: 'Jost-Bold',
    color: 'rgb(56, 89, 45)',
    textAlign: 'center',
  },

  versionTap: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16 },
  versionText: { fontSize: 10, color: '#6B7F66', opacity: 0.45 },
  bottomSpacer: {
    height: 24,
  },

  addStoreBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  addStoreSheet: {
    backgroundColor: '#ECF2E6',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 22,
    maxHeight: '88%',
  },
  addStoreHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  addStoreTitle: {
    fontFamily: 'PlayfairDisplay-Bold',
    color: '#2F4535',
    fontSize: 20,
    lineHeight: 56,
  },
  addStoreCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EEE7DD',
  },
  addStoreCloseText: {
    fontSize: 24,
    color: '#2F4535',
    marginTop: -2,
  },
  addStorePresetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  addStorePresetChip: {
    borderWidth: 2,
    borderColor: '#C8D6BE',
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 40,
    justifyContent: 'center',
    backgroundColor: '#F8F5F0',
  },
  addStorePresetChipActive: {
    backgroundColor: '#1B4F22',
    borderColor: '#1B4F22',
  },
  addStorePresetText: {
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
  },
  addStorePresetTextActive: {
    color: '#FFFFFF',
  },
  addStoreFieldLabel: {
    marginTop: 4,
    marginBottom: 6,
    color: '#5C7262',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
  },
  addStoreInput: {
    borderWidth: 2,
    borderColor: '#C8D6BE',
    borderRadius: 14,
    backgroundColor: '#ECF2E6',
    color: '#2F4535',
    fontFamily: 'Jost-Regular',
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 10,
  },
  addStoreZipRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  addStoreZipInput: {
    flex: 1,
    marginBottom: 0,
  },
  addStoreFindBtn: {
    backgroundColor: '#194D22',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 13,
  },
  addStoreFindBtnDisabled: {
    opacity: 0.65,
  },
  addStoreFindBtnText: {
    color: '#DDE7D5',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
  },
  addStoreResultCard: {
    marginTop: 12,
    borderWidth: 2,
    borderColor: '#C8D6BE',
    borderRadius: 14,
    backgroundColor: '#F0ECE4',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  addStoreResultName: {
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
  },
  addStoreResultAddress: {
    marginTop: 4,
    color: '#7A5E41',
    fontFamily: 'Jost-Regular',
    fontSize: 10,
  },
  addStoreSaveBtn: {
    marginTop: 14,
    backgroundColor: '#1A4C21',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  addStoreSaveBtnDisabled: {
    opacity: 0.65,
  },
  addStoreSaveBtnText: {
    color: '#DDE7D5',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
  },

});

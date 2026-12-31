import React, { useEffect, useMemo, useRef, useState } from 'react';
import { termLabel } from '../utils/terms';
import { WHEEL_ICONS } from '../constants/wheelIcons';
import { useRecipePhoto } from '../components/RecipePhoto';
import {
    ActivityIndicator,
    Alert,
    Image,
    ImageBackground,
    Keyboard,
    KeyboardAvoidingView,
    Linking,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { FEATURED_BLOGGERS, SPECIALTY_ES } from '../constants/featuredBloggers';
import { say } from '../utils/lang';
import { colors, radius, shadow } from '../constants/tokens';
import { useSync } from '../hooks/useSync';
import RecipeDetailModal from '../components/RecipeDetailModal';
import { pickFirst, getRawRecipeId, normalizeRecipe, normalizeAiRecipe } from '../utils/recipeNormalize';
import { fetchRecipeImage, fetchRecipePicture } from '../utils/recipeImage';
import { cache as photoCache } from '../components/MealPlannerImage';
import { addRecipeIngredientsToShoppingList } from '../utils/shoppingListSync';
import { pickPhotoFromCamera, pickPhotoFromLibrary } from '../services/photoPickerService';
import { scanCircular, fetchDealRecipeIdeas, fetchFullRecipeForDealIdea } from '../services/scanCircularService';
import { fetchBloggerFeeds, fetchRecipeFromUrl, checkBloggerSite } from '../services/bloggerFeedService';
import ScanCircularModal from '../components/modals/ScanCircularModal';
import useLanguage from '../hooks/useLanguage';
import { useTour } from '../services/TourContext';
import { Ionicons } from '@expo/vector-icons';
import ImportScreen from './ImportScreen';
import { requestOpenTool } from '../services/toolBus';
import useEntitlement from '../hooks/useEntitlement';
import { FEATURE_TIERS } from '../constants/featureAccess';
import UpgradeGateModal from '../components/UpgradeGateModal';

// A pasted link in the Find box imports instead of searching. Video sites go to the video importer.
const LINK_RE = /^(https?:\/\/|www\.)\S+$|^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i;
const VIDEO_RE = /(tiktok\.com|youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|vimeo\.com|pinterest\.[a-z.]+\/pin)/i;

const AI_SEARCH_URL = 'https://app.clickpickandcook.com/.netlify/functions/ai';

const SEARCH_SYSTEM_PROMPT = 'You are a world-class chef and culinary expert with deep knowledge of celebrity recipes, viral dishes, restaurant classics, and home cooking. The user will give you a search query. IMPORTANT: If the query is not related to food, cooking, ingredients, cuisines, or dishes — respond with exactly: [] (an empty JSON array, nothing else). If it is food-related, respond ONLY with a raw JSON array of 6 recipe objects, no markdown, no backticks, no explanation. SEARCH RULES: (1) If the query mentions a specific person, celebrity, chef, or restaurant — your FIRST result must be that exact named recipe as accurately as possible, followed by 4 closely related variations. (2) If the query is a specific dish — your FIRST result must be the most classic/authentic version, followed by 4 variations. (3) If the query is an ingredient — return 5 distinct dishes featuring it. (4) If the query is a LIST of ingredients (e.g. "garlic clove, chicken and lemons", "ground beef rice peppers") — the person is asking what they can MAKE with them: return real, named dishes a cook would recognise that use those ingredients together (e.g. "Chicken Piccata", "Lemon Garlic Roast Chicken", "Greek Lemon Chicken Soup (Avgolemono)"), never a title that just repeats or strings together the ingredients they typed (NOT "Garlic Clove Chicken with Lemons"). Each dish may add common pantry staples (oil, salt, butter, herbs, broth, rice, pasta) but must feature every ingredient they named. Use matchType "variation" for all of these. (5) THIS RULE BEATS RULES 1 TO 3: if the query names one component, topping, sauce, base or technique that goes on or into something else (e.g. "cold foam", "whipped cream", "pizza dough", "ranch dressing", "buttercream", "simple syrup", "taco seasoning"), every result must be a way to make THAT THING ALONE: the classic version first, then flavors of it (e.g. "Classic Cold Foam", "Vanilla Sweet Cream Cold Foam", "Salted Caramel Cold Foam"). Never a drink or dish that uses it (NOT an iced latte topped with cold foam). Its title, ingredients and steps cover only that thing. Only if the query also names the dish or drink ("cold foam latte") do you give the whole thing. Otherwise, each title must name the whole dish a person would cook, not just one part of it (e.g. "Roasted Potatoes with Lemon-Rosemary Garlic Butter", not "Lemon-Rosemary Garlic Butter"). Each object must have: title, emoji (1 emoji), cuisine, mealType (Breakfast/Lunch/Dinner/Appetizer/Side Dish/Soup/Salad/Snack/Dessert/Sauce/Drinks/Cocktails), time (e.g. "40 min"), difficulty (Easy/Medium/Hard), description (2 sentences), ingredients (string array with QUANTITIES: "2 cups flour", "1 egg", "3 tbsp butter"), instructions (string[] — a COMPLETE method of 5 to 8 separate steps, each one or two sentences, covering EVERY ingredient and every component in the title, including any sauce or side, from prep through serving; never just one step; EVERY RECIPE MUST STAND ON ITS OWN: each step gives the real temperatures, times and actions, and never refers to another recipe or result, never says "as in the classic recipe", "as above", "same as before" or "as directed" — a variation repeats the full method in its own steps; the description never calls it "a twist on the classic"; THE METHOD MUST DO WHAT THE TITLE AND DESCRIPTION SAY: if the title or description says baked, bake, roasted, grilled, fried, braised, smoked or slow-cooked, a step must do exactly that with the real temperature and time (a "Bake" or "roasted" dish has an oven step with degrees and minutes), and every ingredient and finish the description promises (melted cheese, golden crust) must happen in a step), notes (string or ""), photoSearch (a SPECIFIC plain English phrase of 3-5 words that includes the cuisine/style AND key visual distinguishing detail — e.g. "Korean gochujang glazed chicken" not just "grilled chicken", "tandoori chicken naan basmati" not just "grilled chicken" — must be different enough between similar recipes in this same response that photo searches return visually distinct images), matchType ("exact" if this is the specific named recipe the user searched for, "variation" for related recipes).';

function buildSearchUserMessage(query, light) {
    if (light) return `The user searched for: "${query}". Return ONLY a valid JSON array of exactly 3 realistic recipes, each with a short 4-step method.`;
    return `The user searched for: "${query}". Apply the search rules strictly: if this mentions a specific person or named recipe lead with that exact recipe first then 4 close variations. If it is a dish lead with the most authentic classic version then 4 variations. If it is a list of ingredients, return real named dishes those ingredients make together, not titles that repeat the ingredient list. Make all 5 recipes realistic achievable and distinct. Return ONLY valid JSON array of exactly 6 recipes.`;
}

function parseAiRecipeList(rawText) {
    const cleaned = String(rawText || '')
        .trim()
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/, '')
        .trim();

    // Any recipe-like object anywhere in the reply: the AI sometimes wraps the list
    // ({"main": {...}, "variations": [...]}) or names the title "name"/"recipeName".
    const titleOf = (o) => o && typeof o === 'object' && !Array.isArray(o)
        && (o.title || o.name || o.recipeName || o.recipe_name || o.dish || (typeof o.recipe === 'string' ? o.recipe : ''));
    const collect = (node, out, depth = 0) => {
        if (!node || depth > 4) return out;
        if (Array.isArray(node)) { node.forEach((n) => collect(n, out, depth + 1)); return out; }
        if (typeof node === 'object') {
            const t = titleOf(node);
            if (t && (node.ingredients || node.instructions || node.steps || node.method || node.description || node.time)) {
                out.push({ ...node, title: String(t) });
                return out;
            }
            Object.values(node).forEach((v) => collect(v, out, depth + 1));
        }
        return out;
    };
    const fromParsed = (parsed) => {
        if (Array.isArray(parsed) && parsed.every((x) => typeof x === 'string')) return parsed;
        const got = collect(parsed, []);
        if (got.length) return got;
        if (Array.isArray(parsed)) return parsed;
        return null;
    };

    try {
        const got = fromParsed(JSON.parse(cleaned));
        if (got && got.length) return got;
    } catch {}

    // Text around the list, or a reply cut off mid-recipe: keep every complete recipe object, at any depth.
    const out = [];
    const starts = [];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < cleaned.length; i += 1) {
        const ch = cleaned[i];
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') starts.push(i);
        else if (ch === '}' && starts.length) {
            const from = starts.pop();
            try { collect(JSON.parse(cleaned.slice(from, i + 1)), out); } catch {}
        }
    }
    const seen = new Set();
    return out.filter((r) => { const k = String(r.title).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

function SearchResultCard({ recipe, isSaved, savedPhoto, onPress, t }) {
    const photoUrl = useRecipePhoto(recipe.title, recipe.image || savedPhoto || null);
    return (
        <TouchableOpacity activeOpacity={0.9} onPress={onPress} style={[styles.resultCard, shadow.card]}>
            <View style={styles.resultImageWrap}>
                <ImageBackground
                    source={photoUrl ? { uri: photoUrl } : null}
                    style={styles.resultImageBackground}
                >
                    {!photoUrl ? (
                        <Text style={styles.resultEmoji}>{recipe.emoji}</Text>
                    ) : null}
                </ImageBackground>
                {isSaved ? (
                    <View style={styles.savedBadge}>
                        <Text style={styles.savedBadgeText}>{t('results_saved_badge')}</Text>
                    </View>
                ) : null}
            </View>

            <View style={styles.resultBody}>
                <Text style={styles.resultTitle}>{recipe.title}</Text>

                <View style={styles.resultTagsRow}>
                    {recipe.category ? (
                        <View style={styles.resultTag}><Text style={styles.resultTagText}>{termLabel(recipe.category)}</Text></View>
                    ) : null}
                    {recipe.meal ? (
                        <View style={styles.resultTag}><Text style={styles.resultTagText}>{termLabel(recipe.meal)}</Text></View>
                    ) : null}
                    {recipe.time ? (
                        <View style={styles.resultTag}><Text style={styles.resultTagText}>⏱ {recipe.time}</Text></View>
                    ) : null}
                </View>

                {recipe.description ? (
                    <Text style={styles.resultDescription}>{recipe.description}</Text>
                ) : null}

                {isSaved ? (
                    <>
                        <View style={styles.resultDivider} />
                        <Text style={styles.resultSavedNote}>{t('already_saved_indicator')}</Text>
                    </>
                ) : null}
            </View>
        </TouchableOpacity>
    );
}

function ActionButton({ label, icon, dark, onPress, style }) {
    return (
        <TouchableOpacity activeOpacity={0.9} onPress={onPress} style={[styles.actionButton, dark ? styles.actionButtonDark : styles.actionButtonLight, style]}>
            <Text
                numberOfLines={1}
                style={[styles.actionButtonText, dark ? styles.actionButtonTextDark : styles.actionButtonTextLight]}
            >
                {icon ? `${icon} ` : ''}{label}
            </Text>
        </TouchableOpacity>
    );
}

function BloggerCard({ item, onPress }) {
    return (
        <TouchableOpacity style={styles.bloggerCardWrap} activeOpacity={0.85} onPress={onPress}>
            <View style={[styles.bloggerCard, { backgroundColor: item.color }]}>
                <Text style={styles.bloggerEmoji}>{item.emoji}</Text>
            </View>
            <Text style={styles.bloggerName}>{item.name}</Text>
        </TouchableOpacity>
    );
}

function formatTimeAgo(pubDate, t) {
    const date = new Date(pubDate);
    if (Number.isNaN(date.getTime())) return '';

    const diffMs = Date.now() - date.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours < 1) return t('time_ago_just_now');
    if (diffHours < 24) return t('time_ago_hours', { count: diffHours });

    const diffDays = Math.floor(diffHours / 24);
    return t('time_ago_days', { count: diffDays });
}

function BloggerFeedItemRow({ item, t, onPress, isImporting }) {
    return (
        <TouchableOpacity activeOpacity={0.85} style={styles.feedItemRow} onPress={onPress} disabled={isImporting}>
            <View style={styles.feedItemThumbWrap}>
                {item.thumbnail ? (
                    <Image source={{ uri: item.thumbnail }} style={styles.feedItemThumb} resizeMode="cover" />
                ) : (
                    <View style={styles.feedItemThumbFallback}>
                        <Text style={styles.feedItemThumbFallbackIcon}>📰</Text>
                    </View>
                )}
            </View>

            <View style={styles.feedItemBody}>
                <View style={styles.feedItemBadge}>
                    <Text style={styles.feedItemBadgeText}>{t('blogger_new')}</Text>
                </View>
                <Text numberOfLines={2} style={styles.feedItemTitle}>{item.title}</Text>
                <Text style={styles.feedItemTime}>{formatTimeAgo(item.pubDate, t)}</Text>
            </View>

            {isImporting ? (
                <ActivityIndicator size="small" color="#8A6C4B" />
            ) : (
                <Text style={styles.feedItemChevron}>›</Text>
            )}
        </TouchableOpacity>
    );
}

export default function SearchScreen({ user }) {
    const navigation = useNavigation();
    const route = useRoute();
    const { t, locale } = useLanguage();
    const { maybeAutoStart, tourKey: activeTourKey, stepIndex: activeTourStepIndex } = useTour();
    const { data, pull, pushAllFromStorage, pushChangedFromStorage } = useSync(user);

    useEffect(() => {
        maybeAutoStart('find');
    }, []);

    const searchSectionY = useRef({});
    const [searchText, setSearchText] = useState('');
    const [cravingText, setCravingText] = useState('');
    // Import / fridge live on Find (2026-11-30): importOpen = { mode, url?, auto? } shows ImportScreen in place.
    const [importOpen, setImportOpen] = useState(null);
    const [fridgeGate, setFridgeGate] = useState(false);
    // A picture shared to Fern from another app: App.js holds it in sharedPhotoBus and opens Find with this param.
    const sharedAt = route?.params?.sharedPhotoAt;
    useEffect(() => {
        if (sharedAt) setImportOpen({ mode: 'dish', shared: sharedAt });
    }, [sharedAt]);
    const { hasAccess } = useEntitlement();
    const [isBloggersModalOpen, setIsBloggersModalOpen] = useState(false);
    const [bloggerQuery, setBloggerQuery] = useState('');
    const [customBlogUrl, setCustomBlogUrl] = useState('');
    const [addingBlog, setAddingBlog] = useState(false);
    const [followingBloggersLocal, setFollowingBloggersLocal] = useState([]);
    const [expandedBloggerId, setExpandedBloggerId] = useState(null);
    const [bloggerFeedItemsById, setBloggerFeedItemsById] = useState({});
    const [loadingBloggerFeedId, setLoadingBloggerFeedId] = useState(null);
    const [isSearching, setIsSearching] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);
    const [activeQuery, setActiveQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [showOnlyMyRecipes, setShowOnlyMyRecipes] = useState(false);
    const [selectedRecipe, setSelectedRecipe] = useState(null);
    const [noteText, setNoteText] = useState('');
    const [isSavingRecipe, setIsSavingRecipe] = useState(false);
    const [importingFeedItemUrl, setImportingFeedItemUrl] = useState(null);
    const [isScanCircularOpen, setIsScanCircularOpen] = useState(false);
    const [scanCircularStep, setScanCircularStep] = useState('select');
    const [scanCircularPhoto, setScanCircularPhoto] = useState(null);
    const [scanCircularResult, setScanCircularResult] = useState(null);
    const [scanCircularSelectedItem, setScanCircularSelectedItem] = useState(null);
    const [scanCircularDealIdeas, setScanCircularDealIdeas] = useState([]);
    const [isLoadingScanCircularIdeas, setIsLoadingScanCircularIdeas] = useState(false);
    const [isAddingScanCircularItemToList, setIsAddingScanCircularItemToList] = useState(false);
    const [scanCircularRecipeDetailActive, setScanCircularRecipeDetailActive] = useState(false);
    const syncTimerRef = useRef(null);
    const isSyncingRef = useRef(false);
    const scrollRef = useRef(null);

    // "find" tour step -> scroll target: step 1 is the craving/search bar
    // (top); steps 2-3 talk about results and saving one, so scroll to the
    // results section — but only if the user's own live state actually has
    // one (this is a frozen real screen, not staged content; if they haven't
    // searched for anything yet there's nothing to scroll to, so it no-ops).
    useEffect(() => {
        if (activeTourKey !== 'find') return;
        const target = ['top', 'results', 'results'][activeTourStepIndex] || 'top';
        const y = target === 'top' ? 0 : searchSectionY.current[target];
        if (y != null) scrollRef.current?.scrollTo({ y, animated: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeTourKey, activeTourStepIndex]);

    useEffect(() => {
        if (route?.params?.openBloggers) {
            setIsBloggersModalOpen(true);
            navigation.setParams({ openBloggers: false });
        }
    }, [route?.params?.openBloggers, navigation]);

    useEffect(() => {
        const prefillQuery = route?.params?.prefillQuery;
        if (prefillQuery) {
            setSearchText(prefillQuery);
            performSearch(prefillQuery);
            navigation.setParams({ prefillQuery: undefined });
        }
    }, [route?.params?.prefillQuery, navigation]);

    useEffect(() => {
        if (isBloggersModalOpen) {
            pull();
        } else {
            setExpandedBloggerId(null);
        }
    }, [isBloggersModalOpen, pull]);

    useFocusEffect(
        useMemo(() => () => {
            pull();
        }, [pull])
    );

    useEffect(() => {
        return () => {
            if (syncTimerRef.current) {
                clearTimeout(syncTimerRef.current);
            }
        };
    }, []);

    const normalizeBlogger = (item) => {
        const featured = FEATURED_BLOGGERS.find((b) => b.id === item?.id || b.name === item?.name);
        return {
            id: item?.id || featured?.id,
            url: item?.url || featured?.url || '',
            name: item?.name || featured?.name || t('unknown_blogger_label'),
            color: item?.color || featured?.color || '#4A7C2F',
            emoji: item?.emoji || featured?.emoji || '🍽',
            specialty: item?.specialty || featured?.specialty || t('food_recipes_label'),
        };
    };

    useEffect(() => {
        const source = Array.isArray(data.followers) ? data.followers : [];
        const hasPendingSync = Boolean(syncTimerRef.current);
        if (hasPendingSync || isSyncingRef.current) {
            console.log('[bloggers-sync] ignoring remote update while local sync is pending', {
                remoteCount: source.length,
                pending: hasPendingSync,
                syncing: isSyncingRef.current,
            });
            return;
        }

        console.log('[bloggers-sync] applying remote followers', {
            count: source.length,
            ids: source.map((b) => b?.id).filter(Boolean),
        });
        setFollowingBloggersLocal(source.map(normalizeBlogger));
    }, [data.followers]);

    const persistFollowedBloggersLocal = async (nextFollowed) => {
        setFollowingBloggersLocal(nextFollowed);

        await AsyncStorage.setItem('cpc_followed_bloggers', JSON.stringify(nextFollowed));
        const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
        await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({
            ...cache,
            followers: nextFollowed,
        }));
    };

    const scheduleBloggersSync = (nextFollowed, reason) => {
        if (syncTimerRef.current) {
            clearTimeout(syncTimerRef.current);
        }

        console.log('[bloggers-sync] queued sync in 2000ms', {
            reason,
            count: nextFollowed.length,
            ids: nextFollowed.map((b) => b.id),
        });

        syncTimerRef.current = setTimeout(async () => {
            syncTimerRef.current = null;
            isSyncingRef.current = true;

            try {
                console.log('[bloggers-sync] uploading followed_bloggers', {
                    count: nextFollowed.length,
                    ids: nextFollowed.map((b) => b.id),
                });
                await pushAllFromStorage();

                console.log('[bloggers-sync] upload complete, pulling latest from backend');
                await pull();
                console.log('[bloggers-sync] pull complete after upload');
            } catch (e) {
                console.log('[bloggers-sync] upload/pull failed', e?.message || e);
                Alert.alert(t('sync_error'), t('sync_bloggers_error_desc'));
            } finally {
                isSyncingRef.current = false;
            }
        }, 2000);
    };

    const followingBloggers = followingBloggersLocal;
    const followingIds = useMemo(
        () => new Set(followingBloggers.map((b) => b.id)),
        [followingBloggers]
    );

    const visibleBloggers = [...followingBloggers.filter((b) => String(b.id).startsWith('c_')), ...FEATURED_BLOGGERS].filter((blogger) => {
        const q = bloggerQuery.trim().toLowerCase();
        if (!q) return true;
        return blogger.name.toLowerCase().includes(q) || blogger.specialty.toLowerCase().includes(q);
    });

    const savedRecipes = useMemo(
        () => (Array.isArray(data.recipes) ? data.recipes : []).map(normalizeRecipe),
        [data.recipes]
    );

    const findSavedRecipeByTitle = (title) => {
        const target = String(title || '').trim().toLowerCase();
        if (!target) return null;
        return savedRecipes.find((recipe) => recipe.title.trim().toLowerCase() === target) || null;
    };

    const isResultSaved = (title) => Boolean(findSavedRecipeByTitle(title));
    const savedPhotoFor = (title) => {
        const mine = findSavedRecipeByTitle(title);
        return (mine && ((mine.photos && mine.photos[0]) || mine.image)) || null;
    };

    const visibleResults = useMemo(() => {
        let results = showOnlyMyRecipes
            ? searchResults.filter((recipe) => isResultSaved(recipe.title))
            : searchResults;

        // Deduplicate by ID — backend may send same recipe multiple times
        const seen = new Set();
        return results.filter((recipe) => {
            if (seen.has(recipe.id)) return false;
            seen.add(recipe.id);
            return true;
        });
    }, [searchResults, showOnlyMyRecipes, savedRecipes]);

    const savedCountInResults = useMemo(
        () => searchResults.filter((recipe) => isResultSaved(recipe.title)).length,
        [searchResults, savedRecipes]
    );

    const selectedIsSaved = useMemo(
        () => Boolean(selectedRecipe && findSavedRecipeByTitle(selectedRecipe.title)),
        [selectedRecipe, savedRecipes]
    );

    const performSearch = async (query) => {
        setActiveQuery(query);
        setHasSearched(true);
        setShowOnlyMyRecipes(false);
        setSearchResults([]);
        setIsSearching(true);
        scrollRef.current?.scrollTo({ y: 0, animated: false });

        try {
            const askAi = async (light) => {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 40000);
                try {
                    const res = await fetch(AI_SEARCH_URL, {
                        method: 'POST',
                        signal: controller.signal,
                        headers: {
                            'Content-Type': 'application/json',
                            'User-Agent': 'FernApp/1.0 (myaifern.com)',
                        },
                        body: JSON.stringify({
                            system: SEARCH_SYSTEM_PROMPT,
                            messages: [{ role: 'user', content: buildSearchUserMessage(query, light) }],
                            feature: 'recipe_search',
                            userId: user?.id || '',
                            token: user?.token,
                            locale: locale,
                        }),
                    });
                    if (!res.ok) throw new Error(`ai ${res.status}`);
                    const json = await res.json();
                    const rawText = Array.isArray(json?.content)
                        ? json.content.filter((p) => p?.type === 'text' || typeof p?.text === 'string').map((p) => p.text || '').join('')
                        : (json?.message || json?.reply || '[]');
                    // The AI sometimes sends a bare name, or `name` instead of `title`; and sometimes an
                    // empty object. Fix the first two and drop anything with no title (no "Untitled recipe" card).
                    const list = parseAiRecipeList(rawText)
                        .map((r) => (typeof r === 'string' ? { title: r } : r))
                        .map((r) => (r && typeof r === 'object' ? { ...r, title: r.title || r.name || r.recipe || r.dish || '' } : null))
                        .filter((r) => r && String(r.title).trim())
                        .map(normalizeAiRecipe);
                    if (list.length === 0) console.warn(`[Find] unreadable AI reply (${rawText.length} chars): ${String(rawText).slice(0, 160)} ... ${String(rawText).slice(-80)}`);
                    return list;
                } finally {
                    clearTimeout(timer);
                }
            };

            let recipes = [];
            let lastError = null;
            for (let attempt = 0; attempt < 2 && recipes.length === 0; attempt += 1) {
                try {
                    recipes = await askAi(attempt > 0);
                    lastError = null;
                } catch (err) {
                    lastError = err;
                }
            }
            if (recipes.length === 0) {
                // The AI gave nothing: show saved recipes that really match the search (most of its words,
                // title words count most). One shared word ("lasagna") is not a match.
                const words = String(query).toLowerCase().replace(/short\s+rib/g, 'shortrib').split(/[^a-z\u00c0-\u024f]+/).filter((w) => w.length > 2 && !['and', 'the', 'with', 'for', 'personal', 'recipe', 'recipes', 'easy', 'best', 'homemade'].includes(w));
                const need = Math.max(1, Math.ceil(words.length * 0.6));
                const mine = savedRecipes.map((r) => {
                    // Spaces dropped so "shortrib" finds "short rib".
                    const title = String(r.title || '').toLowerCase().replace(/[\s-]+/g, '');
                    const ing = (r.ingredients || []).join(' ').toLowerCase().replace(/[\s-]+/g, '');
                    let hits = 0; let score = 0;
                    words.forEach((w) => {
                        const stem = w.replace(/s$/, '');
                        if (title.includes(stem)) { hits += 1; score += 3; } else if (ing.includes(stem)) { hits += 1; score += 1; }
                    });
                    return { r, hits, score };
                }).filter((x) => words.length > 0 && x.hits >= need)
                    .sort((a, b) => b.score - a.score)
                    .slice(0, 12)
                    .map((x) => x.r);
                if (mine.length > 0) {
                    setSearchResults(mine);
                    return;
                }
                if (lastError) throw lastError;
            }
            // The cards' own by-title photo lookup stays out of the way: loadImageFor below decides each photo.
            recipes.forEach((r) => { if (!photoCache.has(r.title)) photoCache.set(r.title, null); });
            setSearchResults(recipes);

            // Emoji is just a placeholder until each recipe's real photo loads in.
            const loadImageFor = async (recipe) => {
                // A picture made for this exact dish (AI; made once per title on the server, then reused).
                // If it can't be made the card keeps its emoji: no picture beats a wrong stock photo.
                // A saved recipe with the same title already has its own photo: use that.
                const mine = findSavedRecipeByTitle(recipe.title);
                let url = (mine && ((mine.photos && mine.photos[0]) || mine.image)) || null;
                if (!url) {
                    const realIngredients = (recipe.ingredients || []).filter((x) => typeof x === 'string' && !/^(no ingredients listed|todavía no hay ingredientes)/i.test(x));
                    const made = await fetchRecipePicture(recipe.title, recipe.description, realIngredients);
                    url = made.url || null;
                    if (!url) console.warn('[recipe-picture]', recipe.title, made.error);
                }
                // Picture could not be made: try the stock photo search (which tries the AI picture once more).
                if (!url) url = await fetchRecipeImage(recipe.title).catch(() => null);
                photoCache.set(recipe.title, url);
                if (!url) return;
                const withImage = (r) => (r.id === recipe.id ? { ...r, image: url, _cloudPhotos: [url] } : r);
                setSearchResults((prev) => prev.map(withImage));
                setSelectedRecipe((prev) => (prev && prev.id === recipe.id ? withImage(prev) : prev));
            };
            recipes.forEach((recipe) => { loadImageFor(recipe); });
        } catch (e) {
            console.warn('[ai-search] request failed', e);
            Alert.alert(t('search_failed'), t('ai_search_failed_desc'));
        } finally {
            setIsSearching(false);
        }
    };

    const runSearch = async () => {
        const query = searchText.trim();
        if (!query) {
            Alert.alert(t('search_alert_title'), t('search_alert_desc'));
            return;
        }
        // A bare link, or share text with a link in it ("Check this out https://…").
        const link = LINK_RE.test(query) ? query : ((query.match(/https?:\/\/\S+/i) || [])[0] || '');
        if (link) {
            setSearchText('');
            setImportOpen({ mode: VIDEO_RE.test(link) ? 'video' : 'url', url: link, auto: true });
            return;
        }

        setSearchText('');
        await performSearch(query);
    };

    const runSuggestSomething = async () => {
        await performSearch('dinner idea');
    };

    const resetSearch = () => {
        setHasSearched(false);
        setSearchResults([]);
        setActiveQuery('');
        setShowOnlyMyRecipes(false);
        scrollRef.current?.scrollTo({ y: 0, animated: false });
    };

    const openSearchResultDetail = (recipe) => {
        const matched = findSavedRecipeByTitle(recipe.title);
        setSelectedRecipe(matched || recipe);
        setNoteText(matched?.note ?? '');
    };

    const syncRecipeCache = async (nextSaved) => {
        const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
        await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, recipes: nextSaved }));
    };

    // "Save a second copy" from the already-saved popup (see RecipeDetailModal).
    const persistSelectedRecipeCopy = async () => {
        if (!selectedRecipe) return false;
        setIsSavingRecipe(true);
        try {
            const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
            const baseSaved = Array.isArray(storedSaved) ? storedSaved : (Array.isArray(data.recipes) ? data.recipes : []);
            const updatedSaved = [
                ...baseSaved,
                {
                    id: `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    title: `${selectedRecipe.title} ${t('recipe_copy_suffix')}`,
                    emoji: selectedRecipe.emoji,
                    cuisine: selectedRecipe.category,
                    mealType: selectedRecipe.meal,
                    time: selectedRecipe.time,
                    difficulty: selectedRecipe.difficulty,
                    description: selectedRecipe.description,
                    ingredients: selectedRecipe.ingredients,
                    instructions: selectedRecipe.methodSteps,
                    note: noteText.trim(),
                    photoSearch: selectedRecipe.photoSearch || '',
                    _cloudPhotos: selectedRecipe.image ? [selectedRecipe.image] : [],
                },
            ];
            await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
            await syncRecipeCache(updatedSaved);
            await pushAllFromStorage();
            await pull();
            return true;
        } catch (e) {
            console.warn('[ai-search] save recipe copy failed', e);
            Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
            return false;
        } finally {
            setIsSavingRecipe(false);
        }
    };

    const persistSelectedRecipeNote = async () => {
        if (!selectedRecipe) return;

        const trimmed = noteText.trim();
        setIsSavingRecipe(true);
        try {
            const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
            const baseSaved = Array.isArray(storedSaved)
                ? storedSaved
                : (Array.isArray(data.recipes) ? data.recipes : []);

            const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();
            const existingIndex = baseSaved.findIndex((item) => {
                const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
                return itemTitle && itemTitle === selectedTitle;
            });

            let updatedSaved;
            if (existingIndex >= 0) {
                updatedSaved = baseSaved.map((item, idx) => {
                    if (idx !== existingIndex) return item;
                    const { notes, myNote, ...rest } = item;
                    return { ...rest, note: trimmed };
                });
            } else {
                updatedSaved = [
                    ...baseSaved,
                    {
                        id: `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        title: selectedRecipe.title,
                        emoji: selectedRecipe.emoji,
                        cuisine: selectedRecipe.category,
                        mealType: selectedRecipe.meal,
                        time: selectedRecipe.time,
                        difficulty: selectedRecipe.difficulty,
                        description: selectedRecipe.description,
                        ingredients: selectedRecipe.ingredients,
                        instructions: selectedRecipe.methodSteps,
                        note: trimmed,
                        photoSearch: selectedRecipe.photoSearch || '',
                        _cloudPhotos: selectedRecipe.image ? [selectedRecipe.image] : [],
                    },
                ];
            }

            await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
            await syncRecipeCache(updatedSaved);

            await pushAllFromStorage();
            setSelectedRecipe(null);
            await pull();
        } catch (e) {
            console.warn('[ai-search] save recipe failed', e);
            Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
        } finally {
            setIsSavingRecipe(false);
        }
    };

    // Add / replace the photos of the open recipe. Saves the recipe first if it
    // is not in the library yet. Keeps the viewer open (patches in place).
    const writeSelectedRecipePhotos = async (mode, value) => {
        if (!selectedRecipe) return;
        try {
            const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
            const baseSaved = Array.isArray(storedSaved) ? storedSaved : (Array.isArray(data.recipes) ? data.recipes : []);
            const target = String(selectedRecipe.title || '').trim().toLowerCase();
            const titleOf = (item) => String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
            const currentPhotos = (item) => {
                let list = Array.isArray(item?._cloudPhotos) ? item._cloudPhotos.filter((u) => typeof u === 'string' && u) : [];
                if (!list.length && typeof item?._photoUrl === 'string' && /^https?:\/\//i.test(item._photoUrl)) list = [item._photoUrl];
                return list;
            };
            let found = false;
            let nextSaved = baseSaved.map((item) => {
                if (!target || titleOf(item) !== target) return item;
                found = true;
                return { ...item, _cloudPhotos: mode === 'set' ? value : [...currentPhotos(item), value] };
            });
            if (!found) {
                const d = selectedRecipe;
                const base = (d.photos && d.photos.length) ? d.photos : (d.image && /^https?:\/\//i.test(d.image) ? [d.image] : []);
                nextSaved = [...baseSaved, {
                    id: `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    title: d.title,
                    emoji: d.emoji,
                    cuisine: d.category,
                    mealType: d.meal,
                    time: d.time,
                    difficulty: d.difficulty,
                    description: d.description,
                    ingredients: d.ingredients,
                    instructions: d.methodSteps,
                    note: noteText.trim(),
                    photoSearch: d.photoSearch || '',
                    _cloudPhotos: mode === 'set' ? value : [...base, value],
                    _bookIds: [],
                }];
            }
            await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
            await syncRecipeCache(nextSaved);
            const mine = nextSaved.find((item) => titleOf(item) === target);
            const finalPhotos = mine ? currentPhotos(mine) : [];
            setSelectedRecipe((prev) => (prev ? { ...prev, image: finalPhotos[0] || null, photos: finalPhotos } : prev));
            await pushAllFromStorage();
            await pull();
        } catch (e) {
            console.warn('[ai-search] photo save failed', e);
            Alert.alert(t('save_failed'), String(e?.message || t('save_recipe_failed_desc')));
        }
    };

    // Deliberately does NOT close selectedRecipe on success (unlike
    // persistSelectedRecipeNote above) — this runs from inside
    // SaveToCookbookModal, a second Modal nested within RecipeDetailModal's
    // own Modal. Closing the outer detail view while that inner modal is
    // still tearing down leaves RN's native modal stack broken/unresponsive
    // on iOS, so it patches selectedRecipe in place instead.
    const persistSelectedRecipeToCookbook = async ({ bookId, cuisine, mealType }) => {
        if (!selectedRecipe) return;

        setIsSavingRecipe(true);
        try {
            const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
            const baseSaved = Array.isArray(storedSaved)
                ? storedSaved
                : (Array.isArray(data.recipes) ? data.recipes : []);

            const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();
            const existingIndex = baseSaved.findIndex((item) => {
                const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
                return itemTitle && itemTitle === selectedTitle;
            });

            let updatedSaved;
            if (existingIndex >= 0) {
                updatedSaved = baseSaved.map((item, idx) => {
                    if (idx !== existingIndex) return item;
                    const { _bookId: _oldBook, ...rest } = item;
                    return {
                        ...rest,
                        cuisine: cuisine || item.cuisine,
                        mealType: mealType || item.mealType,
                        _bookIds: bookId ? [bookId] : [],
                    };
                });
            } else {
                updatedSaved = [
                    ...baseSaved,
                    {
                        id: `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        title: selectedRecipe.title,
                        emoji: selectedRecipe.emoji,
                        cuisine: cuisine || selectedRecipe.category,
                        mealType: mealType || selectedRecipe.meal,
                        time: selectedRecipe.time,
                        difficulty: selectedRecipe.difficulty,
                        description: selectedRecipe.description,
                        ingredients: selectedRecipe.ingredients,
                        instructions: selectedRecipe.methodSteps,
                        note: noteText.trim(),
                        photoSearch: selectedRecipe.photoSearch || '',
                        _cloudPhotos: selectedRecipe.image ? [selectedRecipe.image] : [],
                        _bookIds: bookId ? [bookId] : [],
                    },
                ];
            }

            await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
            await syncRecipeCache(updatedSaved);

            // Upload in the background: waiting for push + pull (up to ~100 s on a weak signal)
            // left the cookbook sheet greyed out and looking stuck.
            pushChangedFromStorage({ saved: updatedSaved }).then(() => pull()).catch(() => {});

            setSelectedRecipe((current) => (
                current && current.title === selectedRecipe.title
                    ? { ...current, category: cuisine || current.category, meal: mealType || current.meal, bookIds: bookId ? [String(bookId)] : [] }
                    : current
            ));
        } catch (e) {
            console.warn('[ai-search] save recipe to cookbook failed', e);
            Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
        } finally {
            setIsSavingRecipe(false);
        }
    };

    const handleAddSelectedRecipeToShoppingList = async () => {
        if (!selectedRecipe) return;

        const ingredients = Array.isArray(selectedRecipe.ingredients) ? selectedRecipe.ingredients : [];
        if (!ingredients.length) {
            Alert.alert(t('no_items'), t('no_items_desc'));
            return;
        }

        setIsSavingRecipe(true);
        try {
            const existingItems = Array.isArray(data.shopping) ? data.shopping : [];
            const { addedCount, checkedCount } = await addRecipeIngredientsToShoppingList(selectedRecipe, existingItems);

            await pushAllFromStorage();
            await pull();

            // (no success popup: the viewer closes and the app opens the list)
        } catch (e) {
            console.warn('[ai-search] add to shopping list failed', e);
            Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
        } finally {
            setIsSavingRecipe(false);
        }
    };

    const handleDeleteSelectedRecipe = async () => {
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
                        setIsSavingRecipe(true);
                        try {
                            const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
                            const baseSaved = Array.isArray(storedSaved)
                                ? storedSaved
                                : (Array.isArray(data.recipes) ? data.recipes : []);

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

                            await pushChangedFromStorage({ saved: nextSaved });
                            setSelectedRecipe(null);
                            await pull();
                        } catch (e) {
                            console.warn('[ai-search] delete recipe failed', e);
                            Alert.alert(t('delete_recipe_failed_title'), t('delete_recipe_failed_desc'));
                        } finally {
                            setIsSavingRecipe(false);
                        }
                    },
                },
            ]
        );
    };

    const openFridge = () => {
        if (!hasAccess(FEATURE_TIERS.fridge_challenge)) { setFridgeGate(true); return; }
        // The fridge tool's state lives on Home; it opens there and comes back to Find when closed.
        navigation.navigate('Home');
        setTimeout(() => requestOpenTool('fridge_challenge', { returnTo: 'Find' }), 250);
    };

    const runCraving = () => {
        const query = cravingText.trim();
        Alert.alert(
            t('ask_fern_craving_title'),
            query ? t('ask_fern_craving_thinking', { query }) : t('ask_fern_craving_empty')
        );
    };

    const toggleFollow = async (blogger) => {
        const bloggerId = blogger.id;
        const removing = followingIds.has(bloggerId);
        const next = removing
            ? followingBloggers.filter((item) => item.id !== bloggerId)
            : [...followingBloggers, blogger];

        try {
            console.log('[bloggers-sync] local change', {
                action: removing ? 'delete' : 'add',
                bloggerId,
                bloggerName: blogger.name,
                nextCount: next.length,
            });
            await persistFollowedBloggersLocal(next);
            scheduleBloggersSync(next, removing ? 'delete' : 'add');
        } catch {
            Alert.alert(t('sync_error'), t('sync_bloggers_error_desc'));
        }
    };

    // "Add your own blogger": paste a site address, we confirm it has a feed, then follow it like any other blogger.
    const addCustomBlogger = async () => {
        if (addingBlog) return;
        let raw = customBlogUrl.trim();
        if (!raw) return;
        if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
        let host = '';
        try { host = new URL(raw).hostname.replace(/^www\./i, ''); } catch (e) { host = ''; }
        if (!host || !host.includes('.')) {
            Alert.alert(t('blogger_add_failed_title'), t('blogger_add_failed_desc'));
            return;
        }
        const origin = `https://${host}`;
        const id = `c_${host.replace(/[^a-z0-9]/gi, '_')}`;
        if (followingIds.has(id)) {
            Alert.alert(t('blogger_add_failed_title'), t('blogger_add_already'));
            return;
        }
        setAddingBlog(true);
        try {
            const result = await checkBloggerSite(origin);
            if (!result?.ok) {
                Alert.alert(t('blogger_add_failed_title'), t('blogger_add_failed_desc'));
                return;
            }
            const base = host.split('.')[0].replace(/[-_]+/g, ' ');
            const name = base.replace(/\b\w/g, (c) => c.toUpperCase());
            await toggleFollow({ id, url: origin, name, color: '#4A7C2F', emoji: '📰', specialty: host });
            setCustomBlogUrl('');
        } catch (e) {
            Alert.alert(t('blogger_add_failed_title'), t('blogger_add_failed_desc'));
        } finally {
            setAddingBlog(false);
        }
    };

    const openBloggerRecipes = async (blogger) => {
        try {
            await Linking.openURL(blogger.url);
        } catch {
            Alert.alert(t('recipes_tab'), t('open_recipes_failed_desc', { url: blogger.url }));
        }
    };

    const openBloggerFeedItem = async (item) => {
        if (importingFeedItemUrl) return;
        setImportingFeedItemUrl(item.url);
        try {
            const fullRecipe = await fetchRecipeFromUrl({ url: item.url, locale });
            const normalized = normalizeAiRecipe(fullRecipe, 0);
            if (item.thumbnail) {
                normalized.image = item.thumbnail;
                normalized._cloudPhotos = [item.thumbnail];
            }
            normalized.sourceUrl = fullRecipe.sourceUrl || item.url;
            setSelectedRecipe(normalized);
            setNoteText('');
        } catch (e) {
            console.warn('[blogger-feed] recipe import failed', e);
            Alert.alert(
                t('blogger_import_failed_title'),
                t('blogger_import_failed_desc'),
                [
                    { text: t('cancel_btn'), style: 'cancel' },
                    { text: t('blogger_view_on_site'), onPress: () => Linking.openURL(item.url) },
                ]
            );
        } finally {
            setImportingFeedItemUrl(null);
        }
    };

    const handleToggleBloggerFeed = async (blogger) => {
        if (expandedBloggerId === blogger.id) {
            setExpandedBloggerId(null);
            return;
        }

        setExpandedBloggerId(blogger.id);
        if (bloggerFeedItemsById[blogger.id] || loadingBloggerFeedId === blogger.id) return;

        setLoadingBloggerFeedId(blogger.id);
        try {
            const feeds = await fetchBloggerFeeds([blogger]);
            const items = feeds.find((feed) => feed.bloggerId === blogger.id)?.items || [];
            setBloggerFeedItemsById((prev) => ({ ...prev, [blogger.id]: items }));
        } catch (e) {
            console.warn('[blogger-feed] fetch failed', e);
            Alert.alert(t('sync_error'), t('blogger_feed_error_desc'));
            setExpandedBloggerId(null);
        } finally {
            setLoadingBloggerFeedId(null);
        }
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
            console.warn('[scan-circular] scan failed', e);
            Alert.alert(t('scan_circular_scan_failed_title'), t('scan_circular_scan_failed_desc'));
            setScanCircularStep('select');
        }
    };

    const handleScanCircularAnother = () => {
        resetScanCircularModal();
    };

    const handleScanCircularAskFern = () => {
        closeScanCircularModal();
        Alert.alert(t('ask_fern_btn'), t('ask_fern_stub_desc'));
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
            console.warn('[scan-circular] deal ideas failed', e);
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
            console.warn('[scan-circular] add item to list failed', e);
            Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
        } finally {
            setIsAddingScanCircularItemToList(false);
        }
    };

    const handleRegenerateScanCircularIdeas = () => {
        if (scanCircularSelectedItem) loadScanCircularDealIdeas(scanCircularSelectedItem);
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
            const normalized = normalizeAiRecipe(fullRecipe, 0);

            setScanCircularRecipeDetailActive(true);
            setIsScanCircularOpen(false);
            setSelectedRecipe(normalized);
            setNoteText('');

            const imageQuery = `${fullRecipe.title || ''} ${fullRecipe.cuisine || ''} food`.trim();
            const imageUrl = await fetchRecipeImage(imageQuery, user?.token);
            if (!imageUrl) return;
            setSelectedRecipe((current) => (
                current && current.id === normalized.id ? { ...current, image: imageUrl, _cloudPhotos: [imageUrl] } : current
            ));
        } catch (e) {
            console.warn('[scan-circular] full recipe failed', e);
            Alert.alert(t('scan_circular_recipe_failed_title'), t('scan_circular_recipe_failed_desc'));
        }
    };

    const closeSelectedRecipeDetail = () => {
        setSelectedRecipe(null);
        if (scanCircularRecipeDetailActive) {
            setScanCircularRecipeDetailActive(false);
            setIsScanCircularOpen(true);
        }
    };

    if (importOpen) {
        return (
            <ImportScreen
                user={user}
                initialMode={importOpen.mode}
                initialUrl={importOpen.url}
                autoStart={!!importOpen.auto}
                sharedAt={importOpen.shared}
                key={importOpen.shared ? `shared-${importOpen.shared}` : 'import'}
                onBack={() => setImportOpen(null)}
                onImported={(info) => {
                    setImportOpen(null);
                    // Done opens the recipe that was just saved, like the old Import screen did.
                    if (info && info.id != null) {
                        navigation.navigate('Recipes', { openTab: 'recipes', openRecipeId: String(info.id), openRecipeTitle: info.title, requestKey: Date.now() });
                    }
                }}
            />
        );
    }

    return (
        <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
            <LinearGradient colors={['#FBF7EF', '#F7F1E6', '#ECF2E6']} style={styles.background}>
                <View style={styles.glowOne} />
                <View style={styles.glowTwo} />

                <ScrollView
                    ref={scrollRef}
                    contentContainerStyle={[styles.content, hasSearched ? styles.contentSearched : null]}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentInsetAdjustmentBehavior="never"
                    automaticallyAdjustContentInsets={false}
                >

                    {!hasSearched ? (
                        <>
                            <View style={styles.hero}>
                                <View style={styles.wordmarkRow}>
                                    <Image source={WHEEL_ICONS.find} style={styles.heroIcon} resizeMode="contain" />
                                    <Text style={styles.wordmark}>fern</Text>
                                </View>
                                <Text style={styles.tagline}>{t('tagline')}</Text>
                            </View>

                            <Text style={styles.title}>
                                <Text style={styles.titleMain}>{t('cooking_tonight_line1')}</Text>
                                <Text style={styles.titleAccent}>{t('cooking_tonight_accent1')}</Text>
                                <Text style={styles.titleMain}>{'\n'}</Text>
                                <Text style={styles.sdad}>{t('cooking_tonight_accent2')}</Text>
                            </Text>

                            <Text style={styles.subtitle}>
                                {t('find_subtitle')}
                            </Text>

                            <View style={styles.searchCard}>
                                <TextInput
                                    value={searchText}
                                    onChangeText={setSearchText}
                                    placeholder={t('find_box_placeholder')}
                                    placeholderTextColor="#C7B59E"
                                    style={styles.searchInput}
                                    returnKeyType="search"
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    onSubmitEditing={runSearch}
                                />
                                <TouchableOpacity activeOpacity={0.9} onPress={runSearch} style={styles.searchButton}>
                                    <Text style={styles.searchButtonText}>{t('search_btn')}</Text>
                                </TouchableOpacity>
                            </View>

                            <Text style={styles.addFromLabel}>{t('find_add_from')}</Text>
                            <View style={styles.addGrid}>
                                {[
                                    { key: 'card', icon: 'camera-outline', label: t('find_btn_card'), onPress: () => setImportOpen({ mode: 'card' }) },
                                    { key: 'dish', icon: 'restaurant-outline', label: t('find_btn_dish'), onPress: () => setImportOpen({ mode: 'dish' }) },
                                    { key: 'fridge', icon: 'snow-outline', label: t('find_btn_fridge'), onPress: openFridge },
                                    { key: 'text', icon: 'document-text-outline', label: t('find_btn_text'), onPress: () => setImportOpen({ mode: 'text' }) },
                                ].map((b) => (
                                    <TouchableOpacity key={b.key} activeOpacity={0.85} onPress={b.onPress} style={styles.addTile}>
                                        <Ionicons name={b.icon} size={20} color="#3F5645" />
                                        <Text style={styles.addTileText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{b.label}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <View style={styles.quickActionsRow}>
                                <ActionButton
                                    label={t('find_btn_surprise')}
                                    icon="✨"
                                    dark
                                    onPress={runSuggestSomething}
                                    style={styles.quickActionRight}
                                />
                            </View>

                            <View style={styles.sectionHeader}>
                                <Text style={styles.sectionTitle}>{t('food_bloggers_title')}</Text>
                                {/* <View style={styles.sectionHeaderActions}>
                                    <ActionButton
                                        label={t('ask_fern_btn')}
                                        icon="🌿"
                                        dark={false}
                                        onPress={() => Alert.alert(t('ask_fern_btn'), t('ask_fern_stub_desc'))}
                                        style={styles.askFernButton}
                                    />
                                    <TouchableOpacity activeOpacity={0.85} onPress={() => setIsBloggersModalOpen(true)}>
                                        <Text style={styles.manageLink}>{t('manage_link')}</Text>
                                    </TouchableOpacity>
                                </View> */}
                            </View>

                            <View style={styles.bloggersRow}>
                                {followingBloggers.map((item) => (
                                    <BloggerCard key={item.id} item={item} onPress={() => setIsBloggersModalOpen(true)} />
                                ))}

                                <TouchableOpacity style={styles.bloggerCardWrap} activeOpacity={0.85} onPress={() => setIsBloggersModalOpen(true)}>
                                    <View style={[styles.bloggerCard, styles.followCard]}>
                                        <Text style={styles.followPlus}>+</Text>
                                    </View>
                                    <Text style={styles.bloggerName}>{t('follow_btn')}</Text>
                                </TouchableOpacity>
                            </View>
                        </>
                    ) : (
                        <View
                            style={styles.resultsWrap}
                            onLayout={(e) => { searchSectionY.current.results = e.nativeEvent.layout.y; }}
                        >
                            <View style={styles.resultsHeaderRow}>
                                <View style={styles.resultsHeaderTextWrap}>
                                    <Text style={styles.resultsHeaderTitle}>
                                        {t('results_title', {
                                            query: activeQuery.toUpperCase(),
                                            savedCount: savedCountInResults,
                                            aiCount: Math.max(0, searchResults.length - savedCountInResults),
                                        })}
                                    </Text>
                                </View>
                                <TouchableOpacity activeOpacity={0.85} onPress={resetSearch} style={styles.newSearchBtn}>
                                    <Text style={styles.newSearchBtnText}>{t('new_search_btn')}</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.filterPillRow}>
                                <View style={styles.filterPillLine} />
                                <TouchableOpacity
                                    activeOpacity={0.85}
                                    onPress={() => setShowOnlyMyRecipes((v) => !v)}
                                    style={[styles.filterPill, showOnlyMyRecipes ? styles.filterPillActive : null]}
                                >
                                    <Text style={styles.filterPillText}>{t('from_my_recipes_filter')}</Text>
                                </TouchableOpacity>
                                <View style={styles.filterPillLine} />
                            </View>

                            {isSearching ? (
                                <View style={styles.loadingWrap}>
                                    <ActivityIndicator color={'#3F5645'} />
                                    <Text style={styles.loadingText}>{t('searching_results', { query: activeQuery })}</Text>
                                </View>
                            ) : visibleResults.length ? (
                                <View style={styles.resultsList}>
                                    {visibleResults.map((recipe) => (
                                        <SearchResultCard
                                            key={recipe.id}
                                            recipe={recipe}
                                            isSaved={isResultSaved(recipe.title)}
                                            savedPhoto={savedPhotoFor(recipe.title)}
                                            onPress={() => openSearchResultDetail(recipe)}
                                            t={t}
                                        />
                                    ))}
                                </View>
                            ) : (
                                <View style={styles.emptyResultsWrap}>
                                    <Text style={styles.emptyResultsTitle}>
                                        {showOnlyMyRecipes ? t('no_saved_recipes') : t('no_recipes_found')}
                                    </Text>
                                    <Text style={styles.emptyResultsSub}>
                                        {showOnlyMyRecipes
                                            ? t('turn_off_filter')
                                            : t('try_different_search')}
                                    </Text>
                                    {/* TEMPORARY debug line: remove once empty Find results are explained */}
                                </View>
                            )}
                        </View>
                    )}
                </ScrollView>

                <Modal
                    animationType="fade"
                    transparent
                    visible={isBloggersModalOpen}
                    onRequestClose={() => setIsBloggersModalOpen(false)}
                >
                    <KeyboardAvoidingView
                        style={styles.modalBackdrop}
                        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    >
                        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                            <SafeAreaView style={styles.modalSafeArea}>
                                <View style={styles.modalCard}>
                                    <View style={styles.modalHeader}>
                                        <Text style={styles.modalTitle}>{t('bloggers_title')}</Text>
                                        <TouchableOpacity
                                            activeOpacity={0.85}
                                            onPress={() => setIsBloggersModalOpen(false)}
                                            style={styles.modalCloseBtn}
                                        >
                                            <Text style={styles.modalCloseText}>×</Text>
                                        </TouchableOpacity>
                                    </View>

                                    <ScrollView contentContainerStyle={styles.modalContent} showsVerticalScrollIndicator={false}>
                                        <Text style={styles.followingTitle}>{t('following_label', { count: followingBloggers.length })}</Text>

                                        {followingBloggers.map((blogger) => {
                                            const feedItems = bloggerFeedItemsById[blogger.id];
                                            const isLoadingFeed = loadingBloggerFeedId === blogger.id;
                                            const isExpanded = expandedBloggerId === blogger.id;
                                            const newCount = feedItems ? feedItems.length : null;
                                            const hasNew = newCount > 0;

                                            return (
                                                <View key={`following-${blogger.id}`}>
                                                    <View style={[styles.manageRowCard, { flexWrap: 'wrap' }]}>
                                                        <View style={[styles.manageAvatar, { backgroundColor: blogger.color }]}>
                                                            <Text style={styles.manageAvatarEmoji}>{blogger.emoji}</Text>
                                                        </View>

                                                        <View style={styles.manageMeta}>
                                                            <Text style={styles.manageName}>{blogger.name}</Text>
                                                            <Text style={styles.manageSpecialty}>{say(blogger.specialty, SPECIALTY_ES[blogger.specialty] || blogger.specialty)}</Text>
                                                        </View>

                                                        <View style={styles.followingActions}>
                                                            <TouchableOpacity
                                                                activeOpacity={0.85}
                                                                style={[styles.followingActionBtn, hasNew ? styles.followingActionBtnHot : null]}
                                                                onPress={() => handleToggleBloggerFeed(blogger)}
                                                            >
                                                                {isLoadingFeed ? (
                                                                    <ActivityIndicator size="small" color={hasNew ? '#ECF2E6' : '#8A6C4B'} />
                                                                ) : (
                                                                    <Text style={[styles.followingActionText, hasNew ? styles.followingActionTextHot : null]}>
                                                                        {newCount === null
                                                                            ? t('blogger_new')
                                                                            : newCount > 0
                                                                                ? t('blogger_new_count', { count: newCount })
                                                                                : t('blogger_up_to_date')}
                                                                    </Text>
                                                                )}
                                                            </TouchableOpacity>
                                                            <TouchableOpacity activeOpacity={0.85} style={styles.followingActionBtn} onPress={() => openBloggerRecipes(blogger)}>
                                                                <Text style={styles.followingRecipesText}>{t('blogger_recipes')}</Text>
                                                            </TouchableOpacity>
                                                            <TouchableOpacity activeOpacity={0.85} style={styles.followingRemoveBtn} onPress={() => toggleFollow(blogger)}>
                                                                <Text style={styles.followingRemoveText}>×</Text>
                                                            </TouchableOpacity>
                                                        </View>
                                                    </View>

                                                    {isExpanded && feedItems ? (
                                                        feedItems.length ? (
                                                            <View style={styles.feedItemsWrap}>
                                                                {feedItems.map((item, idx) => (
                                                                    <BloggerFeedItemRow
                                                                        key={`${blogger.id}-feed-${idx}`}
                                                                        item={item}
                                                                        t={t}
                                                                        isImporting={importingFeedItemUrl === item.url}
                                                                        onPress={() => openBloggerFeedItem(item)}
                                                                    />
                                                                ))}
                                                            </View>
                                                        ) : (
                                                            <View style={styles.feedItemsWrap}>
                                                                <Text style={styles.feedEmptyText}>{t('blogger_up_to_date')}</Text>
                                                            </View>
                                                        )
                                                    ) : null}
                                                </View>
                                            );
                                        })}

                                        <View style={styles.modalSearchWrap}>
                                            <TextInput
                                                value={bloggerQuery}
                                                onChangeText={setBloggerQuery}
                                                placeholder={t('blogger_search_placeholder')}
                                                placeholderTextColor="#AAA39A"
                                                style={styles.modalSearchInput}
                                            />
                                        </View>

                                        <View style={styles.addBlogRow}>
                                            <TextInput
                                                value={customBlogUrl}
                                                onChangeText={setCustomBlogUrl}
                                                placeholder={t('blogger_add_placeholder')}
                                                placeholderTextColor="#AAA39A"
                                                autoCapitalize="none"
                                                autoCorrect={false}
                                                keyboardType="url"
                                                returnKeyType="go"
                                                onSubmitEditing={addCustomBlogger}
                                                style={[styles.modalSearchInput, { flex: 1 }]}
                                            />
                                            <TouchableOpacity activeOpacity={0.85} style={styles.addBlogBtn} onPress={addCustomBlogger} disabled={addingBlog}>
                                                {addingBlog ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.addBlogBtnText}>{t('blogger_add_btn')}</Text>}
                                            </TouchableOpacity>
                                        </View>

                                        {visibleBloggers.map((blogger) => {
                                            const isFollowing = followingIds.has(blogger.id);

                                            return (
                                                <View key={`discover-${blogger.id}`} style={styles.manageRowCard}>
                                                    <View style={[styles.manageAvatar, { backgroundColor: blogger.color }]}>
                                                        <Text style={styles.manageAvatarEmoji}>{blogger.emoji}</Text>
                                                    </View>

                                                    <View style={styles.manageMeta}>
                                                        <Text style={styles.manageName}>{blogger.name}</Text>
                                                        <Text style={styles.manageSpecialty}>{say(blogger.specialty, SPECIALTY_ES[blogger.specialty] || blogger.specialty)}</Text>
                                                    </View>

                                                    <TouchableOpacity
                                                        activeOpacity={0.85}
                                                        onPress={() => toggleFollow(blogger)}
                                                        style={isFollowing ? styles.followingPill : styles.followPill}
                                                    >
                                                        <Text style={isFollowing ? styles.followingPillText : styles.followPillText}>
                                                            {isFollowing ? t('blogger_following_pill') : t('blogger_follow_pill')}
                                                        </Text>
                                                    </TouchableOpacity>
                                                </View>
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                            </SafeAreaView>
                        </TouchableWithoutFeedback>
                    </KeyboardAvoidingView>
                </Modal>

                <RecipeDetailModal
                    recipe={selectedRecipe}
                    onClose={closeSelectedRecipeDetail}
                    noteText={noteText}
                    onChangeNoteText={setNoteText}
                    isSaving={isSavingRecipe}
                    onSaveNote={persistSelectedRecipeNote}
                    onSaveCopy={persistSelectedRecipeCopy}
                    isAlreadySaved={selectedIsSaved}
                    showSavedIndicator
                    onDeleteRecipe={selectedIsSaved ? handleDeleteSelectedRecipe : undefined}
                    onAddToList={handleAddSelectedRecipeToShoppingList}
                    books={data.books}
                    onSaveToCookbook={persistSelectedRecipeToCookbook}
                    onUpdateImage={(url) => (url ? writeSelectedRecipePhotos('add', url) : undefined)}
                    onSetPhotos={(list) => (Array.isArray(list) ? writeSelectedRecipePhotos('set', list) : undefined)}
                    user={user}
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
            </LinearGradient>
            <UpgradeGateModal visible={fridgeGate} tier={FEATURE_TIERS.fridge_challenge} onClose={() => setFridgeGate(false)} />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
        backgroundColor: '#F7FAF3',
    },
    background: {
        flex: 1,
        position: 'relative',
    },
    glowOne: {
        position: 'absolute',
        top: 70,
        left: -50,
        width: 160,
        height: 160,
        borderRadius: 80,
        backgroundColor: 'rgba(28,58,26,0.06)',
    },
    glowTwo: {
        position: 'absolute',
        top: 140,
        right: -30,
        width: 120,
        height: 120,
        borderRadius: 60,
        backgroundColor: 'rgba(232,101,26,0.05)',
    },
    content: {
        paddingHorizontal: 22,
        paddingTop: 0,
        paddingBottom: 20,
    },
    contentSearched: {
        paddingTop: 0,
        paddingBottom: 10,
    },
    hero: {
        alignItems: 'center',
        marginTop: 10,
        marginBottom: 10,
    },
    wordmarkRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    heroIcon: {
        width: 56,
        height: 56,
        marginRight: 8,
    },
    wordmark: {
        fontFamily: 'PlayfairDisplay-Regular',
        fontSize: 52,
        lineHeight: 72,
        color: '#204421',
    },
    tagline: {
        marginTop: 6,
        fontFamily: 'Jost-SemiBold',
        fontSize: 10,
        letterSpacing: 1.6,
        color: '#5B8F3D',
        textAlign: 'center',
    },
    title: {
        textAlign: 'center',
        marginTop: 6,
        marginBottom: 10,
    },
    titleMain: {
        fontFamily: 'Playfair-Regular',
        fontSize: 28,
        color: '#4B2412',
    },
    titleAccent: {
        fontFamily: 'Playfair-Italic',
        fontSize: 28,
        color: '#3F7A34'
    },
    subtitle: {
        textAlign: 'center',
        fontFamily: 'Jost-Regular',
        fontSize: 14,
        marginTop: -5,
        color: '#8B6840',
        marginBottom: 22,
    },
    searchCard: {
        backgroundColor: '#ECF2E6',
        borderColor: '#E2CFB0',
        borderWidth: 2,
        borderRadius: 18,
        padding: 14,
        ...shadow.card,
        marginBottom: 22,
    },
    searchInput: {
        borderRadius: 14,
        backgroundColor: '#ECF2E6',
        color: '#7B5D3B',
        fontFamily: 'PlayfairDisplay-Italic',
        fontSize: 14,
        paddingHorizontal: 10,
        paddingVertical: 10,
        marginBottom: 12,
    },
    searchButton: {
        backgroundColor: '#3F5645',
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 14,
    },
    searchButtonText: {
        color: '#FFF8EE',
        fontFamily: 'Jost-Bold',
        fontSize: 12,
        letterSpacing: 2.2,
    },
    addFromLabel: {
        fontFamily: 'Jost-SemiBold',
        fontSize: 12,
        letterSpacing: 1.2,
        color: '#8B6840',
        marginBottom: 8,
        textTransform: 'uppercase',
    },
    addGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        rowGap: 10,
        marginBottom: 12,
    },
    addTile: {
        width: '48.5%',
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: '#E2CFB0',
        backgroundColor: '#FFFDF8',
    },
    addTileText: {
        flex: 1,
        fontFamily: 'Jost-SemiBold',
        fontSize: 14,
        color: '#2F4535',
    },
    quickActionsRow: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 15,
    },
    actionButton: {
        flex: 1,
        borderRadius: 12,
        paddingVertical: 12,
        alignItems: 'center',
        justifyContent: 'center',
        ...shadow.card,
    },
    actionButtonDark: {
        backgroundColor: '#3C2414',
    },
    actionButtonLight: {
        backgroundColor: '#3F5645',
    },
    actionButtonText: {
        fontSize: 13,
    },
    actionButtonTextDark: {
        color: '#F3E5D5',
        fontFamily: 'Jost-SemiBold',
    },
    actionButtonTextLight: {
        color: '#F5F0E3',
        fontFamily: 'Jost-SemiBold',
    },
    quickActionLeft: {
        flex: 1,
    },
    quickActionRight: {
        flex: 1,
    },
    cravingCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#9F804E',
        borderRadius: 12,
        padding: 5,
        marginBottom: 20,
    },
    cravingLabel: {
        color: '#F4E7CC',
        fontFamily: 'PlayfairDisplay-MediumItalic',
        fontSize: 12,
        flexShrink: 0,
        marginHorizontal: 12,
    },
    cravingInput: {
        flex: 1,
        minWidth: 0,
        backgroundColor: '#E6DBCA',
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        fontFamily: 'Jost-SemiBold',
        fontSize: 10,
        color: '#86725B',
    },
    cravingButton: {
        width: 60,
        backgroundColor: '#3F2412',
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        marginLeft: 10,
    },
    cravingButtonText: {
        color: '#F8ECDB',
        fontFamily: 'Jost-SemiBold',
        fontSize: 10,
    },
    sectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 18,
    },
    sectionTitle: {
        fontFamily: 'Jost-Bold',
        color: '#7A5A36',
        fontSize: 12,
        letterSpacing: 1.2,
        flexShrink: 1,
    },
    sectionHeaderActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginLeft: 8,
    },
    askFernButton: {
        flex: 0,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
        backgroundColor: '#F17821',
    },
    manageLink: {
        fontFamily: 'Jost-SemiBold',
        color: '#D43C6E',
        fontSize: 10,
    },
    bloggersRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 20,
        alignItems: 'flex-start',
    },
    bloggerCardWrap: {
        alignItems: 'center',
        width: 70,
    },
    bloggerCard: {
        width: 52,
        height: 52,
        borderRadius: 46,
        borderWidth: 1,
        borderColor: '#ECF2E6',
        alignItems: 'center',
        justifyContent: 'center',
        ...shadow.card,
    },
    bloggerEmoji: {
        fontSize: 34,
    },
    bloggerName: {
        marginTop: 10,
        fontFamily: 'Jost-SemiBold',
        color: '#7E5C31',
        fontSize: 12,
        textAlign: 'center',
    },
    followCard: {
        borderStyle: 'dashed',
        borderColor: '#DAC7AA',
        backgroundColor: '#F6EFE4',
    },
    followPlus: {
        fontSize: 22,
        color: '#2E1C10',
        marginTop: -2,
    },
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(16, 12, 8, 0.45)',
        paddingHorizontal: 12,
        paddingVertical: 18,
    },
    modalSafeArea: {
        flex: 1,
        justifyContent: 'center',
    },
    modalCard: {
        backgroundColor: '#F7F4EE',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: '#DDD0BB',
        maxHeight: '90%',
        overflow: 'hidden',
    },
    modalHeader: {
        paddingHorizontal: 20,
        paddingTop: 4,
        paddingBottom: 14,
        borderBottomWidth: 1,
        borderBottomColor: '#DDD0BB',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    modalTitle: {
        fontFamily: 'Playfair-Bold',
        color: '#2F1C10',
        fontSize: 18,
        lineHeight: 24,
    },
    modalCloseBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: '#CEBFA8',
        backgroundColor: '#EFE8DB',
    },
    modalCloseText: {
        fontSize: 28,
        color: '#8A6B47',
        marginTop: -2,
    },
    modalContent: {
        paddingHorizontal: 16,
        paddingBottom: 40,
    },
    followingTitle: {
        marginTop: 14,
        marginBottom: 12,
        fontFamily: 'Jost-Bold',
        fontSize: 16,
        letterSpacing: 1.8,
        color: '#7E5D3A',
    },
    manageRowCard: {
        backgroundColor: '#F9F7F3',
        borderWidth: 1,
        borderColor: '#D3C3AB',
        borderRadius: 20,
        paddingHorizontal: 10,
        paddingVertical: 14,
        marginBottom: 10,
        flexDirection: 'row',
        alignItems: 'center',
    },
    manageAvatar: {
        width: 34,
        height: 34,
        borderRadius: 26,
        alignItems: 'center',
        justifyContent: 'center',
    },
    manageAvatarEmoji: {
        fontSize: 20,
    },
    manageMeta: {
        flex: 1,
        marginLeft: 8,
    },
    manageName: {
        fontFamily: 'Jost-Bold',
        fontSize: 18,
        lineHeight: 22,
        color: '#2E1A0F',
    },
    manageSpecialty: {
        marginTop: 2,
        fontFamily: 'Jost-Regular',
        fontSize: 12,
        lineHeight: 15,
        color: '#7D6040',
    },
    followingActions: {
        flexDirection: 'row',
        alignItems: 'center',
        width: '100%',
        marginTop: 12,
        gap: 8,
    },
    followingActionBtn: {
        flex: 1,
        minHeight: 44,
        borderWidth: 1,
        borderColor: '#3F5645',
        backgroundColor: '#FFFFFF',
        borderRadius: 10,
        paddingHorizontal: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    followingActionText: {
        color: '#3F5645',
        fontFamily: 'Jost-Bold',
        fontSize: 15,
    },
    followingActionBtnHot: {
        borderColor: '#4E7A54',
        backgroundColor: '#4E7A54',
    },
    followingActionTextHot: {
        color: '#ECF2E6',
    },
    feedItemsWrap: {
        marginTop: -6,
        marginBottom: 10,
        marginLeft: 12,
        marginRight: 4,
        borderLeftWidth: 2,
        borderLeftColor: '#E6D9C0',
        paddingLeft: 12,
        gap: 8,
    },
    feedEmptyText: {
        paddingVertical: 8,
        color: '#6B7F66',
        fontFamily: 'Jost-Regular',
        fontSize: 11,
        fontStyle: 'italic',
    },
    feedItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FCFAF5',
        borderWidth: 1,
        borderColor: '#E9DFCB',
        borderRadius: 12,
        padding: 8,
        gap: 10,
    },
    feedItemThumbWrap: {
        width: 44,
        height: 44,
        borderRadius: 8,
        overflow: 'hidden',
    },
    feedItemThumb: {
        width: '100%',
        height: '100%',
    },
    feedItemThumbFallback: {
        width: '100%',
        height: '100%',
        backgroundColor: '#EFE6D4',
        alignItems: 'center',
        justifyContent: 'center',
    },
    feedItemThumbFallbackIcon: {
        fontSize: 16,
    },
    feedItemBody: {
        flex: 1,
    },
    feedItemBadge: {
        alignSelf: 'flex-start',
        backgroundColor: '#4E7A54',
        borderRadius: 6,
        paddingHorizontal: 6,
        paddingVertical: 2,
        marginBottom: 4,
    },
    feedItemBadgeText: {
        color: '#ECF2E6',
        fontFamily: 'Jost-Bold',
        fontSize: 7,
        letterSpacing: 0.4,
    },
    feedItemTitle: {
        color: '#2E1A0F',
        fontFamily: 'Jost-Bold',
        fontSize: 12,
        lineHeight: 16,
    },
    feedItemTime: {
        marginTop: 3,
        color: '#6B7F66',
        fontFamily: 'Jost-Regular',
        fontSize: 10,
    },
    feedItemChevron: {
        color: '#B7A483',
        fontSize: 18,
        marginLeft: 4,
    },
    followingRecipesText: {
        color: '#3F5645',
        fontFamily: 'Jost-Bold',
        fontSize: 15,
    },
    followingRemoveBtn: {
        backgroundColor: '#F5DDE1',
        borderRadius: 10,
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    followingRemoveText: {
        fontSize: 24,
        color: '#B3202A',
        lineHeight: 26,
    },
    addBlogRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
    addBlogBtn: { height: 46, paddingHorizontal: 16, borderRadius: 14, backgroundColor: '#3F5645', alignItems: 'center', justifyContent: 'center' },
    addBlogBtnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
    modalSearchWrap: {
        marginTop: 6,
        marginBottom: 10,
    },
    modalSearchInput: {
        borderWidth: 1,
        borderColor: '#D6C7B2',
        borderRadius: 14,
        backgroundColor: '#FCF9F4',
        paddingHorizontal: 16,
        paddingVertical: 13,
        fontFamily: 'Jost-Regular',
        color: '#624A31',
        fontSize: 12,
    },
    followPill: {
        backgroundColor: '#CB1B6D',
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 9,
    },
    followPillText: {
        color: '#FFF5FB',
        fontFamily: 'Jost-Bold',
        fontSize: 10,
    },
    followingPill: {
        borderWidth: 2,
        borderColor: '#A4D6B0',
        backgroundColor: '#E7F5E9',
        borderRadius: 10,
        paddingHorizontal: 8,
        paddingVertical: 10,
    },
    followingPillText: {
        color: '#2F8550',
        fontFamily: 'Jost-Bold',
        fontSize: 10,
    },
    resultsWrap: {
        marginTop: 0,
    },
    resultsHeaderRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 18,
    },
    resultsHeaderTextWrap: {
        flex: 1,
    },
    resultsHeaderTitle: {
        fontFamily: 'Jost-Bold',
        color: '#7A5A36',
        fontSize: 13,
        lineHeight: 19,
        letterSpacing: 0.6,
    },
    newSearchBtn: {
        borderWidth: 1,
        borderColor: '#DAC7AA',
        backgroundColor: '#ECF2E6',
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 10,
        ...shadow.card,
    },
    newSearchBtnText: {
        fontFamily: 'Jost-SemiBold',
        color: '#3F5645',
        fontSize: 11,
        textAlign: 'center',
    },
    filterPillRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 18,
    },
    filterPillLine: {
        flex: 1,
        height: 1,
        backgroundColor: '#DDCBAE',
    },
    filterPill: {
        flexShrink: 0,
        borderWidth: 1,
        borderColor: '#A4D6B0',
        backgroundColor: '#E7F5E9',
        borderRadius: 999,
        paddingHorizontal: 16,
        paddingVertical: 9,
    },
    filterPillActive: {
        backgroundColor: '#3F5645',
        borderColor: '#3F5645',
    },
    filterPillText: {
        fontFamily: 'Jost-Bold',
        color: '#2F8550',
        fontSize: 11,
    },
    loadingWrap: {
        alignItems: 'center',
        paddingVertical: 50,
        gap: 12,
    },
    loadingText: {
        fontFamily: 'Jost-Regular',
        color: '#8B6840',
        fontSize: 12,
    },
    resultsList: {
        gap: 18,
    },
    resultCard: {
        backgroundColor: '#ECF2E6',
        borderRadius: 22,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#C8D6BE',
    },
    resultImageWrap: {
        height: 160,
        backgroundColor: '#E9E2D2',
        alignItems: 'center',
        justifyContent: 'center',
    },
    resultImageBackground: {
        flex: 1,
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },
    savedBadge: {
        position: 'absolute',
        top: 12,
        left: 12,
        backgroundColor: 'rgba(30,57,30,0.92)',
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 12,
    },
    savedBadgeText: {
        color: '#F1F1E7',
        fontSize: 8,
        fontFamily: 'Jost-Bold',
        letterSpacing: 0.8,
    },
    resultEmoji: {
        fontSize: 48,
    },
    resultBody: {
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 16,
    },
    resultTitle: {
        color: '#2F4535',
        fontSize: 19,
        lineHeight: 24,
        fontFamily: 'PlayfairDisplay-Bold',
    },
    resultTagsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 10,
    },
    resultTag: {
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#ECF2E6',
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 6,
    },
    resultTagText: {
        color: '#6B7F66',
        fontSize: 11,
        fontFamily: 'Jost-SemiBold',
    },
    resultDescription: {
        marginTop: 12,
        color: '#5C7262',
        fontSize: 13,
        lineHeight: 19,
        fontFamily: 'PlayfairDisplay-Italic',
    },
    resultDivider: {
        marginTop: 14,
        marginBottom: 10,
        height: 1,
        backgroundColor: '#C8D6BE',
    },
    resultSavedNote: {
        color: '#3F6845',
        fontSize: 12,
        fontFamily: 'Jost-Bold',
    },
    emptyResultsWrap: {
        marginTop: 20,
        padding: 18,
        borderRadius: 20,
        backgroundColor: '#ECF2E6',
        borderWidth: 1,
        borderColor: '#C8D6BE',
        alignItems: 'center',
    },
    emptyResultsTitle: {
        color: '#2F4535',
        fontSize: 16,
        fontFamily: 'Jost-Bold',
        textAlign: 'center',
    },
    emptyResultsSub: {
        marginTop: 6,
        color: '#5C7262',
        fontSize: 12,
        fontFamily: 'Jost-Medium',
        textAlign: 'center',
    },
});
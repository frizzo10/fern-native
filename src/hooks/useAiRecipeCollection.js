import { useState } from 'react';
import { say } from '../utils/lang';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { fetchRecipeImage } from '../utils/recipeImage';
import { pickFirst, normalizeRecipe } from '../utils/recipeNormalize';
import { addRecipeIngredientsToShoppingList } from '../utils/shoppingListSync';

// Shared "AI suggests recipes from what you have" collection logic: save to
// the recipe library, edit/delete a saved note, and add ingredients to the
// shopping list. Used by both Leftover Magic and Fridge Challenge, which are
// the same feature shape (photos/ingredients -> 3 AI recipes -> view/save).
export function useAiRecipeCollection({ source, data, pushAllFromStorage, pull, t, token }) {
    const [recipes, setRecipes] = useState([]);
    const [selectedRecipe, setSelectedRecipe] = useState(null);
    const [noteText, setNoteText] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [savingKey, setSavingKey] = useState(null);

    const reset = () => {
        setRecipes([]);
        setSelectedRecipe(null);
        setNoteText('');
    };

    const findSavedByTitle = (title) => {
        const target = String(title || '').trim().toLowerCase();
        if (!target) return null;

        const list = Array.isArray(data.recipes) ? data.recipes : [];
        const match = list.find((item) => {
            const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
            return itemTitle === target;
        });

        return match ? normalizeRecipe(match) : null;
    };

    const isRecipeSaved = (recipe) => Boolean(findSavedByTitle(recipe?.title));

    const normalizeToDetail = (recipe) => {
        const ingredients = Array.isArray(recipe?.ingredients)
            ? recipe.ingredients
                .map((ingredient) => (typeof ingredient === 'string'
                    ? ingredient.trim()
                    : [ingredient?.amount, ingredient?.unit, ingredient?.item].filter(Boolean).join(' ').trim()))
                .filter(Boolean)
            : [];
        const methodSteps = Array.isArray(recipe?.instructions) ? recipe.instructions.filter(Boolean) : [];

        return {
            id: recipe?.id,
            title: recipe?.title,
            category: recipe?.cuisine || 'Dinner',
            meal: recipe?.mealType || 'Dinner',
            time: recipe?.time || '',
            difficulty: recipe?.difficulty || 'Medium',
            emoji: recipe?.emoji || '🍽️',
            image: recipe?.image || null,
            description: recipe?.description || recipe?.tagline || '',
            servings: String(recipe?.servings || '4'),
            ingredients: ingredients.length ? ingredients : [say('No ingredients listed yet', 'Todavía no hay ingredientes')],
            methodSteps: methodSteps.length ? methodSteps : [say('No method steps listed yet', 'Todavía no hay pasos')],
            note: '',
            bookIds: [],
        };
    };

    const syncCache = async (nextSaved) => {
        const cache = JSON.parse(await AsyncStorage.getItem('fern_sync_cache') || '{}');
        await AsyncStorage.setItem('fern_sync_cache', JSON.stringify({ ...cache, recipes: nextSaved }));
    };

    const saveToLibrary = async (detailRecipe, note = '', overrides = {}) => {
        const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
        const baseSaved = Array.isArray(storedSaved) ? storedSaved : (Array.isArray(data.recipes) ? data.recipes : []);

        let imageUrl = detailRecipe.image || null;
        if (!imageUrl) {
            imageUrl = await fetchRecipeImage(`${detailRecipe.title || ''} ${detailRecipe.category || ''} food`.trim(), token);
        }

        const nextSaved = [
            ...baseSaved,
            {
                id: `${source}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                title: detailRecipe.title,
                emoji: detailRecipe.emoji,
                cuisine: overrides.cuisine || detailRecipe.category,
                mealType: overrides.mealType || detailRecipe.meal,
                time: detailRecipe.time,
                difficulty: detailRecipe.difficulty,
                description: detailRecipe.description,
                ingredients: detailRecipe.ingredients,
                instructions: detailRecipe.methodSteps,
                note,
                photoSearch: detailRecipe.title,
                _cloudPhotos: imageUrl ? [imageUrl] : [],
                _bookIds: overrides.bookId ? [overrides.bookId] : [],
            },
        ];

        await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
        await syncCache(nextSaved);
        await pushAllFromStorage();
        await pull();

        return imageUrl;
    };

    const handleSaveFromCard = async (recipe) => {
        if (!recipe || isRecipeSaved(recipe)) return;

        const key = recipe.id || recipe.title;
        setSavingKey(key);
        try {
            await saveToLibrary(normalizeToDetail(recipe));
        } catch (e) {
            console.log(`[${source}] save recipe failed`, e?.message || e);
            Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
        } finally {
            setSavingKey(null);
        }
    };

    // "Save a second copy" from the already-saved popup: always appends a new entry,
    // titled "<title> (copy)" so title-matching (saved checks, note edits) still
    // treats the original and the copy as two different recipes.
    const saveSelectedCopy = async () => {
        if (!selectedRecipe) return false;
        setIsSaving(true);
        try {
            await saveToLibrary(
                { ...selectedRecipe, title: `${selectedRecipe.title} ${t('recipe_copy_suffix')}` },
                noteText.trim(),
            );
            return true;
        } catch (e) {
            console.log(`[${source}] save recipe copy failed`, e?.message || e);
            Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
            return false;
        } finally {
            setIsSaving(false);
        }
    };

    const persistSelectedNote = async (onDone) => {
        if (!selectedRecipe) return;

        const trimmed = noteText.trim();
        setIsSaving(true);
        try {
            const existing = findSavedByTitle(selectedRecipe.title);

            if (existing) {
                const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
                const baseSaved = Array.isArray(storedSaved) ? storedSaved : (Array.isArray(data.recipes) ? data.recipes : []);
                const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

                const updatedSaved = baseSaved.map((item) => {
                    const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
                    if (itemTitle !== selectedTitle) return item;
                    const { notes, myNote, ...rest } = item;
                    return { ...rest, note: trimmed };
                });

                await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
                await syncCache(updatedSaved);
                await pushAllFromStorage({ saved: updatedSaved });
                await pull();
            } else {
                await saveToLibrary(selectedRecipe, trimmed);
            }

            onDone?.();
        } catch (e) {
            console.log(`[${source}] save recipe note failed`, e?.message || e);
            Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
        } finally {
            setIsSaving(false);
        }
    };

    // Deliberately does NOT close/clear selectedRecipe on success (unlike
    // persistSelectedNote) — this runs from inside SaveToCookbookModal, a
    // second Modal nested within RecipeDetailModal's own Modal. Closing the
    // outer detail view while that inner modal is still tearing down leaves
    // RN's native modal stack in a broken, unresponsive state on iOS. Instead
    // it patches selectedRecipe in place so the detail view reflects the move.
    const saveSelectedToCookbook = async ({ bookId, cuisine, mealType }) => {
        if (!selectedRecipe) return;

        setIsSaving(true);
        try {
            const existing = findSavedByTitle(selectedRecipe.title);

            if (existing) {
                const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
                const baseSaved = Array.isArray(storedSaved) ? storedSaved : (Array.isArray(data.recipes) ? data.recipes : []);
                const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

                const updatedSaved = baseSaved.map((item) => {
                    const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
                    if (itemTitle !== selectedTitle) return item;
                    const { _bookId: _oldBook, ...rest } = item;
                    return {
                        ...rest,
                        cuisine: cuisine || item.cuisine,
                        mealType: mealType || item.mealType,
                        _bookIds: bookId ? [bookId] : [],
                    };
                });

                await AsyncStorage.setItem('rv4_saved', JSON.stringify(updatedSaved));
                await syncCache(updatedSaved);
                // In the background, so the cookbook sheet closes at once on a weak signal.
                pushAllFromStorage({ saved: updatedSaved }).then(() => pull()).catch(() => {});
            } else {
                await saveToLibrary(selectedRecipe, noteText.trim(), { bookId, cuisine, mealType });
            }

            setSelectedRecipe((current) => (
                current && current.title === selectedRecipe.title
                    ? { ...current, category: cuisine || current.category, meal: mealType || current.meal, bookIds: bookId ? [String(bookId)] : [] }
                    : current
            ));
        } catch (e) {
            console.log(`[${source}] save recipe to cookbook failed`, e?.message || e);
            Alert.alert(t('save_failed'), t('save_recipe_failed_desc'));
        } finally {
            setIsSaving(false);
        }
    };

    const handleDeleteSelected = (onDone) => {
        if (!selectedRecipe) return;
        if (!findSavedByTitle(selectedRecipe.title)) return;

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
                            const baseSaved = Array.isArray(storedSaved) ? storedSaved : (Array.isArray(data.recipes) ? data.recipes : []);
                            const selectedTitle = String(selectedRecipe.title || '').trim().toLowerCase();

                            const nextSaved = baseSaved.filter((item) => {
                                const itemTitle = String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
                                return itemTitle !== selectedTitle;
                            });

                            await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
                            await syncCache(nextSaved);
                            await pushAllFromStorage();
                            onDone?.();
                            await pull();
                        } catch (e) {
                            console.log(`[${source}] delete recipe failed`, e?.message || e);
                            Alert.alert(t('delete_recipe_failed_title'), t('delete_recipe_failed_desc'));
                        } finally {
                            setIsSaving(false);
                        }
                    },
                },
            ]
        );
    };

    const addIngredientsToShoppingList = async (recipeLike) => {
        if (!recipeLike) return;

        const ingredients = Array.isArray(recipeLike.ingredients) ? recipeLike.ingredients : [];
        if (!ingredients.length) {
            Alert.alert(t('no_items'), t('no_items_desc'));
            return;
        }

        const existingItems = Array.isArray(data.shopping) ? data.shopping : [];

        setIsSaving(true);
        try {
            const { addedCount, checkedCount } = await addRecipeIngredientsToShoppingList(recipeLike, existingItems);

            await pushAllFromStorage();
            await pull();

            // (no success popup: the viewer closes and the app opens the list)
        } catch (e) {
            console.log(`[${source}] add to shopping list failed`, e?.message || e);
            Alert.alert(t('could_not_add_items_title'), t('save_error_desc'));
        } finally {
            setIsSaving(false);
        }
    };

    const handleAddToShoppingList = () => addIngredientsToShoppingList(selectedRecipe);

    const viewRecipe = async (recipe, { onOpenDetail } = {}) => {
        if (!recipe) return;

        const existing = findSavedByTitle(recipe.title);
        const detailRecipe = existing || normalizeToDetail(recipe);

        onOpenDetail?.();
        setSelectedRecipe(detailRecipe);
        setNoteText(existing?.note ?? '');

        if (detailRecipe.image) return;

        const imageQuery = `${recipe.title || ''} ${recipe.cuisine || ''} food`.trim();
        const imageUrl = await fetchRecipeImage(imageQuery, token);
        if (!imageUrl) return;

        setSelectedRecipe((current) => {
            if (!current || current.title !== detailRecipe.title) return current;
            return { ...current, image: imageUrl };
        });
    };

    // Photos for the open recipe (Home / Family viewers). If it isn't in the library yet it is saved
    // first, so the photo has somewhere to live. `mode` 'add' appends `value` (a URL); 'set' replaces the list.
    const writeSelectedPhotos = async (mode, value) => {
        if (!selectedRecipe) return;
        try {
            const storedSaved = JSON.parse(await AsyncStorage.getItem('rv4_saved') || 'null');
            const baseSaved = Array.isArray(storedSaved) ? storedSaved : (Array.isArray(data.recipes) ? data.recipes : []);
            const target = String(selectedRecipe.title || '').trim().toLowerCase();
            const titleOf = (item) => String(pickFirst(item?.title, item?.name, item?.recipe_name, item?.recipeTitle, '')).trim().toLowerCase();
            const calc = (item) => {
                if (mode === 'set') return value;
                let existing = Array.isArray(item?._cloudPhotos) ? item._cloudPhotos.filter((u) => typeof u === 'string' && u) : [];
                if (!existing.length && typeof item?._photoUrl === 'string' && /^https?:\/\//i.test(item._photoUrl)) existing = [item._photoUrl];
                return [...existing, value];
            };
            let found = false;
            let nextSaved = baseSaved.map((item) => {
                if (!target || titleOf(item) !== target) return item;
                found = true;
                return { ...item, _cloudPhotos: calc(item) };
            });
            if (!found) {
                const d = selectedRecipe;
                nextSaved = [...baseSaved, {
                    id: `${source}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    title: d.title,
                    emoji: d.emoji,
                    cuisine: d.category,
                    mealType: d.meal,
                    time: d.time,
                    difficulty: d.difficulty,
                    description: d.description,
                    ingredients: d.ingredients,
                    instructions: d.methodSteps,
                    note: noteText || '',
                    photoSearch: d.title,
                    _cloudPhotos: mode === 'set' ? value : [...(d.photos && d.photos.length ? d.photos : (d.image && /^https?:\/\//i.test(d.image) ? [d.image] : [])), value],
                    _bookIds: [],
                }];
            }
            await AsyncStorage.setItem('rv4_saved', JSON.stringify(nextSaved));
            await syncCache(nextSaved);
            const mine = nextSaved.find((item) => titleOf(item) === target);
            const finalPhotos = mode === 'set' ? value : ((mine && mine._cloudPhotos) || [value]);
            setSelectedRecipe((prev) => (prev ? { ...prev, image: finalPhotos[0] || null, photos: finalPhotos } : prev));
            await pushAllFromStorage();
            await pull();
        } catch (e) {
            console.log(`[${source}] photo update failed`, e?.message || e);
            Alert.alert(t('recipe_image_update_failed_title'), t('recipe_image_update_failed_desc'));
        }
    };

    const addPhotoToSelected = (url) => (url ? writeSelectedPhotos('add', url) : undefined);
    const setSelectedPhotos = (list) => (Array.isArray(list) ? writeSelectedPhotos('set', list) : undefined);

    return {
        addPhotoToSelected,
        setSelectedPhotos,
        recipes,
        setRecipes,
        selectedRecipe,
        setSelectedRecipe,
        noteText,
        setNoteText,
        isSaving,
        savingKey,
        reset,
        findSavedByTitle,
        isRecipeSaved,
        normalizeToDetail,
        saveToLibrary,
        handleSaveFromCard,
        persistSelectedNote,
        saveSelectedCopy,
        saveSelectedToCookbook,
        handleDeleteSelected,
        handleAddToShoppingList,
        addIngredientsToShoppingList,
        viewRecipe,
    };
}

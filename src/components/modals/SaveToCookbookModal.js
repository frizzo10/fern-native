import React, { useEffect, useRef, useState } from 'react';
import { canonTerm, termLabel } from '../../utils/terms';
import { Keyboard, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import useLanguage from '../../hooks/useLanguage';
import { pickFirst } from '../../utils/recipeNormalize';
import { colors, radius } from '../../constants/tokens';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CUISINE_OPTIONS, CUISINE_OTHER_VALUE, MEAL_TYPE_OPTIONS, customMealTypes } from '../../constants/recipeOptions';

const MY_RECIPES_ID = '';

function normalizeBookOption(book, index) {
    return {
        value: String(pickFirst(book?.id, book?.uuid, book?.book_id, `book-${index}`)),
        label: String(pickFirst(book?.title, book?.name, book?.book_title, book?.label, `Cookbook ${index + 1}`)).trim(),
    };
}

function PickerField({ label, value, onPress }) {
    return (
        <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{label.toUpperCase()}</Text>
            <TouchableOpacity style={styles.fieldInput} activeOpacity={0.8} onPress={onPress}>
                <Text style={styles.fieldValue} numberOfLines={1}>{value}</Text>
                <Text style={styles.fieldChevron}>⌄</Text>
            </TouchableOpacity>
        </View>
    );
}

// inline: draw the layer as a plain View on the page instead of a native Modal, which on iOS
// could leave the screen waiting until the app was backgrounded. Defined once here so React
// keeps its children (e.g. a focused TextInput) mounted between renders.
function Shell({ inline, visible, animationType, onClose, children }) {
    if (inline) return visible ? <View style={styles.inlineLayer}>{children}</View> : null;
    return (
        <Modal visible={visible} transparent animationType={animationType} onRequestClose={onClose}>
            {children}
        </Modal>
    );
}

function OptionsOverlay({ visible, title, options, selectedValue, onSelect, onClose, inline = false }) {
    return (
        <Shell inline={inline} visible={visible} animationType="fade" onClose={onClose}>
            <TouchableOpacity style={styles.overlayBackdrop} activeOpacity={1} onPress={onClose}>
                <TouchableOpacity activeOpacity={1} style={styles.overlaySheet}>
                    <Text style={styles.overlayTitle}>{title}</Text>
                    <ScrollView style={styles.overlayList} showsVerticalScrollIndicator={false}>
                        {options.map((opt) => (
                            <TouchableOpacity
                                key={opt.value}
                                style={styles.overlayRow}
                                activeOpacity={0.7}
                                onPress={() => onSelect(opt.value)}
                            >
                                <Text style={styles.overlayRowText}>{opt.label}</Text>
                                {opt.value === selectedValue ? <Text style={styles.overlayCheck}>✓</Text> : null}
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                </TouchableOpacity>
            </TouchableOpacity>
        </Shell>
    );
}

export default function SaveToCookbookModal({
    visible,
    books,
    initialBookId = '',
    initialCuisine = '',
    initialMealType = '',
    isSaving = false,
    keepMounted = false,
    inline = false,
    onCancel,
    onSave,
}) {
    const { t } = useLanguage();
    const [bookId, setBookId] = useState(MY_RECIPES_ID);
    const [cuisine, setCuisine] = useState('');
    const [customCuisine, setCustomCuisine] = useState('');
    const [mealType, setMealType] = useState('');
    const [customMeal, setCustomMeal] = useState('');
    const [activeField, setActiveField] = useState(null); // 'book' | 'cuisine' | 'mealType' | null
    const [extraMeals, setExtraMeals] = useState([]);
    // Keyboard height, so the sheet (and the "type my own" box) sits above the keyboard.
    const [kbH, setKbH] = useState(0);
    const mealInputRef = useRef(null);
    const cuisineInputRef = useRef(null);
    // Focus the "type my own" box a moment after the list closes (opening the keyboard while a
    // list was still closing froze the screen on iOS).
    const focusSoon = (ref) => setTimeout(() => { try { ref.current?.focus(); } catch (e) {} }, 350);

    useEffect(() => {
        const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const a = Keyboard.addListener(showEv, (e) => setKbH(e?.endCoordinates?.height || 0));
        const b = Keyboard.addListener(hideEv, () => setKbH(0));
        return () => { a.remove(); b.remove(); };
    }, []);

    // Meal types already used on saved recipes (incl. ones typed with "Other") join the list.
    useEffect(() => {
        if (!visible) return undefined;
        let alive = true;
        AsyncStorage.getItem('rv4_saved').then((raw) => {
            let saved = [];
            try { saved = JSON.parse(raw || '[]'); } catch (e) { saved = []; }
            const list = customMealTypes(saved);
            if (initialMealType && !MEAL_TYPE_OPTIONS.includes(canonTerm(initialMealType)) && !list.includes(initialMealType)) list.push(initialMealType);
            if (alive) setExtraMeals(list);
        }).catch(() => {});
        return () => { alive = false; };
    }, [visible, initialMealType]);

    useEffect(() => {
        if (!visible) return;
        setBookId(initialBookId || MY_RECIPES_ID);
        const isKnownCuisine = CUISINE_OPTIONS.includes(canonTerm(initialCuisine));
        setCuisine(isKnownCuisine ? canonTerm(initialCuisine) : (initialCuisine ? CUISINE_OTHER_VALUE : ''));
        setCustomCuisine(!isKnownCuisine ? (initialCuisine || '') : '');
        // A meal type that is not in the fixed list is still shown as itself (it joins the list below).
        setMealType(canonTerm(initialMealType || ''));
        setCustomMeal('');
        setActiveField(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, initialBookId, initialCuisine, initialMealType]);

    // keepMounted: let the native Modal dismiss itself (visible=false) instead of being yanked out of
    // the tree, which on iOS can leave the screen behind it frozen until the app is reopened.
    if (!visible && !keepMounted && !inline) return null;
    if (inline && !visible) return null;

    const bookOptions = [
        { value: MY_RECIPES_ID, label: t('my_recipes_option') },
        ...(Array.isArray(books) ? books.map(normalizeBookOption) : []),
    ];
    const cuisineOptions = [
        ...CUISINE_OPTIONS.map((c) => ({ value: c, label: termLabel(c) })),
        { value: CUISINE_OTHER_VALUE, label: t('cuisine_other_option') },
    ];
    const mealTypeOptions = [
        ...MEAL_TYPE_OPTIONS.map((m) => ({ value: m, label: termLabel(m) })),
        ...extraMeals.filter((m) => !MEAL_TYPE_OPTIONS.includes(m)).map((m) => ({ value: m, label: `★ ${termLabel(m)}` })),
        { value: CUISINE_OTHER_VALUE, label: t('cuisine_other_option') },
    ];

    const bookLabel = bookOptions.find((o) => o.value === bookId)?.label || t('my_recipes_option');
    const cuisineLabel = cuisine === CUISINE_OTHER_VALUE
        ? (customCuisine || t('cuisine_other_option'))
        : (cuisine || t('select_placeholder'));
    const mealTypeLabel = mealType === CUISINE_OTHER_VALUE
        ? (customMeal || t('cuisine_other_option'))
        : (mealType || t('select_placeholder'));

    // A typed type that is already a choice (any case, "Soups" = "Soup") uses that choice,
    // so the same type is never saved twice under two spellings.
    const canon = (typed, choices) => {
        const v = canonTerm(typed);
        if (!v) return '';
        const k = v.toLowerCase();
        const ks = k.replace(/(es|s)$/, '');
        const hit = choices.find((c) => {
            const ck = String(c).toLowerCase();
            return ck === k || ck.replace(/(es|s)$/, '') === ks;
        });
        if (hit) return hit;
        return v.replace(/(^|\s)\S/g, (ch) => ch.toUpperCase());
    };

    const handleSave = () => {
        const finalCuisine = cuisine === CUISINE_OTHER_VALUE ? canon(customCuisine, CUISINE_OPTIONS) : cuisine;
        const finalMeal = mealType === CUISINE_OTHER_VALUE ? canon(customMeal, [...MEAL_TYPE_OPTIONS, ...extraMeals]) : mealType;
        onSave({ bookId: bookId || null, cuisine: finalCuisine, mealType: finalMeal });
    };

    return (
        <Shell inline={inline} visible={keepMounted ? visible : true} animationType="slide" onClose={onCancel}>
            <View style={styles.backdrop}>
                <View style={[styles.card, kbH ? { marginBottom: kbH, paddingBottom: 16 } : null]}>
                    <View style={styles.header}>
                        <Text style={styles.title}>{t('move_to_cookbook_title')}</Text>
                        <TouchableOpacity style={styles.closeBtn} activeOpacity={0.7} onPress={onCancel}>
                            <Text style={styles.closeBtnText}>×</Text>
                        </TouchableOpacity>
                    </View>

                    <PickerField label={t('save_to_cookbook_label')} value={bookLabel} onPress={() => { Keyboard.dismiss(); setActiveField('book'); }} />
                    <PickerField label={t('edit_recipe_cuisine_label')} value={cuisineLabel} onPress={() => { Keyboard.dismiss(); setActiveField('cuisine'); }} />
                    {cuisine === CUISINE_OTHER_VALUE ? (
                        <TextInput
                            style={styles.customCuisineInput}
                            value={customCuisine}
                            onChangeText={setCustomCuisine}
                            placeholder={t('type_my_own_ph')}
                            placeholderTextColor={'#5C7262'}
                            ref={cuisineInputRef}
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                        />
                    ) : null}
                    <PickerField label={t('edit_recipe_meal_label')} value={mealTypeLabel} onPress={() => { Keyboard.dismiss(); setActiveField('mealType'); }} />
                    {mealType === CUISINE_OTHER_VALUE ? (
                        <TextInput
                            style={styles.customCuisineInput}
                            value={customMeal}
                            onChangeText={setCustomMeal}
                            placeholder={t('type_my_own_ph')}
                            placeholderTextColor={'#5C7262'}
                            maxLength={30}
                            ref={mealInputRef}
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                        />
                    ) : null}

                    <View style={styles.actionsRow}>
                        <TouchableOpacity
                            style={[styles.saveBtn, isSaving ? styles.disabledBtn : null]}
                            activeOpacity={0.85}
                            onPress={handleSave}
                            disabled={isSaving}
                        >
                            <Text style={styles.saveBtnText}>{`${t('move_to_cookbook_save_btn').toUpperCase()} ✦`}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.cancelBtn}
                            activeOpacity={0.85}
                            onPress={onCancel}
                            disabled={isSaving}
                        >
                            <Text style={styles.cancelBtnText}>{t('cancel_btn').toUpperCase()}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>

            <OptionsOverlay
                visible={activeField === 'book'}
                title={t('save_to_cookbook_label')}
                options={bookOptions}
                selectedValue={bookId}
                onSelect={(v) => { setBookId(v); setActiveField(null); }}
                onClose={() => setActiveField(null)}
                inline
            />
            <OptionsOverlay
                visible={activeField === 'cuisine'}
                title={t('edit_recipe_cuisine_label')}
                options={cuisineOptions}
                selectedValue={cuisine}
                onSelect={(v) => { setCuisine(v); setActiveField(null); if (v === CUISINE_OTHER_VALUE) focusSoon(cuisineInputRef); }}
                onClose={() => setActiveField(null)}
                inline
            />
            <OptionsOverlay
                visible={activeField === 'mealType'}
                title={t('edit_recipe_meal_label')}
                options={mealTypeOptions}
                selectedValue={mealType}
                onSelect={(v) => { setMealType(v); setActiveField(null); if (v === CUISINE_OTHER_VALUE) focusSoon(mealInputRef); }}
                onClose={() => setActiveField(null)}
                inline
            />
        </Shell>
    );
}

const styles = StyleSheet.create({
    inlineLayer: { ...StyleSheet.absoluteFillObject, zIndex: 50, elevation: 50 },
    backdrop: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(26,14,5,0.45)',
    },
    card: {
        backgroundColor: '#F7FAF3',
        borderTopLeftRadius: radius.xl,
        borderTopRightRadius: radius.xl,
        paddingHorizontal: 20,
        paddingTop: 22,
        paddingBottom: 34,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 16,
        marginBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#C8D6BE',
    },
    title: {
        color: '#2F4535',
        fontFamily: 'Playfair-Bold',
        fontSize: 20,
    },
    closeBtn: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: '#ECF2E6',
        alignItems: 'center',
        justifyContent: 'center',
    },
    closeBtnText: {
        color: '#5C7262',
        fontSize: 16,
        lineHeight: 18,
    },
    fieldGroup: {
        marginBottom: 18,
    },
    fieldLabel: {
        color: '#5C7262',
        fontFamily: 'Jost-Bold',
        fontSize: 11,
        letterSpacing: 0.5,
        marginBottom: 8,
    },
    fieldInput: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#FFFFFF',
        borderRadius: radius.sm,
        paddingHorizontal: 14,
        paddingVertical: 14,
    },
    fieldValue: {
        flex: 1,
        color: '#2F4535',
        fontFamily: 'Jost-Medium',
        fontSize: 15,
    },
    fieldChevron: {
        color: '#5C7262',
        fontSize: 16,
        marginLeft: 8,
    },
    customCuisineInput: {
        marginTop: -10,
        marginBottom: 18,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#FFFFFF',
        borderRadius: radius.sm,
        paddingHorizontal: 14,
        paddingVertical: 12,
        color: '#2F4535',
        fontFamily: 'Jost-Medium',
        fontSize: 15,
    },
    actionsRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 6,
    },
    saveBtn: {
        flex: 2,
        backgroundColor: '#3F5645',
        borderRadius: radius.sm,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 16,
    },
    saveBtnText: {
        color: colors.onFern,
        fontFamily: 'Jost-Bold',
        fontSize: 13,
        letterSpacing: 0.5,
    },
    cancelBtn: {
        flex: 1,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        borderRadius: radius.sm,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 16,
    },
    cancelBtnText: {
        color: '#5C7262',
        fontFamily: 'Jost-Bold',
        fontSize: 13,
        letterSpacing: 0.5,
    },
    disabledBtn: {
        opacity: 0.6,
    },
    overlayBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(26,14,5,0.55)',
        justifyContent: 'center',
        paddingHorizontal: 30,
    },
    overlaySheet: {
        maxHeight: '70%',
        backgroundColor: '#F7FAF3',
        borderRadius: radius.lg,
        paddingHorizontal: 18,
        paddingTop: 18,
        paddingBottom: 8,
    },
    overlayTitle: {
        color: '#2F4535',
        fontFamily: 'Playfair-Bold',
        fontSize: 16,
        marginBottom: 10,
    },
    overlayList: {
        marginBottom: 8,
    },
    overlayRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 13,
        borderBottomWidth: 1,
        borderBottomColor: '#C8D6BE',
    },
    overlayRowText: {
        flex: 1,
        color: '#2F4535',
        fontFamily: 'Jost-Medium',
        fontSize: 15,
    },
    overlayCheck: {
        color: '#3F5645',
        fontFamily: 'Jost-Bold',
        fontSize: 16,
        marginLeft: 10,
    },
});

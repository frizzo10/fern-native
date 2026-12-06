import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  useWindowDimensions,
  View,
} from 'react-native';
import useLanguage from '../../hooks/useLanguage';
import { fetchScaledRecipe } from '../../services/scaleRecipeService';
import { useSync } from '../../hooks/useSync';
import { saveScaledCopy, replaceWithScaled } from '../../services/scaledRecipeSave';

// Save choices for scaled amounts, shown as small links on the recipe viewer's "Scaled to serve N" bar.
// Its own component so useSync only mounts while a scaled view is showing.
export function ScaleSaveLinks({ recipe, servings, ingredients, from, user, canReplace }) {
  const { t } = useLanguage();
  const { pushChangedFromStorage } = useSync(user);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setMsg(''); setErr(''); }, [servings]);

  const run = async (kind) => {
    if (busy) return;
    setBusy(kind);
    setErr('');
    try {
      if (kind === 'copy') {
        const title = await saveScaledCopy({
          recipe, servings, ingredients, pushChangedFromStorage,
          title: t('scale_copy_title', { title: recipe?.title || '', count: servings }),
        });
        setMsg(t('scale_saved_copy', { title }));
      } else {
        await replaceWithScaled({ recipe, servings, ingredients, pushChangedFromStorage });
        setMsg(t('scale_saved_replace', { count: servings }));
      }
    } catch (e) {
      setErr(t('scale_save_failed'));
    } finally {
      setBusy('');
    }
  };

  if (msg) return <Text style={styles.linkDone}>✓ {msg}</Text>;
  return (
    <View style={styles.linkRow}>
      <TouchableOpacity disabled={!!busy} onPress={() => run('copy')} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}>
        {busy === 'copy' ? <ActivityIndicator size="small" color="#3F5645" /> : (
          <Text style={styles.linkText}>{t('scale_link_copy')}</Text>
        )}
      </TouchableOpacity>
      {canReplace ? (
        <TouchableOpacity disabled={!!busy} onPress={() => run('replace')} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}>
          {busy === 'replace' ? <ActivityIndicator size="small" color="#3F5645" /> : (
            <Text style={styles.linkText}>{t('scale_link_replace', { from })}</Text>
          )}
        </TouchableOpacity>
      ) : null}
      {err ? <Text style={styles.errorText}>{err}</Text> : null}
    </View>
  );
}

const QUICK_SERVINGS = [1, 2, 3, 4, 6, 8, 10, 12, 16];

export default function ScaleRecipeModal({ visible, recipe, token, onApply, onClose, autoTarget }) {
  const { t, locale } = useLanguage();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const currentServings = Number(recipe?.servings) || 4;

  const [target, setTarget] = useState(null);
  const [customServings, setCustomServings] = useState('');
  const [isScaling, setIsScaling] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (visible) {
      setTarget(null);
      setCustomServings('');
      setIsScaling(false);
      setError('');
    }
  }, [visible, recipe?.id]);

  // One tap does it: scale, put the new amounts on the recipe, close. Saving is offered on the recipe itself.
  const scaleTo = async (n) => {
    if (!(n >= 1 && n <= 50) || n === currentServings || isScaling) return;
    Keyboard.dismiss();
    setTarget(n);
    setIsScaling(true);
    setError('');
    try {
      const { scaledIngredients } = await fetchScaledRecipe({
        ingredients: recipe?.ingredients || [],
        current: currentServings,
        target: n,
        locale,
        token,
      });
      const lines = (scaledIngredients || []).map((r) => r.now).filter(Boolean);
      if (!lines.length) throw new Error('empty');
      onApply?.({ servings: n, ingredients: lines });
      onClose?.();
    } catch (e) {
      setError(t('scale_recipe_error'));
    } finally {
      setIsScaling(false);
    }
  };

  // Fern in the recipe viewer can ask for a scale ("make it for 6"): scale at once.
  const autoRanRef = useRef(false);
  useEffect(() => { if (!visible) autoRanRef.current = false; }, [visible]);
  useEffect(() => {
    if (!visible || autoRanRef.current) return;
    const n = Number(autoTarget);
    if (!(n >= 1 && n <= 50) || n === currentServings) return;
    autoRanRef.current = true;
    scaleTo(n);
  }, [visible, autoTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible || !recipe) return null;
  const customN = parseInt(customServings, 10);

  return (
    <View style={[styles.overlayRoot, { width: screenWidth, height: screenHeight }]}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <TouchableWithoutFeedback onPress={isScaling ? undefined : onClose}>
          <View style={{ flex: 1 }} />
        </TouchableWithoutFeedback>
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>{t('scale_recipe_title')}</Text>
              <Text style={styles.subtitle}>{t('scale_pick_hint', { count: currentServings })}</Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.85} onPress={onClose}>
              <Text style={styles.closeText}>×</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            <View style={styles.quickGrid}>
              {QUICK_SERVINGS.map((value) => {
                const isCurrent = value === currentServings;
                const isSelected = value === target;
                return (
                  <TouchableOpacity
                    key={`serving-${value}`}
                    style={[
                      styles.quickBtn,
                      isSelected ? styles.quickBtnSelected : null,
                      isCurrent && !isSelected ? styles.quickBtnCurrent : null,
                    ]}
                    activeOpacity={isCurrent ? 1 : 0.85}
                    disabled={isCurrent || isScaling}
                    onPress={() => scaleTo(value)}
                  >
                    {isScaling && isSelected ? <ActivityIndicator size="small" color="#3F5645" /> : (
                      <Text style={[styles.quickBtnText, isCurrent ? styles.quickBtnTextCurrent : null]}>{value}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.customRow}>
              <TextInput
                value={customServings}
                onChangeText={(v) => setCustomServings(v.replace(/[^0-9]/g, '').slice(0, 2))}
                placeholder={t('custom_serving_placeholder')}
                placeholderTextColor="#8A9A85"
                keyboardType="number-pad"
                returnKeyType="go"
                onSubmitEditing={() => scaleTo(customN)}
                style={styles.customInput}
              />
              <TouchableOpacity
                style={[styles.goBtn, !(customN >= 1 && customN <= 50 && customN !== currentServings) || isScaling ? styles.goBtnDisabled : null]}
                disabled={!(customN >= 1 && customN <= 50 && customN !== currentServings) || isScaling}
                onPress={() => scaleTo(customN)}
              >
                <Text style={styles.goBtnText}>{t('scale_go_btn')}</Text>
              </TouchableOpacity>
            </View>

            {isScaling ? <Text style={styles.loadingText}>{t('adjusting_quantities_label')}</Text> : null}
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
    elevation: 10,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.34)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '90%',
    backgroundColor: '#ECF2E6',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#C8D6BE',
    gap: 10,
  },
  headerTextWrap: {
    flex: 1,
  },
  title: {
    color: '#2F4535',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 22,
  },
  subtitle: {
    marginTop: 4,
    color: '#6B7F66',
    fontFamily: 'Jost-Regular',
    fontSize: 12,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#C8D6BE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: '#2F4535',
    fontSize: 20,
    lineHeight: 22,
    fontFamily: 'Jost-Regular',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 60,
  },
  currentCard: {
    borderRadius: 14,
    backgroundColor: '#ECF2E6',
    alignItems: 'center',
    paddingVertical: 18,
    paddingHorizontal: 14,
  },
  currentLabel: {
    color: '#6B7F66',
    fontFamily: 'Jost-Bold',
    fontSize: 11,
    letterSpacing: 1.5,
  },
  currentTitle: {
    marginTop: 8,
    textAlign: 'center',
    color: '#2F4535',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 18,
  },
  currentServes: {
    marginTop: 6,
    color: '#5C7262',
    fontFamily: 'Jost-Regular',
    fontSize: 13,
  },
  pickLabel: {
    marginTop: 24,
    marginBottom: 12,
    color: '#5C7262',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
    letterSpacing: 1,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 34,
  },
  quickBtnTextCurrent: {
    color: '#8A9A85',
  },
  customRow: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 10,
  },
  goBtn: {
    borderRadius: 12,
    backgroundColor: '#4E7A54',
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  goBtnDisabled: {
    opacity: 0.45,
  },
  goBtnText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 15,
  },
  linkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: 6,
  },
  linkText: {
    color: '#3F6845',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
    textDecorationLine: 'underline',
  },
  linkDone: {
    marginTop: 6,
    color: '#3F6845',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
  },
  quickBtn: {
    width: '17.5%',
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    minHeight: 46,
  },
  quickBtnCurrent: {
    backgroundColor: '#F1E9D8',
    borderColor: '#C8D6BE',
  },
  quickBtnSelected: {
    borderColor: '#4E7A54',
    borderWidth: 2,
    backgroundColor: '#FCEEE3',
  },
  quickBtnText: {
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 18,
  },
  quickBtnTagUnused: {
    marginTop: 2,
    color: '#6B7F66',
    fontFamily: 'Jost-Bold',
    fontSize: 9,
    letterSpacing: 0.5,
  },
  orCustomLabel: {
    marginTop: 20,
    marginBottom: 8,
    textAlign: 'center',
    color: '#6B7F66',
    fontFamily: 'PlayfairDisplay-Italic',
    fontSize: 13,
  },
  customInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    color: '#2F4535',
    fontFamily: 'Jost-Regular',
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    textAlign: 'center',
  },
  scaleBtn: {
    marginTop: 18,
    borderRadius: 14,
    backgroundColor: '#4E7A54',
    borderBottomWidth: 3,
    borderBottomColor: '#3F5645',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  scaleBtnDisabled: {
    opacity: 0.55,
  },
  scaleBtnText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
    letterSpacing: 0.5,
  },
  loadingWrap: {
    marginTop: 22,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    marginTop: 12,
    textAlign: 'center',
    color: '#6B7F66',
    fontFamily: 'PlayfairDisplay-Italic',
    fontSize: 14,
  },
  errorText: {
    marginTop: 16,
    textAlign: 'center',
    color: '#B03A3A',
    fontFamily: 'Jost-Regular',
    fontSize: 12,
  },
  resultCard: {
    marginTop: 22,
    borderRadius: 14,
    backgroundColor: '#ECF2E6',
    alignItems: 'center',
    paddingVertical: 16,
  },
  resultLabel: {
    color: '#4E7A54',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
    letterSpacing: 1,
  },
  resultServings: {
    marginTop: 6,
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 15,
  },
  ingredientsCard: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  ingredientsLabel: {
    color: '#5C7262',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 8,
  },
  ingredientRow: {
    borderBottomWidth: 1,
    borderBottomColor: '#C8D6BE',
    paddingVertical: 10,
    gap: 4,
  },
  ingredientRowLast: {
    borderBottomWidth: 0,
  },
  wasText: {
    color: '#9A8D7F',
    fontFamily: 'Jost-Regular',
    fontSize: 13,
    textDecorationLine: 'line-through',
  },
  actionsWrap: {
    marginTop: 16,
    gap: 10,
  },
  actionBtn: {
    borderRadius: 14,
    backgroundColor: '#4E7A54',
    borderBottomWidth: 3,
    borderBottomColor: '#3F5645',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    minHeight: 48,
    justifyContent: 'center',
  },
  actionBtnText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 15,
  },
  actionSub: {
    marginTop: 2,
    color: '#DDE7D5',
    fontFamily: 'Jost-Regular',
    fontSize: 12,
    textAlign: 'center',
  },
  actionBtnAlt: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#4E7A54',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    minHeight: 48,
    justifyContent: 'center',
  },
  actionBtnAltText: {
    color: '#3F5645',
    fontFamily: 'Jost-Bold',
    fontSize: 15,
    textAlign: 'center',
  },
  actionSubAlt: {
    marginTop: 2,
    color: '#5C7262',
    fontFamily: 'Jost-Regular',
    fontSize: 12,
    textAlign: 'center',
  },
  doneText: {
    color: '#3F6845',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
    textAlign: 'center',
  },
  nowText: {
    color: '#3F5645',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
  },
});

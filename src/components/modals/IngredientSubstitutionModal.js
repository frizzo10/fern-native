import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  TextInput,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import useLanguage from '../../hooks/useLanguage';
import useEntitlement from '../../hooks/useEntitlement';
import { FEATURE_TIERS } from '../../constants/featureAccess';
import UpgradeGateModal from '../UpgradeGateModal';
import { fetchIngredientSubstitutions, fetchCustomSubstitution } from '../../services/substitutionService';

// Rendered as an absolute overlay (not a nested RN <Modal>) like ScaleRecipeModal,
// because nested native modals inside RecipeDetailModal get stuck on iOS.
export default function IngredientSubstitutionModal({ visible, recipe, ingredient, token, onClose, onSelect }) {
  const { t, locale } = useLanguage();
  const { hasAccess } = useEntitlement();
  const { width, height } = useWindowDimensions();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState([]);

  const allowed = hasAccess(FEATURE_TIERS.ingredient_substitutions);
  // "Use my own": the person types what they want (monk fruit) and Fern works out the amount.
  const [own, setOwn] = useState('');
  const [ownBusy, setOwnBusy] = useState(false);
  const [ownCard, setOwnCard] = useState(null);
  const [kbH, setKbH] = useState(0);
  useEffect(() => {
    const showE = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showE, (e) => setKbH(e?.endCoordinates?.height || 0));
    const b = Keyboard.addListener(hideE, () => setKbH(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  useEffect(() => { if (!visible) { setOwn(''); setOwnCard(null); setOwnBusy(false); } }, [visible, ingredient]);
  const checkOwn = async () => {
    const wanted = own.trim();
    if (!wanted || ownBusy) return;
    Keyboard.dismiss();
    setOwnBusy(true);
    setOwnCard(null);
    try {
      setOwnCard(await fetchCustomSubstitution({ recipeTitle: recipe?.title, ingredient, wanted, locale, token }));
    } catch (e) {
      // Fern could not work out an amount: still let them use it, amount left to them.
      setOwnCard({ name: wanted, amount: '', note: t('substitution_own_noamount') });
    } finally {
      setOwnBusy(false);
    }
  };

  useEffect(() => {
    if (!visible || !ingredient || !allowed) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    setResults([]);
    fetchIngredientSubstitutions({ recipeTitle: recipe?.title, ingredient, locale, token })
      .then((rows) => {
        if (cancelled) return;
        if (!rows.length) setError(t('substitution_empty'));
        setResults(rows);
      })
      .catch(() => {
        if (!cancelled) setError(t('substitution_error'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, ingredient, allowed]);

  if (!visible || !ingredient) return null;

  if (!allowed) {
    return <UpgradeGateModal visible={visible} onClose={onClose} tier={FEATURE_TIERS.ingredient_substitutions} />;
  }

  return (
    <View style={[styles.overlayRoot, { width, height }]}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, kbH ? { marginBottom: kbH, maxHeight: height - kbH - 40 } : null]}>
          <View style={styles.headerRow}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>{t('substitution_title')}</Text>
              <Text style={styles.subtitle}>{ingredient}</Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.85} onPress={onClose}>
              <Text style={styles.closeText}>×</Text>
            </TouchableOpacity>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {onSelect ? (
              <View style={styles.ownBox}>
                <Text style={styles.ownLabel}>{t('substitution_own_label')}</Text>
                <View style={styles.ownRow}>
                  <TextInput
                    style={styles.ownInput}
                    value={own}
                    onChangeText={setOwn}
                    placeholder={t('substitution_own_ph')}
                    placeholderTextColor="#8A9A85"
                    returnKeyType="go"
                    onSubmitEditing={checkOwn}
                    maxLength={60}
                  />
                  <TouchableOpacity style={[styles.ownBtn, !own.trim() && { opacity: 0.5 }]} onPress={checkOwn} disabled={!own.trim() || ownBusy}>
                    {ownBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.ownBtnText}>{t('substitution_own_btn')}</Text>}
                  </TouchableOpacity>
                </View>
                {ownCard ? (
                  <View style={[styles.card, styles.ownCard]}>
                    <Text style={styles.cardName}>{ownCard.name}</Text>
                    {ownCard.amount ? <Text style={styles.cardAmount}>{ownCard.amount}</Text> : null}
                    {ownCard.note ? <Text style={styles.cardNote}>{ownCard.note}</Text> : null}
                    <TouchableOpacity style={styles.ownUse} onPress={() => onSelect(ownCard)}>
                      <Text style={styles.ownBtnText}>{t('substitution_own_use')}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                <Text style={styles.ownOr}>{t('substitution_own_or')}</Text>
              </View>
            ) : null}
            {loading ? <ActivityIndicator color="#3F5645" style={styles.spinner} /> : null}
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            {onSelect && results.length ? <Text style={styles.hintText}>{t('substitution_tap_hint')}</Text> : null}
            {results.map((row, idx) => (
              <TouchableOpacity
                key={`sub-${idx}`}
                style={styles.card}
                activeOpacity={onSelect ? 0.7 : 1}
                disabled={!onSelect}
                onPress={() => onSelect && onSelect(row)}
              >
                <Text style={styles.cardName}>{row.name}</Text>
                {row.amount ? <Text style={styles.cardAmount}>{row.amount}</Text> : null}
                {row.note ? <Text style={styles.cardNote}>{row.note}</Text> : null}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: { position: 'absolute', top: 0, left: 0, zIndex: 10, elevation: 10 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.34)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '80%',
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
  headerTextWrap: { flex: 1 },
  title: { color: '#2F4535', fontFamily: 'PlayfairDisplay-Bold', fontSize: 22 },
  subtitle: { marginTop: 4, color: '#6B7F66', fontFamily: 'Jost-Regular', fontSize: 13 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#C8D6BE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { color: '#2F4535', fontSize: 20, lineHeight: 22, fontFamily: 'Jost-Regular' },
  scrollContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 30, gap: 10 },
  spinner: { marginVertical: 24 },
  errorText: { color: '#8C3B2A', fontFamily: 'Jost-Regular', fontSize: 14, textAlign: 'center', marginVertical: 16 },
  hintText: { color: '#6B7F66', fontFamily: 'Jost-Regular', fontSize: 13, marginBottom: 2 },
  ownBox: { gap: 8 },
  ownLabel: { color: '#2F4535', fontFamily: 'Jost-Medium', fontSize: 15 },
  ownRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  ownInput: { flex: 1, minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: '#C8D6BE', backgroundColor: '#FFFFFF', paddingHorizontal: 12, fontSize: 16, fontFamily: 'Jost-Regular', color: '#2F4535' },
  ownBtn: { minHeight: 46, minWidth: 76, paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#3F5645', alignItems: 'center', justifyContent: 'center' },
  ownBtnText: { color: '#FFFFFF', fontFamily: 'Jost-SemiBold', fontSize: 15 },
  ownCard: { backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#4E7A54' },
  ownUse: { marginTop: 10, minHeight: 44, borderRadius: 12, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center' },
  ownOr: { color: '#6B7F66', fontFamily: 'Jost-Regular', fontSize: 13, marginTop: 6 },
  card: { borderRadius: 14, backgroundColor: '#ECF2E6', padding: 14 },
  cardName: { color: '#2F4535', fontFamily: 'Jost-Medium', fontSize: 16 },
  cardAmount: { marginTop: 3, color: '#3F5645', fontFamily: 'Jost-Regular', fontSize: 13 },
  cardNote: { marginTop: 4, color: '#5C7262', fontFamily: 'Jost-Regular', fontSize: 12, lineHeight: 17 },
});

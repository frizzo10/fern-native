// History tab (2026-12-18): what you have done with Fern. Money saved (this week / all time, from the savings ledger),
// the recipes added most recently (tap to open), and the circulars scanned on this phone.
import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../hooks/useLanguage';
import { useSync } from '../hooks/useSync';
import { loadLedger, summarizeLedger, fmtMoney } from '../utils/savings';
import { normalizeRecipe } from '../utils/recipeNormalize';
import CircularHistoryView from '../components/CircularHistoryView';
import { TitleIconImage } from '../components/TitleIcon';

const DEEP = '#2F4535';
const MUTE = '#5C7262';
const LINE = '#C8D6BE';
const GREEN = '#4E7A54';

export default function HistoryScreen({ user }) {
  const { t, locale } = useLanguage();
  const navigation = useNavigation();
  const { data } = useSync(user);
  const [sum, setSum] = useState(null);
  const [circKey, setCircKey] = useState(0);

  useFocusEffect(useCallback(() => {
    loadLedger().then((l) => setSum(summarizeLedger(l))).catch(() => setSum(null));
    setCircKey((k) => k + 1);
  }, []));

  const recent = useMemo(() => (data?.recipes || [])
    .map((r, i) => normalizeRecipe(r, i))
    .filter((r) => r && r.title && r.addedAt)
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, 8), [data?.recipes]);

  const addedLabel = (ms) => {
    const d = new Date(ms);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    const diff = Math.round((today - day) / 86400000);
    if (diff <= 0) return t('recipes_added_today');
    if (diff === 1) return t('recipes_added_yesterday');
    return t('recipes_added_on', { date: d.toLocaleDateString(locale === 'es' ? 'es' : 'en-US', { month: 'short', day: 'numeric' }) });
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.titleRow}>
        <View style={styles.titleIcon}><Ionicons name="time-outline" size={22} color={DEEP} /></View>
        <Text style={styles.title}>{t('history_title')}</Text>
      </View>

      <Text style={styles.section}>{t('history_saved')}</Text>
      <View style={styles.moneyRow}>
        <View style={styles.moneyCard}>
          <Text style={styles.moneyLabel}>{t('history_this_week')}</Text>
          <Text style={styles.moneyValue}>{fmtMoney(sum?.thisWeek?.total || 0)}</Text>
        </View>
        <View style={styles.moneyCard}>
          <Text style={styles.moneyLabel}>{t('history_all_time')}</Text>
          <Text style={styles.moneyValue}>{fmtMoney(sum?.allTime?.total || 0)}</Text>
        </View>
      </View>

      {recent.length ? (
        <>
          <Text style={styles.section}>{t('history_recent_recipes')}</Text>
          <View style={styles.card}>
            {recent.map((r, i) => (
              <TouchableOpacity
                key={`${r.id}-${i}`}
                style={[styles.row, i > 0 ? styles.divider : null]}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('Recipes', { openTab: 'recipes', openRecipeId: r.id != null ? String(r.id) : undefined, openRecipeTitle: r.title, requestKey: Date.now() })}
                accessibilityRole="button"
              >
                <TitleIconImage name="recipes" size={30} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={styles.rowSub}>{addedLabel(r.addedAt)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={MUTE} />
              </TouchableOpacity>
            ))}
          </View>
        </>
      ) : null}

      <Text style={styles.section}>{t('history_circulars')}</Text>
      <View style={styles.card}>
        <CircularHistoryView key={circKey} hideBack />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F7FAF3' },
  content: { padding: 16, paddingBottom: 120 },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  titleIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#ECF2E6', borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  title: { fontFamily: 'Playfair-Bold', fontSize: 28, color: DEEP },
  section: { fontFamily: 'Jost-Bold', fontSize: 13, color: MUTE, letterSpacing: 1, textTransform: 'uppercase', marginTop: 16, marginBottom: 6 },
  moneyRow: { flexDirection: 'row', gap: 10 },
  moneyCard: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: LINE, padding: 14 },
  moneyLabel: { fontFamily: 'Jost-SemiBold', fontSize: 13, color: MUTE },
  moneyValue: { fontFamily: 'Playfair-Bold', fontSize: 26, color: GREEN, marginTop: 2 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: LINE, paddingHorizontal: 12, paddingVertical: 4 },
  divider: { borderTopWidth: 1, borderTopColor: '#E5ECDF' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 10 },
  rowTitle: { fontFamily: 'Jost-SemiBold', fontSize: 15, color: DEEP },
  rowSub: { fontFamily: 'Jost-Regular', fontSize: 13, color: MUTE, marginTop: 1 },
});

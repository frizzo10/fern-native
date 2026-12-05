// Home "Fern score" card: money saved this year (the score), the weekly streak, this week's three challenges,
// how many shoppers the person's circular scans helped, who in the household checked items off, and a
// monthly recap that can be shared. Everything but the "helped" count is computed on the phone (utils/fernGame).
import React, { useCallback, useRef, useState } from 'react';
import { Modal, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useLanguage from '../../hooks/useLanguage';
import { loadGameSummary, loadMonthRecap, markCelebrated } from '../../utils/fernGame';
import { fetchHelped } from '../../services/scanBoardService';
import { weekKeyFor } from '../../utils/savings';

const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const WEEK_START = () => { const [y, m, d] = weekKeyFor().split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

// The recap shows last month during the first week of a month, else this month.
function recapMonth() {
  const now = new Date();
  if (now.getDate() <= 7) {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return { year: d.getFullYear(), monthIndex: d.getMonth() };
  }
  return { year: now.getFullYear(), monthIndex: now.getMonth() };
}

export default function GameCard({ user }) {
  const { t, locale } = useLanguage();
  const [sum, setSum] = useState(null);
  const [helped, setHelped] = useState({ week: 0, total: 0 });
  const [family, setFamily] = useState([]);
  const [toast, setToast] = useState('');
  const [recap, setRecap] = useState(null);
  const toastTimer = useRef(null);

  const monthName = (year, monthIndex) => new Date(year, monthIndex, 1).toLocaleDateString(locale === 'es' ? 'es' : 'en-US', { month: 'long' });

  const refresh = useCallback(async () => {
    try {
      const s = await loadGameSummary();
      setSum(s);
      const fresh = s.challenges.filter((c) => c.done && !s.celebrated.includes(c.id));
      if (fresh.length) {
        markCelebrated(fresh.map((c) => c.id));
        const names = fresh.map((c) => t(c.key).replace('{goal}', c.money ? money(c.goal) : String(c.goal))).join(', ');
        setToast(t('game_ch_done_toast').replace('{name}', names));
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(''), 5000);
      }
    } catch (e) { /* keep what is shown */ }
    // Household: who ticked items off this week (stamped on list items by the Shopping screen).
    try {
      const hh = JSON.parse((await AsyncStorage.getItem('fern_household')) || 'null');
      const members = Array.isArray(hh?.members) ? hh.members : [];
      if (members.length > 1) {
        const list = JSON.parse((await AsyncStorage.getItem('rv4_master_shop')) || '[]');
        const since = WEEK_START();
        const counts = {};
        (Array.isArray(list) ? list : []).forEach((it) => {
          if (it && it.checked && it.by && Number(it.byAt) >= since) counts[it.by] = (counts[it.by] || 0) + 1;
        });
        setFamily(Object.entries(counts).sort((a, b) => b[1] - a[1]));
      } else setFamily([]);
    } catch (e) { setFamily([]); }
    try { setHelped(await fetchHelped(user?.token)); } catch (e) { /* offline: keep the last count */ }
  }, [user?.token, t]);

  useFocusEffect(useCallback(() => {
    refresh();
    return () => { if (toastTimer.current) clearTimeout(toastTimer.current); };
  }, [refresh]));

  const openRecap = async () => {
    const m = recapMonth();
    try { setRecap(await loadMonthRecap(m.year, m.monthIndex)); } catch (e) { /* nothing to show */ }
  };

  const shareRecap = () => {
    if (!recap) return;
    const extra = recap.saleDinners > 0 ? t('game_recap_share_extra_dinners').replace('{n}', String(recap.saleDinners)) : '';
    const message = t('game_recap_share_msg')
      .replace('{month}', monthName(recap.year, recap.monthIndex))
      .replace('{amount}', money(recap.saved))
      .replace('{extra}', extra);
    Share.share({ message }).catch(() => {});
  };

  if (!sum) return null;
  const { savedYear, savedWeek, streak, challenges } = sum;
  const allDone = challenges.length > 0 && challenges.every((c) => c.done);
  const m = recapMonth();

  let streakLine;
  if (streak.count > 0) streakLine = streak.thisWeekDone ? t('game_streak_done') : t('game_streak_keep');
  else streakLine = t('game_streak_start');

  return (
    <View style={s.card}>
      <View style={s.topRow}>
        <View style={{ flex: 1 }}>
          {savedYear > 0 ? (
            <>
              <Text style={s.big}>{t('game_saved_year').replace('{amount}', money(savedYear))}</Text>
              <Text style={s.sub}>{t('game_saved_week').replace('{amount}', money(savedWeek))}</Text>
            </>
          ) : (
            <>
              <Text style={s.title}>{t('game_score_title')}</Text>
              <Text style={s.sub}>{t('game_score_empty')}</Text>
            </>
          )}
        </View>
        {streak.count > 0 ? (
          <View style={s.streakPill}>
            <Text style={s.streakText}>{streak.count === 1 ? t('game_streak_one') : t('game_streak').replace('{n}', String(streak.count))}</Text>
          </View>
        ) : null}
      </View>
      <Text style={s.streakLine}>{streakLine}</Text>

      {toast ? <View style={s.toast}><Text style={s.toastText}>{toast}</Text></View> : null}

      <Text style={s.section}>{t('game_challenges')}</Text>
      {challenges.map((c) => {
        const pct = Math.max(0, Math.min(1, c.value / c.goal));
        const count = c.money ? `${money(Math.min(c.value, c.goal))} / ${money(c.goal)}` : `${Math.min(c.value, c.goal)}/${c.goal}`;
        return (
          <View key={c.id} style={s.ch}>
            <Text style={s.chEmoji}>{c.done ? '✅' : c.emoji}</Text>
            <View style={{ flex: 1 }}>
              <View style={s.chRow}>
                <Text style={[s.chText, c.done && s.chDone]} numberOfLines={2}>{t(c.key)}</Text>
                <Text style={s.chCount}>{count}</Text>
              </View>
              <View style={s.bar}><View style={[s.barFill, { width: `${Math.round(pct * 100)}%` }]} /></View>
            </View>
          </View>
        );
      })}
      {allDone ? <Text style={s.won}>{t('game_week_won')}</Text> : null}

      {helped.week > 0 ? (
        <Text style={s.line}>{helped.week === 1 ? t('game_helped_week_one') : t('game_helped_week').replace('{n}', String(helped.week))}</Text>
      ) : helped.total > 0 ? (
        <Text style={s.line}>{t('game_helped_total').replace('{n}', String(helped.total))}</Text>
      ) : null}
      {family.length > 0 ? (
        <Text style={s.line}>{t('game_family').replace('{list}', family.map(([name, n]) => `${name} ${n}`).join(' · '))}</Text>
      ) : null}

      <TouchableOpacity style={s.recapBtn} activeOpacity={0.85} onPress={openRecap} accessibilityRole="button">
        <Text style={s.recapBtnText}>{t('game_recap_btn').replace('{month}', monthName(m.year, m.monthIndex))}</Text>
      </TouchableOpacity>

      <Modal visible={Boolean(recap)} transparent animationType="fade" onRequestClose={() => setRecap(null)}>
        <View style={s.backdrop}>
          <View style={s.sheet}>
            {recap ? (
              <ScrollView contentContainerStyle={{ paddingBottom: 6 }}>
                <Text style={s.recapLeaf}>🌿</Text>
                <Text style={s.recapTitle}>{t('game_recap_title').replace('{month}', monthName(recap.year, recap.monthIndex))}</Text>
                {recap.saved > 0 ? (
                  <>
                    <Text style={s.recapBig}>{money(recap.saved)}</Text>
                    <Text style={s.recapSaved}>{t('game_recap_saved')}</Text>
                    <Text style={s.recapSplit}>{t('game_recap_split').replace('{sale}', money(recap.circular)).replace('{coupon}', money(recap.coupon))}</Text>
                    {recap.best ? <Text style={s.recapBest}>{t('game_recap_best').replace('{label}', recap.best.label).replace('{amount}', money(recap.best.amount))}</Text> : null}
                  </>
                ) : <Text style={s.recapEmpty}>{t('game_recap_empty')}</Text>}
                <View style={s.statGrid}>
                  {[
                    ['🍽️', recap.saleDinners, 'game_recap_dinners'],
                    ['✅', recap.lists, 'game_recap_lists'],
                    ['👩‍🍳', recap.cooked, 'game_recap_cooked'],
                    ['📰', recap.pages, 'game_recap_pages'],
                    ['📷', helped.total, 'game_recap_helped'],
                  ].map(([emoji, n, key]) => (
                    <View key={key} style={s.stat}>
                      <Text style={s.statNum}>{emoji} {n}</Text>
                      <Text style={s.statLabel}>{t(key)}</Text>
                    </View>
                  ))}
                </View>
                {recap.saved > 0 ? <Text style={s.note}>{t('game_recap_estimate')}</Text> : null}
                <TouchableOpacity style={s.shareBtn} activeOpacity={0.85} onPress={shareRecap} accessibilityRole="button">
                  <Text style={s.shareText}>{t('game_recap_share')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.closeBtn} onPress={() => setRecap(null)} accessibilityRole="button">
                  <Text style={s.closeText}>{t('game_recap_close')}</Text>
                </TouchableOpacity>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const INK = '#3F5645';
const s = StyleSheet.create({
  card: { backgroundColor: '#ECF2E6', borderRadius: 16, borderWidth: 1, borderColor: '#C8D6BE', padding: 14, marginBottom: 12 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start' },
  big: { fontSize: 22, fontFamily: 'Jost-Bold', color: '#2F4535' },
  title: { fontSize: 17, fontFamily: 'Jost-Bold', color: '#2F4535' },
  sub: { fontSize: 13, fontFamily: 'Jost-Regular', color: '#5C7262', marginTop: 2, lineHeight: 18 },
  streakPill: { backgroundColor: '#FFF4E0', borderRadius: 999, borderWidth: 1, borderColor: '#F2C98A', paddingVertical: 5, paddingHorizontal: 10, marginLeft: 8 },
  streakText: { fontSize: 13, fontFamily: 'Jost-Bold', color: '#8A5A12' },
  streakLine: { fontSize: 13, fontFamily: 'Jost-Medium', color: INK, marginTop: 8 },
  toast: { backgroundColor: '#4E7A54', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginTop: 10 },
  toastText: { color: '#fff', fontSize: 14, fontFamily: 'Jost-Bold' },
  section: { fontSize: 11, fontFamily: 'Jost-Bold', color: '#6B7F66', letterSpacing: 1, marginTop: 12, marginBottom: 6 },
  ch: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  chEmoji: { fontSize: 20, width: 32 },
  chRow: { flexDirection: 'row', alignItems: 'center' },
  chText: { flex: 1, fontSize: 14, fontFamily: 'Jost-Medium', color: INK },
  chDone: { color: '#4E7A54' },
  chCount: { fontSize: 13, fontFamily: 'Jost-SemiBold', color: '#5C7262', marginLeft: 8 },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#DDE7D5', marginTop: 5, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: '#4E7A54' },
  won: { fontSize: 15, fontFamily: 'Jost-Bold', color: '#8A5A12', marginTop: 6 },
  line: { fontSize: 13, fontFamily: 'Jost-Medium', color: INK, marginTop: 8, lineHeight: 18 },
  recapBtn: { marginTop: 12, borderRadius: 10, borderWidth: 1, borderColor: '#4E7A54', paddingVertical: 11, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  recapBtnText: { fontSize: 14, fontFamily: 'Jost-Bold', color: '#3F6845' },
  backdrop: { flex: 1, backgroundColor: 'rgba(30,50,36,0.55)', justifyContent: 'center', padding: 22 },
  sheet: { backgroundColor: '#F7FAF3', borderRadius: 20, padding: 20, maxHeight: '86%' },
  recapLeaf: { fontSize: 34, textAlign: 'center' },
  recapTitle: { fontSize: 20, fontFamily: 'Jost-Bold', color: '#2F4535', textAlign: 'center', marginTop: 4 },
  recapBig: { fontSize: 44, fontFamily: 'Jost-Bold', color: '#3F6845', textAlign: 'center', marginTop: 10 },
  recapSaved: { fontSize: 14, fontFamily: 'Jost-SemiBold', color: '#5C7262', textAlign: 'center', marginTop: -4 },
  recapSplit: { fontSize: 13, fontFamily: 'Jost-Regular', color: '#5C7262', textAlign: 'center', marginTop: 6 },
  recapBest: { fontSize: 14, fontFamily: 'Jost-SemiBold', color: INK, textAlign: 'center', marginTop: 8 },
  recapEmpty: { fontSize: 14, fontFamily: 'Jost-Regular', color: '#5C7262', textAlign: 'center', marginTop: 10, lineHeight: 20 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 14 },
  stat: { width: '48%', backgroundColor: '#ECF2E6', borderRadius: 12, padding: 10, marginBottom: 8 },
  statNum: { fontSize: 18, fontFamily: 'Jost-Bold', color: '#2F4535' },
  statLabel: { fontSize: 12, fontFamily: 'Jost-Regular', color: '#5C7262', marginTop: 2 },
  note: { fontSize: 11, fontFamily: 'Jost-Regular', color: '#6B7F66', textAlign: 'center', marginTop: 4 },
  shareBtn: { backgroundColor: '#4E7A54', borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 12 },
  shareText: { color: '#fff', fontSize: 15, fontFamily: 'Jost-Bold' },
  closeBtn: { paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  closeText: { fontSize: 14, fontFamily: 'Jost-SemiBold', color: '#5C7262' },
});

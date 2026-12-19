// Alerts tab (2026-12-18): what Fern has told you lately (store arrivals, sale alerts, reminders, household news) and what
// is coming up (activity reminders, timers, tonight's pick). The list lives on this phone only (services/alertsLog.js).
import React, { useCallback, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { useLanguage } from '../hooks/useLanguage';
import { WHEEL_ICONS } from '../constants/wheelIcons';
import { clearAlerts, getAlerts, logAlert, tapAlert } from '../services/alertsLog';

const DEEP = '#2F4535';
const MUTE = '#5C7262';
const LINE = '#C8D6BE';

const ICON_FOR = {
  store_arrival: 'shopping', store_exit: 'coupons', deals_alert: 'coupons', list_done: 'shopping', everyday_nudge: 'shopping',
  menu_paper: 'tonight', tonight_pick: 'tonight', activity: 'family',
};

function whenOf(trigger) {
  if (!trigger) return null;
  const v = Number(trigger.value ?? trigger.date ?? (trigger.dateComponents ? NaN : NaN));
  if (Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  if (trigger.seconds && !trigger.repeats) return Date.now() + Number(trigger.seconds) * 1000;
  return null;
}

export default function AlertsScreen() {
  const { t, locale } = useLanguage();
  const [alerts, setAlerts] = useState(null);
  const [upcoming, setUpcoming] = useState([]);

  const load = useCallback(async () => {
    try {
      const shown = await Notifications.getPresentedNotificationsAsync();
      for (const n of shown || []) await logAlert(n.request, Number(n.date) || Date.now());
    } catch (e) { /* not available */ }
    setAlerts(await getAlerts());
    try {
      const sch = await Notifications.getAllScheduledNotificationsAsync();
      const list = (sch || []).map((r) => ({
        id: r.identifier,
        title: String(r.content?.title || ''),
        body: String(r.content?.body || ''),
        type: String(r.content?.data?.type || (String(r.identifier || '').startsWith('fern-activity') ? 'activity' : '')),
        when: whenOf(r.trigger),
        repeats: !!(r.trigger && (r.trigger.repeats || /weekly|daily|calendar/i.test(String(r.trigger.type || '')))),
      })).filter((x) => x.title || x.body);
      list.sort((a, b) => (a.when || 9e15) - (b.when || 9e15));
      setUpcoming(list.slice(0, 12));
    } catch (e) { setUpcoming([]); }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const lang = locale === 'es' ? 'es' : 'en-US';
  const fmt = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    const diff = Math.round((day - today) / 86400000);
    const time = d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' });
    if (diff === 0) return time;
    if (diff === -1) return `${t('alerts_yesterday')} ${time}`;
    if (diff === 1) return `${t('alerts_tomorrow')} ${time}`;
    return `${d.toLocaleDateString(lang, { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`;
  };

  const Row = ({ item, when, onPress }) => (
    <TouchableOpacity activeOpacity={onPress ? 0.8 : 1} disabled={!onPress} onPress={onPress} style={styles.row} accessibilityRole={onPress ? 'button' : undefined}>
      <Image source={WHEEL_ICONS[ICON_FOR[item.type] || 'fern']} style={styles.rowIcon} resizeMode="contain" />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={2}>{item.title || item.body}</Text>
        {item.title && item.body ? <Text style={styles.rowBody} numberOfLines={4}>{item.body}</Text> : null}
        {when ? <Text style={styles.rowWhen}>{when}</Text> : null}
      </View>
      {onPress ? <Ionicons name="chevron-forward" size={18} color={MUTE} /> : null}
    </TouchableOpacity>
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.titleRow}>
        <View style={styles.titleIcon}><Ionicons name="notifications-outline" size={22} color={DEEP} /></View>
        <Text style={styles.title}>{t('alerts_title')}</Text>
        <View style={{ flex: 1 }} />
        {alerts && alerts.length ? (
          <TouchableOpacity onPress={async () => { await clearAlerts(); setAlerts([]); }} style={styles.clearBtn} accessibilityRole="button">
            <Text style={styles.clearText}>{t('alerts_clear')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {upcoming.length ? (
        <>
          <Text style={styles.section}>{t('alerts_upcoming')}</Text>
          <View style={styles.card}>
            {upcoming.map((u, i) => (
              <View key={u.id || i} style={i > 0 ? styles.divider : null}>
                <Row item={u} when={u.when ? fmt(u.when) : u.repeats ? t('alerts_repeats') : ''} />
              </View>
            ))}
          </View>
        </>
      ) : null}

      <Text style={styles.section}>{t('alerts_recent')}</Text>
      {alerts && alerts.length ? (
        <View style={styles.card}>
          {alerts.map((a, i) => (
            <View key={a.id || i} style={i > 0 ? styles.divider : null}>
              <Row item={a} when={fmt(a.at)} onPress={a.type ? () => tapAlert(a.data) : null} />
            </View>
          ))}
        </View>
      ) : alerts ? (
        <View style={styles.empty}>
          <Image source={WHEEL_ICONS.fern} style={{ width: 64, height: 64, marginBottom: 8 }} resizeMode="contain" />
          <Text style={styles.emptyText}>{t('alerts_empty')}</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F7FAF3' },
  content: { padding: 16, paddingBottom: 120 },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  titleIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#ECF2E6', borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  title: { fontFamily: 'Playfair-Bold', fontSize: 28, color: DEEP },
  clearBtn: { minHeight: 40, paddingHorizontal: 12, justifyContent: 'center' },
  clearText: { fontFamily: 'Jost-SemiBold', fontSize: 15, color: '#4E7A54' },
  section: { fontFamily: 'Jost-Bold', fontSize: 13, color: MUTE, letterSpacing: 1, textTransform: 'uppercase', marginTop: 14, marginBottom: 6 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: LINE, paddingHorizontal: 12 },
  divider: { borderTopWidth: 1, borderTopColor: '#E5ECDF' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 10 },
  rowIcon: { width: 40, height: 40 },
  rowTitle: { fontFamily: 'Jost-SemiBold', fontSize: 15, color: DEEP },
  rowBody: { fontFamily: 'Jost-Regular', fontSize: 14, color: MUTE, marginTop: 2 },
  rowWhen: { fontFamily: 'Jost-Regular', fontSize: 12, color: MUTE, marginTop: 4 },
  empty: { alignItems: 'center', paddingVertical: 30, paddingHorizontal: 20 },
  emptyText: { fontFamily: 'Jost-Regular', fontSize: 15, color: MUTE, textAlign: 'center', lineHeight: 21 },
});

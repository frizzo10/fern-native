// "Create a menu paper" (Family Hub): pick the first day and 3-7 days, name the paper, choose whether the
// household gets a notification, then Fern writes the dinners up as a newspaper front page and it opens.
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useLanguage from '../../hooks/useLanguage';
import { parseDateKey } from '../../utils/familyDates';
import { MENU_PAPER_NAME_KEY, createMenuPaper, gatherActivities, gatherDinners, openMenuPaper, upcomingKeys } from '../../services/menuPaperService';

const INK = '#2F4535';
const DARK = '#3F5645';
const LINE = '#C8D6BE';
const MUTE = '#5C7262';

export default function MenuPaperModal({ visible, onClose, token, initialStart = 0, initialDays = 7 }) {
  const { t, locale } = useLanguage();
  const keys = useMemo(() => upcomingKeys(14), [visible]);
  const [start, setStart] = useState(0);
  const [count, setCount] = useState(7);
  const [name, setName] = useState('');
  const [inHousehold, setInHousehold] = useState(false);
  const [notify, setNotify] = useState(true);
  const [dinnerCount, setDinnerCount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [kbH, setKbH] = useState(0);

  useEffect(() => {
    if (!visible) return;
    setStart(Math.max(0, Math.min(13, Number(initialStart) || 0)));
    setCount(Math.max(3, Math.min(7, Number(initialDays) || 7)));
    setBusy(false);
    (async () => {
      try { setName((await AsyncStorage.getItem(MENU_PAPER_NAME_KEY)) || t('menu_paper_default_name')); } catch (e) { setName(t('menu_paper_default_name')); }
      try { const hh = JSON.parse((await AsyncStorage.getItem('fern_household')) || 'null'); setInHousehold(Boolean(hh && hh.id)); } catch (e) { setInHousehold(false); }
    })();
  }, [visible]);

  useEffect(() => {
    if (!visible) return undefined;
    let live = true;
    gatherDinners(keys[start], count, locale).then((d) => { if (live) setDinnerCount(d.reduce((a, x) => a + (x.dinners.length ? 1 : 0), 0)); }).catch(() => {});
    return () => { live = false; };
  }, [visible, start, count, locale]);

  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    const a = Keyboard.addListener('keyboardWillShow', (e) => setKbH(e.endCoordinates?.height || 0));
    const b = Keyboard.addListener('keyboardWillHide', () => setKbH(0));
    return () => { a.remove(); b.remove(); };
  }, []);

  const es = String(locale || '').startsWith('es');
  const dayChip = (i) => {
    if (i === 0) return t('menu_paper_today');
    if (i === 1) return t('menu_paper_tomorrow');
    const d = parseDateKey(keys[i]);
    return `${d.toLocaleDateString(es ? 'es' : 'en-US', { weekday: 'short' })} ${d.getDate()}`;
  };
  const endKey = (() => { const d = parseDateKey(keys[start]); d.setDate(d.getDate() + count - 1); return d; })();
  const shortDay = (d) => `${d.toLocaleDateString(es ? 'es' : 'en-US', { weekday: 'short' })} ${d.getDate()}`;

  const create = async () => {
    if (busy) return;
    Keyboard.dismiss();
    const paperName = String(name || '').trim().slice(0, 40) || t('menu_paper_default_name');
    setBusy(true);
    try {
      const days = (await gatherDinners(keys[start], count, locale)).filter((d) => d.dinners.length);
      if (!days.length) { setBusy(false); Alert.alert(t('menu_paper_none_title'), t('menu_paper_none_desc')); return; }
      const activities = await gatherActivities(keys[start], count);
      try { await AsyncStorage.setItem(MENU_PAPER_NAME_KEY, paperName); } catch (e) { /* not important */ }
      const res = await createMenuPaper({ token, name: paperName, days, activities, notify: inHousehold && notify, locale });
      setBusy(false);
      onClose?.();
      // iOS drops a new screen presented while this Modal is still closing.
      setTimeout(() => openMenuPaper(res.url), 600);
    } catch (e) {
      setBusy(false);
      Alert.alert(t('menu_paper_failed_title'), t('menu_paper_failed_desc'));
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => { if (!busy) onClose?.(); }}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => { if (!busy) onClose?.(); }} />
        <View style={[styles.sheet, kbH ? { marginBottom: kbH } : null]}>
          {busy ? (
            <View style={styles.busy}>
              <ActivityIndicator size="large" color={DARK} />
              <Text style={styles.busyTitle}>{t('menu_paper_writing')}</Text>
              <Text style={styles.busySub}>{t('menu_paper_writing_sub')}</Text>
            </View>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
              <View style={styles.headRow}>
                <Text style={styles.title}>📰 {t('menu_paper_title')}</Text>
                <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel={t('cancel_btn')}><Text style={styles.x}>✕</Text></TouchableOpacity>
              </View>
              <Text style={styles.sub}>{t('menu_paper_sub')}</Text>

              <Text style={styles.label}>{t('menu_paper_name_label')}</Text>
              <TextInput value={name} onChangeText={setName} maxLength={40} style={styles.input} placeholder={t('menu_paper_default_name')} placeholderTextColor="#8A9A8E" returnKeyType="done" onSubmitEditing={() => Keyboard.dismiss()} />

              <Text style={styles.label}>{t('menu_paper_starting')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
                {keys.slice(0, 8).map((k, i) => (
                  <TouchableOpacity key={k} style={[styles.chip, start === i && styles.chipOn]} onPress={() => setStart(i)}>
                    <Text style={[styles.chipText, start === i && styles.chipTextOn]}>{dayChip(i)}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.label}>{t('menu_paper_how_many')}</Text>
              <View style={styles.row}>
                {[3, 4, 5, 6, 7].map((n) => (
                  <TouchableOpacity key={n} style={[styles.chip, styles.chipWide, count === n && styles.chipOn]} onPress={() => setCount(n)}>
                    <Text style={[styles.chipText, count === n && styles.chipTextOn]}>{n}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.summary}>
                <Text style={styles.summaryText}>{t('menu_paper_covers', { from: shortDay(parseDateKey(keys[start])), to: shortDay(endKey) })}</Text>
                {dinnerCount != null ? <Text style={styles.summarySub}>{dinnerCount === 1 ? t('menu_paper_dinners_one') : t('menu_paper_dinners_many', { n: dinnerCount })}</Text> : null}
              </View>

              {inHousehold ? (
                <TouchableOpacity style={styles.check} onPress={() => setNotify((v) => !v)} activeOpacity={0.8}>
                  <View style={[styles.box, notify && styles.boxOn]}>{notify ? <Text style={styles.tick}>✓</Text> : null}</View>
                  <Text style={styles.checkText}>{t('menu_paper_notify')}</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity style={styles.create} onPress={create} activeOpacity={0.85}>
                <Text style={styles.createText}>{t('menu_paper_create')}</Text>
              </TouchableOpacity>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(30,50,36,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#F7FAF3', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 34, maxHeight: '88%' },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '700', color: INK },
  x: { fontSize: 20, color: MUTE, padding: 4 },
  sub: { fontSize: 14, color: MUTE, marginTop: 4, marginBottom: 6 },
  label: { fontSize: 12, fontWeight: '700', color: MUTE, letterSpacing: 0.6, marginTop: 14, marginBottom: 8 },
  input: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, borderRadius: 12, paddingHorizontal: 14, minHeight: 46, fontSize: 16, color: INK },
  row: { flexDirection: 'row', gap: 6 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: LINE, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  chipWide: { flex: 1, paddingHorizontal: 0 },
  chipOn: { backgroundColor: DARK, borderColor: DARK },
  chipText: { fontSize: 15, color: INK },
  chipTextOn: { color: '#F7FAF3', fontWeight: '700' },
  summary: { backgroundColor: '#ECF2E6', borderRadius: 12, padding: 12, marginTop: 14 },
  summaryText: { fontSize: 15, color: INK, fontWeight: '600' },
  summarySub: { fontSize: 13, color: MUTE, marginTop: 2 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: DARK, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: DARK },
  tick: { color: '#F7FAF3', fontWeight: '800' },
  checkText: { flex: 1, fontSize: 15, color: INK },
  create: { backgroundColor: DARK, borderRadius: 14, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  createText: { color: '#F7FAF3', fontSize: 17, fontWeight: '700' },
  busy: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  busyTitle: { fontSize: 18, fontWeight: '700', color: INK, textAlign: 'center' },
  busySub: { fontSize: 14, color: MUTE, textAlign: 'center' },
});

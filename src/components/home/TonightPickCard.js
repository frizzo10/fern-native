// Home card: Fern's dinner pick for tonight. Shows once a day while tonight has no dinner. Yes plans it on tonight's
// dinner (Family Hub, and so the Fern calendar link); "Something else" shows the next idea; "Not tonight" hides it
// until tomorrow. Logic and the 4 PM notice live in services/tonightPick.js.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import useLanguage from '../../hooks/useLanguage';
import MealPlannerImage from '../MealPlannerImage';
import { executeAgentActions, emitAgentChange, subscribeAgentChange } from '../../services/fernAgent';
import { mealIngredients } from '../../services/autopilot';
import {
  tonightPickOff, setTonightPickOff, tonightHasDinner, getTodayState, saveTodayState, fetchTonightOptions,
  scheduleTonightNotices, cancelTonightNotices,
} from '../../services/tonightPick';

export default function TonightPickCard({ user, ready, pushChangedFromStorage, pull, onVisible }) {
  const { t, locale } = useLanguage();
  const navigation = useNavigation();
  const [phase, setPhase] = useState('hidden'); // hidden | loading | pick | planned | failed
  const [option, setOption] = useState(null);
  const [info, setInfo] = useState(null); // { fromSaved, photo, items }
  const [busy, setBusy] = useState(false);
  const [listAdded, setListAdded] = useState(false);
  const running = useRef(false);
  const phaseRef = useRef('hidden');
  phaseRef.current = phase;

  const copy = useCallback(() => ({ title: t('tonight_notice_title'), body: t('tonight_notice_body'), bodyTitle: t('tonight_notice_body_title'), bodySale: t('tonight_notice_body_sale') }), [t]);

  const show = useCallback(async (opt) => {
    setOption(opt);
    setInfo(null);
    if (opt) mealIngredients(opt).then(setInfo).catch(() => {});
  }, []);

  const check = useCallback(async (force = false) => {
    if (!ready || !user?.token || running.current) return;
    if (await tonightPickOff()) { setPhase('hidden'); return; }
    const state = await getTodayState();
    const planned = await tonightHasDinner();
    if (planned || state?.answer) {
      if (state?.answer !== 'yes') setPhase('hidden');
      scheduleTonightNotices({ copy: copy(), skipToday: true });
      return;
    }
    if (state?.options?.length && !force) {
      await show(state.options[state.idx || 0] || state.options[0]);
      setPhase('pick');
      scheduleTonightNotices({ copy: copy(), todayTitle: state.options[state.idx || 0]?.title, todaySale: state.options[state.idx || 0]?.sale });
      return;
    }
    running.current = true;
    setPhase('loading');
    try {
      const opts = await fetchTonightOptions({ user, locale });
      if (!opts.length) { setPhase('failed'); return; }
      await saveTodayState({ options: opts, idx: 0, answer: null });
      await show(opts[0]);
      setPhase('pick');
      scheduleTonightNotices({ copy: copy(), todayTitle: opts[0].title, todaySale: opts[0].sale });
    } catch (e) {
      console.warn('[tonightPick]', e?.message || e);
      setPhase('failed');
    } finally { running.current = false; }
  }, [ready, user, locale, copy, show]);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check(); });
    const unsub = subscribeAgentChange(() => { tonightHasDinner().then((has) => { if (has && phaseRef.current === 'pick') setPhase('hidden'); }); });
    return () => { sub.remove(); unsub(); };
  }, [check]);

  const env = () => ({ pushChangedFromStorage, token: user?.token, canSaveUnlimited: true });

  const yes = async () => {
    if (!option || busy) return;
    setBusy(true);
    try {
      const out = await executeAgentActions([{ type: 'plan_meal', day_offset: 0, slot: 'Dinner', title: option.title, emoji: option.emoji, sides: option.sides }], env());
      if (!out?.mealOk) throw new Error('plan failed');
      await saveTodayState({ answer: 'yes' });
      await cancelTonightNotices(true);
      try { await pull?.(); } catch (e) { /* ignore */ }
      emitAgentChange();
      setPhase('planned');
    } catch (e) {
      console.warn('[tonightPick] yes', e?.message || e);
    } finally { setBusy(false); }
  };

  const addList = async () => {
    if (!option || busy) return;
    setBusy(true);
    try {
      await executeAgentActions([{ type: 'add_recipe_to_list', title: option.title, ingredients: option.ingredients || [] }], env());
      try { await pull?.(); } catch (e) { /* ignore */ }
      emitAgentChange();
      setListAdded(true);
    } catch (e) { /* ignore */ } finally { setBusy(false); }
  };

  const another = async () => {
    if (busy) return;
    const state = await getTodayState();
    const opts = state?.options || [];
    const next = (state?.idx || 0) + 1;
    if (next < opts.length) {
      await saveTodayState({ idx: next });
      await show(opts[next]);
      scheduleTonightNotices({ copy: copy(), todayTitle: opts[next].title, todaySale: opts[next].sale });
      return;
    }
    setBusy(true);
    setPhase('loading');
    try {
      const more = await fetchTonightOptions({ user, locale, exclude: opts.map((o) => o.title) });
      if (!more.length) { setPhase('pick'); return; }
      const all = [...opts, ...more];
      await saveTodayState({ options: all, idx: opts.length });
      await show(all[opts.length]);
      setPhase('pick');
    } catch (e) { setPhase('pick'); } finally { setBusy(false); }
  };

  const notTonight = async () => {
    await saveTodayState({ answer: 'no' });
    await cancelTonightNotices(true);
    setPhase('hidden');
  };

  // Simple Home: tell the screen whether this card is showing (it takes the Tonight spot while it is).
  useEffect(() => { onVisible?.(phase !== 'hidden'); }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const turnOff = async () => {
    await setTonightPickOff(true);
    setPhase('hidden');
  };

  if (phase === 'hidden') return null;

  if (phase === 'loading') {
    return (
      <View style={s.card}>
        <View style={s.rowCenter}><ActivityIndicator color="#3F5645" /><Text style={[s.body, { marginLeft: 10, marginTop: 0 }]}>{t('tonight_loading')}</Text></View>
      </View>
    );
  }

  if (phase === 'failed') {
    return (
      <View style={s.card}>
        <Text style={s.body}>{t('tonight_failed')}</Text>
        <View style={s.row}>
          <TouchableOpacity style={s.primary} onPress={() => check(true)}><Text style={s.primaryText}>{t('tonight_retry')}</Text></TouchableOpacity>
          <TouchableOpacity style={s.later} onPress={notTonight}><Text style={s.laterText}>{t('tonight_no')}</Text></TouchableOpacity>
        </View>
      </View>
    );
  }

  if (phase === 'planned') {
    return (
      <View style={s.card}>
        <Text style={s.title}>✅ {t('tonight_planned', { title: option?.title || '' })}</Text>
        <View style={s.row}>
          {listAdded
            ? <Text style={s.body}>{t('tonight_list_added')}</Text>
            : <TouchableOpacity style={s.primary} onPress={addList} disabled={busy}><Text style={s.primaryText}>{t('tonight_add_list')}</Text></TouchableOpacity>}
          <TouchableOpacity style={s.later} onPress={() => navigation.navigate('Family', { showDayOffset: 0, showNonce: Date.now() })}><Text style={s.laterText}>{t('tonight_see')}</Text></TouchableOpacity>
          <TouchableOpacity style={s.later} onPress={() => setPhase('hidden')}><Text style={s.laterText}>{t('autopilot_ok')}</Text></TouchableOpacity>
        </View>
      </View>
    );
  }

  const fb = <Text style={s.emoji}>{option?.emoji || '🍽️'}</Text>;
  return (
    <View style={s.card}>
      <Text style={s.label}>🌿 {t('tonight_label')}</Text>
      <View style={s.pickRow}>
        <View style={s.photo}>
          {info?.photo ? <Image source={{ uri: info.photo }} style={s.photoImg} /> : <MealPlannerImage title={option?.title || ''} variant="thumb" fallback={fb} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{option?.title}</Text>
          {info ? <Text style={[s.badge, info.fromSaved ? s.badgeSaved : s.badgeNew]}>{info.fromSaved ? t('tonight_from_saved') : t('tonight_new_idea')}</Text> : null}
          {option?.sides?.length ? <Text style={s.sides}>{t('tonight_with', { sides: option.sides.join(', ') })}</Text> : null}
        </View>
      </View>
      {option?.sale ? (
        <View style={s.saleTag}>
          <Text style={s.saleText}>🏷 {t('tonight_on_sale', { item: option.sale.item, store: option.sale.store })}{option.sale.bogo ? ` · ${t('deal_bogo')}` : (option.sale.price ? ` · ${option.sale.price}` : '')}</Text>
        </View>
      ) : null}
      {option?.why ? <Text style={s.body}>{option.why}</Text> : null}
      <View style={s.row}>
        <TouchableOpacity style={s.primary} onPress={yes} disabled={busy} accessibilityRole="button">
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{t('tonight_yes')}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={s.secondary} onPress={another} disabled={busy}><Text style={s.secondaryText}>{t('tonight_another')}</Text></TouchableOpacity>
        <TouchableOpacity style={s.later} onPress={notTonight}><Text style={s.laterText}>{t('tonight_no')}</Text></TouchableOpacity>
      </View>
      <TouchableOpacity onPress={turnOff} style={s.offLink}><Text style={s.offText}>{t('tonight_turn_off')}</Text></TouchableOpacity>
    </View>
  );
}

// Account setting: turn the daily pick back on (or off).
export function TonightPickSetting() {
  const { t } = useLanguage();
  const [on, setOn] = useState(true);
  useEffect(() => { tonightPickOff().then((off) => setOn(!off)); }, []);
  const flip = async (v) => { setOn(v); await setTonightPickOff(!v); };
  return (
    <View style={[s.card, { marginTop: 10, marginBottom: 0, flexDirection: 'row', alignItems: 'center' }]}>
      <View style={{ flex: 1, paddingRight: 10 }}>
        <Text style={s.title}>🌿 {t('tonight_setting_title')}</Text>
        <Text style={s.body}>{t('tonight_setting_desc')}</Text>
      </View>
      <Switch value={on} onValueChange={flip} trackColor={{ true: '#4E7A54' }} />
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#ECF2E6', borderRadius: 14, borderWidth: 1, borderColor: '#C8D6BE', padding: 14, marginBottom: 12 },
  label: { fontSize: 12, fontFamily: 'Jost-Bold', color: '#4E7A54', letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 8 },
  pickRow: { flexDirection: 'row', alignItems: 'center' },
  photo: { width: 72, height: 72, borderRadius: 12, overflow: 'hidden', backgroundColor: '#DDE7D5', marginRight: 12, alignItems: 'center', justifyContent: 'center' },
  photoImg: { width: 72, height: 72 },
  emoji: { fontSize: 34 },
  title: { fontSize: 17, fontFamily: 'Jost-Bold', color: '#2F4535' },
  badge: { alignSelf: 'flex-start', fontSize: 12, fontFamily: 'Jost-SemiBold', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, marginTop: 4, overflow: 'hidden' },
  badgeSaved: { backgroundColor: '#DDE7D5', color: '#2F4535' },
  badgeNew: { backgroundColor: '#FFF3C4', color: '#6B5A10' },
  saleTag: { alignSelf: 'flex-start', backgroundColor: '#FFF3C4', borderRadius: 10, borderWidth: 1, borderColor: '#E8D27A', paddingVertical: 6, paddingHorizontal: 10, marginTop: 10 },
  saleText: { fontSize: 14, fontFamily: 'Jost-SemiBold', color: '#5E4A06' },
  sides: { fontSize: 13, fontFamily: 'Jost-Regular', color: '#5C7262', marginTop: 3 },
  body: { fontSize: 14, fontFamily: 'Jost-Regular', color: '#5C7262', marginTop: 8, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 10 },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  primary: { backgroundColor: '#3F5645', borderRadius: 10, paddingVertical: 11, paddingHorizontal: 16, marginRight: 8, marginBottom: 4, minHeight: 44, justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontFamily: 'Jost-Bold' },
  secondary: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#C8D6BE', paddingVertical: 11, paddingHorizontal: 14, marginRight: 8, marginBottom: 4, minHeight: 44, justifyContent: 'center' },
  secondaryText: { color: '#3F5645', fontSize: 14, fontFamily: 'Jost-SemiBold' },
  later: { paddingVertical: 10, paddingHorizontal: 8 },
  laterText: { fontSize: 14, fontFamily: 'Jost-SemiBold', color: '#6B7F66' },
  offLink: { marginTop: 4, alignSelf: 'flex-start', paddingVertical: 4 },
  offText: { fontSize: 12, fontFamily: 'Jost-Regular', color: '#8A9A85', textDecorationLine: 'underline' },
});

import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Linking, ActivityIndicator, AppState, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import useLanguage from '../../hooks/useLanguage';
import { emitLocationChanged, getLocationSetupStatus, needsAlways, turnOnLocation } from '../../services/locationSetup';

const C = { forest: '#3F5645', orange: '#4E7A54', parch: '#F7FAF3', ink: '#2F4535', brown: '#6B7F66', border: '#E8E0D0', green: '#3F6845' };

// First-run (and later, if something is missing) explanation + one button. The phone's own questions are listed with the
// answer to tap. As soon as location works the screen closes by itself. onDone(status) fires once on close.
export default function LocationSetupModal({ visible, onDone }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState({ foreground: false, always: false, notifications: false, servicesOff: false, canAsk: true });
  const [busy, setBusy] = useState(false);
  const [toSettings, setToSettings] = useState(false);
  const busyRef = useRef(false);
  const doneRef = useRef(false);
  const finish = (st) => { if (doneRef.current) return; doneRef.current = true; onDone(st); };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    doneRef.current = false;
    setToSettings(false);
    const refresh = async (back) => {
      const st = await getLocationSetupStatus();
      if (!alive || busyRef.current) return; // the phone's own questions also send "active": wait for the answer instead
      setStatus(st);
      if (back && !st.servicesOff && st.foreground && (st.always || !needsAlways)) { emitLocationChanged(st); finishRef.current(st); }
    };
    refresh(false);
    // Coming back from the Settings app: re-check, and close if it is on now.
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refresh(true); });
    return () => { alive = false; sub.remove(); };
  }, [visible]);

  const enable = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const r = await turnOnLocation().catch(() => null);
    busyRef.current = false;
    setBusy(false);
    if (!r) return;
    setStatus(r.status);
    if (r.needSettings) setToSettings(true);
    else finish(r.status); // on, or they just said no: either way there is nothing more to do here
  };

  const settings = status.servicesOff || !status.canAsk || toSettings;
  const steps = settings
    ? [t('loc_step_settings'), t('loc_step_location'), t(needsAlways ? 'loc_step_always' : 'loc_step_while')]
    : [t('loc_ask_1'), ...(needsAlways ? [t('loc_ask_2')] : []), t('loc_ask_3')];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => finish(status)}>
      <SafeAreaView style={s.safe}>
        <ScrollView contentContainerStyle={s.body}>
          <Text style={s.emoji}>📍</Text>
          <Text style={s.title}>{t('loc_setup_title')}</Text>
          <Text style={s.sub}>{t('loc_setup_sub')}</Text>

          {status.servicesOff ? (
            <View style={s.warn}>
              <Text style={s.warnTitle}>{t('loc_setup_off_title')}</Text>
              <Text style={s.warnText}>{t('loc_setup_off_steps')}</Text>
            </View>
          ) : (
            <View style={s.card}>
              <Text style={s.cardTitle}>{t(settings ? 'loc_settings_title' : 'loc_ask_title')}</Text>
              {steps.map((label, i) => (
                <View key={label} style={s.row}>
                  <Text style={s.num}>{i + 1}</Text>
                  <Text style={s.rowText}>{label}</Text>
                </View>
              ))}
            </View>
          )}
          <Text style={s.hint}>{t('loc_setup_privacy')}</Text>
        </ScrollView>

        <View style={s.footer}>
          <TouchableOpacity testID="locsetup-enable" style={s.primary} onPress={settings ? () => Linking.openSettings() : enable} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{t(settings ? 'loc_setup_settings' : 'loc_setup_enable')}</Text>}
          </TouchableOpacity>
          <TouchableOpacity testID="locsetup-later" onPress={() => finish(status)} disabled={busy} style={s.later}>
            <Text style={s.laterText}>{t('loc_setup_later')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.parch },
  body: { flexGrow: 1, paddingHorizontal: 24, paddingVertical: 16, justifyContent: 'center' },
  emoji: { fontSize: 44, textAlign: 'center', marginBottom: 12 },
  title: { fontSize: 26, fontFamily: 'Playfair-Bold', color: C.ink, textAlign: 'center' },
  sub: { fontSize: 16, fontFamily: 'Jost-Regular', color: C.brown, textAlign: 'center', marginTop: 10, lineHeight: 23 },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 16, marginTop: 24 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  cardTitle: { fontSize: 14, fontFamily: 'Jost-Bold', color: C.brown, marginBottom: 4 },
  num: { width: 28, height: 28, lineHeight: 28, borderRadius: 14, overflow: 'hidden', textAlign: 'center', backgroundColor: '#DDE7D5', color: C.green, fontSize: 15, fontFamily: 'Jost-Bold', marginRight: 12 },
  rowText: { flex: 1, fontSize: 16, fontFamily: 'Jost-SemiBold', color: C.ink },
  hint: { fontSize: 13, fontFamily: 'Jost-Regular', color: C.brown, textAlign: 'center', marginTop: 14, lineHeight: 19 },
  footer: { paddingHorizontal: 24, paddingBottom: 16 },
  primary: { backgroundColor: C.orange, borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 17, fontFamily: 'Jost-Bold' },
  later: { alignItems: 'center', paddingVertical: 14 },
  warn: { backgroundColor: '#FFF6E0', borderRadius: 12, borderWidth: 1, borderColor: '#E8C97A', padding: 14, marginTop: 16 },
  warnTitle: { fontSize: 15, fontFamily: 'Jost-Bold', color: C.ink },
  warnText: { fontSize: 14, fontFamily: 'Jost-Regular', color: C.ink, marginTop: 6, lineHeight: 20 },
  laterText: { fontSize: 15, fontFamily: 'Jost-SemiBold', color: C.brown },
});

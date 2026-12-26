// Account > Store alerts: whether location is on, and one button that turns it on (services/locationSetup).
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import useLanguage from '../hooks/useLanguage';
import { turnOnLocationWithHelp, useLocationState } from '../services/locationSetup';

export default function LocationSetting() {
  const { t } = useLanguage();
  const state = useLocationState();
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  const turnOn = async () => {
    setBusy(true);
    try { await turnOnLocationWithHelp(t); } catch (e) { /* the row keeps showing the real state */ }
    setBusy(false);
  };
  return (
    <View style={s.card}>
      <View style={{ flex: 1, paddingRight: 10 }}>
        <Text style={s.title}>📍 {t('loc_row_title')}</Text>
        <Text style={s.body}>{t(state === 'on' ? 'loc_row_on' : state === 'partial' ? 'loc_row_partial' : 'loc_row_off')}</Text>
      </View>
      {state === 'on' ? <Text style={s.on}>✓</Text> : (
        <TouchableOpacity style={s.btn} activeOpacity={0.85} onPress={turnOn} disabled={busy} accessibilityRole="button" testID="account-location-on">
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{t('loc_row_btn')}</Text>}
        </TouchableOpacity>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#ECF2E6', borderRadius: 14, borderWidth: 1, borderColor: '#C8D6BE', padding: 14, marginTop: 10 },
  title: { fontSize: 17, fontFamily: 'Jost-Bold', color: '#2F4535' },
  body: { fontSize: 14, fontFamily: 'Jost-Regular', color: '#5C7262', marginTop: 4, lineHeight: 20 },
  on: { fontSize: 22, color: '#3F6845', fontFamily: 'Jost-Bold' },
  btn: { minHeight: 44, minWidth: 86, borderRadius: 12, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  btnText: { color: '#fff', fontSize: 15, fontFamily: 'Jost-Bold' },
});

// Account > "Meta glasses (test)". Only shown on the glasses test build (glassesAvailable).
// Step 1: Connect (opens the Meta AI app to allow Fern). Step 2: Allow the camera. Then shopping mode shows the Look bar.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useLanguage from '../hooks/useLanguage';
import { glassesAvailable, getGlassesStatus, connectGlasses, disconnectGlasses, allowGlassesCamera, onGlassesEvent } from '../services/glasses';

export default function GlassesCard() {
  const { t } = useLanguage();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // The toolkit's camera check answers "denied" whenever the glasses are briefly unreachable, so once Meta AI has
  // answered "granted" to Allow camera, remember it on the phone and trust that (device-only fern_glasses_cam_ok).
  const [camRemembered, setCamRemembered] = useState(false);
  useEffect(() => { AsyncStorage.getItem('fern_glasses_cam_ok').then((v) => setCamRemembered(v === '1')).catch(() => {}); }, []);

  const refresh = useCallback(async () => {
    if (!glassesAvailable) return;
    try { setSt(await getGlassesStatus()); setErr(''); } catch (e) { setErr(String((e && e.message) || e)); }
  }, []);

  useEffect(() => {
    if (!glassesAvailable) return undefined;
    refresh();
    const offs = [
      onGlassesEvent('onRegistrationStateChange', refresh),
      onGlassesEvent('onDevicesChange', refresh),
      onGlassesEvent('onPermissionStatusChange', refresh),
    ];
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    return () => { offs.forEach((off) => off()); sub.remove(); };
  }, [refresh]);

  if (!glassesAvailable) return null;

  const run = async (fn) => {
    setBusy(true);
    setErr('');
    try { await fn(); } catch (e) { setErr(String((e && e.message) || e)); }
    setBusy(false);
    refresh();
  };

  const registered = st && st.registration === 'registered';
  const cameraOk = Boolean(st && (st.camera === 'granted' || camRemembered));
  const deviceCount = st && Array.isArray(st.devices) ? st.devices.length : 0;
  const linkedCount = st && Array.isArray(st.devices) ? st.devices.filter((d) => d && d.linkState === 'connected').length : 0;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{`👓 ${t('glasses_title')}`}</Text>
      <Text style={styles.sub}>{t('glasses_sub')}</Text>
      {!st ? <ActivityIndicator style={{ marginTop: 10 }} color="#3F6845" /> : (
        <>
          <Text style={styles.line}>{`${registered ? '✓' : '1.'} ${registered ? t('glasses_connected') : t('glasses_step_connect')}`}</Text>
          {registered ? (
            <Text style={styles.line}>{`${cameraOk ? '✓' : '2.'} ${cameraOk ? t('glasses_camera_ok') : t('glasses_step_camera')}`}</Text>
          ) : null}
          {registered ? <Text style={styles.small}>{t('glasses_devices', { n: deviceCount })}</Text> : null}
          {registered && deviceCount > 0 && linkedCount === 0 ? <Text style={styles.warn}>{t('glasses_not_linked')}</Text> : null}
          {registered && cameraOk ? <Text style={styles.small}>{t('glasses_ready')}</Text> : null}
          {busy ? <ActivityIndicator style={{ marginTop: 10 }} color="#3F6845" /> : (
            <View style={styles.row}>
              {!registered ? (
                <TouchableOpacity style={styles.btn} onPress={() => run(connectGlasses)} activeOpacity={0.85}>
                  <Text style={styles.btnText}>{t('glasses_connect')}</Text>
                </TouchableOpacity>
              ) : null}
              {registered && !cameraOk ? (
                <TouchableOpacity style={styles.btn} onPress={() => run(async () => {
                  const r = await allowGlassesCamera();
                  if (r === 'granted' || (r && r.status === 'granted')) {
                    setCamRemembered(true);
                    AsyncStorage.setItem('fern_glasses_cam_ok', '1').catch(() => {});
                  }
                })} activeOpacity={0.85}>
                  <Text style={styles.btnText}>{t('glasses_allow_camera')}</Text>
                </TouchableOpacity>
              ) : null}
              {registered ? (
                <TouchableOpacity style={styles.btnGhost} onPress={() => run(async () => { await disconnectGlasses(); setCamRemembered(false); AsyncStorage.removeItem('fern_glasses_cam_ok').catch(() => {}); })} activeOpacity={0.85}>
                  <Text style={styles.btnGhostText}>{t('glasses_disconnect')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        </>
      )}
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#ECF2E6', borderWidth: 1, borderColor: '#C8D6BE', borderRadius: 16, padding: 16, marginTop: 14 },
  title: { fontSize: 17, fontWeight: '800', color: '#2F4535' },
  sub: { fontSize: 14, color: '#5C7262', marginTop: 4, lineHeight: 20 },
  line: { fontSize: 15, color: '#2F4535', marginTop: 10, fontWeight: '600' },
  small: { fontSize: 13, color: '#5C7262', marginTop: 6, lineHeight: 18 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  btn: { backgroundColor: '#3F6845', borderRadius: 999, paddingVertical: 12, paddingHorizontal: 18, minHeight: 44, justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  btnGhost: { borderWidth: 1.5, borderColor: '#3F6845', borderRadius: 999, paddingVertical: 11, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  btnGhostText: { color: '#3F6845', fontSize: 14, fontWeight: '800' },
  warn: { fontSize: 14, color: '#8A5A1E', marginTop: 8, lineHeight: 20, fontWeight: '600' },
  err: { fontSize: 13, color: '#B23A2A', marginTop: 8 },
});

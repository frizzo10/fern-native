import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, radius, shadow } from '../../constants/tokens';
import { scanCircular } from '../../services/scanCircularService';
import { discardLatestScan, fetchStoreDeals, sharedStoresToDeals } from '../../services/storeDealsService';
import { pickPhotoFromCamera, pickPhotoFromLibrary } from '../../services/photoPickerService';
import { captureFlyerPhoto, glassesAvailable } from '../../services/glasses';
import { zipsByStoreName } from '../../utils/storeZip';
import { brandOf, dealsForStore, sameStore } from '../../utils/flyerStore';
import { farFromStore } from '../../services/scanStore';
import { loadWeekDeals, replaceWeekDeals, saveWeekDeals } from '../../utils/savings';
import { logGame } from '../../utils/fernGame';

// Step 2 of the shopping trip: get this week's flyer into the app. Either reuse the ad other
// Fern shoppers already scanned for the user's saved stores, or scan a photo of the paper/online flyer.
// Whatever is read is remembered for the week (fern_week_deals) and shown in "This week's sales".
// Kept at module level so the "Read N items / Wrong photo" line survives the card swapping into the circular.
let lastScanMemo = null;

export default function FlyerSection({ user, stores, t, weekDeals, onDealsChanged, onScanned, onOpenStore, embedded, onGlassesVoice }) {
  const [shared, setShared] = useState([]); // [{ store, scannedAt, itemCount, items }]
  const [busy, setBusy] = useState(false);
  const [glassStep, setGlassStep] = useState(null); // { step: 'connect' | 'look', n } while the glasses take the photo
  const [last, setLastState] = useState(lastScanMemo); // { store, validDates, count, before }
  const setLast = (v) => { lastScanMemo = v; setLastState(v); };
  // The remembered scan line belongs to one store; never show Publix's "Read 8 items" while looking at Harris Teeter.
  const chainOf = (n) => String(n || '').toLowerCase().split(/ - |#/)[0].replace(/[^a-z0-9]/g, '');
  const hereKeys = Array.from(new Set((stores || []).map((x) => chainOf(x?.name)).filter(Boolean)));
  const lastHere = last && (hereKeys.length !== 1 || !chainOf(last.store) || sameStore(last.store, stores.find((x) => chainOf(x?.name))?.name)) ? last : null;
  const [secs, setSecs] = useState(0); // seconds since the scan started, shown while Fern reads the flyer
  useEffect(() => {
    if (!busy) { setSecs(0); return undefined; }
    const id = setInterval(() => setSecs((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [busy]);
  const triedShared = useRef(false);

  // Look for a flyer that is already on file, once per visit, when nothing is loaded yet.
  useEffect(() => {
    if (triedShared.current || weekDeals.length || !user?.token || !stores?.length) return;
    triedShared.current = true;
    fetchStoreDeals({ token: user.token, stores: stores.map((s) => s?.name), zips: zipsByStoreName(stores) })
      .then(setShared)
      .catch(() => {});
  }, [weekDeals.length, user?.token, stores]);

  const useShared = async () => {
    const deals = sharedStoresToDeals(shared);
    await saveWeekDeals(deals);
    logGame('circular');
    setShared([]);
    await onDealsChanged?.();
    onScanned?.();
  };

  // source: true = phone camera, false = photo library, 'glasses' = Meta glasses camera (glasses test build only).
  const scan = async (fromCamera) => {
    // Another town: is this ad from here, or from the saved store back home? (A wrong guess would mix two towns' prices.)
    let localZip = '';
    const one = hereKeys.length === 1 ? stores.find((x) => chainOf(x?.name)) : null;
    const away = one ? await farFromStore(one).catch(() => null) : null;
    if (away) {
      const answer = await new Promise((resolve) => Alert.alert(t('scan_town_title', { town: away.town }), t('scan_town_body', { store: brandOf(one.name) }), [
        { text: t('scan_town_here', { town: away.town }), onPress: () => resolve('here') },
        { text: t('scan_town_saved', { store: brandOf(one.name) }), onPress: () => resolve('saved') },
        { text: t('cancel_btn'), style: 'cancel', onPress: () => resolve('') },
      ]));
      if (!answer) return;
      if (answer === 'here') localZip = away.zip;
      await new Promise((r) => setTimeout(r, 400));
    }
    let picked;
    if (fromCamera === 'glasses') {
      try {
        const photo = await captureFlyerPhoto({ onStatus: setGlassStep });
        picked = { photo };
      } catch (e) {
        Alert.alert(t('glasses_flyer_failed_title'), String(e?.message || e));
        return;
      } finally {
        setGlassStep(null);
      }
    } else {
      picked = fromCamera ? await pickPhotoFromCamera({ quality: 0.5, maxWidth: 1800 }) : await pickPhotoFromLibrary({ quality: 0.5, maxWidth: 1800 });
    }
    if (picked.permissionDenied) {
      Alert.alert(t('permission_needed_title'), t('photo_permission_denied_desc'));
      return;
    }
    if (!picked.photo?.base64) return;
    setBusy(true);
    const before = await loadWeekDeals();
    try {
      const result = await scanCircular({ userId: user?.id, base64: picked.photo.base64, mimeType: picked.photo.mimeType, token: user?.token, zipCode: localZip || undefined, storeName: !localZip && stores?.length === 1 ? String(stores[0]?.name || '').split(/ - |#/)[0].trim() : undefined });
      const items = (result.items || []).filter((i) => i.name);
      if (!items.length) {
        Alert.alert(t('trip_flyer_none'));
        return;
      }
      setShared([]);
      await onDealsChanged?.();
      const after = await loadWeekDeals();
      // Count only the scanned store's items (week deals hold every store), so "in all" matches that store's circular.
      const scanStore = String(result.store || '').trim() || String(stores?.[0]?.name || '').trim();
      const onlyScanned = (list) => (scanStore ? dealsForStore(list, scanStore) : list);
      const beforeN = onlyScanned(before).length;
      const afterN = onlyScanned(after).length;
      const added = Math.max(0, afterN - beforeN); // items this page really added (repeats are merged away)
      setLast({ store: String(result.store || '').trim(), validDates: String(result.validDates || '').trim(), count: items.length, before, added, total: afterN });
      onScanned?.();
      // The circular was filed under a different store than the one open on this screen, so it is not shown here.
      // Say so on screen and offer to open it, instead of leaving the page looking unchanged.
      const hereStore = (stores || []).find((x) => chainOf(x?.name))?.name;
      const otherStore = hereKeys.length === 1 && chainOf(result.store) && !sameStore(result.store, hereStore);
      if (otherStore) {
        const shortName = String(result.store).split(/ - |#/)[0].trim();
        Alert.alert(
          t('trip_flyer_other_title', { store: shortName }),
          `${t('trip_flyer_other_body', { n: items.length, store: shortName })}${result.addedStore ? ` ${t('store_auto_added', { store: result.addedStore.name })}` : ''}`,
          [
            { text: t('trip_flyer_other_later'), style: 'cancel' },
            ...(onOpenStore ? [{ text: t('trip_flyer_other_view', { store: shortName }), onPress: () => onOpenStore(shortName) }] : []),
          ],
        );
      }
    } catch (e) {
      console.log('[trip] flyer scan failed', e?.message || e);
      Alert.alert(t('scan_circular_scan_failed_title'), t('scan_circular_scan_failed_desc'));
    } finally {
      setBusy(false);
    }
  };

  const retake = async () => {
    if (last?.before) await replaceWeekDeals(last.before);
    discardLatestScan({ token: user?.token });
    setLast(null);
    onDealsChanged?.();
  };

  const whenText = (iso) => {
    const ts = new Date(iso).getTime();
    const days = ts ? Math.max(0, Math.floor((Date.now() - ts) / 86400000)) : 0;
    return days === 0 ? t('psp_when_today') : days === 1 ? t('psp_when_yesterday') : t('psp_when_days_ago', { n: days });
  };

  // Walmart prices everything "every day" and has no dated weekly circular to scan, so don't ask for a photo.
  if (!embedded && !weekDeals.length && hereKeys.length === 1 && hereKeys[0].startsWith('walmart')) {
    return (
      <View style={[styles.card, shadow.card]}>
        <Text style={styles.title}>{`🛒 ${t('trip_flyer_walmart_title')}`}</Text>
        <Text style={styles.sub}>{t('trip_flyer_walmart_body')}</Text>
      </View>
    );
  }

  // No sale ad for this store yet: say so loudly, it is the first thing to do here.
  const needScan = !embedded && !weekDeals.length && !shared.length && !busy && !glassStep;
  const hereName = hereKeys.length === 1 ? String((stores || []).find((x) => chainOf(x?.name) === hereKeys[0])?.name || '').split(/ - |#/)[0].trim() : '';
  return (
    <View style={embedded ? styles.embedded : needScan ? [styles.card, styles.cardBold, shadow.card] : [styles.card, shadow.card]}>
      {embedded ? (
        <Text style={styles.moreTitle}>{`📷 ${t('trip_flyer_more')}`}</Text>
      ) : needScan ? (
        <>
          <Text style={styles.boldKicker}>{t('trip_flyer_need_kicker')}</Text>
          <Text style={styles.boldTitle}>{hereName ? t('trip_flyer_need_title', { store: hereName }) : t('trip_flyer_need_title_any')}</Text>
          <Text style={styles.boldSub}>{t('trip_flyer_need_sub')}</Text>
        </>
      ) : (
        <>
          <Text style={styles.title}>{`📰 ${t('trip_flyer_title')}`}</Text>
          <Text style={styles.sub}>{weekDeals.length ? t('trip_flyer_have', { n: weekDeals.length }) : t('trip_flyer_sub')}</Text>
        </>
      )}

      {shared.length > 0 && !weekDeals.length ? (
        <View style={styles.sharedBox}>
          <Text style={styles.sharedText}>
            {t('trip_flyer_shared', { stores: shared.map((k) => k.store).join(', '), n: shared.reduce((a, k) => a + (k.itemCount || k.items.length), 0), when: whenText(shared[0].scannedAt) })}
          </Text>
          <TouchableOpacity style={styles.primary} activeOpacity={0.88} onPress={useShared}>
            <Text style={styles.primaryText}>{t('trip_flyer_use')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {glassStep ? (
        <View style={styles.busyBox}>
          <ActivityIndicator size="large" color={'#4E7A54'} />
          <Text style={styles.busyTitle}>{glassStep.step === 'connect' ? t('glasses_flyer_connecting') : glassStep.n > 0 ? t('glasses_flyer_look', { n: glassStep.n }) : t('glasses_flyer_snap')}</Text>
          <Text style={styles.busyHint}>{t('glasses_flyer_hint')}</Text>
        </View>
      ) : busy ? (
        <View style={styles.busyBox}>
          <ActivityIndicator size="large" color={'#4E7A54'} />
          <Text style={styles.busyTitle}>{t('trip_flyer_scanning_title')}</Text>
          <Text style={styles.busyTime}>{`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`}</Text>
          <Text style={styles.busyHint}>{t('trip_flyer_scanning_hint')}</Text>
        </View>
      ) : (
        <View style={styles.btnRow}>
          <TouchableOpacity style={needScan ? styles.solid : styles.ghost} activeOpacity={0.88} onPress={() => scan(true)}>
            <Text style={needScan ? styles.solidText : styles.ghostText}>{t('trip_flyer_camera')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.ghost} activeOpacity={0.88} onPress={() => scan(false)}>
            <Text style={styles.ghostText}>{t('trip_flyer_library')}</Text>
          </TouchableOpacity>
        </View>
      )}
      {!busy && !glassStep && glassesAvailable ? (
        <TouchableOpacity style={[styles.ghost, styles.glassBtn]} activeOpacity={0.88} onPress={() => (onGlassesVoice ? onGlassesVoice() : scan('glasses'))}>
          <Text style={styles.ghostText}>{t('trip_flyer_glasses')}</Text>
        </TouchableOpacity>
      ) : null}

      {lastHere ? (
        <View style={styles.readBox}>
          <Text style={styles.readText}>{t('trip_flyer_read', { n: lastHere.count, store: lastHere.store || t('trip_flyer_unknown_store') })}{lastHere.validDates ? ` · ${lastHere.validDates}` : ''}</Text>
          {typeof lastHere.added === 'number' ? (
            <Text style={styles.addedText}>{lastHere.added > 0 ? `✓ ${t('trip_flyer_added', { added: lastHere.added, total: lastHere.total })}` : t('trip_flyer_added_none')}</Text>
          ) : null}
          <TouchableOpacity onPress={retake} activeOpacity={0.8}>
            <Text style={styles.retake}>{t('trip_flyer_wrong')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: radius.lg || 16, padding: 16, marginBottom: 14 },
  embedded: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#C8D6BE' },
  moreTitle: { fontSize: 14, fontWeight: '800', color: '#2F4535' },
  title: { fontSize: 16, fontWeight: '800', color: '#2F4535' },
  cardBold: { backgroundColor: '#ECF2E6', borderWidth: 2, borderColor: '#4E7A54' },
  boldKicker: { fontSize: 12, fontWeight: '800', color: '#3F6845', letterSpacing: 1.2 },
  boldTitle: { fontSize: 22, fontWeight: '900', color: '#2F4535', marginTop: 4, lineHeight: 27 },
  boldSub: { fontSize: 15, color: '#3F5645', marginTop: 6, lineHeight: 21 },
  solid: { flex: 1, backgroundColor: '#4E7A54', borderRadius: 999, paddingVertical: 12, alignItems: 'center' },
  solidText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  sub: { fontSize: 13, color: '#6B7F66', marginTop: 3 },
  sharedBox: { backgroundColor: '#DDE7D5', borderRadius: 12, padding: 12, marginTop: 10, gap: 8 },
  sharedText: { fontSize: 13, color: '#3F5645', lineHeight: 18 },
  primary: { backgroundColor: '#4E7A54', borderRadius: 999, paddingVertical: 10, alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  glassBtn: { flex: 0, marginTop: 10 },
  ghost: { flex: 1, borderWidth: 1, borderColor: '#4E7A54', borderRadius: 999, paddingVertical: 10, alignItems: 'center' },
  ghostText: { color: '#4E7A54', fontWeight: '700', fontSize: 14 },
  busyBox: { alignItems: 'center', gap: 6, marginTop: 12, paddingVertical: 18, paddingHorizontal: 14, borderRadius: 14, borderWidth: 2, borderColor: '#4E7A54', backgroundColor: '#ECF2E6' },
  busyTitle: { fontSize: 17, fontWeight: '800', color: '#2F4535', textAlign: 'center' },
  busyTime: { fontSize: 22, fontWeight: '800', color: '#4E7A54' },
  busyHint: { fontSize: 13, color: '#6B7F66', textAlign: 'center', lineHeight: 18 },
  readBox: { marginTop: 10, gap: 4 },
  readText: { fontSize: 13, color: '#2F4535', fontWeight: '600' },
  addedText: { fontSize: 14, color: '#3F6845', fontWeight: '800' },
  retake: { fontSize: 13, color: '#4E7A54', fontWeight: '700' },
});

// "Store layout": put the store's sections in the order you walk it (▲ / ▼ per section). Saved per store chain
// (utils/aisleOrder). Inline plain Views, so it can sit inside Shop with Fern's Modal without a nested Modal.
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import useLanguage from '../../hooks/useLanguage';
import { loadAisleOrder, saveAisleOrder, orderedAisles, subscribeAisleOrder, storeOrderKey } from '../../utils/aisleOrder';

export default function AisleOrderEditor({ storeName = '', onClose }) {
  const { t } = useLanguage();
  const [order, setOrder] = useState(null);
  const shortStore = String(storeName || '').split(/ - |#/)[0].trim();

  useEffect(() => {
    let alive = true;
    const load = () => loadAisleOrder(storeName).then((o) => { if (alive) setOrder(o); });
    load();
    const off = subscribeAisleOrder((k) => { if (k === storeOrderKey(storeName) || k === '_any') load(); });
    return () => { alive = false; off(); };
  }, [storeName]);

  const list = orderedAisles(order);
  const move = (i, d) => {
    const keys = list.map((a) => a.key);
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setOrder(keys);
    saveAisleOrder(storeName, keys);
  };
  const reset = () => { setOrder(null); saveAisleOrder(storeName, null); };

  return (
    <View style={styles.box}>
      <Text style={styles.title}>{shortStore ? t('aisle_order_title', { store: shortStore }) : t('aisle_order_title_any')}</Text>
      <Text style={styles.sub}>{t('aisle_order_sub')}</Text>
      {list.map((a, i) => (
        <View key={a.key} style={styles.row}>
          <Text style={styles.num}>{i + 1}</Text>
          <Text style={styles.name} numberOfLines={1}>{`${a.emoji} ${t(a.labelKey)}`}</Text>
          <TouchableOpacity accessibilityLabel={t('aisle_order_up')} disabled={i === 0} onPress={() => move(i, -1)} style={[styles.arrow, i === 0 && styles.off]}>
            <Text style={styles.arrowText}>▲</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel={t('aisle_order_down')} disabled={i === list.length - 1} onPress={() => move(i, 1)} style={[styles.arrow, i === list.length - 1 && styles.off]}>
            <Text style={styles.arrowText}>▼</Text>
          </TouchableOpacity>
        </View>
      ))}
      <View style={styles.footer}>
        <TouchableOpacity onPress={reset}><Text style={styles.reset}>{t('aisle_order_reset')}</Text></TouchableOpacity>
        <TouchableOpacity onPress={onClose} style={styles.done}><Text style={styles.doneText}>{t('aisle_order_done')}</Text></TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#C8D6BE', padding: 14, marginHorizontal: 16, marginVertical: 8 },
  title: { fontSize: 17, fontWeight: '800', color: '#2F4535' },
  sub: { fontSize: 13, color: '#5C7262', marginTop: 4, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: '#ECF2E6' },
  num: { width: 22, fontSize: 13, fontWeight: '700', color: '#6B7F66' },
  name: { flex: 1, fontSize: 16, color: '#2F4535' },
  arrow: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#ECF2E6', marginLeft: 6 },
  off: { opacity: 0.3 },
  arrowText: { fontSize: 16, color: '#3F5645' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  reset: { fontSize: 14, color: '#4E7A54', textDecorationLine: 'underline' },
  done: { backgroundColor: '#4E7A54', borderRadius: 12, paddingHorizontal: 22, height: 44, justifyContent: 'center' },
  doneText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});

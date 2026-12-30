// One card, no drop-downs: optional rows of chips that say which product is meant. Plain Views (not a Modal).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { dealDetail, detailFrom, fetchItemChoices, hasChoices, salePicks, usualFor } from '../../services/itemChoices';

export default function ItemChoiceCard({ item, usuals, deals, locale, token, t, onSave, onClose }) {
  const [choices, setChoices] = useState(null);
  const [loading, setLoading] = useState(true);
  const usual = usualFor(usuals, item.text);
  const [picks, setPicks] = useState(() => (item.detail && usual?.detail === item.detail ? usual.picks : null) || {});

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchItemChoices({ text: item.text, locale, token }).then((o) => { if (alive) { setChoices(o); setLoading(false); } });
    return () => { alive = false; };
  }, [item.text, locale]);

  const sales = salePicks(item.text, deals);
  const nothing = !loading && !hasChoices(choices) && !sales.length && !usual && !item.detail;
  // Nothing to choose (lemons): no card at all.
  useEffect(() => { if (nothing) onClose(); }, [nothing]);
  if (nothing) return null;

  const sizes = choices?.types?.find((x) => x.name === picks.type)?.sizes || [];
  const built = detailFrom(picks);

  const pick = (field, value) => setPicks((p) => {
    const next = { ...p, [field]: p[field] === value ? '' : value };
    if (field === 'type') next.size = ''; // sizes belong to the type
    return next;
  });

  const row = (field, label, values) => (values.length ? (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips}>
        {values.map((v) => (
          <TouchableOpacity key={v} style={[styles.chip, picks[field] === v && styles.chipOn]} activeOpacity={0.8} onPress={() => pick(field, v)}>
            <Text style={[styles.chipText, picks[field] === v && styles.chipTextOn]}>{v}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  ) : null);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title} numberOfLines={1}>{t('choice_title', { item: item.text })}</Text>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('cancel_btn')}>
          <Text style={styles.close}>✕</Text>
        </TouchableOpacity>
      </View>

      {usual && usual.detail !== item.detail ? (
        <TouchableOpacity testID="choice-usual" style={styles.big} activeOpacity={0.85} onPress={() => onSave(usual.detail, usual.picks)}>
          <Text style={styles.bigText}>{t('choice_usual', { detail: usual.detail })}</Text>
        </TouchableOpacity>
      ) : null}

      {sales.map((d, i) => (
        <TouchableOpacity key={`sale-${i}`} style={styles.sale} activeOpacity={0.85} onPress={() => onSave(dealDetail(d), null)}>
          <Text style={styles.saleText}>{`🏷 ${t('choice_on_sale', { item: [dealDetail(d), d.salePrice].filter(Boolean).join(' · ') })}`}</Text>
        </TouchableOpacity>
      ))}

      {row('type', t('choice_type'), (choices?.types || []).map((x) => x.name))}
      {row('flavor', t('choice_flavor'), choices?.flavors || [])}
      {row('size', t('choice_size'), sizes)}
      {row('brand', t('choice_brand'), choices?.brands || [])}
      {loading ? <ActivityIndicator style={{ marginVertical: 8 }} color="#4E7A54" /> : null}

      {built ? (
        <TouchableOpacity testID="choice-save" style={styles.save} activeOpacity={0.85} onPress={() => onSave(built, picks)}>
          <Text style={styles.saveText}>{t('choice_use', { detail: built })}</Text>
        </TouchableOpacity>
      ) : null}
      {item.detail ? (
        <TouchableOpacity style={styles.clear} onPress={() => onSave('', null)}>
          <Text style={styles.clearText}>{t('choice_any', { item: item.text })}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderColor: '#C8D6BE', borderWidth: 1.5, borderRadius: 16, padding: 14, marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  title: { flex: 1, fontFamily: 'Playfair-Bold', fontSize: 17, color: '#2F4535' },
  close: { fontSize: 18, color: '#6B7F66', paddingLeft: 10 },
  big: { backgroundColor: '#DDE7D5', borderRadius: 12, padding: 12, marginBottom: 8 },
  bigText: { fontFamily: 'Jost-SemiBold', fontSize: 15, color: '#2F4535' },
  sale: { backgroundColor: '#FFF6D8', borderRadius: 12, padding: 12, marginBottom: 8 },
  saleText: { fontFamily: 'Jost-SemiBold', fontSize: 14, color: '#5C4A12' },
  row: { marginTop: 6 },
  label: { fontFamily: 'Jost-SemiBold', fontSize: 13, color: '#5C7262', marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { borderColor: '#C8D6BE', borderWidth: 1.5, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9, marginRight: 8, marginBottom: 8, backgroundColor: '#F7FAF3' },
  chipOn: { backgroundColor: '#3F5645', borderColor: '#3F5645' },
  chipText: { fontFamily: 'Jost-SemiBold', fontSize: 14, color: '#3F5645' },
  chipTextOn: { color: '#FFFFFF' },
  save: { backgroundColor: '#4E7A54', borderRadius: 12, padding: 13, marginTop: 6, alignItems: 'center' },
  saveText: { fontFamily: 'Jost-SemiBold', fontSize: 15, color: '#FFFFFF', textAlign: 'center' },
  clear: { alignItems: 'center', paddingTop: 10 },
  clearText: { fontFamily: 'Jost-SemiBold', fontSize: 13, color: '#6B7F66' },
});

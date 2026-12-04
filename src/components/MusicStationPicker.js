import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import useLanguage from '../hooks/useLanguage';
import { MUSIC_STATIONS } from '../constants/musicStations';

// Inline list of music stations (plain Views, never a second Modal: iOS drops nested ones).
// dark = white text on a dark panel (Cook Mode); light = Shop with Fern.
export default function MusicStationPicker({ value, onPick, onClose, dark = false }) {
  const { t } = useLanguage();
  const items = [...MUSIC_STATIONS, { id: 'off', emoji: '🔇' }];
  return (
    <View style={[styles.box, dark ? styles.boxDark : styles.boxLight]}>
      <View style={styles.head}>
        <Text style={[styles.title, dark ? styles.textDark : styles.textLight]}>{t('music_pick_title')}</Text>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('cancel_btn')}>
          <Text style={[styles.x, dark ? styles.textDark : styles.textLight]}>×</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.grid}>
        {items.map((s) => {
          const on = s.id === value;
          return (
            <TouchableOpacity
              key={s.id}
              activeOpacity={0.85}
              onPress={() => onPick(s.id)}
              style={[styles.chip, dark ? styles.chipDark : styles.chipLight, on ? styles.chipOn : null]}
            >
              <Text style={[styles.chipText, dark || on ? styles.textDark : styles.textLight]} numberOfLines={1}>
                {`${s.emoji} ${t('cook_music_' + s.id)}`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 14, padding: 12, marginTop: 8 },
  boxDark: { backgroundColor: 'rgba(0,0,0,0.55)' },
  boxLight: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#C8D6BE', marginHorizontal: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 15, fontWeight: '800' },
  x: { fontSize: 24, lineHeight: 26, paddingHorizontal: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, width: '48%', borderRadius: 12, paddingHorizontal: 10, justifyContent: 'center' },
  chipDark: { backgroundColor: 'rgba(255,255,255,0.14)' },
  chipLight: { backgroundColor: '#ECF2E6', borderWidth: 1, borderColor: '#C8D6BE' },
  chipOn: { backgroundColor: '#4E7A54', borderColor: '#4E7A54' },
  chipText: { fontSize: 15, fontWeight: '700' },
  textDark: { color: '#FFFFFF' },
  textLight: { color: '#2F4535' },
});

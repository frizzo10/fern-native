// Profile card: which voice Fern speaks in (her usual voice, or a calm British one). Picking one plays a short
// sample in that voice. English only; in Spanish the card says she keeps her usual voice. See services/voiceStyle.js.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import useLanguage from '../hooks/useLanguage';
import { useFernVoice } from '../hooks/useFernVoice';
import { getVoiceStyle, setVoiceStyle } from '../services/voiceStyle';

const OPTIONS = [
  { id: 'fern', key: 'voice_style_fern' },
  { id: 'butler', key: 'voice_style_butler' },
];

export default function VoiceStylePicker({ token }) {
  const { t, locale } = useLanguage();
  const [style, setStyle] = useState(null);
  const { speakText, stopSpeaking } = useFernVoice({ token, allowFree: true, enabled: true });
  const english = String(locale || 'en').toLowerCase().startsWith('en');

  useEffect(() => { getVoiceStyle().then(setStyle).catch(() => setStyle('fern')); }, []);
  useEffect(() => () => { try { stopSpeaking(); } catch (e) { /* ignore */ } }, [stopSpeaking]);

  const pick = async (id) => {
    setStyle(id);
    await setVoiceStyle(id);
    if (english) speakText(t('voice_style_sample')).catch(() => {});
  };

  return (
    <View style={s.card}>
      <Text style={s.title}>🎙 {t('voice_style_title')}</Text>
      <Text style={s.desc}>{english ? t('voice_style_desc') : t('voice_style_es_note')}</Text>
      <View style={s.row}>
        {OPTIONS.map((o) => {
          const on = style === o.id;
          return (
            <TouchableOpacity key={o.id} style={[s.chip, on ? s.chipOn : null]} activeOpacity={0.85} onPress={() => pick(o.id)} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[s.chipText, on ? s.chipTextOn : null]} numberOfLines={1}>{on ? '✓ ' : ''}{t(o.key)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#ECF2E6', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 16, borderWidth: 1, borderColor: '#C8D6BE', marginBottom: 12 },
  title: { color: '#2F4535', fontFamily: 'Jost-Bold', fontSize: 14, lineHeight: 20 },
  desc: { color: '#5C7262', fontFamily: 'Jost-Regular', fontSize: 12, lineHeight: 17, marginTop: 4 },
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  chip: { flex: 1, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: '#C8D6BE', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  chipOn: { backgroundColor: '#4E7A54', borderColor: '#4E7A54' },
  chipText: { fontFamily: 'Jost-SemiBold', fontSize: 14, color: '#2F4535' },
  chipTextOn: { color: '#fff' },
});

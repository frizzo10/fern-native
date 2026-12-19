// A screen title with its wheel icon in front (Shopping, Family Hub, Recipes, Find, Coupons).
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { WHEEL_ICONS } from '../constants/wheelIcons';

export function TitleIconImage({ name, size = 34, style }) {
  const src = WHEEL_ICONS[name];
  if (!src) return null;
  return <Image source={src} style={[{ width: size, height: size }, style]} resizeMode="contain" accessible={false} />;
}

export default function TitleIcon({ name, size = 34, textStyle, children, numberOfLines, style }) {
  return (
    <View style={[s.row, style]}>
      <TitleIconImage name={name} size={size} style={s.icon} />
      <Text style={[textStyle, s.text]} numberOfLines={numberOfLines}>{children}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  icon: { marginRight: 8 },
  text: { flexShrink: 1 },
});

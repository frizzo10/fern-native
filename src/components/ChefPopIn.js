// The chef pops up on the right side of the screen while he talks (grows in with a little bounce) and waves for
// about a second each time he pops up (WAVE_MS), then his mouth moves while he talks. Otherwise he stays still. When he finishes he stays where he is with a small "Replay" button under him, until
// `resetKey` changes (a new step, the sheet closing). Only the Replay button (and the chef himself, when `onPress` is given) takes taps.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Text, TouchableOpacity, View } from 'react-native';
import ChefFace from './ChefFace';
import useLanguage from '../hooks/useLanguage';

const WAVE_MS = 1300;

export default function ChefPopIn({ talking, puppet, size = 170, bottom = 160, right = 8, onReplay, onPress, resetKey, stayAfter = true }) {
  const { t } = useLanguage();
  const pop = useRef(new Animated.Value(0)).current; // 0 = hidden, 1 = shown
  const [hasTalked, setHasTalked] = useState(false);
  const [mouth, setMouth] = useState(false);
  const [waving, setWaving] = useState(false);

  // A new step (or the sheet closing) hides him until he talks again.
  useEffect(() => {
    setHasTalked(false);
    pop.stopAnimation();
    pop.setValue(0);
  }, [resetKey, pop]);

  useEffect(() => {
    setMouth(!!talking);
    if (talking) setHasTalked(true);
  }, [talking]);

  // stayAfter=false (Cook Mode): he leaves 0.7 s after he stops talking (a short gap between two of his lines
  // doesn't make him duck out), so he never sits on the step text.
  const [lingering, setLingering] = useState(false);
  useEffect(() => {
    if (stayAfter) return undefined;
    if (talking) { setLingering(true); return undefined; }
    const id = setTimeout(() => setLingering(false), 700);
    return () => clearTimeout(id);
  }, [talking, stayAfter]);
  const shown = stayAfter ? (!!talking || hasTalked) : (!!talking || lingering);
  useEffect(() => {
    if (shown) {
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 90, useNativeDriver: true }).start();
      // A wave hello every time he pops up (not on Replay: he is already on screen then).
      setWaving(true);
      const id = setTimeout(() => setWaving(false), WAVE_MS);
      return () => clearTimeout(id);
    } else {
      setWaving(false);
      Animated.timing(pop, { toValue: 0, duration: 180, useNativeDriver: true }).start();
    }
  }, [shown, pop]);


  const canReplay = stayAfter && hasTalked && !talking && typeof onReplay === 'function';

  return (
    <Animated.View
      pointerEvents={shown ? 'box-none' : 'none'}
      style={{
        position: 'absolute',
        right,
        bottom,
        width: size,
        alignItems: 'center',
        opacity: pop.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
        transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) }],
      }}
    >
      {typeof onPress === 'function' ? (
        <TouchableOpacity activeOpacity={0.85} onPress={onPress} accessibilityLabel={t('chef_ask_a11y')} style={{ width: size, height: size }}>
          <ChefFace talking={mouth} waving={waving} puppet={!!puppet && !!talking && !waving} style={{ width: '100%', height: '100%' }} />
        </TouchableOpacity>
      ) : (
        <View pointerEvents="none" style={{ width: size, height: size }}>
          <ChefFace talking={mouth} waving={waving} puppet={!!puppet && !!talking && !waving} style={{ width: '100%', height: '100%' }} />
        </View>
      )}
      {canReplay ? (
        <TouchableOpacity
          onPress={onReplay}
          activeOpacity={0.85}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel={t('chef_replay')}
          style={{ marginTop: 4, backgroundColor: 'rgba(30,50,36,0.85)', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,210,122,0.8)', paddingVertical: 5, paddingHorizontal: 12 }}
        >
          <Text style={{ color: '#FFD27A', fontSize: 13, fontFamily: 'Jost-SemiBold' }}>↻ {t('chef_replay')}</Text>
        </TouchableOpacity>
      ) : null}
      {!canReplay ? <View style={{ height: 30 }} /> : null}
    </Animated.View>
  );
}

// The chef pops up on the right side of the screen while he talks (grows in with a little bounce, mouth moving,
// a gentle bob). When he finishes he stays where he is with a small "Replay" button under him, until
// `resetKey` changes (a new step, the sheet closing). Only the Replay button takes taps.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Text, TouchableOpacity, View } from 'react-native';
import ChefFace from './ChefFace';
import useLanguage from '../hooks/useLanguage';

export default function ChefPopIn({ talking, size = 170, bottom = 160, right = 8, onReplay, resetKey }) {
  const { t } = useLanguage();
  const pop = useRef(new Animated.Value(0)).current; // 0 = hidden, 1 = shown
  const bob = useRef(new Animated.Value(0)).current;
  const [hasTalked, setHasTalked] = useState(false);
  const [mouth, setMouth] = useState(false);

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

  const shown = !!talking || hasTalked;
  useEffect(() => {
    if (shown) {
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 90, useNativeDriver: true }).start();
    } else {
      Animated.timing(pop, { toValue: 0, duration: 180, useNativeDriver: true }).start();
    }
  }, [shown, pop]);

  useEffect(() => {
    if (!talking) { bob.stopAnimation(); bob.setValue(0); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 420, useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 420, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [talking, bob]);

  const canReplay = hasTalked && !talking && typeof onReplay === 'function';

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
      <Animated.View
        pointerEvents="none"
        style={{
          width: size,
          height: size,
          transform: [
            { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) },
            { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ['-2deg', '2deg'] }) },
          ],
        }}
      >
        <ChefFace talking={mouth} style={{ width: '100%', height: '100%' }} />
      </Animated.View>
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

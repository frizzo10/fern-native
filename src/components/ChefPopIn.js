// The chef pops in from the right edge of the screen while he talks (mouth moving, a gentle bob), and slides
// back out a moment after he stops. Nothing shows while he is quiet. Taps pass through it.
import React, { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import ChefFace from './ChefFace';

export default function ChefPopIn({ talking, size = 170, bottom = 160, right = 0 }) {
  const slide = useRef(new Animated.Value(0)).current; // 0 = hidden off screen, 1 = in view
  const bob = useRef(new Animated.Value(0)).current;
  const hideTimer = useRef(null);
  const [mouth, setMouth] = React.useState(false);

  useEffect(() => {
    if (talking) {
      if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
      setMouth(true);
      Animated.spring(slide, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true }).start();
      return undefined;
    }
    setMouth(false);
    // Wait a little: the chef often says two lines back to back, and he should not duck out between them.
    hideTimer.current = setTimeout(() => {
      hideTimer.current = null;
      Animated.timing(slide, { toValue: 0, duration: 320, useNativeDriver: true }).start();
    }, 700);
    return () => { if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; } };
  }, [talking, slide]);

  useEffect(() => {
    if (!talking) { bob.stopAnimation(); bob.setValue(0); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 420, useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 420, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [talking, bob]);

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        right,
        bottom,
        width: size,
        height: size,
        opacity: slide.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] }),
        transform: [
          { translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [size + 30, 0] }) },
          { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) },
          { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ['-2deg', '2deg'] }) },
        ],
      }}
    >
      <ChefFace talking={mouth} style={{ width: '100%', height: '100%' }} />
    </Animated.View>
  );
}

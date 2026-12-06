// The chef's head-and-shoulders picture. While `talking` is true the mouth moves: four pictures (closed, half open,
// open, rounded) sit on top of each other and only one is shown at a time, so nothing has to load mid-sentence.
// The mouth is not matched to the words (the app can't read the sound as it plays); it changes shape every
// 90-170 ms in a random order, which reads as talking at this small size.
// While `waving` is true he shows the raised-hand pictures instead, rocking the hand left and right (mouth closed).
import React, { useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { CHEF_BUST_FRAMES, CHEF_WAVE_FRAMES } from '../constants/chefPortrait';

const SEQ_OPEN = [1, 2, 3, 2, 1]; // indexes into CHEF_BUST_FRAMES (0 = closed)
const WAVE_SEQ = [1, 2, 1, 0]; // indexes into CHEF_WAVE_FRAMES: upright, right, upright, left
const ALL_FRAMES = [...CHEF_BUST_FRAMES, ...CHEF_WAVE_FRAMES];
const WAVE_BASE = CHEF_BUST_FRAMES.length;

export default function ChefFace({ talking, waving, style }) {
  const [frame, setFrame] = useState(0);
  const timer = useRef(null);
  const [waveIdx, setWaveIdx] = useState(0);

  useEffect(() => {
    if (!waving) return undefined;
    let i = 0;
    setWaveIdx(0);
    const id = setInterval(() => { i += 1; setWaveIdx(i % WAVE_SEQ.length); }, 160);
    return () => clearInterval(id);
  }, [waving]);

  useEffect(() => {
    if (!talking || waving) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      setFrame(0);
      return undefined;
    }
    let alive = true;
    const step = () => {
      if (!alive) return;
      // Mostly open shapes, with a short closed moment now and then, like a pause between words.
      const r = Math.random();
      const next = r < 0.18 ? 0 : SEQ_OPEN[Math.floor(Math.random() * SEQ_OPEN.length)];
      setFrame((f) => (f === next ? (next === 0 ? 1 : 0) : next));
      timer.current = setTimeout(step, 90 + Math.random() * 80);
    };
    step();
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [talking, waving]);

  const shownIdx = waving ? WAVE_BASE + WAVE_SEQ[waveIdx] : frame;

  return (
    <View style={[{ overflow: 'hidden' }, style]}>
      {ALL_FRAMES.map((src, i) => (
        <Image
          key={i}
          source={src}
          resizeMode="contain"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', opacity: i === shownIdx ? 1 : 0 }}
        />
      ))}
    </View>
  );
}

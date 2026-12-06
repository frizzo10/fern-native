// The chef's head-and-shoulders picture. While `talking` is true the mouth moves: four pictures (closed, half open,
// open, rounded) sit on top of each other and only one is shown at a time, so nothing has to load mid-sentence.
// The mouth is not matched to the words (the app can't read the sound as it plays); it changes shape every
// 90-170 ms in a random order, which reads as talking at this small size.
// While `waving` is true he shows the raised-hand pictures instead, rocking the hand left and right (mouth closed).
// While `puppet` is true (a joke) he holds his puppet and the puppet's jaw flaps instead of his mouth.
import React, { useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { CHEF_BUST_FRAMES, CHEF_PUPPET_FRAMES, CHEF_WAVE_FRAMES } from '../constants/chefPortrait';

const SEQ_OPEN = [1, 2, 3, 2, 1]; // indexes into CHEF_BUST_FRAMES (0 = closed)
const WAVE_SEQ = [1, 2, 1, 0]; // indexes into CHEF_WAVE_FRAMES: upright, right, upright, left
const ALL_FRAMES = [...CHEF_BUST_FRAMES, ...CHEF_WAVE_FRAMES, ...CHEF_PUPPET_FRAMES];
const WAVE_BASE = CHEF_BUST_FRAMES.length;
const PUPPET_BASE = WAVE_BASE + CHEF_WAVE_FRAMES.length;
const PUPPET_SEQ = [2, 1, 0, 1, 2, 2, 0]; // indexes into CHEF_PUPPET_FRAMES (0 = shut)

export default function ChefFace({ talking, waving, puppet, style }) {
  const [frame, setFrame] = useState(0);
  const timer = useRef(null);
  const [waveIdx, setWaveIdx] = useState(0);
  const [jaw, setJaw] = useState(0);

  useEffect(() => {
    if (!puppet || !talking) { setJaw(0); return undefined; }
    let i = 0;
    const id = setInterval(() => { i += 1; setJaw(PUPPET_SEQ[i % PUPPET_SEQ.length]); }, 120);
    return () => clearInterval(id);
  }, [puppet, talking]);

  useEffect(() => {
    if (!waving) return undefined;
    let i = 0;
    setWaveIdx(0);
    const id = setInterval(() => { i += 1; setWaveIdx(i % WAVE_SEQ.length); }, 160);
    return () => clearInterval(id);
  }, [waving]);

  useEffect(() => {
    if (!talking || waving || puppet) {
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
  }, [talking, waving, puppet]);

  const shownIdx = waving ? WAVE_BASE + WAVE_SEQ[waveIdx] : puppet ? PUPPET_BASE + jaw : frame;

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

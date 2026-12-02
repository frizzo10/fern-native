import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFernVoice } from '../../hooks/useFernVoice';
import { useContinuousMic } from '../../hooks/useContinuousMic';
import { captureLook, startLookSession } from '../../services/glasses';
import { scanCircular } from '../../services/scanCircularService';
import { loadWeekDeals } from '../../utils/savings';
import { dealsForStore } from '../../utils/flyerStore';

// Hands-free circular scan with the Meta glasses (glasses test build only). Started by ShoppingScreen on a store
// arrival when the glasses are connected and no flyer is loaded for that store. Fern greets, asks you to hold up the
// circular and say "ready"; on "ready" the glasses take the photo and the page is scanned; then "Next page?" until
// you say "done" (or three silent listens in a row). The glasses camera session stays open for the whole loop.

const DONE_RE = /\b(done|stop|finished|that'?s it|that is all|no more|cancel|nope|no|termin[eé]|ya est[aá]|basta|fin|para|nada m[aá]s)\b/i;
const READY_RE = /\b(ready|take it|take the picture|take a picture|picture|go|snap|now|yes|okay|ok|listo|lista|ya|toma|foto|s[ií])\b/i;

export default function GlassesVoiceScan({ go, greeting, storeName, user, t, onDealsChanged, onDone }) {
  const [phase, setPhase] = useState(null); // null | 'talk' | 'listen' | 'shoot' | 'read'
  const [secs, setSecs] = useState(0);
  const runRef = useRef(0);
  const sessionRef = useRef(null);
  const waitRef = useRef(null); // resolves with the next transcript ('' = heard nothing)
  const { prepareSpeech, playPrepared, stopSpeaking } = useFernVoice({ token: user?.token, allowFree: true, enabled: true });

  const onTranscript = useCallback((text) => { const w = waitRef.current; waitRef.current = null; if (w) w(String(text || '')); }, []);
  const onEmpty = useCallback(() => { const w = waitRef.current; waitRef.current = null; if (w) w(''); }, []);
  const onMicError = useCallback(() => { const w = waitRef.current; waitRef.current = null; if (w) w(''); }, []);
  const mic = useContinuousMic({ onTranscript, onEmpty, onError: onMicError, noSpeechMs: 9000, silenceMs: 900, autoSpeakReply: false, token: user?.token });
  const micRef = useRef(mic);
  micRef.current = mic;

  useEffect(() => {
    if (phase !== 'read') { setSecs(0); return undefined; }
    const id = setInterval(() => setSecs((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  const finish = useCallback(async () => {
    runRef.current += 1;
    const w = waitRef.current; waitRef.current = null; if (w) w('');
    try { await micRef.current.stop(); } catch (e) { /* ignore */ }
    const s = sessionRef.current; sessionRef.current = null;
    if (s) { try { await s.stop(); } catch (e) { /* ignore */ } }
    setPhase(null);
    onDone?.();
  }, [onDone]);

  useEffect(() => {
    if (!go) return undefined;
    const run = runRef.current + 1;
    runRef.current = run;
    const alive = () => runRef.current === run;
    const say = async (text) => {
      if (!alive()) return;
      setPhase('talk');
      const uri = await prepareSpeech(text).catch(() => null);
      if (!uri || !alive()) return;
      await new Promise((resolve) => {
        let done = false;
        const end = () => { if (!done) { done = true; resolve(); } };
        playPrepared(uri, end);
        setTimeout(end, 30000);
      });
    };
    const listen = async () => {
      if (!alive()) return '';
      setPhase('listen');
      const heard = new Promise((resolve) => { waitRef.current = resolve; setTimeout(() => { if (waitRef.current === resolve) { waitRef.current = null; resolve(''); } }, 40000); });
      try { await micRef.current.start(); } catch (e) { /* the timeout above answers */ }
      const text = await heard;
      try { await micRef.current.stop(); } catch (e) { /* ignore */ }
      return text;
    };

    (async () => {
      const store = String(storeName || '').split(/ - |#/)[0].trim();
      // Open the glasses camera while she greets, so "ready" is answered at once.
      const sessionP = startLookSession({ resolution: 'high' }).then((s) => { if (alive()) sessionRef.current = s; else s.stop(); return s; });
      sessionP.catch(() => {});
      await say(`${greeting ? `${greeting} ` : ''}${t('gvs_intro')}`);
      try { await sessionP; } catch (e) {
        await say(t('gvs_no_glasses'));
        if (alive()) finish();
        return;
      }
      let pages = 0;
      let quiet = 0;
      while (alive()) {
        const text = await listen();
        if (!alive()) return;
        if (!text.trim()) {
          quiet += 1;
          if (quiet >= 3) { await say(t('gvs_quiet')); break; }
          continue;
        }
        quiet = 0;
        if (DONE_RE.test(text) && !/\bready\b/i.test(text)) break;
        if (!READY_RE.test(text)) { await say(t('gvs_say_ready')); continue; }
        setPhase('shoot');
        let base64 = null;
        try { base64 = await captureLook(15000, 1800); } catch (e) {
          await say(t('gvs_photo_failed'));
          continue;
        }
        if (!alive()) return;
        setPhase('read');
        const before = await loadWeekDeals().catch(() => []);
        try {
          const result = await scanCircular({ userId: user?.id, base64, mimeType: 'image/jpeg', token: user?.token, storeName: store || undefined });
          if (!alive()) return;
          const items = (result.items || []).filter((i) => i.name);
          await onDealsChanged?.();
          if (!items.length) { await say(t('gvs_none')); continue; }
          const after = await loadWeekDeals().catch(() => []);
          const name = String(result.store || store || '').trim();
          const pick = (l) => (name ? dealsForStore(l, name) : l);
          const added = Math.max(0, pick(after).length - pick(before).length);
          pages += 1;
          await say(t('gvs_read', { n: added || items.length }));
        } catch (e) {
          await say(t('gvs_scan_failed'));
        }
      }
      if (!alive()) return;
      if (pages > 0) await say(t('gvs_done'));
      finish();
    })();
    return () => { runRef.current += 1; stopSpeaking?.(); };
  }, [go]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the screen ends the loop and closes the glasses camera.
  useEffect(() => () => {
    runRef.current += 1;
    try { micRef.current.stop(); } catch (e) { /* ignore */ }
    const s = sessionRef.current; sessionRef.current = null;
    if (s) s.stop().catch(() => {});
  }, []);

  if (!phase) return null;
  const line = phase === 'listen' ? t('gvs_bar_listen')
    : phase === 'shoot' ? t('glasses_flyer_snap')
      : phase === 'read' ? `${t('trip_flyer_scanning_title')} ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
        : t('gvs_bar_talk');
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.bar}>
        <Text style={styles.text}>{`👓 ${line}`}</Text>
        <TouchableOpacity onPress={() => { stopSpeaking?.(); finish(); }} style={styles.stop} activeOpacity={0.8}>
          <Text style={styles.stopText}>{t('gvs_stop')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 6, left: 12, right: 12, zIndex: 40 },
  bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#2F4535', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14 },
  text: { flex: 1, color: '#F7FAF3', fontSize: 15, fontFamily: 'Jost-Medium' },
  stop: { marginLeft: 10, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#F7FAF3', minHeight: 36, justifyContent: 'center' },
  stopText: { color: '#2F4535', fontSize: 14, fontFamily: 'Jost-Medium' },
});

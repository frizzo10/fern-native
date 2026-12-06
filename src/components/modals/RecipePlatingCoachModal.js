import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import useLanguage from '../../hooks/useLanguage';
import { fetchPlatingCoach } from '../../services/platingCoachService';
import { useFernVoice } from '../../hooks/useFernVoice';
import { chefVoiceFor } from '../../services/cookChefService';
import { CHEF_FULL, showChefFor } from '../../constants/chefPortrait';
import ChefFace from '../ChefFace';
import { chefJoke, jokeTime } from '../../utils/chefJokes';

export default function RecipePlatingCoachModal({ visible, recipe, user, onClose }) {
  const { t, locale } = useLanguage();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [vibe, setVibe] = useState('');
  const [plateChoice, setPlateChoice] = useState('');
  const [composition, setComposition] = useState([]);
  const [garnishes, setGarnishes] = useState([]);
  const [sauceApplication, setSauceApplication] = useState('');
  // Spoken walk-through: the chef voice (Echo, English) or Fern (Spanish) reads each part; the part being read is outlined.
  const voice = useFernVoice({});
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const [part, setPart] = useState(null); // 'plate' | 'comp-<i>' | 'garnish' | 'sauce' | 'talk'
  const [talking, setTalking] = useState(false);
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!talking) { bob.stopAnimation(); bob.setValue(0); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 420, useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 420, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [talking, bob]);
  const runRef = useRef(0);

  const stopTalk = () => {
    runRef.current += 1;
    try { voiceRef.current.stopSpeaking(); } catch (e) { /* ignore */ }
    setTalking(false);
    setPart(null);
  };

  const talkThrough = async () => {
    const run = ++runRef.current;
    const v = chefVoiceFor(locale);
    const pick = (base, n) => t(`${base}_${1 + Math.floor(Math.random() * n)}`);
    const segs = [{ key: 'talk', text: `${pick('chef_plate', 3)} ${t('plating_say_intro')}` }];
    if (plateChoice) segs.push({ key: 'plate', text: t('plating_say_plate', { text: plateChoice }) });
    composition.forEach((c, i) => segs.push({ key: `comp-${i}`, text: `${t('cook_voice_step', { n: i + 1 })} ${c}` }));
    if (sauceApplication) segs.push({ key: 'sauce', text: t('plating_say_sauce', { text: sauceApplication }) });
    if (garnishes.length) segs.push({ key: 'garnish', text: t('plating_say_garnish', { list: garnishes.join(', ') }) });
    if (jokeTime(0.4)) segs.push({ key: 'talk', text: chefJoke(t) });
    segs.push({ key: 'talk', text: pick('chef_done', 3) });
    setTalking(true);
    // Fetch every line at once, play them one after another.
    const uris = segs.map((sg) => voiceRef.current.prepareSpeech(sg.text, v ? { voice: v } : {}).catch(() => null));
    for (let i = 0; i < segs.length; i += 1) {
      const uri = await uris[i];
      if (run !== runRef.current) return;
      if (!uri) continue;
      setPart(segs[i].key);
      await new Promise((resolve) => {
        let done = false;
        const end = () => { if (!done) { done = true; resolve(); } };
        if (!voiceRef.current.playPrepared(uri, end)) end();
        setTimeout(end, 45000);
      });
      if (run !== runRef.current) return;
    }
    setTalking(false);
    setPart(null);
  };

  // Nothing plays by itself: once the advice has loaded the person chooses (big "Talk me through it" button). Stop when the sheet closes.
  const ready = Boolean(visible && !isLoading && !error && (plateChoice || composition.length));
  const [asked, setAsked] = useState(true); // the choice card is showing
  useEffect(() => {
    setAsked(true);
    if (!ready) return undefined;
    return () => { stopTalk(); };
  }, [ready]); // eslint-disable-line

  useEffect(() => {
    if (!visible || !recipe) return;
    let cancelled = false;
    setIsLoading(true);
    setError('');
    setVibe('');
    setPlateChoice('');
    setComposition([]);
    setGarnishes([]);
    setSauceApplication('');

    fetchPlatingCoach({ userId: user?.id, recipe, locale, token: user?.token })
      .then((result) => {
        if (cancelled) return;
        setVibe(result.vibe);
        setPlateChoice(result.plateChoice);
        setComposition(result.composition);
        setGarnishes(result.garnishes);
        setSauceApplication(result.sauceApplication);
      })
      .catch(() => {
        if (cancelled) return;
        setError(t('plating_fetch_error'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [visible, recipe?.id]);

  if (!visible || !recipe) return null;
  const lit = (key) => (part === key ? styles.cardLit : null);

  return (
    <View style={[styles.overlayRoot, { width: screenWidth, height: screenHeight }]}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={styles.backdropTap} activeOpacity={1} onPress={onClose} />

        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>{t('recipe_plating_coach_title')}</Text>
              <Text style={styles.subtitle}>{t('recipe_plating_coach_subtitle')}</Text>
            </View>
            {ready ? (
              <TouchableOpacity style={styles.talkBtn} activeOpacity={0.85} onPress={() => (talking ? stopTalk() : talkThrough())} accessibilityLabel={t(talking ? 'plating_talk_stop' : 'plating_talk_play')}>
                <Text style={styles.talkText}>{talking ? '⏹' : '🔊'}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.85} onPress={onClose}>
              <Text style={styles.closeText}>×</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
            {isLoading ? (
              <View style={styles.loadingWrap}>
                <Text style={styles.loadingEmoji}>🎨</Text>
                <Text style={styles.loadingTitle}>{t('plating_loading_title')}</Text>
                <Text style={styles.loadingSubtitle}>{t('plating_loading_subtitle')}</Text>
                <ActivityIndicator size="small" color="#3F5645" style={{ marginTop: 14 }} />
              </View>
            ) : error ? (
              <View style={styles.loadingWrap}>
                <Text style={styles.loadingEmoji}>🎨</Text>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : (
              <>
                {talking && showChefFor(locale) ? (
                  <View style={styles.chefTalkRow}>
                    <Animated.View style={[styles.chefTalkFace, { transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }, { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ['-2deg', '2deg'] }) }] }]}>
                      <ChefFace talking style={{ width: '100%', height: '100%' }} />
                    </Animated.View>
                    <Text style={styles.chefTalkText}>{t('chef_badge_talking')}</Text>
                  </View>
                ) : null}
                {asked && !talking ? (
                  <View style={styles.askCard}>
                    {showChefFor(locale) ? (
                      <View style={styles.askChefRow}>
                        <Image source={CHEF_FULL} resizeMode="contain" style={styles.askChefImg} />
                        <Text style={[styles.askTitle, { flex: 1 }]}>{t('plating_ask_title')}</Text>
                      </View>
                    ) : (
                      <Text style={styles.askTitle}>{t('plating_ask_title')}</Text>
                    )}
                    <View style={styles.askRow}>
                      <TouchableOpacity style={styles.askYes} activeOpacity={0.85} onPress={() => { setAsked(false); talkThrough(); }}>
                        <Text style={styles.askYesText}>🔊 {t('plating_ask_yes')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.askNo} activeOpacity={0.85} onPress={() => setAsked(false)}>
                        <Text style={styles.askNoText}>{t('plating_ask_no')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : null}
                {vibe ? (
                  <View style={styles.vibeBadgeWrap}>
                    <View style={styles.vibeBadge}>
                      <Text style={styles.vibeBadgeText}>{vibe.toUpperCase()}</Text>
                    </View>
                  </View>
                ) : null}

                {plateChoice ? (
                  <View style={[styles.card, lit('plate')]}>
                    <Text style={styles.cardLabel}>{t('plating_plate_label')}</Text>
                    <Text style={styles.cardText}>{plateChoice}</Text>
                  </View>
                ) : null}

                {composition.length ? (
                  <View style={styles.card}>
                    <Text style={styles.cardLabel}>{t('plating_composition_label')}</Text>
                    {composition.map((step, index) => (
                      <View key={`plating-step-${index}`} style={[styles.stepRow, part === `comp-${index}` && styles.stepLit]}>
                        <Text style={styles.stepNum}>{index + 1}.</Text>
                        <Text style={styles.stepText}>{step}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {garnishes.length ? (
                  <View style={[styles.card, lit('garnish')]}>
                    <Text style={styles.cardLabel}>{t('plating_garnishes_label')}</Text>
                    <View style={styles.chipRow}>
                      {garnishes.map((garnish, index) => (
                        <View key={`plating-garnish-${index}`} style={styles.chip}>
                          <Text style={styles.chipText}>{garnish}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {sauceApplication ? (
                  <View style={[styles.card, lit('sauce')]}>
                    <Text style={styles.cardLabel}>{t('plating_sauce_label')}</Text>
                    <Text style={styles.cardText}>{sauceApplication}</Text>
                  </View>
                ) : null}

                <TouchableOpacity style={styles.doneBtn} activeOpacity={0.85} onPress={onClose}>
                  <Text style={styles.doneBtnText}>{t('done_btn').toUpperCase()}</Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
    elevation: 10,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.34)',
    justifyContent: 'flex-end',
  },
  backdropTap: {
    ...StyleSheet.absoluteFillObject,
  },
  sheet: {
    maxHeight: '88%',
    backgroundColor: '#ECF2E6',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#C8D6BE',
    gap: 10,
  },
  headerTextWrap: {
    flex: 1,
  },
  title: {
    color: '#2F4535',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 22,
    lineHeight: 28,
  },
  subtitle: {
    marginTop: 4,
    color: '#6B7F66',
    fontFamily: 'Jost-Regular',
    fontSize: 12,
  },
  askCard: { backgroundColor: '#ECF2E6', borderRadius: 16, borderWidth: 1, borderColor: '#C8D6BE', padding: 14, marginBottom: 14 },
  askChefRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  askChefImg: { width: 70, height: 86 },
  chefTalkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#ECF2E6', borderRadius: 16, borderWidth: 1, borderColor: '#C8D6BE', paddingVertical: 6, paddingHorizontal: 12, marginBottom: 14 },
  chefTalkFace: { width: 64, height: 64 },
  chefTalkText: { flex: 1, fontSize: 15, fontFamily: 'Jost-SemiBold', color: '#2F4535' },
  askTitle: { fontSize: 16, fontFamily: 'Jost-SemiBold', color: '#2F4535', marginBottom: 10 },
  askRow: { flexDirection: 'row', gap: 10 },
  askYes: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  askYesText: { color: '#fff', fontSize: 15, fontFamily: 'Jost-Bold' },
  askNo: { minHeight: 48, borderRadius: 24, borderWidth: 1.5, borderColor: '#4E7A54', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  askNoText: { color: '#3F6845', fontSize: 15, fontFamily: 'Jost-Bold' },
  talkBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#4E7A54', alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  talkText: { fontSize: 18, color: '#fff' },
  cardLit: { borderColor: '#4E7A54', borderWidth: 2, backgroundColor: '#ECF2E6' },
  stepLit: { backgroundColor: '#ECF2E6', borderRadius: 8 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#C8D6BE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: '#2F4535',
    fontSize: 20,
    lineHeight: 22,
    fontFamily: 'Jost-Regular',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 30,
  },
  loadingWrap: {
    alignItems: 'center',
    paddingVertical: 50,
  },
  loadingEmoji: {
    fontSize: 44,
    marginBottom: 14,
  },
  loadingTitle: {
    color: '#2F4535',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 18,
  },
  loadingSubtitle: {
    marginTop: 6,
    color: '#6B7F66',
    fontFamily: 'PlayfairDisplay-Italic',
    fontSize: 13,
    textAlign: 'center',
  },
  errorText: {
    marginTop: 6,
    color: '#B03A3A',
    fontFamily: 'Jost-Regular',
    fontSize: 13,
    textAlign: 'center',
  },
  vibeBadgeWrap: {
    alignItems: 'center',
    marginBottom: 16,
  },
  vibeBadge: {
    borderRadius: 999,
    backgroundColor: '#3F5645',
    paddingHorizontal: 22,
    paddingVertical: 10,
  },
  vibeBadgeText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
    letterSpacing: 1.5,
  },
  card: {
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginBottom: 14,
  },
  cardLabel: {
    color: '#8C6B3F',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
    letterSpacing: 1.2,
    marginBottom: 10,
  },
  cardText: {
    color: '#2F4535',
    fontFamily: 'Jost-Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  stepNum: {
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
    lineHeight: 22,
  },
  stepText: {
    flex: 1,
    color: '#2F4535',
    fontFamily: 'Jost-Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
    borderRadius: 999,
    backgroundColor: '#E4EEE1',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipText: {
    color: '#3F5645',
    fontFamily: 'Jost-Bold',
    fontSize: 13,
  },
  doneBtn: {
    marginTop: 4,
    borderRadius: 14,
    backgroundColor: '#4E7A54',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  doneBtnText: {
    color: '#ECF2E6',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
    letterSpacing: 0.5,
  },
});

// Wheel Home (2026-12-18), from Frank's mockup. The whole Home is one spinning wheel: drag it round with a finger (it keeps
// turning a little after you let go), tap a slice to go there, tap the middle to open or scan your store's circular.
// The slices are Shopping list, Tonight, Family Hub, Recipes, Coupons, Find and Fern AI. The icons stay upright while
// the wheel turns. Purely presentational like SimpleHome: HomeScreen owns the data and the handlers.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Image, Linking, Modal, PanResponder, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LAUNCH_ALL_FREE } from '../../constants/launch';
import { WHEEL_DISC, WHEEL_ICONS, WHEEL_WEDGES } from '../../constants/wheelIcons';
import { turnOnLocationWithHelp, useLocationState } from '../../services/locationSetup';
import { tourTargetRef } from '../../services/tourTargets';
import { openHelp } from '../../services/helpBus';
import { chainKey, pickMainStore } from '../../utils/flyerStore';
import { pagesThisWeek } from '../../utils/scanStats';
import { storeCouponUrl } from '../trip/DigitalCouponHowTo';

const INK = '#3F5645';
const DEEP = '#2F4535';
const MUTE = '#5C7262';
const CARD = '#ECF2E6';
const LINE = '#C8D6BE';
const GREEN = '#4E7A54';
const AMBER = '#B8741F';
const HUB = '#2F5E40';
const CREAM = '#ECF2E6';
const ALERTS_NO_KEY = 'fern_alerts_link_no'; // said not now to "always" from the wheel's link (device-only)
const HOME_STORE_KEY = 'fern_home_store';

const SLICES = [
  { key: 'shopping', label: 'wheel_shopping' },
  { key: 'tonight', label: 'wheel_tonight' },
  { key: 'family', label: 'wheel_family' },
  { key: 'recipes', label: 'wheel_recipes' },
  { key: 'coupons', label: 'wheel_coupons' },
  { key: 'find', label: 'wheel_find' },
  { key: 'fern', label: 'wheel_fern', dark: true },
];
const STEP = 360 / SLICES.length;
let welcomeSpinDone = false; // the little hello spin plays once per app run

const shortName = (s, t) => String(s?.name || '').split(/ - |#/)[0].trim() || t('store_fallback_label');
const norm = (d) => ((d % 360) + 540) % 360 - 180; // any angle to -180..180

export default function WheelHome({
  t,
  localeLabel,
  tierBadgeLabel,
  onOpenLanguage,
  greeting,
  stores,
  storeTaps,
  hereStore,
  circularCounts,
  sharedChains,
  scanStats,
  onStorePress,
  onFixStoreLocation,
  onRemoveStore,
  onAddStore,
  myPlace, // { lat, lng, zip, town } when the phone's location is allowed
  onScanNew, // scan an ad with no store picked: the scan adds the store
  onSlice,
  tools,
  libraryItems,
  renderTonightPick,
  tonightOpenAt,
  onPlanTonightMyself,
  hasTonightDinner,
  onOpenTonightDinner,
  hiddenCards,
  onScrollLock,
  previews,
}) {
  const { width: winW, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [chosen, setChosen] = useState(null); // remembered
  const [picked, setPicked] = useState(null); // picked since the app opened: wins even far from home
  const [tonightOpen, setTonightOpen] = useState(false);
  // Location off: one small link under the store. "Only while open" shows it too until they say not now once.
  const locState = useLocationState();
  const [alertsNo, setAlertsNo] = useState(true);
  useEffect(() => { AsyncStorage.getItem(ALERTS_NO_KEY).then((v) => setAlertsNo(v === '1')).catch(() => {}); }, []);
  const locLink = locState === 'off' ? t('wheel_loc_off') : locState === 'partial' && !alertsNo ? t('wheel_loc_partial') : '';
  const locBusy = useRef(false);
  const turnOnLoc = async () => {
    if (locBusy.current) return;
    locBusy.current = true;
    const no = () => { setAlertsNo(true); AsyncStorage.setItem(ALERTS_NO_KEY, '1').catch(() => {}); };
    try { await turnOnLocationWithHelp(t, locState === 'partial' ? no : undefined); } catch (e) { /* the link stays */ }
    locBusy.current = false;
  };

  useEffect(() => { AsyncStorage.getItem(HOME_STORE_KEY).then((v) => v && setChosen(v)).catch(() => {}); }, []);
  // The 4 PM "tonight's pick" notification lands here: open the Tonight sheet.
  useEffect(() => { if (tonightOpenAt) setTonightOpen(true); }, [tonightOpenAt]);

  // Travelled to another area: a store picked back there no longer holds, follow the location again.
  const lastArea = useRef('');
  useEffect(() => {
    const area = String(myPlace?.zip || '').slice(0, 3);
    if (!area) return;
    if (lastArea.current && lastArea.current !== area) setPicked(null);
    lastArea.current = area;
  }, [myPlace?.zip]);

  // ---- Which store the wheel is about: the one you are standing in, else the one you picked, else the most tapped ----
  const list = (stores || []).filter(Boolean);
  const { store: main, isHere, away } = pickMainStore({ stores: list, here: hereStore, picked, chosen, taps: storeTaps, pos: myPlace });
  const status = (() => {
    const key = chainKey(main?.name);
    if (!key) return null;
    const n = (circularCounts && circularCounts[key]) || 0;
    if (n > 0 || pagesThisWeek(scanStats, main?.name) > 0 || (sharedChains && sharedChains.has(key))) return { kind: 'ready', n };
    if (/walmart/.test(key)) return { kind: 'walmart' };
    if (circularCounts || sharedChains) return { kind: 'empty' };
    return null;
  })();

  const openStoreMenu = (s) => {
    if (!s) return;
    const i = (stores || []).indexOf(s);
    const buttons = [{ text: t('store_coupons_link').replace(' ↗', ''), onPress: () => Linking.openURL(storeCouponUrl(s.name)).catch(() => {}) }];
    if (onFixStoreLocation && i >= 0) buttons.push({ text: t('store_here_btn'), onPress: () => setTimeout(() => onFixStoreLocation(i), 400) });
    if (onRemoveStore && i >= 0) buttons.push({ text: t('store_remove_a11y'), style: 'destructive', onPress: () => setTimeout(() => onRemoveStore(i), 400) });
    buttons.push({ text: t('cancel_btn'), style: 'cancel' });
    Alert.alert(shortName(s, t), undefined, buttons);
  };
  const pickStore = () => {
    const buttons = list.map((s) => ({
      text: shortName(s, t),
      onPress: () => {
        const name = shortName(s, t);
        setChosen(name);
        setPicked(name);
        AsyncStorage.setItem(HOME_STORE_KEY, name).catch(() => {});
      },
    }));
    buttons.push({ text: t('wheel_scan_new'), onPress: () => setTimeout(() => onScanNew && onScanNew(), 400) });
    buttons.push({ text: t('wheel_type_store'), onPress: () => setTimeout(() => onAddStore && onAddStore(), 400) });
    buttons.push({ text: t('cancel_btn'), style: 'cancel' });
    Alert.alert(list.length ? t('wheel_store_pick') : t('home_add_store_a11y'), list.length ? t('wheel_store_hold') : undefined, buttons);
  };

  // ---- Size: the wheel fills what is left of the screen ----
  const avail = winH - insets.top - insets.bottom - 44 /* slim header */ - 70 /* tab bar */ - 86 /* top bar, store, greeting */ - 16 /* padding */;
  const D = Math.round(Math.max(260, Math.min(winW - 6, avail, 600))); // nearly edge to edge
  const C = D / 2;
  const hubR = D * 0.155;
  // Slices run from 0.183 D to 0.478 D across (no outer ring); everything in a slice fits a circle about 0.27 D wide
  // centred at 0.33 D, so icons and words stay inside their slice at any angle while the wheel turns.
  const itemR = D * 0.33;
  // Labels are ONE line that shrinks to fit ("Shopping list", "Family Hub" on two lines made the icon + words
  // too tall for a slice once the wheel turned it to the side, where the slice is narrowest).
  const iconS = D * 0.11;
  const badge = iconS * 1.2;
  const itemW = D * 0.27;
  const labelSize = Math.max(11, Math.round(D * 0.038));

  // ---- Spinning ----
  const rot = useRef(new Animated.Value(0)).current;
  const rotNow = useRef(0);
  const wrapRef = useRef(null);
  const wrapPos = useRef({ x: 0, y: 0 });
  const g = useRef({ a: 0, t: 0, v: 0, moved: 0, x0: 0, y0: 0, x: 0, y: 0 });
  const onSliceRef = useRef(onSlice);
  onSliceRef.current = onSlice;
  const sizeRef = useRef({ C, hubR });
  sizeRef.current = { C, hubR };

  // ---- Touch a wedge: it pops out of the wheel and a preview shows in the middle ----
  const [pressIdx, setPressIdx] = useState(null);
  const pop = useRef(new Animated.Value(0)).current;
  const pressTimer = useRef(null);
  const pressShown = useRef(false);
  // After the finger lifts, the preview stays (pinned) until a second tap opens it, a spin, or 10 s pass.
  const pinned = useRef(null);
  const pinTimer = useRef(null);
  const showPress = (idx) => {
    if (pressShown.current && pressIdxRef.current === idx) return;
    pressShown.current = true;
    pressIdxRef.current = idx;
    setPressIdx(idx);
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 140, useNativeDriver: false }).start();
  };
  const pin = (idx) => {
    pinned.current = idx;
    if (pinTimer.current) clearTimeout(pinTimer.current);
    pinTimer.current = setTimeout(() => { pinTimer.current = null; pressRef.current.clearPress(); }, 10000);
  };
  const openPinned = () => {
    const idx = pinned.current;
    if (idx == null) return;
    pressRef.current.clearPress();
    setTimeout(() => { onSliceRef.current && onSliceRef.current(SLICES[idx].key); }, 120);
  };
  const clearPress = () => {
    if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
    if (pinTimer.current) { clearTimeout(pinTimer.current); pinTimer.current = null; }
    pinned.current = null;
    if (!pressShown.current) return;
    pressShown.current = false;
    Animated.timing(pop, { toValue: 0, duration: 140, useNativeDriver: false }).start(() => { if (!pressShown.current) setPressIdx(null); });
  };
  const pressIdxRef = useRef(null);
  const pressRef = useRef({ showPress, clearPress, pin, openPinned });
  pressRef.current = { showPress, clearPress, pin, openPinned };
  useEffect(() => () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    if (pinTimer.current) clearTimeout(pinTimer.current);
  }, []);
  const sliceAt = (pt) => {
    const theta = angleAt(pt);
    return ((Math.round((theta - rotNow.current + 90) / STEP) % SLICES.length) + SLICES.length) % SLICES.length;
  };

  useEffect(() => {
    const id = rot.addListener(({ value }) => { rotNow.current = value; });
    return () => rot.removeListener(id);
  }, [rot]);

  useEffect(() => {
    if (welcomeSpinDone) return;
    welcomeSpinDone = true;
    rot.setValue(-STEP * 2);
    Animated.timing(rot, { toValue: 0, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [rot]);

  const measure = () => {
    wrapRef.current?.measureInWindow?.((x, y) => { if (typeof x === 'number') wrapPos.current = { x, y }; });
  };
  const local = (e) => ({ x: e.nativeEvent.pageX - wrapPos.current.x, y: e.nativeEvent.pageY - wrapPos.current.y });
  const angleAt = (p) => Math.atan2(p.y - sizeRef.current.C, p.x - sizeRef.current.C) * 180 / Math.PI;

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: (e) => {
      const p = local(e);
      const r = Math.hypot(p.x - sizeRef.current.C, p.y - sizeRef.current.C);
      return r > sizeRef.current.hubR && r < sizeRef.current.C * 0.99;
    },
    onMoveShouldSetPanResponder: () => false,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      rot.stopAnimation((v) => { rotNow.current = v; });
      const p = local(e);
      Object.assign(g.current, { a: angleAt(p), t: Date.now(), v: 0, moved: 0, x0: p.x, y0: p.y, x: p.x, y: p.y });
      const idx = sliceAt(p);
      g.current.again = pinned.current === idx;
      if (pressTimer.current) clearTimeout(pressTimer.current);
      if (g.current.again) return;
      pressTimer.current = setTimeout(() => {
        pressTimer.current = null;
        if (g.current.moved < 5) pressRef.current.showPress(idx);
      }, 90);
    },
    onPanResponderMove: (e) => {
      const p = local(e);
      const a = angleAt(p);
      const d = norm(a - g.current.a);
      const now = Date.now();
      const dt = Math.max(1, now - g.current.t);
      rotNow.current += d;
      rot.setValue(rotNow.current);
      g.current.v = g.current.v * 0.6 + (d / dt) * 0.4;
      g.current.moved += Math.abs(d);
      Object.assign(g.current, { a, t: now, x: p.x, y: p.y });
      if (g.current.moved >= 5 || Math.hypot(p.x - g.current.x0, p.y - g.current.y0) >= 12) pressRef.current.clearPress();
    },
    onPanResponderTerminate: () => pressRef.current.clearPress(),
    onPanResponderRelease: () => {
      const st = g.current;
      const dist = Math.hypot(st.x - st.x0, st.y - st.y0);
      if (st.moved < 5 && dist < 12) {
        // A tap: the first one pops the wedge out and keeps the preview up; a second tap on it opens it.
        if (st.again) { pressRef.current.openPinned(); return; }
        const idx = sliceAt({ x: st.x0, y: st.y0 });
        if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
        pressRef.current.showPress(idx);
        pressRef.current.pin(idx);
        return;
      }
      pressRef.current.clearPress();
      const v = Math.max(-2.5, Math.min(2.5, Date.now() - st.t > 120 ? 0 : st.v));
      if (Math.abs(v) > 0.02) Animated.decay(rot, { velocity: v, deceleration: 0.996, useNativeDriver: false }).start();
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rot]);

  const spin = rot.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] });
  const unspin = rot.interpolate({ inputRange: [-360, 360], outputRange: ['360deg', '-360deg'] });

  // ---- Swipe up for the weekly ad ----
  const openAd = () => { if (main) onStorePress && onStorePress(main); else onScanNew && onScanNew(); };
  const openAdRef = useRef(openAd);
  openAdRef.current = openAd;
  const swipe = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gs) => gs.dy < -8,
    onPanResponderRelease: (_, gs) => { if (gs.dy < -24 || (Math.abs(gs.dy) < 8 && Math.abs(gs.dx) < 8)) openAdRef.current(); },
  }), []);

  // ---- Middle button ----
  let hubTitle = t('wheel_scan_title');
  let hubSub = t('wheel_scan_sub');
  let hubIcon = WHEEL_ICONS.scan;
  if (!main) { hubTitle = t('wheel_scan_first'); hubSub = t('wheel_scan_first_sub'); }
  if (main && status?.kind === 'ready') { hubTitle = t('wheel_open_title'); hubSub = status.n > 0 ? t('wheel_open_sub', { n: status.n }) : t('wheel_open_sub0'); }
  else if (main && status?.kind === 'walmart') { hubTitle = t('home_store_shop_btn'); hubSub = ''; }

  const statusLine = !main ? t('home_first_store_sub')
    : status?.kind === 'ready' ? (status.n > 0 ? t('home_store_ready_n', { n: status.n }) : t('home_store_ready'))
    : status?.kind === 'empty' ? t('home_store_not_scanned')
    : status?.kind === 'walmart' ? t('trip_flyer_walmart_title')
    : '';

  // The wheel moves on screen when the tools list opens or the greeting changes height: measure again.
  useEffect(() => {
    const a = setTimeout(measure, 250);
    const b = setTimeout(measure, 800);
    onScrollLock && onScrollLock(!toolsOpen);
    return () => { clearTimeout(a); clearTimeout(b); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsOpen, D, greeting, statusLine, locLink, away]);

  const tapSlice = (key) => {
    if (key === 'tonight') {
      if (hasTonightDinner) { onOpenTonightDinner && onOpenTonightDinner(); return; }
      setTonightOpen(true);
      return;
    }
    onSlice && onSlice(key);
  };
  onSliceRef.current = tapSlice;

  const renderItem = (s, i) => {
    const a = (-90 + i * STEP) * Math.PI / 180;
    const cx = C + itemR * Math.cos(a);
    const cy = C + itemR * Math.sin(a);
    const h = badge + 2 + labelSize * 1.3;
    return (
      <Animated.View key={s.key} style={{ position: 'absolute', left: cx - itemW / 2, top: cy - h / 2, width: itemW, height: h, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: unspin }] }}>
        <View style={[styles.iconBadge, { width: badge, height: badge, borderRadius: badge / 2 }]}>
          <Image source={WHEEL_ICONS[s.key]} style={{ width: iconS, height: iconS }} resizeMode="contain" />
        </View>
        <Text style={[styles.sliceLabel, { fontSize: labelSize, lineHeight: Math.round(labelSize * 1.15) }, s.dark ? { color: '#FFFFFF' } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{t(s.label)}</Text>
      </Animated.View>
    );
  };

  return (
    <View style={styles.root} onLayout={() => setTimeout(measure, 100)}>
      {/* Top bar: help, tools, language, store */}
      <View style={styles.topBar}>
        {!LAUNCH_ALL_FREE ? <View style={styles.tierPill}><Text style={styles.tierPillText}>{tierBadgeLabel}</Text></View> : null}
        <TouchableOpacity ref={tourTargetRef('help')} collapsable={false} hitSlop={8} style={styles.roundBtn} activeOpacity={0.85} onPress={openHelp} accessibilityRole="button" accessibilityLabel={t('faq_a11y')}>
          <Ionicons name="help-circle-outline" size={17} color={INK} />
        </TouchableOpacity>
        <TouchableOpacity ref={tourTargetRef('tools')} collapsable={false} hitSlop={8} style={[styles.roundBtn, toolsOpen ? styles.roundBtnOn : null]} activeOpacity={0.85} onPress={() => setToolsOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={t('home_tools_menu_a11y')} accessibilityState={{ expanded: toolsOpen }}>
          <Ionicons name={toolsOpen ? 'close' : 'apps-outline'} size={15} color={toolsOpen ? CREAM : INK} />
        </TouchableOpacity>
        <TouchableOpacity hitSlop={8} style={[styles.roundBtn, styles.langBtn]} activeOpacity={0.85} onPress={onOpenLanguage} accessibilityRole="button">
          <Text style={styles.langText}>{localeLabel}</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        {/* The store this Home is about: labelled so it reads as a store picker, with this week's ad status under it */}
        <View style={styles.storeBlock}>
        <Text style={styles.storeLabel}>{t('wheel_store_label')}</Text>
        <TouchableOpacity style={styles.storePill} activeOpacity={0.85} onPress={pickStore} onLongPress={() => main && openStoreMenu(main)} accessibilityRole="button" accessibilityLabel={t('wheel_store_pick')} testID="home-store-pill">
          {isHere ? <Ionicons name="location" size={14} color={GREEN} style={{ marginRight: 4 }} /> : null}
          <Text style={styles.storePillText} numberOfLines={1}>{main ? shortName(main, t) : t('home_add_store_a11y')}</Text>
          <Ionicons name="chevron-down" size={14} color={DEEP} style={{ marginLeft: 4 }} />
        </TouchableOpacity>
        {statusLine ? <Text style={[styles.status, status?.kind === 'ready' ? { color: GREEN } : status?.kind === 'empty' ? { color: AMBER } : null]} numberOfLines={1}>{statusLine}</Text> : null}
        {away ? (
          <TouchableOpacity onPress={() => onScanNew && onScanNew()} hitSlop={10} activeOpacity={0.8} accessibilityRole="button" testID="home-scan-local">
            <Text style={styles.locLink} numberOfLines={1}>📍 {t('wheel_away_link', { town: myPlace?.town || myPlace?.zip || '' })}</Text>
          </TouchableOpacity>
        ) : locLink ? (
          <TouchableOpacity onPress={turnOnLoc} hitSlop={10} activeOpacity={0.8} accessibilityRole="button" testID="home-location-on">
            <Text style={styles.locLink} numberOfLines={1}>📍 {locLink}</Text>
          </TouchableOpacity>
        ) : null}
        </View>
      </View>

      {toolsOpen ? (
        <View style={styles.accordion}>
          {[...(tools || []), ...(libraryItems || [])].map((item, i, arr) => (
            <TouchableOpacity key={item.key} activeOpacity={0.8} onPress={item.onPress} disabled={!item.onPress} style={[styles.toolRow, i < arr.length - 1 && styles.toolRowDivider]} accessibilityRole="button">
              <View style={styles.toolIconWrap}><Ionicons name={item.icon} size={20} color={GREEN} /></View>
              <Text style={styles.toolLabel} numberOfLines={1}>{item.label}</Text>
              {item.value != null ? <Text style={styles.toolValue}>{item.value}</Text> : null}
              <Ionicons name="chevron-forward" size={16} color={MUTE} />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      <Text style={styles.greet} numberOfLines={1}>{greeting}</Text>

      {/* The wheel (reaches past the page's side padding, nearly edge to edge) */}
      <View style={{ alignItems: 'center', marginHorizontal: -12 }}>
        <View
          ref={(r) => { wrapRef.current = r; tourTargetRef('stores')(r); }}
          collapsable={false}
          onLayout={() => { measure(); setTimeout(measure, 500); }}
          style={{ width: D, height: D }}
          testID="home-wheel"
          {...pan.panHandlers}
        >
          <Animated.View pointerEvents="none" style={{ width: D, height: D, transform: [{ rotate: spin }] }}>
            <Image source={WHEEL_DISC} style={{ position: 'absolute', width: D, height: D }} resizeMode="contain" />
            {SLICES.map((s, i) => renderItem(s, i))}
            {pressIdx != null ? (() => {
              const ps = SLICES[pressIdx];
              const a = (-90 + pressIdx * STEP) * Math.PI / 180;
              const off = D * 0.045;
              return (
                <>
                  {/* the gap the wedge leaves behind */}
                  <Animated.Image source={WHEEL_WEDGES[ps.key]} style={{ position: 'absolute', width: D, height: D, tintColor: '#1E3224', opacity: pop.interpolate({ inputRange: [0, 1], outputRange: [0, 0.45] }) }} resizeMode="contain" />
                  <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: D, height: D, shadowColor: '#1E3224', shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, transform: [
                    { translateX: pop.interpolate({ inputRange: [0, 1], outputRange: [0, off * Math.cos(a)] }) },
                    { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [0, off * Math.sin(a)] }) },
                    { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) },
                  ] }}>
                    <Image source={WHEEL_WEDGES[ps.key]} style={{ position: 'absolute', width: D, height: D }} resizeMode="contain" />
                    {renderItem(ps, pressIdx)}
                  </Animated.View>
                </>
              );
            })() : null}
          </Animated.View>

          {/* Invisible tap targets, one per slice, so screen readers and the test robot can reach every slice */}
          {SLICES.map((s, i) => (
            <TouchableOpacity key={`a11y-${s.key}`} testID={`wheel-${s.key}`} accessibilityRole="button" accessibilityLabel={t(s.label)} onPress={() => tapSlice(s.key)} style={[styles.a11yDot, { left: 2 + i * 4 }]} />
          ))}

          <TouchableOpacity
            activeOpacity={0.88}
            onPress={main ? () => onStorePress && onStorePress(main) : onScanNew}
            onLongPress={() => main && openStoreMenu(main)}
            style={[styles.hub, { width: hubR * 2, height: hubR * 2, borderRadius: hubR, left: C - hubR, top: C - hubR }]}
            accessibilityRole="button"
            accessibilityLabel={hubTitle}
            testID="home-store-card"
          >
            <Image source={hubIcon} style={{ width: hubR * 0.58, height: hubR * 0.58, marginBottom: 1 }} resizeMode="contain" />
            <Text style={[styles.hubTitle, { fontSize: Math.round(hubR * 0.19), lineHeight: Math.round(hubR * 0.22) }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{hubTitle}</Text>
            {hubSub ? <Text style={[styles.hubSub, { fontSize: Math.max(9, Math.round(hubR * 0.11)), maxWidth: hubR * 1.6 }]} numberOfLines={1} adjustsFontSizeToFit>{hubSub}</Text> : null}
          </TouchableOpacity>

          {/* Preview of the touched wedge, over the middle */}
          {pressIdx != null ? (
            <Animated.View onStartShouldSetResponder={() => true} onResponderRelease={() => pressRef.current.openPinned()} style={[styles.preview, { width: hubR * 3.1, left: C - hubR * 1.55, top: C - hubR * 1.25, minHeight: hubR * 2.5, opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }]}>
              <Image source={WHEEL_ICONS[SLICES[pressIdx].key]} style={{ width: hubR * 0.62, height: hubR * 0.62 }} resizeMode="contain" />
              <Text style={styles.previewTitle} numberOfLines={1} adjustsFontSizeToFit>{t(SLICES[pressIdx].label)}</Text>
              {previews && previews[SLICES[pressIdx].key] ? <Text style={styles.previewText} numberOfLines={3}>{previews[SLICES[pressIdx].key]}</Text> : null}
              <TouchableOpacity onPress={() => pressRef.current.openPinned()} style={styles.previewBtn} testID="wheel-preview-open" accessibilityRole="button">
                <Text style={styles.previewBtnText}>{t('wheel_prev_open')}</Text>
              </TouchableOpacity>
            </Animated.View>
          ) : null}
        </View>
      </View>


      {/* Cards that must stay mounted (e.g. Autopilot's planning tour) but never show on the wheel */}
      {hiddenCards}

      {/* Tonight: Fern's pick when nothing is planned */}
      <Modal visible={tonightOpen} transparent animationType="slide" onRequestClose={() => setTonightOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setTonightOpen(false)} />
          <View style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
            <View style={styles.sheetHead}>
              <Image source={WHEEL_ICONS.tonight} style={{ width: 34, height: 34, marginRight: 8 }} resizeMode="contain" />
              <Text style={styles.sheetTitle}>{t('wheel_tonight')}</Text>
              <View style={{ flex: 1 }} />
              <TouchableOpacity onPress={() => setTonightOpen(false)} style={styles.sheetClose} accessibilityRole="button" accessibilityLabel={t('cancel_btn')}>
                <Ionicons name="close" size={22} color={DEEP} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: winH * 0.62 }} contentContainerStyle={{ paddingBottom: 8 }}>
              <Text style={styles.sheetNone}>{t('tonight_sheet_none')}</Text>
              {tonightOpen && renderTonightPick ? renderTonightPick() : null}
              <TouchableOpacity style={styles.sheetBtn} activeOpacity={0.85} onPress={() => { setTonightOpen(false); setTimeout(() => onPlanTonightMyself && onPlanTonightMyself(), 450); }} accessibilityRole="button">
                <Ionicons name="add" size={20} color="#fff" />
                <Text style={styles.sheetBtnText}>{t('tonight_sheet_plan')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 12, paddingTop: 10 },
  topBar: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 4 },
  storeBlock: { alignItems: 'flex-end', maxWidth: '62%' },
  storeLabel: { fontFamily: 'Jost-Bold', fontSize: 10, letterSpacing: 1.2, color: MUTE, textTransform: 'uppercase', marginBottom: 2, marginRight: 6 },
  roundBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: CARD, borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'center' },
  roundBtnOn: { backgroundColor: INK, borderColor: INK },
  langBtn: { width: 36 },
  langText: { fontFamily: 'Jost-Bold', fontSize: 11, color: INK },
  tierPill: { backgroundColor: CARD, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  tierPillText: { fontFamily: 'Jost-Bold', fontSize: 11, color: '#3F6845' },
  storePill: { maxWidth: 200, minHeight: 38, flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: LINE, paddingHorizontal: 14 },
  storePillText: { fontFamily: 'Jost-SemiBold', fontSize: 15, color: DEEP, flexShrink: 1 },
  accordion: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: LINE, paddingHorizontal: 12, marginBottom: 10 },
  toolRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 10 },
  toolRowDivider: { borderBottomWidth: 1, borderBottomColor: '#E5ECDF' },
  toolIconWrap: { width: 32, height: 32, borderRadius: 16, backgroundColor: CARD, alignItems: 'center', justifyContent: 'center' },
  toolLabel: { flex: 1, fontFamily: 'Jost-SemiBold', fontSize: 15, color: DEEP },
  toolValue: { fontFamily: 'Jost-SemiBold', fontSize: 13, color: MUTE },
  greet: { fontFamily: 'Playfair-Bold', fontSize: 11, color: DEEP, marginTop: 0 },
  locLink: { fontFamily: 'Jost-Bold', fontSize: 13, color: GREEN, marginTop: 5, marginRight: 6, textDecorationLine: 'underline' },
  status: { fontFamily: 'Jost-SemiBold', fontSize: 12, color: MUTE, marginTop: 3, marginRight: 6 },
  spinRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 6, marginBottom: 2 },
  spinText: { fontFamily: 'Jost-SemiBold', fontSize: 13, color: MUTE },
  sliceLabel: { fontFamily: 'Jost-SemiBold', color: DEEP, textAlign: 'center', marginTop: 2 },
  iconBadge: { backgroundColor: 'rgba(250,252,247,0.92)', borderWidth: 1, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  preview: { position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 22, borderWidth: 2, borderColor: '#4E7A54', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10, shadowColor: '#1E3224', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  previewTitle: { fontFamily: 'Jost-SemiBold', fontSize: 18, color: DEEP, marginTop: 4, textAlign: 'center' },
  previewText: { fontFamily: 'Jost-Regular', fontSize: 14, color: '#3F5645', textAlign: 'center', marginTop: 2, lineHeight: 18 },
  previewBtn: { marginTop: 6, backgroundColor: '#4E7A54', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 7, minHeight: 34, justifyContent: 'center' },
  previewBtnText: { fontFamily: 'Jost-SemiBold', fontSize: 14, color: '#FFFFFF' },
  previewHint: { fontFamily: 'Jost-Regular', fontSize: 11, color: MUTE, marginTop: 4 },
  a11yDot: { position: 'absolute', width: 3, height: 3, top: 2, opacity: 0.02 },
  hub: { position: 'absolute', backgroundColor: HUB, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, shadowColor: '#1E3224', shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  hubTitle: { fontFamily: 'Jost-Bold', color: '#FFFFFF', textAlign: 'center' },
  hubSub: { fontFamily: 'Jost-SemiBold', color: '#C8DBC4', letterSpacing: 0.8, marginTop: 3, textAlign: 'center' },
  swipeWrap: { alignItems: 'center', paddingTop: 10, paddingBottom: 6 },
  swipePill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: LINE, paddingHorizontal: 16, minHeight: 40 },
  swipeText: { fontFamily: 'Jost-SemiBold', fontSize: 14, color: DEEP },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(30,50,36,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#F7FAF3', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  sheetTitle: { fontFamily: 'Playfair-Bold', fontSize: 22, color: DEEP },
  sheetClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sheetNone: { fontFamily: 'Jost-Regular', fontSize: 15, color: MUTE, marginBottom: 10 },
  sheetBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: GREEN, borderRadius: 14, minHeight: 50, marginTop: 12 },
  sheetBtnText: { fontFamily: 'Jost-Bold', fontSize: 16, color: '#FFFFFF' },
});

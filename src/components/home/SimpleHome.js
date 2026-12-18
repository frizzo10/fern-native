// Simple Home (2026-12-18). One job: get people to their store's circular. Order:
//   1. One store card (the store you are standing in, else your most-tapped store): circular ready, or scan it.
//      "Change store" opens the rest; with no store saved the card is just "Add your store".
//   2. Your shopping list (one line).
//   3. Tonight: the planned dinner, or Fern's dinner pick when nothing is planned.
//   4. One nudge slot: Autopilot results, location reminder, household invite, Alexa take turns, one at a time.
// The week strip, add meal/activity, My recipes, scan stats and the Fern score are no longer here (Family, Recipes and
// Shopping have them). Purely presentational like NewHome: HomeScreen owns state and handlers. Switch back to the old
// layout with SIMPLE_HOME in HomeScreen.
import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LAUNCH_ALL_FREE } from '../../constants/launch';
import { tourTargetRef } from '../../services/tourTargets';
import { openHelp } from '../../services/helpBus';
import { colors } from '../../constants/tokens';
import { fetchRecipeImage } from '../../utils/recipeImage';
import { chainKey } from '../../utils/flyerStore';
import { pagesThisWeek } from '../../utils/scanStats';
import { storeCouponUrl } from '../trip/DigitalCouponHowTo';
import MealPlannerImage from '../MealPlannerImage';

const INK = '#3F5645';
const DEEP = '#34493A';
const MUTE = '#4F6455';
const PANEL = '#DDE7D5';
const CARD = '#ECF2E6';
const LINE = '#C8D6BE';
const GREEN = '#4E7A54';
const AMBER = '#B8741F';
const CREAM = '#F3EEE4';

const shortName = (s, t) => String(s?.name || '').split(/ - |#/)[0].trim() || t('store_fallback_label');

function ToolRow({ item, last }) {
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={item.onPress} disabled={!item.onPress} accessibilityRole="button" accessibilityLabel={item.label} style={[styles.toolRow, !last && styles.toolRowDivider]}>
      <View style={styles.toolIconWrap}><Ionicons name={item.icon} size={20} color="#C4521A" /></View>
      <Text style={styles.toolLabel} numberOfLines={1}>{item.label}</Text>
      {item.value != null ? <Text style={styles.toolValue}>{item.value}</Text> : null}
      <Ionicons name="chevron-forward" size={16} color="#9A8870" />
    </TouchableOpacity>
  );
}

// Renders every nudge card (they stay mounted so their own checks and timers keep running) but lets only the first
// one that wants to show actually show. cards: [{ key, render: ({ hidden, onVisible }) => element }], highest priority first.
function NudgeSlot({ cards }) {
  const [vis, setVis] = useState({});
  const first = cards.findIndex((c) => vis[c.key]);
  return (
    <>
      {cards.map((c, i) => (
        <React.Fragment key={c.key}>
          {c.render({
            hidden: first !== -1 && i !== first,
            onVisible: (v) => setVis((p) => (p[c.key] === !!v ? p : { ...p, [c.key]: !!v })),
          })}
        </React.Fragment>
      ))}
    </>
  );
}

export default function SimpleHome({
  t,
  user,
  localeLabel,
  tierBadgeLabel,
  onOpenAccount,
  onOpenLanguage,
  greeting,
  shopCount,
  onOpenList,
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
  weekDays,
  onOpenFamily,
  onPlanTonight,
  onMealMenu,
  onOpenMeal,
  mealOpening,
  onEditActivity,
  tools,
  libraryItems,
  renderTonightPick,
  nudges,
}) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const [othersOpen, setOthersOpen] = useState(false);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [pickVisible, setPickVisible] = useState(false);

  // ---- Store card ----
  const list = (stores || []).filter(Boolean);
  let mainIdx = -1;
  if (hereStore) mainIdx = list.findIndex((s) => chainKey(s.name) && chainKey(s.name) === chainKey(hereStore));
  const isHere = mainIdx !== -1;
  if (mainIdx === -1 && list.length) {
    mainIdx = 0;
    let best = 0;
    list.forEach((s, i) => {
      const c = (storeTaps && storeTaps[String(s?.name || '').split(/ - |#/)[0].trim().toLowerCase()]) || 0;
      if (c > best) { best = c; mainIdx = i; }
    });
  }
  const main = mainIdx >= 0 ? list[mainIdx] : null;

  // 'ready' (a circular is on hand for this week), 'empty' (nobody has scanned it), 'walmart' (no circular exists),
  // or null while not known yet.
  const statusOf = (s) => {
    const key = chainKey(s?.name);
    if (!key) return null;
    const n = (circularCounts && circularCounts[key]) || 0;
    if (n > 0 || pagesThisWeek(scanStats, s?.name) > 0 || (sharedChains && sharedChains.has(key))) return { kind: 'ready', n };
    if (/walmart/.test(key)) return { kind: 'walmart' };
    if (circularCounts || sharedChains) return { kind: 'empty' };
    return null;
  };

  const openStoreMenu = (s) => {
    const i = (stores || []).indexOf(s);
    const buttons = [{ text: t('store_coupons_link').replace(' ↗', ''), onPress: () => Linking.openURL(storeCouponUrl(s.name)).catch(() => {}) }];
    if (onFixStoreLocation && i >= 0) buttons.push({ text: t('store_here_btn'), onPress: () => setTimeout(() => onFixStoreLocation(i), 400) });
    if (onRemoveStore && i >= 0) buttons.push({ text: t('store_remove_a11y'), style: 'destructive', onPress: () => setTimeout(() => onRemoveStore(i), 400) });
    buttons.push({ text: t('cancel_btn'), style: 'cancel' });
    Alert.alert(shortName(s, t), undefined, buttons);
  };

  const mainStatus = main ? statusOf(main) : null;

  // ---- Tonight ----
  const todayEntry = (weekDays && weekDays[0]) || {};
  const firstDinner = (todayEntry.mealList || []).find((m) => m.slot === 'dinner');
  const tonightTitle = firstDinner?.title || todayEntry.meals?.dinner || '';
  const tonightEmoji = firstDinner?.emoji || todayEntry.mealEmojis?.dinner || '';
  const todayOthers = (() => {
    let skipped = false;
    return ['breakfast', 'lunch', 'dinner'].flatMap((slot) => (todayEntry.mealList || []).filter((m) => m.slot === slot))
      .filter((m) => {
        if (!skipped && m.slot === 'dinner' && m.title === tonightTitle) { skipped = true; return false; }
        return true;
      });
  })();

  useEffect(() => {
    let cancelled = false;
    setPhotoUrl(null);
    if (!tonightTitle) return undefined;
    fetchRecipeImage(tonightTitle, user?.token).then((url) => { if (!cancelled && url) setPhotoUrl(url); });
    return () => { cancelled = true; };
  }, [tonightTitle, user?.token]);

  // Fern's dinner pick takes the Tonight spot while it is showing; otherwise the normal Tonight card shows.
  const pickEl = renderTonightPick ? renderTonightPick({ onVisible: (v) => setPickVisible(!!v) }) : null;
  const showTonightCard = !pickVisible;

  return (
    <View>
      {/* Top bar */}
      <View style={styles.topBar}>
        {!LAUNCH_ALL_FREE ? <View style={styles.tierPill}><Text style={styles.tierPillText}>{tierBadgeLabel}</Text></View> : null}
        <TouchableOpacity ref={tourTargetRef('help')} collapsable={false} style={styles.roundBtn} activeOpacity={0.85} onPress={openHelp} accessibilityRole="button" accessibilityLabel={t('faq_a11y')}>
          <Ionicons name="help-circle-outline" size={22} color={INK} />
        </TouchableOpacity>
        <TouchableOpacity ref={tourTargetRef('tools')} collapsable={false} style={[styles.roundBtn, toolsOpen ? styles.roundBtnOn : null]} activeOpacity={0.85} onPress={() => setToolsOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={t('home_tools_menu_a11y')} accessibilityState={{ expanded: toolsOpen }}>
          <Ionicons name={toolsOpen ? 'close' : 'apps-outline'} size={20} color={toolsOpen ? CREAM : INK} />
        </TouchableOpacity>
        <TouchableOpacity ref={tourTargetRef('profile')} collapsable={false} style={styles.roundBtn} activeOpacity={0.85} onPress={onOpenAccount} accessibilityRole="button" accessibilityLabel={t('home_profile_a11y')}>
          <Ionicons name="person-outline" size={20} color={INK} />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.roundBtn, styles.langBtn]} activeOpacity={0.85} onPress={onOpenLanguage} accessibilityRole="button">
          <Text style={styles.langText}>{localeLabel}</Text>
        </TouchableOpacity>
      </View>

      {toolsOpen ? (
        <View style={styles.accordion}>
          {tools.map((item, i) => <ToolRow key={item.key} item={item} last={i === tools.length - 1} />)}
          <Text style={styles.groupLabel}>{t('home_library_group')}</Text>
          {libraryItems.map((item, i) => <ToolRow key={item.key} item={item} last={i === libraryItems.length - 1} />)}
        </View>
      ) : null}

      <Text style={styles.greet}>{greeting}</Text>

      {/* 1. Your store */}
      <View ref={tourTargetRef('stores')} collapsable={false}>
        {main ? (
          <TouchableOpacity style={styles.storeCard} activeOpacity={0.9} onPress={() => onStorePress && onStorePress(main)} accessibilityRole="button" testID="home-store-card">
            <View style={styles.storeTop}>
              <Text style={styles.storeLabel}>{t('home_store_label')}</Text>
              {isHere ? <View style={styles.herePill}><Text style={styles.herePillText}>{`📍 ${t('home_store_here')}`}</Text></View> : null}
              <View style={{ flex: 1 }} />
              <TouchableOpacity style={styles.moreBtn} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} onPress={() => openStoreMenu(main)} accessibilityRole="button" accessibilityLabel={t('store_more_a11y')}>
                <Ionicons name="ellipsis-horizontal" size={20} color={DEEP} />
              </TouchableOpacity>
            </View>
            <Text style={styles.storeName} numberOfLines={1}>{shortName(main, t)}</Text>
            {mainStatus?.kind === 'ready' ? (
              <View style={styles.statusRow}>
                <Ionicons name="checkmark-circle" size={20} color={GREEN} />
                <Text style={[styles.statusText, { color: GREEN }]}>
                  {mainStatus.n > 0 ? t('home_store_ready_n', { n: mainStatus.n }) : t('home_store_ready')}
                </Text>
              </View>
            ) : mainStatus?.kind === 'empty' ? (
              <>
                <View style={styles.statusRow}>
                  <Ionicons name="camera-outline" size={20} color={AMBER} />
                  <Text style={[styles.statusText, { color: AMBER }]}>{t('home_store_not_scanned')}</Text>
                </View>
                <Text style={styles.storeSub}>{t('home_store_scan_hint')}</Text>
              </>
            ) : mainStatus?.kind === 'walmart' ? (
              <Text style={styles.storeSub}>{t('home_store_walmart')}</Text>
            ) : null}
            <View style={[styles.bigBtn, mainStatus?.kind === 'empty' ? styles.bigBtnScan : null]}>
              <Ionicons name={mainStatus?.kind === 'empty' ? 'camera' : 'pricetags'} size={20} color="#fff" />
              <Text style={styles.bigBtnText}>
                {mainStatus?.kind === 'empty' ? t('home_store_scan_btn') : mainStatus?.kind === 'walmart' ? t('home_store_shop_btn') : t('home_store_open_btn')}
              </Text>
            </View>
          </TouchableOpacity>
        ) : (
          <View style={styles.storeCard}>
            <Text style={styles.storeName}>{t('home_first_store_title')}</Text>
            <Text style={styles.storeSub}>{t('home_first_store_sub')}</Text>
            <TouchableOpacity style={styles.bigBtn} activeOpacity={0.85} onPress={onAddStore} accessibilityRole="button">
              <Ionicons name="add" size={22} color="#fff" />
              <Text style={styles.bigBtnText}>{t('home_add_store_a11y')}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {main ? (
        <TouchableOpacity style={styles.changeLink} activeOpacity={0.8} onPress={() => setOthersOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: othersOpen }}>
          <Text style={styles.changeText}>{t('home_change_store')}</Text>
          <Ionicons name={othersOpen ? 'chevron-up' : 'chevron-down'} size={16} color={DEEP} />
        </TouchableOpacity>
      ) : null}
      {main && othersOpen ? (
        <View style={styles.othersBox}>
          {list.map((s, i) => {
            if (i === mainIdx) return null;
            const st = statusOf(s);
            return (
              <TouchableOpacity key={`${s.name || 'store'}-${i}`} style={styles.otherRow} activeOpacity={0.85} onPress={() => onStorePress && onStorePress(s)} accessibilityRole="button">
                <View style={{ flex: 1 }}>
                  <Text style={styles.otherName} numberOfLines={1}>{shortName(s, t)}</Text>
                  {st ? (
                    <Text style={[styles.otherStatus, { color: st.kind === 'ready' ? GREEN : AMBER }]} numberOfLines={1}>
                      {st.kind === 'ready' ? (st.n > 0 ? t('home_store_ready_n', { n: st.n }) : t('home_store_ready')) : st.kind === 'walmart' ? t('trip_flyer_walmart_title') : t('home_store_not_scanned')}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity style={styles.moreBtn} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} onPress={() => openStoreMenu(s)} accessibilityRole="button" accessibilityLabel={t('store_more_a11y')}>
                  <Ionicons name="ellipsis-horizontal" size={18} color={DEEP} />
                </TouchableOpacity>
                <Ionicons name="chevron-forward" size={18} color={MUTE} />
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity style={styles.addStoreRow} activeOpacity={0.85} onPress={onAddStore} accessibilityRole="button">
            <Ionicons name="add" size={18} color={DEEP} />
            <Text style={styles.addStoreText}>{t('home_add_store_a11y')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* 2. Your list */}
      <TouchableOpacity testID="home-open-list" style={styles.listRow} activeOpacity={0.85} onPress={onOpenList} accessibilityRole="button">
        <Ionicons name="cart-outline" size={26} color={INK} />
        <View style={{ flex: 1 }}>
          <Text style={styles.listTitle}>{t('home_shopping_list')}</Text>
          <Text style={styles.listSub}>{t(shopCount === 1 ? 'home_list_count_one' : 'home_list_count_other', { count: shopCount || 0 })}</Text>
        </View>
        <Text style={styles.listOpen}>{t('home_open')}</Text>
      </TouchableOpacity>

      {/* 3. Tonight */}
      <View style={styles.sectionHead}>
        <Text style={styles.sectionLabel}>{t('home_tonight')}</Text>
        <TouchableOpacity activeOpacity={0.8} onPress={onOpenFamily} accessibilityRole="button">
          <Text style={styles.sectionLink}>{t('home_family_hub_link')}</Text>
        </TouchableOpacity>
      </View>
      {pickEl}
      {showTonightCard ? (
        <TouchableOpacity activeOpacity={0.9} onPress={tonightTitle ? () => onOpenMeal?.({ title: tonightTitle, slot: 'Dinner', emoji: tonightEmoji }) : onPlanTonight} style={[styles.tonight, mealOpening ? { opacity: 0.6 } : null]}>
          <View style={styles.photoBox}>
            {photoUrl ? <Image source={{ uri: photoUrl }} style={styles.photo} resizeMode="cover" /> : <Text style={styles.photoEmoji}>{tonightEmoji || '🍽️'}</Text>}
          </View>
          <View style={styles.tonightText}>
            <Text style={styles.tonightTitle} numberOfLines={2}>{tonightTitle || t('home_no_dinner_tonight')}</Text>
            {(todayEntry.activities || []).map((act, i) => (
              <TouchableOpacity key={`${act.label || ''}-${act.time || ''}-${i}`} style={[styles.activityChip, i > 0 ? { marginTop: 4 } : null]} activeOpacity={0.7} onPress={() => onEditActivity?.(act)} accessibilityRole="button" accessibilityLabel={t('activity_edit_a11y')}>
                <Text style={styles.activityChipText} numberOfLines={1}>
                  {`${act.emoji ? act.emoji + ' ' : ''}${act.label || ''}${act.spanDays ? ' · ' + t('activity_span_day', { i: act.spanDay, n: act.spanDays }) : (act.time ? ' · ' + act.time : '')}  ✎`}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {tonightTitle ? (
            <TouchableOpacity onPress={() => onMealMenu?.(todayEntry.key, { slot: 'Dinner', title: tonightTitle })} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} style={styles.dots} accessibilityRole="button" accessibilityLabel={t('family_meal_change_btn')}>
              <Text style={styles.dotsText}>⋯</Text>
            </TouchableOpacity>
          ) : null}
        </TouchableOpacity>
      ) : null}
      {showTonightCard && todayOthers.length ? (
        <View style={styles.thinPanel}>
          {todayOthers.map((m, mi) => (
            <TouchableOpacity key={`thin-${m.slot}-${mi}`} style={[styles.thinRow, mi > 0 ? styles.thinRowLine : null, mealOpening ? { opacity: 0.6 } : null]} activeOpacity={0.8} onPress={() => onOpenMeal?.({ title: m.title, slot: m.slot.charAt(0).toUpperCase() + m.slot.slice(1), emoji: m.emoji })}>
              <View style={styles.thinThumb}>
                <MealPlannerImage title={m.title} variant="thumb" fallback={<Text style={{ fontSize: 16 }}>{m.emoji || '🍽️'}</Text>} />
              </View>
              <Text style={styles.thinText} numberOfLines={1}>
                <Text style={styles.thinSlot}>{t('meal_planner_slot_' + m.slot)}  </Text>
                {m.title}
              </Text>
              <TouchableOpacity onPress={() => onMealMenu?.(todayEntry.key, m)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={t('family_meal_change_btn')}>
                <Text style={{ fontSize: 20, color: INK, fontWeight: '700' }}>⋯</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {/* 4. One nudge at a time */}
      <View style={{ marginTop: 16 }}>
        <NudgeSlot cards={nudges || []} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginBottom: 10 },
  tierPill: { backgroundColor: CARD, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  tierPillText: { fontFamily: 'Jost-Bold', fontSize: 11, letterSpacing: 0.8, color: '#3F6845' },
  roundBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: LINE, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  roundBtnOn: { backgroundColor: INK, borderColor: INK },
  langBtn: { width: undefined, paddingHorizontal: 12 },
  langText: { fontFamily: 'Jost-SemiBold', fontSize: 13, color: INK },
  accordion: { marginBottom: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: LINE, borderRadius: 18, paddingHorizontal: 14 },
  groupLabel: { fontFamily: 'Jost-Bold', fontSize: 11, letterSpacing: 1.2, color: '#7A5C3A', marginTop: 14, marginBottom: 4, paddingHorizontal: 2 },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 2 },
  toolRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#EFE6DA' },
  toolIconWrap: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#F5EFE6', alignItems: 'center', justifyContent: 'center' },
  toolLabel: { flex: 1, fontFamily: 'Jost-SemiBold', fontSize: 15, color: colors.ink },
  toolValue: { fontFamily: 'Jost-Bold', fontSize: 14, color: INK },

  greet: { fontFamily: 'Playfair-Bold', fontSize: 26, color: INK, marginBottom: 12, paddingHorizontal: 4 },

  storeCard: { backgroundColor: PANEL, borderRadius: 26, padding: 18, shadowColor: INK, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.12, shadowRadius: 16, elevation: 6 },
  storeTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  storeLabel: { fontFamily: 'Jost-Bold', fontSize: 12, letterSpacing: 1.4, color: MUTE },
  herePill: { backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  herePillText: { fontFamily: 'Jost-SemiBold', fontSize: 12, color: GREEN },
  moreBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.7)', alignItems: 'center', justifyContent: 'center' },
  storeName: { fontFamily: 'Playfair-Bold', fontSize: 30, color: DEEP },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  statusText: { fontFamily: 'Jost-SemiBold', fontSize: 17, flexShrink: 1 },
  storeSub: { fontFamily: 'Jost-Regular', fontSize: 15, lineHeight: 21, color: MUTE, marginTop: 6 },
  bigBtn: { marginTop: 16, height: 56, borderRadius: 28, backgroundColor: GREEN, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  bigBtnScan: { backgroundColor: '#C4521A' },
  bigBtnText: { fontFamily: 'Jost-Bold', fontSize: 18, color: '#fff' },

  changeLink: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12 },
  changeText: { fontFamily: 'Jost-SemiBold', fontSize: 15, color: DEEP, textDecorationLine: 'underline' },
  othersBox: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: LINE, overflow: 'hidden', marginBottom: 4 },
  otherRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingVertical: 8, paddingLeft: 16, paddingRight: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: LINE },
  otherName: { fontFamily: 'Jost-Bold', fontSize: 17, color: DEEP },
  otherStatus: { fontFamily: 'Jost-Medium', fontSize: 13, marginTop: 2 },
  addStoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52 },
  addStoreText: { fontFamily: 'Jost-SemiBold', fontSize: 16, color: DEEP },

  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: LINE, paddingVertical: 14, paddingHorizontal: 16 },
  listTitle: { fontFamily: 'Jost-SemiBold', fontSize: 18, color: INK },
  listSub: { fontFamily: 'Jost-Regular', fontSize: 14, color: MUTE },
  listOpen: { fontFamily: 'Jost-SemiBold', fontSize: 16, color: GREEN },

  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 22, marginBottom: 10, paddingHorizontal: 4 },
  sectionLabel: { fontFamily: 'Jost-Bold', fontSize: 12, letterSpacing: 1.2, color: '#7A5C3A' },
  sectionLink: { fontFamily: 'Jost-SemiBold', fontSize: 13, color: '#2D5A27' },
  tonight: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: LINE, borderRadius: 20, padding: 10 },
  photoBox: { width: 96, height: 96, borderRadius: 14, backgroundColor: '#EFE4D0', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
  photoEmoji: { fontSize: 40 },
  tonightText: { flex: 1, justifyContent: 'center', gap: 5, paddingRight: 30 },
  tonightTitle: { fontFamily: 'Playfair-SemiBold', fontSize: 19, lineHeight: 24, color: colors.ink },
  activityChip: { alignSelf: 'flex-start', backgroundColor: '#F5EFE6', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, maxWidth: '100%' },
  activityChipText: { fontFamily: 'Jost-SemiBold', fontSize: 12, color: '#7A5C3A' },
  dots: { position: 'absolute', top: 2, right: 4, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dotsText: { fontSize: 26, color: INK, fontWeight: '700' },
  thinPanel: { marginTop: 10, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: LINE, paddingHorizontal: 10, paddingVertical: 2 },
  thinRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  thinRowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EFE6DA' },
  thinThumb: { width: 30, height: 30, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  thinText: { flex: 1, fontFamily: 'Jost-SemiBold', fontSize: 14, color: colors.ink },
  thinSlot: { fontFamily: 'Jost-Bold', fontSize: 11, letterSpacing: 0.4, color: GREEN },
});

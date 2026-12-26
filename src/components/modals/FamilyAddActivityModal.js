import React, { useEffect, useRef, useState } from 'react';
import { Alert, Dimensions, Keyboard, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import useLanguage from '../../hooks/useLanguage';
import { colors } from '../../constants/tokens';
import { dateToKey, daysBetween, dayLabel as showDay, formatDayLabel, parseDateKey } from '../../utils/familyDates';
import { MONTHS_EN, MONTHS_ES } from './MonthCalendarModal';

const MAX_SPAN_DAYS = 60;
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// Inline month grid (plain Views, not a second Modal: iOS drops a Modal opened over this sheet).
// First tap = first day, second tap = last day; the days between are shaded.
function RangeCalendar({ from, to, onPick, months }) {
    const [view, setView] = useState(() => {
        const d = from ? parseDateKey(from) : new Date();
        return new Date(d.getFullYear(), d.getMonth(), 1);
    });
    const year = view.getFullYear();
    const month = view.getMonth();
    const cells = [];
    for (let i = 0; i < new Date(year, month, 1).getDay(); i += 1) cells.push(null);
    const dim = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= dim; d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    const rows = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    const todayKey = dateToKey(new Date());
    return (
        <View style={styles.cal}>
            <View style={styles.calHead}>
                <TouchableOpacity style={styles.calArrow} onPress={() => setView(new Date(year, month - 1, 1))}>
                    <Text style={styles.calArrowText}>‹</Text>
                </TouchableOpacity>
                <Text style={styles.calTitle}>{`${months[month]} ${year}`}</Text>
                <TouchableOpacity style={styles.calArrow} onPress={() => setView(new Date(year, month + 1, 1))}>
                    <Text style={styles.calArrowText}>›</Text>
                </TouchableOpacity>
            </View>
            <View style={styles.calRow}>
                {DOW.map((d, i) => (<Text key={i} style={styles.calDow}>{d}</Text>))}
            </View>
            {rows.map((r, ri) => (
                <View key={ri} style={styles.calRow}>
                    {r.map((d, ci) => {
                        if (!d) return <View key={ci} style={styles.calCell} />;
                        const key = dateToKey(new Date(year, month, d));
                        const past = key < todayKey;
                        const isEnd = key === from || key === to;
                        const inside = from && to && key > from && key < to;
                        return (
                            <TouchableOpacity
                                key={ci}
                                disabled={past}
                                activeOpacity={0.7}
                                onPress={() => onPick(key)}
                                style={[styles.calCell, inside ? styles.calCellIn : null, isEnd ? styles.calCellEnd : null]}
                            >
                                <Text style={[styles.calText, past ? styles.calTextPast : null, isEnd ? styles.calTextEnd : null]}>{d}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
            ))}
        </View>
    );
}

const QUICK_PICK_ACTIVITIES = [
    { emoji: '⚽', key: 'family_activity_soccer' },
    { emoji: '🏀', key: 'family_activity_basketball' },
    { emoji: '🏊', key: 'family_activity_swimming' },
    { emoji: '🎾', key: 'family_activity_tennis' },
    { emoji: '🏋️', key: 'family_activity_gym' },
    { emoji: '🧘', key: 'family_activity_yoga' },
    { emoji: '🚴', key: 'family_activity_cycling' },
    { emoji: '🏃', key: 'family_activity_running' },
    { emoji: '🎨', key: 'family_activity_art' },
    { emoji: '🎵', key: 'family_activity_music' },
    { emoji: '📚', key: 'family_activity_tutoring' },
    { emoji: '🏥', key: 'family_activity_doctor' },
    { emoji: '✂️', key: 'family_activity_haircut' },
    { emoji: '🛒', key: 'family_activity_grocery' },
    { emoji: '🎂', key: 'family_activity_birthday' },
    { emoji: '🍽️', key: 'family_activity_dinner_out' },
    { emoji: '🎬', key: 'family_activity_movie' },
    { emoji: '⛺', key: 'family_activity_camping' },
    { emoji: '✈️', key: 'family_activity_travel' },
    { emoji: '🧹', key: 'family_activity_cleaning' },
];

const HOUR_OPTIONS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const MINUTE_OPTIONS = ['00', '15', '30', '45'];
const AMPM_OPTIONS = ['AM', 'PM'];

// Big tap-target chip. Tapping the selected one again clears it (when onClear is given).
function Chip({ label, selected, onPress, wide }) {
    return (
        <TouchableOpacity
            activeOpacity={0.8}
            onPress={onPress}
            style={[styles.pickChip, wide ? styles.pickChipWide : null, selected ? styles.pickChipActive : null]}
        >
            <Text style={[styles.pickChipText, selected ? styles.pickChipTextActive : null]}>{label}</Text>
        </TouchableOpacity>
    );
}

function TimePicker({ hour, minute, ampm, onHour, onMinute, onAmPm }) {
    return (
        <View style={styles.timeBlock}>
            <View style={styles.chipGrid}>
                {HOUR_OPTIONS.map((h) => (
                    <Chip key={h} label={h} selected={hour === h} onPress={() => onHour(hour === h ? '' : h)} />
                ))}
            </View>
            <View style={styles.chipGrid}>
                {MINUTE_OPTIONS.map((m) => (
                    <Chip key={m} label={`:${m}`} selected={minute === m} onPress={() => onMinute(m)} />
                ))}
                {AMPM_OPTIONS.map((a) => (
                    <Chip key={a} label={a} wide selected={ampm === a} onPress={() => onAmPm(a)} />
                ))}
            </View>
        </View>
    );
}

// "5:30 PM" -> { hour: '5', minute: '30', ampm: 'PM' } (blank parts when it can't be read)
function parseClock(str) {
    const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    return m ? { hour: String(Number(m[1])), minute: m[2], ampm: m[3].toUpperCase() } : { hour: '', minute: '', ampm: 'PM' };
}

// `editing` = an existing activity to change; then the sheet opens filled in and Save calls onSave(updated).
export default function FamilyAddActivityModal({ visible, dayOptions, initialDateKey, onClose, onAdd, editing = null, onSave }) {
    const { t, locale } = useLanguage();
    const months = locale === 'es' ? MONTHS_ES : MONTHS_EN;
    const [multi, setMulti] = useState(false);
    const [rangeFrom, setRangeFrom] = useState('');
    const [rangeTo, setRangeTo] = useState('');
    const [kbH, setKbH] = useState(0);
    const scrollRef = useRef(null);
    const nameY = useRef(0);
    const [emoji, setEmoji] = useState('');
    const [name, setName] = useState('');
    const [dayIndex, setDayIndex] = useState(0);
    const [startHour, setStartHour] = useState('');
    const [startMinute, setStartMinute] = useState('');
    const [startAmPm, setStartAmPm] = useState('PM');
    const [endHour, setEndHour] = useState('');
    const [endMinute, setEndMinute] = useState('');
    const [endAmPm, setEndAmPm] = useState('PM');

    useEffect(() => {
        if (!visible) return;
        const from = editing || {};
        const parts = String(from.time || '').split(' - ');
        const st = parseClock(from.startTime || parts[0]);
        const en = parseClock(from.endTime || parts[1]);
        setEmoji(from.emoji && from.emoji !== '🗓️' ? from.emoji : (from.emoji || ''));
        setName(from.label || '');
        setStartHour(st.hour);
        setStartMinute(st.minute);
        setStartAmPm(st.ampm);
        setEndHour(en.hour);
        setEndMinute(en.minute);
        setEndAmPm(en.ampm);
        const wantedKey = from.dateKey || initialDateKey;
        const initialIndex = (dayOptions || []).findIndex((d) => d.dateKey === wantedKey);
        setDayIndex(initialIndex >= 0 ? initialIndex : 0);
        setMulti(false);
        setRangeFrom('');
        setRangeTo('');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, initialDateKey, editing]);

    // Keep the box being typed in above the keyboard: shrink the sheet to the space left and scroll to the box.
    useEffect(() => {
        if (!visible) return undefined;
        const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const a = Keyboard.addListener(showEvt, (e) => setKbH(e?.endCoordinates?.height || 0));
        const b = Keyboard.addListener(hideEvt, () => setKbH(0));
        return () => { a.remove(); b.remove(); setKbH(0); };
    }, [visible]);

    const revealInput = () => {
        setTimeout(() => {
            try { scrollRef.current?.scrollTo({ y: Math.max(0, nameY.current - 90), animated: true }); } catch (e) { /* ignore */ }
        }, 320);
    };

    // First tap picks the first day, the next tap the last day (a tap before the first day starts over).
    const pickRangeDay = (key) => {
        if (!rangeFrom || rangeTo || key < rangeFrom) { setRangeFrom(key); setRangeTo(''); return; }
        if (daysBetween(rangeFrom, key) + 1 > MAX_SPAN_DAYS) {
            Alert.alert(t('activity_span_too_long_title'), t('activity_span_too_long', { n: MAX_SPAN_DAYS }));
            return;
        }
        setRangeTo(key);
    };
    const spanDays = rangeFrom && rangeTo ? daysBetween(rangeFrom, rangeTo) + 1 : 0;
    const prettyDate = (key) => {
        const d = parseDateKey(key);
        return `${showDay(key).split(' ')[0]}, ${months[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
    };

    const handleQuickPick = (item) => {
        setEmoji(item.emoji);
        setName(t(item.key));
    };

    const handleAdd = () => {
        const trimmedName = name.trim();
        if (!trimmedName) {
            Alert.alert(t('family_activity_name_required_title'), t('family_activity_name_required_desc'));
            return;
        }

        // Several days: one all-day entry per day, tied together by spanId so the whole trip can be removed at once.
        if (multi && !editing) {
            if (!rangeFrom || !rangeTo) {
                Alert.alert(t('activity_span_need_title'), t('activity_span_need_desc'));
                return;
            }
            const spanId = `span_${Date.now().toString(36)}`;
            const n = daysBetween(rangeFrom, rangeTo) + 1;
            const start = parseDateKey(rangeFrom);
            const list = Array.from({ length: n }, (_, i) => {
                const d = new Date(start);
                d.setDate(start.getDate() + i);
                const key = dateToKey(d);
                return {
                    day: formatDayLabel(key),
                    time: '',
                    emoji: emoji || '🗓️',
                    label: trimmedName,
                    dateKey: key,
                    startTime: '',
                    endTime: '',
                    _origLabel: trimmedName,
                    spanId,
                    spanStart: rangeFrom,
                    spanEnd: rangeTo,
                    spanDay: i + 1,
                    spanDays: n,
                };
            });
            onAdd(list);
            return;
        }

        const selectedDay = (dayOptions || [])[dayIndex] || dayOptions?.[0];
        if (!selectedDay) return;

        const startTime = (startHour && startMinute) ? `${startHour}:${startMinute} ${startAmPm}` : '';
        const endTime = (endHour && endMinute) ? `${endHour}:${endMinute} ${endAmPm}` : '';
        const time = startTime && endTime ? `${startTime} - ${endTime}` : (startTime || '');

        const built = {
            ...(editing || {}),
            day: selectedDay.label,
            time,
            emoji: emoji || '🗓️',
            label: trimmedName,
            dateKey: selectedDay.dateKey,
            endTime,
            startTime,
            _origLabel: editing?._origLabel || trimmedName,
        };
        if (editing && onSave) onSave(built); else onAdd(built);
    };

    return (
        <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
            <View style={styles.backdrop}>
                <View style={[styles.sheet, kbH ? { maxHeight: Dimensions.get('window').height - kbH - 40, marginBottom: kbH } : null]}>
                    <View style={styles.grabber} />

                    <ScrollView
                        ref={scrollRef}
                        contentContainerStyle={styles.scrollContent}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        keyboardDismissMode="on-drag"
                    >
                        <Text style={styles.title}>{editing ? t('family_edit_activity_title') : t('family_add_activity_title')}</Text>

                        <Text style={styles.sectionLabel}>{t('family_activity_quick_pick_label')}</Text>
                        <View style={styles.quickRow}>
                            {QUICK_PICK_ACTIVITIES.map((item) => (
                                <TouchableOpacity
                                    key={item.key}
                                    testID={`activity-quick-${item.key.replace('family_activity_', '')}`}
                                    style={[styles.quickChip, name === t(item.key) ? styles.quickChipActive : null]}
                                    activeOpacity={0.85}
                                    onPress={() => handleQuickPick(item)}
                                >
                                    <Text style={styles.quickChipText}>{`${item.emoji} ${t(item.key)}`}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <Text style={styles.sectionLabel}>{t('family_activity_custom_label')}</Text>
                        <TextInput
                            onFocus={revealInput}
                            value={emoji}
                            onChangeText={setEmoji}
                            placeholder={t('family_activity_emoji_placeholder')}
                            placeholderTextColor="#66795F"
                            style={styles.emojiInput}
                            maxLength={4}
                        />
                        <TextInput
                            onLayout={(e) => { nameY.current = e.nativeEvent.layout.y; }}
                            onFocus={revealInput}
                            value={name}
                            onChangeText={setName}
                            placeholder={t('family_activity_name_placeholder')}
                            placeholderTextColor="#66795F"
                            style={styles.nameInput}
                        />

                        <View style={styles.dayHead}>
                            <Text style={[styles.sectionLabel, { marginTop: 0 }]}>{t('family_activity_day_label')}</Text>
                            {!editing ? (
                                <View style={styles.modeSwitch}>
                                    <TouchableOpacity style={[styles.modeBtn, !multi ? styles.modeBtnOn : null]} onPress={() => setMulti(false)}>
                                        <Text style={[styles.modeText, !multi ? styles.modeTextOn : null]}>{t('activity_one_day')}</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity style={[styles.modeBtn, multi ? styles.modeBtnOn : null]} onPress={() => { Keyboard.dismiss(); setMulti(true); }}>
                                        <Text style={[styles.modeText, multi ? styles.modeTextOn : null]}>{t('activity_several_days')}</Text>
                                    </TouchableOpacity>
                                </View>
                            ) : null}
                        </View>
                        {multi && !editing ? (
                            <>
                                <Text style={styles.spanHint}>
                                    {!rangeFrom ? t('activity_span_pick_first') : !rangeTo ? t('activity_span_pick_last') : t('activity_span_summary', { from: prettyDate(rangeFrom), to: prettyDate(rangeTo), n: spanDays })}
                                </Text>
                                <RangeCalendar from={rangeFrom} to={rangeTo} onPick={pickRangeDay} months={months} />
                                {spanDays ? <Text style={styles.spanNote}>{t('activity_span_note', { n: spanDays })}</Text> : null}
                            </>
                        ) : (
                            <>
                                <View style={styles.chipGrid}>
                                    {(dayOptions || []).map((d, i) => (
                                        <Chip key={d.dateKey} label={d.label} wide selected={dayIndex === i} onPress={() => setDayIndex(i)} />
                                    ))}
                                </View>

                                <Text style={styles.sectionLabel}>{t('family_activity_start_label')}</Text>
                                <TimePicker
                                    hour={startHour}
                                    minute={startMinute}
                                    ampm={startAmPm}
                                    onHour={(h) => { setStartHour(h); if (h && !startMinute) setStartMinute('00'); }}
                                    onMinute={(m) => { setStartMinute(m); if (!startHour) setStartHour('12'); }}
                                    onAmPm={setStartAmPm}
                                />

                                <Text style={styles.sectionLabel}>{t('family_activity_end_label')}</Text>
                                <TimePicker
                                    hour={endHour}
                                    minute={endMinute}
                                    ampm={endAmPm}
                                    onHour={(h) => { setEndHour(h); if (h && !endMinute) setEndMinute('00'); }}
                                    onMinute={(m) => { setEndMinute(m); if (!endHour) setEndHour('12'); }}
                                    onAmPm={setEndAmPm}
                                />
                            </>
                        )}

                        <View style={styles.actionsRow}>
                            <TouchableOpacity style={styles.cancelBtn} activeOpacity={0.85} onPress={onClose}>
                                <Text style={styles.cancelBtnText}>{t('cancel_btn')}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity testID="activity-add-btn" style={styles.addBtn} activeOpacity={0.85} onPress={handleAdd}>
                                <Text style={styles.addBtnText}>{editing ? t('family_activity_save_btn') : (multi && spanDays ? t('activity_span_add_btn', { n: spanDays }) : t('family_activity_add_btn'))}</Text>
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.28)',
        justifyContent: 'flex-end',
    },
    sheet: {
        maxHeight: '90%',
        backgroundColor: '#ECF2E6',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        overflow: 'hidden',
    },
    grabber: {
        alignSelf: 'center',
        marginTop: 10,
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: '#C8D6BE',
    },
    scrollContent: {
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: 30,
    },
    title: {
        color: '#2F4535',
        fontFamily: 'Playfair-Bold',
        fontSize: 24,
    },
    sectionLabel: {
        marginTop: 20,
        color: '#6B7F66',
        fontFamily: 'Jost-Bold',
        fontSize: 11,
        letterSpacing: 0.6,
    },
    quickRow: {
        marginTop: 10,
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    quickChip: {
        borderRadius: 999,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#ECF2E6',
        paddingHorizontal: 14,
        paddingVertical: 10,
    },
    quickChipActive: {
        borderColor: '#3F5645',
        backgroundColor: '#DDE7D5',
    },
    quickChipText: {
        color: '#5C7262',
        fontFamily: 'Jost-Medium',
        fontSize: 13,
    },
    emojiInput: {
        marginTop: 10,
        width: 90,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#FFFFFF',
        color: '#2F4535',
        fontFamily: 'Jost-Regular',
        fontSize: 16,
        textAlign: 'center',
        paddingVertical: 12,
    },
    nameInput: {
        marginTop: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#FFFFFF',
        color: '#2F4535',
        fontFamily: 'Jost-Regular',
        fontSize: 14,
        paddingHorizontal: 14,
        paddingVertical: 12,
    },
    chipGrid: {
        marginTop: 10,
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    timeBlock: {
        marginTop: 2,
    },
    pickChip: {
        minWidth: 52,
        height: 48,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 10,
    },
    pickChipWide: {
        minWidth: 64,
        paddingHorizontal: 14,
    },
    pickChipActive: {
        borderColor: '#3F5645',
        backgroundColor: '#3F5645',
    },
    pickChipText: {
        color: '#2F4535',
        fontFamily: 'Jost-Medium',
        fontSize: 16,
    },
    pickChipTextActive: {
        color: '#ECF2E6',
    },
    actionsRow: {
        marginTop: 26,
        flexDirection: 'row',
        gap: 10,
    },
    cancelBtn: {
        flex: 1,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#ECF2E6',
        alignItems: 'center',
        paddingVertical: 15,
    },
    cancelBtnText: {
        color: '#5C7262',
        fontFamily: 'Jost-Bold',
        fontSize: 14,
    },
    addBtn: {
        flex: 2,
        borderRadius: 999,
        backgroundColor: '#3F5645',
        alignItems: 'center',
        paddingVertical: 15,
    },
    addBtnText: {
        color: '#ECF2E6',
        fontFamily: 'Jost-Bold',
        fontSize: 14,
    },
    dayHead: { marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    modeSwitch: { flexDirection: 'row', backgroundColor: '#DDE7D5', borderRadius: 999, padding: 3 },
    modeBtn: { paddingHorizontal: 14, minHeight: 38, justifyContent: 'center', borderRadius: 999 },
    modeBtnOn: { backgroundColor: '#3F5645' },
    modeText: { fontFamily: 'Jost-Bold', fontSize: 13, color: '#3F5645' },
    modeTextOn: { color: '#ECF2E6' },
    spanHint: { marginTop: 10, fontFamily: 'Jost-Bold', fontSize: 15, color: '#2F4535' },
    spanNote: { marginTop: 8, fontFamily: 'Jost-Regular', fontSize: 13, color: '#5C7262' },
    cal: { marginTop: 10, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#C8D6BE', padding: 10 },
    calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    calArrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    calArrowText: { fontSize: 28, color: '#3F5645' },
    calTitle: { fontFamily: 'Playfair-Bold', fontSize: 18, color: '#2F4535' },
    calRow: { flexDirection: 'row' },
    calDow: { flex: 1, textAlign: 'center', fontFamily: 'Jost-Bold', fontSize: 12, color: '#5C7262', paddingVertical: 4 },
    calCell: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21 },
    calCellIn: { backgroundColor: '#DDE7D5', borderRadius: 0 },
    calCellEnd: { backgroundColor: '#3F5645' },
    calText: { fontFamily: 'Jost-Bold', fontSize: 15, color: '#2F4535' },
    calTextPast: { color: '#B5C2AE' },
    calTextEnd: { color: '#FFFFFF' },
});

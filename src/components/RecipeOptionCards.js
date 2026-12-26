// Recipe cards Fern offers in the chat (the agent's "options"): tap to preview, then add to the list or save.
import React, { useEffect, useState } from 'react';
import { dateLang } from '../utils/lang';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, ScrollView } from 'react-native';
import { colors, radius } from '../constants/tokens';
import useLanguage from '../hooks/useLanguage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveOptionRecipe } from '../services/fernAgent';
import { ListAddPreviewBody } from './ListAddPreview';
import { planShoppingAdditions } from '../utils/shoppingListSync';
import { stripStepNumber } from '../utils/recipeNormalize';

function dayLabel(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  // Past the first week a weekday alone is ambiguous, so add the date ("Saturday 12").
  if (offset > 6) return d.toLocaleDateString(dateLang(), { weekday: 'long' }) + ' ' + d.getDate();
  return d.toLocaleDateString(dateLang(), { weekday: 'long' });
}

// Short label for the day picker: "Fri 23" so the date you asked for is easy to find.
function dayChipLabel(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString(dateLang(), { weekday: 'short' }) + ' ' + d.getDate();
}

function OptionCard({ option, onAction }) {
  const { t } = useLanguage();
  const [recipe, setRecipe] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState({});
  const [review, setReview] = useState(null); // lines of the ingredient review (un-tick what you already have)
  const [ask, setAsk] = useState(false); // after planning: "add the ingredients too?"
  const [picking, setPicking] = useState(false); // card had no day: choose meal + day
  const [pickSlot, setPickSlot] = useState('Dinner');
  const [saveChoices, setSaveChoices] = useState(null); // cookbook names while choosing where to save
  const [booksOpen, setBooksOpen] = useState(false); // cookbook list folded like an accordion

  useEffect(() => {
    let live = true;
    resolveOptionRecipe(option).then((r) => { if (live) setRecipe(r); }).catch(() => {});
    return () => { live = false; };
  }, [option]);

  if (!recipe) return null;
  const noDay = recipe.dayOffset === null || recipe.dayOffset === undefined;

  // Adding ingredients first shows the review so you can un-tick what you already have.
  const openReview = async () => {
    if (busy || done.list) return;
    let shop = [];
    try { shop = JSON.parse((await AsyncStorage.getItem('rv4_master_shop')) || '[]'); } catch (e) { shop = []; }
    setReview(planShoppingAdditions([{ title: recipe.title, ingredients: recipe.ingredients }], shop));
  };

  // Save asks where: My Recipes or one of their cookbooks (no cookbooks = straight to My Recipes).
  const openSave = async () => {
    if (busy || done.save) return;
    let books = [];
    try { books = JSON.parse((await AsyncStorage.getItem('rv4_books')) || '[]'); } catch (e) { books = []; }
    const names = (Array.isArray(books) ? books : []).map((b) => b?.title || b?.name || b?.book_title || '').filter(Boolean);
    if (!names.length) { if (!recipe.isSaved) run('save', { book: '' }); return; }
    setBooksOpen(!!recipe.isSaved);
    setSaveChoices(names);
  };

  const run = async (kind, extra) => {
    if (busy || done[kind]) return;
    setBusy(kind);
    try {
      const ok = await onAction(kind, recipe, extra);
      if (ok && kind === 'list') setReview(null);
      if (ok) setDone((d) => ({ ...d, [kind]: true }));
      if (ok && kind === 'plan') { setPicking(false); }
      if (ok && kind === 'save') { setSaveChoices(null); }
    } finally {
      setBusy('');
    }
  };

  return (
    <View style={styles.card}>
      <TouchableOpacity activeOpacity={0.8} onPress={() => setOpen((o) => !o)} style={styles.head}>
        <Text style={styles.emoji}>{recipe.emoji}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={2}>{recipe.title}</Text>
          <Text style={styles.badge}>{recipe.isSaved ? t('option_from_yours') : t('option_new_idea')}{recipe.time ? ` · ${recipe.time}` : ''}</Text>
        </View>
        <Text style={styles.chev}>{open ? '▴' : '▾'}</Text>
      </TouchableOpacity>
      {open ? (
        <View style={styles.body}>
          {recipe.description ? <Text style={styles.desc}>{recipe.description}</Text> : null}
          {recipe.ingredients.length ? <Text style={styles.sub}>{t('option_ingredients')}</Text> : null}
          {recipe.ingredients.map((x, i) => <Text key={`i${i}`} style={styles.line}>• {x}</Text>)}
          {recipe.instructions.length ? <Text style={styles.sub}>{t('option_steps')}</Text> : null}
          {recipe.instructions.map((x, i) => <Text key={`s${i}`} style={styles.line}>{i + 1}. {stripStepNumber(x)}</Text>)}
        </View>
      ) : null}
      <View style={styles.btnRow}>
        {recipe.dayOffset !== null && recipe.dayOffset !== undefined ? (
          <TouchableOpacity style={[styles.btn, styles.btnMain, done.plan && styles.btnDone]} onPress={() => run('plan')} disabled={!!busy}>
            {busy === 'plan' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.btnMainText}>{done.plan ? t('option_planned') : t('option_plan_day', { day: dayLabel(recipe.dayOffset) })}</Text>}
          </TouchableOpacity>
        ) : null}
        {noDay ? (
          <TouchableOpacity style={[styles.btn, styles.btnAlt, done.plan && styles.btnDone]} onPress={() => (done.plan ? null : setPicking((v) => !v))} disabled={!!busy}>
            {busy === 'plan' ? <ActivityIndicator size="small" color={'#3F5645'} /> : <Text style={done.plan ? styles.btnMainText : styles.btnAltText}>{done.plan ? t('option_planned') : t('option_plan_pick')}</Text>}
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[styles.btn, recipe.dayOffset !== null && recipe.dayOffset !== undefined ? styles.btnAlt : styles.btnMain, done.list && styles.btnDone]} onPress={openReview} disabled={!!busy}>
          {busy === 'list' ? <ActivityIndicator size="small" color={'#3F5645'} /> : <Text style={(recipe.dayOffset !== null && recipe.dayOffset !== undefined && !done.list) ? styles.btnAltText : styles.btnMainText}>{done.list ? t('option_added') : t('option_add_list')}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.btnAlt]} onPress={openSave} disabled={!!busy}>
          {busy === 'save' ? <ActivityIndicator size="small" color={'#3F5645'} /> : <Text style={styles.btnAltText}>{done.save ? t('option_saved') : (recipe.isSaved ? t('option_add_cookbook') : t('option_save'))}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.btnAlt]} onPress={() => setOpen((o) => !o)}>
          <Text style={styles.btnAltText}>{open ? t('option_hide') : t('option_preview')}</Text>
        </TouchableOpacity>
      </View>
      {saveChoices && !done.save ? (
        <View style={styles.askBox}>
          <Text style={styles.askText}>{t('save_recipe_where')}</Text>
          <View style={styles.btnRow}>
            {!recipe.isSaved ? (
              <TouchableOpacity style={[styles.btn, styles.btnAlt]} onPress={() => run('save', { book: '' })} disabled={!!busy}>
                <Text style={styles.btnAltText}>{t('save_recipe_my_recipes')}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={[styles.btn, booksOpen ? styles.btnMain : styles.btnAlt]} onPress={() => setBooksOpen((o) => !o)} disabled={!!busy}>
              <Text style={booksOpen ? styles.btnMainText : styles.btnAltText}>{`📖 ${t('save_recipe_pick_book')} ${booksOpen ? '▴' : '▾'}`}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnAlt]} onPress={() => setSaveChoices(null)} disabled={!!busy}>
              <Text style={styles.btnAltText}>{t('cancel_btn')}</Text>
            </TouchableOpacity>
          </View>
          {booksOpen ? (
            <ScrollView style={styles.bookList} nestedScrollEnabled showsVerticalScrollIndicator>
              {saveChoices.map((name) => (
                <TouchableOpacity key={name} style={styles.bookRow} onPress={() => run('save', { book: name })} disabled={!!busy} activeOpacity={0.85}>
                  <Text style={styles.btnAltText} numberOfLines={1}>{`📖 ${name}`}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
      {noDay && picking && !done.plan ? (
        <View style={styles.askBox}>
          <Text style={styles.askText}>{t('option_pick_day')}</Text>
          <View style={styles.btnRow}>
            {[['Breakfast', 'meal_planner_slot_breakfast'], ['Lunch', 'meal_planner_slot_lunch'], ['Dinner', 'meal_planner_slot_dinner']].map(([k, key]) => (
              <TouchableOpacity key={k} style={[styles.btn, pickSlot === k ? styles.btnMain : styles.btnAlt]} onPress={() => setPickSlot(k)} disabled={!!busy}>
                <Text style={pickSlot === k ? styles.btnMainText : styles.btnAltText}>{t(key)}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.askText}>{t('option_pick_tapday')}</Text>
          <View style={styles.btnRow}>
            {[0, 1, 2, 3, 4, 5, 6].map((n) => (
              <TouchableOpacity key={n} style={[styles.btn, styles.btnAlt]} onPress={() => run('plan', { dayOffset: n, slot: pickSlot })} disabled={!!busy}>
                <Text style={styles.btnAltText}>{n === 0 ? t('psp_today') + ' ' + new Date().getDate() : dayChipLabel(n)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}
      {review && !done.list ? (
        <ListAddPreviewBody
          lines={review}
          t={t}
          busy={busy === 'list'}
          onConfirm={(skip) => run('list', { skip })}
          onCancel={() => setReview(null)}
        />
      ) : null}
      {ask && !done.list && !review ? (
        <View style={styles.askBox}>
          <Text style={styles.askText}>{t('option_ask_ingredients')}</Text>
          <View style={styles.btnRow}>
            <TouchableOpacity style={[styles.btn, styles.btnMain]} onPress={openReview} disabled={!!busy}>
              {busy === 'list' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.btnMainText}>{t('option_yes_add')}</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnAlt]} onPress={() => setAsk(false)} disabled={!!busy}>
              <Text style={styles.btnAltText}>{t('option_no_thanks')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export default function RecipeOptionCards({ options, onAction }) {
  const list = (Array.isArray(options) ? options : []).filter((o) => o && o.title).slice(0, 3);
  if (!list.length) return null;
  return (
    <View style={styles.wrap}>
      {list.map((o, i) => <OptionCard key={`${o.title}-${i}`} option={o} onAction={onAction} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  bookList: { maxHeight: 176, marginTop: 8, borderWidth: 1, borderColor: '#C8D6BE', borderRadius: 12, backgroundColor: '#fff' },
  bookRow: { paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#ECF2E6' },
  wrap: { marginHorizontal: 16, marginTop: 4, marginBottom: 8, gap: 8 },
  card: { backgroundColor: '#fff', borderRadius: radius?.md || 14, borderWidth: 1, borderColor: '#C8D6BE', padding: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emoji: { fontSize: 28 },
  title: { color: '#3F5645', fontWeight: '800', fontSize: 15 },
  badge: { color: '#6B7F66', fontSize: 11, fontWeight: '700', marginTop: 2 },
  chev: { color: '#3F5645', fontSize: 16, paddingHorizontal: 4 },
  body: { marginTop: 8 },
  desc: { color: '#2F4535', fontSize: 13, marginBottom: 6 },
  sub: { color: '#3F5645', fontWeight: '800', fontSize: 12, marginTop: 6, marginBottom: 2 },
  line: { color: '#2F4535', fontSize: 13, lineHeight: 19 },
  askBox: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#C8D6BE' },
  askText: { color: '#3F5645', fontWeight: '800', fontSize: 14 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  btn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, minHeight: 34, justifyContent: 'center', alignItems: 'center' },
  btnMain: { backgroundColor: '#4E7A54' },
  btnDone: { backgroundColor: '#3F5645' },
  btnMainText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  btnAlt: { borderWidth: 1, borderColor: '#3F5645' },
  btnAltText: { color: '#3F5645', fontWeight: '800', fontSize: 13 },
});

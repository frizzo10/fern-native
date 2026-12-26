// A full-screen "Ask Fern" chat sheet, reachable from every screen via a
// floating button mounted once in App.js. The existing inline Ask Fern
// mic on HomeScreen stays as-is for a single quick question -- this is
// the complementary piece for an actual back-and-forth conversation,
// the same way Siri / ChatGPT's app take over the screen once a
// conversation becomes a conversation.
//
// Keeps the full message history and sends all of it on every turn --
// HomeScreen's inline mic only ever sends the single latest message
// (see HomeScreen.js's onTranscript), so a follow-up like "what about
// tomorrow?" has nothing to refer back to there. That gap is why this
// sheet exists as a separate surface rather than just widening the
// inline reply line.

import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Modal,
  ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform, Alert, Animated, Pressable, Keyboard,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, radius, shadow } from '../../constants/tokens';
import useEntitlement from '../../hooks/useEntitlement';
import { TIERS } from '../../constants/tiers';
import UpgradeGateModal from '../UpgradeGateModal';
import { useContinuousMic } from '../../hooks/useContinuousMic';
import { useFernVoice } from '../../hooks/useFernVoice';
import { useSync } from '../../hooks/useSync';
import useLanguage from '../../hooks/useLanguage';
import { addRecipeIngredientsToShoppingList } from '../../utils/shoppingListSync';
import { LAUNCH_ALL_FREE } from '../../constants/launch';
import { spokenSummary } from '../../utils/spokenSummary';
import { plain } from '../../utils/lang';
import { buildAgentContext, buildAgentPrompt, executeAgentActions, emitAgentChange, guessMoveFromText } from '../../services/fernAgent';
import RecipeOptionCards from '../RecipeOptionCards';

// Free plan: a small number of Ask Fern questions per local day (device-only counter). Pro and up
// are unlimited. The auto-opener (silent) turn never counts.
const FREE_CHAT_KEY = 'fern_free_chat_count';
const FREE_CHAT_PER_DAY = 5;
// Launch period (constants/launch.js): everyone is Pro Max, but chat is capped per day to keep AI cost bounded.
const LAUNCH_CHAT_PER_DAY = 15; // the server enforces the same cap per account (ai function, AGENT_CHAT_DAILY_LIMIT)
const CHAT_LIMIT_EXEMPT = ['frizzo1@gmail.com']; // founder/test account: no daily cap (the server exempts ADMIN_EMAILS the same way)
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
async function freeChatUsedToday() {
  try {
    const raw = await AsyncStorage.getItem(FREE_CHAT_KEY);
    const rec = raw ? JSON.parse(raw) : null;
    return rec && rec.day === todayKey() ? Number(rec.count) || 0 : 0;
  } catch (e) { return 0; }
}
async function bumpFreeChat() {
  try {
    const used = await freeChatUsedToday();
    await AsyncStorage.setItem(FREE_CHAT_KEY, JSON.stringify({ day: todayKey(), count: used + 1 }));
  } catch (e) { /* best effort */ }
}

// How many times Fern has introduced herself in the general chat (she does it the first two times).
const AGENT_INTRO_KEY = 'fern_agent_intro_count';

const AI_URL = 'https://app.clickpickandcook.com/.netlify/functions/ai';
// Was free-text conversation only — Fern would happily reply "I've added
// bananas, butter... to your shopping list!" without anything actually
// being written anywhere, since this modal never called any shopping-list
// code. Asking for structured JSON (same technique NutritionTrackerModal
// already uses) lets the app decide what "add to shopping list" means and
// actually do it, instead of trusting the model's claim.
const DEFAULT_SYSTEM_PROMPT = `You are Fern, a warm and decisive AI family assistant helping with meal planning, recipes, and the weekly schedule. Keep replies short — 2-4 sentences unless the person clearly wants more detail. When the person clearly asks to add ingredients or groceries to their shopping list, list the exact items in add_to_shopping_list — but do not name those items in your reply text, since the app confirms that separately; just acknowledge you're on it. Otherwise leave add_to_shopping_list empty. Respond ONLY with valid JSON, no markdown: {"reply":"...","add_to_shopping_list":["item1","item2"]}`;

// Sent once, silently, the first time the sheet opens with no history yet —
// never shown as a bubble itself, only Fern's reply to it is. Makes Fern
// look like it opens the conversation instead of the person facing an empty
// sheet with nothing on it.
const DEFAULT_AUTO_OPENER_PROMPT = 'Greet me warmly in one short sentence, then briefly ask what I need help with today — dinner, a recipe, or my shopping list.';

function parseChatResponse(text) {
  let raw = String(text || '').trim();
  if (!raw) return null;
  // Strip a ```json ... ``` fence (closed or cut off).
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      try { return JSON.parse(match[0]); } catch { /* fall through */ }
    }
    // Cut-off JSON: pull out just the reply sentence so raw JSON is never shown.
    const r = raw.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (r) {
      try { return { reply: JSON.parse(`"${r[1]}"`), add_to_shopping_list: [], actions: [], options: [] }; } catch { /* ignore */ }
    }
    return null;
  }
}

// What tapping the mic does while Fern is mid-reply:
//   true  — barge-in: stop playback immediately and start listening.
//   false — mic stays disabled (greyed out) until playback finishes.
// Flip this one flag to switch behavior app-wide.
const BARGE_IN_ON_MIC_PRESS = true;

function Bubble({ role, text }) {
  const isUser = role === 'user';
  return (
    <View style={[styles.bubbleRow, isUser ? styles.bubbleRowUser : styles.bubbleRowFern]}>
      <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleFern, shadow.card]}>
        <Text style={isUser ? styles.bubbleTextUser : styles.bubbleTextFern}>{text}</Text>
      </View>
    </View>
  );
}

// systemPrompt/autoOpenerPrompt/title/emptyHintKey let a caller repurpose this
// same voice+chat surface for a scoped conversation (e.g. Family Hub's "Plan
// with Fern") instead of the general Ask Fern assistant, without duplicating
// all of the mic/voice/JSON-parsing plumbing. onAction receives the full
// parsed JSON reply after the built-in add_to_shopping_list handling runs —
// a caller can add extra keys to its own systemPrompt's JSON contract (e.g.
// add_meals/add_activities) and handle them here; returning a string from
// onAction appends it as an extra Fern bubble (text-only, not re-spoken —
// same convention the shopping-list confirmation below already uses).
export default function ChatSheetModal({
  visible, onClose, user,
  systemPrompt: customSystemPrompt,
  agent, // true = Fern the food agent (knows the list, recipes, week, circular, coupons and acts on them). Default: on unless a custom systemPrompt is given
  agentExtra = '', // page-specific instructions appended to the agent prompt
  autoOpenerPrompt: customAutoOpener,
  title,
  emptyHintKey = 'chat_sheet_empty_hint',
  onAction,
  onSpeechDone, // (parsed) => void, called once Fern has finished speaking a reply whose action asked to close the card / open something
  compact = false, // true = a bottom card that leaves the page above it visible, instead of a full-screen sheet
  mode, // 'voice' = Fern speaks and the mic re-arms after every reply (hands-free); 'text' = typing only, no speech
  onShow, // ({ screen, dayOffset }) => void: called the moment Fern changed something, so the app can jump to where the change is
  onPhase, // (phase, detail) => void: voice-only status for the leaf button ('listen' | 'talk' | 'think' | 'idle' | 'error' | 'off')
  silent = false, // true = never request or play speech (text chat only); other chats keep speaking their replies
  voiceOnly = false, // true = no chat window at all: a small listening card, Fern talks and listens by herself (implies mode 'voice')
}) {
  const { t, locale } = useLanguage();
  const agentOn = agent ?? !customSystemPrompt;
  const autoOpenerPrompt = customAutoOpener || DEFAULT_AUTO_OPENER_PROMPT;
  const systemPrompt = customSystemPrompt || DEFAULT_SYSTEM_PROMPT;
  const { hasAccess } = useEntitlement();
  const isFreeRef = useRef(false);
  isFreeRef.current = !hasAccess(TIERS.PRO);
  const [limitGate, setLimitGate] = useState(false);
  const [messages, setMessages] = useState([]); // [{role: 'user'|'fern', text}]
  const [inputText, setInputText] = useState('');
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState(false);
  // Fern's voice reply is on its way (being fetched) or playing: the mic must not open until it has finished.
  const [speechPending, setSpeechPending] = useState(false);
  const heardSpeech = useRef(false);
  const finishAction = useRef(null); // the parsed reply to hand to onSpeechDone when her voice ends
  const emptyHeard = useRef(0); // consecutive recordings that came back with no words
  const closeRef = useRef(null);
  const micErrCount = useRef(0);
  const [retryTick, setRetryTick] = useState(0);
  // Heard nothing twice in a row in voice-only mode: she was left open by mistake, so put the card away.
  const noteEmpty = () => {
    emptyHeard.current += 1;
    if (voiceOnly && emptyHeard.current >= 2) setTimeout(() => closeRef.current?.(), 400);
  };
  const scrollRef = useRef(null);
  // Compact chat: while the keyboard is up the card shrinks to a slim strip so the page behind (where Fern just made a change) stays visible.
  const [kbUp, setKbUp] = useState(false);
  // 'peek': the card stays small for a moment after Fern changes something, so the change behind it can be seen.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef(null);
  const startPeek = useCallback(() => {
    setPeek(true);
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), 2500);
  }, []);
  useEffect(() => () => { if (peekTimer.current) clearTimeout(peekTimer.current); }, []);
  useEffect(() => {
    if (!compact) return undefined;
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEv, () => setKbUp(true));
    const b = Keyboard.addListener(hideEv, () => setKbUp(false));
    return () => { a.remove(); b.remove(); };
  }, [compact]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const [voiceErr, setVoiceErr] = useState('');
  const { speakText, speakChunks, stopSpeaking, isSpeaking, isThinking: voiceThinking } = useFernVoice({
    onError: (message) => { console.warn('[ChatSheetModal] voice error:', message); setVoiceErr(String(message || '').slice(0, 140)); },
    token: user?.token,
    enabled: visible && mode !== 'text',
  });
  const { data, pull, pushAllFromStorage, pushChangedFromStorage } = useSync(user);
  const shoppingRef = useRef(data.shopping);
  shoppingRef.current = data.shopping;

  const onShowRef = useRef(onShow);
  onShowRef.current = onShow;
  const onSpeechDoneRef = useRef(onSpeechDone);
  onSpeechDoneRef.current = onSpeechDone;
  const runFinishAction = () => {
    const p = finishAction.current;
    finishAction.current = null;
    if (p) onSpeechDoneRef.current?.(p);
  };

  const askFernInner = useCallback(async (text, { silent = false } = {}) => {
    if (!text || !text.trim()) return;
    // Typing or saying just "clear" / "new chat" wipes this conversation on the phone (no AI call, not counted).
    if (!silent && /^\/?\s*(clear|new chat|start over|borrar|limpiar|nuevo chat|chat nuevo|empezar de nuevo)[.!]?$/i.test(text.trim())) {
      messagesRef.current = [];
      setMessages([]);
      setInputText('');
      return;
    }
    // Fast path: a plain "add milk and eggs to my list" is done on the phone at once, with no AI call (and no count against
    // the daily cap). Dishes, days, meals and anything that matches a saved recipe still go to Fern so she can show cards.
    if (!silent && agentOn && mode !== 'voice') {
      const mEs = text.trim().match(/^(?:(?:por favor|hola fern|oye fern|fern)[, ]+)?(?:(?:puedes|podr[ií]as)\s+)?(?:agrega|agregar|agr[eé]game|a[ñn]ade|a[ñn]adir|a[ñn][aá]deme|pon|poner|ponme|apunta|anota)\s+(.+?)\s+(?:a|en)\s+(?:mi|la|nuestra)\s+lista(?:\s+de\s+(?:compras?|la compra|s[uú]per|mandado))?(?:,?\s+por favor)?[.!?]*$/i);
      const m = mEs || text.trim().match(/^(?:(?:please|hey fern|fern)[, ]+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:add|put)\s+(.+?)\s+(?:to|on|onto|in|into)\s+(?:my|the|our)\s+(?:shopping\s+|grocery\s+)?list[.!?]*$/i);
      if (m) {
        const NOT_PLAIN = /\b(recipes?|menu|dinner|lunch|breakfast|tonight|tomorrow|today|night|monday|tuesday|wednesday|thursday|friday|saturday|sunday|for|with|tacos?|pasta|lasagna|spaghetti|soup|salad|pizza|burgers?|casserole|sandwich(?:es)?|wellington|stew|curry|chili|meatloaf|enchiladas?|stir.?fry|parm|parmesan|alfredo|carbonara|roast|kabobs?|wings|hot ?dogs?|cake|pie|cookies|recetas?|men[uú]|cena|almuerzo|desayuno|esta noche|ma[ñn]ana|hoy|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|para|sopa|ensalada|hamburguesas?|guiso|estofado|lasa[ñn]a|espagueti|alb[oó]ndigas|enchilada|asado|pastel|galletas|ingredientes)\b/i;
        const items = m[1].split(mEs ? /\s*,\s*|\s+[ye]\s+/i : /\s*(?:,|&|\band\b)\s*/i).map((x) => x.replace(mEs ? /^(?:unos|unas|una|un|el|la|los|las|y)\s+/i : /^(?:some|a|an|the)\s+/i, '').replace(/[<>]/g, '').trim().slice(0, 40)).filter((x) => x && /\p{L}/u.test(x));
        if (items.length && items.length <= 8 && items.every((x) => x.split(/\s+/).length <= 4 && !NOT_PLAIN.test(x))) {
          let savedTitles = [];
          try { savedTitles = (JSON.parse((await AsyncStorage.getItem('rv4_saved')) || '[]') || []).map((r) => String(r?.title || '').toLowerCase()); } catch (e) { savedTitles = []; }
          const clash = items.some((x) => savedTitles.some((tt) => tt && (tt === x.toLowerCase() || tt.includes(x.toLowerCase()) && x.split(/\s+/).length > 1)));
          if (!clash) {
            const names = items.map((x) => x.charAt(0).toUpperCase() + x.slice(1));
            try {
              const { addedCount, checkedCount } = await addRecipeIngredientsToShoppingList(
                { id: 'ask-fern', title: 'Ask Fern', ingredients: names },
                shoppingRef.current
              );
              if (addedCount > 0 || checkedCount > 0) {
                await pushAllFromStorage();
                await pull();
                emitAgentChange();
                setInputText('');
                if (compact) { Keyboard.dismiss(); startPeek(); }
                onShowRef.current?.({ screen: 'Shopping' });
                setMessages((prev) => [...prev, { role: 'user', text: text.trim() }, { role: 'fern', text: t('chat_shopping_list_confirm', { items: names.join(', ') }) }]);
                return;
              }
            } catch (e) { /* fall through to the normal AI path */ }
          }
        }
      }
    }
    const chatExempt = CHAT_LIMIT_EXEMPT.includes(String(user?.email || '').toLowerCase());
    if (!silent && LAUNCH_ALL_FREE) {
      if (!chatExempt && (await freeChatUsedToday()) >= LAUNCH_CHAT_PER_DAY) {
        Alert.alert(t('launch_chat_limit_title'), t('launch_chat_limit_desc'));
        return;
      }
      await bumpFreeChat();
    } else if (!silent && isFreeRef.current) {
      if ((await freeChatUsedToday()) >= FREE_CHAT_PER_DAY) { setLimitGate(true); return; }
      await bumpFreeChat();
    }
    const userMsg = { role: 'user', text: text.trim() };
    // Full history, not just the latest message — the actual gap in
    // HomeScreen's inline Ask Fern (and in useContinuousMic's own
    // internal processFernReply), which only ever sends one message.
    // In silent mode (the auto-opener) this user turn is sent to the AI
    // for context but never added to `messages`, so no bubble for it ever
    // renders — only Fern's reply below does.
    // Voice-only keeps just the recent turns: a shorter request comes back faster.
    const history = messagesRef.current.slice(-8);
    const requestMessages = [...history, userMsg];
    if (!silent) {
      setMessages(requestMessages);
      setInputText('');
    }
    setError(false);
    setVoiceErr('');
    setThinking(true);
    if (compact) Keyboard.dismiss();

    try {
      // The agent sees fresh state on every turn (list, recipes, week, circular, coupons), so what she says is current.
      const system = agentOn
        ? buildAgentPrompt(await buildAgentContext(), { extra: agentExtra, voice: mode === 'voice', topic: requestMessages.slice(-4).map((m) => m.text).join(' ') })
        : systemPrompt;
      // Never wait forever on a stalled connection: give up after 25 s and say so. A server error (5xx, e.g. both AI
      // providers failing at once) is retried one time after a short pause before it is shown.
      const reqBody = JSON.stringify({
        system,
        ...(agentOn && !silent ? { feature: 'agent_chat' } : {}),
        messages: requestMessages.map(m => ({ role: m.role === 'fern' ? 'assistant' : 'user', content: m.text })),
        locale,
        userId: user?.id,
        token: user?.token,
      });
      let res;
      for (let attempt = 0; attempt < 2; attempt++) {
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const ctlTimer = ctl ? setTimeout(() => ctl.abort(), attempt === 0 ? 20000 : 25000) : null;
        try {
          res = await fetch(AI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: reqBody,
            ...(ctl ? { signal: ctl.signal } : {}),
          });
        } catch (netErr) {
          // A request that never reached the server (stalled connection, timed out) gets one fresh try too.
          if (attempt === 0) { res = null; continue; }
          throw netErr;
        } finally {
          if (ctlTimer) clearTimeout(ctlTimer);
        }
        if (res.status < 500) break;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
      }
      if (res.status === 429) {
        // The server's per-account daily cap (counted on the account, so reinstalling does not reset it).
        setThinking(false);
        Alert.alert(t('launch_chat_limit_title'), t('launch_chat_limit_desc'));
        return;
      }
      if (!res.ok) {
        // Show the server's own reason (first 120 characters) so a failure can be diagnosed from a screenshot.
        let why = '';
        try { const eb = await res.json(); why = String(eb?.error || '').slice(0, 120); } catch (_) {}
        throw new Error(`ai request failed: ${res.status}${why ? ` (${why})` : ''}`);
      }
      const d = await res.json();
      const rawText = d?.content?.[0]?.text ?? d?.data?.content?.[0]?.text ?? '';
      if (!rawText) throw new Error('ai response had no content');

      const parsed = parseChatResponse(rawText);
      let reply = parsed?.reply || (/^\s*(```|\{)/.test(rawText) ? t('generic_error_message') : rawText);
      // She sometimes writes a whole recipe (ingredients, steps) into the chat text instead of a card, which can't be saved or planned.
      // She answers a cooking question and asks "Want a recipe?"; when they say yes, the recipe must come as a card.
      const lastFern = [...history].reverse().find((m) => m.role === 'fern');
      const offeredRecipe = !!lastFern && /recipe\??\s*$|want (me to give you |)a recipe|like a recipe|(quieres|te doy|te gustar[ií]a) (una|la) receta/i.test(String(lastFern.text || '').trim());
      const makeQuestion = offeredRecipe && /^\s*(yes|yeah|yep|sure|please|ok(ay)?|si|claro|dale|por favor|bueno|go ahead|do it|give me|send|show|dame|mu[eé]strame|env[ií]a)\b|^\s*sí/i.test(String(text || ''));
      const recipeInText = typeof reply === 'string' && reply.length > 180 && /ingredient(e)?s/i.test(reply) && /\n\s*(?:[-•*]|\d+[.)])\s/.test(reply);
      const itemsToAdd = Array.isArray(parsed?.add_to_shopping_list)
        ? parsed.add_to_shopping_list.map(item => String(item || '').trim()).filter(Boolean)
        : [];

      // The model sometimes sends bare names ("Baja Fish Tacos") or uses name/recipe instead of title: accept those so the cards still show.
      let options = agentOn && Array.isArray(parsed?.options)
        ? parsed.options
            .map((o) => (typeof o === 'string' ? { title: o } : o && typeof o === 'object' ? { ...o, title: o.title || o.name || o.recipe || o.dish } : null))
            .filter((o) => o && typeof o.title === 'string' && o.title.trim())
            .slice(0, 3)
        : [];
      // Sometimes the model repeats the cards from an earlier request (hot dogs) under a sentence about a new one (sausage and eggs).
      // When the sentence names dishes, keep only the cards whose title is in it; if none are, the follow-up below fetches the right ones.
      if (agentOn && options.length && /New ideas from me|From your recipes:|Ideas? nuevas? m[ií]as?|De tus recetas:/i.test(reply)) {
        const norm = (s) => plain(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
        const replyN = norm(reply);
        // A card stays when its whole title is in her sentence, or most of its words are ("Quick Tuna Salad Wrap" vs "Quick Tuna Wrap").
        // Cards left over from an old request share no words with the new sentence, so they are still dropped.
        const inReply = (title) => {
          const tn = norm(title);
          if (!tn) return false;
          if (replyN.includes(tn)) return true;
          const words = tn.split(' ').filter((w) => w.length > 3);
          if (!words.length) return false;
          return words.filter((w) => replyN.includes(w)).length >= Math.ceil(words.length * 0.6);
        };
        options = options.filter((o) => inReply(o.title));
      }
      // Sometimes the model names the dishes in her sentence but leaves "options" empty, so no cards show.
      // Ask once more, only for the cards (same context, so the day and meal are read the same way).
      if (agentOn && !silent && !options.length && (recipeInText || makeQuestion || /New ideas from me|From your recipes:|Ideas? nuevas? m[ií]as?|De tus recetas:/i.test(reply))) {
        try {
          const ctl2 = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer2 = ctl2 ? setTimeout(() => ctl2.abort(), 25000) : null;
          let r2;
          try {
            r2 = await fetch(AI_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                system,
                feature: 'recipe_search',
                messages: [
                  ...requestMessages.map(m => ({ role: m.role === 'fern' ? 'assistant' : 'user', content: m.text })),
                  { role: 'assistant', content: rawText },
                  { role: 'user', content: (recipeInText ? 'You wrote the recipe into the chat text. Put it in a card instead. ' : '') + (makeQuestion && !recipeInText ? 'They said yes to your recipe offer; give ONE recipe card for exactly the dish you were discussing, and make the reply one short sentence pointing to it. ' : '') + 'You named the dishes but left "options" empty. Reply ONLY with JSON {"reply":"<same reply>","add_to_shopping_list":[],"actions":[],"options":[...]} with one full card for EACH dish you named (title, emoji, time, description, ingredients with quantities, 4-6 instructions; saved recipes only the exact title), and day_offset and slot when the request named a day or meal.' },
                ],
                locale,
                userId: user?.id,
                token: user?.token,
              }),
              ...(ctl2 ? { signal: ctl2.signal } : {}),
            });
          } finally {
            if (timer2) clearTimeout(timer2);
          }
          if (r2 && r2.ok) {
            const d2 = await r2.json();
            const p2 = parseChatResponse(d2?.content?.[0]?.text ?? d2?.data?.content?.[0]?.text ?? '');
            if (Array.isArray(p2?.options)) {
              options = p2.options
                .map((o) => (typeof o === 'string' ? { title: o } : o && typeof o === 'object' ? { ...o, title: o.title || o.name || o.recipe || o.dish } : null))
                .filter((o) => o && typeof o.title === 'string' && o.title.trim())
                .slice(0, 3);
              // The card now holds the recipe, so the chat keeps only her opening line.
              if (recipeInText && options.length) {
                const first = String(reply).split(/\n/)[0].replace(/\*+/g, '').trim();
                reply = first || options[0].title;
              }
            }
          }
        } catch { /* no cards this time; her sentence still shows */ }
      }
      // Honesty: her sentence is written before anything runs, so it can say "moving it" when no move was sent
      // (field case 12-05, chimichurri breakfast). A move asked for with no meal action: the app works it out itself.
      // Still nothing to back a claimed change: say so instead of claiming it.
      const MEAL_ACTS = ['plan_meal', 'move_meal', 'swap_meals', 'remove_meal'];
      const claimsMealChange = /\b(mov(e|ed|ing)|swapp?(ed|ing)|switch(ed|ing)|planned|planning|removed|removing|i'?ve (put|added)|mov(í|ido|iendo|eré)|cambi(é|ado)|plane(é|ado|ada)|quit(é|ado|ada)|he (puesto|agregado|añadido))(?![\p{L}])/iu.test(String(reply || '')) && !/\?/.test(String(reply || '')); // a question ("which one should I move?") claims nothing
      if (agentOn) {
        const acts0 = Array.isArray(parsed?.actions) ? parsed.actions : [];
        if (!acts0.some((a) => MEAL_ACTS.includes(a?.type))) {
          const guess = await guessMoveFromText(text).catch(() => null);
          if (guess) { parsed.actions = [...acts0, guess]; reply = t('agent_move_doing'); }
          else if (claimsMealChange && !options.length) reply = t('agent_claim_no_action');
        }
      }
      const replyMid = `r${Date.now()}`;
      setMessages(prev => [...prev, { role: 'fern', text: reply, options, mid: replyMid }]);
      if (mode === 'voice') {
        // The audio takes a moment to arrive; until it has played, the mic stays closed (opening it early made the
        // recording go silent when playback switched the phone out of recording mode).
        heardSpeech.current = false;
        setSpeechPending(true);
        setTimeout(() => setSpeechPending(false), 25000); // safety: never leave the mic closed for good
        speakChunks(spokenSummary(reply)).then((uri) => { if (!uri) { setSpeechPending(false); runFinishAction(); } }).catch(() => { setSpeechPending(false); runFinishAction(); });
      } else if (!silent) {
        speakText(spokenSummary(reply));
      }

      if (itemsToAdd.length) {
        const { addedCount, checkedCount } = await addRecipeIngredientsToShoppingList(
          { id: 'ask-fern', title: 'Ask Fern', ingredients: itemsToAdd },
          shoppingRef.current
        );
        await pushAllFromStorage();
        await pull();
        emitAgentChange();
        if (addedCount > 0 || checkedCount > 0) {
          if (compact) { Keyboard.dismiss(); startPeek(); }
          onShowRef.current?.({ screen: 'Shopping' });
          const confirmText = t('chat_shopping_list_confirm', { items: itemsToAdd.join(', ') });
          setMessages(prev => [...prev, { role: 'fern', text: confirmText }]);
        }
      }

      if (agentOn && Array.isArray(parsed?.actions) && parsed.actions.length) {
        const done = await executeAgentActions(parsed.actions, { pushChangedFromStorage, token: user?.token, canSaveUnlimited: !isFreeRef.current, userText: text });
        // Every meal change failed but her sentence said it was done: replace that sentence so it does not stand as true.
        if (done.mealFail && !done.mealOk && claimsMealChange) {
          setMessages(prev => prev.map((m) => (m.mid === replyMid ? { ...m, text: t('agent_claim_failed') } : m)));
        }
        if (done.lines.length) {
          setMessages(prev => [...prev, { role: 'fern', text: done.lines.join('\n') }]);
          await pull();
          emitAgentChange();
        }
        if (done.watch) { if (compact) { Keyboard.dismiss(); startPeek(); } onShowRef.current?.(done.watch); }
        // Hand the "open / go / close" part to the caller once her voice has finished.
        parsed.show_recipes_for = done.showRecipesFor || parsed.show_recipes_for || '';
        parsed.go_to = done.goTo || '';
        parsed.go_store = done.goStore || '';
        parsed.open_tool = done.openTool || '';
        parsed.menu_paper = done.menuPaper || null;
        if (done.close) parsed.close_chat = true;
      }

      if (onAction) {
        const confirmText = onAction(parsed);
        if (confirmText) setMessages(prev => [...prev, { role: 'fern', text: confirmText }]);
      }
      if (onSpeechDone && (parsed?.close_chat === true || String(parsed?.show_recipes_for || '').trim() || String(parsed?.go_to || '').trim() || String(parsed?.go_store || '').trim() || String(parsed?.open_tool || '').trim() || parsed?.menu_paper)) {
        finishAction.current = parsed;
        // No voice to wait for (text mode): act right away.
        if (mode !== 'voice') { const p = finishAction.current; finishAction.current = null; onSpeechDone(p); }
      }
    } catch (e) {
      console.warn('[ChatSheetModal] Ask Fern failed:', e.message);
      setVoiceErr(`answer failed: ${String(e?.message || e).slice(0, 100)}`);
      setError(true);
    } finally {
      setThinking(false);
    }
  }, [locale, user, speakText, speakChunks, voiceOnly, pull, pushAllFromStorage, pushChangedFromStorage, t, systemPrompt, agentOn, agentExtra, onAction, onSpeechDone, mode, silent, compact, startPeek]);
  // One question at a time: Return pressed again while Fern is answering used to send a second (counted) request.
  const askingRef = useRef(false);
  const askFern = useCallback(async (text, opts) => {
    if (askingRef.current) return;
    askingRef.current = true;
    try { return await askFernInner(opts?.silent ? text : String(text || '').slice(0, 500), opts); } finally { askingRef.current = false; }
  }, [askFernInner]);

  const { isListening, start, stop } = useContinuousMic({
    locale,
    token: user?.token,
    autoSpeakReply: false, // askFern already speaks the reply itself
    onEmpty: noteEmpty,
    noSpeechMs: voiceOnly ? 9000 : 0,
    silenceMs: voiceOnly ? 800 : 1500, // voice-only: a shorter pause means "your turn" sooner
    onTranscript: (text) => {
      // Silence or background noise comes back as "." or similar: not a question, so don't send it (Fern used to answer it by repeating herself).
      if (!/[A-Za-z0-9\u00C0-\u024F]/.test(String(text || ''))) { noteEmpty(); return; }
      emptyHeard.current = 0;
      micErrCount.current = 0;
      askFern(text);
    },
    onError: (e) => {
      console.warn('[ChatSheetModal] Mic error:', e);
      if (voiceOnly) {
        // Try once more by herself, then show the problem and wait for a tap on the leaf.
        setVoiceErr(String(e || '').slice(0, 140));
        micErrCount.current += 1;
        if (micErrCount.current < 2) setTimeout(() => setRetryTick((x) => x + 1), 1500);
        else setError(true);
        return;
      }
      setError(true);
    },
  });

  // Hands-free: once Fern has finished a reply (and finished speaking it), listen for the next answer.
  // Voice-activity detection ends the recording on its own, so the conversation just flows.
  useEffect(() => {
    if (mode !== 'voice' || !visible || thinking || voiceThinking || isSpeaking || speechPending || isListening || error) return undefined;
    if (finishAction.current) return undefined; // she is about to close / open something: don't reopen the mic
    if (emptyHeard.current >= 3) return undefined; // heard nothing three times in a row: stop re-opening the mic, the person can tap it
    if (messages.length === 0 || messages[messages.length - 1].role !== 'fern') return undefined;
    const timer = setTimeout(() => { start(); }, voiceOnly ? 200 : 900);
    return () => clearTimeout(timer);
  }, [mode, visible, thinking, voiceThinking, isSpeaking, speechPending, isListening, error, messages, start, retryTick, voiceOnly]);

  // Playback of Fern's reply finished: the mic may open now.
  useEffect(() => {
    if (isSpeaking) { heardSpeech.current = true; return; }
    if (heardSpeech.current) { heardSpeech.current = false; setSpeechPending(false); runFinishAction(); }
  }, [isSpeaking]); // eslint-disable-line react-hooks/exhaustive-deps

  const micDisabled = isSpeaking && !BARGE_IN_ON_MIC_PRESS;

  const handleMicPress = useCallback(() => {
    if (isListening) {
      stop();
      return;
    }
    if (isSpeaking) {
      if (!BARGE_IN_ON_MIC_PRESS) return; // button is disabled in this mode, but guard anyway
      // Stop Fern's speech first — starting the recorder while playback is
      // still holding the audio session is what left mic taps not actually
      // interrupting speech before.
      stopSpeaking();
    }
    start();
  }, [isListening, isSpeaking, start, stop, stopSpeaking]);

  // Voice-only: load what Fern needs to know (list, week, coupon catalog) while she is still saying hello,
  // so the first answer doesn't wait for it.
  useEffect(() => {
    if (visible && agentOn) buildAgentContext().catch(() => {});
  }, [visible, agentOn]);

  // Stop listening and any playback when the sheet closes.
  useEffect(() => {
    if (!visible) {
      if (isListening) stop();
      stopSpeaking();
      // Voice-only: every open is a fresh short session (she greets again and the counters start over).
      if (voiceOnly) { setMessages((m) => (m.length ? [] : m)); setError(false); setVoiceErr(''); emptyHeard.current = 0; micErrCount.current = 0; finishAction.current = null; }
    }
  }, [visible, isListening, stop, stopSpeaking, voiceOnly]);

  // First time the sheet is opened with no conversation yet, kick things
  // off ourselves instead of leaving the person looking at an empty sheet.
  useEffect(() => {
    if (!visible || messagesRef.current.length !== 0) return;
    // The first two times the general Ask Fern opens, she introduces herself: always here, tap the leaf, what she can do.
    if (agentOn && !customAutoOpener) {
      (async () => {
        let n = 0;
        try { n = Number(await AsyncStorage.getItem(AGENT_INTRO_KEY)) || 0; } catch (e) { /* ignore */ }
        if (n < 3) {
          try { await AsyncStorage.setItem(AGENT_INTRO_KEY, String(n + 1)); } catch (e) { /* ignore */ }
          const k = n === 0 ? 'agent_intro_1' : 'agent_intro_2';  // opens 1 and 2 get the full welcome, the 3rd a short reminder
          setMessages([{ role: 'fern', text: t(`${k}_text`) }]);
          if (mode !== 'text') {
            heardSpeech.current = false;
            setSpeechPending(true);
            setTimeout(() => setSpeechPending(false), 25000);
            speakText(t(`${k}_say`)).then((uri) => { if (!uri) setSpeechPending(false); }).catch(() => setSpeechPending(false));
          }
        } else if (voiceOnly) {
          // No AI round trip: say a short line, then the mic opens by itself.
          setMessages([{ role: 'fern', text: t('voice_say_ready') }]);
          heardSpeech.current = false;
          setSpeechPending(true);
          setTimeout(() => setSpeechPending(false), 25000);
          speakText(t('voice_say_ready')).then((uri) => { if (!uri) setSpeechPending(false); }).catch(() => setSpeechPending(false));
        } else {
          // Instant hello on the phone (no AI round trip, which took 1-2 s before she said anything).
          const i = (n + new Date().getDate()) % 4 + 1;
          setMessages([{ role: 'fern', text: t(`chat_hello_${i}`) }]);
        }
      })();
      return;
    }
    askFern(autoOpenerPrompt, { silent: true });
  }, [visible, autoOpenerPrompt]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollToEnd({ animated: true });
  }, [messages, thinking]);

  const handleClose = useCallback(() => {
    if (isListening) stop();
    stopSpeaking();
    onClose();
  }, [isListening, stop, stopSpeaking, onClose]);
  // A card Fern offered ("options") was tapped: add its ingredients to the list, or save it as a recipe.
  const handleOptionAction = useCallback(async (kind, recipe, extra) => {
    const planAct = { type: 'plan_meal', day_offset: extra?.dayOffset ?? recipe.dayOffset ?? 0, slot: extra?.slot || recipe.slot || 'Dinner', title: recipe.title, emoji: recipe.emoji, sides: [] };
    const listAct = { type: 'add_recipe_to_list', title: recipe.title, ingredients: recipe.ingredients, skip: extra?.skip ? Array.from(extra.skip) : [] };
    const action = kind === 'list'
      ? listAct
      : kind === 'plan'
      ? planAct
      : { type: 'save_recipe', title: recipe.title, emoji: recipe.emoji, time: recipe.time, description: recipe.description, ingredients: recipe.ingredients, instructions: recipe.instructions, book: extra?.book || '' };
    const done = await executeAgentActions([action], { pushChangedFromStorage, token: user?.token, canSaveUnlimited: !isFreeRef.current });
    if (done.lines.length) setMessages(prev => [...prev, { role: 'fern', text: done.lines.join('\n') }]);
    await pull();
    emitAgentChange();
    // Shrink the card and jump behind it to where the change happened (Family day / Shopping / Recipes); it comes back after ~2.5 s.
    if (done.watch && !done.lines.some((l) => l.startsWith('✗'))) {
      if (compact) { Keyboard.dismiss(); startPeek(); }
      onShowRef.current?.(done.watch);
    }
    return done.lines.length > 0 && !done.lines.some((l) => l.startsWith('✗'));
  }, [pushChangedFromStorage, user, pull, compact, startPeek]);

  closeRef.current = handleClose;

  // Voice-only: no window at all. The green leaf button (App.js) shows the state by pulsing; see onPhase.
  const phase = (isListening && 'listen') || (isSpeaking || speechPending ? 'talk' : (thinking || voiceThinking ? 'think' : 'idle'));
  const onPhaseRef = useRef(onPhase);
  onPhaseRef.current = onPhase;
  useEffect(() => {
    if (!voiceOnly) return;
    // detail = the real problem if there is one, else what she heard (so you can see she understood you)
    const heard = [...messagesRef.current].reverse().find((m) => m.role === 'user')?.text || '';
    const said = [...messagesRef.current].reverse().find((m) => m.role === 'fern')?.text || '';
    let note = heard ? `“${heard.slice(0, 80)}”` : '';
    if (phase === 'think') note = `⏳ ${note}`;
    else if (phase === 'talk' && said) note = `🔊 ${said.slice(0, 90)}`;
    else if (phase === 'idle' && heard && said) note = `💬 ${said.slice(0, 90)}`;
    onPhaseRef.current?.(!visible ? 'off' : (error ? 'error' : phase), voiceErr || note);
  }, [voiceOnly, visible, phase, error, voiceErr, messages]);

  if (voiceOnly) {
    // Nothing covers the app: only the upgrade popup can appear (daily limit reached).
    return <UpgradeGateModal visible={limitGate} onClose={() => setLimitGate(false)} tier={TIERS.PRO} title={t('chat_limit_title')} desc={t('chat_limit_desc')} />;
  }

  return (
    <Modal visible={visible} animationType="slide" transparent={compact} onRequestClose={handleClose}>
      <KeyboardAvoidingView style={compact ? styles.compactBackdrop : styles.fullBackdrop} behavior={compact && Platform.OS === 'ios' ? 'padding' : undefined}>
      <KeyboardAvoidingView style={compact ? [styles.compactSheet, peek ? { height: 130, minHeight: 0 } : thinking ? { height: 180, minHeight: 0 } : kbUp ? { height: 190, minHeight: 0 } : (messages.some((m) => m.options?.length) ? { height: '66%' } : null)] : styles.container} behavior={!compact && Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.header, compact ? styles.headerCompact : null]}>
          <Text style={styles.headerTitle}>{title || `🌿 ${t('ask_fern_btn')}`}</Text>
          <TouchableOpacity onPress={handleClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Text style={styles.closeX}>✕</Text>
          </TouchableOpacity>
        </View>

        {thinking && compact ? (
          <View style={styles.thinkingBar}>
            <ActivityIndicator size="small" color={'#3F5645'} />
            <Text style={styles.thinkingText}>{t('fern_thinking')}</Text>
          </View>
        ) : null}
        <ScrollView ref={scrollRef} style={styles.messageList} contentContainerStyle={styles.messageListContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {messages.length === 0 && !thinking && !error && (
            <View style={styles.emptyState}>
              <Text style={styles.emptyEmoji}>🌿</Text>
              <Text style={styles.emptyText}>{t(emptyHintKey)}</Text>
            </View>
          )}
          {messages.map((m, i) => (
            <React.Fragment key={i}>
              <Bubble role={m.role} text={m.text} />
              {m.options?.length ? <RecipeOptionCards options={m.options} onAction={handleOptionAction} /> : null}
            </React.Fragment>
          ))}
          {thinking && (
            <View style={[styles.bubbleRow, styles.bubbleRowFern]}>
              <View style={[styles.bubble, styles.bubbleFern, shadow.card]}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <ActivityIndicator size="small" color={'#3F5645'} />
                  <Text style={[styles.thinkingText, { marginLeft: 8 }]}>{t('fern_thinking')}</Text>
                </View>
              </View>
            </View>
          )}
          {!!voiceErr && (
            <Text style={{ color: '#B3261E', fontSize: 12, marginHorizontal: 16, marginTop: 6 }}>{String(voiceErr).startsWith('answer failed') ? voiceErr.replace('answer failed', t('chat_answer_failed')) : t('voice_problem', { reason: voiceErr })}</Text>
          )}
          {error && (
            <View style={[styles.bubbleRow, styles.bubbleRowFern]}>
              <View style={[styles.bubble, styles.bubbleError]}>
                <Text style={styles.bubbleTextError}>{t('generic_error_message')}</Text>
              </View>
            </View>
          )}
        </ScrollView>

        <View style={styles.inputRow}>
          {!silent && (
          <TouchableOpacity
            style={[styles.micBtn, isListening && styles.micBtnActive, micDisabled && styles.micBtnDisabled]}
            onPress={handleMicPress}
            disabled={micDisabled}
          >
            <Text style={styles.micBtnText}>{isListening ? '⏹' : '🎙'}</Text>
          </TouchableOpacity>
          )}
          <TextInput
            testID="chat-input"
            style={styles.textInput}
            value={inputText}
            onChangeText={setInputText}
            placeholder={t('chat_input_placeholder')}
            placeholderTextColor={'#5C7262'}
            onSubmitEditing={() => askFern(inputText)}
            maxLength={500}
            returnKeyType="send"
          />
          <TouchableOpacity testID="chat-send" style={styles.sendBtn} onPress={() => askFern(inputText)} disabled={thinking}>
            <Text style={styles.sendBtnText}>➤</Text>
          </TouchableOpacity>
        </View>
        {isListening && <Text style={styles.listeningHint}>{t('mic_listening')}</Text>}
      </KeyboardAvoidingView>
      </KeyboardAvoidingView>
      <UpgradeGateModal visible={limitGate} onClose={() => setLimitGate(false)} tier={TIERS.PRO} title={t('chat_limit_title')} desc={t('chat_limit_desc')} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  thinkingBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 10, backgroundColor: '#ECF2E6', borderBottomWidth: 1, borderBottomColor: '#C8D6BE' },
  thinkingText: { fontSize: 16, fontWeight: '600', color: '#3F5645' },
  container: { flex: 1, backgroundColor: '#F7FAF3' },
  fullBackdrop: { flex: 1 },
  compactBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.12)' },
  compactSheet: { height: '40%', minHeight: 300, backgroundColor: '#F7FAF3', borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden' },
  headerCompact: { paddingTop: 16 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 60, paddingBottom: 16,
    borderBottomWidth: 1, borderBottomColor: '#C8D6BE',
  },
  headerTitle: { fontFamily: 'Playfair-Bold', fontSize: 19, color: '#2F4535' },
  closeX: { fontSize: 20, color: '#5C7262', padding: 4 },

  messageList: { flex: 1 },
  messageListContent: { padding: 16, gap: 10 },

  emptyState: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 40 },
  emptyEmoji: { fontSize: 40, marginBottom: 12 },
  emptyText: { fontSize: 14, color: '#5C7262', textAlign: 'center', lineHeight: 20 },

  bubbleRow: { flexDirection: 'row', marginBottom: 4 },
  bubbleRowUser: { justifyContent: 'flex-end' },
  bubbleRowFern: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '80%', borderRadius: radius.lg, paddingVertical: 10, paddingHorizontal: 14 },
  bubbleUser: { backgroundColor: '#3F5645' },
  bubbleFern: { backgroundColor: '#ECF2E6', borderWidth: 1, borderColor: '#C8D6BE' },
  bubbleError: { backgroundColor: '#FBEAE7', borderWidth: 1, borderColor: colors.voiceRed },
  bubbleTextUser: { color: colors.onFern, fontSize: 15, lineHeight: 21 },
  bubbleTextFern: { color: '#2F4535', fontSize: 15, lineHeight: 21 },
  bubbleTextError: { color: colors.voiceRed, fontSize: 14 },

  inputRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 16, paddingVertical: 12,
    borderTopWidth: 1, borderTopColor: '#C8D6BE',
  },
  micBtn: {
    width: 40, height: 40, borderRadius: radius.full, backgroundColor: '#ECF2E6',
    borderWidth: 1.5, borderColor: '#C8D6BE', alignItems: 'center', justifyContent: 'center',
  },
  micBtnActive: { backgroundColor: colors.voiceRed, borderColor: colors.voiceRed },
  micBtnDisabled: { opacity: 0.4 },
  micBtnText: { fontSize: 16 },
  textInput: {
    flex: 1, backgroundColor: '#ECF2E6', borderRadius: radius.full,
    borderWidth: 1, borderColor: '#C8D6BE', paddingHorizontal: 16, paddingVertical: 10,
    fontSize: 15, color: '#2F4535',
  },
  sendBtn: {
    width: 40, height: 40, borderRadius: radius.full, backgroundColor: '#4E7A54',
    alignItems: 'center', justifyContent: 'center',
  },
  sendBtnText: { color: '#fff', fontSize: 18, fontWeight: '800' },

  listeningHint: { textAlign: 'center', fontSize: 12, color: '#5C7262', paddingBottom: 10, fontStyle: 'italic' },
});

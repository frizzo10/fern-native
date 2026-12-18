import { useState, useRef, useCallback, useEffect } from 'react';
import { useAudioPlayer, AudioModule, useAudioRecorder, RecordingPresets } from 'expo-audio';
import AsyncStorage from '@react-native-async-storage/async-storage';

import * as FileSystem from 'expo-file-system/legacy';
import { registerFernAudioStop } from '../utils/fernAudioBus';
import useEntitlement from './useEntitlement';
import { TIERS } from '../constants/tiers';
import { fernVoiceFields } from '../services/voiceStyle';
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_AI = 'https://app.clickpickandcook.com/.netlify/functions/ai';
const GROQ_SPEAK = 'https://app.clickpickandcook.com/.netlify/functions/fern-speak';
const FERN_VOICE_ENABLED_KEY = 'fern_voice_enabled';

function isFernVoiceEnabledValue(raw) {
  if (raw == null) return true;
  const normalized = String(raw).trim().toLowerCase();
  return !['0', 'false', 'off', 'disabled'].includes(normalized);
}


// onEmpty: called when a recording came back with no words. noSpeechMs (0 = off): stop a recording that has heard no speech
// after this long, so a hands-free listener doesn't sit open for the full 30 s when nobody talks.
export function isJunkTranscript(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9áéíóúñü\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return true;
  if (/^(speaker|hablante|orador)( \d+)*$/.test(t)) return true;
  if (/^[\d\s]+$/.test(t)) return true;
  const words = t.split(' ');
  if (words.length >= 3 && new Set(words).size === 1) return true;
  if (/^(thanks|thank you)( so much)? for watching|^subtitles? by|^(gracias por ver|subt[ií]tulos)/.test(t)) return true;
  if (/^(you|bye|music|applause|silence|m+|h+m+|uh+|um+)$/.test(t)) return true;
  return false;
}

export function useContinuousMic({ onTranscript, onError, onEmpty, noSpeechMs = 0, silenceMs = 1500, autoSpeakReply = true, skipIfSilent = false, locale = 'en', token } = {}) {
  // Spoken replies are a Pro feature (they cost per character); Free still gets the transcript.
  const { hasAccess } = useEntitlement();
  const speakReplies = autoSpeakReply && hasAccess(TIERS.PRO);
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const activeRef = useRef(false);
  const processingRef = useRef(false);
  const [audioUri, setAudioUri] = useState(null);

  //VAD 
  const SILENCE_DB = -30;
  const SILENCE_MS = silenceMs; // how long a pause counts as "done talking"
  const MAX_RECORDING_MS = 30000;
  const vadIntervalRef = useRef(null);
  const silenceTimeoutRef = useRef(null);
  const maxRecordingTimeoutRef = useRef(null);
  const noSpeechTimeoutRef = useRef(null);
  const hasSpeechRef = useRef(false);
  const stoppedBySilenceRef = useRef(false);

  //Player
  const player = useAudioPlayer(
    audioUri ? { uri: audioUri } : null
  );

  //Recorder
  const recorder = useAudioRecorder(
    RecordingPresets.HIGH_QUALITY
  );
  const recorderRef = useRef(recorder);
  useEffect(() => {
    recorderRef.current = recorder;
  }, [recorder]);

  useEffect(() => {

    console.log("=========================This is language name ======================", { locale });

  }, []);

  const processFernReply = useCallback(async (transcript) => {
    try {
      const aiResponse = await fetch(GROQ_AI, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: transcript,
            },
          ],
          system:
            'You are Fern, a personal AI food assistant. Be brief and conversational.',
          locale,
          token,
        }),
      });

      const aiData = await aiResponse.json();
      const fernReply =
        aiData?.content?.[0]?.text ??
        aiData?.data?.content?.[0]?.text ??
        '';

      if (!fernReply) {
        console.warn('[fern] empty response');
        return;
      }

      console.log('[fern] reply:', fernReply);

      const voiceSetting = await AsyncStorage.getItem(FERN_VOICE_ENABLED_KEY);
      if (!isFernVoiceEnabledValue(voiceSetting)) {
        console.log('[fern] voice disabled, skipping speak API');
        return;
      }

      const speechResponse = await fetch(GROQ_SPEAK, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: fernReply,
          locale,
          token,
          ...(await fernVoiceFields(locale)), // the British voice, if chosen in Profile
        }),
      });
      const arrayBuffer = await speechResponse.arrayBuffer();

      const bytes = new Uint8Array(arrayBuffer);

      let binary = '';

      for (let i = 0; i < bytes.length; i++) {

        binary += String.fromCharCode(bytes[i]);

      }

      const base64 = global.btoa(binary);

      const audioPath =

        `${FileSystem.cacheDirectory}fern-${Date.now()}.mp3`;

      await FileSystem.writeAsStringAsync(

        audioPath,

        base64,

        {

          encoding: FileSystem.EncodingType.Base64,

        }

      );

      console.log('[tts] saved:', audioPath);

      setAudioUri(audioPath);

    } catch (err) {
      console.warn('[fern] error:', err);
    }
  }, [recorder, locale, token]);

  useEffect(() => {
    if (!audioUri || !player) return;

    try {
      player.seekTo(0);
      player.play();

      console.log('[tts] playing');
    } catch (e) {
      console.warn('[tts] play error', e);
    }
  }, [audioUri, player]);

  const stopPlayback = useCallback(() => {

    try {

      if (!player) return;

      player.pause();

      player.seekTo(0);

      console.log('[tts] playback stopped');

    } catch (e) {

      console.warn('[tts]', e);

    }

  }, [player]);

  useEffect(() => {
    registerFernAudioStop(stopPlayback);
    return () => registerFernAudioStop(null);
  }, [stopPlayback]);

  const sendChunk = useCallback(async (uri) => {
    if (!uri) return;

    try {
      // Was calling api.groq.com directly with an EXPO_PUBLIC_ env var as
      // the auth header. Two real problems with that: (1) EXPO_PUBLIC_*
      // vars get bundled straight into the client binary, so the Groq key
      // would be extractable by anyone who inspected the app -- API keys
      // should never live client-side; and (2) if that var was never
      // actually set for EAS builds (a real possibility given #1 is a
      // reason NOT to set it), every request here sends "Bearer undefined"
      // and Groq rejects it every time -- explaining "voice doesn't work
      // on native" while the web app's voice, which already goes through
      // this same transcribe function server-side, works fine.
      //
      // Fixed to route through the app's own transcribe function, matching
      // the pattern already used correctly elsewhere in this file (GROQ_AI,
      // GROQ_SPEAK both proxy through app.clickpickandcook.com rather than
      // calling providers directly from the client).
      const base64Audio = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      // Give up after 20 s instead of hanging silently.
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const ctlTimer = ctl ? setTimeout(() => ctl.abort(), 20000) : null;
      let response;
      try {
        response = await fetch('https://app.clickpickandcook.com/.netlify/functions/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audio: base64Audio, mimeType: 'audio/mp4' }),
          ...(ctl ? { signal: ctl.signal } : {}),
        });
      } finally {
        if (ctlTimer) clearTimeout(ctlTimer);
      }
      const data = await response.json();
      if (data?.error) {
        console.warn('[mic] transcribe error:', data.error);
        onError?.(data.error);
        return;
      }

      const rawTranscript = (data?.transcript || '').trim();
      // Whisper turns music or background noise into junk like "Speaker 1 1 1 1" or "Thanks for watching". Treat it as silence.
      const transcript = isJunkTranscript(rawTranscript) ? '' : rawTranscript;
      if (transcript) {
        onTranscript?.(transcript);

        if (speakReplies) {
          await processFernReply(transcript);
        }
      } else {
        onEmpty?.();
      }

    } catch (error) {

      console.warn('[mic] upload error:', error);
      onError?.(error?.message || String(error));

    }

  }, [onTranscript, onEmpty, speakReplies, processFernReply]);

  const start = useCallback(async () => {
    try {
      if (activeRef.current) return;

      if (AudioModule.setAudioModeAsync) {
        await AudioModule.setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
      }

      await recorder.prepareToRecordAsync({
        ...RecordingPresets.HIGH_QUALITY,
        isMeteringEnabled: true,
      });

      const permission =
        await AudioModule.requestRecordingPermissionsAsync();

      console.log('[mic] permission:', permission);

      if (!permission.granted) {
        onError?.('Microphone permission denied');
        return;
      }

      console.log(
        '[mic] AudioModule keys:',
        Object.keys(AudioModule)
      );

      // DEBUG: verify method exists
      console.log(
        '[mic] setAudioModeAsync:',
        typeof AudioModule.setAudioModeAsync
      );

      console.log('[mic] recorder prepared');

      await recorder.record();
      hasSpeechRef.current = false;

      if (noSpeechMs > 0) {
        noSpeechTimeoutRef.current = setTimeout(() => {
          noSpeechTimeoutRef.current = null;
          if (activeRef.current && !hasSpeechRef.current && !processingRef.current) {
            console.log('[vad] no speech heard, stopping');
            stop();
          }
        }, noSpeechMs);
      }

      maxRecordingTimeoutRef.current = setTimeout(() => {
        console.log('[vad] max recording reached');

        if (
          activeRef.current &&
          !processingRef.current
        ) {
          stop();
        }
      }, MAX_RECORDING_MS);

      vadIntervalRef.current = setInterval(async () => {
        try {
          if (
            !activeRef.current ||
            processingRef.current
          ) {
            return;
          }

          const status = await recorder.getStatus();

          const db = status?.metering;

          if (db == null) return;

          console.log('[vad]', db);

          // User spoke at least once
          if (db > SILENCE_DB) {
            hasSpeechRef.current = true;
          }

          // Voice detected
          if (db > SILENCE_DB) {

            if (silenceTimeoutRef.current) {
              console.log('[vad] cancel timer');

              clearTimeout(silenceTimeoutRef.current);
              silenceTimeoutRef.current = null;
            }

            return;
          }

          // Silence detected
          if (
            hasSpeechRef.current &&
            !silenceTimeoutRef.current
          ) {
            console.log('[vad] start timer');
            stoppedBySilenceRef.current = false;
            silenceTimeoutRef.current = setTimeout(() => {

              console.log('[vad] silence detected');
              stoppedBySilenceRef.current = true;
              silenceTimeoutRef.current = null;

              if (
                activeRef.current &&
                !processingRef.current
              ) {
                stop();
              }

            }, SILENCE_MS);
          }

        } catch (e) {
          console.warn('[vad]', e);
        }
      }, 100);

      console.log('[mic] recording started');

      activeRef.current = true;
      setIsListening(true);

    } catch (error) {
      console.warn('[mic] start error:', error);

      onError?.(
        error?.message ?? 'Failed to start microphone'
      );
    }
  }, [recorder, onError, noSpeechMs, SILENCE_MS]);

  useEffect(() => {
    if (!player) return;

    const sub = player.addListener(
      'playbackStatusUpdate',
      async (status) => {
        if (status.didJustFinish) {

          console.log('[tts] finished');

          if (!activeRef.current) {
            await start();
          }
        }
      }
    );

    return () => sub?.remove?.();
  }, [player, start]);

  const stop = useCallback(async () => {
    if (vadIntervalRef.current) {
      clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }

    if (silenceTimeoutRef.current) {
      clearTimeout(silenceTimeoutRef.current);
      silenceTimeoutRef.current = null;
    }

    if (maxRecordingTimeoutRef.current) {

      clearTimeout(maxRecordingTimeoutRef.current);

      maxRecordingTimeoutRef.current = null;

    }

    if (noSpeechTimeoutRef.current) {
      clearTimeout(noSpeechTimeoutRef.current);
      noSpeechTimeoutRef.current = null;
    }

    if (!activeRef.current) return;

    activeRef.current = false;
    setIsListening(false);

    processingRef.current = true;
    setIsProcessing(true);

    try {
      await recorder.stop();

      const uri = recorder.uri;

      console.log('[mic] final uri:', uri);

      // skipIfSilent: a recording that never got above the speech level is not uploaded (no transcribe call).
      if (skipIfSilent && !hasSpeechRef.current) {
        onEmpty?.();
      } else if (uri) {
        await sendChunk(uri);
      }

      if (AudioModule.setAudioModeAsync) {
        await AudioModule.setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      }
    } catch (error) {
      console.warn('[mic] stop error:', error);

      onError?.(
        error?.message ??
        'Failed to stop recording'
      );
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
    }
  }, [recorder, sendChunk, onError, onEmpty, skipIfSilent]);

  useEffect(() => {
    return () => {
      if (vadIntervalRef.current) {
        clearInterval(vadIntervalRef.current);
        vadIntervalRef.current = null;
      }
      if (silenceTimeoutRef.current) {
        clearTimeout(silenceTimeoutRef.current);
        silenceTimeoutRef.current = null;
      }
      if (maxRecordingTimeoutRef.current) {
        clearTimeout(maxRecordingTimeoutRef.current);
        maxRecordingTimeoutRef.current = null;
      }
      if (noSpeechTimeoutRef.current) {
        clearTimeout(noSpeechTimeoutRef.current);
        noSpeechTimeoutRef.current = null;
      }

      // Release the native recording session on unmount (dev reload included)
      // so a JS-context reset doesn't leave the mic session held open, which
      // blocks the next context's audio-module init and freezes the reload.
      if (activeRef.current) {
        recorderRef.current?.stop?.().catch(() => { });
        if (AudioModule.setAudioModeAsync) {
          AudioModule.setAudioModeAsync({ allowsRecording: false }).catch(() => { });
        }
      }

      activeRef.current = false;
    };
  }, []);

  return {
    isListening,
    isProcessing,
    start,
    stop,
    stopPlayback,
  };
}
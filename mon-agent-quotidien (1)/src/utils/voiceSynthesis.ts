import type { VoiceConfig } from '../types.ts';

export interface VoicePartition {
  frenchVoices: SpeechSynthesisVoice[];
  fallbackVoices: SpeechSynthesisVoice[];
}

export interface SpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}

export type VoiceEngineKind = 'local' | 'server_tts' | 'none';

export interface VoicePlaybackInfo {
  engine: VoiceEngineKind;
  voiceLabel: string;
  fallbackUsed: boolean;
  rate: number;
  pitch: number;
  updatedAt: string | null;
}

export const DEFAULT_CALM_RATE = 0.98;
export const DEFAULT_CALM_PITCH = 1.0;

const NATURAL_FRENCH_VOICE_RE =
  /\b(?:natural|neural|premium|enhanced|siri|wavenet|chirp|google\s+fran|microsoft|amelie|amélie|thomas|audrey|aurelie|aurélie|marie|denise|henri|hortense|paul|julie|celine|céline|claire|antoine|nicolas|chloe|chloé|lea|léa|vivienne|remy|rémy|alois|eloise|éloïse|charlotte|bastien|bruno)\b/i;
const ROBOTIC_VOICE_RE =
  /\b(?:espeak|eloquence|compact|festival|mbrola|pico|svox|novelty|albert|bad\s+news|boing)\b/i;

const SPEAK_AFTER_CANCEL_DELAY_MS = 45;
const CHUNK_HANDOFF_DELAY_MS = 30;
const MAX_SPEECH_CHUNK_CHARS = 175;
const SERVER_TTS_FETCH_TIMEOUT_MS = 8_500;

let activeSpeakSeq = 0;
let pendingSpeakTimer: number | null = null;
let activeTtsAbortController: AbortController | null = null;
let activeAudioElement: HTMLAudioElement | null = null;
let activeAudioObjectUrl: string | null = null;
let serverTtsAvailable = false;

const playbackInfoListeners = new Set<(info: VoicePlaybackInfo) => void>();
let lastPlaybackInfo: VoicePlaybackInfo = {
  engine: 'none',
  voiceLabel: '',
  fallbackUsed: false,
  rate: DEFAULT_CALM_RATE,
  pitch: DEFAULT_CALM_PITCH,
  updatedAt: null,
};

function emitPlaybackInfo(next: Omit<VoicePlaybackInfo, 'updatedAt'>): void {
  lastPlaybackInfo = {
    ...next,
    updatedAt: new Date().toISOString(),
  };
  playbackInfoListeners.forEach((listener) => {
    try {
      listener(lastPlaybackInfo);
    } catch {
      // Ignore listener errors
    }
  });
}

export function getLastVoicePlaybackInfo(): VoicePlaybackInfo {
  return lastPlaybackInfo;
}

export function subscribeToVoicePlaybackInfo(
  listener: (info: VoicePlaybackInfo) => void
): () => void {
  playbackInfoListeners.add(listener);
  return () => {
    playbackInfoListeners.delete(listener);
  };
}

export function setServerTtsAvailable(available: boolean): void {
  serverTtsAvailable = Boolean(available);
}

export function isServerTtsAvailable(): boolean {
  return serverTtsAvailable;
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function clampVoiceParam(
  value: number,
  fallback = DEFAULT_CALM_RATE
): number {
  if (!Number.isFinite(value)) return fallback;
  return Number(Math.min(1.3, Math.max(0.7, value)).toFixed(2));
}

export function isFrenchVoice(voice: SpeechSynthesisVoice): boolean {
  return /^fr(?:[-_]|$)/i.test((voice.lang || '').trim());
}

/**
 * Strips markdown, URLs, HTML tags, emojis and noisy symbols so TTS reads
 * natural French sentences without crackling or abrupt cuts.
 */
export function cleanTextForSpeech(rawText: string): string {
  if (!rawText) return '';

  let text = rawText;

  // Remove fenced code blocks (avoid reading raw code syntax)
  text = text.replace(/```[\s\S]*?```/g, ' ');

  // Keep markdown link labels, drop target URLs
  text = text.replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:|tel:)[^)]+\)/gi, '$1');

  // Remove bare URLs
  text = text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ');

  // Remove HTML tags if any leaked into text
  text = text.replace(/<[^>]+>/g, ' ');

  // Strip emojis, pictographs, variation selectors, ZWJ and keycaps
  text = text.replace(
    /[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D\u20E3]/gu,
    ''
  );

  // Convert line-leading bullets / numbered lists into smooth spoken pauses
  text = text.replace(/^[ \t]*(?:[-*•▪▸►◦‣–—]+|\d+[.)])[ \t]+/gm, ', ');

  // Replace line breaks with gentle pauses when not already punctuated
  text = text.replace(/([.!?…:;])[ \t]*\r?\n+/g, '$1 ');
  text = text.replace(/\r?\n+/g, '. ');

  // Strip markdown emphasis / structure characters
  text = text.replace(/[`*_#~|\\^<>[\]{}]/g, ' ');

  // Normalize dashes, ellipses and typographic punctuation into natural pauses
  text = text.replace(/…+/g, '. ');
  text = text.replace(/\s+[—–-]+\s+/g, ', ');
  text = text.replace(/[·•▪▸►◦‣]/g, ', ');
  text = text.replace(/["«»“”]/g, ' ');
  text = text.replace(/’/g, "'");

  // Collapse repeated punctuation and spacing
  text = text.replace(/([!?]){2,}/g, '$1');
  text = text.replace(/\.{2,}/g, '.');
  text = text.replace(/([.!?])\s*,+\s*/g, '$1 ');
  text = text.replace(/,\s*([.!?])/g, '$1');
  text = text.replace(/,\s*,+/g, ', ');
  text = text.replace(/\s+([,.;:!?])/g, '$1');
  text = text.replace(/([,.;:!?])([^\s\d])/g, '$1 $2');
  text = text.replace(/^[,\s.;:–—-]+/, '');
  text = text.replace(/[,\s–—-]+$/, '');
  text = text.replace(/\s{2,}/g, ' ').trim();

  return text;
}

/**
 * Splits cleaned text on natural punctuation boundaries so mobile browsers
 * read smoothly without mid-sentence stutters or length cutoffs.
 */
export function splitTextIntoSpeechChunks(
  cleanText: string,
  maxLen = MAX_SPEECH_CHUNK_CHARS
): string[] {
  const trimmed = cleanText.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxLen) return [trimmed];

  // Primary split: sentence-ending punctuation keeping punctuation attached
  const sentenceParts = trimmed
    .split(/(?<=[.!?;:])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];

  const pushOrSplitByClause = (segment: string) => {
    if (segment.length <= maxLen) {
      chunks.push(segment);
      return;
    }
    const clauseParts = segment
      .split(/(?<=,)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let current = '';
    for (const part of clauseParts) {
      if (!current) {
        if (part.length <= maxLen) {
          current = part;
        } else {
          // Last-resort split on whitespace for unpunctuated long runs
          const words = part.split(/\s+/);
          for (const word of words) {
            if (!current) {
              current = word;
            } else if (`${current} ${word}`.length <= maxLen) {
              current = `${current} ${word}`;
            } else {
              chunks.push(current);
              current = word;
            }
          }
        }
      } else if (`${current} ${part}`.length <= maxLen) {
        current = `${current} ${part}`;
      } else {
        chunks.push(current);
        current = part;
      }
    }
    if (current) {
      chunks.push(current);
    }
  };

  let buffer = '';
  for (const sentence of sentenceParts) {
    if (sentence.length > maxLen) {
      if (buffer) {
        chunks.push(buffer);
        buffer = '';
      }
      pushOrSplitByClause(sentence);
    } else if (!buffer) {
      buffer = sentence;
    } else if (`${buffer} ${sentence}`.length <= maxLen) {
      buffer = `${buffer} ${sentence}`;
    } else {
      chunks.push(buffer);
      buffer = sentence;
    }
  }
  if (buffer) {
    chunks.push(buffer);
  }

  return chunks;
}

export function getVoicesSnapshot(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  try {
    return window.speechSynthesis.getVoices() || [];
  } catch {
    return [];
  }
}

export function subscribeToVoicesChanged(onChange: () => void): () => void {
  if (!isSpeechSynthesisSupported()) {
    return () => {};
  }
  const synth = window.speechSynthesis;
  const handler = () => {
    onChange();
  };

  if (typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', handler);
    return () => {
      synth.removeEventListener('voiceschanged', handler);
    };
  }

  const prevHandler = synth.onvoiceschanged;
  synth.onvoiceschanged = handler;
  return () => {
    if (synth.onvoiceschanged === handler) {
      synth.onvoiceschanged = prevHandler ?? null;
    }
  };
}

function frenchLocaleRank(langRaw: string): number {
  const lang = (langRaw || '').trim().toLowerCase();
  if (/^fr[-_]fr$/.test(lang)) return 0;
  if (/^fr[-_]ca$/.test(lang)) return 1;
  if (/^fr[-_](?:be|ch)$/.test(lang)) return 2;
  if (/^fr/.test(lang)) return 3;
  return 4;
}

function voiceQualityRank(voice: SpeechSynthesisVoice): number {
  const label = `${voice.name || ''} ${voice.voiceURI || ''}`;
  if (ROBOTIC_VOICE_RE.test(label)) return 3;
  if (NATURAL_FRENCH_VOICE_RE.test(label)) return 0;
  if (voice.localService) return 1;
  return 2;
}

function compareVoices(a: SpeechSynthesisVoice, b: SpeechSynthesisVoice): number {
  const aQuality = voiceQualityRank(a);
  const bQuality = voiceQualityRank(b);
  // Strongly avoid known robotic voices when a better French voice exists
  const aRobotic = aQuality === 3 ? 1 : 0;
  const bRobotic = bQuality === 3 ? 1 : 0;
  if (aRobotic !== bRobotic) return aRobotic - bRobotic;

  const aLocale = frenchLocaleRank(a.lang);
  const bLocale = frenchLocaleRank(b.lang);
  if (aLocale !== bLocale) return aLocale - bLocale;

  if (aQuality !== bQuality) return aQuality - bQuality;

  const aLocal = a.localService ? 0 : 1;
  const bLocal = b.localService ? 0 : 1;
  if (aLocal !== bLocal) return aLocal - bLocal;

  return a.name.localeCompare(b.name, 'fr');
}

export function partitionVoices(
  voices: SpeechSynthesisVoice[]
): VoicePartition {
  const frenchVoices = voices.filter(isFrenchVoice).sort(compareVoices);
  const fallbackVoices = voices
    .filter((v) => !isFrenchVoice(v))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return { frenchVoices, fallbackVoices };
}

export function resolveVoiceForConfig(
  voices: SpeechSynthesisVoice[],
  config: VoiceConfig
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  if (config.voiceURI) {
    const exactMatch = voices.find((v) => v.voiceURI === config.voiceURI);
    if (exactMatch) return exactMatch;
  }

  const { frenchVoices } = partitionVoices(voices);
  if (frenchVoices.length > 0) {
    return frenchVoices[0];
  }

  return voices.find((v) => v.default && isFrenchVoice(v)) ?? null;
}

function clearPendingSpeakTimer(): void {
  if (pendingSpeakTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
}

function cleanupServerAudioPlayback(): void {
  if (activeTtsAbortController) {
    activeTtsAbortController.abort();
    activeTtsAbortController = null;
  }
  if (activeAudioElement) {
    try {
      activeAudioElement.pause();
      activeAudioElement.src = '';
    } catch {
      // Ignore audio pause errors
    }
    activeAudioElement = null;
  }
  if (activeAudioObjectUrl) {
    try {
      URL.revokeObjectURL(activeAudioObjectUrl);
    } catch {
      // Ignore URL revoke errors
    }
    activeAudioObjectUrl = null;
  }
}

export function stopSpeechSynthesis(): void {
  activeSpeakSeq += 1;
  clearPendingSpeakTimer();
  cleanupServerAudioPlayback();

  if (!isSpeechSynthesisSupported()) return;
  try {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending || synth.paused) {
      synth.cancel();
    }
  } catch {
    // Ignore cancel errors in restricted environments
  }
}

function speakChunksLocally(
  cleanText: string,
  config: VoiceConfig,
  seq: number,
  fallbackUsed: boolean,
  callbacks?: SpeakCallbacks
): boolean {
  if (!isSpeechSynthesisSupported()) {
    if (seq === activeSpeakSeq) {
      callbacks?.onError?.();
    }
    return false;
  }

  const synth = window.speechSynthesis;
  const chunks = splitTextIntoSpeechChunks(cleanText);
  if (chunks.length === 0) {
    if (seq === activeSpeakSeq) {
      callbacks?.onEnd?.();
    }
    return false;
  }

  const rate = clampVoiceParam(config.rate, DEFAULT_CALM_RATE);
  const pitch = clampVoiceParam(config.pitch, DEFAULT_CALM_PITCH);

  const playChunkAt = (chunkIndex: number, startNotified: boolean) => {
    if (seq !== activeSpeakSeq) return;
    if (chunkIndex >= chunks.length) {
      callbacks?.onEnd?.();
      return;
    }

    try {
      const voices = getVoicesSnapshot();
      const matchedVoice = resolveVoiceForConfig(voices, config);

      if (voices.length > 0 && !matchedVoice) {
        const anyDefault = voices.find((v) => v.default) ?? null;
        if (!anyDefault) {
          callbacks?.onError?.();
          return;
        }
      }

      const chosenVoice =
        matchedVoice ??
        voices.find((v) => v.default) ??
        voices[0] ??
        null;

      if (chunkIndex === 0) {
        emitPlaybackInfo({
          engine: 'local',
          voiceLabel: chosenVoice
            ? `${chosenVoice.name} (${chosenVoice.lang || 'fr-FR'})`
            : 'Voix système fr-FR',
          fallbackUsed,
          rate,
          pitch,
        });
      }

      const utterance = new SpeechSynthesisUtterance(chunks[chunkIndex]);
      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = isFrenchVoice(chosenVoice)
          ? chosenVoice.lang || 'fr-FR'
          : 'fr-FR';
      } else {
        utterance.lang = 'fr-FR';
      }

      utterance.rate = rate;
      utterance.pitch = pitch;

      utterance.onstart = () => {
        if (seq !== activeSpeakSeq) return;
        if (!startNotified) {
          callbacks?.onStart?.();
        }
      };

      utterance.onend = () => {
        if (seq !== activeSpeakSeq) return;
        const nextIndex = chunkIndex + 1;
        if (nextIndex >= chunks.length) {
          callbacks?.onEnd?.();
          return;
        }
        // Tiny pause between sentence chunks prevents clipped tails on Safari/Android
        pendingSpeakTimer = window.setTimeout(() => {
          pendingSpeakTimer = null;
          playChunkAt(nextIndex, true);
        }, CHUNK_HANDOFF_DELAY_MS);
      };

      utterance.onerror = (event) => {
        if (seq !== activeSpeakSeq) return;
        const code = (event as SpeechSynthesisErrorEvent | undefined)?.error;
        if (code === 'canceled' || code === 'interrupted') {
          callbacks?.onEnd?.();
          return;
        }
        callbacks?.onError?.();
      };

      if (synth.paused) {
        synth.resume();
      }
      synth.speak(utterance);
    } catch {
      if (seq === activeSpeakSeq) {
        callbacks?.onError?.();
      }
    }
  };

  playChunkAt(0, false);
  return true;
}

function base64ToAudioBlob(base64: string, mimeType: string): Blob {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function trySpeakViaServerTts(
  cleanText: string,
  config: VoiceConfig,
  seq: number,
  callbacks?: SpeakCallbacks
): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof fetch !== 'function' ||
    typeof Audio === 'undefined' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return false;
  }

  const controller = new AbortController();
  activeTtsAbortController = controller;
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    SERVER_TTS_FETCH_TIMEOUT_MS
  );

  try {
    const res = await fetch('/api/agent/tts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        text: cleanText.slice(0, 800),
      }),
      signal: controller.signal,
    });

    window.clearTimeout(timeoutId);
    if (activeTtsAbortController === controller) {
      activeTtsAbortController = null;
    }
    if (seq !== activeSpeakSeq) return true;
    if (!res.ok) return false;

    const data = (await res.json()) as {
      available?: boolean;
      audioBase64?: string;
      mimeType?: string;
      model?: string;
      voice?: string;
    };

    if (!data.available || !data.audioBase64) {
      return false;
    }

    const blob = base64ToAudioBlob(
      data.audioBase64,
      data.mimeType || 'audio/wav'
    );
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
    activeAudioObjectUrl = objectUrl;
    activeAudioElement = audio;

    const rate = clampVoiceParam(config.rate, DEFAULT_CALM_RATE);
    const pitch = clampVoiceParam(config.pitch, DEFAULT_CALM_PITCH);
    audio.playbackRate = Math.min(1.25, Math.max(0.8, rate));

    emitPlaybackInfo({
      engine: 'server_tts',
      voiceLabel: `${data.model || 'gemini-3.8-flash-lite-tts'} · ${data.voice || 'Charon'}`,
      fallbackUsed: false,
      rate,
      pitch,
    });

    audio.onplay = () => {
      if (seq !== activeSpeakSeq) return;
      callbacks?.onStart?.();
    };
    audio.onended = () => {
      if (activeAudioElement === audio) {
        cleanupServerAudioPlayback();
      }
      if (seq !== activeSpeakSeq) return;
      callbacks?.onEnd?.();
    };
    audio.onerror = () => {
      if (activeAudioElement === audio) {
        cleanupServerAudioPlayback();
      }
      if (seq !== activeSpeakSeq) return;
      // Silent fallback to local system voice
      speakChunksLocally(cleanText, config, seq, true, callbacks);
    };

    await audio.play();
    return true;
  } catch {
    window.clearTimeout(timeoutId);
    if (activeTtsAbortController === controller) {
      activeTtsAbortController = null;
    }
    return false;
  }
}

export function speakWithVoiceConfig(
  rawText: string,
  config: VoiceConfig,
  callbacks?: SpeakCallbacks
): boolean {
  const cleanText = cleanTextForSpeech(rawText);
  if (!cleanText) {
    stopSpeechSynthesis();
    callbacks?.onEnd?.();
    return false;
  }

  const canTryServerTts = Boolean(
    config.preferServerTts && serverTtsAvailable
  );

  if (!canTryServerTts && !isSpeechSynthesisSupported()) {
    callbacks?.onError?.();
    return false;
  }

  const seq = activeSpeakSeq + 1;
  activeSpeakSeq = seq;
  clearPendingSpeakTimer();
  cleanupServerAudioPlayback();

  let hadActiveLocalPlayback = false;
  if (isSpeechSynthesisSupported()) {
    try {
      const synth = window.speechSynthesis;
      hadActiveLocalPlayback = Boolean(
        synth.speaking || synth.pending || synth.paused
      );
      if (hadActiveLocalPlayback) {
        synth.cancel();
      }
    } catch {
      // Ignore cancel errors before starting the new playback
    }
  }

  if (canTryServerTts) {
    void (async () => {
      const startedServerAudio = await trySpeakViaServerTts(
        cleanText,
        config,
        seq,
        callbacks
      );
      if (seq !== activeSpeakSeq || startedServerAudio) return;
      // Automatic silent fallback to clean chunked local voice
      speakChunksLocally(cleanText, config, seq, true, callbacks);
    })();
    return true;
  }

  const startLocal = () => {
    if (seq !== activeSpeakSeq) return;
    speakChunksLocally(cleanText, config, seq, false, callbacks);
  };

  if (hadActiveLocalPlayback && typeof window !== 'undefined') {
    // Brief gap after cancel() avoids dropped or garbled starts on iOS Safari / Android Chrome
    pendingSpeakTimer = window.setTimeout(() => {
      pendingSpeakTimer = null;
      startLocal();
    }, SPEAK_AFTER_CANCEL_DELAY_MS);
  } else {
    startLocal();
  }

  return true;
}

import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const SERVER_FAST_TIMEOUT_MS = 22_000;
const SERVER_DETAILED_TIMEOUT_MS = 22_000;
const WEB_SEARCH_TIMEOUT_MS = 20_000;
const SERVER_TTS_TIMEOUT_MS = 15_000;
const WEB_SEARCH_ENABLED = process.env.ENABLE_WEB_SEARCH === 'true';
const SERVER_TTS_ENABLED = process.env.ENABLE_SERVER_TTS === 'true';
const ALLOWED_TTS_VOICES = new Set(['Charon', 'Puck', 'Kore', 'Fenrir', 'Zephyr']);

// Audio TTS requires v1beta (@google/genai >= 2.31.0 / 3.0+ defaults to v1).
const audioAi = process.env.GEMINI_API_KEY?.trim()
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY.trim(),
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function sanitizeDiagnosticText(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[redacted]')
    .replace(/sk-[0-9A-Za-z\-_]{10,}/g, '[redacted]')
    .replace(/Bearer\s+[0-9A-Za-z.\-_]+/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

class ServerTimeoutError extends Error {
  readonly code = 'SERVER_TIMEOUT';
  readonly status = 504;
  constructor(timeoutMs: number, model: string) {
    super(`Timeout serveur après ${Math.round(timeoutMs / 1000)} s (${model})`);
    this.name = 'ServerTimeoutError';
  }
}

async function withServerTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  model: string
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new ServerTimeoutError(timeoutMs, model));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}

function buildStructuredGeminiError(
  err: unknown,
  meta: { route: string; model: string; durationMs: number }
): {
  status: number;
  error: string;
  causeLabel: string;
  technicalDetails: string;
} {
  const errObj = err as { status?: unknown; code?: unknown; message?: unknown } | null;
  const rawStatus =
    typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600
      ? errObj.status
      : 500;
  const rawCode =
    typeof errObj?.code === 'string' || typeof errObj?.code === 'number'
      ? String(errObj.code)
      : err instanceof Error && err.name && err.name !== 'Error'
        ? err.name
        : undefined;
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : 'Erreur inconnue';
  const safeMsg = sanitizeDiagnosticText(rawMsg);

  let status = rawStatus;
  let causeLabel = 'Cause quota/API';
  let error = 'Service IA momentanément indisponible.';

  if (err instanceof ServerTimeoutError || rawCode === 'SERVER_TIMEOUT') {
    status = 504;
    causeLabel = 'Cause réseau';
    error = `Délai serveur dépassé (${Math.round(meta.durationMs / 1000)} s). Le modèle n’a pas répondu à temps.`;
  } else if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|network/i.test(safeMsg)) {
    status = 502;
    causeLabel = 'Cause réseau';
    error = 'Impossible de joindre le service IA depuis le serveur.';
  } else if (rawStatus === 404 || /NOT_FOUND|not found|model.*does not exist/i.test(safeMsg)) {
    status = 404;
    causeLabel = 'Cause modèle/API';
    error = `Modèle IA introuvable (${meta.model}). Vérifiez la configuration serveur.`;
  } else if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED|invalid api key/i.test(safeMsg)
  ) {
    status = rawStatus === 403 ? 403 : 401;
    causeLabel = 'Cause clé API';
    error = 'Clé API Gemini invalide ou refusée (vérifiez Settings > Secrets).';
  } else if (rawStatus === 400) {
    status = 400;
    causeLabel = 'Cause quota/API';
    error = 'Requête IA rejetée par l’API (paramètre ou format non accepté).';
  } else if (rawStatus === 429 || /RESOURCE_EXHAUSTED|quota/i.test(safeMsg)) {
    status = 429;
    causeLabel = 'Cause quota/API';
    error = 'Limite de requêtes atteinte. Réessayez dans un instant.';
  }

  const technicalParts = [
    `route=${meta.route}`,
    `HTTP ${status}`,
    `modèle=${meta.model}`,
    rawCode ? `code=${rawCode}` : null,
    `${meta.durationMs} ms`,
    safeMsg || null,
  ].filter(Boolean);
  const technicalDetails = technicalParts.join(' · ');

  console.error('[Adrien AI]', {
    route: meta.route,
    model: meta.model,
    status,
    code: rawCode ?? null,
    durationMs: meta.durationMs,
    detail: safeMsg,
  });

  return { status, error, causeLabel, technicalDetails };
}

const VALID_ACTION_TYPES = new Set([
  'message',
  'whatsapp',
  'appel',
  'rappel',
  'ouvrir_appli',
  'identifier',
  'note',
]);

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const VALID_MODES = new Set(['accueil', 'bulle', 'scan', 'chat']);

const DEFAULT_IMAGE_FOLLOW_UPS = [
  'Identifier',
  'Traduire',
  'Résumer',
  'Expliquer',
];

const GENERIC_SCAN_ONLY_REGEX =
  /^(?:adrien\s*[,:]?\s*)?(?:scan(?:ner?|s|ne|nez)?|[eé]crans?|scanne(?:r)?(?:\s+(?:mon|l['’]))?\s*[eé]cran|lis(?:\s+ce\s+qui\s+est)?\s+[àa]\s+l['’]?[eé]cran|lire\s+l['’]?[eé]cran|analyse(?:r)?\s+(?:mon|cet|l['’])\s*[eé]cran|capture\s+envoy[eé]e|identifie(?:r)?\s+(?:ce\s+qui\s+est\s+[àa]\s+)?l['’]?[eé]cran)[.!?]*$/i;

const ACTION_INTENT_HINT_REGEX =
  /\b(?:whatsapp|ouates?\s*ap+|sms|essemesse|appel(?:le|er)?|t[eé]l[eé]phon(?:e|er)|message|envoie|envoyer|[eé]cris|[eé]crire|rappel(?:le|er)?|ouvre|ouvrir|lance|lancer|identifie|quel(?:le)?\s+est\s+(?:ce\s+film|cette\s+s[eé]rie|cette\s+chanson|cette\s+musique)|trouve\s+le\s+titre)\b/i;

const DETAILED_REQUEST_REGEX =
  /\b(?:en\s+d[eé]tail|d[eé]taille[rz]?|approfondis?|plus\s+d['’]explications?|[eé]tape\s+par\s+[eé]tape|explique(?:\s+moi)?\s+bien|fais\s+un\s+cours|structur[eé]e?|compar(?:e|atif|aison)\s+d[eé]taill[eé]e?|exemples?\s+concrets?)\b/i;

function resolveDetailLevel(
  rawDetail: unknown,
  message: string
): 'concise' | 'detailed' {
  if (rawDetail === 'detailed') return 'detailed';
  if (rawDetail === 'concise') return 'concise';
  return DETAILED_REQUEST_REGEX.test(message) ? 'detailed' : 'concise';
}

interface InterpretRequestBody {
  message?: unknown;
  localTime?: unknown;
  savedContacts?: unknown;
  activeMode?: unknown;
  detailLevel?: unknown;
  recentMemory?: unknown;
  hasUserQuestion?: unknown;
  imageBase64?: unknown;
  imageMimeType?: unknown;
}

interface ParsedAgentResult {
  reply: string;
  detailLevel?: 'concise' | 'detailed';
  actionType:
    | 'message'
    | 'whatsapp'
    | 'appel'
    | 'rappel'
    | 'ouvrir_appli'
    | 'identifier'
    | 'note';
  needsClarification: boolean;
  isGeneralAnswer: boolean;
  suggestedFollowUps?: string[];
  title: string;
  recipient?: string;
  phone?: string;
  messageBody?: string;
  reminderText?: string;
  reminderTime?: string;
  appName?: string;
  appUrl?: string;
  identifiedTitle?: string;
  mediaKind?: string;
  summary?: string;
  searchQuery?: string;
}

function normalizeRecentMemory(
  rawMemory: unknown,
  fallbackMode: string
): Array<{ role: 'user' | 'assistant'; text: string; mode: string }> {
  if (!Array.isArray(rawMemory)) return [];
  return rawMemory
    .filter(
      (m): m is { role: 'user' | 'assistant'; text: string; mode?: string } =>
        Boolean(m) &&
        ((m as { role?: unknown }).role === 'user' ||
          (m as { role?: unknown }).role === 'assistant') &&
        typeof (m as { text?: unknown }).text === 'string' &&
        Boolean((m as { text: string }).text.trim())
    )
    .slice(-10)
    .map((m) => ({
      role: m.role,
      text: m.text.trim().slice(0, 200),
      mode:
        typeof m.mode === 'string' && VALID_MODES.has(m.mode)
          ? m.mode
          : fallbackMode,
    }));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/agent/health', (_req, res) => {
    const hasApiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      ok: true,
      hasApiKey,
      model: DEFAULT_MODEL,
      webSearchEnabled: WEB_SEARCH_ENABLED && hasApiKey,
      ttsEnabled: SERVER_TTS_ENABLED && hasApiKey && Boolean(audioAi),
      ttsModel: TTS_MODEL,
      mode: isProduction ? 'production' : 'development',
    });
  });

  app.post('/api/agent/tts', async (req, res) => {
    const body = (req.body ?? {}) as { text?: unknown; voice?: unknown };
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    const requestedVoice =
      typeof body.voice === 'string' && ALLOWED_TTS_VOICES.has(body.voice.trim())
        ? body.voice.trim()
        : 'Charon';

    if (!rawText) {
      res.status(400).json({ available: false, reason: 'empty_text' });
      return;
    }

    const cleanText = rawText.replace(/\s+/g, ' ').slice(0, 800);

    // Optional server TTS: disabled cleanly unless ENABLE_SERVER_TTS=true and key configured.
    if (!SERVER_TTS_ENABLED || !audioAi) {
      res.json({ available: false, reason: 'disabled' });
      return;
    }

    const startedAt = Date.now();
    try {
      const interaction = await withServerTimeout(
        audioAi.interactions.create({
          model: TTS_MODEL,
          input: [
            {
              type: 'text',
              text: cleanText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style:
                    'Calm, warm, natural French assistant voice, clear diction, smooth moderate pace.',
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                language: 'fr-FR',
                voice: requestedVoice,
              },
            ],
          },
          store: false,
        }),
        SERVER_TTS_TIMEOUT_MS,
        TTS_MODEL
      );

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.json({ available: false, reason: 'empty_audio' });
        return;
      }

      res.json({
        available: true,
        audioBase64: audio.data,
        mimeType: 'audio/wav',
        model: TTS_MODEL,
        voice: requestedVoice,
      });
    } catch (err: unknown) {
      const formatted = buildStructuredGeminiError(err, {
        route: '/api/agent/tts',
        model: TTS_MODEL,
        durationMs: Date.now() - startedAt,
      });
      res.json({
        available: false,
        reason:
          formatted.status === 429
            ? 'quota'
            : formatted.status === 504
              ? 'timeout'
              : 'unavailable',
      });
    }
  });

  app.post('/api/agent/search', async (req, res) => {
    const rawQuery =
      typeof (req.body as { query?: unknown })?.query === 'string'
        ? (req.body as { query: string }).query.trim()
        : '';

    if (!rawQuery) {
      res.status(400).json({
        available: false,
        message: 'Veuillez préciser votre recherche web.',
      });
      return;
    }

    if (rawQuery.length > 300) {
      res.status(400).json({
        available: false,
        message: 'La recherche web est trop longue (300 caractères max).',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!WEB_SEARCH_ENABLED || !ai) {
      res.json({
        available: false,
        message:
          'La recherche web n’est pas disponible sur ce serveur pour le moment.',
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const interaction = await withServerTimeout(
        ai.interactions.create({
          model: DEFAULT_MODEL,
          input: rawQuery,
          system_instruction:
            'Réponds en français de façon courte et factuelle (2 à 3 phrases max) en citant les sources web.',
          tools: [{ type: 'google_search' }],
          store: false,
        }),
        WEB_SEARCH_TIMEOUT_MS,
        DEFAULT_MODEL
      );

      const seen = new Set<string>();
      const sources: Array<{ url: string; title?: string }> = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (
                  ann.type === 'url_citation' &&
                  typeof ann.url === 'string' &&
                  isSafeHttpUrl(ann.url) &&
                  !seen.has(ann.url)
                ) {
                  seen.add(ann.url);
                  sources.push({
                    url: ann.url,
                    title: typeof ann.title === 'string' ? ann.title.trim() : undefined,
                  });
                }
              }
            }
          }
        }
      }

      const answer = interaction.output_text?.trim();
      if (!answer) {
        res.json({
          available: false,
          message:
            'La recherche web n’a renvoyé aucun résultat exploitable pour le moment.',
        });
        return;
      }

      res.json({
        available: true,
        answer,
        sources: sources.slice(0, 5),
      });
    } catch (err: unknown) {
      const formatted = buildStructuredGeminiError(err, {
        route: '/api/agent/search',
        model: DEFAULT_MODEL,
        durationMs: Date.now() - startedAt,
      });
      res.json({
        available: false,
        message: 'La recherche web est temporairement indisponible.',
        technicalDetails: formatted.technicalDetails,
      });
    }
  });

  app.post('/api/agent/stream', async (req, res) => {
    const body = (req.body ?? {}) as InterpretRequestBody;
    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';

    if (!rawMessage) {
      res.status(400).json({ error: 'Veuillez saisir une demande.' });
      return;
    }

    if (rawMessage.length > 1200) {
      res.status(400).json({ error: 'La demande est trop longue (1200 caractères max).' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      const technicalDetails = `route=/api/agent/stream · HTTP 500 · code=MISSING_API_KEY · modèle=${DEFAULT_MODEL}`;
      console.error('[Adrien AI]', {
        route: '/api/agent/stream',
        model: DEFAULT_MODEL,
        status: 500,
        code: 'MISSING_API_KEY',
      });
      res.status(500).json({
        error: 'Clé API absente : configurez GEMINI_API_KEY dans Settings > Secrets.',
        causeLabel: 'Cause clé API',
        technicalDetails,
      });
      return;
    }

    const localTime =
      typeof body.localTime === 'string' && body.localTime.trim()
        ? body.localTime.trim()
        : new Date().toISOString();

    const activeMode =
      typeof body.activeMode === 'string' && VALID_MODES.has(body.activeMode.trim())
        ? body.activeMode.trim()
        : 'chat';

    const detailLevel =
      activeMode === 'bulle'
        ? body.detailLevel === 'detailed'
          ? 'detailed'
          : 'concise'
        : resolveDetailLevel(body.detailLevel, rawMessage);

    const recentMemory = normalizeRecentMemory(body.recentMemory, activeMode);
    const memoryHint =
      recentMemory.length > 0
        ? [
            'Contexte récent (5 derniers échanges max) :',
            ...recentMemory.map(
              (m) => `- ${m.role === 'user' ? 'Utilisateur' : 'Adrien'} : ${m.text}`
            ),
          ].join('\n')
        : '';

    const systemInstruction = [
      'Tu es "Adrien", un assistant personnel français cultivé, chaleureux, naturel, rapide et fiable.',
      'Domaines maîtrisés : culture générale, histoire, géographie, sciences, mathématiques, langues et traductions, informatique et explications claires.',
      detailLevel === 'detailed'
        ? 'Mode approfondi : donne une explication claire et structurée en français (1 phrase de résumé, 2 à 4 points clés concis précédés de "• ", puis un exemple concret court). Reste lisible sur mobile, sans tableaux markdown ni titres #.'
        : activeMode === 'bulle'
          ? 'Mode bulle overlay (au-dessus des autres applis) : réponds directement et brièvement en 1 à 2 phrases courtes (max ~35 mots).'
          : 'Mode concis par défaut : réponds en français clair, précis et naturel en 1 à 3 phrases courtes maximum.',
      'Varie tes formulations naturellement pour éviter les réponses robotiques répétitives.',
      'Comprends les suites de conversation (« ajoute que… », « change l’heure en… », « et pour demain ? », « approfondis ») en t’appuyant sur les 5 derniers échanges.',
      'Comprends les fautes de dictée vocale ou homophones.',
      'Exactitude et sincérité : réponds de façon directe, sobre et honnête. Si tu ne sais pas, si une permission manque ou si une limite s’applique, dis-le en une phrase simple sans excuse robotique à rallonge.',
      'Adapte brièvement ta longueur au rythme : très court pour une commande ou en mode bulle, plus développé uniquement sur demande.',
      'Si la demande nécessite le contexte de l’écran ou une action dans une autre application, propose brièvement d’ouvrir l’application concernée ou le panneau complet Adrien.',
      'N’ajoute jamais de JSON ni de balises de code inutiles : donne directement ta réponse.',
      `Heure locale : ${localTime}.`,
      memoryHint,
    ]
      .filter(Boolean)
      .join('\n');

    const serverTimeoutMs =
      detailLevel === 'detailed'
        ? SERVER_DETAILED_TIMEOUT_MS
        : SERVER_FAST_TIMEOUT_MS;
    const startedAt = Date.now();
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    // Open Gemini stream BEFORE sending SSE 200 headers so missing-key / 404 / 429 / timeout
    // return an exact HTTP error status + JSON diagnostic payload immediately.
    let stream: AsyncIterable<{
      event_type?: string;
      delta?: { type?: string; text?: string };
    }>;
    try {
      stream = await withServerTimeout(
        ai.interactions.create({
          model: DEFAULT_MODEL,
          input: rawMessage,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: detailLevel === 'detailed' ? 'medium' : 'minimal',
          },
          stream: true,
          store: false,
        }),
        serverTimeoutMs,
        DEFAULT_MODEL
      );
    } catch (err: unknown) {
      if (clientClosed) return;
      const formatted = buildStructuredGeminiError(err, {
        route: '/api/agent/stream',
        model: DEFAULT_MODEL,
        durationMs: Date.now() - startedAt,
      });
      res.status(formatted.status).json({
        error: formatted.error,
        causeLabel: formatted.causeLabel,
        technicalDetails: formatted.technicalDetails,
      });
      return;
    }

    if (clientClosed) return;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendSseEvent = (payload: Record<string, unknown>) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      let fullReply = '';
      for await (const event of stream) {
        if (clientClosed) break;
        if (event.event_type === 'step.delta' && event.delta?.type === 'text') {
          const chunk = event.delta.text;
          if (chunk) {
            fullReply += chunk;
            sendSseEvent({ type: 'delta', text: chunk });
          }
        }
      }

      if (!clientClosed && !res.writableEnded) {
        const cleanReply =
          fullReply.trim() || 'Je suis prêt. Que souhaitez-vous faire ?';
        sendSseEvent({
          type: 'done',
          reply: cleanReply,
          detailLevel,
          model: DEFAULT_MODEL,
        });
      }
    } catch (err: unknown) {
      if (!clientClosed && !res.writableEnded) {
        const formatted = buildStructuredGeminiError(err, {
          route: '/api/agent/stream',
          model: DEFAULT_MODEL,
          durationMs: Date.now() - startedAt,
        });
        sendSseEvent({
          type: 'error',
          error: formatted.error,
          causeLabel: formatted.causeLabel,
          technicalDetails: formatted.technicalDetails,
        });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  app.post('/api/agent/interpret', async (req, res) => {
    const body = (req.body ?? {}) as InterpretRequestBody;
    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    const imageBase64 =
      typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const imageMimeType =
      typeof body.imageMimeType === 'string' &&
      ALLOWED_IMAGE_MIMES.has(body.imageMimeType.trim())
        ? body.imageMimeType.trim()
        : 'image/jpeg';

    if (!rawMessage && !imageBase64) {
      res.status(400).json({ error: 'Veuillez saisir une demande ou joindre une capture.' });
      return;
    }

    if (rawMessage.length > 1200) {
      res.status(400).json({ error: 'La demande est trop longue (1200 caractères max).' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      const technicalDetails = `route=/api/agent/interpret · HTTP 500 · code=MISSING_API_KEY · modèle=${DEFAULT_MODEL}`;
      console.error('[Adrien AI]', {
        route: '/api/agent/interpret',
        model: DEFAULT_MODEL,
        status: 500,
        code: 'MISSING_API_KEY',
      });
      res.status(500).json({
        error: 'Clé API absente : configurez GEMINI_API_KEY dans Settings > Secrets.',
        causeLabel: 'Cause clé API',
        technicalDetails,
      });
      return;
    }

    const localTime =
      typeof body.localTime === 'string' && body.localTime.trim()
        ? body.localTime.trim()
        : new Date().toISOString();

    const activeMode =
      typeof body.activeMode === 'string' && VALID_MODES.has(body.activeMode.trim())
        ? body.activeMode.trim()
        : 'chat';

    const hasUserQuestion = imageBase64
      ? typeof body.hasUserQuestion === 'boolean'
        ? body.hasUserQuestion
        : Boolean(rawMessage) && !GENERIC_SCAN_ONLY_REGEX.test(rawMessage)
      : Boolean(rawMessage);

    const savedContacts = Array.isArray(body.savedContacts)
      ? body.savedContacts
          .filter(
            (c): c is { name: string; phone: string; relation?: string } =>
              Boolean(c) &&
              typeof (c as { name?: unknown }).name === 'string' &&
              typeof (c as { phone?: unknown }).phone === 'string'
          )
          .slice(0, 40)
      : [];

    const detailLevel = resolveDetailLevel(body.detailLevel, rawMessage);

    // Cap short memory strictly to the last 10 messages (5 exchanges)
    const recentMemory = normalizeRecentMemory(body.recentMemory, activeMode);

    const isSimpleTextPath =
      !imageBase64 &&
      activeMode !== 'scan' &&
      !ACTION_INTENT_HINT_REGEX.test(rawMessage);

    const contactsHint =
      !isSimpleTextPath && savedContacts.length > 0
        ? `Contacts enregistrés : ${savedContacts
            .map((c) => `${c.name}${c.relation ? ` [${c.relation}]` : ''} (${c.phone})`)
            .join(', ')}.`
        : '';

    const memoryHint =
      recentMemory.length > 0
        ? [
            `Mémoire courte (${recentMemory.length} derniers messages) :`,
            ...recentMemory.map(
              (m) =>
                `- ${m.role === 'user' ? 'Utilisateur' : 'Adrien'} : ${m.text}`
            ),
          ].join('\n')
        : '';

    const imageInstructionMode = imageBase64
      ? hasUserQuestion
        ? 'Cas Image + Question : l’utilisateur pose une question précise sur cette image. Réponds EN PRIORITÉ et directement à sa question dans "reply". Ne force JAMAIS un template cinéma/film/série/produit sauf s’il le demande explicitement. Mets "actionType": "note" et "isGeneralAnswer": true pour répondre directement (n’utilise "identifier" que si l’utilisateur demande explicitement d’identifier une œuvre/un produit avec lien de recherche).'
        : 'Cas Image seule (sans question) : fais une lecture courte, neutre et factuelle de ce qui est visible (texte principal, contexte, éléments clés) en 1 à 2 phrases, sans imposer de catégorie unique (film, produit, etc.), et termine obligatoirement "reply" par : « Que veux-tu savoir sur cet écran ? ». Mets "actionType": "note" et "isGeneralAnswer": true.'
      : '';

    // Omit screen-capture instructions completely when no image is attached
    const systemInstruction = isSimpleTextPath
      ? [
          'Tu es "Adrien", un assistant personnel français cultivé, chaleureux, naturel et fiable.',
          detailLevel === 'detailed'
            ? 'Mode approfondi : donne dans "reply" une explication claire et structurée (1 phrase de résumé, 2 à 4 points clés précédés de "• ", puis un exemple concret court).'
            : activeMode === 'bulle'
              ? 'Mode bulle overlay : réponds en 1 à 2 phrases courtes (culture générale, sciences, histoire, définitions, traductions).'
              : 'Réponds en français clair en 1 à 3 phrases courtes maximum dans "reply".',
          'Varie naturellement tes formulations. Comprends les suites (« ajoute que… », « change l’heure en… », « et pour demain ? ») grâce aux 5 derniers échanges.',
          'Mets "actionType": "note", "isGeneralAnswer": true, "needsClarification": false.',
          'Si tu n’es pas sûr d’un fait précis ou si une action système est indisponible, dis-le franchement sans inventer.',
          'Si la question demande un contexte d’écran ou une autre appli, propose brièvement le panneau complet Adrien ou le nom de l’application.',
          `Heure locale : ${localTime}.`,
          memoryHint,
        ]
          .filter(Boolean)
          .join('\n')
      : [
          'Tu es "Adrien", un assistant personnel français fiable, concis et pragmatique.',
          'Règles système impératives :',
          '1. Français clair, court et direct : réponds dans "reply" en 1 à 3 phrases courtes maximum, sans blabla ni emoji superflu.',
          '2. Compréhension orale : tolère les fautes de dictée vocale, mots coupés ou homophones (ex: "à pelle" = appelle, "ouates ap" = WhatsApp, "essemesse" = SMS). Si l’intention reste ambiguë, reformule en UNE seule phrase et demande confirmation ("needsClarification": true, "actionType": "note").',
          '3. Honnêteté stricte : si tu n’as pas l’information ou si une action système est impossible sur cet appareil/navigateur, dis-le franchement dans "reply" sans jamais rien inventer.',
          ...(imageBase64
            ? [
                '4. Analyse d’écran et d’image (NE JAMAIS BLOQUER SUR UN TEMPLATE FIXE) :',
                '   - Question prioritaire : si une image est jointe avec une question (ex: "c’est quel acteur ?", "traduis ça", "quel est le bug ?"), réponds directement à cette question.',
                '   - Image seule : décris de façon courte et neutre le texte principal, le contexte et les éléments clés visibles, puis termine par « Que veux-tu savoir sur cet écran ? ».',
              ]
            : []),
          '5. Séparation stricte actions locales / questions générales :',
          '   - Pour toute question générale, mets "actionType": "note", "isGeneralAnswer": true, "needsClarification": false sans créer de carte fictive.',
          '   - N’utilise "whatsapp", "message", "appel", "rappel", "ouvrir_appli" ou "identifier" QUE si demandé explicitement.',
          '6. Vérification obligatoire AVANT toute action :',
          '   - "appel" : exige "recipient" ou "phone". Sinon pose UNE seule question courte ("needsClarification": true, "actionType": "note").',
          '   - "whatsapp" et "message" : exigent ("recipient" ou "phone") ET "messageBody".',
          '   - "ouvrir_appli" : exige "appName".',
          '   - "rappel" : exige "reminderText".',
          imageInstructionMode,
          `Mode actif : ${activeMode}.`,
          `Heure locale actuelle : ${localTime}.`,
          contactsHint,
          memoryHint,
        ]
          .filter(Boolean)
          .join('\n');

    const promptText = imageBase64
      ? hasUserQuestion
        ? rawMessage
        : 'Décris de manière courte et neutre ce qui est visible sur cette image (texte principal, contexte, éléments clés) puis termine par : Que veux-tu savoir sur cet écran ?'
      : rawMessage;

    const interactionInput = imageBase64
      ? [
          {
            type: 'image' as const,
            mime_type: imageMimeType,
            data: imageBase64,
          },
          {
            type: 'text' as const,
            text: promptText,
          },
        ]
      : promptText;

    const serverTimeoutMs =
      detailLevel === 'detailed' || Boolean(imageBase64)
        ? SERVER_DETAILED_TIMEOUT_MS
        : SERVER_FAST_TIMEOUT_MS;
    const startedAt = Date.now();

    try {
      const interaction = await withServerTimeout(
        ai.interactions.create({
          model: DEFAULT_MODEL,
          input: interactionInput,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: detailLevel === 'detailed' ? 'medium' : 'minimal',
          },
          store: false,
          response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description: 'Réponse courte, claire et directe en français.',
              },
              actionType: {
                type: 'string',
                enum: [
                  'message',
                  'whatsapp',
                  'appel',
                  'rappel',
                  'ouvrir_appli',
                  'identifier',
                  'note',
                ],
                description: 'Catégorie de l’action ou "note" pour une réponse directe / lecture d’écran.',
              },
              needsClarification: {
                type: 'boolean',
                description: 'true uniquement s’il manque une donnée clé pour exécuter une action locale.',
              },
              isGeneralAnswer: {
                type: 'boolean',
                description: 'true pour toute question directe, traduction, explication, débogage ou lecture neutre d’écran.',
              },
              title: {
                type: 'string',
                description: 'Titre court.',
              },
              recipient: { type: 'string' },
              phone: { type: 'string' },
              messageBody: { type: 'string' },
              reminderText: { type: 'string' },
              reminderTime: { type: 'string' },
              appName: { type: 'string' },
              appUrl: { type: 'string' },
              identifiedTitle: {
                type: 'string',
                description: 'Uniquement si l’utilisateur demande d’identifier une œuvre, personne ou produit.',
              },
              mediaKind: {
                type: 'string',
                description: 'Type de contenu uniquement si identification demandée.',
              },
              summary: {
                type: 'string',
                description: 'Court résumé factuel si utile.',
              },
              searchQuery: {
                type: 'string',
                description: 'Mots-clés pour rechercher sur le web si demandé.',
              },
            },
            required: ['reply', 'actionType', 'title', 'needsClarification', 'isGeneralAnswer'],
          },
        },
        }),
        serverTimeoutMs,
        DEFAULT_MODEL
      );

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) {
        const durationMs = Date.now() - startedAt;
        res.status(502).json({
          error: 'Adrien n’a pas reçu de réponse exploitable. Réessayez.',
          causeLabel: 'Cause API',
          technicalDetails: `route=/api/agent/interpret · HTTP 502 · code=EMPTY_OUTPUT · modèle=${DEFAULT_MODEL} · ${durationMs} ms`,
        });
        return;
      }

      const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : jsonText) as Partial<ParsedAgentResult>;
      let normalizedType =
        parsed.actionType && VALID_ACTION_TYPES.has(parsed.actionType)
          ? parsed.actionType
          : 'note';

      let needsClarification = Boolean(parsed.needsClarification);
      let isGeneralAnswer = Boolean(parsed.isGeneralAnswer);
      let reply = parsed.reply?.trim() || 'Voici ce que je vois sur cette image.';

      // Enforce image-only neutrality & open prompt when no question was asked
      if (imageBase64 && !hasUserQuestion) {
        normalizedType = 'note';
        isGeneralAnswer = true;
        needsClarification = false;
        if (!/que veux-tu savoir sur cet écran/i.test(reply)) {
          reply = `${reply.replace(/\s+$/, '')} Que veux-tu savoir sur cet écran ?`;
        }
      }

      // When user asks a concrete question about an image (translate, bug, actor, explain...)
      // avoid forcing an identifier card unless they explicitly asked to identify/search.
      const askedExplicitIdentification =
        hasUserQuestion &&
        /\b(?:identifie|quel(?:le)?\s+est\s+(?:ce\s+film|cette\s+s[eé]rie|cette\s+musique|cette\s+chanson|cet\s+objet|ce\s+produit)|trouve\s+le\s+titre|cherche\s+sur\s+le\s+web)\b/i.test(
          rawMessage
        );
      if (imageBase64 && hasUserQuestion && normalizedType === 'identifier' && !askedExplicitIdentification) {
        normalizedType = 'note';
        isGeneralAnswer = true;
      }

      let recipient = parsed.recipient?.trim() || undefined;
      let phone = parsed.phone?.trim() || undefined;
      const messageBody = parsed.messageBody?.trim() || undefined;
      const reminderText = parsed.reminderText?.trim() || undefined;
      const reminderTime = parsed.reminderTime?.trim() || undefined;
      const appName = parsed.appName?.trim() || undefined;
      const appUrl = parsed.appUrl?.trim() || undefined;
      const identifiedTitle = parsed.identifiedTitle?.trim() || undefined;
      const mediaKind = parsed.mediaKind?.trim() || undefined;
      const summary = parsed.summary?.trim() || undefined;
      const searchQuery = parsed.searchQuery?.trim() || undefined;

      // Resolve phone from savedContacts server-side if recipient matches
      if (recipient && !phone && savedContacts.length > 0) {
        const lowerRec = recipient.toLowerCase();
        const found = savedContacts.find(
          (c) =>
            c.name.toLowerCase() === lowerRec ||
            (c.relation && c.relation.toLowerCase() === lowerRec) ||
            c.name.toLowerCase().includes(lowerRec)
        );
        if (found) {
          recipient = found.name;
          phone = found.phone;
        }
      }

      // Deterministic pre-response completeness verification
      if (!needsClarification) {
        if (normalizedType === 'appel') {
          if (!recipient && !phone) {
            needsClarification = true;
            normalizedType = 'note';
            reply = 'Qui souhaitez-vous appeler ?';
          } else if (!phone && recipient) {
            needsClarification = true;
            normalizedType = 'note';
            reply = `Quel est le numéro de téléphone de ${recipient} ?`;
          }
        } else if (normalizedType === 'whatsapp' || normalizedType === 'message') {
          const channelLabel = normalizedType === 'whatsapp' ? ' sur WhatsApp' : '';
          if (!recipient && !phone) {
            needsClarification = true;
            normalizedType = 'note';
            reply = `À qui souhaitez-vous envoyer ce message${channelLabel} ?`;
          } else if (!messageBody) {
            needsClarification = true;
            normalizedType = 'note';
            reply = `Quel message souhaitez-vous envoyer à ${recipient || phone}${channelLabel} ?`;
          } else if (!phone && recipient) {
            needsClarification = true;
            normalizedType = 'note';
            reply = `Quel est le numéro de ${recipient} pour ce message${channelLabel} ?`;
          }
        } else if (normalizedType === 'ouvrir_appli' && !appName) {
          needsClarification = true;
          normalizedType = 'note';
          reply = 'Quelle application souhaitez-vous ouvrir ?';
        } else if (normalizedType === 'rappel' && !reminderText) {
          needsClarification = true;
          normalizedType = 'note';
          reply = 'Que souhaitez-vous que je vous rappelle ?';
        } else if (
          normalizedType === 'identifier' &&
          !imageBase64 &&
          !identifiedTitle &&
          !summary
        ) {
          needsClarification = true;
          normalizedType = 'note';
          reply = 'Que souhaitez-vous analyser ou identifier sur cet écran ?';
        }
      }

      if (needsClarification) {
        normalizedType = 'note';
        isGeneralAnswer = false;
      }

      const suggestedFollowUps =
        imageBase64 || activeMode === 'scan'
          ? DEFAULT_IMAGE_FOLLOW_UPS
          : undefined;

      const result: ParsedAgentResult = {
        reply,
        detailLevel,
        actionType: normalizedType,
        needsClarification,
        isGeneralAnswer,
        suggestedFollowUps,
        title: parsed.title?.trim() || identifiedTitle || 'Réponse d’Adrien',
        recipient: needsClarification ? undefined : recipient,
        phone: needsClarification ? undefined : phone,
        messageBody: needsClarification ? undefined : messageBody,
        reminderText: needsClarification ? undefined : reminderText,
        reminderTime: needsClarification ? undefined : reminderTime,
        appName: needsClarification ? undefined : appName,
        appUrl: needsClarification ? undefined : appUrl,
        identifiedTitle: needsClarification ? undefined : identifiedTitle,
        mediaKind: needsClarification ? undefined : mediaKind,
        summary: needsClarification ? undefined : summary,
        searchQuery: needsClarification ? undefined : searchQuery,
      };

      res.json(result);
    } catch (err: unknown) {
      const formatted = buildStructuredGeminiError(err, {
        route: '/api/agent/interpret',
        model: DEFAULT_MODEL,
        durationMs: Date.now() - startedAt,
      });
      res.status(formatted.status).json({
        error: formatted.error,
        causeLabel: formatted.causeLabel,
        technicalDetails: formatted.technicalDetails,
      });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Point d’accès API introuvable.' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Adrien assistant server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

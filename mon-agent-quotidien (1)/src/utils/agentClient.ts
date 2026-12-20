import type { ActionType, AssistantModeId, SavedContact } from '../types.ts';

export const INVALID_OR_OFFLINE_ERROR =
  'Réponse serveur invalide ou appareil hors ligne.';
export const NETWORK_OFFLINE_ERROR =
  'Appareil hors ligne ou serveur inaccessible.';
export const QUOTA_API_ERROR =
  'Limite atteinte ou clé Gemini refusée.';
export const UNSUPPORTED_ACTION_ERROR =
  'Action non supportée dans l’aperçu web (hors APK).';
export const AI_TIMEOUT_MS = 25_000;
export const AI_DETAILED_TIMEOUT_MS = 25_000;
export const WEB_SEARCH_UNAVAILABLE_MESSAGE =
  'La recherche web n’est pas disponible sur ce serveur pour le moment.';
export const OFFLINE_FALLBACK_MESSAGE =
  'Vous êtes hors ligne. Les salutations, la mémoire locale, les rappels et les brouillons restent disponibles — réessayez dès que le réseau revient.';

export function getAgentTimeoutMs(_detailLevel?: 'concise' | 'detailed'): number {
  return AI_TIMEOUT_MS;
}

export function formatTimeoutError(timeoutMs: number): string {
  return `Délai de sécurité atteint (${Math.round(timeoutMs / 1000)} s). L’assistant met trop de temps à répondre.`;
}

export const AI_TIMEOUT_ERROR = formatTimeoutError(AI_TIMEOUT_MS);

export interface AgentHealthInfo {
  ok: boolean;
  hasApiKey: boolean;
  model?: string;
  webSearchEnabled: boolean;
  ttsEnabled?: boolean;
  ttsModel?: string;
}

export interface AgentDiagnosticsSnapshot {
  route: string | null;
  httpStatus: number | null;
  latencyMs: number | null;
  model: string | null;
  causeLabel: string | null;
  ok: boolean | null;
  updatedAt: string | null;
}

const diagnosticsListeners = new Set<(snap: AgentDiagnosticsSnapshot) => void>();
let lastDiagnostics: AgentDiagnosticsSnapshot = {
  route: null,
  httpStatus: null,
  latencyMs: null,
  model: null,
  causeLabel: null,
  ok: null,
  updatedAt: null,
};

function recordDiagnostics(partial: Partial<AgentDiagnosticsSnapshot>): void {
  lastDiagnostics = {
    ...lastDiagnostics,
    ...partial,
    updatedAt: new Date().toISOString(),
  };
  diagnosticsListeners.forEach((listener) => {
    try {
      listener(lastDiagnostics);
    } catch {
      // Ignore listener errors
    }
  });
}

export function getAgentDiagnostics(): AgentDiagnosticsSnapshot {
  return lastDiagnostics;
}

export function subscribeToAgentDiagnostics(
  listener: (snap: AgentDiagnosticsSnapshot) => void
): () => void {
  diagnosticsListeners.add(listener);
  return () => {
    diagnosticsListeners.delete(listener);
  };
}

export async function fetchAgentHealth(): Promise<AgentHealthInfo> {
  if (isOfflineNow()) {
    recordDiagnostics({
      route: '/api/agent/health',
      httpStatus: null,
      latencyMs: 0,
      causeLabel: 'Hors ligne',
      ok: false,
    });
    return { ok: false, hasApiKey: false, webSearchEnabled: false };
  }
  const controller = new AbortController();
  const startedAt = Date.now();
  const timerId = window.setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch('/api/agent/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      recordDiagnostics({
        route: '/api/agent/health',
        httpStatus: res.status,
        latencyMs,
        causeLabel: `HTTP ${res.status}`,
        ok: false,
      });
      return { ok: false, hasApiKey: false, webSearchEnabled: false };
    }
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.includes('application/json')) {
      recordDiagnostics({
        route: '/api/agent/health',
        httpStatus: res.status,
        latencyMs,
        causeLabel: 'Réponse non-JSON',
        ok: false,
      });
      return { ok: false, hasApiKey: false, webSearchEnabled: false };
    }
    const data = (await res.json()) as Partial<AgentHealthInfo>;
    recordDiagnostics({
      route: '/api/agent/health',
      httpStatus: res.status,
      latencyMs,
      model: typeof data.model === 'string' ? data.model : lastDiagnostics.model,
      causeLabel: data.hasApiKey ? null : 'Clé API absente',
      ok: Boolean(data.ok && data.hasApiKey),
    });
    return {
      ok: Boolean(data.ok),
      hasApiKey: Boolean(data.hasApiKey),
      model: typeof data.model === 'string' ? data.model : undefined,
      webSearchEnabled: Boolean(data.webSearchEnabled),
      ttsEnabled: Boolean(data.ttsEnabled),
      ttsModel: typeof data.ttsModel === 'string' ? data.ttsModel : undefined,
    };
  } catch {
    recordDiagnostics({
      route: '/api/agent/health',
      httpStatus: null,
      latencyMs: Date.now() - startedAt,
      causeLabel: 'Serveur inaccessible',
      ok: false,
    });
    return { ok: false, hasApiKey: false, webSearchEnabled: false };
  } finally {
    window.clearTimeout(timerId);
  }
}

export interface WebSearchResult {
  available: boolean;
  answer?: string;
  sources?: Array<{ url: string; title?: string }>;
  message?: string;
  technicalDetails?: string;
}

function isSafeSourceUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function searchWebWithAgent(
  query: string,
  externalSignal?: AbortSignal
): Promise<WebSearchResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { available: false, message: 'Veuillez préciser votre recherche web.' };
  }
  if (isOfflineNow()) {
    return {
      available: false,
      message: 'Recherche web indisponible hors ligne.',
    };
  }

  const timed = createTimedSignal(14_000, externalSignal);
  try {
    const res = await fetch('/api/agent/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query: cleanQuery }),
      signal: timed.signal,
    });
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        available: false,
        message: WEB_SEARCH_UNAVAILABLE_MESSAGE,
      };
    }
    const data = (await res.json()) as Partial<WebSearchResult>;
    if (!data.available || !data.answer) {
      return {
        available: false,
        message: data.message?.trim() || WEB_SEARCH_UNAVAILABLE_MESSAGE,
        technicalDetails: data.technicalDetails,
      };
    }
    const safeSources = Array.isArray(data.sources)
      ? data.sources
          .filter((s) => s && isSafeSourceUrl(s.url))
          .slice(0, 5)
      : [];
    return {
      available: true,
      answer: data.answer.trim(),
      sources: safeSources,
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    return {
      available: false,
      message: WEB_SEARCH_UNAVAILABLE_MESSAGE,
    };
  } finally {
    timed.cleanup();
  }
}

export class AgentRequestError extends Error {
  readonly causeLabel: string;
  readonly technicalDetails?: string;
  readonly httpStatus?: number;

  constructor(
    message: string,
    options?: {
      causeLabel?: string;
      technicalDetails?: string;
      httpStatus?: number;
    }
  ) {
    super(message);
    this.name = 'AgentRequestError';
    this.causeLabel = options?.causeLabel ?? 'Cause API';
    this.technicalDetails = options?.technicalDetails;
    this.httpStatus = options?.httpStatus;
  }
}

export function isOfflineNow(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

const AUTO_DETAIL_REGEX =
  /\b(?:en\s+d[eé]tail|d[eé]taille[rz]?|approfondis?|plus\s+d['’]explications?|[eé]tape\s+par\s+[eé]tape|explique(?:\s+moi)?\s+bien|fais\s+un\s+cours|structur[eé]e?|compar(?:e|atif|aison)\s+d[eé]taill[eé]e?|exemples?\s+concrets?)\b/i;

export function shouldAutoDetailPrompt(message: string): boolean {
  return AUTO_DETAIL_REGEX.test(message);
}

function logClientAiError(context: {
  route: string;
  causeLabel: string;
  httpStatus?: number;
  technicalDetails?: string;
  message: string;
}): void {
  const msMatch = context.technicalDetails?.match(/(\d+)\s*ms/);
  recordDiagnostics({
    route: context.route,
    httpStatus: context.httpStatus ?? null,
    latencyMs: msMatch ? Number(msMatch[1]) : lastDiagnostics.latencyMs,
    causeLabel: context.causeLabel,
    ok: false,
  });
  console.error('[Adrien AI client]', {
    route: context.route,
    cause: context.causeLabel,
    httpStatus: context.httpStatus ?? null,
    details: context.technicalDetails ?? context.message,
  });
}

export function buildClientErrorFromHttp(
  route: string,
  status: number,
  serverPayload?: {
    error?: unknown;
    causeLabel?: unknown;
    technicalDetails?: unknown;
  },
  contentType?: string
): AgentRequestError {
  const serverMsg =
    typeof serverPayload?.error === 'string' ? serverPayload.error.trim() : '';
  const serverCause =
    typeof serverPayload?.causeLabel === 'string'
      ? serverPayload.causeLabel.trim()
      : '';
  const serverDetails =
    typeof serverPayload?.technicalDetails === 'string'
      ? serverPayload.technicalDetails.trim()
      : '';

  let causeLabel = serverCause || 'Cause réseau';
  let message = serverMsg;

  if (status === 404) {
    causeLabel = serverCause || 'Cause modèle/API';
    message =
      serverMsg || 'Route ou modèle IA introuvable (HTTP 404).';
  } else if (status === 401 || status === 403) {
    causeLabel = serverCause || 'Cause clé API';
    message =
      serverMsg || 'Clé API Gemini invalide ou refusée (Settings > Secrets).';
  } else if (status === 429) {
    causeLabel = serverCause || 'Cause quota/API';
    message =
      serverMsg || 'Limite de requêtes atteinte. Réessayez dans un instant.';
  } else if (status === 400) {
    causeLabel = serverCause || 'Cause API';
    message = serverMsg || 'Requête IA rejetée (HTTP 400).';
  } else if (status === 504) {
    causeLabel = serverCause || 'Cause réseau';
    message = serverMsg || 'Délai serveur dépassé (HTTP 504).';
  } else if (status >= 500) {
    causeLabel = serverCause || 'Cause quota/API';
    message =
      serverMsg || `Service IA temporairement indisponible (HTTP ${status}).`;
  } else if (!message) {
    message = `Réponse serveur inattendue (HTTP ${status}).`;
  }

  const technicalDetails =
    serverDetails ||
    [
      `route=${route}`,
      `HTTP ${status}`,
      contentType ? `content-type=${contentType}` : null,
      serverMsg || null,
    ]
      .filter(Boolean)
      .join(' · ');

  logClientAiError({ route, causeLabel, httpStatus: status, technicalDetails, message });
  return new AgentRequestError(message, {
    causeLabel,
    technicalDetails,
    httpStatus: status,
  });
}

export function extractClientErrorInfo(err: unknown): {
  causeLabel: string;
  message: string;
  technicalDetails?: string;
} {
  if (err instanceof AgentRequestError) {
    return {
      causeLabel: err.causeLabel,
      message: err.message,
      technicalDetails: err.technicalDetails,
    };
  }
  const rawMessage = err instanceof Error ? err.message.trim() : '';
  const classified = classifyClientErrorMessage(rawMessage);
  return {
    causeLabel: classified.causeLabel,
    message: classified.message,
    technicalDetails: rawMessage || undefined,
  };
}

export function classifyClientErrorMessage(rawMessage: string): {
  causeLabel: string;
  message: string;
} {
  const clean = rawMessage.trim();
  if (/action\s+non\s+support[eé]e/i.test(clean)) {
    return { causeLabel: 'Action non supportée', message: clean };
  }
  if (/cl[eé]\s+api|api\s*key|401|403/i.test(clean)) {
    return {
      causeLabel: 'Cause clé API',
      message: clean,
    };
  }
  if (/mod[eè]le.*introuvable|404|not\s+found/i.test(clean)) {
    return {
      causeLabel: 'Cause modèle/API',
      message: clean,
    };
  }
  if (/quota|gemini|429|limite\s+de\s+requ/i.test(clean)) {
    return {
      causeLabel: 'Cause quota/API',
      message: clean,
    };
  }
  if (/cors|html/i.test(clean)) {
    return {
      causeLabel: 'Cause réseau / route',
      message: clean,
    };
  }
  if (
    /d[eé]lai|timeout|hors\s+ligne|r[eé]seau|failed\s+to\s+fetch|network|serveur\s+inaccessible/i.test(
      clean
    )
  ) {
    return {
      causeLabel: 'Cause réseau',
      message: clean,
    };
  }
  if (!clean || /unexpected token|json/i.test(clean)) {
    return {
      causeLabel: 'Cause réseau',
      message:
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? NETWORK_OFFLINE_ERROR
          : INVALID_OR_OFFLINE_ERROR,
    };
  }
  return { causeLabel: 'Cause API', message: clean };
}

export interface AgentMemoryTurn {
  role: 'user' | 'assistant';
  text: string;
  mode: AssistantModeId;
}

export interface AgentInterpretPayload {
  message: string;
  localTime: string;
  savedContacts: SavedContact[];
  activeMode?: AssistantModeId;
  detailLevel?: 'concise' | 'detailed';
  recentMemory?: AgentMemoryTurn[];
  hasUserQuestion?: boolean;
  imageBase64?: string;
  imageMimeType?: string;
}

export interface AgentInterpretResponse {
  error?: string;
  causeLabel?: string;
  technicalDetails?: string;
  reply?: string;
  detailLevel?: 'concise' | 'detailed';
  actionType?: ActionType;
  needsClarification?: boolean;
  isGeneralAnswer?: boolean;
  suggestedFollowUps?: string[];
  title?: string;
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

const STREAM_ACTION_HINT_REGEX =
  /\b(?:whatsapp|ouates?\s*ap+|sms|essemesse|appel(?:le|er)?|t[eé]l[eé]phon(?:e|er)|message|envoie|envoyer|[eé]cris|[eé]crire|rappel(?:le|er)?|ouvre|ouvrir|lance|lancer|identifie|quel(?:le)?\s+est\s+(?:ce\s+film|cette\s+s[eé]rie|cette\s+chanson|cette\s+musique)|trouve\s+le\s+titre)\b/i;

export function shouldUseFastTextStream(payload: AgentInterpretPayload): boolean {
  if (payload.imageBase64) return false;
  if (payload.activeMode === 'scan') return false;
  const text = payload.message.trim();
  if (!text) return false;
  return !STREAM_ACTION_HINT_REGEX.test(text);
}

function looksLikeHtmlOrMarkup(rawText: string, contentType: string): boolean {
  if (
    contentType.includes('text/html') ||
    contentType.includes('application/xhtml')
  ) {
    return true;
  }
  const trimmed = rawText.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<')
  );
}

function isJsonContentType(contentType: string): boolean {
  return (
    contentType.includes('application/json') ||
    contentType.includes('+json')
  );
}

function createTimedSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): {
  signal: AbortSignal;
  timeoutMs: number;
  wasTimedOut: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const timerId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    window.clearTimeout(timerId);
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    timeoutMs,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      window.clearTimeout(timerId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function sanitizePayload(payload: AgentInterpretPayload): AgentInterpretPayload {
  const hasImage = Boolean(payload.imageBase64);
  return {
    ...payload,
    activeMode: hasImage
      ? payload.activeMode ?? 'scan'
      : payload.activeMode === 'scan'
        ? 'chat'
        : payload.activeMode,
    recentMemory: (payload.recentMemory ?? []).slice(-10),
    savedContacts: hasImage ? [] : payload.savedContacts,
  };
}

export async function interpretWithAgent(
  rawPayload: AgentInterpretPayload,
  externalSignal?: AbortSignal
): Promise<AgentInterpretResponse> {
  const route = '/api/agent/interpret';
  const payload = sanitizePayload(rawPayload);
  const timeoutMs = getAgentTimeoutMs(
    payload.imageBase64 ? 'detailed' : payload.detailLevel
  );
  const timed = createTimedSignal(timeoutMs, externalSignal);
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(route, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: timed.signal,
    });
  } catch (err: unknown) {
    timed.cleanup();
    const durationMs = Date.now() - startedAt;
    if (timed.wasTimedOut()) {
      const msg = formatTimeoutError(timeoutMs);
      const technicalDetails = `route=${route} · timeout=${timeoutMs} ms · écoulé=${durationMs} ms`;
      logClientAiError({ route, causeLabel: 'Cause réseau', technicalDetails, message: msg });
      throw new AgentRequestError(msg, {
        causeLabel: 'Cause réseau',
        technicalDetails,
      });
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    const offline = isOfflineNow();
    const rawDetail = err instanceof Error ? err.message : 'Failed to fetch';
    const msg = offline
      ? NETWORK_OFFLINE_ERROR
      : 'Serveur inaccessible ou blocage réseau/CORS.';
    const technicalDetails = `route=${route} · ${offline ? 'offline' : 'fetch_error'} · ${durationMs} ms · ${rawDetail}`;
    logClientAiError({ route, causeLabel: 'Cause réseau', technicalDetails, message: msg });
    throw new AgentRequestError(msg, {
      causeLabel: 'Cause réseau',
      technicalDetails,
    });
  }

  let rawText = '';
  try {
    rawText = await response.text();
  } catch (err: unknown) {
    timed.cleanup();
    const durationMs = Date.now() - startedAt;
    if (timed.wasTimedOut()) {
      const msg = formatTimeoutError(timeoutMs);
      const technicalDetails = `route=${route} · HTTP ${response.status} · read_timeout=${durationMs} ms`;
      logClientAiError({ route, causeLabel: 'Cause réseau', httpStatus: response.status, technicalDetails, message: msg });
      throw new AgentRequestError(msg, {
        causeLabel: 'Cause réseau',
        technicalDetails,
        httpStatus: response.status,
      });
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    const technicalDetails = `route=${route} · HTTP ${response.status} · read_error · ${durationMs} ms`;
    logClientAiError({ route, causeLabel: 'Cause réseau', httpStatus: response.status, technicalDetails, message: INVALID_OR_OFFLINE_ERROR });
    throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
      causeLabel: 'Cause réseau',
      technicalDetails,
      httpStatus: response.status,
    });
  }

  timed.cleanup();

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const trimmedText = rawText.trim();

  if (looksLikeHtmlOrMarkup(rawText, contentType)) {
    const msg = 'Réponse HTML reçue au lieu de l’API (route /api/* ou CORS/déploiement à vérifier).';
    const technicalDetails = `route=${route} · HTTP ${response.status} · content-type=${contentType || 'html'}`;
    logClientAiError({ route, causeLabel: 'Cause réseau / route', httpStatus: response.status, technicalDetails, message: msg });
    throw new AgentRequestError(msg, {
      causeLabel: 'Cause réseau / route',
      technicalDetails,
      httpStatus: response.status,
    });
  }

  if (!response.ok) {
    let errObj: AgentInterpretResponse | undefined;
    if (trimmedText && isJsonContentType(contentType)) {
      try {
        errObj = JSON.parse(rawText) as AgentInterpretResponse;
      } catch {
        errObj = undefined;
      }
    }
    const err = buildClientErrorFromHttp(route, response.status, errObj, contentType);
    recordDiagnostics({
      route,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      causeLabel: err.causeLabel,
      ok: false,
    });
    throw err;
  }

  if (!trimmedText || !isJsonContentType(contentType)) {
    const technicalDetails = `route=${route} · HTTP ${response.status} · content-type=${contentType || 'vide'}`;
    logClientAiError({ route, causeLabel: 'Cause réseau', httpStatus: response.status, technicalDetails, message: INVALID_OR_OFFLINE_ERROR });
    recordDiagnostics({
      route,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      causeLabel: 'Cause réseau',
      ok: false,
    });
    throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
      causeLabel: 'Cause réseau',
      technicalDetails,
      httpStatus: response.status,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const technicalDetails = `route=${route} · HTTP ${response.status} · JSON_PARSE_ERROR`;
    logClientAiError({ route, causeLabel: 'Cause API', httpStatus: response.status, technicalDetails, message: INVALID_OR_OFFLINE_ERROR });
    recordDiagnostics({
      route,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      causeLabel: 'Cause API',
      ok: false,
    });
    throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
      causeLabel: 'Cause API',
      technicalDetails,
      httpStatus: response.status,
    });
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    recordDiagnostics({
      route,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      causeLabel: 'Cause API',
      ok: false,
    });
    throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
      causeLabel: 'Cause API',
      technicalDetails: `route=${route} · HTTP ${response.status} · INVALID_OBJECT`,
      httpStatus: response.status,
    });
  }

  const data = parsed as AgentInterpretResponse;

  if (typeof data.error === 'string' && data.error.trim()) {
    const err = buildClientErrorFromHttp(route, response.status, data, contentType);
    recordDiagnostics({
      route,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      causeLabel: err.causeLabel,
      ok: false,
    });
    throw err;
  }

  recordDiagnostics({
    route,
    httpStatus: response.status,
    latencyMs: Date.now() - startedAt,
    causeLabel: null,
    ok: true,
  });

  return data;
}

export async function interpretWithAgentStream(
  rawPayload: AgentInterpretPayload,
  options: {
    onDelta: (accumulatedText: string) => void;
    signal?: AbortSignal;
  }
): Promise<AgentInterpretResponse> {
  const route = '/api/agent/stream';
  const payload = sanitizePayload(rawPayload);
  const timeoutMs = getAgentTimeoutMs(payload.detailLevel);
  const timed = createTimedSignal(timeoutMs, options.signal);
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(route, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      },
      body: JSON.stringify(payload),
      signal: timed.signal,
    });
  } catch (err: unknown) {
    timed.cleanup();
    const durationMs = Date.now() - startedAt;
    if (timed.wasTimedOut()) {
      const msg = formatTimeoutError(timeoutMs);
      const technicalDetails = `route=${route} · timeout=${timeoutMs} ms · écoulé=${durationMs} ms`;
      logClientAiError({ route, causeLabel: 'Cause réseau', technicalDetails, message: msg });
      throw new AgentRequestError(msg, {
        causeLabel: 'Cause réseau',
        technicalDetails,
      });
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    const offline = isOfflineNow();
    const rawDetail = err instanceof Error ? err.message : 'Failed to fetch';
    const msg = offline
      ? NETWORK_OFFLINE_ERROR
      : 'Serveur inaccessible ou blocage réseau/CORS.';
    const technicalDetails = `route=${route} · ${offline ? 'offline' : 'fetch_error'} · ${durationMs} ms · ${rawDetail}`;
    logClientAiError({ route, causeLabel: 'Cause réseau', technicalDetails, message: msg });
    throw new AgentRequestError(msg, {
      causeLabel: 'Cause réseau',
      technicalDetails,
    });
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();

  // If server returned HTML or JSON error instead of an SSE stream, read once cleanly
  if (
    !response.ok ||
    !contentType.includes('text/event-stream') ||
    !response.body
  ) {
    let rawText = '';
    try {
      rawText = await response.text();
    } catch (err: unknown) {
      timed.cleanup();
      const durationMs = Date.now() - startedAt;
      if (timed.wasTimedOut()) {
        const msg = formatTimeoutError(timeoutMs);
        const technicalDetails = `route=${route} · HTTP ${response.status} · read_timeout=${durationMs} ms`;
        logClientAiError({ route, causeLabel: 'Cause réseau', httpStatus: response.status, technicalDetails, message: msg });
        throw new AgentRequestError(msg, {
          causeLabel: 'Cause réseau',
          technicalDetails,
          httpStatus: response.status,
        });
      }
      if (err instanceof Error && err.name === 'AbortError') throw err;
      throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
        causeLabel: 'Cause réseau',
        technicalDetails: `route=${route} · HTTP ${response.status} · read_error`,
        httpStatus: response.status,
      });
    }
    timed.cleanup();

    if (looksLikeHtmlOrMarkup(rawText, contentType)) {
      const msg = 'Réponse HTML reçue au lieu de l’API (route /api/* ou CORS/déploiement à vérifier).';
      const technicalDetails = `route=${route} · HTTP ${response.status} · content-type=${contentType || 'html'}`;
      logClientAiError({ route, causeLabel: 'Cause réseau / route', httpStatus: response.status, technicalDetails, message: msg });
      throw new AgentRequestError(msg, {
        causeLabel: 'Cause réseau / route',
        technicalDetails,
        httpStatus: response.status,
      });
    }
    if (rawText.trim() && isJsonContentType(contentType)) {
      let errObj: AgentInterpretResponse | undefined;
      try {
        errObj = JSON.parse(rawText) as AgentInterpretResponse;
      } catch {
        errObj = undefined;
      }
      if (errObj && typeof errObj.error === 'string' && errObj.error.trim()) {
        throw buildClientErrorFromHttp(route, response.status, errObj, contentType);
      }
      if (response.ok && errObj && typeof errObj.reply === 'string') {
        options.onDelta(errObj.reply);
        return errObj;
      }
    }
    if (!response.ok) {
      throw buildClientErrorFromHttp(route, response.status, undefined, contentType);
    }
    throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
      causeLabel: 'Cause réseau',
      technicalDetails: `route=${route} · HTTP ${response.status} · content-type=${contentType || 'vide'}`,
      httpStatus: response.status,
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';
  let finalReply = '';
  let streamDetailLevel: 'concise' | 'detailed' = payload.detailLevel ?? 'concise';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmedLine = line.trim();
        if (!trimmedLine.startsWith('data:')) continue;
        const jsonPart = trimmedLine.slice(5).trim();
        if (!jsonPart) continue;

        let evt: {
          type?: string;
          text?: string;
          reply?: string;
          error?: string;
          causeLabel?: string;
          technicalDetails?: string;
          detailLevel?: 'concise' | 'detailed';
        };
        try {
          evt = JSON.parse(jsonPart) as {
            type?: string;
            text?: string;
            reply?: string;
            error?: string;
            causeLabel?: string;
            technicalDetails?: string;
            detailLevel?: 'concise' | 'detailed';
          };
        } catch {
          continue;
        }

        if (evt.type === 'error') {
          const errMsg = evt.error || INVALID_OR_OFFLINE_ERROR;
          const causeLabel = evt.causeLabel || 'Cause quota/API';
          const technicalDetails =
            evt.technicalDetails || `route=${route} · SSE error · ${Date.now() - startedAt} ms`;
          logClientAiError({ route, causeLabel, technicalDetails, message: errMsg });
          throw new AgentRequestError(errMsg, { causeLabel, technicalDetails });
        }
        if (evt.type === 'delta' && typeof evt.text === 'string') {
          accumulated += evt.text;
          options.onDelta(accumulated);
        }
        if (evt.type === 'done' && typeof evt.reply === 'string') {
          finalReply = evt.reply;
          if (evt.detailLevel === 'detailed' || evt.detailLevel === 'concise') {
            streamDetailLevel = evt.detailLevel;
          }
          if (!accumulated && finalReply) {
            accumulated = finalReply;
            options.onDelta(accumulated);
          }
        }
      }
    }
  } catch (err: unknown) {
    timed.cleanup();
    if (err instanceof AgentRequestError) {
      throw err;
    }
    if (timed.wasTimedOut()) {
      const durationMs = Date.now() - startedAt;
      const msg = formatTimeoutError(timeoutMs);
      const technicalDetails = `route=${route} · stream_timeout=${timeoutMs} ms · écoulé=${durationMs} ms`;
      logClientAiError({ route, causeLabel: 'Cause réseau', technicalDetails, message: msg });
      throw new AgentRequestError(msg, {
        causeLabel: 'Cause réseau',
        technicalDetails,
      });
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    const rawDetail = err instanceof Error ? err.message : '';
    const technicalDetails = `route=${route} · stream_error · ${Date.now() - startedAt} ms · ${rawDetail}`;
    logClientAiError({ route, causeLabel: 'Cause réseau', technicalDetails, message: INVALID_OR_OFFLINE_ERROR });
    throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
      causeLabel: 'Cause réseau',
      technicalDetails,
    });
  }

  timed.cleanup();

  const resolvedReply = (finalReply || accumulated).trim();
  if (!resolvedReply) {
    const technicalDetails = `route=${route} · HTTP ${response.status} · EMPTY_STREAM · ${Date.now() - startedAt} ms`;
    logClientAiError({ route, causeLabel: 'Cause API', httpStatus: response.status, technicalDetails, message: INVALID_OR_OFFLINE_ERROR });
    recordDiagnostics({
      route,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      causeLabel: 'Flux vide',
      ok: false,
    });
    throw new AgentRequestError(INVALID_OR_OFFLINE_ERROR, {
      causeLabel: 'Cause API',
      technicalDetails,
      httpStatus: response.status,
    });
  }

  recordDiagnostics({
    route,
    httpStatus: response.status,
    latencyMs: Date.now() - startedAt,
    causeLabel: null,
    ok: true,
  });

  return {
    reply: resolvedReply,
    detailLevel: streamDetailLevel,
    actionType: 'note',
    isGeneralAnswer: true,
    needsClarification: false,
    title: 'Réponse d’Adrien',
  };
}

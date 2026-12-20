import {
  ArrowUp,
  Bell,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Keyboard,
  Layers,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  MoreHorizontal,
  Palette,
  RotateCcw,
  Settings,
  Square,
  UserPlus,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  captureSingleScreenFrame,
  consumePendingIncomingShare,
  getRuntimePlatformInfo,
  readImageFileAsBase64,
  readPassivePermissionsStatus,
  type SharedIncomingPayload,
  subscribeToIncomingShare,
  verifyAndRequestPermissionAtAction,
} from '../platform/androidBridge.ts';
import { screenAssistantBridge } from '../platform/screenAssistantBridge.ts';
import type {
  ActionCardData,
  AssistantModeId,
  AvatarConfig,
  PermissionDecision,
  PermissionKey,
  PermissionsState,
  SavedContact,
  ShortMemoryEntry,
  VoiceConfig,
} from '../types.ts';
import {
  buildActionHref,
  buildMultiAppDraftUrl,
  copyTextSafely,
  type DraftTargetApp,
  findContactByName,
  sanitizePhoneForUri,
} from '../utils/actions.ts';
import {
  extractClientErrorInfo,
  interpretWithAgent,
  interpretWithAgentStream,
  isOfflineNow,
  OFFLINE_FALLBACK_MESSAGE,
  shouldUseFastTextStream,
} from '../utils/agentClient.ts';
import { routeBubbleIntent } from '../utils/bubbleRouter.ts';
import {
  isSpeechSynthesisSupported,
  speakWithVoiceConfig,
  stopSpeechSynthesis,
} from '../utils/voiceSynthesis.ts';
import { AdrienAvatar, getAvatarSizePx } from './AvatarGlyph.tsx';

interface FloatingCubeProps {
  config: AvatarConfig;
  voiceConfig: VoiceConfig;
  contacts: SavedContact[];
  permissions: PermissionsState;
  shortMemory: ShortMemoryEntry[];
  hasBottomBar?: boolean;
  isAssistantActive?: boolean;
  isSpeakingApp?: boolean;
  overlayServiceActive?: boolean;
  userFirstName?: string;
  dismissErrorSignal?: number;
  onRequestMicPermission?: (onResult: (decision: PermissionDecision) => void) => void;
  onActivateCommandBar: () => void;
  onOpenScreenScan: () => void;
  onOpenAvatarCustomizer: () => void;
  onToggleOverlayService?: () => void;
  onClearMemory: () => void;
  onRecordMessagePair?: (
    userText: string,
    assistantText: string,
    card?: ActionCardData,
    mode?: AssistantModeId
  ) => void;
  onRecordFrequentContact?: (name: string) => void;
  onOpenAndroidSettings?: (target?: PermissionKey) => void;
  onOpenContacts?: () => void;
  onSaveContact?: (name: string, phone: string) => void;
  onQuickCreateReminder?: (
    text: string,
    timeLabel?: string
  ) => { saved: boolean; notificationStatus: PermissionDecision };
  onPassivePermissionsSync?: (updates: Partial<PermissionsState>) => void;
}

interface BubblePosition {
  side: 'left' | 'right';
  yRatio: number;
  docked?: boolean;
}

interface BubbleSnapshotState {
  position: BubblePosition;
  lastShortReply?: {
    id: string;
    text: string;
    causeLabel?: string;
    updatedAt: string;
  };
  lastNetworkStatus: 'online' | 'offline';
}

interface HudBannerState {
  id: string;
  text: string;
  actionCard?: ActionCardData;
  isError?: boolean;
  isAnswer?: boolean;
  sourcePrompt?: string;
  detailLevel?: 'concise' | 'detailed';
  retryPrompt?: string;
  causeLabel?: string;
  technicalDetails?: string;
  missingContact?: boolean;
  intentAction?: 'whatsapp' | 'message' | 'appel';
  targetApp?: DraftTargetApp;
  targetAppLabel?: string;
  appUnspecified?: boolean;
  recipient?: string;
  phone?: string;
  draftMessage?: string;
  webFallback?: boolean;
  suggestOpenChat?: boolean;
  showMicSettingsLink?: boolean;
  showNotifSettingsLink?: boolean;
  showOverlaySettingsLink?: boolean;
  sharePreviewUrl?: string;
  shareLabel?: string;
}

const GENERIC_BUBBLE_SCAN_REGEX =
  /^(?:adrien\s*[,:]?\s*)?(?:scan(?:ner?|s|ne|nez)?|[eé]crans?|scanne(?:r)?(?:\s+(?:mon|l['’]))?\s*[eé]cran|lis(?:\s+ce\s+qui\s+est)?\s+[àa]\s+l['’]?[eé]cran|lire\s+l['’]?[eé]cran|analyse(?:r)?\s+(?:mon|cet|l['’])\s*[eé]cran|identifie(?:r)?\s+(?:ce\s+qui\s+est\s+[àa]\s+)?l['’]?[eé]cran)[.!?]*$/i;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const BUBBLE_POS_STORAGE_KEY = 'adrien_bubble_position_v1';
const BUBBLE_STATE_STORAGE_KEY = 'adrien_bubble_state_v1';
const EDGE_MARGIN = 14;
const HEADER_SAFE_TOP = 64;
const IDLE_TIMEOUT_MS = 4500;
const DOCK_DRAG_OVERSHOOT_PX = 18;
const MAX_STORED_REPLY_CHARS = 280;

function getSpeechRec(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function loadBubbleSnapshot(): BubbleSnapshotState {
  const defaultSnapshot: BubbleSnapshotState = {
    position: { side: 'right', yRatio: 0.88, docked: false },
    lastNetworkStatus:
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'offline'
        : 'online',
  };
  if (typeof window === 'undefined') return defaultSnapshot;
  try {
    const rawState = localStorage.getItem(BUBBLE_STATE_STORAGE_KEY);
    if (rawState) {
      const parsed = JSON.parse(rawState) as Partial<BubbleSnapshotState>;
      const side = parsed.position?.side === 'left' ? 'left' : 'right';
      const yRatio =
        typeof parsed.position?.yRatio === 'number' &&
        Number.isFinite(parsed.position.yRatio)
          ? Math.min(1, Math.max(0, parsed.position.yRatio))
          : 0.88;
      const docked = Boolean(parsed.position?.docked);
      const lastShortReply =
        parsed.lastShortReply &&
        typeof parsed.lastShortReply.text === 'string' &&
        parsed.lastShortReply.text.trim()
          ? {
              id: parsed.lastShortReply.id || createBubbleId(),
              text: parsed.lastShortReply.text.slice(0, MAX_STORED_REPLY_CHARS),
              causeLabel:
                typeof parsed.lastShortReply.causeLabel === 'string'
                  ? parsed.lastShortReply.causeLabel.slice(0, 64)
                  : undefined,
              updatedAt:
                parsed.lastShortReply.updatedAt || new Date().toISOString(),
            }
          : undefined;
      return {
        position: { side, yRatio, docked },
        lastShortReply,
        lastNetworkStatus:
          parsed.lastNetworkStatus === 'offline' ? 'offline' : 'online',
      };
    }

    const legacyRaw = localStorage.getItem(BUBBLE_POS_STORAGE_KEY);
    if (!legacyRaw) return defaultSnapshot;
    const parsedLegacy = JSON.parse(legacyRaw) as Partial<BubblePosition>;
    return {
      ...defaultSnapshot,
      position: {
        side: parsedLegacy.side === 'left' ? 'left' : 'right',
        yRatio:
          typeof parsedLegacy.yRatio === 'number' &&
          Number.isFinite(parsedLegacy.yRatio)
            ? Math.min(1, Math.max(0, parsedLegacy.yRatio))
            : 0.88,
        docked: false,
      },
    };
  } catch {
    return defaultSnapshot;
  }
}

function saveBubbleSnapshot(snapshot: BubbleSnapshotState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BUBBLE_STATE_STORAGE_KEY, JSON.stringify(snapshot));
    localStorage.setItem(
      BUBBLE_POS_STORAGE_KEY,
      JSON.stringify({
        side: snapshot.position.side,
        yRatio: snapshot.position.yRatio,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function formatPermissionShortStatus(decision: PermissionDecision): string {
  switch (decision) {
    case 'granted':
      return 'OK';
    case 'blocked':
      return 'Bloquée';
    case 'denied':
      return 'Refusée';
    case 'unsupported':
      return 'Web';
    default:
      return 'À activer';
  }
}

function createBubbleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function FloatingCube({
  config,
  voiceConfig,
  contacts,
  permissions,
  shortMemory,
  hasBottomBar = true,
  isAssistantActive = false,
  isSpeakingApp = false,
  overlayServiceActive = false,
  userFirstName,
  dismissErrorSignal = 0,
  onRequestMicPermission,
  onActivateCommandBar,
  onOpenAvatarCustomizer,
  onToggleOverlayService,
  onClearMemory,
  onRecordMessagePair,
  onRecordFrequentContact,
  onOpenAndroidSettings,
  onOpenContacts,
  onSaveContact,
  onQuickCreateReminder,
  onPassivePermissionsSync,
}: FloatingCubeProps) {
  const initialSnapshotRef = useRef<BubbleSnapshotState | null>(null);
  if (!initialSnapshotRef.current) {
    initialSnapshotRef.current = loadBubbleSnapshot();
  }
  const [isHudBarOpen, setIsHudBarOpen] = useState(false);
  const [isSecondaryMenuOpen, setIsSecondaryMenuOpen] = useState(false);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [hudBanner, setHudBanner] = useState<HudBannerState | null>(null);
  const [isAnswerExpanded, setIsAnswerExpanded] = useState(false);
  const [isDraftComposerOpen, setIsDraftComposerOpen] = useState(false);
  const [copiedBannerText, setCopiedBannerText] = useState(false);
  const [reminderSavedBannerId, setReminderSavedBannerId] = useState<string | null>(
    null
  );
  const [pendingShare, setPendingShare] = useState<SharedIncomingPayload | null>(
    null
  );
  const [lastShortReply, setLastShortReply] = useState<
    BubbleSnapshotState['lastShortReply']
  >(() => initialSnapshotRef.current?.lastShortReply);
  const [isOffline, setIsOffline] = useState<boolean>(() => isOfflineNow());
  const [hudPhoneInput, setHudPhoneInput] = useState('');
  const [hudDraftInput, setHudDraftInput] = useState('');
  const [copiedDraft, setCopiedDraft] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [isSpeakingBanner, setIsSpeakingBanner] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [isIdleDiscreet, setIsIdleDiscreet] = useState(false);
  const isWebPreview = getRuntimePlatformInfo().mode === 'web';
  const [position, setPosition] = useState<BubblePosition>(
    () => initialSnapshotRef.current!.position
  );
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [dragCoords, setDragCoords] = useState<{ x: number; y: number } | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [popoverHeight, setPopoverHeight] = useState(124);
  const popoverRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const suppressVoiceErrorRef = useRef(false);

  const bubbleSize = getAvatarSizePx(config.size);
  const bottomSafeGap = hasBottomBar && viewport.width < 1024 ? 88 : 24;
  const maxTopPx = Math.max(
    HEADER_SAFE_TOP,
    viewport.height - bottomSafeGap - bubbleSize
  );
  const snappedTopPx = Math.round(
    HEADER_SAFE_TOP + (maxTopPx - HEADER_SAFE_TOP) * position.yRatio
  );
  const snappedLeftPx =
    position.side === 'left'
      ? EDGE_MARGIN
      : Math.max(EDGE_MARGIN, viewport.width - EDGE_MARGIN - bubbleSize);

  const currentLeftPx = dragCoords ? dragCoords.x : snappedLeftPx;
  const currentTopPx = dragCoords ? dragCoords.y : snappedTopPx;

  const dragMetaRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  const idleTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const localTimerRef = useRef<number | null>(null);
  const voiceRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const voiceTranscriptRef = useRef('');
  const quickInputRef = useRef<HTMLInputElement>(null);

  const isBusy = Boolean(pendingStatus) || isListeningVoice || isAssistantActive;

  // Auto-dismiss any floating error banner when a new request is sent from the main chat
  useEffect(() => {
    if (dismissErrorSignal === 0) return;
    setHudBanner((curr) => (curr?.isError ? null : curr));
  }, [dismissErrorSignal]);

  const wakeBubble = useCallback(() => {
    setIsIdleDiscreet(false);
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setIsIdleDiscreet(true);
    }, IDLE_TIMEOUT_MS);
  }, []);

  useEffect(() => {
    if (isHudBarOpen || isSecondaryMenuOpen || isDragging || isBusy) {
      setIsIdleDiscreet(false);
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
      }
      return;
    }
    wakeBubble();
    return () => {
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
      }
    };
  }, [isHudBarOpen, isSecondaryMenuOpen, isDragging, isBusy, wakeBubble]);

  useEffect(() => {
    const onResize = () => {
      const vv = window.visualViewport;
      setViewport({
        width: Math.round(vv?.width ?? window.innerWidth),
        height: Math.round(vv?.height ?? window.innerHeight),
      });
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (localTimerRef.current) window.clearTimeout(localTimerRef.current);
      stopSpeechSynthesis();
      try {
        suppressVoiceErrorRef.current = true;
        voiceRecRef.current?.stop();
      } catch {
        // Ignore stop errors on unmount
      }
    };
  }, []);

  // Persist minimal bubble state (position/dock, last short reply, network status)
  useEffect(() => {
    saveBubbleSnapshot({
      position,
      lastShortReply,
      lastNetworkStatus: isOffline ? 'offline' : 'online',
    });
  }, [position, lastShortReply, isOffline]);

  const applyIncomingShare = useCallback(
    (payload: SharedIncomingPayload) => {
      wakeBubble();
      setPosition((prev) => (prev.docked ? { ...prev, docked: false } : prev));
      setIsSecondaryMenuOpen(false);
      setIsHudBarOpen(false);
      setIsDraftComposerOpen(false);
      setIsAnswerExpanded(false);
      setPendingStatus(null);
      setPendingShare(payload);
      setCopiedBannerText(false);
      setReminderSavedBannerId(null);
      setHudBanner({
        id: createBubbleId(),
        text:
          payload.text ||
          (payload.kind === 'image'
            ? 'Image partagée prête à analyser.'
            : 'Contenu partagé prêt.'),
        causeLabel: payload.sourceApp
          ? `Reçu de ${payload.sourceApp}`
          : payload.kind === 'image'
            ? 'Image partagée'
            : 'Texte partagé',
        sharePreviewUrl: payload.previewDataUrl,
        shareLabel: payload.title || payload.sourceApp,
      });
    },
    [wakeBubble]
  );

  // Subscribe to incoming Share Sheet / Intent payloads (Android & Web fallback)
  useEffect(() => {
    const initialShare = consumePendingIncomingShare();
    if (initialShare) {
      applyIncomingShare(initialShare);
    }
    return subscribeToIncomingShare(applyIncomingShare);
  }, [applyIncomingShare]);

  // Background / sleep / resume & online / offline resilience
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    const handleSleep = () => {
      stopSpeechSynthesis();
      setIsSpeakingBanner(false);
      if (voiceRecRef.current) {
        suppressVoiceErrorRef.current = true;
        try {
          voiceRecRef.current.stop();
        } catch {
          // Ignore stop error on backgrounding
        }
        setIsListeningVoice(false);
        setLiveTranscript('');
      }
      saveBubbleSnapshot({
        position,
        lastShortReply,
        lastNetworkStatus: isOfflineNow() ? 'offline' : 'online',
      });
    };

    const handleResume = () => {
      setIsOffline(isOfflineNow());
      const vv = window.visualViewport;
      setViewport({
        width: Math.round(vv?.width ?? window.innerWidth),
        height: Math.round(vv?.height ?? window.innerHeight),
      });
      const shared = consumePendingIncomingShare();
      if (shared) {
        applyIncomingShare(shared);
      }
      void readPassivePermissionsStatus().then((updates) => {
        if (Object.keys(updates).length > 0) {
          onPassivePermissionsSync?.(updates);
        }
      });
    };

    const handleVisibility = () => {
      if (document.hidden) {
        handleSleep();
      } else {
        handleResume();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pagehide', handleSleep);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('adrien:resume', handleResume);
    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('resume', handleResume);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pagehide', handleSleep);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('adrien:resume', handleResume);
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('resume', handleResume);
    };
  }, [position, lastShortReply, applyIncomingShare, onPassivePermissionsSync]);

  const speakBannerText = (bannerId: string, text: string) => {
    speakWithVoiceConfig(text, voiceConfig, {
      onStart: () => setIsSpeakingBanner(true),
      onEnd: () => {
        setIsSpeakingBanner(false);
      },
      onError: () => {
        setIsSpeakingBanner(false);
      },
    });
    void bannerId;
  };

  const handleToggleSpeakBanner = () => {
    if (!hudBanner) return;
    if (isSpeakingBanner) {
      stopSpeechSynthesis();
      setIsSpeakingBanner(false);
      return;
    }
    speakBannerText(hudBanner.id, hudBanner.text);
  };

  const handleDismissOrCancelHud = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (localTimerRef.current) {
      window.clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
    }
    stopSpeechSynthesis();
    setIsSpeakingBanner(false);
    if (isListeningVoice && voiceRecRef.current) {
      suppressVoiceErrorRef.current = true;
      try {
        voiceRecRef.current.stop();
      } catch {
        // Ignore stop error
      }
      setIsListeningVoice(false);
      setLiveTranscript('');
    }
    setPendingStatus(null);
    setPendingShare(null);
    setIsDraftComposerOpen(false);
    setIsAnswerExpanded(false);
    setHudBanner(null);
  };

  const pushHudResult = (next: HudBannerState) => {
    setPendingStatus(null);
    setHudBanner(next);
    setIsAnswerExpanded(false);
    setIsDraftComposerOpen(false);
    setCopiedBannerText(false);
    setReminderSavedBannerId(null);
    setHudPhoneInput(next.phone || '');
    setHudDraftInput(
      next.draftMessage !== undefined
        ? next.draftMessage
        : next.actionCard?.messageBody || ''
    );
    setCopiedDraft(false);
    if (!next.isError && !next.sharePreviewUrl && next.text.trim()) {
      setLastShortReply({
        id: next.id,
        text: next.text.trim().slice(0, MAX_STORED_REPLY_CHARS),
        causeLabel: next.causeLabel,
        updatedAt: new Date().toISOString(),
      });
    }
    if (!next.isError && voiceConfig.autoSpeak) {
      speakBannerText(next.id, next.text);
    }
  };

  const handleToggleDockToEdge = (forceDock?: boolean) => {
    wakeBubble();
    setIsSecondaryMenuOpen(false);
    setIsHudBarOpen(false);
    setPosition((prev) => ({
      ...prev,
      docked: typeof forceDock === 'boolean' ? forceDock : !prev.docked,
    }));
  };

  const handleCopyBannerText = async () => {
    const value = (hudBanner?.text || pendingShare?.text || '').trim();
    if (!value) return;
    const copied = await copyTextSafely(value);
    if (copied) {
      setCopiedBannerText(true);
      window.setTimeout(() => setCopiedBannerText(false), 1800);
    }
  };

  const handleOpenInlineDraft = () => {
    if (!hudBanner) return;
    setIsDraftComposerOpen(true);
    setIsAnswerExpanded(true);
    if (!hudDraftInput.trim()) {
      const seed = (pendingShare?.text || hudBanner.text || '').trim();
      setHudDraftInput(seed.slice(0, 320));
    }
    if (!hudBanner.targetApp) {
      setHudBanner({
        ...hudBanner,
        targetApp: 'whatsapp',
        targetAppLabel: 'WhatsApp',
        appUnspecified: true,
        draftMessage: hudDraftInput.trim() || hudBanner.text.slice(0, 320),
      });
    }
  };

  const handleCreateQuickReminder = () => {
    if (!hudBanner) return;
    const snippet = (pendingShare?.text || hudBanner.text || '').trim();
    if (!snippet) return;
    if (!onQuickCreateReminder) {
      setReminderSavedBannerId(hudBanner.id);
      return;
    }
    const res = onQuickCreateReminder(snippet, 'Plus tard');
    if (res.saved) {
      setReminderSavedBannerId(hudBanner.id);
      if (
        res.notificationStatus === 'denied' ||
        res.notificationStatus === 'blocked'
      ) {
        setHudBanner((curr) =>
          curr
            ? {
                ...curr,
                showNotifSettingsLink: true,
                causeLabel:
                  res.notificationStatus === 'blocked'
                    ? 'Rappel local · Notifs bloquées'
                    : 'Rappel local · Notifs désactivées',
              }
            : curr
        );
      } else {
        setHudBanner((curr) =>
          curr
            ? {
                ...curr,
                causeLabel:
                  res.notificationStatus === 'granted'
                    ? 'Rappel enregistré'
                    : 'Rappel enregistré localement',
              }
            : curr
        );
      }
    }
  };

  const analyzeImagePayload = async (
    payload: SharedIncomingPayload,
    question?: string
  ) => {
    wakeBubble();
    setIsSecondaryMenuOpen(false);
    setIsHudBarOpen(false);
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPendingShare(payload);
    setPendingStatus(
      payload.kind === 'image'
        ? 'Analyse de l’image…'
        : 'Analyse du contenu partagé…'
    );
    setHudBanner({
      id: createBubbleId(),
      text:
        payload.text ||
        (payload.kind === 'image'
          ? 'Analyse en cours…'
          : 'Lecture du texte partagé…'),
      sharePreviewUrl: payload.previewDataUrl,
      causeLabel: payload.sourceApp || 'Contenu partagé',
    });

    if (isOfflineNow()) {
      setIsOffline(true);
      pushHudResult({
        id: createBubbleId(),
        text: OFFLINE_FALLBACK_MESSAGE,
        causeLabel: 'Hors ligne · Mode local actif',
        sharePreviewUrl: payload.previewDataUrl,
      });
      return;
    }

    const contactsAllowed = permissions.contacts !== 'denied';
    const userQuestion =
      question?.trim() ||
      (payload.kind === 'image'
        ? 'Explique brièvement ce que montre cette image ou capture.'
        : `Résume brièvement ce texte :\n${payload.text ?? ''}`);

    try {
      const data = await interpretWithAgent(
        {
          message: userQuestion,
          localTime: new Date().toLocaleString('fr-FR'),
          savedContacts: contactsAllowed ? contacts : [],
          activeMode: 'scan',
          detailLevel: 'concise',
          recentMemory: shortMemory.slice(-6).map((item) => ({
            role: item.role,
            text: item.text,
            mode: item.mode,
          })),
          hasUserQuestion: true,
          imageBase64: payload.imageBase64,
          imageMimeType: payload.imageMimeType,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;

      const replyText =
        data.reply || data.summary || 'Voici ce que j’ai relevé.';
      pushHudResult({
        id: createBubbleId(),
        text: replyText,
        isAnswer: true,
        sourcePrompt: userQuestion,
        detailLevel: 'concise',
        sharePreviewUrl: payload.previewDataUrl,
        causeLabel:
          payload.kind === 'image' ? 'Capture analysée' : 'Partage analysé',
      });
      onRecordMessagePair?.(
        payload.kind === 'image' ? '[Capture/Image partagée]' : userQuestion,
        replyText,
        undefined,
        'scan'
      );
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const errInfo = extractClientErrorInfo(err);
      pushHudResult({
        id: createBubbleId(),
        text: errInfo.message,
        causeLabel: errInfo.causeLabel,
        technicalDetails: errInfo.technicalDetails,
        isError: true,
        sharePreviewUrl: payload.previewDataUrl,
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleShareFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const read = await readImageFileAsBase64(file);
      if (!read.base64) return;
      const payload: SharedIncomingPayload = {
        kind: 'image',
        title: file.name,
        imageBase64: read.base64,
        imageMimeType: read.mimeType,
        previewDataUrl: read.previewDataUrl,
        sourceApp: 'Import rapide',
        receivedAt: new Date().toISOString(),
      };
      void analyzeImagePayload(payload);
    } catch {
      pushHudResult({
        id: createBubbleId(),
        text: 'Impossible de lire cette image. Essayez un autre fichier.',
        causeLabel: 'Import image',
        isError: true,
      });
    }
  };

  const handleAnalyzeOneShotCapture = async () => {
    wakeBubble();
    setIsSecondaryMenuOpen(false);
    setIsHudBarOpen(false);
    setPosition((prev) => (prev.docked ? { ...prev, docked: false } : prev));

    if (
      permissions.screenScan === 'denied' ||
      permissions.screenScan === 'blocked'
    ) {
      pushHudResult({
        id: createBubbleId(),
        text: 'Capture ponctuelle bloquée. Vous pouvez choisir une image manuellement ou ouvrir les réglages.',
        causeLabel: 'Capture · Autorisation requise',
        showOverlaySettingsLink: permissions.overlay !== 'granted',
        suggestOpenChat: true,
      });
      return;
    }

    const screenInfo = screenAssistantBridge.getAvailability();
    if (screenInfo.hasNativeScreenPlugin) {
      setPendingStatus('Capture ponctuelle…');
      try {
        const res = await screenAssistantBridge.captureOrExplainScreen();
        if (res.mode === 'native' && res.imageBase64) {
          void analyzeImagePayload({
            kind: 'image',
            imageBase64: res.imageBase64,
            imageMimeType: res.imageMimeType || 'image/jpeg',
            previewDataUrl:
              res.previewDataUrl ||
              `data:${res.imageMimeType || 'image/jpeg'};base64,${res.imageBase64}`,
            text: res.extractedText,
            sourceApp: 'Capture écran Android',
            receivedAt: new Date().toISOString(),
          });
          return;
        }
        if (res.mode === 'native' && res.extractedText) {
          void analyzeImagePayload({
            kind: 'text',
            text: res.extractedText,
            sourceApp: 'Lecture écran ponctuelle',
            receivedAt: new Date().toISOString(),
          });
          return;
        }
      } catch {
        setPendingStatus(null);
      }
    }

    // Web one-shot screen frame (never continuous), else fall back cleanly to file picker
    const runtime = getRuntimePlatformInfo();
    if (runtime.supportsDisplayCapture) {
      setPendingStatus('Sélectionnez la fenêtre à capturer…');
      try {
        const frame = await captureSingleScreenFrame();
        if (frame.base64) {
          void analyzeImagePayload({
            kind: 'image',
            imageBase64: frame.base64,
            imageMimeType: frame.mimeType,
            previewDataUrl: frame.previewDataUrl,
            sourceApp: 'Capture ponctuelle',
            receivedAt: new Date().toISOString(),
          });
          return;
        }
      } catch {
        setPendingStatus(null);
        // Clean calm fallback to image file selector (no red error spam on cancel)
        pushHudResult({
          id: createBubbleId(),
          text: 'Capture annulée. Importez une capture ou image depuis votre galerie si besoin.',
          causeLabel: 'Repli import image',
        });
        return;
      }
    }

    setPendingStatus(null);
    fileInputRef.current?.click();
  };

  const handleExpandAnswer = async () => {
    if (!hudBanner) return;
    setIsAnswerExpanded(true);

    // If we already have a detailed response or no AI prompt, just expand visually in-place
    if (
      hudBanner.detailLevel === 'detailed' ||
      !hudBanner.sourcePrompt ||
      hudBanner.sharePreviewUrl ||
      isOfflineNow()
    ) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setPendingStatus('Développement de la réponse…');

    try {
      const streamRes = await interpretWithAgentStream(
        {
          message: hudBanner.sourcePrompt,
          localTime: new Date().toLocaleString('fr-FR'),
          savedContacts: permissions.contacts !== 'denied' ? contacts : [],
          activeMode: 'bulle',
          detailLevel: 'detailed',
          recentMemory: shortMemory.slice(-10).map((item) => ({
            role: item.role,
            text: item.text,
            mode: item.mode,
          })),
          hasUserQuestion: true,
        },
        {
          signal: controller.signal,
          onDelta: (accumulated) => {
            if (!accumulated || controller.signal.aborted) return;
            setPendingStatus(null);
            setHudBanner((curr) =>
              curr
                ? {
                    ...curr,
                    text: accumulated,
                    detailLevel: 'detailed',
                    isAnswer: true,
                  }
                : curr
            );
          },
        }
      );
      if (controller.signal.aborted) return;
      const expandedText = streamRes.reply || hudBanner.text;
      setPendingStatus(null);
      setHudBanner((curr) =>
        curr
          ? {
              ...curr,
              text: expandedText,
              detailLevel: 'detailed',
              isAnswer: true,
            }
          : curr
      );
      setIsAnswerExpanded(true);
      onRecordMessagePair?.(
        `Approfondis : ${hudBanner.sourcePrompt}`,
        expandedText,
        undefined,
        'bulle'
      );
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setPendingStatus(null);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleCopyDraft = async () => {
    const textToCopy = hudDraftInput.trim();
    if (!textToCopy) return;
    const copied = await copyTextSafely(textToCopy);
    if (copied) {
      setCopiedDraft(true);
      window.setTimeout(() => setCopiedDraft(false), 1800);
    } else {
      setCopiedDraft(false);
    }
  };

  const handleApplyHudPhone = () => {
    if (!hudBanner?.recipient) return;
    const cleaned = sanitizePhoneForUri(hudPhoneInput);
    if (cleaned.replace(/\D/g, '').length < 6) return;
    onSaveContact?.(hudBanner.recipient, hudPhoneInput.trim());
    const nextAction = hudBanner.intentAction || 'whatsapp';
    const nextCard: ActionCardData = {
      id: hudBanner.actionCard?.id || createBubbleId(),
      actionType: nextAction,
      title:
        nextAction === 'appel'
          ? `Appeler ${hudBanner.recipient}`
          : nextAction === 'message'
            ? `Message à ${hudBanner.recipient}`
            : `WhatsApp à ${hudBanner.recipient}`,
      status: 'pending',
      recipient: hudBanner.recipient,
      phone: hudPhoneInput.trim(),
      messageBody: hudDraftInput.trim(),
    };
    setHudBanner({
      ...hudBanner,
      text: `Numéro enregistré pour ${hudBanner.recipient}. Action prête.`,
      missingContact: false,
      phone: hudPhoneInput.trim(),
      draftMessage: hudDraftInput.trim(),
      actionCard: nextCard,
    });
  };

  const executeBubbleCommand = async (rawCommand: string) => {
    const clean = rawCommand.trim();
    if (!clean) return;
    wakeBubble();
    setIsSecondaryMenuOpen(false);
    setIsHudBarOpen(false);

    // Abort any earlier in-flight action cleanly
    abortControllerRef.current?.abort();
    if (localTimerRef.current) {
      window.clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
    }

    const contactsAllowed = permissions.contacts !== 'denied';
    const routed = routeBubbleIntent(
      clean,
      contacts,
      contactsAllowed,
      userFirstName
    );

    // Zero-latency instant reply (no spinner, no timeout, no network call)
    if (routed.kind === 'instant_reply' && routed.localMatch) {
      const replyText = routed.localMatch.reply;
      pushHudResult({
        id: createBubbleId(),
        text: replyText,
        isAnswer: true,
      });
      onRecordMessagePair?.(clean, replyText, undefined, 'bulle');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setHudBanner(null);
    setPendingStatus(routed.statusLabel);

    const recentMemoryPayload = shortMemory.slice(-10).map((item) => ({
      role: item.role,
      text: item.text,
      mode: item.mode,
    }));

    try {
      if (routed.kind === 'local_action' && routed.localMatch) {
        const match = routed.localMatch;
        const resolvedApp: DraftTargetApp | undefined =
          match.targetApp ??
          (match.intentAction === 'whatsapp'
            ? 'whatsapp'
            : match.intentAction === 'message'
              ? 'sms'
              : undefined);
        const resolvedAppLabel =
          match.targetAppLabel ??
          (resolvedApp === 'whatsapp'
            ? 'WhatsApp'
            : resolvedApp === 'sms'
              ? 'SMS'
              : undefined);
        const isDraftAction =
          match.intentAction === 'whatsapp' ||
          match.intentAction === 'message' ||
          Boolean(match.targetApp);
        const showWebNote = isWebPreview && resolvedApp === 'whatsapp';

        pushHudResult({
          id: createBubbleId(),
          text: match.reply,
          actionCard: match.card,
          missingContact: match.missingContact,
          intentAction: match.intentAction,
          targetApp: resolvedApp,
          targetAppLabel: resolvedAppLabel,
          appUnspecified: match.appUnspecified,
          recipient: match.recipient,
          phone: match.card?.phone,
          draftMessage:
            match.draftMessage !== undefined
              ? match.draftMessage
              : isDraftAction
                ? ''
                : undefined,
          webFallback: showWebNote,
          causeLabel: showWebNote
            ? 'Brouillon prêt · Aperçu web'
            : isDraftAction && resolvedAppLabel
              ? `Brouillon ${resolvedAppLabel}`
              : undefined,
        });
        if (match.recipient) {
          onRecordFrequentContact?.(match.recipient);
        }
        onRecordMessagePair?.(
          clean,
          match.reply,
          match.card,
          'bulle'
        );
        return;
      }

      if (routed.kind === 'screen_scan') {
        if (
          permissions.screenScan === 'denied' ||
          permissions.screenScan === 'blocked'
        ) {
          pushHudResult({
            id: createBubbleId(),
            text: 'Lecture d’écran en pause. Ouvrez le chat pour joindre une image ou poser votre question.',
            suggestOpenChat: true,
          });
          return;
        }

        const captureRes = await screenAssistantBridge.captureOrExplainScreen(
          controller.signal
        );
        if (controller.signal.aborted) return;

        const isGenericScanOnly = GENERIC_BUBBLE_SCAN_REGEX.test(clean);

        if (captureRes.mode === 'native') {
          const userQuestion = isGenericScanOnly ? '' : clean;
          const promptForAi = captureRes.extractedText
            ? `${userQuestion ? `${userQuestion}\n\n` : ''}Texte lu à l’écran :\n${captureRes.extractedText}`
            : userQuestion;

          const data = await interpretWithAgent(
            {
              message: promptForAi,
              localTime: new Date().toLocaleString('fr-FR'),
              savedContacts: contactsAllowed ? contacts : [],
              activeMode: 'scan',
              recentMemory: recentMemoryPayload,
              hasUserQuestion:
                Boolean(userQuestion) || Boolean(captureRes.extractedText),
              imageBase64: captureRes.imageBase64,
              imageMimeType: captureRes.imageMimeType,
            },
            controller.signal
          );
          if (controller.signal.aborted) return;

          const showCard =
            !data.needsClarification &&
            !data.isGeneralAnswer &&
            data.actionType !== 'note';

          const card: ActionCardData | undefined = showCard
            ? {
                id: createBubbleId(),
                actionType: data.actionType || 'identifier',
                title: data.title || data.identifiedTitle || 'Écran analysé',
                status: 'pending',
                identifiedTitle: data.identifiedTitle,
                mediaKind: data.mediaKind,
                summary: data.summary,
                searchQuery: data.searchQuery,
                appName: data.appName,
                appUrl: data.appUrl,
              }
            : undefined;
          const replyText =
            data.reply ||
            data.summary ||
            'Voici ce qui est visible sur cet écran.';

          pushHudResult({
            id: createBubbleId(),
            text: replyText,
            actionCard: card,
          });
          onRecordMessagePair?.(clean, replyText, card, 'scan');
          return;
        }

        // Direct fallback in web preview: answer immediately if there's a clue, else crisp 1-line notice
        const hasSpecificClue =
          !isGenericScanOnly &&
          clean
            .replace(
              /(?:adrien|scan(?:ner?|s|ne|nez)?|lis|lire|explique(?:r)?|analyse(?:r)?|identifie(?:r)?|mon|l['’]|cet|[eé]crans?|ce\s+qui\s+est|[àa])/gi,
              ''
            )
            .trim().length > 4;

        if (hasSpecificClue) {
          const data = await interpretWithAgent(
            {
              message: clean,
              localTime: new Date().toLocaleString('fr-FR'),
              savedContacts: contactsAllowed ? contacts : [],
              activeMode: 'scan',
              recentMemory: recentMemoryPayload,
              hasUserQuestion: true,
            },
            controller.signal
          );
          if (controller.signal.aborted) return;

          const replyText = data.reply || 'Voici mon explication.';
          const showCard =
            !data.needsClarification &&
            !data.isGeneralAnswer &&
            Boolean(data.actionType) &&
            data.actionType !== 'note';
          const card: ActionCardData | undefined = showCard
            ? {
                id: createBubbleId(),
                actionType: data.actionType!,
                title: data.title || 'Résultat',
                status: 'pending',
                identifiedTitle: data.identifiedTitle,
                summary: data.summary,
                searchQuery: data.searchQuery,
                appName: data.appName,
                appUrl: data.appUrl,
              }
            : undefined;

          pushHudResult({
            id: createBubbleId(),
            text: replyText,
            actionCard: card,
          });
          onRecordMessagePair?.(clean, replyText, card, 'scan');
          return;
        }

        const compactNotice =
          'Capture système prête sur Android. Posez votre question ou ouvrez le chat pour une image.';
        pushHudResult({
          id: createBubbleId(),
          text: compactNotice,
        });
        onRecordMessagePair?.(clean, compactNotice, undefined, 'scan');
        return;
      }

      // Calm offline fallback before any AI network request
      if (isOfflineNow()) {
        pushHudResult({
          id: createBubbleId(),
          text: OFFLINE_FALLBACK_MESSAGE,
          retryPrompt: clean,
          causeLabel: 'Hors ligne · Mode local actif',
        });
        return;
      }

      // Default: direct AI chat reply displayed immediately via streaming in bottom HUD banner
      const bubblePayload = {
        message: clean,
        localTime: new Date().toLocaleString('fr-FR'),
        savedContacts: contactsAllowed ? contacts : [],
        activeMode: 'bulle' as const,
        recentMemory: recentMemoryPayload,
        hasUserQuestion: true,
      };

      if (shouldUseFastTextStream(bubblePayload)) {
        const streamHudId = createBubbleId();
        const streamResDetailGuess: 'concise' | 'detailed' = 'concise';
        const streamRes = await interpretWithAgentStream(bubblePayload, {
          signal: controller.signal,
          onDelta: (accumulated) => {
            if (!accumulated || controller.signal.aborted) return;
            setPendingStatus(null);
            setHudBanner({
              id: streamHudId,
              text: accumulated,
              isAnswer: true,
              sourcePrompt: clean,
              detailLevel: streamResDetailGuess,
            });
          },
        });
        if (controller.signal.aborted) return;

        const finalReply = streamRes.reply || 'Voici la réponse d’Adrien.';
        const suggestsPanel =
          /\b(?:panneau\s+complet|ouvre\s+adrien|capture|scanner?\s+l['’]?[eé]cran|application\s+concern[eé]e|autre\s+appli)\b/i.test(
            finalReply
          );
        pushHudResult({
          id: streamHudId,
          text: finalReply,
          isAnswer: true,
          sourcePrompt: clean,
          detailLevel: streamRes.detailLevel ?? 'concise',
          suggestOpenChat: suggestsPanel,
        });
        onRecordMessagePair?.(clean, finalReply, undefined, 'bulle');
        return;
      }

      const data = await interpretWithAgent(bubblePayload, controller.signal);
      if (controller.signal.aborted) return;

      let resolvedRecipient = data.recipient;
      let resolvedPhone = data.phone;
      if (contactsAllowed && resolvedRecipient) {
        const matched = findContactByName(contacts, resolvedRecipient);
        if (matched) {
          resolvedRecipient = matched.name;
          if (!resolvedPhone) resolvedPhone = matched.phone;
        }
      }
      if (resolvedRecipient) {
        onRecordFrequentContact?.(resolvedRecipient);
      }

      const showCard =
        !data.needsClarification &&
        !data.isGeneralAnswer &&
        Boolean(data.actionType) &&
        data.actionType !== 'note';

      const card: ActionCardData | undefined = showCard
        ? {
            id: createBubbleId(),
            actionType: data.actionType!,
            title: data.title || 'Action proposée',
            status: 'pending',
            recipient: resolvedRecipient,
            phone: resolvedPhone,
            messageBody: data.messageBody,
            reminderText: data.reminderText,
            reminderTime: data.reminderTime,
            appName: data.appName,
            appUrl: data.appUrl,
            identifiedTitle: data.identifiedTitle,
            summary: data.summary,
            searchQuery: data.searchQuery,
          }
        : undefined;

      const replyText = data.reply || 'Voici la réponse d’Adrien.';
      const isWaFromAi = data.actionType === 'whatsapp';
      const isMsgFromAi = data.actionType === 'message';
      const aiMissingContact =
        Boolean(resolvedRecipient) &&
        !resolvedPhone &&
        (isWaFromAi || data.actionType === 'appel' || isMsgFromAi);
      const aiTargetApp: DraftTargetApp | undefined = isWaFromAi
        ? 'whatsapp'
        : isMsgFromAi
          ? 'sms'
          : undefined;
      const suggestsPanel =
        /\b(?:panneau\s+complet|ouvre\s+adrien|capture|scanner?\s+l['’]?[eé]cran)\b/i.test(
          replyText
        );
      pushHudResult({
        id: createBubbleId(),
        text: aiMissingContact
          ? `Écris à ${resolvedRecipient} sur ${isWaFromAi ? 'WhatsApp' : 'SMS'} — saisis son numéro ou ouvre Contacts.`
          : replyText,
        actionCard: card,
        isAnswer: !card && !aiMissingContact,
        missingContact: aiMissingContact,
        intentAction:
          data.actionType === 'whatsapp' ||
          data.actionType === 'message' ||
          data.actionType === 'appel'
            ? data.actionType
            : undefined,
        targetApp: aiTargetApp,
        targetAppLabel: isWaFromAi ? 'WhatsApp' : isMsgFromAi ? 'SMS' : undefined,
        recipient: resolvedRecipient,
        phone: resolvedPhone,
        draftMessage: isWaFromAi || isMsgFromAi ? data.messageBody || '' : undefined,
        webFallback: isWebPreview && isWaFromAi,
        causeLabel:
          isWebPreview && isWaFromAi
            ? 'Brouillon prêt · Aperçu web'
            : aiTargetApp
              ? `Brouillon ${isWaFromAi ? 'WhatsApp' : 'SMS'}`
              : undefined,
        suggestOpenChat: suggestsPanel,
      });
      onRecordMessagePair?.(clean, replyText, card, 'bulle');
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      const errInfo = extractClientErrorInfo(err);

      pushHudResult({
        id: createBubbleId(),
        text: errInfo.message,
        causeLabel: errInfo.causeLabel,
        technicalDetails: errInfo.technicalDetails,
        isError: true,
        retryPrompt: clean,
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const switchToKeyboardFallback = (
    noteText: string,
    causeLabel = 'Repli clavier actif',
    showMicSettingsLink = false
  ) => {
    setIsListeningVoice(false);
    setLiveTranscript('');
    setIsHudBarOpen(true);
    setIsSecondaryMenuOpen(false);
    setHudBanner({
      id: createBubbleId(),
      text: noteText,
      causeLabel,
      isError: false,
      showMicSettingsLink,
    });
    window.setTimeout(() => {
      quickInputRef.current?.focus();
    }, 60);
  };

  const launchSpeechRecognitionNow = () => {
    const SpeechRec = getSpeechRec();
    if (!SpeechRec) {
      switchToKeyboardFallback(
        'Dictée vocale indisponible ici. Écrivez votre demande au clavier.'
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'fr-FR';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      voiceTranscriptRef.current = '';
      setLiveTranscript('');
      setHudBanner(null);
      setIsHudBarOpen(false);
      setIsSecondaryMenuOpen(false);

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0]?.transcript ?? '';
        }
        const cleaned = transcript.trimStart();
        voiceTranscriptRef.current = cleaned;
        setLiveTranscript(cleaned);
        setQuickPrompt(cleaned);
      };

      rec.onerror = () => {
        setIsListeningVoice(false);
        const spoken = voiceTranscriptRef.current.trim();
        setLiveTranscript('');
        if (suppressVoiceErrorRef.current) {
          suppressVoiceErrorRef.current = false;
          return;
        }
        if (!spoken) {
          switchToKeyboardFallback(
            'Écoute interrompue. Vous pouvez taper votre demande ci-dessous.'
          );
        }
      };

      rec.onend = () => {
        suppressVoiceErrorRef.current = false;
        setIsListeningVoice(false);
        const spoken = voiceTranscriptRef.current.trim();
        voiceTranscriptRef.current = '';
        setLiveTranscript('');
        if (spoken) {
          setQuickPrompt('');
          void executeBubbleCommand(spoken);
        }
      };

      voiceRecRef.current = rec;
      setIsListeningVoice(true);
      rec.start();
    } catch {
      switchToKeyboardFallback(
        'Dictée vocale indisponible ici. Écrivez votre demande au clavier.'
      );
    }
  };

  const handleToggleMiniVoice = async () => {
    wakeBubble();
    if (isListeningVoice && voiceRecRef.current) {
      try {
        voiceRecRef.current.stop();
      } catch {
        // Ignore stop error
      }
      setIsListeningVoice(false);
      return;
    }

    // Check browser support first — zero OS prompt if unsupported (e.g. Safari iOS WebView)
    const SpeechRec = getSpeechRec();
    if (!SpeechRec) {
      switchToKeyboardFallback(
        'Dictée vocale indisponible sur ce navigateur. Saisissez votre demande au clavier.'
      );
      return;
    }

    // Strict least-privilege: never trigger mic prompt unless the user just tapped
    if (permissions.microphone === 'granted') {
      launchSpeechRecognitionNow();
      return;
    }

    if (
      permissions.microphone === 'denied' ||
      permissions.microphone === 'blocked'
    ) {
      const isBlocked = permissions.microphone === 'blocked';
      switchToKeyboardFallback(
        isBlocked
          ? 'Micro bloqué (« Ne plus demander »). Écrivez au clavier ou ouvrez les réglages.'
          : 'Micro désactivé. Saisissez votre demande au clavier.',
        isBlocked ? 'Micro bloqué · Repli clavier' : 'Repli clavier actif',
        isBlocked
      );
      return;
    }

    if (onRequestMicPermission) {
      onRequestMicPermission((decision) => {
        if (decision === 'granted') {
          launchSpeechRecognitionNow();
        } else {
          const isBlocked = decision === 'blocked';
          switchToKeyboardFallback(
            isBlocked
              ? 'Micro bloqué. Écrivez au clavier ou ouvrez les réglages.'
              : 'Repli clavier actif (micro désactivé).',
            isBlocked ? 'Micro bloqué · Repli clavier' : 'Repli clavier actif',
            isBlocked
          );
        }
      });
      return;
    }

    const perm = await verifyAndRequestPermissionAtAction('microphone');
    if (perm.decision === 'granted') {
      launchSpeechRecognitionNow();
      return;
    }
    const isBlocked = perm.decision === 'blocked';
    switchToKeyboardFallback(
      isBlocked
        ? 'Micro bloqué (« Ne plus demander »). Écrivez au clavier ou ouvrez les réglages.'
        : 'Micro non autorisé. Saisissez votre demande au clavier.',
      isBlocked ? 'Micro bloqué · Repli clavier' : 'Repli clavier actif',
      isBlocked
    );
  };

  const handleBubbleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickPrompt.trim();
    if (!trimmed) return;
    setQuickPrompt('');
    void executeBubbleCommand(trimmed);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    wakeBubble();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture restriction
    }
    dragMetaRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: currentLeftPx,
      originY: currentTopPx,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const meta = dragMetaRef.current;
    if (!meta.active) return;

    const dx = e.clientX - meta.startX;
    const dy = e.clientY - meta.startY;
    if (!meta.moved && Math.hypot(dx, dy) < 6) return;

    if (!meta.moved) {
      meta.moved = true;
      setIsDragging(true);
    }

    const clampedX = Math.min(
      Math.max(-DOCK_DRAG_OVERSHOOT_PX, meta.originX + dx),
      Math.max(12, viewport.width - bubbleSize + DOCK_DRAG_OVERSHOOT_PX)
    );
    const clampedY = Math.min(
      Math.max(HEADER_SAFE_TOP, meta.originY + dy),
      maxTopPx
    );
    setDragCoords({ x: clampedX, y: clampedY });
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const meta = dragMetaRef.current;
    if (!meta.active) return;
    meta.active = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release error
    }

    if (!meta.moved) {
      setIsDragging(false);
      setDragCoords(null);
      // If tucked at edge, first tap smoothly undocks back into view
      if (position.docked) {
        handleToggleDockToEdge(false);
        return;
      }
      // Direct tap-to-listen voice without intermediate mic button or forced keyboard
      void handleToggleMiniVoice();
      return;
    }

    const finalX = dragCoords ? dragCoords.x : meta.originX;
    const finalY = dragCoords ? dragCoords.y : meta.originY;
    const centerX = finalX + bubbleSize / 2;
    const nextSide: 'left' | 'right' =
      centerX < viewport.width / 2 ? 'left' : 'right';
    const span = Math.max(1, maxTopPx - HEADER_SAFE_TOP);
    const nextRatio = Math.min(
      1,
      Math.max(0, (finalY - HEADER_SAFE_TOP) / span)
    );

    // Edge dock gesture: pulling firmly toward left or right border tucks the bubble into a thin edge tab
    const pushedLeftEdge = finalX <= 0;
    const pushedRightEdge = finalX >= viewport.width - bubbleSize;
    const nextDocked = pushedLeftEdge || pushedRightEdge;

    const nextPos: BubblePosition = {
      side: nextSide,
      yRatio: nextRatio,
      docked: nextDocked,
    };
    setPosition(nextPos);
    setIsDragging(false);
    setDragCoords(null);
    wakeBubble();
  };

  const bubbleOpacity = position.docked
    ? 0.72
    : isIdleDiscreet && !isHudBarOpen && !isDragging && !isBusy
      ? Math.min(config.idleOpacity, 0.56)
      : undefined;

  const effectivePhone = sanitizePhoneForUri(hudPhoneInput || hudBanner?.phone);
  const activeDraftApp: DraftTargetApp | undefined =
    hudBanner?.targetApp ??
    (hudBanner?.intentAction === 'whatsapp' ||
    hudBanner?.actionCard?.actionType === 'whatsapp'
      ? 'whatsapp'
      : hudBanner?.intentAction === 'message'
        ? 'sms'
        : undefined);
  const showDraftControls =
    !pendingStatus &&
    !isListeningVoice &&
    Boolean(hudBanner) &&
    (Boolean(activeDraftApp) || isDraftComposerOpen);

  const canExpandBanner =
    !pendingStatus &&
    !isListeningVoice &&
    Boolean(hudBanner) &&
    !hudBanner?.isError &&
    !hudBanner?.sharePreviewUrl &&
    !isAnswerExpanded &&
    ((hudBanner?.detailLevel !== 'detailed' && Boolean(hudBanner?.sourcePrompt)) ||
      (hudBanner?.text.length ?? 0) > 150);

  const showQuickChips =
    !pendingStatus &&
    !isListeningVoice &&
    Boolean(hudBanner) &&
    !hudBanner?.isError;

  const missingPermissionTarget: PermissionKey | null =
    permissions.microphone === 'blocked' || permissions.microphone === 'denied'
      ? 'microphone'
      : permissions.overlay === 'blocked' || permissions.overlay === 'denied'
        ? 'overlay'
        : permissions.notifications === 'blocked' ||
            permissions.notifications === 'denied'
          ? 'notifications'
          : null;

  const hudActionHref = hudBanner?.actionCard
    ? buildActionHref({
        ...hudBanner.actionCard,
        phone: hudPhoneInput.trim() || hudBanner.actionCard.phone,
        messageBody: hudDraftInput.trim() || hudBanner.actionCard.messageBody,
      })
    : null;
  const multiAppDraftLink = activeDraftApp
    ? buildMultiAppDraftUrl(activeDraftApp, {
        phone: hudPhoneInput.trim() || hudBanner?.phone,
        recipient: hudBanner?.recipient,
        messageBody: hudDraftInput,
        appLabel: hudBanner?.targetAppLabel,
      })
    : null;

  const handleSelectDraftChannel = (nextApp: DraftTargetApp, label: string) => {
    if (!hudBanner) return;
    const recipient = hudBanner.recipient || 'ce contact';
    const nextReply = hudDraftInput.trim()
      ? `Écris à ${recipient} sur ${label} : ${hudDraftInput.trim()}`
      : `Écris à ${recipient} sur ${label} — ajoute ton message avant d’envoyer.`;
    setHudBanner({
      ...hudBanner,
      text: nextReply,
      targetApp: nextApp,
      targetAppLabel: label,
      intentAction: nextApp === 'whatsapp' ? 'whatsapp' : 'message',
      appUnspecified: false,
      causeLabel:
        isWebPreview && nextApp === 'whatsapp'
          ? 'Brouillon prêt · Aperçu web'
          : `Brouillon ${label}`,
      actionCard: hudBanner.actionCard
        ? {
            ...hudBanner.actionCard,
            actionType: nextApp === 'whatsapp' ? 'whatsapp' : 'message',
            title: `Écris à ${recipient} sur ${label}`,
            appName: label,
          }
        : undefined,
    });
  };

  const showAnchoredPopover = Boolean(
    pendingStatus || isListeningVoice || hudBanner
  );
  const openMenuAbove = currentTopPx > viewport.height * 0.5;

  // Measure actual anchored popover height so vertical clamping never overflows
  useLayoutEffect(() => {
    if (!showAnchoredPopover || !popoverRef.current) return;
    const node = popoverRef.current;
    const measure = () => {
      const next = Math.ceil(node.getBoundingClientRect().height);
      if (next > 0) {
        setPopoverHeight((prev) => (Math.abs(prev - next) > 1 ? next : prev));
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(node);
      return () => ro.disconnect();
    }
    return undefined;
  }, [
    showAnchoredPopover,
    hudBanner,
    pendingStatus,
    isListeningVoice,
    showDraftControls,
    viewport.width,
  ]);

  // Compute bubble-anchored Liquid Glass popover geometry (auto side + viewport/safe-area clamp)
  const POPOVER_EDGE_PAD = 12;
  const POPOVER_GAP = 10;
  const POPOVER_SAFE_TOP = HEADER_SAFE_TOP;
  const POPOVER_SAFE_BOTTOM =
    hasBottomBar && viewport.width < 1024 ? 78 : 16;
  const bubbleCenterX = currentLeftPx + bubbleSize / 2;
  const bubbleCenterY = currentTopPx + bubbleSize / 2;
  const popoverSide: 'left' | 'right' =
    bubbleCenterX >= viewport.width / 2 ? 'left' : 'right';

  const availableBeside =
    popoverSide === 'left'
      ? currentLeftPx - POPOVER_GAP - POPOVER_EDGE_PAD
      : viewport.width -
        (currentLeftPx + bubbleSize + POPOVER_GAP) -
        POPOVER_EDGE_PAD;

  const canPlaceBeside = !isHudBarOpen && availableBeside >= 216;
  const popoverWidth = canPlaceBeside
    ? Math.min(300, Math.floor(availableBeside))
    : Math.min(300, Math.max(210, viewport.width - POPOVER_EDGE_PAD * 2));

  const rawPopoverLeft = canPlaceBeside
    ? popoverSide === 'left'
      ? currentLeftPx - POPOVER_GAP - popoverWidth
      : currentLeftPx + bubbleSize + POPOVER_GAP
    : popoverSide === 'left'
      ? currentLeftPx + bubbleSize - popoverWidth
      : currentLeftPx;

  const maxPopoverLeft = Math.max(
    POPOVER_EDGE_PAD,
    viewport.width - POPOVER_EDGE_PAD - popoverWidth
  );
  const popoverLeft = Math.round(
    Math.min(Math.max(POPOVER_EDGE_PAD, rawPopoverLeft), maxPopoverLeft)
  );

  const availableVertical = Math.max(
    140,
    viewport.height - POPOVER_SAFE_TOP - POPOVER_SAFE_BOTTOM
  );
  const popoverMaxHeight = Math.min(320, Math.floor(availableVertical * 0.68));
  const effectiveCardHeight = Math.min(popoverHeight, popoverMaxHeight);

  const desiredPopoverTop = canPlaceBeside
    ? bubbleCenterY - effectiveCardHeight / 2
    : openMenuAbove
      ? currentTopPx - POPOVER_GAP - effectiveCardHeight
      : currentTopPx + Math.max(bubbleSize, 52) + POPOVER_GAP;

  const maxPopoverTop = Math.max(
    POPOVER_SAFE_TOP,
    viewport.height - POPOVER_SAFE_BOTTOM - effectiveCardHeight
  );
  const popoverTop = Math.round(
    Math.min(Math.max(POPOVER_SAFE_TOP, desiredPopoverTop), maxPopoverTop)
  );

  const caretTopPx = Math.round(
    Math.min(
      Math.max(16, bubbleCenterY - popoverTop - 5),
      Math.max(16, effectiveCardHeight - 24)
    )
  );

  return (
    <>
      {/* Hidden image picker for quick one-shot import / Share fallback */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleShareFileSelected(e)}
        className="hidden"
        aria-hidden="true"
      />

      {/* Bubble-Anchored Liquid Glass Response Popover (auto left/right + safe-area clamp) */}
      {showAnchoredPopover && !position.docked && (
        <div
          ref={popoverRef}
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            zIndex: 43,
            left: `max(env(safe-area-inset-left, 0px), ${popoverLeft}px)`,
            top: `max(env(safe-area-inset-top, 0px), ${popoverTop}px)`,
            width: popoverWidth,
            maxWidth: 'calc(100vw - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px))',
            maxHeight: `min(${popoverMaxHeight}px, calc(100dvh - ${POPOVER_SAFE_TOP + POPOVER_SAFE_BOTTOM}px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)))`,
            transition: isDragging
              ? 'none'
              : 'left 260ms cubic-bezier(0.22, 1, 0.36, 1), top 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-auto animate-card-enter"
        >
          {/* Subtle glass pointer caret linking the popover directly to the bubble */}
          {canPlaceBeside && (
            <span
              aria-hidden="true"
              style={{ top: caretTopPx }}
              className={`absolute w-2.5 h-2.5 rotate-45 pointer-events-none z-0 bg-white/80 dark:bg-[#131720]/85 border-white/50 dark:border-white/20 ${
                popoverSide === 'left'
                  ? '-right-[5px] border-t border-r'
                  : '-left-[5px] border-b border-l'
              }`}
            />
          )}

          <div
            style={{
              maxHeight: `min(${popoverMaxHeight}px, calc(100dvh - ${POPOVER_SAFE_TOP + POPOVER_SAFE_BOTTOM}px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)))`,
            }}
            className={`relative z-10 glass-card bg-white/82 dark:bg-[#131720]/84 border border-white/50 dark:border-white/20 rounded-2xl px-3 py-2.5 shadow-xl space-y-2 overflow-y-auto overscroll-contain ${
              canPlaceBeside
                ? popoverSide === 'left'
                  ? 'rounded-tr-lg'
                  : 'rounded-tl-lg'
                : ''
            }`}
          >
            {/* Header row: status / response text + quick action icons */}
            <div className="flex items-start justify-between gap-2">
              {pendingStatus || isListeningVoice ? (
                <div className="flex items-center gap-2 min-w-0 flex-1 pt-0.5">
                  <Loader2
                    className="w-4 h-4 text-[var(--accent-text)] animate-spin shrink-0"
                    aria-hidden="true"
                  />
                  <p className="text-xs sm:text-[13px] font-medium text-[#111827] dark:text-[#F3F4F6] line-clamp-3 leading-snug">
                    {isListeningVoice
                      ? liveTranscript || 'Écoute… Parlez maintenant'
                      : pendingStatus}
                  </p>
                </div>
              ) : (
                hudBanner && (
                  <div className="flex-1 min-w-0 space-y-0.5">
                    {hudBanner.causeLabel && (
                      <p
                        className={`text-[10px] font-semibold tracking-wide uppercase ${
                          hudBanner.isError
                            ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                            : 'text-[#6B7280] dark:text-[#9CA3AF]'
                        }`}
                      >
                        {hudBanner.causeLabel}
                      </p>
                    )}
                    <p
                      className={`text-xs sm:text-[13px] font-medium leading-snug whitespace-pre-line ${
                        !isAnswerExpanded && !hudBanner.isError
                          ? 'line-clamp-3'
                          : ''
                      } ${
                        hudBanner.isError
                          ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                          : 'text-[#111827] dark:text-[#F3F4F6]'
                      }`}
                    >
                      {hudBanner.text}
                    </p>
                    {hudBanner.sharePreviewUrl && (
                      <div className="pt-1 flex items-center gap-2">
                        <img
                          src={hudBanner.sharePreviewUrl}
                          alt={hudBanner.shareLabel || 'Aperçu partagé'}
                          className="w-16 h-12 object-cover rounded-xl border border-white/50 dark:border-white/20 shrink-0"
                        />
                        {pendingShare && !pendingStatus && (
                          <button
                            type="button"
                            onClick={() => void analyzeImagePayload(pendingShare)}
                            className="min-h-[30px] px-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Camera className="w-3 h-3" aria-hidden="true" />
                            <span>Analyser</span>
                          </button>
                        )}
                      </div>
                    )}
                    {isOffline && (
                      <p className="inline-flex items-center gap-1 text-[10px] font-medium text-[#B45309] dark:text-[#FCD34D] pt-0.5">
                        <WifiOff className="w-3 h-3" aria-hidden="true" />
                        <span>Hors ligne · Mode local</span>
                      </p>
                    )}
                    {hudBanner.isError && hudBanner.technicalDetails && (
                      <details className="pt-1 text-[10px] text-[#7F1D1D] dark:text-[#FCA5A5]/90">
                        <summary className="cursor-pointer select-none font-medium hover:underline">
                          Détails techniques
                        </summary>
                        <p className="mt-1 font-mono text-[10px] leading-snug break-all bg-black/[0.04] dark:bg-white/[0.06] rounded-lg px-2 py-1">
                          {hudBanner.technicalDetails}
                        </p>
                      </details>
                    )}
                  </div>
                )
              )}

              <div className="flex items-center gap-0.5 shrink-0">
                {isListeningVoice && (
                  <button
                    type="button"
                    onClick={() => {
                      if (voiceRecRef.current) {
                        try {
                          voiceRecRef.current.stop();
                        } catch {
                          // Ignore stop error
                        }
                      }
                      voiceTranscriptRef.current = '';
                      setIsListeningVoice(false);
                      setLiveTranscript('');
                      setIsHudBarOpen(true);
                      window.setTimeout(() => quickInputRef.current?.focus(), 60);
                    }}
                    aria-label="Passer au clavier"
                    title="Clavier"
                    className="min-h-[30px] min-w-[30px] rounded-xl text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDismissOrCancelHud}
                  aria-label={
                    pendingStatus || isListeningVoice
                      ? 'Annuler et fermer'
                      : 'Fermer la réponse'
                  }
                  title={
                    pendingStatus || isListeningVoice ? 'Annuler' : 'Fermer'
                  }
                  className="min-h-[30px] min-w-[30px] rounded-xl text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Compact quick-action chips (Copier / Brouillon / Rappel / Relire / Développer) */}
            {showQuickChips && hudBanner && (
              <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => void handleCopyBannerText()}
                  className="min-h-[28px] px-2 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#111827] dark:text-[#F3F4F6] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  {copiedBannerText ? (
                    <>
                      <Check
                        className="w-3 h-3 text-[#059669]"
                        aria-hidden="true"
                      />
                      <span>Copié</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      <span>Copier</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleOpenInlineDraft}
                  className={`min-h-[28px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                    showDraftControls
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#111827] dark:text-[#F3F4F6]'
                  }`}
                >
                  <MessageSquare className="w-3 h-3" aria-hidden="true" />
                  <span>Brouillon</span>
                </button>

                <button
                  type="button"
                  onClick={handleCreateQuickReminder}
                  className={`min-h-[28px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                    reminderSavedBannerId === hudBanner.id
                      ? 'bg-[#ECFDF5] dark:bg-[#064E3B]/50 text-[#047857] dark:text-[#6EE7B7]'
                      : 'bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#111827] dark:text-[#F3F4F6]'
                  }`}
                >
                  <Bell className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {reminderSavedBannerId === hudBanner.id
                      ? 'Rappel OK'
                      : 'Rappel'}
                  </span>
                </button>

                {isSpeechSynthesisSupported() && (
                  <button
                    type="button"
                    onClick={handleToggleSpeakBanner}
                    aria-label={
                      isSpeakingBanner
                        ? 'Arrêter la lecture vocale'
                        : 'Relire la réponse'
                    }
                    className={`min-h-[28px] px-2 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      isSpeakingBanner
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'bg-black/[0.05] dark:bg-white/[0.08] text-[#111827] dark:text-[#F3F4F6] hover:bg-black/10 dark:hover:bg-white/15'
                    }`}
                  >
                    {isSpeakingBanner ? (
                      <>
                        <Square
                          className="w-2.5 h-2.5 fill-current"
                          aria-hidden="true"
                        />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3 h-3" aria-hidden="true" />
                        <span>Relire</span>
                      </>
                    )}
                  </button>
                )}

                {canExpandBanner && (
                  <button
                    type="button"
                    onClick={() => void handleExpandAnswer()}
                    className="min-h-[28px] px-2 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#111827] dark:text-[#F3F4F6] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" aria-hidden="true" />
                    <span>Développer</span>
                  </button>
                )}
              </div>
            )}

            {/* Footer actions inside anchored popover */}
            {(pendingStatus && !isListeningVoice) ||
            (!pendingStatus && !isListeningVoice && hudBanner) ? (
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                <div className="flex flex-wrap items-center gap-1">
                  {pendingStatus && !isListeningVoice && (
                    <button
                      type="button"
                      onClick={handleDismissOrCancelHud}
                      className="min-h-[30px] px-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#111827] dark:text-[#F3F4F6] text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Annuler
                    </button>
                  )}

                  {!pendingStatus &&
                    !isListeningVoice &&
                    hudBanner?.isError &&
                    hudBanner.retryPrompt && (
                      <button
                        type="button"
                        onClick={() =>
                          void executeBubbleCommand(hudBanner.retryPrompt!)
                        }
                        aria-label="Réessayer"
                        className="min-h-[30px] px-2.5 rounded-xl bg-[#FEF2F2] dark:bg-[#3B1219]/70 text-[#B91C1C] dark:text-[#FCA5A5] hover:opacity-90 inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Réessayer</span>
                      </button>
                    )}

                  {!pendingStatus &&
                    !isListeningVoice &&
                    (hudBanner?.showMicSettingsLink ||
                      hudBanner?.showNotifSettingsLink ||
                      hudBanner?.showOverlaySettingsLink) &&
                    onOpenAndroidSettings && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAndroidSettings(
                            hudBanner.showMicSettingsLink
                              ? 'microphone'
                              : hudBanner.showOverlaySettingsLink
                                ? 'overlay'
                                : 'notifications'
                          )
                        }
                        className="min-h-[30px] px-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#111827] dark:text-[#F3F4F6] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <Settings className="w-3 h-3" aria-hidden="true" />
                        <span>Réglages</span>
                      </button>
                    )}

                  {!pendingStatus &&
                    !isListeningVoice &&
                    !showDraftControls &&
                    hudActionHref?.href && (
                      <a
                        href={hudActionHref.href}
                        target={
                          hudActionHref.isExternalWeb ? '_blank' : undefined
                        }
                        rel={
                          hudActionHref.isExternalWeb
                            ? 'noopener noreferrer'
                            : undefined
                        }
                        aria-label="Ouvrir l’action"
                        className="min-h-[30px] px-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        <span>Ouvrir</span>
                      </a>
                    )}
                </div>

                <div className="flex items-center gap-1">
                  {!pendingStatus && !isListeningVoice && hudBanner && (
                    <button
                      type="button"
                      onClick={() => handleToggleDockToEdge(true)}
                      title="Réduire la bulle au bord"
                      className="min-h-[30px] px-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#5B6472] dark:text-[#9CA3AF] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {position.side === 'right' ? (
                        <ChevronRight className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>Bord</span>
                    </button>
                  )}

                  {!pendingStatus && !isListeningVoice && hudBanner && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsHudBarOpen(false);
                        setIsSecondaryMenuOpen(false);
                        onActivateCommandBar();
                      }}
                      className="min-h-[30px] px-2.5 rounded-xl bg-[var(--accent-soft)] hover:opacity-90 text-[var(--accent-text)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3" aria-hidden="true" />
                      <span>Ouvrir le fil</span>
                    </button>
                  )}
                </div>
              </div>
            ) : null}

            {/* Compact Missing Contact Row: inline phone OR open contact picker */}
            {!pendingStatus &&
              !isListeningVoice &&
              hudBanner?.missingContact &&
              hudBanner.recipient && (
                <div className="flex items-center gap-1.5 pt-0.5">
                  <input
                    type="tel"
                    inputMode="tel"
                    value={hudPhoneInput}
                    onChange={(e) => setHudPhoneInput(e.target.value)}
                    placeholder={`Numéro de ${hudBanner.recipient}…`}
                    aria-label={`Numéro de téléphone de ${hudBanner.recipient}`}
                    className="flex-1 min-w-0 min-h-[32px] px-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] border border-[#E4E7EC] dark:border-[#2A3142] text-xs text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#6B7280] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[var(--accent)]"
                  />
                  {effectivePhone.replace(/\D/g, '').length >= 6 && (
                    <button
                      type="button"
                      onClick={handleApplyHudPhone}
                      className="min-h-[32px] px-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Valider
                    </button>
                  )}
                  {onOpenContacts && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsHudBarOpen(false);
                        setIsSecondaryMenuOpen(false);
                        onOpenContacts();
                      }}
                      className="min-h-[32px] px-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 text-[#111827] dark:text-[#F3F4F6] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Contacts</span>
                    </button>
                  )}
                </div>
              )}

            {/* Clean Multi-App Draft Fallback (WhatsApp / Telegram / Mail / SMS / autre) */}
            {showDraftControls && hudBanner && (
              <div className="space-y-1.5 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                {hudBanner.appUnspecified && (
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    {(
                      [
                        ['sms', 'SMS'],
                        ['whatsapp', 'WhatsApp'],
                        ['telegram', 'Telegram'],
                        ['mail', 'Mail'],
                      ] as Array<[DraftTargetApp, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelectDraftChannel(id, label)}
                        className={`min-h-[28px] px-2 rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          activeDraftApp === id
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-black/[0.05] dark:bg-white/[0.08] text-[#111827] dark:text-[#F3F4F6] hover:bg-black/10 dark:hover:bg-white/15'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                <input
                  type="text"
                  value={hudDraftInput}
                  onChange={(e) => setHudDraftInput(e.target.value)}
                  placeholder={`Brouillon pour ${hudBanner.recipient || 'le destinataire'}…`}
                  aria-label="Brouillon du message"
                  className="w-full min-h-[32px] px-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] border border-[#E4E7EC] dark:border-[#2A3142] text-xs text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#6B7280] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[var(--accent)]"
                />
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyDraft()}
                    disabled={!hudDraftInput.trim()}
                    className="min-h-[32px] px-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15 disabled:opacity-45 text-[#111827] dark:text-[#F3F4F6] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  >
                    {copiedDraft ? (
                      <>
                        <Check
                          className="w-3.5 h-3.5 text-[#059669]"
                          aria-hidden="true"
                        />
                        <span>Copié</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copier</span>
                      </>
                    )}
                  </button>

                  {multiAppDraftLink && (
                    <a
                      href={multiAppDraftLink.href}
                      target={
                        multiAppDraftLink.isExternalWeb ? '_blank' : undefined
                      }
                      rel={
                        multiAppDraftLink.isExternalWeb
                          ? 'noopener noreferrer'
                          : undefined
                      }
                      className={`min-h-[32px] px-2.5 rounded-xl text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${
                        activeDraftApp === 'whatsapp'
                          ? 'bg-[#059669] hover:bg-[#047857]'
                          : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)]'
                      }`}
                    >
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      <span>Ouvrir {multiAppDraftLink.label}</span>
                    </a>
                  )}
                </div>
                {multiAppDraftLink && (
                  <p className="text-[10px] text-[#6B7280] dark:text-[#9CA3AF] leading-snug">
                    Si {multiAppDraftLink.label} est absente sur l’appareil, utilisez « Copier ».
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Draggable Magnetic Floating Bubble Anchor + Optional Compact Input/Mic Dock */}
      <div
        onMouseEnter={wakeBubble}
        style={{
          position: 'fixed',
          zIndex: 44,
          left: position.side === 'left' ? currentLeftPx : undefined,
          right:
            position.side === 'right'
              ? Math.max(12, viewport.width - currentLeftPx - bubbleSize)
              : undefined,
          top: currentTopPx,
          opacity: bubbleOpacity,
          transform:
            position.docked && !isDragging
              ? position.side === 'right'
                ? 'translateX(60%)'
                : 'translateX(-60%)'
              : 'translateX(0)',
          transition: isDragging
            ? 'none'
            : 'left 300ms cubic-bezier(0.22, 1, 0.36, 1), right 300ms cubic-bezier(0.22, 1, 0.36, 1), top 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`flex items-center gap-2 ${
          position.side === 'left' ? 'flex-row-reverse' : 'flex-row'
        } ${
          isIdleDiscreet && !isHudBarOpen && !isDragging && !isBusy && !position.docked
            ? 'scale-[0.86]'
            : 'scale-100'
        }`}
      >
        {/* Discreet Compact Input + Mic Capsule (zero big panel) */}
        {isHudBarOpen && !isDragging && !position.docked && (
          <div className="relative animate-card-enter">
            {/* Collapsed Secondary Menu (Capture, Chat, Avatar, Réduire, Permissions) */}
            {isSecondaryMenuOpen && (
              <div
                role="menu"
                aria-label="Menu secondaire de la bulle"
                className={`glass-card absolute ${
                  openMenuAbove ? 'bottom-full mb-2' : 'top-full mt-2'
                } ${
                  position.side === 'right' ? 'right-0' : 'left-0'
                } min-w-[208px] bg-white/95 dark:bg-[#131720]/95 backdrop-blur-md border border-[#E4E7EC] dark:border-[#232938] rounded-2xl p-1.5 shadow-xl flex flex-col gap-0.5 z-50 animate-card-enter`}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleAnalyzeOneShotCapture()}
                  className="min-h-[38px] px-3 rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                >
                  <Camera
                    className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Analyser une capture</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsSecondaryMenuOpen(false);
                    setIsHudBarOpen(false);
                    onActivateCommandBar();
                  }}
                  className="min-h-[38px] px-3 rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                >
                  <MessageSquare
                    className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Ouvrir le fil</span>
                </button>

                {lastShortReply && !hudBanner && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsSecondaryMenuOpen(false);
                      setIsHudBarOpen(false);
                      setHudBanner({
                        id: lastShortReply.id,
                        text: lastShortReply.text,
                        causeLabel:
                          lastShortReply.causeLabel || 'Dernière réponse',
                        isAnswer: true,
                      });
                    }}
                    className="min-h-[38px] px-3 rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw
                      className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Dernière réponse</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsSecondaryMenuOpen(false);
                    setIsHudBarOpen(false);
                    onOpenAvatarCustomizer();
                  }}
                  className="min-h-[38px] px-3 rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                >
                  <Palette
                    className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Avatar</span>
                </button>

                {onToggleOverlayService && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsSecondaryMenuOpen(false);
                      setIsHudBarOpen(false);
                      onToggleOverlayService();
                    }}
                    className="min-h-[38px] px-3 rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                  >
                    <Layers
                      className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                      aria-hidden="true"
                    />
                    <span>{overlayServiceActive ? 'Arrêter' : 'Surimpression'}</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleToggleDockToEdge(true)}
                  className="min-h-[38px] px-3 rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                >
                  {position.side === 'right' ? (
                    <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>Réduire au bord</span>
                </button>

                {(hudBanner || shortMemory.length > 0) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsSecondaryMenuOpen(false);
                      handleDismissOrCancelHud();
                      setLastShortReply(undefined);
                      onClearMemory();
                    }}
                    className="min-h-[38px] px-3 rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Réinitialiser le contexte</span>
                  </button>
                )}

                {/* Calm permission summary strip (zero popup loops) */}
                <div className="mt-1 pt-1.5 border-t border-black/[0.06] dark:border-white/[0.08] px-2.5 pb-1 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#6B7280] dark:text-[#9CA3AF]">
                    <span>Overlay</span>
                    <span className="font-semibold">
                      {formatPermissionShortStatus(permissions.overlay)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#6B7280] dark:text-[#9CA3AF]">
                    <span>Micro</span>
                    <span className="font-semibold">
                      {formatPermissionShortStatus(permissions.microphone)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#6B7280] dark:text-[#9CA3AF]">
                    <span>Notifications</span>
                    <span className="font-semibold">
                      {formatPermissionShortStatus(permissions.notifications)}
                    </span>
                  </div>
                  {missingPermissionTarget && onOpenAndroidSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsSecondaryMenuOpen(false);
                        setIsHudBarOpen(false);
                        onOpenAndroidSettings(missingPermissionTarget);
                      }}
                      className="w-full mt-1 min-h-[28px] px-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Settings className="w-3 h-3" aria-hidden="true" />
                      <span>Ouvrir les Réglages</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <form
              onSubmit={handleBubbleSubmit}
              className="glass-card w-[274px] max-w-[calc(100vw-92px)] bg-white/85 dark:bg-[#131720]/85 backdrop-blur-md border border-[#E4E7EC]/90 dark:border-[#2A3142]/90 rounded-2xl p-1.5 shadow-xl flex items-center gap-1"
            >
              <input
                ref={quickInputRef}
                type="text"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder="Scan, appel, question…"
                aria-label="Commande rapide HUD"
                className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-xl bg-transparent text-xs sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#6B7280] dark:placeholder:text-[#9CA3AF] focus:outline-none"
              />

              <button
                type="button"
                onClick={() => void handleToggleMiniVoice()}
                aria-label={
                  isListeningVoice ? 'Arrêter la dictée' : 'Commande vocale'
                }
                title={isListeningVoice ? 'Arrêter' : 'Parler à Adrien'}
                className={`min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  isListeningVoice
                    ? 'bg-[#FEF2F2] dark:bg-[#3B1219] text-[#DC2626] dark:text-[#FCA5A5]'
                    : 'text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                {isListeningVoice ? (
                  <MicOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Mic className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              {quickPrompt.trim() && (
                <button
                  type="submit"
                  aria-label="Exécuter la commande"
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsSecondaryMenuOpen((prev) => !prev)}
                aria-expanded={isSecondaryMenuOpen}
                aria-label="Options secondaires"
                title="Options"
                className="min-h-[38px] min-w-[34px] rounded-xl text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        )}

        {/* Floating Bubble Trigger */}
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onFocus={wakeBubble}
          aria-label={
            position.docked
              ? 'Déplier la bulle Adrien'
              : isListeningVoice
                ? 'Arrêter l’écoute et envoyer'
                : 'Toucher pour parler à Adrien · Glisser vers le bord pour réduire'
          }
          title={
            position.docked
              ? 'Toucher pour déplier Adrien'
              : isListeningVoice
                ? 'Toucher pour envoyer'
                : 'Toucher pour parler · Glisser vers le bord pour réduire'
          }
          className={`relative touch-none select-none group focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-full transition-transform ${
            isDragging
              ? 'scale-105 cursor-grabbing'
              : 'hover:scale-[1.04] active:scale-95 cursor-grab'
          }`}
        >
          <AdrienAvatar
            config={config}
            isActive={
              isBusy ||
              isAssistantActive ||
              overlayServiceActive ||
              isHudBarOpen ||
              Boolean(pendingStatus)
            }
            isSpeaking={isSpeakingBanner || isSpeakingApp}
            applyIdleOpacity={false}
          />
          {position.docked && !isDragging && (
            <span
              aria-hidden="true"
              className={`absolute top-1/2 -translate-y-1/2 ${
                position.side === 'right' ? '-left-1.5' : '-right-1.5'
              } w-5 h-7 rounded-full glass-card bg-white/88 dark:bg-[#131720]/90 border border-white/60 dark:border-white/25 shadow flex items-center justify-center text-[#111827] dark:text-[#F3F4F6]`}
            >
              {position.side === 'right' ? (
                <ChevronLeft className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
            </span>
          )}
        </button>
      </div>
    </>
  );
}

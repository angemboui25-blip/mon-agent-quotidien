import {
  ArrowUp,
  Bell,
  Home,
  Image as ImageIcon,
  Mic,
  MicOff,
  Moon,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  Square,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ActionCard } from './components/ActionCard.tsx';
import { AdrienLogoMark } from './components/AdrienLogo.tsx';
import { AvatarCustomizer } from './components/AvatarCustomizer.tsx';
import { ContactsView } from './components/ContactsView.tsx';
import { FloatingCube } from './components/FloatingCube.tsx';
import { HomeDashboard } from './components/HomeDashboard.tsx';
import { PermissionsView } from './components/PermissionsView.tsx';
import { PermissionPromptSheet } from './components/PermissionPromptSheet.tsx';
import { QuickActionsBar } from './components/QuickActionsBar.tsx';
import { RemindersPanel } from './components/RemindersPanel.tsx';
import { ScreenScanSheet } from './components/ScreenScanSheet.tsx';
import {
  consumePendingOverlayAction,
  getOverlayAssistantState,
  openAndroidAppSettings,
  readImageFileAsBase64,
  readNativeAndroidPermissionsStatus,
  readPassivePermissionsStatus,
  requestSystemNotificationAccess,
  sendLocalNotification,
  startOverlayAssistantMode,
  stopOverlayAssistantMode,
  syncOverlayAvatarConfig,
  verifyAndRequestPermissionAtAction,
} from './platform/androidBridge.ts';
import { SECURITY_RULE_TEXT } from './platform/permissionsConfig.ts';
import type {
  ActionCardData,
  ActionType,
  ActiveTab,
  AssistantModeId,
  AvatarColorId,
  AvatarConfig,
  ChatMessage,
  LiquidGlassConfig,
  PermissionDecision,
  PermissionKey,
  PermissionsState,
  QuickActionConfig,
  ReminderItem,
  SavedContact,
  ShortMemoryEntry,
  ThemeMode,
  UserPreferences,
  VoiceConfig,
} from './types.ts';
import {
  findContactByName,
  formatHourMinute,
  normalizeTextForMatch,
} from './utils/actions.ts';
import {
  extractClientErrorInfo,
  fetchAgentHealth,
  interpretWithAgent,
  interpretWithAgentStream,
  INVALID_OR_OFFLINE_ERROR,
  isOfflineNow,
  OFFLINE_FALLBACK_MESSAGE,
  searchWebWithAgent,
  shouldAutoDetailPrompt,
  shouldUseFastTextStream,
  WEB_SEARCH_UNAVAILABLE_MESSAGE,
} from './utils/agentClient.ts';
import {
  getNaturalStatusReply,
  tryBuildLocalAction,
} from './utils/localActions.ts';
import {
  clearMessages,
  clearShortMemory,
  loadAccentColor,
  loadAvatarConfig,
  loadContacts,
  loadLiquidGlassConfig,
  loadMessages,
  loadPermissions,
  loadReminders,
  loadShortMemory,
  loadThemeMode,
  loadUserPreferences,
  loadVoiceConfig,
  MAX_SHORT_MEMORY_ENTRIES,
  recordFrequentContact,
  saveAccentColor,
  saveAvatarConfig,
  saveContacts,
  saveLiquidGlassConfig,
  saveMessages,
  savePermissions,
  saveReminders,
  saveShortMemory,
  saveThemeMode,
  saveUserPreferences,
  saveVoiceConfig,
  upsertContact,
} from './utils/storage.ts';
import {
  isSpeechSynthesisSupported,
  setServerTtsAvailable,
  speakWithVoiceConfig,
  stopSpeechSynthesis,
} from './utils/voiceSynthesis.ts';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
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

function getSpeechRecognitionConstructor():
  | (new () => SpeechRecognitionInstance)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

interface ToastState {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [isShowingHome, setIsShowingHome] = useState(true);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [accentColor, setAccentColor] = useState<AvatarColorId>(() =>
    loadAccentColor()
  );
  const [liquidGlass, setLiquidGlass] = useState<LiquidGlassConfig>(() =>
    loadLiquidGlassConfig()
  );
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig>(() =>
    loadVoiceConfig()
  );
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(() =>
    loadUserPreferences()
  );
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<PermissionsState>(() =>
    loadPermissions()
  );
  const [avatarConfig, setAvatarConfig] = useState<AvatarConfig>(() =>
    loadAvatarConfig()
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages());
  const [shortMemory, setShortMemory] = useState<ShortMemoryEntry[]>(() =>
    loadShortMemory()
  );
  const [reminders, setReminders] = useState<ReminderItem[]>(() =>
    loadReminders()
  );
  const [contacts, setContacts] = useState<SavedContact[]>(() => loadContacts());

  const [inputValue, setInputValue] = useState('');
  const [selectedMediaName, setSelectedMediaName] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<{
    name: string;
    base64: string;
    mimeType: string;
    previewDataUrl: string;
  } | null>(null);
  const [activePrefillType, setActivePrefillType] = useState<ActionType | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isCommandHighlighted, setIsCommandHighlighted] = useState(false);
  const [isRemindersOpenMobile, setIsRemindersOpenMobile] = useState(false);
  const [isScreenScanOpen, setIsScreenScanOpen] = useState(false);
  const [isAvatarCustomizerOpen, setIsAvatarCustomizerOpen] = useState(false);
  const [toastState, setToastState] = useState<ToastState | null>(null);
  const [overlayState, setOverlayState] = useState(() =>
    getOverlayAssistantState()
  );
  const [overlayPreviewActive, setOverlayPreviewActive] = useState(false);
  const [errorDismissSeq, setErrorDismissSeq] = useState(0);
  const [isMultilineInput, setIsMultilineInput] = useState(false);
  const [webSearchAvailable, setWebSearchAvailable] = useState(false);
  const [serverTtsAvailable, setServerTtsAvailableState] = useState(false);
  const [promptedPermissionKey, setPromptedPermissionKey] =
    useState<PermissionKey | null>(null);
  const pendingPermissionCallbackRef = useRef<
    ((decision: PermissionDecision) => void) | null
  >(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const activeRequestAbortRef = useRef<AbortController | null>(null);
  const activeRequestMetaRef = useRef<{
    prompt: string;
    imageBase64?: string;
    imageMimeType?: string;
    detailLevel?: 'concise' | 'detailed';
    modeOverride?: AssistantModeId;
  } | null>(null);

  const supportsVoice = Boolean(getSpeechRecognitionConstructor());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', themeMode === 'dark');
    saveThemeMode(themeMode);
  }, [themeMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-accent', accentColor);
    saveAccentColor(accentColor);
  }, [accentColor]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-liquid-glass', liquidGlass.enabled ? 'on' : 'off');
    root.setAttribute('data-display-quality', liquidGlass.quality);

    const effectiveBlur =
      liquidGlass.quality === 'eco'
        ? Math.min(liquidGlass.blur, 8)
        : liquidGlass.quality === 'high'
          ? Math.min(32, Math.round(liquidGlass.blur * 1.2))
          : liquidGlass.blur;

    const darkAlpha = Math.min(
      0.92,
      Math.max(0.28, Number((liquidGlass.opacity + 0.22).toFixed(2)))
    );
    root.style.setProperty('--glass-alpha', String(liquidGlass.opacity));
    root.style.setProperty('--glass-alpha-dark', String(darkAlpha));
    root.style.setProperty('--glass-blur', `${effectiveBlur}px`);
    saveLiquidGlassConfig(liquidGlass);
  }, [liquidGlass]);

  useEffect(() => {
    saveUserPreferences(userPrefs);
  }, [userPrefs]);

  useEffect(() => {
    savePermissions(permissions);
  }, [permissions]);

  useEffect(() => {
    let active = true;

    const syncNativeOverlayAndPerms = () => {
      const nativeStatus = readNativeAndroidPermissionsStatus();
      if (nativeStatus && Object.keys(nativeStatus).length > 0) {
        setPermissions((prev) => ({ ...prev, ...nativeStatus }));
      }
      setOverlayState(getOverlayAssistantState());
    };

    const runPassiveSync = async () => {
      // Strict least-privilege: zero permission popups at launch, read states passively only
      const [passiveUpdates, health] = await Promise.all([
        readPassivePermissionsStatus(),
        fetchAgentHealth(),
      ]);
      if (active && Object.keys(passiveUpdates).length > 0) {
        setPermissions((prev) => ({ ...prev, ...passiveUpdates }));
      }
      if (active) {
        setWebSearchAvailable(health.webSearchEnabled);
        const ttsReady = Boolean(health.ttsEnabled);
        setServerTtsAvailableState(ttsReady);
        setServerTtsAvailable(ttsReady);
        setOverlayState(getOverlayAssistantState());
      }
    };
    void runPassiveSync();

    window.addEventListener(
      'adrien:android-permissions-updated',
      syncNativeOverlayAndPerms
    );
    window.addEventListener('focus', syncNativeOverlayAndPerms);

    return () => {
      active = false;
      window.removeEventListener(
        'adrien:android-permissions-updated',
        syncNativeOverlayAndPerms
      );
      window.removeEventListener('focus', syncNativeOverlayAndPerms);
    };
  }, []);

  useEffect(() => {
    saveAvatarConfig(avatarConfig);
    syncOverlayAvatarConfig(avatarConfig);
  }, [avatarConfig]);

  useEffect(() => {
    saveContacts(contacts);
  }, [contacts]);

  useEffect(() => {
    saveMessages(messages);
  }, [messages]);

  useEffect(() => {
    saveShortMemory(shortMemory);
  }, [shortMemory]);

  useEffect(() => {
    saveReminders(reminders);
  }, [reminders]);

  useEffect(() => {
    saveVoiceConfig(voiceConfig);
  }, [voiceConfig]);

  useEffect(() => {
    return () => {
      stopSpeechSynthesis();
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'chat' && !isShowingHome) {
      bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, isLoading, activeTab, isShowingHome]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (!inputValue) {
      el.style.height = '38px';
      setIsMultilineInput(false);
      return;
    }
    el.style.height = '38px';
    const nextH = Math.min(Math.max(el.scrollHeight, 38), 104);
    el.style.height = `${nextH}px`;
    setIsMultilineInput(nextH > 46 || inputValue.includes('\n'));
  }, [inputValue, activeTab]);

  const showToast = (
    msg: string,
    action?: { label: string; onClick: () => void }
  ) => {
    setToastState({
      message: msg,
      actionLabel: action?.label,
      onAction: action?.onClick,
    });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(
      () => {
        setToastState(null);
      },
      action ? 4800 : 2400
    );
  };

  const appendShortMemoryPair = (
    userText: string,
    assistantText: string,
    mode: AssistantModeId
  ) => {
    const cleanUser = userText.trim();
    const cleanAssistant = assistantText.trim();
    if (!cleanUser && !cleanAssistant) return;
    const nowIso = new Date().toISOString();
    setShortMemory((prev) => {
      const additions: ShortMemoryEntry[] = [];
      if (cleanUser) {
        additions.push({
          id: createId(),
          role: 'user',
          text: cleanUser.slice(0, 260),
          mode,
          timestamp: nowIso,
        });
      }
      if (cleanAssistant) {
        additions.push({
          id: createId(),
          role: 'assistant',
          text: cleanAssistant.slice(0, 260),
          mode,
          timestamp: new Date().toISOString(),
        });
      }
      return [...prev, ...additions].slice(-MAX_SHORT_MEMORY_ENTRIES);
    });
  };

  const handleClearShortMemory = () => {
    const controller = activeRequestAbortRef.current;
    activeRequestAbortRef.current = null;
    activeRequestMetaRef.current = null;
    controller?.abort();
    stopSpeechSynthesis();
    setSpeakingMessageId(null);
    setIsLoading(false);
    clearShortMemory();
    setShortMemory([]);
    showToast('Contexte du moment réinitialisé');
  };

  const openSystemSettingsWithFeedback = (target?: PermissionKey) => {
    const res = openAndroidAppSettings(target);
    showToast(res.message);
  };

  const speakReply = (messageId: string, text: string) => {
    speakWithVoiceConfig(text, voiceConfig, {
      onStart: () => setSpeakingMessageId(messageId),
      onEnd: () =>
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr)),
      onError: () =>
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr)),
    });
  };

  const handleToggleSpeakMessage = (msg: ChatMessage) => {
    if (speakingMessageId === msg.id) {
      stopSpeechSynthesis();
      setSpeakingMessageId(null);
      return;
    }
    speakReply(msg.id, msg.text);
  };

  const focusInputAtEnd = (nextText?: string, highlight = false) => {
    setActiveTab('chat');
    if (typeof nextText === 'string') {
      setInputValue(nextText);
    }
    if (highlight) {
      setIsCommandHighlighted(true);
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        setIsCommandHighlighted(false);
      }, 1400);
    }
    setTimeout(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        const targetText = typeof nextText === 'string' ? nextText : el.value;
        const gapIdx = targetText.indexOf('  ');
        const cursorPos = gapIdx >= 0 ? gapIdx + 1 : targetText.length;
        el.setSelectionRange(cursorPos, cursorPos);
      }
    }, 30);
  };

  const handleSelectQuickAction = (action: QuickActionConfig) => {
    if (action.id === 'identifier') {
      setActiveTab('chat');
      setActivePrefillType('identifier');
      setIsScreenScanOpen(true);
      return;
    }
    setActivePrefillType(action.id);
    focusInputAtEnd(action.prefill);
  };

  const requestPermissionWithRationale = (
    key: PermissionKey,
    onResult: (decision: PermissionDecision) => void
  ) => {
    const current = permissions[key];
    if (current === 'granted' || current === 'unsupported') {
      onResult(current);
      return;
    }
    pendingPermissionCallbackRef.current = onResult;
    setPromptedPermissionKey(key);
  };

  const handleConfirmPermissionPrompt = async (key: PermissionKey) => {
    const callback = pendingPermissionCallbackRef.current;
    pendingPermissionCallbackRef.current = null;
    setPromptedPermissionKey(null);
    const perm = await verifyAndRequestPermissionAtAction(key);
    setPermissions((prev) => ({ ...prev, [key]: perm.decision }));
    callback?.(perm.decision);
  };

  const handleDismissPermissionPrompt = (key: PermissionKey) => {
    const callback = pendingPermissionCallbackRef.current;
    pendingPermissionCallbackRef.current = null;
    setPromptedPermissionKey(null);
    const current = permissions[key];
    if (current === 'unknown') {
      setPermissions((prev) => ({ ...prev, [key]: 'denied' }));
      callback?.('denied');
      return;
    }
    callback?.(current);
  };

  const handleOpenSettingsFromPrompt = (key: PermissionKey) => {
    pendingPermissionCallbackRef.current = null;
    setPromptedPermissionKey(null);
    openSystemSettingsWithFeedback(key);
  };

  const startRecognitionSession = () => {
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      focusInputAtEnd(undefined, true);
      showToast('Dictée indisponible ici — la saisie texte reste prête');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'fr-FR';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0]?.transcript ?? '';
        }
        setInputValue(transcript.trimStart());
      };
      rec.onerror = () => {
        setIsListening(false);
        showToast('Dictée vocale interrompue');
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      focusInputAtEnd(undefined, true);
      showToast('Dictée interrompue — continuez au clavier');
    }
  };

  const toggleVoiceDictation = async () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setPermissions((prev) => ({ ...prev, microphone: 'unsupported' }));
      focusInputAtEnd(undefined, true);
      showToast('Dictée indisponible ici — saisissez votre demande par écrit');
      return;
    }

    if (permissions.microphone === 'granted') {
      startRecognitionSession();
      return;
    }

    requestPermissionWithRationale('microphone', (decision) => {
      if (decision === 'granted') {
        startRecognitionSession();
      } else {
        focusInputAtEnd(undefined, true);
        showToast(
          decision === 'blocked'
            ? 'Micro bloqué — saisie texte active'
            : 'Repli texte actif (micro désactivé)',
          decision === 'blocked'
            ? {
                label: 'Réglages',
                onClick: () => openSystemSettingsWithFeedback('microphone'),
              }
            : undefined
        );
      }
    });
  };

  const startVoiceFromAssistant = () => {
    setActiveTab('chat');
    setIsShowingHome(false);
    focusInputAtEnd(undefined, true);
    setTimeout(() => {
      if (!isListening) {
        void toggleVoiceDictation();
      }
    }, 60);
  };

  const handleTriggerMediaPick = async () => {
    const perm = await verifyAndRequestPermissionAtAction('media');
    if (perm.decision === 'granted' || perm.decision === 'denied') {
      setPermissions((prev) => ({ ...prev, media: perm.decision }));
    }

    if (
      perm.decision === 'denied' ||
      (perm.decision === 'unknown' && permissions.media === 'denied')
    ) {
      showToast('Autorisation Photos et médias refusée.', {
        label: 'Réglages système',
        onClick: () => openSystemSettingsWithFeedback('media'),
      });
      return;
    }

    mediaInputRef.current?.click();
  };

  const handleMediaPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('image/')) {
      try {
        const loaded = await readImageFileAsBase64(file);
        setSelectedImage({
          name: file.name,
          ...loaded,
        });
        setSelectedMediaName(file.name);
        showToast(`Image prête : ${file.name}`);
      } catch {
        setSelectedImage(null);
        setSelectedMediaName(null);
        showToast('Impossible de lire cette image');
      }
    } else {
      setSelectedImage(null);
      setSelectedMediaName(file.name);
      showToast(`Média sélectionné : ${file.name}`);
    }
    e.target.value = '';
  };

  const handleCancelPendingRequest = () => {
    const controller = activeRequestAbortRef.current;
    const meta = activeRequestMetaRef.current;
    activeRequestAbortRef.current = null;
    activeRequestMetaRef.current = null;
    controller?.abort();
    stopSpeechSynthesis();
    setSpeakingMessageId(null);
    setIsLoading(false);
    if (meta && (meta.prompt || meta.imageBase64)) {
      setMessages((prev) => [
        ...prev,
        {
          id: createId(),
          role: 'assistant',
          text: getNaturalStatusReply('annule', userPrefs.firstName),
          timestamp: new Date().toISOString(),
          isCancelledNotice: true,
          retryPrompt: meta.prompt,
          retryImageBase64: meta.imageBase64,
          retryImageMimeType: meta.imageMimeType,
        },
      ]);
    }
  };

  const sendPrompt = async (
    rawPrompt: string,
    options?: {
      skipUserMessage?: boolean;
      retryMessageId?: string;
      imageBase64?: string;
      imageMimeType?: string;
      previewDataUrl?: string;
      hasUserQuestion?: boolean;
      modeOverride?: AssistantModeId;
      detailLevel?: 'concise' | 'detailed';
    }
  ) => {
    const basePrompt = rawPrompt.trim();
    const effectiveImageBase64 = options?.imageBase64 ?? selectedImage?.base64;
    const effectiveImageMimeType =
      options?.imageMimeType ?? selectedImage?.mimeType;
    const effectivePreviewDataUrl =
      options?.previewDataUrl ?? selectedImage?.previewDataUrl;

    const hasImage = Boolean(effectiveImageBase64);
    if (!basePrompt && !hasImage) return;

    // Automatically dismiss any active floating error banner on a new submission
    setErrorDismissSeq((n) => n + 1);

    const hasUserQuestion =
      typeof options?.hasUserQuestion === 'boolean'
        ? options.hasUserQuestion
        : Boolean(basePrompt);

    const userVisibleText =
      basePrompt ||
      (selectedMediaName ? `Capture jointe (${selectedMediaName})` : 'Capture envoyée');

    const promptWithMedia =
      selectedMediaName && !hasImage
        ? `${basePrompt} (média joint : ${selectedMediaName})`
        : basePrompt;

    const effectiveMode: AssistantModeId =
      options?.modeOverride ??
      (hasImage ? 'scan' : isShowingHome ? 'accueil' : 'chat');

    const contactsAllowed = permissions.contacts !== 'denied';

    // 1. Separate deterministic local actions (open app, dial/call, explicit WhatsApp/SMS, reminders)
    // so an AI or network error never blocks local everyday actions.
    if (!hasImage && !options?.skipUserMessage && promptWithMedia) {
      const localMatch = tryBuildLocalAction(
        promptWithMedia,
        contacts,
        contactsAllowed,
        userPrefs.firstName
      );
      if (localMatch) {
        if (localMatch.recipient) {
          setUserPrefs(recordFrequentContact(localMatch.recipient));
        }
        setActiveTab('chat');
        setIsShowingHome(false);
        const nowIso = new Date().toISOString();
        const userMsg: ChatMessage = {
          id: createId(),
          role: 'user',
          text: promptWithMedia,
          timestamp: nowIso,
        };
        const assistantMsg: ChatMessage = {
          id: createId(),
          role: 'assistant',
          text: localMatch.reply,
          timestamp: new Date().toISOString(),
          actionCard: localMatch.isInstantReply ? undefined : localMatch.card,
        };
        setMessages((prev) => [...prev, userMsg, assistantMsg]);
        appendShortMemoryPair(promptWithMedia, localMatch.reply, effectiveMode);
        if (voiceConfig.autoSpeak) {
          speakReply(assistantMsg.id, assistantMsg.text);
        }
        setInputValue('');
        setSelectedMediaName(null);
        setSelectedImage(null);
        setActivePrefillType(null);
        return;
      }
    }

    // Never lock out the input bar: abort any earlier in-flight request cleanly
    if (activeRequestAbortRef.current) {
      activeRequestAbortRef.current.abort();
      activeRequestAbortRef.current = null;
      activeRequestMetaRef.current = null;
    }

    setActiveTab('chat');
    setIsShowingHome(false);
    const nowIso = new Date().toISOString();

    const memoryPayload = shortMemory.slice(-10).map((item) => ({
      role: item.role,
      text: item.text,
      mode: item.mode,
    }));

    if (options?.retryMessageId) {
      setMessages((prev) => prev.filter((m) => m.id !== options.retryMessageId));
    }

    if (!options?.skipUserMessage) {
      const userMsg: ChatMessage = {
        id: createId(),
        role: 'user',
        text: userVisibleText,
        timestamp: nowIso,
        imagePreviewUrl: effectivePreviewDataUrl,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInputValue('');
      setSelectedMediaName(null);
      setSelectedImage(null);
      setActivePrefillType(null);
    }

    if (isOfflineNow()) {
      const offlineMsg: ChatMessage = {
        id: createId(),
        role: 'assistant',
        text: OFFLINE_FALLBACK_MESSAGE,
        timestamp: new Date().toISOString(),
        isOfflineNotice: true,
        retryPrompt: basePrompt,
        retryImageBase64: effectiveImageBase64,
        retryImageMimeType: effectiveImageMimeType,
      };
      setMessages((prev) => [...prev, offlineMsg]);
      return;
    }

    // Optional server-side web search layer (disabled by default, honest 1-line fallback)
    const explicitlyAskedWebSearch =
      !hasImage &&
      (userPrefs.webSearchEnabled ||
        /\b(?:recherche\s+(?:sur\s+le\s+)?web|cherche\s+sur\s+(?:le\s+web|google|internet))\b/i.test(
          promptWithMedia
        ));

    if (explicitlyAskedWebSearch && !webSearchAvailable) {
      if (
        /\b(?:recherche\s+(?:sur\s+le\s+)?web|cherche\s+sur\s+(?:le\s+web|google|internet))\b/i.test(
          promptWithMedia
        )
      ) {
        setMessages((prev) => [
          ...prev,
          {
            id: createId(),
            role: 'assistant',
            text: WEB_SEARCH_UNAVAILABLE_MESSAGE,
            timestamp: new Date().toISOString(),
            isOfflineNotice: true,
            retryPrompt: basePrompt,
          },
        ]);
        return;
      }
    }

    const requestController = new AbortController();
    activeRequestAbortRef.current = requestController;
    activeRequestMetaRef.current = {
      prompt: basePrompt,
      imageBase64: effectiveImageBase64,
      imageMimeType: effectiveImageMimeType,
      detailLevel: options?.detailLevel,
      modeOverride: options?.modeOverride,
    };

    if (explicitlyAskedWebSearch && webSearchAvailable) {
      setIsLoading(true);
      try {
        const searchRes = await searchWebWithAgent(
          promptWithMedia,
          requestController.signal
        );
        if (requestController.signal.aborted) return;
        if (!searchRes.available || !searchRes.answer) {
          setMessages((prev) => [
            ...prev,
            {
              id: createId(),
              role: 'assistant',
              text: searchRes.message || WEB_SEARCH_UNAVAILABLE_MESSAGE,
              timestamp: new Date().toISOString(),
              isOfflineNotice: true,
              retryPrompt: basePrompt,
            },
          ]);
          return;
        }
        const searchMsgId = createId();
        setMessages((prev) => [
          ...prev,
          {
            id: searchMsgId,
            role: 'assistant',
            text: searchRes.answer!,
            timestamp: new Date().toISOString(),
            webSources: searchRes.sources,
          },
        ]);
        appendShortMemoryPair(userVisibleText, searchRes.answer, effectiveMode);
        if (voiceConfig.autoSpeak) {
          speakReply(searchMsgId, searchRes.answer);
        }
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setMessages((prev) => [
          ...prev,
          {
            id: createId(),
            role: 'assistant',
            text: WEB_SEARCH_UNAVAILABLE_MESSAGE,
            timestamp: new Date().toISOString(),
            isOfflineNotice: true,
            retryPrompt: basePrompt,
          },
        ]);
        return;
      } finally {
        if (activeRequestAbortRef.current === requestController) {
          activeRequestAbortRef.current = null;
          activeRequestMetaRef.current = null;
          setIsLoading(false);
        }
      }
    }

    setIsLoading(true);
    const streamingId = createId();
    let hasInsertedStreamMsg = false;
    const requestedDetailLevel: 'concise' | 'detailed' =
      options?.detailLevel ??
      (shouldAutoDetailPrompt(promptWithMedia) ? 'detailed' : 'concise');

    try {
      const requestPayload = {
        message: promptWithMedia,
        localTime: new Date().toLocaleString('fr-FR'),
        savedContacts: contactsAllowed ? contacts : [],
        activeMode: effectiveMode,
        detailLevel: requestedDetailLevel,
        recentMemory: memoryPayload,
        hasUserQuestion,
        imageBase64: effectiveImageBase64,
        imageMimeType: effectiveImageMimeType,
      };

      if (shouldUseFastTextStream(requestPayload)) {
        const streamRes = await interpretWithAgentStream(requestPayload, {
          signal: requestController.signal,
          onDelta: (accumulated) => {
            if (!accumulated || requestController.signal.aborted) return;
            setIsLoading(false);
            if (!hasInsertedStreamMsg) {
              hasInsertedStreamMsg = true;
              const liveMsg: ChatMessage = {
                id: streamingId,
                role: 'assistant',
                text: accumulated,
                timestamp: new Date().toISOString(),
                detailLevel: requestedDetailLevel,
              };
              setMessages((prev) => [...prev, liveMsg]);
            } else {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === streamingId ? { ...m, text: accumulated } : m
                )
              );
            }
          },
        });
        if (requestController.signal.aborted) return;

        const finalText = streamRes.reply || 'Je suis prêt.';
        const finalDetailLevel = streamRes.detailLevel ?? requestedDetailLevel;
        const deepenPromptText =
          finalDetailLevel === 'concise'
            ? `Approfondis ta réponse précédente avec une explication claire et structurée : ${promptWithMedia}`
            : undefined;
        if (!hasInsertedStreamMsg) {
          hasInsertedStreamMsg = true;
          setMessages((prev) => [
            ...prev,
            {
              id: streamingId,
              role: 'assistant',
              text: finalText,
              timestamp: new Date().toISOString(),
              detailLevel: finalDetailLevel,
              deepenPrompt: deepenPromptText,
            },
          ]);
        } else {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === streamingId
                ? {
                    ...m,
                    text: finalText,
                    detailLevel: finalDetailLevel,
                    deepenPrompt: deepenPromptText,
                  }
                : m
            )
          );
        }
        appendShortMemoryPair(userVisibleText, finalText, effectiveMode);
        if (voiceConfig.autoSpeak) {
          speakReply(streamingId, finalText);
        }
        return;
      }

      const data = await interpretWithAgent(
        requestPayload,
        requestController.signal
      );
      if (requestController.signal.aborted) return;

      let resolvedPhone = data.phone;
      let resolvedRecipient = data.recipient;
      if (contactsAllowed) {
        if (resolvedRecipient) {
          const matched = findContactByName(contacts, resolvedRecipient);
          if (matched) {
            resolvedRecipient = matched.name;
            if (!resolvedPhone) {
              resolvedPhone = matched.phone;
            }
          }
        } else if (
          data.actionType === 'whatsapp' ||
          data.actionType === 'message' ||
          data.actionType === 'appel'
        ) {
          const normalizedPrompt = normalizeTextForMatch(promptWithMedia);
          const matchedInPrompt = contacts.find((c) => {
            const normName = normalizeTextForMatch(c.name);
            return normName.length >= 2 && normalizedPrompt.includes(normName);
          });
          if (matchedInPrompt) {
            resolvedRecipient = matchedInPrompt.name;
            resolvedPhone = matchedInPrompt.phone;
          }
        }
      }
      if (resolvedRecipient) {
        setUserPrefs(recordFrequentContact(resolvedRecipient));
      }

      const showActionCard =
        !data.needsClarification &&
        !data.isGeneralAnswer &&
        Boolean(data.actionType) &&
        data.actionType !== 'note';

      const card: ActionCardData | undefined = showActionCard
        ? {
            id: createId(),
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
            mediaKind: data.mediaKind,
            summary: data.summary,
            searchQuery: data.searchQuery,
          }
        : undefined;

      const replyText = data.reply || 'Voici ce que je vois sur cet écran.';
      const resultDetailLevel = data.detailLevel ?? requestedDetailLevel;
      const assistantMsg: ChatMessage = {
        id: createId(),
        role: 'assistant',
        text: replyText,
        timestamp: new Date().toISOString(),
        actionCard: card,
        detailLevel: data.isGeneralAnswer ? resultDetailLevel : undefined,
        deepenPrompt:
          data.isGeneralAnswer && !hasImage && resultDetailLevel === 'concise'
            ? `Approfondis ta réponse précédente avec une explication claire et structurée : ${promptWithMedia}`
            : undefined,
        optionalActions:
          data.suggestedFollowUps && data.suggestedFollowUps.length > 0
            ? data.suggestedFollowUps
            : undefined,
        sourceImageBase64: effectiveImageBase64,
        sourceImageMimeType: effectiveImageMimeType,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      appendShortMemoryPair(userVisibleText, replyText, effectiveMode);
      if (voiceConfig.autoSpeak) {
        speakReply(assistantMsg.id, replyText);
      }
    } catch (err: unknown) {
      if (
        (err instanceof Error && err.name === 'AbortError') ||
        requestController.signal.aborted
      ) {
        return;
      }
      const errInfo = extractClientErrorInfo(err);
      const safeMessage =
        !errInfo.message || /unexpected token|json/i.test(errInfo.message)
          ? INVALID_OR_OFFLINE_ERROR
          : errInfo.message;
      const errMsg: ChatMessage = {
        id: createId(),
        role: 'assistant',
        text: safeMessage,
        timestamp: new Date().toISOString(),
        isError: true,
        errorCauseLabel: errInfo.causeLabel,
        errorTechnicalDetails: errInfo.technicalDetails,
        retryPrompt: basePrompt,
        retryImageBase64: effectiveImageBase64,
        retryImageMimeType: effectiveImageMimeType,
      };
      setMessages((prev) => [
        ...(hasInsertedStreamMsg
          ? prev.filter((m) => m.id !== streamingId)
          : prev),
        errMsg,
      ]);
    } finally {
      if (activeRequestAbortRef.current === requestController) {
        activeRequestAbortRef.current = null;
        activeRequestMetaRef.current = null;
        setIsLoading(false);
      }
    }
  };

  const handleOptionalImageAction = (msg: ChatMessage, label: string) => {
    const promptByAction: Record<string, string> = {
      Identifier: 'Identifie précisément ce qui figure sur cette image.',
      Traduire: 'Traduis en français le texte visible sur cette image.',
      Résumer: 'Résume en 1 à 2 phrases l’essentiel de cette image.',
      Expliquer: 'Explique clairement ce que montre cette image.',
    };
    const nextPrompt = promptByAction[label] || `${label} cette image.`;
    void sendPrompt(nextPrompt, {
      imageBase64: msg.sourceImageBase64,
      imageMimeType: msg.sourceImageMimeType,
      hasUserQuestion: true,
      modeOverride: 'scan',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendPrompt(inputValue);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendPrompt(inputValue);
    }
  };

  const handleUpdateCard = (messageId: string, updatedCard: ActionCardData) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, actionCard: updatedCard } : m
      )
    );
    showToast('Carte mise à jour');
  };

  const handleValidateCard = (messageId: string, card: ActionCardData) => {
    const nowIso = new Date().toISOString();

    if (card.actionType === 'rappel') {
      const text = card.reminderText || card.title;
      const timeLabel = card.reminderTime || 'Rappel';
      if (card.status !== 'validated') {
        const newReminder: ReminderItem = {
          id: createId(),
          text,
          timeLabel,
          done: false,
          createdAt: nowIso,
        };
        setReminders((prev) => [newReminder, ...prev]);

        if (permissions.notifications === 'granted') {
          sendLocalNotification('Adrien · Rappel enregistré', `${text} (${timeLabel})`);
          showToast('Rappel enregistré avec alerte');
        } else if (permissions.notifications === 'unsupported') {
          showToast('Rappel enregistré dans votre liste locale');
        } else {
          requestPermissionWithRationale('notifications', (decision) => {
            if (decision === 'granted') {
              sendLocalNotification('Adrien · Rappel enregistré', `${text} (${timeLabel})`);
              showToast('Rappel enregistré avec alerte');
            } else {
              showToast('Rappel enregistré dans votre liste (sans notification)');
            }
          });
        }
      } else {
        showToast('Rappel déjà enregistré');
      }
    } else if (card.actionType === 'whatsapp') {
      showToast('Ouverture de WhatsApp');
    } else if (card.actionType === 'message') {
      showToast('Ouverture de la messagerie');
    } else if (card.actionType === 'appel') {
      showToast('Lancement de l’appel');
    } else if (card.actionType === 'ouvrir_appli') {
      showToast(`Ouverture de ${card.appName || 'l’application'}`);
    } else if (card.actionType === 'identifier') {
      showToast('Ouverture du résultat');
    } else {
      showToast('Action validée');
    }

    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.actionCard
          ? {
              ...m,
              actionCard: {
                ...m.actionCard,
                status: 'validated',
                validatedAt: nowIso,
              },
            }
          : m
      )
    );
  };

  const handleSaveContactFromCard = (name: string, phone: string) => {
    const next = upsertContact(name, phone);
    setContacts(next);
  };

  const handleAddContact = (contactData: Omit<SavedContact, 'id'>) => {
    const newContact: SavedContact = {
      id: createId(),
      ...contactData,
    };
    setContacts((prev) => [newContact, ...prev]);
    showToast(`${contactData.name} ajouté aux contacts`);
  };

  const handleImportContacts = (
    items: Array<Omit<SavedContact, 'id'>>
  ): number => {
    const existingNames = new Set(contacts.map((c) => normalizeTextForMatch(c.name)));
    const newEntries: SavedContact[] = [];
    for (const item of items) {
      const key = normalizeTextForMatch(item.name);
      if (!key || existingNames.has(key)) continue;
      existingNames.add(key);
      newEntries.push({
        id: createId(),
        name: item.name,
        relation: item.relation,
        phone: item.phone,
      });
    }
    if (newEntries.length > 0) {
      setContacts((prev) => [...newEntries, ...prev]);
    }
    return newEntries.length;
  };

  const handleUpdateContact = (updated: SavedContact) => {
    setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    showToast('Contact mis à jour');
  };

  const handleDeleteContact = (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
    showToast('Contact supprimé');
  };

  const handleChangePermission = (
    key: PermissionKey,
    decision: PermissionDecision
  ) => {
    setPermissions((prev) => ({ ...prev, [key]: decision }));

    if (key === 'notifications' && decision === 'granted') {
      void requestSystemNotificationAccess().then((status) => {
        if (status === 'granted') {
          showToast('Notifications activées');
        } else if (status === 'denied') {
          showToast('Autorisation locale enregistrée (bloquée par le navigateur)');
        } else {
          showToast('Notifications autorisées dans Adrien');
        }
      });
      return;
    }

    if (key === 'overlay' && decision === 'denied') {
      stopOverlayAssistantMode();
      setOverlayPreviewActive(false);
      setOverlayState(getOverlayAssistantState());
      showToast('Cube flottant masqué');
      return;
    }

    showToast(
      decision === 'granted' ? 'Autorisation accordée' : 'Autorisation refusée'
    );
  };

  const overlayActive = overlayState.isNativeAndroid
    ? overlayState.serviceRunning
    : overlayPreviewActive &&
      permissions.overlay !== 'denied' &&
      permissions.overlay !== 'blocked';

  const startOverlayFlow = () => {
    const res = startOverlayAssistantMode(avatarConfig);
    if (res.status === 'permission_required') {
      setPermissions((prev) => ({ ...prev, overlay: 'blocked' }));
      setOverlayState(getOverlayAssistantState());
      showToast(res.message, {
        label: 'Réglages',
        onClick: () => openSystemSettingsWithFeedback('overlay'),
      });
      return;
    }

    if (res.status === 'started') {
      setPermissions((prev) => ({ ...prev, overlay: 'granted' }));
    } else {
      setOverlayPreviewActive(true);
    }
    setOverlayState(getOverlayAssistantState());
    showToast(res.message);
  };

  const handleToggleOverlayAssistant = async () => {
    if (overlayActive) {
      const res = stopOverlayAssistantMode();
      setOverlayPreviewActive(false);
      setOverlayState(getOverlayAssistantState());
      showToast(res.message);
      return;
    }

    if (!overlayState.isNativeAndroid) {
      // On web / Safari iOS, native overlay is unsupported -> activate in-app HUD cleanly
      setPermissions((prev) => ({ ...prev, overlay: 'unsupported' }));
      setOverlayPreviewActive(true);
      setOverlayState(getOverlayAssistantState());
      showToast('Bulle intégrée activée (surimpression native réservée à l’APK)');
      return;
    }

    if (permissions.overlay === 'granted' && overlayState.canDrawOverlays) {
      startOverlayFlow();
      return;
    }

    requestPermissionWithRationale('overlay', (decision) => {
      if (decision === 'granted') {
        startOverlayFlow();
      } else {
        setOverlayPreviewActive(true);
        showToast(
          decision === 'blocked'
            ? 'Bulle native bloquée — bulle intégrée activée'
            : 'Bulle intégrée activée en solution de secours'
        );
      }
    });
  };

  const handleOpenOverlaySettings = () => {
    openSystemSettingsWithFeedback('overlay');
  };

  const handleToggleReminder = (id: string) => {
    setReminders((prev) =>
      prev.map((r) => (r.id === id ? { ...r, done: !r.done } : r))
    );
  };

  const handleDeleteReminder = (id: string) => {
    setReminders((prev) => prev.filter((r) => r.id !== id));
    showToast('Rappel supprimé');
  };

  const handleResetChat = () => {
    stopSpeechSynthesis();
    setSpeakingMessageId(null);
    clearMessages();
    setMessages([]);
    setInputValue('');
    setSelectedMediaName(null);
    setActivePrefillType(null);
    setIsShowingHome(true);
    showToast('Nouvelle discussion');
  };

  const handleTabSelect = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (tab === 'chat') {
      setIsShowingHome(messages.length === 0);
    }
  };

  useEffect(() => {
    const applyOverlayAction = (detail?: { mode?: string; prompt?: string }) => {
      if (!detail || (detail.mode !== 'chat' && detail.mode !== 'mic')) return;
      if (detail.mode === 'mic') {
        setActiveTab('chat');
        setIsShowingHome(false);
        focusInputAtEnd(undefined, true);
        setTimeout(() => {
          void toggleVoiceDictation();
        }, 80);
        return;
      }
      if (detail.prompt && detail.prompt.trim()) {
        void sendPrompt(detail.prompt.trim());
      } else {
        setIsShowingHome(false);
        focusInputAtEnd(undefined, true);
      }
    };

    const pending = consumePendingOverlayAction();
    if (pending) {
      applyOverlayAction(pending);
    }

    const handleOverlayEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: string; prompt?: string }>).detail;
      applyOverlayAction(detail);
    };
    window.addEventListener('adrien:overlay-action', handleOverlayEvent);
    return () => {
      window.removeEventListener('adrien:overlay-action', handleOverlayEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeRemindersCount = reminders.filter((r) => !r.done).length;

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'chat', label: 'Discussion' },
    { id: 'contacts', label: 'Mes contacts' },
    { id: 'permissions', label: 'Autorisations' },
  ];

  return (
    <div className="min-h-dvh flex flex-col adrien-canvas text-[#111827] dark:text-[#F3F4F6] transition-colors">
      {/* Subtle ambient halos behind Liquid Glass surfaces so Safari iOS blur stays clearly visible */}
      <div className="adrien-ambient-halos" aria-hidden="true">
        <div className="absolute -top-24 -left-20 w-[380px] h-[380px] rounded-full bg-[var(--accent)]/25 dark:bg-[var(--accent)]/30 blur-3xl" />
        <div className="absolute top-[14%] -right-24 w-[340px] h-[340px] rounded-full bg-sky-400/25 dark:bg-sky-500/22 blur-3xl" />
        <div className="absolute bottom-[10%] left-[8%] w-[320px] h-[320px] rounded-full bg-violet-400/20 dark:bg-indigo-500/22 blur-3xl" />
        <div className="absolute -bottom-24 right-[10%] w-[300px] h-[300px] rounded-full bg-teal-300/20 dark:bg-teal-500/16 blur-3xl" />
      </div>

      {/* Compact sticky header (52px, adhering to 3-zone Top Bar Contract & <=15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-[52px] glass-header bg-white/90 dark:bg-[#131720]/90 backdrop-blur-md border-b border-[#E4E7EC] dark:border-[#232938]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('chat');
              setIsShowingHome(true);
            }}
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#111827] dark:text-[#F3F4F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AdrienLogoMark color={avatarConfig.color} size={28} />
            <span>Adrien</span>
          </button>

          {/* Desktop 3-tab navigation */}
          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabSelect(tab.id)}
                  className={`min-h-[44px] px-1 inline-flex items-center transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    isActive
                      ? 'border-[var(--accent)] text-[#111827] dark:text-[#F3F4F6]'
                      : 'border-transparent text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setThemeMode((prev) => (prev === 'light' ? 'dark' : 'light'))
              }
              aria-label={
                themeMode === 'dark'
                  ? 'Passer en mode clair'
                  : 'Passer en mode sombre'
              }
              title={themeMode === 'dark' ? 'Mode clair' : 'Mode sombre'}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6] hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] rounded-xl transition-colors cursor-pointer"
            >
              {themeMode === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsRemindersOpenMobile(true)}
              className="lg:hidden min-h-[44px] px-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF]" aria-hidden="true" />
              <span>Rappels</span>
              {activeRemindersCount > 0 && (
                <span className="text-xs text-[var(--accent-text)] font-semibold tabular-nums">
                  · {activeRemindersCount}
                </span>
              )}
            </button>

            {activeTab === 'chat' && messages.length > 0 && (
              <button
                type="button"
                onClick={handleResetChat}
                aria-label="Nouvelle discussion"
                title="Nouvelle discussion"
                className="min-h-[44px] min-w-[44px] sm:px-3 inline-flex items-center justify-center gap-1.5 text-sm font-medium text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6] hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Effacer</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main responsive shell */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
        {/* Primary left column */}
        <section className="flex flex-col min-w-0">
          {/* Mobile non-sticky tab switcher */}
          <div
            role="tablist"
            aria-label="Écrans d'Adrien"
            className="md:hidden grid grid-cols-3 gap-1 p-1 mb-3 bg-[#EDEFF3] dark:bg-[#1B202C] rounded-xl"
          >
            {navItems.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleTabSelect(tab.id)}
                  className={`min-h-[40px] px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-[#262D3D] text-[#111827] dark:text-[#F3F4F6] shadow-xs'
                      : 'text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'contacts' && (
            <ContactsView
              contacts={contacts}
              permissions={permissions}
              onAddContact={handleAddContact}
              onImportContacts={handleImportContacts}
              onUpdateContact={handleUpdateContact}
              onDeleteContact={handleDeleteContact}
              onStartPromptWithContact={(prompt) => focusInputAtEnd(prompt, true)}
              onOpenPermissions={() => setActiveTab('permissions')}
              onSyncContactsPermission={(decision) =>
                setPermissions((prev) => ({ ...prev, contacts: decision }))
              }
            />
          )}

          {activeTab === 'permissions' && (
            <PermissionsView
              permissions={permissions}
              logoColor={avatarConfig.color}
              overlayActive={overlayActive}
              onChangePermission={handleChangePermission}
              onSyncPermissions={(patch) =>
                setPermissions((prev) => ({ ...prev, ...patch }))
              }
              onToggleOverlayAssistant={() => void handleToggleOverlayAssistant()}
              onNotify={showToast}
            />
          )}

          {activeTab === 'chat' && (
            <>
              {/* Quick action buttons & optional return to home when in conversation */}
              {!isShowingHome && (
                <div className="mb-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsShowingHome(true)}
                    aria-label="Retour à l’accueil"
                    title="Accueil"
                    className="min-h-[44px] min-w-[44px] px-3.5 rounded-2xl bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] text-xs font-semibold text-[#111827] dark:text-[#E5E7EB] hover:border-[var(--accent)] inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  >
                    <Home className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Accueil</span>
                  </button>
                  <div className="flex-1 min-w-0">
                    <QuickActionsBar
                      onSelectQuickAction={handleSelectQuickAction}
                      activePrefillType={activePrefillType}
                    />
                  </div>
                </div>
              )}

              {/* Concise security guarantee & active short-memory bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6472] dark:text-[#9CA3AF] mb-4 px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck
                    className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{SECURITY_RULE_TEXT}</span>
                </div>

                {shortMemory.length > 0 && (
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="tabular-nums">
                      Mémoire : {shortMemory.length}/{MAX_SHORT_MEMORY_ENTRIES} · Mode :{' '}
                      {isScreenScanOpen
                        ? 'Scan'
                        : isShowingHome
                          ? 'Accueil'
                          : 'Discussion'}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearShortMemory}
                      title="Réinitialiser le contexte du moment sans toucher aux réglages ni aux permissions"
                      className="min-h-[32px] px-2.5 rounded-lg bg-white/80 dark:bg-[#131720]/80 border border-[#E4E7EC] dark:border-[#232938] text-[#111827] dark:text-[#F3F4F6] hover:border-[var(--accent)] font-medium whitespace-nowrap cursor-pointer transition-colors"
                    >
                      Réinitialiser le contexte
                    </button>
                  </div>
                )}
              </div>

              {/* Chic Home Dashboard OR Active Conversation Feed */}
              <div className="flex-1 flex flex-col justify-start space-y-5">
                {isShowingHome || messages.length === 0 ? (
                  <HomeDashboard
                    avatarConfig={avatarConfig}
                    isAssistantActive={
                      isListening || isLoading || Boolean(speakingMessageId)
                    }
                    isSpeaking={Boolean(speakingMessageId)}
                    themeMode={themeMode}
                    accentColor={accentColor}
                    liquidGlass={liquidGlass}
                    voiceConfig={voiceConfig}
                    userPrefs={userPrefs}
                    webSearchAvailable={webSearchAvailable}
                    serverTtsAvailable={serverTtsAvailable}
                    permissions={permissions}
                    overlayState={overlayState}
                    overlayActive={overlayActive}
                    contactsCount={contacts.length}
                    messagesCount={messages.length}
                    onToggleTheme={setThemeMode}
                    onChangeAccent={setAccentColor}
                    onChangeLiquidGlass={setLiquidGlass}
                    onChangeVoiceConfig={setVoiceConfig}
                    onChangeUserPrefs={setUserPrefs}
                    onNotify={showToast}
                    onOpenAvatarCustomizer={() => setIsAvatarCustomizerOpen(true)}
                    onPrefillCommand={(text) => focusInputAtEnd(text, true)}
                    onSendPrompt={(text) => void sendPrompt(text)}
                    onStartVoice={startVoiceFromAssistant}
                    onOpenScan={() => setIsScreenScanOpen(true)}
                    onOpenContacts={() => setActiveTab('contacts')}
                    onOpenPermissions={() => setActiveTab('permissions')}
                    onResumeChat={() => setIsShowingHome(false)}
                    onToggleOverlayAssistant={() => void handleToggleOverlayAssistant()}
                    onOpenOverlaySettings={handleOpenOverlaySettings}
                  />
                ) : (
                  <div className="space-y-4 pb-2" role="log" aria-live="polite">
                    {messages.map((msg) => {
                      if (msg.role === 'user') {
                        return (
                          <div key={msg.id} className="flex flex-col items-end">
                            <div className="bg-[var(--accent)] text-white rounded-2xl rounded-br-sm px-4 py-2.5 text-[15px] leading-relaxed max-w-[85%] sm:max-w-[75%] shadow-xs space-y-2">
                              {msg.imagePreviewUrl && (
                                <img
                                  src={msg.imagePreviewUrl}
                                  alt="Capture envoyée pour identification"
                                  className="rounded-xl max-h-44 w-full object-cover bg-black/20"
                                />
                              )}
                              <p>{msg.text}</p>
                            </div>
                            <span className="text-[11px] text-[#5B6472] dark:text-[#9CA3AF] mt-1 px-1 tabular-nums">
                              {formatHourMinute(msg.timestamp)}
                            </span>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={msg.id}
                          className="flex flex-col items-start space-y-2.5 max-w-[95%] sm:max-w-[85%]"
                        >
                          <div
                            className={`rounded-2xl rounded-bl-sm px-4 py-2.5 text-[15px] leading-relaxed border whitespace-pre-line ${
                              msg.isError
                                ? 'bg-[#FEF2F2] dark:bg-[#3B1219] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5]'
                                : msg.isOfflineNotice || msg.isCancelledNotice
                                  ? 'glass-card bg-[#F7F8FA]/90 dark:bg-[#1B202C]/90 border-[#CBD5E1] dark:border-[#334155] text-[#334155] dark:text-[#E2E8F0]'
                                  : 'bg-white dark:bg-[#131720] border-[#E4E7EC] dark:border-[#232938] text-[#111827] dark:text-[#F3F4F6]'
                            }`}
                          >
                            {(msg.isError || msg.isOfflineNotice || msg.isCancelledNotice) && (
                              <div className="flex items-start justify-between gap-2 mb-1">
                                <span
                                  className={`text-[10px] font-semibold tracking-wide uppercase ${
                                    msg.isError
                                      ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                                      : 'text-[#64748B] dark:text-[#94A3B8]'
                                  }`}
                                >
                                  {msg.isCancelledNotice
                                    ? 'Demande annulée'
                                    : msg.isOfflineNotice
                                      ? 'Info réseau · Mode local'
                                      : msg.errorCauseLabel || 'Cause réseau'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMessages((prev) =>
                                      prev.filter((m) => m.id !== msg.id)
                                    )
                                  }
                                  aria-label="Fermer ce message"
                                  title="Fermer"
                                  className="p-0.5 -mr-1 -mt-0.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                            <p>{msg.text}</p>
                            {msg.webSources && msg.webSources.length > 0 && (
                              <div className="mt-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap gap-1.5">
                                {msg.webSources.map((src) => (
                                  <a
                                    key={src.url}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[11px] font-medium text-[var(--accent-text)] hover:underline truncate max-w-[220px]"
                                  >
                                    {src.title || src.url}
                                  </a>
                                ))}
                              </div>
                            )}
                            {msg.isError && msg.errorTechnicalDetails && (
                              <details className="mt-2 text-[11px] opacity-85">
                                <summary className="cursor-pointer select-none font-medium hover:underline">
                                  Détails techniques
                                </summary>
                                <p className="mt-1 font-mono text-[10px] leading-snug break-all bg-black/[0.04] dark:bg-white/[0.06] rounded-lg px-2 py-1.5">
                                  {msg.errorTechnicalDetails}
                                </p>
                              </details>
                            )}
                            {(msg.isError || msg.isOfflineNotice || msg.isCancelledNotice) &&
                              (msg.retryPrompt || msg.retryImageBase64) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void sendPrompt(msg.retryPrompt || '', {
                                      skipUserMessage: true,
                                      retryMessageId: msg.id,
                                      imageBase64: msg.retryImageBase64,
                                      imageMimeType: msg.retryImageMimeType,
                                      hasUserQuestion: Boolean(msg.retryPrompt?.trim()),
                                    })
                                  }
                                  className={`mt-2 min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                                    msg.isOfflineNotice || msg.isCancelledNotice
                                      ? 'bg-white dark:bg-[#131720] border-[#CBD5E1] dark:border-[#334155] text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F3F4F6] dark:hover:bg-[#232938]'
                                      : 'bg-white dark:bg-[#1B202C] border-[#FCA5A5] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5] hover:bg-[#FEE2E2] dark:hover:bg-[#4C1821]'
                                  }`}
                                >
                                  Réessayer
                                </button>
                              )}
                          </div>

                          {msg.optionalActions && msg.optionalActions.length > 0 && (
                            <div
                              role="group"
                              aria-label="Actions rapides optionnelles"
                              className="flex flex-wrap items-center gap-1.5"
                            >
                              {msg.optionalActions.map((label) => (
                                <button
                                  key={label}
                                  type="button"
                                  onClick={() => handleOptionalImageAction(msg, label)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/85 dark:bg-[#131720]/85 border border-[#E4E7EC] dark:border-[#232938] hover:border-[var(--accent)] text-xs font-medium text-[#111827] dark:text-[#E5E7EB] hover:text-[var(--accent-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          )}

                          {msg.actionCard && (
                            <div className="w-full">
                              <ActionCard
                                card={msg.actionCard}
                                permissions={permissions}
                                onUpdate={(updated) => handleUpdateCard(msg.id, updated)}
                                onValidate={(card) => handleValidateCard(msg.id, card)}
                                onSaveContact={handleSaveContactFromCard}
                                onOpenContacts={() => setActiveTab('contacts')}
                                onOpenPermissions={() => setActiveTab('permissions')}
                              />
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-3 px-1">
                            <span className="text-[11px] text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
                              {formatHourMinute(msg.timestamp)}
                            </span>
                            {!msg.isError && !msg.isOfflineNotice && msg.deepenPrompt && (
                              <button
                                type="button"
                                onClick={() =>
                                  void sendPrompt(msg.deepenPrompt!, {
                                    detailLevel: 'detailed',
                                    hasUserQuestion: true,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)] hover:underline transition-colors cursor-pointer"
                              >
                                <span>Approfondir</span>
                              </button>
                            )}
                            {!msg.isError &&
                              !msg.isOfflineNotice &&
                              isSpeechSynthesisSupported() && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleSpeakMessage(msg)}
                                  aria-label={
                                    speakingMessageId === msg.id
                                      ? 'Arrêter la lecture vocale'
                                      : 'Écouter la réponse'
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5B6472] dark:text-[#9CA3AF] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
                                >
                                  {speakingMessageId === msg.id ? (
                                    <>
                                      <Square
                                        className="w-3 h-3 fill-current"
                                        aria-hidden="true"
                                      />
                                      <span>Arrêter</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Écouter</span>
                                    </>
                                  )}
                                </button>
                              )}
                          </div>
                        </div>
                      );
                    })}

                    {isLoading && (
                      <div className="flex items-start">
                        <div className="bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl rounded-bl-sm px-4 py-2.5 text-sm text-[#5B6472] dark:text-[#9CA3AF] flex items-center gap-3">
                          <span>Adrien analyse votre demande…</span>
                          <button
                            type="button"
                            onClick={handleCancelPendingRequest}
                            className="min-h-[30px] px-2.5 rounded-lg bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] cursor-pointer whitespace-nowrap"
                          >
                            Stop / Annuler
                          </button>
                        </div>
                      </div>
                    )}

                    <div ref={bottomAnchorRef} />
                  </div>
                )}
              </div>

              {/* Single slim responsive Liquid Glass command bar (1 line at rest, safe-area aware) */}
              <div className="fixed bottom-0 left-0 right-0 z-30 pointer-events-none bg-transparent px-2.5 sm:px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:sticky lg:bottom-4 lg:z-20 lg:px-0 lg:pt-3 lg:pb-0 lg:mt-4">
                <div className="pointer-events-auto max-w-2xl mx-auto lg:max-w-none space-y-1.5">
                  {selectedMediaName && (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[var(--accent-soft)] rounded-xl text-xs text-[var(--accent-text)]">
                      <span className="truncate">
                        {selectedImage ? 'Image prête' : 'Média prêt'} : {selectedMediaName}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMediaName(null);
                          setSelectedImage(null);
                        }}
                        aria-label="Retirer le média"
                        className="p-1 hover:opacity-80 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={handleSubmit}
                    className={`flex ${
                      isMultilineInput ? 'items-end' : 'items-center'
                    } gap-1 sm:gap-1.5 glass-input-bar bg-white/95 dark:bg-[#131720]/95 border rounded-2xl px-1.5 py-1 sm:px-2 sm:py-1.5 transition-all ${
                      isCommandHighlighted
                        ? 'ring-2 ring-[var(--accent)] border-[var(--accent)] shadow-md'
                        : 'border-[#E4E7EC] dark:border-[#232938] focus-within:border-[var(--accent)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setIsScreenScanOpen(true)}
                      aria-label="Scanner l’écran ou analyser une image"
                      title="Scanner l’écran / Analyser"
                      className="h-[38px] w-[38px] sm:h-[40px] sm:w-[40px] rounded-xl bg-[var(--accent-soft)] hover:opacity-90 text-[var(--accent-text)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                    >
                      <ScanSearch className="w-[18px] h-[18px]" aria-hidden="true" />
                    </button>

                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={inputValue}
                      onChange={(e) => {
                        setInputValue(e.target.value);
                        if (!e.target.value.trim()) setActivePrefillType(null);
                      }}
                      onKeyDown={handleKeyDown}
                      placeholder={
                        selectedImage
                          ? 'Question sur l’image…'
                          : 'Écrire ou demander…'
                      }
                      aria-label="Zone de commande d’Adrien"
                      className={`flex-1 min-w-0 h-[38px] max-h-[104px] px-2.5 py-[8px] rounded-xl bg-transparent text-[15px] leading-[22px] text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#6B7280] dark:placeholder:text-[#9CA3AF] focus:outline-none resize-none ${
                        !inputValue
                          ? 'overflow-hidden whitespace-nowrap placeholder:truncate'
                          : 'overflow-y-auto'
                      }`}
                    />

                    {permissions.media !== 'denied' && (
                      <>
                        <input
                          ref={mediaInputRef}
                          type="file"
                          accept="image/*,video/*"
                          onChange={(e) => void handleMediaPicked(e)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => void handleTriggerMediaPick()}
                          aria-label="Joindre une photo ou capture"
                          title="Joindre une photo ou capture"
                          className="h-[38px] w-[38px] sm:h-[40px] sm:w-[40px] rounded-xl bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                        >
                          <ImageIcon className="w-[18px] h-[18px]" aria-hidden="true" />
                        </button>
                      </>
                    )}

                    {supportsVoice && (
                      <button
                        type="button"
                        onClick={() => void toggleVoiceDictation()}
                        aria-label={
                          isListening ? 'Arrêter la dictée' : 'Dicter une demande'
                        }
                        title={isListening ? 'Arrêter la dictée' : 'Dicter'}
                        className={`h-[38px] w-[38px] sm:h-[40px] sm:w-[40px] rounded-xl flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                          permissions.microphone === 'denied' ||
                          permissions.microphone === 'blocked'
                            ? 'bg-black/[0.04] dark:bg-white/[0.06] text-[#9CA3AF] dark:text-[#6B7280]'
                            : isListening
                              ? 'bg-[#FEF2F2] dark:bg-[#3B1219] text-[#DC2626] dark:text-[#FCA5A5] border border-[#FECACA] dark:border-[#7F1D1D]'
                              : 'bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                        }`}
                      >
                        {isListening ? (
                          <MicOff className="w-[18px] h-[18px]" aria-hidden="true" />
                        ) : (
                          <Mic className="w-[18px] h-[18px]" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    <button
                      type="submit"
                      disabled={!inputValue.trim() && !selectedImage}
                      aria-label="Envoyer la demande"
                      className="h-[38px] w-[38px] sm:h-[40px] sm:w-[40px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.97] disabled:bg-[#E5E7EB] dark:disabled:bg-[#232938] disabled:text-[#9CA3AF] dark:disabled:text-[#6B7280] text-white flex items-center justify-center transition-all shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-[18px] h-[18px]" aria-hidden="true" />
                    </button>
                  </form>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Right column (desktop) & Bottom Sheet (mobile) for Reminders */}
        <RemindersPanel
          isOpenMobile={isRemindersOpenMobile}
          onCloseMobile={() => setIsRemindersOpenMobile(false)}
          reminders={reminders}
          contacts={contacts}
          onToggleReminder={handleToggleReminder}
          onDeleteReminder={handleDeleteReminder}
          onQuickCallOrMessage={(prefill) => focusInputAtEnd(prefill, true)}
          onOpenAllContacts={() => setActiveTab('contacts')}
        />
      </main>

      {/* Autonomous Draggable Floating Assistant Bubble (hidden only when explicitly denied) */}
      {permissions.overlay !== 'denied' && (
        <FloatingCube
          config={avatarConfig}
          voiceConfig={voiceConfig}
          contacts={contacts}
          permissions={permissions}
          shortMemory={shortMemory}
          hasBottomBar={activeTab === 'chat'}
          isAssistantActive={isListening || isLoading || Boolean(speakingMessageId)}
          isSpeakingApp={Boolean(speakingMessageId)}
          overlayServiceActive={overlayActive}
          userFirstName={userPrefs.firstName}
          dismissErrorSignal={errorDismissSeq}
          onRequestMicPermission={(onResult) =>
            requestPermissionWithRationale('microphone', onResult)
          }
          onActivateCommandBar={() => {
            setIsShowingHome(false);
            focusInputAtEnd(undefined, true);
          }}
          onOpenScreenScan={() => {
            setActiveTab('chat');
            setIsScreenScanOpen(true);
          }}
          onOpenAvatarCustomizer={() => setIsAvatarCustomizerOpen(true)}
          onToggleOverlayService={() => void handleToggleOverlayAssistant()}
          onClearMemory={handleClearShortMemory}
          onRecordMessagePair={(userText, assistantText, card, mode = 'bulle') => {
            const nowIso = new Date().toISOString();
            setMessages((prev) => [
              ...prev,
              {
                id: createId(),
                role: 'user',
                text: userText,
                timestamp: nowIso,
              },
              {
                id: createId(),
                role: 'assistant',
                text: assistantText,
                timestamp: new Date().toISOString(),
                actionCard: card,
              },
            ]);
            appendShortMemoryPair(userText, assistantText, mode);
          }}
          onRecordFrequentContact={(name) =>
            setUserPrefs(recordFrequentContact(name))
          }
          onOpenAndroidSettings={(target) => openSystemSettingsWithFeedback(target)}
          onOpenContacts={() => setActiveTab('contacts')}
          onSaveContact={handleSaveContactFromCard}
          onQuickCreateReminder={(text, timeLabel = 'Plus tard') => {
            const cleanText = text.trim().slice(0, 180);
            if (!cleanText) {
              return { saved: false, notificationStatus: permissions.notifications };
            }
            const newReminder: ReminderItem = {
              id: createId(),
              text: cleanText,
              timeLabel,
              done: false,
              createdAt: new Date().toISOString(),
            };
            setReminders((prev) => [newReminder, ...prev]);
            if (permissions.notifications === 'granted') {
              sendLocalNotification(
                'Adrien · Rappel enregistré',
                `${cleanText} (${timeLabel})`
              );
              showToast(`${getNaturalStatusReply('rappel_note')} (avec notification)`);
            } else {
              showToast(getNaturalStatusReply('rappel_note'));
            }
            return { saved: true, notificationStatus: permissions.notifications };
          }}
          onPassivePermissionsSync={(updates) => {
            if (!Object.keys(updates).length) return;
            setPermissions((prev) => {
              let changed = false;
              const next = { ...prev };
              for (const [k, v] of Object.entries(updates) as Array<
                [PermissionKey, PermissionDecision]
              >) {
                if (v && next[k] !== v) {
                  next[k] = v;
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
          }}
        />
      )}

      {/* Avatar Customizer Studio */}
      <AvatarCustomizer
        isOpen={isAvatarCustomizerOpen}
        config={avatarConfig}
        isAssistantCurrentlyActive={
          isListening || isLoading || Boolean(speakingMessageId)
        }
        onChangeConfig={setAvatarConfig}
        onClose={() => setIsAvatarCustomizerOpen(false)}
        onNotify={showToast}
      />

      {/* On-demand Screen Scan / Analyze modal */}
      <ScreenScanSheet
        isOpen={isScreenScanOpen}
        permissions={permissions}
        onClose={() => setIsScreenScanOpen(false)}
        onOpenPermissions={() => setActiveTab('permissions')}
        onSubmitScan={({
          prompt,
          hasUserQuestion,
          imageBase64,
          imageMimeType,
          previewDataUrl,
        }) =>
          void sendPrompt(prompt, {
            hasUserQuestion,
            imageBase64,
            imageMimeType,
            previewDataUrl,
            modeOverride: 'scan',
          })
        }
      />

      {/* Short Explanation Rationale Sheet before OS permission request */}
      <PermissionPromptSheet
        permissionKey={promptedPermissionKey}
        currentDecision={
          promptedPermissionKey ? permissions[promptedPermissionKey] : 'unknown'
        }
        onConfirmAllow={(key) => void handleConfirmPermissionPrompt(key)}
        onOpenSettings={handleOpenSettingsFromPrompt}
        onDismissFallback={handleDismissPermissionPrompt}
      />

      {/* Non-blocking subtle confirmation toast with optional system settings action */}
      {toastState && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#111827] dark:bg-[#F3F4F6] text-white dark:text-[#111827] text-xs font-medium shadow-lg flex items-center gap-3 max-w-[92vw] animate-card-enter"
        >
          <span className="truncate">{toastState.message}</span>
          {toastState.actionLabel && toastState.onAction && (
            <button
              type="button"
              onClick={() => {
                const act = toastState.onAction;
                setToastState(null);
                act?.();
              }}
              className="px-2.5 py-1 rounded-lg bg-white/15 dark:bg-black/10 hover:bg-white/25 dark:hover:bg-black/20 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {toastState.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

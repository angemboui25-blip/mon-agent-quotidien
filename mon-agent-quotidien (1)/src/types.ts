export type ActionType =
  | 'message'
  | 'whatsapp'
  | 'appel'
  | 'rappel'
  | 'ouvrir_appli'
  | 'identifier'
  | 'note';

export type ActiveTab = 'chat' | 'contacts' | 'permissions';

export type ThemeMode = 'light' | 'dark';

export type PermissionKey =
  | 'microphone'
  | 'overlay'
  | 'contacts'
  | 'phoneSms'
  | 'media'
  | 'notifications'
  | 'appsAccessibility'
  | 'screenScan';

export type PermissionDecision =
  | 'granted'
  | 'denied'
  | 'blocked'
  | 'unsupported'
  | 'unknown';

export type PermissionsState = Record<PermissionKey, PermissionDecision>;

export type AvatarColorId =
  | 'cobalt'
  | 'emerald'
  | 'plum'
  | 'terracotta'
  | 'slate'
  | 'indigo';

export type AvatarStyleId = 'spark' | 'orb' | 'cube' | 'initial';
export type AvatarPaletteId =
  | 'galaxy'
  | 'aurora'
  | 'graphite'
  | 'solar'
  | 'monochrome';
export type AvatarAnimationId = 'breathe' | 'active_pulse' | 'static';
export type AvatarSizeId = 'compact' | 'normal' | 'large';

export interface AvatarConfig {
  style: AvatarStyleId;
  palette: AvatarPaletteId;
  animation: AvatarAnimationId;
  size: AvatarSizeId;
  idleOpacity: number;
  color: AvatarColorId;
}

export interface ActionCardData {
  id: string;
  actionType: ActionType;
  title: string;
  status: 'pending' | 'validated';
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
  validatedAt?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  imagePreviewUrl?: string;
  actionCard?: ActionCardData;
  optionalActions?: string[];
  sourceImageBase64?: string;
  sourceImageMimeType?: string;
  isError?: boolean;
  isOfflineNotice?: boolean;
  isCancelledNotice?: boolean;
  errorCauseLabel?: string;
  errorTechnicalDetails?: string;
  webSources?: Array<{ url: string; title?: string }>;
  detailLevel?: 'concise' | 'detailed';
  deepenPrompt?: string;
  retryPrompt?: string;
  retryImageBase64?: string;
  retryImageMimeType?: string;
}

export interface ReminderItem {
  id: string;
  text: string;
  timeLabel: string;
  done: boolean;
  createdAt: string;
}

export interface SavedContact {
  id: string;
  name: string;
  relation?: string;
  phone: string;
}

export interface QuickActionConfig {
  id: ActionType;
  label: string;
  prefill: string;
}

export type DisplayQualityId = 'eco' | 'balanced' | 'high';

export interface LiquidGlassConfig {
  enabled: boolean;
  opacity: number;
  blur: number;
  quality: DisplayQualityId;
}

export type AssistantModeId = 'accueil' | 'bulle' | 'scan' | 'chat';

export interface ShortMemoryEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mode: AssistantModeId;
  timestamp: string;
}

export interface VoiceConfig {
  voiceURI: string;
  rate: number;
  pitch: number;
  autoSpeak: boolean;
  preferServerTts?: boolean;
}

export interface UserPreferences {
  firstName: string;
  frequentContacts: string[];
  webSearchEnabled?: boolean;
}

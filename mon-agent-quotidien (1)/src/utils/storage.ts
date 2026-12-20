import type {
  AvatarColorId,
  AvatarConfig,
  ChatMessage,
  DisplayQualityId,
  LiquidGlassConfig,
  PermissionDecision,
  PermissionsState,
  ReminderItem,
  SavedContact,
  ShortMemoryEntry,
  ThemeMode,
  UserPreferences,
  VoiceConfig,
} from '../types.ts';

const MESSAGES_KEY = 'mon_agent_quotidien_messages_v1';
const REMINDERS_KEY = 'mon_agent_quotidien_reminders_v1';
const CONTACTS_KEY = 'mon_agent_quotidien_contacts_v1';
const PERMISSIONS_KEY = 'adrien_permissions_v3';
const AVATAR_KEY = 'adrien_avatar_v3';
const THEME_KEY = 'adrien_theme_v1';
const ACCENT_KEY = 'adrien_accent_v1';
const LIQUID_GLASS_KEY = 'adrien_liquid_glass_v2';
const SHORT_MEMORY_KEY = 'adrien_short_memory_v1';
const VOICE_CONFIG_KEY = 'adrien_voice_v1';
const USER_PREFS_KEY = 'adrien_user_prefs_v1';
export const MAX_SHORT_MEMORY_ENTRIES = 10;

export const DEFAULT_PERMISSIONS: PermissionsState = {
  microphone: 'unknown',
  overlay: 'unknown',
  screenScan: 'unknown',
  contacts: 'unknown',
  phoneSms: 'unknown',
  media: 'unknown',
  notifications: 'unknown',
  appsAccessibility: 'unknown',
};

export const DEFAULT_AVATAR: AvatarConfig = {
  style: 'spark',
  palette: 'galaxy',
  animation: 'breathe',
  size: 'normal',
  idleOpacity: 0.9,
  color: 'cobalt',
};

export const DEFAULT_LIQUID_GLASS: LiquidGlassConfig = {
  enabled: true,
  opacity: 0.16,
  blur: 22,
  quality: 'high',
};

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  voiceURI: '',
  rate: 0.98,
  pitch: 1,
  autoSpeak: true,
  preferServerTts: false,
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function makeContactId(name: string, idx: number): string {
  return `contact_${idx}_${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

export function loadMessages(): ChatMessage[] {
  if (typeof window === 'undefined') return [];
  const parsed = safeParse<Array<Partial<ChatMessage>>>(
    localStorage.getItem(MESSAGES_KEY),
    []
  );
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (m): m is ChatMessage =>
      Boolean(m) &&
      typeof m.id === 'string' &&
      (m.role === 'user' || m.role === 'assistant') &&
      typeof m.text === 'string' &&
      typeof m.timestamp === 'string'
  );
}

export function saveMessages(messages: ChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    const compact = messages
      .slice(-50)
      .map(
        ({
          imagePreviewUrl: _omitPreview,
          sourceImageBase64: _omitSrcB64,
          sourceImageMimeType: _omitSrcMime,
          retryImageBase64: _omitRetryB64,
          retryImageMimeType: _omitRetryMime,
          ...rest
        }) => rest
      );
    localStorage.setItem(MESSAGES_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearMessages(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(MESSAGES_KEY);
}

export function loadReminders(): ReminderItem[] {
  if (typeof window === 'undefined') return [];
  const parsed = safeParse<Array<Partial<ReminderItem>>>(
    localStorage.getItem(REMINDERS_KEY),
    []
  );
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (r): r is ReminderItem =>
      Boolean(r) &&
      typeof r.id === 'string' &&
      typeof r.text === 'string' &&
      typeof r.timeLabel === 'string' &&
      typeof r.done === 'boolean'
  );
}

export function saveReminders(reminders: ReminderItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(REMINDERS_KEY, JSON.stringify(reminders));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadContacts(): SavedContact[] {
  if (typeof window === 'undefined') return [];
  const parsed = safeParse<Array<Partial<SavedContact>>>(
    localStorage.getItem(CONTACTS_KEY),
    []
  );
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((c) => typeof c.name === 'string' && typeof c.phone === 'string')
    .map((c, idx) => ({
      id: typeof c.id === 'string' && c.id ? c.id : makeContactId(c.name!, idx),
      name: c.name!.trim(),
      relation:
        typeof c.relation === 'string' ? c.relation.trim() || undefined : undefined,
      phone: c.phone!.trim(),
    }));
}

export function saveContacts(contacts: SavedContact[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(contacts.slice(0, 200)));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertContact(
  name: string,
  phone: string,
  relation?: string
): SavedContact[] {
  const cleanName = name.trim();
  const cleanPhone = phone.trim();
  const cleanRelation = relation?.trim() || undefined;
  const current = loadContacts();
  if (!cleanName || !cleanPhone) return current;

  const existingIndex = current.findIndex(
    (c) => c.name.toLowerCase() === cleanName.toLowerCase()
  );
  const next = [...current];
  if (existingIndex >= 0) {
    next[existingIndex] = {
      ...next[existingIndex],
      name: cleanName,
      phone: cleanPhone,
      relation: cleanRelation ?? next[existingIndex].relation,
    };
  } else {
    next.unshift({
      id: `contact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      relation: cleanRelation,
      phone: cleanPhone,
    });
  }
  saveContacts(next);
  return next;
}

function resolveStoredDecision(
  value: unknown,
  fallback: PermissionDecision
): PermissionDecision {
  if (
    value === 'granted' ||
    value === 'denied' ||
    value === 'blocked' ||
    value === 'unsupported' ||
    value === 'unknown'
  ) {
    return value;
  }
  return fallback;
}

export function loadPermissions(): PermissionsState {
  if (typeof window === 'undefined') return DEFAULT_PERMISSIONS;
  const parsed = safeParse<Partial<PermissionsState>>(
    localStorage.getItem(PERMISSIONS_KEY),
    {}
  );
  return {
    microphone: resolveStoredDecision(
      parsed.microphone,
      DEFAULT_PERMISSIONS.microphone
    ),
    overlay: resolveStoredDecision(parsed.overlay, DEFAULT_PERMISSIONS.overlay),
    screenScan: resolveStoredDecision(
      parsed.screenScan,
      DEFAULT_PERMISSIONS.screenScan
    ),
    contacts: resolveStoredDecision(
      parsed.contacts,
      DEFAULT_PERMISSIONS.contacts
    ),
    phoneSms: resolveStoredDecision(
      parsed.phoneSms,
      DEFAULT_PERMISSIONS.phoneSms
    ),
    media: resolveStoredDecision(parsed.media, DEFAULT_PERMISSIONS.media),
    notifications: resolveStoredDecision(
      parsed.notifications,
      DEFAULT_PERMISSIONS.notifications
    ),
    appsAccessibility: resolveStoredDecision(
      parsed.appsAccessibility,
      DEFAULT_PERMISSIONS.appsAccessibility
    ),
  };
}

export function savePermissions(permissions: PermissionsState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(permissions));
  } catch {
    // Ignore storage quota errors
  }
}

const VALID_COLORS = new Set([
  'cobalt',
  'emerald',
  'indigo',
  'plum',
  'terracotta',
  'slate',
]);
const VALID_STYLES = new Set(['spark', 'orb', 'cube', 'initial']);
const VALID_PALETTES = new Set([
  'galaxy',
  'aurora',
  'graphite',
  'solar',
  'monochrome',
]);
const VALID_ANIMATIONS = new Set(['breathe', 'active_pulse', 'static']);
const VALID_SIZES = new Set(['compact', 'normal', 'large']);

export function loadAvatarConfig(): AvatarConfig {
  if (typeof window === 'undefined') return DEFAULT_AVATAR;
  const parsed = safeParse<Partial<AvatarConfig>>(localStorage.getItem(AVATAR_KEY), {});
  const rawOpacity =
    typeof parsed.idleOpacity === 'number' && Number.isFinite(parsed.idleOpacity)
      ? Math.min(1, Math.max(0.35, parsed.idleOpacity))
      : DEFAULT_AVATAR.idleOpacity;

  return {
    style:
      parsed.style && VALID_STYLES.has(parsed.style)
        ? parsed.style
        : DEFAULT_AVATAR.style,
    palette:
      parsed.palette && VALID_PALETTES.has(parsed.palette)
        ? parsed.palette
        : DEFAULT_AVATAR.palette,
    animation:
      parsed.animation && VALID_ANIMATIONS.has(parsed.animation)
        ? parsed.animation
        : DEFAULT_AVATAR.animation,
    size:
      parsed.size && VALID_SIZES.has(parsed.size)
        ? parsed.size
        : DEFAULT_AVATAR.size,
    idleOpacity: rawOpacity,
    color:
      parsed.color && VALID_COLORS.has(parsed.color)
        ? parsed.color
        : DEFAULT_AVATAR.color,
  };
}

export function saveAvatarConfig(config: AvatarConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AVATAR_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const stored = localStorage.getItem(THEME_KEY);
  return stored === 'dark' ? 'dark' : 'light';
}

export function saveThemeMode(mode: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAccentColor(): AvatarColorId {
  if (typeof window === 'undefined') return 'cobalt';
  const stored = localStorage.getItem(ACCENT_KEY);
  if (
    stored === 'cobalt' ||
    stored === 'emerald' ||
    stored === 'indigo' ||
    stored === 'plum' ||
    stored === 'terracotta' ||
    stored === 'slate'
  ) {
    return stored;
  }
  return 'cobalt';
}

export function saveAccentColor(color: AvatarColorId): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ACCENT_KEY, color);
  } catch {
    // Ignore storage quota errors
  }
}

const VALID_QUALITIES = new Set<DisplayQualityId>(['eco', 'balanced', 'high']);

export function loadLiquidGlassConfig(): LiquidGlassConfig {
  if (typeof window === 'undefined') return DEFAULT_LIQUID_GLASS;
  const parsed = safeParse<Partial<LiquidGlassConfig>>(
    localStorage.getItem(LIQUID_GLASS_KEY),
    {}
  );
  const rawOpacity =
    typeof parsed.opacity === 'number' && Number.isFinite(parsed.opacity)
      ? Math.min(0.95, Math.max(0.08, parsed.opacity))
      : DEFAULT_LIQUID_GLASS.opacity;
  const rawBlur =
    typeof parsed.blur === 'number' && Number.isFinite(parsed.blur)
      ? Math.min(32, Math.max(0, Math.round(parsed.blur)))
      : DEFAULT_LIQUID_GLASS.blur;

  return {
    enabled:
      typeof parsed.enabled === 'boolean'
        ? parsed.enabled
        : DEFAULT_LIQUID_GLASS.enabled,
    opacity: Number(rawOpacity.toFixed(2)),
    blur: rawBlur,
    quality:
      parsed.quality && VALID_QUALITIES.has(parsed.quality)
        ? parsed.quality
        : DEFAULT_LIQUID_GLASS.quality,
  };
}

export function saveLiquidGlassConfig(config: LiquidGlassConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LIQUID_GLASS_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadShortMemory(): ShortMemoryEntry[] {
  if (typeof window === 'undefined') return [];
  const parsed = safeParse<Array<Partial<ShortMemoryEntry>>>(
    localStorage.getItem(SHORT_MEMORY_KEY),
    []
  );
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (item): item is ShortMemoryEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.text === 'string' &&
        (item.mode === 'accueil' ||
          item.mode === 'bulle' ||
          item.mode === 'scan' ||
          item.mode === 'chat') &&
        typeof item.timestamp === 'string'
    )
    .slice(-MAX_SHORT_MEMORY_ENTRIES);
}

export function saveShortMemory(entries: ShortMemoryEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      SHORT_MEMORY_KEY,
      JSON.stringify(entries.slice(-MAX_SHORT_MEMORY_ENTRIES))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearShortMemory(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(SHORT_MEMORY_KEY);
}

function clampVoiceNumber(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Number(Math.min(1.3, Math.max(0.7, val)).toFixed(2));
}

export function loadVoiceConfig(): VoiceConfig {
  if (typeof window === 'undefined') return DEFAULT_VOICE_CONFIG;
  const parsed = safeParse<Partial<VoiceConfig>>(
    localStorage.getItem(VOICE_CONFIG_KEY),
    {}
  );
  return {
    voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
    rate: clampVoiceNumber(parsed.rate, DEFAULT_VOICE_CONFIG.rate),
    pitch: clampVoiceNumber(parsed.pitch, DEFAULT_VOICE_CONFIG.pitch),
    autoSpeak:
      typeof parsed.autoSpeak === 'boolean'
        ? parsed.autoSpeak
        : DEFAULT_VOICE_CONFIG.autoSpeak,
    preferServerTts:
      typeof parsed.preferServerTts === 'boolean'
        ? parsed.preferServerTts
        : DEFAULT_VOICE_CONFIG.preferServerTts,
  };
}

export function saveVoiceConfig(config: VoiceConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(VOICE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_USER_PREFS: UserPreferences = {
  firstName: '',
  frequentContacts: [],
  webSearchEnabled: false,
};

export function loadUserPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_USER_PREFS;
  const parsed = safeParse<Partial<UserPreferences>>(
    localStorage.getItem(USER_PREFS_KEY),
    {}
  );
  return {
    firstName:
      typeof parsed.firstName === 'string' ? parsed.firstName.trim().slice(0, 32) : '',
    frequentContacts: Array.isArray(parsed.frequentContacts)
      ? parsed.frequentContacts
          .filter((name): name is string => typeof name === 'string' && Boolean(name.trim()))
          .map((name) => name.trim())
          .slice(0, 6)
      : [],
    webSearchEnabled: parsed.webSearchEnabled === true,
  };
}

export function saveUserPreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      USER_PREFS_KEY,
      JSON.stringify({
        firstName: prefs.firstName.trim().slice(0, 32),
        frequentContacts: prefs.frequentContacts.slice(0, 6),
        webSearchEnabled: prefs.webSearchEnabled === true,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function recordFrequentContact(name: string): UserPreferences {
  const clean = name.trim();
  const current = loadUserPreferences();
  if (!clean) return current;
  const nextList = [
    clean,
    ...current.frequentContacts.filter(
      (item) => item.toLowerCase() !== clean.toLowerCase()
    ),
  ].slice(0, 6);
  const next: UserPreferences = {
    ...current,
    frequentContacts: nextList,
  };
  saveUserPreferences(next);
  return next;
}

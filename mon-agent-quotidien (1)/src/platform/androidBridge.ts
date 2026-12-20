import type {
  AvatarConfig,
  PermissionDecision,
  PermissionKey,
  PermissionsState,
  SavedContact,
} from '../types.ts';

interface ContactPickerEntry {
  name?: string[];
  tel?: string[];
}

interface NavigatorWithContacts extends Navigator {
  contacts?: {
    select: (
      properties: Array<'name' | 'tel'>,
      options?: { multiple?: boolean }
    ) => Promise<ContactPickerEntry[]>;
  };
}

interface AdrienAndroidNativeBridge {
  requestRuntimePermissions?: () => void;
  pickContact?: () => void;
  openAppSettings?: () => void;
  openOverlaySettings?: () => void;
  canDrawOverlays?: () => boolean;
  isOverlayServiceRunning?: () => boolean;
  startOverlayAssistant?: (configJson?: string) => string;
  updateOverlayConfig?: (configJson: string) => void;
  stopOverlayAssistant?: () => void;
  consumePendingOverlayAction?: () => string;
  consumePendingShare?: () => string;
  getRuntimePermissionsStatus?: () => string;
}

interface CapacitorContactsPluginEntry {
  name?: { display?: string | null; given?: string | null; family?: string | null } | string;
  displayName?: string;
  phones?: Array<{ number?: string | null }>;
  phoneNumbers?: Array<{ number?: string | null }>;
}

interface CapacitorContactsPlugin {
  checkPermissions?: () => Promise<{ contacts?: string }>;
  requestPermissions?: () => Promise<{ contacts?: string }>;
  pickContact?: (options?: {
    projection?: { name?: boolean; phones?: boolean };
  }) => Promise<{ contact?: CapacitorContactsPluginEntry } | CapacitorContactsPluginEntry>;
  getContacts?: (options?: {
    projection?: { name?: boolean; phones?: boolean };
  }) => Promise<{ contacts?: CapacitorContactsPluginEntry[] }>;
}

interface CapacitorStandardPermissionPlugin {
  checkPermissions?: () => Promise<Record<string, string | undefined>>;
  requestPermissions?: (opts?: Record<string, unknown>) => Promise<Record<string, string | undefined>>;
}

interface CapacitorVoiceRecorderPlugin {
  hasAudioRecordingPermission?: () => Promise<{ value?: boolean }>;
  requestAudioRecordingPermission?: () => Promise<{ value?: boolean }>;
}

interface WindowWithCapacitor extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      Contacts?: CapacitorContactsPlugin;
      LocalNotifications?: CapacitorStandardPermissionPlugin;
      SpeechRecognition?: CapacitorStandardPermissionPlugin;
      VoiceRecorder?: CapacitorVoiceRecorderPlugin;
      Camera?: CapacitorStandardPermissionPlugin;
      NativeSettings?: {
        openAndroid?: (opts: { option: string }) => Promise<void>;
        open?: (opts: { optionAndroid?: string }) => Promise<void>;
      };
    };
  };
  AndroidInterface?: unknown;
  AdrienAndroid?: AdrienAndroidNativeBridge;
}

export interface RuntimePlatformInfo {
  mode: 'web' | 'capacitor' | 'webview';
  label: string;
  hasNativeAndroidBridge: boolean;
  supportsContactPicker: boolean;
  supportsNotifications: boolean;
  supportsDisplayCapture: boolean;
}

export function getRuntimePlatformInfo(): RuntimePlatformInfo {
  if (typeof window === 'undefined') {
    return {
      mode: 'web',
      label: 'Navigateur Web',
      hasNativeAndroidBridge: false,
      supportsContactPicker: false,
      supportsNotifications: false,
      supportsDisplayCapture: false,
    };
  }

  const win = window as unknown as WindowWithCapacitor;
  const hasNativeAndroidBridge = Boolean(win.AdrienAndroid);

  let mode: 'web' | 'capacitor' | 'webview' = 'web';
  let label = 'Navigateur Web (prêt pour Capacitor / APK)';

  if (win.Capacitor?.isNativePlatform?.() || hasNativeAndroidBridge) {
    mode = 'capacitor';
    label = 'Conteneur natif Capacitor Android';
  } else if (win.AndroidInterface || /wv\)/i.test(navigator.userAgent)) {
    mode = 'webview';
    label = 'Android WebView';
  }

  const nav = navigator as NavigatorWithContacts;
  const supportsContactPicker = Boolean(
    nav.contacts && typeof nav.contacts.select === 'function'
  );
  const supportsNotifications = 'Notification' in window;
  const supportsDisplayCapture = Boolean(
    navigator.mediaDevices &&
      typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );

  return {
    mode,
    label,
    hasNativeAndroidBridge,
    supportsContactPicker,
    supportsNotifications,
    supportsDisplayCapture,
  };
}

export async function captureSingleScreenFrame(): Promise<{
  base64: string;
  mimeType: string;
  previewDataUrl: string;
}> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getDisplayMedia !== 'function'
  ) {
    throw new Error('SCREEN_CAPTURE_UNSUPPORTED');
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
  });

  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();

    await new Promise<void>((resolve) => {
      if (video.readyState >= 2) {
        resolve();
      } else {
        video.onloadeddata = () => resolve();
      }
    });

    const maxW = 1280;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = vw > maxW ? maxW / vw : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('CANVAS_UNAVAILABLE');
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] || '';
    return {
      base64,
      mimeType: 'image/jpeg',
      previewDataUrl: dataUrl,
    };
  } finally {
    // Always stop capture stream immediately — never capture continuously
    stream.getTracks().forEach((track) => track.stop());
  }
}

export async function readImageFileAsBase64(file: File): Promise<{
  base64: string;
  mimeType: string;
  previewDataUrl: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('FILE_READ_ERROR'));
    reader.readAsDataURL(file);
  });

  const mimeMatch = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  return {
    mimeType: mimeMatch?.[1] || file.type || 'image/jpeg',
    base64: mimeMatch?.[2] || '',
    previewDataUrl: dataUrl,
  };
}

export function createSimulatedScreenCapture(preset: {
  label: string;
  headline: string;
  subtitle: string;
  quote: string;
}): {
  base64: string;
  mimeType: string;
  previewDataUrl: string;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { base64: '', mimeType: 'image/png', previewDataUrl: '' };
  }

  // Dark cinema-like simulated video frame
  const grad = ctx.createLinearGradient(0, 0, 960, 540);
  grad.addColorStop(0, '#0F172A');
  grad.addColorStop(1, '#1E293B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 960, 540);

  // Subtle top bar mimicking a streaming player
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, 0, 960, 58);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 20px sans-serif';
  ctx.fillText(preset.label, 32, 36);

  // Center visual scene description
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 34px sans-serif';
  ctx.fillText(preset.headline, 48, 210);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 24px sans-serif';
  ctx.fillText(preset.subtitle, 48, 260);

  // Bottom subtitle overlay
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(48, 390, 864, 92);
  ctx.fillStyle = '#FDE047';
  ctx.font = '600 24px sans-serif';
  ctx.fillText(preset.quote, 72, 444);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return {
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
    previewDataUrl: dataUrl,
  };
}

export interface NativeContactPickResult {
  status: 'picked' | 'cancelled' | 'permission_denied' | 'unavailable' | 'error';
  contacts: Array<Omit<SavedContact, 'id'>>;
  errorMessage?: string;
}

function extractCapacitorContact(
  entry?: CapacitorContactsPluginEntry
): Omit<SavedContact, 'id'> | null {
  if (!entry) return null;
  let name = '';
  if (typeof entry.name === 'string') {
    name = entry.name.trim();
  } else if (entry.name && typeof entry.name === 'object') {
    name = (
      entry.name.display ||
      [entry.name.given, entry.name.family].filter(Boolean).join(' ')
    ).trim();
  }
  if (!name && entry.displayName) {
    name = entry.displayName.trim();
  }

  const phonesList = entry.phones ?? entry.phoneNumbers ?? [];
  const phone = phonesList.find((p) => p?.number?.trim())?.number?.trim() ?? '';

  if (!name || !phone) return null;
  return { name, phone };
}

export async function pickNativeContacts(): Promise<NativeContactPickResult> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { status: 'unavailable', contacts: [] };
  }

  const win = window as unknown as WindowWithCapacitor;

  // 1. Try native Capacitor Contacts plugin (checkPermissions -> requestPermissions -> pickContact/getContacts)
  const capContacts = win.Capacitor?.Plugins?.Contacts;
  if (capContacts) {
    try {
      let contactPermState: string | undefined;
      if (typeof capContacts.checkPermissions === 'function') {
        const checked = await capContacts.checkPermissions();
        contactPermState = checked?.contacts;
      }

      if (contactPermState === 'denied') {
        return { status: 'permission_denied', contacts: [] };
      }

      if (
        contactPermState !== 'granted' &&
        typeof capContacts.requestPermissions === 'function'
      ) {
        const requested = await capContacts.requestPermissions();
        if (requested?.contacts === 'denied') {
          return { status: 'permission_denied', contacts: [] };
        }
      }

      if (typeof capContacts.pickContact === 'function') {
        const pickedRes = await capContacts.pickContact({
          projection: { name: true, phones: true },
        });
        const rawEntry =
          pickedRes && 'contact' in pickedRes && pickedRes.contact
            ? pickedRes.contact
            : (pickedRes as CapacitorContactsPluginEntry);
        const mapped = extractCapacitorContact(rawEntry);
        return mapped
          ? { status: 'picked', contacts: [mapped] }
          : { status: 'cancelled', contacts: [] };
      }

      if (typeof capContacts.getContacts === 'function') {
        const listRes = await capContacts.getContacts({
          projection: { name: true, phones: true },
        });
        const mappedList = (listRes?.contacts ?? [])
          .map(extractCapacitorContact)
          .filter((c): c is Omit<SavedContact, 'id'> => c !== null);
        return mappedList.length > 0
          ? { status: 'picked', contacts: mappedList }
          : { status: 'cancelled', contacts: [] };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('permission') || msg.includes('denied')) {
        return { status: 'permission_denied', contacts: [] };
      }
      if (
        msg.includes('cancel') ||
        msg.includes('dismiss') ||
        msg.includes('abort')
      ) {
        return { status: 'cancelled', contacts: [] };
      }
      return {
        status: 'error',
        contacts: [],
        errorMessage:
          'Erreur du sélecteur de contacts natif. Utilisez l’import .vcf ou la saisie manuelle.',
      };
    }
  }

  // 2. Try native MainActivity Android Contact Picker bridge (with READ_CONTACTS runtime request)
  if (win.AdrienAndroid && typeof win.AdrienAndroid.pickContact === 'function') {
    const result = await new Promise<NativeContactPickResult>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        window.removeEventListener('adrien:contact-pick-result', handleEvent);
        resolve({ status: 'cancelled', contacts: [] });
      }, 60000);

      const handleEvent = (event: Event) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener('adrien:contact-pick-result', handleEvent);

        const detail = (event as CustomEvent<{
          status?: string;
          name?: string;
          phone?: string;
        }>).detail;

        if (detail?.status === 'permission_denied') {
          resolve({ status: 'permission_denied', contacts: [] });
          return;
        }
        if (detail?.status === 'picked' && detail.name && detail.phone) {
          resolve({
            status: 'picked',
            contacts: [{ name: detail.name, phone: detail.phone }],
          });
          return;
        }
        resolve({ status: 'cancelled', contacts: [] });
      };

      window.addEventListener('adrien:contact-pick-result', handleEvent);
      win.AdrienAndroid!.pickContact!();
    });
    return result;
  }

  // 3. Try Web Contact Picker API (Android Chrome)
  const nav = navigator as NavigatorWithContacts;
  if (nav.contacts && typeof nav.contacts.select === 'function') {
    try {
      const selected = await nav.contacts.select(['name', 'tel'], { multiple: true });
      const results: Array<Omit<SavedContact, 'id'>> = [];

      for (const entry of selected) {
        const rawName = entry.name?.[0]?.trim();
        const rawTel = entry.tel?.[0]?.trim();
        if (rawName && rawTel) {
          results.push({
            name: rawName,
            phone: rawTel,
          });
        }
      }
      return results.length > 0
        ? { status: 'picked', contacts: results }
        : { status: 'cancelled', contacts: [] };
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'SecurityError' || errName === 'NotAllowedError') {
        return { status: 'permission_denied', contacts: [] };
      }
      return { status: 'cancelled', contacts: [] };
    }
  }

  // 4. Clean unavailable status so UI falls back to .vcf & direct form entry
  return { status: 'unavailable', contacts: [] };
}

export function parseVCardContacts(vcardText: string): Array<Omit<SavedContact, 'id'>> {
  const blocks = vcardText.split(/BEGIN:VCARD/i).slice(1);
  const contacts: Array<Omit<SavedContact, 'id'>> = [];

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let fullName = '';
    let phone = '';

    for (const line of lines) {
      const upper = line.toUpperCase();
      if (upper.startsWith('FN:') || upper.startsWith('FN;')) {
        const idx = line.indexOf(':');
        if (idx >= 0) {
          fullName = line.slice(idx + 1).trim();
        }
      } else if (!phone && (upper.startsWith('TEL:') || upper.startsWith('TEL;'))) {
        const idx = line.indexOf(':');
        if (idx >= 0) {
          phone = line.slice(idx + 1).trim();
        }
      }
    }

    if (fullName && phone) {
      contacts.push({ name: fullName, phone });
    }
  }

  return contacts;
}

export async function requestSystemNotificationAccess(): Promise<
  'granted' | 'denied' | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    const result = await Notification.requestPermission();
    return result === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export function sendLocalNotification(title: string, body: string): void {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return;
  }
  try {
    new Notification(title, { body });
  } catch {
    // Ignore restricted notification context
  }
}

function parseValidDecision(value: unknown): PermissionDecision | undefined {
  if (
    value === 'granted' ||
    value === 'denied' ||
    value === 'blocked' ||
    value === 'unsupported' ||
    value === 'unknown'
  ) {
    return value;
  }
  return undefined;
}

export function readNativeAndroidPermissionsStatus(): Partial<PermissionsState> | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as WindowWithCapacitor;
  const getter = win.AdrienAndroid?.getRuntimePermissionsStatus;
  if (typeof getter !== 'function') return null;

  try {
    const raw = getter();
    const parsed = JSON.parse(raw) as Partial<PermissionsState>;
    const result: Partial<PermissionsState> = {};
    const keys: PermissionKey[] = [
      'microphone',
      'notifications',
      'contacts',
      'overlay',
      'media',
      'screenScan',
    ];
    for (const key of keys) {
      const valid = parseValidDecision(parsed[key]);
      if (valid) result[key] = valid;
    }
    return result;
  } catch {
    return null;
  }
}

export async function readPassivePermissionsStatus(): Promise<
  Partial<PermissionsState>
> {
  if (typeof window === 'undefined') return {};
  const updates: Partial<PermissionsState> = {};
  const win = window as unknown as WindowWithCapacitor;
  const nativeStatus = readNativeAndroidPermissionsStatus();
  if (nativeStatus) {
    Object.assign(updates, nativeStatus);
  }

  // Passive overlay capability detection (never prompts)
  if (!win.AdrienAndroid) {
    updates.overlay = 'unsupported';
  }

  // Passive notifications check (never calls requestPermission)
  if (!('Notification' in window)) {
    if (!updates.notifications) updates.notifications = 'unsupported';
  } else if (!updates.notifications) {
    if (Notification.permission === 'granted') {
      updates.notifications = 'granted';
    } else if (Notification.permission === 'denied') {
      updates.notifications = 'blocked';
    }
  }

  // Passive microphone check (never calls getUserMedia)
  const hasSpeechRec = Boolean(
    (win as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
      .SpeechRecognition ||
      (win as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .webkitSpeechRecognition
  );
  if (!updates.microphone) {
    if (!hasSpeechRec && !win.AdrienAndroid && !win.Capacitor?.Plugins?.SpeechRecognition) {
      updates.microphone = 'unsupported';
    } else if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      try {
        const micPerm = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (micPerm.state === 'granted') {
          updates.microphone = 'granted';
        } else if (micPerm.state === 'denied') {
          updates.microphone = 'blocked';
        }
      } catch {
        // Browser does not allow querying microphone state passively
      }
    }
  }

  return updates;
}

export async function requestStartupRuntimePermissions(
  force = false
): Promise<{
  triggeredNative: boolean;
  statusUpdates: Partial<PermissionsState>;
}> {
  if (typeof window === 'undefined') {
    return { triggeredNative: false, statusUpdates: {} };
  }

  // Least-privilege policy: never trigger OS permission popups on launch.
  // Passive status inspection only, unless the user explicitly taps a manual check button.
  if (!force) {
    const passiveUpdates = await readPassivePermissionsStatus();
    return { triggeredNative: false, statusUpdates: passiveUpdates };
  }

  const win = window as unknown as WindowWithCapacitor;
  const nativeBridge = win.AdrienAndroid;

  if (nativeBridge && typeof nativeBridge.requestRuntimePermissions === 'function') {
    nativeBridge.requestRuntimePermissions();
    const nativeStatus = readNativeAndroidPermissionsStatus() ?? {};
    return { triggeredNative: true, statusUpdates: nativeStatus };
  }

  const updates = await readPassivePermissionsStatus();
  return { triggeredNative: false, statusUpdates: updates };
}

export function openAndroidAppSettings(target?: PermissionKey): {
  opened: boolean;
  message: string;
} {
  if (typeof window === 'undefined') {
    return {
      opened: false,
      message:
        'Sur Android, ouvrez Paramètres > Applications > Adrien > Autorisations.',
    };
  }

  const win = window as unknown as WindowWithCapacitor;
  const nativeBridge = win.AdrienAndroid;

  if (nativeBridge) {
    if (target === 'overlay' && typeof nativeBridge.openOverlaySettings === 'function') {
      nativeBridge.openOverlaySettings();
      return {
        opened: true,
        message: 'Ouverture des réglages de superposition Android pour Adrien…',
      };
    }
    if (typeof nativeBridge.openAppSettings === 'function') {
      nativeBridge.openAppSettings();
      return {
        opened: true,
        message: 'Ouverture des réglages Android d’Adrien…',
      };
    }
  }

  const nativeSettingsPlugin = win.Capacitor?.Plugins?.NativeSettings;
  if (nativeSettingsPlugin) {
    if (typeof nativeSettingsPlugin.openAndroid === 'function') {
      void nativeSettingsPlugin.openAndroid({
        option: target === 'overlay' ? 'manage_overlay_permission' : 'application_details',
      });
      return {
        opened: true,
        message: 'Ouverture des réglages Android d’Adrien…',
      };
    }
    if (typeof nativeSettingsPlugin.open === 'function') {
      void nativeSettingsPlugin.open({
        optionAndroid: target === 'overlay' ? 'manage_overlay_permission' : 'application_details',
      });
      return {
        opened: true,
        message: 'Ouverture des réglages Android d’Adrien…',
      };
    }
  }

  return {
    opened: false,
    message:
      'Dans l’APK Android, ce bouton ouvre directement Paramètres > Applications > Adrien > Autorisations (com.adrien.assistant).',
  };
}

function mapCapacitorState(raw?: string): PermissionDecision {
  if (raw === 'granted') return 'granted';
  if (raw === 'denied') return 'blocked';
  if (raw === 'prompt-with-rationale') return 'denied';
  return 'unknown';
}

export async function verifyAndRequestPermissionAtAction(
  key: PermissionKey
): Promise<{
  decision: PermissionDecision;
  needsSystemSettings: boolean;
}> {
  if (typeof window === 'undefined') {
    return { decision: 'unsupported', needsSystemSettings: false };
  }

  const win = window as unknown as WindowWithCapacitor;
  const plugins = win.Capacitor?.Plugins;
  const nativeBridge = win.AdrienAndroid;

  try {
    if (key === 'overlay') {
      if (nativeBridge && typeof nativeBridge.canDrawOverlays === 'function') {
        const granted = Boolean(nativeBridge.canDrawOverlays());
        return {
          decision: granted ? 'granted' : 'blocked',
          needsSystemSettings: !granted,
        };
      }
      // On web preview / iOS Safari, native system overlay is unsupported (in-app HUD stays available)
      return { decision: 'unsupported', needsSystemSettings: false };
    }

    if (key === 'contacts') {
      if (plugins?.Contacts) {
        let state: string | undefined;
        if (typeof plugins.Contacts.checkPermissions === 'function') {
          state = (await plugins.Contacts.checkPermissions())?.contacts;
        }
        if (
          state !== 'granted' &&
          state !== 'denied' &&
          typeof plugins.Contacts.requestPermissions === 'function'
        ) {
          state = (await plugins.Contacts.requestPermissions())?.contacts;
        }
        const decision = mapCapacitorState(state);
        return {
          decision,
          needsSystemSettings: decision === 'blocked',
        };
      }
      const nativeStatus = readNativeAndroidPermissionsStatus();
      if (nativeStatus?.contacts) {
        return {
          decision: nativeStatus.contacts,
          needsSystemSettings: nativeStatus.contacts === 'blocked',
        };
      }
      return { decision: 'unsupported', needsSystemSettings: false };
    }

    if (key === 'microphone') {
      if (plugins?.SpeechRecognition) {
        let state: string | undefined;
        if (typeof plugins.SpeechRecognition.checkPermissions === 'function') {
          const res = await plugins.SpeechRecognition.checkPermissions();
          state = res?.speechRecognition ?? res?.microphone;
        }
        if (
          state !== 'granted' &&
          state !== 'denied' &&
          typeof plugins.SpeechRecognition.requestPermissions === 'function'
        ) {
          const res = await plugins.SpeechRecognition.requestPermissions();
          state = res?.speechRecognition ?? res?.microphone;
        }
        const decision = mapCapacitorState(state);
        return {
          decision,
          needsSystemSettings: decision === 'blocked',
        };
      }

      if (plugins?.VoiceRecorder) {
        const hasPerm =
          typeof plugins.VoiceRecorder.hasAudioRecordingPermission === 'function'
            ? (await plugins.VoiceRecorder.hasAudioRecordingPermission())?.value
            : false;
        if (hasPerm) {
          return { decision: 'granted', needsSystemSettings: false };
        }
        if (typeof plugins.VoiceRecorder.requestAudioRecordingPermission === 'function') {
          const req = await plugins.VoiceRecorder.requestAudioRecordingPermission();
          const granted = Boolean(req?.value);
          return {
            decision: granted ? 'granted' : 'denied',
            needsSystemSettings: !granted,
          };
        }
      }

      if (nativeBridge) {
        const nativeStatus = readNativeAndroidPermissionsStatus();
        if (nativeStatus?.microphone === 'granted') {
          return { decision: 'granted', needsSystemSettings: false };
        }
        if (nativeStatus?.microphone === 'blocked') {
          return { decision: 'blocked', needsSystemSettings: true };
        }
        if (typeof nativeBridge.requestRuntimePermissions === 'function') {
          nativeBridge.requestRuntimePermissions();
        }
        const after = readNativeAndroidPermissionsStatus();
        if (after?.microphone) {
          return {
            decision: after.microphone,
            needsSystemSettings: after.microphone === 'blocked',
          };
        }
      }

      const hasSpeechRec = Boolean(
        (win as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .SpeechRecognition ||
          (win as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
            .webkitSpeechRecognition
      );
      if (!hasSpeechRec) {
        return { decision: 'unsupported', needsSystemSettings: false };
      }

      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        try {
          const micPerm = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          if (micPerm.state === 'granted') {
            return { decision: 'granted', needsSystemSettings: false };
          }
          if (micPerm.state === 'denied') {
            return { decision: 'blocked', needsSystemSettings: true };
          }
        } catch {
          // Ignore unsupported permissions query
        }
      }

      return { decision: 'unknown', needsSystemSettings: false };
    }

    if (key === 'notifications') {
      if (plugins?.LocalNotifications) {
        let state: string | undefined;
        if (typeof plugins.LocalNotifications.checkPermissions === 'function') {
          state = (await plugins.LocalNotifications.checkPermissions())?.display;
        }
        if (
          state !== 'granted' &&
          state !== 'denied' &&
          typeof plugins.LocalNotifications.requestPermissions === 'function'
        ) {
          state = (await plugins.LocalNotifications.requestPermissions())?.display;
        }
        const decision = mapCapacitorState(state);
        return {
          decision,
          needsSystemSettings: decision === 'blocked',
        };
      }

      if ('Notification' in window) {
        if (Notification.permission === 'granted') {
          return { decision: 'granted', needsSystemSettings: false };
        }
        if (Notification.permission === 'denied') {
          return { decision: 'blocked', needsSystemSettings: true };
        }
        const result = await Notification.requestPermission();
        return {
          decision: result === 'granted' ? 'granted' : 'blocked',
          needsSystemSettings: result !== 'granted',
        };
      }
      return { decision: 'unsupported', needsSystemSettings: false };
    }

    if (key === 'media') {
      if (plugins?.Camera) {
        let state: string | undefined;
        if (typeof plugins.Camera.checkPermissions === 'function') {
          state = (await plugins.Camera.checkPermissions())?.photos;
        }
        if (
          state !== 'granted' &&
          state !== 'denied' &&
          typeof plugins.Camera.requestPermissions === 'function'
        ) {
          state = (await plugins.Camera.requestPermissions({ permissions: ['photos'] }))?.photos;
        }
        const decision = mapCapacitorState(state);
        return {
          decision,
          needsSystemSettings: decision === 'blocked',
        };
      }
      // Web/Android Photo Picker uses an intent without global storage permission
      return { decision: 'granted', needsSystemSettings: false };
    }

    if (key === 'phoneSms' || key === 'appsAccessibility') {
      // Handled safely via standard Intent links (tel:, sms:, mailto:, wa.me)
      return { decision: 'granted', needsSystemSettings: false };
    }
  } catch {
    return { decision: 'unknown', needsSystemSettings: false };
  }

  return { decision: 'unknown', needsSystemSettings: false };
}

export interface OverlayAssistantState {
  isNativeAndroid: boolean;
  canDrawOverlays: boolean;
  serviceRunning: boolean;
}

export function getOverlayAssistantState(): OverlayAssistantState {
  if (typeof window === 'undefined') {
    return {
      isNativeAndroid: false,
      canDrawOverlays: true,
      serviceRunning: false,
    };
  }
  const win = window as unknown as WindowWithCapacitor;
  const nativeBridge = win.AdrienAndroid;
  if (!nativeBridge) {
    return {
      isNativeAndroid: false,
      canDrawOverlays: true,
      serviceRunning: false,
    };
  }

  const canDrawOverlays =
    typeof nativeBridge.canDrawOverlays === 'function'
      ? Boolean(nativeBridge.canDrawOverlays())
      : false;
  const serviceRunning =
    typeof nativeBridge.isOverlayServiceRunning === 'function'
      ? Boolean(nativeBridge.isOverlayServiceRunning())
      : false;

  return {
    isNativeAndroid: true,
    canDrawOverlays,
    serviceRunning,
  };
}

export function startOverlayAssistantMode(
  avatarConfig?: AvatarConfig
): {
  status: 'started' | 'permission_required' | 'web_preview';
  message: string;
} {
  if (typeof window === 'undefined') {
    return {
      status: 'web_preview',
      message: 'Aperçu de la bulle flottante activé.',
    };
  }
  const win = window as unknown as WindowWithCapacitor;
  const nativeBridge = win.AdrienAndroid;

  if (nativeBridge && typeof nativeBridge.startOverlayAssistant === 'function') {
    const payload = avatarConfig ? JSON.stringify(avatarConfig) : '';
    const result = nativeBridge.startOverlayAssistant(payload);
    if (result === 'permission_required') {
      return {
        status: 'permission_required',
        message:
          'Autorisez « Afficher au-dessus d’autres applis » dans les réglages Android, puis revenez sur Adrien.',
      };
    }
    return {
      status: 'started',
      message:
        'Service de surimpression démarré : la bulle flottante d’Adrien est affichée au-dessus des autres applis.',
    };
  }

  return {
    status: 'web_preview',
    message:
      'Bulle flottante activée dans l’interface (sur Android APK, Settings.canDrawOverlays et le service en avant-plan sont vérifiés).',
  };
}

export function syncOverlayAvatarConfig(avatarConfig: AvatarConfig): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as WindowWithCapacitor;
  const updater = win.AdrienAndroid?.updateOverlayConfig;
  if (typeof updater === 'function') {
    try {
      updater(JSON.stringify(avatarConfig));
    } catch {
      // Ignore bridge serialization errors
    }
  }
}

export function stopOverlayAssistantMode(): {
  stopped: boolean;
  message: string;
} {
  if (typeof window !== 'undefined') {
    const win = window as unknown as WindowWithCapacitor;
    const nativeBridge = win.AdrienAndroid;
    if (nativeBridge && typeof nativeBridge.stopOverlayAssistant === 'function') {
      nativeBridge.stopOverlayAssistant();
      return {
        stopped: true,
        message: 'Service de surimpression arrêté et bulle masquée.',
      };
    }
  }
  return {
    stopped: true,
    message: 'Bulle flottante d’Adrien mise en pause.',
  };
}

export function consumePendingOverlayAction(): {
  mode: 'chat' | 'mic';
  prompt?: string;
} | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as WindowWithCapacitor;
  const getter = win.AdrienAndroid?.consumePendingOverlayAction;
  if (typeof getter !== 'function') return null;

  try {
    const raw = getter();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { mode?: string; prompt?: string };
    if (parsed.mode === 'chat' || parsed.mode === 'mic') {
      return {
        mode: parsed.mode,
        prompt: typeof parsed.prompt === 'string' ? parsed.prompt : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export interface SharedIncomingPayload {
  kind: 'text' | 'image';
  text?: string;
  title?: string;
  imageBase64?: string;
  imageMimeType?: string;
  previewDataUrl?: string;
  sourceApp?: string;
  receivedAt: string;
}

const ALLOWED_SHARE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_SHARED_TEXT_LEN = 4000;
const MAX_SHARED_IMAGE_B64_LEN = 6_000_000;

export function sanitizeIncomingShare(raw: unknown): SharedIncomingPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const receivedAt = new Date().toISOString();
  const title =
    typeof candidate.title === 'string'
      ? candidate.title.trim().slice(0, 160) || undefined
      : undefined;
  const sourceApp =
    typeof candidate.sourceApp === 'string'
      ? candidate.sourceApp.trim().slice(0, 64) || undefined
      : undefined;
  const text =
    typeof candidate.text === 'string'
      ? candidate.text.trim().slice(0, MAX_SHARED_TEXT_LEN) || undefined
      : undefined;

  const rawBase64 =
    typeof candidate.imageBase64 === 'string'
      ? candidate.imageBase64.replace(/\s+/g, '')
      : '';
  const rawMime =
    typeof candidate.imageMimeType === 'string'
      ? candidate.imageMimeType.trim().toLowerCase()
      : 'image/jpeg';

  if (
    rawBase64 &&
    rawBase64.length <= MAX_SHARED_IMAGE_B64_LEN &&
    ALLOWED_SHARE_IMAGE_MIMES.has(rawMime) &&
    /^[A-Za-z0-9+/=]+$/.test(rawBase64)
  ) {
    return {
      kind: 'image',
      text,
      title,
      imageBase64: rawBase64,
      imageMimeType: rawMime,
      previewDataUrl: `data:${rawMime};base64,${rawBase64}`,
      sourceApp,
      receivedAt,
    };
  }

  if (text) {
    return {
      kind: 'text',
      text,
      title,
      sourceApp,
      receivedAt,
    };
  }

  return null;
}

export function consumePendingIncomingShare(): SharedIncomingPayload | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as WindowWithCapacitor;
  const getter = win.AdrienAndroid?.consumePendingShare;

  if (typeof getter === 'function') {
    try {
      const raw = getter();
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        const sanitized = sanitizeIncomingShare(parsed);
        if (sanitized) return sanitized;
      }
    } catch {
      // Ignore malformed share JSON from native wrapper
    }
  }

  // Fallback for Web Share Target / quick shared URL params
  try {
    const url = new URL(window.location.href);
    const sharedText =
      url.searchParams.get('share_text') || url.searchParams.get('text');
    const sharedTitle = url.searchParams.get('title');
    if (sharedText && sharedText.trim()) {
      url.searchParams.delete('share_text');
      url.searchParams.delete('text');
      url.searchParams.delete('title');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      return sanitizeIncomingShare({
        kind: 'text',
        text: sharedText,
        title: sharedTitle ?? undefined,
        sourceApp: 'Partage web',
      });
    }
  } catch {
    // Ignore URL parsing issues
  }

  return null;
}

export function subscribeToIncomingShare(
  onShare: (payload: SharedIncomingPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    const sanitized = sanitizeIncomingShare(detail);
    if (sanitized) {
      onShare(sanitized);
    }
  };
  window.addEventListener('adrien:incoming-share', handler);
  return () => window.removeEventListener('adrien:incoming-share', handler);
}

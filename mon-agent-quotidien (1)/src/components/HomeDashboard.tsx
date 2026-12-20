import {
  Bell,
  ChevronDown,
  ChevronRight,
  Layers,
  MessageSquare,
  Mic,
  Moon,
  Palette,
  Phone,
  RotateCcw,
  ScanSearch,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  getRuntimePlatformInfo,
  type OverlayAssistantState,
} from '../platform/androidBridge.ts';
import { PERMISSION_DEFINITIONS } from '../platform/permissionsConfig.ts';
import type {
  AvatarColorId,
  AvatarConfig,
  DisplayQualityId,
  LiquidGlassConfig,
  PermissionDecision,
  PermissionsState,
  ThemeMode,
  UserPreferences,
  VoiceConfig,
} from '../types.ts';
import {
  type AgentDiagnosticsSnapshot,
  getAgentDiagnostics,
  subscribeToAgentDiagnostics,
} from '../utils/agentClient.ts';
import { DEFAULT_LIQUID_GLASS } from '../utils/storage.ts';
import {
  getLastVoicePlaybackInfo,
  getVoicesSnapshot,
  resolveVoiceForConfig,
  subscribeToVoicePlaybackInfo,
  subscribeToVoicesChanged,
  type VoicePlaybackInfo,
} from '../utils/voiceSynthesis.ts';
import { AdrienAvatar, COLOR_OPTIONS } from './AvatarGlyph.tsx';
import { VoiceSettingsPanel } from './VoiceSettingsPanel.tsx';

interface HomeDashboardProps {
  avatarConfig: AvatarConfig;
  isAssistantActive?: boolean;
  isSpeaking?: boolean;
  themeMode: ThemeMode;
  accentColor: AvatarColorId;
  liquidGlass: LiquidGlassConfig;
  voiceConfig: VoiceConfig;
  userPrefs: UserPreferences;
  webSearchAvailable?: boolean;
  serverTtsAvailable?: boolean;
  permissions: PermissionsState;
  overlayState: OverlayAssistantState;
  overlayActive: boolean;
  contactsCount: number;
  messagesCount: number;
  onToggleTheme: (mode: ThemeMode) => void;
  onChangeAccent: (color: AvatarColorId) => void;
  onChangeLiquidGlass: (next: LiquidGlassConfig) => void;
  onChangeVoiceConfig: (next: VoiceConfig) => void;
  onChangeUserPrefs: (next: UserPreferences) => void;
  onNotify?: (message: string) => void;
  onOpenAvatarCustomizer: () => void;
  onPrefillCommand: (text: string) => void;
  onSendPrompt: (text: string) => void;
  onStartVoice: () => void;
  onOpenScan: () => void;
  onOpenContacts: () => void;
  onOpenPermissions: () => void;
  onResumeChat: () => void;
  onToggleOverlayAssistant: () => void;
  onOpenOverlaySettings: () => void;
}

const QUALITY_OPTIONS: Array<{
  id: DisplayQualityId;
  label: string;
  hint: string;
}> = [
  { id: 'eco', label: 'Économique', hint: 'Fluide sur tout Android' },
  { id: 'balanced', label: 'Équilibré', hint: 'Verre et réactivité' },
  { id: 'high', label: 'Haute', hint: 'Détail et reflets max' },
];

function getTimeBasedGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Bonjour';
  if (hour >= 12 && hour < 18) return 'Bon après-midi';
  return 'Bonsoir';
}

export function HomeDashboard({
  avatarConfig,
  isAssistantActive = false,
  isSpeaking = false,
  themeMode,
  accentColor,
  liquidGlass,
  voiceConfig,
  userPrefs,
  webSearchAvailable = false,
  serverTtsAvailable = false,
  permissions,
  overlayState,
  overlayActive,
  messagesCount,
  onToggleTheme,
  onChangeAccent,
  onChangeLiquidGlass,
  onChangeVoiceConfig,
  onChangeUserPrefs,
  onNotify,
  onOpenAvatarCustomizer,
  onPrefillCommand,
  onStartVoice,
  onOpenScan,
  onOpenPermissions,
  onResumeChat,
  onToggleOverlayAssistant,
  onOpenOverlaySettings,
}: HomeDashboardProps) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [diag, setDiag] = useState<AgentDiagnosticsSnapshot>(() =>
    getAgentDiagnostics()
  );
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    getVoicesSnapshot()
  );
  const [lastPlayback, setLastPlayback] = useState<VoicePlaybackInfo>(() =>
    getLastVoicePlaybackInfo()
  );

  useEffect(() => {
    const unsubDiag = subscribeToAgentDiagnostics(setDiag);
    const unsubVoices = subscribeToVoicesChanged(() =>
      setVoices(getVoicesSnapshot())
    );
    const unsubPlayback = subscribeToVoicePlaybackInfo(setLastPlayback);
    return () => {
      unsubDiag();
      unsubVoices();
      unsubPlayback();
    };
  }, []);

  const resolvedVoice = resolveVoiceForConfig(voices, voiceConfig);
  const voiceEngineSummary =
    lastPlayback.engine === 'server_tts'
      ? `Serveur · ${lastPlayback.voiceLabel}`
      : lastPlayback.engine === 'local'
        ? `Locale · ${lastPlayback.voiceLabel}${lastPlayback.fallbackUsed ? ' (repli)' : ''}`
        : resolvedVoice
          ? `Locale · ${resolvedVoice.name} (${voiceConfig.rate.toFixed(2)}×)`
          : `Repli fr-FR (${voiceConfig.rate.toFixed(2)}×)`;
  const runtimeInfo = getRuntimePlatformInfo();
  const formatPermLabel = (d: PermissionDecision): string => {
    switch (d) {
      case 'granted':
        return 'Accordée';
      case 'blocked':
        return 'Bloquée';
      case 'denied':
        return 'Refusée';
      case 'unsupported':
        return 'Non supportée (web)';
      default:
        return 'Non demandée';
    }
  };
  const greetingBase = getTimeBasedGreeting();
  const cleanFirstName = userPrefs.firstName.trim();
  const greeting = cleanFirstName
    ? `${greetingBase} ${cleanFirstName}`
    : greetingBase;
  const grantedCount = PERMISSION_DEFINITIONS.filter(
    (def) => permissions[def.key] === 'granted'
  ).length;
  const unknownCount = PERMISSION_DEFINITIONS.filter(
    (def) => permissions[def.key] === 'unknown'
  ).length;
  const totalPermissions = PERMISSION_DEFINITIONS.length;

  const canDrawOverlay = overlayState.isNativeAndroid
    ? overlayState.canDrawOverlays
    : permissions.overlay !== 'denied' && permissions.overlay !== 'blocked';
  const overlayWebFallback =
    !overlayState.isNativeAndroid && permissions.overlay === 'unsupported';

  const glassOpacityPercent = Math.round(liquidGlass.opacity * 100);
  const currentQualityMeta =
    QUALITY_OPTIONS.find((q) => q.id === liquidGlass.quality) ??
    QUALITY_OPTIONS[1];

  const handleResetLiquidGlass = () => {
    onChangeLiquidGlass(DEFAULT_LIQUID_GLASS);
    onNotify?.('Réglages Liquid Glass réinitialisés');
  };

  return (
    <div className="space-y-4 animate-card-enter">
      {/* Compact Header Card + Folded Settings Accordion */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-3xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(17,24,39,0.04)] transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={onOpenAvatarCustomizer}
              aria-label="Personnaliser l’avatar d’Adrien"
              title="Personnaliser l’avatar"
              className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer transition-transform hover:scale-[1.04] active:scale-95 shrink-0"
            >
              <AdrienAvatar
                config={avatarConfig}
                isActive={isAssistantActive || overlayActive}
                isSpeaking={isSpeaking}
                sizePx={52}
              />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
                {greeting} · Assistant personnel · v1.1
              </p>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#111827] dark:text-[#F3F4F6] text-balance leading-tight mt-0.5">
                Adrien
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsSettingsOpen((prev) => !prev)}
              aria-expanded={isSettingsOpen}
              className={`min-h-[44px] px-3.5 py-2 rounded-2xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                isSettingsOpen
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                  : 'bg-[#F7F8FA] dark:bg-[#1B202C] hover:bg-[#EDEFF3] dark:hover:bg-[#232938] border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#E5E7EB]'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Réglages</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  isSettingsOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={onOpenPermissions}
              aria-label="Ouvrir les autorisations"
              title="Autorisations Android"
              className="min-h-[44px] px-3 py-2 rounded-2xl bg-[#F7F8FA] dark:bg-[#1B202C] hover:bg-[#EDEFF3] dark:hover:bg-[#232938] border border-[#E4E7EC] dark:border-[#2A3142] inline-flex items-center gap-1.5 text-xs font-medium text-[#111827] dark:text-[#E5E7EB] transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck
                className="w-4 h-4 text-[#15803D] dark:text-[#4ADE80] shrink-0"
                aria-hidden="true"
              />
              <span className="tabular-nums">
                {grantedCount === 0 && unknownCount > 0
                  ? `${unknownCount}`
                  : `${grantedCount}/${totalPermissions}`}
              </span>
            </button>
          </div>
        </div>

        {/* Folded Settings Accordion (Theme, Accent, Avatar, Liquid Glass, Local Voice) */}
        {isSettingsOpen && (
          <div className="mt-5 pt-4 border-t border-[#F1F3F5] dark:border-[#202634] space-y-5 animate-card-enter">
            {/* Theme, Accent & Avatar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Mode d’affichage"
                  className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]/90 dark:bg-[#1B202C]/90"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTheme('light')}
                    aria-pressed={themeMode === 'light'}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      themeMode === 'light'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clair</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleTheme('dark')}
                    aria-pressed={themeMode === 'dark'}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      themeMode === 'dark'
                        ? 'bg-[#262D3D] text-white shadow-xs'
                        : 'text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sombre</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onOpenAvatarCustomizer}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-xs font-medium text-[#111827] dark:text-[#E5E7EB] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Palette
                    className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Personnaliser l’avatar</span>
                </button>
              </div>

              <div
                className="flex items-center gap-2"
                role="group"
                aria-label="Couleur d’accentuation"
              >
                <span className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mr-0.5">
                  Accent
                </span>
                {COLOR_OPTIONS.map((opt) => {
                  const selected = accentColor === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeAccent(opt.id)}
                      aria-label={`Accent ${opt.label}`}
                      title={opt.label}
                      className={`w-6 h-6 rounded-full ${opt.bg} cursor-pointer transition-transform active:scale-95 ${
                        selected
                          ? `ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#131720] ${opt.ring}`
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Liquid Glass Controls */}
            <div className="pt-4 border-t border-[#F1F3F5] dark:border-[#202634] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                    Liquid Glass
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mt-0.5">
                    Opacité, flou d’arrière-plan et fluidité Android
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={liquidGlass.enabled}
                  onClick={() =>
                    onChangeLiquidGlass({
                      ...liquidGlass,
                      enabled: !liquidGlass.enabled,
                    })
                  }
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                    liquidGlass.enabled
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[#F3F4F6] dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#F3F4F6]'
                  }`}
                >
                  <span>{liquidGlass.enabled ? 'Activé' : 'Désactivé'}</span>
                  <span
                    aria-hidden="true"
                    className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${
                      liquidGlass.enabled
                        ? 'bg-white/30 justify-end'
                        : 'bg-[#CBD5E1] dark:bg-[#374151] justify-start'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="glass-opacity-slider"
                      className="text-xs font-medium text-[#111827] dark:text-[#F3F4F6]"
                    >
                      Opacité du verre
                    </label>
                    <span className="text-xs font-semibold text-[var(--accent-text)] tabular-nums">
                      {glassOpacityPercent}%
                    </span>
                  </div>
                  <input
                    id="glass-opacity-slider"
                    type="range"
                    min={8}
                    max={92}
                    step={1}
                    disabled={!liquidGlass.enabled}
                    value={glassOpacityPercent}
                    onChange={(e) =>
                      onChangeLiquidGlass({
                        ...liquidGlass,
                        opacity: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-[var(--accent)] cursor-pointer disabled:opacity-45"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="glass-blur-slider"
                      className="text-xs font-medium text-[#111827] dark:text-[#F3F4F6]"
                    >
                      Intensité du flou
                    </label>
                    <span className="text-xs font-semibold text-[var(--accent-text)] tabular-nums">
                      {liquidGlass.blur} px
                    </span>
                  </div>
                  <input
                    id="glass-blur-slider"
                    type="range"
                    min={0}
                    max={32}
                    step={1}
                    disabled={!liquidGlass.enabled}
                    value={liquidGlass.blur}
                    onChange={(e) =>
                      onChangeLiquidGlass({
                        ...liquidGlass,
                        blur: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--accent)] cursor-pointer disabled:opacity-45"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs font-medium text-[#111827] dark:text-[#F3F4F6]">
                  Qualité d’affichage ·{' '}
                  <span className="font-normal text-[#5B6472] dark:text-[#9CA3AF]">
                    {currentQualityMeta.hint}
                  </span>
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="Qualité d’affichage de l’accueil"
                    className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]/90 dark:bg-[#1B202C]/90"
                  >
                    {QUALITY_OPTIONS.map((opt) => {
                      const selected = liquidGlass.quality === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onChangeLiquidGlass({
                              ...liquidGlass,
                              quality: opt.id,
                            })
                          }
                          aria-pressed={selected}
                          className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            selected
                              ? 'bg-white dark:bg-[#262D3D] text-[#111827] dark:text-white shadow-xs'
                              : 'text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleResetLiquidGlass}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Réinitialiser</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Local User Preferences (firstName + frequentContacts) */}
            <div className="pt-4 border-t border-[#F1F3F5] dark:border-[#202634] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label
                  htmlFor="adrien-user-firstname"
                  className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]"
                >
                  Ton prénom (mémorisé en local)
                </label>
                <input
                  id="adrien-user-firstname"
                  type="text"
                  maxLength={32}
                  value={userPrefs.firstName}
                  onChange={(e) =>
                    onChangeUserPrefs({
                      ...userPrefs,
                      firstName: e.target.value,
                    })
                  }
                  placeholder="Ex. : Paul, Sarah…"
                  className="w-full sm:w-52 min-h-[38px] px-3 rounded-xl bg-white/60 dark:bg-[#1B202C]/70 border border-[#E4E7EC] dark:border-[#2A3142] text-xs text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#6B7280] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              {userPrefs.frequentContacts.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6472] dark:text-[#9CA3AF]">
                  <span className="truncate">
                    Contacts fréquents :{' '}
                    <span className="font-medium text-[#111827] dark:text-[#E5E7EB]">
                      {userPrefs.frequentContacts.join(', ')}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeUserPrefs({ ...userPrefs, frequentContacts: [] });
                      onNotify?.('Contacts fréquents effacés');
                    }}
                    className="text-[11px] font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Effacer
                  </button>
                </div>
              )}
            </div>

            {/* Optional Server-Side Web Search Layer (OFF by default) */}
            <div className="pt-4 border-t border-[#F1F3F5] dark:border-[#202634] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                  Recherche web
                </p>
                <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mt-0.5">
                  {webSearchAvailable
                    ? 'Optionnelle via le serveur (sans fetch direct navigateur).'
                    : 'Indisponible sur ce serveur pour le moment (repli local propre).'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(userPrefs.webSearchEnabled && webSearchAvailable)}
                onClick={() => {
                  if (!webSearchAvailable) {
                    onNotify?.(
                      'La recherche web n’est pas disponible sur ce serveur pour le moment.'
                    );
                    return;
                  }
                  const nextVal = !userPrefs.webSearchEnabled;
                  onChangeUserPrefs({ ...userPrefs, webSearchEnabled: nextVal });
                  onNotify?.(
                    nextVal ? 'Recherche web activée' : 'Recherche web désactivée'
                  );
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  userPrefs.webSearchEnabled && webSearchAvailable
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                    : 'bg-[#F3F4F6] dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#5B6472] dark:text-[#9CA3AF]'
                }`}
              >
                <span>
                  {!webSearchAvailable
                    ? 'Indisponible'
                    : userPrefs.webSearchEnabled
                      ? 'Activée'
                      : 'Désactivée'}
                </span>
              </button>
            </div>

            {/* Local speechSynthesis Voice Selector & Settings */}
            <VoiceSettingsPanel
              voiceConfig={voiceConfig}
              serverTtsAvailable={serverTtsAvailable}
              onChangeVoiceConfig={onChangeVoiceConfig}
              onNotify={onNotify}
            />

            {/* Discreet collapsible diagnostic drawer (État technique v1.1) */}
            <details className="pt-3 border-t border-[#F1F3F5] dark:border-[#202634] text-xs text-[#5B6472] dark:text-[#9CA3AF]">
              <summary className="cursor-pointer select-none font-semibold text-[#111827] dark:text-[#F3F4F6] hover:underline">
                État technique v1.1
              </summary>
              <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] bg-black/[0.03] dark:bg-white/[0.04] rounded-xl px-3 py-2.5 border border-[#E4E7EC]/70 dark:border-[#2A3142]/70">
                <div>
                  <dt className="text-[#6B7280] dark:text-[#9CA3AF]">Dernière latence</dt>
                  <dd className="font-mono font-semibold text-[#111827] dark:text-[#F3F4F6] tabular-nums">
                    {diag.latencyMs !== null ? `${diag.latencyMs} ms` : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#6B7280] dark:text-[#9CA3AF]">Code HTTP / route</dt>
                  <dd className="font-mono font-semibold text-[#111827] dark:text-[#F3F4F6] truncate">
                    {diag.httpStatus !== null ? `HTTP ${diag.httpStatus}` : diag.causeLabel || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#6B7280] dark:text-[#9CA3AF]">Modèle IA</dt>
                  <dd className="font-mono font-semibold text-[#111827] dark:text-[#F3F4F6] truncate">
                    {diag.model || 'gemini-3.5-flash-lite'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#6B7280] dark:text-[#9CA3AF]">Moteur / voix active</dt>
                  <dd
                    className="font-medium text-[#111827] dark:text-[#F3F4F6] truncate"
                    title={voiceEngineSummary}
                  >
                    {voiceEngineSummary}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#6B7280] dark:text-[#9CA3AF]">Micro</dt>
                  <dd className="font-medium text-[#111827] dark:text-[#F3F4F6]">
                    {formatPermLabel(permissions.microphone)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#6B7280] dark:text-[#9CA3AF]">Overlay</dt>
                  <dd className="font-medium text-[#111827] dark:text-[#F3F4F6]">
                    {formatPermLabel(permissions.overlay)}
                  </dd>
                </div>
                <div className="col-span-2 pt-1 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Partage :{' '}
                    <strong className="text-[#111827] dark:text-[#F3F4F6]">
                      {runtimeInfo.hasNativeAndroidBridge
                        ? 'Share Sheet Android (Intent ACTION_SEND)'
                        : 'Import ponctuel web / URL'}
                    </strong>
                  </span>
                  {(permissions.microphone === 'blocked' ||
                    permissions.microphone === 'denied' ||
                    permissions.overlay === 'blocked' ||
                    permissions.overlay === 'denied') && (
                    <button
                      type="button"
                      onClick={onOpenOverlaySettings}
                      className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Ouvrir Réglages
                    </button>
                  )}
                </div>
              </dl>
            </details>
          </div>
        )}
      </div>

      {/* Clear 4-Action Bar: Message, Appel, Rappel, Scanner */}
      <div
        role="group"
        aria-label="Barre d’actions principales"
        className="grid grid-cols-4 gap-2.5"
      >
        <button
          type="button"
          onClick={() => onPrefillCommand('Prépare un message pour ')}
          className="glass-card min-h-[66px] px-2 py-2.5 rounded-2xl bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] hover:border-[var(--accent)] flex flex-col items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <MessageSquare
            className="w-5 h-5 text-[var(--accent-text)] shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] whitespace-nowrap">
            Message
          </span>
        </button>

        <button
          type="button"
          onClick={() => onPrefillCommand('Appelle ')}
          className="glass-card min-h-[66px] px-2 py-2.5 rounded-2xl bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] hover:border-[var(--accent)] flex flex-col items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <Phone
            className="w-5 h-5 text-[var(--accent-text)] shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] whitespace-nowrap">
            Appel
          </span>
        </button>

        <button
          type="button"
          onClick={() => onPrefillCommand('Rappelle-moi de ')}
          className="glass-card min-h-[66px] px-2 py-2.5 rounded-2xl bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] hover:border-[var(--accent)] flex flex-col items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <Bell
            className="w-5 h-5 text-[var(--accent-text)] shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] whitespace-nowrap">
            Rappel
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenScan}
          className="glass-card min-h-[66px] px-2 py-2.5 rounded-2xl bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] hover:border-[var(--accent)] flex flex-col items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <ScanSearch
            className="w-5 h-5 text-[var(--accent-text)] shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] whitespace-nowrap">
            Scanner
          </span>
        </button>
      </div>

      {/* Compact Bulle / Micro Card */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2">
                <h2 className="font-display text-sm sm:text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
                  Bulle / Micro
                </h2>
                <span className="text-xs text-[#9CA3AF]" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`text-xs font-medium ${
                    overlayActive
                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                      : canDrawOverlay
                        ? 'text-[var(--accent-text)]'
                        : 'text-[#B45309] dark:text-[#FCD34D]'
                  }`}
                >
                  {overlayActive
                    ? 'Active'
                    : overlayWebFallback
                      ? 'Intégrée (web)'
                      : canDrawOverlay
                        ? 'Prête'
                        : 'Autorisation requise'}
                </span>
              </div>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] truncate mt-0.5">
                {overlayWebFallback
                  ? 'Bulle HUD intégrée · Surimpression native réservée à l’APK'
                  : 'Assistant HUD flottant et commande vocale directe'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleOverlayAssistant}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                overlayActive
                  ? 'bg-[#111827] dark:bg-[#F3F4F6] text-white dark:text-[#111827] hover:opacity-90'
                  : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {!canDrawOverlay
                  ? 'Autoriser'
                  : overlayActive
                    ? 'Arrêter'
                    : 'Démarrer'}
              </span>
            </button>

            <button
              type="button"
              onClick={onStartVoice}
              aria-label="Lancer la dictée vocale"
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              <span>Micro</span>
            </button>

            <button
              type="button"
              onClick={onOpenOverlaySettings}
              aria-label="Réglage système surimpression"
              title="Afficher au-dessus d’autres applis"
              className="min-h-[42px] min-w-[42px] rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Discussion Zone Shortcut (when an ongoing thread exists) */}
      {messagesCount > 0 && (
        <button
          type="button"
          onClick={onResumeChat}
          className="glass-card w-full min-h-[50px] px-4 py-3 bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] hover:border-[var(--accent)] rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <MessageSquare
              className="w-4 h-4 text-[var(--accent-text)] shrink-0"
              aria-hidden="true"
            />
            <span className="text-sm font-medium text-[#111827] dark:text-[#F3F4F6] truncate">
              Reprendre la discussion
            </span>
            <span className="text-xs text-[#5B6472] dark:text-[#9CA3AF] tabular-nums shrink-0">
              · {messagesCount} message{messagesCount > 1 ? 's' : ''}
            </span>
          </div>
          <ChevronRight
            className="w-4 h-4 text-[#9CA3AF] group-hover:text-[var(--accent-text)] shrink-0 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </button>
      )}
    </div>
  );
}

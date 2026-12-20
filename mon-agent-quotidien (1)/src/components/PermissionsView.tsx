import {
  AppWindow,
  Ban,
  Bell,
  Check,
  Copy,
  Download,
  Image,
  Layers,
  Mic,
  Phone,
  RefreshCw,
  ScanSearch,
  Settings,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import {
  getOverlayAssistantState,
  getRuntimePlatformInfo,
  openAndroidAppSettings,
  readPassivePermissionsStatus,
  verifyAndRequestPermissionAtAction,
} from '../platform/androidBridge.ts';
import {
  buildAndroidManifestSnippet,
  PERMISSION_DEFINITIONS,
  SCREEN_SCAN_PRIVACY_TEXT,
  SECURITY_RULE_TEXT,
} from '../platform/permissionsConfig.ts';
import type {
  AvatarColorId,
  PermissionDecision,
  PermissionKey,
  PermissionsState,
} from '../types.ts';
import { copyTextSafely } from '../utils/actions.ts';
import {
  downloadAdrienLogoPng,
  downloadAdrienLogoSvg,
} from '../utils/logoExport.ts';
import { AdrienLogoMark } from './AdrienLogo.tsx';

interface PermissionsViewProps {
  permissions: PermissionsState;
  logoColor?: AvatarColorId;
  overlayActive?: boolean;
  onChangePermission: (key: PermissionKey, decision: PermissionDecision) => void;
  onSyncPermissions?: (patch: Partial<PermissionsState>) => void;
  onToggleOverlayAssistant?: () => void;
  onNotify?: (message: string) => void;
}

function getPermissionIcon(key: PermissionKey) {
  switch (key) {
    case 'microphone':
      return Mic;
    case 'overlay':
      return Layers;
    case 'screenScan':
      return ScanSearch;
    case 'contacts':
      return Users;
    case 'phoneSms':
      return Phone;
    case 'media':
      return Image;
    case 'notifications':
      return Bell;
    case 'appsAccessibility':
      return AppWindow;
  }
}

export function PermissionsView({
  permissions,
  logoColor = 'slate',
  overlayActive = false,
  onChangePermission,
  onSyncPermissions,
  onToggleOverlayAssistant,
  onNotify,
}: PermissionsViewProps) {
  const [copiedManifest, setCopiedManifest] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<string | null>(null);
  const [isCheckingRuntime, setIsCheckingRuntime] = useState(false);
  const platformInfo = getRuntimePlatformInfo();
  const overlayState = getOverlayAssistantState();

  const handleDownloadPng = async () => {
    try {
      await downloadAdrienLogoPng(logoColor, 512);
      onNotify?.('Icône Android PNG (512×512) téléchargée');
    } catch {
      onNotify?.('Impossible d’exporter le PNG');
    }
  };

  const handleDownloadSvg = () => {
    downloadAdrienLogoSvg(logoColor);
    onNotify?.('Icône vectorielle SVG téléchargée');
  };

  const handleOpenAndroidSettings = (target?: PermissionKey) => {
    const res = openAndroidAppSettings(target);
    setSettingsFeedback(res.message);
    onNotify?.(res.opened ? res.message : 'Guide des réglages Android affiché');
  };

  const handleCheckRuntimePermissions = async () => {
    setIsCheckingRuntime(true);
    try {
      const passiveUpdates = await readPassivePermissionsStatus();
      if (Object.keys(passiveUpdates).length > 0) {
        onSyncPermissions?.(passiveUpdates);
      }
      onNotify?.('États système actualisés sans popup intrusif');
    } finally {
      setIsCheckingRuntime(false);
    }
  };

  const handleAuthorizePermission = async (key: PermissionKey) => {
    const res = await verifyAndRequestPermissionAtAction(key);
    onChangePermission(key, res.decision);
    if (res.decision === 'blocked') {
      const settingsRes = openAndroidAppSettings(key);
      setSettingsFeedback(
        settingsRes.opened
          ? settingsRes.message
          : 'Autorisation bloquée (« Ne plus demander »). Ouvrez les réglages de l’application pour la réactiver.'
      );
      return;
    }
    if (res.decision === 'unsupported') {
      const def = PERMISSION_DEFINITIONS.find((d) => d.key === key);
      setSettingsFeedback(
        def?.fallbackSummary ||
          'Cette fonction utilise automatiquement sa solution de secours ici.'
      );
    }
  };

  const grantedDefs = PERMISSION_DEFINITIONS.filter(
    (def) => permissions[def.key] === 'granted'
  );
  const blockedDefs = PERMISSION_DEFINITIONS.filter(
    (def) => permissions[def.key] === 'blocked'
  );
  const deniedDefs = PERMISSION_DEFINITIONS.filter(
    (def) => permissions[def.key] === 'denied'
  );
  const unsupportedDefs = PERMISSION_DEFINITIONS.filter(
    (def) => permissions[def.key] === 'unsupported'
  );
  const unknownDefs = PERMISSION_DEFINITIONS.filter(
    (def) => permissions[def.key] === 'unknown'
  );
  const hasBlockedPermission = blockedDefs.length > 0;
  const manifestStrictDefs = PERMISSION_DEFINITIONS.filter(
    (def) => def.strictMinimum
  );

  const handleCopyManifest = async () => {
    const snippet = buildAndroidManifestSnippet(permissions);
    const copied = await copyTextSafely(snippet);
    if (copied) {
      setCopiedManifest(true);
      setTimeout(() => setCopiedManifest(false), 1800);
    }
  };

  const getDecisionBadge = (decision: PermissionDecision) => {
    switch (decision) {
      case 'granted':
        return {
          label: 'Accordée',
          cls: 'text-[#15803D] dark:text-[#4ADE80]',
        };
      case 'denied':
        return {
          label: 'Refusée',
          cls: 'text-[#5B6472] dark:text-[#9CA3AF]',
        };
      case 'blocked':
        return {
          label: 'Bloquée',
          cls: 'text-[#B45309] dark:text-[#FCD34D]',
        };
      case 'unsupported':
        return {
          label: 'Non supportée',
          cls: 'text-[#6B7280] dark:text-[#9CA3AF]',
        };
      default:
        return {
          label: 'À demander au clic',
          cls: 'text-[var(--accent-text)]',
        };
    }
  };

  return (
    <div className="space-y-4 animate-card-enter">
      {/* Permanent Security Rule Banner */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] dark:bg-[#14532D]/40 text-[#15803D] dark:text-[#4ADE80] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg font-semibold text-[#111827] dark:text-[#F3F4F6] text-balance">
              Autorisations d’Adrien
            </h1>
            <p className="text-sm text-[#111827] dark:text-[#F3F4F6] font-medium mt-1 leading-relaxed">
              {SECURITY_RULE_TEXT}
            </p>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mt-1 leading-relaxed">
              {SCREEN_SCAN_PRIVACY_TEXT} Vos choix sont enregistrés localement sur cet appareil et restent modifiables à tout moment.
            </p>
          </div>
        </div>

        {/* Passive Status Refresh & Settings shortcut when a permission is blocked */}
        <div className="mt-4 pt-3.5 border-t border-[#F1F3F5] dark:border-[#202634] flex flex-wrap items-center justify-between gap-2.5">
          <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF]">
            {hasBlockedPermission
              ? `${blockedDefs.length} bloquée${blockedDefs.length > 1 ? 's' : ''} (« Ne plus demander ») · ${deniedDefs.length} refusée${deniedDefs.length > 1 ? 's' : ''} · ${unsupportedDefs.length} non supportée${unsupportedDefs.length > 1 ? 's' : ''}.`
              : `${grantedDefs.length} accordée${grantedDefs.length > 1 ? 's' : ''} · ${unknownDefs.length} au clic · ${unsupportedDefs.length} non supportée${unsupportedDefs.length > 1 ? 's' : ''}.`}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isCheckingRuntime}
              onClick={() => void handleCheckRuntimePermissions()}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] disabled:opacity-60 text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isCheckingRuntime ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Actualiser les états</span>
            </button>

            {hasBlockedPermission && (
              <button
                type="button"
                onClick={() => handleOpenAndroidSettings()}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ouvrir les réglages de l’application</span>
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Overlay Mode Check & Foreground Service row */}
        <div className="mt-3 pt-3 border-t border-[#F1F3F5] dark:border-[#202634] flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]">
              Surimpression système (Settings.canDrawOverlays)
            </p>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF]">
              {overlayState.isNativeAndroid
                ? overlayState.canDrawOverlays
                  ? overlayActive
                    ? 'Autorisée · Service bulle actif en avant-plan'
                    : 'Autorisée · Prête à démarrer la bulle'
                  : 'Non autorisée · Ouvrez « Afficher au-dessus d’autres applis »'
                : overlayActive
                  ? 'Bulle flottante active dans l’interface'
                  : 'Prêt · Service Android configuré dans AndroidManifest.xml'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onToggleOverlayAssistant && (
              <button
                type="button"
                onClick={onToggleOverlayAssistant}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                <span>
                  {overlayActive ? 'Arrêter la bulle' : 'Démarrer la bulle'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenAndroidSettings('overlay')}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-[#5B6472] dark:text-[#9CA3AF]" aria-hidden="true" />
              <span>Afficher au-dessus d’autres applis</span>
            </button>
          </div>
        </div>

        {settingsFeedback && (
          <p className="mt-2.5 text-xs font-medium text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl px-3 py-2">
            {settingsFeedback}
          </p>
        )}
      </div>

      {/* Dynamic Capability Summary */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
            Ce qu’Adrien peut faire actuellement
          </h2>
          <span className="text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
            {grantedDefs.length} / {PERMISSION_DEFINITIONS.length} activées
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs font-semibold text-[#15803D] dark:text-[#4ADE80] mb-1.5">
              Actions disponibles
            </p>
            {grantedDefs.length === 0 ? (
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF]">
                Aucune permission sensible accordée pour l’instant (zéro demande au démarrage). Les actions s’activent uniquement au clic ou via repli texte/liens.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {grantedDefs.map((def) => (
                  <li
                    key={def.key}
                    className="flex items-start gap-2 text-xs text-[#111827] dark:text-[#E5E7EB]"
                  >
                    <Check
                      className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{def.capabilityWhenEnabled}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA3AF] mb-1.5">
              En pause, bloquées ou en mode secours
            </p>
            {blockedDefs.length === 0 &&
            deniedDefs.length === 0 &&
            unsupportedDefs.length === 0 &&
            unknownDefs.length === 0 ? (
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF]">
                Toutes les capacités demandées sont prêtes.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {blockedDefs.map((def) => (
                  <li
                    key={def.key}
                    className="flex items-start gap-2 text-xs text-[#B45309] dark:text-[#FCD34D]"
                  >
                    <Settings
                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{def.title} (bloquée — réglages requis)</span>
                  </li>
                ))}
                {deniedDefs.map((def) => (
                  <li
                    key={def.key}
                    className="flex items-start gap-2 text-xs text-[#5B6472] dark:text-[#9CA3AF]"
                  >
                    <Ban
                      className="w-3.5 h-3.5 text-[#9CA3AF] dark:text-[#6B7280] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{def.title} (refusée — mode secours actif)</span>
                  </li>
                ))}
                {unsupportedDefs.map((def) => (
                  <li
                    key={def.key}
                    className="flex items-start gap-2 text-xs text-[#6B7280] dark:text-[#9CA3AF]"
                  >
                    <Smartphone
                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{def.title} (non supportée — repli actif)</span>
                  </li>
                ))}
                {unknownDefs.map((def) => (
                  <li
                    key={def.key}
                    className="flex items-start gap-2 text-xs text-[#5B6472] dark:text-[#9CA3AF]"
                  >
                    <RefreshCw
                      className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{def.title} (demandée au clic)</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* 8 Capabilities List (4 explicit states + fallback guidance) */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl divide-y divide-[#F1F3F5] dark:divide-[#202634]">
        {PERMISSION_DEFINITIONS.map((item) => {
          const Icon = getPermissionIcon(item.key);
          const decision = permissions[item.key];
          const isGranted = decision === 'granted';
          const isDenied = decision === 'denied';
          const isBlocked = decision === 'blocked';
          const isUnsupported = decision === 'unsupported';
          const badge = getDecisionBadge(decision);

          return (
            <div
              key={item.key}
              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F7F8FA] dark:bg-[#1B202C] text-[#5B6472] dark:text-[#9CA3AF] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h3 className="font-display text-[15px] font-semibold text-[#111827] dark:text-[#F3F4F6]">
                      {item.title}
                    </h3>
                    <span className="text-xs text-[#9CA3AF]" aria-hidden="true">
                      ·
                    </span>
                    <span className={`text-xs font-medium ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {!item.manifestIncluded && (
                      <span className="text-[11px] text-[#6B7280] dark:text-[#9CA3AF]">
                        · Hors manifeste APK
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF] mt-0.5 leading-relaxed">
                    {item.description}
                  </p>
                  {(isDenied || isBlocked || isUnsupported) && (
                    <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mt-1">
                      Repli actif : {item.fallbackSummary}
                    </p>
                  )}
                </div>
              </div>

              <div
                className="flex flex-wrap items-center gap-2 shrink-0"
                role="group"
                aria-label={`Autorisation ${item.title}`}
              >
                {!isUnsupported && item.strictMinimum && (
                  <button
                    type="button"
                    aria-pressed={isGranted}
                    onClick={() => void handleAuthorizePermission(item.key)}
                    className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                      isGranted
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'bg-white dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F3F4F6] dark:hover:bg-[#232938]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isGranted ? 'Accordée' : 'Autoriser'}</span>
                  </button>
                )}

                {item.strictMinimum && !isUnsupported && (
                  <button
                    type="button"
                    aria-pressed={isDenied}
                    onClick={() => onChangePermission(item.key, 'denied')}
                    className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                      isDenied
                        ? 'bg-[#111827] dark:bg-[#F3F4F6] border-[#111827] dark:border-[#F3F4F6] text-white dark:text-[#111827]'
                        : 'bg-white dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#5B6472] dark:text-[#9CA3AF] hover:bg-[#F3F4F6] dark:hover:bg-[#232938] hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Refuser</span>
                  </button>
                )}

                {(isBlocked || isDenied) && (
                  <button
                    type="button"
                    onClick={() => handleOpenAndroidSettings(item.key)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                      isBlocked
                        ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white'
                        : 'bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6]'
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Réglages de l’app</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Android Preparation Summary Panel */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <Smartphone
              className="w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF] shrink-0"
              aria-hidden="true"
            />
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                Préparation Android (APK / Capacitor / WebView) · Version 1.1
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF]">
                Environnement actuel : {platformInfo.label}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenAndroidSettings()}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings
                className="w-3.5 h-3.5 text-[#5B6472] dark:text-[#9CA3AF]"
                aria-hidden="true"
              />
              <span>Réglages Android</span>
            </button>

            <button
              type="button"
              onClick={handleCopyManifest}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedManifest ? (
                <>
                  <Check
                    className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80]"
                    aria-hidden="true"
                  />
                  <span className="text-[#15803D] dark:text-[#4ADE80]">Manifest copié</span>
                </>
              ) : (
                <>
                  <Copy
                    className="w-3.5 h-3.5 text-[#5B6472] dark:text-[#9CA3AF]"
                    aria-hidden="true"
                  />
                  <span>Copier AndroidManifest</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Android Launcher Icon Export Row */}
        <div className="mb-4 p-3.5 rounded-xl bg-[#F7F8FA] dark:bg-[#1B202C] border border-[#E4E7EC] dark:border-[#2A3142] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AdrienLogoMark color={logoColor} size={44} className="shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]">
                Icône d’application Android (ic_launcher)
              </p>
              <p className="text-[11px] text-[#5B6472] dark:text-[#9CA3AF] mt-0.5">
                Export haute précision prêt pour Android Studio ou Capacitor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownloadPng()}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>PNG 512×512</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#131720] hover:bg-[#F3F4F6] dark:hover:bg-[#232938] border border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>SVG</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-[#F1F3F5] dark:divide-[#202634] border-t border-[#F1F3F5] dark:border-[#202634]">
          {manifestStrictDefs.map((def) => {
            const decision = permissions[def.key];
            const isExcluded =
              decision === 'denied' ||
              decision === 'blocked' ||
              decision === 'unsupported';
            const badge = getDecisionBadge(decision);
            return (
              <div
                key={def.key}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]">
                    {def.title} ·{' '}
                    <span className="font-normal text-[#5B6472] dark:text-[#9CA3AF]">
                      {def.androidCategory}
                    </span>
                  </p>
                  <p className="text-[11px] font-mono text-[#5B6472] dark:text-[#9CA3AF] break-all mt-0.5">
                    {def.androidPermissions.join(' · ')}
                  </p>
                </div>

                <span className={`text-xs font-medium shrink-0 ${badge.cls}`}>
                  {isExcluded ? `${badge.label} · Exclue` : `${badge.label} · Manifeste`}
                </span>
              </div>
            );
          })}
          <div className="py-2.5 text-[11px] text-[#5B6472] dark:text-[#9CA3AF]">
            Permissions retirées du manifeste APK :{' '}
            <span className="font-mono">READ_CONTACTS</span>,{' '}
            <span className="font-mono">CALL_PHONE</span>,{' '}
            <span className="font-mono">SEND_SMS</span>,{' '}
            <span className="font-mono">READ_MEDIA_*</span>,{' '}
            <span className="font-mono">QUERY_ALL_PACKAGES</span>,{' '}
            <span className="font-mono">BIND_ACCESSIBILITY_SERVICE</span>.
          </div>
        </div>
      </div>
    </div>
  );
}

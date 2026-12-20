import { Bell, Layers, Mic, Settings, ShieldCheck, X } from 'lucide-react';
import { PERMISSION_DEFINITIONS } from '../platform/permissionsConfig.ts';
import type { PermissionDecision, PermissionKey } from '../types.ts';

interface PermissionPromptSheetProps {
  permissionKey: PermissionKey | null;
  currentDecision: PermissionDecision;
  onConfirmAllow: (key: PermissionKey) => void;
  onOpenSettings: (key: PermissionKey) => void;
  onDismissFallback: (key: PermissionKey) => void;
}

function getPromptIcon(key: PermissionKey) {
  switch (key) {
    case 'microphone':
      return Mic;
    case 'overlay':
      return Layers;
    case 'notifications':
      return Bell;
    default:
      return ShieldCheck;
  }
}

export function PermissionPromptSheet({
  permissionKey,
  currentDecision,
  onConfirmAllow,
  onOpenSettings,
  onDismissFallback,
}: PermissionPromptSheetProps) {
  if (!permissionKey) return null;

  const def = PERMISSION_DEFINITIONS.find((d) => d.key === permissionKey);
  if (!def) return null;

  const Icon = getPromptIcon(permissionKey);
  const isBlocked = currentDecision === 'blocked';
  const isUnsupported = currentDecision === 'unsupported';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="adrien-perm-prompt-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/35 backdrop-blur-[2px] animate-card-enter"
      onClick={() => onDismissFallback(permissionKey)}
    >
      <div
        className="glass-card w-full max-w-md bg-white/95 dark:bg-[#131720]/95 border border-[#E4E7EC] dark:border-[#2A3142] rounded-3xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="adrien-perm-prompt-title"
                className="font-display text-base font-semibold text-[#111827] dark:text-[#F3F4F6] leading-snug"
              >
                {isBlocked
                  ? `${def.title} bloquée`
                  : isUnsupported
                    ? `${def.title} non supportée ici`
                    : def.explanationTitle}
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mt-1 leading-relaxed">
                {isBlocked
                  ? 'Vous avez choisi « Ne plus demander » ou bloqué cette permission dans le système. Activez-la depuis les réglages de l’application si vous souhaitez l’utiliser.'
                  : isUnsupported
                    ? 'Cet environnement ne propose pas cet accès natif. Aucun blocage : Adrien bascule automatiquement vers sa solution de secours.'
                    : def.explanationBody}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onDismissFallback(permissionKey)}
            aria-label="Fermer"
            className="min-h-[36px] min-w-[36px] rounded-xl text-[#5B6472] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#F7F8FA]/85 dark:bg-[#1B202C]/85 border border-[#E4E7EC]/80 dark:border-[#2A3142]/80 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-[#5B6472] dark:text-[#9CA3AF] leading-relaxed">
            <span className="font-semibold text-[#111827] dark:text-[#E5E7EB]">
              Solution de secours :
            </span>{' '}
            {def.fallbackSummary}
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onDismissFallback(permissionKey)}
            className="min-h-[42px] px-4 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] transition-colors cursor-pointer"
          >
            Continuer sans
          </button>

          {isBlocked ? (
            <button
              type="button"
              onClick={() => onOpenSettings(permissionKey)}
              className="min-h-[42px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ouvrir les réglages</span>
            </button>
          ) : !isUnsupported ? (
            <button
              type="button"
              onClick={() => onConfirmAllow(permissionKey)}
              className="min-h-[42px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Autoriser</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

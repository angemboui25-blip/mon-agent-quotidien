import {
  Check,
  Download,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { AvatarConfig } from '../types.ts';
import {
  downloadAdrienLogoPng,
  downloadAdrienLogoSvg,
} from '../utils/logoExport.ts';
import { DEFAULT_AVATAR } from '../utils/storage.ts';
import {
  AdrienAvatar,
  AVATAR_ANIMATION_OPTIONS,
  AVATAR_PALETTES,
  AVATAR_SIZE_OPTIONS,
  AVATAR_STYLE_OPTIONS,
  getAvatarPalette,
  getAvatarSizePx,
} from './AvatarGlyph.tsx';

interface AvatarCustomizerProps {
  isOpen: boolean;
  config: AvatarConfig;
  isAssistantCurrentlyActive?: boolean;
  onChangeConfig: (next: AvatarConfig) => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

export function AvatarCustomizer({
  isOpen,
  config,
  isAssistantCurrentlyActive = false,
  onChangeConfig,
  onClose,
  onNotify,
}: AvatarCustomizerProps) {
  const [simulateListening, setSimulateListening] = useState(false);

  if (!isOpen) return null;

  const activePalette = getAvatarPalette(config.palette);
  const currentSizeIdx =
    AVATAR_SIZE_OPTIONS.find((s) => s.id === config.size)?.index ?? 1;
  const opacityPercent = Math.round(config.idleOpacity * 100);
  const previewActive = simulateListening || isAssistantCurrentlyActive;

  const handleReset = () => {
    onChangeConfig(DEFAULT_AVATAR);
    setSimulateListening(false);
    onNotify?.('Avatar réinitialisé par défaut');
  };

  const handleDownloadPng = async () => {
    try {
      await downloadAdrienLogoPng(activePalette.accentColor, 512);
      onNotify?.('Icône Android PNG (512×512) téléchargée');
    } catch {
      onNotify?.('Impossible d’exporter le PNG');
    }
  };

  const handleDownloadSvg = () => {
    downloadAdrienLogoSvg(activePalette.accentColor);
    onNotify?.('Icône vectorielle SVG téléchargée');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Personnaliser l’avatar d’Adrien"
    >
      <div className="w-full sm:max-w-xl bg-white dark:bg-[#131720] border-t sm:border border-[#E4E7EC] dark:border-[#232938] rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden animate-card-enter">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#F1F3F5] dark:border-[#202634] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-[#111827] dark:text-[#F3F4F6]">
              Personnaliser l’avatar
            </h2>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mt-0.5">
              En-tête d’accueil et bulle flottante de l’assistant
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la personnalisation"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="p-5 overflow-y-auto space-y-6">
          {/* Interactive Live Preview at top */}
          <div className="rounded-3xl border border-[#E4E7EC] dark:border-[#232938] bg-gradient-to-br from-[#F4F6FA] via-[#EEF2F9] to-[#E8EDF7] dark:from-[#0C101A] dark:via-[#111726] dark:to-[#161D2F] p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA3AF]">
                Aperçu en direct · {getAvatarSizePx(config.size)} px
              </span>
              <button
                type="button"
                onClick={() => setSimulateListening((prev) => !prev)}
                aria-pressed={simulateListening}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer border ${
                  simulateListening
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                    : 'bg-white/90 dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#F3F4F6]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {simulateListening ? 'Écoute active' : 'Tester l’écoute'}
                </span>
              </button>
            </div>

            <div className="min-h-[112px] flex flex-col items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setSimulateListening((prev) => !prev)}
                aria-label="Basculer l’état actif sur l’aperçu"
                className="cursor-pointer focus:outline-none"
              >
                <AdrienAvatar
                  config={config}
                  isActive={previewActive}
                  applyIdleOpacity={!previewActive}
                />
              </button>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] text-center">
                {activePalette.label} · Opacité au repos{' '}
                <span className="tabular-nums font-medium text-[#111827] dark:text-[#F3F4F6]">
                  {opacityPercent}%
                </span>
              </p>
            </div>
          </div>

          {/* 1. Avatar Shape */}
          <div>
            <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] mb-2.5">
              Forme de l’avatar
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {AVATAR_STYLE_OPTIONS.map((opt) => {
                const selected = config.style === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...config, style: opt.id })}
                    className={`min-h-[58px] p-3 rounded-2xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                      selected
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[#111827] dark:text-[#F3F4F6]'
                        : 'bg-[#F9FAFB] dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#F3F4F6] hover:border-[#CBD5E1] dark:hover:border-[#3B445A]'
                    }`}
                  >
                    <AdrienAvatar
                      config={{ ...config, style: opt.id, animation: 'static' }}
                      sizePx={36}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{opt.label}</p>
                      <p className="text-[11px] text-[#5B6472] dark:text-[#9CA3AF] truncate">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Color Palette */}
          <div>
            <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] mb-2.5">
              Palette de couleurs
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {AVATAR_PALETTES.map((pal) => {
                const selected = config.palette === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        ...config,
                        palette: pal.id,
                        color: pal.accentColor,
                      })
                    }
                    className={`min-h-[52px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                        : 'bg-[#F9FAFB] dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] hover:border-[#CBD5E1] dark:hover:border-[#3B445A]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-7 h-7 rounded-full shrink-0 border border-black/10 dark:border-white/15"
                        style={{
                          background: `linear-gradient(135deg, ${pal.gradStart} 0%, ${pal.gradMid} 52%, ${pal.gradEnd} 100%)`,
                        }}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] truncate">
                          {pal.label}
                        </p>
                        <p className="text-[11px] text-[#5B6472] dark:text-[#9CA3AF] truncate">
                          {pal.subtitle}
                        </p>
                      </div>
                    </div>
                    {selected && (
                      <Check
                        className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Animation */}
          <div>
            <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] mb-2.5">
              Animation
            </p>
            <div className="grid grid-cols-3 gap-2">
              {AVATAR_ANIMATION_OPTIONS.map((anim) => {
                const selected = config.animation === anim.id;
                return (
                  <button
                    key={anim.id}
                    type="button"
                    onClick={() =>
                      onChangeConfig({ ...config, animation: anim.id })
                    }
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#111827] dark:bg-[#F3F4F6] border-[#111827] dark:border-[#F3F4F6] text-white dark:text-[#111827]'
                        : 'bg-[#F9FAFB] dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#E5E7EB] hover:bg-[#F3F4F6] dark:hover:bg-[#232938]'
                    }`}
                  >
                    {anim.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Bubble Size & Rest Opacity sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-2xl bg-[#F9FAFB] dark:bg-[#1B202C] border border-[#E4E7EC] dark:border-[#2A3142]">
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="avatar-size-slider"
                  className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]"
                >
                  Taille de la bulle
                </label>
                <span className="text-xs font-medium text-[var(--accent-text)]">
                  {AVATAR_SIZE_OPTIONS[currentSizeIdx]?.label}
                </span>
              </div>
              <input
                id="avatar-size-slider"
                type="range"
                min={0}
                max={2}
                step={1}
                value={currentSizeIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  const chosen = AVATAR_SIZE_OPTIONS[idx] ?? AVATAR_SIZE_OPTIONS[1];
                  onChangeConfig({ ...config, size: chosen.id });
                }}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#5B6472] dark:text-[#9CA3AF] mt-1">
                <span>Compact</span>
                <span>Normal</span>
                <span>Grand</span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#F9FAFB] dark:bg-[#1B202C] border border-[#E4E7EC] dark:border-[#2A3142]">
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="avatar-opacity-slider"
                  className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]"
                >
                  Opacité au repos
                </label>
                <span className="text-xs font-medium text-[var(--accent-text)] tabular-nums">
                  {opacityPercent}%
                </span>
              </div>
              <input
                id="avatar-opacity-slider"
                type="range"
                min={35}
                max={100}
                step={5}
                value={opacityPercent}
                onChange={(e) => {
                  const nextOpacity = Number(e.target.value) / 100;
                  onChangeConfig({ ...config, idleOpacity: nextOpacity });
                }}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#5B6472] dark:text-[#9CA3AF] mt-1 tabular-nums">
                <span>35%</span>
                <span>70%</span>
                <span>100%</span>
              </div>
            </div>
          </div>

          {/* Android Icon export row */}
          <div className="pt-3 border-t border-[#F1F3F5] dark:border-[#202634] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs text-[#5B6472] dark:text-[#9CA3AF]">
              <Sparkles className="w-4 h-4 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
              <span>Icône Android (ic_launcher)</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadPng()}
                className="min-h-[38px] px-3 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>PNG 512px</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="min-h-[38px] px-3 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>SVG</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 border-t border-[#F1F3F5] dark:border-[#202634] flex items-center justify-between gap-3 shrink-0 bg-[#F9FAFB] dark:bg-[#11151E]">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white hover:bg-[#EDEFF3] dark:hover:bg-[#1B202C] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Réinitialiser par défaut</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Terminé
          </button>
        </div>
      </div>
    </div>
  );
}

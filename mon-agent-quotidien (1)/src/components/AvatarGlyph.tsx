import { useId } from 'react';
import type {
  AvatarAnimationId,
  AvatarColorId,
  AvatarConfig,
  AvatarPaletteId,
  AvatarSizeId,
  AvatarStyleId,
} from '../types.ts';
import { AdrienLogoMark } from './AdrienLogo.tsx';

export const COLOR_OPTIONS: Array<{
  id: AvatarColorId;
  label: string;
  bg: string;
  ring: string;
  swatchHex: string;
}> = [
  { id: 'slate', label: 'Graphite', bg: 'bg-[#1D2533]', ring: 'ring-[#334155]', swatchHex: '#1D2533' },
  { id: 'cobalt', label: 'Cobalt', bg: 'bg-[#1D4ED8]', ring: 'ring-[#1D4ED8]', swatchHex: '#1D4ED8' },
  { id: 'emerald', label: 'Émeraude', bg: 'bg-[#15803D]', ring: 'ring-[#15803D]', swatchHex: '#15803D' },
  { id: 'indigo', label: 'Indigo', bg: 'bg-[#4338CA]', ring: 'ring-[#4338CA]', swatchHex: '#4338CA' },
  { id: 'plum', label: 'Prune', bg: 'bg-[#7E22CE]', ring: 'ring-[#7E22CE]', swatchHex: '#7E22CE' },
  { id: 'terracotta', label: 'Bronze', bg: 'bg-[#C2410C]', ring: 'ring-[#C2410C]', swatchHex: '#C2410C' },
];

export interface AvatarPaletteDefinition {
  id: AvatarPaletteId;
  label: string;
  subtitle: string;
  bubbleBg: string;
  bubbleBorder: string;
  gradStart: string;
  gradMid: string;
  gradEnd: string;
  glowColor: string;
  accentColor: AvatarColorId;
  isLightBubble?: boolean;
}

export const AVATAR_PALETTES: AvatarPaletteDefinition[] = [
  {
    id: 'galaxy',
    label: 'Nuit Galaxie',
    subtitle: 'Bleu électrique, cyan et violet doux',
    bubbleBg: 'rgba(11, 15, 28, 0.90)',
    bubbleBorder: 'rgba(96, 165, 250, 0.36)',
    gradStart: '#3B82F6',
    gradMid: '#22D3EE',
    gradEnd: '#A78BFA',
    glowColor: 'rgba(56, 189, 248, 0.45)',
    accentColor: 'cobalt',
  },
  {
    id: 'aurora',
    label: 'Aurore',
    subtitle: 'Cyan lumineux et émeraude',
    bubbleBg: 'rgba(8, 24, 28, 0.90)',
    bubbleBorder: 'rgba(45, 212, 191, 0.36)',
    gradStart: '#06B6D4',
    gradMid: '#2DD4BF',
    gradEnd: '#34D399',
    glowColor: 'rgba(45, 212, 191, 0.44)',
    accentColor: 'emerald',
  },
  {
    id: 'graphite',
    label: 'Graphite Sobre',
    subtitle: 'Noir profond et reflets argent',
    bubbleBg: 'rgba(17, 20, 28, 0.94)',
    bubbleBorder: 'rgba(203, 213, 225, 0.28)',
    gradStart: '#F8FAFC',
    gradMid: '#CBD5E1',
    gradEnd: '#94A3B8',
    glowColor: 'rgba(203, 213, 225, 0.32)',
    accentColor: 'slate',
  },
  {
    id: 'solar',
    label: 'Solaire',
    subtitle: 'Ambre chaud et corail doux',
    bubbleBg: 'rgba(28, 17, 14, 0.92)',
    bubbleBorder: 'rgba(251, 191, 36, 0.36)',
    gradStart: '#FBBF24',
    gradMid: '#FB923C',
    gradEnd: '#FB7185',
    glowColor: 'rgba(251, 146, 60, 0.42)',
    accentColor: 'terracotta',
  },
  {
    id: 'monochrome',
    label: 'Monochrome Blanc',
    subtitle: 'Perle claire et contraste pur',
    bubbleBg: 'rgba(248, 250, 252, 0.96)',
    bubbleBorder: 'rgba(15, 23, 42, 0.14)',
    gradStart: '#0F172A',
    gradMid: '#334155',
    gradEnd: '#475569',
    glowColor: 'rgba(148, 163, 184, 0.40)',
    accentColor: 'slate',
    isLightBubble: true,
  },
];

export const AVATAR_STYLE_OPTIONS: Array<{
  id: AvatarStyleId;
  label: string;
  description: string;
}> = [
  {
    id: 'spark',
    label: 'Étincelle lumineuse',
    description: 'Étoile à quatre branches fluide',
  },
  {
    id: 'orb',
    label: 'Orbe pulsant',
    description: 'Noyau lumineux et anneau fin',
  },
  {
    id: 'cube',
    label: 'Cube Adrien',
    description: 'Cube géométrique architectural',
  },
  {
    id: 'initial',
    label: 'Initiale « A »',
    description: 'Monogramme minimaliste',
  },
];

export const AVATAR_ANIMATION_OPTIONS: Array<{
  id: AvatarAnimationId;
  label: string;
}> = [
  { id: 'breathe', label: 'Respiration douce' },
  { id: 'active_pulse', label: 'Pulsation active' },
  { id: 'static', label: 'Statique' },
];

export const AVATAR_SIZE_OPTIONS: Array<{
  id: AvatarSizeId;
  label: string;
  px: number;
  index: number;
}> = [
  { id: 'compact', label: 'Compact', px: 44, index: 0 },
  { id: 'normal', label: 'Normal', px: 54, index: 1 },
  { id: 'large', label: 'Grand', px: 64, index: 2 },
];

export function getAvatarPalette(id: AvatarPaletteId): AvatarPaletteDefinition {
  return AVATAR_PALETTES.find((p) => p.id === id) ?? AVATAR_PALETTES[0];
}

export function getAvatarSizePx(size: AvatarSizeId): number {
  return AVATAR_SIZE_OPTIONS.find((s) => s.id === size)?.px ?? 54;
}

interface AdrienAvatarProps {
  config: AvatarConfig;
  isActive?: boolean;
  isSpeaking?: boolean;
  sizePx?: number;
  applyIdleOpacity?: boolean;
  className?: string;
}

export function AdrienAvatar({
  config,
  isActive = false,
  isSpeaking = false,
  sizePx,
  applyIdleOpacity = false,
  className = '',
}: AdrienAvatarProps) {
  const gradId = useId();
  const glowId = useId();
  const palette = getAvatarPalette(config.palette);
  const pixelSize = sizePx ?? getAvatarSizePx(config.size);

  const isCube = config.style === 'cube';
  const radiusClass =
    config.style === 'cube'
      ? 'rounded-2xl'
      : config.style === 'initial'
        ? 'rounded-[18px]'
        : 'rounded-full';

  const isExpressive = isActive || isSpeaking;
  const motionClass =
    config.animation === 'static' && !isSpeaking
      ? ''
      : isSpeaking
        ? 'animate-avatar-speak'
        : isActive
          ? 'animate-avatar-active'
          : config.animation === 'breathe'
            ? 'animate-avatar-breathe'
            : '';

  const showActiveHalo = isExpressive && config.animation !== 'static';
  const opacityValue =
    applyIdleOpacity && !isExpressive ? config.idleOpacity : 1;

  return (
    <span
      style={{
        width: pixelSize,
        height: pixelSize,
        opacity: opacityValue,
      }}
      className={`relative inline-flex items-center justify-center shrink-0 transition-[width,height,opacity,transform] duration-200 ${className}`.trim()}
    >
      {/* Outer luminous halo when Adrien is listening, thinking or speaking */}
      {isExpressive && (
        <span
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle, ${palette.glowColor} 0%, transparent 72%)`,
          }}
          className={`absolute -inset-2 ${radiusClass} pointer-events-none blur-[6px] ${
            showActiveHalo ? 'animate-avatar-halo' : 'opacity-75'
          }`}
        />
      )}

      {/* Main Liquid Glass bubble surface */}
      <span
        style={{
          background: palette.bubbleBg,
          borderColor: palette.bubbleBorder,
          boxShadow: isExpressive
            ? `inset 0 1px 1px rgba(255, 255, 255, 0.5), 0 0 22px ${palette.glowColor}, 0 8px 22px rgba(15, 23, 42, 0.28)`
            : `inset 0 1px 1px rgba(255, 255, 255, 0.45), 0 8px 20px rgba(15, 23, 42, 0.22)`,
        }}
        className={`glass-bubble relative w-full h-full ${radiusClass} border flex items-center justify-center overflow-hidden ${motionClass}`}
      >
        {/* Subtle top specular highlight */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ${radiusClass}`}
          style={{
            background: palette.isLightBubble
              ? 'linear-gradient(155deg, rgba(255,255,255,0.65) 0%, transparent 45%)'
              : 'linear-gradient(155deg, rgba(255,255,255,0.14) 0%, transparent 48%)',
          }}
        />

        {isCube ? (
          <AdrienLogoMark
            color={palette.accentColor}
            size={Math.round(pixelSize * 0.78)}
            withTileBackground={false}
          />
        ) : (
          <svg
            width={Math.round(pixelSize * 0.62)}
            height={Math.round(pixelSize * 0.62)}
            viewBox="0 0 64 64"
            fill="none"
            aria-hidden="true"
            className="relative"
          >
            <defs>
              <linearGradient
                id={gradId}
                x1="8"
                y1="6"
                x2="56"
                y2="58"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor={palette.gradStart} />
                <stop offset="52%" stopColor={palette.gradMid} />
                <stop offset="100%" stopColor={palette.gradEnd} />
              </linearGradient>
              <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={palette.gradMid} stopOpacity="0.45" />
                <stop offset="100%" stopColor={palette.gradStart} stopOpacity="0" />
              </radialGradient>
            </defs>

            {config.style === 'spark' && (
              <>
                <circle cx="32" cy="32" r="24" fill={`url(#${glowId})`} />
                <path
                  d="M32 6 C34.2 21.8 42.2 29.8 58 32 C42.2 34.2 34.2 42.2 32 58 C29.8 42.2 21.8 34.2 6 32 C21.8 29.8 29.8 21.8 32 6 Z"
                  fill={`url(#${gradId})`}
                />
                <path
                  d="M32 16 C33.1 26.2 37.8 30.9 48 32 C37.8 33.1 33.1 37.8 32 48 C30.9 37.8 26.2 33.1 16 32 C26.2 30.9 30.9 26.2 32 16 Z"
                  fill={palette.isLightBubble ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.35)'}
                />
              </>
            )}

            {config.style === 'orb' && (
              <>
                <circle cx="32" cy="32" r="26" fill={`url(#${glowId})`} />
                <circle
                  cx="32"
                  cy="32"
                  r="20"
                  stroke={`url(#${gradId})`}
                  strokeWidth="2.5"
                  strokeOpacity="0.55"
                />
                <circle cx="32" cy="32" r="13" fill={`url(#${gradId})`} />
                <circle cx="27" cy="27" r="3.5" fill="rgba(255,255,255,0.45)" />
              </>
            )}

            {config.style === 'initial' && (
              <>
                <path
                  d="M17 50 L32 14 L47 50"
                  stroke={`url(#${gradId})`}
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M23.5 39 H40.5"
                  stroke={`url(#${gradId})`}
                  strokeWidth="5"
                  strokeLinecap="round"
                />
              </>
            )}
          </svg>
        )}
      </span>
    </span>
  );
}

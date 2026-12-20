import { useId } from 'react';
import type { AvatarColorId } from '../types.ts';
import { LOGO_PALETTES } from '../utils/logoExport.ts';

interface AdrienLogoMarkProps {
  color?: AvatarColorId;
  size?: number;
  className?: string;
  withTileBackground?: boolean;
  shapeClassName?: string;
}

export function AdrienLogoMark({
  color = 'slate',
  size = 32,
  className = '',
  withTileBackground = true,
  shapeClassName = '',
}: AdrienLogoMarkProps) {
  const gradientId = useId();
  const palette = LOGO_PALETTES[color] ?? LOGO_PALETTES.slate;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`${shapeClassName} ${className}`.trim()}
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="8"
          y1="4"
          x2="56"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={palette.bgStart} />
          <stop offset="100%" stopColor={palette.bgEnd} />
        </linearGradient>
      </defs>

      {withTileBackground && (
        <>
          <rect
            x="2"
            y="2"
            width="60"
            height="60"
            rx="15"
            fill={`url(#${gradientId})`}
          />
          <rect
            x="2.75"
            y="2.75"
            width="58.5"
            height="58.5"
            rx="14.25"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1.5"
          />
        </>
      )}

      {/* Subtle geometric cube facets */}
      <path d="M32 12 L49.3 22 L32 32 L14.7 22 Z" fill={palette.cubeTopFill} />
      <path d="M14.7 22 L32 32 V52 L14.7 42 Z" fill="rgba(255,255,255,0.03)" />
      <path
        d="M32 12 L49.3 22 V42 L32 52 L14.7 42 V22 Z"
        stroke={palette.cubeStroke}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M14.7 22 L32 32 L49.3 22 M32 32 V52"
        stroke="rgba(255,255,255,0.12)"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Minimalist architectural A-apex + intelligent core diamond */}
      <path
        d="M22.5 41.5 L32 20.5 L41.5 41.5"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M32 30.5 L35.8 34.3 L32 38.1 L28.2 34.3 Z"
        fill={palette.core}
      />
    </svg>
  );
}

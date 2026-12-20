import type { AvatarColorId } from '../types.ts';

export interface LogoPalette {
  bgStart: string;
  bgEnd: string;
  core: string;
  cubeStroke: string;
  cubeTopFill: string;
}

export const LOGO_PALETTES: Record<AvatarColorId, LogoPalette> = {
  slate: {
    bgStart: '#1D2533',
    bgEnd: '#0E131B',
    core: '#60A5FA',
    cubeStroke: 'rgba(255,255,255,0.24)',
    cubeTopFill: 'rgba(255,255,255,0.08)',
  },
  cobalt: {
    bgStart: '#1E3A8A',
    bgEnd: '#0F1E4A',
    core: '#93C5FD',
    cubeStroke: 'rgba(255,255,255,0.24)',
    cubeTopFill: 'rgba(255,255,255,0.09)',
  },
  emerald: {
    bgStart: '#143D30',
    bgEnd: '#0A211A',
    core: '#6EE7B7',
    cubeStroke: 'rgba(255,255,255,0.24)',
    cubeTopFill: 'rgba(255,255,255,0.08)',
  },
  indigo: {
    bgStart: '#27255C',
    bgEnd: '#151438',
    core: '#A5B4FC',
    cubeStroke: 'rgba(255,255,255,0.24)',
    cubeTopFill: 'rgba(255,255,255,0.08)',
  },
  plum: {
    bgStart: '#36204A',
    bgEnd: '#1C1028',
    core: '#D8B4FE',
    cubeStroke: 'rgba(255,255,255,0.24)',
    cubeTopFill: 'rgba(255,255,255,0.08)',
  },
  terracotta: {
    bgStart: '#3E2319',
    bgEnd: '#21120C',
    core: '#FDBA74',
    cubeStroke: 'rgba(255,255,255,0.24)',
    cubeTopFill: 'rgba(255,255,255,0.08)',
  },
};

export function buildAdrienLogoSvgString(
  colorId: AvatarColorId = 'slate',
  pixelSize = 512,
  withTileBackground = true
): string {
  const palette = LOGO_PALETTES[colorId] ?? LOGO_PALETTES.slate;
  const backgroundMarkup = withTileBackground
    ? `
  <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#adrienBg)" />
  <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="14.25" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5" />`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="adrienBg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${palette.bgStart}" />
      <stop offset="100%" stop-color="${palette.bgEnd}" />
    </linearGradient>
  </defs>${backgroundMarkup}
  <path d="M32 12 L49.3 22 L32 32 L14.7 22 Z" fill="${palette.cubeTopFill}" />
  <path d="M14.7 22 L32 32 V52 L14.7 42 Z" fill="rgba(255,255,255,0.03)" />
  <path d="M32 12 L49.3 22 V42 L32 52 L14.7 42 V22 Z" stroke="${palette.cubeStroke}" stroke-width="1.6" stroke-linejoin="round" />
  <path d="M14.7 22 L32 32 L49.3 22 M32 32 V52" stroke="rgba(255,255,255,0.12)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M22.5 41.5 L32 20.5 L41.5 41.5" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M32 30.5 L35.8 34.3 L32 38.1 L28.2 34.3 Z" fill="${palette.core}" />
</svg>`;
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadAdrienLogoSvg(colorId: AvatarColorId = 'slate'): void {
  const svgString = buildAdrienLogoSvgString(colorId, 512, true);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerFileDownload(blob, 'adrien-icone-android.svg');
}

export async function downloadAdrienLogoPng(
  colorId: AvatarColorId = 'slate',
  pixelSize = 512
): Promise<void> {
  const svgString = buildAdrienLogoSvgString(colorId, pixelSize, true);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG_RENDER_ERROR'));
      img.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = pixelSize;
    canvas.height = pixelSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('CANVAS_UNAVAILABLE');
    }
    ctx.drawImage(img, 0, 0, pixelSize, pixelSize);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!pngBlob) {
      throw new Error('PNG_ENCODE_ERROR');
    }
    triggerFileDownload(pngBlob, `adrien-icone-android-${pixelSize}.png`);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

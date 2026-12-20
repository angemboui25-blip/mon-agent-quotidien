import {
  Camera,
  ImagePlus,
  MonitorSmartphone,
  ScanSearch,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  captureSingleScreenFrame,
  createSimulatedScreenCapture,
  getRuntimePlatformInfo,
  readImageFileAsBase64,
} from '../platform/androidBridge.ts';
import { SCREEN_SCAN_PRIVACY_TEXT } from '../platform/permissionsConfig.ts';
import type { PermissionsState } from '../types.ts';

interface ScreenScanSheetProps {
  isOpen: boolean;
  permissions: PermissionsState;
  onClose: () => void;
  onOpenPermissions: () => void;
  onSubmitScan: (payload: {
    prompt: string;
    hasUserQuestion: boolean;
    imageBase64?: string;
    imageMimeType?: string;
    previewDataUrl?: string;
  }) => void;
}

const SIMULATED_SCREENS = [
  {
    id: 'article_screen',
    buttonLabel: 'Article / Texte',
    label: 'Navigateur · Article technique',
    headline: 'Capacitor 8 · Guide Android Overlay',
    subtitle: 'Check Settings.canDrawOverlays before starting ForegroundService',
    quote: '« Request permission only when user triggers floating bubble mode. »',
  },
  {
    id: 'cinema',
    buttonLabel: 'Scène vidéo',
    label: 'Lecteur Vidéo · Extrait en cours',
    headline: 'Salle sombre · Table en bois',
    subtitle: 'Une petite toupie métallique tourne sans s’arrêter…',
    quote: '« Tu attends un train, un train qui t’emmènera loin… »',
  },
  {
    id: 'series',
    buttonLabel: 'Extrait café',
    label: 'Streaming · Scène salon',
    headline: 'Canapé orange · Café à New York',
    subtitle: 'Six amis discutent autour de grandes tasses à Central Perk',
    quote: '« Bienvenue dans le monde réel, ça craint, mais tu vas adorer. »',
  },
];

export function ScreenScanSheet({
  isOpen,
  permissions,
  onClose,
  onOpenPermissions,
  onSubmitScan,
}: ScreenScanSheetProps) {
  const [clueText, setClueText] = useState('');
  const [capturedImage, setCapturedImage] = useState<{
    base64: string;
    mimeType: string;
    previewDataUrl: string;
  } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const platformInfo = getRuntimePlatformInfo();
  const isScanAllowed =
    permissions.screenScan !== 'denied' &&
    permissions.screenScan !== 'blocked';

  if (!isOpen) return null;

  const handleCaptureScreen = async () => {
    if (!isScanAllowed) {
      setScanError(
        'Activez l’autorisation « Capture & lecture d’écran à la demande » pour capturer votre écran.'
      );
      return;
    }
    setScanError(null);
    setIsCapturing(true);
    try {
      const frame = await captureSingleScreenFrame();
      setCapturedImage(frame);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message === 'SCREEN_CAPTURE_UNSUPPORTED'
          ? 'La capture d’écran directe n’est pas disponible sur ce navigateur. Joignez une image ou testez avec un écran simulé.'
          : 'Capture annulée ou refusée par le navigateur.';
      setScanError(msg);
    } finally {
      setIsCapturing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanError(null);
    try {
      const loaded = await readImageFileAsBase64(file);
      setCapturedImage(loaded);
    } catch {
      setScanError('Impossible de lire cette image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSimulateScreen = (preset: (typeof SIMULATED_SCREENS)[number]) => {
    if (!isScanAllowed) {
      setScanError(
        'Activez l’autorisation « Capture & lecture d’écran à la demande » pour utiliser le scan.'
      );
      return;
    }
    setScanError(null);
    const sim = createSimulatedScreenCapture(preset);
    setCapturedImage(sim);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanClue = clueText.trim();
    if (!cleanClue && !capturedImage) {
      setScanError('Posez une question ou joignez/simulez une capture d’écran.');
      return;
    }
    onSubmitScan({
      prompt: cleanClue,
      hasUserQuestion: Boolean(cleanClue),
      imageBase64: capturedImage?.base64,
      imageMimeType: capturedImage?.mimeType,
      previewDataUrl: capturedImage?.previewDataUrl,
    });
    setClueText('');
    setCapturedImage(null);
    setScanError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scanner l’écran ou analyser une image"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white dark:bg-[#131720] border-t sm:border border-[#E4E7EC] dark:border-[#232938] rounded-t-3xl sm:rounded-2xl max-h-[88vh] flex flex-col shadow-xl animate-card-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-3 pb-3 px-5 border-b border-[#F1F3F5] dark:border-[#202634]">
          <div className="w-10 h-1.5 bg-[#D1D5DB] dark:bg-[#374151] rounded-full mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ScanSearch className="w-5 h-5 text-[var(--accent-text)]" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
                Scanner l’écran · Analyser
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white -mr-2 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
          <div className="flex items-start gap-2.5 bg-[#F7F8FA] dark:bg-[#1B202C] rounded-xl p-3 text-xs text-[#5B6472] dark:text-[#9CA3AF]">
            <ShieldCheck
              className="w-4 h-4 text-[#15803D] dark:text-[#4ADE80] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{SCREEN_SCAN_PRIVACY_TEXT}</span>
          </div>

          {!isScanAllowed && (
            <div className="bg-[#FFFBEB] dark:bg-[#422006]/40 border border-[#FDE68A] dark:border-[#92400E] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#92400E] dark:text-[#FDE68A]">
              <span>
                L’autorisation « Capture & lecture d’écran à la demande » est refusée.
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPermissions();
                }}
                className="font-semibold text-[var(--accent-text)] underline cursor-pointer"
              >
                Autoriser
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF]">
              Capture ou image (optionnelle)
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {platformInfo.supportsDisplayCapture && (
                <button
                  type="button"
                  disabled={isCapturing || !isScanAllowed}
                  onClick={() => void handleCaptureScreen()}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--accent-soft)] hover:opacity-90 disabled:opacity-50 text-[var(--accent-text)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  <span>{isCapturing ? 'Capture…' : 'Capturer l’écran'}</span>
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF]" aria-hidden="true" />
                <span>Joindre une capture</span>
              </button>
            </div>

            <div className="pt-1">
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mb-1.5 inline-flex items-center gap-1.5">
                <MonitorSmartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ou simuler un écran de test :</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SIMULATED_SCREENS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSimulateScreen(preset)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#F7F8FA] dark:bg-[#1B202C] hover:bg-[#EDEFF3] dark:hover:bg-[#232938] border border-[#E4E7EC] dark:border-[#2A3142] text-xs font-medium text-[#111827] dark:text-[#E5E7EB] whitespace-nowrap cursor-pointer"
                  >
                    {preset.buttonLabel}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {capturedImage && (
            <div className="relative rounded-xl overflow-hidden border border-[#E4E7EC] dark:border-[#2A3142] bg-[#0F172A]">
              <img
                src={capturedImage.previewDataUrl}
                alt="Aperçu de la capture d'écran"
                className="w-full max-h-44 object-contain"
              />
              <button
                type="button"
                onClick={() => setCapturedImage(null)}
                aria-label="Retirer la capture"
                className="absolute top-2 right-2 min-h-[36px] min-w-[36px] rounded-lg bg-black/70 text-white flex items-center justify-center hover:bg-black cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          <div>
            <label
              htmlFor="scan-clue-input"
              className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1"
            >
              Votre question sur l’image (optionnel)
            </label>
            <textarea
              id="scan-clue-input"
              rows={3}
              value={clueText}
              onChange={(e) => setClueText(e.target.value)}
              placeholder="Laissez vide pour une lecture neutre, ou demandez : « Traduis ça », « Quel est le bug ? », « C’est quel acteur ? »…"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D1D5DB] dark:border-[#2A3142] bg-[#F9FAFB] dark:bg-[#1B202C] text-[15px] text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[var(--accent)] focus:bg-white dark:focus:bg-[#131720] resize-none"
            />
          </div>

          {scanError && (
            <p className="text-xs font-medium text-[#DC2626] dark:text-[#F87171]">
              {scanError}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              className="flex-1 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ScanSearch className="w-4 h-4" aria-hidden="true" />
              <span>{clueText.trim() ? 'Répondre à ma question' : 'Analyser l’écran'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-sm font-medium cursor-pointer"
            >
              Annuler
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

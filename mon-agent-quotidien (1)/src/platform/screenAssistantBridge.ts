interface NativeScreenAssistantPlugin {
  isAvailable?: () => Promise<{ available?: boolean; canDrawOverlays?: boolean }>;
  checkPermissions?: () => Promise<{ screenCapture?: string; overlay?: string }>;
  requestPermissions?: () => Promise<{ screenCapture?: string; overlay?: string }>;
  captureScreen?: () => Promise<{
    base64?: string;
    mimeType?: string;
    extractedText?: string;
  }>;
  explainScreen?: () => Promise<{
    summary?: string;
    extractedText?: string;
  }>;
}

interface AdrienAndroidScreenBridge {
  canDrawOverlays?: () => boolean;
  isOverlayServiceRunning?: () => boolean;
  captureScreenSnapshot?: () => string;
}

interface WindowWithScreenPlugins extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      ScreenAssistant?: NativeScreenAssistantPlugin;
      MediaProjection?: NativeScreenAssistantPlugin;
    };
  };
  AdrienAndroid?: AdrienAndroidScreenBridge;
}

export interface ScreenAssistantAvailability {
  isNativeAndroid: boolean;
  hasNativeScreenPlugin: boolean;
  canDrawOverlays: boolean;
  fallbackNotice: string;
}

export interface ScreenAssistantCaptureResult {
  mode: 'native' | 'web_fallback';
  imageBase64?: string;
  imageMimeType?: string;
  previewDataUrl?: string;
  extractedText?: string;
  notice: string;
}

const WEB_FALLBACK_NOTICE =
  'Aperçu navigateur / AI Studio : la capture système réelle (MediaProjection et superposition Android) sera active automatiquement après compilation APK.';

function getNativeScreenPlugin(): NativeScreenAssistantPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as WindowWithScreenPlugins;
  return (
    win.Capacitor?.Plugins?.ScreenAssistant ??
    win.Capacitor?.Plugins?.MediaProjection ??
    null
  );
}

export const screenAssistantBridge = {
  getAvailability(): ScreenAssistantAvailability {
    if (typeof window === 'undefined') {
      return {
        isNativeAndroid: false,
        hasNativeScreenPlugin: false,
        canDrawOverlays: false,
        fallbackNotice: WEB_FALLBACK_NOTICE,
      };
    }

    const win = window as unknown as WindowWithScreenPlugins;
    const plugin = getNativeScreenPlugin();
    const isNativeAndroid = Boolean(
      win.Capacitor?.isNativePlatform?.() || win.AdrienAndroid
    );
    const canDrawOverlays =
      typeof win.AdrienAndroid?.canDrawOverlays === 'function'
        ? Boolean(win.AdrienAndroid.canDrawOverlays())
        : !isNativeAndroid;

    return {
      isNativeAndroid,
      hasNativeScreenPlugin: Boolean(
        plugin || typeof win.AdrienAndroid?.captureScreenSnapshot === 'function'
      ),
      canDrawOverlays,
      fallbackNotice: WEB_FALLBACK_NOTICE,
    };
  },

  async captureOrExplainScreen(
    signal?: AbortSignal
  ): Promise<ScreenAssistantCaptureResult> {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    if (typeof window === 'undefined') {
      return {
        mode: 'web_fallback',
        notice: WEB_FALLBACK_NOTICE,
      };
    }

    const win = window as unknown as WindowWithScreenPlugins;
    const plugin = getNativeScreenPlugin();

    if (plugin) {
      try {
        if (typeof plugin.checkPermissions === 'function') {
          const perm = await plugin.checkPermissions();
          if (
            perm?.screenCapture !== 'granted' &&
            typeof plugin.requestPermissions === 'function'
          ) {
            const req = await plugin.requestPermissions();
            if (req?.screenCapture === 'denied') {
              return {
                mode: 'web_fallback',
                notice:
                  'Autorisation de capture d’écran refusée dans Android. Activez « Capture & lecture d’écran à la demande » ou saisissez un indice.',
              };
            }
          }
        }

        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        if (typeof plugin.captureScreen === 'function') {
          const res = await plugin.captureScreen();
          if (res?.base64) {
            const mime = res.mimeType || 'image/jpeg';
            return {
              mode: 'native',
              imageBase64: res.base64,
              imageMimeType: mime,
              previewDataUrl: `data:${mime};base64,${res.base64}`,
              extractedText: res.extractedText,
              notice: 'Capture système Android prête pour analyse.',
            };
          }
        }

        if (typeof plugin.explainScreen === 'function') {
          const res = await plugin.explainScreen();
          return {
            mode: 'native',
            extractedText: res.extractedText || res.summary,
            notice: res.summary || 'Contenu de l’écran lu via le service natif.',
          };
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw err;
        }
        return {
          mode: 'web_fallback',
          notice: WEB_FALLBACK_NOTICE,
        };
      }
    }

    if (typeof win.AdrienAndroid?.captureScreenSnapshot === 'function') {
      try {
        const raw = win.AdrienAndroid.captureScreenSnapshot();
        if (raw) {
          return {
            mode: 'native',
            imageBase64: raw,
            imageMimeType: 'image/jpeg',
            previewDataUrl: `data:image/jpeg;base64,${raw}`,
            notice: 'Capture système Android prête pour analyse.',
          };
        }
      } catch {
        return {
          mode: 'web_fallback',
          notice: WEB_FALLBACK_NOTICE,
        };
      }
    }

    return {
      mode: 'web_fallback',
      notice: WEB_FALLBACK_NOTICE,
    };
  },
};

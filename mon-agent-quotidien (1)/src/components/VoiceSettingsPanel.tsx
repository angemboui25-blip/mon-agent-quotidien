import { RotateCcw, Square, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { VoiceConfig } from '../types.ts';
import { DEFAULT_VOICE_CONFIG } from '../utils/storage.ts';
import {
  getVoicesSnapshot,
  isSpeechSynthesisSupported,
  partitionVoices,
  speakWithVoiceConfig,
  stopSpeechSynthesis,
  subscribeToVoicesChanged,
} from '../utils/voiceSynthesis.ts';

interface VoiceSettingsPanelProps {
  voiceConfig: VoiceConfig;
  serverTtsAvailable?: boolean;
  onChangeVoiceConfig: (next: VoiceConfig) => void;
  onNotify?: (message: string) => void;
}

export function VoiceSettingsPanel({
  voiceConfig,
  serverTtsAvailable = false,
  onChangeVoiceConfig,
  onNotify,
}: VoiceSettingsPanelProps) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    getVoicesSnapshot()
  );
  const [isTesting, setIsTesting] = useState(false);

  const supported = isSpeechSynthesisSupported();

  useEffect(() => {
    setVoices(getVoicesSnapshot());
    const unsubscribe = subscribeToVoicesChanged(() => {
      setVoices(getVoicesSnapshot());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const { frenchVoices, fallbackVoices } = partitionVoices(voices);
  const hasFrenchVoices = frenchVoices.length > 0;

  const selectedValue =
    voiceConfig.voiceURI &&
    voices.some((v) => v.voiceURI === voiceConfig.voiceURI)
      ? voiceConfig.voiceURI
      : '';

  const canSpeak = supported || Boolean(voiceConfig.preferServerTts && serverTtsAvailable);

  const handleTestVoice = () => {
    if (!canSpeak) {
      onNotify?.('Synthèse vocale non disponible sur cet appareil');
      return;
    }
    if (isTesting) {
      stopSpeechSynthesis();
      setIsTesting(false);
      return;
    }

    const started = speakWithVoiceConfig(
      'Bonjour, je suis Adrien. Voici la voix locale enregistrée pour mes réponses.',
      voiceConfig,
      {
        onStart: () => setIsTesting(true),
        onEnd: () => setIsTesting(false),
        onError: () => {
          setIsTesting(false);
          onNotify?.('Impossible de lire le test vocal sur ce navigateur');
        },
      }
    );
    if (!started) {
      setIsTesting(false);
    }
  };

  const handleReset = () => {
    stopSpeechSynthesis();
    setIsTesting(false);
    onChangeVoiceConfig(DEFAULT_VOICE_CONFIG);
    onNotify?.('Réglages vocaux réinitialisés');
  };

  return (
    <div className="mt-4 pt-4 border-t border-[#F1F3F5] dark:border-[#202634] space-y-4 animate-card-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
            Voix locale d’Adrien
          </p>
          <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] mt-0.5">
            {!supported
              ? 'Synthèse vocale locale indisponible sur cet appareil.'
              : hasFrenchVoices
                ? `${frenchVoices.length} voix française${frenchVoices.length > 1 ? 's' : ''} détectée${frenchVoices.length > 1 ? 's' : ''} · Lecture 100 % locale`
                : 'Aucune voix française détectée — repli sur la voix système'}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={voiceConfig.autoSpeak}
          onClick={() =>
            onChangeVoiceConfig({
              ...voiceConfig,
              autoSpeak: !voiceConfig.autoSpeak,
            })
          }
          className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
            voiceConfig.autoSpeak
              ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
              : 'bg-[#F3F4F6] dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#111827] dark:text-[#F3F4F6]'
          }`}
        >
          <span>{voiceConfig.autoSpeak ? 'Lecture auto active' : 'Lecture auto coupée'}</span>
          <span
            aria-hidden="true"
            className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${
              voiceConfig.autoSpeak
                ? 'bg-white/30 justify-end'
                : 'bg-[#CBD5E1] dark:bg-[#374151] justify-start'
            }`}
          >
            <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
          </span>
        </button>
      </div>

      {/* Optional Server TTS Toggle (silent fallback to local voice) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-[#E4E7EC]/70 dark:border-[#2A3142]/70 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]">
            Voix serveur optionnelle
          </p>
          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA3AF] mt-0.5">
            {serverTtsAvailable
              ? 'Active via le serveur si activée · Repli automatique vers la voix locale.'
              : 'Non activée sur ce serveur · Repli silencieux sur la voix locale.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(voiceConfig.preferServerTts && serverTtsAvailable)}
          onClick={() => {
            if (!serverTtsAvailable) {
              onNotify?.('Voix serveur non activée : la voix locale reste utilisée.');
              return;
            }
            const nextVal = !voiceConfig.preferServerTts;
            onChangeVoiceConfig({
              ...voiceConfig,
              preferServerTts: nextVal,
            });
            onNotify?.(
              nextVal
                ? 'Voix serveur activée (avec repli local)'
                : 'Voix locale sélectionnée'
            );
          }}
          className={`min-h-[36px] px-3 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
            voiceConfig.preferServerTts && serverTtsAvailable
              ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
              : 'bg-[#F3F4F6] dark:bg-[#1B202C] border-[#E4E7EC] dark:border-[#2A3142] text-[#5B6472] dark:text-[#9CA3AF]'
          }`}
        >
          <span>
            {!serverTtsAvailable
              ? 'Indisponible'
              : voiceConfig.preferServerTts
                ? 'Activée'
                : 'Désactivée'}
          </span>
        </button>
      </div>

      {/* French-first Voice Selector */}
      <div>
        <label
          htmlFor="adrien-voice-select"
          className="block text-xs font-medium text-[#111827] dark:text-[#F3F4F6] mb-1.5"
        >
          Voix du téléphone
        </label>
        <select
          id="adrien-voice-select"
          disabled={!supported}
          value={selectedValue}
          onChange={(e) =>
            onChangeVoiceConfig({
              ...voiceConfig,
              voiceURI: e.target.value,
            })
          }
          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D1D5DB] dark:border-[#2A3142] bg-[#F9FAFB] dark:bg-[#1B202C] text-sm text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[var(--accent)] disabled:opacity-50"
        >
          <option value="">
            {hasFrenchVoices
              ? 'Voix française automatique'
              : 'Voix système par défaut (repli)'}
          </option>

          {hasFrenchVoices && (
            <optgroup label="Voix françaises (fr-*)">
              {frenchVoices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name} ({voice.lang})
                  {voice.localService ? ' · Locale' : ''}
                </option>
              ))}
            </optgroup>
          )}

          {!hasFrenchVoices && fallbackVoices.length > 0 && (
            <optgroup label="Voix système disponibles (repli)">
              {fallbackVoices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name} ({voice.lang})
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>

      {/* Rate & Pitch Sliders (0.7 to 1.3) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="voice-rate-slider"
              className="text-xs font-medium text-[#111827] dark:text-[#F3F4F6]"
            >
              Vitesse
            </label>
            <span className="text-xs font-semibold text-[var(--accent-text)] tabular-nums">
              {voiceConfig.rate.toFixed(2)}×
            </span>
          </div>
          <input
            id="voice-rate-slider"
            type="range"
            min={0.7}
            max={1.3}
            step={0.05}
            disabled={!supported}
            value={voiceConfig.rate}
            onChange={(e) =>
              onChangeVoiceConfig({
                ...voiceConfig,
                rate: Number(e.target.value),
              })
            }
            className="w-full accent-[var(--accent)] cursor-pointer disabled:opacity-45"
          />
          <div className="flex justify-between text-[11px] text-[#5B6472] dark:text-[#9CA3AF] mt-1 tabular-nums">
            <span>Posée (0.70)</span>
            <span>Normale (1.00)</span>
            <span>Rapide (1.30)</span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="voice-pitch-slider"
              className="text-xs font-medium text-[#111827] dark:text-[#F3F4F6]"
            >
              Hauteur / timbre
            </label>
            <span className="text-xs font-semibold text-[var(--accent-text)] tabular-nums">
              {voiceConfig.pitch.toFixed(2)}
            </span>
          </div>
          <input
            id="voice-pitch-slider"
            type="range"
            min={0.7}
            max={1.3}
            step={0.05}
            disabled={!supported}
            value={voiceConfig.pitch}
            onChange={(e) =>
              onChangeVoiceConfig({
                ...voiceConfig,
                pitch: Number(e.target.value),
              })
            }
            className="w-full accent-[var(--accent)] cursor-pointer disabled:opacity-45"
          />
          <div className="flex justify-between text-[11px] text-[#5B6472] dark:text-[#9CA3AF] mt-1 tabular-nums">
            <span>Grave (0.70)</span>
            <span>Neutre (1.00)</span>
            <span>Clair (1.30)</span>
          </div>
        </div>
      </div>

      {/* Test Voice & Reset Row */}
      <div className="pt-2 border-t border-[#F1F3F5] dark:border-[#202634] flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          disabled={!canSpeak}
          onClick={handleTestVoice}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
        >
          {isTesting ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Arrêter le test</span>
            </>
          ) : (
            <>
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>Tester la voix</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleReset}
          className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Réinitialiser</span>
        </button>
      </div>
    </div>
  );
}

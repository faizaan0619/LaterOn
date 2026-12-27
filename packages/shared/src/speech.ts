import type {
  SpeechCapability,
  SpeechEngineMode,
  SpeechError,
  SpeechProviderType,
  SpeechRecognitionProvider,
  SpeechSessionState,
  SpeechTranscriptResult,
  SupportedLanguage,
} from './types.js';

export interface OfflineSpeechModelSpec {
  id: string;
  language: SupportedLanguage;
  displayName: string;
  engine: 'whisper-tiny' | 'whisper-base' | 'sherpa-onnx' | 'vosk';
  sizeMb: number;
  status: 'not-downloaded' | 'downloading' | 'ready' | 'unavailable';
  description: string;
}

/**
 * Honest registry of downloadable offline model blueprints.
 * None are pre-bundled; mobile development builds can wire these to sherpa-onnx or whisper.rn.
 */
export const OFFLINE_MODEL_SPECS: ReadonlyArray<OfflineSpeechModelSpec> = [
  {
    id: 'whisper-base-en',
    language: 'en',
    displayName: 'English (Offline Model Pack)',
    engine: 'whisper-base',
    sizeMb: 142,
    status: 'not-downloaded',
    description: 'Compact on-device Whisper base model for high-accuracy offline English dictation.',
  },
  {
    id: 'whisper-base-hi',
    language: 'hi',
    displayName: 'Hindi (Offline Model Pack)',
    engine: 'whisper-base',
    sizeMb: 145,
    status: 'not-downloaded',
    description: 'Multilingual on-device model supporting Hindi speech recognition offline.',
  },
  {
    id: 'whisper-base-ur',
    language: 'ur',
    displayName: 'Urdu (Offline Model Pack)',
    engine: 'whisper-base',
    sizeMb: 145,
    status: 'not-downloaded',
    description: 'Multilingual on-device model supporting Urdu speech recognition offline.',
  },
  {
    id: 'whisper-base-hinglish',
    language: 'hinglish',
    displayName: 'Hinglish Mixed (Offline Model Pack)',
    engine: 'whisper-base',
    sizeMb: 145,
    status: 'not-downloaded',
    description: 'Handles code-switched Hindi + English sentences locally without uploading audio.',
  },
];

export interface ActiveSpeechSession {
  provider: SpeechRecognitionProvider;
  mode: SpeechEngineMode;
  providerType: SpeechProviderType;
}

/**
 * Pluggable speech-recognition orchestrator.
 * Priority order:
 *  1. Native on-device speech recognition (where supported & offline-capable)
 *  2. Downloadable offline speech model (when downloaded locally)
 *  3. Optional online / cloud fallback (clearly labeled as "online")
 *
 * Never falsely claims offline support when the active provider is online or unavailable.
 */
export class SpeechRecognitionOrchestrator {
  private providers: SpeechRecognitionProvider[] = [];
  private activeProvider: SpeechRecognitionProvider | null = null;

  constructor(providers: SpeechRecognitionProvider[] = []) {
    this.providers = [...providers];
  }

  registerProvider(provider: SpeechRecognitionProvider): void {
    this.providers = this.providers.filter((p) => p.id !== provider.id);
    this.providers.push(provider);
    this.sortProviders();
  }

  private sortProviders(): void {
    const order: Record<SpeechProviderType, number> = {
      'native-on-device': 0,
      'downloadable-offline-model': 1,
      'cloud-fallback': 2,
    };
    this.providers.sort((a, b) => order[a.providerType] - order[b.providerType]);
  }

  async getAllCapabilities(
    languages: SupportedLanguage[]
  ): Promise<Record<SupportedLanguage, SpeechCapability[]>> {
    this.sortProviders();
    const map = {} as Record<SupportedLanguage, SpeechCapability[]>;
    for (const lang of languages) {
      map[lang] = [];
    }
    for (const provider of this.providers) {
      const caps = await provider.getCapabilities(languages);
      for (const cap of caps) {
        if (!map[cap.language]) map[cap.language] = [];
        map[cap.language].push(cap);
      }
    }
    return map;
  }

  /**
   * Choose the best provider for a language and offline preference.
   */
  async selectBestProvider(
    language: SupportedLanguage | 'auto',
    preferOffline: boolean
  ): Promise<ActiveSpeechSession | null> {
    this.sortProviders();
    const probeLangs: SupportedLanguage[] = language === 'auto' ? ['en', 'hi', 'ur', 'hinglish', 'ks'] : [language];

    // First pass: offline-capable provider
    if (preferOffline) {
      for (const provider of this.providers) {
        const caps = await provider.getCapabilities(probeLangs);
        const offlineReady = caps.some((c) => c.available && c.supportsOffline && c.mode === 'offline');
        if (offlineReady) {
          return {
            provider,
            mode: 'offline',
            providerType: provider.providerType,
          };
        }
      }
    }

    // Second pass: any available provider (explicitly marked with its real mode)
    for (const provider of this.providers) {
      const caps = await provider.getCapabilities(probeLangs);
      const anyReady = caps.find((c) => c.available && c.mode !== 'unavailable');
      if (anyReady) {
        return {
          provider,
          mode: anyReady.mode,
          providerType: provider.providerType,
        };
      }
    }

    return null;
  }

  async start(options: {
    language: SupportedLanguage | 'auto';
    preferOffline: boolean;
    onResult: (result: SpeechTranscriptResult) => void;
    onError: (error: SpeechError) => void;
    onStateChange?: (state: SpeechSessionState) => void;
  }): Promise<ActiveSpeechSession | null> {
    const selected = await this.selectBestProvider(options.language, options.preferOffline);
    if (!selected) {
      options.onError({
        code: 'not-supported',
        message: 'No speech recognition engine is available on this device/browser. You can still type your reminder manually.',
        recoverable: true,
      });
      options.onStateChange?.('error');
      return null;
    }

    this.activeProvider = selected.provider;
    await selected.provider.startListening(options);
    return selected;
  }

  async stop(): Promise<void> {
    if (this.activeProvider) {
      await this.activeProvider.stopListening();
      this.activeProvider = null;
    }
  }

  abort(): void {
    if (this.activeProvider) {
      this.activeProvider.abort();
      this.activeProvider = null;
    }
  }
}

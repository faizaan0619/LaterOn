import type {
  SpeechCapability,
  SpeechError,
  SpeechRecognitionProvider,
  SpeechSessionState,
  SpeechTranscriptResult,
  SupportedLanguage,
} from '@lateron/shared';
import { getLanguageMetadata } from '@lateron/shared';

/**
 * Pluggable native on-device speech recognition adapter for Expo Development Builds.
 *
 * Wire to a native module such as:
 *   - `expo-speech-recognition` (uses Apple SFSpeechRecognizer & Android SpeechRecognizer on-device)
 *   - `whisper.rn` / `sherpa-onnx` for downloadable offline multilingual model packs
 *
 * This module honestly reports `unavailable` when running inside Expo Go or without
 * a compiled native speech module — never pretending speech works when it does not.
 */
export interface NativeSpeechBridge {
  isAvailable(): Promise<boolean>;
  supportsOfflineForLocale(bcp47: string): Promise<boolean>;
  start(options: {
    locale: string;
    requiresOnDeviceRecognition: boolean;
    onTranscript: (text: string, isFinal: boolean, confidence: number | null) => void;
    onError: (message: string, code: string) => void;
    onStateChange: (state: SpeechSessionState) => void;
  }): Promise<void>;
  stop(): Promise<void>;
  abort(): void;
}

export class NativeOnDeviceSpeechProvider implements SpeechRecognitionProvider {
  readonly id = 'native-on-device-speech';
  readonly name = 'Native On-Device Speech Recognizer';
  readonly providerType = 'native-on-device' as const;

  constructor(private readonly bridge: NativeSpeechBridge | null) {}

  async getCapabilities(languages: SupportedLanguage[]): Promise<SpeechCapability[]> {
    if (!this.bridge) {
      return languages.map((lang) => ({
        language: lang,
        available: false,
        supportsOffline: false,
        providerType: this.providerType,
        mode: 'unavailable',
        reason:
          'Install an Expo development build with native speech recognition (e.g., expo-speech-recognition or whisper.rn) to enable on-device dictation.',
      }));
    }

    const available = await this.bridge.isAvailable();
    const caps: SpeechCapability[] = [];
    for (const lang of languages) {
      const meta = getLanguageMetadata(lang);
      const offline = available ? await this.bridge.supportsOfflineForLocale(meta.bcp47) : false;
      caps.push({
        language: lang,
        available,
        supportsOffline: offline,
        providerType: this.providerType,
        mode: !available ? 'unavailable' : offline ? 'offline' : 'online',
        reason: meta.offlineSupportNote,
      });
    }
    return caps;
  }

  async startListening(options: {
    language: SupportedLanguage | 'auto';
    preferOffline: boolean;
    onResult: (result: SpeechTranscriptResult) => void;
    onError: (error: SpeechError) => void;
    onStateChange?: (state: SpeechSessionState) => void;
  }): Promise<void> {
    if (!this.bridge) {
      options.onError({
        code: 'not-supported',
        message: 'Native speech recognition module is not linked in this build. Use manual entry or build with expo-dev-client.',
        recoverable: true,
      });
      options.onStateChange?.('error');
      return;
    }

    const locale = options.language === 'auto' ? 'en-US' : getLanguageMetadata(options.language).bcp47;
    const offline = await this.bridge.supportsOfflineForLocale(locale);

    await this.bridge.start({
      locale,
      requiresOnDeviceRecognition: options.preferOffline && offline,
      onTranscript: (transcript, isFinal, confidence) => {
        options.onResult({
          transcript,
          isFinal,
          confidence,
          detectedLocale: locale,
          providerType: this.providerType,
          mode: offline ? 'offline' : 'online',
        });
      },
      onError: (message, code) => {
        options.onError({
          code: code === 'permission-denied' ? 'permission-denied' : 'unknown',
          message,
          recoverable: true,
        });
      },
      onStateChange: (st) => options.onStateChange?.(st),
    });
  }

  async stopListening(): Promise<void> {
    await this.bridge?.stop();
  }

  abort(): void {
    this.bridge?.abort();
  }
}

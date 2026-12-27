'use client';

import type {
  SpeechCapability,
  SpeechError,
  SpeechRecognitionProvider,
  SpeechSessionState,
  SpeechTranscriptResult,
  SupportedLanguage,
} from '@lateron/shared';
import { getLanguageMetadata } from '@lateron/shared';

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    length: number;
    [index: number]: { transcript: string; confidence: number };
  }>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w['SpeechRecognition'] ?? w['webkitSpeechRecognition'] ?? null) as SpeechRecognitionCtor | null;
}

export function isWebSpeechSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

/**
 * Browser Web Speech API provider implementing SpeechRecognitionProvider.
 *
 * Honesty note: Standard browser Web Speech API in Chrome/Edge/Safari typically routes audio
 * through vendor cloud services and is NOT guaranteed offline. We explicitly report
 * `supportsOffline: false` and `mode: 'online'` so users always see accurate status.
 * (NLP parsing of the resulting text still runs 100% locally/offline.)
 */
export class WebSpeechRecognitionProvider implements SpeechRecognitionProvider {
  readonly id = 'web-speech-api';
  readonly name = 'Browser Web Speech API';
  readonly providerType = 'cloud-fallback' as const;

  private recognition: BrowserSpeechRecognition | null = null;
  private isListening = false;

  async getCapabilities(languages: SupportedLanguage[]): Promise<SpeechCapability[]> {
    const supported = isWebSpeechSupported();
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

    return languages.map((lang) => {
      if (!supported) {
        return {
          language: lang,
          available: false,
          supportsOffline: false,
          providerType: this.providerType,
          mode: 'unavailable',
          reason:
            'This browser does not expose the Web Speech API. Use Chrome, Edge, or Safari, or type your reminder directly.',
        };
      }
      if (!isOnline) {
        return {
          language: lang,
          available: false,
          supportsOffline: false,
          providerType: this.providerType,
          mode: 'unavailable',
          reason:
            'Browser speech recognition generally requires an internet connection. Offline voice packs are planned for native mobile builds.',
        };
      }
      if (lang === 'ks') {
        return {
          language: lang,
          available: true,
          supportsOffline: false,
          providerType: this.providerType,
          mode: 'online',
          reason:
            'Browsers do not natively offer Kashmiri (ks-IN) dictation. Using closest fallback locale (ur-IN / hi-IN); romanized Kashmiri NLP runs offline.',
        };
      }
      return {
        language: lang,
        available: true,
        supportsOffline: false,
        providerType: this.providerType,
        mode: 'online',
        reason: 'Processed via your browser’s speech recognition service (requires connectivity). Raw audio is not stored by LaterOn.',
      };
    });
  }

  async startListening(options: {
    language: SupportedLanguage | 'auto';
    preferOffline: boolean;
    onResult: (result: SpeechTranscriptResult) => void;
    onError: (error: SpeechError) => void;
    onStateChange?: (state: SpeechSessionState) => void;
  }): Promise<void> {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.onError({
        code: 'not-supported',
        message: 'Speech recognition is not supported in this browser. Try Chrome, Edge, or type manually.',
        recoverable: true,
      });
      options.onStateChange?.('error');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      options.onError({
        code: 'offline-unavailable',
        message:
          'You are currently offline. Browser voice recognition requires internet access — type your reminder instead (NLP parsing still works 100% offline!).',
        recoverable: true,
      });
      options.onStateChange?.('error');
      return;
    }

    // Request mic permission cleanly first so we get crisp error feedback.
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // Immediately release tracks — Web Speech manages its own mic stream; never retain audio.
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        options.onError({
          code: 'permission-denied',
          message: 'Microphone permission was denied. Enable microphone access in your browser settings or type your reminder manually.',
          recoverable: true,
        });
        options.onStateChange?.('error');
        return;
      }
    }

    this.abort();

    const recognition = new Ctor();
    this.recognition = recognition;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    if (options.language === 'auto') {
      recognition.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';
    } else if (options.language === 'ks') {
      recognition.lang = 'ur-IN';
    } else if (options.language === 'hinglish') {
      recognition.lang = 'en-IN';
    } else {
      recognition.lang = getLanguageMetadata(options.language).bcp47;
    }

    let finalTranscript = '';

    recognition.onstart = () => {
      this.isListening = true;
      options.onStateChange?.('recording');
    };

    recognition.onresult = (event: BrowserSpeechRecognitionEvent) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (!res || !res[0]) continue;
        const text = res[0].transcript;
        if (res.isFinal) {
          finalTranscript += text;
          options.onResult({
            transcript: finalTranscript.trim(),
            isFinal: true,
            confidence: res[0].confidence ?? null,
            detectedLocale: recognition.lang,
            providerType: this.providerType,
            mode: 'online',
          });
        } else {
          interim += text;
        }
      }
      if (interim.trim()) {
        options.onResult({
          transcript: `${finalTranscript} ${interim}`.trim(),
          isFinal: false,
          confidence: null,
          detectedLocale: recognition.lang,
          providerType: this.providerType,
          mode: 'online',
        });
      }
    };

    recognition.onerror = (event: BrowserSpeechRecognitionErrorEvent) => {
      this.isListening = false;
      const errMap: Record<string, SpeechError> = {
        'not-allowed': {
          code: 'permission-denied',
          message: 'Microphone access is blocked. Please allow microphone permission and try again.',
          recoverable: true,
        },
        'service-not-allowed': {
          code: 'permission-denied',
          message: 'Speech recognition service is disallowed in this browser context.',
          recoverable: true,
        },
        'no-speech': {
          code: 'no-speech',
          message: 'No speech detected. Tap the microphone and speak clearly.',
          recoverable: true,
        },
        'audio-capture': {
          code: 'audio-capture',
          message: 'No microphone was found or audio capture failed.',
          recoverable: true,
        },
        network: {
          code: 'network-error',
          message:
            typeof navigator !== 'undefined' && navigator.onLine
              ? 'Your browser could not reach its speech recognition service. This commonly happens in Brave, Vivaldi, or Chromium browsers that block Google Web Speech servers, or when a firewall/VPN blocks speech traffic. Try Google Chrome or Microsoft Edge, or type your reminder below.'
              : 'Speech recognition requires a network connection in this browser. Type your reminder below — NLP parsing still works 100% offline.',
          recoverable: true,
        },
        aborted: {
          code: 'aborted',
          message: 'Listening was cancelled.',
          recoverable: true,
        },
      };
      const mapped = errMap[event.error] ?? {
        code: 'unknown',
        message: event.message || `Speech recognition error (${event.error}).`,
        recoverable: true,
      };
      options.onError(mapped);
      if (event.error !== 'aborted') {
        options.onStateChange?.('error');
      }
    };

    recognition.onend = () => {
      this.isListening = false;
      this.recognition = null;
      options.onStateChange?.('idle');
    };

    options.onStateChange?.('listening');
    try {
      recognition.start();
    } catch {
      this.isListening = false;
      options.onError({
        code: 'unknown',
        message: 'Could not start speech recognition. Please try again.',
        recoverable: true,
      });
      options.onStateChange?.('error');
    }
  }

  async stopListening(): Promise<void> {
    if (this.recognition && this.isListening) {
      this.recognition.stop();
      this.isListening = false;
    }
  }

  abort(): void {
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // Ignore abort errors on closed recognizers
      }
      this.recognition = null;
      this.isListening = false;
    }
  }
}

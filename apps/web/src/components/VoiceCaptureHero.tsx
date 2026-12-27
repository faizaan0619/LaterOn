'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  QUICK_SCHEDULE_OPTIONS,
  SpeechRecognitionOrchestrator,
  formatRecurrenceRule,
  formatReminderTime,
  getLanguageMetadata,
  getSupportedLanguages,
  parseReminderInput,
  resolveQuickSchedule,
  type ParsedReminder,
  type ReminderPriority,
  type SpeechEngineMode,
  type SpeechSessionState,
  type SupportedLanguage,
} from '@lateron/shared';
import {
  AlertCircle,
  CalendarClock,
  Check,
  Clock,
  Globe,
  Mic,
  MicOff,
  Repeat,
  Send,
  Sparkles,
  Square,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useLaterOn } from './LaterOnProvider';
import { QuickScheduleModal } from './QuickScheduleModal';

const PRIORITY_STYLES: Record<ReminderPriority, { label: string; color: string }> = {
  none: { label: 'None', color: 'var(--text-muted)' },
  low: { label: 'Low', color: '#0EA5E9' },
  medium: { label: 'Medium', color: '#F59E0B' },
  high: { label: 'High', color: '#EF4444' },
};

export function VoiceCaptureHero({
  autoFocusVoice = false,
  onVoiceConsumed,
}: {
  autoFocusVoice?: boolean;
  onVoiceConsumed?: () => void;
}) {
  const {
    now,
    timezone,
    categories,
    preferredLanguage,
    setPreferredLanguage,
    preferOfflineSpeech,
    isOnline,
    createReminder,
    pushToast,
  } = useLaterOn();

  const [inputText, setInputText] = useState('');
  const [sourceType, setSourceType] = useState<'manual' | 'voice'>('manual');
  const [originalTranscription, setOriginalTranscription] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<SpeechSessionState>('idle');
  const [speechMode, setSpeechMode] = useState<SpeechEngineMode>('unavailable');
  const [speechReason, setSpeechReason] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);

  // User overrides on top of NLP interpretation
  const [overrideTitle, setOverrideTitle] = useState<string | null>(null);
  const [overrideScheduledAt, setOverrideScheduledAt] = useState<string | null | undefined>(undefined);
  const [overrideCategoryId, setOverrideCategoryId] = useState<string | null | undefined>(undefined);
  const [overridePriority, setOverridePriority] = useState<ReminderPriority | undefined>(undefined);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const orchestratorRef = useRef<SpeechRecognitionOrchestrator | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Initialize speech orchestrator lazily on client
  useEffect(() => {
    let active = true;
    const init = async () => {
      const { WebSpeechRecognitionProvider } = await import('@/lib/speech-web');
      const orch = new SpeechRecognitionOrchestrator([new WebSpeechRecognitionProvider()]);
      orchestratorRef.current = orch;
      const probeLang: SupportedLanguage = preferredLanguage === 'auto' ? 'en' : preferredLanguage;
      const caps = await orch.getAllCapabilities([probeLang]);
      if (!active) return;
      const cap = caps[probeLang]?.[0];
      if (cap) {
        setSpeechMode(cap.mode);
        setSpeechReason(cap.reason ?? null);
      } else {
        setSpeechMode('unavailable');
      }
    };
    void init();
    return () => {
      active = false;
      orchestratorRef.current?.abort();
    };
  }, [preferredLanguage, isOnline]);

  // Trigger voice capture when opened via deep link / shortcut (?capture=voice)
  useEffect(() => {
    if (autoFocusVoice && orchestratorRef.current) {
      onVoiceConsumed?.();
      void handleMicToggle();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocusVoice]);

  const parsed: ParsedReminder | null = useMemo(() => {
    if (!inputText.trim()) return null;
    return parseReminderInput(inputText, { now, timezone });
  }, [inputText, now, timezone]);

  const effectiveTitle = overrideTitle ?? parsed?.title ?? '';
  const effectiveScheduledAt =
    overrideScheduledAt !== undefined ? overrideScheduledAt : parsed?.scheduledAt ?? null;
  const effectiveCategoryId = useMemo(() => {
    if (overrideCategoryId !== undefined) return overrideCategoryId;
    if (!parsed?.suggestedCategoryName) return null;
    return (
      categories.find((c) => c.name.toLowerCase() === parsed.suggestedCategoryName?.toLowerCase())?.id ?? null
    );
  }, [overrideCategoryId, parsed?.suggestedCategoryName, categories]);
  const effectivePriority: ReminderPriority =
    overridePriority ?? parsed?.suggestedPriority ?? 'none';

  const resetDraft = () => {
    setInputText('');
    setSourceType('manual');
    setOriginalTranscription(null);
    setOverrideTitle(null);
    setOverrideScheduledAt(undefined);
    setOverrideCategoryId(undefined);
    setOverridePriority(undefined);
    setSpeechError(null);
    setSessionState('idle');
  };

  const handleMicToggle = async () => {
    const orch = orchestratorRef.current;
    if (!orch) return;

    if (sessionState === 'recording' || sessionState === 'listening') {
      setSessionState('processing');
      await orch.stop();
      window.setTimeout(() => {
        setSessionState((prev) => (prev === 'processing' ? (inputText.trim() ? 'preview' : 'idle') : prev));
      }, 350);
      return;
    }

    setSpeechError(null);
    setSourceType('voice');
    setOverrideTitle(null);
    setOverrideScheduledAt(undefined);
    setOverrideCategoryId(undefined);
    setOverridePriority(undefined);

    const session = await orch.start({
      language: preferredLanguage,
      preferOffline: preferOfflineSpeech,
      onStateChange: (st) => {
        setSessionState(st);
      },
      onResult: (result) => {
        setInputText(result.transcript);
        setSpeechMode(result.mode);
        if (result.isFinal) {
          setOriginalTranscription(result.transcript);
          setSessionState('preview');
        }
      },
      onError: (err) => {
        if (err.code === 'aborted') {
          setSessionState('idle');
          return;
        }
        setSpeechError(err.message);
        setSessionState('error');
      },
    });

    if (session) {
      setSpeechMode(session.mode);
    }
  };

  const handleQuickSchedule = (optionId: string) => {
    const opt = QUICK_SCHEDULE_OPTIONS.find((o) => o.id === optionId);
    if (!opt) return;
    if (opt.type === 'custom') {
      setCustomModalOpen(true);
      return;
    }
    const target = resolveQuickSchedule(opt, new Date(), timezone);
    if (target) {
      setOverrideScheduledAt(target.toISOString());
      if (!inputText.trim()) {
        inputRef.current?.focus();
      }
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const titleToSave = effectiveTitle.trim();
    if (!titleToSave || isSaving) return;

    setIsSaving(true);
    setSessionState('confirming');
    try {
      const { duplicateOf } = await createReminder({
        title: titleToSave,
        scheduledAt: effectiveScheduledAt,
        timezone,
        categoryId: effectiveCategoryId,
        priority: effectivePriority,
        recurrenceRule: parsed?.recurrenceRule ?? null,
        sourceType,
        originalTranscription: sourceType === 'voice' ? originalTranscription ?? inputText.trim() : null,
        detectedLanguage: parsed?.detectedLanguage ?? null,
      });

      if (!duplicateOf) {
        const whenLabel = effectiveScheduledAt
          ? formatReminderTime(effectiveScheduledAt, timezone, new Date())
          : 'Inbox';
        pushToast({
          message: `Saved "${titleToSave}" · ${whenLabel}`,
          variant: 'success',
        });
      }
      window.setTimeout(() => {
        resetDraft();
      }, 420);
    } finally {
      setIsSaving(false);
    }
  };

  const isListening = sessionState === 'listening' || sessionState === 'recording';
  const showReviewCard = Boolean(inputText.trim()) && sessionState !== 'confirming';
  const detectedLangMeta = parsed ? getLanguageMetadata(parsed.detectedLanguage) : null;
  const unresolvedAmbiguity = parsed?.ambiguity && overrideScheduledAt === undefined;

  return (
    <section
      className="rounded-3xl p-5 sm:p-7 transition-all"
      style={{
        backgroundColor: 'var(--surface)',
        border: '1px solid var(--border)',
        boxShadow: 'var(--shadow-md)',
      }}
    >
      {/* Top status bar: Honest Speech Engine mode + Language Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
        <div
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
          style={{
            backgroundColor:
              speechMode === 'offline'
                ? 'var(--success-soft)'
                : speechMode === 'online'
                  ? 'var(--primary-soft)'
                  : 'var(--surface-muted)',
            color:
              speechMode === 'offline'
                ? 'var(--success)'
                : speechMode === 'online'
                  ? 'var(--primary-text)'
                  : 'var(--text-secondary)',
          }}
          title={speechReason ?? undefined}
        >
          {speechMode === 'offline' ? (
            <WifiOff className="w-3.5 h-3.5" />
          ) : speechMode === 'online' ? (
            <Wifi className="w-3.5 h-3.5" />
          ) : (
            <MicOff className="w-3.5 h-3.5" />
          )}
          <span>
            {speechMode === 'offline'
              ? 'Voice: On-device offline'
              : speechMode === 'online'
                ? 'Voice: Online (Browser Speech)'
                : 'Voice unavailable — Type works offline'}
          </span>
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          <Globe className="w-3.5 h-3.5" />
          <select
            aria-label="Speech recognition language"
            value={preferredLanguage}
            onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage | 'auto')}
            className="bg-transparent rounded-lg px-2 py-1 text-xs font-medium cursor-pointer border"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <option value="auto">Auto-detect</option>
            {getSupportedLanguages().map((l) => (
              <option key={l.code} value={l.code}>
                {l.name} ({l.nativeName})
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Center Microphone Control */}
      <div className="flex flex-col items-center text-center mb-6">
        <div className="relative flex items-center justify-center mb-4">
          {isListening && (
            <>
              <span
                className="absolute w-20 h-20 rounded-full animate-pulse-ring"
                style={{ backgroundColor: 'var(--primary)', opacity: 0.28 }}
              />
              <span
                className="absolute w-20 h-20 rounded-full animate-pulse-ring-delayed"
                style={{ backgroundColor: 'var(--primary)', opacity: 0.22 }}
              />
            </>
          )}

          <button
            type="button"
            onClick={() => void handleMicToggle()}
            aria-label={isListening ? 'Stop recording' : 'Start voice reminder'}
            className="relative z-10 flex items-center justify-center w-20 h-20 rounded-full text-white transition-transform active:scale-95 hover:scale-[1.03] cursor-pointer"
            style={{
              background:
                sessionState === 'confirming'
                  ? 'var(--success)'
                  : isListening
                    ? 'linear-gradient(135deg, #EF4444 0%, #DC2626 100%)'
                    : 'linear-gradient(135deg, #5B7BFF 0%, #3F5CE6 100%)',
              boxShadow: isListening
                ? '0 10px 28px rgba(239, 68, 68, 0.4)'
                : '0 10px 28px rgba(79, 109, 245, 0.35)',
            }}
          >
            {sessionState === 'confirming' ? (
              <Check className="w-8 h-8" strokeWidth={2.5} />
            ) : isListening ? (
              <Square className="w-7 h-7 fill-white" />
            ) : (
              <Mic className="w-8 h-8" />
            )}
          </button>
        </div>

        {/* Recording Waveform / Status Label */}
        {isListening ? (
          <div className="flex flex-col items-center gap-1.5">
            <div className="flex items-center justify-center gap-1 h-5" aria-hidden="true">
              {[0, 0.15, 0.3, 0.1, 0.25, 0.05, 0.2].map((delay, i) => (
                <span
                  key={i}
                  className="w-1 rounded-full animate-wave-bar"
                  style={{
                    height: '100%',
                    backgroundColor: 'var(--primary)',
                    animationDelay: `${delay}s`,
                  }}
                />
              ))}
            </div>
            <p className="text-sm font-medium" style={{ color: 'var(--primary-text)' }}>
              {sessionState === 'listening' ? 'Starting microphone…' : 'Listening… Tap to finish'}
            </p>
          </div>
        ) : sessionState === 'processing' ? (
          <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
            Understanding your reminder…
          </p>
        ) : sessionState === 'confirming' ? (
          <p className="text-sm font-semibold" style={{ color: 'var(--success)' }}>
            Reminder saved!
          </p>
        ) : (
          <div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              What&apos;s on your mind?
            </h2>
            <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              Speak naturally in English, Hindi, Urdu, Hinglish, or Kashmiri — or type below.
            </p>
          </div>
        )}
      </div>

      {/* Speech Error Banner */}
      {speechError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm animate-fade-up"
          style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="flex-1 text-xs sm:text-sm">{speechError}</p>
          <button
            type="button"
            onClick={() => {
              setSpeechError(null);
              setSessionState('idle');
            }}
            aria-label="Dismiss error"
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Editable Speech / Text Capture Input */}
      <form onSubmit={handleSave} className="space-y-4">
        <div
          className="relative flex items-end gap-2 rounded-2xl px-4 py-3 transition-colors"
          style={{
            backgroundColor: 'var(--surface-muted)',
            border: '1px solid var(--border)',
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={inputText}
            onChange={(e) => {
              setInputText(e.target.value);
              if (sourceType !== 'voice') setSourceType('manual');
              setOverrideTitle(null);
              setOverrideScheduledAt(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSave();
              }
            }}
            placeholder='Try "Remind me to call Ahmad after 17 minutes" or "Kal subah 9 baje assignment submit karna hai"'
            dir={detectedLangMeta?.direction ?? 'ltr'}
            className="flex-1 resize-none bg-transparent text-sm sm:text-base outline-none placeholder:opacity-60 min-h-[28px] max-h-32"
            style={{ color: 'var(--text)' }}
          />
          {inputText && (
            <button
              type="button"
              onClick={resetDraft}
              aria-label="Clear input"
              className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="submit"
            disabled={!effectiveTitle.trim() || isSaving}
            aria-label="Save reminder"
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-all disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
            style={{ backgroundColor: 'var(--primary)' }}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
        </div>

        {/* Live Interpreted Reminder Preview */}
        {showReviewCard && parsed && (
          <div
            className="rounded-2xl p-4 space-y-3 animate-fade-up"
            style={{
              backgroundColor: 'var(--surface-elevated)',
              border: '1px solid var(--border-strong)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--primary-text)' }}>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Interpreted reminder</span>
                <span
                  className="ml-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium"
                  style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                >
                  {detectedLangMeta?.name} · Offline NLP
                </span>
              </div>
              <span className="text-[11px] capitalize font-medium" style={{ color: 'var(--text-muted)' }}>
                {parsed.intentType}
              </span>
            </div>

            {/* Editable Task Title */}
            <input
              type="text"
              value={effectiveTitle}
              onChange={(e) => setOverrideTitle(e.target.value)}
              aria-label="Reminder title"
              className="w-full rounded-xl px-3 py-2 text-sm font-medium bg-transparent border"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            />

            {/* Interpreted Metadata Pills */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setCustomModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-medium cursor-pointer"
                style={{
                  backgroundColor: effectiveScheduledAt ? 'var(--primary-soft)' : 'var(--surface-muted)',
                  color: effectiveScheduledAt ? 'var(--primary-text)' : 'var(--text-secondary)',
                }}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {effectiveScheduledAt
                    ? formatReminderTime(effectiveScheduledAt, timezone, now)
                    : 'No time (Inbox)'}
                </span>
              </button>

              {parsed.recurrenceRule && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium"
                  style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>{formatRecurrenceRule(parsed.recurrenceRule)}</span>
                </span>
              )}

              <select
                aria-label="Category"
                value={effectiveCategoryId ?? ''}
                onChange={(e) => setOverrideCategoryId(e.target.value || null)}
                className="rounded-lg px-2 py-1.5 text-xs font-medium border bg-transparent cursor-pointer"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                <option value="">No category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Priority"
                value={effectivePriority}
                onChange={(e) => setOverridePriority(e.target.value as ReminderPriority)}
                className="rounded-lg px-2 py-1.5 text-xs font-medium border bg-transparent cursor-pointer"
                style={{ borderColor: 'var(--border)', color: PRIORITY_STYLES[effectivePriority].color }}
              >
                <option value="none">No priority</option>
                <option value="low">Low priority</option>
                <option value="medium">Medium priority</option>
                <option value="high">High priority</option>
              </select>
            </div>

            {/* Ambiguity Clarification (Never invents a schedule silently!) */}
            {unresolvedAmbiguity && parsed.ambiguity && (
              <div
                className="rounded-xl p-3 space-y-2"
                style={{ backgroundColor: 'var(--warning-soft)', border: '1px solid rgba(245, 158, 11, 0.28)' }}
              >
                <p className="text-xs font-medium" style={{ color: 'var(--warning)' }}>
                  {parsed.ambiguity.question}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {parsed.ambiguity.options.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setOverrideScheduledAt(opt.scheduledAt)}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90"
                      style={{ backgroundColor: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)' }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {parsed.warnings.length > 0 && !unresolvedAmbiguity && (
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {parsed.warnings[0]}
              </p>
            )}
          </div>
        )}

        {/* Quick Schedule Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-medium mr-1 inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            <CalendarClock className="w-3.5 h-3.5" />
            Quick:
          </span>
          {QUICK_SCHEDULE_OPTIONS.map((opt) => {
            const isSelected =
              opt.type === 'relative-minutes' &&
              overrideScheduledAt !== undefined &&
              overrideScheduledAt !== null &&
              Math.abs(
                new Date(overrideScheduledAt).getTime() - (now.getTime() + (opt.minutes ?? 0) * 60_000)
              ) < 90_000;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleQuickSchedule(opt.id)}
                className="px-2.5 py-1 rounded-full text-xs font-medium transition-all cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: isSelected ? 'var(--primary)' : 'var(--surface-muted)',
                  color: isSelected ? '#FFFFFF' : 'var(--text-secondary)',
                }}
              >
                {opt.shortLabel}
              </button>
            );
          })}
        </div>
      </form>

      <QuickScheduleModal
        open={customModalOpen}
        title="Choose reminder schedule"
        initialIso={effectiveScheduledAt}
        timezone={timezone}
        onClose={() => setCustomModalOpen(false)}
        onSelect={(iso) => {
          setOverrideScheduledAt(iso);
          setCustomModalOpen(false);
        }}
      />
    </section>
  );
}

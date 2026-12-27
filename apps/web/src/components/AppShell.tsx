'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SpeechRecognitionOrchestrator,
  addMinutes,
  formatReminderTime,
  getEffectiveReminderStatus,
  getEffectiveTriggerTime,
  parseReminderInput,
  resolveQuickSchedule,
  type ParsedReminder,
  type Reminder,
  type SpeechSessionState,
} from '@lateron/shared';
import { Bell, BellOff, Check, Clock, Mic, Moon, Square, Sun, Trash2, X } from 'lucide-react';
import { useLaterOn } from './LaterOnProvider';
import { QuickScheduleModal } from './QuickScheduleModal';

const MINIMAL_CHIPS = [
  { id: '5m', label: '5m', type: 'relative-minutes' as const, minutes: 5 },
  { id: '10m', label: '10m', type: 'relative-minutes' as const, minutes: 10 },
  { id: '15m', label: '15m', type: 'relative-minutes' as const, minutes: 15 },
  { id: '30m', label: '30m', type: 'relative-minutes' as const, minutes: 30 },
  { id: '1h', label: '1h', type: 'relative-minutes' as const, minutes: 60 },
  { id: 'tomorrow', label: 'Tomorrow', type: 'preset' as const, preset: 'tomorrow' as const },
];

function toLocalInputValue(iso: string | null | undefined): string {
  const date = iso ? new Date(iso) : addMinutes(new Date(), 30);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function EditReminderModal({
  reminder,
  timezone,
  onClose,
  onSave,
  onDelete,
}: {
  reminder: Reminder | null;
  timezone: string;
  onClose: () => void;
  onSave: (id: string, patch: { title: string; scheduledAt: string | null }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [dateTimeVal, setDateTimeVal] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (reminder) {
      setTitle(reminder.title);
      setDateTimeVal(toLocalInputValue(getEffectiveTriggerTime(reminder)));
    }
  }, [reminder]);

  if (!reminder) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      const parsedDate = dateTimeVal ? new Date(dateTimeVal) : null;
      const scheduledAt = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null;
      await onSave(reminder.id, { title: title.trim(), scheduledAt });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.48)', backdropFilter: 'blur(4px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Edit reminder"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl p-5 space-y-4 animate-fade-up"
        style={{
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
            Edit reminder
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 cursor-pointer opacity-60 hover:opacity-100"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          type="text"
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What should I remind you?"
          aria-label="Reminder title"
          className="w-full rounded-xl px-3.5 py-2.5 text-sm font-medium border bg-transparent"
          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
        />

        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {MINIMAL_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  const d = resolveQuickSchedule(chip, new Date(), timezone);
                  if (d) setDateTimeVal(toLocalInputValue(d.toISOString()));
                }}
                className="px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer hover:opacity-80"
                style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <input
            type="datetime-local"
            value={dateTimeVal}
            onChange={(e) => setDateTimeVal(e.target.value)}
            aria-label="Reminder time"
            className="w-full rounded-xl px-3 py-2 text-sm border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          />
        </div>

        {reminder.originalTranscription && (
          <p className="text-[11px] italic px-1" style={{ color: 'var(--text-muted)' }}>
            Heard: &ldquo;{reminder.originalTranscription}&rdquo;
          </p>
        )}

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => {
              void onDelete(reminder.id);
              onClose();
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || saving}
              className="px-4 py-1.5 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Save
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function AppShell() {
  const {
    ready,
    now,
    timezone,
    reminders,
    theme,
    setTheme,
    preferredLanguage,
    preferOfflineSpeech,
    isOnline,
    notificationPermission,
    requestNotifications,
    createReminder,
    updateReminder,
    completeReminder,
    reopenReminder,
    snoozeReminder,
    deleteReminder,
    rescheduleTargetId,
    setRescheduleTargetId,
    pushToast,
    toasts,
    dismissToast,
  } = useLaterOn();

  const [inputText, setInputText] = useState('');
  const [overrideScheduledAt, setOverrideScheduledAt] = useState<string | null | undefined>(undefined);
  const [sessionState, setSessionState] = useState<SpeechSessionState>('idle');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const orchestratorRef = useRef<SpeechRecognitionOrchestrator | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const latestTranscriptRef = useRef('');
  const savedInSessionRef = useRef(false);
  const overrideScheduledAtRef = useRef<string | null | undefined>(undefined);
  overrideScheduledAtRef.current = overrideScheduledAt;

  // Open edit modal when a notification "Reschedule" action targets a reminder
  useEffect(() => {
    if (rescheduleTargetId) {
      setEditingId(rescheduleTargetId);
      setRescheduleTargetId(null);
    }
  }, [rescheduleTargetId, setRescheduleTargetId]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const { WebSpeechRecognitionProvider } = await import('@/lib/speech-web');
      if (!active) return;
      orchestratorRef.current = new SpeechRecognitionOrchestrator([new WebSpeechRecognitionProvider()]);
    };
    void init();
    return () => {
      active = false;
      orchestratorRef.current?.abort();
    };
  }, [preferredLanguage, isOnline]);

  const parsed: ParsedReminder | null = useMemo(() => {
    if (!inputText.trim()) return null;
    return parseReminderInput(inputText, { now, timezone });
  }, [inputText, now, timezone]);

  const effectiveTitle = parsed?.title?.trim() || inputText.trim();
  const effectiveScheduledAt =
    overrideScheduledAt !== undefined ? overrideScheduledAt : parsed?.scheduledAt ?? null;
  const unresolvedAmbiguity = Boolean(parsed?.ambiguity) && overrideScheduledAt === undefined;
  const isListening = sessionState === 'listening' || sessionState === 'recording';

  const resetDraft = useCallback(() => {
    setInputText('');
    setOverrideScheduledAt(undefined);
    setSpeechError(null);
    latestTranscriptRef.current = '';
    setSessionState('idle');
  }, []);

  /**
   * Auto-save spoken text immediately once speech completes — zero submit click required.
   */
  const autoSaveTranscript = useCallback(
    async (transcript: string) => {
      const cleaned = transcript.trim();
      if (!cleaned || savedInSessionRef.current) return;
      savedInSessionRef.current = true;

      const interp = parseReminderInput(cleaned, { now: new Date(), timezone });
      const title = interp.title.trim() || cleaned;
      const scheduledAt =
        overrideScheduledAtRef.current !== undefined
          ? overrideScheduledAtRef.current
          : interp.scheduledAt ?? addMinutes(new Date(), 30).toISOString();

      if (notificationPermission === 'default') {
        void requestNotifications();
      }

      const { reminder } = await createReminder({
        title,
        scheduledAt,
        timezone,
        priority: interp.suggestedPriority,
        recurrenceRule: interp.recurrenceRule,
        sourceType: 'voice',
        originalTranscription: cleaned,
        detectedLanguage: interp.detectedLanguage,
      });

      setJustSavedId(reminder.id);
      setSessionState('confirming');
      pushToast({
        message: `Saved "${reminder.title}" · ${formatReminderTime(scheduledAt, timezone, new Date())}`,
        variant: 'success',
        actionLabel: 'Edit',
        onAction: () => setEditingId(reminder.id),
      });

      window.setTimeout(() => {
        resetDraft();
      }, 750);
      window.setTimeout(() => {
        setJustSavedId((prev) => (prev === reminder.id ? null : prev));
      }, 4500);
    },
    [timezone, notificationPermission, requestNotifications, createReminder, pushToast, resetDraft]
  );

  const handleMicToggle = async () => {
    const orch = orchestratorRef.current;
    if (!orch) return;

    if (isListening) {
      await orch.stop();
      // If browser hasn't sent isFinal yet, save the latest captured speech right away
      if (latestTranscriptRef.current.trim() && !savedInSessionRef.current) {
        await autoSaveTranscript(latestTranscriptRef.current);
      } else if (!savedInSessionRef.current) {
        setSessionState('idle');
      }
      return;
    }

    setSpeechError(null);
    latestTranscriptRef.current = '';
    savedInSessionRef.current = false;

    await orch.start({
      language: preferredLanguage,
      preferOffline: preferOfflineSpeech,
      onStateChange: (st) => {
        if (st === 'idle' && latestTranscriptRef.current.trim() && !savedInSessionRef.current) {
          void autoSaveTranscript(latestTranscriptRef.current);
          return;
        }
        if (!savedInSessionRef.current) setSessionState(st);
      },
      onResult: (res) => {
        latestTranscriptRef.current = res.transcript;
        setInputText(res.transcript);
        if (res.isFinal) {
          void autoSaveTranscript(res.transcript);
        }
      },
      onError: (err) => {
        if (err.code === 'aborted') {
          if (!savedInSessionRef.current) setSessionState('idle');
          return;
        }
        const shortMsg =
          err.code === 'network-error'
            ? typeof navigator !== 'undefined' && navigator.onLine
              ? 'Voice blocked by this browser. Try Chrome or Edge, or type below.'
              : 'Offline — type your reminder below.'
            : err.code === 'permission-denied'
              ? 'Microphone permission denied. Allow access or type below.'
              : err.code === 'no-speech'
                ? 'Didn’t catch that. Tap the mic and try again.'
                : 'Voice unavailable here — type below.';
        setSpeechError(shortMsg);
        setSessionState('error');
      },
    });
  };

  const handleManualSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!effectiveTitle) return;

    if (notificationPermission === 'default') {
      void requestNotifications();
    }

    const scheduledAt = effectiveScheduledAt ?? addMinutes(new Date(), 30).toISOString();
    const { reminder } = await createReminder({
      title: effectiveTitle,
      scheduledAt,
      timezone,
      priority: parsed?.suggestedPriority ?? 'none',
      recurrenceRule: parsed?.recurrenceRule ?? null,
      sourceType: 'manual',
      originalTranscription: null,
      detectedLanguage: parsed?.detectedLanguage ?? null,
    });

    setJustSavedId(reminder.id);
    setSessionState('confirming');
    window.setTimeout(() => resetDraft(), 450);
    window.setTimeout(() => {
      setJustSavedId((prev) => (prev === reminder.id ? null : prev));
    }, 4000);
  };

  const { overdue, upcoming, done } = useMemo(() => {
    const o: Reminder[] = [];
    const u: Reminder[] = [];
    const d: Reminder[] = [];
    for (const r of reminders) {
      const st = getEffectiveReminderStatus(r, now);
      if (st === 'completed') d.push(r);
      else if (st === 'overdue') o.push(r);
      else if (st !== 'archived' && st !== 'deleted') u.push(r);
    }
    const byTime = (a: Reminder, b: Reminder) =>
      new Date(getEffectiveTriggerTime(a) ?? 0).getTime() - new Date(getEffectiveTriggerTime(b) ?? 0).getTime();
    o.sort(byTime);
    u.sort(byTime);
    d.sort((a, b) => new Date(b.completedAt ?? b.updatedAt).getTime() - new Date(a.completedAt ?? a.updatedAt).getTime());
    return { overdue: o, upcoming: u, done: d };
  }, [reminders, now]);

  const editingReminder = editingId ? reminders.find((r) => r.id === editingId) ?? null : null;

  const isDark =
    mounted &&
    (theme === 'dark' ||
      (theme === 'system' && document.documentElement.classList.contains('dark')));

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      {/* Ultra-minimal top bar */}
      <header className="w-full max-w-xl mx-auto flex items-center justify-between px-5 pt-5 pb-2">
        <span className="text-base font-bold tracking-tight" style={{ color: 'var(--text)' }}>
          LaterOn
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void requestNotifications()}
            aria-label={notificationPermission === 'granted' ? 'Notifications enabled' : 'Enable notifications'}
            title={notificationPermission === 'granted' ? 'Notifications on' : 'Enable notifications'}
            className="p-2 rounded-full transition-colors cursor-pointer hover:opacity-80"
            style={{
              color: notificationPermission === 'granted' ? 'var(--primary)' : 'var(--text-muted)',
            }}
          >
            {notificationPermission === 'granted' ? (
              <Bell className="w-4 h-4" />
            ) : (
              <BellOff className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            aria-label="Toggle theme"
            className="p-2 rounded-full transition-colors cursor-pointer hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Single calm centered column */}
      <main className="flex-1 w-full max-w-xl mx-auto px-5 pt-8 pb-20 flex flex-col gap-10">
        {/* Voice & Text Capture */}
        <section className="flex flex-col items-center gap-6">
          {/* Big tactile Microphone Button */}
          <div className="relative flex items-center justify-center">
            {isListening && (
              <>
                <span
                  className="absolute w-24 h-24 rounded-full animate-pulse-ring"
                  style={{ backgroundColor: '#EF4444', opacity: 0.25 }}
                />
                <span
                  className="absolute w-24 h-24 rounded-full animate-pulse-ring-delayed"
                  style={{ backgroundColor: '#EF4444', opacity: 0.18 }}
                />
              </>
            )}

            <button
              type="button"
              onClick={() => void handleMicToggle()}
              aria-label={isListening ? 'Stop listening and save' : 'Tap to speak a reminder'}
              className="relative z-10 flex items-center justify-center w-24 h-24 rounded-full text-white transition-transform active:scale-95 hover:scale-[1.03] cursor-pointer"
              style={{
                background:
                  sessionState === 'confirming'
                    ? 'var(--success)'
                    : isListening
                      ? '#EF4444'
                      : 'var(--primary)',
                boxShadow: isListening
                  ? '0 12px 32px rgba(239, 68, 68, 0.35)'
                  : sessionState === 'confirming'
                    ? '0 12px 32px rgba(16, 185, 129, 0.35)'
                    : '0 12px 32px rgba(79, 109, 245, 0.3)',
              }}
            >
              {sessionState === 'confirming' ? (
                <Check className="w-9 h-9" strokeWidth={2.5} />
              ) : isListening ? (
                <Square className="w-8 h-8 fill-white" />
              ) : (
                <Mic className="w-9 h-9" />
              )}
            </button>
          </div>

          <p className="text-sm font-medium -mt-2" style={{ color: sessionState === 'confirming' ? 'var(--success)' : 'var(--text-secondary)' }}>
            {sessionState === 'confirming'
              ? 'Saved automatically — tap below to edit.'
              : isListening
                ? 'Listening… saves when you finish.'
                : 'Just say it. Saves automatically.'}
          </p>

          {speechError && (
            <p
              role="alert"
              className="text-xs text-center px-3 py-1.5 rounded-full -mt-3"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              {speechError}
            </p>
          )}

          {/* Minimal Input Box (press Enter to save manually) */}
          <form onSubmit={handleManualSave} className="w-full space-y-3">
            <div
              className="flex items-center gap-2 rounded-2xl px-4 py-3 border transition-colors"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <input
                ref={inputRef}
                type="text"
                value={inputText}
                onChange={(e) => {
                  setInputText(e.target.value);
                  setOverrideScheduledAt(undefined);
                }}
                placeholder="Or type & press Enter…"
                className="flex-1 bg-transparent text-sm sm:text-base outline-none"
                style={{ color: 'var(--text)' }}
              />
              {inputText && (
                <button
                  type="button"
                  onClick={resetDraft}
                  aria-label="Clear"
                  className="p-1 cursor-pointer opacity-60 hover:opacity-100"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Quiet inline interpretation while typing/speaking */}
            {inputText.trim() && parsed && sessionState !== 'confirming' && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs animate-fade-up">
                <span style={{ color: 'var(--text-secondary)' }}>
                  <strong style={{ color: 'var(--text)' }}>{effectiveTitle}</strong>
                  {' · '}
                  <button
                    type="button"
                    onClick={() => setCustomModalOpen(true)}
                    className="underline decoration-dotted cursor-pointer font-medium"
                    style={{ color: 'var(--primary-text)' }}
                  >
                    {effectiveScheduledAt
                      ? formatReminderTime(effectiveScheduledAt, timezone, now)
                      : 'In 30m (default)'}
                  </button>
                </span>

                {unresolvedAmbiguity && parsed.ambiguity && (
                  <div className="flex items-center gap-1.5">
                    {parsed.ambiguity.options.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setOverrideScheduledAt(opt.scheduledAt)}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold cursor-pointer border"
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Minimal quick-time chips */}
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
              {MINIMAL_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    const d = resolveQuickSchedule(chip, new Date(), timezone);
                    if (d) setOverrideScheduledAt(d.toISOString());
                    inputRef.current?.focus();
                  }}
                  className="px-3 py-1 rounded-full text-xs font-medium transition-opacity hover:opacity-80 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-muted)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {chip.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCustomModalOpen(true)}
                className="px-3 py-1 rounded-full text-xs font-medium transition-opacity hover:opacity-80 cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-muted)',
                  color: 'var(--text-secondary)',
                }}
              >
                Custom
              </button>
            </div>
          </form>
        </section>

        {/* Reminders List — click any reminder to edit */}
        {ready && (
          <section className="space-y-6">
            {/* Overdue */}
            {overdue.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider px-1" style={{ color: 'var(--danger)' }}>
                  Now ({overdue.length})
                </h2>
                <div className="space-y-2">
                  {overdue.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-2xl px-4 py-3 border space-y-2.5 transition-colors"
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: justSavedId === r.id ? 'var(--success)' : 'rgba(239, 68, 68, 0.35)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setEditingId(r.id)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                            {r.title}
                          </p>
                          <p className="text-xs mt-0.5 inline-flex items-center gap-1" style={{ color: 'var(--danger)' }}>
                            <Clock className="w-3 h-3" />
                            {formatReminderTime(getEffectiveTriggerTime(r), r.timezone || timezone, now)}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteReminder(r.id)}
                          aria-label="Delete"
                          className="p-1 opacity-40 hover:opacity-100 cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void completeReminder(r.id)}
                          className="px-3 py-1 rounded-lg text-xs font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--success)' }}
                        >
                          Done
                        </button>
                        <button
                          type="button"
                          onClick={() => void snoozeReminder(r.id, 5)}
                          className="px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                        >
                          +5m
                        </button>
                        <button
                          type="button"
                          onClick={() => void snoozeReminder(r.id, 10)}
                          className="px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                        >
                          +10m
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(r.id)}
                          className="px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Upcoming */}
            {upcoming.length > 0 && (
              <div className="space-y-1.5">
                {overdue.length > 0 && (
                  <h2 className="text-xs font-semibold uppercase tracking-wider px-1" style={{ color: 'var(--text-muted)' }}>
                    Upcoming
                  </h2>
                )}
                <div
                  className="rounded-2xl divide-y border overflow-hidden"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                >
                  {upcoming.map((r) => (
                    <div
                      key={r.id}
                      className="group flex items-center gap-3 px-4 py-3 transition-colors"
                      style={{
                        borderColor: 'var(--border)',
                        backgroundColor: justSavedId === r.id ? 'var(--success-soft)' : 'transparent',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void completeReminder(r.id)}
                        aria-label={`Mark ${r.title} done`}
                        className="w-5 h-5 rounded-full border-2 shrink-0 cursor-pointer transition-colors hover:border-[#10B981]"
                        style={{ borderColor: 'var(--border-strong)' }}
                      />
                      <button
                        type="button"
                        onClick={() => setEditingId(r.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                        title="Tap to edit"
                      >
                        <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>
                          {r.title}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(r.id)}
                        className="text-xs shrink-0 cursor-pointer hover:underline"
                        style={{ color: justSavedId === r.id ? 'var(--success)' : 'var(--text-muted)' }}
                      >
                        {formatReminderTime(getEffectiveTriggerTime(r), r.timezone || timezone, now)}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteReminder(r.id)}
                        aria-label={`Delete ${r.title}`}
                        className="p-1 opacity-0 group-hover:opacity-60 hover:!opacity-100 cursor-pointer transition-opacity"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Empty state */}
            {overdue.length === 0 && upcoming.length === 0 && done.length === 0 && (
              <p className="text-center text-xs pt-4" style={{ color: 'var(--text-muted)' }}>
                No reminders yet.
              </p>
            )}

            {/* Collapsible Done list */}
            {done.length > 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowDone((v) => !v)}
                  className="text-xs font-medium px-1 cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {showDone ? 'Hide' : 'Show'} done ({done.length})
                </button>
                {showDone && (
                  <div className="mt-2 space-y-1">
                    {done.map((r) => (
                      <div key={r.id} className="flex items-center gap-3 px-4 py-2 rounded-xl" style={{ color: 'var(--text-muted)' }}>
                        <button
                          type="button"
                          onClick={() => void reopenReminder(r.id)}
                          aria-label={`Restore ${r.title}`}
                          className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--success)' }}
                        >
                          <Check className="w-3 h-3" strokeWidth={3} />
                        </button>
                        <span className="text-sm line-through flex-1 truncate">{r.title}</span>
                        <button
                          type="button"
                          onClick={() => void deleteReminder(r.id)}
                          aria-label={`Delete ${r.title}`}
                          className="p-1 opacity-50 hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Edit Saved Reminder Modal */}
      <EditReminderModal
        reminder={editingReminder}
        timezone={timezone}
        onClose={() => setEditingId(null)}
        onSave={async (id, patch) => {
          await updateReminder(id, { ...patch, snoozedUntil: null }, 'updated');
        }}
        onDelete={async (id) => {
          await deleteReminder(id);
        }}
      />

      {/* Custom Schedule Modal for draft */}
      <QuickScheduleModal
        open={customModalOpen}
        title="Pick a time"
        initialIso={effectiveScheduledAt}
        timezone={timezone}
        onClose={() => setCustomModalOpen(false)}
        onSelect={(iso) => {
          setOverrideScheduledAt(iso);
          setCustomModalOpen(false);
        }}
      />

      {/* Minimal Toast */}
      <div className="fixed bottom-5 inset-x-0 flex flex-col items-center gap-2 pointer-events-none px-4 z-50">
        {toasts.slice(-1).map((t) => (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-full px-4 py-2 text-xs font-medium animate-fade-up"
            style={{
              backgroundColor: 'var(--surface-elevated)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-md)',
              color: 'var(--text)',
            }}
          >
            <span>{t.message}</span>
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                onClick={() => {
                  t.onAction?.();
                  dismissToast(t.id);
                }}
                className="font-semibold cursor-pointer"
                style={{ color: 'var(--primary-text)' }}
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

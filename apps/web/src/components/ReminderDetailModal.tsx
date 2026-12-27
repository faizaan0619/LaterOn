'use client';

import React, { useEffect, useState } from 'react';
import {
  formatRecurrenceRule,
  formatReminderTime,
  getEffectiveReminderStatus,
  getLanguageMetadata,
  type RecurrenceFrequency,
  type RecurrenceRule,
  type ReminderEvent,
  type ReminderPriority,
} from '@lateron/shared';
import {
  Archive,
  CalendarClock,
  Check,
  History,
  Mic,
  Repeat,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useLaterOn } from './LaterOnProvider';
import { QuickScheduleModal } from './QuickScheduleModal';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function ReminderDetailModal() {
  const {
    now,
    timezone,
    reminders,
    categories,
    selectedReminderId,
    setSelectedReminderId,
    updateReminder,
    completeReminder,
    reopenReminder,
    archiveReminder,
    deleteReminder,
    getReminderEvents,
  } = useLaterOn();

  const reminder = reminders.find((r) => r.id === selectedReminderId) ?? null;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [priority, setPriority] = useState<ReminderPriority>('none');
  const [tagsInput, setTagsInput] = useState('');
  const [scheduledAt, setScheduledAt] = useState<string | null>(null);
  const [recurrenceEnabled, setRecurrenceEnabled] = useState(false);
  const [recFreq, setRecFreq] = useState<RecurrenceFrequency>('daily');
  const [recInterval, setRecInterval] = useState(1);
  const [recCustomUnit, setRecCustomUnit] = useState<'minute' | 'hour' | 'day' | 'week' | 'month'>('day');
  const [recDaysOfWeek, setRecDaysOfWeek] = useState<number[]>([]);
  const [events, setEvents] = useState<ReminderEvent[]>([]);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!reminder) return;
    setTitle(reminder.title);
    setDescription(reminder.description ?? '');
    setCategoryId(reminder.categoryId ?? '');
    setPriority(reminder.priority);
    setTagsInput(reminder.tags.join(', '));
    setScheduledAt(reminder.scheduledAt);
    if (reminder.recurrenceRule) {
      setRecurrenceEnabled(true);
      setRecFreq(reminder.recurrenceRule.frequency);
      setRecInterval(reminder.recurrenceRule.interval || 1);
      setRecCustomUnit(reminder.recurrenceRule.customUnit ?? 'day');
      setRecDaysOfWeek(reminder.recurrenceRule.daysOfWeek ?? []);
    } else {
      setRecurrenceEnabled(false);
      setRecFreq('daily');
      setRecInterval(1);
      setRecCustomUnit('day');
      setRecDaysOfWeek([]);
    }
    void getReminderEvents(reminder.id).then(setEvents);
  }, [reminder, getReminderEvents]);

  if (!reminder) return null;

  const status = getEffectiveReminderStatus(reminder, now);
  const isCompleted = status === 'completed';

  const handleSave = async () => {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      const rule: RecurrenceRule | null = recurrenceEnabled
        ? {
            frequency: recFreq,
            interval: Math.max(1, recInterval),
            customUnit: recFreq === 'custom' ? recCustomUnit : undefined,
            daysOfWeek: recFreq === 'weekly' && recDaysOfWeek.length > 0 ? recDaysOfWeek : undefined,
          }
        : null;

      const tags = tagsInput
        .split(',')
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean);

      await updateReminder(reminder.id, {
        title: title.trim(),
        description: description.trim() || null,
        categoryId: categoryId || null,
        priority,
        tags,
        scheduledAt,
        recurrenceRule: rule,
      });
      setSelectedReminderId(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(3px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Reminder details"
      onClick={() => setSelectedReminderId(null)}
    >
      <div
        className="w-full max-w-lg h-full overflow-y-auto p-6 flex flex-col gap-5 animate-fade-up"
        style={{
          backgroundColor: 'var(--surface)',
          borderLeft: '1px solid var(--border)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span
              className="px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize"
              style={{
                backgroundColor:
                  status === 'overdue'
                    ? 'var(--danger-soft)'
                    : status === 'completed'
                      ? 'var(--success-soft)'
                      : 'var(--primary-soft)',
                color:
                  status === 'overdue'
                    ? 'var(--danger)'
                    : status === 'completed'
                      ? 'var(--success)'
                      : 'var(--primary-text)',
              }}
            >
              {status}
            </span>
            {reminder.sourceType === 'voice' && (
              <span
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full"
                style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
              >
                <Mic className="w-3 h-3" />
                Voice
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSelectedReminderId(null)}
            aria-label="Close drawer"
            className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Title & Notes */}
        <div className="space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Title"
            className="w-full text-lg font-semibold bg-transparent rounded-xl px-3 py-2 border"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          />
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add notes or context…"
            aria-label="Description"
            className="w-full text-sm bg-transparent rounded-xl px-3 py-2 border resize-none"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          />
        </div>

        {/* Original Voice Transcription */}
        {reminder.originalTranscription && (
          <div
            className="rounded-2xl p-3.5 text-xs space-y-1"
            style={{ backgroundColor: 'var(--surface-muted)' }}
          >
            <div className="flex items-center justify-between font-medium" style={{ color: 'var(--text-secondary)' }}>
              <span className="inline-flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5" />
                Original transcription
              </span>
              {reminder.detectedLanguage && (
                <span>{getLanguageMetadata(reminder.detectedLanguage).name}</span>
              )}
            </div>
            <p className="italic" style={{ color: 'var(--text)' }}>
              &ldquo;{reminder.originalTranscription}&rdquo;
            </p>
          </div>
        )}

        {/* Schedule */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Schedule
          </label>
          <button
            type="button"
            onClick={() => setScheduleModalOpen(true)}
            className="w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm border cursor-pointer"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <span className="inline-flex items-center gap-2">
              <CalendarClock className="w-4 h-4" style={{ color: 'var(--primary)' }} />
              {scheduledAt ? formatReminderTime(scheduledAt, reminder.timezone || timezone, now) : 'Unscheduled (Inbox)'}
            </span>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Change
            </span>
          </button>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Timezone: {reminder.timezone}
          </p>
        </div>

        {/* Category & Priority */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Category
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-xl px-3 py-2 text-sm border bg-transparent"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Priority
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as ReminderPriority)}
              className="w-full rounded-xl px-3 py-2 text-sm border bg-transparent"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <option value="none">None</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
        </div>

        {/* Tags */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Tags (comma separated)
          </label>
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="errands, urgent, phone"
            className="w-full rounded-xl px-3 py-2 text-sm border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          />
        </div>

        {/* Recurrence Builder */}
        <div className="rounded-2xl p-4 space-y-3" style={{ backgroundColor: 'var(--surface-muted)' }}>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text)' }}>
              <Repeat className="w-3.5 h-3.5" style={{ color: 'var(--primary)' }} />
              Recurring schedule
            </span>
            <input
              type="checkbox"
              checked={recurrenceEnabled}
              onChange={(e) => setRecurrenceEnabled(e.target.checked)}
              aria-label="Enable recurrence"
              className="w-4 h-4 accent-[#4F6DF5] cursor-pointer"
            />
          </div>

          {recurrenceEnabled && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={recFreq}
                  onChange={(e) => setRecFreq(e.target.value as RecurrenceFrequency)}
                  className="rounded-xl px-2.5 py-1.5 text-xs border bg-transparent"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="custom">Custom interval</option>
                </select>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Every</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={recInterval}
                    onChange={(e) => setRecInterval(Math.max(1, Number(e.target.value) || 1))}
                    className="w-16 rounded-xl px-2 py-1.5 text-xs border bg-transparent"
                    style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                  />
                  {recFreq === 'custom' && (
                    <select
                      value={recCustomUnit}
                      onChange={(e) => setRecCustomUnit(e.target.value as typeof recCustomUnit)}
                      className="rounded-xl px-1.5 py-1.5 text-xs border bg-transparent"
                      style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      <option value="minute">min</option>
                      <option value="hour">hr</option>
                      <option value="day">day</option>
                      <option value="week">wk</option>
                      <option value="month">mo</option>
                    </select>
                  )}
                </div>
              </div>

              {recFreq === 'weekly' && (
                <div className="flex gap-1.5">
                  {WEEKDAYS.map((label, idx) => {
                    const active = recDaysOfWeek.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setRecDaysOfWeek((prev) =>
                            prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx].sort()
                          )
                        }
                        className="w-8 h-8 rounded-full text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--primary)' : 'var(--surface)',
                          color: active ? '#FFFFFF' : 'var(--text-secondary)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px]" style={{ color: 'var(--primary-text)' }}>
                {formatRecurrenceRule({
                  frequency: recFreq,
                  interval: recInterval,
                  customUnit: recFreq === 'custom' ? recCustomUnit : undefined,
                  daysOfWeek: recFreq === 'weekly' ? recDaysOfWeek : undefined,
                })}
              </p>
            </div>
          )}
        </div>

        {/* Save & Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void (isCompleted ? reopenReminder(reminder.id) : completeReminder(reminder.id))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: isCompleted ? 'var(--surface-muted)' : 'var(--success-soft)',
                color: isCompleted ? 'var(--text)' : 'var(--success)',
              }}
            >
              {isCompleted ? <RotateCcw className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
              {isCompleted ? 'Reopen' : 'Complete'}
            </button>
            <button
              type="button"
              onClick={() => {
                void archiveReminder(reminder.id);
                setSelectedReminderId(null);
              }}
              title="Archive"
              className="p-2 rounded-xl cursor-pointer"
              style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
            >
              <Archive className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void deleteReminder(reminder.id)}
              title="Delete"
              className="p-2 rounded-xl cursor-pointer"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!title.trim() || saving}
            className="px-5 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--primary)' }}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>

        {/* History Timeline */}
        <div className="pt-4 border-t space-y-2.5" style={{ borderColor: 'var(--border)' }}>
          <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            <History className="w-3.5 h-3.5" />
            Reminder history ({events.length})
          </h4>
          {events.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              No activity recorded yet.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {events.slice(0, 12).map((evt) => (
                <li
                  key={evt.id}
                  className="flex items-center justify-between text-[11px] rounded-lg px-2.5 py-1.5"
                  style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                >
                  <span className="capitalize font-medium">{evt.eventType.replace(/_/g, ' ')}</span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {new Date(evt.createdAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <QuickScheduleModal
        open={scheduleModalOpen}
        title="Reschedule reminder"
        initialIso={scheduledAt}
        timezone={reminder.timezone || timezone}
        onClose={() => setScheduleModalOpen(false)}
        onSelect={(iso) => {
          setScheduledAt(iso);
          setScheduleModalOpen(false);
        }}
      />
    </div>
  );
}

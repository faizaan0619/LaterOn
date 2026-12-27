'use client';

import React from 'react';
import {
  formatRecurrenceRule,
  formatRelativeDiff,
  formatReminderTime,
  getEffectiveReminderStatus,
  getEffectiveTriggerTime,
  type Category,
  type Reminder,
} from '@lateron/shared';
import { CalendarClock, Check, Clock, Mic, Repeat, RotateCcw } from 'lucide-react';
import { useLaterOn } from './LaterOnProvider';
import { CategoryIcon } from './Icons';

const PRIORITY_COLOR = {
  none: 'transparent',
  low: '#0EA5E9',
  medium: '#F59E0B',
  high: '#EF4444',
} as const;

export function ReminderCard({
  reminder,
  category,
  compact = false,
}: {
  reminder: Reminder;
  category?: Category;
  compact?: boolean;
}) {
  const {
    now,
    timezone,
    completeReminder,
    reopenReminder,
    snoozeReminder,
    setRescheduleTargetId,
    setSelectedReminderId,
  } = useLaterOn();

  const status = getEffectiveReminderStatus(reminder, now);
  const isCompleted = status === 'completed';
  const isOverdue = status === 'overdue';
  const triggerIso = getEffectiveTriggerTime(reminder);

  return (
    <article
      className="group rounded-2xl px-4 py-3.5 transition-all hover:translate-y-[-1px]"
      style={{
        backgroundColor: 'var(--surface)',
        border: isOverdue ? '1px solid rgba(239, 68, 68, 0.32)' : '1px solid var(--border)',
        boxShadow: 'var(--shadow-sm)',
      }}
    >
      <div className="flex items-start gap-3">
        {/* Complete / Reopen circle */}
        <button
          type="button"
          onClick={() => void (isCompleted ? reopenReminder(reminder.id) : completeReminder(reminder.id))}
          aria-label={isCompleted ? `Reopen ${reminder.title}` : `Complete ${reminder.title}`}
          className="mt-0.5 flex items-center justify-center w-5 h-5 rounded-full shrink-0 transition-all cursor-pointer"
          style={{
            border: isCompleted
              ? 'none'
              : `2px solid ${reminder.priority !== 'none' ? PRIORITY_COLOR[reminder.priority] : 'var(--border-strong)'}`,
            backgroundColor: isCompleted ? 'var(--success)' : 'transparent',
            color: '#FFFFFF',
          }}
        >
          {isCompleted && <Check className="w-3 h-3" strokeWidth={3} />}
        </button>

        {/* Body */}
        <div
          className="flex-1 min-w-0 cursor-pointer"
          onClick={() => setSelectedReminderId(reminder.id)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setSelectedReminderId(reminder.id);
            }
          }}
        >
          <div className="flex items-center gap-2">
            <p
              className={`text-sm font-medium truncate ${isCompleted ? 'line-through opacity-55' : ''}`}
              style={{ color: 'var(--text)' }}
            >
              {reminder.title}
            </p>
            {reminder.sourceType === 'voice' && (
              <span title="Captured with voice" style={{ color: 'var(--text-muted)' }}>
                <Mic className="w-3 h-3" />
              </span>
            )}
          </div>

          {!compact && reminder.description && (
            <p className="text-xs mt-0.5 line-clamp-1" style={{ color: 'var(--text-secondary)' }}>
              {reminder.description}
            </p>
          )}

          {/* Metadata Row */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px]">
            {triggerIso && (
              <span
                className="inline-flex items-center gap-1 font-medium"
                style={{ color: isOverdue ? 'var(--danger)' : reminder.snoozedUntil ? 'var(--warning)' : 'var(--text-secondary)' }}
              >
                <Clock className="w-3 h-3" />
                <span>
                  {formatReminderTime(triggerIso, reminder.timezone || timezone, now)}
                  {isOverdue ? ` (${formatRelativeDiff(triggerIso, now)})` : ''}
                  {reminder.snoozedUntil && !isOverdue ? ' · Snoozed' : ''}
                </span>
              </span>
            )}

            {reminder.recurrenceRule && (
              <span className="inline-flex items-center gap-1 font-medium" style={{ color: 'var(--primary-text)' }}>
                <Repeat className="w-3 h-3" />
                <span>{formatRecurrenceRule(reminder.recurrenceRule)}</span>
              </span>
            )}

            {category && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium"
                style={{
                  backgroundColor: `${category.color}18`,
                  color: category.color,
                }}
              >
                <CategoryIcon name={category.icon} className="w-2.5 h-2.5" />
                <span>{category.name}</span>
              </span>
            )}

            {reminder.tags.slice(0, 2).map((tag) => (
              <span key={tag} className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                #{tag}
              </span>
            ))}
          </div>
        </div>

        {/* Right Quick Actions (Completed reopen) */}
        {isCompleted && (
          <button
            type="button"
            onClick={() => void reopenReminder(reminder.id)}
            title="Reopen reminder"
            className="p-1.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Explicit Overdue Action Bar: Complete, Snooze 5m/10m, Reschedule */}
      {isOverdue && (
        <div
          className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t"
          style={{ borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            onClick={() => void completeReminder(reminder.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-white cursor-pointer"
            style={{ backgroundColor: 'var(--success)' }}
          >
            <Check className="w-3 h-3" />
            Complete
          </button>
          <button
            type="button"
            onClick={() => void snoozeReminder(reminder.id, 5)}
            className="px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
          >
            Snooze 5m
          </button>
          <button
            type="button"
            onClick={() => void snoozeReminder(reminder.id, 10)}
            className="px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
          >
            Snooze 10m
          </button>
          <button
            type="button"
            onClick={() => setRescheduleTargetId(reminder.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--primary-soft)', color: 'var(--primary-text)' }}
          >
            <CalendarClock className="w-3 h-3" />
            Reschedule
          </button>
        </div>
      )}
    </article>
  );
}

import type {
  Category,
  QuickScheduleOption,
  RecurrenceRule,
  Reminder,
  ReminderPriority,
  ReminderStats,
  ReminderStatus,
} from './types.js';
import { getLocalTimezone } from './id.js';

export interface ZonedDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  weekday: number; // 0 (Sun) - 6 (Sat)
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Extract wall-clock date/time components for a UTC Date inside a given IANA timezone.
 */
export function getZonedParts(date: Date, timezone: string = getLocalTimezone()): ZonedDateParts {
  const safeTz = validateTimezone(timezone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hourRaw = Number(map['hour'] ?? 0);
  return {
    year: Number(map['year'] ?? date.getUTCFullYear()),
    month: Number(map['month'] ?? date.getUTCMonth() + 1),
    day: Number(map['day'] ?? date.getUTCDate()),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(map['minute'] ?? 0),
    second: Number(map['second'] ?? 0),
    weekday: WEEKDAY_MAP[map['weekday'] ?? 'Sun'] ?? date.getUTCDay(),
  };
}

/**
 * Convert wall-clock parts in an IANA timezone to the exact UTC Date (DST-safe via iterative offset adjustment).
 */
export function zonedPartsToUtc(
  parts: Pick<ZonedDateParts, 'year' | 'month' | 'day' | 'hour' | 'minute'> & { second?: number },
  timezone: string = getLocalTimezone()
): Date {
  const safeTz = validateTimezone(timezone);
  const second = parts.second ?? 0;
  const targetUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, second, 0);

  // First approximation
  let candidate = new Date(targetUtcMs);
  for (let i = 0; i < 3; i += 1) {
    const actual = getZonedParts(candidate, safeTz);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0
    );
    const diffMs = targetUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    candidate = new Date(candidate.getTime() + diffMs);
  }
  return candidate;
}

export function validateTimezone(tz: string): string {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function addMinutes(base: Date, minutes: number): Date {
  return new Date(base.getTime() + Math.round(minutes * 60_000));
}

export function addCalendarDays(
  parts: Pick<ZonedDateParts, 'year' | 'month' | 'day'>,
  days: number
): Pick<ZonedDateParts, 'year' | 'month' | 'day'> {
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Resolve one of the quick schedule presets relative to `now` in the user's timezone.
 */
export function resolveQuickSchedule(
  option: Pick<QuickScheduleOption, 'type' | 'minutes' | 'preset'>,
  now: Date = new Date(),
  timezone: string = getLocalTimezone()
): Date | null {
  if (option.type === 'relative-minutes' && typeof option.minutes === 'number' && option.minutes > 0) {
    return addMinutes(now, option.minutes);
  }
  const parts = getZonedParts(now, timezone);
  if (option.preset === 'tonight') {
    const tonightHour = 20;
    const candidate = zonedPartsToUtc(
      { year: parts.year, month: parts.month, day: parts.day, hour: tonightHour, minute: 0 },
      timezone
    );
    // If it's already past 7:45 PM, schedule for 10:00 PM tonight; if past 9:45 PM, tomorrow 9 AM.
    if (candidate.getTime() > now.getTime() + 15 * 60_000) {
      return candidate;
    }
    const later = zonedPartsToUtc(
      { year: parts.year, month: parts.month, day: parts.day, hour: 22, minute: 0 },
      timezone
    );
    if (later.getTime() > now.getTime() + 15 * 60_000) {
      return later;
    }
    const nextDay = addCalendarDays(parts, 1);
    return zonedPartsToUtc({ ...nextDay, hour: 9, minute: 0 }, timezone);
  }
  if (option.preset === 'tomorrow') {
    const nextDay = addCalendarDays(parts, 1);
    return zonedPartsToUtc({ ...nextDay, hour: 9, minute: 0 }, timezone);
  }
  return null;
}

export function computeSnoozeTime(minutes: number, now: Date = new Date()): string {
  const safeMinutes = Math.max(1, Math.round(minutes));
  return addMinutes(now, safeMinutes).toISOString();
}

/**
 * Compute the next occurrence of a recurring reminder after `fromIso`.
 * Respects timezone wall-clock times across DST boundaries and handles end-of-month clamping.
 */
export function computeNextOccurrence(
  fromIso: string,
  rule: RecurrenceRule,
  timezone: string = getLocalTimezone(),
  completedOccurrences: number = 1
): string | null {
  if (rule.maxOccurrences && completedOccurrences >= rule.maxOccurrences) {
    return null;
  }

  const baseDate = new Date(fromIso);
  if (Number.isNaN(baseDate.getTime())) {
    return null;
  }
  const interval = Math.max(1, Math.round(rule.interval || 1));
  const parts = getZonedParts(baseDate, timezone);
  let nextDate: Date;

  switch (rule.frequency) {
    case 'daily': {
      const nextDay = addCalendarDays(parts, interval);
      nextDate = zonedPartsToUtc({ ...nextDay, hour: parts.hour, minute: parts.minute }, timezone);
      break;
    }
    case 'weekly': {
      const days = (rule.daysOfWeek ?? []).filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
      if (days.length > 0) {
        // Find the next matching weekday strictly after the current date.
        let found: Date | null = null;
        for (let offset = 1; offset <= 7 * interval + 7; offset += 1) {
          const calDay = addCalendarDays(parts, offset);
          const candidate = zonedPartsToUtc({ ...calDay, hour: parts.hour, minute: parts.minute }, timezone);
          const cParts = getZonedParts(candidate, timezone);
          if (days.includes(cParts.weekday)) {
            const weeksAhead = Math.floor((offset - 1) / 7);
            if (interval === 1 || weeksAhead === 0 || weeksAhead % interval === 0) {
              // Ensure if we wrapped a week with interval > 1 we respect it
              if (offset <= 7 && cParts.weekday <= parts.weekday && interval > 1) {
                continue;
              }
              found = candidate;
              break;
            }
          }
        }
        nextDate = found ?? zonedPartsToUtc(
          { ...addCalendarDays(parts, 7 * interval), hour: parts.hour, minute: parts.minute },
          timezone
        );
      } else {
        const nextDay = addCalendarDays(parts, 7 * interval);
        nextDate = zonedPartsToUtc({ ...nextDay, hour: parts.hour, minute: parts.minute }, timezone);
      }
      break;
    }
    case 'monthly': {
      const totalMonths = (parts.year * 12 + (parts.month - 1)) + interval;
      const targetYear = Math.floor(totalMonths / 12);
      const targetMonth = (totalMonths % 12) + 1;
      const desiredDay = rule.dayOfMonth ?? parts.day;
      const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
      const clampedDay = Math.min(Math.max(1, desiredDay), daysInTargetMonth);
      nextDate = zonedPartsToUtc(
        { year: targetYear, month: targetMonth, day: clampedDay, hour: parts.hour, minute: parts.minute },
        timezone
      );
      break;
    }
    case 'custom': {
      const unit = rule.customUnit ?? 'day';
      if (unit === 'minute') {
        nextDate = addMinutes(baseDate, interval);
      } else if (unit === 'hour') {
        nextDate = addMinutes(baseDate, interval * 60);
      } else if (unit === 'day') {
        const nextDay = addCalendarDays(parts, interval);
        nextDate = zonedPartsToUtc({ ...nextDay, hour: parts.hour, minute: parts.minute }, timezone);
      } else if (unit === 'week') {
        const nextDay = addCalendarDays(parts, interval * 7);
        nextDate = zonedPartsToUtc({ ...nextDay, hour: parts.hour, minute: parts.minute }, timezone);
      } else {
        const totalMonths = (parts.year * 12 + (parts.month - 1)) + interval;
        const targetYear = Math.floor(totalMonths / 12);
        const targetMonth = (totalMonths % 12) + 1;
        const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
        const clampedDay = Math.min(rule.dayOfMonth ?? parts.day, daysInTargetMonth);
        nextDate = zonedPartsToUtc(
          { year: targetYear, month: targetMonth, day: clampedDay, hour: parts.hour, minute: parts.minute },
          timezone
        );
      }
      break;
    }
  }

  if (rule.endDate) {
    const endMs = new Date(rule.endDate).getTime();
    if (!Number.isNaN(endMs) && nextDate.getTime() > endMs) {
      return null;
    }
  }
  return nextDate.toISOString();
}

export function formatRecurrenceRule(rule: RecurrenceRule): string {
  const interval = Math.max(1, rule.interval || 1);
  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (rule.frequency) {
    case 'daily':
      return interval === 1 ? 'Every day' : `Every ${interval} days`;
    case 'weekly': {
      if (rule.daysOfWeek && rule.daysOfWeek.length > 0) {
        const labels = rule.daysOfWeek
          .filter((d) => d >= 0 && d <= 6)
          .sort((a, b) => a - b)
          .map((d) => weekdayNames[d]);
        return interval === 1 ? `Weekly on ${labels.join(', ')}` : `Every ${interval} weeks on ${labels.join(', ')}`;
      }
      return interval === 1 ? 'Every week' : `Every ${interval} weeks`;
    }
    case 'monthly':
      return interval === 1 ? 'Every month' : `Every ${interval} months`;
    case 'custom': {
      const unit = rule.customUnit ?? 'day';
      return interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
    }
  }
}

/**
 * Derive the effective live status for a reminder without mutating completed/archived/deleted items.
 * Never auto-completes overdue reminders.
 */
export function getEffectiveReminderStatus(reminder: Reminder, now: Date = new Date()): ReminderStatus {
  if (
    reminder.status === 'completed' ||
    reminder.status === 'archived' ||
    reminder.status === 'deleted'
  ) {
    return reminder.status;
  }
  const triggerAt = reminder.snoozedUntil ?? reminder.scheduledAt;
  if (!triggerAt) {
    return 'inbox';
  }
  const triggerMs = new Date(triggerAt).getTime();
  if (Number.isNaN(triggerMs)) {
    return 'inbox';
  }
  if (triggerMs <= now.getTime()) {
    return 'overdue';
  }
  return 'scheduled';
}

export function getEffectiveTriggerTime(reminder: Reminder): string | null {
  return reminder.snoozedUntil ?? reminder.scheduledAt;
}

export function isSameLocalDay(isoA: string, isoB: string, timezone: string = getLocalTimezone()): boolean {
  const a = getZonedParts(new Date(isoA), timezone);
  const b = getZonedParts(new Date(isoB), timezone);
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

export function isScheduledToday(reminder: Reminder, now: Date = new Date(), timezone: string = getLocalTimezone()): boolean {
  const status = getEffectiveReminderStatus(reminder, now);
  if (status === 'completed' || status === 'archived' || status === 'deleted') return false;
  const trigger = getEffectiveTriggerTime(reminder);
  if (!trigger) return false;
  return isSameLocalDay(trigger, now.toISOString(), timezone);
}

export function isScheduledUpcoming(reminder: Reminder, now: Date = new Date(), timezone: string = getLocalTimezone()): boolean {
  const status = getEffectiveReminderStatus(reminder, now);
  if (status !== 'scheduled') return false;
  const trigger = getEffectiveTriggerTime(reminder);
  if (!trigger) return false;
  return !isSameLocalDay(trigger, now.toISOString(), timezone) && new Date(trigger).getTime() > now.getTime();
}

export function isOverdue(reminder: Reminder, now: Date = new Date()): boolean {
  return getEffectiveReminderStatus(reminder, now) === 'overdue';
}

export interface ScheduleValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
}

export function validateReminderSchedule(
  title: string,
  scheduledAt: string | null,
  now: Date = new Date()
): ScheduleValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!title.trim()) {
    errors.push('Reminder title cannot be empty.');
  }
  if (scheduledAt) {
    const dt = new Date(scheduledAt);
    if (Number.isNaN(dt.getTime())) {
      errors.push('Scheduled time is invalid.');
    } else if (dt.getTime() < now.getTime() - 30_000) {
      warnings.push('This reminder time is in the past. It will appear as overdue immediately.');
    }
  }
  return {
    valid: errors.length === 0,
    warnings,
    errors,
  };
}

export function computeReminderStats(
  reminders: Reminder[],
  categories: Category[],
  now: Date = new Date(),
  timezone: string = getLocalTimezone()
): ReminderStats {
  const nowIso = now.toISOString();
  const weekAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const active = reminders.filter(
    (r) => r.status !== 'completed' && r.status !== 'archived' && r.status !== 'deleted'
  );
  const completed = reminders.filter((r) => r.status === 'completed');

  const categoryMap = new Map(categories.filter((c) => !c.deletedAt).map((c) => [c.id, c]));
  const catCounts = new Map<string | null, number>();
  const byPriority: Record<ReminderPriority, number> = {
    none: 0,
    low: 0,
    medium: 0,
    high: 0,
  };

  let inboxCount = 0;
  let todayCount = 0;
  let upcomingCount = 0;
  let overdueCount = 0;
  let recurringCount = 0;

  for (const r of active) {
    const status = getEffectiveReminderStatus(r, now);
    if (status === 'inbox') inboxCount += 1;
    if (status === 'overdue') overdueCount += 1;
    if (isScheduledToday(r, now, timezone)) todayCount += 1;
    if (isScheduledUpcoming(r, now, timezone)) upcomingCount += 1;
    if (r.recurrenceRule) recurringCount += 1;
    byPriority[r.priority] += 1;
    const catKey = r.categoryId && categoryMap.has(r.categoryId) ? r.categoryId : null;
    catCounts.set(catKey, (catCounts.get(catKey) ?? 0) + 1);
  }

  let completedToday = 0;
  let completedThisWeek = 0;
  const completedDayKeys = new Set<string>();

  for (const r of completed) {
    if (!r.completedAt) continue;
    const cMs = new Date(r.completedAt).getTime();
    if (Number.isNaN(cMs)) continue;
    if (isSameLocalDay(r.completedAt, nowIso, timezone)) completedToday += 1;
    if (cMs >= weekAgoMs) completedThisWeek += 1;
    const p = getZonedParts(new Date(cMs), timezone);
    completedDayKeys.add(`${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`);
  }

  // Compute consecutive-day streak ending today or yesterday.
  let streakDays = 0;
  const todayParts = getZonedParts(now, timezone);
  let cursor = todayParts;
  for (let i = 0; i < 365; i += 1) {
    const key = `${cursor.year}-${String(cursor.month).padStart(2, '0')}-${String(cursor.day).padStart(2, '0')}`;
    if (completedDayKeys.has(key)) {
      streakDays += 1;
    } else if (i === 0) {
      // Allow streak to continue if user hasn't completed anything yet today.
    } else {
      break;
    }
    const prev = addCalendarDays(cursor, -1);
    cursor = { ...cursor, ...prev };
  }

  const byCategory = Array.from(catCounts.entries())
    .map(([categoryId, count]) => {
      const cat = categoryId ? categoryMap.get(categoryId) : undefined;
      return {
        categoryId,
        name: cat?.name ?? 'Uncategorized',
        color: cat?.color ?? '#94A3B8',
        count,
      };
    })
    .sort((a, b) => b.count - a.count);

  const totalKnown = active.length + completed.length;
  const completionRate = totalKnown === 0 ? 0 : Math.round((completed.length / totalKnown) * 100);

  return {
    totalActive: active.length,
    inboxCount,
    todayCount,
    upcomingCount,
    overdueCount,
    recurringCount,
    completedToday,
    completedThisWeek,
    completedTotal: completed.length,
    completionRate,
    streakDays,
    byCategory,
    byPriority,
  };
}

/**
 * Format a reminder's trigger time concisely for UI display.
 */
export function formatReminderTime(
  iso: string | null,
  timezone: string = getLocalTimezone(),
  now: Date = new Date()
): string {
  if (!iso) return 'No time set';
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return 'Invalid time';
  const diffMs = target.getTime() - now.getTime();
  const diffMin = Math.round(diffMs / 60_000);

  const timeStr = new Intl.DateTimeFormat(undefined, {
    timeZone: validateTimezone(timezone),
    hour: 'numeric',
    minute: '2-digit',
  }).format(target);

  if (diffMin >= 0 && diffMin < 1) return 'Now';
  if (diffMin > 0 && diffMin < 60) return `In ${diffMin}m · ${timeStr}`;

  const nowParts = getZonedParts(now, timezone);
  const tomorrowCal = addCalendarDays(nowParts, 1);
  const targetParts = getZonedParts(target, timezone);

  if (
    targetParts.year === nowParts.year &&
    targetParts.month === nowParts.month &&
    targetParts.day === nowParts.day
  ) {
    return `Today, ${timeStr}`;
  }
  if (
    targetParts.year === tomorrowCal.year &&
    targetParts.month === tomorrowCal.month &&
    targetParts.day === tomorrowCal.day
  ) {
    return `Tomorrow, ${timeStr}`;
  }
  const dateStr = new Intl.DateTimeFormat(undefined, {
    timeZone: validateTimezone(timezone),
    month: 'short',
    day: 'numeric',
    year: targetParts.year !== nowParts.year ? 'numeric' : undefined,
  }).format(target);
  return `${dateStr}, ${timeStr}`;
}

export function formatRelativeDiff(iso: string, now: Date = new Date()): string {
  const diffMs = new Date(iso).getTime() - now.getTime();
  const absMin = Math.round(Math.abs(diffMs) / 60_000);
  if (absMin < 1) return diffMs < 0 ? 'just now' : 'in less than a minute';
  if (absMin < 60) return diffMs < 0 ? `${absMin}m ago` : `in ${absMin}m`;
  const absHr = Math.floor(absMin / 60);
  const remMin = absMin % 60;
  if (absHr < 24) {
    const label = remMin > 0 ? `${absHr}h ${remMin}m` : `${absHr}h`;
    return diffMs < 0 ? `${label} ago` : `in ${label}`;
  }
  const absDays = Math.floor(absHr / 24);
  return diffMs < 0 ? `${absDays}d ago` : `in ${absDays}d`;
}

import { describe, expect, it } from 'vitest';
import {
  SpeechRecognitionOrchestrator,
  computeNextOccurrence,
  computeReminderStats,
  deduplicateReminders,
  detectLanguage,
  findLikelyDuplicate,
  getEffectiveReminderStatus,
  getZonedParts,
  normalizeDigits,
  parseReminderInput,
  resolveQuickSchedule,
  resolveReminderConflict,
  runSyncCycle,
  zonedPartsToUtc,
  type Category,
  type CloudSyncTransport,
  type Reminder,
  type ReminderEvent,
  type ReminderRepository,
  type SpeechRecognitionProvider,
  type SyncQueueItem,
} from '../index.js';

const FIXED_NOW = new Date('2026-12-27T09:00:00.000Z'); // 2:30 PM IST (Asia/Kolkata, +05:30)
const TZ = 'Asia/Kolkata';

function makeReminder(overrides: Partial<Reminder> = {}): Reminder {
  const ts = FIXED_NOW.toISOString();
  return {
    id: overrides.id ?? 'r-1',
    userId: overrides.userId ?? 'u-1',
    title: overrides.title ?? 'Call Ahmad',
    description: null,
    categoryId: null,
    tags: [],
    priority: 'none',
    scheduledAt: '2026-12-27T09:30:00.000Z',
    timezone: TZ,
    status: 'scheduled',
    recurrenceRule: null,
    sourceType: 'manual',
    originalTranscription: null,
    detectedLanguage: 'en',
    snoozedUntil: null,
    snoozeCount: 0,
    version: 1,
    createdAt: ts,
    updatedAt: ts,
    completedAt: null,
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

class InMemoryRepo implements ReminderRepository {
  reminders = new Map<string, Reminder>();
  categories = new Map<string, Category>();
  events: ReminderEvent[] = [];
  queue: SyncQueueItem[] = [];
  lastSync = new Map<string, string>();

  async getReminders(userId: string) {
    return Array.from(this.reminders.values()).filter((r) => r.userId === userId && r.status !== 'deleted');
  }
  async getReminderById(id: string) {
    return this.reminders.get(id) ?? null;
  }
  async upsertReminder(r: Reminder) {
    this.reminders.set(r.id, r);
  }
  async deleteReminderPermanently(id: string) {
    this.reminders.delete(id);
  }
  async getCategories(userId: string) {
    return Array.from(this.categories.values()).filter((c) => c.userId === userId && !c.deletedAt);
  }
  async upsertCategory(c: Category) {
    this.categories.set(c.id, c);
  }
  async deleteCategoryPermanently(id: string) {
    this.categories.delete(id);
  }
  async getEventsForReminder(reminderId: string) {
    return this.events.filter((e) => e.reminderId === reminderId);
  }
  async getAllEvents(userId: string) {
    return this.events.filter((e) => e.userId === userId);
  }
  async appendEvent(e: ReminderEvent) {
    this.events.push(e);
  }
  async getSyncQueue() {
    return [...this.queue];
  }
  async enqueueSync(item: Omit<SyncQueueItem, 'id' | 'attempts' | 'lastError' | 'createdAt' | 'updatedAt'>) {
    const full: SyncQueueItem = {
      ...item,
      id: `q-${this.queue.length + 1}`,
      attempts: 0,
      lastError: null,
      createdAt: FIXED_NOW.toISOString(),
      updatedAt: FIXED_NOW.toISOString(),
    };
    this.queue.push(full);
    return full;
  }
  async markSyncItemCompleted(id: string) {
    this.queue = this.queue.filter((q) => q.id !== id);
  }
  async markSyncItemFailed(id: string, err: string) {
    const item = this.queue.find((q) => q.id === id);
    if (item) {
      item.attempts += 1;
      item.lastError = err;
    }
  }
  async clearSyncQueue() {
    this.queue = [];
  }
  async getLastSyncedAt(userId: string) {
    return this.lastSync.get(userId) ?? null;
  }
  async setLastSyncedAt(userId: string, iso: string) {
    this.lastSync.set(userId, iso);
  }
}

describe('Multilingual NLP Parser', () => {
  it('normalizes Devanagari and Urdu digits', () => {
    expect(normalizeDigits('१५ मिनट बाद')).toBe('15 मिनट बाद');
    expect(normalizeDigits('۲۰ منٹ بعد')).toBe('20 منٹ بعد');
  });

  it('parses relative English reminder: "Remind me to call Ahmad after 17 minutes."', () => {
    const parsed = parseReminderInput('Remind me to call Ahmad after 17 minutes.', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.intentType).toBe('relative');
    expect(parsed.relativeMinutes).toBe(17);
    expect(parsed.title).toBe('Call Ahmad');
    expect(parsed.suggestedCategoryName).toBe('Personal');
    expect(new Date(parsed.scheduledAt!).getTime() - FIXED_NOW.getTime()).toBe(17 * 60_000);
    expect(parsed.ambiguity).toBeNull();
  });

  it('parses exact English date/time: "Tomorrow at 10 AM, remind me to submit my assignment."', () => {
    const parsed = parseReminderInput('Tomorrow at 10 AM, remind me to submit my assignment.', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.intentType).toBe('exact');
    expect(parsed.relativeMinutes).toBeNull();
    expect(parsed.title.toLowerCase()).toContain('submit my assignment');
    expect(parsed.suggestedCategoryName).toBe('Study');

    const parts = getZonedParts(new Date(parsed.scheduledAt!), TZ);
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(12);
    expect(parts.day).toBe(28);
    expect(parts.hour).toBe(10);
    expect(parts.minute).toBe(0);
  });

  it('parses English half-hour phrase', () => {
    const parsed = parseReminderInput('Remind me to call my brother after half an hour.', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.intentType).toBe('relative');
    expect(parsed.relativeMinutes).toBe(30);
    expect(parsed.title.toLowerCase()).toContain('call my brother');
  });

  it('parses Hinglish relative reminder: "Mujhe 15 minute baad pani peena yaad dilana."', () => {
    const parsed = parseReminderInput('Mujhe 15 minute baad pani peena yaad dilana.', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.detectedLanguage).toBe('hinglish');
    expect(parsed.intentType).toBe('relative');
    expect(parsed.relativeMinutes).toBe(15);
    expect(parsed.suggestedCategoryName).toBe('Health & Fitness');
    expect(parsed.title.toLowerCase()).toContain('pani peena');
  });

  it('parses Hinglish exact morning reminder: "Kal subah 9 baje assignment submit karna hai."', () => {
    const parsed = parseReminderInput('Kal subah 9 baje assignment submit karna hai.', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.detectedLanguage).toBe('hinglish');
    expect(parsed.intentType).toBe('exact');
    const parts = getZonedParts(new Date(parsed.scheduledAt!), TZ);
    expect(parts.day).toBe(28);
    expect(parts.hour).toBe(9);
    expect(parts.minute).toBe(0);
    expect(parsed.suggestedCategoryName).toBe('Study');
  });

  it('parses Hinglish evening reminder: "Aaj shaam 7 baje groceries leni hain."', () => {
    const parsed = parseReminderInput('Aaj shaam 7 baje groceries leni hain.', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.detectedLanguage).toBe('hinglish');
    expect(parsed.intentType).toBe('exact');
    const parts = getZonedParts(new Date(parsed.scheduledAt!), TZ);
    expect(parts.day).toBe(27);
    expect(parts.hour).toBe(19);
    expect(parsed.suggestedCategoryName).toBe('Shopping');
  });

  it('detects Hindi Devanagari and Urdu scripts', () => {
    expect(detectLanguage('मुझे 20 मिनट बाद दवाई लेना याद दिलाना').language).toBe('hi');
    const urdu = parseReminderInput('مجھے 15 منٹ بعد پانی پینا یاد دلانا', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(urdu.detectedLanguage).toBe('ur');
    expect(urdu.relativeMinutes).toBe(15);
  });

  it('detects romanized Kashmiri reminder', () => {
    const parsed = parseReminderInput('Pagah subuh 8 baji dawayi khyavin yaad thav', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.detectedLanguage).toBe('ks');
    expect(parsed.intentType).toBe('exact');
    const parts = getZonedParts(new Date(parsed.scheduledAt!), TZ);
    expect(parts.day).toBe(28);
    expect(parts.hour).toBe(8);
  });

  it('parses recurring rules cleanly', () => {
    const parsed = parseReminderInput('Drink water every 2 hours', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.intentType).toBe('recurring');
    expect(parsed.recurrenceRule).toEqual({
      frequency: 'custom',
      interval: 2,
      customUnit: 'hour',
    });

    const daily = parseReminderInput('Take vitamins daily at 8 AM', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(daily.intentType).toBe('recurring');
    expect(daily.recurrenceRule?.frequency).toBe('daily');
  });

  it('flags ambiguous time without AM/PM and provides options instead of silently guessing', () => {
    const parsed = parseReminderInput('Remind me to call Ahmad at 7', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.intentType).toBe('ambiguous');
    expect(parsed.ambiguity).not.toBeNull();
    expect(parsed.ambiguity?.reason).toBe('missing-meridiem');
    expect(parsed.ambiguity?.options.length).toBe(2);
  });

  it('flags missing time on unscheduled capture rather than inventing a schedule', () => {
    const parsed = parseReminderInput('Buy milk and bread', {
      now: FIXED_NOW,
      timezone: TZ,
    });
    expect(parsed.intentType).toBe('unscheduled');
    expect(parsed.scheduledAt).toBeNull();
    expect(parsed.suggestedCategoryName).toBe('Shopping');
  });

  it('detects urgent priority keywords across languages', () => {
    expect(parseReminderInput('Urgent meeting at 5 PM', { now: FIXED_NOW, timezone: TZ }).suggestedPriority).toBe('high');
    expect(parseReminderInput('Kal zaroori bill bharna hai', { now: FIXED_NOW, timezone: TZ }).suggestedPriority).toBe('high');
  });
});

describe('Scheduling Engine', () => {
  it('converts timezone wall-clock accurately with DST safety', () => {
    const utc = zonedPartsToUtc({ year: 2026, month: 12, day: 27, hour: 14, minute: 30 }, 'Asia/Kolkata');
    expect(utc.toISOString()).toBe('2026-12-27T09:00:00.000Z');
  });

  it('resolves quick schedule presets', () => {
    const plus15 = resolveQuickSchedule({ type: 'relative-minutes', minutes: 15 }, FIXED_NOW, TZ);
    expect(plus15?.getTime()).toBe(FIXED_NOW.getTime() + 15 * 60_000);

    const tonight = resolveQuickSchedule({ type: 'preset', preset: 'tonight' }, FIXED_NOW, TZ);
    const tParts = getZonedParts(tonight!, TZ);
    expect(tParts.day).toBe(27);
    expect(tParts.hour).toBe(20);

    const tomorrow = resolveQuickSchedule({ type: 'preset', preset: 'tomorrow' }, FIXED_NOW, TZ);
    const tmParts = getZonedParts(tomorrow!, TZ);
    expect(tmParts.day).toBe(28);
    expect(tmParts.hour).toBe(9);
  });

  it('computes recurring occurrences including month-end clamping', () => {
    const nextDay = computeNextOccurrence('2026-12-27T03:30:00.000Z', { frequency: 'daily', interval: 1 }, TZ);
    expect(nextDay).toBe('2026-12-28T03:30:00.000Z');

    // Jan 31 -> Feb 28 (non-leap year 2027)
    const jan31Utc = zonedPartsToUtc({ year: 2027, month: 1, day: 31, hour: 9, minute: 0 }, TZ).toISOString();
    const feb = computeNextOccurrence(jan31Utc, { frequency: 'monthly', interval: 1, dayOfMonth: 31 }, TZ);
    const febParts = getZonedParts(new Date(feb!), TZ);
    expect(febParts.month).toBe(2);
    expect(febParts.day).toBe(28);
  });

  it('marks past uncompleted reminders as overdue and never auto-completes them', () => {
    const past = makeReminder({ scheduledAt: '2026-12-27T08:00:00.000Z', status: 'scheduled' });
    expect(getEffectiveReminderStatus(past, FIXED_NOW)).toBe('overdue');
  });

  it('computes accurate reminder statistics and streaks', () => {
    const rems: Reminder[] = [
      makeReminder({ id: '1', status: 'inbox', scheduledAt: null }),
      makeReminder({ id: '2', status: 'scheduled', scheduledAt: '2026-12-27T08:00:00.000Z' }), // overdue
      makeReminder({ id: '3', status: 'scheduled', scheduledAt: '2026-12-27T12:00:00.000Z' }), // today
      makeReminder({ id: '4', status: 'completed', completedAt: '2026-12-27T07:00:00.000Z' }),
      makeReminder({ id: '5', status: 'completed', completedAt: '2026-12-26T07:00:00.000Z' }),
    ];
    const stats = computeReminderStats(rems, [], FIXED_NOW, TZ);
    expect(stats.inboxCount).toBe(1);
    expect(stats.overdueCount).toBe(1);
    expect(stats.completedToday).toBe(1);
    expect(stats.streakDays).toBe(2);
  });
});

describe('Conflict Resolution & Offline Sync', () => {
  it('merges non-conflicting field updates across devices', () => {
    const local = makeReminder({
      title: 'Call Ahmad tonight',
      categoryId: 'cat-personal',
      updatedAt: '2026-12-27T09:05:00.000Z',
      fieldTimestamps: {
        title: '2026-12-27T09:01:00.000Z',
        categoryId: '2026-12-27T09:05:00.000Z',
        status: '2026-12-27T09:00:00.000Z',
      },
      version: 2,
    });
    const remote = makeReminder({
      title: 'Call Ahmad tonight',
      categoryId: null,
      status: 'completed',
      completedAt: '2026-12-27T09:04:00.000Z',
      updatedAt: '2026-12-27T09:04:00.000Z',
      fieldTimestamps: {
        title: '2026-12-27T09:01:00.000Z',
        categoryId: '2026-12-27T09:00:00.000Z',
        status: '2026-12-27T09:04:00.000Z',
        completedAt: '2026-12-27T09:04:00.000Z',
      },
      version: 2,
    });

    const outcome = resolveReminderConflict(local, remote);
    expect(outcome.hadConflict).toBe(true);
    // Preserves BOTH local category change AND remote completion!
    expect(outcome.merged.categoryId).toBe('cat-personal');
    expect(outcome.merged.status).toBe('completed');
    expect(outcome.merged.completedAt).toBe('2026-12-27T09:04:00.000Z');
  });

  it('prevents duplicate voice captures within window', () => {
    const existing = [makeReminder({ title: 'Drink water', createdAt: '2026-12-27T08:59:30.000Z' })];
    const dup = findLikelyDuplicate(existing, 'drink water', '2026-12-27T09:30:00.000Z', 60_000, FIXED_NOW);
    expect(dup).not.toBeNull();
    expect(deduplicateReminders([...existing, existing[0]!]).length).toBe(1);
  });

  it('pushes pending offline queue items and pulls remote updates', async () => {
    const repo = new InMemoryRepo();
    const localItem = makeReminder({ id: 'local-1', title: 'Offline capture' });
    await repo.upsertReminder(localItem);
    await repo.enqueueSync({
      idempotencyKey: 'k-1',
      entityType: 'reminder',
      entityId: localItem.id,
      operation: 'upsert',
      payload: localItem as unknown as Record<string, unknown>,
    });

    const pushed: SyncQueueItem[] = [];
    const transport: CloudSyncTransport = {
      async pushQueueItem(item) {
        pushed.push(item);
      },
      async pullChangesSince() {
        return {
          reminders: [makeReminder({ id: 'remote-1', title: 'Created on laptop' })],
          categories: [],
          events: [],
          serverTime: '2026-12-27T09:10:00.000Z',
        };
      },
    };

    const res = await runSyncCycle('u-1', repo, transport, 'device-phone');
    expect(res.pushed).toBe(1);
    expect(res.pulled).toBe(1);
    expect(res.failed).toBe(0);
    expect(pushed[0]?.entityId).toBe('local-1');
    expect((await repo.getSyncQueue()).length).toBe(0);
    expect((await repo.getReminders('u-1')).length).toBe(2);
  });
});

describe('Speech Recognition Orchestrator', () => {
  it('prefers offline on-device provider over online cloud fallback when preferOffline=true', async () => {
    const cloudProvider: SpeechRecognitionProvider = {
      id: 'cloud',
      name: 'Cloud',
      providerType: 'cloud-fallback',
      async getCapabilities(langs) {
        return langs.map((l) => ({
          language: l,
          available: true,
          supportsOffline: false,
          providerType: 'cloud-fallback',
          mode: 'online',
        }));
      },
      async startListening() {},
      async stopListening() {},
      abort() {},
    };

    const offlineProvider: SpeechRecognitionProvider = {
      id: 'native',
      name: 'Native',
      providerType: 'native-on-device',
      async getCapabilities(langs) {
        return langs.map((l) => ({
          language: l,
          available: l === 'en',
          supportsOffline: l === 'en',
          providerType: 'native-on-device',
          mode: l === 'en' ? 'offline' : 'unavailable',
        }));
      },
      async startListening() {},
      async stopListening() {},
      abort() {},
    };

    const orch = new SpeechRecognitionOrchestrator([cloudProvider, offlineProvider]);
    const enChoice = await orch.selectBestProvider('en', true);
    expect(enChoice?.provider.id).toBe('native');
    expect(enChoice?.mode).toBe('offline');

    // Kashmiri falls back honestly to online mode rather than falsely claiming offline!
    const ksChoice = await orch.selectBestProvider('ks', true);
    expect(ksChoice?.provider.id).toBe('cloud');
    expect(ksChoice?.mode).toBe('online');
  });
});

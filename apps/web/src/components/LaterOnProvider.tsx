'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CATEGORIES,
  computeNextOccurrence,
  computeReminderStats,
  computeSnoozeTime,
  findLikelyDuplicate,
  generateId,
  getEffectiveReminderStatus,
  getEffectiveTriggerTime,
  getLocalTimezone,
  nowIso,
  resolveReminderConflict,
  rowToCategory,
  rowToReminder,
  runSyncCycle,
  type Category,
  type CategoryIconName,
  type CategoryRow,
  type CreateReminderInput,
  type MergeableReminderField,
  type Reminder,
  type ReminderEvent,
  type ReminderEventType,
  type ReminderRow,
  type ReminderStats,
  type SupportedLanguage,
  type SyncQueueItem,
  type SyncStatus,
  type UpdateReminderInput,
  type UserProfile,
} from '@lateron/shared';
import { getOrCreateWebDeviceId, webDb } from '@/lib/db';
import {
  getNotificationPermission,
  hasAlreadyNotified,
  playReminderVoiceAlert,
  registerServiceWorker,
  requestNotificationPermission,
  showReminderNotification,
  stopReminderAlert,
  unlockNotificationAudio,
  type WebNotificationPermission,
} from '@/lib/notifications-web';
import { getWebSupabaseClient, getWebSyncTransport, isSupabaseConfigured } from '@/lib/supabase-web';

const LOCAL_USER_ID = 'local-user';
const THEME_KEY = 'lateron_theme';
const LANG_KEY = 'lateron_language';
const PREFER_OFFLINE_KEY = 'lateron_prefer_offline_speech';
const DEFAULT_SNOOZE_KEY = 'lateron_default_snooze';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface ToastMessage {
  id: string;
  message: string;
  variant: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

interface LaterOnContextValue {
  ready: boolean;
  now: Date;
  timezone: string;
  isOnline: boolean;
  supabaseAvailable: boolean;
  user: UserProfile | null;
  reminders: Reminder[];
  categories: Category[];
  stats: ReminderStats;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  pendingSyncCount: number;
  syncQueue: SyncQueueItem[];
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  preferredLanguage: SupportedLanguage | 'auto';
  setPreferredLanguage: (lang: SupportedLanguage | 'auto') => void;
  preferOfflineSpeech: boolean;
  setPreferOfflineSpeech: (val: boolean) => void;
  defaultSnoozeMinutes: number;
  setDefaultSnoozeMinutes: (mins: number) => void;
  notificationPermission: WebNotificationPermission;
  requestNotifications: () => Promise<WebNotificationPermission>;
  sendTestNotification: () => Promise<boolean>;

  // CRUD
  createReminder: (input: CreateReminderInput, options?: { allowDuplicate?: boolean }) => Promise<{ reminder: Reminder; duplicateOf?: Reminder }>;
  updateReminder: (id: string, patch: UpdateReminderInput, eventType?: ReminderEventType) => Promise<Reminder | null>;
  completeReminder: (id: string) => Promise<void>;
  reopenReminder: (id: string) => Promise<void>;
  snoozeReminder: (id: string, minutes: number) => Promise<void>;
  rescheduleReminder: (id: string, scheduledAt: string) => Promise<void>;
  archiveReminder: (id: string) => Promise<void>;
  deleteReminder: (id: string) => Promise<void>;
  getReminderEvents: (reminderId: string) => Promise<ReminderEvent[]>;

  // Categories
  createCategory: (input: { name: string; color: string; icon: CategoryIconName }) => Promise<Category>;
  updateCategory: (id: string, patch: Partial<Pick<Category, 'name' | 'color' | 'icon'>>) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;

  // Auth & Sync
  signInWithEmail: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<{ error: string | null; needsConfirmation?: boolean }>;
  signInWithOAuth: (provider: 'google' | 'apple') => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
  exportAllData: (format: 'json' | 'csv') => Promise<void>;
  clearAllLocalData: () => Promise<void>;
  deleteCloudAccount: () => Promise<{ error: string | null }>;

  // Reschedule modal trigger (from notification actions)
  rescheduleTargetId: string | null;
  setRescheduleTargetId: (id: string | null) => void;
  selectedReminderId: string | null;
  setSelectedReminderId: (id: string | null) => void;

  // Toasts
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const LaterOnContext = createContext<LaterOnContextValue | null>(null);

export function useLaterOn(): LaterOnContextValue {
  const ctx = useContext(LaterOnContext);
  if (!ctx) {
    throw new Error('useLaterOn must be used inside LaterOnProvider');
  }
  return ctx;
}

function buildCsvExport(reminders: Reminder[], categories: Category[]): string {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const escape = (v: unknown) => {
    const str = v == null ? '' : String(v);
    return `"${str.replace(/"/g, '""')}"`;
  };
  const headers = [
    'id',
    'title',
    'description',
    'status',
    'priority',
    'category',
    'scheduled_at',
    'timezone',
    'recurrence',
    'source_type',
    'original_transcription',
    'detected_language',
    'created_at',
    'completed_at',
  ];
  const rows = reminders.map((r) =>
    [
      r.id,
      r.title,
      r.description ?? '',
      r.status,
      r.priority,
      r.categoryId ? catMap.get(r.categoryId) ?? '' : '',
      r.scheduledAt ?? '',
      r.timezone,
      r.recurrenceRule ? JSON.stringify(r.recurrenceRule) : '',
      r.sourceType,
      r.originalTranscription ?? '',
      r.detectedLanguage ?? '',
      r.createdAt,
      r.completedAt ?? '',
    ]
      .map(escape)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function LaterOnProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [timezone, setTimezone] = useState('UTC');
  const [isOnline, setIsOnline] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local-only');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [theme, setThemeState] = useState<ThemeMode>('system');
  const [preferredLanguage, setPreferredLanguageState] = useState<SupportedLanguage | 'auto'>('auto');
  const [preferOfflineSpeech, setPreferOfflineSpeechState] = useState<boolean>(true);
  const [defaultSnoozeMinutes, setDefaultSnoozeMinutesState] = useState<number>(10);
  const [notificationPermission, setNotificationPermission] = useState<WebNotificationPermission>('default');
  const [rescheduleTargetId, setRescheduleTargetId] = useState<string | null>(null);
  const [selectedReminderId, setSelectedReminderId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const supabaseAvailable = isSupabaseConfigured();
  const activeUserId = user?.id ?? LOCAL_USER_ID;
  const activeUserIdRef = useRef(activeUserId);
  activeUserIdRef.current = activeUserId;
  const deviceIdRef = useRef('web-init');

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = generateId();
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const ensureDefaultCategories = useCallback(async (uid: string): Promise<Category[]> => {
    const existing = await webDb.getCategories(uid);
    if (existing.length > 0) return existing;
    const seededKey = `defaultCatsSeeded:${uid}`;
    const alreadySeeded = await webDb.getMeta<boolean>(seededKey);
    if (alreadySeeded) return existing;

    const ts = nowIso();
    const created: Category[] = DEFAULT_CATEGORIES.map((def) => ({
      id: generateId(),
      userId: uid,
      name: def.name,
      color: def.color,
      icon: def.icon,
      isDefault: true,
      sortOrder: def.sortOrder,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    }));

    for (const cat of created) {
      await webDb.upsertCategory(cat);
    }
    await webDb.setMeta(seededKey, true);
    return created;
  }, []);

  const refreshFromDb = useCallback(
    async (uid: string) => {
      const [rems, cats, queue, lastSync] = await Promise.all([
        webDb.getReminders(uid),
        ensureDefaultCategories(uid),
        webDb.getSyncQueue(),
        webDb.getLastSyncedAt(uid),
      ]);
      setReminders(rems);
      setCategories(cats);
      setSyncQueue(queue);
      setLastSyncedAt(lastSync);
    },
    [ensureDefaultCategories]
  );

  // Sync cycle with Supabase when authenticated and online
  const syncNow = useCallback(async () => {
    const transport = getWebSyncTransport();
    if (!supabaseAvailable || !transport || !user) {
      setSyncStatus('local-only');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const res = await runSyncCycle(user.id, webDb, transport, deviceIdRef.current);
      await refreshFromDb(user.id);
      if (res.failed > 0) {
        setSyncStatus('error');
        setSyncError(res.errors[0] ?? 'Some changes failed to sync.');
      } else {
        setSyncStatus('synced');
        setLastSyncedAt(res.syncedAt);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed.';
      setSyncStatus('error');
      setSyncError(msg);
    }
  }, [supabaseAvailable, user, refreshFromDb]);

  // Apply theme class to document
  const applyTheme = useCallback((mode: ThemeMode) => {
    if (typeof window === 'undefined') return;
    const isDark =
      mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      setThemeState(mode);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(THEME_KEY, mode);
      }
      applyTheme(mode);
    },
    [applyTheme]
  );

  const setPreferredLanguage = useCallback((lang: SupportedLanguage | 'auto') => {
    setPreferredLanguageState(lang);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LANG_KEY, lang);
    }
  }, []);

  const setPreferOfflineSpeech = useCallback((val: boolean) => {
    setPreferOfflineSpeechState(val);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(PREFER_OFFLINE_KEY, String(val));
    }
  }, []);

  const setDefaultSnoozeMinutes = useCallback((mins: number) => {
    const clamped = Math.max(1, Math.min(240, Math.round(mins)));
    setDefaultSnoozeMinutesState(clamped);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEFAULT_SNOOZE_KEY, String(clamped));
    }
  }, []);

  // Append event helper
  const recordEvent = useCallback(
    async (
      reminderId: string,
      uid: string,
      eventType: ReminderEventType,
      previousValue: Record<string, unknown> | null,
      newValue: Record<string, unknown> | null
    ) => {
      const evt: ReminderEvent = {
        id: generateId(),
        reminderId,
        userId: uid,
        eventType,
        previousValue,
        newValue,
        deviceId: deviceIdRef.current,
        createdAt: nowIso(),
      };
      await webDb.appendEvent(evt);
      if (supabaseAvailable && uid !== LOCAL_USER_ID) {
        await webDb.enqueueSync({
          idempotencyKey: `evt-${evt.id}`,
          entityType: 'event',
          entityId: evt.id,
          operation: 'upsert',
          payload: evt as unknown as Record<string, unknown>,
        });
      }
    },
    [supabaseAvailable]
  );

  // Reminder CRUD operations
  const createReminder = useCallback(
    async (
      input: CreateReminderInput,
      options?: { allowDuplicate?: boolean }
    ): Promise<{ reminder: Reminder; duplicateOf?: Reminder }> => {
      const uid = activeUserIdRef.current;
      const existing = await webDb.getReminders(uid);
      if (!options?.allowDuplicate) {
        const dup = findLikelyDuplicate(existing, input.title, input.scheduledAt ?? null, 90_000);
        if (dup) {
          pushToast({
            message: `A similar reminder ("${dup.title}") was just added.`,
            variant: 'warning',
          });
          return { reminder: dup, duplicateOf: dup };
        }
      }

      const ts = nowIso();
      const tz = input.timezone ?? timezone;
      const scheduledAt = input.scheduledAt ?? null;
      const status = scheduledAt
        ? new Date(scheduledAt).getTime() <= Date.now()
          ? 'overdue'
          : 'scheduled'
        : 'inbox';

      const reminder: Reminder = {
        id: generateId(),
        userId: uid,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        categoryId: input.categoryId ?? null,
        tags: input.tags ?? [],
        priority: input.priority ?? 'none',
        scheduledAt,
        timezone: tz,
        status,
        recurrenceRule: input.recurrenceRule ?? null,
        sourceType: input.sourceType ?? 'manual',
        originalTranscription: input.originalTranscription ?? null,
        detectedLanguage: input.detectedLanguage ?? null,
        snoozedUntil: null,
        snoozeCount: 0,
        version: 1,
        fieldTimestamps: {
          title: ts,
          scheduledAt: ts,
          status: ts,
          priority: ts,
          categoryId: ts,
          recurrenceRule: ts,
        },
        deviceId: deviceIdRef.current,
        createdAt: ts,
        updatedAt: ts,
        completedAt: null,
        archivedAt: null,
        deletedAt: null,
      };

      await webDb.upsertReminder(reminder);
      await recordEvent(reminder.id, uid, 'created', null, {
        title: reminder.title,
        scheduledAt: reminder.scheduledAt,
        sourceType: reminder.sourceType,
      });

      if (supabaseAvailable && uid !== LOCAL_USER_ID) {
        await webDb.enqueueSync({
          idempotencyKey: `rem-${reminder.id}-v${reminder.version}`,
          entityType: 'reminder',
          entityId: reminder.id,
          operation: 'upsert',
          payload: reminder as unknown as Record<string, unknown>,
        });
      }

      await refreshFromDb(uid);
      if (supabaseAvailable && user && isOnline) {
        void syncNow();
      }
      return { reminder };
    },
    [timezone, recordEvent, refreshFromDb, supabaseAvailable, user, isOnline, syncNow, pushToast]
  );

  const updateReminder = useCallback(
    async (
      id: string,
      patch: UpdateReminderInput,
      eventType: ReminderEventType = 'updated'
    ): Promise<Reminder | null> => {
      const existing = await webDb.getReminderById(id);
      if (!existing) return null;
      const uid = existing.userId;
      const ts = nowIso();
      const fieldTimestamps = { ...(existing.fieldTimestamps ?? {}) };
      for (const key of Object.keys(patch) as Array<keyof UpdateReminderInput>) {
        if (key !== 'snoozeCount') {
          fieldTimestamps[key as MergeableReminderField] = ts;
        }
      }

      let nextStatus = patch.status ?? existing.status;
      if (patch.scheduledAt !== undefined && patch.status === undefined && existing.status !== 'completed' && existing.status !== 'archived' && existing.status !== 'deleted') {
        if (patch.scheduledAt === null) {
          nextStatus = 'inbox';
        } else {
          nextStatus = new Date(patch.scheduledAt).getTime() <= Date.now() ? 'overdue' : 'scheduled';
        }
        fieldTimestamps.status = ts;
      }

      const updated: Reminder = {
        ...existing,
        ...patch,
        status: nextStatus,
        version: existing.version + 1,
        fieldTimestamps,
        deviceId: deviceIdRef.current,
        updatedAt: ts,
      };

      await webDb.upsertReminder(updated);
      await recordEvent(
        id,
        uid,
        eventType,
        { status: existing.status, scheduledAt: existing.scheduledAt, title: existing.title },
        { status: updated.status, scheduledAt: updated.scheduledAt, title: updated.title }
      );

      if (supabaseAvailable && uid !== LOCAL_USER_ID) {
        await webDb.enqueueSync({
          idempotencyKey: `rem-${updated.id}-v${updated.version}`,
          entityType: 'reminder',
          entityId: updated.id,
          operation: 'upsert',
          payload: updated as unknown as Record<string, unknown>,
        });
      }

      await refreshFromDb(activeUserIdRef.current);
      if (supabaseAvailable && user && isOnline) {
        void syncNow();
      }
      return updated;
    },
    [recordEvent, refreshFromDb, supabaseAvailable, user, isOnline, syncNow]
  );

  const completeReminder = useCallback(
    async (id: string) => {
      stopReminderAlert();
      const existing = await webDb.getReminderById(id);
      if (!existing) return;
      const completedAt = nowIso();

      await updateReminder(
        id,
        { status: 'completed', completedAt, snoozedUntil: null },
        'completed'
      );

      // If recurring, schedule the next occurrence automatically.
      if (existing.recurrenceRule) {
        const baseIso = existing.scheduledAt ?? completedAt;
        const nextIso = computeNextOccurrence(baseIso, existing.recurrenceRule, existing.timezone);
        if (nextIso) {
          const nextRem = await createReminder(
            {
              title: existing.title,
              description: existing.description,
              categoryId: existing.categoryId,
              tags: existing.tags,
              priority: existing.priority,
              scheduledAt: nextIso,
              timezone: existing.timezone,
              recurrenceRule: existing.recurrenceRule,
              sourceType: existing.sourceType,
              originalTranscription: existing.originalTranscription,
              detectedLanguage: existing.detectedLanguage,
            },
            { allowDuplicate: true }
          );
          await recordEvent(nextRem.reminder.id, existing.userId, 'recurrence_advanced', { previousReminderId: existing.id }, { scheduledAt: nextIso });
          pushToast({
            message: `Completed "${existing.title}". Next occurrence scheduled.`,
            variant: 'success',
          });
          return;
        }
      }

      pushToast({
        message: `Completed "${existing.title}"`,
        variant: 'success',
        actionLabel: 'Undo',
        onAction: () => {
          void updateReminder(
            id,
            {
              status: existing.scheduledAt
                ? new Date(existing.scheduledAt).getTime() <= Date.now()
                  ? 'overdue'
                  : 'scheduled'
                : 'inbox',
              completedAt: null,
            },
            'reopened'
          );
        },
      });
    },
    [updateReminder, createReminder, recordEvent, pushToast]
  );

  const reopenReminder = useCallback(
    async (id: string) => {
      const existing = await webDb.getReminderById(id);
      if (!existing) return;
      const trigger = getEffectiveTriggerTime(existing);
      const nextStatus = trigger
        ? new Date(trigger).getTime() <= Date.now()
          ? 'overdue'
          : 'scheduled'
        : 'inbox';
      await updateReminder(id, { status: nextStatus, completedAt: null, archivedAt: null }, 'reopened');
      pushToast({ message: `Reopened "${existing.title}"`, variant: 'info' });
    },
    [updateReminder, pushToast]
  );

  const snoozeReminder = useCallback(
    async (id: string, minutes: number) => {
      stopReminderAlert();
      const existing = await webDb.getReminderById(id);
      if (!existing) return;
      const snoozedUntil = computeSnoozeTime(minutes);
      await updateReminder(
        id,
        {
          status: 'scheduled',
          snoozedUntil,
          snoozeCount: (existing.snoozeCount ?? 0) + 1,
        },
        'snoozed'
      );
      pushToast({ message: `Snoozed for ${minutes} min`, variant: 'info' });
    },
    [updateReminder, pushToast]
  );

  const rescheduleReminder = useCallback(
    async (id: string, scheduledAt: string) => {
      const nextStatus = new Date(scheduledAt).getTime() <= Date.now() ? 'overdue' : 'scheduled';
      await updateReminder(
        id,
        {
          scheduledAt,
          snoozedUntil: null,
          status: nextStatus,
        },
        'rescheduled'
      );
      pushToast({ message: 'Reminder rescheduled', variant: 'success' });
    },
    [updateReminder, pushToast]
  );

  const archiveReminder = useCallback(
    async (id: string) => {
      await updateReminder(id, { status: 'archived', archivedAt: nowIso() }, 'archived');
      pushToast({ message: 'Reminder archived', variant: 'info' });
    },
    [updateReminder, pushToast]
  );

  const deleteReminder = useCallback(
    async (id: string) => {
      const existing = await webDb.getReminderById(id);
      if (!existing) return;
      if (supabaseAvailable && existing.userId !== LOCAL_USER_ID) {
        await updateReminder(id, { status: 'deleted', deletedAt: nowIso() }, 'deleted');
      } else {
        await webDb.deleteReminderPermanently(id);
        await refreshFromDb(activeUserIdRef.current);
      }
      if (selectedReminderId === id) setSelectedReminderId(null);
      pushToast({ message: 'Reminder deleted', variant: 'info' });
    },
    [supabaseAvailable, updateReminder, refreshFromDb, selectedReminderId, pushToast]
  );

  const getReminderEvents = useCallback(async (reminderId: string) => {
    return webDb.getEventsForReminder(reminderId);
  }, []);

  // Category CRUD
  const createCategory = useCallback(
    async (input: { name: string; color: string; icon: CategoryIconName }): Promise<Category> => {
      const uid = activeUserIdRef.current;
      const ts = nowIso();
      const cat: Category = {
        id: generateId(),
        userId: uid,
        name: input.name.trim(),
        color: input.color,
        icon: input.icon,
        isDefault: false,
        sortOrder: categories.length + 1,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      };
      await webDb.upsertCategory(cat);
      if (supabaseAvailable && uid !== LOCAL_USER_ID) {
        await webDb.enqueueSync({
          idempotencyKey: `cat-${cat.id}-${ts}`,
          entityType: 'category',
          entityId: cat.id,
          operation: 'upsert',
          payload: cat as unknown as Record<string, unknown>,
        });
      }
      await refreshFromDb(uid);
      if (supabaseAvailable && user && isOnline) void syncNow();
      return cat;
    },
    [categories.length, supabaseAvailable, refreshFromDb, user, isOnline, syncNow]
  );

  const updateCategory = useCallback(
    async (id: string, patch: Partial<Pick<Category, 'name' | 'color' | 'icon'>>) => {
      const uid = activeUserIdRef.current;
      const existing = categories.find((c) => c.id === id);
      if (!existing) return;
      const updated: Category = { ...existing, ...patch, updatedAt: nowIso() };
      await webDb.upsertCategory(updated);
      if (supabaseAvailable && uid !== LOCAL_USER_ID) {
        await webDb.enqueueSync({
          idempotencyKey: `cat-${updated.id}-${updated.updatedAt}`,
          entityType: 'category',
          entityId: updated.id,
          operation: 'upsert',
          payload: updated as unknown as Record<string, unknown>,
        });
      }
      await refreshFromDb(uid);
      if (supabaseAvailable && user && isOnline) void syncNow();
    },
    [categories, supabaseAvailable, refreshFromDb, user, isOnline, syncNow]
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      const uid = activeUserIdRef.current;
      const existing = categories.find((c) => c.id === id);
      if (!existing) return;
      // Detach category from reminders without deleting reminders
      const all = await webDb.getReminders(uid);
      for (const rem of all) {
        if (rem.categoryId === id) {
          await updateReminder(rem.id, { categoryId: null }, 'updated');
        }
      }
      if (supabaseAvailable && uid !== LOCAL_USER_ID) {
        const soft: Category = { ...existing, deletedAt: nowIso(), updatedAt: nowIso() };
        await webDb.upsertCategory(soft);
        await webDb.enqueueSync({
          idempotencyKey: `cat-del-${id}-${soft.updatedAt}`,
          entityType: 'category',
          entityId: id,
          operation: 'upsert',
          payload: soft as unknown as Record<string, unknown>,
        });
      } else {
        await webDb.deleteCategoryPermanently(id);
      }
      await refreshFromDb(uid);
    },
    [categories, supabaseAvailable, updateReminder, refreshFromDb]
  );

  // Notifications
  const requestNotifications = useCallback(async () => {
    unlockNotificationAudio();
    const perm = await requestNotificationPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      await registerServiceWorker();
      playReminderVoiceAlert();
      pushToast({ message: 'Notifications enabled.', variant: 'success' });
    } else if (perm === 'denied') {
      pushToast({
        message: 'Notifications are blocked in your browser settings.',
        variant: 'warning',
      });
    }
    return perm;
  }, [pushToast]);

  const sendTestNotification = useCallback(async () => {
    const perm = notificationPermission === 'granted' ? 'granted' : await requestNotifications();
    if (perm !== 'granted') return false;
    const sample: Reminder = {
      id: 'test-notif',
      userId: activeUserIdRef.current,
      title: 'Notifications are working',
      description: 'You will receive alerts here when scheduled reminders are due.',
      categoryId: null,
      tags: [],
      priority: 'none',
      scheduledAt: nowIso(),
      timezone,
      status: 'scheduled',
      recurrenceRule: null,
      sourceType: 'manual',
      originalTranscription: null,
      detectedLanguage: 'en',
      snoozedUntil: null,
      snoozeCount: 0,
      version: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      completedAt: null,
      archivedAt: null,
      deletedAt: null,
    };
    const ok = await showReminderNotification(sample, { isTest: true });
    if (ok) {
      pushToast({ message: 'Test notification sent.', variant: 'success' });
    } else {
      pushToast({ message: 'Could not display test notification.', variant: 'error' });
    }
    return ok;
  }, [notificationPermission, requestNotifications, timezone, pushToast]);

  // Auth helpers
  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const client = getWebSupabaseClient();
    if (!client) return { error: 'Supabase is not configured. Add env vars to enable cloud accounts.' };
    const { error } = await client.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string, displayName: string) => {
    const client = getWebSupabaseClient();
    if (!client) return { error: 'Supabase is not configured. Add env vars to enable cloud accounts.' };
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: displayName } },
    });
    if (error) return { error: error.message };
    return { error: null, needsConfirmation: !data.session };
  }, []);

  const signInWithOAuth = useCallback(async (provider: 'google' | 'apple') => {
    const client = getWebSupabaseClient();
    if (!client) return { error: 'Supabase is not configured. Add env vars to enable cloud accounts.' };
    const { error } = await client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    return { error: error?.message ?? null };
  }, []);

  const signOut = useCallback(async () => {
    const client = getWebSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setUser(null);
    setSyncStatus('local-only');
    await refreshFromDb(LOCAL_USER_ID);
    pushToast({ message: 'Signed out. Switched to local mode.', variant: 'info' });
  }, [refreshFromDb, pushToast]);

  const exportAllData = useCallback(
    async (format: 'json' | 'csv') => {
      const uid = activeUserIdRef.current;
      const [rems, cats, events] = await Promise.all([
        webDb.getReminders(uid),
        webDb.getCategories(uid),
        webDb.getAllEvents(uid),
      ]);
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        downloadFile(`lateron-export-${stamp}.csv`, buildCsvExport(rems, cats), 'text/csv;charset=utf-8');
      } else {
        const payload = {
          exportedAt: nowIso(),
          app: 'LaterOn',
          version: 1,
          categories: cats,
          reminders: rems,
          reminderEvents: events,
        };
        downloadFile(`lateron-export-${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json');
      }
      pushToast({ message: `Exported ${rems.length} reminders as ${format.toUpperCase()}.`, variant: 'success' });
    },
    [pushToast]
  );

  const clearAllLocalData = useCallback(async () => {
    await webDb.clearAllLocalData();
    await refreshFromDb(activeUserIdRef.current);
    pushToast({ message: 'Local data cleared.', variant: 'info' });
  }, [refreshFromDb, pushToast]);

  const deleteCloudAccount = useCallback(async () => {
    const client = getWebSupabaseClient();
    if (!client || !user) return { error: 'No cloud account is signed in.' };
    const { error } = await client.rpc('delete_user_account');
    if (error) return { error: error.message };
    await webDb.clearAllLocalData();
    await client.auth.signOut();
    setUser(null);
    setSyncStatus('local-only');
    await refreshFromDb(LOCAL_USER_ID);
    pushToast({ message: 'Account and cloud data deleted.', variant: 'info' });
    return { error: null };
  }, [user, refreshFromDb, pushToast]);

  // Initial hydration
  useEffect(() => {
    deviceIdRef.current = getOrCreateWebDeviceId();
    setTimezone(getLocalTimezone());
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    setNotificationPermission(getNotificationPermission());
    void registerServiceWorker();

    if (typeof window !== 'undefined') {
      const savedTheme = (window.localStorage.getItem(THEME_KEY) as ThemeMode | null) ?? 'system';
      setThemeState(savedTheme);
      applyTheme(savedTheme);

      const savedLang = (window.localStorage.getItem(LANG_KEY) as SupportedLanguage | 'auto' | null) ?? 'auto';
      setPreferredLanguageState(savedLang);

      const savedOff = window.localStorage.getItem(PREFER_OFFLINE_KEY);
      if (savedOff !== null) setPreferOfflineSpeechState(savedOff === 'true');

      const savedSnooze = window.localStorage.getItem(DEFAULT_SNOOZE_KEY);
      if (savedSnooze) {
        const parsed = Number(savedSnooze);
        if (Number.isFinite(parsed) && parsed >= 1) setDefaultSnoozeMinutesState(parsed);
      }
    }

    const bootstrap = async () => {
      const client = getWebSupabaseClient();
      if (client) {
        const { data } = await client.auth.getSession();
        const sessionUser = data.session?.user;
        if (sessionUser) {
          setUser({
            id: sessionUser.id,
            email: sessionUser.email ?? '',
            displayName:
              (sessionUser.user_metadata?.['full_name'] as string | undefined) ||
              sessionUser.email?.split('@')[0] ||
              'User',
            avatarUrl: (sessionUser.user_metadata?.['avatar_url'] as string | undefined) ?? null,
            preferredLanguage: 'auto',
            defaultSnoozeMinutes: 10,
            timezone: getLocalTimezone(),
            createdAt: sessionUser.created_at,
          });
          await webDb.migrateLocalUserData(LOCAL_USER_ID, sessionUser.id);
          await refreshFromDb(sessionUser.id);
          setReady(true);
          return;
        }
      }
      await refreshFromDb(LOCAL_USER_ID);
      setReady(true);
    };

    void bootstrap();
  }, [applyTheme, refreshFromDb]);

  // Listen to Supabase auth state changes & Realtime updates
  useEffect(() => {
    const client = getWebSupabaseClient();
    if (!client) return;

    const { data: authSub } = client.auth.onAuthStateChange(async (_event, session) => {
      const u = session?.user;
      if (u) {
        const profile: UserProfile = {
          id: u.id,
          email: u.email ?? '',
          displayName:
            (u.user_metadata?.['full_name'] as string | undefined) ||
            u.email?.split('@')[0] ||
            'User',
          avatarUrl: (u.user_metadata?.['avatar_url'] as string | undefined) ?? null,
          preferredLanguage: 'auto',
          defaultSnoozeMinutes: 10,
          timezone: getLocalTimezone(),
          createdAt: u.created_at,
        };
        setUser(profile);
        await webDb.migrateLocalUserData(LOCAL_USER_ID, u.id);
        await refreshFromDb(u.id);
      } else {
        setUser(null);
        setSyncStatus('local-only');
        await refreshFromDb(LOCAL_USER_ID);
      }
    });

    return () => {
      authSub.subscription.unsubscribe();
    };
  }, [refreshFromDb]);

  useEffect(() => {
    if (!user || !supabaseAvailable) return;
    void syncNow();

    const client = getWebSupabaseClient();
    if (!client) return;

    const channel = client
      .channel(`lateron-realtime-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reminders', filter: `user_id=eq.${user.id}` },
        async (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) await webDb.deleteReminderPermanently(oldId);
          } else {
            const remote = rowToReminder(payload.new as ReminderRow);
            const local = await webDb.getReminderById(remote.id);
            const merged = local ? resolveReminderConflict(local, remote).merged : remote;
            await webDb.upsertReminder(merged);
          }
          await refreshFromDb(user.id);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories', filter: `user_id=eq.${user.id}` },
        async (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) await webDb.deleteCategoryPermanently(oldId);
          } else {
            const remote = rowToCategory(payload.new as CategoryRow);
            await webDb.upsertCategory(remote);
          }
          await refreshFromDb(user.id);
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [user, supabaseAvailable, syncNow, refreshFromDb]);

  // Listen to online/offline & system theme changes
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (user && supabaseAvailable) void syncNow();
    };
    const handleOffline = () => {
      setIsOnline(false);
      if (user && supabaseAvailable) setSyncStatus('offline');
    };
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleScheme = () => {
      if (theme === 'system') applyTheme('system');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    mq.addEventListener('change', handleScheme);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      mq.removeEventListener('change', handleScheme);
    };
  }, [user, supabaseAvailable, syncNow, theme, applyTheme]);

  // Listen to Service Worker notification actions
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; action?: string; reminderId?: string } | undefined;
      if (!data || data.type !== 'LATERON_NOTIFICATION_ACTION' || !data.reminderId) return;
      const id = data.reminderId;
      switch (data.action) {
        case 'complete':
          void completeReminder(id);
          break;
        case 'snooze-5':
          void snoozeReminder(id, 5);
          break;
        case 'snooze-10':
          void snoozeReminder(id, 10);
          break;
        case 'reschedule':
          setRescheduleTargetId(id);
          break;
        default:
          setSelectedReminderId(id);
          break;
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [completeReminder, snoozeReminder]);

  // Unlock audio on first user gesture so due alerts can speak reliably
  useEffect(() => {
    const unlock = () => {
      unlockNotificationAudio();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Periodic live clock tick + local notification & voice alert reconciliation (every 5s)
  useEffect(() => {
    if (!ready) return;

    const checkDue = () => {
      const current = new Date();
      setNow(current);

      for (const r of reminders) {
        const effStatus = getEffectiveReminderStatus(r, current);
        if (effStatus !== 'overdue') continue;
        const trigger = getEffectiveTriggerTime(r);
        if (!trigger) continue;
        // Fire alert for items due within the last 24 hours that haven't alerted yet
        const ageMs = current.getTime() - new Date(trigger).getTime();
        if (ageMs >= 0 && ageMs <= 24 * 60 * 60 * 1000 && !hasAlreadyNotified(r)) {
          void showReminderNotification(r);
        }
      }
    };

    checkDue();
    const timer = window.setInterval(checkDue, 5_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkDue();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ready, reminders]);

  const stats = useMemo(
    () => computeReminderStats(reminders, categories, now, timezone),
    [reminders, categories, now, timezone]
  );

  const value: LaterOnContextValue = {
    ready,
    now,
    timezone,
    isOnline,
    supabaseAvailable,
    user,
    reminders,
    categories,
    stats,
    syncStatus,
    syncError,
    lastSyncedAt,
    pendingSyncCount: syncQueue.length,
    syncQueue,
    theme,
    setTheme,
    preferredLanguage,
    setPreferredLanguage,
    preferOfflineSpeech,
    setPreferOfflineSpeech,
    defaultSnoozeMinutes,
    setDefaultSnoozeMinutes,
    notificationPermission,
    requestNotifications,
    sendTestNotification,
    createReminder,
    updateReminder,
    completeReminder,
    reopenReminder,
    snoozeReminder,
    rescheduleReminder,
    archiveReminder,
    deleteReminder,
    getReminderEvents,
    createCategory,
    updateCategory,
    deleteCategory,
    signInWithEmail,
    signUpWithEmail,
    signInWithOAuth,
    signOut,
    syncNow,
    exportAllData,
    clearAllLocalData,
    deleteCloudAccount,
    rescheduleTargetId,
    setRescheduleTargetId,
    selectedReminderId,
    setSelectedReminderId,
    toasts,
    pushToast,
    dismissToast,
  };

  return <LaterOnContext.Provider value={value}>{children}</LaterOnContext.Provider>;
}

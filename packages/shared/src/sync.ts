import type {
  Category,
  MergeableReminderField,
  Reminder,
  ReminderEvent,
  SyncQueueItem,
  SyncResult,
} from './types.js';
import { generateId, nowIso } from './id.js';

/**
 * Storage repository interface implemented by:
 * - Web: IndexedDB repository (`apps/web/src/lib/db.ts`)
 * - Mobile: SQLite repository (`apps/mobile/src/db/sqliteRepository.ts`)
 * - Tests: In-memory repository
 */
export interface ReminderRepository {
  getReminders(userId: string): Promise<Reminder[]>;
  getReminderById(id: string): Promise<Reminder | null>;
  upsertReminder(reminder: Reminder): Promise<void>;
  deleteReminderPermanently(id: string): Promise<void>;

  getCategories(userId: string): Promise<Category[]>;
  upsertCategory(category: Category): Promise<void>;
  deleteCategoryPermanently(id: string): Promise<void>;

  getEventsForReminder(reminderId: string): Promise<ReminderEvent[]>;
  getAllEvents(userId: string): Promise<ReminderEvent[]>;
  appendEvent(event: ReminderEvent): Promise<void>;

  getSyncQueue(): Promise<SyncQueueItem[]>;
  enqueueSync(item: Omit<SyncQueueItem, 'id' | 'attempts' | 'lastError' | 'createdAt' | 'updatedAt'>): Promise<SyncQueueItem>;
  markSyncItemCompleted(id: string): Promise<void>;
  markSyncItemFailed(id: string, error: string): Promise<void>;
  clearSyncQueue(): Promise<void>;

  getLastSyncedAt(userId: string): Promise<string | null>;
  setLastSyncedAt(userId: string, iso: string): Promise<void>;
}

/**
 * Cloud transport interface (implemented by Supabase adapter).
 */
export interface CloudSyncTransport {
  pushQueueItem(item: SyncQueueItem): Promise<void>;
  pullChangesSince(userId: string, sinceIso: string | null): Promise<{
    reminders: Reminder[];
    categories: Category[];
    events: ReminderEvent[];
    serverTime: string;
  }>;
}

const MERGEABLE_FIELDS: ReadonlyArray<MergeableReminderField> = [
  'title',
  'description',
  'categoryId',
  'tags',
  'priority',
  'scheduledAt',
  'timezone',
  'status',
  'recurrenceRule',
  'snoozedUntil',
  'completedAt',
  'archivedAt',
  'deletedAt',
];

export interface ConflictResolutionOutcome {
  merged: Reminder;
  hadConflict: boolean;
  conflictingFields: MergeableReminderField[];
  winnerSummary: string;
}

/**
 * Deterministic field-aware conflict resolution between a local and remote reminder.
 * Guarantees:
 * - Never silently discards user-created reminders.
 * - Merges non-conflicting field updates (e.g., completing on laptop while changing category on phone).
 * - For same-field conflicts, picks the newer field timestamp (falling back to updatedAt, then higher version).
 */
export function resolveReminderConflict(local: Reminder, remote: Reminder): ConflictResolutionOutcome {
  const localUpdatedMs = new Date(local.updatedAt).getTime();
  const remoteUpdatedMs = new Date(remote.updatedAt).getTime();
  const merged: Reminder = {
    ...(remoteUpdatedMs >= localUpdatedMs ? remote : local),
    fieldTimestamps: { ...(local.fieldTimestamps ?? {}), ...(remote.fieldTimestamps ?? {}) },
  };

  const conflictingFields: MergeableReminderField[] = [];
  const winners: string[] = [];

  for (const field of MERGEABLE_FIELDS) {
    const localVal = local[field];
    const remoteVal = remote[field];
    if (JSON.stringify(localVal) === JSON.stringify(remoteVal)) {
      continue;
    }

    const localTs = local.fieldTimestamps?.[field] ?? local.updatedAt;
    const remoteTs = remote.fieldTimestamps?.[field] ?? remote.updatedAt;
    const localMs = new Date(localTs).getTime();
    const remoteMs = new Date(remoteTs).getTime();

    conflictingFields.push(field);

    let pickLocal: boolean;
    if (localMs !== remoteMs) {
      pickLocal = localMs > remoteMs;
    } else if (local.version !== remote.version) {
      pickLocal = local.version > remote.version;
    } else {
      // Deterministic tie-breaker: preserve active/completed over accidental overwrite
      if (field === 'status' && local.status !== 'deleted' && remote.status === 'deleted') {
        pickLocal = true;
      } else {
        pickLocal = false;
      }
    }

    // Mutate field via controlled record assignment
    (merged as unknown as Record<string, unknown>)[field] = pickLocal ? localVal : remoteVal;
    merged.fieldTimestamps![field] = pickLocal ? localTs : remoteTs;
    winners.push(`${field}:${pickLocal ? 'local' : 'remote'}`);
  }

  merged.version = Math.max(local.version, remote.version) + (conflictingFields.length > 0 ? 1 : 0);
  merged.updatedAt =
    remoteUpdatedMs > localUpdatedMs ? remote.updatedAt : local.updatedAt;

  // Keep status and completedAt consistent so a merged completed reminder never loses completedAt.
  if (merged.status === 'completed' && !merged.completedAt) {
    merged.completedAt = remote.completedAt ?? local.completedAt ?? merged.updatedAt;
  } else if (merged.status !== 'completed' && merged.status !== 'archived' && merged.status !== 'deleted') {
    merged.completedAt = null;
  }

  // Keep earliest createdAt and preserve original transcription if either side has it.
  if (new Date(local.createdAt).getTime() < new Date(remote.createdAt).getTime()) {
    merged.createdAt = local.createdAt;
  }
  if (!merged.originalTranscription && local.originalTranscription) {
    merged.originalTranscription = local.originalTranscription;
  } else if (!merged.originalTranscription && remote.originalTranscription) {
    merged.originalTranscription = remote.originalTranscription;
  }

  return {
    merged,
    hadConflict: conflictingFields.length > 0,
    conflictingFields,
    winnerSummary: winners.length > 0 ? winners.join(', ') : 'identical',
  };
}

/**
 * Resolve category conflict by latest updatedAt timestamp.
 */
export function resolveCategoryConflict(local: Category, remote: Category): Category {
  const localMs = new Date(local.updatedAt).getTime();
  const remoteMs = new Date(remote.updatedAt).getTime();
  return remoteMs >= localMs ? remote : local;
}

/**
 * Deduplicate reminders by ID (retaining merged version) and guard against duplicate voice captures
 * created within a short window with identical title and scheduledAt.
 */
export function deduplicateReminders(reminders: Reminder[]): Reminder[] {
  const byId = new Map<string, Reminder>();
  for (const r of reminders) {
    const existing = byId.get(r.id);
    if (!existing) {
      byId.set(r.id, r);
    } else {
      byId.set(r.id, resolveReminderConflict(existing, r).merged);
    }
  }
  return Array.from(byId.values());
}

/**
 * Check if a candidate reminder matches an active duplicate created within `windowMs`.
 */
export function findLikelyDuplicate(
  existing: Reminder[],
  title: string,
  scheduledAt: string | null,
  windowMs: number = 60_000,
  now: Date = new Date()
): Reminder | null {
  const normTitle = title.trim().toLowerCase();
  return (
    existing.find((r) => {
      if (r.status === 'deleted' || r.status === 'archived' || r.status === 'completed') return false;
      if (r.title.trim().toLowerCase() !== normTitle) return false;
      if (r.scheduledAt !== scheduledAt) {
        if (!r.scheduledAt || !scheduledAt) return false;
        const diff = Math.abs(new Date(r.scheduledAt).getTime() - new Date(scheduledAt).getTime());
        if (diff > 60_000) return false;
      }
      const age = Math.abs(now.getTime() - new Date(r.createdAt).getTime());
      return age <= windowMs;
    }) ?? null
  );
}

/**
 * Run a full push-then-pull sync cycle with retry safety and conflict logging.
 */
export async function runSyncCycle(
  userId: string,
  repo: ReminderRepository,
  transport: CloudSyncTransport,
  deviceId: string
): Promise<SyncResult> {
  const result: SyncResult = {
    pushed: 0,
    pulled: 0,
    conflictsResolved: 0,
    failed: 0,
    errors: [],
    syncedAt: nowIso(),
  };

  // 1. Push pending local queue items in FIFO order
  const queue = await repo.getSyncQueue();
  const pendingEntityIds = new Set<string>();
  for (const item of queue) {
    pendingEntityIds.add(item.entityId);
    try {
      await transport.pushQueueItem(item);
      await repo.markSyncItemCompleted(item.id);
      pendingEntityIds.delete(item.entityId);
      result.pushed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await repo.markSyncItemFailed(item.id, msg);
      result.failed += 1;
      result.errors.push(`Push failed for ${item.entityType} ${item.entityId}: ${msg}`);
    }
  }

  // 2. Pull remote changes since last successful sync
  try {
    const since = await repo.getLastSyncedAt(userId);
    const remote = await transport.pullChangesSince(userId, since);

    for (const remoteCat of remote.categories) {
      const localCats = await repo.getCategories(userId);
      const localCat = localCats.find((c) => c.id === remoteCat.id);
      const winner = localCat ? resolveCategoryConflict(localCat, remoteCat) : remoteCat;
      await repo.upsertCategory(winner);
      result.pulled += 1;
    }

    for (const remoteRem of remote.reminders) {
      const localRem = await repo.getReminderById(remoteRem.id);
      if (!localRem) {
        await repo.upsertReminder(remoteRem);
        result.pulled += 1;
      } else {
        const outcome = resolveReminderConflict(localRem, remoteRem);
        await repo.upsertReminder(outcome.merged);
        result.pulled += 1;
        if (outcome.hadConflict) {
          result.conflictsResolved += 1;
          await repo.appendEvent({
            id: generateId(),
            reminderId: outcome.merged.id,
            userId,
            eventType: 'conflict_resolved',
            previousValue: { updatedAt: localRem.updatedAt, version: localRem.version },
            newValue: {
              updatedAt: outcome.merged.updatedAt,
              version: outcome.merged.version,
              fields: outcome.conflictingFields,
              summary: outcome.winnerSummary,
            },
            deviceId,
            createdAt: nowIso(),
          });
          // Re-enqueue merged state if local still had unpushed edits
          if (pendingEntityIds.has(localRem.id)) {
            await repo.enqueueSync({
              idempotencyKey: `conflict-${outcome.merged.id}-${outcome.merged.version}`,
              entityType: 'reminder',
              entityId: outcome.merged.id,
              operation: 'upsert',
              payload: outcome.merged as unknown as Record<string, unknown>,
            });
          }
        }
      }
    }

    for (const evt of remote.events) {
      await repo.appendEvent(evt);
    }

    await repo.setLastSyncedAt(userId, remote.serverTime);
    result.syncedAt = remote.serverTime;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    result.failed += 1;
    result.errors.push(`Pull failed: ${msg}`);
  }

  return result;
}

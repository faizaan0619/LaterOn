'use client';

import type {
  Category,
  Reminder,
  ReminderEvent,
  ReminderRepository,
  SyncQueueItem,
} from '@lateron/shared';
import { generateId, nowIso } from '@lateron/shared';

const DB_NAME = 'lateron_offline_v1';
const DB_VERSION = 1;

const STORES = {
  reminders: 'reminders',
  categories: 'categories',
  events: 'reminder_events',
  syncQueue: 'sync_queue',
  meta: 'meta',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.reminders)) {
        const store = db.createObjectStore(STORES.reminders, { keyPath: 'id' });
        store.createIndex('userId', 'userId', { unique: false });
        store.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.categories)) {
        const store = db.createObjectStore(STORES.categories, { keyPath: 'id' });
        store.createIndex('userId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.events)) {
        const store = db.createObjectStore(STORES.events, { keyPath: 'id' });
        store.createIndex('reminderId', 'reminderId', { unique: false });
        store.createIndex('userId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.syncQueue)) {
        const store = db.createObjectStore(STORES.syncQueue, { keyPath: 'id' });
        store.createIndex('idempotencyKey', 'idempotencyKey', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB.'));
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

/**
 * Persistent IndexedDB implementation of ReminderRepository for offline-first web usage.
 */
export class IndexedDbReminderRepository implements ReminderRepository {
  async getReminders(userId: string): Promise<Reminder[]> {
    const db = await openDb();
    const tx = db.transaction(STORES.reminders, 'readonly');
    const store = tx.objectStore(STORES.reminders);
    const idx = store.index('userId');
    const rows = (await reqToPromise(idx.getAll(userId))) as Reminder[];
    return rows.filter((r) => r.status !== 'deleted');
  }

  async getReminderById(id: string): Promise<Reminder | null> {
    const db = await openDb();
    const tx = db.transaction(STORES.reminders, 'readonly');
    const row = (await reqToPromise(tx.objectStore(STORES.reminders).get(id))) as Reminder | undefined;
    return row ?? null;
  }

  async upsertReminder(reminder: Reminder): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.reminders, 'readwrite');
    tx.objectStore(STORES.reminders).put(reminder);
    await txDone(tx);
  }

  async deleteReminderPermanently(id: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.reminders, 'readwrite');
    tx.objectStore(STORES.reminders).delete(id);
    await txDone(tx);
  }

  async getCategories(userId: string): Promise<Category[]> {
    const db = await openDb();
    const tx = db.transaction(STORES.categories, 'readonly');
    const rows = (await reqToPromise(tx.objectStore(STORES.categories).index('userId').getAll(userId))) as Category[];
    return rows
      .filter((c) => !c.deletedAt)
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99) || a.name.localeCompare(b.name));
  }

  async upsertCategory(category: Category): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.categories, 'readwrite');
    tx.objectStore(STORES.categories).put(category);
    await txDone(tx);
  }

  async deleteCategoryPermanently(id: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.categories, 'readwrite');
    tx.objectStore(STORES.categories).delete(id);
    await txDone(tx);
  }

  async getEventsForReminder(reminderId: string): Promise<ReminderEvent[]> {
    const db = await openDb();
    const tx = db.transaction(STORES.events, 'readonly');
    const rows = (await reqToPromise(
      tx.objectStore(STORES.events).index('reminderId').getAll(reminderId)
    )) as ReminderEvent[];
    return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getAllEvents(userId: string): Promise<ReminderEvent[]> {
    const db = await openDb();
    const tx = db.transaction(STORES.events, 'readonly');
    const rows = (await reqToPromise(
      tx.objectStore(STORES.events).index('userId').getAll(userId)
    )) as ReminderEvent[];
    return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async appendEvent(event: ReminderEvent): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.events, 'readwrite');
    tx.objectStore(STORES.events).put(event);
    await txDone(tx);
  }

  async getSyncQueue(): Promise<SyncQueueItem[]> {
    const db = await openDb();
    const tx = db.transaction(STORES.syncQueue, 'readonly');
    const rows = (await reqToPromise(tx.objectStore(STORES.syncQueue).getAll())) as SyncQueueItem[];
    return rows.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  async enqueueSync(
    item: Omit<SyncQueueItem, 'id' | 'attempts' | 'lastError' | 'createdAt' | 'updatedAt'>
  ): Promise<SyncQueueItem> {
    const db = await openDb();
    const tx = db.transaction(STORES.syncQueue, 'readwrite');
    const store = tx.objectStore(STORES.syncQueue);
    const existing = (await reqToPromise(
      store.index('idempotencyKey').get(item.idempotencyKey)
    )) as SyncQueueItem | undefined;
    if (existing) {
      await txDone(tx);
      return existing;
    }
    const ts = nowIso();
    const fullItem: SyncQueueItem = {
      ...item,
      id: generateId(),
      attempts: 0,
      lastError: null,
      createdAt: ts,
      updatedAt: ts,
    };
    store.put(fullItem);
    await txDone(tx);
    return fullItem;
  }

  async markSyncItemCompleted(id: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.syncQueue, 'readwrite');
    tx.objectStore(STORES.syncQueue).delete(id);
    await txDone(tx);
  }

  async markSyncItemFailed(id: string, error: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.syncQueue, 'readwrite');
    const store = tx.objectStore(STORES.syncQueue);
    const existing = (await reqToPromise(store.get(id))) as SyncQueueItem | undefined;
    if (existing) {
      existing.attempts += 1;
      existing.lastError = error;
      existing.updatedAt = nowIso();
      store.put(existing);
    }
    await txDone(tx);
  }

  async clearSyncQueue(): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.syncQueue, 'readwrite');
    tx.objectStore(STORES.syncQueue).clear();
    await txDone(tx);
  }

  async getLastSyncedAt(userId: string): Promise<string | null> {
    const db = await openDb();
    const tx = db.transaction(STORES.meta, 'readonly');
    const row = (await reqToPromise(tx.objectStore(STORES.meta).get(`lastSync:${userId}`))) as
      | { key: string; value: string }
      | undefined;
    return row?.value ?? null;
  }

  async setLastSyncedAt(userId: string, iso: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.meta, 'readwrite');
    tx.objectStore(STORES.meta).put({ key: `lastSync:${userId}`, value: iso });
    await txDone(tx);
  }

  async getMeta<T>(key: string): Promise<T | null> {
    const db = await openDb();
    const tx = db.transaction(STORES.meta, 'readonly');
    const row = (await reqToPromise(tx.objectStore(STORES.meta).get(key))) as
      | { key: string; value: T }
      | undefined;
    return row ? row.value : null;
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.meta, 'readwrite');
    tx.objectStore(STORES.meta).put({ key, value });
    await txDone(tx);
  }

  async clearAllLocalData(): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(
      [STORES.reminders, STORES.categories, STORES.events, STORES.syncQueue, STORES.meta],
      'readwrite'
    );
    tx.objectStore(STORES.reminders).clear();
    tx.objectStore(STORES.categories).clear();
    tx.objectStore(STORES.events).clear();
    tx.objectStore(STORES.syncQueue).clear();
    tx.objectStore(STORES.meta).clear();
    await txDone(tx);
  }

  /**
   * Re-assign all locally created guest data to an authenticated Supabase userId
   * so offline reminders created before signing in are never lost.
   */
  async migrateLocalUserData(fromUserId: string, toUserId: string): Promise<number> {
    if (fromUserId === toUserId) return 0;
    const reminders = await this.getReminders(fromUserId);
    const categories = await this.getCategories(fromUserId);
    const events = await this.getAllEvents(fromUserId);
    const ts = nowIso();

    for (const cat of categories) {
      const migrated: Category = { ...cat, userId: toUserId, updatedAt: ts };
      await this.upsertCategory(migrated);
      await this.enqueueSync({
        idempotencyKey: `migrate-cat-${migrated.id}-${toUserId}`,
        entityType: 'category',
        entityId: migrated.id,
        operation: 'upsert',
        payload: migrated as unknown as Record<string, unknown>,
      });
    }

    for (const rem of reminders) {
      const migrated: Reminder = { ...rem, userId: toUserId, updatedAt: ts };
      await this.upsertReminder(migrated);
      await this.enqueueSync({
        idempotencyKey: `migrate-rem-${migrated.id}-${toUserId}`,
        entityType: 'reminder',
        entityId: migrated.id,
        operation: 'upsert',
        payload: migrated as unknown as Record<string, unknown>,
      });
    }

    for (const evt of events) {
      const migrated: ReminderEvent = { ...evt, userId: toUserId };
      await this.appendEvent(migrated);
    }

    return reminders.length;
  }
}

export const webDb = new IndexedDbReminderRepository();

export function getOrCreateWebDeviceId(): string {
  if (typeof window === 'undefined') return 'web-ssr';
  const key = 'lateron_device_id';
  let existing = window.localStorage.getItem(key);
  if (!existing) {
    existing = `web-${generateId()}`;
    window.localStorage.setItem(key, existing);
  }
  return existing;
}

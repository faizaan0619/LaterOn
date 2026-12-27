import * as SQLite from 'expo-sqlite';
import {
  generateId,
  nowIso,
  type Category,
  type CategoryIconName,
  type RecurrenceRule,
  type Reminder,
  type ReminderEvent,
  type ReminderEventType,
  type ReminderPriority,
  type ReminderRepository,
  type ReminderSourceType,
  type ReminderStatus,
  type SupportedLanguage,
  type SyncOperationType,
  type SyncQueueItem,
  type SyncEntityType,
} from '@lateron/shared';

const DB_NAME = 'lateron.db';

/**
 * Persistent SQLite implementation of ReminderRepository for React Native / Expo.
 * Enables full offline-first capture, editing, completion, and sync queue durability.
 */
export class SqliteReminderRepository implements ReminderRepository {
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = this.initialize();
    }
    return this.dbPromise;
  }

  private async initialize(): Promise<SQLite.SQLiteDatabase> {
    const db = await SQLite.openDatabaseAsync(DB_NAME);
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        icon TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        category_id TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        priority TEXT NOT NULL DEFAULT 'none',
        scheduled_at TEXT,
        timezone TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'inbox',
        recurrence_json TEXT,
        source_type TEXT NOT NULL DEFAULT 'manual',
        original_transcription TEXT,
        detected_language TEXT,
        snoozed_until TEXT,
        snooze_count INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        field_timestamps_json TEXT,
        device_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        archived_at TEXT,
        deleted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_reminders_user_status ON reminders(user_id, status, scheduled_at);

      CREATE TABLE IF NOT EXISTS reminder_events (
        id TEXT PRIMARY KEY,
        reminder_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        previous_value_json TEXT,
        new_value_json TEXT,
        device_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_reminder ON reminder_events(reminder_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS sync_queue (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT UNIQUE NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    return db;
  }

  private mapReminder(row: Record<string, unknown>): Reminder {
    return {
      id: String(row['id']),
      userId: String(row['user_id']),
      title: String(row['title']),
      description: row['description'] ? String(row['description']) : null,
      categoryId: row['category_id'] ? String(row['category_id']) : null,
      tags: JSON.parse(String(row['tags_json'] || '[]')) as string[],
      priority: String(row['priority']) as ReminderPriority,
      scheduledAt: row['scheduled_at'] ? String(row['scheduled_at']) : null,
      timezone: String(row['timezone']),
      status: String(row['status']) as ReminderStatus,
      recurrenceRule: row['recurrence_json']
        ? (JSON.parse(String(row['recurrence_json'])) as RecurrenceRule)
        : null,
      sourceType: String(row['source_type']) as ReminderSourceType,
      originalTranscription: row['original_transcription'] ? String(row['original_transcription']) : null,
      detectedLanguage: row['detected_language'] ? (String(row['detected_language']) as SupportedLanguage) : null,
      snoozedUntil: row['snoozed_until'] ? String(row['snoozed_until']) : null,
      snoozeCount: Number(row['snooze_count'] ?? 0),
      version: Number(row['version'] ?? 1),
      fieldTimestamps: row['field_timestamps_json']
        ? JSON.parse(String(row['field_timestamps_json']))
        : undefined,
      deviceId: row['device_id'] ? String(row['device_id']) : null,
      createdAt: String(row['created_at']),
      updatedAt: String(row['updated_at']),
      completedAt: row['completed_at'] ? String(row['completed_at']) : null,
      archivedAt: row['archived_at'] ? String(row['archived_at']) : null,
      deletedAt: row['deleted_at'] ? String(row['deleted_at']) : null,
    };
  }

  async getReminders(userId: string): Promise<Reminder[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM reminders WHERE user_id = ? AND status != 'deleted' ORDER BY COALESCE(snoozed_until, scheduled_at, '9999') ASC`,
      [userId]
    );
    return rows.map((r) => this.mapReminder(r));
  }

  async getReminderById(id: string): Promise<Reminder | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<Record<string, unknown>>(`SELECT * FROM reminders WHERE id = ?`, [id]);
    return row ? this.mapReminder(row) : null;
  }

  async upsertReminder(r: Reminder): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO reminders (
        id, user_id, title, description, category_id, tags_json, priority, scheduled_at, timezone,
        status, recurrence_json, source_type, original_transcription, detected_language,
        snoozed_until, snooze_count, version, field_timestamps_json, device_id,
        created_at, updated_at, completed_at, archived_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.id,
        r.userId,
        r.title,
        r.description,
        r.categoryId,
        JSON.stringify(r.tags),
        r.priority,
        r.scheduledAt,
        r.timezone,
        r.status,
        r.recurrenceRule ? JSON.stringify(r.recurrenceRule) : null,
        r.sourceType,
        r.originalTranscription,
        r.detectedLanguage,
        r.snoozedUntil,
        r.snoozeCount,
        r.version,
        JSON.stringify(r.fieldTimestamps ?? {}),
        r.deviceId ?? null,
        r.createdAt,
        r.updatedAt,
        r.completedAt,
        r.archivedAt,
        r.deletedAt,
      ]
    );
  }

  async deleteReminderPermanently(id: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(`DELETE FROM reminders WHERE id = ?`, [id]);
  }

  async getCategories(userId: string): Promise<Category[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM categories WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      [userId]
    );
    return rows.map((row) => ({
      id: String(row['id']),
      userId: String(row['user_id']),
      name: String(row['name']),
      color: String(row['color']),
      icon: String(row['icon']) as CategoryIconName,
      isDefault: Boolean(row['is_default']),
      sortOrder: Number(row['sort_order'] ?? 0),
      createdAt: String(row['created_at']),
      updatedAt: String(row['updated_at']),
      deletedAt: row['deleted_at'] ? String(row['deleted_at']) : null,
    }));
  }

  async upsertCategory(c: Category): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO categories (
        id, user_id, name, color, icon, is_default, sort_order, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        c.id,
        c.userId,
        c.name,
        c.color,
        c.icon,
        c.isDefault ? 1 : 0,
        c.sortOrder ?? 0,
        c.createdAt,
        c.updatedAt,
        c.deletedAt ?? null,
      ]
    );
  }

  async deleteCategoryPermanently(id: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(`DELETE FROM categories WHERE id = ?`, [id]);
  }

  async getEventsForReminder(reminderId: string): Promise<ReminderEvent[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM reminder_events WHERE reminder_id = ? ORDER BY created_at DESC`,
      [reminderId]
    );
    return rows.map((r) => ({
      id: String(r['id']),
      reminderId: String(r['reminder_id']),
      userId: String(r['user_id']),
      eventType: String(r['event_type']) as ReminderEventType,
      previousValue: r['previous_value_json'] ? JSON.parse(String(r['previous_value_json'])) : null,
      newValue: r['new_value_json'] ? JSON.parse(String(r['new_value_json'])) : null,
      deviceId: r['device_id'] ? String(r['device_id']) : null,
      createdAt: String(r['created_at']),
    }));
  }

  async getAllEvents(userId: string): Promise<ReminderEvent[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM reminder_events WHERE user_id = ? ORDER BY created_at DESC`,
      [userId]
    );
    return rows.map((r) => ({
      id: String(r['id']),
      reminderId: String(r['reminder_id']),
      userId: String(r['user_id']),
      eventType: String(r['event_type']) as ReminderEventType,
      previousValue: r['previous_value_json'] ? JSON.parse(String(r['previous_value_json'])) : null,
      newValue: r['new_value_json'] ? JSON.parse(String(r['new_value_json'])) : null,
      deviceId: r['device_id'] ? String(r['device_id']) : null,
      createdAt: String(r['created_at']),
    }));
  }

  async appendEvent(e: ReminderEvent): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO reminder_events (
        id, reminder_id, user_id, event_type, previous_value_json, new_value_json, device_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        e.id,
        e.reminderId,
        e.userId,
        e.eventType,
        e.previousValue ? JSON.stringify(e.previousValue) : null,
        e.newValue ? JSON.stringify(e.newValue) : null,
        e.deviceId ?? null,
        e.createdAt,
      ]
    );
  }

  async getSyncQueue(): Promise<SyncQueueItem[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM sync_queue ORDER BY created_at ASC`
    );
    return rows.map((r) => ({
      id: String(r['id']),
      idempotencyKey: String(r['idempotency_key']),
      entityType: String(r['entity_type']) as SyncEntityType,
      entityId: String(r['entity_id']),
      operation: String(r['operation']) as SyncOperationType,
      payload: JSON.parse(String(r['payload_json'])) as Record<string, unknown>,
      attempts: Number(r['attempts'] ?? 0),
      lastError: r['last_error'] ? String(r['last_error']) : null,
      createdAt: String(r['created_at']),
      updatedAt: String(r['updated_at']),
    }));
  }

  async enqueueSync(
    item: Omit<SyncQueueItem, 'id' | 'attempts' | 'lastError' | 'createdAt' | 'updatedAt'>
  ): Promise<SyncQueueItem> {
    const db = await this.getDb();
    const ts = nowIso();
    const full: SyncQueueItem = {
      ...item,
      id: generateId(),
      attempts: 0,
      lastError: null,
      createdAt: ts,
      updatedAt: ts,
    };
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_queue (
        id, idempotency_key, entity_type, entity_id, operation, payload_json, attempts, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      [full.id, full.idempotencyKey, full.entityType, full.entityId, full.operation, JSON.stringify(full.payload), ts, ts]
    );
    return full;
  }

  async markSyncItemCompleted(id: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(`DELETE FROM sync_queue WHERE id = ?`, [id]);
  }

  async markSyncItemFailed(id: string, error: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE sync_queue SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?`,
      [error, nowIso(), id]
    );
  }

  async clearSyncQueue(): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(`DELETE FROM sync_queue`);
  }

  async getLastSyncedAt(userId: string): Promise<string | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<{ value: string }>(`SELECT value FROM meta WHERE key = ?`, [
      `lastSync:${userId}`,
    ]);
    return row?.value ?? null;
  }

  async setLastSyncedAt(userId: string, iso: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`, [
      `lastSync:${userId}`,
      iso,
    ]);
  }
}

export const mobileDb = new SqliteReminderRepository();

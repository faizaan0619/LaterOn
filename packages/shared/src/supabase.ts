import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  Category,
  CategoryIconName,
  RecurrenceRule,
  Reminder,
  ReminderEvent,
  ReminderEventType,
  ReminderPriority,
  ReminderSourceType,
  ReminderStatus,
  SupportedLanguage,
  SyncQueueItem,
} from './types.js';
import type { CloudSyncTransport } from './sync.js';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export function createLaterOnSupabaseClient(config: SupabaseConfig): SupabaseClient {
  return createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Row Mappers (snake_case PostgreSQL <-> camelCase TypeScript)               */
/* -------------------------------------------------------------------------- */

export interface ReminderRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category_id: string | null;
  tags: string[] | null;
  priority: ReminderPriority;
  scheduled_at: string | null;
  timezone: string;
  status: ReminderStatus;
  recurrence_rule: RecurrenceRule | null;
  source_type: ReminderSourceType;
  original_transcription: string | null;
  detected_language: SupportedLanguage | null;
  snoozed_until: string | null;
  snooze_count: number;
  version: number;
  field_timestamps: Record<string, string> | null;
  device_id: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  archived_at: string | null;
  deleted_at: string | null;
}

export interface CategoryRow {
  id: string;
  user_id: string;
  name: string;
  color: string;
  icon: CategoryIconName;
  is_default: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ReminderEventRow {
  id: string;
  reminder_id: string;
  user_id: string;
  event_type: ReminderEventType;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  device_id: string | null;
  created_at: string;
}

export function reminderToRow(r: Reminder): ReminderRow {
  return {
    id: r.id,
    user_id: r.userId,
    title: r.title,
    description: r.description,
    category_id: r.categoryId,
    tags: r.tags,
    priority: r.priority,
    scheduled_at: r.scheduledAt,
    timezone: r.timezone,
    status: r.status,
    recurrence_rule: r.recurrenceRule,
    source_type: r.sourceType,
    original_transcription: r.originalTranscription,
    detected_language: r.detectedLanguage,
    snoozed_until: r.snoozedUntil,
    snooze_count: r.snoozeCount,
    version: r.version,
    field_timestamps: (r.fieldTimestamps as Record<string, string>) ?? {},
    device_id: r.deviceId ?? null,
    created_at: r.createdAt,
    updated_at: r.updatedAt,
    completed_at: r.completedAt,
    archived_at: r.archivedAt,
    deleted_at: r.deletedAt,
  };
}

export function rowToReminder(row: ReminderRow): Reminder {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    description: row.description,
    categoryId: row.category_id,
    tags: row.tags ?? [],
    priority: row.priority,
    scheduledAt: row.scheduled_at,
    timezone: row.timezone,
    status: row.status,
    recurrenceRule: row.recurrence_rule,
    sourceType: row.source_type,
    originalTranscription: row.original_transcription,
    detectedLanguage: row.detected_language,
    snoozedUntil: row.snoozed_until,
    snoozeCount: row.snooze_count ?? 0,
    version: row.version ?? 1,
    fieldTimestamps: row.field_timestamps ?? undefined,
    deviceId: row.device_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    archivedAt: row.archived_at,
    deletedAt: row.deleted_at,
  };
}

export function categoryToRow(c: Category): CategoryRow {
  return {
    id: c.id,
    user_id: c.userId,
    name: c.name,
    color: c.color,
    icon: c.icon,
    is_default: c.isDefault ?? false,
    sort_order: c.sortOrder ?? 0,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
    deleted_at: c.deletedAt ?? null,
  };
}

export function rowToCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    color: row.color,
    icon: row.icon,
    isDefault: row.is_default,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function eventToRow(e: ReminderEvent): ReminderEventRow {
  return {
    id: e.id,
    reminder_id: e.reminderId,
    user_id: e.userId,
    event_type: e.eventType,
    previous_value: e.previousValue,
    new_value: e.newValue,
    device_id: e.deviceId ?? null,
    created_at: e.createdAt,
  };
}

export function rowToEvent(row: ReminderEventRow): ReminderEvent {
  return {
    id: row.id,
    reminderId: row.reminder_id,
    userId: row.user_id,
    eventType: row.event_type,
    previousValue: row.previous_value,
    newValue: row.new_value,
    deviceId: row.device_id,
    createdAt: row.created_at,
  };
}

/**
 * Cloud sync transport backed by Supabase PostgreSQL with RLS.
 */
export class SupabaseSyncTransport implements CloudSyncTransport {
  constructor(private readonly client: SupabaseClient) {}

  async pushQueueItem(item: SyncQueueItem): Promise<void> {
    if (item.entityType === 'reminder') {
      const reminder = item.payload as unknown as Reminder;
      const { error } = await this.client.from('reminders').upsert(reminderToRow(reminder), { onConflict: 'id' });
      if (error) throw new Error(error.message);
      return;
    }

    if (item.entityType === 'category') {
      const category = item.payload as unknown as Category;
      const { error } = await this.client.from('categories').upsert(categoryToRow(category), { onConflict: 'id' });
      if (error) throw new Error(error.message);
      return;
    }

    if (item.entityType === 'event') {
      const event = item.payload as unknown as ReminderEvent;
      const { error } = await this.client.from('reminder_events').upsert(eventToRow(event), { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
  }

  async pullChangesSince(
    userId: string,
    sinceIso: string | null
  ): Promise<{
    reminders: Reminder[];
    categories: Category[];
    events: ReminderEvent[];
    serverTime: string;
  }> {
    let remQuery = this.client.from('reminders').select('*').eq('user_id', userId).order('updated_at', { ascending: true });
    let catQuery = this.client.from('categories').select('*').eq('user_id', userId).order('updated_at', { ascending: true });
    let evtQuery = this.client.from('reminder_events').select('*').eq('user_id', userId).order('created_at', { ascending: true });

    if (sinceIso) {
      remQuery = remQuery.gte('updated_at', sinceIso);
      catQuery = catQuery.gte('updated_at', sinceIso);
      evtQuery = evtQuery.gte('created_at', sinceIso);
    }

    const [remRes, catRes, evtRes] = await Promise.all([remQuery, catQuery, evtQuery]);
    if (remRes.error) throw new Error(remRes.error.message);
    if (catRes.error) throw new Error(catRes.error.message);
    if (evtRes.error) throw new Error(evtRes.error.message);

    return {
      reminders: ((remRes.data ?? []) as ReminderRow[]).map(rowToReminder),
      categories: ((catRes.data ?? []) as CategoryRow[]).map(rowToCategory),
      events: ((evtRes.data ?? []) as ReminderEventRow[]).map(rowToEvent),
      serverTime: new Date().toISOString(),
    };
  }
}

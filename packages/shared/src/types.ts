/**
 * Core domain types for LaterOn.
 * Shared across Web, Mobile, Sync Engine, and Supabase API client.
 */

export type ReminderStatus =
  | 'inbox'
  | 'scheduled'
  | 'overdue'
  | 'completed'
  | 'archived'
  | 'deleted';

export type ReminderPriority = 'none' | 'low' | 'medium' | 'high';

export type ReminderSourceType = 'voice' | 'manual';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'custom';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  /** Repeat every N units (e.g., every 2 days, every 3 hours for custom). Defaults to 1. */
  interval: number;
  /** Unit for custom frequency. */
  customUnit?: 'minute' | 'hour' | 'day' | 'week' | 'month';
  /** 0 = Sunday ... 6 = Saturday (for weekly/custom weekly schedules). */
  daysOfWeek?: number[];
  /** Day of month (1-31) for monthly schedules. */
  dayOfMonth?: number;
  /** Optional ISO timestamp when recurrence stops. */
  endDate?: string | null;
  /** Optional maximum occurrence count. */
  maxOccurrences?: number | null;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
  preferredLanguage: SupportedLanguage | 'auto';
  defaultSnoozeMinutes: number;
  timezone: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Category {
  id: string;
  userId: string;
  name: string;
  color: string;
  icon: CategoryIconName;
  isDefault?: boolean;
  sortOrder?: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export type CategoryIconName =
  | 'user'
  | 'briefcase'
  | 'book'
  | 'shopping-bag'
  | 'heart'
  | 'tag'
  | 'star'
  | 'home'
  | 'phone'
  | 'dollar'
  | 'calendar'
  | 'zap';

export interface Reminder {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  categoryId: string | null;
  tags: string[];
  priority: ReminderPriority;
  /** ISO 8601 UTC timestamp for the scheduled notification. Null for unscheduled inbox items. */
  scheduledAt: string | null;
  /** IANA timezone identifier (e.g., "Asia/Kolkata", "America/New_York"). */
  timezone: string;
  status: ReminderStatus;
  recurrenceRule: RecurrenceRule | null;
  sourceType: ReminderSourceType;
  originalTranscription: string | null;
  detectedLanguage: SupportedLanguage | null;
  /** Snooze tracking */
  snoozedUntil: string | null;
  snoozeCount: number;
  /** Monotonic local revision for deterministic conflict resolution. */
  version: number;
  /** Field-level last-modified timestamps for conflict merging. */
  fieldTimestamps?: Partial<Record<MergeableReminderField, string>>;
  deviceId?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  archivedAt: string | null;
  deletedAt: string | null;
}

export type MergeableReminderField =
  | 'title'
  | 'description'
  | 'categoryId'
  | 'tags'
  | 'priority'
  | 'scheduledAt'
  | 'timezone'
  | 'status'
  | 'recurrenceRule'
  | 'snoozedUntil'
  | 'completedAt'
  | 'archivedAt'
  | 'deletedAt';

export type ReminderEventType =
  | 'created'
  | 'updated'
  | 'scheduled'
  | 'rescheduled'
  | 'snoozed'
  | 'completed'
  | 'reopened'
  | 'overdue'
  | 'archived'
  | 'deleted'
  | 'restored'
  | 'recurrence_advanced'
  | 'synced'
  | 'conflict_resolved';

export interface ReminderEvent {
  id: string;
  reminderId: string;
  userId: string;
  eventType: ReminderEventType;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  deviceId?: string | null;
  createdAt: string;
}

export interface DeviceRegistration {
  id: string;
  userId: string;
  deviceId: string;
  platform: 'android' | 'ios' | 'web';
  deviceName?: string | null;
  pushToken: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Multilingual & Speech Recognition Types                                    */
/* -------------------------------------------------------------------------- */

export type SupportedLanguage = 'en' | 'hi' | 'ur' | 'hinglish' | 'ks';

export interface LanguageMetadata {
  code: SupportedLanguage;
  name: string;
  nativeName: string;
  bcp47: string;
  direction: 'ltr' | 'rtl';
  /** Fallback BCP-47 locales for native OS speech recognizers when exact code is missing. */
  fallbackLocales: string[];
  /** Honest note about typical offline speech recognition availability. */
  offlineSupportNote: string;
  /** Whether a downloadable offline model pack definition exists in the architecture. */
  hasDownloadableModelSpec: boolean;
}

export type SpeechEngineMode = 'offline' | 'online' | 'unavailable';

export type SpeechProviderType =
  | 'native-on-device'
  | 'downloadable-offline-model'
  | 'cloud-fallback';

export type SpeechSessionState =
  | 'idle'
  | 'listening'
  | 'recording'
  | 'processing'
  | 'preview'
  | 'clarifying'
  | 'confirming'
  | 'error';

export interface SpeechCapability {
  language: SupportedLanguage;
  available: boolean;
  supportsOffline: boolean;
  providerType: SpeechProviderType;
  mode: SpeechEngineMode;
  modelDownloaded?: boolean;
  modelSizeMb?: number;
  reason?: string;
}

export interface SpeechTranscriptResult {
  transcript: string;
  isFinal: boolean;
  confidence: number | null;
  detectedLocale: string | null;
  providerType: SpeechProviderType;
  mode: SpeechEngineMode;
}

export interface SpeechError {
  code:
    | 'permission-denied'
    | 'not-supported'
    | 'offline-unavailable'
    | 'network-error'
    | 'no-speech'
    | 'audio-capture'
    | 'aborted'
    | 'unknown';
  message: string;
  recoverable: boolean;
}

export interface SpeechRecognitionProvider {
  readonly id: string;
  readonly name: string;
  readonly providerType: SpeechProviderType;
  getCapabilities(languages: SupportedLanguage[]): Promise<SpeechCapability[]>;
  startListening(options: {
    language: SupportedLanguage | 'auto';
    preferOffline: boolean;
    onResult: (result: SpeechTranscriptResult) => void;
    onError: (error: SpeechError) => void;
    onStateChange?: (state: SpeechSessionState) => void;
  }): Promise<void>;
  stopListening(): Promise<void>;
  abort(): void;
}

/* -------------------------------------------------------------------------- */
/* NLP Parsing Types                                                          */
/* -------------------------------------------------------------------------- */

export type ScheduleIntentType =
  | 'relative'
  | 'exact'
  | 'recurring'
  | 'unscheduled'
  | 'ambiguous';

export interface AmbiguityOption {
  label: string;
  scheduledAt: string;
  description?: string;
}

export interface ParseAmbiguity {
  reason: 'missing-meridiem' | 'missing-time' | 'past-time' | 'vague-expression' | 'conflicting-times';
  question: string;
  options: AmbiguityOption[];
}

export interface ParsedReminder {
  rawInput: string;
  title: string;
  detectedLanguage: SupportedLanguage;
  languageConfidence: number;
  intentType: ScheduleIntentType;
  scheduledAt: string | null;
  timezone: string;
  relativeMinutes: number | null;
  recurrenceRule: RecurrenceRule | null;
  suggestedPriority: ReminderPriority;
  suggestedCategoryName: string | null;
  matchedTimePhrase: string | null;
  confidence: number;
  ambiguity: ParseAmbiguity | null;
  warnings: string[];
}

/* -------------------------------------------------------------------------- */
/* Sync Queue Types                                                           */
/* -------------------------------------------------------------------------- */

export type SyncEntityType = 'reminder' | 'category' | 'event';
export type SyncOperationType = 'upsert' | 'delete';
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'local-only' | 'error';

export interface SyncQueueItem {
  id: string;
  idempotencyKey: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperationType;
  payload: Record<string, unknown>;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  conflictsResolved: number;
  failed: number;
  errors: string[];
  syncedAt: string;
}

export interface QuickScheduleOption {
  id: string;
  label: string;
  shortLabel: string;
  type: 'relative-minutes' | 'preset' | 'custom';
  minutes?: number;
  preset?: 'tonight' | 'tomorrow';
}

export type ReminderSection =
  | 'home'
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'overdue'
  | 'recurring'
  | 'completed'
  | 'settings';

export interface CreateReminderInput {
  title: string;
  description?: string | null;
  categoryId?: string | null;
  tags?: string[];
  priority?: ReminderPriority;
  scheduledAt?: string | null;
  timezone?: string;
  recurrenceRule?: RecurrenceRule | null;
  sourceType?: ReminderSourceType;
  originalTranscription?: string | null;
  detectedLanguage?: SupportedLanguage | null;
}

export interface UpdateReminderInput {
  title?: string;
  description?: string | null;
  categoryId?: string | null;
  tags?: string[];
  priority?: ReminderPriority;
  scheduledAt?: string | null;
  timezone?: string;
  status?: ReminderStatus;
  recurrenceRule?: RecurrenceRule | null;
  snoozedUntil?: string | null;
  snoozeCount?: number;
  completedAt?: string | null;
  archivedAt?: string | null;
  deletedAt?: string | null;
}

export interface ReminderStats {
  totalActive: number;
  inboxCount: number;
  todayCount: number;
  upcomingCount: number;
  overdueCount: number;
  recurringCount: number;
  completedToday: number;
  completedThisWeek: number;
  completedTotal: number;
  completionRate: number;
  streakDays: number;
  byCategory: Array<{ categoryId: string | null; name: string; color: string; count: number }>;
  byPriority: Record<ReminderPriority, number>;
}

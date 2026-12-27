'use client';

import React, { useMemo, useState } from 'react';
import {
  OFFLINE_MODEL_SPECS,
  SNOOZE_OPTIONS_MINUTES,
  getEffectiveReminderStatus,
  getEffectiveTriggerTime,
  getSupportedLanguages,
  isOverdue,
  isScheduledToday,
  isScheduledUpcoming,
  type ReminderPriority,
  type SupportedLanguage,
} from '@lateron/shared';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  Flame,
  Inbox,
  Mic,
  Monitor,
  Moon,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { useLaterOn, type ThemeMode } from './LaterOnProvider';
import { VoiceCaptureHero } from './VoiceCaptureHero';
import { ReminderCard } from './ReminderCard';

function getGreeting(date: Date): string {
  const hr = date.getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  if (hr < 21) return 'Good evening';
  return 'Good night';
}

export function HomeView({
  onNavigate,
  autoFocusVoice,
  onVoiceConsumed,
}: {
  onNavigate: (view: string) => void;
  autoFocusVoice?: boolean;
  onVoiceConsumed?: () => void;
}) {
  const { now, timezone, user, reminders, categories, stats } = useLaterOn();
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const overdueList = useMemo(
    () =>
      reminders
        .filter((r) => isOverdue(r, now))
        .sort((a, b) => new Date(getEffectiveTriggerTime(a) ?? 0).getTime() - new Date(getEffectiveTriggerTime(b) ?? 0).getTime()),
    [reminders, now]
  );

  const todayList = useMemo(
    () =>
      reminders
        .filter((r) => isScheduledToday(r, now, timezone) && !isOverdue(r, now))
        .sort((a, b) => new Date(getEffectiveTriggerTime(a) ?? 0).getTime() - new Date(getEffectiveTriggerTime(b) ?? 0).getTime()),
    [reminders, now, timezone]
  );

  const upcomingList = useMemo(
    () =>
      reminders
        .filter((r) => isScheduledUpcoming(r, now, timezone))
        .sort((a, b) => new Date(getEffectiveTriggerTime(a) ?? 0).getTime() - new Date(getEffectiveTriggerTime(b) ?? 0).getTime())
        .slice(0, 5),
    [reminders, now, timezone]
  );

  const formattedDate = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(now);

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      {/* Greeting Header */}
      <header className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {formattedDate}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-0.5" style={{ color: 'var(--text)' }}>
            {getGreeting(now)}
            {user ? `, ${user.displayName.split(' ')[0]}` : ''}
          </h1>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          <span
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full"
            style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
          >
            <Flame className="w-3.5 h-3.5 text-amber-500" />
            {stats.streakDays}d streak
          </span>
        </div>
      </header>

      {/* Centerpiece Voice + Natural Language Capture */}
      <VoiceCaptureHero autoFocusVoice={autoFocusVoice} onVoiceConsumed={onVoiceConsumed} />

      {/* Quick Overview Stats Strip */}
      <div className="grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('overdue')}
          className="rounded-2xl p-3.5 text-left transition-transform hover:translate-y-[-1px] cursor-pointer"
          style={{
            backgroundColor: stats.overdueCount > 0 ? 'var(--danger-soft)' : 'var(--surface)',
            border: '1px solid var(--border)',
          }}
        >
          <p className="text-[11px] font-medium" style={{ color: stats.overdueCount > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
            Overdue
          </p>
          <p className="text-2xl font-bold mt-0.5" style={{ color: stats.overdueCount > 0 ? 'var(--danger)' : 'var(--text)' }}>
            {stats.overdueCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('today')}
          className="rounded-2xl p-3.5 text-left transition-transform hover:translate-y-[-1px] cursor-pointer"
          style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Today
          </p>
          <p className="text-2xl font-bold mt-0.5" style={{ color: 'var(--text)' }}>
            {stats.todayCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('upcoming')}
          className="rounded-2xl p-3.5 text-left transition-transform hover:translate-y-[-1px] cursor-pointer"
          style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Upcoming
          </p>
          <p className="text-2xl font-bold mt-0.5" style={{ color: 'var(--text)' }}>
            {stats.upcomingCount}
          </p>
        </button>
      </div>

      {/* Overdue Section */}
      {overdueList.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--danger)' }}>
              <AlertTriangle className="w-4 h-4" />
              Needs your attention ({overdueList.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('overdue')}
              className="text-xs font-medium cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              View all
            </button>
          </div>
          <div className="space-y-2">
            {overdueList.slice(0, 4).map((r) => (
              <ReminderCard key={r.id} reminder={r} category={r.categoryId ? catMap.get(r.categoryId) : undefined} />
            ))}
          </div>
        </section>
      )}

      {/* Today Section */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            <Clock className="w-4 h-4" style={{ color: 'var(--primary)' }} />
            Today ({todayList.length})
          </h2>
          {todayList.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('today')}
              className="text-xs font-medium cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              View all
            </button>
          )}
        </div>
        {todayList.length === 0 ? (
          <div
            className="rounded-2xl px-5 py-6 text-center text-xs"
            style={{ backgroundColor: 'var(--surface)', border: '1px dashed var(--border-strong)', color: 'var(--text-muted)' }}
          >
            Nothing else scheduled for today. Speak or type above to capture a thought.
          </div>
        ) : (
          <div className="space-y-2">
            {todayList.slice(0, 5).map((r) => (
              <ReminderCard key={r.id} reminder={r} category={r.categoryId ? catMap.get(r.categoryId) : undefined} />
            ))}
          </div>
        )}
      </section>

      {/* Upcoming Preview */}
      {upcomingList.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              <Calendar className="w-4 h-4" style={{ color: 'var(--primary)' }} />
              Upcoming
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('upcoming')}
              className="text-xs font-medium cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              View all
            </button>
          </div>
          <div className="space-y-2">
            {upcomingList.map((r) => (
              <ReminderCard key={r.id} reminder={r} category={r.categoryId ? catMap.get(r.categoryId) : undefined} compact />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function ReminderListView({
  section,
  searchQuery,
}: {
  section: string;
  searchQuery: string;
}) {
  const { now, timezone, reminders, categories } = useLaterOn();
  const [priorityFilter, setPriorityFilter] = useState<ReminderPriority | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'voice' | 'manual'>('all');

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const activeCategory = section.startsWith('cat:') ? catMap.get(section.slice(4)) : undefined;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reminders
      .filter((r) => {
        const status = getEffectiveReminderStatus(r, now);
        if (q) {
          const hay = `${r.title} ${r.description ?? ''} ${r.originalTranscription ?? ''} ${r.tags.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (priorityFilter !== 'all' && r.priority !== priorityFilter) return false;
        if (sourceFilter !== 'all' && r.sourceType !== sourceFilter) return false;

        if (section === 'search') return status !== 'deleted';
        if (section === 'inbox') return status === 'inbox';
        if (section === 'today') return isScheduledToday(r, now, timezone);
        if (section === 'upcoming') return isScheduledUpcoming(r, now, timezone);
        if (section === 'overdue') return isOverdue(r, now);
        if (section === 'recurring') return Boolean(r.recurrenceRule) && status !== 'completed' && status !== 'archived' && status !== 'deleted';
        if (section === 'completed') return status === 'completed';
        if (activeCategory) return r.categoryId === activeCategory.id && status !== 'completed' && status !== 'archived' && status !== 'deleted';
        return true;
      })
      .sort((a, b) => {
        if (section === 'completed') {
          return new Date(b.completedAt ?? b.updatedAt).getTime() - new Date(a.completedAt ?? a.updatedAt).getTime();
        }
        const tA = getEffectiveTriggerTime(a);
        const tB = getEffectiveTriggerTime(b);
        if (!tA && !tB) return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        if (!tA) return 1;
        if (!tB) return -1;
        return new Date(tA).getTime() - new Date(tB).getTime();
      });
  }, [reminders, section, activeCategory, searchQuery, priorityFilter, sourceFilter, now, timezone]);

  const titleMap: Record<string, { title: string; subtitle: string; icon: React.ReactNode }> = {
    inbox: { title: 'Inbox', subtitle: 'All captured thoughts waiting to be scheduled.', icon: <Inbox className="w-5 h-5" /> },
    today: { title: 'Today', subtitle: 'Everything scheduled for today.', icon: <Clock className="w-5 h-5" /> },
    upcoming: { title: 'Upcoming', subtitle: 'Future reminders sorted chronologically.', icon: <Calendar className="w-5 h-5" /> },
    overdue: { title: 'Overdue', subtitle: 'Incomplete reminders never auto-complete — handle them when ready.', icon: <AlertTriangle className="w-5 h-5 text-red-500" /> },
    recurring: { title: 'Recurring', subtitle: 'Daily, weekly, monthly, and custom repeating tasks.', icon: <Repeat className="w-5 h-5" /> },
    completed: { title: 'Completed', subtitle: 'Your finished reminders and history.', icon: <CheckCircle2 className="w-5 h-5 text-emerald-500" /> },
    search: { title: 'Search results', subtitle: `Matching "${searchQuery}"`, icon: <Clock className="w-5 h-5" /> },
  };

  const meta = activeCategory
    ? {
        title: activeCategory.name,
        subtitle: `Active reminders in ${activeCategory.name}`,
        icon: <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: activeCategory.color }} />,
      }
    : titleMap[section] ?? titleMap['inbox']!;

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
            {meta.icon}
            {meta.title}
          </h1>
          <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            {meta.subtitle}
          </p>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as ReminderPriority | 'all')}
            className="rounded-xl px-2.5 py-1.5 text-xs border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <option value="all">All priorities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
            <option value="none">None</option>
          </select>
          <select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | 'voice' | 'manual')}
            className="rounded-xl px-2.5 py-1.5 text-xs border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <option value="all">All sources</option>
            <option value="voice">Voice only</option>
            <option value="manual">Manual only</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div
          className="rounded-3xl p-10 text-center space-y-2"
          style={{ backgroundColor: 'var(--surface)', border: '1px dashed var(--border-strong)' }}
        >
          <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
            No reminders here yet.
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Capture a reminder from Home using your voice or keyboard.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((r) => (
            <ReminderCard key={r.id} reminder={r} category={r.categoryId ? catMap.get(r.categoryId) : undefined} />
          ))}
        </div>
      )}
    </div>
  );
}

export function InsightsView() {
  const { stats } = useLaterOn();

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div>
        <h1 className="inline-flex items-center gap-2 text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
          <BarChart3 className="w-5 h-5" style={{ color: 'var(--primary)' }} />
          Daily Overview &amp; Insights
        </h1>
        <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
          Real statistics computed directly from your saved reminders.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Completed Today', value: stats.completedToday, color: 'var(--success)' },
          { label: 'This Week', value: stats.completedThisWeek, color: 'var(--primary)' },
          { label: 'Completion Rate', value: `${stats.completionRate}%`, color: 'var(--text)' },
          { label: 'Current Streak', value: `${stats.streakDays}d`, color: '#F59E0B' },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl p-4"
            style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
          >
            <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {card.label}
            </p>
            <p className="text-2xl font-bold mt-1" style={{ color: card.color }}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <div
        className="rounded-3xl p-5 space-y-3"
        style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
          Active Reminders by Category
        </h2>
        {stats.byCategory.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Add reminders to see your category breakdown.
          </p>
        ) : (
          <div className="space-y-2.5">
            {stats.byCategory.map((item) => {
              const pct = stats.totalActive > 0 ? Math.round((item.count / stats.totalActive) * 100) : 0;
              return (
                <div key={item.categoryId ?? 'none'} className="space-y-1">
                  <div className="flex justify-between text-xs font-medium">
                    <span style={{ color: 'var(--text)' }}>{item.name}</span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-muted)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function SettingsView({ onOpenAuth }: { onOpenAuth: () => void }) {
  const {
    user,
    supabaseAvailable,
    syncStatus,
    syncError,
    lastSyncedAt,
    pendingSyncCount,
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
    syncNow,
    signOut,
    exportAllData,
    clearAllLocalData,
    deleteCloudAccount,
    timezone,
  } = useLaterOn();

  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
          Settings
        </h1>
        <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
          Manage appearance, languages, notifications, sync, and privacy.
        </p>
      </div>

      {/* Appearance */}
      <section
        className="rounded-3xl p-5 space-y-3"
        style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
          Appearance
        </h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'light', label: 'Light', icon: Sun },
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'system', label: 'System', icon: Monitor },
            ] as Array<{ id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                className="flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold cursor-pointer border"
                style={{
                  backgroundColor: active ? 'var(--primary-soft)' : 'var(--surface-muted)',
                  borderColor: active ? 'var(--primary)' : 'transparent',
                  color: active ? 'var(--primary-text)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="w-4 h-4" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Voice & Multilingual Speech */}
      <section
        className="rounded-3xl p-5 space-y-4"
        style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2">
          <Mic className="w-4 h-4" style={{ color: 'var(--primary)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
            Voice &amp; Multilingual Intelligence
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>Preferred recognition language</p>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              NLP date/time parsing always runs 100% offline for all languages.
            </p>
          </div>
          <select
            value={preferredLanguage}
            onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage | 'auto')}
            className="rounded-xl px-3 py-1.5 text-xs border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <option value="auto">Auto-detect</option>
            {getSupportedLanguages().map((l) => (
              <option key={l.code} value={l.code}>
                {l.name} ({l.nativeName})
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>Prefer on-device offline recognition</p>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Uses native offline packs first on Android/iOS builds. Web browsers fall back to online Web Speech API.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferOfflineSpeech}
            onChange={(e) => setPreferOfflineSpeech(e.target.checked)}
            className="w-4 h-4 accent-[#4F6DF5]"
          />
        </label>

        {/* Honest Per-Language Offline Availability Table */}
        <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
          <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Honest offline support by language
          </p>
          <div className="space-y-2">
            {getSupportedLanguages().map((l) => (
              <div key={l.code} className="rounded-xl p-3 text-xs space-y-1" style={{ backgroundColor: 'var(--surface-muted)' }}>
                <div className="flex items-center justify-between">
                  <span className="font-semibold" style={{ color: 'var(--text)' }}>
                    {l.name} · {l.nativeName}
                  </span>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}>
                    {l.bcp47}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {l.offlineSupportNote}
                </p>
              </div>
            ))}
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Mobile offline model packs prepared in architecture: {OFFLINE_MODEL_SPECS.map((m) => `${m.displayName} (${m.sizeMb} MB)`).join(', ')}.
          </p>
        </div>
      </section>

      {/* Notifications */}
      <section
        className="rounded-3xl p-5 space-y-4"
        style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4" style={{ color: 'var(--primary)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
            Notifications
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>
              Browser permission:{' '}
              <span className="capitalize font-semibold">{notificationPermission}</span>
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Web notifications work reliably while a browser tab or installed PWA is active. Use the mobile app for guaranteed background alarms.
            </p>
          </div>
          <div className="flex gap-2">
            {notificationPermission !== 'granted' && (
              <button
                type="button"
                onClick={() => void requestNotifications()}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--primary)' }}
              >
                Enable notifications
              </button>
            )}
            <button
              type="button"
              onClick={() => void sendTestNotification()}
              className="px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
            >
              Send test
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
          <span className="text-xs font-medium" style={{ color: 'var(--text)' }}>Default snooze duration</span>
          <select
            value={defaultSnoozeMinutes}
            onChange={(e) => setDefaultSnoozeMinutes(Number(e.target.value))}
            className="rounded-xl px-3 py-1.5 text-xs border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            {SNOOZE_OPTIONS_MINUTES.map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </div>

        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Detected device timezone: <strong style={{ color: 'var(--text-secondary)' }}>{timezone}</strong>
        </p>
      </section>

      {/* Account & Sync */}
      <section
        className="rounded-3xl p-5 space-y-4"
        style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4" style={{ color: 'var(--primary)' }} />
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              Account &amp; Cloud Sync
            </h2>
          </div>
          <span
            className="text-[11px] font-semibold px-2 py-0.5 rounded-full capitalize"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
          >
            {syncStatus.replace('-', ' ')}
          </span>
        </div>

        {user ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold" style={{ color: 'var(--text)' }}>{user.displayName}</p>
                <p style={{ color: 'var(--text-muted)' }}>{user.email}</p>
                <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Pending queue: {pendingSyncCount} · Last sync:{' '}
                  {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync now
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                >
                  Sign out
                </button>
              </div>
            </div>
            {syncError && (
              <p className="text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
                {syncError}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {supabaseAvailable
                ? 'Sign in to sync your reminders across Android, iOS, and Web in real time.'
                : 'Currently in Local-First Offline Mode (IndexedDB). Connect Supabase to enable cloud sync.'}
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              {supabaseAvailable ? 'Sign in / Register' : 'Setup Cloud Sync'}
            </button>
          </div>
        )}
      </section>

      {/* Privacy & Data */}
      <section
        className="rounded-3xl p-5 space-y-4"
        style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4" style={{ color: 'var(--success)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
            Privacy &amp; Data Ownership
          </h2>
        </div>

        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          LaterOn does <strong>not</strong> store raw microphone audio recordings. Only the editable text
          transcription is saved locally (and to your private, RLS-protected Supabase account when enabled).
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void exportAllData('json')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => void exportAllData('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear local data
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void clearAllLocalData();
                  setConfirmClear(false);
                }}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--danger)' }}
              >
                Confirm wipe
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
              >
                Cancel
              </button>
            </div>
          )}

          {user && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Permanently delete your LaterOn account and all synced data? This cannot be undone.')) {
                  void deleteCloudAccount();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer border"
              style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
            >
              Delete account
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

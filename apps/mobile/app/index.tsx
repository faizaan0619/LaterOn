import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import * as Linking from 'expo-linking';
import {
  DESIGN_TOKENS,
  QUICK_SCHEDULE_OPTIONS,
  computeSnoozeTime,
  formatReminderTime,
  generateId,
  getEffectiveReminderStatus,
  getLocalTimezone,
  nowIso,
  parseReminderInput,
  resolveQuickSchedule,
  type Reminder,
} from '@lateron/shared';
import { mobileDb } from '../src/db/sqliteRepository';
import {
  cancelReminderNotification,
  reconcileScheduledNotifications,
  scheduleReminderNotification,
} from '../src/notifications/notificationService';

const LOCAL_USER_ID = 'local-user';

export default function HomeScreen() {
  const scheme = useColorScheme();
  const colors = scheme === 'dark' ? DESIGN_TOKENS.colors.dark : DESIGN_TOKENS.colors.light;
  const timezone = getLocalTimezone();

  const [input, setInput] = useState('');
  const [overrideScheduledAt, setOverrideScheduledAt] = useState<string | null | undefined>(undefined);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);

  const load = useCallback(async () => {
    const list = await mobileDb.getReminders(LOCAL_USER_ID);
    setReminders(list);
    await reconcileScheduledNotifications(list);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Handle widget / Siri / shortcut deep links: lateron://capture?voice=true
  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url) return;
      const parsedUrl = Linking.parse(url);
      if (parsedUrl.path === 'capture' && parsedUrl.queryParams?.['voice'] === 'true') {
        setVoiceBanner('Opened from quick shortcut — ready for voice or manual capture.');
      }
    };
    void Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, []);

  const parsed = useMemo(() => {
    if (!input.trim()) return null;
    return parseReminderInput(input, { timezone });
  }, [input, timezone]);

  const effectiveScheduledAt =
    overrideScheduledAt !== undefined ? overrideScheduledAt : parsed?.scheduledAt ?? null;

  const handleSave = async () => {
    const title = parsed?.title?.trim() || input.trim();
    if (!title) return;

    const ts = nowIso();
    const reminder: Reminder = {
      id: generateId(),
      userId: LOCAL_USER_ID,
      title,
      description: null,
      categoryId: null,
      tags: [],
      priority: parsed?.suggestedPriority ?? 'none',
      scheduledAt: effectiveScheduledAt,
      timezone,
      status: effectiveScheduledAt
        ? new Date(effectiveScheduledAt).getTime() <= Date.now()
          ? 'overdue'
          : 'scheduled'
        : 'inbox',
      recurrenceRule: parsed?.recurrenceRule ?? null,
      sourceType: 'manual',
      originalTranscription: null,
      detectedLanguage: parsed?.detectedLanguage ?? null,
      snoozedUntil: null,
      snoozeCount: 0,
      version: 1,
      createdAt: ts,
      updatedAt: ts,
      completedAt: null,
      archivedAt: null,
      deletedAt: null,
    };

    await mobileDb.upsertReminder(reminder);
    await scheduleReminderNotification(reminder);
    setInput('');
    setOverrideScheduledAt(undefined);
    await load();
  };

  const handleComplete = async (r: Reminder) => {
    const ts = nowIso();
    await mobileDb.upsertReminder({
      ...r,
      status: 'completed',
      completedAt: ts,
      snoozedUntil: null,
      updatedAt: ts,
      version: r.version + 1,
    });
    await cancelReminderNotification(r.id);
    await load();
  };

  const handleSnooze = async (r: Reminder, minutes: number) => {
    const updated: Reminder = {
      ...r,
      status: 'scheduled',
      snoozedUntil: computeSnoozeTime(minutes),
      snoozeCount: r.snoozeCount + 1,
      updatedAt: nowIso(),
      version: r.version + 1,
    };
    await mobileDb.upsertReminder(updated);
    await scheduleReminderNotification(updated);
    await load();
  };

  const activeReminders = reminders.filter((r) => {
    const st = getEffectiveReminderStatus(r);
    return st !== 'completed' && st !== 'archived' && st !== 'deleted';
  });

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={[styles.brand, { color: colors.textMuted }]}>LaterOn</Text>
        <Text style={[styles.heading, { color: colors.text }]}>What&apos;s on your mind?</Text>

        {voiceBanner && (
          <View style={[styles.banner, { backgroundColor: colors.primarySoft }]}>
            <Text style={[styles.bannerText, { color: colors.primary }]}>{voiceBanner}</Text>
          </View>
        )}

        {/* Capture Card */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <TextInput
            value={input}
            onChangeText={(txt) => {
              setInput(txt);
              setOverrideScheduledAt(undefined);
            }}
            placeholder='Try "Remind me to call Ahmad after 17 minutes"'
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted }]}
          />

          {parsed && (
            <View style={[styles.preview, { borderColor: colors.border }]}>
              <Text style={[styles.previewTitle, { color: colors.text }]}>{parsed.title}</Text>
              <Text style={[styles.previewMeta, { color: colors.primary }]}>
                {effectiveScheduledAt
                  ? formatReminderTime(effectiveScheduledAt, timezone)
                  : 'Inbox (unscheduled)'}
              </Text>
              {parsed.ambiguity && overrideScheduledAt === undefined && (
                <Text style={[styles.warn, { color: colors.warning }]}>{parsed.ambiguity.question}</Text>
              )}
            </View>
          )}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {QUICK_SCHEDULE_OPTIONS.filter((o) => o.type !== 'custom').map((opt) => (
              <Pressable
                key={opt.id}
                onPress={() => {
                  const d = resolveQuickSchedule(opt, new Date(), timezone);
                  if (d) setOverrideScheduledAt(d.toISOString());
                }}
                style={[styles.chip, { backgroundColor: colors.surfaceMuted }]}
              >
                <Text style={[styles.chipText, { color: colors.textSecondary }]}>{opt.shortLabel}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <Pressable onPress={() => void handleSave()} style={[styles.saveBtn, { backgroundColor: colors.primary }]}>
            <Text style={styles.saveText}>Save Reminder</Text>
          </Pressable>
        </View>

        {/* Active Reminders */}
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Active Reminders ({activeReminders.length})
        </Text>
        {activeReminders.length === 0 ? (
          <Text style={[styles.empty, { color: colors.textMuted }]}>
            No reminders yet. Capture a thought above — works 100% offline with SQLite.
          </Text>
        ) : (
          activeReminders.map((r) => {
            const overdue = getEffectiveReminderStatus(r) === 'overdue';
            return (
              <View
                key={r.id}
                style={[
                  styles.remCard,
                  { backgroundColor: colors.surface, borderColor: overdue ? colors.danger : colors.border },
                ]}
              >
                <Text style={[styles.remTitle, { color: colors.text }]}>{r.title}</Text>
                <Text style={[styles.remMeta, { color: overdue ? colors.danger : colors.textSecondary }]}>
                  {r.snoozedUntil
                    ? `Snoozed · ${formatReminderTime(r.snoozedUntil, r.timezone)}`
                    : r.scheduledAt
                      ? formatReminderTime(r.scheduledAt, r.timezone)
                      : 'Inbox'}
                </Text>
                <View style={styles.actions}>
                  <Pressable onPress={() => void handleComplete(r)} style={[styles.actionBtn, { backgroundColor: colors.successSoft }]}>
                    <Text style={{ color: colors.success, fontSize: 12, fontWeight: '600' }}>Complete</Text>
                  </Pressable>
                  <Pressable onPress={() => void handleSnooze(r, 5)} style={[styles.actionBtn, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '500' }}>+5m</Text>
                  </Pressable>
                  <Pressable onPress={() => void handleSnooze(r, 10)} style={[styles.actionBtn, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '500' }}>+10m</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 20, gap: 14 },
  brand: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  heading: { fontSize: 28, fontWeight: '700' },
  banner: { borderRadius: 12, padding: 10 },
  bannerText: { fontSize: 12, fontWeight: '600' },
  card: { borderRadius: 22, padding: 16, borderWidth: 1, gap: 12 },
  input: { borderRadius: 14, padding: 12, fontSize: 15 },
  preview: { borderRadius: 12, padding: 10, borderWidth: 1, gap: 2 },
  previewTitle: { fontSize: 14, fontWeight: '600' },
  previewMeta: { fontSize: 12, fontWeight: '500' },
  warn: { fontSize: 11, marginTop: 4 },
  chips: { gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  chipText: { fontSize: 12, fontWeight: '600' },
  saveBtn: { borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
  saveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginTop: 8 },
  empty: { fontSize: 13 },
  remCard: { borderRadius: 16, padding: 14, borderWidth: 1, gap: 4 },
  remTitle: { fontSize: 15, fontWeight: '600' },
  remMeta: { fontSize: 12 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  actionBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
});

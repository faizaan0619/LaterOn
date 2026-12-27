import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { useColorScheme } from 'react-native';
import {
  computeNextOccurrence,
  computeSnoozeTime,
  nowIso,
} from '@lateron/shared';
import { mobileDb } from '../src/db/sqliteRepository';
import {
  NOTIFICATION_ACTIONS,
  cancelReminderNotification,
  configureNativeNotifications,
  scheduleReminderNotification,
} from '../src/notifications/notificationService';

export default function RootLayout() {
  const colorScheme = useColorScheme();

  useEffect(() => {
    void configureNativeNotifications();

    // Handle actionable notification taps (Complete, Snooze 5m, Snooze 10m, Reschedule)
    const sub = Notifications.addNotificationResponseReceivedListener(async (response) => {
      const actionId = response.actionIdentifier;
      const reminderId = response.notification.request.content.data?.['reminderId'] as string | undefined;
      if (!reminderId) return;

      const reminder = await mobileDb.getReminderById(reminderId);
      if (!reminder) return;

      if (actionId === NOTIFICATION_ACTIONS.COMPLETE) {
        const ts = nowIso();
        await mobileDb.upsertReminder({
          ...reminder,
          status: 'completed',
          completedAt: ts,
          snoozedUntil: null,
          updatedAt: ts,
          version: reminder.version + 1,
        });
        await cancelReminderNotification(reminderId);

        if (reminder.recurrenceRule) {
          const nextIso = computeNextOccurrence(
            reminder.scheduledAt ?? ts,
            reminder.recurrenceRule,
            reminder.timezone
          );
          if (nextIso) {
            const nextRem = {
              ...reminder,
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              status: 'scheduled' as const,
              scheduledAt: nextIso,
              snoozedUntil: null,
              snoozeCount: 0,
              completedAt: null,
              createdAt: ts,
              updatedAt: ts,
              version: 1,
            };
            await mobileDb.upsertReminder(nextRem);
            await scheduleReminderNotification(nextRem);
          }
        }
      } else if (actionId === NOTIFICATION_ACTIONS.SNOOZE_5 || actionId === NOTIFICATION_ACTIONS.SNOOZE_10) {
        const mins = actionId === NOTIFICATION_ACTIONS.SNOOZE_5 ? 5 : 10;
        const snoozedUntil = computeSnoozeTime(mins);
        const updated = {
          ...reminder,
          status: 'scheduled' as const,
          snoozedUntil,
          snoozeCount: reminder.snoozeCount + 1,
          updatedAt: nowIso(),
          version: reminder.version + 1,
        };
        await mobileDb.upsertReminder(updated);
        await scheduleReminderNotification(updated);
      }
    });

    return () => sub.remove();
  }, []);

  return (
    <>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}

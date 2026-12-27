import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  formatReminderTime,
  getEffectiveReminderStatus,
  getEffectiveTriggerTime,
  type Reminder,
} from '@lateron/shared';

export const REMINDER_CHANNEL_ID = 'lateron-reminders';
export const REMINDER_CATEGORY_ID = 'lateron-reminder-actions';

export const NOTIFICATION_ACTIONS = {
  COMPLETE: 'COMPLETE',
  SNOOZE_5: 'SNOOZE_5',
  SNOOZE_10: 'SNOOZE_10',
  RESCHEDULE: 'RESCHEDULE',
} as const;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Configure Android notification channel + actionable notification buttons on iOS & Android.
 */
export async function configureNativeNotifications(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'Reminders',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 200, 100, 200],
      lightColor: '#4F6DF5',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      enableLights: true,
      enableVibrate: true,
    });
  }

  await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY_ID, [
    {
      identifier: NOTIFICATION_ACTIONS.COMPLETE,
      buttonTitle: 'Complete',
      options: { opensAppToForeground: false },
    },
    {
      identifier: NOTIFICATION_ACTIONS.SNOOZE_5,
      buttonTitle: 'Snooze 5m',
      options: { opensAppToForeground: false },
    },
    {
      identifier: NOTIFICATION_ACTIONS.SNOOZE_10,
      buttonTitle: 'Snooze 10m',
      options: { opensAppToForeground: false },
    },
    {
      identifier: NOTIFICATION_ACTIONS.RESCHEDULE,
      buttonTitle: 'Reschedule',
      options: { opensAppToForeground: true },
    },
  ]);

  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

/**
 * Deterministic notification identifier prevents duplicate alerts across reschedules & device reboots.
 */
function notificationIdFor(reminderId: string): string {
  return `lateron-reminder-${reminderId}`;
}

export async function scheduleReminderNotification(reminder: Reminder): Promise<string | null> {
  const triggerIso = getEffectiveTriggerTime(reminder);
  if (!triggerIso) {
    await cancelReminderNotification(reminder.id);
    return null;
  }

  const triggerDate = new Date(triggerIso);
  if (Number.isNaN(triggerDate.getTime()) || triggerDate.getTime() <= Date.now()) {
    // Already due/overdue — never silently discard; surface inside Overdue screen.
    return null;
  }

  const id = notificationIdFor(reminder.id);
  await cancelReminderNotification(reminder.id);

  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: {
      title: reminder.title,
      body: [
        reminder.description?.trim() || null,
        `Due ${formatReminderTime(triggerIso, reminder.timezone)}`,
      ]
        .filter(Boolean)
        .join(' · '),
      sound: true,
      categoryIdentifier: REMINDER_CATEGORY_ID,
      data: {
        reminderId: reminder.id,
        scheduledAt: triggerIso,
      },
      ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
      ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
    },
  });

  return id;
}

export async function cancelReminderNotification(reminderId: string): Promise<void> {
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationIdFor(reminderId));
  } catch {
    // Notification may not exist — safe to ignore
  }
}

/**
 * Reconcile persisted SQLite reminders with OS-scheduled notifications.
 * Safe to invoke on app launch, foreground resume, timezone change, and post-sync.
 */
export async function reconcileScheduledNotifications(reminders: Reminder[]): Promise<{
  scheduled: number;
  cancelled: number;
}> {
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  const activeIds = new Set<string>();
  let scheduled = 0;

  for (const r of reminders) {
    const status = getEffectiveReminderStatus(r);
    if (status !== 'scheduled') continue;
    const id = await scheduleReminderNotification(r);
    if (id) {
      activeIds.add(id);
      scheduled += 1;
    }
  }

  let cancelled = 0;
  for (const req of existing) {
    if (req.identifier.startsWith('lateron-reminder-') && !activeIds.has(req.identifier)) {
      await Notifications.cancelScheduledNotificationAsync(req.identifier);
      cancelled += 1;
    }
  }

  return { scheduled, cancelled };
}

'use client';

import type { Reminder } from '@lateron/shared';
import { formatReminderTime, getEffectiveTriggerTime } from '@lateron/shared';

export type WebNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationPermission(): WebNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<WebNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

const NOTIFIED_KEY = 'lateron_notified_keys_v1';

function loadNotifiedKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(NOTIFIED_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(arr.slice(-500));
  } catch {
    return new Set();
  }
}

function saveNotifiedKeys(keys: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIFIED_KEY, JSON.stringify(Array.from(keys).slice(-500)));
  } catch {
    // ignore storage quota errors
  }
}

export function buildNotificationKey(reminder: Reminder): string {
  const trigger = getEffectiveTriggerTime(reminder) ?? 'none';
  return `${reminder.id}::${trigger}::${reminder.snoozeCount}`;
}

export function hasAlreadyNotified(reminder: Reminder): boolean {
  return loadNotifiedKeys().has(buildNotificationKey(reminder));
}

export function markAsNotified(reminder: Reminder): void {
  const keys = loadNotifiedKeys();
  keys.add(buildNotificationKey(reminder));
  saveNotifiedKeys(keys);
}

let sharedAudioCtx: AudioContext | null = null;
let activeAlertTimer: number | null = null;
let activeOscillators: OscillatorNode[] = [];

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Unlock Web Audio on first user interaction so due-time alerts play reliably.
 */
export function unlockNotificationAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

/**
 * Stop any currently playing reminder alert sound.
 */
export function stopReminderAlert(): void {
  if (activeAlertTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeAlertTimer);
    activeAlertTimer = null;
  }
  for (const osc of activeOscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // oscillator may already have stopped
    }
  }
  activeOscillators = [];
}

/**
 * Play a long (~5 second), pleasant, attention-grabbing ringing chime alert using Web Audio API.
 * No speech / voice is played. Works 100% offline with zero external audio files.
 */
export function playReminderVoiceAlert(): void {
  if (typeof window === 'undefined') return;
  stopReminderAlert();

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const baseTime = ctx.currentTime;
    const playTone = (freq: number, start: number, duration: number, peak = 0.16) => {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, baseTime + start);

      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(freq * 2, baseTime + start);

      const harmonicGain = ctx.createGain();
      harmonicGain.gain.setValueAtTime(0.08, baseTime + start);

      gain.gain.setValueAtTime(0.0001, baseTime + start);
      gain.gain.exponentialRampToValueAtTime(peak, baseTime + start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, baseTime + start + duration);

      osc.connect(gain);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(baseTime + start);
      harmonic.start(baseTime + start);
      osc.stop(baseTime + start + duration + 0.03);
      harmonic.stop(baseTime + start + duration + 0.03);

      activeOscillators.push(osc, harmonic);
    };

    // 5 repeating chime rings spanning ~5.2 seconds
    const rings = [0, 1.05, 2.1, 3.15, 4.2];
    for (const offset of rings) {
      playTone(659.25, offset, 0.24, 0.17);       // E5
      playTone(880.0, offset + 0.16, 0.28, 0.18); // A5
      playTone(1046.5, offset + 0.34, 0.48, 0.14); // C6
    }

    activeAlertTimer = window.setTimeout(() => {
      activeOscillators = [];
      activeAlertTimer = null;
    }, 5500);
  } catch {
    // Web Audio unavailable
  }
}

/**
 * Show an actionable browser notification via Service Worker (or standard Notification API fallback),
 * paired with a long ringing chime alert (no spoken words).
 */
export async function showReminderNotification(
  reminder: Reminder,
  options?: { isTest?: boolean }
): Promise<boolean> {
  // Always play sound + spoken alert in the active tab when due
  playReminderVoiceAlert();

  if (getNotificationPermission() !== 'granted') {
    if (!options?.isTest) markAsNotified(reminder);
    return false;
  }

  const trigger = getEffectiveTriggerTime(reminder);
  const bodyParts = [
    reminder.description?.trim() || null,
    trigger ? `Scheduled: ${formatReminderTime(trigger, reminder.timezone)}` : null,
  ].filter(Boolean);

  const title = options?.isTest ? `LaterOn Test: ${reminder.title}` : reminder.title;
  const body = bodyParts.join(' · ') || 'Reminder from LaterOn';

  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, {
        body,
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: `lateron-${reminder.id}`,
        requireInteraction: true,
        data: { reminderId: reminder.id },
        actions: [
          { action: 'complete', title: 'Complete' },
          { action: 'snooze-5', title: 'Snooze 5m' },
          { action: 'snooze-10', title: 'Snooze 10m' },
          { action: 'reschedule', title: 'Reschedule' },
        ],
      } as NotificationOptions);
      if (!options?.isTest) markAsNotified(reminder);
      return true;
    }

    const notif = new Notification(title, {
      body,
      icon: '/icon.svg',
      tag: `lateron-${reminder.id}`,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    if (!options?.isTest) markAsNotified(reminder);
    return true;
  } catch {
    return false;
  }
}

# LaterOn — Mobile App (React Native + Expo)

Shares `@lateron/shared` (multilingual NLP, timezone-aware scheduling, recurrence, sync/conflict resolution, speech orchestration) directly with the Web app.

## Included Capabilities

- **SQLite Offline Storage** (`src/db/sqliteRepository.ts`): Full `ReminderRepository` implementation with WAL mode and durable `sync_queue`.
- **Native Actionable Notifications** (`src/notifications/notificationService.ts`): Android notification channel + iOS/Android action buttons (`Complete`, `Snooze 5m`, `Snooze 10m`, `Reschedule`), deterministic notification IDs to prevent duplicates, and reconciliation on launch.
- **Pluggable Native Speech Provider** (`src/speech/nativeSpeechProvider.ts`): Clean bridge for `expo-speech-recognition`, `whisper.rn`, or `sherpa-onnx` downloadable offline models. Honestly reports `unavailable` when native speech modules aren't compiled in.
- **Native Widget & Shortcut Blueprints** (`native/`):
  - **Android**: `LaterOnMicWidgetProvider.kt`, `widget_lateron_mic.xml`, `shortcuts.xml` → deep-links to `lateron://capture?voice=true`.
  - **iOS**: `LaterOnWidget.swift` (Home Screen + Lock Screen WidgetKit) and `CreateReminderIntent.swift` (App Intents / Siri Shortcuts).

## Building with Native Modules & Widgets

```bash
cd apps/mobile
npm install
npx expo prebuild
npx expo run:android   # requires Android Studio / SDK
npx expo run:ios       # requires macOS / Xcode
```

> Platform honesty note: Neither Android nor iOS allows silent background microphone recording directly inside home-screen or lock-screen widgets. All widgets/shortcuts open `lateron://capture?voice=true` for the fastest possible one-tap capture.

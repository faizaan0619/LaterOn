# LaterOn

> **"Capture now. Remember later."**

LaterOn is a voice-first, offline-first personal productivity and reminder application across **Web**, **Android**, and **iOS** with multilingual natural-language understanding (**English, Hindi, Urdu, Hinglish, Kashmiri**).

---

## Monorepo Architecture

```text
LaterOn/
├── packages/shared/          # @lateron/shared — domain types, multilingual NLP parser,
│                             # timezone-aware scheduler, recurrence engine, sync & conflict
│                             # resolution, speech orchestrator, Supabase client & mappers
├── apps/web/                 # @lateron/web — Next.js App Router, Tailwind CSS, PWA,
│                             # IndexedDB offline storage, actionable Service Worker notifications,
│                             # Web Speech API (honestly labeled online/offline), optional Supabase sync
├── apps/mobile/              # @lateron/mobile — React Native + Expo, SQLite offline storage,
│                             # expo-notifications actionable alerts, pluggable native speech adapter,
│                             # Android widget/shortcut & iOS WidgetKit/App Intents native files
└── supabase/                 # PostgreSQL schema, strict RLS policies, triggers, Realtime,
                              # GDPR data export & account deletion RPCs
```

---

## Quick Start (Web)

```bash
npm install
npm run build:shared
npm run dev:web
```

Open `http://localhost:3000`. The web app runs **100% locally offline** out of the box using IndexedDB — no fake backend calls and no demo reminders.

To enable Email / Google / Apple authentication and real-time cross-device sync, follow [supabase/README.md](supabase/README.md) and copy `.env.example` to `apps/web/.env.local`.

---

## Tests & Type Checking

```bash
npm test          # Runs Vitest suite for @lateron/shared (NLP, scheduler, sync, speech)
npm run typecheck # Type-checks @lateron/shared and @lateron/web
npm run build     # Builds @lateron/shared and production Next.js bundle
```

---

## Honest Platform Notes

- **Offline Speech Recognition:** NLP task/date/time extraction always runs **100% offline** in all supported languages. Speech-to-text availability depends on the platform:
  - Standard web browsers (Web Speech API) require internet access and are explicitly badged as **Online (Browser Speech)**.
  - Native mobile builds (`apps/mobile`) support pluggable on-device recognition (`expo-speech-recognition`, `whisper.rn`, `sherpa-onnx`).
  - Languages without native OS offline packs (such as Kashmiri) are honestly documented in Settings and never falsely advertised as offline.
- **Widgets & Lock Screen:** Android and iOS disallow silent background microphone recording directly inside widgets. All widget and Siri/App Shortcut integrations open `lateron://capture?voice=true` for immediate one-tap capture.
- **Privacy:** LaterOn never stores raw audio recordings. Only the editable text transcription is stored locally (or in your private, RLS-protected Supabase account when enabled).

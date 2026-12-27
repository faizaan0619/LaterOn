# LaterOn — Supabase Setup Guide

LaterOn works **100% offline-first** without a backend, and seamlessly upgrades to real-time cross-device cloud sync when connected to Supabase.

## 1. Create a Supabase Project

1. Go to [supabase.com](https://supabase.com) and create a new project.
2. Open the **SQL Editor** and execute [0001_initial_schema.sql](migrations/0001_initial_schema.sql).
   - Creates `profiles`, `categories`, `reminders`, `reminder_events`, and `device_registrations`.
   - Configures strict Row Level Security (RLS) so each user can only access their own records.
   - Enables Supabase Realtime on `reminders`, `categories`, and `reminder_events`.
   - Installs `on_auth_user_created` to provision the profile and 6 default categories automatically.
   - Installs `export_user_data()` and `delete_user_account()` RPCs for privacy compliance.

## 2. Configure Authentication Providers

In **Authentication → Providers**:
- Enable **Email** (recommended: email confirmation + magic link or password).
- Enable **Google** with your OAuth Client ID and redirect URLs.
- Enable **Apple** for iOS App Store compliance and web sign-in.

Add redirect URLs in **Authentication → URL Configuration**:
- Web dev: `http://localhost:3000`
- Web prod: `https://your-domain.com`
- Mobile deep link: `lateron://auth/callback`

## 3. Set Environment Variables

Copy `.env.example` into:
- `apps/web/.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
- `apps/mobile/.env` (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`)

Never expose the `service_role` key to web or mobile clients.

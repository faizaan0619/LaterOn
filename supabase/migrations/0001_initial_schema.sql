-- ============================================================================
-- LaterOn — Initial PostgreSQL Schema for Supabase
-- Includes: tables, constraints, indexes, triggers, RLS policies, realtime,
-- GDPR data export RPC, and account deletion RPC.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Profiles (extends auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  avatar_url text,
  preferred_language text not null default 'auto'
    check (preferred_language in ('auto', 'en', 'hi', 'ur', 'hinglish', 'ks')),
  default_snooze_minutes integer not null default 10
    check (default_snooze_minutes between 1 and 240),
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. Categories
-- ----------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  color text not null default '#4F6DF5',
  icon text not null default 'tag',
  is_default boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_categories_user_updated
  on public.categories (user_id, updated_at desc);

create unique index if not exists idx_categories_user_name_active
  on public.categories (user_id, lower(name))
  where deleted_at is null;

-- ----------------------------------------------------------------------------
-- 3. Reminders
-- ----------------------------------------------------------------------------
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 500),
  description text,
  category_id uuid references public.categories(id) on delete set null,
  tags text[] not null default '{}',
  priority text not null default 'none'
    check (priority in ('none', 'low', 'medium', 'high')),
  scheduled_at timestamptz,
  timezone text not null default 'UTC',
  status text not null default 'inbox'
    check (status in ('inbox', 'scheduled', 'overdue', 'completed', 'archived', 'deleted')),
  recurrence_rule jsonb,
  source_type text not null default 'manual'
    check (source_type in ('voice', 'manual')),
  -- Voice privacy: store text transcription only when user saves it; never store raw audio.
  original_transcription text,
  detected_language text
    check (detected_language is null or detected_language in ('en', 'hi', 'ur', 'hinglish', 'ks')),
  snoozed_until timestamptz,
  snooze_count integer not null default 0 check (snooze_count >= 0),
  version integer not null default 1 check (version >= 1),
  field_timestamps jsonb not null default '{}'::jsonb,
  device_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  archived_at timestamptz,
  deleted_at timestamptz
);

create index if not exists idx_reminders_user_status_scheduled
  on public.reminders (user_id, status, scheduled_at asc nulls last)
  where deleted_at is null;

create index if not exists idx_reminders_user_updated
  on public.reminders (user_id, updated_at asc);

create index if not exists idx_reminders_user_category
  on public.reminders (user_id, category_id)
  where deleted_at is null;

create index if not exists idx_reminders_search
  on public.reminders using gin (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(original_transcription, ''))
  );

-- ----------------------------------------------------------------------------
-- 4. Reminder Events (Audit & History Log)
-- ----------------------------------------------------------------------------
create table if not exists public.reminder_events (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (
    event_type in (
      'created', 'updated', 'scheduled', 'rescheduled', 'snoozed',
      'completed', 'reopened', 'overdue', 'archived', 'deleted',
      'restored', 'recurrence_advanced', 'synced', 'conflict_resolved'
    )
  ),
  previous_value jsonb,
  new_value jsonb,
  device_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_reminder_events_reminder
  on public.reminder_events (reminder_id, created_at desc);

create index if not exists idx_reminder_events_user_created
  on public.reminder_events (user_id, created_at asc);

-- ----------------------------------------------------------------------------
-- 5. Device Registrations (Push Tokens & Sync Metadata)
-- ----------------------------------------------------------------------------
create table if not exists public.device_registrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null,
  platform text not null check (platform in ('android', 'ios', 'web')),
  device_name text,
  push_token text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, device_id)
);

create index if not exists idx_device_registrations_user
  on public.device_registrations (user_id);

-- ----------------------------------------------------------------------------
-- 6. Automatic updated_at Trigger
-- ----------------------------------------------------------------------------
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

drop trigger if exists trg_categories_updated_at on public.categories;
create trigger trg_categories_updated_at
  before update on public.categories
  for each row execute function public.handle_updated_at();

drop trigger if exists trg_reminders_updated_at on public.reminders;
create trigger trg_reminders_updated_at
  before update on public.reminders
  for each row execute function public.handle_updated_at();

drop trigger if exists trg_device_registrations_updated_at on public.device_registrations;
create trigger trg_device_registrations_updated_at
  before update on public.device_registrations
  for each row execute function public.handle_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Provision Profile & Default Categories on User Signup
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.categories (user_id, name, color, icon, is_default, sort_order)
  values
    (new.id, 'Personal', '#4F6DF5', 'user', true, 1),
    (new.id, 'Work', '#0EA5E9', 'briefcase', true, 2),
    (new.id, 'Study', '#8B5CF6', 'book', true, 3),
    (new.id, 'Shopping', '#F59E0B', 'shopping-bag', true, 4),
    (new.id, 'Health & Fitness', '#10B981', 'heart', true, 5),
    (new.id, 'Other', '#64748B', 'tag', true, 6);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (Strict Owner-Only Isolation)
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.reminders enable row level security;
alter table public.reminder_events enable row level security;
alter table public.device_registrations enable row level security;

-- Profiles
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

-- Categories
create policy "Users can view own categories"
  on public.categories for select
  using (auth.uid() = user_id);

create policy "Users can insert own categories"
  on public.categories for insert
  with check (auth.uid() = user_id);

create policy "Users can update own categories"
  on public.categories for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own categories"
  on public.categories for delete
  using (auth.uid() = user_id);

-- Reminders
create policy "Users can view own reminders"
  on public.reminders for select
  using (auth.uid() = user_id);

create policy "Users can insert own reminders"
  on public.reminders for insert
  with check (auth.uid() = user_id);

create policy "Users can update own reminders"
  on public.reminders for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own reminders"
  on public.reminders for delete
  using (auth.uid() = user_id);

-- Reminder Events
create policy "Users can view own reminder events"
  on public.reminder_events for select
  using (auth.uid() = user_id);

create policy "Users can insert own reminder events"
  on public.reminder_events for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.reminders r
      where r.id = reminder_id and r.user_id = auth.uid()
    )
  );

create policy "Users can delete own reminder events"
  on public.reminder_events for delete
  using (auth.uid() = user_id);

-- Device Registrations
create policy "Users can manage own devices"
  on public.device_registrations for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 9. Privacy RPCs: Export User Data & Self-Service Account Deletion
-- ----------------------------------------------------------------------------
create or replace function public.export_user_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  return jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = uid),
    'categories', coalesce((select jsonb_agg(to_jsonb(c)) from public.categories c where c.user_id = uid), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(to_jsonb(r)) from public.reminders r where r.user_id = uid), '[]'::jsonb),
    'reminder_events', coalesce((select jsonb_agg(to_jsonb(e)) from public.reminder_events e where e.user_id = uid), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(to_jsonb(d)) from public.device_registrations d where d.user_id = uid), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.export_user_data() from public;
grant execute on function public.export_user_data() to authenticated;

create or replace function public.delete_user_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  -- Deleting from auth.users cascades to profiles, categories, reminders, events, and devices.
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_user_account() from public;
grant execute on function public.delete_user_account() to authenticated;

-- ----------------------------------------------------------------------------
-- 10. Realtime Publication
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.reminders;
    alter publication supabase_realtime add table public.categories;
    alter publication supabase_realtime add table public.reminder_events;
  end if;
exception
  when duplicate_object then null;
end;
$$;

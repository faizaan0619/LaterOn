'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { createLaterOnSupabaseClient, SupabaseSyncTransport } from '@lateron/shared';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL.trim() && SUPABASE_ANON_KEY.trim());
}

export function getWebSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createLaterOnSupabaseClient({
      url: SUPABASE_URL.trim(),
      anonKey: SUPABASE_ANON_KEY.trim(),
    });
  }
  return cachedClient;
}

export function getWebSyncTransport(): SupabaseSyncTransport | null {
  const client = getWebSupabaseClient();
  if (!client) return null;
  return new SupabaseSyncTransport(client);
}

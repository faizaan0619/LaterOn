'use client';

import React, { useState } from 'react';
import { Cloud, Info, X } from 'lucide-react';
import { useLaterOn } from './LaterOnProvider';

export function AuthModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { supabaseAvailable, signInWithEmail, signUpWithEmail, signInWithOAuth, pushToast } = useLaterOn();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'signin') {
        const res = await signInWithEmail(email, password);
        if (res.error) setError(res.error);
        else {
          pushToast({ message: 'Signed in! Syncing reminders…', variant: 'success' });
          onClose();
        }
      } else {
        const res = await signUpWithEmail(email, password, displayName);
        if (res.error) setError(res.error);
        else if (res.needsConfirmation) {
          setNotice('Account created. Check your email to confirm your address before signing in.');
        } else {
          pushToast({ message: 'Welcome to LaterOn!', variant: 'success' });
          onClose();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(4px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Account sign in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl p-6 space-y-5 animate-fade-up"
        style={{
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="w-5 h-5" style={{ color: 'var(--primary)' }} />
            <h3 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
              {mode === 'signin' ? 'Sign in for Cloud Sync' : 'Create a LaterOn account'}
            </h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {!supabaseAvailable ? (
          <div
            className="rounded-2xl p-4 space-y-2 text-xs leading-relaxed"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
          >
            <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--text)' }}>
              <Info className="w-4 h-4" style={{ color: 'var(--primary)' }} />
              Running in Local-First Offline Mode
            </div>
            <p>
              Supabase credentials are not configured in this environment. All reminders, categories, and
              history are stored privately on this device in IndexedDB.
            </p>
            <p>
              To enable Email, Google, and Apple sign-in plus real-time Android/iOS/Web sync, run{' '}
              <code className="px-1 py-0.5 rounded bg-black/10">supabase/migrations/0001_initial_schema.sql</code>{' '}
              and set <code className="px-1 py-0.5 rounded bg-black/10">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
              <code className="px-1 py-0.5 rounded bg-black/10">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void signInWithOAuth('google')}
                className="rounded-xl py-2.5 text-xs font-semibold border cursor-pointer hover:opacity-90"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                Continue with Google
              </button>
              <button
                type="button"
                onClick={() => void signInWithOAuth('apple')}
                className="rounded-xl py-2.5 text-xs font-semibold border cursor-pointer hover:opacity-90"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                Continue with Apple
              </button>
            </div>

            <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span className="h-px flex-1" style={{ backgroundColor: 'var(--border)' }} />
              or email
              <span className="h-px flex-1" style={{ backgroundColor: 'var(--border)' }} />
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'signup' && (
                <input
                  type="text"
                  required
                  placeholder="Display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm border bg-transparent"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                />
              )}
              <input
                type="email"
                required
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm border bg-transparent"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm border bg-transparent"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              />

              {error && (
                <p className="text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
                  {error}
                </p>
              )}
              {notice && (
                <p className="text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}>
                  {notice}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--primary)' }}
              >
                {loading ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setError(null);
                setNotice(null);
              }}
              className="w-full text-xs font-medium cursor-pointer"
              style={{ color: 'var(--primary-text)' }}
            >
              {mode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

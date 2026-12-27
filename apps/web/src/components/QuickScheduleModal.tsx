'use client';

import React, { useEffect, useState } from 'react';
import { addMinutes, QUICK_SCHEDULE_OPTIONS, resolveQuickSchedule } from '@lateron/shared';
import { X } from 'lucide-react';

function toLocalInputValue(iso: string | null | undefined): string {
  const date = iso ? new Date(iso) : addMinutes(new Date(), 30);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function QuickScheduleModal({
  open,
  title = 'Schedule reminder',
  initialIso,
  timezone,
  onClose,
  onSelect,
}: {
  open: boolean;
  title?: string;
  initialIso?: string | null;
  timezone: string;
  onClose: () => void;
  onSelect: (iso: string | null) => void;
}) {
  const [dateTimeVal, setDateTimeVal] = useState('');
  const [customMinutes, setCustomMinutes] = useState('17');

  useEffect(() => {
    if (open) {
      setDateTimeVal(toLocalInputValue(initialIso));
    }
  }, [open, initialIso]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(4px)' }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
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
          <h3 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Preset shortcuts */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_SCHEDULE_OPTIONS.filter((o) => o.type !== 'custom').map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                const d = resolveQuickSchedule(opt, new Date(), timezone);
                if (d) onSelect(d.toISOString());
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Custom minutes */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Custom minutes from now
          </label>
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={10080}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              className="flex-1 rounded-xl px-3 py-2 text-sm border bg-transparent"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            />
            <button
              type="button"
              onClick={() => {
                const mins = Number(customMinutes);
                if (Number.isFinite(mins) && mins >= 1) {
                  onSelect(addMinutes(new Date(), mins).toISOString());
                }
              }}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Set +{customMinutes}m
            </button>
          </div>
        </div>

        {/* Exact date/time */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Exact date &amp; time ({timezone})
          </label>
          <input
            type="datetime-local"
            value={dateTimeVal}
            onChange={(e) => setDateTimeVal(e.target.value)}
            className="w-full rounded-xl px-3 py-2 text-sm border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="text-xs font-medium cursor-pointer hover:underline"
            style={{ color: 'var(--text-muted)' }}
          >
            Remove schedule (Inbox)
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (!dateTimeVal) {
                  onSelect(null);
                  return;
                }
                const d = new Date(dateTimeVal);
                if (!Number.isNaN(d.getTime())) {
                  onSelect(d.toISOString());
                }
              }}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

'use client';

import React, { useEffect, useState } from 'react';
import { CATEGORY_COLORS, type Category, type CategoryIconName } from '@lateron/shared';
import { X } from 'lucide-react';
import { CATEGORY_ICON_OPTIONS, CategoryIcon } from './Icons';

export function CategoryModal({
  open,
  editing,
  onClose,
  onSave,
}: {
  open: boolean;
  editing?: Category | null;
  onClose: () => void;
  onSave: (data: { name: string; color: string; icon: CategoryIconName }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(CATEGORY_COLORS[0]!);
  const [icon, setIcon] = useState<CategoryIconName>('tag');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(editing?.name ?? '');
      setColor(editing?.color ?? CATEGORY_COLORS[0]!);
      setIcon(editing?.icon ?? 'tag');
    }
  }, [open, editing]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onSave({ name: name.trim(), color, icon });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(4px)' }}
      role="dialog"
      aria-modal="true"
      aria-label={editing ? 'Edit category' : 'New category'}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl p-6 space-y-5 animate-fade-up"
        style={{
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
            {editing ? 'Edit category' : 'New category'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Name
          </label>
          <input
            type="text"
            required
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Errands, Family, Side Project"
            className="w-full rounded-xl px-3 py-2 text-sm border bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Color
          </label>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={`Select color ${c}`}
                className="w-7 h-7 rounded-full cursor-pointer transition-transform"
                style={{
                  backgroundColor: c,
                  transform: color === c ? 'scale(1.18)' : 'scale(1)',
                  outline: color === c ? '2px solid var(--text)' : 'none',
                  outlineOffset: 2,
                }}
              />
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Icon
          </label>
          <div className="grid grid-cols-6 gap-2">
            {CATEGORY_ICON_OPTIONS.map((opt) => (
              <button
                key={opt.name}
                type="button"
                onClick={() => setIcon(opt.name)}
                title={opt.label}
                className="flex items-center justify-center h-9 rounded-xl cursor-pointer transition-colors"
                style={{
                  backgroundColor: icon === opt.name ? `${color}22` : 'var(--surface-muted)',
                  color: icon === opt.name ? color : 'var(--text-secondary)',
                }}
              >
                <CategoryIcon name={opt.name} className="w-4 h-4" />
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || saving}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--primary)' }}
          >
            {editing ? 'Save changes' : 'Create'}
          </button>
        </div>
      </form>
    </div>
  );
}

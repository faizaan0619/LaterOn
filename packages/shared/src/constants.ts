import type { CategoryIconName, LanguageMetadata, QuickScheduleOption, SupportedLanguage } from './types.js';

/**
 * Default categories provisioned for every new user (local or cloud).
 * Users can edit, delete, or create custom categories freely.
 */
export const DEFAULT_CATEGORIES: ReadonlyArray<{
  slug: string;
  name: string;
  color: string;
  icon: CategoryIconName;
  sortOrder: number;
}> = [
  { slug: 'personal', name: 'Personal', color: '#4F6DF5', icon: 'user', sortOrder: 1 },
  { slug: 'work', name: 'Work', color: '#0EA5E9', icon: 'briefcase', sortOrder: 2 },
  { slug: 'study', name: 'Study', color: '#8B5CF6', icon: 'book', sortOrder: 3 },
  { slug: 'shopping', name: 'Shopping', color: '#F59E0B', icon: 'shopping-bag', sortOrder: 4 },
  { slug: 'health', name: 'Health & Fitness', color: '#10B981', icon: 'heart', sortOrder: 5 },
  { slug: 'other', name: 'Other', color: '#64748B', icon: 'tag', sortOrder: 6 },
];

export const CATEGORY_COLORS: readonly string[] = [
  '#4F6DF5',
  '#0EA5E9',
  '#8B5CF6',
  '#EC4899',
  '#F43F5E',
  '#F97316',
  '#F59E0B',
  '#10B981',
  '#14B8A6',
  '#64748B',
];

export const QUICK_SCHEDULE_OPTIONS: ReadonlyArray<QuickScheduleOption> = [
  { id: '5m', label: 'In 5 minutes', shortLabel: '5m', type: 'relative-minutes', minutes: 5 },
  { id: '10m', label: 'In 10 minutes', shortLabel: '10m', type: 'relative-minutes', minutes: 10 },
  { id: '15m', label: 'In 15 minutes', shortLabel: '15m', type: 'relative-minutes', minutes: 15 },
  { id: '20m', label: 'In 20 minutes', shortLabel: '20m', type: 'relative-minutes', minutes: 20 },
  { id: '30m', label: 'In 30 minutes', shortLabel: '30m', type: 'relative-minutes', minutes: 30 },
  { id: '45m', label: 'In 45 minutes', shortLabel: '45m', type: 'relative-minutes', minutes: 45 },
  { id: '1h', label: 'In 1 hour', shortLabel: '1h', type: 'relative-minutes', minutes: 60 },
  { id: '2h', label: 'In 2 hours', shortLabel: '2h', type: 'relative-minutes', minutes: 120 },
  { id: 'tonight', label: 'Tonight (8:00 PM)', shortLabel: 'Tonight', type: 'preset', preset: 'tonight' },
  { id: 'tomorrow', label: 'Tomorrow (9:00 AM)', shortLabel: 'Tomorrow', type: 'preset', preset: 'tomorrow' },
  { id: 'custom', label: 'Custom date & time', shortLabel: 'Custom', type: 'custom' },
];

export const SNOOZE_OPTIONS_MINUTES = [5, 10, 15, 30, 60] as const;

/**
 * Extensible multilingual language registry.
 * Additional languages can be registered at runtime via registerLanguage().
 */
const LANGUAGE_REGISTRY: Record<string, LanguageMetadata> = {
  en: {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    bcp47: 'en-US',
    direction: 'ltr',
    fallbackLocales: ['en-IN', 'en-GB', 'en-US'],
    offlineSupportNote:
      'Supported offline on most iOS and Android devices when the on-device English pack is installed. Web browsers generally require an internet connection for Web Speech API.',
    hasDownloadableModelSpec: true,
  },
  hi: {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    bcp47: 'hi-IN',
    direction: 'ltr',
    fallbackLocales: ['hi-IN', 'en-IN'],
    offlineSupportNote:
      'On-device Hindi recognition is supported on select Android devices (Google Speech Services pack) and newer iOS versions. Web browsers typically process Hindi online.',
    hasDownloadableModelSpec: true,
  },
  ur: {
    code: 'ur',
    name: 'Urdu',
    nativeName: 'اردو',
    bcp47: 'ur-PK',
    direction: 'rtl',
    fallbackLocales: ['ur-IN', 'ur-PK', 'hi-IN'],
    offlineSupportNote:
      'Offline Urdu speech recognition is limited across native OS engines. Requires a downloadable model pack on mobile or online fallback where unavailable.',
    hasDownloadableModelSpec: true,
  },
  hinglish: {
    code: 'hinglish',
    name: 'Hinglish',
    nativeName: 'Hinglish (Hindi + English)',
    bcp47: 'en-IN',
    direction: 'ltr',
    fallbackLocales: ['hi-IN', 'en-IN'],
    offlineSupportNote:
      'Mixed Hindi-English speech uses en-IN / hi-IN recognition depending on platform availability. NLP time/task parsing always works 100% offline.',
    hasDownloadableModelSpec: true,
  },
  ks: {
    code: 'ks',
    name: 'Kashmiri',
    nativeName: 'कॉशुर / کٲشُر',
    bcp47: 'ks-IN',
    direction: 'rtl',
    fallbackLocales: ['ur-IN', 'hi-IN', 'en-IN'],
    offlineSupportNote:
      'Kashmiri does not have native offline OS speech recognition on most Android, iOS, or Web platforms today. NLP parsing for romanized and scripted Kashmiri runs 100% offline; voice capture uses the closest available recognizer or manual entry.',
    hasDownloadableModelSpec: false,
  },
};

export function getSupportedLanguages(): LanguageMetadata[] {
  return Object.values(LANGUAGE_REGISTRY);
}

export function getLanguageMetadata(code: SupportedLanguage): LanguageMetadata {
  return LANGUAGE_REGISTRY[code] ?? LANGUAGE_REGISTRY['en']!;
}

export function registerLanguage(metadata: LanguageMetadata): void {
  LANGUAGE_REGISTRY[metadata.code] = metadata;
}

export const DESIGN_TOKENS = {
  colors: {
    light: {
      bg: '#F8F9FC',
      surface: '#FFFFFF',
      surfaceElevated: '#FFFFFF',
      surfaceMuted: '#F1F3F9',
      border: '#E5E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#94A3B8',
      primary: '#4F6DF5',
      primaryHover: '#3D5BE0',
      primarySoft: '#EEF2FF',
      danger: '#EF4444',
      dangerSoft: '#FEF2F2',
      warning: '#F59E0B',
      warningSoft: '#FFFBEB',
      success: '#10B981',
      successSoft: '#ECFDF5',
    },
    dark: {
      bg: '#0B0E14',
      surface: '#121721',
      surfaceElevated: '#181F2C',
      surfaceMuted: '#1E2636',
      border: '#242D40',
      text: '#F1F5F9',
      textSecondary: '#94A3B8',
      textMuted: '#64748B',
      primary: '#6B86FF',
      primaryHover: '#8098FF',
      primarySoft: '#1B2547',
      danger: '#F87171',
      dangerSoft: '#2E1619',
      warning: '#FBBF24',
      warningSoft: '#2B2212',
      success: '#34D399',
      successSoft: '#102A22',
    },
  },
  radii: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 22,
    full: 9999,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
  },
} as const;

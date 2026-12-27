import type {
  AmbiguityOption,
  ParseAmbiguity,
  ParsedReminder,
  RecurrenceRule,
  ReminderPriority,
  ScheduleIntentType,
  SupportedLanguage,
} from './types.js';
import { addCalendarDays, addMinutes, getZonedParts, zonedPartsToUtc } from './scheduler.js';
import { getLocalTimezone } from './id.js';

/**
 * Normalize Devanagari (०-९) and Extended Arabic-Indic/Urdu (۰-۹, ٠-٩) digits to ASCII 0-9.
 */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

/**
 * Word-to-number map spanning English, Hindi/Hinglish/Urdu, and romanized Kashmiri.
 */
const WORD_NUMBERS: Record<string, number> = {
  // English
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty-five': 45,
  fifty: 50,
  half: 0.5,
  quarter: 0.25,
  // Hindi / Hinglish / Urdu (romanized)
  ek: 1,
  do: 2,
  teen: 3,
  tin: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  chay: 6,
  cheh: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  pandrah: 15,
  bees: 20,
  pachees: 25,
  tees: 30,
  chalees: 40,
  paintalis: 45,
  aadha: 0.5,
  aadhe: 0.5,
  aadhi: 0.5,
  adha: 0.5,
  adhe: 0.5,
  dedh: 1.5,
  dhai: 2.5,
  // Kashmiri (romanized)
  akh: 1,
  zih: 2,
  zii: 2,
  tre: 3,
  tshor: 4,
  pants: 5,
  sheh: 6,
  sath: 7,
  aeth: 8,
  nav: 9,
  dah: 10,
  pandah: 15,
  vuh: 20,
  treh: 30,
  od: 0.5,
  // Devanagari
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  पाँच: 5,
  दस: 10,
  पंद्रह: 15,
  बीस: 20,
  तीस: 30,
  आधे: 0.5,
  आधा: 0.5,
  डेढ़: 1.5,
  ढाई: 2.5,
  // Urdu
  ایک: 1,
  دو: 2,
  تین: 3,
  چار: 4,
  پانچ: 5,
  دس: 10,
  پندرہ: 15,
  بیس: 20,
  تیس: 30,
  آدھے: 0.5,
  آدھا: 0.5,
};

const HINGLISH_MARKERS = [
  'mujhe',
  'yaad',
  'dilana',
  'karna',
  'karni',
  'baad',
  'kal',
  'aaj',
  'parso',
  'subah',
  'shaam',
  'sham',
  'raat',
  'dopahar',
  'baje',
  'peena',
  'leni',
  'lena',
  'dena',
  'jaana',
  'jana',
  'hai',
  'hain',
  'ko',
  'ke',
  'ghante',
  'ghanta',
  'roz',
  'rozana',
  'har',
  'zaroori',
  'jaldi',
  'karwana',
  'bata',
  'batana',
  'abhi',
];

const KASHMIRI_MARKERS = [
  'pagah',
  'az',
  'kaal',
  'kale',
  'subuh',
  'dopar',
  'pat',
  'peth',
  'karun',
  'yun',
  'thav',
  'thavun',
  'mye',
  'me',
  'che',
  'chhu',
  'ganteh',
  'baji',
  'raath',
  'kashur',
  'kashmiri',
  'dawayi',
  'tresh',
  'czur',
  'akh',
  'zih',
  'tre',
  'dah',
];

const ENGLISH_MARKERS = [
  'remind',
  'tomorrow',
  'today',
  'tonight',
  'after',
  'minutes',
  'minute',
  'hours',
  'hour',
  'every',
  'daily',
  'weekly',
  'monthly',
  'morning',
  'evening',
  'afternoon',
  'night',
  'please',
  'call',
  'submit',
  'meeting',
  'buy',
  'take',
];

export function detectLanguage(text: string): { language: SupportedLanguage; confidence: number } {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasArabicUrdu = /[\u0600-\u06FF]/.test(text);
  // Kashmiri Perso-Arabic uses specific extended characters like ٲ ۄ ۍ ؠ
  const hasKashmiriScript = /[\u0672\u06C4\u06CD\u0620]/.test(text);

  if (hasKashmiriScript) {
    return { language: 'ks', confidence: 0.92 };
  }
  if (hasDevanagari) {
    const hasLatin = /[a-zA-Z]{2,}/.test(text);
    return { language: hasLatin ? 'hinglish' : 'hi', confidence: 0.9 };
  }
  if (hasArabicUrdu) {
    return { language: 'ur', confidence: 0.9 };
  }

  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let ksScore = 0;
  let hiScore = 0;
  let enScore = 0;

  for (const token of tokens) {
    if (KASHMIRI_MARKERS.includes(token)) ksScore += 1;
    if (HINGLISH_MARKERS.includes(token)) hiScore += 1;
    if (ENGLISH_MARKERS.includes(token)) enScore += 1;
  }

  // Distinct Kashmiri cues win over Hinglish overlap (e.g. "pagah", "pat", "thav", "mye")
  const strongKs = tokens.some((t) => ['pagah', 'pat', 'thav', 'thavun', 'mye', 'chhu', 'baji', 'ganteh', 'tresh'].includes(t));
  if (strongKs || (ksScore >= 2 && ksScore >= hiScore)) {
    return { language: 'ks', confidence: Math.min(0.95, 0.55 + ksScore * 0.12) };
  }
  if (hiScore >= 1) {
    return { language: 'hinglish', confidence: Math.min(0.95, 0.5 + hiScore * 0.1) };
  }
  if (enScore >= 1) {
    return { language: 'en', confidence: Math.min(0.95, 0.6 + enScore * 0.08) };
  }
  return { language: 'en', confidence: 0.5 };
}

function parseNumberToken(token: string): number | null {
  const clean = token.toLowerCase().trim();
  if (/^\d+(\.\d+)?$/.test(clean)) {
    return Number(clean);
  }
  if (clean in WORD_NUMBERS) {
    return WORD_NUMBERS[clean] ?? null;
  }
  return null;
}

const WEEKDAY_NAMES: Array<{ patterns: string[]; day: number }> = [
  { patterns: ['sunday', 'sun', 'itwar', 'aitwar', 'ravivar', 'athwar'], day: 0 },
  { patterns: ['monday', 'mon', 'somwar', 'somvaar', 'peer', 'tsandarwar'], day: 1 },
  { patterns: ['tuesday', 'tue', 'tues', 'mangalwar', 'mangal', 'bomwar'], day: 2 },
  { patterns: ['wednesday', 'wed', 'budhwar', 'budh', 'bodwar'], day: 3 },
  { patterns: ['thursday', 'thu', 'thur', 'thurs', 'guruwar', 'jummerat', 'virwar', 'braswar'], day: 4 },
  { patterns: ['friday', 'fri', 'shukrawar', 'shukrwar', 'juma', 'jumma'], day: 5 },
  { patterns: ['saturday', 'sat', 'shanivar', 'shaniwar', 'hafta', 'batwar'], day: 6 },
];

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function findWeekday(text: string): { day: number; matched: string } | null {
  const lower = text.toLowerCase();
  for (const entry of WEEKDAY_NAMES) {
    for (const pat of entry.patterns) {
      const re = new RegExp(`\\b${pat}\\b`, 'i');
      const m = lower.match(re);
      if (m) return { day: entry.day, matched: m[0] };
    }
  }
  return null;
}

function detectPriority(text: string): ReminderPriority {
  const lower = text.toLowerCase();
  if (/\b(urgent|asap|critical|immediately|emergency|zaroori|bahut zaroori|jaldi|foran|فوری|ضروری|ज़रूरी)\b/i.test(lower)) {
    return 'high';
  }
  if (/\b(important|priority|high priority|must|imp|aham|اہم)\b/i.test(lower)) {
    return 'medium';
  }
  if (/\b(low priority|whenever|maybe|sometime|aaram se)\b/i.test(lower)) {
    return 'low';
  }
  return 'none';
}

function suggestCategory(text: string): string | null {
  const lower = text.toLowerCase();
  if (/\b(buy|grocer(?:y|ies)|shop|shopping|milk|sabzi|sabji|vegetables|fruits|order|amazon|bazaar|market|kharid|kharidna|leni|doodh|سبزی|دودھ|खरीदना|सब्जी)\b/i.test(lower)) {
    return 'Shopping';
  }
  if (/\b(assignment|exam|study|homework|class|lecture|college|university|school|notes|book|read|revise|quiz|test|thesis|padhna|padhai|parhai|کتاب|امتحان|पढ़ाई)\b/i.test(lower)) {
    return 'Study';
  }
  if (/\b(meeting|client|office|report|email|slack|deploy|standup|presentation|project|boss|manager|deadline|invoice|salary|kaam|office|کام|میٹنگ|ऑफिस)\b/i.test(lower)) {
    return 'Work';
  }
  if (/\b(water|pani|paani|tresh|drink|medicine|meds|tablet|pill|doctor|gym|workout|walk|run|exercise|yoga|sleep|dawa|dawayi|dawai|pani peena|پانی|دوا|दवा|पानी)\b/i.test(lower)) {
    return 'Health & Fitness';
  }
  if (/\b(call|phone|text|message|whatsapp|mom|dad|mother|father|brother|sister|friend|ahmad|birthday|family|home|rent|bill|ammi|abbu|bhai|behan|dost|ghar|فون|کال|कॉल|फोन)\b/i.test(lower)) {
    return 'Personal';
  }
  return null;
}

interface RelativeMatch {
  minutes: number;
  matched: string;
}

function matchRelativeDuration(text: string): RelativeMatch | null {
  // Handle special Hinglish/English idioms first
  const specialPatterns: Array<{ re: RegExp; minutes: number }> = [
    { re: /\b(?:after|in)\s+(?:a\s+)?half\s+(?:an\s+)?hour\b/i, minutes: 30 },
    { re: /\bhalf\s+(?:an\s+)?hour\s+later\b/i, minutes: 30 },
    { re: /\b(?:after|in)\s+(?:a\s+)?quarter\s+(?:of\s+an\s+)?hour\b/i, minutes: 15 },
    { re: /\b(?:after|in)\s+an?\s+hour\s+and\s+(?:a\s+)?half\b/i, minutes: 90 },
    { re: /\b(?:aadhe?|adhe?|aadha|adha)\s+ghant[ea]y?\s*(?:baad|ke\s+baad|mein|me|pat|peth)?\b/i, minutes: 30 },
    { re: /\bdedh\s+ghant[ea]y?\s*(?:baad|ke\s+baad|mein|me)?\b/i, minutes: 90 },
    { re: /\bdhai\s+ghant[ea]y?\s*(?:baad|ke\s+baad|mein|me)?\b/i, minutes: 150 },
    { re: /\b(?:ek\s+)?ghant[ea]y?\s+(?:baad|ke\s+baad|mein|me)\b/i, minutes: 60 },
    { re: /(?:آدھے|آدھا)\s*گھنٹے\s*(?:بعد|میں)/, minutes: 30 },
    { re: /(?:आधे|आधा)\s*घंटे?\s*(?:बाद|में)/, minutes: 30 },
    { re: /\b(?:after|in)\s+(?:a\s+)?(?:few|couple\s+of)\s+minutes\b/i, minutes: 5 },
    { re: /\b(?:od)\s+gant[ea]h?\s*(?:pat|peth)?\b/i, minutes: 60 },
  ];

  for (const sp of specialPatterns) {
    const m = text.match(sp.re);
    if (m) return { minutes: sp.minutes, matched: m[0] };
  }

  // Compound: "1 hour 30 minutes" / "1 ghanta 15 minute baad"
  const compoundRe = /(?:(?:after|in)\s+)?(\d+)\s*(?:hours?|hrs?|h|ghant[ea]y?)\s*(?:and\s+)?(\d+)\s*(?:minutes?|mins?|m)\s*(?:baad|ke\s+baad|later|from\s+now|mein|me|pat|peth)?/i;
  const cm = text.match(compoundRe);
  if (cm && cm[1] && cm[2]) {
    const hrs = Number(cm[1]);
    const mins = Number(cm[2]);
    if (hrs >= 0 && mins >= 0 && hrs + mins > 0) {
      return { minutes: hrs * 60 + mins, matched: cm[0] };
    }
  }

  // English prefix: "after 17 minutes", "in 2 hours", "in ten mins", "in 3 days"
  const enRelRe = /\b(?:after|in|within)\s+([a-z0-9.\u0966-\u096F\u06F0-\u06F9-]+)\s*(minutes?|mins?|m|hours?|hrs?|hr|h|days?|d)\b/i;
  const em = text.match(enRelRe);
  if (em && em[1] && em[2]) {
    const num = parseNumberToken(em[1]);
    if (num !== null && num > 0) {
      const unit = em[2].toLowerCase();
      const mult = unit.startsWith('h') ? 60 : unit.startsWith('d') ? 1440 : 1;
      return { minutes: Math.round(num * mult), matched: em[0] };
    }
  }

  // Suffix form (English / Hinglish / Hindi / Urdu / Kashmiri):
  // "15 minute baad", "2 ghante baad", "20 mins later", "15 منٹ بعد", "15 मिनट बाद", "15 min pat"
  const suffixRe = /([a-z0-9.\u0966-\u096F\u06F0-\u06F9\u0900-\u097F\u0600-\u06FF-]+)\s*(minutes?|mins?|min|m|hours?|hrs?|hr|h|ghant[ea]y?|ganteh?|days?|din|منٹ|گھنٹے?|گھنٹہ|मिनट|घंटे?|घंटा)\s*(?:ke\s+)?(?:baad|bad|later|from\s+now|mein|me|pat|peth|बाद|میں|بعد)\b/i;
  const sm = text.match(suffixRe);
  if (sm && sm[1] && sm[2]) {
    const num = parseNumberToken(sm[1]);
    if (num !== null && num > 0) {
      const unit = sm[2].toLowerCase();
      const mult =
        unit.startsWith('h') || unit.startsWith('gh') || unit.startsWith('ga') || unit.includes('گھنٹ') || unit.includes('घंट')
          ? 60
          : unit.startsWith('d') || unit === 'din'
            ? 1440
            : 1;
      return { minutes: Math.round(num * mult), matched: sm[0] };
    }
  }

  // Urdu/Hindi suffix without \b (since Unicode word boundaries fail on Devanagari/Arabic in JS)
  const unicodeSuffixRe = /(\d+(?:\.\d+)?|ایک|دو|تین|چار|پانچ|دس|پندرہ|بیس|تیس|एक|दो|तीन|चार|पांच|पाँच|दस|पंद्रह|बीस|तीस)\s*(منٹ|گھنٹے|گھنٹہ|मिनट|घंटे|घंटा)\s*(?:کے\s*)?(بعد|میں|बाद|में)/;
  const um = text.match(unicodeSuffixRe);
  if (um && um[1] && um[2]) {
    const num = parseNumberToken(um[1]);
    if (num !== null && num > 0) {
      const isHour = um[2].includes('گھنٹ') || um[2].includes('घंट');
      return { minutes: Math.round(num * (isHour ? 60 : 1)), matched: um[0] };
    }
  }

  return null;
}

interface DayPeriod {
  period: 'morning' | 'afternoon' | 'evening' | 'night';
  defaultHour: number;
  matched: string;
}

function matchDayPeriod(text: string): DayPeriod | null {
  const lower = text.toLowerCase();
  if (/\b(subah|subuh|morning|fajr|suprabhat)\b/i.test(lower) || /(صبح|सुबह)/.test(text)) {
    const m = text.match(/\b(subah|subuh|morning|fajr)\b|(صبح|सुबह)/i);
    return { period: 'morning', defaultHour: 9, matched: m?.[0] ?? 'morning' };
  }
  if (/\b(dopahar|dopar|afternoon|noon|zohar)\b/i.test(lower) || /(دوپہر|दोपहर)/.test(text)) {
    const m = text.match(/\b(dopahar|dopar|afternoon|noon|zohar)\b|(دوپہر|दोपहर)/i);
    return { period: 'afternoon', defaultHour: 14, matched: m?.[0] ?? 'afternoon' };
  }
  if (/\b(shaam|sham|evening|maghrib)\b/i.test(lower) || /(شام|शाम)/.test(text)) {
    const m = text.match(/\b(shaam|sham|evening|maghrib)\b|(شام|शाम)/i);
    return { period: 'evening', defaultHour: 19, matched: m?.[0] ?? 'evening' };
  }
  if (/\b(raat|raath|tonight|night|isha)\b/i.test(lower) || /(رات|रात)/.test(text)) {
    const m = text.match(/\b(raat|raath|tonight|night|isha)\b|(رات|रात)/i);
    return { period: 'night', defaultHour: 21, matched: m?.[0] ?? 'night' };
  }
  return null;
}

interface ClockTimeMatch {
  hour: number;
  minute: number;
  hasExplicitMeridiem: boolean;
  meridiem?: 'am' | 'pm';
  matched: string;
}

function matchClockTime(text: string): ClockTimeMatch | null {
  // Exact 12-hour or 24-hour with colon or AM/PM: "10 AM", "10:30 pm", "at 18:00", "7:15"
  const ampmRe = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i;
  const m1 = text.match(ampmRe);
  if (m1 && m1[1]) {
    let hour = Number(m1[1]);
    const minute = m1[2] ? Number(m1[2]) : 0;
    const isPm = m1[3]!.toLowerCase().startsWith('p');
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59) {
      if (isPm && hour < 12) hour += 12;
      if (!isPm && hour === 12) hour = 0;
      return {
        hour,
        minute,
        hasExplicitMeridiem: true,
        meridiem: isPm ? 'pm' : 'am',
        matched: m1[0],
      };
    }
  }

  // "9 baje", "7:30 baje", "9 baji", "9 بجے", "9 बजे"
  const bajeRe = /(\d{1,2})(?::(\d{2}))?\s*(?:baje|baji|بجے|बजे)/i;
  const m2 = text.match(bajeRe);
  if (m2 && m2[1]) {
    const hour = Number(m2[1]);
    const minute = m2[2] ? Number(m2[2]) : 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return {
        hour,
        minute,
        hasExplicitMeridiem: hour >= 13,
        matched: m2[0],
      };
    }
  }

  // "at 14:30" or "at 7" or standalone "14:30"
  const colonRe = /\b(?:at\s+)?(\d{1,2}):(\d{2})\b/i;
  const m3 = text.match(colonRe);
  if (m3 && m3[1] && m3[2]) {
    const hour = Number(m3[1]);
    const minute = Number(m3[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return {
        hour,
        minute,
        hasExplicitMeridiem: hour >= 13 || hour === 0,
        matched: m3[0],
      };
    }
  }

  // "at 7" / "at 10" (ambiguous unless period specified)
  const atHourRe = /\bat\s+(\d{1,2})\b/i;
  const m4 = text.match(atHourRe);
  if (m4 && m4[1]) {
    const hour = Number(m4[1]);
    if (hour >= 0 && hour <= 23) {
      return {
        hour,
        minute: 0,
        hasExplicitMeridiem: hour >= 13 || hour === 0,
        matched: m4[0],
      };
    }
  }

  return null;
}

function applyDayPeriodToHour(hour: number, period: DayPeriod['period'] | null): number {
  if (!period) return hour;
  if (period === 'morning') {
    return hour === 12 ? 0 : hour > 12 ? hour - 12 : hour;
  }
  if (period === 'afternoon') {
    if (hour === 12) return 12;
    return hour < 12 ? hour + 12 : hour;
  }
  if (period === 'evening') {
    return hour < 12 ? hour + 12 : hour;
  }
  if (period === 'night') {
    if (hour === 12) return 0;
    return hour < 12 && hour >= 6 ? hour + 12 : hour;
  }
  return hour;
}

function matchRecurrence(text: string): { rule: RecurrenceRule; matched: string } | null {
  const lower = text.toLowerCase();

  // Every N hours / minutes / days / weeks / months
  const everyNRe = /\b(?:every|har)\s+(\d+)\s*(minutes?|mins?|hours?|hrs?|days?|din|weeks?|haft[ea]|months?|mahin[ea])\b/i;
  const mN = lower.match(everyNRe);
  if (mN && mN[1] && mN[2]) {
    const interval = Math.max(1, Number(mN[1]));
    const unit = mN[2];
    if (unit.startsWith('min')) {
      return { rule: { frequency: 'custom', interval, customUnit: 'minute' }, matched: mN[0] };
    }
    if (unit.startsWith('h') && !unit.startsWith('haft')) {
      return { rule: { frequency: 'custom', interval, customUnit: 'hour' }, matched: mN[0] };
    }
    if (unit.startsWith('d')) {
      return { rule: { frequency: 'daily', interval }, matched: mN[0] };
    }
    if (unit.startsWith('w') || unit.startsWith('haft')) {
      return { rule: { frequency: 'weekly', interval }, matched: mN[0] };
    }
    if (unit.startsWith('m')) {
      return { rule: { frequency: 'monthly', interval }, matched: mN[0] };
    }
  }

  // Every weekday / har somwar
  const everyDayNameRe = /\b(?:every|har)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat|somwar|mangalwar|budhwar|guruwar|shukrawar|shanivar|itwar|juma|jumma|peer)\b/i;
  const mWd = lower.match(everyDayNameRe);
  if (mWd && mWd[1]) {
    const found = findWeekday(mWd[1]);
    if (found) {
      return {
        rule: { frequency: 'weekly', interval: 1, daysOfWeek: [found.day] },
        matched: mWd[0],
      };
    }
  }

  if (/\b(?:every\s+day|daily|rozana|har\s+roz|har\s+din|everyday)\b/i.test(lower) || /(روزانہ|ہر\s*روز|रोजाना|रोज़)/.test(text)) {
    const m = text.match(/\b(?:every\s+day|daily|rozana|har\s+roz|har\s+din|everyday)\b|(روزانہ|ہر\s*روز|रोजाना|रोज़)/i);
    return { rule: { frequency: 'daily', interval: 1 }, matched: m?.[0] ?? 'daily' };
  }

  if (/\b(?:every\s+week|weekly|har\s+hafte|haftawar)\b/i.test(lower) || /(ہر\s*ہفتے|साप्ताहिक)/.test(text)) {
    const m = text.match(/\b(?:every\s+week|weekly|har\s+hafte|haftawar)\b|(ہر\s*ہفتے|साप्ताहिक)/i);
    return { rule: { frequency: 'weekly', interval: 1 }, matched: m?.[0] ?? 'weekly' };
  }

  if (/\b(?:every\s+month|monthly|har\s+mahine|mahana)\b/i.test(lower) || /(ہر\s*مہینے|मासिक)/.test(text)) {
    const m = text.match(/\b(?:every\s+month|monthly|har\s+mahine|mahana)\b|(ہر\s*مہینے|मासिक)/i);
    return { rule: { frequency: 'monthly', interval: 1 }, matched: m?.[0] ?? 'monthly' };
  }

  if (/\b(?:weekdays|every\s+weekday)\b/i.test(lower)) {
    const m = text.match(/\b(?:every\s+weekday|weekdays)\b/i);
    return { rule: { frequency: 'weekly', interval: 1, daysOfWeek: [1, 2, 3, 4, 5] }, matched: m?.[0] ?? 'weekdays' };
  }

  return null;
}

interface DayOffsetMatch {
  dayOffset?: number;
  explicitDate?: { year: number; month: number; day: number };
  matched: string;
}

function matchDateReference(text: string, now: Date, timezone: string): DayOffsetMatch | null {
  const lower = text.toLowerCase();
  const parts = getZonedParts(now, timezone);

  // Explicit month + day: "25 December", "Dec 25", "January 5"
  const monthNamesJoined = Object.keys(MONTH_NAMES).join('|');
  const dmyRe = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNamesJoined})(?:\\s+(\\d{4}))?\\b`, 'i');
  const mdyRe = new RegExp(`\\b(${monthNamesJoined})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i');
  const dmy = text.match(dmyRe);
  if (dmy && dmy[1] && dmy[2]) {
    const day = Number(dmy[1]);
    const month = MONTH_NAMES[dmy[2].toLowerCase()]!;
    let year = dmy[3] ? Number(dmy[3]) : parts.year;
    if (!dmy[3] && (month < parts.month || (month === parts.month && day < parts.day))) {
      year += 1;
    }
    return { explicitDate: { year, month, day }, matched: dmy[0] };
  }
  const mdy = text.match(mdyRe);
  if (mdy && mdy[1] && mdy[2]) {
    const month = MONTH_NAMES[mdy[1].toLowerCase()]!;
    const day = Number(mdy[2]);
    let year = mdy[3] ? Number(mdy[3]) : parts.year;
    if (!mdy[3] && (month < parts.month || (month === parts.month && day < parts.day))) {
      year += 1;
    }
    return { explicitDate: { year, month, day }, matched: mdy[0] };
  }

  // Day after tomorrow / parso
  const parsoMatch = text.match(/\b(day\s+after\s+tomorrow|parso|parson|kalka\s+baad)\b|(پرسوں|परसों)/i);
  if (parsoMatch) {
    return { dayOffset: 2, matched: parsoMatch[0] };
  }

  // Tomorrow / kal / pagah (Kashmiri)
  const tomorrowMatch = text.match(/\b(tomorrow|tmrw|tmr|kal|pagah)\b|(کل|कल)/i);
  if (tomorrowMatch) {
    return { dayOffset: 1, matched: tomorrowMatch[0] };
  }

  // Today / tonight / aaj / az (Kashmiri)
  const todayMatch = text.match(/\b(today|tonight|aaj|aj|az)\b|(آج|आज)/i);
  if (todayMatch) {
    return { dayOffset: 0, matched: todayMatch[0] };
  }

  // Weekday (e.g., "next Monday", "on Friday")
  const wd = findWeekday(lower);
  if (wd) {
    let diff = wd.day - parts.weekday;
    const hasNext = /\bnext\s+/i.test(lower);
    if (diff < 0 || (diff === 0 && hasNext)) {
      diff += 7;
    }
    if (diff === 0) {
      diff = 0; // Same day; later past-check bumps to next week if clock already passed
    }
    const nextRe = new RegExp(`\\b(?:on|next|this)?\\s*${wd.matched}\\b`, 'i');
    const nm = text.match(nextRe);
    return { dayOffset: diff, matched: nm?.[0] ?? wd.matched };
  }

  return null;
}

/**
 * Clean trigger phrases and matched time segments out of the raw input to form a crisp reminder title.
 */
function cleanTaskTitle(raw: string, phrasesToRemove: string[]): string {
  let cleaned = raw;

  for (const phrase of phrasesToRemove) {
    if (!phrase) continue;
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), ' ');
  }

  // Strip common leading/trailing reminder intents in English, Hinglish, Hindi, Urdu, Kashmiri
  const leadingPatterns = [
    /^\s*(?:please\s+)?remind\s+me\s+(?:to\s+|about\s+|that\s+)?/i,
    /^\s*(?:please\s+)?set\s+(?:a\s+)?reminder\s+(?:to\s+|for\s+)?/i,
    /^\s*(?:don'?t\s+forget\s+to\s+)/i,
    /^\s*(?:mujhe|mjhe|muje|humain|mye|me)\s+/i,
    /^\s*(?:مجھے|मुझे)\s+/,
    /^\s*(?:on|at|for|to|by|in|after)\s+(?=[a-z0-9])/i,
  ];
  for (let pass = 0; pass < 3; pass += 1) {
    for (const re of leadingPatterns) {
      cleaned = cleaned.replace(re, ' ');
    }
  }

  const trailingPatterns = [
    /\s*(?:yaad\s+dilana|yaad\s+dila\s+dena|yaad\s+karwana|yaad\s+rakhna|yaad\s+thav|yaad\s+thavun|remind\s+karna|karna\s+hai|karni\s+hai|karna\s+hoga|hain|hai|please|plz|ko|ke\s+liye)\s*[.!?,]*\s*$/i,
    /\s*(?:یاد\s*دلانا|یاد\s*دلا\s*دینا|یاد\s*رکھنا|کرنا\s*ہے|ہیں|ہے)\s*[.۔!?,]*\s*$/,
    /\s*(?:याद\s*दिलाना|याद\s*रखना|करना\s*है|करनी\s*है|हैं|है)\s*[.!?,|।]*\s*$/,
  ];
  for (let pass = 0; pass < 3; pass += 1) {
    for (const re of trailingPatterns) {
      cleaned = cleaned.replace(re, ' ');
    }
  }

  // Strip dangling prepositions / punctuation left behind
  cleaned = cleaned
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, '')
    .replace(/\b(?:at|on|in|by|for|to|ke|ka|ki|ko)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return raw.trim();
  }
  // Capitalize first Latin letter if appropriate
  return /^[a-z]/.test(cleaned) ? cleaned[0]!.toUpperCase() + cleaned.slice(1) : cleaned;
}

export interface ParseReminderOptions {
  now?: Date;
  timezone?: string;
}

/**
 * Main entry point: parses a natural-language thought (typed or voice-transcribed)
 * in English, Hindi, Urdu, Hinglish, or Kashmiri into a structured reminder interpretation.
 *
 * Works 100% offline with zero network calls.
 * Detects ambiguity explicitly instead of silently guessing.
 */
export function parseReminderInput(
  rawInput: string,
  options: ParseReminderOptions = {}
): ParsedReminder {
  const now = options.now ?? new Date();
  const timezone = options.timezone ?? getLocalTimezone();
  const trimmed = rawInput.trim();
  const normalized = normalizeDigits(trimmed);

  const lang = detectLanguage(normalized);
  const suggestedPriority = detectPriority(normalized);
  const suggestedCategoryName = suggestCategory(normalized);
  const warnings: string[] = [];

  if (!trimmed) {
    return {
      rawInput,
      title: '',
      detectedLanguage: lang.language,
      languageConfidence: lang.confidence,
      intentType: 'unscheduled',
      scheduledAt: null,
      timezone,
      relativeMinutes: null,
      recurrenceRule: null,
      suggestedPriority: 'none',
      suggestedCategoryName: null,
      matchedTimePhrase: null,
      confidence: 0,
      ambiguity: null,
      warnings: ['Enter or speak a reminder to get started.'],
    };
  }

  const phrasesToRemove: string[] = [];
  const recurrence = matchRecurrence(normalized);
  if (recurrence) {
    phrasesToRemove.push(recurrence.matched);
  }

  const relative = matchRelativeDuration(normalized);
  const dateRef = matchDateReference(normalized, now, timezone);
  const dayPeriod = matchDayPeriod(normalized);
  const clockTime = matchClockTime(normalized);

  let intentType: ScheduleIntentType = 'unscheduled';
  let scheduledAt: string | null = null;
  let relativeMinutes: number | null = null;
  let matchedTimePhrase: string | null = null;
  let confidence = 0.4;
  let ambiguity: ParseAmbiguity | null = null;

  const nowParts = getZonedParts(now, timezone);

  // Case 1: Relative duration ("after 17 minutes", "15 minute baad", "half an hour")
  // Note: only prefer relative if there is NO explicit calendar date/clock override
  // (e.g., "Tomorrow at 10 AM" is exact, not relative).
  if (relative && !dateRef && !clockTime) {
    intentType = recurrence ? 'recurring' : 'relative';
    relativeMinutes = relative.minutes;
    scheduledAt = addMinutes(now, relative.minutes).toISOString();
    matchedTimePhrase = relative.matched;
    phrasesToRemove.push(relative.matched);
    confidence = 0.94;
  } else if (dateRef || clockTime || dayPeriod || recurrence) {
    // Case 2: Exact date/time, day period, or recurring schedule
    if (dateRef) phrasesToRemove.push(dateRef.matched);
    if (dayPeriod) phrasesToRemove.push(dayPeriod.matched);
    if (clockTime) phrasesToRemove.push(clockTime.matched);

    let targetCal: { year: number; month: number; day: number };
    if (dateRef?.explicitDate) {
      targetCal = dateRef.explicitDate;
    } else if (typeof dateRef?.dayOffset === 'number') {
      targetCal = addCalendarDays(nowParts, dateRef.dayOffset);
    } else {
      targetCal = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
    }

    // Determine hour/minute
    let hour = 9;
    let minute = 0;

    if (clockTime) {
      hour = clockTime.hour;
      minute = clockTime.minute;

      if (!clockTime.hasExplicitMeridiem) {
        if (dayPeriod) {
          hour = applyDayPeriodToHour(hour, dayPeriod.period);
        } else if (hour >= 1 && hour <= 11) {
          // Ambiguous AM/PM (e.g. "remind me at 7" or "kal 7 baje")
          const amCandidate = zonedPartsToUtc({ ...targetCal, hour, minute }, timezone);
          const pmCandidate = zonedPartsToUtc({ ...targetCal, hour: hour + 12, minute }, timezone);
          const amFuture = amCandidate.getTime() > now.getTime();
          const pmFuture = pmCandidate.getTime() > now.getTime();

          const opts: AmbiguityOption[] = [];
          if (amFuture) {
            opts.push({
              label: `${hour}:${String(minute).padStart(2, '0')} AM`,
              scheduledAt: amCandidate.toISOString(),
            });
          } else {
            const nextAm = zonedPartsToUtc({ ...addCalendarDays(targetCal, 1), hour, minute }, timezone);
            opts.push({
              label: `Tomorrow ${hour}:${String(minute).padStart(2, '0')} AM`,
              scheduledAt: nextAm.toISOString(),
            });
          }
          if (pmFuture) {
            opts.push({
              label: `${hour}:${String(minute).padStart(2, '0')} PM`,
              scheduledAt: pmCandidate.toISOString(),
            });
          } else {
            const nextPm = zonedPartsToUtc({ ...addCalendarDays(targetCal, 1), hour: hour + 12, minute }, timezone);
            opts.push({
              label: `Tomorrow ${hour}:${String(minute).padStart(2, '0')} PM`,
              scheduledAt: nextPm.toISOString(),
            });
          }

          ambiguity = {
            reason: 'missing-meridiem',
            question: `Did you mean ${hour}:${String(minute).padStart(2, '0')} AM or PM?`,
            options: opts,
          };

          // Pick sensible default preview (if AM is past and PM is future, preview PM; otherwise AM)
          if (!amFuture && pmFuture) {
            hour += 12;
          }
        }
      }
    } else if (dayPeriod) {
      hour = dayPeriod.defaultHour;
      minute = 0;
    } else if (dateRef && !clockTime && !dayPeriod) {
      // e.g. "Tomorrow, submit report" — ask user to confirm time rather than hiding the assumption
      hour = 9;
      minute = 0;
      const optMorning = zonedPartsToUtc({ ...targetCal, hour: 9, minute: 0 }, timezone);
      const optAfternoon = zonedPartsToUtc({ ...targetCal, hour: 14, minute: 0 }, timezone);
      const optEvening = zonedPartsToUtc({ ...targetCal, hour: 19, minute: 0 }, timezone);
      ambiguity = {
        reason: 'missing-time',
        question: 'What time would you like to be reminded?',
        options: [
          { label: 'Morning (9:00 AM)', scheduledAt: optMorning.toISOString() },
          { label: 'Afternoon (2:00 PM)', scheduledAt: optAfternoon.toISOString() },
          { label: 'Evening (7:00 PM)', scheduledAt: optEvening.toISOString() },
        ],
      };
    }

    let scheduledDate = zonedPartsToUtc({ ...targetCal, hour, minute }, timezone);

    // If no explicit date was provided and time already passed today, bump to tomorrow (or next valid weekday).
    if (!dateRef && scheduledDate.getTime() <= now.getTime() && !ambiguity) {
      if (recurrence?.rule.frequency === 'weekly' && recurrence.rule.daysOfWeek?.length) {
        const targetDay = recurrence.rule.daysOfWeek[0]!;
        let offset = targetDay - nowParts.weekday;
        if (offset <= 0) offset += 7;
        scheduledDate = zonedPartsToUtc({ ...addCalendarDays(nowParts, offset), hour, minute }, timezone);
      } else {
        scheduledDate = zonedPartsToUtc({ ...addCalendarDays(targetCal, 1), hour, minute }, timezone);
        warnings.push('Time already passed today, so it was scheduled for tomorrow.');
      }
    } else if (dateRef && scheduledDate.getTime() <= now.getTime() - 60_000) {
      warnings.push('Detected time is in the past. Please choose a future time or confirm.');
      if (!ambiguity) {
        const tomorrowSameTime = zonedPartsToUtc({ ...addCalendarDays(nowParts, 1), hour, minute }, timezone);
        ambiguity = {
          reason: 'past-time',
          question: 'That time has already passed. Did you mean tomorrow at the same time?',
          options: [
            { label: 'Tomorrow same time', scheduledAt: tomorrowSameTime.toISOString() },
            { label: 'In 1 hour', scheduledAt: addMinutes(now, 60).toISOString() },
          ],
        };
      }
    }

    // Handle recurring without explicit date/time (e.g. "Drink water every 2 hours")
    if (recurrence && !dateRef && !clockTime && !dayPeriod) {
      if (recurrence.rule.frequency === 'custom' && recurrence.rule.customUnit === 'minute') {
        scheduledDate = addMinutes(now, recurrence.rule.interval);
      } else if (recurrence.rule.frequency === 'custom' && recurrence.rule.customUnit === 'hour') {
        scheduledDate = addMinutes(now, recurrence.rule.interval * 60);
      } else if (recurrence.rule.frequency === 'weekly' && recurrence.rule.daysOfWeek?.length) {
        const targetDay = recurrence.rule.daysOfWeek[0]!;
        let offset = targetDay - nowParts.weekday;
        if (offset < 0 || (offset === 0 && scheduledDate.getTime() <= now.getTime())) offset += 7;
        scheduledDate = zonedPartsToUtc({ ...addCalendarDays(nowParts, offset), hour: 9, minute: 0 }, timezone);
      }
    }

    scheduledAt = scheduledDate.toISOString();
    matchedTimePhrase = [dateRef?.matched, dayPeriod?.matched, clockTime?.matched, recurrence?.matched]
      .filter(Boolean)
      .join(' ');

    if (recurrence) {
      intentType = 'recurring';
      confidence = ambiguity ? 0.65 : 0.9;
    } else if (ambiguity) {
      intentType = 'ambiguous';
      confidence = 0.6;
    } else {
      intentType = 'exact';
      confidence = 0.92;
    }
  } else {
    // No time detected — keep as unscheduled Inbox capture rather than inventing a time!
    intentType = 'unscheduled';
    confidence = 0.7;
    warnings.push('No reminder time detected. Save to Inbox or pick a quick schedule.');
  }

  const title = cleanTaskTitle(normalized, phrasesToRemove);

  return {
    rawInput: trimmed,
    title,
    detectedLanguage: lang.language,
    languageConfidence: lang.confidence,
    intentType,
    scheduledAt,
    timezone,
    relativeMinutes,
    recurrenceRule: recurrence?.rule ?? null,
    suggestedPriority,
    suggestedCategoryName,
    matchedTimePhrase: matchedTimePhrase || null,
    confidence,
    ambiguity,
    warnings,
  };
}

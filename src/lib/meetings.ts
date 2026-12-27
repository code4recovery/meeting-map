import type { FeatureCollection, Point } from 'geojson';
import type { Bbox, Day, Meeting, MeetingType } from '../api';
import { lang, languageName, locale as uiLocale, msg, typeName } from './i18n';

export type Attendance = 'all' | 'in_person' | 'online';

export interface Filters {
  attendance: Attendance;
  /** A meeting must have all of these. */
  types: string[];
  /** A meeting must have none of these. */
  excluded: string[];
  query: string;
}

/** For reading the clock. People see dayNames instead. */
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ---------- Area ---------- */

/**
 * Grow a viewport outward to a zoom-dependent grid, so that small pans and
 * zooms reuse the cached request instead of making a new one.
 */
export function snapBbox([south, west, north, east]: Bbox, zoom: number): Bbox {
  const step = 180 / 2 ** Math.min(Math.floor(zoom), 12);
  const round = (n: number) => Number(n.toFixed(5));
  const down = (n: number, min: number) => round(Math.max(min, Math.floor(n / step) * step));
  const up = (n: number, max: number) => round(Math.min(max, Math.ceil(n / step) * step));
  return [down(south, -90), down(west, -180), up(north, 90), up(east, 180)];
}

/** Some feeds label online meetings "hybrid" and give "Online Meeting" in a city as the place. */
const ONLINE_LOCATION = /^\s*(online|virtual|zoom)(\s+(only|meetings?))?\s*$/i;

export const isOnlineOnly = (m: Meeting) =>
  m.attendance_option === 'online' || (m.attendance_option === 'hybrid' && ONLINE_LOCATION.test(m.location ?? ''));

type Located = Meeting & { latitude: number; longitude: number };

/** Online-only and approximate meetings are geocoded to a city center, so a pin would mislead. */
export function hasPin(m: Meeting): m is Located {
  return m.latitude != null && m.longitude != null && !isOnlineOnly(m) && m.approximate !== 'yes';
}

/** Only a country, or a state or province: its middle says nothing about where a meeting is from. */
const WIDE_ADDRESS = /^[^,]*(,\s*(USA|Canada))?$/;

/** On the map at all: with a pin, or a softer marker for roughly where a meeting is based. */
export const hasMarker = (m: Meeting): m is Located =>
  hasPin(m) || (m.latitude != null && m.longitude != null && !WIDE_ADDRESS.test(m.formatted_address ?? ''));

/**
 * Where a marker goes. Some online-only meetings still list the building they used to meet in, so those are rounded to
 * about a kilometer, where they share a circle with their neighbors instead of pointing at an address.
 */
export function markerAt(m: Located): [lng: number, lat: number] {
  const { longitude, latitude, approximate } = m;
  if (approximate === 'yes' || hasPin(m)) return [longitude, latitude];
  return [Number(longitude.toFixed(2)), Number(latitude.toFixed(2))];
}

/** The name of an approximate place: its address without the street. */
export function areaName({ formatted_address = '' }: Meeting): string {
  const parts = formatted_address.split(', ');
  return parts.length > 3 || (parts.length > 2 && /^\d/.test(parts[0])) ? parts.slice(1).join(', ') : formatted_address;
}

/** Meetings with a pin must be in view; the rest belong to the wider loaded area. */
export function inView(m: Meeting, [south, west, north, east]: Bbox): boolean {
  if (!hasPin(m)) return true;
  return m.latitude >= south && m.latitude <= north && m.longitude >= west && m.longitude <= east;
}

/** One for each marker on the map. An approximate one is never the same place as a pin, even at the same spot. */
export function placeKey(m: Located): string {
  const [lng, lat] = markerAt(m);
  return `${hasPin(m) ? '' : '~'}${lat.toFixed(5)},${lng.toFixed(5)}`;
}

/** A small box around one place, to load everything held there. */
export function placeBbox({ latitude, longitude }: { latitude: number; longitude: number }): Bbox {
  const pad = 0.0002; // about 20 meters
  const round = (n: number) => Number(n.toFixed(5));
  return [round(latitude - pad), round(longitude - pad), round(latitude + pad), round(longitude + pad)];
}

/** The box that holds a circle, for loading everything within a distance. */
export function bboxAround([lng, lat]: [lng: number, lat: number], miles: number): Bbox {
  const dLat = miles / 69;
  const dLng = dLat / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const round = (n: number) => Number(n.toFixed(2));
  return [
    round(Math.max(-90, lat - dLat)), round(Math.max(-180, lng - dLng)),
    round(Math.min(90, lat + dLat)), round(Math.min(180, lng + dLng)),
  ];
}

export function toGeoJson(meetings: Meeting[]): FeatureCollection<Point> {
  const places = new Map<string, { count: number; pinned: number; at: [number, number] }>();
  for (const m of meetings) {
    if (!hasMarker(m)) continue;
    const key = placeKey(m);
    const place = places.get(key);
    const pinned = hasPin(m) ? 1 : 0;
    if (place) {
      place.count++;
      place.pinned += pinned;
    } else places.set(key, { count: 1, pinned, at: markerAt(m) });
  }
  return {
    type: 'FeatureCollection',
    features: [...places].map(([key, { count, pinned, at }]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: at },
      properties: { key, count, pinned },
    })),
  };
}

export function distanceMiles(m: Meeting, from: [lng: number, lat: number]): number | null {
  if (!hasPin(m)) return null;
  const rad = Math.PI / 180;
  const dLat = (m.latitude - from[1]) * rad;
  const dLng = (m.longitude - from[0]) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(from[1] * rad) * Math.cos(m.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}

export function formatDistance(miles: number, locale = navigator.language): string {
  const usesMiles = /-(US|GB|LR|MM)\b/i.test(locale);
  const value = usesMiles ? miles : miles * 1.60934;
  const digits = value < 10 ? 1 : 0;
  const number = value.toLocaleString(uiLocale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${number} ${usesMiles ? 'mi' : 'km'}`;
}

/* ---------- Filtering ---------- */

const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function filterMeetings(
  meetings: Meeting[],
  { attendance, types, excluded, query }: Filters,
  typeNames: Map<string, string>,
): Meeting[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return meetings.filter((m) => {
    if (attendance === 'in_person' && isOnlineOnly(m)) return false;
    if (attendance === 'online' && m.attendance_option === 'in_person') return false;
    if (!types.every((t) => m.types?.includes(t))) return false;
    if (excluded.some((t) => m.types?.includes(t))) return false;
    if (!words.length) return true;
    const text = normalize(
      [m.name, m.group, m.location, m.formatted_address, ...(m.types ?? []).map((t) => typeNames.get(t))].join(' '),
    );
    return words.every((w) => text.includes(w));
  });
}

/* ---------- Types ---------- */

const ISO_LANGUAGES: Record<string, string> = {
  AF: 'af', AM: 'am', AR: 'ar', BG: 'bg', DA: 'da', DE: 'de', EL: 'el', EN: 'en', ES: 'es', FA: 'fa', FI: 'fi',
  FR: 'fr', HE: 'he', HI: 'hi', HR: 'hr', HU: 'hu', IS: 'is', ITA: 'it', JA: 'ja', KA: 'ka', KOR: 'ko', LT: 'lt',
  ML: 'ml', MT: 'mt', NE: 'ne', NL: 'nl', NO: 'no', PL: 'pl', POL: 'pl', POR: 'pt', PT: 'pt', PUN: 'pa',
  RUS: 'ru', S: 'es', SK: 'sk', SL: 'sl', SV: 'sv', TH: 'th', TL: 'tl', TUR: 'tr', UK: 'uk',
};
export const ENGLISH = 'EN';

const isLanguage = (code: string) => Object.hasOwn(ISO_LANGUAGES, code);

/**
 * Feeds rarely say a meeting is in English, only when it isn't. Sign language
 * (ASL) is a feature here: it doesn't say what's spoken.
 */
export function assumeEnglish(m: Meeting): Meeting {
  const types = m.types ?? [];
  return types.some(isLanguage) ? m : { ...m, types: [...types, ENGLISH] };
}

const COMMUNITIES = new Set(['A', 'BE', 'BI', 'G', 'L', 'LGBTQ', 'LGBTQI+', 'M', 'N', 'NB', 'NDG', 'P', 'POC', 'SEN', 'T', 'W', 'Y', 'DD']);
const FEATURES = new Set(['AL', 'AL-AN', 'ASL', 'BA', 'CCAP', 'CF', 'FF', 'OUT', 'SM', 'X', 'XB', 'DB', 'POA']);
/** Already expressed by the attendance filter, or not something to search for. */
const HIDDEN = new Set(['ONL', 'TC', 'PHN']);

/** Only make sense in a room. The same list as Code for Recovery's tsml-ui (in_person_types). */
const IN_PERSON_TYPES = new Set(['AL', 'AL-AN', 'BA', 'BRK', 'CAN', 'CF', 'FF', 'OUT', 'SM', 'X', 'XB']);

/** Whether a type can be searched for. */
export const typeApplies = (code: string, attendance: Attendance) => attendance !== 'online' || !IN_PERSON_TYPES.has(code);

export const TYPE_GROUPS = ['communities', 'format', 'features', 'language'] as const;
export type TypeGroup = (typeof TYPE_GROUPS)[number];

/** Types worth a line in the list. English alone goes without saying. */
export function listedTypes(m: Meeting): string[] {
  const types = m.types ?? [];
  return types.filter(isLanguage).length > 1 ? types : types.filter((t) => t !== ENGLISH);
}

/** Curated types only: feeds also contribute unexplained codes like "TPC" or "PRMS". */
export function typeNameMap(types: MeetingType[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const { code, name } of types) {
    if (HIDDEN.has(code)) continue;
    if (isLanguage(code) && (name === code || lang !== 'en')) names.set(code, languageName(ISO_LANGUAGES[code]));
    else if (name !== code || code === 'LGBTQ' || code === 'LGBTQI+') names.set(code, typeName(name));
  }
  return names;
}

export function typeGroup(code: string): TypeGroup {
  if (COMMUNITIES.has(code)) return 'communities';
  if (FEATURES.has(code)) return 'features';
  if (isLanguage(code)) return 'language';
  return 'format';
}

/* ---------- Time ---------- */

export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export function formatTime(time: string | null, locale = uiLocale): string {
  if (!time) return msg.timeVaries;
  const date = new Date(2000, 0, 1, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  // Spanish spaces out "p. m.", too wide for the list.
  return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }).replace(/([ap])\.\s?m\./, '$1.m.');
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** Weekday and minutes past midnight right now in a time zone. */
export function clockIn(timeZone: string | undefined, now: Date): { day: number; minutes: number } {
  const key = timeZone ?? '';
  let format = clocks.get(key);
  if (!format) {
    const options: Intl.DateTimeFormatOptions = { weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
    try {
      format = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
    } catch {
      format = new Intl.DateTimeFormat('en-US', options); // unknown zone in the feed
    }
    clocks.set(key, format);
  }
  const parts = Object.fromEntries(format.formatToParts(now).map((p) => [p.type, p.value]));
  return { day: DAYS.indexOf(parts.weekday), minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export type Status = { kind: 'past' } | { kind: 'now' } | { kind: 'soon'; minutes: number } | null;

export function meetingStatus(m: Meeting, now: Date): Status {
  if (m.day == null || !m.time) return null;
  const clock = clockIn(m.timezone, now);
  if (clock.day !== m.day) return null;
  const start = toMinutes(m.time);
  let end = m.end_time ? toMinutes(m.end_time) : start + 60;
  if (end <= start) end += 24 * 60; // runs past midnight
  if (clock.minutes >= end) return { kind: 'past' };
  if (clock.minutes >= start) return { kind: 'now' };
  const minutes = start - clock.minutes;
  return minutes <= 60 ? { kind: 'soon', minutes } : null;
}

export interface Section {
  kind: 'today' | 'tomorrow' | 'later' | 'past' | 'unscheduled';
  /** Only for a day: 0 is Sunday. */
  day?: number;
  meetings: Meeting[];
}

/** Sections by day beginning with today, with today's finished meetings moved to the end. */
export function toSections(
  meetings: Meeting[],
  day: Day,
  now: Date,
  /** Meetings at the same time are ordered by distance from here. Those without a place come last. */
  near: [lng: number, lat: number] | null = null,
  /** List meetings it's too late to walk into with the earlier ones, so the next meeting comes first. */
  nextFirst = false,
): Section[] {
  const today = now.getDay();
  const days: Meeting[][] = DAYS.map(() => []);
  const past: Meeting[] = [];
  const unscheduled: Meeting[] = [];
  for (const m of meetings) {
    if (m.day == null) unscheduled.push(m);
    else if (m.day === today && (meetingStatus(m, now)?.kind === 'past' || (nextFirst && tooLate(m, now)))) past.push(m);
    else days[m.day]?.push(m);
  }
  const distances = new Map(near ? meetings.map((m) => [m, distanceMiles(m, near) ?? Infinity]) : []);
  const byDistance = (a: Meeting, b: Meeting) => {
    const from = distances.get(a);
    const to = distances.get(b);
    return from === undefined || to === undefined || from === to ? 0 : from - to;
  };
  const byTime = (a: Meeting, b: Meeting) =>
    (a.time ?? '99').localeCompare(b.time ?? '99') || byDistance(a, b) || a.name.localeCompare(b.name);
  return DAYS.map((_, i): Section => {
    const index = (today + i) % 7;
    return { kind: i === 0 ? 'today' : i === 1 ? 'tomorrow' : 'later', day: index, meetings: days[index] };
  })
    .concat({ kind: 'past', meetings: past }, { kind: 'unscheduled', meetings: unscheduled })
    .filter((s) => s.meetings.length && (day === 'any' || s.kind !== 'unscheduled'))
    .map((s) => ({ ...s, meetings: s.meetings.sort(byTime) }));
}

/** How late you can be and still reasonably walk in. */
const GRACE_MINUTES = 10;

/** For a meeting held today. */
const tooLate = (m: Meeting, now: Date) =>
  Boolean(m.time) && toMinutes(m.time!) < clockIn(m.timezone, now).minutes - GRACE_MINUTES;

/** The first meeting that hasn't started yet, or started within the grace period. */
export function nextMeeting(sections: Section[], now: Date): Meeting | undefined {
  for (const { kind, meetings } of sections) {
    if (kind === 'past') continue;
    if (kind !== 'today') return meetings[0];
    const next = meetings.find((m) => !tooLate(m, now));
    if (next) return next;
  }
}

/* ---------- Untrusted feed content ---------- */

/** Only web links: feeds are third-party content. */
export function safeUrl(url: string | undefined): string | undefined {
  try {
    const parsed = new URL(url ?? '');
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** Some feeds send HTML entities and tags. The result is rendered as text, never as HTML. */
export function cleanText(text: string | undefined): string {
  if (!text) return '';
  if (!/[&<]/.test(text)) return text.trim();
  const doc = new DOMParser().parseFromString(text.replace(/<br\s*\/?>|<\/p>/gi, '\n'), 'text/html');
  return (doc.body.textContent ?? '').trim();
}

export function emailUrl(email: string | undefined): string | undefined {
  const address = email?.trim();
  return address && /^[^\s@?&]+@[^\s@?&]+$/.test(address) ? `mailto:${address}` : undefined;
}

/** For a published number, leaving off any extension. */
export function phoneUrl(phone: string | undefined): string | undefined {
  const number = phone?.split(/\s*(?:ext|x|#)/i)[0].replace(/[^\d+]/g, '');
  return number && number.length >= 7 ? `tel:${number}` : undefined;
}

export function directionsUrl(m: Meeting): string {
  const destination = encodeURIComponent(m.formatted_address || `${m.latitude},${m.longitude}`);
  return /Mac|iPhone|iPad/.test(navigator.userAgent)
    ? `https://maps.apple.com/?daddr=${destination}`
    : `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

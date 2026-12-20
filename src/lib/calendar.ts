/** Turns a meeting into a weekly calendar event. */

import type { Meeting } from '../api';
import { cleanText, clockIn, isOnlineOnly, safeUrl, toMinutes } from './meetings';

const DEFAULT_MINUTES = 60;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DAY_MS = 86_400_000;

interface CalendarEvent {
  title: string;
  location: string;
  details: string;
  /** Local to the time zone, as 20261231T193000. */
  start: string;
  end: string;
  timeZone: string;
}

const isTimeZone = (zone: string | undefined): zone is string => {
  try {
    return Boolean(zone && new Intl.DateTimeFormat('en', { timeZone: zone }));
  } catch {
    return false;
  }
};

/** A clock time as a calendar file writes it. The date's UTC fields hold the local time. */
const stamp = (local: Date) => local.toISOString().replace(/[-:]|\.\d+Z/g, '');

/** What clocks in the time zone show, held in a date's UTC fields. */
function localClock(at: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return new Date(Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')));
}

/** The next time the meeting starts, or null for those without a set time. */
export function toEvent(m: Meeting, now: Date): CalendarEvent | null {
  if (m.day == null || !m.time) return null;
  const timeZone = isTimeZone(m.timezone) ? m.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = clockIn(timeZone, now);
  const startsAt = toMinutes(m.time);
  let days = (m.day - today.day + 7) % 7;
  if (days === 0 && startsAt < today.minutes) days = 7;

  const start = localClock(now, timeZone);
  start.setUTCDate(start.getUTCDate() + days);
  start.setUTCHours(0, startsAt, 0, 0);
  // Meetings that end after midnight have an end time earlier than their start.
  const minutes = m.end_time ? (toMinutes(m.end_time) - startsAt + 1440) % 1440 : 0;
  const end = new Date(start.getTime() + (minutes || DEFAULT_MINUTES) * 60_000);

  const joinUrl = safeUrl(m.conference_url);
  const lines = [
    joinUrl, m.conference_url_notes, m.conference_phone, m.conference_phone_notes, isOnlineOnly(m) ? '' : m.location_notes, m.notes,
  ];
  return {
    title: cleanText(m.name),
    location: isOnlineOnly(m) ? joinUrl ?? '' : [cleanText(m.location), m.formatted_address].filter(Boolean).join(', '),
    details: lines.map((line) => cleanText(line)).filter(Boolean).join('\n\n'),
    start: stamp(start),
    end: stamp(end),
    timeZone,
  };
}

export function googleCalendarUrl(event: CalendarEvent): string {
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${event.start}/${event.end}`,
    ctz: event.timeZone,
    recur: 'RRULE:FREQ=WEEKLY',
    location: event.location,
    details: event.details,
  })}`;
}

const offsetMinutes = (at: Date, timeZone: string) =>
  Math.round((localClock(at, timeZone).getTime() - Math.floor(at.getTime() / 1000) * 1000) / 60_000);

const formatOffset = (minutes: number) => {
  const size = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${String(Math.floor(size / 60)).padStart(2, '0')}${String(size % 60).padStart(2, '0')}`;
};

/** Outlook needs the time zone's clock changes spelled out, or it can be an hour off for half the year. */
function timeZoneLines(timeZone: string, now: Date): string[] {
  const year = now.getUTCFullYear();
  const changes: { at: Date; from: number; to: number }[] = [];
  let before = offsetMinutes(new Date(Date.UTC(year, 0, 1)), timeZone);
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY_MS) {
    const after = offsetMinutes(new Date(t + DAY_MS), timeZone);
    if (after === before) continue;
    let [low, high] = [t, t + DAY_MS];
    while (high - low > 60_000) {
      const middle = Math.floor((low + high) / 2 / 60_000) * 60_000;
      if (offsetMinutes(new Date(middle), timeZone) === before) low = middle;
      else high = middle;
    }
    changes.push({ at: new Date(high), from: before, to: after });
    before = after;
  }
  const part = (kind: string, from: number, to: number, start: string, rule: string[] = []) => [
    `BEGIN:${kind}`, `DTSTART:${start}`, ...rule, `TZOFFSETFROM:${formatOffset(from)}`, `TZOFFSETTO:${formatOffset(to)}`, `END:${kind}`,
  ];
  const parts = changes.length === 2
    ? changes.flatMap(({ at, from, to }) => {
      // Clocks change on a day like "the second Sunday of March", at the time they showed before the change.
      const local = new Date(at.getTime() + from * 60_000);
      const date = local.getUTCDate();
      const daysInMonth = new Date(Date.UTC(year, local.getUTCMonth() + 1, 0)).getUTCDate();
      const nth = date + 7 > daysInMonth ? -1 : Math.ceil(date / 7);
      const rule = `RRULE:FREQ=YEARLY;BYMONTH=${local.getUTCMonth() + 1};BYDAY=${nth}${WEEKDAYS[local.getUTCDay()]}`;
      return part(to > from ? 'DAYLIGHT' : 'STANDARD', from, to, stamp(local), [rule]);
    })
    : part('STANDARD', before, before, '19700101T000000');
  return ['BEGIN:VTIMEZONE', `TZID:${timeZone}`, ...parts, 'END:VTIMEZONE'];
}

const escapeText = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/[;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n').replace(/\p{Cc}/gu, '');

/** Lines in a calendar file can't be longer than 75 bytes. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let folded = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      folded += '\r\n ';
      size = 1;
    }
    folded += char;
    size += bytes;
  }
  return folded;
}

/** An iCalendar file, for Apple Calendar, Outlook and most others. */
export function toIcs(event: CalendarEvent, id: number, now: Date): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Code for Recovery//Meeting Finder//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...timeZoneLines(event.timeZone, now),
    'BEGIN:VEVENT',
    `UID:meeting-${id}@meeting-map.pages.dev`,
    `DTSTAMP:${stamp(now)}Z`,
    `DTSTART;TZID=${event.timeZone}:${event.start}`,
    `DTEND;TZID=${event.timeZone}:${event.end}`,
    'RRULE:FREQ=WEEKLY',
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(event.details ? [`DESCRIPTION:${escapeText(event.details)}`] : []),
    // People who can see a shared calendar shouldn't learn someone goes to a recovery meeting.
    'CLASS:PRIVATE',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}

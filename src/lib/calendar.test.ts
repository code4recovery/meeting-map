import { describe, expect, it } from 'vitest';
import type { Meeting } from '../api';
import { googleCalendarUrl, toEvent, toIcs } from './calendar';

const meeting: Meeting = {
  id: 7, slug: 'nick-of-time', name: 'Nick of Time', day: 1, time: '12:15:00', end_time: '13:15:00', attendance_option: 'in_person',
  location: 'Recreation Center', formatted_address: '11400 Olde Cabin Rd, Creve Coeur, MO', timezone: 'America/Chicago',
};
// Saturday afternoon in St. Louis
const now = new Date('2026-12-19T20:00:00Z');
const times = (m: Partial<Meeting>, at = now) => {
  const event = toEvent({ ...meeting, ...m }, at);
  return event && [event.start, event.end];
};

describe('calendar events', () => {
  it('starts at the next meeting, in its own time zone', () => {
    expect(times({})).toEqual(['20261221T121500', '20261221T131500']);
    expect(times({ day: 6, time: '15:00:00', end_time: null })).toEqual(['20261219T150000', '20261219T160000']);
    expect(times({ day: 6, time: '13:00:00', end_time: null })).toEqual(['20261226T130000', '20261226T140000']);
    // Already Sunday in Tokyo
    expect(times({ day: 0, time: '09:00:00', end_time: null, timezone: 'Asia/Tokyo' })).toEqual(['20261220T090000', '20261220T100000']);
  });
  it('handles meetings that end after midnight or have no set time', () => {
    expect(times({ time: '23:30:00', end_time: '00:30:00' })).toEqual(['20261221T233000', '20261222T003000']);
    expect(times({ day: null })).toBeNull();
    expect(times({ time: null })).toBeNull();
  });
  it('fills in a weekly Google Calendar event', () => {
    const { searchParams } = new URL(googleCalendarUrl(toEvent(meeting, now)!));
    expect(searchParams.get('dates')).toBe('20261221T121500/20261221T131500');
    expect(searchParams.get('ctz')).toBe('America/Chicago');
    expect(searchParams.get('recur')).toBe('RRULE:FREQ=WEEKLY');
  });
  it('writes a file with clock changes, escaped text and short lines', () => {
    const notes = `Bring a friend; parking, in back\r\nEND:VEVENT ${'é'.repeat(80)}`;
    const ics = toIcs(toEvent({ ...meeting, notes }, now)!, 7, now);
    expect(ics).toContain('DTSTART;TZID=America/Chicago:20261221T121500\r\n');
    expect(ics).toContain('BEGIN:DAYLIGHT\r\nDTSTART:20260308T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\r\nTZOFFSETFROM:-0600\r\nTZOFFSETTO:-0500');
    expect(ics).toContain('BEGIN:STANDARD\r\nDTSTART:20261101T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0600');
    expect(ics).toContain('Bring a friend\\; parking\\, in back\\nEND:VEVENT');
    expect(ics.match(/^END:VEVENT/gm)).toHaveLength(1);
    expect(Math.max(...ics.split('\r\n').map((line) => new TextEncoder().encode(line).length))).toBeLessThanOrEqual(75);
  });
  it('covers time zones without clock changes, and European ones', () => {
    const zone = (timezone: string) => toIcs(toEvent({ ...meeting, timezone }, now)!, 7, now);
    expect(zone('America/Phoenix')).not.toContain('BEGIN:DAYLIGHT');
    expect(zone('America/Phoenix')).toContain('TZOFFSETTO:-0700');
    expect(zone('Europe/Paris')).toContain('DTSTART:20260329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU');
  });
});

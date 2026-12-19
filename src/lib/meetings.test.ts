import { describe, expect, it } from 'vitest';
import { isPlaceSearch, mergePlaces, parseIpLocation, type Meeting, type Place } from '../api';
import { pickLocale, typeName } from './i18n';
import { assumeEnglish, bboxAround, clockIn, filterMeetings, inView, listedTypes, meetingStatus, nextMeeting, safeUrl, snapBbox, toggleAttendance, toGeoJson, toSections, typeNameMap } from './meetings';

const make = (m: Partial<Meeting>): Meeting => ({
  id: 1, name: 'Test', slug: 'test', day: 6, time: '12:00:00', attendance_option: 'in_person',
  latitude: 40.7, longitude: -74, timezone: 'America/New_York', ...m,
});
const names = new Map([['O', 'Open'], ['W', 'Women']]);
const filters = { attendance: 'all', types: [], excluded: [], query: '' } as const;
// Saturday 13:30 in New York
const now = new Date('2026-12-19T18:30:00Z');

describe('filterMeetings', () => {
  const list = [
    make({ id: 1, types: ['O', 'W'], location: 'Église Saint-Jean' }),
    make({ id: 2, types: ['O'], attendance_option: 'online' }),
    make({ id: 3, attendance_option: 'hybrid' }),
  ];
  const ids = (f: object) => filterMeetings(list, { ...filters, types: [], excluded: [], ...f }, names).map((m) => m.id);

  it('requires every selected type', () => {
    expect(ids({ types: ['O'] })).toEqual([1, 2]);
    expect(ids({ types: ['O', 'W'] })).toEqual([1]);
  });
  it('leaves out meetings with any excluded type', () => {
    expect(ids({ excluded: ['W'] })).toEqual([2, 3]);
    expect(ids({ types: ['O'], excluded: ['W'] })).toEqual([2]);
  });
  it('treats a "hybrid" meeting held at "Online Meeting" as online', () => {
    const online = make({ attendance_option: 'hybrid', location: 'Online Meeting' });
    expect(filterMeetings([online], { ...filters, types: [], excluded: [], attendance: 'in_person' }, names)).toEqual([]);
    expect(toGeoJson([online]).features).toEqual([]);
    expect(toGeoJson([make({ attendance_option: 'hybrid', location: 'Online Banking Hall' })]).features).toHaveLength(1);
  });
  it('counts hybrid meetings as both in person and online', () => {
    expect(ids({ attendance: 'in_person' })).toEqual([1, 3]);
    expect(ids({ attendance: 'online' })).toEqual([2, 3]);
  });
  it('searches type names and ignores accents', () => {
    expect(ids({ query: 'women' })).toEqual([1]);
    expect(ids({ query: 'eglise' })).toEqual([1]);
  });
});

describe('time', () => {
  it('uses the meeting’s own time zone', () => {
    expect(clockIn('America/New_York', now)).toEqual({ day: 6, minutes: 13 * 60 + 30 });
    expect(clockIn('Not/AZone', now)).toBeTruthy();
  });
  it('labels meetings relative to now', () => {
    expect(meetingStatus(make({ time: '12:00:00' }), now)).toEqual({ kind: 'past' });
    expect(meetingStatus(make({ time: '13:00:00', end_time: '14:00:00' }), now)).toEqual({ kind: 'now' });
    expect(meetingStatus(make({ time: '14:00:00' }), now)).toEqual({ kind: 'soon', minutes: 30 });
    expect(meetingStatus(make({ time: '13:00:00', end_time: '00:30:00' }), now)).toEqual({ kind: 'now' });
    expect(meetingStatus(make({ day: 0 }), now)).toBeNull();
  });
  it('finds the next meeting, allowing for being 10 minutes late', () => {
    const running = make({ id: 1, time: '13:00:00', end_time: '14:30:00' });
    const justStarted = make({ id: 2, time: '13:20:00' });
    const later = make({ id: 3, time: '13:30:00' });
    const next = (list: Meeting[], day: 6 | 'any' = 6) => nextMeeting(toSections(list, day, now), now)?.id;
    expect(next([running, justStarted, later])).toBe(2);
    expect(next([running, later])).toBe(3);
    expect(next([running])).toBeUndefined();
    expect(next([running, make({ id: 4, day: 0 })], 'any')).toBe(4);
  });
  it('orders meetings at the same time by distance, online ones last', () => {
    const list = [
      make({ id: 1, time: '20:00:00', name: 'A', attendance_option: 'online' }),
      make({ id: 2, time: '20:00:00', name: 'B', latitude: 41 }),
      make({ id: 3, time: '20:00:00', name: 'C', latitude: 40.71 }),
      make({ id: 4, time: '19:00:00', name: 'D', latitude: 42 }),
    ];
    const ids = (near?: [number, number]) => toSections([...list], 6, now, near)[0].meetings.map((m) => m.id);
    expect(ids([-74, 40.7])).toEqual([4, 3, 2, 1]);
    expect(ids()).toEqual([4, 1, 2, 3]);
  });
  it('puts finished meetings last', () => {
    const sections = toSections([make({ id: 1 }), make({ id: 2, time: '20:00:00' })], 6, now);
    expect(sections.map((s) => [s.kind, s.meetings[0].id])).toEqual([['today', 2], ['past', 1]]);
  });
});

describe('map', () => {
  it('reuses one area for small pans and always covers the viewport', () => {
    const a = snapBbox([40.61, -74.11, 40.79, -73.91], 11);
    expect(snapBbox([40.62, -74.1, 40.785, -73.9], 11)).toEqual(a);
    expect(a[0] <= 40.61 && a[1] <= -74.11 && a[2] >= 40.79 && a[3] >= -73.91).toBe(true);
  });
  it('groups pins by place and leaves out online-only meetings', () => {
    const { features } = toGeoJson([make({}), make({ id: 2 }), make({ id: 3, attendance_option: 'online' })]);
    expect(features.map((f) => f.properties?.count)).toEqual([2]);
  });
  it('keeps online meetings wherever the map is', () => {
    expect(inView(make({}), [0, 0, 1, 1])).toBe(false);
    expect(inView(make({ attendance_option: 'online' }), [0, 0, 1, 1])).toBe(true);
  });
});

it('hides unexplained type codes but names languages', () => {
  const map = typeNameMap([
    { code: 'O', name: 'Open', auto_discovered: false },
    { code: 'PRMS', name: 'PRMS', auto_discovered: true },
    { code: 'ES', name: 'ES', auto_discovered: true },
  ]);
  expect([...map]).toEqual([['O', 'Open'], ['ES', 'Spanish']]);
});

it('only allows web links', () => {
  expect(safeUrl('javascript:alert(1)')).toBeUndefined();
  expect(safeUrl('https://zoom.us/j/1')).toBe('https://zoom.us/j/1');
});

it('ignores IP lookups that only know the country', () => {
  expect(parseIpLocation({ city: 'Oakland', latitude: '37.8', longitude: '-122.2' })).toEqual([-122.2, 37.8]);
  expect(parseIpLocation({ latitude: '37.751', longitude: '-97.822' })).toBeNull();
  expect(parseIpLocation({ city: 'X', latitude: 'nil', longitude: 'nil' })).toBeNull();
});

it('toggles attendance without ever leaving both off', () => {
  expect(toggleAttendance('in_person', 'online', false)).toBe('all');
  expect(toggleAttendance('all', 'online', true)).toBe('in_person');
  expect(toggleAttendance('in_person', 'in_person', true)).toBe('in_person');
  expect(toggleAttendance('online', 'online', true)).toBe('online');
  expect(toggleAttendance('all', 'online', false)).toBe('all'); // coming back from Saved
});

it('counts meetings with no spoken language listed as English', () => {
  const types = (...t: string[]) => assumeEnglish(make({ types: t })).types;
  expect(types('O')).toEqual(['O', 'EN']);
  expect(types('ASL')).toEqual(['ASL', 'EN']);
  expect(types('O', 'S')).toEqual(['O', 'S']);
  expect(types('EN')).toEqual(['EN']);
  expect(assumeEnglish(make({})).types).toEqual(['EN']);
  expect(listedTypes(make({ types: ['O', 'EN'] }))).toEqual(['O']);
  expect(listedTypes(make({ types: ['EN', 'S'] }))).toEqual(['EN', 'S']);
});

it('suggests cities that fit the search before other places', () => {
  const place = (id: string, name: string): Place => ({ id, name, detail: '' });
  const names = (query: string, cities: Place[], others: Place[]) => mergePlaces(query, cities, others).map((p) => p.name);
  const lanes = [place('1', 'Oak Lane'), place('2', 'Oakland')];
  expect(names('oakl', [place('2', 'Oakland'), place('3', 'Oakley')], lanes)).toEqual(['Oakland', 'Oakley', 'Oak Lane']);
  expect(names('san jose, ca', [place('4', 'San José')], [])).toEqual(['San José']);
  expect(names('san jose california', [place('4', 'San José')], [])).toEqual(['San José']);
  expect(names('st. louis', [place('6', 'Saint Louis')], [])).toEqual(['Saint Louis']);
  expect(names('new york city', [place('7', 'New York')], lanes)[0]).toBe('New York');
  expect(['nyc', 'LA', 'lo', 'oak'].map(isPlaceSearch)).toEqual([true, true, false, true]);
  expect(names('oak street', [place('5', 'Oakley')], lanes)).toEqual(['Oak Lane', 'Oakland']);
});

it('boxes in everything within a distance', () => {
  const [south, west, north, east] = bboxAround([-122, 37.5], 69);
  expect([south, north]).toEqual([36.5, 38.5]);
  expect(east + 122).toBeCloseTo(1.26, 1);
  expect(west + 122).toBeCloseTo(-1.26, 1);
});

it('picks the first preferred language it has', () => {
  expect(pickLocale(['es-MX', 'en-US'])).toEqual({ lang: 'es', locale: 'es-MX' });
  expect(pickLocale(['de-DE', 'fr-CA', 'en'])).toEqual({ lang: 'fr', locale: 'fr-CA' });
  expect(pickLocale(['ja'])).toEqual({ lang: 'en', locale: 'en' });
  expect(pickLocale([]).lang).toBe('en');
});

it('translates type names, leaving unknown ones alone', () => {
  expect(typeName('Women', 'es')).toBe('Mujeres');
  expect(typeName('Big Book', 'fr')).toBe('Gros Livre');
  expect(typeName('Grapevine', 'es')).toBe('Grapevine');
});

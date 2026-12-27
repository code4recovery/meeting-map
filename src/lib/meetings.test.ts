import { describe, expect, it } from 'vitest';
import { isPlaceSearch, looksLikeAddress, obviousAddresses, obviousCities, parseIpLocation, type Meeting, type Place } from '../api';
import { pickLocale, typeName } from './i18n';
import { areaName, assumeEnglish, bboxAround, clockIn, emailUrl, filterMeetings, hasMarker, inView, listedTypes, meetingStatus, nextMeeting, phoneUrl, safeUrl, snapBbox, toGeoJson, toSections, typeApplies, typeNameMap } from './meetings';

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
    expect(toGeoJson([online]).features).toEqual([]); // no address
    expect(toGeoJson([{ ...online, formatted_address: 'Dallas, TX, USA' }]).features[0].properties?.pinned).toBe(0);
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
  it('can list meetings it’s too late for with the earlier ones', () => {
    const running = make({ id: 1, time: '13:00:00', end_time: '14:30:00' });
    const justStarted = make({ id: 2, time: '13:20:00', end_time: '14:30:00' });
    const kinds = (nextFirst: boolean) =>
      toSections([running, justStarted], 6, now, null, nextFirst).map((s) => [s.kind, s.meetings.map((m) => m.id)]);
    expect(kinds(true)).toEqual([['today', [2]], ['past', [1]]]);
    expect(kinds(false)).toEqual([['today', [1, 2]]]);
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
  it('groups meetings by place, with online-only ones apart', () => {
    const online = make({ attendance_option: 'online', formatted_address: 'New York, NY, USA' });
    const { features } = toGeoJson([make({}), make({ attendance_option: 'hybrid' }), online]);
    expect(features.map((f) => [f.properties?.count, f.properties?.pinned])).toEqual([[2, 2], [1, 0]]);
  });
  it('moves online meetings off the building they used to meet in', () => {
    const online = (latitude: number, longitude: number, formatted_address: string, approximate: 'yes' | 'no' = 'no') =>
      make({ attendance_option: 'online', latitude, longitude, formatted_address, approximate });
    const vine = online(37.8805668, -122.2678922, '2151 Vine St, Berkeley, CA 94709, USA');
    const walnut = online(37.8801491, -122.2677371, '1501 Walnut St, Berkeley, CA 94709, USA');
    const city = online(37.8715226, -122.273042, 'Berkeley, CA, USA', 'yes');
    expect(toGeoJson([vine, walnut, city]).features.map((f) => [f.geometry.coordinates, f.properties?.count]))
      .toEqual([[[-122.27, 37.88], 2], [[-122.273042, 37.8715226], 1]]);
    expect([vine, city].map(areaName)).toEqual(['Berkeley, CA 94709, USA', 'Berkeley, CA, USA']);
  });
  it('marks online meetings only where a city or neighborhood is known', () => {
    const shown = (formatted_address?: string) => hasMarker(make({ attendance_option: 'online', formatted_address }));
    expect(['Seattle, WA, USA', 'Montréal, QC, Canada', 'London, UK'].every(shown)).toBe(true);
    expect(['USA', 'Connecticut, USA', 'Ontario, Canada', undefined].some(shown)).toBe(false);
    expect(hasMarker(make({ formatted_address: 'Connecticut, USA' }))).toBe(true);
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

it('leaves types that need a room out of an online search', () => {
  expect(['X', 'SM', 'O'].filter((t) => typeApplies(t, 'online'))).toEqual(['O']);
  expect(['X', 'SM', 'O'].filter((t) => typeApplies(t, 'all'))).toEqual(['X', 'SM', 'O']);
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

describe('place suggestions', () => {
  const at = (name: string, coarse_location: string, distance = 10) => ({ gid: name + coarse_location, name, coarse_location, distance });
  const label = (p: Place) => `${p.name}, ${p.detail}${p.exact ? ' (exact)' : ''}`;
  const cities = (query: string, ...list: ReturnType<typeof at>[]) => obviousCities(query, list).map(label);
  const addresses = (query: string, ...list: ReturnType<typeof at>[]) => obviousAddresses(query, list).map(label);

  it('completes a city name as it’s typed', () => {
    expect(cities('oakl', at('Oakland', 'California, USA', 2000), at('Oakley', 'California, USA')))
      .toEqual(['Oakland, California, USA', 'Oakley, California, USA']);
    expect(cities('los', at('Los Altos', 'California, USA'))).toHaveLength(1);
  });
  it('recognizes a full name, with or without its state', () => {
    for (const query of ['st louis', 'St. Louis, MO', 'saint louis missouri', 'st louis usa']) {
      expect(cities(query, at('Lake St. Louis', 'Missouri, USA'), at('St. Louis', 'Missouri, USA', 2000)))
        .toEqual(['St. Louis, Missouri, USA (exact)']);
    }
    expect(cities('new york ny', at('New York', 'New York, USA'))).toHaveLength(1);
    expect(cities('new york city', at('New York', 'New York, USA'))).toHaveLength(1);
    expect(cities('montreal', at('Montréal', 'Québec, Canada'))).toHaveLength(1);
  });
  it('accepts a name in either language', () => {
    const list = [{ gid: 'ny', name: 'Nueva York', coarse_location: 'Estados Unidos' }];
    expect(obviousCities('new york', list, new Map([['ny', 'New York']])).map((p) => p.exact)).toEqual([true]);
  });
  it('leaves out places that only resemble a meeting name', () => {
    expect(cities('serenity', at('Serenity Shores', 'Ohio, USA', 752))).toEqual([]);
    expect(cities('hope group', at('Hope', 'Arkansas, USA', 500))).toEqual([]);
    expect(addresses('12 steps', at('12 Steps Road', 'Napanoch, NY, USA', 1355))).toEqual([]);
  });
  it('finds addresses and postal codes', () => {
    expect(addresses('11400 olde cab', at('11400 Olde Cabin Road', 'St. Louis, MO, USA'), at('11400 Olde Cedar Court', 'Davidson, NC, USA')))
      .toEqual(['11400 Olde Cabin Road, St. Louis, MO, USA (exact)']);
    expect(addresses('22654 mission blvd hayward', at('22654 Mission Boulevard', 'Hayward, CA, USA'))).toHaveLength(1);
    expect(addresses('63141', at('63141', 'Creve Coeur, MO, USA', 3000))).toHaveLength(1);
    expect(['1555 oak ave', '94022', 'H2X 1Y4', '10:10 group', 'nick of time', '12x12'].map(looksLikeAddress))
      .toEqual([true, true, true, false, false, false]);
  });
  it('waits for three letters, except for nicknames', () => {
    expect(['nyc', 'LA', 'lo', 'oak'].map(isPlaceSearch)).toEqual([true, true, false, true]);
  });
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

it('links only usable email addresses and phone numbers', () => {
  expect(emailUrl(' office@aa-dc.org ')).toBe('mailto:office@aa-dc.org');
  expect(emailUrl('see website')).toBeUndefined();
  expect(emailUrl('a@b.org?bcc=c@d.org')).toBeUndefined();
  expect(phoneUrl('(202) 966-9115 ext. 12')).toBe('tel:2029669115');
  expect(phoneUrl('+44 20 7833 0022')).toBe('tel:+442078330022');
  expect(phoneUrl('1-800-ALCOHOL')).toBeUndefined();
});

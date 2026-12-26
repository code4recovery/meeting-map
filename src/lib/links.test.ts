import { expect, it } from 'vitest';
import type { Meeting } from '../api';
import { isShown, listPath, meetingPath, parseListLink, parseMeetingLink, pickLinked, type ListState } from './links';

const meeting: Meeting = {
  id: 85255, name: 'Primary Purpose', slug: 'primary-purpose-wed', day: 3, time: '06:00:00',
  attendance_option: 'in_person', latitude: 37.26759, longitude: -121.91509,
};

const at = (path: string) => new URL(path, 'https://example.org');

it('reads back the links it makes', () => {
  const path = meetingPath(meeting);
  expect(path).toBe('/meetings/primary-purpose-wed-85255');
  expect(parseMeetingLink(at(path))).toEqual({ id: 85255, slug: 'primary-purpose-wed', at: null });
  expect(meetingPath({ ...meeting, slug: '' })).toBe('/meetings/85255');
  expect(parseMeetingLink(at('/meetings/85255'))).toEqual({ id: 85255, slug: '', at: null });
  const accented = meetingPath({ ...meeting, slug: 'día-a-día-2' });
  expect(parseMeetingLink(at(accented))).toEqual({ id: 85255, slug: 'día-a-día-2', at: null });
});

it('still reads links from before', () => {
  expect(parseMeetingLink(at('/?meeting=85255-primary-purpose-wed&at=37.2676,-121.9151')))
    .toEqual({ id: 85255, slug: 'primary-purpose-wed', at: [-121.9151, 37.2676] });
});

it('ignores addresses that aren’t links to a meeting', () => {
  for (const path of ['/', '/meetings/', '/meetings/abc', '/other/1', '/?meeting=abc&at=37,-121', '/?meeting=1', '/?meeting=1&at=here', '/?meeting=1&at=137,-121']) {
    expect(parseMeetingLink(at(path))).toBeNull();
  }
  expect(parseMeetingLink(at('/?meeting=1&at=37,-121'))).toEqual({ id: 1, slug: '', at: [-121, 37] });
});

it('finds a meeting that has a new id by its name', () => {
  const link = { id: 85255, slug: 'primary-purpose-wed', at: null };
  const renumbered = { ...meeting, id: 9 };
  expect(pickLinked([renumbered, meeting], link)).toBe(meeting);
  expect(pickLinked([renumbered], link)).toBe(renumbered);
  expect(pickLinked([renumbered], { ...link, slug: '' })).toBeUndefined();
});

const list: ListState = {
  area: [37.2, -122.1, 37.4, -121.8], day: 4, attendance: 'in_person',
  types: [], excluded: [], query: '', wide: null, place: null,
};

it('reads back the links it makes to a list', () => {
  expect(listPath(list)).toBe('/?area=37.2000,-122.1000,37.4000,-121.8000&day=4');
  const full: ListState = {
    ...list, day: 'any', attendance: 'online', types: ['LGBTQI+', 'W'], excluded: ['C'],
    query: 'día & noche, #1', wide: [-121.9, 37.3], place: '37.26759,-121.91509',
  };
  for (const state of [list, full]) expect(parseListLink(listPath(state).slice(1), 0)).toEqual(state);
});

it('ignores what it can’t use in a link to a list', () => {
  for (const search of ['', '?day=4', '?area=1,2,3', '?area=,,,', '?area=37.4,-122,37.2,-121', '?area=a,b,c,d', '?meeting=1&at=37,-121']) {
    expect(parseListLink(search, 0)).toBeNull();
  }
  expect(parseListLink('?area=37.2,-122.1,37.4,-121.8&day=9&program=MA&attendance=y&around=37,-121', 2)).toEqual({ ...list, day: 2 });
});

it('shows only AA meetings, or ones saved before programs were sent', () => {
  expect([{ ...meeting, program: 'AA' }, meeting, { ...meeting, program: 'MA' }].map(isShown)).toEqual([true, true, false]);
});

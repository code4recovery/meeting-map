import { expect, it } from 'vitest';
import type { Meeting } from '../api';
import { meetingPath, parseMeetingLink, pickLinked } from './links';

const meeting: Meeting = {
  id: 85255, name: 'Primary Purpose', slug: 'primary-purpose-wed', day: 3, time: '06:00:00',
  attendance_option: 'in_person', latitude: 37.26759, longitude: -121.91509,
};

it('reads back the links it makes', () => {
  const path = meetingPath(meeting);
  expect(path).toBe('/?meeting=85255-primary-purpose-wed&at=37.2676,-121.9151');
  expect(parseMeetingLink(path.slice(1))).toEqual({ id: 85255, slug: 'primary-purpose-wed', at: [-121.9151, 37.2676] });
});

it('ignores addresses that aren’t links to a meeting', () => {
  for (const search of ['', '?meeting=abc&at=37,-121', '?meeting=1', '?meeting=1&at=here', '?meeting=1&at=137,-121']) {
    expect(parseMeetingLink(search)).toBeNull();
  }
  expect(parseMeetingLink('?meeting=1&at=37,-121')).toEqual({ id: 1, slug: '', at: [-121, 37] });
});

it('finds a meeting that has a new id by its name', () => {
  const link = { id: 85255, slug: 'primary-purpose-wed', at: [-121.9, 37.2] as [number, number] };
  const renumbered = { ...meeting, id: 9 };
  expect(pickLinked([renumbered, meeting], link)).toBe(meeting);
  expect(pickLinked([renumbered], link)).toBe(renumbered);
  expect(pickLinked([renumbered], { ...link, slug: '' })).toBeUndefined();
});

import { fetchMeeting, fetchMeetings, type Bbox, type Day, type Meeting, type Program } from '../api';
import { bboxAround, type Attendance } from './meetings';

/** A link to a meeting. */
export interface MeetingLink {
  id: number;
  slug: string;
  /** Where to look, in links from when the aggregator could only search an area. */
  at: [lng: number, lat: number] | null;
}

/** The name is only there for people to read: the id at the end is what's looked up. */
export function meetingPath(m: Meeting): string {
  const slug = m.slug.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return `/meetings/${slug ? `${encodeURIComponent(slug)}-` : ''}${m.id}`;
}

/** The full address, always on the main site: the same pages are served from others too. */
export function siteUrl(path: string): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel=canonical]');
  return new URL(path, canonical?.href ?? location.origin).href;
}

export function parseMeetingLink({ pathname, search }: Pick<Location, 'pathname' | 'search'>): MeetingLink | null {
  const [, name, number] = /^\/meetings\/(?:(.+)-)?(\d{1,15})\/?$/.exec(pathname) ?? [];
  if (number) return { id: Number(number), slug: decode(name ?? ''), at: null };
  // Links people saved before: /?meeting=85255-primary-purpose-wed&at=37.2676,-121.9151
  const params = new URLSearchParams(search);
  const [, id, slug] = /^(\d{1,15})(?:-(.*))?$/.exec(params.get('meeting') ?? '') ?? [];
  const [, lat, lng] = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(params.get('at') ?? '') ?? [];
  if (!id || !lat || Math.abs(Number(lat)) > 90 || Math.abs(Number(lng)) > 180) return null;
  return { id: Number(id), slug: slug ?? '', at: [Number(lng), Number(lat)] };
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** By id, or by name if the aggregator has since given the meeting another id. */
export function pickLinked(meetings: Meeting[], { id, slug }: MeetingLink): Meeting | undefined {
  return meetings.find((m) => m.id === id) ?? meetings.find((m) => slug !== '' && m.slug === slug);
}

/** Null if it's no longer listed. Older links also say where to look for a meeting that has a new id. */
export async function findLinked(
  link: MeetingLink, programs: Program[], signal: AbortSignal,
): Promise<{ meeting: Meeting; program: Program } | null> {
  const meeting = await fetchMeeting(link.id, signal);
  if (meeting) return { meeting, program: meeting.program ?? programs[0] };
  if (!link.at) return null;
  for (const program of programs) {
    const { meetings } = await fetchMeetings(bboxAround(link.at, 1), program, 'any', signal);
    const moved = pickLinked(meetings, link);
    if (moved) return { meeting: moved, program };
  }
  return null;
}

/** Everything that decides which meetings are listed, so a link shows someone else the same ones. */
export interface ListState {
  /** What the map shows. Edges rather than a middle and zoom, so all of it fits on a smaller screen. */
  area: Bbox;
  program: Program;
  day: Day;
  attendance: Attendance;
  types: string[];
  excluded: string[];
  query: string;
  /** The middle of a search that went past the visible area. */
  wide: [lng: number, lat: number] | null;
  /** The one place whose meetings are listed. */
  place: string | null;
}

/** The day is always there: a list of Thursday's meetings has to stay that when it's opened on Friday. */
export function listPath(s: ListState): string {
  const params = new URLSearchParams({ area: s.area.map((n) => n.toFixed(4)).join(','), day: String(s.day) });
  if (s.program !== 'AA') params.set('program', s.program);
  if (s.attendance !== 'in_person') params.set('attendance', s.attendance);
  if (s.types.length) params.set('types', s.types.join(','));
  if (s.excluded.length) params.set('exclude', s.excluded.join(','));
  if (s.query.trim()) params.set('q', s.query.trim());
  if (s.query.trim() && s.wide) params.set('around', `${s.wide[1].toFixed(4)},${s.wide[0].toFixed(4)}`);
  if (s.place) params.set('place', s.place);
  return `/?${String(params).replaceAll('%2C', ',')}`;
}

/** Filters that aren't in a link are off, whatever the person opening it normally uses. */
export function parseListLink(search: string, today: Day): ListState | null {
  const params = new URLSearchParams(search);
  const numbers = (name: string) => (params.get(name) ?? '').split(',').map((n) => (n.trim() ? Number(n) : NaN));
  const codes = (name: string) => (params.get(name) ?? '').split(',').filter(Boolean);
  const isLat = (n: number) => Math.abs(n) <= 90;
  // The map can be dragged past the edge of the world, where longitudes keep counting.
  const isLng = (n: number) => Math.abs(n) <= 540;

  const area = numbers('area');
  const [south, west, north, east] = area;
  if (area.length !== 4 || !isLat(south) || !isLat(north) || !isLng(west) || !isLng(east) || south >= north || west >= east) return null;
  const [lat, lng] = numbers('around');
  const day = params.get('day') ?? '';
  const attendance = params.get('attendance');
  const query = params.get('q') ?? '';
  return {
    area: [south, west, north, east],
    program: params.get('program') === 'MA' ? 'MA' : 'AA',
    day: day === 'any' ? 'any' : /^[0-6]$/.test(day) ? Number(day) : today,
    attendance: attendance === 'online' || attendance === 'all' ? attendance : 'in_person',
    types: codes('types'),
    excluded: codes('exclude'),
    query,
    wide: query && isLat(lat) && isLng(lng) ? [lng, lat] : null,
    place: params.get('place'),
  };
}

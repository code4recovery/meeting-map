import { fetchMeetings, type Meeting, type Program } from '../api';
import { bboxAround } from './meetings';

/** A link to a meeting. The API can only search an area, so links say where to look. */
export interface MeetingLink {
  id: number;
  slug: string;
  at: [lng: number, lat: number];
}

export function meetingPath(m: Meeting): string {
  if (m.latitude == null || m.longitude == null) return '/';
  const slug = m.slug.replace(/[^\p{L}\p{N}-]+/gu, '-');
  return `/?meeting=${m.id}-${encodeURIComponent(slug)}&at=${m.latitude.toFixed(4)},${m.longitude.toFixed(4)}`;
}

/** The full address, always on the main site: the same pages are served from others too. Null for the home page. */
export function siteUrl(m: Meeting | null): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel=canonical]');
  return new URL(m ? meetingPath(m) : '/', canonical?.href ?? location.origin).href;
}

export function parseMeetingLink(search: string): MeetingLink | null {
  const params = new URLSearchParams(search);
  const [, id, slug] = /^(\d+)(?:-(.*))?$/.exec(params.get('meeting') ?? '') ?? [];
  const [, lat, lng] = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(params.get('at') ?? '') ?? [];
  if (!id || !lat || Math.abs(Number(lat)) > 90 || Math.abs(Number(lng)) > 180) return null;
  return { id: Number(id), slug: slug ?? '', at: [Number(lng), Number(lat)] };
}

/** By id, or by name if the aggregator has since given the meeting another id. */
export function pickLinked(meetings: Meeting[], { id, slug }: MeetingLink): Meeting | undefined {
  return meetings.find((m) => m.id === id) ?? meetings.find((m) => slug !== '' && m.slug === slug);
}

/** Meetings don't say which program they belong to, so this looks in one after the other. */
export async function findLinked(
  link: MeetingLink, programs: Program[], signal: AbortSignal,
): Promise<{ meeting: Meeting; program: Program } | null> {
  for (const program of programs) {
    const { meetings } = await fetchMeetings(bboxAround(link.at, 1), program, 'any', signal);
    const meeting = pickLinked(meetings, link);
    if (meeting) return { meeting, program };
  }
  return null;
}

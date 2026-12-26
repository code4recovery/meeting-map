/** Clients for the C4R Aggregator (https://aggregator.pjbuilds.dev), Stadia Maps place search and GeoJS IP lookup. */

import { lang, locale } from './lib/i18n';
import { assumeEnglish } from './lib/meetings';

export const API_URL = import.meta.env?.VITE_API_URL ?? 'https://aggregator.pjbuilds.dev/api/v1';
/** Keyless: Stadia recognizes the site's address, which must be listed in its dashboard. Localhost always works. */
const STADIA_URL = 'https://api.stadiamaps.com/geocoding/v2';

const GEOJS_URL = 'https://get.geojs.io/v1/ip/geo.json';

const PAGE_SIZE = 2000;
/** Stop after this many pages so a dense, zoomed-out area can't run away. */
const MAX_PAGES = 3;

/** The aggregator has other programs' meetings too. Only these are ever shown. */
export const PROGRAM = 'AA';
export type Day = number | 'any';

export interface Meeting {
  id: number;
  name: string;
  slug: string;
  day: number | null;
  time: string | null;
  end_time?: string | null;
  updated?: string;
  /** Missing from meetings saved before the aggregator sent it. */
  program?: string;
  types?: string[];
  notes?: string;
  approximate?: 'yes' | 'no';
  attendance_option: 'in_person' | 'online' | 'hybrid' | 'inactive';
  conference_url?: string;
  conference_url_notes?: string;
  conference_phone?: string;
  conference_phone_notes?: string;
  location?: string;
  location_notes?: string;
  formatted_address?: string;
  latitude?: number | null;
  longitude?: number | null;
  timezone?: string;
  group?: string;
  district?: string;
  website?: string;
  /** The intergroup, district or area whose listing this came from. The aggregator doesn't send these yet. */
  entity?: string;
  entity_url?: string;
  entity_email?: string;
  entity_phone?: string;
}

export interface MeetingType {
  code: string;
  name: string;
  auto_discovered: boolean;
}

/** south, west, north, east */
export type Bbox = [number, number, number, number];

export interface MeetingsResult {
  meetings: Meeting[];
  /** True when the area held more meetings than we were willing to load. */
  truncated: boolean;
}

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`Request failed (${status})`);
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new ApiError(response.status);
  return response.json();
}

export async function fetchMeetings(
  bbox: Bbox,
  day: Day,
  signal?: AbortSignal,
): Promise<MeetingsResult> {
  const meetings: Meeting[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ bbox: bbox.join(','), program: PROGRAM, limit: String(PAGE_SIZE) });
    if (day !== 'any') params.set('day', String(day));
    if (cursor) params.set('cursor', cursor);
    const body: { data: Meeting[]; meta: { next_cursor: string | null } } = await getJson(
      `${API_URL}/meetings?${params}`,
      signal,
    );
    meetings.push(...body.data.filter((m) => m.attendance_option !== 'inactive').map(assumeEnglish));
    cursor = body.meta.next_cursor;
    if (!cursor) break;
  }
  return { meetings, truncated: cursor !== null };
}

/** Null if there's no such meeting, or it's no longer listed. */
export async function fetchMeeting(id: number, signal?: AbortSignal): Promise<Meeting | null> {
  try {
    const { data } = await getJson<{ data: Meeting }>(`${API_URL}/meetings/${id}`, signal);
    return data.attendance_option === 'inactive' ? null : assumeEnglish(data);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export const fetchTypes = (signal?: AbortSignal) =>
  getJson<MeetingType[]>(`${API_URL}/types?program=${PROGRAM}`, signal);

export interface Place {
  id: string;
  name: string;
  detail: string;
  /** Named in full, so it's listed first. */
  exact: boolean;
}

/** Where a place is. Suggestions don't include this, so it's looked up when one is chosen. */
export interface PlacePosition {
  center: [lng: number, lat: number];
  /** west, south, east, north */
  bounds?: [number, number, number, number];
}

export interface Suggestion {
  gid: string;
  name: string;
  /** "California, USA" */
  coarse_location?: string;
  /** Kilometers from the map. */
  distance?: number;
}

/** Nicknames the place search doesn't know, and Spanish names typed in another language. */
const NICKNAMES: Record<string, string> = {
  atl: 'Atlanta, Georgia',
  filadelfia: 'Philadelphia, Pennsylvania',
  'nueva orleans': 'New Orleans, Louisiana',
  'nueva york': 'New York, New York',
  dc: 'Washington, District of Columbia',
  la: 'Los Angeles, California',
  nola: 'New Orleans, Louisiana',
  nyc: 'New York, New York',
  philly: 'Philadelphia, Pennsylvania',
  pdx: 'Portland, Oregon',
  sf: 'San Francisco, California',
  slc: 'Salt Lake City, Utah',
  vegas: 'Las Vegas, Nevada',
};

const nicknameFor = (query: string): string | undefined => {
  const key = query.trim().toLowerCase();
  return Object.hasOwn(NICKNAMES, key) ? NICKNAMES[key] : undefined;
};

/** Two letters match too much to be worth a search, unless they're a city's nickname. */
export const isPlaceSearch = (query: string) => query.trim().length >= 3 || nicknameFor(query) !== undefined;

/** Cities and towns, plus places like Brooklyn. Never businesses: they share names with meetings. */
const CITIES = 'locality,borough,localadmin';
const ADDRESSES = 'address,postalcode';

export async function searchPlaces(
  typed: string,
  near: [lng: number, lat: number] | null,
  signal?: AbortSignal,
): Promise<Place[]> {
  const suggest = async (text: string, layers: string, language: string = locale) => {
    const params = new URLSearchParams({ text, layers, lang: language });
    if (near) {
      // Rounded: enough to prefer nearby results without sharing an exact position.
      params.set('focus.point.lon', near[0].toFixed(0));
      params.set('focus.point.lat', near[1].toFixed(0));
    }
    const body = await getJson<{ features: { properties: Suggestion }[] }>(`${STADIA_URL}/autocomplete?${params}`, signal);
    return body.features.map((f) => f.properties);
  };

  const nickname = nicknameFor(typed);
  if (nickname) return (await suggest(nickname, CITIES)).slice(0, 1).map((s) => toPlace(s, true));
  if (looksLikeAddress(typed)) return obviousAddresses(typed, await suggest(typed, ADDRESSES));
  // Someone using the app in Spanish may type either "Nueva York" or "New York".
  const [cities, inEnglish] = await Promise.all([
    suggest(typed, CITIES),
    lang === 'en' ? [] : suggest(typed, CITIES, 'en').catch(() => []),
  ]);
  return obviousCities(typed, cities, new Map(inEnglish.map((s) => [s.gid, s.name])));
}

const MAX_PLACES = 3;
/** In kilometers. Past this, a city has to be named more fully: "serenity" isn't Serenity Shores, Ohio. */
const NEARBY = 500;

const toPlace = ({ gid, name, coarse_location = '' }: Suggestion, exact: boolean): Place =>
  ({ id: gid, name, detail: coarse_location, exact });

const toWords = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^st /, 'saint ').replace(/^ft /, 'fort ').split(' ');

/** "mo" for Missouri, "ny" for New York, "blvd" for Boulevard: the same first letter, then letters in order. */
function abbreviates(short: string, words: string[]): boolean {
  return [...words, words.join('')].some((word) => {
    if (word[0] !== short[0]) return false;
    let at = 0;
    for (const letter of word) if (letter === short[at]) at++;
    return at === short.length;
  });
}

/** A street number and name, or a US or Canadian postal code. */
export const looksLikeAddress = (text: string) =>
  /^\s*(\d+\s+\p{L}|\d{5}\s*$|[a-z]\d[a-z]\s*(\d|$))/iu.test(text);

/**
 * Only cities that are clearly what's being typed, since most searches are for
 * meetings. Full names come first. `otherNames` has names in a second language.
 */
export function obviousCities(query: string, cities: Suggestion[], otherNames = new Map<string, string>()): Place[] {
  const typed = toWords(query);
  const isFullName = (name: string, detail: string) => {
    const words = toWords(name);
    const rest = typed.slice(words.length);
    return words.every((w, i) => w === typed[i])
      && rest.every((w) => ['city', 'ciudad', 'ville'].includes(w) || abbreviates(w, toWords(detail)));
  };
  const isStart = (name: string, distance = Infinity) => {
    const full = toWords(name).join(' ');
    const start = typed.join(' ');
    return full.startsWith(start) && (full[start.length] !== ' ' || distance <= NEARBY);
  };
  const places = cities.flatMap((c) => {
    const names = [c.name, otherNames.get(c.gid) ?? c.name];
    if (names.some((n) => isFullName(n, c.coarse_location ?? ''))) return toPlace(c, true);
    return names.some((n) => isStart(n, c.distance)) ? toPlace(c, false) : [];
  });
  return distinct([...places.filter((p) => p.exact), ...places.filter((p) => !p.exact)]);
}

/** Only addresses that have everything typed. A short one must also be nearby: "12 steps" isn't 12 Steps Road. */
export function obviousAddresses(query: string, addresses: Suggestion[]): Place[] {
  const typed = toWords(query);
  return distinct(addresses.flatMap((a) => {
    const name = toWords(a.name);
    const all = [...name, ...toWords(a.coarse_location ?? '')];
    const matches = name[0] === typed[0] && typed.slice(1).every((w) => abbreviates(w, all));
    return matches && (typed.length !== 2 || (a.distance ?? Infinity) <= NEARBY / 5) ? toPlace(a, true) : [];
  }));
}

const distinct = (places: Place[]) =>
  places.filter((p, i) => places.findIndex((q) => q.name === p.name && q.detail === p.detail) === i).slice(0, MAX_PLACES);

export async function locatePlace(id: string, signal?: AbortSignal): Promise<PlacePosition> {
  const params = new URLSearchParams({ ids: id, lang: locale });
  const { features: [place] } = await getJson<{
    features: { geometry: { coordinates: [number, number] }; bbox?: [number, number, number, number] }[];
  }>(`${STADIA_URL}/place_details?${params}`, signal);
  if (!place) throw new Error('Place not found');
  return { center: place.geometry.coordinates, bounds: place.bbox };
}

/** Roughly where this connection is, or null if that isn't known to at least a city. */
export async function lookUpIpLocation(signal?: AbortSignal): Promise<[lng: number, lat: number] | null> {
  return parseIpLocation(await getJson(GEOJS_URL, signal));
}

export function parseIpLocation(body: { city?: string; latitude?: string; longitude?: string }): [number, number] | null {
  // Without a city, the coordinates are only the middle of the country.
  if (!body.city) return null;
  const lng = parseFloat(body.longitude ?? '');
  const lat = parseFloat(body.latitude ?? '');
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
}

/** Clients for the C4R Aggregator (https://aggregator.pjbuilds.dev), Stadia Maps place search and GeoJS IP lookup. */

import { locale } from './lib/i18n';
import { assumeEnglish } from './lib/meetings';

export const API_URL = import.meta.env?.VITE_API_URL ?? 'https://aggregator.pjbuilds.dev/api/v1';
/** Keyless: Stadia recognizes the site's address, which must be listed in its dashboard. Localhost always works. */
const STADIA_URL = 'https://api.stadiamaps.com/geocoding/v2';

const GEOJS_URL = 'https://get.geojs.io/v1/ip/geo.json';

const PAGE_SIZE = 2000;
/** Stop after this many pages so a dense, zoomed-out area can't run away. */
const MAX_PAGES = 3;

export type Program = 'AA' | 'MA';
export type Day = number | 'any';

export interface Meeting {
  id: number;
  name: string;
  slug: string;
  day: number | null;
  time: string | null;
  end_time?: string | null;
  updated?: string;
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
  data_freshness_days?: number | null;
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
  program: Program,
  day: Day,
  signal?: AbortSignal,
): Promise<MeetingsResult> {
  const meetings: Meeting[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ bbox: bbox.join(','), program, limit: String(PAGE_SIZE) });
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

export const fetchTypes = (program: Program, signal?: AbortSignal) =>
  getJson<MeetingType[]>(`${API_URL}/types?program=${program}`, signal);

export interface Place {
  id: string;
  name: string;
  detail: string;
}

/** Where a place is. Suggestions don't include this, so it's looked up when one is chosen. */
export interface PlacePosition {
  center: [lng: number, lat: number];
  /** west, south, east, north */
  bounds?: [number, number, number, number];
}

interface Suggestions {
  features: { properties: { gid: string; name: string; coarse_location?: string } }[];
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

export const isNickname = (query: string) => nicknameFor(query) !== undefined;

/** Two letters match too much to be worth a search, unless they're a city's nickname. */
export const isPlaceSearch = (query: string) => query.trim().length >= 3 || nicknameFor(query) !== undefined;

/** Cities and towns, plus places like Brooklyn. */
const CITY_LAYERS = 'locality,borough,localadmin';

export async function searchPlaces(
  typed: string,
  near: [lng: number, lat: number] | null,
  signal?: AbortSignal,
): Promise<Place[]> {
  const nickname = nicknameFor(typed);
  const params = new URLSearchParams({ text: nickname ?? typed, lang: locale });
  if (near) {
    // Rounded: enough to prefer nearby results without sharing an exact position.
    params.set('focus.point.lon', near[0].toFixed(0));
    params.set('focus.point.lat', near[1].toFixed(0));
  }
  // Nearby streets and businesses can outrank cities, so cities are asked for separately.
  const [cities, anything] = await Promise.all([
    getJson<Suggestions>(`${STADIA_URL}/autocomplete?${params}&layers=${CITY_LAYERS}`, signal).catch(() => ({ features: [] })),
    getJson<Suggestions>(`${STADIA_URL}/autocomplete?${params}`, signal),
  ]);
  // A nickname means one city, whose name may come back in another language.
  if (nickname) return mergePlaces(null, toPlaces(cities.features).slice(0, 1), toPlaces(anything.features));
  return mergePlaces(typed, toPlaces(cities.features), toPlaces(anything.features));
}

export async function locatePlace(id: string, signal?: AbortSignal): Promise<PlacePosition> {
  const params = new URLSearchParams({ ids: id, lang: locale });
  const { features: [place] } = await getJson<{
    features: { geometry: { coordinates: [number, number] }; bbox?: [number, number, number, number] }[];
  }>(`${STADIA_URL}/place_details?${params}`, signal);
  if (!place) throw new Error('Place not found');
  return { center: place.geometry.coordinates, bounds: place.bbox };
}

const MAX_CITIES = 3;
const MAX_PLACES = 5;

/** Cities whose names fit what was typed come first, then everything else. Null when every city fits. */
export function mergePlaces(query: string | null, cities: Place[], others: Place[]): Place[] {
  const simplify = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/^st\.? /, 'saint ');
  const typed = simplify(query?.split(',')[0] ?? '');
  const fitting = cities
    .filter(({ name }) => simplify(name).startsWith(typed) || `${typed} `.startsWith(`${simplify(name)} `))
    .slice(0, MAX_CITIES);
  const ids = new Set(fitting.map((p) => p.id));
  return [...fitting, ...others.filter((p) => !ids.has(p.id))].slice(0, MAX_PLACES);
}

function toPlaces(features: Suggestions['features']): Place[] {
  const seen = new Set<string>();
  return features.flatMap(({ properties: { gid, name, coarse_location: detail = '' } }) => {
    const label = `${name}|${detail}`;
    if (seen.has(label)) return [];
    seen.add(label);
    return { id: gid, name, detail };
  });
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

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, ChevronLeft, Heart, ListFilter, LoaderCircle, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { fetchMeetings, fetchTypes, isPlaceSearch, locatePlace, lookUpIpLocation, searchPlaces, type Day, type Meeting, type Place, type Program } from './api';
import { MeetingDetail } from './components/MeetingDetail';
import { MeetingList } from './components/MeetingList';
import { MeetingMap, type MapHandle, type View } from './components/MeetingMap';
import { TypePanel } from './components/TypePanel';
import { dayNames, msg } from './lib/i18n';
import { useDebounced, useKeyboardHeight, useMediaQuery, useNow, usePersistentState } from './lib/hooks';
import { findLinked, listPath, parseListLink, parseMeetingLink, pickLinked } from './lib/links';
import { listSearch, useTrail } from './lib/trail';
import {
  bboxAround, cleanText, distanceMiles, filterMeetings, formatDistance, hasPin, inView, placeBbox, placeKey, snapBbox, toGeoJson, toSections, typeNameMap, type Attendance,
} from './lib/meetings';

/** Wider than this covers several states: too many meetings to be a useful list. */
const MIN_ZOOM = 7;
type MapPosition = Pick<View, 'center' | 'zoom'>;
const START: MapPosition = { center: [-96, 39], zoom: 3.4 };
const NO_MEETINGS: Meeting[] = [];
const NO_TYPES = new Map<string, string>();

/** How far pressing Enter searches from the middle of the map: 100 km. */
const WIDE_MILES = 62.1;
/** How close to start when opening a link to a meeting: its neighborhood. */
const LINK_ZOOM = 12;
/** An IP address only places someone within a metro area, so show about that much. */
const IP_ZOOM = 10;
/** Arriving later than this would be a surprise jump rather than a starting point. */
const IP_TIMEOUT = 4000;

type Snap = 'peek' | 'half' | 'full';
const SNAPS: Snap[] = ['peek', 'half', 'full'];
const sheetHeight = (snap: Snap) => ({ peek: 150, half: innerHeight * 0.5, full: innerHeight - 24 })[snap];

const within = (meetings: Meeting[], from: MapPosition) =>
  meetings.filter((m) => (distanceMiles(m, from.center) ?? 0) <= WIDE_MILES);

export function App() {
  const queryClient = useQueryClient();
  // Set when the page was opened from a link to a list. It wins over what's remembered, without replacing it.
  const [shared] = useState(() => parseListLink(listSearch(), new Date().getDay()));
  // Remembered between visits, on this device only.
  const [program, setProgram] = usePersistentState<Program>('mf.program', 'AA', shared ? () => shared.program : undefined);
  const [typesByProgram, setTypesByProgram] = usePersistentState<Record<Program, string[]>>(
    'mf.types', { AA: [], MA: [] }, shared ? (stored) => ({ ...stored, [shared.program]: shared.types }) : undefined);
  const [excludedByProgram, setExcludedByProgram] = usePersistentState<Record<Program, string[]>>(
    'mf.excluded', { AA: [], MA: [] }, shared ? (stored) => ({ ...stored, [shared.program]: shared.excluded }) : undefined);
  const [attendance, setAttendance] = usePersistentState<Attendance>('mf.attendance', 'in_person', shared ? () => shared.attendance : undefined);
  const [favorites, setFavorites] = usePersistentState<Record<number, Meeting>>('mf.favorites', {});
  const [savedView, setSavedView] = usePersistentState<Pick<View, 'center' | 'zoom'> | null>('mf.view', null);

  const [view, setView] = useState<View | null>(null);
  const [day, setDay] = useState<Day>(() => shared?.day ?? new Date().getDay());
  const [query, setQuery] = useState(shared?.query ?? '');
  const [saved, setSaved] = useState(false);
  const { trail, go: setTrail, back, showList } = useTrail();
  const selected = trail.at(-1) ?? null;
  const setSelected = (meeting: Meeting | null) => setTrail(meeting ? [meeting] : []);
  // Set when the page was opened from a link to a meeting.
  const [link] = useState(() => (trail.length ? null : parseMeetingLink(location)));
  const [linkProblem, setLinkProblem] = useState<'missing' | 'failed' | null>(null);
  const [place, setPlace] = useState<string | null>(shared?.place ?? null);
  const [hovered, setHovered] = useState<Meeting | null>(null);
  const [showTypes, setShowTypes] = useState(false);
  const [myLocation, setMyLocation] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [snap, setSnap] = useState<Snap>('half');

  const map = useRef<MapHandle>(null);
  const viewBeforeSaved = useRef<View | null>(null);
  const now = useNow();
  const mobile = useMediaQuery('(max-width: 700px)');
  const dark = useMediaQuery('(prefers-color-scheme: dark)');
  const types = typesByProgram[program] ?? [];
  const excluded = excludedByProgram[program] ?? [];
  const typeFilterCount = types.length + excluded.length;

  /* ---------- Data ---------- */

  // Enter searches past the visible area, for as long as the search stays as it was.
  const [wideSearch, setWideSearch] = useState<{ query: string; from: MapPosition } | null>(
    () => (shared?.wide ? { query: shared.query, from: { center: shared.wide, zoom: IP_ZOOM } } : null));
  const wide = !saved && wideSearch?.query === query ? wideSearch : null;
  const wideOptions = (from: MapPosition, onDay = day) => ({
    queryKey: ['wide', program, onDay, bboxAround(from.center, WIDE_MILES)],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchMeetings(bboxAround(from.center, WIDE_MILES), program, onDay, signal),
  });
  const closeEnough = view !== null && view.zoom >= MIN_ZOOM;
  const bbox = closeEnough ? snapBbox(view.bounds, view.zoom) : null;
  const meetingsQuery = useQuery({
    queryKey: ['meetings', program, day, bbox],
    queryFn: ({ signal }) => fetchMeetings(bbox!, program, day, signal),
    enabled: bbox !== null && !wide,
    // While the map moves, keep showing what we have; never across programs or days.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === program && previousQuery.queryKey[2] === day ? keepPreviousData(previous) : undefined,
  });
  const wideQuery = useQuery({ ...wideOptions(wideSearch?.from ?? START), enabled: wide !== null });
  const listQuery = wide ? wideQuery : meetingsQuery;
  const typesQuery = useQuery({
    queryKey: ['types', program],
    queryFn: ({ signal }) => fetchTypes(program, signal),
    staleTime: Infinity,
  });
  const typeNames = useMemo(() => (typesQuery.data ? typeNameMap(typesQuery.data) : NO_TYPES), [typesQuery.data]);

  const areaMeetings = closeEnough ? (meetingsQuery.data?.meetings ?? NO_MEETINGS) : NO_MEETINGS;
  const wideMeetings = useMemo(
    () => (wide && wideQuery.data ? within(wideQuery.data.meetings, wide.from) : NO_MEETINGS),
    [wide, wideQuery.data],
  );
  const loaded = wide ? wideMeetings : areaMeetings;
  const text = useDeferredValue(query);
  const base = useMemo(
    () => filterMeetings(view && !wide ? loaded.filter((m) => inView(m, view.bounds)) : loaded, { attendance, types, excluded, query: text }, typeNames),
    [loaded, view, wide, attendance, types, excluded, text, typeNames],
  );
  // Someone who knows a meeting's name may not know its day, so a search that finds nothing checks the whole week.
  const searched = useDebounced(query.trim(), 400);
  const checkWeek = !saved && day !== 'any' && searched.length >= 3 && searched === text.trim() && base.length === 0
    && listQuery.isSuccess && !listQuery.isFetching;
  const weekQuery = useQuery({
    queryKey: wide ? wideOptions(wide.from, 'any').queryKey : ['meetings', program, 'any', bbox],
    queryFn: ({ signal }) =>
      fetchMeetings(wide ? bboxAround(wide.from.center, WIDE_MILES) : bbox!, program, 'any', signal),
    enabled: checkWeek && (wide !== null || bbox !== null),
  });
  const weekMatches = useMemo(() => {
    if (!checkWeek || !weekQuery.data || !view) return NO_MEETINGS;
    const { meetings } = weekQuery.data;
    const here = wide ? within(meetings, wide.from) : meetings.filter((m) => inView(m, view.bounds));
    return filterMeetings(here, { attendance, types, excluded, query: text }, typeNames);
  }, [checkWeek, weekQuery.data, view, wide, attendance, types, excluded, text, typeNames]);
  const otherDays = weekMatches.length > 0;
  const favoriteList = useMemo(() => Object.values(favorites), [favorites]);
  const pool = saved ? favoriteList : otherDays ? weekMatches : base;
  const visible = useMemo(() => (place ? pool.filter((m) => hasPin(m) && placeKey(m) === place) : pool), [pool, place]);
  // From the visitor when they've shared where they are, otherwise from the middle of the area they're looking at.
  const near = myLocation ?? wide?.from.center ?? view?.center ?? null;
  const sections = useMemo(() => toSections(visible, saved || otherDays ? 'any' : day, now, near, mobile), [visible, saved, otherDays, day, now, near, mobile]);
  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of base) for (const t of new Set(m.types)) counts.set(t, (counts.get(t) ?? 0) + 1);
    return counts;
  }, [base]);
  // All loaded matches, not just those in view, so pins are already there when the map is dragged.
  // Someone looking for online meetings has no use for where the hybrid ones are held.
  const showPins = saved || attendance !== 'online';
  const geojson = useMemo(
    () => toGeoJson(!showPins ? NO_MEETINGS : saved ? favoriteList : otherDays ? weekMatches : filterMeetings(loaded, { attendance, types, excluded, query: text }, typeNames)),
    [showPins, saved, favoriteList, otherDays, weekMatches, loaded, attendance, types, excluded, text, typeNames],
  );

  // The main list holds one day, so a place's full week is loaded when one of its meetings is opened.
  const selectedPlace = selected && hasPin(selected) ? selected : null;
  const placeQuery = useQuery({
    queryKey: ['place', program, selectedPlace && placeKey(selectedPlace)],
    queryFn: ({ signal }) => fetchMeetings(placeBbox(selectedPlace!), program, 'any', signal),
    enabled: selectedPlace !== null,
  });
  const othersHere = useMemo(() => {
    if (!selectedPlace || !placeQuery.data) return NO_MEETINGS;
    const here = placeQuery.data.meetings.filter(
      (m) => m.id !== selectedPlace.id && hasPin(m) && placeKey(m) === placeKey(selectedPlace),
    );
    const wanted = filterMeetings(here, { attendance: 'all', types: [], excluded, query: '' }, typeNames);
    return toSections(wanted, 'any', now).flatMap((s) => s.meetings);
  }, [selectedPlace, placeQuery.data, excluded, typeNames, now]);

  // Favorites are stored whole so they work offline; refresh them whenever newer data goes by.
  useEffect(() => {
    setFavorites((current) => {
      const changed = loaded.filter((m) => {
        const favorite = current[m.id];
        return favorite && JSON.stringify(favorite) !== JSON.stringify(m);
      });
      return changed.length ? { ...current, ...Object.fromEntries(changed.map((m) => [m.id, m])) } : current;
    });
  }, [loaded, setFavorites]);

  /* ---------- Starting point ---------- */

  // A remembered spot wins. Otherwise start near the visitor's IP address, unless they move first.
  const [initialView] = useState(() =>
    link?.at ? { center: link.at, zoom: LINK_ZOOM } : shared ? { area: shared.area, minZoom: MIN_ZOOM } : savedView && savedView.zoom >= MIN_ZOOM ? savedView : START);
  const latestView = useRef(view);
  const latestQuery = useRef(query);
  useEffect(() => {
    latestView.current = view;
    latestQuery.current = query;
  });
  useEffect(() => {
    if (initialView !== START) return;
    const abort = new AbortController();
    lookUpIpLocation(AbortSignal.any([abort.signal, AbortSignal.timeout(IP_TIMEOUT)]))
      .then((center) => {
        const at = latestView.current;
        const untouched = !at || (Math.abs(at.zoom - START.zoom) < 0.01 && Math.abs(at.center[0] - START.center[0]) < 0.01);
        if (center && untouched && !latestQuery.current && !abort.signal.aborted) map.current?.jumpTo(center, IP_ZOOM);
      })
      .catch(() => {}); // Optional: the visitor can still search or use Nearby.
    return () => abort.abort();
  }, [initialView]);

  // A saved meeting opens right away. Others are looked up.
  useEffect(() => {
    if (!link) return;
    const abort = new AbortController();
    const open = (meeting: Meeting) => {
      setTrail([meeting], 'replace');
      if (!hasPin(meeting)) return;
      const at: [number, number] = [meeting.longitude, meeting.latitude];
      if (link.at) map.current?.showPoint(at);
      else map.current?.jumpTo(at, LINK_ZOOM);
    };
    const favorite = pickLinked(Object.values(favorites), link);
    if (favorite) {
      open(favorite);
      return;
    }
    findLinked(link, program === 'MA' ? ['MA', 'AA'] : ['AA', 'MA'], abort.signal).then(
      (found) => {
        // Someone who has opened another meeting meanwhile has moved on.
        if (abort.signal.aborted || !parseMeetingLink(location) || history.state?.trail) return;
        if (!found) {
          setLinkProblem('missing');
          setTrail([], 'replace');
          return;
        }
        setProgram(found.program);
        open(found.meeting);
      },
      () => !abort.signal.aborted && setLinkProblem('failed'),
    );
    return () => abort.abort();
    // Once, when the page opens.
  }, [link]);

  /* ---------- Address ---------- */

  // Saved meetings are only on this device, and an area too big to list meetings has nothing to share.
  const address = !view ? null : saved || !(closeEnough || wide) ? '/' : listPath({
    area: view.bounds, program, day, attendance, types, excluded, query, wide: wide?.from.center ?? null, place,
  });
  // Browsers limit how often the address can change, and typing or dragging would reach that.
  const settledAddress = useDebounced(address, 300);
  useEffect(() => {
    if (settledAddress) showList(settledAddress);
    // The trail too: closing a meeting goes back to the address the list had when it was opened.
  }, [settledAddress, showList, trail]);

  /* ---------- Place search ---------- */

  const placeText = useDebounced(query.trim(), 300);
  const placesQuery = useQuery({
    queryKey: ['places', placeText],
    queryFn: ({ signal }) => searchPlaces(placeText, closeEnough ? view.center : null, signal),
    // Suggestions change with every letter, so a failed one isn't worth another try.
    retry: false,
    enabled: !saved && isPlaceSearch(placeText),
  });
  const places = !saved && isPlaceSearch(query) ? (placesQuery.data ?? []) : [];

  /* ---------- Actions ---------- */

  const coveredHeight = mobile ? Math.min(sheetHeight(snap), innerHeight / 2) : 0;

  function select(meeting: Meeting) {
    setSelected(meeting);
    setLinkProblem(null);
    setHovered(null);
    setShowTypes(false);
    if (mobile) setSnap('half');
    if (hasPin(meeting)) map.current?.showPoint([meeting.longitude, meeting.latitude]);
  }

  function pickPlace(key: string) {
    const here = pool.filter((m) => hasPin(m) && placeKey(m) === key);
    if (here.length === 0) return;
    if (here.length === 1) {
      setPlace(null);
      select(here[0]);
    } else {
      setPlace(key);
      setSelected(null);
      setShowTypes(false);
      if (mobile) setSnap('half');
    }
  }

  async function goTo(target: Place) {
    const position = await queryClient
      .fetchQuery({ queryKey: ['position', target.id], queryFn: ({ signal }) => locatePlace(target.id, signal), retry: 1 })
      .catch(() => null);
    if (!position) return;
    setQuery('');
    clearPanels();
    map.current?.showPlace(position);
    if (mobile) setSnap('half');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Looks for meetings within 100 km, then on other days. Never goes to a place: those have to be picked. */
  async function searchWider() {
    if (!query.trim() || !view) return;
    leaveSaved();
    clearPanels();
    (document.activeElement as HTMLElement | null)?.blur();
    if (mobile) setSnap('half');
    const from = wide?.from ?? view;
    setWideSearch({ query, from });
    try {
      for (const onDay of new Set<Day>([day, 'any'])) {
        const { meetings } = await queryClient.fetchQuery(wideOptions(from, onDay));
        if (latestQuery.current !== query) return;
        const found = filterMeetings(within(meetings, from), { attendance, types, excluded, query }, typeNames);
        if (found.length) {
          map.current?.fit(found.filter(hasPin).map((m) => [m.longitude, m.latitude]));
          return;
        }
      }
    } catch {
      // The list shows its own message when meetings can't be loaded.
    }
  }

  /** Clearing a wider search also puts the map back where it was. */
  function clearSearch() {
    if (wide) map.current?.restore(wide.from);
    setWideSearch(null);
    setQuery('');
  }

  function clearPanels() {
    setSelected(null);
    setLinkProblem(null);
    setPlace(null);
    setShowTypes(false);
  }

  /** Saved meetings can be anywhere, so the map goes to them and comes back afterwards. */
  function showSaved() {
    clearPanels();
    setQuery('');
    viewBeforeSaved.current = view;
    setSaved(true);
    map.current?.fit(favoriteList.filter(hasPin).map((m) => [m.longitude, m.latitude]));
  }

  /** Using any other control goes back to finding meetings. */
  function leaveSaved() {
    if (!saved) return;
    clearPanels();
    setSaved(false);
    if (viewBeforeSaved.current) map.current?.restore(viewBeforeSaved.current);
  }

  function setTypeFilters(include: string[], exclude: string[]) {
    setTypesByProgram({ ...typesByProgram, [program]: include });
    setExcludedByProgram({ ...excludedByProgram, [program]: exclude });
    setPlace(null);
  }

  function toggleFavorite(meeting: Meeting) {
    setFavorites(({ [meeting.id]: existing, ...rest }) => (existing ? rest : { ...rest, [meeting.id]: meeting }));
  }

  function changeView(next: View) {
    setView(next);
    if (next.zoom >= MIN_ZOOM && !saved) setSavedView({ center: next.center, zoom: next.zoom });
  }

  /** Nearby is a toggle: the second press takes the dot off the map and forgets the position. */
  function toggleNearMe() {
    if (locating === 'busy') return;
    if (myLocation) {
      setMyLocation(null);
      return;
    }
    leaveSaved();
    clearPanels();
    setQuery('');
    if (!navigator.geolocation) {
      setLocating('failed');
      return;
    }
    setLocating('busy');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const at: [number, number] = [coords.longitude, coords.latitude];
        setLocating('idle');
        setMyLocation(at);
        if (mobile) setSnap('half');
        map.current?.showMe(at);
      },
      () => setLocating('failed'),
      { timeout: 10_000, maximumAge: 60_000 },
    );
  }

  /* ---------- Render ---------- */

  const focus = hovered ?? selected ?? (place ? visible[0] : undefined);
  const active = useMemo<[number, number] | null>(
    () => (showPins && focus && hasPin(focus) ? [focus.longitude, focus.latitude] : null),
    [focus, showPins],
  );
  const covered = selected !== null || showTypes;
  const loading = !saved && (listQuery.isFetching || (checkWeek && weekQuery.isFetching));
  // Pressing search asks for meetings, so places make way for them, unless there are none.
  const showingResults = wide !== null && (loading || visible.length > 0);
  const today = now.getDay();

  return (
    <div className="app">
      <MeetingMap
        ref={map}
        initial={initialView}
        data={geojson}
        active={active}
        me={myLocation}
        dark={dark}
        coveredHeight={coveredHeight}
        onView={changeView}
        onPick={pickPlace}
      />
      <Sidebar mobile={mobile} snap={snap} onSnap={setSnap}>
        <div className="browse" inert={covered}>
          <div className="controls">
            <div className="search-row">
              <form
                className="search"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void searchWider();
                }}
              >
                <Search size={17} aria-hidden />
                <input
                  value={query}
                  onChange={(e) => {
                    leaveSaved();
                    setQuery(e.target.value);
                    setWideSearch(null);
                    setPlace(null);
                  }}
                  onFocus={() => mobile && setSnap('full')}
                  placeholder={msg.searchPlaceholder}
                  aria-label={msg.searchLabel}
                  enterKeyHint="search"
                  autoComplete="off"
                  spellCheck={false}
                />
                {query && (
                  <button type="button" className="icon-button" aria-label={msg.clearSearch} onClick={clearSearch}>
                    <X size={16} aria-hidden />
                  </button>
                )}
              </form>
              <button
                className={`button near-me${myLocation ? ' on' : ''}`}
                aria-pressed={myLocation !== null}
                aria-busy={locating === 'busy'}
                onClick={toggleNearMe}
              >
                {locating === 'busy'
                  ? <LoaderCircle size={16} className="spinner" aria-hidden />
                  : <LocateFixed size={16} aria-hidden />}
                {msg.nearMe}
              </button>
            </div>
            {locating === 'failed' && (
              <p className="notice" role="alert">
                {msg.locationUnavailable}
              </p>
            )}
            {/* Safari leaves the outline on a list after a tap, so phones let go of it once something is chosen. */}
            {linkProblem && (
              <p className="notice" role="alert">
                {linkProblem === 'missing' ? msg.linkMissing : msg.loadFailedHelp}
              </p>
            )}
            <div className="filters">
              <select
                className={`button compact${saved ? ' off' : ''}`}
                aria-label={msg.day}
                value={day}
                onChange={(e) => { leaveSaved(); setDay(e.target.value === 'any' ? 'any' : Number(e.target.value)); if (mobile) e.target.blur(); }}
              >
                {dayNames.map((_, i) => (today + i) % 7).map((d) => (
                  <option key={d} value={d}>{d === today ? msg.today : dayNames[d]}</option>
                ))}
                <option value="any">{msg.anyDay}</option>
              </select>
              <select
                className={`button compact${saved ? ' off' : ''}`}
                aria-label={msg.attendance}
                value={attendance}
                onChange={(e) => { leaveSaved(); setAttendance(e.target.value as Attendance); if (mobile) e.target.blur(); }}
              >
                <option value="in_person">{msg.inPerson}</option>
                <option value="online">{msg.online}</option>
                <option value="all">{msg.anyAttendance}</option>
              </select>
              {(saved || favoriteList.length > 0) && (
                <button
                  className={`button compact${saved ? ' on' : ''}`}
                  aria-pressed={saved}
                  aria-label={msg.savedCount(favoriteList.length)}
                  title={msg.savedMeetings}
                  onClick={() => (saved ? leaveSaved() : showSaved())}
                >
                  <Heart size={18} fill={saved ? 'currentColor' : 'none'} aria-hidden /> {favoriteList.length}
                </button>
              )}
              <button
                className={`button compact${typeFilterCount && !saved ? ' on' : ''}`}
                aria-label={typeFilterCount ? msg.typesChosen(typeFilterCount) : msg.meetingTypes}
                title={msg.meetingTypes}
                onClick={() => { leaveSaved(); setShowTypes(true); if (mobile) setSnap('full'); }}
              >
                <ListFilter size={18} aria-hidden /> {typeFilterCount > 0 && typeFilterCount}
              </button>
            </div>
            {!saved && (typeFilterCount > 0 || program === 'MA') && (
              <div className="chips">
                {program === 'MA' && (
                  <button onClick={() => setProgram('AA')} aria-label={msg.removeFilter(msg.programs.MA)}>
                    {msg.programs.MA} <X size={13} aria-hidden />
                  </button>
                )}
                {types.map((t) => (
                  <button
                    key={t}
                    aria-label={msg.removeFilter(typeNames.get(t) ?? t)}
                    onClick={() => setTypeFilters(types.filter((x) => x !== t), excluded)}
                  >
                    {typeNames.get(t) ?? t} <X size={13} aria-hidden />
                  </button>
                ))}
                {excluded.map((t) => (
                  <button
                    key={t}
                    className="excluded"
                    aria-label={msg.stopExcluding(typeNames.get(t) ?? t)}
                    onClick={() => setTypeFilters(types, excluded.filter((x) => x !== t))}
                  >
                    <Ban size={16} aria-hidden /> {typeNames.get(t) ?? t} <X size={13} aria-hidden />
                  </button>
                ))}
              </div>
            )}
          </div>

          {places.length > 0 && !showingResults && (
            <ul className="places" aria-label={msg.places}>
              {places.map((p) => (
                <li key={p.id}>
                  <button onClick={() => void goTo(p)}>
                    <MapPin size={16} aria-hidden />
                    <span><strong>{p.name}</strong><small>{p.detail}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {place ? (
            <div className="summary">
              <button className="button back" onClick={() => setPlace(null)}><ChevronLeft size={18} aria-hidden /> {msg.allMeetings}</button>
              <strong>{cleanText(visible[0]?.location) || visible[0]?.formatted_address}</strong>
            </div>
          ) : (
            !saved && (closeEnough || wide) && listQuery.data && (
              <p className="summary" role="status">
                {otherDays ? msg.onOtherDays(visible.length, day === today ? null : dayNames[day as number])
                  : wide ? msg.withinDistance(visible.length, formatDistance(WIDE_MILES)) : msg.inThisArea(visible.length)}
                {listQuery.data.truncated && !otherDays && `. ${wide ? msg.pickDayForAll : msg.zoomForAll}`}
              </p>
            )
          )}
          <div className={`progress${loading ? ' on' : ''}`} aria-hidden />

          {visible.length > 0 ? (
            <MeetingList
              sections={sections}
              scrollsWithPage={mobile}
              typeNames={typeNames}
              selectedId={selected?.id ?? null}
              isFavorite={(id) => id in favorites}
              onToggleFavorite={toggleFavorite}
              onSelect={select}
              onHover={mobile ? () => {} : setHovered}
              from={myLocation}
              now={now}
              resetKey={[saved, day, place, text, attendance, types, excluded.join('-'), program, wide !== null, otherDays, ...(saved || wide || !view ? [] : [view.center, view.zoom, loaded.length])].join('|')}
            />
          ) : (
            <div className="empty">{renderEmpty()}</div>
          )}
        </div>

        {showTypes && (
          <TypePanel
            program={program}
            onProgram={(p) => { setProgram(p); setPlace(null); }}
            typeNames={typeNames}
            counts={typeCounts}
            included={types}
            excluded={excluded}
            resultCount={otherDays ? weekMatches.length : base.length}
            onChange={setTypeFilters}
            onClose={() => { setShowTypes(false); if (mobile) setSnap('half'); }}
          />
        )}
        {selected && (
          <MeetingDetail
            key={selected.id}
            others={othersHere}
            onSelect={(m) => setTrail([...trail, m])}
            meeting={favorites[selected.id] ?? selected}
            typeNames={typeNames}
            favorite={selected.id in favorites}
            now={now}
            onBack={back}
            onToggleFavorite={() => toggleFavorite(selected)}
            onShowOnMap={() => hasPin(selected) && map.current?.showPoint([selected.longitude, selected.latitude], true)}
          />
        )}
      </Sidebar>
    </div>
  );

  function renderEmpty() {
    if (saved) {
      return (
        <>
          <Heart size={26} aria-hidden />
          <h2>{msg.noSaved}</h2>
          <p>{msg.noSavedHelp}</p>
        </>
      );
    }
    if (!closeEnough && !wide) {
      return (
        <>
          <MapPin size={26} aria-hidden />
          <h2>{msg.whereLooking}</h2>
          <p>{msg.whereLookingHelp}</p>
        </>
      );
    }
    if (listQuery.isError) {
      return (
        <>
          <h2>{msg.loadFailed}</h2>
          <p>{msg.loadFailedHelp}</p>
          <button className="button" onClick={() => listQuery.refetch()}>{msg.tryAgain}</button>
        </>
      );
    }
    if (loading) return <p>{msg.loading}</p>;
    return (
      <>
        <h2>{msg.noMatch}</h2>
        <p>{checkWeek && weekQuery.isSuccess && !weekQuery.data.truncated ? msg.noMatchAnyDay : msg.noMatchHelp}</p>
        {query.trim() && !wide && (
          <button className="button" onClick={() => void searchWider()}>{msg.searchWithin(formatDistance(WIDE_MILES))}</button>
        )}
        {(typeFilterCount > 0 || query || attendance !== 'all') && (
          <button
            className="button"
            onClick={() => {
              setTypeFilters([], []);
              setAttendance('all');
              clearSearch();
            }}
          >
            {msg.clearFilters}
          </button>
        )}
      </>
    );
  }
}

/** A fixed column on wide screens, a draggable sheet over the map on phones. */
function Sidebar({ mobile, snap, onSnap, children }: {
  mobile: boolean; snap: Snap; onSnap(snap: Snap): void; children: React.ReactNode;
}) {
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const keyboard = useKeyboardHeight();
  const drag = useRef<{ y: number; height: number; moved: boolean } | null>(null);

  function end() {
    const current = drag.current;
    drag.current = null;
    if (!current) return;
    if (current.moved && dragHeight !== null) {
      onSnap(SNAPS.reduce((a, b) => (Math.abs(sheetHeight(b) - dragHeight) < Math.abs(sheetHeight(a) - dragHeight) ? b : a)));
    }
    setDragHeight(null);
  }

  return (
    <aside
      className={`sidebar${dragHeight !== null ? ' dragging' : ''}`}
      style={mobile ? { height: dragHeight ?? sheetHeight(snap), paddingBottom: keyboard } : undefined}
    >
      {mobile && (
        <button
          className="handle"
          aria-label={snap === 'full' ? msg.collapsePanel : msg.expandPanel}
          onPointerDown={(e: PointerEvent) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { y: e.clientY, height: sheetHeight(snap), moved: false };
          }}
          onPointerMove={(e: PointerEvent) => {
            const current = drag.current;
            if (!current) return;
            const delta = current.y - e.clientY;
            if (Math.abs(delta) > 4) current.moved = true;
            if (current.moved) setDragHeight(Math.max(120, Math.min(innerHeight - 24, current.height + delta)));
          }}
          onPointerUp={() => {
            if (drag.current && !drag.current.moved) onSnap(SNAPS[(SNAPS.indexOf(snap) + 1) % SNAPS.length]);
            end();
          }}
          onPointerCancel={end}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSnap(SNAPS[(SNAPS.indexOf(snap) + 1) % SNAPS.length]);
            }
          }}
        >
          <span />
        </button>
      )}
      <div className="sidebar-body">{children}</div>
    </aside>
  );
}

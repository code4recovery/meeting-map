import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ban, ChevronLeft, Heart, ListFilter, LoaderCircle, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { fetchMeetings, fetchTypes, isPlaceSearch, lookUpIpLocation, searchPlaces, type Day, type Meeting, type Place, type Program } from './api';
import { MeetingDetail } from './components/MeetingDetail';
import { MeetingList } from './components/MeetingList';
import { MeetingMap, type MapHandle, type View } from './components/MeetingMap';
import { TypePanel } from './components/TypePanel';
import { useDebounced, useMediaQuery, useNow, usePersistentState } from './lib/hooks';
import {
  cleanText, DAYS, filterMeetings, hasPin, inView, placeBbox, placeKey, snapBbox, toggleAttendance, toGeoJson, toSections, typeNameMap, type Attendance,
} from './lib/meetings';

/** Wider than this covers several states: too many meetings to be a useful list. */
const MIN_ZOOM = 7;
const START: Pick<View, 'center' | 'zoom'> = { center: [-96, 39], zoom: 3.4 };
const NO_MEETINGS: Meeting[] = [];
const NO_TYPES = new Map<string, string>();

/** An IP address only places someone within a metro area, so show about that much. */
const IP_ZOOM = 10;
/** Arriving later than this would be a surprise jump rather than a starting point. */
const IP_TIMEOUT = 4000;

const ATTENDANCE = [['in_person', 'In person'], ['online', 'Online']] as const;

type Snap = 'peek' | 'half' | 'full';
const SNAPS: Snap[] = ['peek', 'half', 'full'];
const sheetHeight = (snap: Snap) => ({ peek: 150, half: innerHeight * 0.5, full: innerHeight - 24 })[snap];

export function App() {
  // Remembered between visits, on this device only.
  const [program, setProgram] = usePersistentState<Program>('mf.program', 'AA');
  const [typesByProgram, setTypesByProgram] = usePersistentState<Record<Program, string[]>>('mf.types', { AA: [], MA: [] });
  const [excludedByProgram, setExcludedByProgram] = usePersistentState<Record<Program, string[]>>('mf.excluded', { AA: [], MA: [] });
  const [attendance, setAttendance] = usePersistentState<Attendance>('mf.attendance', 'in_person');
  const [favorites, setFavorites] = usePersistentState<Record<number, Meeting>>('mf.favorites', {});
  const [savedView, setSavedView] = usePersistentState<Pick<View, 'center' | 'zoom'> | null>('mf.view', null);

  const [view, setView] = useState<View | null>(null);
  const [day, setDay] = useState<Day>(() => new Date().getDay());
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState(false);
  // The meetings opened one from another, so Back retraces them. The last one is showing.
  const [trail, setTrail] = useState<Meeting[]>([]);
  const selected = trail.at(-1) ?? null;
  const setSelected = (meeting: Meeting | null) => setTrail(meeting ? [meeting] : []);
  const [place, setPlace] = useState<string | null>(null);
  const [hovered, setHovered] = useState<Meeting | null>(null);
  const [showTypes, setShowTypes] = useState(false);
  const [location, setLocation] = useState<[number, number] | null>(null);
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

  const closeEnough = view !== null && view.zoom >= MIN_ZOOM;
  const bbox = closeEnough ? snapBbox(view.bounds, view.zoom) : null;
  const meetingsQuery = useQuery({
    queryKey: ['meetings', program, day, bbox],
    queryFn: ({ signal }) => fetchMeetings(bbox!, program, day, signal),
    enabled: bbox !== null,
    // While the map moves, keep showing what we have; never across programs or days.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === program && previousQuery.queryKey[2] === day ? keepPreviousData(previous) : undefined,
  });
  const typesQuery = useQuery({
    queryKey: ['types', program],
    queryFn: ({ signal }) => fetchTypes(program, signal),
    staleTime: Infinity,
  });
  const typeNames = useMemo(() => (typesQuery.data ? typeNameMap(typesQuery.data) : NO_TYPES), [typesQuery.data]);

  const loaded = closeEnough ? (meetingsQuery.data?.meetings ?? NO_MEETINGS) : NO_MEETINGS;
  const text = useDeferredValue(query);
  const base = useMemo(
    () => filterMeetings(view ? loaded.filter((m) => inView(m, view.bounds)) : loaded, { attendance, types, excluded, query: text }, typeNames),
    [loaded, view, attendance, types, excluded, text, typeNames],
  );
  const favoriteList = useMemo(() => Object.values(favorites), [favorites]);
  const pool = saved ? favoriteList : base;
  const visible = useMemo(() => (place ? pool.filter((m) => hasPin(m) && placeKey(m) === place) : pool), [pool, place]);
  const sections = useMemo(() => toSections(visible, saved ? 'any' : day, now), [visible, saved, day, now]);
  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of base) for (const t of new Set(m.types)) counts.set(t, (counts.get(t) ?? 0) + 1);
    return counts;
  }, [base]);
  // All loaded matches, not just those in view, so pins are already there when the map is dragged.
  // Someone looking for online meetings has no use for where the hybrid ones are held.
  const showPins = saved || attendance !== 'online';
  const geojson = useMemo(
    () => toGeoJson(!showPins ? NO_MEETINGS : saved ? favoriteList : filterMeetings(loaded, { attendance, types, excluded, query: text }, typeNames)),
    [showPins, saved, favoriteList, loaded, attendance, types, excluded, text, typeNames],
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
  const [initialView] = useState(() => (savedView && savedView.zoom >= MIN_ZOOM ? savedView : START));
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
      .catch(() => {}); // Optional: the visitor can still search or use Near me.
    return () => abort.abort();
  }, [initialView]);

  /* ---------- Place search ---------- */

  const placeText = useDebounced(query.trim(), 300);
  const placesQuery = useQuery({
    queryKey: ['places', placeText],
    queryFn: ({ signal }) => searchPlaces(placeText, closeEnough ? view.center : null, signal),
    enabled: !saved && isPlaceSearch(placeText),
  });
  const places = !saved && isPlaceSearch(query) ? (placesQuery.data ?? []) : [];

  /* ---------- Actions ---------- */

  const coveredHeight = mobile ? Math.min(sheetHeight(snap), innerHeight / 2) : 0;

  function select(meeting: Meeting) {
    setSelected(meeting);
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

  function goTo(target: Place) {
    setQuery('');
    clearPanels();
    map.current?.showPlace(target);
    if (mobile) setSnap('half');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  function clearPanels() {
    setSelected(null);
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

  /** Near me is a toggle: the second press takes the dot off the map and forgets the position. */
  function toggleNearMe() {
    if (locating === 'busy') return;
    if (location) {
      setLocation(null);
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
        setLocation(at);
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
  const loading = !saved && meetingsQuery.isFetching;
  const today = now.getDay();

  return (
    <div className="app">
      <MeetingMap
        ref={map}
        initial={initialView}
        data={geojson}
        active={active}
        me={location}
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
                  if (base.length === 0 && places[0]) goTo(places[0]);
                }}
              >
                <Search size={17} aria-hidden />
                <input
                  value={query}
                  onChange={(e) => {
                    leaveSaved();
                    setQuery(e.target.value);
                    setPlace(null);
                  }}
                  onFocus={() => mobile && setSnap('full')}
                  placeholder="City, address, meeting"
                  aria-label="Search for a place or a meeting"
                  autoComplete="off"
                  spellCheck={false}
                />
                {query && (
                  <button type="button" className="icon-button" aria-label="Clear search" onClick={() => setQuery('')}>
                    <X size={16} aria-hidden />
                  </button>
                )}
              </form>
              <button
                className={`button near-me${location ? ' on' : ''}`}
                aria-pressed={location !== null}
                aria-busy={locating === 'busy'}
                onClick={toggleNearMe}
              >
                {locating === 'busy'
                  ? <LoaderCircle size={16} className="spinner" aria-hidden />
                  : <LocateFixed size={16} aria-hidden />}
                Near me
              </button>
            </div>
            {locating === 'failed' && (
              <p className="notice" role="alert">
                Your location isn’t available. Allow location access in your browser, or search for your city.
              </p>
            )}
            <div className="days" role="group" aria-label="Day">
              {DAYS.map((_, i) => (today + i) % 7).map((d) => (
                <button key={d} aria-pressed={!saved && d === day} aria-label={DAYS[d]} onClick={() => { leaveSaved(); setDay(d); }}>
                  {d === today ? 'Today' : DAYS[d].slice(0, 3)}
                </button>
              ))}
              <button aria-pressed={!saved && day === 'any'} onClick={() => { leaveSaved(); setDay('any'); }}>Any</button>
            </div>
            <div className="filters">
              {ATTENDANCE.map(([id, label]) => {
                const on = !saved && (attendance === id || attendance === 'all');
                return (
                  <button
                    key={id}
                    className={`button compact wide${on ? ' on' : ''}`}
                    aria-pressed={on}
                    onClick={() => { leaveSaved(); setAttendance(toggleAttendance(attendance, id, on)); }}
                  >
                    {label}
                  </button>
                );
              })}
              {(saved || favoriteList.length > 0) && (
                <button
                  className={`button compact${saved ? ' on' : ''}`}
                  aria-pressed={saved}
                  aria-label={`Saved meetings, ${favoriteList.length}`}
                  title="Saved meetings"
                  onClick={() => (saved ? leaveSaved() : showSaved())}
                >
                  <Heart size={18} fill={saved ? 'currentColor' : 'none'} aria-hidden /> {favoriteList.length}
                </button>
              )}
              <button
                className={`button compact${typeFilterCount && !saved ? ' on' : ''}`}
                aria-label={typeFilterCount ? `Meeting types, ${typeFilterCount} chosen` : 'Meeting types'}
                title="Meeting types"
                onClick={() => { leaveSaved(); setShowTypes(true); if (mobile) setSnap('full'); }}
              >
                <ListFilter size={18} aria-hidden /> {typeFilterCount > 0 && typeFilterCount}
              </button>
            </div>
            {!saved && (typeFilterCount > 0 || program === 'MA') && (
              <div className="chips">
                {program === 'MA' && (
                  <button onClick={() => setProgram('AA')} aria-label="Remove filter Marijuana Anonymous">
                    Marijuana Anonymous <X size={13} aria-hidden />
                  </button>
                )}
                {types.map((t) => (
                  <button
                    key={t}
                    aria-label={`Remove filter ${typeNames.get(t) ?? t}`}
                    onClick={() => setTypeFilters(types.filter((x) => x !== t), excluded)}
                  >
                    {typeNames.get(t) ?? t} <X size={13} aria-hidden />
                  </button>
                ))}
                {excluded.map((t) => (
                  <button
                    key={t}
                    className="excluded"
                    aria-label={`Stop excluding ${typeNames.get(t) ?? t}`}
                    onClick={() => setTypeFilters(types, excluded.filter((x) => x !== t))}
                  >
                    <Ban size={14} aria-hidden /> {typeNames.get(t) ?? t} <X size={13} aria-hidden />
                  </button>
                ))}
              </div>
            )}
          </div>

          {places.length > 0 && (
            <ul className="places" aria-label="Places">
              {places.map((p) => (
                <li key={p.id}>
                  <button onClick={() => goTo(p)}>
                    <MapPin size={16} aria-hidden />
                    <span><strong>{p.name}</strong><small>{p.detail}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {place ? (
            <div className="summary">
              <button className="button back" onClick={() => setPlace(null)}><ChevronLeft size={18} aria-hidden /> All meetings</button>
              <strong>{cleanText(visible[0]?.location) || visible[0]?.formatted_address}</strong>
            </div>
          ) : (
            !saved && closeEnough && meetingsQuery.data && (
              <p className="summary" role="status">
                {visible.length.toLocaleString()} {visible.length === 1 ? 'meeting' : 'meetings'} in this area
                {meetingsQuery.data.truncated && '. Zoom in to see them all.'}
              </p>
            )
          )}
          <div className={`progress${loading ? ' on' : ''}`} aria-hidden />

          {visible.length > 0 ? (
            <MeetingList
              sections={sections}
              typeNames={typeNames}
              selectedId={selected?.id ?? null}
              isFavorite={(id) => id in favorites}
              onToggleFavorite={toggleFavorite}
              onSelect={select}
              onHover={mobile ? () => {} : setHovered}
              from={location}
              now={now}
              resetKey={[saved, day, place, text, attendance, types, excluded.join('-'), program, ...(saved || !view ? [] : [view.center, view.zoom, loaded.length])].join('|')}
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
            resultCount={base.length}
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
            onBack={() => setTrail(trail.slice(0, -1))}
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
          <h2>No saved meetings</h2>
          <p>Tap the heart on any meeting to keep it here. Saved meetings stay on this device.</p>
        </>
      );
    }
    if (!closeEnough) {
      return (
        <>
          <MapPin size={26} aria-hidden />
          <h2>Where are you looking?</h2>
          <p>Search for a city or address, choose Near me, or zoom in on the map.</p>
        </>
      );
    }
    if (meetingsQuery.isError) {
      return (
        <>
          <h2>Meetings couldn’t be loaded</h2>
          <p>The meeting service didn’t respond. Check your connection and try again.</p>
          <button className="button" onClick={() => meetingsQuery.refetch()}>Try again</button>
        </>
      );
    }
    if (loading) return <p>Loading meetings…</p>;
    return (
      <>
        <h2>No meetings match</h2>
        <p>Try another day, a wider area, or fewer filters.</p>
        {(typeFilterCount > 0 || query || attendance !== 'all') && (
          <button
            className="button"
            onClick={() => {
              setTypeFilters([], []);
              setAttendance('all');
              setQuery('');
            }}
          >
            Clear filters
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
      style={mobile ? { height: dragHeight ?? sheetHeight(snap) } : undefined}
    >
      {mobile && (
        <button
          className="handle"
          aria-label={snap === 'full' ? 'Collapse panel' : 'Expand panel'}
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

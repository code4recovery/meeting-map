import {
  AttributionControl,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { FeatureCollection, Point } from 'geojson';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import type { Bbox, PlacePosition } from '../api';
import { msg } from '../lib/i18n';

setWorkerUrl(workerUrl);

const credit = (name: string, url: string) => `<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`;
/** Each of these is required. OpenFreeMap, which serves the tiles, makes its own credit optional: it's in the README. */
const CREDITS = `© ${[
  credit('OpenStreetMap', 'https://www.openstreetmap.org/copyright'),
  credit('OpenMapTiles', 'https://openmaptiles.org/'),
  credit('Stadia Maps', 'https://stadiamaps.com/attribution/'),
].join(' · ')}`;
/** The shortest OpenStreetMap's attribution guidelines allow before collapsing the credits by itself. */
const CREDITS_MS = 5000;

export interface View {
  center: [lng: number, lat: number];
  zoom: number;
  bounds: Bbox;
}

export interface MapHandle {
  showPlace(position: PlacePosition): void;
  /** Moves only if the point is out of sight, unless zooming in was asked for. */
  showPoint(center: [number, number], zoomIn?: boolean): void;
  fit(points: [number, number][]): void;
  /** Starts somewhere else, without animating. */
  jumpTo(center: [number, number], zoom: number): void;
  /** Returns to an earlier view exactly. */
  restore(view: Pick<View, 'center' | 'zoom'>): void;
  showMe(center: [number, number]): void;
}

/** The meeting that's open or pointed at. */
export interface ActiveMarker {
  at: [lng: number, lat: number];
  approximate: boolean;
}

interface Props {
  ref: Ref<MapHandle>;
  initial: Pick<View, 'center' | 'zoom'> | { area: Bbox; minZoom: number };
  data: FeatureCollection<Point>;
  active: ActiveMarker | null;
  /** The visitor's own position, once they've shared it. */
  me: [number, number] | null;
  dark: boolean;
  /** Pixels at the bottom of the map hidden by the mobile sheet. */
  coveredHeight: number;
  onView(view: View): void;
  onPick(key: string): void;
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

const LIGHT = {
  land: '#f7f5f0', water: '#a9d8f2', casing: '#dcdad5', motorway: '#fbdc8c', road: '#ffffff',
  // The light basemap is already right for everything else.
  rest: null,
};
const DARK = {
  land: '#26272b', water: '#16334a', casing: '#1d1e21', motorway: '#6b5c38', road: '#45474e',
  rest: { green: '#26382d', area: '#2c2d32', building: '#33353b', border: '#70727c', text: '#d5d6dc', halo: '#1d1e21' },
};

function recolor(layer: StyleSpecification['layers'][number], colors: typeof LIGHT | typeof DARK) {
  const { id, type } = layer;
  const paint = (layer.paint ?? {}) as Record<string, unknown>;
  const { rest } = colors;
  if (type === 'background') paint['background-color'] = colors.land;
  else if (id === 'water') paint['fill-color'] = colors.water;
  else if (type === 'line' && /^waterway/.test(id)) paint['line-color'] = colors.water;
  else if (type === 'line' && /_casing$/.test(id)) paint['line-color'] = colors.casing;
  else if (type === 'line' && /motorway/.test(id)) paint['line-color'] = colors.motorway;
  else if (type === 'line' && /trunk|secondary|_link/.test(id)) paint['line-color'] = colors.road;
  else if (rest && type === 'line') paint['line-color'] = /^boundary/.test(id) ? rest.border : colors.road;
  else if (rest && type === 'fill') {
    paint['fill-color'] = /park|wood|grass|wetland|pitch|cemetery/.test(id) ? rest.green : id === 'building' ? rest.building : rest.area;
    delete paint['fill-outline-color'];
    delete paint['fill-pattern'];
  } else if (rest && type === 'symbol' && !/shield/.test(id)) {
    paint['text-color'] = rest.text;
    paint['text-halo-color'] = rest.halo;
  }
  layer.paint = paint as never;
}

/** A quieter basemap: no shops or restaurants competing with the meeting pins. */
async function loadStyle(dark: boolean, signal: AbortSignal): Promise<StyleSpecification> {
  const response = await fetch(`https://tiles.openfreemap.org/styles/liberty`, { signal });
  if (!response.ok) throw new Error(`Map style failed (${response.status})`);
  const style: StyleSpecification = await response.json();
  // CREDITS covers the tiles, in fewer words than they ask for by default.
  for (const source of Object.values(style.sources)) if (source.type === 'vector') source.attribution = '';
  style.layers = style.layers.filter(
    ({ id }) => !/^poi_r|^building-3d|one_way_arrow|rail_hatching|^road_area_pattern|^natural_earth/.test(id),
  );
  for (const layer of style.layers) recolor(layer, dark ? DARK : LIGHT);
  return style;
}

/** A marker for roughly where online meetings are based: see-through, and covering more ground as the map zooms in. */
const APPROXIMATE: ExpressionSpecification = ['==', ['get', 'pinned'], 0];
const sized = (pin: number | ExpressionSpecification, approximate: [far: number, near: number]): ExpressionSpecification => [
  'interpolate', ['linear'], ['zoom'],
  10, ['case', APPROXIMATE, approximate[0], pin],
  15, ['case', APPROXIMATE, approximate[1], pin],
];

function addMeetingLayers(map: MapLibre, dark: boolean) {
  const pin = dark ? '#8b8fff' : '#4a4fd6';
  const ink = dark ? '#16161a' : '#ffffff';
  map.addSource('meetings', {
    type: 'geojson',
    data: EMPTY,
    cluster: true,
    clusterRadius: 46,
    clusterMaxZoom: 14,
    clusterProperties: { total: ['+', ['get', 'count']], pinned: ['+', ['get', 'pinned']] },
  });
  map.addSource('active', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'meetings',
    type: 'circle',
    source: 'meetings',
    paint: {
      'circle-color': ['case', APPROXIMATE, dark ? '#34365c' : '#dfe0fa', pin],
      // Solid enough to read a number over place names, then clearer once there's more of the map under it.
      'circle-opacity': sized(1, [0.95, 0.5]),
      'circle-stroke-color': ['case', APPROXIMATE, pin, ink],
      'circle-stroke-width': 2,
      'circle-radius': sized(
        [
          'case',
          ['has', 'total'],
          ['interpolate', ['linear'], ['get', 'total'], 2, 14, 50, 19, 500, 27, 3000, 36],
          ['>', ['get', 'count'], 1],
          11,
          8,
        ],
        [15, 34],
      ),
    },
  });
  map.addLayer({
    id: 'meeting-counts',
    type: 'symbol',
    source: 'meetings',
    filter: ['any', ['has', 'total'], ['>', ['get', 'count'], 1]],
    layout: {
      'text-field': ['to-string', ['coalesce', ['get', 'total'], ['get', 'count']]],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: { 'text-color': ['case', APPROXIMATE, dark ? '#d5d6dc' : '#33379f', ink] },
  });
  map.addLayer({
    id: 'active',
    type: 'circle',
    source: 'active',
    paint: {
      'circle-color': '#f0476c',
      'circle-opacity': ['case', APPROXIMATE, 0.3, 1],
      'circle-radius': sized(11, [16, 35]),
      'circle-stroke-color': ['case', APPROXIMATE, '#f0476c', '#ffffff'],
      'circle-stroke-width': 3,
    },
  });
}

export function MeetingMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  const { data, active, me, dark, coveredHeight } = props;

  useEffect(() => {
    const { initial, coveredHeight } = latest.current;
    const map = new MapLibre({
      container: container.current!,
      ...('area' in initial
        ? {
            bounds: [initial.area[1], initial.area[0], initial.area[3], initial.area[2]] as [number, number, number, number],
            fitBoundsOptions: { padding: { top: 0, left: 0, right: 0, bottom: coveredHeight } },
          }
        : initial),
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      minZoom: 2,
      locale: {
        'NavigationControl.ZoomIn': msg.zoomIn,
        'NavigationControl.ZoomOut': msg.zoomOut,
        'AttributionControl.ToggleAttribution': msg.mapCredits,
        'Map.Title': msg.map,
      },
    });
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    // An area from a bigger screen may only fit here zoomed out too far to list meetings.
    if ('area' in initial && map.getZoom() < initial.minZoom) {
      const [south, west, north, east] = initial.area;
      map.easeTo({ center: [(west + east) / 2, (south + north) / 2], zoom: initial.minZoom, offset: [0, -coveredHeight / 2], duration: 0 });
    }
    map.addControl(new AttributionControl({ compact: true, customAttribution: CREDITS }), 'bottom-right');
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    // They shrink to a button that opens them again, as they also do when the map is dragged.
    let creditsTimer: ReturnType<typeof setTimeout> | undefined;
    map.once('load', () => {
      creditsTimer = setTimeout(
        () => map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'),
        CREDITS_MS,
      );
    });

    const report = () => reportView(map, latest.current);
    report();
    map.on('moveend', report);
    map.on('resize', report);

    map.on('click', 'meetings', async (e) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;
      if (feature.properties.cluster) {
        const source = map.getSource<GeoJSONSource>('meetings')!;
        const zoom = await source.getClusterExpansionZoom(feature.properties.cluster_id);
        map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: zoom + 0.3 });
      } else {
        latest.current.onPick(feature.properties.key);
      }
    });
    map.on('mouseenter', 'meetings', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'meetings', () => (map.getCanvas().style.cursor = ''));
    return () => {
      clearTimeout(creditsTimer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    loadStyle(dark, abort.signal)
      .then((style) => {
        const map = mapRef.current;
        if (!map || abort.signal.aborted) return;
        map.once('style.load', () => {
          addMeetingLayers(map, dark);
          draw(map, latest.current.data, latest.current.active);
        });
        map.setStyle(style, { diff: false });
      })
      .catch((error) => {
        if (!abort.signal.aborted) console.error(error);
      });
    return () => abort.abort();
  }, [dark]);

  useEffect(() => {
    if (mapRef.current) draw(mapRef.current, data, active);
  }, [data, active]);

  useEffect(() => {
    if (!mapRef.current || !me) return;
    const element = document.createElement('div');
    element.className = 'me-dot';
    element.setAttribute('aria-label', msg.yourLocation);
    const marker = new Marker({ element }).setLngLat(me).addTo(mapRef.current);
    return () => void marker.remove();
  }, [me]);

  // Moving the sheet changes how much of the map can be seen.
  useEffect(() => {
    if (mapRef.current) reportView(mapRef.current, latest.current);
  }, [coveredHeight]);

  useImperativeHandle(props.ref, () => {
    // Keep the target in the part of the map the mobile sheet leaves visible.
    const offset = (): [number, number] => [0, -latest.current.coveredHeight / 2];
    return {
      showPlace({ center, bounds }) {
        const map = mapRef.current;
        if (!map) return;
        // Small places (an address, a village) still need some surroundings.
        const zoom = bounds ? map.cameraForBounds(bounds, { maxZoom: 13 })?.zoom : 13;
        map.flyTo({ center, zoom: Math.max(zoom ?? 12, 9), offset: offset(), maxDuration: 1800 });
      },
      showPoint(center, zoomIn = false) {
        const map = mapRef.current;
        if (!map) return;
        const { x, y } = map.project(center);
        const { clientWidth, clientHeight } = map.getContainer();
        const visible = x > 0 && x < clientWidth && y > 0 && y < clientHeight - latest.current.coveredHeight;
        if (visible && !zoomIn) return;
        map.easeTo({ center, zoom: zoomIn ? Math.max(map.getZoom(), 15) : map.getZoom(), offset: offset() });
      },
      fit(points) {
        const map = mapRef.current;
        if (!map || !points.length) return;
        const lngs = points.map((p) => p[0]);
        const lats = points.map((p) => p[1]);
        map.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], {
          padding: { top: 60, left: 60, right: 60, bottom: 60 + latest.current.coveredHeight },
          maxZoom: 13,
          maxDuration: 1800,
        });
      },
      jumpTo: (center, zoom) => void mapRef.current?.easeTo({ center, zoom, offset: offset(), duration: 0 }),
      restore: ({ center, zoom }) => void mapRef.current?.jumpTo({ center, zoom }),
      showMe: (center) => void mapRef.current?.flyTo({ center, zoom: 12, offset: offset(), maxDuration: 1800 }),
    };
  }, []);

  return <div ref={container} className="map" role="region" aria-label={msg.map} />;
}

function reportView(map: MapLibre, { onView, coveredHeight }: Props) {
  const { clientWidth, clientHeight } = map.getContainer();
  const topLeft = map.unproject([0, 0]);
  const bottomRight = map.unproject([clientWidth, clientHeight - coveredHeight]);
  const { lng, lat } = map.getCenter();
  onView({ center: [lng, lat], zoom: map.getZoom(), bounds: [bottomRight.lat, topLeft.lng, topLeft.lat, bottomRight.lng] });
}

function draw(map: MapLibre, data: FeatureCollection, active: ActiveMarker | null) {
  map.getSource<GeoJSONSource>('meetings')?.setData(data);
  map.getSource<GeoJSONSource>('active')?.setData(
    active ? { type: 'Feature', geometry: { type: 'Point', coordinates: active.at }, properties: { pinned: active.approximate ? 0 : 1 } } : EMPTY,
  );
}

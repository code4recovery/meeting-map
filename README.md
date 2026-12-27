# Meeting Finder

Find recovery meetings on a map. Data comes from the [C4R Aggregator](https://aggregator.pjbuilds.dev).

```bash
npm install
npm run dev     # http://localhost:5173
npm test
npm run build   # static site in dist/
```

There is no backend. `dist/` can be hosted anywhere static.

## Contributing

Branch from `main` and open a pull request. CI runs the tests, type-check and build.

The site is hosted on Cloudflare Pages, which builds `main` and every pull request with `npm run build` and serves `dist`.
`meeting-map.pages.dev` redirects to the main address, from a script in `index.html`.

## How it works

- `src/api.ts`: aggregator and place-search clients. Set `VITE_API_URL` to use another aggregator.
- `src/lib/meetings.ts`: filtering, sorting, time zones and meeting types. No React, covered by tests.
- `src/lib/i18n.ts`: all interface text in English, Spanish and French, plus meeting type names. The type checker
  flags missing translations, except for type names, which fall back to English.
- `src/components/MeetingMap.tsx`: MapLibre map and its light and dark colors. Pins are exact places; larger see-through
  circles are roughly where online meetings are based, even when they list a street address.
- `src/lib/links.ts` and `src/lib/trail.ts`: each meeting's own address, the list's address, and the browser's Back button.
- `src/components/Welcome.tsx`: explains the test to first-time visitors and asks one question. Not security: the
  answer is in the code, and the data is public.
- `src/App.tsx`: state and layout.

Only AA meetings are shown, though the aggregator has other programs' too.

Meetings load for the visible area, snapped to a grid so small pans reuse the cache. Types, attendance,
map position and saved meetings are kept in `localStorage`, on the device only.

The address always describes the list: the map area, day, search and filters. Opening a shared one uses those instead of
what's in `localStorage`, and doesn't replace the visitor's own filters unless they change them.

## Outside services

- Map tiles: [OpenFreeMap](https://openfreemap.org), no key.
- Place search: [Stadia Maps](https://stadiamaps.com). It receives what people type in the search box, and
  suggests only cities, addresses and postal codes, never businesses. There is no key:
  each address the site is served from must be listed under the account's authentication settings. Localhost works
  without an account. Each search costs about 30 credits.
- Starting point: [GeoJS](https://www.geojs.io) looks up a first-time visitor's IP address to center the map. Returning
  visitors start where they left off, with no lookup.

## API requests that would help

- `GET /meetings?ids=1,2,3`, to refresh saved meetings (today they refresh only when their area is viewed).
- `entity`, `entity_url`, `entity_email` and `entity_phone` on each meeting, to credit the intergroup, district or area
  that lists it. The meeting page shows them once they're sent.
- Curated names for auto-discovered types. Codes like `TPC` and `PRMS` are hidden for now.
- Text search (`q=`), to find a meeting by name anywhere. Pressing Enter covers 100 km by loading every meeting there.

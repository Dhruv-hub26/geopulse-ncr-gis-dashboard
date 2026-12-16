# GeoPulse NCR

GeoPulse NCR is a full-stack geospatial intelligence and urban emergency-response workstation for Delhi-NCR. It combines a React 19 and TypeScript client with Leaflet mapping, a Redux Toolkit store, and an Express API backed by PostgreSQL/PostGIS when configured.

## Overview

- **Glass workstation UI:** Full-bleed map canvas with floating frosted-glass command bar, spatial operations sidebar, basemap/projection controls, and a collapsible Response Activity drawer.
- **Layered map:** React-Leaflet supports dark tactical OSM styling, OSM streets, and Esri World Imagery. Risk-zone GeoJSON polygons, dispatch-corridor polylines, and clustered incident/unit markers are independently toggleable.
- **Spatial analytics:** Radius search from 1 km to 15 km draws a Turf.js circle and queries nearby records. Optional viewport filtering sends map bounds as a BBOX query. The sidebar analytics update with filtered results.
- **Dispatch workflow:** Zoom to the Delhi-NCR area of interest, search locations with Nominatim, inspect reverse-geocoded addresses and coordinates on map click, and request OSRM routes to the nearest response unit.
- **Coordinate and record tools:** Cursor telemetry displays EPSG:4326 WGS84 or EPSG:3857 Web Mercator coordinates using `proj4`. A native metric scale bar, GeoJSON file upload, map-to-table selection, sorting, filtering, and pagination support field workflows.
- **Operational summary:** Filter-aware incident and available-unit KPIs, response-time metrics, and a severity chart are shown alongside the map.

## Architecture

```text
src/
  App.tsx                    Workstation UI and dashboard interactions
  components/MapCanvas.tsx   Leaflet layers, controls, and map interactions
  services/api.ts            Axios API client
  store/
    incidentsSlice.ts        Incident queries, filters, and pagination
    mapSlice.ts              Map state and visible layers
    store.ts                 Redux Toolkit store
  styles.css                 Workstation styling
  main.tsx                   React entry point
api/
  index.js                   Vercel Express function entry
  [...path].js               Vercel API catch-all
server/
  app.js                     Express REST API and spatial queries
  db.js                      PostgreSQL connection configuration
  index.js                   Local API server
  schema.sql                 PostGIS schema, indexes, and seed records
  app.test.js                API tests
shared/
  demo-data.js               Shared seeded demo dataset
  demo-data.d.ts              Demo-data type declarations
```

The client uses React, TypeScript, Vite, Tailwind CSS tooling, Redux Toolkit, Axios, Recharts, Lucide React, Turf.js, and proj4. The map is powered by Leaflet, React-Leaflet, and `react-leaflet-cluster`. The backend uses Node.js, Express, `pg`, and PostgreSQL/PostGIS.

### Spatial API and PostGIS

| Method and route | Purpose |
| --- | --- |
| `GET /api/health` | Reports API status and `postgis` or `demo` mode |
| `GET /api/incidents` | Filters and paginates records; accepts `category`, `severity`, `search`, `kind`, `page`, `limit`, and optional `minLng`, `minLat`, `maxLng`, `maxLat` |
| `GET /api/spatial/proximity` | Finds nearby records using `lat`, `lng`, `radiusKm` (1-15), `page`, and `limit`; returns nearest records first |

PostGIS queries use `ST_MakeEnvelope` with `ST_Intersects` for viewport bounds, `ST_DWithin` for radius membership, `ST_Distance` for proximity ordering, and `ST_AsGeoJSON` to serialize point geometry. `server/schema.sql` enables PostGIS and creates a GiST index on the geometry column.

When `DATABASE_URL` is unset, the Express API uses the shared seeded dataset and performs the same category, severity, BBOX, pagination, and radius filtering in memory. The browser also has a local demo-data fallback if the API is unreachable. This lets local and Vercel deployments run without a database; `/api/health` reports the active mode.

## Local setup

**Requirements:** Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

The Vite client runs at `http://localhost:5173` and proxies `/api` requests to the Express server at `http://localhost:3001`. Without `DATABASE_URL`, the server starts in demo mode.

To connect a local PostGIS database, create a database with PostGIS available, then set the connection string and apply the schema:

```bash
export DATABASE_URL="postgresql://user:password@localhost:5432/geopulse"
psql "$DATABASE_URL" -f server/schema.sql
npm run dev
```

For a local PostgreSQL connection that does not use SSL, set `PGSSLMODE=disable`. In hosted production environments, SSL is enabled by default. You can also start only the frontend with `npm run dev:client`; it remains usable through its browser-side demo fallback.

## Build and tests

```bash
npm run build
npm test
```

`npm run build` runs ESLint, TypeScript project builds, and the Vite production build. `npm run preview` serves the production build locally.

## Vercel deployment

The repository includes `vercel.json` for the Vite build (`dist`) and serverless API files under `api/`. Deploy the project with the standard Vite build configuration. Add `DATABASE_URL` to the Vercel project's environment variables to use PostGIS; leave it unset to run the API in demo mode. Ensure a hosted database is reachable from the deployed function.

## External services

Basemap tiles use OpenStreetMap and Esri. Forward/reverse geocoding uses public Nominatim, and route requests use the public OSRM demo service. These shared services have usage policies and are intended for evaluation; production deployments should use appropriately managed providers and observe their service terms.
# geopulse-ncr-gis-dashboard

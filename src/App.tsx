import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import {
  Activity, AlertTriangle, ArrowDownWideNarrow, ArrowUpRight, BarChart3, Check,
  ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Crosshair, Database,
  FileUp, Flame, Layers3, LocateFixed, MapPin, Menu, MousePointer2, Radio,
  Search, ShieldAlert, Siren, SlidersHorizontal, UploadCloud, X,
} from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import proj4 from 'proj4'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { useAppDispatch, useAppSelector } from './store/hooks'
import {
  loadIncidents, loadNearby, setCategory, setPage, setSearch, setSeverity,
} from './store/incidentsSlice'
import {
  setBaseLayer, setLayerVisibility, setProjection, setProximity, setSearchAsMove, setSelectedId,
} from './store/mapSlice'
import type { BaseLayerId, LayerId, SpatialBounds } from './types'

const MapCanvas = lazy(() => import('./components/MapCanvas'))
const pageSize = 10
const categories = ['All', 'Medical', 'Fire', 'Traffic', 'Power Grid']
const severities = ['All', 'Critical', 'High', 'Moderate', 'Low', 'Available']
const layerTitles: Record<LayerId, string> = { zones: 'Risk zones', corridors: 'Response corridors', incidents: 'Incident & unit clusters' }
const layerSummaries: Record<LayerId, string> = { zones: 'Flood / congestion', corridors: 'Active dispatch routes', incidents: 'Live response points' }

interface SearchResult {
  display_name: string
  lat: string
  lon: string
  type: string
}

function formatTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' }).format(date)
}

function severityClass(value: string) {
  return `severity severity-${value.toLowerCase().replaceAll(' ', '-')}`
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isGeometry(value: unknown): value is Geometry {
  if (!isObject(value) || typeof value.type !== 'string') return false
  if (value.type === 'GeometryCollection') {
    return Array.isArray(value.geometries) && value.geometries.every(isGeometry)
  }
  return ['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(value.type) &&
    Array.isArray(value.coordinates)
}

function isFeature(value: unknown): value is Feature {
  return isObject(value) && value.type === 'Feature' && isGeometry(value.geometry)
}

function isFeatureCollection(value: unknown): value is FeatureCollection {
  return isObject(value) && value.type === 'FeatureCollection' &&
    Array.isArray(value.features) && value.features.every(isFeature)
}

export default function App() {
  const dispatch = useAppDispatch()
  const incidents = useAppSelector((state) => state.incidents)
  const mapState = useAppSelector((state) => state.map)
  const [placeQuery, setPlaceQuery] = useState('')
  const [suggestions, setSuggestions] = useState<SearchResult[]>([])
  const [searchingPlace, setSearchingPlace] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [route, setRoute] = useState<{ coordinates: [number, number][]; distanceKm: number; durationMinutes: number } | null>(null)
  const [customGeoJSON, setCustomGeoJSON] = useState<FeatureCollection | null>(null)
  const [customName, setCustomName] = useState('')
  const [tableOpen, setTableOpen] = useState(true)
  const [sortKey, setSortKey] = useState<'reportedAt' | 'severity' | 'category' | 'distance'>('reportedAt')
  const sortKeyRef = useRef(sortKey)
  sortKeyRef.current = sortKey
  const [sortDescending, setSortDescending] = useState(true)
  const [draggingFile, setDraggingFile] = useState(false)
  const [mobileSidebar, setMobileSidebar] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const activeLoadRequest = useRef<{ abort: () => void } | null>(null)
  const rows = useRef(new Map<string, HTMLTableRowElement>())
  const boundsRef = useRef(mapState.bounds)
  boundsRef.current = mapState.bounds

  useEffect(() => {
    if (mapState.proximity) return
    activeLoadRequest.current?.abort()
    const request = dispatch(loadIncidents({
      category: incidents.category,
      severity: incidents.severity,
      search: incidents.search,
      bbox: mapState.searchAsMove ? boundsRef.current : null,
      page: 1,
      limit: 1000,
    }))
    activeLoadRequest.current = request
    return () => {
      request.abort()
      if (activeLoadRequest.current === request) activeLoadRequest.current = null
    }
  }, [dispatch, incidents.category, incidents.search, incidents.severity, mapState.searchAsMove, mapState.proximity])

  useEffect(() => {
    if (!mapState.proximity) return
    activeLoadRequest.current?.abort()
    const request = dispatch(loadNearby({
      ...mapState.proximity,
      category: incidents.category,
      severity: incidents.severity,
      search: incidents.search,
    }))
    activeLoadRequest.current = request
    return () => {
      request.abort()
      if (activeLoadRequest.current === request) activeLoadRequest.current = null
    }
  }, [dispatch, incidents.category, incidents.search, incidents.severity, mapState.proximity])

  useEffect(() => {
    if (mapState.proximity) return
    const handler = (event: Event) => {
      const box = (event as CustomEvent<SpatialBounds>).detail
      activeLoadRequest.current?.abort()
      activeLoadRequest.current = dispatch(loadIncidents({
        category: incidents.category,
        severity: incidents.severity,
        search: incidents.search,
        bbox: box,
        page: 1,
        limit: 1000,
      }))
    }
    window.addEventListener('geopulse:viewport', handler)
    return () => window.removeEventListener('geopulse:viewport', handler)
  }, [dispatch, incidents.category, incidents.search, incidents.severity, mapState.proximity])

  useEffect(() => {
    if (!placeQuery.trim()) {
      setSuggestions([])
      setSearchingPlace(false)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setSearchingPlace(true)
      try {
        const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(placeQuery)}`, { signal: controller.signal })
        if (!response.ok) throw new Error('Location search is temporarily unavailable.')
        setSuggestions(await response.json() as SearchResult[])
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setSuggestions([])
      } finally {
        if (!controller.signal.aborted) setSearchingPlace(false)
      }
    }, 420)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [placeQuery])

  useEffect(() => {
    if (mapState.proximity) {
      setSortKey('distance')
      setSortDescending(false)
    } else if (sortKeyRef.current === 'distance') {
      setSortKey('reportedAt')
      setSortDescending(true)
    }
  }, [mapState.proximity])
  const sortedRecords = useMemo(() => [...incidents.items].sort((a, b) => {
    let order: number
    if (sortKey === 'distance') order = (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY)
    else if (sortKey === 'reportedAt') order = a.reportedAt.localeCompare(b.reportedAt)
    else if (sortKey === 'severity') {
      const rank: Record<string, number> = { Critical: 5, High: 4, Moderate: 3, Low: 2, Available: 1 }
      order = (rank[a.severity] ?? 0) - (rank[b.severity] ?? 0)
    } else order = a.category.localeCompare(b.category)
    return sortDescending ? -order : order
  }), [incidents.items, sortDescending, sortKey])
  useEffect(() => {
    if (!mapState.selectedId) return
    const sortedIndex = sortedRecords.findIndex((item) => item.id === mapState.selectedId)
    if (sortedIndex >= 0) dispatch(setPage(Math.floor(sortedIndex / pageSize) + 1))
    window.setTimeout(() => rows.current.get(mapState.selectedId!)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 100)
  }, [dispatch, mapState.selectedId, sortedRecords])
  const tableRecords = sortedRecords.slice((incidents.page - 1) * pageSize, incidents.page * pageSize)
  const activeIncidents = incidents.items.filter((item) => item.kind === 'incident')
  const availableUnits = incidents.items.filter((item) => item.kind === 'unit' && item.status === 'Available').length
  const avgResponse = activeIncidents.length
    ? Math.round(activeIncidents.reduce((total, item) => total + item.responseMinutes, 0) / activeIncidents.length)
    : 0
  const severityData = ['Critical', 'High', 'Moderate', 'Low'].map((severity) => ({
    severity: severity === 'Moderate' ? 'Mod.' : severity,
    count: activeIncidents.filter((item) => item.severity === severity).length,
    color: severity === 'Critical' ? '#fa6d78' : severity === 'High' ? '#f5a45f' : severity === 'Moderate' ? '#e5c365' : '#62c99b',
  }))
  const cursorDisplay = useMemo(() => {
    if (!mapState.cursor) return '28.6139° N  ·  77.2090° E'
    if (mapState.projection === 'Web Mercator') {
      const [x, y] = proj4('EPSG:4326', 'EPSG:3857', [mapState.cursor.longitude, mapState.cursor.latitude])
      return `${Math.round(x).toLocaleString()} m  ·  ${Math.round(y).toLocaleString()} m`
    }
    return `${mapState.cursor.latitude.toFixed(4)}° N  ·  ${mapState.cursor.longitude.toFixed(4)}° E`
  }, [mapState.cursor, mapState.projection])

  const handleProximitySearch = useCallback((latitude: number, longitude: number, radiusKm: number) => {
    setStatusMessage(null)
    dispatch(setProximity({ latitude, longitude, radiusKm }))
  }, [dispatch])

  const toggleLayer = (layer: LayerId) => dispatch(setLayerVisibility({ layer, visible: !mapState.layers[layer] }))

  const chooseLocation = (place: SearchResult) => {
    const latitude = Number(place.lat)
    const longitude = Number(place.lon)
    window.dispatchEvent(new CustomEvent('geopulse:flyto', { detail: { latitude, longitude, zoom: 15 } }))
    setPlaceQuery(place.display_name.split(',').slice(0, 2).join(','))
    setSuggestions([])
    dispatch(setProximity(null))
  }

  const parseGeoJSON = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setStatusMessage('GeoJSON upload must be 5 MB or smaller.')
      return
    }
    try {
      const parsed: unknown = JSON.parse(await file.text())
      let collection: FeatureCollection
      if (isFeatureCollection(parsed)) {
        collection = parsed
      } else if (isObject(parsed) && parsed.type === 'Feature' && isFeature(parsed)) {
        collection = { type: 'FeatureCollection', features: [parsed] }
      } else if (isGeometry(parsed)) {
        collection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: parsed }] }
      } else {
        throw new Error('Choose a valid GeoJSON feature or feature collection.')
      }
      setCustomGeoJSON(collection)
      setCustomName(file.name)
      setStatusMessage(null)
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'Unable to read GeoJSON file.')
    }
  }

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) void parseGeoJSON(file)
    event.target.value = ''
  }

  const onDropFile = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDraggingFile(false)
    const file = event.dataTransfer.files[0]
    if (file && (file.name.endsWith('.geojson') || file.name.endsWith('.json'))) void parseGeoJSON(file)
    else setStatusMessage('Drop a .geojson or .json file to add a map layer.')
  }

  const cycleSort = (field: typeof sortKey) => {
    if (sortKey === field) setSortDescending((value) => !value)
    else {
      setSortKey(field)
      setSortDescending(true)
    }
  }

  return (
    <div className={`app-shell ${draggingFile ? 'is-dragging' : ''}`} onDragOver={(event) => {
      event.preventDefault()
      setDraggingFile(true)
    }} onDragLeave={(event) => {
      if (event.currentTarget === event.target) setDraggingFile(false)
    }} onDrop={onDropFile}>
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-icon"><Crosshair size={19} strokeWidth={2.2} /></div>
          <div><strong>GeoPulse <span>NCR</span></strong><small>URBAN RESPONSE INTELLIGENCE</small></div>
        </div>
        <button className="mobile-menu icon-button" aria-label="Toggle dashboard panel" onClick={() => setMobileSidebar(!mobileSidebar)}><Menu size={19} /></button>
        <div className="global-search-wrap">
          <Search size={16} />
          <input value={placeQuery} onChange={(event) => setPlaceQuery(event.target.value)} onKeyDown={(event) => {
            if (event.key === 'Enter' && suggestions[0]) chooseLocation(suggestions[0])
            if (event.key === 'Escape') setSuggestions([])
          }} placeholder="Search a place, address or landmark…" aria-label="Search a location" />
          {searchingPlace && <span className="search-spinner" />}
          {suggestions.length > 0 && (
            <div className="search-suggestions">
              {suggestions.map((place) => (
                <button key={`${place.lat}-${place.lon}`} onClick={() => chooseLocation(place)}>
                  <MapPin size={14} /><span>{place.display_name}</span><ArrowUpRight size={13} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="coordinate-hud"><MousePointer2 size={14} /><div><small>POINTER COORDINATES</small><span className="coord-readout">{cursorDisplay}</span></div></div>
        <div className="telemetry-badge" aria-label="Spatial reference 4326, GIST indexed">
          <Database size={12} /><span>SRID 4326</span><i>•</i><span>GIST INDEXED</span>
        </div>
        <button className="icon-button notification-button" aria-label="Incident notifications"><BellIcon /></button>
      </header>

      <main className="dashboard-body">
        <aside className={`sidebar ${mobileSidebar ? 'sidebar-open' : ''}`}>
          <div className="sidebar-scroll">
            <div className="panel-title-row">
              <div>
                <span className="section-kicker">OPERATIONS</span>
                <div className="panel-title-inline">
                  <h2>SPATIAL OPERATIONS</h2>
                  <button className="zoom-aoi-button" onClick={() => window.dispatchEvent(new CustomEvent('geopulse:flyto', { detail: { latitude: 28.6139, longitude: 77.209, zoom: 11 } }))}>
                    <LocateFixed size={12} /> Zoom to AOI
                  </button>
                </div>
              </div>
              <span className="live-tag"><i /> LIVE</span>
            </div>

            <section className="side-section layer-section">
              <div className="section-heading"><span>MAP LAYERS</span><Layers3 size={15} /></div>
              <div className="layer-list">
                {(Object.keys(layerTitles) as LayerId[]).map((layer) => (
                  <button className={`layer-row ${mapState.layers[layer] ? 'layer-active' : ''}`} key={layer} onClick={() => toggleLayer(layer)}>
                    <span className={`layer-glyph layer-${layer}`}>{layer === 'zones' ? <ShieldAlert size={15} /> : layer === 'corridors' ? <Activity size={15} /> : <MapPin size={15} />}</span>
                    <span className="layer-copy"><b>{layerTitles[layer]}</b><small>{layerSummaries[layer]}</small></span>
                    <span className={`toggle ${mapState.layers[layer] ? 'toggle-on' : ''}`}><i /></span>
                  </button>
                ))}
              </div>
            </section>

            <section className="side-section">
              <div className="section-heading"><span>SPATIAL TOOLS</span><Crosshair size={14} /></div>
              <div className="tool-card">
                <div className="tool-title"><span className="tool-icon"><LocateFixed size={15} /></span><div><b>Radius search</b><small>Find units & incidents nearby</small></div></div>
                <div className="radius-value"><span>SEARCH RADIUS</span><b>{mapState.proximity?.radiusKm ?? 5}<small> km</small></b></div>
                <input className="range-slider" aria-label="Proximity search radius" type="range" min="1" max="15" value={mapState.proximity?.radiusKm ?? 5} onChange={(event) => {
                  const radiusKm = Number(event.target.value)
                  dispatch(setSearchAsMove(false))
                  dispatch(setProximity(mapState.proximity ? { ...mapState.proximity, radiusKm } : { latitude: 28.6139, longitude: 77.209, radiusKm }))
                }} />
                <div className="range-labels"><span>1 km</span><span>15 km</span></div>
                <button className={`secondary-action ${mapState.proximity ? 'action-selected' : ''}`} onClick={() => {
                  if (mapState.proximity) {
                    activeLoadRequest.current?.abort()
                    activeLoadRequest.current = null
                    dispatch(setProximity(null))
                  } else {
                    dispatch(setSearchAsMove(false))
                    dispatch(setProximity({ latitude: 28.6139, longitude: 77.209, radiusKm: 5 }))
                    setStatusMessage('Click anywhere on the map to search within the selected radius.')
                  }
                }}>
                  {mapState.proximity ? <><X size={14} /> Exit radius mode</> : <><Crosshair size={14} /> Click map to search</>}
                </button>
                {mapState.proximity && <p className="tool-hint">Radius mode active · click a location on the map</p>}
              </div>
              <button className={`bbox-toggle ${mapState.searchAsMove ? 'bbox-active' : ''}`} onClick={() => {
                if (!mapState.searchAsMove) dispatch(setProximity(null))
                dispatch(setSearchAsMove(!mapState.searchAsMove))
              }}>
                <span className="bbox-icon"><SlidersHorizontal size={15} /></span>
                <span><b>Search as I move</b><small>Filter by map viewport bounds</small></span>
                <span className={`toggle ${mapState.searchAsMove ? 'toggle-on' : ''}`}><i /></span>
              </button>
              {mapState.searchAsMove && <p className="tool-hint bbox-hint">Viewport search enabled · results update as you pan</p>}
            </section>

            <section className="side-section kpi-section">
              <div className="section-heading"><span>LIVE SNAPSHOT</span><span className="snapshot-time"><Radio size={12} /> JUST NOW</span></div>
              <div className="kpi-grid">
                <div className="kpi-card"><div className="kpi-icon kpi-red"><AlertTriangle size={15} /></div><small>ACTIVE INCIDENTS</small><strong>{activeIncidents.length.toString().padStart(2, '0')}</strong><span>in current view</span></div>
                <div className="kpi-card"><div className="kpi-icon kpi-green"><Siren size={15} /></div><small>AVAILABLE UNITS</small><strong>{availableUnits.toString().padStart(2, '0')}</strong><span>ready to dispatch</span></div>
                <div className="kpi-card kpi-wide"><div className="kpi-icon kpi-blue"><Activity size={15} /></div><small>AVG. RESPONSE TIME</small><strong>{avgResponse}<em> min</em></strong><span>across active calls</span><div className="kpi-trend"><ArrowDownWideNarrow size={12} /> 8% faster</div></div>
              </div>
            </section>

            <section className="side-section chart-section">
              <div className="section-heading"><span>INCIDENT SEVERITY</span><BarChart3 size={15} /></div>
              <div className="severity-chart">
                <ResponsiveContainer width="100%" height={112}>
                  <BarChart data={severityData} margin={{ top: 10, right: 3, left: -26, bottom: 0 }}>
                    <CartesianGrid stroke="#243341" strokeDasharray="3 4" vertical={false} />
                    <XAxis dataKey="severity" axisLine={false} tickLine={false} tick={{ fill: '#8fa0ad', fontSize: 10 }} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#71818f', fontSize: 10 }} />
                    <Tooltip cursor={{ fill: '#ffffff08' }} contentStyle={{ background: '#111d29', border: '1px solid #293847', borderRadius: 8, color: '#edf2f7', fontSize: 12 }} />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>{severityData.map((item) => <Cell key={item.severity} fill={item.color} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="chart-footnote"><span><i className="chart-pulse" /> Filtered results</span><span>{activeIncidents.length} total</span></div>
            </section>

            <section className="side-section upload-section">
              <div className="section-heading"><span>YOUR DATA</span><FileUp size={14} /></div>
              <button className={`upload-card ${customGeoJSON ? 'upload-loaded' : ''}`} onClick={() => fileInput.current?.click()} onDragOver={(event) => event.preventDefault()}>
                {customGeoJSON ? <Check size={18} /> : <UploadCloud size={18} />}
                <b>{customGeoJSON ? customName : 'Add a GeoJSON layer'}</b>
                <small>{customGeoJSON ? `${customGeoJSON.features.length} features · click to replace` : 'Drop a .geojson or .json file here'}</small>
              </button>
              <input ref={fileInput} type="file" accept=".geojson,.json,application/geo+json,application/json" hidden onChange={onFileInput} />
              {customGeoJSON && <button className="remove-layer" onClick={() => { setCustomGeoJSON(null); setCustomName('') }}>Remove uploaded layer <X size={12} /></button>}
            </section>
          </div>
          <div className="sidebar-footer"><span><CircleHelp size={13} /> GeoPulse NCR</span><span>v1.0.0 · Delhi region</span></div>
        </aside>

        <section className="workspace">
          <div className="map-toolbar">
            <div className="map-context"><span className="context-pin"><MapPin size={14} /></span><div><b>Delhi National Capital Region</b><small className="coord-readout">28.6139° N, 77.2090° E <span>·</span> 1,483 km² operational zone</small></div></div>
            <div className="toolbar-right" role="group" aria-label="Map view controls">
              <div className="projection-switch" role="group" aria-label="Coordinate projection display">
                <button className={mapState.projection === 'WGS84' ? 'active' : ''} onClick={() => dispatch(setProjection('WGS84'))}>WGS84</button>
                <button className={mapState.projection === 'Web Mercator' ? 'active' : ''} onClick={() => dispatch(setProjection('Web Mercator'))}>3857</button>
              </div>
              <div className="base-layer-switch" aria-label="Base map">
                {([
                  ['dark', 'Dark'],
                  ['street', 'Street'],
                  ['satellite', 'Satellite'],
                ] as [BaseLayerId, string][]).map(([layer, label]) => (
                  <button key={layer} className={mapState.baseLayer === layer ? 'active' : ''} onClick={() => dispatch(setBaseLayer(layer))}>{label}</button>
                ))}
              </div>
              <button className="icon-button locate-button" title="Return to Delhi overview" onClick={() => window.dispatchEvent(new CustomEvent('geopulse:flyto', { detail: { latitude: 28.6139, longitude: 77.209, zoom: 11 } }))}><LocateFixed size={16} /></button>
            </div>
          </div>
          <div className="map-stage">
            <Suspense fallback={<div className="map-loading"><Crosshair size={22} /><span>Initializing NCR map…</span></div>}>
              <MapCanvas
                records={incidents.items}
                baseLayer={mapState.baseLayer}
                customGeoJSON={customGeoJSON}
                onReverseAddress={() => setStatusMessage(null)}
                onRoute={setRoute}
                onStatus={setStatusMessage}
                onProximityQuery={handleProximitySearch}
              />
            </Suspense>
            {statusMessage && <div className="status-toast"><span className="status-toast-dot" />{statusMessage}<button onClick={() => setStatusMessage(null)} aria-label="Dismiss message"><X size={13} /></button></div>}
            {route && <div className="route-summary"><span className="route-summary-icon"><ArrowUpRight size={15} /></span><div><small>ACTIVE DISPATCH ROUTE</small><b>{route.distanceKm.toFixed(1)} km <span>·</span> {Math.round(route.durationMinutes)} min ETA</b></div><button onClick={() => setRoute(null)} aria-label="Clear route"><X size={14} /></button></div>}
            {draggingFile && <div className="drop-overlay"><UploadCloud size={26} /><b>Drop GeoJSON to add a map layer</b><span>GeoJSON Feature or FeatureCollection · up to 5 MB</span></div>}
            {incidents.error && <div className="map-error"><AlertTriangle size={14} /> {incidents.error} <button onClick={() => dispatch(loadIncidents({ limit: 1000 }))}>Retry</button></div>}
          </div>

          <section className={`data-panel ${tableOpen ? '' : 'data-panel-collapsed'}`}>
            <div className="table-header">
              <div className="table-title"><div className="table-title-icon"><Database size={16} /></div><div><h2>Response activity</h2><small>{incidents.total.toLocaleString()} records <span>·</span> {mapState.searchAsMove ? 'viewport filtered' : mapState.proximity ? `${mapState.proximity.radiusKm} km radius` : 'Delhi NCR'}</small></div></div>
              <div className="table-controls">
                <label className="filter-control"><span>TYPE</span><select value={incidents.category} onChange={(event) => dispatch(setCategory(event.target.value))}>{categories.map((category) => <option key={category}>{category}</option>)}</select><ChevronDown size={12} /></label>
                <label className="filter-control"><span>SEVERITY</span><select value={incidents.severity} onChange={(event) => dispatch(setSeverity(event.target.value))}>{severities.map((severity) => <option key={severity}>{severity}</option>)}</select><ChevronDown size={12} /></label>
                <label className="table-search"><Search size={13} /><input placeholder="Filter records…" value={incidents.search} onChange={(event) => dispatch(setSearch(event.target.value))} /></label>
                <button className="collapse-table icon-button" onClick={() => setTableOpen(!tableOpen)} aria-label={tableOpen ? 'Collapse activity table' : 'Expand activity table'}>{tableOpen ? <ChevronDown size={16} /> : <ChevronLeft size={16} />}</button>
              </div>
            </div>
            {tableOpen && (
              <>
                <div className="table-scroll">
                  <table>
                    <thead><tr>
                      <th><button onClick={() => cycleSort('category')}>RECORD <SortIndicator active={sortKey === 'category'} descending={sortDescending} /></button></th>
                      <th>LOCATION</th>
                      <th><button onClick={() => cycleSort('severity')}>PRIORITY <SortIndicator active={sortKey === 'severity'} descending={sortDescending} /></button></th>
                      <th>STATUS</th>
                      <th><button onClick={() => cycleSort('reportedAt')}>REPORTED <SortIndicator active={sortKey === 'reportedAt'} descending={sortDescending} /></button></th>
                      {mapState.proximity
                        ? <th><button onClick={() => cycleSort('distance')}>DISTANCE <SortIndicator active={sortKey === 'distance'} descending={sortDescending} /></button></th>
                        : <th>RESPONSE</th>}
                      <th><span className="sr-only">Open record</span></th>
                    </tr></thead>
                    <tbody>
                      {tableRecords.map((record) => (
                        <tr
                          key={record.id}
                          ref={(element) => { if (element) rows.current.set(record.id, element); else rows.current.delete(record.id) }}
                          className={`${mapState.selectedId === record.id ? 'row-selected' : ''} ${record.kind === 'unit' ? 'row-unit' : ''}`}
                          onClick={() => {
                            dispatch(setSelectedId(record.id))
                            if (record.kind === 'unit') dispatch(setCategory('All'))
                          }}
                        >
                          <td><div className="record-cell"><span className={`record-marker ${record.kind === 'unit' ? 'record-unit' : ''}`}>{record.kind === 'unit' ? <Siren size={13} /> : <Flame size={13} />}</span><span><b>{record.title}</b><small>{record.id} · {record.category}</small></span></div></td>
                          <td><span className="location-cell"><MapPin size={12} />{record.location}</span></td>
                          <td><span className={severityClass(record.severity)}><i />{record.severity}</span></td>
                          <td><span className={`status-label status-${record.status.toLowerCase().replaceAll(' ', '-')}`}>{record.status}</span></td>
                          <td className="time-cell">{formatTime(record.reportedAt)}</td>
                          <td className="response-cell">{mapState.proximity ? `${record.distanceKm?.toFixed(2) ?? '—'} km` : record.kind === 'unit' ? '—' : `${record.responseMinutes} min`}</td>
                          <td><button className="row-open" title="Show on map" onClick={(event) => { event.stopPropagation(); dispatch(setSelectedId(record.id)) }}><ArrowUpRight size={14} /></button></td>
                        </tr>
                      ))}
                      {!tableRecords.length && <tr><td colSpan={7} className="empty-row">{incidents.loading ? 'Refreshing spatial results…' : 'No records match these filters.'}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="table-footer">
                  <span>{incidents.loading && <i className="table-loading" />} Showing <b>{incidents.total ? (incidents.page - 1) * pageSize + 1 : 0}–{Math.min(incidents.page * pageSize, incidents.total)}</b> of <b>{incidents.total.toLocaleString()}</b></span>
                  <div className="pagination">
                    <button disabled={incidents.page <= 1} onClick={() => dispatch(setPage(incidents.page - 1))} aria-label="Previous page"><ChevronLeft size={14} /></button>
                    <span>{incidents.page} / {Math.max(1, Math.ceil(incidents.total / pageSize))}</span>
                    <button disabled={incidents.page >= Math.ceil(incidents.total / pageSize)} onClick={() => dispatch(setPage(incidents.page + 1))} aria-label="Next page"><ChevronRight size={14} /></button>
                  </div>
                </div>
              </>
            )}
          </section>
        </section>
      </main>
      <div className="drag-shield" />
    </div>
  )
}

function SortIndicator({ active, descending }: { active: boolean; descending: boolean }) {
  return <span className={`sort-indicator ${active ? 'sort-active' : ''}`}>{descending ? '↓' : '↑'}</span>
}

function BellIcon() {
  return <span className="bell-wrap"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></svg><i /></span>
}

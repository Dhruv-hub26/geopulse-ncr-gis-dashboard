import { useEffect, useMemo, useRef, useState } from 'react'
import { circle, distance as turfDistance, point } from '@turf/turf'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import MarkerClusterGroup from 'react-leaflet-cluster'
import { GeoJSON, MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import proj4 from 'proj4'
import type { FeatureCollection, Geometry } from 'geojson'
import type { BaseLayerId, ResponseRecord, SpatialBounds } from '../types'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { setBounds, setCursor, setSelectedId } from '../store/mapSlice'
import { fetchIncidents } from '../services/api'

const zones: FeatureCollection<Geometry, { name: string; score: number; population: number }> = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Yamuna Floodplain', score: 92, population: 18400 }, geometry: { type: 'Polygon', coordinates: [[[77.215, 28.695], [77.235, 28.695], [77.245, 28.625], [77.225, 28.61], [77.207, 28.65], [77.215, 28.695]]] } },
    { type: 'Feature', properties: { name: 'Central District Congestion', score: 78, population: 12600 }, geometry: { type: 'Polygon', coordinates: [[[77.19, 28.655], [77.225, 28.655], [77.23, 28.625], [77.203, 28.615], [77.182, 28.635], [77.19, 28.655]]] } },
    { type: 'Feature', properties: { name: 'South Delhi Response Gap', score: 64, population: 8900 }, geometry: { type: 'Polygon', coordinates: [[[77.19, 28.59], [77.23, 28.59], [77.25, 28.555], [77.212, 28.54], [77.185, 28.56], [77.19, 28.59]]] } },
  ],
}

const corridors: FeatureCollection<Geometry, { name: string }> = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'North–Central Response Corridor' }, geometry: { type: 'LineString', coordinates: [[77.101, 28.704], [77.162, 28.675], [77.192, 28.651], [77.218, 28.631], [77.235, 28.61]] } },
    { type: 'Feature', properties: { name: 'Airport–South Response Corridor' }, geometry: { type: 'LineString', coordinates: [[77.103, 28.556], [77.135, 28.57], [77.175, 28.58], [77.218, 28.57], [77.245, 28.555]] } },
  ],
}

const tileLayers: Record<BaseLayerId, { url: string; attribution: string; maxZoom: number }> = {
  dark: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  street: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
}

const colors: Record<string, string> = {
  Critical: '#ff5964',
  High: '#ff9e43',
  Moderate: '#f5cb5c',
  Low: '#61c79b',
  Available: '#58d6c6',
}

const markerIcon = (record: ResponseRecord, selected: boolean) => {
  const color = colors[record.severity] ?? '#76a9fa'
  const glyph = record.kind === 'unit' ? '✚' : record.category.startsWith('Medical') ? '✚' : record.category.startsWith('Fire') ? '♨' : record.category.startsWith('Traffic') ? '⇄' : 'ϟ'
  return L.divIcon({
    className: 'geopulse-marker-shell',
    html: `<span class="geopulse-marker${selected ? ' marker-selected' : ''}" style="--marker-color:${color}"><b>${glyph}</b></span>`,
    iconSize: [27, 27],
    iconAnchor: [13, 13],
  })
}

interface MapCanvasProps {
  records: ResponseRecord[]
  baseLayer: BaseLayerId
  customGeoJSON: FeatureCollection | null
  onReverseAddress: (latitude: number, longitude: number) => void
  onRoute: (route: { coordinates: [number, number][]; distanceKm: number; durationMinutes: number } | null) => void
  onStatus: (message: string | null) => void
  onProximityQuery: (latitude: number, longitude: number, radiusKm: number) => void
}

function MapEvents({ onReverseAddress, onProximityQuery }: Pick<MapCanvasProps, 'onReverseAddress' | 'onProximityQuery'>) {
  const dispatch = useAppDispatch()
  const searchAsMove = useAppSelector((state) => state.map.searchAsMove)
  const proximity = useAppSelector((state) => state.map.proximity)
  const moveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cursorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestCursor = useRef<{ latitude: number; longitude: number } | null>(null)

  useEffect(() => () => {
    if (moveTimer.current) clearTimeout(moveTimer.current)
    if (cursorTimer.current) clearTimeout(cursorTimer.current)
  }, [])

  useMapEvents({
    moveend(event) {
      const bounds = event.target.getBounds()
      const box: SpatialBounds = {
        minLng: bounds.getWest(),
        minLat: bounds.getSouth(),
        maxLng: bounds.getEast(),
        maxLat: bounds.getNorth(),
      }
      dispatch(setBounds(box))
      if (searchAsMove) {
        if (moveTimer.current) clearTimeout(moveTimer.current)
        moveTimer.current = setTimeout(() => {
          window.dispatchEvent(new CustomEvent('geopulse:viewport', { detail: box }))
        }, 280)
      }
    },
    mousemove(event) {
      latestCursor.current = { latitude: event.latlng.lat, longitude: event.latlng.lng }
      if (!cursorTimer.current) {
        cursorTimer.current = setTimeout(() => {
          if (latestCursor.current) dispatch(setCursor(latestCursor.current))
          cursorTimer.current = null
        }, 100)
      }
    },
    click(event) {
      if (proximity) {
        onProximityQuery(event.latlng.lat, event.latlng.lng, proximity.radiusKm)
      } else {
        onReverseAddress(event.latlng.lat, event.latlng.lng)
      }
    },
  })
  return null
}

function MarkerRegistry({ records }: { records: ResponseRecord[] }) {
  const dispatch = useAppDispatch()
  const [selectedAddress, setSelectedAddress] = useState<{ latitude: number; longitude: number; address: string } | null>(null)
  const map = useMap()
  const markerRegistry = useRef(new Map<string, L.Marker>())
  const selectedId = useAppSelector((state) => state.map.selectedId)
  const selectedLatitude = selectedAddress?.latitude
  const selectedLongitude = selectedAddress?.longitude

  useEffect(() => {
    if (!selectedId) return
    const record = records.find((item) => item.id === selectedId)
    if (!record) return
    map.flyTo([record.latitude, record.longitude], Math.max(map.getZoom(), 15), { duration: 0.8 })
    const timer = window.setTimeout(() => markerRegistry.current.get(selectedId)?.openPopup(), 850)
    return () => window.clearTimeout(timer)
  }, [map, records, selectedId])

  useEffect(() => {
    if (selectedLatitude === undefined || selectedLongitude === undefined) return
    let active = true
    fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${selectedLatitude}&lon=${selectedLongitude}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Reverse geocoding service is unavailable')
        return response.json()
      })
      .then((result: { display_name?: string }) => {
        if (active) setSelectedAddress((current) => current && ({ ...current, address: result.display_name ?? 'Address not found' }))
      })
      .catch(() => {
        if (active) setSelectedAddress((current) => current && ({ ...current, address: 'Address lookup unavailable' }))
      })
    return () => { active = false }
  }, [selectedLatitude, selectedLongitude])

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<{ latitude: number; longitude: number }>
      setSelectedAddress({ ...custom.detail, address: 'Resolving address…' })
    }
    window.addEventListener('geopulse:reverse', handler)
    return () => window.removeEventListener('geopulse:reverse', handler)
  }, [])

  return (
    <>
      {records.map((record) => (
        <Marker
          key={record.id}
          position={[record.latitude, record.longitude]}
          icon={markerIcon(record, selectedId === record.id)}
          ref={(marker) => {
            if (marker) markerRegistry.current.set(record.id, marker)
            else markerRegistry.current.delete(record.id)
          }}
          eventHandlers={{ click: () => dispatch(setSelectedId(record.id)) }}
        >
          <Popup>
            <div className="map-popup">
              <span className="popup-eyebrow">{record.id} · {record.category}</span>
              <strong>{record.title}</strong>
              <span>{record.location} · {record.status}</span>
              <button type="button" onClick={() => {
                window.dispatchEvent(new CustomEvent('geopulse:dispatch', { detail: { recordId: record.id } }))
              }}>
                {record.kind === 'unit' ? 'Route to nearest incident' : 'Dispatch nearest unit'}
              </button>
            </div>
          </Popup>
        </Marker>
      ))}
      {selectedAddress && (
        <Popup
          position={[selectedAddress.latitude, selectedAddress.longitude]}
          eventHandlers={{ remove: () => setSelectedAddress(null) }}
        >
          <div className="map-popup reverse-popup">
            <span className="popup-eyebrow">MAP LOCATION</span>
            <strong>{selectedAddress.address}</strong>
            <span className="coord-readout">WGS84 · {selectedAddress.latitude.toFixed(5)}, {selectedAddress.longitude.toFixed(5)}</span>
            <span className="coord-readout">EPSG:3857 · {(() => {
              const projected = proj4('EPSG:4326', 'EPSG:3857', [selectedAddress.longitude, selectedAddress.latitude])
              return `${Math.round(projected[0]).toLocaleString()}, ${Math.round(projected[1]).toLocaleString()}`
            })()}</span>
            <button type="button" onClick={() => {
              window.dispatchEvent(new CustomEvent('geopulse:dispatch', { detail: { destination: selectedAddress } }))
            }}>
              Dispatch nearest unit
            </button>
          </div>
        </Popup>
      )}
    </>
  )
}

function RadiusOverlay() {
  const proximity = useAppSelector((state) => state.map.proximity)
  const polygon = useMemo(() => {
    if (!proximity) return null
    return circle(point([proximity.longitude, proximity.latitude]), proximity.radiusKm, { units: 'kilometers', steps: 64 })
  }, [proximity])
  if (!polygon) return null
  return (
    <GeoJSON
      data={polygon}
      style={{ color: '#65a4ff', weight: 1.5, dashArray: '6 6', fillColor: '#4387ec', fillOpacity: 0.1 }}
      pointToLayer={(_feature, latlng) => L.circleMarker(latlng)}
    />
  )
}

function MapFlyTo() {
  const map = useMap()
  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<{ latitude: number; longitude: number; zoom?: number }>
      map.flyTo([custom.detail.latitude, custom.detail.longitude], custom.detail.zoom ?? 15, { duration: 1.1 })
    }
    window.addEventListener('geopulse:flyto', handler)
    return () => window.removeEventListener('geopulse:flyto', handler)
  }, [map])
  return null
}

function MapTheme({ dark }: { dark: boolean }) {
  const map = useMap()
  useEffect(() => {
    map.getContainer().classList.toggle('dark-map-tiles', dark)
  }, [dark, map])
  return null
}

function MetricScaleControl() {
  const map = useMap()
  useEffect(() => {
    const scale = L.control.scale({ imperial: false, metric: true, position: 'bottomleft' })
    scale.addTo(map)
    scale.getContainer()?.classList.add('geopulse-scale-control')
    return () => { scale.remove() }
  }, [map])
  return null
}

export default function MapCanvas({
  records,
  baseLayer,
  customGeoJSON,
  onReverseAddress,
  onRoute,
  onStatus,
  onProximityQuery,
}: MapCanvasProps) {
  const layers = useAppSelector((state) => state.map.layers)
  const proximity = useAppSelector((state) => state.map.proximity)
  const [routeInfo, setRouteInfo] = useState<{ coordinates: [number, number][]; distanceKm: number; durationMinutes: number } | null>(null)
  const activeTile = tileLayers[baseLayer]
  const activeZones = useMemo(() => zones, [])
  const activeCorridors = useMemo(() => corridors, [])

  useEffect(() => { onRoute(routeInfo) }, [onRoute, routeInfo])

  useEffect(() => {
    const handleClick = async (event: Event) => {
      const custom = event as CustomEvent<{ recordId?: string; destination?: { latitude: number; longitude: number } }>
      const target = custom.detail.recordId
        ? records.find((record) => record.id === custom.detail.recordId)
        : undefined
      let destination = custom.detail.destination ?? (target?.kind === 'incident'
        ? { latitude: target.latitude, longitude: target.longitude }
        : undefined)
      try {
        onStatus('Locating the nearest available response unit…')
        const available = await fetchIncidents({ kind: 'unit', severity: 'Available', limit: 1000 })
        let unit: ResponseRecord | undefined
        if (target?.kind === 'unit') {
          const selectedUnit = available.items.find((record) => record.id === target.id) ?? target
          unit = selectedUnit
          if (!destination) {
            const active = await fetchIncidents({ kind: 'incident', limit: 1000 })
            const nearestIncident = active.items.sort((a, b) =>
              turfDistance(point([selectedUnit.longitude, selectedUnit.latitude]), point([a.longitude, a.latitude]), { units: 'kilometers' }) -
              turfDistance(point([selectedUnit.longitude, selectedUnit.latitude]), point([b.longitude, b.latitude]), { units: 'kilometers' }))[0]
            if (nearestIncident) destination = { latitude: nearestIncident.latitude, longitude: nearestIncident.longitude }
          }
        } else if (destination) {
          const targetPoint = point([destination.longitude, destination.latitude])
          unit = available.items.sort((a, b) =>
            turfDistance(targetPoint, point([a.longitude, a.latitude]), { units: 'kilometers' }) -
            turfDistance(targetPoint, point([b.longitude, b.latitude]), { units: 'kilometers' }))[0]
        }
        if (!unit || !destination) {
          onStatus('No available unit or dispatch destination was found.')
          return
        }
        const origin = [unit.longitude, unit.latitude]
        const targetCoords = [destination.longitude, destination.latitude]
        onStatus('Calculating fastest road route…')
        const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${origin[0]},${origin[1]};${targetCoords[0]},${targetCoords[1]}?overview=full&geometries=geojson`)
        if (!response.ok) throw new Error('Routing service is unavailable')
        const result = await response.json() as { routes?: Array<{ geometry: { coordinates: [number, number][] }; distance: number; duration: number }> }
        const route = result.routes?.[0]
        if (!route) throw new Error('No drivable route was found')
        setRouteInfo({
          coordinates: route.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]),
          distanceKm: route.distance / 1000,
          durationMinutes: route.duration / 60,
        })
        onStatus(null)
      } catch (error) {
        onStatus(error instanceof Error ? error.message : 'Unable to calculate a dispatch route.')
      }
    }
    window.addEventListener('geopulse:dispatch', handleClick)
    return () => window.removeEventListener('geopulse:dispatch', handleClick)
  }, [onStatus, records])

  const handleMapClick = (latitude: number, longitude: number) => {
    if (proximity) {
      onProximityQuery(latitude, longitude, proximity.radiusKm)
      return
    }
    window.dispatchEvent(new CustomEvent('geopulse:reverse', { detail: { latitude, longitude } }))
    onReverseAddress(latitude, longitude)
  }

  return (
    <div className="map-frame">
      <MapContainer center={[28.6139, 77.209]} zoom={11} minZoom={8} maxZoom={18} zoomControl={false} preferCanvas>
        <TileLayer url={activeTile.url} attribution={activeTile.attribution} maxZoom={activeTile.maxZoom} />
        <MapEvents onReverseAddress={handleMapClick} onProximityQuery={onProximityQuery} />
        <MapFlyTo />
        <MapTheme dark={baseLayer === 'dark'} />
        <MetricScaleControl />
        {layers.zones && (
          <GeoJSON
            data={activeZones}
            style={(feature) => ({
              color: (feature?.properties?.score ?? 50) > 85 ? '#ff5964' : (feature?.properties?.score ?? 50) > 70 ? '#ff9e43' : '#f5cb5c',
              weight: 1.5,
              fillOpacity: 0.16,
            })}
            onEachFeature={(feature, layer) => {
              layer.bindPopup(`<b>${feature.properties?.name}</b><br/>Risk score: ${feature.properties?.score}/100<br/>Population affected: ${Number(feature.properties?.population).toLocaleString()}`)
              layer.on({
                mouseover: () => {
                  if (layer instanceof L.Path) layer.setStyle({ weight: 3, fillOpacity: 0.29 })
                },
                mouseout: () => {
                  if (layer instanceof L.Path) layer.setStyle({ weight: 1.5, fillOpacity: 0.16 })
                },
              })
            }}
          />
        )}
        {layers.corridors && (
          <GeoJSON
            data={activeCorridors}
            style={{ color: '#70d5cb', weight: 3, opacity: 0.8, dashArray: '9 8', className: 'corridor-flow' }}
            onEachFeature={(feature, layer) => layer.bindPopup(`<b>${feature.properties?.name}</b><br/>Active emergency response corridor`)}
          />
        )}
        <RadiusOverlay />
        {customGeoJSON && <GeoJSON data={customGeoJSON} style={{ color: '#ae8cff', weight: 2, fillOpacity: 0.18 }} />}
        {layers.incidents && (
          <MarkerClusterGroup chunkedLoading maxClusterRadius={40} showCoverageOnHover={false}>
            <MarkerRegistry records={records} />
          </MarkerClusterGroup>
        )}
        {routeInfo && <Polyline positions={routeInfo.coordinates} pathOptions={{ color: '#78a8ff', weight: 5, opacity: 0.9, dashArray: '9 8' }} />}
      </MapContainer>
      <div className="map-attribution">© OpenStreetMap · Esri</div>
      <div className="map-legend"><span className="legend-dot critical" /> Critical <span className="legend-dot high" /> High <span className="legend-dot unit" /> Available unit</div>
      {routeInfo && <div className="route-badge"><span /> {routeInfo.distanceKm.toFixed(1)} km · {Math.round(routeInfo.durationMinutes)} min ETA</div>}
    </div>
  )
}

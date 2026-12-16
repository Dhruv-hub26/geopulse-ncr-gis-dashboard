export type Severity = 'Critical' | 'High' | 'Moderate' | 'Low' | 'Available'
export type LayerId = 'zones' | 'corridors' | 'incidents'
export type BaseLayerId = 'dark' | 'street' | 'satellite'

export interface ResponseRecord {
  id: string
  category: string
  severity: Severity
  status: string
  location: string
  title: string
  latitude: number
  longitude: number
  reportedAt: string
  responseMinutes: number
  kind: 'incident' | 'unit'
  geometry: { type: 'Point'; coordinates: [number, number] }
  distanceKm?: number
}

export interface SpatialBounds {
  minLng: number
  minLat: number
  maxLng: number
  maxLat: number
}

export interface IncidentQuery {
  category?: string
  severity?: string
  search?: string
  bbox?: SpatialBounds | null
  page?: number
  limit?: number
  kind?: 'all' | 'incident' | 'unit'
}

export interface IncidentResponse {
  items: ResponseRecord[]
  total: number
  page: number
  limit: number
  mode: 'demo' | 'postgis'
}

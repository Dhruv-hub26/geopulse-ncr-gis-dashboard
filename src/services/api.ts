import axios from 'axios'
import { booleanPointInPolygon, circle, distance, point } from '@turf/turf'
import { createDemoRecords } from '../../shared/demo-data.js'
import type { IncidentQuery, IncidentResponse, ResponseRecord } from '../types'

export const api = axios.create({ baseURL: '/api', timeout: 8000 })
api.interceptors.request.use((config) => {
  config.headers.set('X-GeoPulse-Client', 'dashboard')
  return config
})

const demoRecords: ResponseRecord[] = createDemoRecords()
let demoNoticeShown = false

function isNetworkUnavailable(error: unknown) {
  return axios.isAxiosError(error) && error.code !== 'ERR_CANCELED' &&
    (!error.response || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED')
}

function filterDemo(query: IncidentQuery) {
  const search = query.search?.trim().toLowerCase()
  return demoRecords.filter((record) => {
    if (query.category && query.category !== 'All' && record.category.replace(' Unit', '') !== query.category) return false
    if (query.severity && query.severity !== 'All' && record.severity !== query.severity) return false
    if (query.kind && query.kind !== 'all' && record.kind !== query.kind) return false
    if (search && !`${record.id} ${record.title} ${record.location} ${record.category}`.toLowerCase().includes(search)) return false
    if (query.bbox) {
      const { minLng, minLat, maxLng, maxLat } = query.bbox
      if (record.longitude < minLng || record.longitude > maxLng || record.latitude < minLat || record.latitude > maxLat) return false
    }
    return true
  })
}

function announceDemoFallback() {
  if (!demoNoticeShown) {
    console.info('GeoPulse API is unavailable; using built-in offline demo data.')
    demoNoticeShown = true
  }
}

function fallback(query: IncidentQuery): IncidentResponse {
  announceDemoFallback()
  const all = filterDemo(query)
  const page = query.page ?? 1
  const limit = query.limit ?? 1000
  return { items: all.slice((page - 1) * limit, page * limit), total: all.length, page, limit, mode: 'demo' }
}

function fallbackNearby(query: {
  latitude: number
  longitude: number
  radiusKm: number
  category?: string
  severity?: string
  search?: string
}): IncidentResponse {
  announceDemoFallback()
  const center = point([query.longitude, query.latitude])
  const boundary = circle(center, query.radiusKm, { units: 'kilometers', steps: 48 })
  const items = demoRecords
    .map((record) => ({ ...record, distanceKm: Math.round(distance(center, point([record.longitude, record.latitude]), { units: 'kilometers' }) * 100) / 100 }))
    .filter((record) => {
      if (query.category && query.category !== 'All' && record.category.replace(' Unit', '') !== query.category) return false
      if (query.severity && query.severity !== 'All' && record.severity !== query.severity) return false
      if (query.search?.trim() && !`${record.id} ${record.title} ${record.location} ${record.category}`.toLowerCase().includes(query.search.trim().toLowerCase())) return false
      return booleanPointInPolygon(point([record.longitude, record.latitude]), boundary)
    })
    .sort((a, b) => a.distanceKm - b.distanceKm)
  return { items, total: items.length, page: 1, limit: 1000, mode: 'demo' }
}

export async function fetchIncidents(query: IncidentQuery, signal?: AbortSignal): Promise<IncidentResponse> {
  try {
    const { data } = await api.get<IncidentResponse | string>('/incidents', {
      params: {
        category: query.category,
        severity: query.severity,
        search: query.search,
        kind: query.kind,
        page: query.page ?? 1,
        limit: query.limit ?? 1000,
        ...(query.bbox ?? {}),
      },
      signal,
    })
    if (typeof data === 'string') return fallback(query)
    if (!Array.isArray(data?.items) || typeof data.total !== 'number' || !data.mode) {
      throw new Error('Incident API returned an invalid response payload.')
    }
    return data
  } catch (error) {
    if (isNetworkUnavailable(error)) return fallback(query)
    throw error
  }
}

export async function fetchNearby(
  query: { latitude: number; longitude: number; radiusKm: number; category?: string; severity?: string; search?: string },
  signal?: AbortSignal,
): Promise<IncidentResponse> {
  try {
    const { data } = await api.get<IncidentResponse | string>('/spatial/proximity', {
      params: {
        lat: query.latitude, lng: query.longitude, radiusKm: query.radiusKm, limit: 1000,
        category: query.category, severity: query.severity, search: query.search,
      },
      signal,
    })
    if (typeof data === 'string') return fallbackNearby(query)
    if (!Array.isArray(data?.items) || typeof data.total !== 'number' || !data.mode) {
      throw new Error('Proximity API returned an invalid response payload.')
    }
    return data
  } catch (error) {
    if (!isNetworkUnavailable(error)) throw error
    return fallbackNearby(query)
  }
}

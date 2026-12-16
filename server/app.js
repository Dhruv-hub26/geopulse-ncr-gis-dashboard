import express from 'express'
import { createDemoRecords } from '../shared/demo-data.js'
import { isDatabaseConfigured, pool } from './db.js'

const app = express()
app.use(express.json({ limit: '2mb' }))
const demoRecords = createDemoRecords()

const numeric = (value, fallback) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function validateBounds(query) {
  const keys = ['minLng', 'minLat', 'maxLng', 'maxLat']
  if (!keys.some((key) => query[key] !== undefined)) return null
  const bounds = keys.map((key) => Number(query[key]))
  if (!bounds.every(Number.isFinite) || bounds[0] < -180 || bounds[2] > 180 ||
      bounds[1] < -90 || bounds[3] > 90 || bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) {
    return 'Provide valid minLng, minLat, maxLng, and maxLat bounds.'
  }
  return null
}

function demoQuery(query) {
  const page = Math.max(1, Math.floor(numeric(query.page, 1)))
  const limit = Math.min(1000, Math.max(1, Math.floor(numeric(query.limit, 50))))
  const search = String(query.search ?? '').trim().toLowerCase()
  let items = demoRecords.filter((record) => {
    if (query.category && query.category !== 'All' && record.category.replace(' Unit', '') !== query.category) return false
    if (query.severity && query.severity !== 'All' && record.severity !== query.severity) return false
    if (query.kind && query.kind !== 'all' && record.kind !== query.kind) return false
    if (search && !`${record.id} ${record.title} ${record.location} ${record.category}`.toLowerCase().includes(search)) return false
    if (query.minLng !== undefined) {
      const { minLng, minLat, maxLng, maxLat } = query
      if (![minLng, minLat, maxLng, maxLat].every((value) => Number.isFinite(Number(value)))) return false
      if (record.longitude < Number(minLng) || record.longitude > Number(maxLng) ||
          record.latitude < Number(minLat) || record.latitude > Number(maxLat)) return false
    }
    return true
  })
  const total = items.length
  items = items.slice((page - 1) * limit, page * limit)
  return { items, total, page, limit, mode: 'demo' }
}

const rowToRecord = (row) => ({
  ...row,
  latitude: Number(row.latitude),
  longitude: Number(row.longitude),
  responseMinutes: Number(row.response_minutes),
  distanceKm: row.distance_km == null ? undefined : Number(row.distance_km),
  reportedAt: row.reported_at,
  geometry: typeof row.geojson === 'string' ? JSON.parse(row.geojson) : row.geojson,
  response_minutes: undefined,
  geojson: undefined,
})

async function queryPostgres(query, proximity) {
  const values = []
  const conditions = []
  let proximityOrder = ''
  let proximityDistance = ''
  const add = (value) => {
    values.push(value)
    return `$${values.length}`
  }
  if (query.category && query.category !== 'All') conditions.push(`category ILIKE ${add(`${query.category}%`)}`)
  if (query.severity && query.severity !== 'All') conditions.push(`severity = ${add(query.severity)}`)
  if (query.kind && query.kind !== 'all') conditions.push(`kind = ${add(query.kind)}`)
  if (query.search) {
    const search = add(`%${String(query.search).trim()}%`)
    conditions.push(`(id ILIKE ${search} OR title ILIKE ${search} OR location ILIKE ${search} OR category ILIKE ${search})`)
  }
  if (proximity) {
    const lng = add(numeric(query.lng, 0))
    const lat = add(numeric(query.lat, 0))
    const meters = add(Math.max(1000, Math.min(15000, numeric(query.radiusKm, 5) * 1000)))
    conditions.push(`ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography, ${meters})`)
    proximityDistance = `ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography)`
    proximityOrder = `ORDER BY ${proximityDistance}`
  } else if (['minLng', 'minLat', 'maxLng', 'maxLat'].every((key) => query[key] !== undefined)) {
    const minLng = add(numeric(query.minLng, 0))
    const minLat = add(numeric(query.minLat, 0))
    const maxLng = add(numeric(query.maxLng, 0))
    const maxLat = add(numeric(query.maxLat, 0))
    conditions.push(`ST_Intersects(geom, ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326))`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const page = Math.max(1, Math.floor(numeric(query.page, 1)))
  const limit = Math.min(1000, Math.max(1, Math.floor(numeric(query.limit, 50))))
  const offset = (page - 1) * limit
  const count = await pool.query(`SELECT COUNT(*)::int AS total FROM response_records ${where}`, values)
  const order = proximityOrder || 'ORDER BY reported_at DESC'
  const results = await pool.query(
    `SELECT id, category, severity, status, location, title, kind, reported_at, response_minutes,
      ST_Y(geom) AS latitude, ST_X(geom) AS longitude,
      ${proximityDistance ? `${proximityDistance} / 1000` : 'NULL'} AS distance_km,
      ST_AsGeoJSON(geom) AS geojson
      FROM response_records ${where} ${order} LIMIT ${add(limit)} OFFSET ${add(offset)}`,
    values,
  )
  return { items: results.rows.map(rowToRecord), total: count.rows[0].total, page, limit, mode: 'postgis' }
}

async function executeQuery(query, proximity = false) {
  return isDatabaseConfigured ? queryPostgres(query, proximity) : proximity ? demoProximity(query) : demoQuery(query)
}

function demoProximity(query) {
  const lng = numeric(query.lng, NaN)
  const lat = numeric(query.lat, NaN)
  const radiusKm = Math.max(1, Math.min(15, numeric(query.radiusKm, 5)))
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    const error = new Error('Provide valid lng and lat query parameters.')
    error.status = 400
    throw error
  }
  const distanceKm = (record) => {
    const radians = (value) => (value * Math.PI) / 180
    const dLat = radians(record.latitude - lat)
    const dLng = radians(record.longitude - lng)
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat)) * Math.cos(radians(record.latitude)) * Math.sin(dLng / 2) ** 2
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  }
  const results = demoRecords
    .map((record) => ({ ...record, distanceKm: distanceKm(record) }))
    .filter((record) => record.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
  const page = Math.max(1, Math.floor(numeric(query.page, 1)))
  const limit = Math.min(1000, Math.max(1, Math.floor(numeric(query.limit, 50))))
  return { items: results.slice((page - 1) * limit, page * limit), total: results.length, page, limit, mode: 'demo' }
}

app.get('/api/health', async (_req, res) => {
  let database = isDatabaseConfigured ? 'postgis' : 'demo'
  if (isDatabaseConfigured) {
    try {
      await pool.query('SELECT 1')
    } catch {
      database = 'unavailable'
    }
  }
  res.json({ status: database === 'unavailable' ? 'degraded' : 'ok', mode: database, records: demoRecords.length })
})

app.get('/api/incidents', async (req, res, next) => {
  const boundsError = validateBounds(req.query)
  if (boundsError) return res.status(400).json({ error: boundsError })
  try {
    res.json(await executeQuery(req.query))
  } catch (error) {
    next(error)
  }
})

app.get('/api/spatial/proximity', async (req, res, next) => {
  const parseQueryNumber = (value) => value === undefined || String(value).trim() === '' ? NaN : Number(value)
  const lng = parseQueryNumber(req.query.lng)
  const lat = parseQueryNumber(req.query.lat)
  const radiusKm = req.query.radiusKm === undefined ? 5 : parseQueryNumber(req.query.radiusKm)
  if (!Number.isFinite(lng) || lng < -180 || lng > 180 || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return res.status(400).json({ error: 'Provide valid lng and lat query parameters.' })
  }
  if (!Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > 15) {
    return res.status(400).json({ error: 'radiusKm must be between 1 and 15.' })
  }
  try {
    res.json(await executeQuery(req.query, true))
  } catch (error) {
    next(error)
  }
})

app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found' }))
app.use((error, _req, res, _next) => {
  const status = Number(error.status) || 500
  if (status >= 500) console.error('API request failed:', error.message)
  res.status(status).json({ error: status === 500 ? 'Unable to complete spatial query.' : error.message })
})

export default app

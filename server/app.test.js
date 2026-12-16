import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import app from './app.js'
import { createDemoRecords } from '../shared/demo-data.js'

let server
let origin

before(async () => {
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
})

test('health reports demo mode when no database is configured', async () => {
  const response = await fetch(`${origin}/api/health`)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).mode, 'demo')
})

test('incident endpoint applies BBOX filtering and pagination', async () => {
  const [record] = createDemoRecords()
  const params = new URLSearchParams({
    minLng: String(record.longitude - 0.00001),
    minLat: String(record.latitude - 0.00001),
    maxLng: String(record.longitude + 0.00001),
    maxLat: String(record.latitude + 0.00001),
    limit: '1',
  })
  const response = await fetch(`${origin}/api/incidents?${params}`)
  const result = await response.json()
  assert.equal(response.status, 200)
  assert.equal(result.total, 1)
  assert.equal(result.items[0].id, record.id)
  assert.equal(result.mode, 'demo')
})

test('proximity endpoint returns in-radius records sorted by distance', async () => {
  const [record] = createDemoRecords()
  const params = new URLSearchParams({
    lat: String(record.latitude),
    lng: String(record.longitude),
    radiusKm: '1',
    limit: '5',
  })
  const response = await fetch(`${origin}/api/spatial/proximity?${params}`)
  const result = await response.json()
  assert.equal(response.status, 200)
  assert.ok(result.total >= 1)
  assert.equal(result.items[0].id, record.id)
  assert.ok(result.items.every((item) => item.distanceKm <= 1))
  assert.deepEqual(result.items.map((item) => item.distanceKm), [...result.items.map((item) => item.distanceKm)].sort((a, b) => a - b))
})

test('proximity endpoint rejects missing coordinates', async () => {
  const response = await fetch(`${origin}/api/spatial/proximity?radiusKm=5`)
  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /valid lng and lat/)
})

test('spatial endpoints reject invalid bounds and out-of-range radii', async () => {
  const bboxResponse = await fetch(`${origin}/api/incidents?minLng=10&minLat=20&maxLng=5&maxLat=30`)
  assert.equal(bboxResponse.status, 400)
  const radiusResponse = await fetch(`${origin}/api/spatial/proximity?lat=28.6&lng=77.2&radiusKm=16`)
  assert.equal(radiusResponse.status, 400)
})

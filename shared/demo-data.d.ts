export interface DemoRecord {
  id: string
  category: string
  severity: 'Critical' | 'High' | 'Moderate' | 'Low' | 'Available'
  status: string
  location: string
  title: string
  latitude: number
  longitude: number
  reportedAt: string
  responseMinutes: number
  kind: 'incident' | 'unit'
  geometry: { type: 'Point'; coordinates: [number, number] }
}

export function createDemoRecords(): DemoRecord[]

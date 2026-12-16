const neighborhoods = [
  'Connaught Place', 'Dwarka', 'Rohini', 'Lajpat Nagar', 'Saket',
  'Noida Sector 18', 'Gurugram Cyber City', 'Karol Bagh', 'Mayur Vihar',
  'Ghaziabad', 'Janakpuri', 'Vasant Kunj',
]
const categories = ['Medical', 'Fire', 'Traffic', 'Power Grid']
const severities = ['Critical', 'High', 'Moderate', 'Low']
const statuses = ['Dispatched', 'Responding', 'On scene', 'Monitoring']

export function createDemoRecords() {
  let seed = 261216
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
  const records = []
  for (let index = 0; index < 260; index += 1) {
    const category = categories[index % categories.length]
    const unit = index >= 212
    const severity = unit ? 'Available' : severities[Math.floor(random() * severities.length)]
    const longitude = 77.209 + (random() - 0.5) * 0.52
    const latitude = 28.614 + (random() - 0.5) * 0.42
    records.push({
      id: `${unit ? 'UNIT' : 'INC'}-${String(index + 1).padStart(4, '0')}`,
      category: unit ? `${category} Unit` : category,
      severity,
      status: unit ? 'Available' : statuses[Math.floor(random() * statuses.length)],
      location: neighborhoods[Math.floor(random() * neighborhoods.length)],
      title: unit ? `${category} response unit` : `${category} response required`,
      latitude,
      longitude,
      reportedAt: new Date(Date.now() - Math.floor(random() * 5_400_000)).toISOString(),
      responseMinutes: 5 + Math.floor(random() * 19),
      kind: unit ? 'unit' : 'incident',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
    })
  }
  return records
}

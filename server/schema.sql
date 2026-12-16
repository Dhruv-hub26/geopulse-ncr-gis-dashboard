CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS response_records (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  location TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('incident', 'unit')),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  response_minutes INTEGER NOT NULL DEFAULT 0,
  geom geometry(Point, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS response_records_geom_gix ON response_records USING GIST (geom);
CREATE INDEX IF NOT EXISTS response_records_geog_gix ON response_records USING GIST ((geom::geography));
CREATE INDEX IF NOT EXISTS response_records_category_idx ON response_records (category);
CREATE INDEX IF NOT EXISTS response_records_reported_at_idx ON response_records (reported_at DESC);

INSERT INTO response_records (id, category, severity, status, location, title, kind, reported_at, response_minutes, geom)
VALUES
  ('INC-DEL-001', 'Medical', 'Critical', 'Responding', 'Connaught Place', 'Multi-vehicle collision', 'incident', NOW() - INTERVAL '8 minutes', 7, ST_SetSRID(ST_MakePoint(77.2195, 28.6315), 4326)),
  ('INC-DEL-002', 'Fire', 'High', 'Dispatched', 'Karol Bagh', 'Commercial building alarm', 'incident', NOW() - INTERVAL '14 minutes', 11, ST_SetSRID(ST_MakePoint(77.1907, 28.6519), 4326)),
  ('INC-DEL-003', 'Traffic', 'Moderate', 'On scene', 'Lajpat Nagar', 'Traffic signal outage', 'incident', NOW() - INTERVAL '21 minutes', 16, ST_SetSRID(ST_MakePoint(77.2432, 28.5677), 4326)),
  ('INC-DEL-004', 'Power Grid', 'High', 'Monitoring', 'Dwarka Sector 10', 'Feeder interruption', 'incident', NOW() - INTERVAL '27 minutes', 19, ST_SetSRID(ST_MakePoint(77.0586, 28.5812), 4326)),
  ('INC-NCR-005', 'Medical', 'Critical', 'Responding', 'Noida Sector 18', 'Medical assistance required', 'incident', NOW() - INTERVAL '4 minutes', 6, ST_SetSRID(ST_MakePoint(77.3231, 28.5708), 4326)),
  ('UNIT-DEL-001', 'Medical Unit', 'Available', 'Available', 'India Gate', 'Ambulance response unit', 'unit', NOW(), 0, ST_SetSRID(ST_MakePoint(77.2295, 28.6129), 4326)),
  ('UNIT-DEL-002', 'Fire Unit', 'Available', 'Available', 'Patel Nagar', 'Fire response unit', 'unit', NOW(), 0, ST_SetSRID(ST_MakePoint(77.1612, 28.6514), 4326)),
  ('UNIT-NCR-003', 'Traffic Unit', 'Available', 'Available', 'Noida Sector 16', 'Traffic response unit', 'unit', NOW(), 0, ST_SetSRID(ST_MakePoint(77.3104, 28.5787), 4326))
ON CONFLICT (id) DO NOTHING;

INSERT INTO response_records (id, category, severity, status, location, title, kind, reported_at, response_minutes, geom)
SELECT
  'DEMO-' || LPAD(idx::text, 4, '0'),
  CASE WHEN idx > 212 THEN categories[((idx - 1) % 4) + 1] || ' Unit'
       ELSE categories[((idx - 1) % 4) + 1] END,
  CASE WHEN idx > 212 THEN 'Available'
       ELSE severities[((idx * 7) % 4) + 1] END,
  CASE WHEN idx > 212 THEN 'Available'
       ELSE statuses[((idx * 3) % 4) + 1] END,
  locations[((idx * 5) % 12) + 1],
  CASE WHEN idx > 212 THEN categories[((idx - 1) % 4) + 1] || ' response unit'
       ELSE categories[((idx - 1) % 4) + 1] || ' response required' END,
  CASE WHEN idx > 212 THEN 'unit' ELSE 'incident' END,
  NOW() - (((idx * 11) % 90) || ' minutes')::interval,
  CASE WHEN idx > 212 THEN 0 ELSE 5 + ((idx * 13) % 19) END,
  ST_SetSRID(ST_MakePoint(
    77.209 + (((idx * 73) % 521) - 260) / 1000.0,
    28.614 + (((idx * 47) % 421) - 210) / 1000.0
  ), 4326)
FROM generate_series(1, 260) AS seeded(idx)
CROSS JOIN (SELECT ARRAY['Medical', 'Fire', 'Traffic', 'Power Grid'] AS categories) AS category_data
CROSS JOIN (SELECT ARRAY['Critical', 'High', 'Moderate', 'Low'] AS severities) AS severity_data
CROSS JOIN (SELECT ARRAY['Dispatched', 'Responding', 'On scene', 'Monitoring'] AS statuses) AS status_data
CROSS JOIN (SELECT ARRAY[
  'Connaught Place', 'Dwarka', 'Rohini', 'Lajpat Nagar', 'Saket', 'Noida Sector 18',
  'Gurugram Cyber City', 'Karol Bagh', 'Mayur Vihar', 'Ghaziabad', 'Janakpuri', 'Vasant Kunj'
] AS locations) AS location_data
ON CONFLICT (id) DO NOTHING;

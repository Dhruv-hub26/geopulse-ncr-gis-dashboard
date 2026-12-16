import app from './app.js'

const port = Number(process.env.PORT) || 3001
app.listen(port, () => {
  console.log(`GeoPulse NCR API listening on http://localhost:${port} (${process.env.DATABASE_URL ? 'PostGIS' : 'demo'} mode)`)
})

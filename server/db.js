import pg from 'pg'

const { Pool } = pg
export const isDatabaseConfigured = Boolean(process.env.DATABASE_URL)
export const pool = isDatabaseConfigured
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSLMODE === 'disable'
        ? false
        : process.env.PGSSLMODE === 'require' || process.env.NODE_ENV === 'production'
          ? { rejectUnauthorized: false }
          : false,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
  : null

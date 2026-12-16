import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } },
  },
  preview: { host: '0.0.0.0', proxy: {} },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return
          if (id.includes('/recharts/') || id.includes('/d3-')) return 'charts'
          if (id.includes('/@turf/')) return 'spatial'
          if (id.includes('/leaflet') || id.includes('/react-leaflet') || id.includes('/@react-leaflet/')) return 'mapping'
        },
      },
    },
  },
})

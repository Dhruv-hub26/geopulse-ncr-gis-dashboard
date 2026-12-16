import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { isAxiosError } from 'axios'
import { fetchIncidents, fetchNearby } from '../services/api'
import type { IncidentQuery, IncidentResponse, ResponseRecord } from '../types'

interface IncidentsState {
  items: ResponseRecord[]
  total: number
  page: number
  limit: number
  category: string
  severity: string
  search: string
  mode: 'demo' | 'postgis' | 'checking'
  loading: boolean
  error: string | null
}

const initialState: IncidentsState = {
  items: [],
  total: 0,
  page: 1,
  limit: 10,
  category: 'All',
  severity: 'All',
  search: '',
  mode: 'checking',
  loading: false,
  error: null,
}

export const loadIncidents = createAsyncThunk<IncidentResponse, IncidentQuery | undefined>(
  'incidents/load',
  async (query = {}, { signal, rejectWithValue }) => {
    try {
      return await fetchIncidents(query, signal)
    } catch (error) {
      if (isAxiosError(error) && error.code === 'ERR_CANCELED') throw error
      return rejectWithValue(error instanceof Error ? error.message : 'Unable to load incidents')
    }
  },
)

export const loadNearby = createAsyncThunk<IncidentResponse, {
  latitude: number
  longitude: number
  radiusKm: number
  category?: string
  severity?: string
  search?: string
}>(
  'incidents/nearby',
  async (query, { signal, rejectWithValue }) => {
    try {
      return await fetchNearby(query, signal)
    } catch (error) {
      if (isAxiosError(error) && error.code === 'ERR_CANCELED') throw error
      return rejectWithValue(error instanceof Error ? error.message : 'Unable to complete proximity search')
    }
  },
)

const incidentsSlice = createSlice({
  name: 'incidents',
  initialState,
  reducers: {
    setCategory(state, action: PayloadAction<string>) { state.category = action.payload; state.page = 1 },
    setSeverity(state, action: PayloadAction<string>) { state.severity = action.payload; state.page = 1 },
    setSearch(state, action: PayloadAction<string>) { state.search = action.payload; state.page = 1 },
    setPage(state, action: PayloadAction<number>) { state.page = action.payload },
    clearError(state) { state.error = null },
  },
  extraReducers(builder) {
    builder
      .addCase(loadIncidents.pending, (state) => { state.loading = true; state.error = null })
      .addCase(loadIncidents.fulfilled, (state, action) => {
        state.loading = false
        state.items = action.payload.items
        state.total = action.payload.total
        state.mode = action.payload.mode
      })
      .addCase(loadIncidents.rejected, (state, action) => {
        if (action.meta.aborted) return
        state.loading = false
        state.error = String(action.payload ?? action.error.message ?? 'Incident request failed')
      })
      .addCase(loadNearby.pending, (state) => { state.loading = true; state.error = null })
      .addCase(loadNearby.fulfilled, (state, action) => {
        state.loading = false
        state.items = action.payload.items
        state.total = action.payload.total
        state.mode = action.payload.mode
        state.page = 1
      })
      .addCase(loadNearby.rejected, (state, action) => {
        if (action.meta.aborted) return
        state.loading = false
        state.error = String(action.payload ?? action.error.message ?? 'Proximity request failed')
      })
  },
})

export const { setCategory, setSeverity, setSearch, setPage, clearError } = incidentsSlice.actions
export default incidentsSlice.reducer

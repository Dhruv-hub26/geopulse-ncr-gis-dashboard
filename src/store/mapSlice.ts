import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { BaseLayerId, LayerId, SpatialBounds } from '../types'

interface MapState {
  bounds: SpatialBounds | null
  baseLayer: BaseLayerId
  layers: Record<LayerId, boolean>
  selectedId: string | null
  proximity: { latitude: number; longitude: number; radiusKm: number } | null
  projection: 'WGS84' | 'Web Mercator'
  cursor: { latitude: number; longitude: number } | null
  searchAsMove: boolean
}

const initialState: MapState = {
  bounds: null,
  baseLayer: 'dark',
  layers: { zones: true, corridors: true, incidents: true },
  selectedId: null,
  proximity: null,
  projection: 'WGS84',
  cursor: null,
  searchAsMove: false,
}

const mapSlice = createSlice({
  name: 'map',
  initialState,
  reducers: {
    setBounds(state, action: PayloadAction<SpatialBounds>) { state.bounds = action.payload },
    setBaseLayer(state, action: PayloadAction<BaseLayerId>) { state.baseLayer = action.payload },
    setLayerVisibility(state, action: PayloadAction<{ layer: LayerId; visible: boolean }>) {
      state.layers[action.payload.layer] = action.payload.visible
    },
    setSelectedId(state, action: PayloadAction<string | null>) { state.selectedId = action.payload },
    setProximity(state, action: PayloadAction<MapState['proximity']>) { state.proximity = action.payload },
    setProjection(state, action: PayloadAction<MapState['projection']>) { state.projection = action.payload },
    setCursor(state, action: PayloadAction<MapState['cursor']>) { state.cursor = action.payload },
    setSearchAsMove(state, action: PayloadAction<boolean>) { state.searchAsMove = action.payload },
  },
})

export const {
  setBounds, setBaseLayer, setLayerVisibility, setSelectedId, setProximity,
  setProjection, setCursor, setSearchAsMove,
} = mapSlice.actions
export default mapSlice.reducer

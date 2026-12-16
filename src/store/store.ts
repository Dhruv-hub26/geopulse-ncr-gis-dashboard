import { configureStore } from '@reduxjs/toolkit'
import incidentsReducer from './incidentsSlice'
import mapReducer from './mapSlice'

export const store = configureStore({
  reducer: { incidents: incidentsReducer, map: mapReducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: { ignoredActionPaths: ['meta.arg', 'meta.baseQueryMeta'] } }),
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch

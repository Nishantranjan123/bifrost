// ══════════════════════════════════════════════════════════════════════════════
//  §2  GLOBAL MAP STATE CONTEXT
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { createContext, useContext, useState } from "react";
import { MapGlobalState } from "../types";

interface MapStateCtxValue {
    mapState: MapGlobalState;
    setMapState: React.Dispatch<React.SetStateAction<MapGlobalState>>;
}

export const MapStateContext = createContext<MapStateCtxValue | null>(null);

const DEFAULT_STATE: MapGlobalState = {
    center: { lat: 20.5, lng: 88.0 },
    bounds: { north: 24.5, south: 16.5, east: 93.5, west: 82.5 },
    zoom: 7.5,
};

export function MapStateProvider({ children }: { children: React.ReactNode }) {
    const [mapState, setMapState] = useState<MapGlobalState>(DEFAULT_STATE);
    return (
        <MapStateContext.Provider value={{ mapState, setMapState }}>
            {children}
        </MapStateContext.Provider>
    );
}

export function useMapGlobalState(): MapStateCtxValue {
    const ctx = useContext(MapStateContext);
    if (!ctx) throw new Error('useMapGlobalState must be inside <MapStateProvider>');
    return ctx;
}
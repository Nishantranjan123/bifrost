'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';

export type MapPanelKey =
    | 'vessels'
    | 'charts'
    | 'weather'
    | 'zones'
    | 'military'
    | 'contacts'
    | 'mission'
    | 'intel'
    | 'metoc'
    | 'sitrep'
    | 'rings'
    | 'roe'
    | null;

interface MapSidebarContextValue {
    activePanel: MapPanelKey;
    setActivePanel: (panel: MapPanelKey) => void;
    togglePanel: (panel: MapPanelKey) => void;
}

const MapSidebarContext = createContext<MapSidebarContextValue | null>(null);

export function MapSidebarProvider({ children }: { children: React.ReactNode }) {
    const [activePanel, setActivePanel] = useState<MapPanelKey>(null);
    const togglePanel = useCallback((panel: MapPanelKey) => {
        setActivePanel(prev => (prev === panel ? null : panel));
    }, []);
    return (
        <MapSidebarContext.Provider value={{ activePanel, setActivePanel, togglePanel }}>
            {children}
        </MapSidebarContext.Provider>
    );
}

export function useMapSidebar(): MapSidebarContextValue {
    const ctx = useContext(MapSidebarContext);
    if (!ctx) throw new Error('useMapSidebar must be inside <MapSidebarProvider>');
    return ctx;
}

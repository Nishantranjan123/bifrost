// ══════════════════════════════════════════════════════════════════════════════
//  §26  NIGHT VISION MODE  (v6 NEW)
//  Applies a phosphor-green tint overlay and dims raster layers.
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useEffect, useState } from "react";

export function useNightVision(map: maplibregl.Map | null) {
    const [nvg, setNvg] = useState(false);

    useEffect(() => {
        if (!map || !map.isStyleLoaded()) return;
        const opacity = nvg ? 0.22 : 0.68;
        if (map.getLayer('osm-sea-lyr')) {
            map.setPaintProperty('osm-sea-lyr', 'raster-opacity', opacity);
        }
    }, [map, nvg]);

    return { nvg, setNvg };
}
// ══════════════════════════════════════════════════════════════════════════════
//  §28e  COORD COPY / LOCATION DROP TOOL  (v7 NEW)
//  Two special cursor modes: copy coords to clipboard, or drop a named pin
// ══════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from "react";
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

export type SpecialCursorMode = 'coord-copy' | 'loc-drop' | null;

interface DroppedPin { id: string; lat: number; lng: number; label: string; time: string; }
export const DROPPED_SRC = 'src-dropped-pins';   // kept for legacy ref; not used for rendering anymore

/** Creates the teardrop SVG string for a location marker */
export function pinSVG(label: string): string {
    return `
<div style="display:flex;flex-direction:column;align-items:center;cursor:default;pointer-events:none">
  <svg width="28" height="38" viewBox="0 0 28 38" xmlns="http://www.w3.org/2000/svg">
    <path d="M14 0 C6.27 0 0 6.27 0 14 C0 24.5 14 38 14 38 C14 38 28 24.5 28 14 C28 6.27 21.73 0 14 0Z"
          fill="#ff44cc" stroke="#ffffff" stroke-width="1.5"/>
    <circle cx="14" cy="13" r="5" fill="#ffffff" opacity="0.9"/>
  </svg>
  <div style="background:rgba(4,10,8,0.92);color:#ff44cc;font-family:'Courier New',monospace;font-size:9px;font-weight:700;padding:1px 5px;border:1px solid rgba(255,68,204,0.5);border-radius:3px;margin-top:2px;white-space:nowrap;letter-spacing:.06em;">${label}</div>
</div>`;
}

/**
 * useDroppedPins – v9 FIX
 * Uses maplibregl.Marker (HTML overlay) instead of GeoJSON symbol layer,
 * which avoids all image-registration timing issues and is always visible.
 */
export function useDroppedPins(map: maplibregl.Map | null) {
    const [pins, setPins] = useState<DroppedPin[]>([]);
    const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());

    // Sync markers to map whenever pins or map changes
    useEffect(() => {
        if (!map) return;

        // Add any new pins that don't yet have a marker
        pins.forEach(p => {
            if (markersRef.current.has(p.id)) return;

            const el = document.createElement('div');
            el.innerHTML = pinSVG(p.label);

            const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
                .setLngLat([p.lng, p.lat])
                .addTo(map);

            // Click on marker → copy coords
            el.addEventListener('click', (ev) => {
                ev.stopPropagation();
                navigator.clipboard.writeText(`${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`);
            });

            markersRef.current.set(p.id, marker);
        });

        // Remove markers whose pins have been deleted
        const currentIds = new Set(pins.map(p => p.id));
        markersRef.current.forEach((marker, id) => {
            if (!currentIds.has(id)) {
                marker.remove();
                markersRef.current.delete(id);
            }
        });
    }, [map, pins]);

    // Remove all markers when the map is torn down
    useEffect(() => {
        return () => {
            markersRef.current.forEach(m => m.remove());
            markersRef.current.clear();
        };
    }, [map]);

    const addPin = useCallback((lat: number, lng: number) => {
        setPins(prev => {
            const label = `P${prev.length + 1}`;
            return [...prev, { id: crypto.randomUUID(), lat, lng, label, time: new Date().toISOString().slice(11, 16) }];
        });
    }, []);

    const clearPins = useCallback(() => {
        markersRef.current.forEach(m => m.remove());
        markersRef.current.clear();
        setPins([]);
    }, []);

    return { pins, addPin, clearPins };
}
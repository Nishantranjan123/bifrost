// ══════════════════════════════════════════════════════════════════════════════
//  §28a  NAUTICAL OVERLAY PANEL  (v7 NEW)
//  5 nautical chart overlays useful to Indian Coast Guard
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useCallback, useRef, useState } from "react";
import { HUDBOX, STYLES } from "../constants";
import { ToggleSwitch } from "./legend";

export interface NauticalOverlaySpec {
    id: string; label: string; desc: string; color: string;
    tileUrl: string; opacity: number; maxzoom?: number;
}

/**
 * Nautical overlay specs – each uses a genuinely distinct tile source.
 *
 * ESRI REST tile order is {z}/{y}/{x} (row/col), NOT {z}/{x}/{y}.
 * OpenSeaMap uses {z}/{x}/{y}.
 *
 * 'sea-marks' is special: it controls the EXISTING osm-sea-lyr opacity
 * instead of adding a duplicate source (they share the same tiles).
 */
export const NAUTICAL_OVERLAYS: NauticalOverlaySpec[] = [
    {
        // ESRI World Ocean Base – full nautical chart style rendering (deep-blue ocean, depth zones)
        id: 'ocean-base',
        label: 'Nautical Chart View',
        desc: 'ESRI World Ocean Base – chart-style ocean depth & coastal rendering',
        color: '#bb44ff',
        tileUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
        opacity: 0.82,
    },
    {
        // ESRI World Transportation – shipping lanes, port access channels, road network
        id: 'tss',
        label: 'Traffic Sep. Scheme',
        desc: 'IMO shipping lanes, traffic separation & port approach channels (ESRI Transportation)',
        color: '#ffd700',
        tileUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        opacity: 0.75,
    }
];

const OSM_SEA_BASE_OPACITY = 0.68;  // default opacity of the always-on osm-sea-lyr

export function useNauticalOverlays(map: maplibregl.Map | null) {
    const [active, setActive] = useState<Record<string, boolean>>(() =>
        Object.fromEntries(NAUTICAL_OVERLAYS.map(o => [o.id, false]))
    );
    const added = useRef<Set<string>>(new Set());

    const toggle = useCallback((id: string) => {
        if (!map) return;
        setActive(prev => {
            const next = { ...prev, [id]: !prev[id] };
            const spec = NAUTICAL_OVERLAYS.find(o => o.id === id);
            if (!spec) return next;

            // ── Special case: 'sea-marks' controls the existing osm-sea-lyr ──
            if (spec.tileUrl === '__OSM_SEA_LAYER__') {
                if (map.getLayer('osm-sea-lyr')) {
                    map.setPaintProperty('osm-sea-lyr', 'raster-opacity',
                        next[id] ? spec.opacity : OSM_SEA_BASE_OPACITY);
                }
                return next;
            }

            const srcId = `nautical-src-${id}`;
            const lyrId = `nautical-lyr-${id}`;

            // ── Detect style change: if source was cleared by setStyle(), reset the added ref ──
            const sourceExists = map.getSource(srcId);
            if (!sourceExists && added.current.has(id)) {
                added.current.delete(id);
            }

            if (!added.current.has(id)) {
                try {
                    if (!map.getSource(srcId)) {
                        map.addSource(srcId, {
                            type: 'raster',
                            tiles: [spec.tileUrl],
                            tileSize: 256,
                            maxzoom: spec.maxzoom ?? 18,
                            attribution: id === 'admiralty' ? '© OpenSeaMap' : '© Esri',
                        });
                    }
                    if (!map.getLayer(lyrId)) {
                        map.addLayer({
                            id: lyrId, type: 'raster', source: srcId,
                            paint: { 'raster-opacity': spec.opacity },
                        });
                    }
                    added.current.add(id);
                } catch (err) {
                    console.warn(`[nautical] failed to add overlay ${id}:`, err);
                }
            } else {
                if (map.getLayer(lyrId)) {
                    map.setLayoutProperty(lyrId, 'visibility', next[id] ? 'visible' : 'none');
                }
            }
            return spec.id === 'tss' ? prev : next;
        });
    }, [map]);

    return { active, toggle };
}

export function NauticalOverlayPanel({ active, onToggle, style, setStyle }: { active: Record<string, boolean>; onToggle: (id: string) => void, style: string, setStyle: (s: string) => void }) {
    const [open, setOpen] = useState(false);
    const anyActive = Object.values(active).some(Boolean);
    // Overlays that only display content at higher zoom levels
    const zoomDependent = new Set(['sea-marks', 'admiralty']);
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: anyActive ? '#00c8ff' : '#444', border: `1px solid ${anyActive ? 'rgba(0,200,255,0.45)' : 'rgba(255,255,255,0.1)'}` }}>
                ⚓ CHARTS {anyActive && <span style={{ color: '#00c8ff', fontSize: 7, marginLeft: 2 }}>●</span>} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 272 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Nautical Chart Overlays</div>
                    {STYLES.map(o => (
                        <div key={o.name} className="flex items-start gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <ToggleSwitch on={o.style === style} onClick={() => setStyle(o.style)} />
                            <div className="flex-1 min-w-0">
                                <div style={{ color: '#666', fontSize: 8.5, fontWeight: 700 }}>{o.label}</div>
                                {/* <div style={{ color: active[o.id] ? o.color : '#666', fontSize: 8.5, fontWeight: 700 }}>{o.label}</div> */}
                                <div style={{ color: '#444', fontSize: 7, lineHeight: 1.4 }}>{o.name}</div>
                                {/* {zoomDependent.has(o.id) && (
                                    <div style={{ color: '#555', fontSize: 6.5, marginTop: 1 }}>⚠ symbols visible at zoom ≥ 10</div>
                                )} */}
                            </div>
                        </div>
                    ))}
                    {NAUTICAL_OVERLAYS.filter(o => o.id !== 'tss').map(o => (
                        <div key={o.id} className="flex items-start gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <ToggleSwitch on={active[o.id]} onClick={() => onToggle(o.id)} />
                            <div className="flex-1 min-w-0">
                                <div style={{ color: active[o.id] ? o.color : '#666', fontSize: 8.5, fontWeight: 700 }}>{o.label}</div>
                                <div style={{ color: '#444', fontSize: 7, lineHeight: 1.4 }}>{o.desc}</div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
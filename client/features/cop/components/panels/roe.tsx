// ══════════════════════════════════════════════════════════════════════════════
//  §27  ROE / ALERT ZONE OVERLAY  (v6 NEW)
//  Named colored polygon overlays for ROE sectors (GREEN / AMBER / RED).
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_FC, HUDBOX, RINGS_SRC } from "../../constants";

type ROELevel = 'GREEN' | 'AMBER' | 'RED';
const ROE_COLOR: Record<ROELevel, string> = { GREEN: '#22ff88', AMBER: '#ffd700', RED: '#ff2244' };
interface ROEZone { id: string; name: string; level: ROELevel; feature: GeoJSON.Feature; }

const ROE_SRC = 'src-roe-zones';

export function useROEZones(map: maplibregl.Map | null) {
    const [zones, setZones] = useState<ROEZone[]>([]);
    const srcReady = useRef(false);

    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && (!map.getSource(RINGS_SRC) || !map.getLayer('lyr-rings-line') || !map.getLayer('lyr-rings-fill') || !map.getLayer('lyr-rings-label'))) {
                srcReady.current = false;
            }
            if (!srcReady.current) {
                map.addSource(ROE_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-roe-fill', type: 'fill', source: ROE_SRC, paint: { 'fill-color': ['match', ['get', 'level'], 'GREEN', '#22ff88', 'AMBER', '#ffd700', 'RED', '#ff2244', '#888'], 'fill-opacity': 0.07 } });
                map.addLayer({ id: 'lyr-roe-line', type: 'line', source: ROE_SRC, paint: { 'line-color': ['match', ['get', 'level'], 'GREEN', '#22ff88', 'AMBER', '#ffd700', 'RED', '#ff2244', '#888'], 'line-width': 1.2, 'line-opacity': 0.55, 'line-dasharray': [4, 2] } });
                map.addLayer({ id: 'lyr-roe-label', type: 'symbol', source: ROE_SRC, layout: { 'text-field': ['concat', ['get', 'name'], '\n', ['get', 'level']], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-anchor': 'center' }, paint: { 'text-color': ['match', ['get', 'level'], 'GREEN', '#22ff88', 'AMBER', '#ffd700', 'RED', '#ff2244', '#888'], 'text-halo-color': '#000', 'text-halo-width': 1.5, 'text-opacity': 0.75 } });
                srcReady.current = true;
            }
            const fc: GeoJSON.FeatureCollection = {
                type: 'FeatureCollection',
                features: zones.map(z => ({ ...z.feature, properties: { ...z.feature.properties, name: z.name, level: z.level, id: z.id } }))
            };
            (map.getSource(ROE_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, zones]);

    const addZone = useCallback((z: Omit<ROEZone, 'id'>) => {
        setZones(prev => [...prev, { ...z, id: crypto.randomUUID() }]);
    }, []);
    const removeZone = useCallback((id: string) => setZones(prev => prev.filter(z => z.id !== id)), []);
    return { zones, addZone, removeZone };
}

export function ROEPanel({ zones, onRemove }: { zones: ROEZone[]; onRemove: (id: string) => void }) {
    const [open, setOpen] = useState(false);

    // Demo: add pre-defined ROE zones on first render
    const demoAdded = useRef(false);

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#ffd700', border: '1px solid rgba(255,215,0,0.3)' }}>
                ⚠ ROE ({zones.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 240 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>ROE Zones</div>
                    {zones.length === 0 && <div className="px-3 py-3 text-zinc-600 text-[7.5px]">No ROE zones defined.<br />Draw a polygon and assign ROE level.</div>}
                    {zones.map(z => (
                        <div key={z.id} className="flex items-center px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <span style={{ width: 8, height: 8, borderRadius: 2, background: ROE_COLOR[z.level], marginRight: 6, flexShrink: 0 }} />
                            <div className="flex-1">
                                <div className="text-white" style={{ fontSize: 8.5 }}>{z.name}</div>
                                <div style={{ color: ROE_COLOR[z.level], fontSize: 7 }}>{z.level}</div>
                            </div>
                            <button onClick={() => onRemove(z.id)} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10 }}>✕</button>
                        </div>
                    ))}
                    <div className="px-3 py-2 text-zinc-600 text-[7px] leading-snug">
                        Use polygon tool + assign ROE level via context menu (planned v7).
                    </div>
                </div>
            )}
        </div>
    );
}
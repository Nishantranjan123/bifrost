// ══════════════════════════════════════════════════════════════════════════════
//  §22  RANGE RINGS  (v6 NEW)
//  Concentric NM rings rendered as GeoJSON circles on the map.
//  Default center = current map center; interval & count configurable.
// ══════════════════════════════════════════════════════════════════════════════
'use client'

import { useEffect, useRef, useState } from "react";
import { EMPTY_FC, HUDBOX, RINGS_SRC } from "../../constants";
import { circlePoly, destPt } from "../geo-desy";
import { ToggleSwitch } from "../legend";

interface RingConfig { enabled: boolean; center: [number, number] | null; intervalNm: number; count: number; locked: boolean; }

export function useRangeRings(map: maplibregl.Map | null, mapCenter: { lat: number; lng: number }) {
    const [cfg, setCfg] = useState<RingConfig>({ enabled: false, center: null, intervalNm: 50, count: 4, locked: false });
    const srcReady = useRef(false);

    const effectiveCenter: [number, number] = cfg.center ?? [mapCenter.lng, mapCenter.lat];

    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && (!map.getSource(RINGS_SRC) || !map.getLayer('lyr-rings-line') || !map.getLayer('lyr-rings-fill') || !map.getLayer('lyr-rings-label'))) {
                srcReady.current = false;
            }
            if (!srcReady.current) {
                map.addSource(RINGS_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-rings-fill', type: 'fill', source: RINGS_SRC, paint: { 'fill-color': '#22ff88', 'fill-opacity': 0.01 } });
                map.addLayer({ id: 'lyr-rings-line', type: 'line', source: RINGS_SRC, paint: { 'line-color': '#22ff88', 'line-width': 0.6, 'line-opacity': 0.35, 'line-dasharray': [6, 3] } });
                map.addLayer({ id: 'lyr-rings-label', type: 'symbol', source: RINGS_SRC, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-anchor': 'left', 'text-offset': [0.3, 0] }, paint: { 'text-color': '#22ff88', 'text-opacity': 0.55, 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
                srcReady.current = true;
            }
            const vis = cfg.enabled ? 'visible' : 'none';
            if (map.getLayer('lyr-rings-fill')) map.setLayoutProperty('lyr-rings-fill', 'visibility', vis);
            if (map.getLayer('lyr-rings-line')) map.setLayoutProperty('lyr-rings-line', 'visibility', vis);
            if (map.getLayer('lyr-rings-label')) map.setLayoutProperty('lyr-rings-label', 'visibility', vis);
            if (!cfg.enabled) {
                (map.getSource(RINGS_SRC) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC);
                return;
            }
            const [lng, lat] = effectiveCenter;
            const features: GeoJSON.Feature[] = [];
            for (let i = 1; i <= cfg.count; i++) {
                const rNm = cfg.intervalNm * i;
                const rKm = rNm * 1.852;
                const ring = circlePoly([lng, lat], rKm, 128) as GeoJSON.Feature<GeoJSON.Polygon>;
                ring.properties = { label: `${rNm}nm`, rNm, rKm };
                features.push(ring);
                // Add a label point at the top of each ring
                const [lLng, lLat] = destPt([lng, lat], 0, rKm);
                features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lLng, lLat] }, properties: { label: `${rNm}nm` } });
            }
            (map.getSource(RINGS_SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, cfg, effectiveCenter, mapCenter]);

    return { cfg, setCfg, effectiveCenter };
}

export function RangeRingsPanel({ cfg, setCfg, center, mapCenter }: {
    cfg: RingConfig;
    setCfg: React.Dispatch<React.SetStateAction<RingConfig>>;
    center: [number, number];
    mapCenter: { lat: number; lng: number };
}) {
    const [open, setOpen] = useState(false);
    const INTERVALS = [5, 10, 25, 50, 100, 200];

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#22ff88', border: '1px solid rgba(34,255,136,0.3)' }}>
                ⊙ RNG RINGS {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 230 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Range Rings</div>
                    <div className="px-3 py-2 grid gap-2">
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Show rings</span>
                            <ToggleSwitch on={cfg.enabled} onClick={() => setCfg(c => ({ ...c, enabled: !c.enabled }))} />
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Center</span>
                            <span style={{ color: '#22ff88', fontSize: 8 }}>
                                {cfg.locked && cfg.center
                                    ? `${cfg.center[1].toFixed(2)}°N ${cfg.center[0].toFixed(2)}°E`
                                    : `${mapCenter.lat.toFixed(2)}°N ${mapCenter.lng.toFixed(2)}°E`}
                            </span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Lock center</span>
                            <ToggleSwitch on={cfg.locked} onClick={() => setCfg(c => ({ ...c, locked: !c.locked, center: !c.locked ? [mapCenter.lng, mapCenter.lat] : null }))} />
                        </div>
                        <div>
                            <div className="text-zinc-500 mb-1">Interval (nm)</div>
                            <div className="flex gap-1 flex-wrap">
                                {INTERVALS.map(iv => (
                                    <button key={iv} onClick={() => setCfg(c => ({ ...c, intervalNm: iv }))} style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, color: cfg.intervalNm === iv ? '#22ff88' : '#555', background: cfg.intervalNm === iv ? 'rgba(34,255,136,0.12)' : 'transparent', border: `1px solid ${cfg.intervalNm === iv ? 'rgba(34,255,136,0.5)' : 'rgba(255,255,255,0.07)'}` }}>{iv}</button>
                                ))}
                            </div>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Ring count</span>
                            <div className="flex gap-1">
                                {[2, 3, 4, 5, 6].map(n => (
                                    <button key={n} onClick={() => setCfg(c => ({ ...c, count: n }))} style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, color: cfg.count === n ? '#22ff88' : '#555', background: cfg.count === n ? 'rgba(34,255,136,0.12)' : 'transparent', border: `1px solid ${cfg.count === n ? 'rgba(34,255,136,0.5)' : 'rgba(255,255,255,0.07)'}` }}>{n}</button>
                                ))}
                            </div>
                        </div>
                        <div className="text-zinc-600 text-[7px]">
                            Max: {(cfg.intervalNm * cfg.count).toLocaleString()} nm · {(cfg.intervalNm * cfg.count * 1.852).toFixed(0)} km
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
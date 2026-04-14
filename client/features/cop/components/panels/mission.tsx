'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Waypoint } from "../../types";
import { EMPTY_FC, HUDBOX, MISSION_SRC, RINGS_SRC } from "../../constants";
import { bearing, distKm } from "../geo-desy";

export function useMission(map: maplibregl.Map | null) {
    const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
    const srcReady = useRef(false);

    useEffect(() => {
        if (!map) return;
        const syncToMap = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && (!map.getSource(RINGS_SRC) || !map.getLayer('lyr-rings-line') || !map.getLayer('lyr-rings-fill') || !map.getLayer('lyr-rings-label'))) {
                srcReady.current = false;
            }
            if (!srcReady.current) {
                map.addSource(MISSION_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-mission-line', type: 'line', source: MISSION_SRC, filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#ffee44', 'line-width': 1.6, 'line-dasharray': [5, 3], 'line-opacity': 0.85 } });
                map.addLayer({ id: 'lyr-mission-pts', type: 'circle', source: MISSION_SRC, filter: ['==', '$type', 'Point'], paint: { 'circle-color': '#ffee44', 'circle-radius': 5, 'circle-stroke-width': 1.5, 'circle-stroke-color': '#000', 'circle-opacity': 0.95 } });
                map.addLayer({ id: 'lyr-mission-labels', type: 'symbol', source: MISSION_SRC, filter: ['==', '$type', 'Point'], layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-anchor': 'bottom', 'text-offset': [0, -1] }, paint: { 'text-color': '#ffee44', 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
                srcReady.current = true;
            }
            const features: GeoJSON.Feature[] = [];
            if (waypoints.length >= 2) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: waypoints.map(w => [w.lng, w.lat]) }, properties: {} });
            waypoints.forEach((w, i) => { features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [w.lng, w.lat] }, properties: { label: `WP${i + 1}`, name: w.name } }); });
            (map.getSource(MISSION_SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) syncToMap(); else map.once('styledata', syncToMap);
    }, [map, waypoints]);

    const addWaypoint = useCallback((w: Omit<Waypoint, 'id'>) => { setWaypoints(prev => [...prev, { ...w, id: crypto.randomUUID() }]); }, []);
    const removeWaypoint = useCallback((id: string) => { setWaypoints(prev => prev.filter(w => w.id !== id)); }, []);
    const clearMission = useCallback(() => setWaypoints([]), []);
    return { waypoints, addWaypoint, removeWaypoint, clearMission };
}

export function MissionPanel({ waypoints, onAdd, onRemove, onClear }: { waypoints: Waypoint[]; onAdd: (w: Omit<Waypoint, 'id'>) => void; onRemove: (id: string) => void; onClear: () => void }) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState('');
    const [lat, setLat] = useState('');
    const [lng, setLng] = useState('');

    const legs = useMemo(() => {
        const result: { from: string; to: string; bearing: number; distNm: number; distKmVal: number }[] = [];
        for (let i = 0; i < waypoints.length - 1; i++) {
            const a = waypoints[i], b = waypoints[i + 1];
            const dk = distKm([a.lng, a.lat], [b.lng, b.lat]);
            result.push({ from: `WP${i + 1}`, to: `WP${i + 2}`, bearing: bearing([a.lng, a.lat], [b.lng, b.lat]), distNm: dk * 0.5399568, distKmVal: dk });
        }
        return result;
    }, [waypoints]);
    const totalNm = legs.reduce((s, l) => s + l.distNm, 0);

    const submit = () => {
        const la = parseFloat(lat), lo = parseFloat(lng);
        if (isNaN(la) || isNaN(lo)) return;
        onAdd({ lat: la, lng: lo, name: name || `WP${waypoints.length + 1}` });
        setName(''); setLat(''); setLng('');
    };

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#ffee44', border: '1px solid rgba(255,238,68,0.3)' }}>
                ⊸ MISSION ({waypoints.length} WPT) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 310, maxHeight: 380, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="flex justify-between items-center px-3 py-2 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span className="text-[7px] tracking-widest text-zinc-500 uppercase">Mission Planner</span>
                        {waypoints.length > 0 && <button onClick={onClear} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontFamily: '"Courier New",monospace', fontSize: 8 }}>CLEAR ALL</button>}
                    </div>
                    {waypoints.length > 0 && (
                        <div className="px-3 py-2">
                            {waypoints.map((w, i) => (
                                <div key={w.id} className="flex items-center gap-2 mb-1">
                                    <span style={{ color: '#ffee44', fontSize: 8, width: 24 }}>WP{i + 1}</span>
                                    <div className="flex-1"><div className="text-white" style={{ fontSize: 8.5 }}>{w.name}</div><div className="text-zinc-500" style={{ fontSize: 7.5 }}>{w.lat.toFixed(4)}°N · {w.lng.toFixed(4)}°E</div></div>
                                    <button onClick={() => onRemove(w.id)} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10 }}>✕</button>
                                </div>
                            ))}
                        </div>
                    )}
                    {legs.length > 0 && (
                        <div className="px-3 pb-2 border-t border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                            <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1">Route Legs</div>
                            {legs.map((l, i) => (
                                <div key={i} className="flex gap-2 text-zinc-400 mb-0.5" style={{ fontSize: 8 }}>
                                    <span style={{ color: '#ffee44' }}>{l.from}→{l.to}</span>
                                    <span>BRG {l.bearing.toFixed(0).padStart(3, '0')}°M</span>
                                    <span>{l.distNm.toFixed(1)} nm</span>
                                </div>
                            ))}
                            <div className="mt-1 text-zinc-300" style={{ fontSize: 8.5 }}>Total: <span style={{ color: '#ffee44' }}>{totalNm.toFixed(1)} nm</span></div>
                        </div>
                    )}
                    <div className="px-3 py-2">
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mb-1.5">Add Waypoint</div>
                        <input value={name} onChange={e => setName(e.target.value)} placeholder="Waypoint name" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <div className="flex gap-1 mb-2">
                            <input value={lat} onChange={e => setLat(e.target.value)} placeholder="Lat" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                            <input value={lng} onChange={e => setLng(e.target.value)} placeholder="Lng" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        </div>
                        <button onClick={submit} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(255,238,68,0.10)', border: '1px solid rgba(255,238,68,0.35)', borderRadius: 3, color: '#ffee44', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>+ ADD WAYPOINT</button>
                    </div>
                </div>
            )}
        </div>
    );
}
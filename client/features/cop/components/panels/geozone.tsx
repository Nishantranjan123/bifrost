// ══════════════════════════════════════════════════════════════════════════════
//  §28c  GEOFENCE ZONE MANAGER  (v8: right-click context menu support)
//  Drawn zones typed with military zone categories, stored in session or flagged permanent
// ══════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from "react";
import { HUDBOX } from "../../constants";
import { ToggleSwitch } from "../legend";

type GeoZoneType = 'RESTRICTED' | 'EXCLUSION' | 'SAR' | 'TRAINING' | 'PATROL' | 'SURVEILLANCE' | 'EMCON' | 'SIGINT' | 'MINESWEEP' | 'ADIZ';
const GEOZONE_COLOR: Record<GeoZoneType, string> = {
    RESTRICTED: '#ff2244', EXCLUSION: '#ff6600', SAR: '#22ff88', TRAINING: '#00c8ff',
    PATROL: '#ffd700', SURVEILLANCE: '#bb44ff', EMCON: '#ff44cc', SIGINT: '#ff8800',
    MINESWEEP: '#44ffee', ADIZ: '#ff9933',
};
const GEOZONE_ICON: Record<GeoZoneType, string> = {
    RESTRICTED: '⛔', EXCLUSION: '🚫', SAR: '⛑', TRAINING: '⊙', PATROL: '◈',
    SURVEILLANCE: '👁', EMCON: '📡', SIGINT: '⊕', MINESWEEP: '⚓', ADIZ: '✈',
};

interface GeoZone {
    id: string; name: string; type: GeoZoneType; permanent: boolean;
    feature: GeoJSON.Feature; createdAt: number; notes: string;
}

const GEOZONE_SRC = 'src-geozones';

export function useGeoZones(map: maplibregl.Map | null) {
    const [zones, setZones] = useState<GeoZone[]>([]);
    const srcReady = useRef(false);

    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (!srcReady.current) {
                map.addSource(GEOZONE_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
                map.addLayer({ id: 'lyr-geozones-fill', type: 'fill', source: GEOZONE_SRC, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.10 } });
                map.addLayer({ id: 'lyr-geozones-line', type: 'line', source: GEOZONE_SRC, paint: { 'line-color': ['get', 'color'], 'line-width': 1.4, 'line-opacity': 0.75, 'line-dasharray': [4, 2] } });
                map.addLayer({ id: 'lyr-geozones-label', type: 'symbol', source: GEOZONE_SRC, layout: { 'text-field': ['concat', ['get', 'icon'], ' ', ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 9, 'text-anchor': 'center' }, paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#000', 'text-halo-width': 1.5, 'text-opacity': 0.85 } });
                srcReady.current = true;
            }
            const fc: GeoJSON.FeatureCollection = {
                type: 'FeatureCollection',
                features: zones.map(z => ({
                    ...z.feature,
                    properties: { ...z.feature.properties, name: z.name, type: z.type, id: z.id, color: GEOZONE_COLOR[z.type], icon: GEOZONE_ICON[z.type] }
                }))
            };
            (map.getSource(GEOZONE_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, zones]);

    const addZone = useCallback((z: Omit<GeoZone, 'id' | 'createdAt'>) => {
        setZones(prev => [...prev, { ...z, id: crypto.randomUUID(), createdAt: Date.now() }]);
    }, []);
    const removeZone = useCallback((id: string) => setZones(prev => prev.filter(z => z.id !== id)), []);
    return { zones, addZone, removeZone };
}

// ── v8 NEW: Right-click context menu for drawn zones ───────────────────────

export interface ZoneCtxMenuState {
    x: number; y: number;
    feature: GeoJSON.Feature;
}

export function ZoneContextMenu({
    ctx, onCommit, onClose,
}: {
    ctx: ZoneCtxMenuState;
    onCommit: (z: Omit<GeoZone, 'id' | 'createdAt'>) => void;
    onClose: () => void;
}) {
    const [name, setName] = useState('');
    const [type, setType] = useState<GeoZoneType>('RESTRICTED');
    const [notes, setNotes] = useState('');
    const [permanent, setPermanent] = useState(false);

    const commit = () => {
        onCommit({
            name: name || `${type}-${Date.now().toString(36).slice(-4).toUpperCase()}`,
            type, feature: ctx.feature, permanent, notes,
        });
        onClose();
    };

    return (
        <div
            style={{
                position: 'absolute', left: ctx.x, top: ctx.y, zIndex: 60,
                ...HUDBOX, width: 260, fontFamily: '"Courier New",monospace', fontSize: 8.5,
                border: `1px solid ${GEOZONE_COLOR[type]}55`,
            }}
            onContextMenu={e => e.preventDefault()}
        >
            <div style={{ padding: '6px 10px 4px', borderBottom: '1px solid rgba(255,255,255,0.08)', color: '#22ff88', fontSize: 7, letterSpacing: '.18em', textTransform: 'uppercase' }}>
                ⛶ ASSIGN ZONE TYPE
                <button onClick={onClose} style={{ float: 'right', background: 'none', border: 'none', color: '#555', cursor: 'pointer', fontSize: 10 }}>✕</button>
            </div>
            {/* Type picker */}
            <div style={{ padding: '6px 10px', display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                {(Object.keys(GEOZONE_COLOR) as GeoZoneType[]).map(t => (
                    <button key={t} onClick={() => setType(t)} style={{
                        cursor: 'pointer', padding: '2px 5px', borderRadius: 3,
                        fontFamily: '"Courier New",monospace', fontSize: 6.5,
                        color: GEOZONE_COLOR[t],
                        background: type === t ? `${GEOZONE_COLOR[t]}22` : 'transparent',
                        border: `1px solid ${type === t ? GEOZONE_COLOR[t] + '88' : 'rgba(255,255,255,0.07)'}`,
                    }}>{GEOZONE_ICON[t]} {t}</button>
                ))}
            </div>
            {/* Name */}
            <div style={{ padding: '0 10px 6px' }}>
                <input value={name} onChange={e => setName(e.target.value)} placeholder="Zone name (auto if blank)"
                    style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', boxSizing: 'border-box' }} />
                <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes / ROE…" rows={2}
                    style={{ width: '100%', marginBottom: 5, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'none', boxSizing: 'border-box' }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <ToggleSwitch on={permanent} onClick={() => setPermanent(p => !p)} />
                    <span style={{ color: '#555', fontSize: 7.5 }}>Flag as permanent</span>
                </div>
                <button onClick={commit} style={{
                    cursor: 'pointer', width: '100%', padding: '4px',
                    background: `${GEOZONE_COLOR[type]}22`,
                    border: `1px solid ${GEOZONE_COLOR[type]}66`,
                    borderRadius: 3, color: GEOZONE_COLOR[type],
                    fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em',
                }}>✓ COMMIT {type} ZONE</button>
            </div>
        </div>
    );
}

export function GeoZonePanel({ zones, onAdd, onRemove, lastDrawnFeature }: {
    zones: GeoZone[]; onAdd: (z: Omit<GeoZone, 'id' | 'createdAt'>) => void;
    onRemove: (id: string) => void; lastDrawnFeature: GeoJSON.Feature | null;
}) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState('');
    const [type, setType] = useState<GeoZoneType>('RESTRICTED');
    const [notes, setNotes] = useState('');
    const [permanent, setPermanent] = useState(false);

    const commit = () => {
        if (!lastDrawnFeature) return;
        onAdd({ name: name || `${type}-${Date.now().toString(36).slice(-4).toUpperCase()}`, type, feature: lastDrawnFeature, permanent, notes });
        setName(''); setNotes('');
    };

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#ff6600', border: '1px solid rgba(255,102,0,0.3)' }}>
                ⛶ ZONES ({zones.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 290, maxHeight: 420, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Geofence Zones</div>
                    {zones.length === 0 && <div className="px-3 py-3 text-zinc-600 text-[7.5px]">No zones defined. Draw a polygon or circle then assign type below.</div>}
                    <div style={{ maxHeight: 160, overflowY: 'auto' }}>
                        {zones.map(z => (
                            <div key={z.id} className="flex items-center px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)', cursor: 'pointer' }}
                                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.03)')}
                                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                <span style={{ fontSize: 12, marginRight: 6, flexShrink: 0 }}>{GEOZONE_ICON[z.type]}</span>
                                <div className="flex-1 min-w-0">
                                    <div style={{ color: GEOZONE_COLOR[z.type], fontSize: 8.5, fontWeight: 700 }}>{z.name}</div>
                                    <div className="text-zinc-500" style={{ fontSize: 7 }}>{z.type} · {z.permanent ? '🔒 PERM' : '⏳ SESSION'}</div>
                                </div>
                                <button onClick={() => onRemove(z.id)} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10 }}>✕</button>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-3 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Assign Zone to Last Drawn Shape</div>
                        <div className="flex flex-wrap gap-1 mb-2">
                            {(Object.keys(GEOZONE_COLOR) as GeoZoneType[]).map(t => (
                                <button key={t} onClick={() => setType(t)} style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 6.5, color: GEOZONE_COLOR[t], background: type === t ? `${GEOZONE_COLOR[t]}18` : 'transparent', border: `1px solid ${type === t ? GEOZONE_COLOR[t] + '66' : 'rgba(255,255,255,0.07)'}` }}>{GEOZONE_ICON[t]} {t}</button>
                            ))}
                        </div>
                        <input value={name} onChange={e => setName(e.target.value)} placeholder="Zone name (auto if blank)" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes / ROE description…" rows={2} style={{ width: '100%', marginBottom: 6, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'none' }} />
                        <div className="flex items-center gap-2 mb-2">
                            <ToggleSwitch on={permanent} onClick={() => setPermanent(p => !p)} />
                            <span className="text-zinc-500 text-[7.5px]">Flag as permanent (persists session)</span>
                        </div>
                        <button onClick={commit} disabled={!lastDrawnFeature} style={{ cursor: lastDrawnFeature ? 'pointer' : 'not-allowed', width: '100%', padding: '4px', background: lastDrawnFeature ? `${GEOZONE_COLOR[type]}18` : 'rgba(255,255,255,0.03)', border: `1px solid ${lastDrawnFeature ? GEOZONE_COLOR[type] + '55' : 'rgba(255,255,255,0.07)'}`, borderRadius: 3, color: lastDrawnFeature ? GEOZONE_COLOR[type] : '#444', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                            {lastDrawnFeature ? `+ COMMIT ${type} ZONE` : 'DRAW A SHAPE FIRST'}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
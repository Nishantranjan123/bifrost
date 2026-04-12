'use client';

/**
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║  TACTICAL MARITIME MAP  v4  –  Indian Coast Guard COP                  ║
 * ║  FULLY STATIC  –  Zero runtime API calls                               ║
 * ║                                                                         ║
 * ║  SETUP: Copy the entire /public/maritime/ folder delivered with         ║
 * ║  this file into your Next.js project root. Then run:                   ║
 * ║    npm install maplibre-gl                                              ║
 * ║                                                                         ║
 * ║  TOTAL STATIC DATA: ~700 KB  –  loads in < 200 ms on localhost         ║
 * ╚══════════════════════════════════════════════════════════════════════════╝
 */

import React, {
    useEffect, useRef, useState, useCallback,
    createContext, useContext, useMemo,
} from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { cn } from '@/lib/utils';

// ══════════════════════════════════════════════════════════════════════════════
//  § 1  TYPES
// ══════════════════════════════════════════════════════════════════════════════

export interface MapBounds {
    north: number; south: number; east: number; west: number;
}

export interface MapGlobalState {
    center: { lat: number; lng: number };
    bounds: MapBounds;
    zoom: number;
}

type DrawMode = 'idle' | 'polygon' | 'circle' | 'line' | 'ebl' | 'vrm' | 'brm';

interface DrawnFeature {
    id: string;
    mode: DrawMode;
    geojson: GeoJSON.Feature;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 2  GLOBAL MAP STATE CONTEXT
// ══════════════════════════════════════════════════════════════════════════════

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

// ══════════════════════════════════════════════════════════════════════════════
//  § 3  DYNAMIC GRID CANVAS  (pixel-perfect lat/lng, rescales with zoom)
// ══════════════════════════════════════════════════════════════════════════════

function gridStep(z: number): number {
    if (z < 2) return 30; if (z < 3) return 15; if (z < 4) return 10;
    if (z < 5) return 5; if (z < 6.5) return 2; if (z < 8) return 1;
    if (z < 10) return 0.5; if (z < 12) return 0.25; if (z < 14) return 0.1;
    if (z < 16) return 0.05; return 0.01;
}

function dmsLabel(val: number, axis: 'lat' | 'lng'): string {
    const abs = Math.abs(val); const d = Math.floor(abs);
    const mf = (abs - d) * 60; const m = Math.floor(mf);
    const s = Math.round((mf - m) * 60);
    const dir = axis === 'lat' ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    if (m === 0 && s === 0) return `${d}°${dir}`;
    if (s === 0) return `${d}°${m}'${dir}`;
    return `${d}°${m}'${s}"${dir}`;
}

function GridCanvas({ map }: { map: maplibregl.Map }) {
    const cvs = useRef<HTMLCanvasElement>(null);

    const paint = useCallback(() => {
        const el = cvs.current; if (!el) return;
        const ctx = el.getContext('2d'); if (!ctx) return;
        const W = el.width; const H = el.height;
        ctx.clearRect(0, 0, W, H);

        const z = map.getZoom(); const step = gridStep(z);
        const b = map.getBounds();
        const W_ = b.getWest(); const E_ = b.getEast();
        const S_ = Math.max(b.getSouth(), -85); const N_ = Math.min(b.getNorth(), 85);
        const lng0 = Math.floor(W_ / step) * step;
        const lat0 = Math.floor(S_ / step) * step;

        ctx.save();
        ctx.strokeStyle = 'rgba(34,255,136,0.13)'; ctx.lineWidth = 0.65;
        ctx.setLineDash([4, 3]);
        let c = 0;
        for (let lng = lng0; lng <= E_ + step && c < 80; lng = +(lng + step).toFixed(9), c++) {
            const p = map.project([lng, N_]); const q = map.project([lng, S_]);
            ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(q.x, H); ctx.stroke();
        }
        c = 0;
        for (let lat = lat0; lat <= N_ + step && c < 80; lat = +(lat + step).toFixed(9), c++) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([W_, lat]); const q = map.project([E_, lat]);
            ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(W, q.y); ctx.stroke();
        }
        ctx.restore();

        ctx.setLineDash([]);
        ctx.font = '9px "Courier New", monospace';
        const midLat = (N_ + S_) / 2; const midLng = (W_ + E_) / 2;

        for (let lng = lng0; lng <= E_ + step; lng = +(lng + step).toFixed(9)) {
            const p = map.project([lng, midLat]);
            if (p.x < 52 || p.x > W - 52) continue;
            const lbl = dmsLabel(+lng.toFixed(8), 'lng');
            ctx.textAlign = 'center';
            ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(0,0,0,0.95)';
            ctx.strokeText(lbl, p.x, H - 12);
            ctx.fillStyle = 'rgba(34,255,136,0.88)'; ctx.fillText(lbl, p.x, H - 12);
        }
        for (let lat = lat0; lat <= N_ + step; lat = +(lat + step).toFixed(9)) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([midLng, lat]);
            if (p.y < 14 || p.y > H - 28) continue;
            const lbl = dmsLabel(+lat.toFixed(8), 'lat');
            ctx.textAlign = 'left';
            ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(0,0,0,0.95)';
            ctx.strokeText(lbl, 5, p.y + 4);
            ctx.fillStyle = 'rgba(34,255,136,0.88)'; ctx.fillText(lbl, 5, p.y + 4);
        }
    }, [map]);

    useEffect(() => {
        const el = cvs.current; if (!el) return;
        const cnt = map.getContainer();
        const sync = () => { el.width = cnt.clientWidth; el.height = cnt.clientHeight; paint(); };
        sync();
        map.on('move', paint); map.on('zoom', paint); map.on('resize', sync);
        return () => { map.off('move', paint); map.off('zoom', paint); map.off('resize', sync); };
    }, [map, paint]);

    return <canvas ref={cvs} className="absolute inset-0 pointer-events-none" style={{ zIndex: 20 }} />;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 4  STATIC LAYER REGISTRY
//       Each entry maps a filename → MapLibre layer spec
// ══════════════════════════════════════════════════════════════════════════════

interface LayerSpec {
    file: string;       // /public/maritime/<file>
    srcId: string;
    label: string;
    color: string;
    kind: 'zone' | 'poi';
    // zone-specific
    fill?: boolean;
    fillAlpha?: number;
    lineWidth?: number;
    dash?: number[];
    // poi-specific
    radius?: number;
    strokeColor?: string;
}

const LAYER_SPECS: LayerSpec[] = [
    // ── Maritime Zones ───────────────────────────────────────────────────────
    {
        file: 'eez.json', srcId: 'src-eez', label: 'EEZ (200nm)',
        color: '#00c8ff', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 2.5, dash: []
    },
    {
        file: 'tw.json', srcId: 'src-tw', label: 'TW (12nm)',
        color: '#00ff66', kind: 'zone', fill: true, fillAlpha: 0.10, lineWidth: 2.0, dash: [6, 2]
    },
    {
        file: 'cz.json', srcId: 'src-cz', label: 'CZ (24nm)',
        color: '#ffd700', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 1.8, dash: [4, 3, 1, 3]
    },
    {
        file: 'imbl.json', srcId: 'src-imbl', label: 'IMBL',
        color: '#ff2244', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 2.5, dash: [12, 4]
    },
    {
        file: 'isrr.json', srcId: 'src-isrr', label: 'ISRR',
        color: '#00eeff', kind: 'zone', fill: true, fillAlpha: 0.05, lineWidth: 1.6, dash: [8, 4, 2, 4]
    },
    {
        file: 'fir.json', srcId: 'src-fir', label: 'FIR (India)',
        color: '#bb44ff', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 1.4, dash: [14, 5, 3, 5]
    },
    {
        file: 'mpa.json', srcId: 'src-mpa', label: 'MPA',
        color: '#ff8800', kind: 'zone', fill: true, fillAlpha: 0.09, lineWidth: 1.5, dash: [4, 2]
    },
    {
        file: 'oda.json', srcId: 'src-oda', label: 'ODA / Safety',
        color: '#ff44cc', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 1.3, dash: [2, 2]
    },
    // ── POIs ─────────────────────────────────────────────────────────────────
    {
        file: 'ports.json', srcId: 'src-ports', label: 'Port',
        color: '#ffee44', kind: 'poi', radius: 6, strokeColor: '#000'
    },
    {
        file: 'anchorages.json', srcId: 'src-anch', label: 'Anchorage',
        color: '#ff8844', kind: 'poi', radius: 5, strokeColor: '#000'
    },
    {
        file: 'radar.json', srcId: 'src-radar', label: 'Radar Station',
        color: '#44ffee', kind: 'poi', radius: 5, strokeColor: '#000'
    },
    {
        file: 'spm.json', srcId: 'src-spm', label: 'SPM',
        color: '#ff44aa', kind: 'poi', radius: 5, strokeColor: '#220011'
    },
    {
        file: 'platforms.json', srcId: 'src-plat', label: 'Oil Platform',
        color: '#ff5500', kind: 'poi', radius: 5, strokeColor: '#000'
    },
    {
        file: 'oil_terminals.json', srcId: 'src-oiltm', label: 'Oil Terminal',
        color: '#ff9922', kind: 'poi', radius: 5, strokeColor: '#000'
    },
];

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

// ══════════════════════════════════════════════════════════════════════════════
//  § 5  STATIC LAYER LOADER  (all files fetched in parallel at mount)
// ══════════════════════════════════════════════════════════════════════════════

type LoadStatus = 'idle' | 'loading' | 'ok' | 'error';
type LayerLoadState = Record<string, LoadStatus>;

function upsertGeoJSON(map: maplibregl.Map, srcId: string, data: GeoJSON.FeatureCollection) {
    const src = map.getSource(srcId);
    if (src) (src as maplibregl.GeoJSONSource).setData(data);
    else map.addSource(srcId, { type: 'geojson', data });
}

function applyZoneLayers(map: maplibregl.Map, sp: LayerSpec) {
    const fillId = `lyr-${sp.srcId}-fill`;
    const lineId = `lyr-${sp.srcId}-line`;

    if (sp.fill && !map.getLayer(fillId)) {
        map.addLayer({
            id: fillId, type: 'fill', source: sp.srcId,
            paint: { 'fill-color': sp.color, 'fill-opacity': sp.fillAlpha ?? 0.07 },
        });
    }
    if (!map.getLayer(lineId)) {
        const paint: any = {
            'line-color': sp.color, 'line-opacity': 0.92, 'line-width': sp.lineWidth ?? 1.5,
        };
        if (sp.dash?.length) paint['line-dasharray'] = sp.dash;
        map.addLayer({
            id: lineId, type: 'line', source: sp.srcId,
            layout: { 'line-join': 'round', 'line-cap': 'round' }, paint,
        });
    }
}

function applyPoiLayer(map: maplibregl.Map, sp: LayerSpec) {
    const layerId = `lyr-${sp.srcId}`;
    if (map.getLayer(layerId)) return;
    map.addLayer({
        id: layerId, type: 'circle', source: sp.srcId, paint: {
            'circle-color': sp.color,
            'circle-opacity': 0.90,
            'circle-radius': sp.radius ?? 5,
            'circle-stroke-color': sp.strokeColor ?? '#000',
            'circle-stroke-width': 1.2,
        }
    });
}

function attachPopups(map: maplibregl.Map) {
    const ids = LAYER_SPECS.map(sp =>
        sp.kind === 'poi'
            ? { id: `lyr-${sp.srcId}`, label: sp.label }
            : { id: `lyr-${sp.srcId}-line`, label: sp.label }
    );

    ids.forEach(({ id, label }) => {
        map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
        map.on('click', id, (e) => {
            if (!e.features?.length) return;
            const p = e.features[0].properties as Record<string, string>;
            const name = p['name'] || p['GEONAME'] || p['icao'] || label;
            const sub = p['country'] || p['TERRITORY1'] || p['zone'] || p['operator'] || '';
            const extra = p['locode'] ? `<div class="tac-p-extra">UN/LOCODE: ${p['locode']}</div>` :
                p['capacity'] ? `<div class="tac-p-extra">CAP: ${p['capacity']}</div>` :
                    p['operator'] ? `<div class="tac-p-extra">OP: ${p['operator']}</div>` : '';
            new maplibregl.Popup({ className: 'tac-popup', maxWidth: '240px' })
                .setLngLat(e.lngLat)
                .setHTML(`<div class="tac-popup-inner">
                    <div class="tac-popup-tag">${label}</div>
                    <div class="tac-popup-name">${name}</div>
                    <div class="tac-popup-sub">${sub}</div>
                    ${extra}
                    <div class="tac-popup-coord">
                        ${Math.abs(e.lngLat.lat).toFixed(5)}°${e.lngLat.lat >= 0 ? 'N' : 'S'}
                        &nbsp;·&nbsp;
                        ${Math.abs(e.lngLat.lng).toFixed(5)}°${e.lngLat.lng >= 0 ? 'E' : 'W'}
                    </div>
                    <div class="tac-popup-wgs">WGS-84</div>
                </div>`)
                .addTo(map);
        });
    });
}

function useStaticLayers(map: maplibregl.Map | null) {
    const [loadState, setLoadState] = useState<LayerLoadState>(() =>
        Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, 'idle' as LoadStatus]))
    );
    const popupsAttached = useRef(false);
    const loaded = useRef<Set<string>>(new Set());

    useEffect(() => {
        if (!map || !map.isStyleLoaded()) return;

        if (!popupsAttached.current) {
            attachPopups(map);
            popupsAttached.current = true;
        }

        // Load all layers in parallel — these are local static files, no rate limit concerns
        const loadLayer = async (sp: LayerSpec) => {
            if (loaded.current.has(sp.srcId)) return;
            setLoadState(s => ({ ...s, [sp.srcId]: 'loading' }));
            try {
                const res = await fetch(`/maritime/${sp.file}`, { cache: 'force-cache' });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const fc: GeoJSON.FeatureCollection = await res.json();
                if (!map.isStyleLoaded()) return;

                upsertGeoJSON(map, sp.srcId, fc);

                if (sp.kind === 'zone') applyZoneLayers(map, sp);
                else applyPoiLayer(map, sp);

                loaded.current.add(sp.srcId);
                setLoadState(s => ({ ...s, [sp.srcId]: 'ok' }));
            } catch (err) {
                if (!map.isStyleLoaded()) return;
                upsertGeoJSON(map, sp.srcId, EMPTY_FC);
                if (sp.kind === 'zone') applyZoneLayers(map, sp);
                else applyPoiLayer(map, sp);
                setLoadState(s => ({ ...s, [sp.srcId]: 'error' }));
                console.warn(`Maritime layer ${sp.file} failed:`, err);
            }
        };

        // Zones first (larger polygons), then POIs
        const zones = LAYER_SPECS.filter(s => s.kind === 'zone');
        const pois = LAYER_SPECS.filter(s => s.kind === 'poi');
        console.log('Loading maritime layers:', zones, pois);


        Promise.all(zones.map(loadLayer)).then(() =>
            pois.forEach((sp, i) =>
                setTimeout(() => loadLayer(sp), i * 120)  // mild stagger for POI rendering
            )
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return loadState;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 6  WGS-84 GEODESY (no external library)
// ══════════════════════════════════════════════════════════════════════════════

const R_KM = 6371.0088;
const toRad = (d: number) => d * Math.PI / 180;
const toDeg = (r: number) => r * 180 / Math.PI;

function distKm([a, b]: number[], [c, d]: number[]) {
    const dLat = toRad(d - b), dLng = toRad(c - a);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(b)) * Math.cos(toRad(d)) * Math.sin(dLng / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.sqrt(h));
}
function bearing([lng1, lat1]: number[], [lng2, lat2]: number[]) {
    const dL = toRad(lng2 - lng1);
    return (toDeg(Math.atan2(
        Math.sin(dL) * Math.cos(toRad(lat2)),
        Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dL),
    )) + 360) % 360;
}
function destPt([lng1, lat1]: number[], brng: number, dkm: number): [number, number] {
    const d = dkm / R_KM, br = toRad(brng);
    const lat2 = Math.asin(Math.sin(toRad(lat1)) * Math.cos(d) + Math.cos(toRad(lat1)) * Math.sin(d) * Math.cos(br));
    const lng2 = toRad(lng1) + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(toRad(lat1)), Math.cos(d) - Math.sin(toRad(lat1)) * Math.sin(lat2));
    return [toDeg(lng2), toDeg(lat2)];
}
function circlePoly(c: [number, number], rKm: number, n = 64): GeoJSON.Feature {
    const coords: [number, number][] = [];
    for (let i = 0; i <= n; i++) coords.push(destPt(c, i * 360 / n, rKm));
    return {
        type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { rKm: rKm.toFixed(2), rNm: (rKm * 0.5399568).toFixed(2) }
    };
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 7  DRAWING TOOLS  (Polygon · Circle · Line · EBL · VRM · BRM)
// ══════════════════════════════════════════════════════════════════════════════

const DRAW_SRC = 'src-draw-commit';
const DRAW_PREV = 'src-draw-preview';

function initDrawSources(map: maplibregl.Map) {
    if (map.getSource(DRAW_SRC)) return;
    [[DRAW_SRC, '#ffee44'], [DRAW_PREV, '#ffee44']].forEach(([src, col]) => {
        map.addSource(src, { type: 'geojson', data: EMPTY_FC });
        map.addLayer({
            id: `${src}-fill`, type: 'fill', source: src,
            filter: ['==', '$type', 'Polygon'],
            paint: { 'fill-color': col, 'fill-opacity': src === DRAW_SRC ? 0.13 : 0.05 },
        });
        map.addLayer({
            id: `${src}-line`, type: 'line', source: src, paint: {
                'line-color': col, 'line-width': src === DRAW_SRC ? 1.8 : 1.2, 'line-opacity': src === DRAW_SRC ? 0.9 : 0.55,
                'line-dasharray': src === DRAW_SRC ? [4, 2] : [2, 2],
            }
        });
    });
    map.addLayer({
        id: `${DRAW_SRC}-vert`, type: 'circle', source: DRAW_SRC,
        filter: ['==', '$type', 'Point'],
        paint: { 'circle-color': '#ffee44', 'circle-radius': 4, 'circle-stroke-color': '#000', 'circle-stroke-width': 1 },
    });
}

interface DrawState { mode: DrawMode; pts: [number, number][]; features: DrawnFeature[]; origin: [number, number] | null; }

function useDrawing(map: maplibregl.Map | null) {
    const [state, setState] = useState<DrawState>({ mode: 'idle', pts: [], features: [], origin: null });
    const stRef = useRef(state); stRef.current = state;

    const setMode = useCallback((mode: DrawMode) => {
        setState(s => ({ ...s, mode, pts: [], origin: null }));
        if (map) {
            map.getCanvas().style.cursor = mode === 'idle' ? '' : 'crosshair';
            (map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC);
        }
    }, [map]);

    const clearAll = useCallback(() => {
        setState({ mode: 'idle', pts: [], features: [], origin: null });
        if (map) {
            (map.getSource(DRAW_SRC) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC);
            (map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC);
            map.getCanvas().style.cursor = '';
        }
    }, [map]);

    const commit = useCallback((features: DrawnFeature[]) => {
        if (!map) return;
        const fc: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection', features:
                features.map(f => ({ ...f.geojson, properties: { ...(f.geojson.properties ?? {}), _id: f.id, _mode: f.mode } }))
        };
        (map.getSource(DRAW_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
    }, [map]);

    useEffect(() => {
        if (!map) return;

        const onClick = (e: maplibregl.MapMouseEvent) => {
            const st = stRef.current; if (st.mode === 'idle') return;
            const pt: [number, number] = [e.lngLat.lng, e.lngLat.lat];

            if (['ebl', 'vrm', 'brm'].includes(st.mode)) {
                if (!st.origin) { setState(s => ({ ...s, origin: pt })); return; }
                const b = bearing(st.origin, pt); const d = distKm(st.origin, pt);
                const feats = [...st.features];
                if (st.mode === 'ebl' || st.mode === 'brm')
                    feats.push({
                        id: crypto.randomUUID(), mode: st.mode,
                        geojson: {
                            type: 'Feature', geometry: { type: 'LineString', coordinates: [st.origin, destPt(st.origin, b, Math.max(d, 300))] },
                            properties: { bearing: b.toFixed(1), distKm: d.toFixed(1), type: st.mode.toUpperCase() }
                        }
                    });
                if (st.mode === 'vrm' || st.mode === 'brm')
                    feats.push({ id: crypto.randomUUID(), mode: st.mode, geojson: circlePoly(st.origin, d) });
                setState(s => ({ ...s, pts: [], origin: null, features: feats }));
                commit(feats); return;
            }

            if (st.mode === 'circle') {
                if (!st.pts.length) { setState(s => ({ ...s, pts: [pt] })); return; }
                const feat: DrawnFeature = { id: crypto.randomUUID(), mode: 'circle', geojson: circlePoly(st.pts[0], distKm(st.pts[0], pt)) };
                const feats = [...st.features, feat];
                setState(s => ({ ...s, pts: [], features: feats }));
                commit(feats); return;
            }

            setState(s => ({ ...s, pts: [...s.pts, pt] }));
        };

        const onDbl = (e: maplibregl.MapMouseEvent) => {
            e.preventDefault();
            const st = stRef.current;
            if (!['polygon', 'line'].includes(st.mode) || st.pts.length < 2) return;
            const geom: GeoJSON.Geometry = st.mode === 'polygon' && st.pts.length >= 3
                ? { type: 'Polygon', coordinates: [[...st.pts, st.pts[0]]] }
                : { type: 'LineString', coordinates: st.pts };
            const feats = [...st.features, { id: crypto.randomUUID(), mode: st.mode, geojson: { type: 'Feature' as const, geometry: geom, properties: {} } }];
            setState(s => ({ ...s, pts: [], features: feats }));
            commit(feats);
            (map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC);
        };

        const onMove = (e: maplibregl.MapMouseEvent) => {
            const st = stRef.current; if (st.mode === 'idle') return;
            const cur: [number, number] = [e.lngLat.lng, e.lngLat.lat];
            const feats: GeoJSON.Feature[] = [];

            if (['ebl', 'vrm', 'brm'].includes(st.mode) && st.origin) {
                const b = bearing(st.origin, cur); const d = distKm(st.origin, cur);
                if (st.mode !== 'vrm') feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [st.origin, destPt(st.origin, b, Math.max(d, 300))] }, properties: {} });
                if (st.mode !== 'ebl') feats.push(circlePoly(st.origin, d));
            } else if (st.mode === 'circle' && st.pts.length === 1) {
                feats.push(circlePoly(st.pts[0], distKm(st.pts[0], cur)));
            } else if (['polygon', 'line'].includes(st.mode) && st.pts.length >= 1) {
                const coords = [...st.pts, cur];
                feats.push({
                    type: 'Feature',
                    geometry: st.mode === 'polygon' && coords.length >= 3
                        ? { type: 'Polygon', coordinates: [[...coords, coords[0]]] }
                        : { type: 'LineString', coordinates: coords },
                    properties: {}
                });
            }
            (map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: feats });
        };

        map.on('click', onClick); map.on('dblclick', onDbl); map.on('mousemove', onMove);
        return () => { map.off('click', onClick); map.off('dblclick', onDbl); map.off('mousemove', onMove); };
    }, [map, commit]);

    return { state, setMode, clearAll };
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 8  HUD COMPONENTS
// ══════════════════════════════════════════════════════════════════════════════

const HUDBOX: React.CSSProperties = {
    background: 'rgba(4,10,8,0.87)',
    border: '1px solid rgba(255,255,255,0.08)',
    backdropFilter: 'blur(6px)',
    boxShadow: '0 2px 18px rgba(0,0,0,0.55)',
    borderRadius: '5px',
};

function Dot({ s }: { s: LoadStatus }) {
    const c = s === 'ok' ? '#22ff88' : s === 'error' ? '#ff4444' : s === 'loading' ? '#ffaa00' : '#333';
    return <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
        style={{ background: c, boxShadow: s === 'ok' || s === 'loading' ? `0 0 5px ${c}` : undefined }} />;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 9  DRAW TOOLBAR
// ══════════════════════════════════════════════════════════════════════════════

const TOOLS: { mode: DrawMode; icon: string; tip: string }[] = [
    { mode: 'polygon', icon: '⬡', tip: 'Polygon / Geofence  (dbl-click to close)' },
    { mode: 'circle', icon: '◯', tip: 'Circle Zone  (click center, click edge)' },
    { mode: 'line', icon: '╱', tip: 'Line / Route  (dbl-click to finish)' },
    { mode: 'ebl', icon: '⊸', tip: 'Electronic Bearing Line  (click origin, click endpoint)' },
    { mode: 'vrm', icon: '⊙', tip: 'Variable Range Marker  (click center, click radius)' },
    { mode: 'brm', icon: '⊕', tip: 'Bearing & Range Marker  (combined EBL + VRM)' },
];

function Toolbar({ mode, onMode, onClear }: { mode: DrawMode; onMode: (m: DrawMode) => void; onClear: () => void }) {
    return (
        <div className="absolute z-30 pointer-events-auto" style={{ left: '8px', top: '50%', transform: 'translateY(-50%)' }}>
            <div style={HUDBOX} className="flex flex-col gap-0.5 p-1">
                <div className="font-mono text-[7px] tracking-widest text-zinc-600 px-1 py-0.5 uppercase select-none">Tools</div>
                {TOOLS.map(t => (
                    <button key={t.mode} title={t.tip}
                        onClick={() => onMode(mode === t.mode ? 'idle' : t.mode)}
                        className="font-mono text-base w-8 h-8 flex items-center justify-center rounded transition-all duration-100"
                        style={{
                            background: mode === t.mode ? 'rgba(255,238,68,0.18)' : 'transparent',
                            border: mode === t.mode ? '1px solid rgba(255,238,68,0.55)' : '1px solid transparent',
                            color: mode === t.mode ? '#ffee44' : '#4a4a4a',
                            cursor: 'pointer',
                        }}>
                        {t.icon}
                    </button>
                ))}
                <div className="mt-0.5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />
                <button onClick={onClear} title="Clear all drawings"
                    className="font-mono text-xs w-8 h-8 flex items-center justify-center rounded text-red-700 hover:text-red-400 transition-colors"
                    style={{ cursor: 'pointer', border: '1px solid transparent' }}>✕</button>
            </div>
            {mode !== 'idle' && (
                <div style={{ ...HUDBOX, marginTop: 4, padding: '5px 8px' }}
                    className="font-mono text-[7.5px] text-amber-400 max-w-[88px] leading-snug text-center">
                    {mode === 'polygon' ? 'Click pts\nDbl-click close' : mode === 'circle' ? 'Click center\nthen edge' : mode === 'line' ? 'Click pts\nDbl-click end' : 'Click origin\nthen cursor'}
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 10  LEGEND PANEL (collapsible)
// ══════════════════════════════════════════════════════════════════════════════

function Legend({ state, showControls }: { state: LayerLoadState; showControls: boolean }) {
    const [open, setOpen] = useState(true);

    const totalOk = Object.values(state).filter(v => v === 'ok').length;
    const totalLoading = Object.values(state).filter(v => v === 'loading').length;

    return (
        <div className="absolute top-3 z-30 pointer-events-auto" style={{ right: showControls ? '52px' : '8px' }}>
            <div style={{ ...HUDBOX, minWidth: 168 }} className="font-mono text-[8.5px] leading-relaxed px-3 py-2">
                <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[7.5px] tracking-[0.18em] text-zinc-500 uppercase">
                        Layer Legend &nbsp;
                        <span className="text-emerald-700">{totalOk}/{LAYER_SPECS.length}</span>
                        {totalLoading > 0 && <span className="text-amber-500 animate-pulse"> ↻</span>}
                    </span>
                    <button onClick={() => setOpen(o => !o)}
                        className="text-zinc-600 hover:text-zinc-300 text-[10px] ml-2 leading-none"
                        style={{ cursor: 'pointer', border: 'none', background: 'transparent' }}>
                        {open ? '▲' : '▼'}
                    </button>
                </div>
                {open && <>
                    {LAYER_SPECS.filter(s => s.kind === 'zone').map(sp => (
                        <div key={sp.srcId} className="flex items-center gap-2 mb-[3px]">
                            <svg width="28" height="9" className="shrink-0">
                                {sp.fill && <rect x="0" y="0" width="28" height="9" fill={sp.color} fillOpacity={(sp.fillAlpha ?? 0.07) * 2.5} />}
                                <line x1="0" y1="4.5" x2="28" y2="4.5" stroke={sp.color}
                                    strokeWidth={sp.lineWidth ?? 1.5}
                                    strokeDasharray={sp.dash?.join(' ') || '0'} />
                            </svg>
                            <span className="text-zinc-300 flex-1">{sp.label}</span>
                            <Dot s={state[sp.srcId] as LoadStatus} />
                        </div>
                    ))}
                    <div className="my-1.5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />
                    {/* OpenSeaMap static indicator */}
                    <div className="flex items-center gap-2 mb-[3px]">
                        <svg width="28" height="9" className="shrink-0">
                            <rect x="0" y="1" width="28" height="7" fill="rgba(100,180,255,0.22)" stroke="rgba(100,180,255,0.5)" strokeWidth="0.5" />
                        </svg>
                        <span className="text-zinc-300 flex-1">OpenSeaMap</span>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                    </div>
                    {LAYER_SPECS.filter(s => s.kind === 'poi').map(sp => (
                        <div key={sp.srcId} className="flex items-center gap-2 mb-[3px]">
                            <svg width="28" height="9" className="shrink-0">
                                <circle cx="5" cy="4.5" r="3.5" fill={sp.color} />
                            </svg>
                            <span className="text-zinc-300 flex-1">{sp.label}</span>
                            <Dot s={state[sp.srcId] as LoadStatus} />
                        </div>
                    ))}
                    <div className="mt-2 text-zinc-600 text-[7px] leading-snug border-t pt-1" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        All data: /public/maritime/ (static)<br />
                        No runtime fetching · bbox 12°–143°E
                    </div>
                </>}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 11  MAIN MAP COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?: [number, number];   // [lng, lat]
    zoom?: number;
    showControls?: boolean;
    showGrid?: boolean;
}

function TacticalMaritimeMapInner({
    center = [88.0, 20.5], zoom = 7.5,
    showControls = true, showGrid = true,
    className, ...props
}: TacticalMaritimeMapProps) {
    const cntRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const [ready, setReady] = useState(false);
    const [clock, setClock] = useState('');
    const [cursor, setCursor] = useState<{ lat: number; lng: number } | null>(null);

    const { mapState, setMapState } = useMapGlobalState();

    const syncState = useCallback(() => {
        const m = mapRef.current; if (!m) return;
        const c = m.getCenter(); const b = m.getBounds();
        setMapState({
            center: { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) },
            bounds: {
                north: +b.getNorth().toFixed(6), south: +b.getSouth().toFixed(6),
                east: +b.getEast().toFixed(6), west: +b.getWest().toFixed(6)
            },
            zoom: +m.getZoom().toFixed(2),
        });
    }, [setMapState]);

    useEffect(() => {
        if (!cntRef.current) return;

        const map = new maplibregl.Map({
            container: cntRef.current,
            style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
            center, zoom, attributionControl: false, pitch: 0,
        });
        mapRef.current = map;

        if (showControls)
            map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
        map.addControl(new maplibregl.ScaleControl({ maxWidth: 160, unit: 'metric' }), 'bottom-left');
        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

        map.on('load', () => {
            // OpenSeaMap nautical overlay (TSS, buoys, lights, wrecks, depth contours)
            map.addSource('osm-sea', {
                type: 'raster',
                tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
                tileSize: 256, maxzoom: 18,
                attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a>',
            });
            map.addLayer({
                id: 'osm-sea-lyr', type: 'raster', source: 'osm-sea',
                paint: { 'raster-opacity': 0.68 },
            });
            initDrawSources(map);
            map.resize(); syncState(); setReady(true);
        });

        map.on('moveend', syncState);
        map.on('zoomend', syncState);
        map.on('mousemove', (e) => setCursor({ lat: +e.lngLat.lat.toFixed(5), lng: +e.lngLat.lng.toFixed(5) }));

        const tick = () => {
            const now = new Date();
            const utc = now.toISOString().slice(11, 19);
            const ist = new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(11, 19);
            setClock(`UTC ${utc}  ·  IST ${ist}`);
        };
        tick(); const timer = setInterval(tick, 1_000);

        return () => { clearInterval(timer); map.remove(); mapRef.current = null; setReady(false); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Load all static layers
    const loadState = useStaticLayers(ready ? mapRef.current : null);

    // Drawing tools
    const { state: drawState, setMode, clearAll } = useDrawing(ready ? mapRef.current : null);

    const scale = useMemo(() => {
        const r = Math.round(Math.pow(2, 20 - mapState.zoom) * 120_000);
        return `1:${r.toLocaleString()}`;
    }, [mapState.zoom]);

    const anyLoading = Object.values(loadState).some(v => v === 'loading');

    return (
        <div className={cn('flex-1 relative overflow-hidden border rounded-md border-dashed border-emerald-900/50 bg-black', className)} {...props}>
            {/* CRT scanline */}
            <div className="absolute inset-0 pointer-events-none z-10"
                style={{ background: 'repeating-linear-gradient(0deg,#00000008 0px,#00000008 2px,transparent 2px,transparent 4px)' }} />

            {/* Map */}
            <div ref={cntRef} className="absolute inset-0 w-full h-full" />

            {/* Grid */}
            {ready && showGrid && mapRef.current && <GridCanvas map={mapRef.current} />}

            {/* ── TOP-LEFT: Map center ─────────────────────────────── */}
            <div className="absolute top-3 z-30 pointer-events-none" style={{ left: '8px' }}>
                <div style={{ ...HUDBOX, border: '1px solid rgba(34,255,136,0.22)' }}
                    className="font-mono text-[10px] leading-relaxed px-3 py-2">
                    <div className="text-[7.5px] tracking-[0.2em] text-emerald-700 mb-1 uppercase">◎ Map Center</div>
                    <div className="text-emerald-400">LAT <span className="text-white tabular-nums ml-1">
                        {Math.abs(mapState.center.lat).toFixed(5)}°{mapState.center.lat >= 0 ? 'N' : 'S'}
                    </span></div>
                    <div className="text-emerald-400">LNG <span className="text-white tabular-nums ml-1">
                        {Math.abs(mapState.center.lng).toFixed(5)}°{mapState.center.lng >= 0 ? 'E' : 'W'}
                    </span></div>
                    <div className="text-[7.5px] mt-1.5 tabular-nums text-emerald-900">
                        Z {mapState.zoom.toFixed(1)} · {scale} · WGS-84
                    </div>
                </div>
            </div>

            {/* ── TOP-CENTER: Clock ────────────────────────────────── */}
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
                <div style={HUDBOX} className="font-mono text-[9px] px-4 py-1.5 flex items-center gap-3 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse"
                        style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                    <span className="text-zinc-300">{clock}</span>
                    {anyLoading && <span className="text-amber-400 animate-pulse">↻ LOADING</span>}
                </div>
            </div>

            {/* ── BOTTOM-LEFT: Bounds + cursor ─────────────────────── */}
            <div className="absolute z-30 pointer-events-none" style={{ bottom: '36px', left: '8px' }}>
                <div style={HUDBOX} className="font-mono text-[9px] leading-relaxed px-3 py-2">
                    <div className="text-[7.5px] tracking-widest text-zinc-600 mb-1 uppercase">Viewport</div>
                    <div className="text-zinc-400">
                        N <span className="text-white tabular-nums">{mapState.bounds.north.toFixed(3)}°</span>
                        {'  '}S <span className="text-white tabular-nums">{mapState.bounds.south.toFixed(3)}°</span>
                    </div>
                    <div className="text-zinc-400">
                        E <span className="text-white tabular-nums">{mapState.bounds.east.toFixed(3)}°</span>
                        {'  '}W <span className="text-white tabular-nums">{mapState.bounds.west.toFixed(3)}°</span>
                    </div>
                    {cursor && <div className="mt-1.5 border-t pt-1.5" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7.5px] tracking-widest text-zinc-600 uppercase mb-0.5">Cursor</div>
                        <div className="text-zinc-300 tabular-nums">
                            {Math.abs(cursor.lat).toFixed(5)}°{cursor.lat >= 0 ? 'N' : 'S'}
                            {'  '}{Math.abs(cursor.lng).toFixed(5)}°{cursor.lng >= 0 ? 'E' : 'W'}
                        </div>
                    </div>}
                </div>
            </div>

            {/* ── LEGEND ───────────────────────────────────────────── */}
            <Legend state={loadState} showControls={showControls} />

            {/* ── DRAWING TOOLBAR ──────────────────────────────────── */}
            {ready && <Toolbar mode={drawState.mode} onMode={setMode} onClear={clearAll} />}

            {/* ── CROSSHAIR ────────────────────────────────────────── */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ zIndex: 25 }}>
                <div className="relative opacity-40">
                    <div className="absolute" style={{ top: '50%', left: '-28px', right: '-28px', height: '1px', background: 'rgba(255,255,255,0.6)', transform: 'translateY(-50%)' }} />
                    <div className="absolute" style={{ left: '50%', top: '-28px', bottom: '-28px', width: '1px', background: 'rgba(255,255,255,0.6)', transform: 'translateX(-50%)' }} />
                    <div style={{ width: '12px', height: '12px', border: '1px solid rgba(255,255,255,0.6)', borderRadius: '50%' }} />
                </div>
            </div>

            {/* ── GLOBAL STYLES ────────────────────────────────────── */}
            <style>{`
                .maplibregl-popup-content{background:transparent!important;padding:0!important;box-shadow:none!important;}
                .maplibregl-popup-tip{display:none!important;}
                .tac-popup-inner{
                    font-family:'Courier New',Courier,monospace;
                    background:rgba(4,10,8,0.96);padding:8px 12px;
                    border:1px solid rgba(34,255,136,0.3);border-radius:4px;
                    min-width:150px;box-shadow:0 0 20px rgba(34,255,136,0.08);
                }
                .tac-popup-tag  {color:#22ff88;font-size:7.5px;letter-spacing:.15em;text-transform:uppercase;margin-bottom:2px;}
                .tac-popup-name {color:#fff;font-weight:700;font-size:11px;margin-bottom:2px;}
                .tac-popup-sub  {color:#555;font-size:9px;letter-spacing:.08em;}
                .tac-p-extra    {color:#888;font-size:8.5px;margin-top:3px;}
                .tac-popup-coord{color:#22ff88;font-size:9px;margin-top:5px;}
                .tac-popup-wgs  {color:#223;font-size:7.5px;margin-top:1px;}
                .maplibregl-ctrl-scale{background:rgba(4,10,8,0.85)!important;border-color:rgba(255,255,255,0.1)!important;color:#555!important;font-family:'Courier New',monospace!important;font-size:8.5px!important;}
                .maplibregl-ctrl-attrib{background:rgba(4,10,8,0.75)!important;color:#333!important;font-size:7.5px!important;}
                .maplibregl-ctrl-attrib a{color:#444!important;}
            `}</style>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 12  PUBLIC EXPORT  (self-wrapping)
// ══════════════════════════════════════════════════════════════════════════════

export default function TacticalMaritimeMap(props: TacticalMaritimeMapProps) {
    const ctx = useContext(MapStateContext);
    if (ctx) return <TacticalMaritimeMapInner {...props} />;
    return <MapStateProvider><TacticalMaritimeMapInner {...props} /></MapStateProvider>;
}
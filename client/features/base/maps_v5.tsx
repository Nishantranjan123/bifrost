'use client';

/**
 * ╔══════════════════════════════════════════════════════════════════════════════╗
 * ║  TACTICAL MARITIME MAP  v5  –  Indian Coast Guard / Navy COP               ║
 * ║                                                                             ║
 * ║  FIXES in v5:                                                               ║
 * ║  1. useStaticLayers – useEffect now reliably fires via map.once('styledata')║
 * ║  2. India-differentiated border coloring (vivid = IND, muted = foreign)     ║
 * ║  3. Tooltips: wide invisible hit-bands + hover tooltip (no pixel-perfect aim)║
 * ║  4. Legend toggles – per-layer eye switches that hide/show map layers        ║
 * ║  5. Military panels – Contacts, Mission Planner, Intel Feed, METOC, SITREP  ║
 * ╚══════════════════════════════════════════════════════════════════════════════╝
 */

import React, {
    useEffect, useRef, useState, useCallback,
    createContext, useContext, useMemo,
} from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { cn } from '@/lib/utils';

// ══════════════════════════════════════════════════════════════════════════════
//  §1  TYPES
// ══════════════════════════════════════════════════════════════════════════════

export interface MapBounds { north: number; south: number; east: number; west: number; }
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

export type ThreatCon = 'LOW' | 'BRAVO' | 'CHARLIE' | 'DELTA';

export type ContactType = 'FRIEND' | 'NEUTRAL' | 'UNKNOWN' | 'HOSTILE';

export interface Contact {
    id: string;
    type: ContactType;
    lat: number;
    lng: number;
    name: string;
    mmsi?: string;
    heading?: number;
    speed?: number;
    notes?: string;
    timestamp: number;
}

export interface Waypoint {
    id: string;
    lat: number;
    lng: number;
    name: string;
    alt?: number;
}

export interface IntelItem {
    id: string;
    time: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'FLASH';
    category: string;
    text: string;
    geo?: { lat: number; lng: number };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §2  GLOBAL MAP STATE CONTEXT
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
//  §3  DYNAMIC GRID CANVAS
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
//  §4  STATIC LAYER REGISTRY
// ══════════════════════════════════════════════════════════════════════════════

interface LayerSpec {
    file: string;
    srcId: string;
    label: string;
    color: string;
    kind: 'zone' | 'poi';
    fill?: boolean;
    fillAlpha?: number;
    lineWidth?: number;
    dash?: number[];
    radius?: number;
    strokeColor?: string;
    indiaOwned?: boolean; // true = entire layer belongs to India (ISRR, IMBL boundary)
}

const LAYER_SPECS: LayerSpec[] = [
    { file: 'eez.json', srcId: 'src-eez', label: 'EEZ (200nm)', color: '#00c8ff', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 2.5, dash: [] },
    { file: 'tw.json', srcId: 'src-tw', label: 'TW (12nm)', color: '#00ff66', kind: 'zone', fill: true, fillAlpha: 0.10, lineWidth: 2.0, dash: [6, 2] },
    { file: 'cz.json', srcId: 'src-cz', label: 'CZ (24nm)', color: '#ffd700', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 1.8, dash: [4, 3, 1, 3] },
    // { file: 'imbl.json', srcId: 'src-imbl', label: 'IMBL', color: '#ff2244', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 2.5, dash: [12, 4] },
    { file: 'isrr.json', srcId: 'src-isrr', label: 'ISRR', color: '#00eeff', kind: 'zone', fill: true, fillAlpha: 0.05, lineWidth: 1.6, dash: [8, 4, 2, 4], indiaOwned: true },
    { file: 'fir.json', srcId: 'src-fir', label: 'FIR (India)', color: '#bb44ff', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 1.4, dash: [14, 5, 3, 5], indiaOwned: true },
    { file: 'mpa.json', srcId: 'src-mpa', label: 'MPA', color: '#ff8800', kind: 'zone', fill: true, fillAlpha: 0.09, lineWidth: 1.5, dash: [4, 2] },
    { file: 'oda.json', srcId: 'src-oda', label: 'ODA / Safety', color: '#ff44cc', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 1.3, dash: [2, 2] },
    { file: 'ports.json', srcId: 'src-ports', label: 'Port', color: '#ffee44', kind: 'poi', radius: 6, strokeColor: '#000' },
    { file: 'anchorages.json', srcId: 'src-anch', label: 'Anchorage', color: '#ff8844', kind: 'poi', radius: 5, strokeColor: '#000' },
    { file: 'radar.json', srcId: 'src-radar', label: 'Radar Station', color: '#44ffee', kind: 'poi', radius: 5, strokeColor: '#000' },
    { file: 'spm.json', srcId: 'src-spm', label: 'SPM', color: '#ff44aa', kind: 'poi', radius: 5, strokeColor: '#220011' },
    { file: 'platforms.json', srcId: 'src-plat', label: 'Oil Platform', color: '#ff5500', kind: 'poi', radius: 5, strokeColor: '#000' },
    { file: 'oil_terminals.json', srcId: 'src-oiltm', label: 'Oil Terminal', color: '#ff9922', kind: 'poi', radius: 5, strokeColor: '#000' },
];

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

// ══════════════════════════════════════════════════════════════════════════════
//  §5  INDIA DETECTION EXPRESSION  (data-driven MapLibre styling)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Returns a MapLibre expression that evaluates to true when a feature
 * belongs to India. Covers common property naming patterns across EEZ,
 * IMBL, FIR and MPA datasets.
 */
const INDIA_EXPR: maplibregl.ExpressionSpecification = [
    'any',
    ['==', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'country'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'sovereign'], '']], 'india'],
    ['==', ['coalesce', ['get', 'ISO_Ter1'], ''], 'IND'],
    ['==', ['downcase', ['coalesce', ['get', 'ADM0_A3'], '']], 'ind'],
    ['==', ['downcase', ['coalesce', ['get', 'GEONAME'], '']], 'india'],
    // ['==', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']], 'andaman'],
    // ['==', ['downcase', ['coalesce', ['get', 'country'], '']], 'andaman'],
    // ['==', ['downcase', ['coalesce', ['get', 'sovereign'], '']], 'andaman'],
    // ['==', ['coalesce', ['get', 'ISO_Ter1'], ''], 'ANDAMAN'],
    // ['==', ['downcase', ['coalesce', ['get', 'ADM0_A3'], '']], 'andaman'],
    // ['==', ['downcase', ['coalesce', ['get', 'GEONAME'], '']], 'andaman'],
    // ['==', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']], 'nicobar'],
    // ['==', ['downcase', ['coalesce', ['get', 'country'], '']], 'nicobar'],
    // ['==', ['downcase', ['coalesce', ['get', 'sovereign'], '']], 'nicobar'],
    // ['==', ['coalesce', ['get', 'ISO_Ter1'], ''], 'NICOBAR'],
    // ['==', ['downcase', ['coalesce', ['get', 'ADM0_A3'], '']], 'nicobar'],
    // ['==', ['downcase', ['coalesce', ['get', 'GEONAME'], '']], 'nicobar'],
];

// ══════════════════════════════════════════════════════════════════════════════
//  §6  LAYER HELPERS
// ══════════════════════════════════════════════════════════════════════════════

function upsertGeoJSON(map: maplibregl.Map, srcId: string, data: GeoJSON.FeatureCollection) {
    const src = map.getSource(srcId);
    if (src) (src as maplibregl.GeoJSONSource).setData(data);
    else map.addSource(srcId, { type: 'geojson', data, generateId: true });
}

/**
 * Applies fill + line + transparent hit-band layers for a maritime zone.
 * India features get vivid colour; all others get muted grey.
 * The invisible hit-band (20 px) makes tooltips easy to trigger.
 */
function applyZoneLayers(map: maplibregl.Map, sp: LayerSpec) {
    const fillId = `lyr-${sp.srcId}-fill`;
    const lineId = `lyr-${sp.srcId}-line`;
    const hitId = `lyr-${sp.srcId}-hit`;

    // Decide how to drive colour: whole-layer India vs. per-feature expression
    const isIndia: maplibregl.ExpressionSpecification = sp.indiaOwned
        ? true as unknown as maplibregl.ExpressionSpecification
        : INDIA_EXPR;

    if (sp.fill && !map.getLayer(fillId)) {
        map.addLayer({
            id: fillId, type: 'fill', source: sp.srcId,
            paint: {
                'fill-color': ['case', isIndia, sp.color, '#4e0000'] as maplibregl.ExpressionSpecification,
                'fill-opacity': ['case', isIndia, sp.fillAlpha ?? 0.07, 0.025] as maplibregl.ExpressionSpecification,
            },
        });
    }

    if (!map.getLayer(lineId)) {
        const linePaint: maplibregl.LineLayerSpecification['paint'] = {
            'line-color': ['case', isIndia, sp.color, '#4e0000'] as maplibregl.ExpressionSpecification,
            'line-opacity': ['case', isIndia, 0.92, 0.28] as maplibregl.ExpressionSpecification,
            'line-width': sp.lineWidth ?? 1.5,
        };
        if (sp.dash?.length) linePaint['line-dasharray'] = sp.dash as maplibregl.ExpressionSpecification;
        map.addLayer({
            id: lineId, type: 'line', source: sp.srcId,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: linePaint,
        });
    }

    // §3 FIX: wide invisible hit-band for easy tooltip access
    if (!map.getLayer(hitId)) {
        map.addLayer({
            id: hitId, type: 'line', source: sp.srcId,
            paint: { 'line-color': 'rgba(0,0,0,0)', 'line-width': 2 },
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

/** All queryable layer IDs (used for hover bbox query) */
function allQueryLayerIds(): string[] {
    const ids: string[] = [];
    LAYER_SPECS.forEach(sp => {
        if (sp.kind === 'poi') ids.push(`lyr-${sp.srcId}`);
        else { ids.push(`lyr-${sp.srcId}-hit`); ids.push(`lyr-${sp.srcId}-line`); }
    });
    return ids;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §7  CLICK POPUP ATTACHMENT
// ══════════════════════════════════════════════════════════════════════════════

function buildPopupHTML(label: string, p: Record<string, string>, lngLat: maplibregl.LngLat) {
    const name = p['name'] || p['GEONAME'] || p['icao'] || label;
    const sub = p['TERRITORY1'] || p['country'] || p['sovereign'] || p['zone'] || p['operator'] || '';
    const extra = p['locode'] ? `<div class="tac-p-extra">UN/LOCODE: ${p['locode']}</div>`
        : p['capacity'] ? `<div class="tac-p-extra">CAP: ${p['capacity']}</div>`
            : p['operator'] ? `<div class="tac-p-extra">OP: ${p['operator']}</div>` : '';
    const indiaFlag = sub.toLowerCase().includes('india') ? ' <span style="color:#ff9933">▲IND</span>' : '';
    return `<div class="tac-popup-inner">
        <div class="tac-popup-tag">${label}${indiaFlag}</div>
        <div class="tac-popup-name">${name}</div>
        ${sub ? `<div class="tac-popup-sub">${sub}</div>` : ''}
        ${extra}
        <div class="tac-popup-coord">
            ${Math.abs(lngLat.lat).toFixed(5)}°${lngLat.lat >= 0 ? 'N' : 'S'}
            &nbsp;·&nbsp;
            ${Math.abs(lngLat.lng).toFixed(5)}°${lngLat.lng >= 0 ? 'E' : 'W'}
        </div>
        <div class="tac-popup-wgs">WGS-84</div>
    </div>`;
}

function attachClickPopups(map: maplibregl.Map) {
    const clickable = LAYER_SPECS.map(sp =>
        sp.kind === 'poi'
            ? { id: `lyr-${sp.srcId}`, hitId: null, label: sp.label }
            : { id: `lyr-${sp.srcId}-line`, hitId: `lyr-${sp.srcId}-hit`, label: sp.label }
    );

    clickable.forEach(({ id, hitId, label }) => {
        // Attach click on both real layer and hit layer
        const clickHandler = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
            if (!e.features?.length) return;
            const p = e.features[0].properties as Record<string, string>;
            new maplibregl.Popup({ className: 'tac-popup', maxWidth: '260px' })
                .setLngLat(e.lngLat)
                .setHTML(buildPopupHTML(label, p, e.lngLat))
                .addTo(map);
        };
        map.on('click', id, clickHandler);
        if (hitId) map.on('click', hitId, clickHandler);
    });
}

// ══════════════════════════════════════════════════════════════════════════════
//  §8  useStaticLayers  (FIX: reliable initialization via map.once('styledata'))
// ══════════════════════════════════════════════════════════════════════════════

type LoadStatus = 'idle' | 'loading' | 'ok' | 'error';
type LayerLoadState = Record<string, LoadStatus>;

function useStaticLayers(
    map: maplibregl.Map | null,
    ready: boolean
) {
    const [loadState, setLoadState] = useState<LayerLoadState>(() =>
        Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, 'idle' as LoadStatus]))
    );

    const loaded = useRef<Set<string>>(new Set());
    const ran = useRef(false);

    useEffect(() => {
        if (!map || !ready) return;

        if (ran.current) return; // ✅ hard lock
        ran.current = true;

        const loadLayer = async (sp: LayerSpec) => {
            if (loaded.current.has(sp.srcId)) return;

            setLoadState(s => ({ ...s, [sp.srcId]: 'loading' }));

            try {
                const res = await fetch(`/maritime/${sp.file}`, { cache: 'force-cache' });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);

                const fc: GeoJSON.FeatureCollection = await res.json();

                upsertGeoJSON(map, sp.srcId, fc);

                if (sp.kind === 'zone') applyZoneLayers(map, sp);
                else applyPoiLayer(map, sp);

                loaded.current.add(sp.srcId);

                setLoadState(s => ({ ...s, [sp.srcId]: 'ok' }));
            } catch (err) {
                upsertGeoJSON(map, sp.srcId, EMPTY_FC);

                if (sp.kind === 'zone') applyZoneLayers(map, sp);
                else applyPoiLayer(map, sp);

                setLoadState(s => ({ ...s, [sp.srcId]: 'error' }));
            }
        };

        const zones = LAYER_SPECS.filter(s => s.kind === 'zone');
        const pois = LAYER_SPECS.filter(s => s.kind === 'poi');

        Promise.all(zones.map(loadLayer)).then(() => {
            pois.forEach((sp, i) => {
                setTimeout(() => loadLayer(sp), i * 120);
            });
        });

    }, [map, ready]);

    return loadState;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §9  LAYER VISIBILITY MANAGER  (FIX §4 – legend toggles)
// ══════════════════════════════════════════════════════════════════════════════

function useLayerVisibility(map: maplibregl.Map | null) {
    const [visible, setVisible] = useState<Record<string, boolean>>(() =>
        Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, true]))
    );

    const toggle = useCallback((srcId: string) => {
        if (!map) return;
        setVisible(prev => {
            const next = !prev[srcId];
            const vis = next ? 'visible' : 'none';
            const sp = LAYER_SPECS.find(s => s.srcId === srcId);
            if (!sp) return prev;
            if (sp.kind === 'zone') {
                [`lyr-${srcId}-fill`, `lyr-${srcId}-line`, `lyr-${srcId}-hit`].forEach(id => {
                    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
                });
            } else {
                if (map.getLayer(`lyr-${srcId}`)) map.setLayoutProperty(`lyr-${srcId}`, 'visibility', vis);
            }
            return { ...prev, [srcId]: next };
        });
    }, [map]);

    return { visible, toggle };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §10  HOVER TOOLTIP  (FIX §3 – no pixel-perfect aim needed)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Attaches a DOM-based hover tooltip that queries a 16px bbox around the
 * cursor, so users don't need to precisely hover over thin border lines.
 * Returns a cleanup function.
 */
function attachHoverTooltip(map: maplibregl.Map, tooltipEl: HTMLDivElement): () => void {
    let lastIds: string[] = [];

    const onMove = (e: maplibregl.MapMouseEvent) => {
        const px = e.point;
        const queryIds = allQueryLayerIds().filter(id => map.getLayer(id));

        const features = map.queryRenderedFeatures(
            [[px.x - 16, px.y - 16], [px.x + 16, px.y + 16]],
            { layers: queryIds }
        );

        if (!features.length) {
            tooltipEl.style.display = 'none';
            return;
        }

        const f = features[0];
        const srcId = f.source as string;
        const sp = LAYER_SPECS.find(s => s.srcId === srcId);
        const p = (f.properties || {}) as Record<string, string>;
        const name = p['name'] || p['GEONAME'] || p['icao'] || sp?.label || 'Unknown';
        const sub = p['TERRITORY1'] || p['country'] || p['sovereign'] || p['zone'] || '';
        const indiaTag = sub.toLowerCase().includes('india')
            ? `<span style="color:#ff9933;font-size:7px;margin-left:4px">▲ IND</span>` : '';

        tooltipEl.innerHTML = `
            <div class="tac-popup-tag" style="font-size:7px;letter-spacing:.15em;color:#22ff88;text-transform:uppercase;margin-bottom:1px">
                ${sp?.label || 'Zone'}${indiaTag}
            </div>
            <div class="tac-popup-name" style="color:#fff;font-size:10px;font-weight:700">${name}</div>
            ${sub ? `<div class="tac-popup-sub" style="color:#666;font-size:8.5px">${sub}</div>` : ''}
            <div style="color:#22ff88;font-size:8px;margin-top:3px">
                ${Math.abs(e.lngLat.lat).toFixed(4)}°${e.lngLat.lat >= 0 ? 'N' : 'S'}
                &nbsp;·&nbsp;
                ${Math.abs(e.lngLat.lng).toFixed(4)}°${e.lngLat.lng >= 0 ? 'E' : 'W'}
            </div>`;

        // Position: follow cursor, avoid going off-screen right
        const container = map.getContainer();
        const W = container.clientWidth;
        const left = px.x + 18 > W - 180 ? px.x - 175 : px.x + 18;
        tooltipEl.style.left = `${left}px`;
        tooltipEl.style.top = `${px.y - 10}px`;
        tooltipEl.style.display = 'block';
    };

    const onLeave = () => { tooltipEl.style.display = 'none'; };

    map.on('mousemove', onMove);
    map.on('mouseout', onLeave);

    return () => {
        map.off('mousemove', onMove);
        map.off('mouseout', onLeave);
    };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §11  WGS-84 GEODESY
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
//  §12  DRAWING TOOLS  (Polygon · Circle · Line · EBL · VRM · BRM)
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
            paint: { 'fill-color': col, 'fill-opacity': src === DRAW_SRC ? 0.13 : 0.05 }
        });
        map.addLayer({
            id: `${src}-line`, type: 'line', source: src, paint: {
                'line-color': col, 'line-width': src === DRAW_SRC ? 1.8 : 1.2,
                'line-opacity': src === DRAW_SRC ? 0.9 : 0.55,
                'line-dasharray': src === DRAW_SRC ? [4, 2] : [2, 2]
            }
        });
    });
    map.addLayer({
        id: `${DRAW_SRC}-vert`, type: 'circle', source: DRAW_SRC,
        filter: ['==', '$type', 'Point'],
        paint: { 'circle-color': '#ffee44', 'circle-radius': 4, 'circle-stroke-color': '#000', 'circle-stroke-width': 1 }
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
//  §13  HUD / STYLE CONSTANTS
// ══════════════════════════════════════════════════════════════════════════════

const HUDBOX: React.CSSProperties = {
    background: 'rgba(4,10,8,0.90)',
    border: '1px solid rgba(255,255,255,0.08)',
    backdropFilter: 'blur(6px)',
    boxShadow: '0 2px 18px rgba(0,0,0,0.60)',
    borderRadius: '5px',
};

type LoadStatus2 = LoadStatus;
function Dot({ s }: { s: LoadStatus2 }) {
    const c = s === 'ok' ? '#22ff88' : s === 'error' ? '#ff4444' : s === 'loading' ? '#ffaa00' : '#333';
    return <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
        style={{ background: c, boxShadow: s === 'ok' || s === 'loading' ? `0 0 5px ${c}` : undefined }} />;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §14  DRAW TOOLBAR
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
//  §15  LEGEND PANEL  (FIX §4 – per-layer toggle switches)
// ══════════════════════════════════════════════════════════════════════════════

function ToggleSwitch({ on, onClick }: { on: boolean; onClick: () => void }) {
    return (
        <button
            onClick={onClick}
            title={on ? 'Hide layer' : 'Show layer'}
            style={{
                cursor: 'pointer',
                width: 22, height: 12,
                borderRadius: 6,
                background: on ? 'rgba(34,255,136,0.35)' : 'rgba(255,255,255,0.08)',
                border: `1px solid ${on ? 'rgba(34,255,136,0.6)' : 'rgba(255,255,255,0.12)'}`,
                position: 'relative',
                flexShrink: 0,
                transition: 'background 0.18s, border-color 0.18s',
                padding: 0,
            }}>
            <span style={{
                position: 'absolute',
                top: 1, left: on ? 11 : 1,
                width: 8, height: 8,
                borderRadius: '50%',
                background: on ? '#22ff88' : '#444',
                transition: 'left 0.18s, background 0.18s',
                boxShadow: on ? '0 0 4px #22ff88' : 'none',
                display: 'block',
            }} />
        </button>
    );
}

function Legend({
    state, showControls, visible, onToggle
}: {
    state: LayerLoadState;
    showControls: boolean;
    visible: Record<string, boolean>;
    onToggle: (srcId: string) => void;
}) {
    const [open, setOpen] = useState(true);
    const totalOk = Object.values(state).filter(v => v === 'ok').length;
    const totalLoading = Object.values(state).filter(v => v === 'loading').length;

    return (
        <div className="absolute top-3 z-30 pointer-events-auto" style={{ right: showControls ? '52px' : '8px' }}>
            <div style={{ ...HUDBOX, minWidth: 188 }} className="font-mono text-[8.5px] leading-relaxed px-3 py-2">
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
                    {/* Zone layers */}
                    {LAYER_SPECS.filter(s => s.kind === 'zone').map(sp => (
                        <div key={sp.srcId} className="flex items-center gap-1.5 mb-[3px]">
                            <svg width="24" height="9" className="shrink-0" style={{ opacity: visible[sp.srcId] ? 1 : 0.3 }}>
                                {sp.fill && <rect x="0" y="0" width="24" height="9" fill={sp.color} fillOpacity={(sp.fillAlpha ?? 0.07) * 2.5} />}
                                <line x1="0" y1="4.5" x2="24" y2="4.5" stroke={sp.color}
                                    strokeWidth={sp.lineWidth ?? 1.5}
                                    strokeDasharray={sp.dash?.join(' ') || '0'} />
                            </svg>
                            <span className="text-zinc-300 flex-1" style={{ opacity: visible[sp.srcId] ? 1 : 0.35 }}>
                                {sp.label}
                            </span>
                            <Dot s={state[sp.srcId] as LoadStatus} />
                            <ToggleSwitch on={visible[sp.srcId]} onClick={() => onToggle(sp.srcId)} />
                        </div>
                    ))}

                    <div className="my-1.5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />

                    {/* OpenSeaMap static */}
                    <div className="flex items-center gap-1.5 mb-[3px]">
                        <svg width="24" height="9" className="shrink-0">
                            <rect x="0" y="1" width="24" height="7" fill="rgba(100,180,255,0.22)" stroke="rgba(100,180,255,0.5)" strokeWidth="0.5" />
                        </svg>
                        <span className="text-zinc-300 flex-1">OpenSeaMap</span>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                        <div style={{ width: 22 }} /> {/* spacer */}
                    </div>

                    {/* POI layers */}
                    {LAYER_SPECS.filter(s => s.kind === 'poi').map(sp => (
                        <div key={sp.srcId} className="flex items-center gap-1.5 mb-[3px]">
                            <svg width="24" height="9" className="shrink-0" style={{ opacity: visible[sp.srcId] ? 1 : 0.3 }}>
                                <circle cx="5" cy="4.5" r="3.5" fill={sp.color} />
                            </svg>
                            <span className="text-zinc-300 flex-1" style={{ opacity: visible[sp.srcId] ? 1 : 0.35 }}>
                                {sp.label}
                            </span>
                            <Dot s={state[sp.srcId] as LoadStatus} />
                            <ToggleSwitch on={visible[sp.srcId]} onClick={() => onToggle(sp.srcId)} />
                        </div>
                    ))}

                    <div className="mt-1.5 text-zinc-700 text-[7px] leading-snug border-t pt-1" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span style={{ color: '#ff9933' }}>■ IND</span> vivid &nbsp;|&nbsp; foreign muted<br />
                        /public/maritime/ (static) · bbox 12°–143°E
                    </div>
                </>}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §16  THREAT DASHBOARD PANEL
// ══════════════════════════════════════════════════════════════════════════════

const THREATCON_COLOR: Record<ThreatCon, string> = {
    LOW: '#22ff88',
    BRAVO: '#ffd700',
    CHARLIE: '#ff8800',
    DELTA: '#ff2244',
};
const THREATCON_BG: Record<ThreatCon, string> = {
    LOW: 'rgba(34,255,136,0.08)',
    BRAVO: 'rgba(255,215,0,0.10)',
    CHARLIE: 'rgba(255,136,0,0.12)',
    DELTA: 'rgba(255,34,68,0.14)',
};

const DEMO_ALERTS = [
    { time: '19:38', text: 'Vessel MMSI 419000123 entered CZ without AIS ping', level: 'HIGH' },
    { time: '19:22', text: 'Radar contact bearing 245° speed 18kn unidentified', level: 'MEDIUM' },
    { time: '18:55', text: 'MPA boundary violation – fishing vessel near Lakshadweep', level: 'HIGH' },
    { time: '18:31', text: 'FIR deviation – commercial flight AC-337 route anomaly', level: 'LOW' },
    { time: '17:44', text: 'IMBL crossing confirmed, INS Vikramaditya responded', level: 'MEDIUM' },
];

function ThreatPanel({ threatcon, onThreatcon }: { threatcon: ThreatCon; onThreatcon: (t: ThreatCon) => void }) {
    const [open, setOpen] = useState(false);
    const col = THREATCON_COLOR[threatcon];

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ top: '3px', left: '50%', transform: 'translateX(-50%)' }}>
            <button
                onClick={() => setOpen(o => !o)}
                style={{
                    ...HUDBOX,
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '4px 12px',
                    border: `1px solid ${col}44`,
                    background: THREATCON_BG[threatcon],
                    cursor: 'pointer',
                    fontFamily: '"Courier New", monospace',
                    fontSize: 9, letterSpacing: '0.2em', fontWeight: 700,
                    color: col,
                }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: col, boxShadow: `0 0 6px ${col}`, display: 'inline-block' }} />
                THREATCON: {threatcon}
                <span style={{ fontSize: 8, opacity: 0.5 }}>{open ? '▲' : '▼'}</span>
            </button>

            {open && (
                <div style={{ ...HUDBOX, marginTop: 2, minWidth: 310, maxWidth: 380 }} className="font-mono text-[8.5px]">
                    {/* Level selector */}
                    <div className="flex gap-1 px-3 pt-2 pb-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        {(['LOW', 'BRAVO', 'CHARLIE', 'DELTA'] as ThreatCon[]).map(t => (
                            <button key={t} onClick={() => onThreatcon(t)}
                                style={{
                                    cursor: 'pointer', flex: 1, padding: '3px 0',
                                    borderRadius: 3, fontFamily: '"Courier New",monospace',
                                    fontSize: 8, fontWeight: 700, letterSpacing: '.1em',
                                    background: threatcon === t ? THREATCON_BG[t] : 'transparent',
                                    border: `1px solid ${threatcon === t ? THREATCON_COLOR[t] + '88' : 'rgba(255,255,255,0.08)'}`,
                                    color: THREATCON_COLOR[t],
                                }}>
                                {t}
                            </button>
                        ))}
                    </div>

                    {/* Alerts */}
                    <div className="px-3 py-2">
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mb-1.5">Recent Alerts</div>
                        {DEMO_ALERTS.map((a, i) => (
                            <div key={i} className="flex gap-2 mb-1 items-start">
                                <span className="text-zinc-600 shrink-0 tabular-nums">{a.time}</span>
                                <span style={{
                                    color: a.level === 'HIGH' ? '#ff4444' : a.level === 'MEDIUM' ? '#ffaa00' : '#22ff88',
                                    fontSize: 7,
                                }} className="shrink-0 font-bold mt-px">{a.level}</span>
                                <span className="text-zinc-400 leading-snug">{a.text}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §17  CONTACT TRACKER PANEL
// ══════════════════════════════════════════════════════════════════════════════

const CONTACT_COLOR: Record<ContactType, string> = {
    FRIEND: '#00aaff',
    NEUTRAL: '#22ff88',
    UNKNOWN: '#ffd700',
    HOSTILE: '#ff2244',
};
const CONTACT_SYMBOL: Record<ContactType, string> = {
    FRIEND: '◆', NEUTRAL: '●', UNKNOWN: '▲', HOSTILE: '✖',
};

const CONTACT_SRC = 'src-contacts';

function useContacts(map: maplibregl.Map | null) {
    const [contacts, setContacts] = useState<Contact[]>([
        { id: '1', type: 'UNKNOWN', lat: 15.2, lng: 72.8, name: 'BRAVO-01', mmsi: '419012345', heading: 45, speed: 12, timestamp: Date.now() - 3600000 },
        { id: '2', type: 'HOSTILE', lat: 12.5, lng: 80.2, name: 'TANGO-01', heading: 270, speed: 18, timestamp: Date.now() - 1800000 },
        { id: '3', type: 'FRIEND', lat: 18.0, lng: 83.5, name: 'FOXTROT-02 / INS DELHI', heading: 90, speed: 14, timestamp: Date.now() - 900000 },
        { id: '4', type: 'NEUTRAL', lat: 9.5, lng: 76.2, name: 'KOCHI MV MERCHANT', mmsi: '356789012', heading: 135, speed: 8, timestamp: Date.now() - 7200000 },
    ]);
    const srcReady = useRef(false);

    // Sync contacts to map
    useEffect(() => {
        if (!map) return;

        const syncToMap = () => {
            if (!map.isStyleLoaded()) return;

            if (!srcReady.current) {
                map.addSource(CONTACT_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({
                    id: 'lyr-contacts-circle', type: 'circle', source: CONTACT_SRC,
                    paint: {
                        'circle-color': ['match', ['get', 'type'],
                            'FRIEND', '#00aaff', 'NEUTRAL', '#22ff88', 'UNKNOWN', '#ffd700', 'HOSTILE', '#ff2244', '#888'],
                        'circle-radius': 8, 'circle-stroke-width': 2,
                        'circle-stroke-color': ['match', ['get', 'type'],
                            'FRIEND', '#004488', 'NEUTRAL', '#008844', 'UNKNOWN', '#886600', 'HOSTILE', '#880011', '#000'],
                        'circle-opacity': 0.92,
                    }
                });
                map.addLayer({
                    id: 'lyr-contacts-label', type: 'symbol', source: CONTACT_SRC,
                    layout: {
                        'text-field': ['get', 'name'],
                        'text-font': ['Noto Sans Regular'],
                        'text-size': 9, 'text-anchor': 'left',
                        'text-offset': [1.2, 0],
                        'text-optional': true,
                    },
                    paint: { 'text-color': '#ddd', 'text-halo-color': '#000', 'text-halo-width': 1.5 }
                });
                srcReady.current = true;
            }

            const fc: GeoJSON.FeatureCollection = {
                type: 'FeatureCollection',
                features: contacts.map(c => ({
                    type: 'Feature' as const,
                    geometry: { type: 'Point' as const, coordinates: [c.lng, c.lat] },
                    properties: { ...c },
                }))
            };
            (map.getSource(CONTACT_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
        };

        if (map.isStyleLoaded()) syncToMap();
        else map.once('styledata', syncToMap);
    }, [map, contacts]);

    const addContact = useCallback((c: Omit<Contact, 'id' | 'timestamp'>) => {
        setContacts(prev => [...prev, { ...c, id: crypto.randomUUID(), timestamp: Date.now() }]);
    }, []);

    const removeContact = useCallback((id: string) => {
        setContacts(prev => prev.filter(c => c.id !== id));
    }, []);

    const updateContact = useCallback((id: string, patch: Partial<Contact>) => {
        setContacts(prev => prev.map(c => c.id === id ? { ...c, ...patch } : c));
    }, []);

    return { contacts, addContact, removeContact, updateContact };
}

function ContactPanel({ contacts, onRemove, onAdd }:
    { contacts: Contact[]; onRemove: (id: string) => void; onAdd: (c: Omit<Contact, 'id' | 'timestamp'>) => void }) {
    const [open, setOpen] = useState(false);
    const [newType, setNewType] = useState<ContactType>('UNKNOWN');
    const [newName, setNewName] = useState('');
    const [newLat, setNewLat] = useState('');
    const [newLng, setNewLng] = useState('');

    const submit = () => {
        const lat = parseFloat(newLat), lng = parseFloat(newLng);
        if (!newName || isNaN(lat) || isNaN(lng)) return;
        onAdd({ type: newType, lat, lng, name: newName });
        setNewName(''); setNewLat(''); setNewLng('');
    };

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ bottom: 44, left: 56 }}>
            <button onClick={() => setOpen(o => !o)}
                style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#00aaff', border: '1px solid rgba(0,170,255,0.3)' }}>
                ◆ CONTACTS ({contacts.length}) {open ? '▲' : '▼'}
            </button>

            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 300, maxHeight: 340, overflowY: 'auto' }}
                    className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase"
                        style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        Contact Manager
                    </div>

                    {/* Contact list */}
                    <div className="px-3 py-2">
                        {contacts.map(c => (
                            <div key={c.id} className="flex items-center gap-2 mb-1.5 pb-1.5 border-b"
                                style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                <span style={{ color: CONTACT_COLOR[c.type], fontSize: 12 }}>{CONTACT_SYMBOL[c.type]}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="text-white truncate" style={{ fontSize: 9 }}>{c.name}</div>
                                    <div className="text-zinc-500" style={{ fontSize: 7.5 }}>
                                        {c.lat.toFixed(3)}°N · {c.lng.toFixed(3)}°E
                                        {c.speed ? ` · ${c.speed}kn` : ''}
                                        {c.heading != null ? ` · HDG ${c.heading}°` : ''}
                                    </div>
                                </div>
                                <span style={{
                                    color: CONTACT_COLOR[c.type], fontSize: 7,
                                    background: `${CONTACT_COLOR[c.type]}18`,
                                    border: `1px solid ${CONTACT_COLOR[c.type]}44`,
                                    borderRadius: 2, padding: '1px 3px',
                                }}>{c.type}</span>
                                <button onClick={() => onRemove(c.id)}
                                    style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10, lineHeight: 1 }}>✕</button>
                            </div>
                        ))}
                    </div>

                    {/* Add new contact */}
                    <div className="px-3 pb-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Add Contact</div>
                        <div className="flex gap-1 mb-1.5">
                            {(['FRIEND', 'NEUTRAL', 'UNKNOWN', 'HOSTILE'] as ContactType[]).map(t => (
                                <button key={t} onClick={() => setNewType(t)}
                                    style={{
                                        cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2,
                                        fontFamily: '"Courier New",monospace', fontSize: 7,
                                        color: CONTACT_COLOR[t],
                                        background: newType === t ? `${CONTACT_COLOR[t]}18` : 'transparent',
                                        border: `1px solid ${newType === t ? CONTACT_COLOR[t] + '55' : 'rgba(255,255,255,0.07)'}`,
                                    }}>{t[0]}</button>
                            ))}
                        </div>
                        <input value={newName} onChange={e => setNewName(e.target.value)}
                            placeholder="Contact name / callsign"
                            style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <div className="flex gap-1 mb-1.5">
                            <input value={newLat} onChange={e => setNewLat(e.target.value)} placeholder="Lat" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                            <input value={newLng} onChange={e => setNewLng(e.target.value)} placeholder="Lng" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        </div>
                        <button onClick={submit}
                            style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(0,170,255,0.12)', border: '1px solid rgba(0,170,255,0.35)', borderRadius: 3, color: '#00aaff', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                            + PLOT CONTACT
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §18  MISSION PLANNER PANEL
// ══════════════════════════════════════════════════════════════════════════════

const MISSION_SRC = 'src-mission';

function useMission(map: maplibregl.Map | null) {
    const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
    const srcReady = useRef(false);

    useEffect(() => {
        if (!map) return;

        const syncToMap = () => {
            if (!map.isStyleLoaded()) return;
            if (!srcReady.current) {
                map.addSource(MISSION_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({
                    id: 'lyr-mission-line', type: 'line', source: MISSION_SRC,
                    filter: ['==', '$type', 'LineString'],
                    paint: { 'line-color': '#ffee44', 'line-width': 1.6, 'line-dasharray': [5, 3], 'line-opacity': 0.85 }
                });
                map.addLayer({
                    id: 'lyr-mission-pts', type: 'circle', source: MISSION_SRC,
                    filter: ['==', '$type', 'Point'],
                    paint: { 'circle-color': '#ffee44', 'circle-radius': 5, 'circle-stroke-width': 1.5, 'circle-stroke-color': '#000', 'circle-opacity': 0.95 }
                });
                map.addLayer({
                    id: 'lyr-mission-labels', type: 'symbol', source: MISSION_SRC,
                    filter: ['==', '$type', 'Point'],
                    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-anchor': 'bottom', 'text-offset': [0, -1] },
                    paint: { 'text-color': '#ffee44', 'text-halo-color': '#000', 'text-halo-width': 1.5 }
                });
                srcReady.current = true;
            }

            const features: GeoJSON.Feature[] = [];
            if (waypoints.length >= 2) {
                features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: waypoints.map(w => [w.lng, w.lat]) }, properties: {} });
            }
            waypoints.forEach((w, i) => {
                features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [w.lng, w.lat] }, properties: { label: `WP${i + 1}`, name: w.name } });
            });

            (map.getSource(MISSION_SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };

        if (map.isStyleLoaded()) syncToMap();
        else map.once('styledata', syncToMap);
    }, [map, waypoints]);

    const addWaypoint = useCallback((w: Omit<Waypoint, 'id'>) => {
        setWaypoints(prev => [...prev, { ...w, id: crypto.randomUUID() }]);
    }, []);
    const removeWaypoint = useCallback((id: string) => {
        setWaypoints(prev => prev.filter(w => w.id !== id));
    }, []);
    const clearMission = useCallback(() => setWaypoints([]), []);

    return { waypoints, addWaypoint, removeWaypoint, clearMission };
}

function MissionPanel({ waypoints, onAdd, onRemove, onClear }:
    { waypoints: Waypoint[]; onAdd: (w: Omit<Waypoint, 'id'>) => void; onRemove: (id: string) => void; onClear: () => void }) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState('');
    const [lat, setLat] = useState('');
    const [lng, setLng] = useState('');

    // Compute route legs
    const legs = useMemo(() => {
        const result: { from: string; to: string; bearing: number; distNm: number; distKmVal: number }[] = [];
        for (let i = 0; i < waypoints.length - 1; i++) {
            const a = waypoints[i], b = waypoints[i + 1];
            const dk = distKm([a.lng, a.lat], [b.lng, b.lat]);
            const br = bearing([a.lng, a.lat], [b.lng, b.lat]);
            result.push({ from: `WP${i + 1}`, to: `WP${i + 2}`, bearing: br, distNm: dk * 0.5399568, distKmVal: dk });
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
        <div className="absolute z-30 pointer-events-auto" style={{ bottom: 44, left: 170 }}>
            <button onClick={() => setOpen(o => !o)}
                style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#ffee44', border: '1px solid rgba(255,238,68,0.3)' }}>
                ⊸ MISSION ({waypoints.length} WPT) {open ? '▲' : '▼'}
            </button>

            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 310, maxHeight: 380, overflowY: 'auto' }}
                    className="font-mono text-[8.5px]">
                    <div className="flex justify-between items-center px-3 py-2 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span className="text-[7px] tracking-widest text-zinc-500 uppercase">Mission Planner</span>
                        {waypoints.length > 0 && (
                            <button onClick={onClear}
                                style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontFamily: '"Courier New",monospace', fontSize: 8 }}>
                                CLEAR ALL
                            </button>
                        )}
                    </div>

                    {/* Waypoint list */}
                    {waypoints.length > 0 && (
                        <div className="px-3 py-2">
                            {waypoints.map((w, i) => (
                                <div key={w.id} className="flex items-center gap-2 mb-1">
                                    <span style={{ color: '#ffee44', fontSize: 8, width: 24 }}>WP{i + 1}</span>
                                    <div className="flex-1">
                                        <div className="text-white" style={{ fontSize: 8.5 }}>{w.name}</div>
                                        <div className="text-zinc-500" style={{ fontSize: 7.5 }}>
                                            {w.lat.toFixed(4)}°N · {w.lng.toFixed(4)}°E
                                        </div>
                                    </div>
                                    <button onClick={() => onRemove(w.id)}
                                        style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10 }}>✕</button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Route legs */}
                    {legs.length > 0 && (
                        <div className="px-3 pb-2 border-t border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                            <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1">Route Legs</div>
                            {legs.map((l, i) => (
                                <div key={i} className="flex gap-2 text-zinc-400 mb-0.5" style={{ fontSize: 8 }}>
                                    <span style={{ color: '#ffee44' }}>{l.from}→{l.to}</span>
                                    <span>BRG {l.bearing.toFixed(0).padStart(3, '0')}°M</span>
                                    <span>{l.distNm.toFixed(1)} nm</span>
                                    <span className="text-zinc-600">({l.distKmVal.toFixed(0)} km)</span>
                                </div>
                            ))}
                            <div className="mt-1 text-zinc-300" style={{ fontSize: 8.5 }}>
                                Total distance: <span style={{ color: '#ffee44' }}>{totalNm.toFixed(1)} nm</span>
                            </div>
                        </div>
                    )}

                    {/* Add waypoint */}
                    <div className="px-3 py-2">
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mb-1.5">Add Waypoint</div>
                        <input value={name} onChange={e => setName(e.target.value)} placeholder="Waypoint name (optional)"
                            style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <div className="flex gap-1 mb-2">
                            <input value={lat} onChange={e => setLat(e.target.value)} placeholder="Lat"
                                style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                            <input value={lng} onChange={e => setLng(e.target.value)} placeholder="Lng"
                                style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        </div>
                        <button onClick={submit}
                            style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(255,238,68,0.10)', border: '1px solid rgba(255,238,68,0.35)', borderRadius: 3, color: '#ffee44', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                            + ADD WAYPOINT
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §19  INTEL FEED PANEL
// ══════════════════════════════════════════════════════════════════════════════

const PRIO_COLOR: Record<IntelItem['priority'], string> = {
    LOW: '#22ff88', MEDIUM: '#ffd700', HIGH: '#ff8800', FLASH: '#ff2244',
};

const DEMO_INTEL: IntelItem[] = [
    { id: '1', time: '19:42', priority: 'HIGH', category: 'SIGINT', text: 'Anomalous comms intercept bearing 142° Indian Ocean; non-standard maritime freq 156.3 MHz' },
    { id: '2', time: '19:38', priority: 'FLASH', category: 'AIS', text: 'MMSI 419087432 "MV SHADOW" dark contact detected – GPS spoofing signature confirmed' },
    { id: '3', time: '19:21', priority: 'MEDIUM', category: 'IMINT', text: 'SAR overpass imagery confirms 3-vessel formation N 12.4° E 78.2°, course 245° speed 16kn' },
    { id: '4', time: '18:55', priority: 'HIGH', category: 'AIS', text: 'Tanker route deviation flagged – entered restricted zone near Lakshadweep EEZ without clearance' },
    { id: '5', time: '18:30', priority: 'LOW', category: 'HUMINT', text: 'Fishermen report lights off Minicoy Island; possible unlit vessel 0200-0400 LT' },
    { id: '6', time: '17:44', priority: 'MEDIUM', category: 'METOC', text: 'Sea state 4–5 forecast Arabian Sea quadrant 1800-2200 UTC; ops caution advised' },
];

function IntelPanel() {
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<IntelItem[]>(DEMO_INTEL);
    const [newText, setNewText] = useState('');
    const [newPrio, setNewPrio] = useState<IntelItem['priority']>('MEDIUM');
    const [newCat, setNewCat] = useState('HUMINT');

    const addItem = () => {
        if (!newText.trim()) return;
        const now = new Date();
        const t = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
        setItems(prev => [{ id: crypto.randomUUID(), time: t, priority: newPrio, category: newCat, text: newText }, ...prev]);
        setNewText('');
    };

    const flash = items.filter(i => i.priority === 'FLASH').length;

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ bottom: 44, left: 320 }}>
            <button onClick={() => setOpen(o => !o)}
                style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#ff8800', border: '1px solid rgba(255,136,0,0.3)' }}>
                ◈ INTEL
                {flash > 0 && <span style={{ background: '#ff2244', borderRadius: 8, padding: '0 4px', color: '#fff', fontSize: 7 }}>FLASH</span>}
                &nbsp;{open ? '▲' : '▼'}
            </button>

            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 360, maxHeight: 400, overflowY: 'auto' }}
                    className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        Intelligence Feed
                    </div>

                    {/* Feed */}
                    <div className="px-3 py-2">
                        {items.map(item => (
                            <div key={item.id} className="flex gap-2 mb-2 pb-1.5 border-b items-start" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                <div className="shrink-0 text-right" style={{ width: 28 }}>
                                    <div className="text-zinc-600" style={{ fontSize: 7.5 }}>{item.time}</div>
                                    <div style={{ fontSize: 6.5, color: PRIO_COLOR[item.priority], fontWeight: 700 }}>{item.priority}</div>
                                </div>
                                <div>
                                    <span style={{ fontSize: 7, color: '#555', marginRight: 4 }}>[{item.category}]</span>
                                    <span style={{ color: '#bbb', fontSize: 8.5, lineHeight: 1.4 }}>{item.text}</span>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Add report */}
                    <div className="px-3 pb-3 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Log Report</div>
                        <div className="flex gap-1 mb-1.5">
                            {(['LOW', 'MEDIUM', 'HIGH', 'FLASH'] as IntelItem['priority'][]).map(p => (
                                <button key={p} onClick={() => setNewPrio(p)}
                                    style={{ cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2, fontFamily: '"Courier New",monospace', fontSize: 6.5, fontWeight: 700, color: PRIO_COLOR[p], background: newPrio === p ? `${PRIO_COLOR[p]}18` : 'transparent', border: `1px solid ${newPrio === p ? PRIO_COLOR[p] + '55' : 'rgba(255,255,255,0.07)'}` }}>
                                    {p}
                                </button>
                            ))}
                        </div>
                        <input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="Category (AIS / SIGINT / HUMINT…)"
                            style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <textarea value={newText} onChange={e => setNewText(e.target.value)} placeholder="Intel text…" rows={2}
                            style={{ width: '100%', marginBottom: 6, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'vertical' }} />
                        <button onClick={addItem}
                            style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(255,136,0,0.10)', border: '1px solid rgba(255,136,0,0.35)', borderRadius: 3, color: '#ff8800', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                            + LOG REPORT
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §20  METOC PANEL  (Meteorological & Oceanographic)
// ══════════════════════════════════════════════════════════════════════════════

const BEAUFORT: Record<number, string> = {
    0: 'Calm', 1: 'Light air', 2: 'Light breeze', 3: 'Gentle', 4: 'Moderate',
    5: 'Fresh', 6: 'Strong', 7: 'Near gale', 8: 'Gale', 9: 'Severe gale', 10: 'Storm', 11: 'Violent', 12: 'Hurricane',
};

function MetocPanel() {
    const [open, setOpen] = useState(false);
    const [bf, setBf] = useState(4);
    const [wdir, setWdir] = useState(225);
    const [wspd, setWspd] = useState(18);
    const [vis, setVis] = useState(8);
    const [sst, setSst] = useState(28.4);
    const [waveH, setWaveH] = useState(1.8);
    const [swellDir, setSwellDir] = useState(210);

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ bottom: 44, left: 440 }}>
            <button onClick={() => setOpen(o => !o)}
                style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#44ffee', border: '1px solid rgba(68,255,238,0.3)' }}>
                ⛅ METOC {open ? '▲' : '▼'}
            </button>

            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 250 }}
                    className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        METOC Status
                    </div>
                    <div className="px-3 py-2 grid gap-1.5">
                        {[
                            ['BEAUFORT', `${bf} – ${BEAUFORT[bf]}`, '#44ffee'],
                            ['WIND', `${wdir}° / ${wspd} kn`, '#44ffee'],
                            ['WAVE HGT', `${waveH.toFixed(1)} m`, '#00aaff'],
                            ['SWELL DIR', `${swellDir}°`, '#00aaff'],
                            ['SST', `${sst.toFixed(1)} °C`, '#ff8844'],
                            ['VISIBILITY', `${vis} nm`, vis < 3 ? '#ff4444' : '#22ff88'],
                        ].map(([k, v, c]) => (
                            <div key={k as string} className="flex justify-between items-center">
                                <span className="text-zinc-600 text-[7px] tracking-wider">{k as string}</span>
                                <span style={{ color: c as string, fontWeight: 700, fontSize: 9 }}>{v as string}</span>
                            </div>
                        ))}
                    </div>

                    {/* Simple adjusters */}
                    <div className="px-3 pb-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Adjust</div>
                        <label className="flex justify-between mb-1 text-zinc-500">
                            <span>Beaufort <span style={{ color: '#44ffee' }}>{bf}</span></span>
                            <input type="range" min={0} max={12} value={bf} onChange={e => setBf(+e.target.value)} style={{ width: 100, accentColor: '#44ffee' }} />
                        </label>
                        <label className="flex justify-between mb-1 text-zinc-500">
                            <span>Vis nm <span style={{ color: '#22ff88' }}>{vis}</span></span>
                            <input type="range" min={0} max={30} value={vis} onChange={e => setVis(+e.target.value)} style={{ width: 100, accentColor: '#22ff88' }} />
                        </label>
                        <label className="flex justify-between mb-1 text-zinc-500">
                            <span>Wave m <span style={{ color: '#00aaff' }}>{waveH.toFixed(1)}</span></span>
                            <input type="range" min={0} max={15} step={0.1} value={waveH} onChange={e => setWaveH(+e.target.value)} style={{ width: 100, accentColor: '#00aaff' }} />
                        </label>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §21  SITREP PANEL  (Situation Report Generator)
// ══════════════════════════════════════════════════════════════════════════════

function SitrepPanel({ contacts, waypoints, threatcon }:
    { contacts: Contact[]; waypoints: Waypoint[]; threatcon: ThreatCon }) {
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState(false);

    const sitrep = useMemo(() => {
        const now = new Date();
        const utc = now.toISOString().slice(0, 19).replace('T', ' ') + 'Z';
        const hostile = contacts.filter(c => c.type === 'HOSTILE');
        const unknown = contacts.filter(c => c.type === 'UNKNOWN');
        const friend = contacts.filter(c => c.type === 'FRIEND');

        return `SITREP – INDIAN COAST GUARD COP
DTG: ${utc}
THREATCON: ${threatcon}
──────────────────────────────────
SITUATION:
${friend.length} FRIENDLY assets tracked.
${unknown.length} UNKNOWN contacts require ID.
${hostile.length > 0 ? `${hostile.length} HOSTILE contacts – immediate attention required.` : 'No confirmed hostile contacts.'}

FRIENDLY ASSETS:
${friend.length ? friend.map(c => `  - ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E${c.heading != null ? ' HDG ' + c.heading + '°' : ''}${c.speed ? ' ' + c.speed + 'kn' : ''}`).join('\n') : '  None tracked.'}

UNKNOWN/HOSTILE:
${[...unknown, ...hostile].length ? [...unknown, ...hostile].map(c => `  [${c.type}] ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E`).join('\n') : '  None.'}

MISSION WAYPOINTS: ${waypoints.length}
${waypoints.map((w, i) => `  WP${i + 1}: ${w.name}  ${w.lat.toFixed(4)}°N ${w.lng.toFixed(4)}°E`).join('\n') || '  No active mission.'}

──────────────────────────────────
END SITREP`;
    }, [contacts, waypoints, threatcon]);

    const copy = () => {
        navigator.clipboard.writeText(sitrep).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
    };

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ bottom: 44, left: 560 }}>
            <button onClick={() => setOpen(o => !o)}
                style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#bb44ff', border: '1px solid rgba(187,68,255,0.3)' }}>
                ≡ SITREP {open ? '▲' : '▼'}
            </button>

            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 360 }}
                    className="font-mono text-[8.5px]">
                    <div className="flex justify-between items-center px-3 py-2 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span className="text-[7px] tracking-widest text-zinc-500 uppercase">Situation Report</span>
                        <button onClick={copy}
                            style={{ cursor: 'pointer', padding: '2px 8px', background: copied ? 'rgba(34,255,136,0.12)' : 'rgba(187,68,255,0.10)', border: `1px solid ${copied ? 'rgba(34,255,136,0.4)' : 'rgba(187,68,255,0.35)'}`, borderRadius: 3, color: copied ? '#22ff88' : '#bb44ff', fontFamily: '"Courier New",monospace', fontSize: 8 }}>
                            {copied ? 'COPIED ✓' : 'COPY'}
                        </button>
                    </div>
                    <pre style={{ padding: '10px 12px', color: '#aaa', fontSize: 7.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowY: 'auto', maxHeight: 340 }}>
                        {sitrep}
                    </pre>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §22  MAIN MAP COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?: [number, number];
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
    const hoverDivRef = useRef<HTMLDivElement>(null);

    const [ready, setReady] = useState(false);
    const [clock, setClock] = useState('');
    const [cursor, setCursor] = useState<{ lat: number; lng: number } | null>(null);
    const [threatcon, setThreatcon] = useState<ThreatCon>('LOW');

    const { mapState, setMapState } = useMapGlobalState();

    const syncState = useCallback(() => {
        const m = mapRef.current; if (!m) return;
        const c = m.getCenter(); const b = m.getBounds();
        setMapState({
            center: { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) },
            bounds: { north: +b.getNorth().toFixed(6), south: +b.getSouth().toFixed(6), east: +b.getEast().toFixed(6), west: +b.getWest().toFixed(6) },
            zoom: +m.getZoom().toFixed(2),
        });
    }, [setMapState]);

    // Map initialization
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
            map.addSource('osm-sea', {
                type: 'raster',
                tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
                tileSize: 256, maxzoom: 18,
                attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a>',
            });
            map.addLayer({ id: 'osm-sea-lyr', type: 'raster', source: 'osm-sea', paint: { 'raster-opacity': 0.68 } });
            initDrawSources(map);
            map.resize(); syncState(); setReady(true);
        });

        map.on('moveend', syncState);
        map.on('zoomend', syncState);
        map.on('mousemove', e => setCursor({ lat: +e.lngLat.lat.toFixed(5), lng: +e.lngLat.lng.toFixed(5) }));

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

    // Hover tooltip (attached after ready)
    useEffect(() => {
        if (!ready || !mapRef.current || !hoverDivRef.current) return;
        const cleanup = attachHoverTooltip(mapRef.current, hoverDivRef.current);
        return cleanup;
    }, [ready]);

    // Layer loading (FIX §1)
    const loadState = useStaticLayers(ready ? mapRef.current : null, ready);

    // Layer visibility toggles (FIX §4)
    const { visible, toggle } = useLayerVisibility(ready ? mapRef.current : null);

    // Contact tracker
    const { contacts, addContact, removeContact } = useContacts(ready ? mapRef.current : null);

    // Mission planner
    const { waypoints, addWaypoint, removeWaypoint, clearMission } = useMission(ready ? mapRef.current : null);

    // Drawing tools
    const { state: drawState, setMode, clearAll } = useDrawing(ready ? mapRef.current : null);

    const scale = useMemo(() => {
        const r = Math.round(Math.pow(2, 20 - mapState.zoom) * 120_000);
        return `1:${r.toLocaleString()}`;
    }, [mapState.zoom]);

    const anyLoading = Object.values(loadState).some(v => v === 'loading');

    return (
        <div className={cn('flex-1 relative overflow-hidden border rounded-md border-dashed border-emerald-900/50 bg-black', className)} {...props}>
            {/* CRT scanline overlay */}
            <div className="absolute inset-0 pointer-events-none z-10"
                style={{ background: 'repeating-linear-gradient(0deg,#00000008 0px,#00000008 2px,transparent 2px,transparent 4px)' }} />

            {/* Map container */}
            <div ref={cntRef} className="absolute inset-0 w-full h-full" />

            {/* Grid */}
            {ready && showGrid && mapRef.current && <GridCanvas map={mapRef.current} />}

            {/* ── Hover tooltip DOM node (FIX §3) ─────────────────── */}
            <div ref={hoverDivRef} style={{
                display: 'none',
                position: 'absolute',
                pointerEvents: 'none',
                zIndex: 50,
                fontFamily: '"Courier New", monospace',
                background: 'rgba(4,10,8,0.96)',
                border: '1px solid rgba(34,255,136,0.3)',
                borderRadius: 4,
                padding: '6px 10px',
                minWidth: 130,
                maxWidth: 220,
                boxShadow: '0 0 18px rgba(34,255,136,0.07)',
            }} />

            {/* ── TOP-LEFT: Map center ──────────────────────────── */}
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

            {/* ── TOP-CENTER: Threat Dashboard (replaces clock) ─── */}
            {/* <ThreatPanel threatcon={threatcon} onThreatcon={setThreatcon} /> */}
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
                <div style={HUDBOX} className="font-mono text-[9px] px-4 py-1.5 flex items-center gap-3 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse"
                        style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                    <span className="text-zinc-300">{clock}</span>
                    {anyLoading && <span className="text-amber-400 animate-pulse">↻ LOADING</span>}
                </div>
            </div>

            {/* ── TOP-CENTER-RIGHT: Clock ───────────────────────── */}
            <div className="absolute z-30 pointer-events-none" style={{ top: '3px', right: showControls ? '92px' : '48px' }}>
                <div style={HUDBOX} className="font-mono text-[9px] px-3 py-1.5 flex items-center gap-2 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                    <span className="text-zinc-300">{clock}</span>
                    {anyLoading && <span className="text-amber-400 animate-pulse text-[8px]">↻</span>}
                </div>
            </div>

            {/* ── BOTTOM-LEFT: Bounds + cursor ──────────────────── */}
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

            {/* ── LEGEND (FIX §4: toggles) ─────────────────────── */}
            <Legend state={loadState} showControls={showControls} visible={visible} onToggle={toggle} />

            {/* ── DRAWING TOOLBAR ──────────────────────────────── */}
            {ready && <Toolbar mode={drawState.mode} onMode={setMode} onClear={clearAll} />}

            {/* ── MILITARY PANELS ──────────────────────────────── */}
            <ContactPanel contacts={contacts} onRemove={removeContact} onAdd={addContact} />
            <MissionPanel waypoints={waypoints} onAdd={addWaypoint} onRemove={removeWaypoint} onClear={clearMission} />
            <IntelPanel />
            <MetocPanel />
            <SitrepPanel contacts={contacts} waypoints={waypoints} threatcon={threatcon} />

            {/* ── CROSSHAIR ─────────────────────────────────────── */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ zIndex: 25 }}>
                <div className="relative opacity-40">
                    <div className="absolute" style={{ top: '50%', left: '-28px', right: '-28px', height: '1px', background: 'rgba(255,255,255,0.6)', transform: 'translateY(-50%)' }} />
                    <div className="absolute" style={{ left: '50%', top: '-28px', bottom: '-28px', width: '1px', background: 'rgba(255,255,255,0.6)', transform: 'translateX(-50%)' }} />
                    <div style={{ width: '12px', height: '12px', border: '1px solid rgba(255,255,255,0.6)', borderRadius: '50%' }} />
                </div>
            </div>

            {/* ── GLOBAL STYLES ────────────────────────────────── */}
            <style>{`
                .maplibregl-popup-content{background:transparent!important;padding:0!important;box-shadow:none!important;}
                .maplibregl-popup-tip{display:none!important;}
                .tac-popup-inner{
                    font-family:'Courier New',Courier,monospace;
                    background:rgba(4,10,8,0.97);padding:9px 13px;
                    border:1px solid rgba(34,255,136,0.3);border-radius:4px;
                    min-width:160px;box-shadow:0 0 22px rgba(34,255,136,0.09);
                }
                .tac-popup-tag  {color:#22ff88;font-size:7.5px;letter-spacing:.15em;text-transform:uppercase;margin-bottom:2px;}
                .tac-popup-name {color:#fff;font-weight:700;font-size:11px;margin-bottom:2px;}
                .tac-popup-sub  {color:#555;font-size:9px;letter-spacing:.08em;}
                .tac-p-extra    {color:#888;font-size:8.5px;margin-top:3px;}
                .tac-popup-coord{color:#22ff88;font-size:9px;margin-top:5px;}
                .tac-popup-wgs  {color:#222;font-size:7.5px;margin-top:1px;}
                .maplibregl-ctrl-scale{background:rgba(4,10,8,0.85)!important;border-color:rgba(255,255,255,0.1)!important;color:#555!important;font-family:'Courier New',monospace!important;font-size:8.5px!important;}
                .maplibregl-ctrl-attrib{background:rgba(4,10,8,0.75)!important;color:#333!important;font-size:7.5px!important;}
                .maplibregl-ctrl-attrib a{color:#444!important;}
                input[type=range]{height:4px;}
                textarea,input{outline:none;}
            `}</style>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §23  PUBLIC EXPORT  (self-wrapping provider)
// ══════════════════════════════════════════════════════════════════════════════

export default function TacticalMaritimeMap(props: TacticalMaritimeMapProps) {
    const ctx = useContext(MapStateContext);
    if (ctx) return <TacticalMaritimeMapInner {...props} />;
    return <MapStateProvider><TacticalMaritimeMapInner {...props} /></MapStateProvider>;
}
'use client';

/**
 * ╔══════════════════════════════════════════════════════════════════════════════╗
 * ║  TACTICAL MARITIME MAP  v16  –  Indian Coast Guard / Navy COP              ║
 * ║                                                                             ║
 * ║  v16 CHANGES (on top of v15):                                              ║
 * ║  1. [PERF] 100-vessel simulation with water-only positioning               ║
 * ║  2. [NEW]  6 movement patterns: loiter/zigzag/circle/drift/parallel/meet   ║
 * ║  3. [NEW]  §46 Behavior detection engine + real-time alert panel          ║
 * ║  4. [NEW]  Collapsible left-middle toolbar                                 ║
 * ║  5. [NEW]  Full historical path from vessel start + predicted path         ║
 * ║  6. [NEW]  Per-vessel tracking toggle with crosshair overlay               ║
 * ╚══════════════════════════════════════════════════════════════════════════════╝
 */

import React, {
    useEffect, useRef, useState, useCallback,
    createContext, useContext, useMemo,
} from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { cn } from '@/lib/utils';
import { createPortal } from 'react-dom';
import { useMapSidebar, type MapPanelKey } from './map-sidebar-context';
import BottomControlBar from '../cop/components/ui/bottom-control-bar';
import { ThreatAlertBanner } from '../cop/components/panels/threat';

// ══════════════════════════════════════════════════════════════════════════════
//  §1  TYPES
// ══════════════════════════════════════════════════════════════════════════════

export interface MapBounds { north: number; south: number; east: number; west: number; }
export interface MapGlobalState {
    center: { lat: number; lng: number };
    bounds: MapBounds;
    zoom: number;
}

type DrawMode = 'idle' | 'polygon' | 'circle' | 'line' | 'ebl' | 'vrm' | 'brm' | 'coord-copy' | 'loc-drop';
export type DisplayMode = 'only-india' | 'india-centric' | 'global';
type SpecialCursorMode = 'coord-copy' | 'loc-drop' | null;

interface DrawnFeature { id: string; mode: DrawMode; geojson: GeoJSON.Feature; }

export type ThreatCon = 'LOW' | 'BRAVO' | 'CHARLIE' | 'DELTA';
export type ContactType = 'FRIEND' | 'NEUTRAL' | 'UNKNOWN' | 'HOSTILE';

type ThreatType = 'ANOMALY' | 'IMBL_CROSS' | 'UNAUTHORIZED' | 'COLLISION' | 'LOITERING';
interface Threat {
    id: string;
    type: ThreatType;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    location: { lng: number; lat: number };
    timestamp: number;
    title: string;
    description: string;
    vesselId?: string;
    data?: Record<string, unknown>;
}

export interface Contact {
    id: string; type: ContactType; lat: number; lng: number;
    name: string; mmsi?: string; heading?: number; speed?: number;
    notes?: string; timestamp: number;
}
export interface Waypoint { id: string; lat: number; lng: number; name: string; alt?: number; }
export interface IntelItem {
    id: string; time: string; priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'FLASH';
    category: string; text: string; geo?: { lat: number; lng: number };
}
export interface MapBookmark { id: string; name: string; center: [number, number]; zoom: number; timestamp: number; }

// ══════════════════════════════════════════════════════════════════════════════
//  §2  MILITARY-GRADE TACTICAL STYLING CONSTANTS
// ══════════════════════════════════════════════════════════════════════════════

const TACTICAL_PRIMARY = '#22ff88';
const TACTICAL_SECONDARY = '#1a8fcc';
const TACTICAL_WARN = '#ffaa00';
const TACTICAL_ALERT = '#ff2244';
const TACTICAL_DARK_BG = 'rgba(4,10,8,0.96)';
const TACTICAL_MED_BG = 'rgba(8,18,14,0.92)';
const TACTICAL_LIGHT_BG = 'rgba(14,28,22,0.88)';

/** Military-grade HUD panel base style */
const HUDBOX: React.CSSProperties = {
    background: TACTICAL_DARK_BG,
    border: '1px solid rgba(34,255,136,0.28)',
    borderRadius: '2px',
    boxShadow: '0 0 0 1px rgba(0,0,0,0.9), 0 8px 32px rgba(0,0,0,0.85), inset 0 0 12px rgba(34,255,136,0.04), 0 0 20px rgba(34,255,136,0.08)',
    backdropFilter: 'blur(6px)',
};

const HUDBOX_ACCENT = (col: string): React.CSSProperties => ({
    ...HUDBOX,
    border: `1px solid ${col}33`,
    boxShadow: `0 0 0 1px rgba(0,0,0,0.9), 0 6px 28px rgba(0,0,0,0.80), inset 0 1px 0 ${col}0a`,
});

// ══════════════════════════════════════════════════════════════════════════════
//  §3  GLOBAL MAP STATE CONTEXT
// ══════════════════════════════════════════════════════════════════════════════

interface MapStateCtxValue { mapState: MapGlobalState; setMapState: React.Dispatch<React.SetStateAction<MapGlobalState>>; }
export const MapStateContext = createContext<MapStateCtxValue | null>(null);

const DEFAULT_STATE: MapGlobalState = {
    center: { lat: 20.5, lng: 88.0 },
    bounds: { north: 24.5, south: 16.5, east: 93.5, west: 82.5 },
    zoom: 7.5,
};

export function MapStateProvider({ children }: { children: React.ReactNode }) {
    const [mapState, setMapState] = useState<MapGlobalState>(DEFAULT_STATE);
    return <MapStateContext.Provider value={{ mapState, setMapState }}>{children}</MapStateContext.Provider>;
}
export function useMapGlobalState(): MapStateCtxValue {
    const ctx = useContext(MapStateContext);
    if (!ctx) throw new Error('useMapGlobalState must be inside <MapStateProvider>');
    return ctx;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §4  GRID CANVAS  (dual-draw: shadow + color → visible on ALL chart themes)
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
        const W = el.width, H = el.height;
        ctx.clearRect(0, 0, W, H);

        const z = map.getZoom(); const step = gridStep(z);
        const b = map.getBounds();
        const W_ = b.getWest(), E_ = b.getEast();
        const S_ = Math.max(b.getSouth(), -85), N_ = Math.min(b.getNorth(), 85);
        const lng0 = Math.floor(W_ / step) * step;
        const lat0 = Math.floor(S_ / step) * step;

        ctx.save();
        ctx.setLineDash([4, 5]);

        // ── PASS 1: thick dark shadow (legible on bright/outdoor/hillside charts) ──
        ctx.strokeStyle = 'rgba(0,0,0,0.60)';
        ctx.lineWidth = 1.5; ctx.globalAlpha = 1;
        let cc = 0;
        for (let lng = lng0; lng <= E_ + step && cc < 80; lng = +(lng + step).toFixed(9), cc++) {
            const p = map.project([lng, N_]), q = map.project([lng, S_]);
            ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(q.x, H); ctx.stroke();
        }
        cc = 0;
        for (let lat = lat0; lat <= N_ + step && cc < 80; lat = +(lat + step).toFixed(9), cc++) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([W_, lat]), q = map.project([E_, lat]);
            ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(W, q.y); ctx.stroke();
        }

        // ── PASS 2: tactical green on top (legible on dark/satellite charts) ──
        ctx.strokeStyle = 'rgba(34,220,150,0.65)';
        ctx.lineWidth = 0.8;
        cc = 0;
        for (let lng = lng0; lng <= E_ + step && cc < 80; lng = +(lng + step).toFixed(9), cc++) {
            const p = map.project([lng, N_]), q = map.project([lng, S_]);
            ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(q.x, H); ctx.stroke();
        }
        cc = 0;
        for (let lat = lat0; lat <= N_ + step && cc < 80; lat = +(lat + step).toFixed(9), cc++) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([W_, lat]), q = map.project([E_, lat]);
            ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(W, q.y); ctx.stroke();
        }

        ctx.globalAlpha = 1;
        ctx.restore();
        ctx.setLineDash([]);

        // Labels with dark halo for readability on any background
        ctx.font = 'bold 9px "Courier New", monospace';
        const midLat = (N_ + S_) / 2, midLng = (W_ + E_) / 2;
        for (let lng = lng0; lng <= E_ + step; lng = +(lng + step).toFixed(9)) {
            const p = map.project([lng, midLat]);
            if (p.x < 52 || p.x > W - 52) continue;
            const lbl = dmsLabel(+lng.toFixed(8), 'lng');
            ctx.textAlign = 'center';
            ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,1.0)';
            ctx.strokeText(lbl, p.x, H - 12);
            ctx.fillStyle = 'rgba(34,220,150,0.98)'; ctx.fillText(lbl, p.x, H - 12);
        }
        for (let lat = lat0; lat <= N_ + step; lat = +(lat + step).toFixed(9)) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([midLng, lat]);
            if (p.y < 14 || p.y > H - 28) continue;
            const lbl = dmsLabel(+lat.toFixed(8), 'lat');
            ctx.textAlign = 'left';
            ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,1.0)';
            ctx.strokeText(lbl, 5, p.y + 4);
            ctx.fillStyle = 'rgba(34,220,150,0.98)'; ctx.fillText(lbl, 5, p.y + 4);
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
//  §5  STATIC LAYER REGISTRY
// ══════════════════════════════════════════════════════════════════════════════

interface LayerSpec {
    file: string; srcId: string; label: string; color: string;
    kind: 'zone' | 'poi' | 'tile'; fill?: boolean; fillAlpha?: number;
    lineWidth?: number; dash?: number[]; radius?: number;
    strokeColor?: string; indiaOwned?: boolean;
}

const LAYER_SPECS: LayerSpec[] = [
    { file: 'eez_in.json', srcId: 'src-eez', label: 'EEZ (200nm)', color: '#1A8FCC', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 0.825, dash: [], indiaOwned: true },
    { file: 'tw.json', srcId: 'src-tw', label: 'TW (12nm)', color: '#00B366', kind: 'zone', fill: true, fillAlpha: 0.08, lineWidth: 0.75, dash: [8, 3], indiaOwned: true },
    { file: 'cz.json', srcId: 'src-cz', label: 'CZ (24nm)', color: '#CC9500', kind: 'zone', fill: true, fillAlpha: 0.06, lineWidth: 0.675, dash: [6, 2, 1, 2], indiaOwned: true },
    { file: 'sl.json', srcId: 'src-sl', label: 'SHP-LANES', color: '#CC1133', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 0.5625, dash: [5, 3, 2, 3], indiaOwned: true },
    { file: 'imbl.json', srcId: 'src-imbl', label: 'IMBL', color: '#FF2244', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 0.9375, dash: [14, 4], indiaOwned: true },
    { file: 'isrr.json', srcId: 'src-isrr', label: 'ISRR', color: '#996633', kind: 'zone', fill: true, fillAlpha: 0.05, lineWidth: 0.4875, dash: [10, 4, 2, 4], indiaOwned: true },
    { file: 'fir_in.json', srcId: 'src-fir', label: 'FIR (India)', color: '#7733CC', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 0.525, dash: [12, 5, 3, 5], indiaOwned: true },
    { file: 'mpa.json', srcId: 'src-mpa', label: 'MPA', color: '#DD7700', kind: 'zone', fill: true, fillAlpha: 0.06, lineWidth: 0.45, dash: [5, 2], indiaOwned: true },
    { file: 'oda.json', srcId: 'src-oda', label: 'ODA / Safety', color: '#BB3388', kind: 'zone', fill: true, fillAlpha: 0.05, lineWidth: 0.4125, dash: [3, 2], indiaOwned: true },
    { file: 'ports.json', srcId: 'src-ports', label: 'Port', color: '#FFD700', kind: 'poi', radius: 7, strokeColor: '#1a1200' },
    { file: 'anchorages.json', srcId: 'src-anch', label: 'Anchorage', color: '#FF9933', kind: 'poi', radius: 6, strokeColor: '#1a0800' },
    { file: 'radar.json', srcId: 'src-radar', label: 'Radar Station', color: '#22DDFF', kind: 'poi', radius: 6, strokeColor: '#001133' },
    { file: 'spm.json', srcId: 'src-spm', label: 'SPM', color: '#DD33FF', kind: 'poi', radius: 6, strokeColor: '#220033' },
    { file: 'platforms.json', srcId: 'src-plat', label: 'Oil Platform', color: '#FF5533', kind: 'poi', radius: 6, strokeColor: '#220800' },
    { file: 'oil_terminals.json', srcId: 'src-oiltm', label: 'Oil Terminal', color: '#CC8833', kind: 'poi', radius: 6, strokeColor: '#1a0a00' },
];

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

// ══════════════════════════════════════════════════════════════════════════════
//  §6  INDIA DETECTION EXPRESSION
// ══════════════════════════════════════════════════════════════════════════════

const INDIA_EXPR: maplibregl.ExpressionSpecification = [
    'any',
    ['==', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'country'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'sovereign'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'GEONAME'], '']], 'india'],
    ['==', ['coalesce', ['get', 'ISO_Ter1'], ''], 'IND'],
    ['==', ['downcase', ['coalesce', ['get', 'ADM0_A3'], '']], 'ind'],
    ['==', ['downcase', ['coalesce', ['get', 'SOVEREIGN1'], '']], 'india'],
    ['==', ['coalesce', ['get', 'ISO_SOV1'], ''], 'IND'],
    ['in', 'andaman', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'nicobar', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'lakshadweep', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'laccadive', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'minicoy', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'andaman', ['downcase', ['coalesce', ['get', 'SOVEREIGN1'], '']]],
    ['in', 'lakshadweep', ['downcase', ['coalesce', ['get', 'SOVEREIGN1'], '']]],
];

// ══════════════════════════════════════════════════════════════════════════════
//  §7  DYNAMIC COUNTRY COLOR SYSTEM
// ══════════════════════════════════════════════════════════════════════════════

const SAFE_COUNTRY_HUES = [68, 76, 85, 95, 105, 115, 125, 222, 230, 238, 246, 256, 264, 327, 335, 342];

function djb2Hash(s: string): number {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (((h << 5) + h) ^ s.charCodeAt(i)) >>> 0;
    return h;
}
function hslHex(hDeg: number, sPct: number, lPct: number): string {
    const s = sPct / 100, l = lPct / 100;
    const k = (n: number) => (n + hDeg / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
    return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}
function assignCountryColor(territory: string): string {
    if (!territory) return '#1e1208';
    const hue = SAFE_COUNTRY_HUES[djb2Hash(territory.toLowerCase()) % SAFE_COUNTRY_HUES.length];
    return hslHex(hue, 48, 38);
}
function buildForeignColorExpr(fc: GeoJSON.FeatureCollection, isIndia: maplibregl.ExpressionSpecification, indiaColor: string): maplibregl.ExpressionSpecification {
    const seen = new Map<string, string>();
    for (const f of fc.features) {
        const p = (f.properties ?? {}) as Record<string, string>;
        const key = (p['TERRITORY1'] ?? p['country'] ?? p['sovereign'] ?? p['ISO_Ter1'] ?? '').toString().trim();
        if (key && !seen.has(key)) seen.set(key, assignCountryColor(key));
    }
    const matchParts: unknown[] = ['match', ['coalesce', ['get', 'TERRITORY1'], ['get', 'country'], ['get', 'sovereign'], ['get', 'ISO_Ter1'], '']];
    seen.forEach((color, key) => { matchParts.push(key, color); });
    matchParts.push('#1e1208');
    if (seen.size === 0) return ['case', isIndia, indiaColor, '#1e1208'] as maplibregl.ExpressionSpecification;
    return ['case', isIndia, indiaColor, matchParts] as unknown as maplibregl.ExpressionSpecification;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §8  LAYER HELPERS
// ══════════════════════════════════════════════════════════════════════════════

function upsertGeoJSON(map: maplibregl.Map, srcId: string, data: GeoJSON.FeatureCollection) {
    const src = map.getSource(srcId);
    if (src) (src as maplibregl.GeoJSONSource).setData(data);
    else map.addSource(srcId, { type: 'geojson', data, generateId: true });
}

function applyZoneLayers(map: maplibregl.Map, sp: LayerSpec, dynamicColorExpr?: maplibregl.ExpressionSpecification) {
    const fillId = `lyr-${sp.srcId}-fill`;
    const fillHovId = `lyr-${sp.srcId}-fill-hov`;
    const lineId = `lyr-${sp.srcId}-line`;
    const hitId = `lyr-${sp.srcId}-hit`;
    const isIndia: maplibregl.ExpressionSpecification = sp.indiaOwned ? (true as unknown as maplibregl.ExpressionSpecification) : INDIA_EXPR;
    const colorExpr: maplibregl.ExpressionSpecification = dynamicColorExpr ?? (['case', isIndia, sp.color, '#1e1208'] as maplibregl.ExpressionSpecification);
    if (sp.fill && !map.getLayer(fillId)) {
        map.addLayer({ id: fillId, type: 'fill', source: sp.srcId, paint: { 'fill-color': colorExpr, 'fill-opacity': ['case', isIndia, sp.fillAlpha ?? 0.05, 0.010] as maplibregl.ExpressionSpecification } });
    }
    // ── Hover glow fill (separate layer – not touched by display-mode opacity changes) ──
    if (sp.fill && !map.getLayer(fillHovId)) {
        map.addLayer({ id: fillHovId, type: 'fill', source: sp.srcId, paint: { 'fill-color': sp.color, 'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.30, 0] as maplibregl.ExpressionSpecification } });
    }
    if (!map.getLayer(lineId)) {
        const baseW = sp.lineWidth ?? 0.9;
        const linePaint: maplibregl.LineLayerSpecification['paint'] = {
            'line-color': colorExpr,
            'line-opacity': ['case', isIndia, 0.65, 0.20] as maplibregl.ExpressionSpecification,
            'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], baseW * 1.5, baseW] as maplibregl.ExpressionSpecification,
        };
        if (sp.dash?.length) linePaint['line-dasharray'] = sp.dash as maplibregl.ExpressionSpecification;
        map.addLayer({ id: lineId, type: 'line', source: sp.srcId, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: linePaint });
    }
    if (!map.getLayer(hitId)) {
        map.addLayer({ id: hitId, type: 'line', source: sp.srcId, paint: { 'line-color': 'rgba(0,0,0,0)', 'line-width': 14 } });
    }
}

// ══════════════════════════════════════════════════════════════════════════════
//  §9  CUSTOM POI ICON DRAWS
// ══════════════════════════════════════════════════════════════════════════════

type DrawFn = (ctx: CanvasRenderingContext2D, sz: number, col: string) => void;

function mkIcon(map: maplibregl.Map, name: string, sz: number, col: string, draw: DrawFn) {
    if (map.hasImage(name)) return;
    const canvas = document.createElement('canvas');
    canvas.width = sz; canvas.height = sz;
    const ctx = canvas.getContext('2d')!;
    draw(ctx, sz, col);
    const img = ctx.getImageData(0, 0, sz, sz);
    map.addImage(name, { width: sz, height: sz, data: new Uint8Array(img.data.buffer) });
}

const POI_ICON_DRAWS: Record<string, DrawFn> = {
    'src-ports': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.36, 0, Math.PI * 2); ctx.stroke();
        const ac = 'rgba(0,0,0,0.88)';
        ctx.strokeStyle = ac; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(s / 2, s * 0.28, s * 0.09, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.19); ctx.lineTo(s / 2, s * 0.76); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.25, s * 0.44); ctx.lineTo(s * 0.75, s * 0.44); ctx.stroke();
        ctx.beginPath(); ctx.arc(s / 2, s * 0.67, s * 0.18, Math.PI, 0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.32, s * 0.67); ctx.lineTo(s * 0.28, s * 0.79); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.68, s * 0.67); ctx.lineTo(s * 0.72, s * 0.79); ctx.stroke();
    },
    'src-anch': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 3;
        ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]); ctx.shadowBlur = 0;
        ctx.fillStyle = col + '22'; ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(s / 2, s * 0.30, s * 0.09, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.21); ctx.lineTo(s / 2, s * 0.74); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.27, s * 0.44); ctx.lineTo(s * 0.73, s * 0.44); ctx.stroke();
        ctx.beginPath(); ctx.arc(s / 2, s * 0.65, s * 0.16, Math.PI, 0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.34, s * 0.65); ctx.lineTo(s * 0.30, s * 0.76); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.66, s * 0.65); ctx.lineTo(s * 0.70, s * 0.76); ctx.stroke();
    },
    'src-radar': (ctx, s, col) => {
        ctx.shadowColor = col + '66'; ctx.shadowBlur = 6;
        ctx.fillStyle = col + '28';
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = col; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 0.9;
        const startA = -Math.PI * 0.08, endA = Math.PI * 0.65;
        [0.14, 0.26, 0.37].forEach(r => { ctx.beginPath(); ctx.arc(s / 2, s / 2, s * r, startA, endA); ctx.stroke(); });
        ctx.strokeStyle = col + '55'; ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.06); ctx.lineTo(s / 2, s * 0.94); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.06, s / 2); ctx.lineTo(s * 0.94, s / 2); ctx.stroke();
        ctx.strokeStyle = col; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(s / 2, s / 2); ctx.lineTo(s * 0.84, s * 0.34); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.055, 0, Math.PI * 2); ctx.fill();
    },
    'src-spm': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 4;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.ellipse(s / 2, s * 0.36, s * 0.20, s * 0.24, 0, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath(); ctx.ellipse(s / 2, s * 0.34, s * 0.20, s * 0.10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = col + 'BB'; ctx.lineWidth = 1.4; ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.60); ctx.lineTo(s / 2, s * 0.85); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = col; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(s * 0.35, s * 0.85); ctx.lineTo(s * 0.65, s * 0.85); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.41, s * 0.78); ctx.lineTo(s * 0.41, s * 0.93); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.59, s * 0.78); ctx.lineTo(s * 0.59, s * 0.93); ctx.stroke();
    },
    'src-plat': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 4;
        ctx.strokeStyle = col; ctx.lineWidth = 1.6;
        [[0.30, 0.50], [0.50, 0.50], [0.70, 0.50]].forEach(([x]) => {
            ctx.beginPath(); ctx.moveTo(s * x, s * 0.50); ctx.lineTo(s * x, s * 0.88); ctx.stroke();
        });
        ctx.lineWidth = 0.8; ctx.strokeStyle = col + 'AA';
        ctx.beginPath(); ctx.moveTo(s * 0.30, s * 0.65); ctx.lineTo(s * 0.70, s * 0.65); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.30, s * 0.50); ctx.lineTo(s * 0.70, s * 0.88); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.70, s * 0.50); ctx.lineTo(s * 0.30, s * 0.88); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = col + '66'; ctx.strokeStyle = col; ctx.lineWidth = 1.4;
        ctx.fillRect(s * 0.18, s * 0.20, s * 0.64, s * 0.30); ctx.strokeRect(s * 0.18, s * 0.20, s * 0.64, s * 0.30);
        ctx.strokeStyle = col; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(s * 0.50, s * 0.08); ctx.lineTo(s * 0.38, s * 0.20); ctx.lineTo(s * 0.62, s * 0.20); ctx.closePath(); ctx.stroke();
        ctx.strokeStyle = '#FF6200'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(s * 0.76, s * 0.20); ctx.lineTo(s * 0.83, s * 0.09); ctx.stroke();
        ctx.fillStyle = '#FF6200'; ctx.beginPath(); ctx.arc(s * 0.83, s * 0.085, s * 0.055, 0, Math.PI * 2); ctx.fill();
    },
    'src-oiltm': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 3;
        ctx.strokeStyle = col + '88'; ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(s * 0.30, s * 0.34); ctx.lineTo(s * 0.70, s * 0.34);
        ctx.moveTo(s * 0.30, s * 0.34); ctx.lineTo(s * 0.50, s * 0.62);
        ctx.moveTo(s * 0.70, s * 0.34); ctx.lineTo(s * 0.50, s * 0.62);
        ctx.stroke(); ctx.shadowBlur = 0;
        [[0.30, 0.34, 0.17], [0.70, 0.34, 0.17], [0.50, 0.62, 0.17]].forEach(([x, y, r]) => {
            ctx.fillStyle = col + '60'; ctx.strokeStyle = col; ctx.lineWidth = 1.3;
            ctx.beginPath(); ctx.arc(s * x, s * y, s * r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.strokeStyle = col + 'CC'; ctx.lineWidth = 0.7;
            ctx.beginPath(); ctx.moveTo(s * (x - r * 0.9), s * y); ctx.lineTo(s * (x + r * 0.9), s * y); ctx.stroke();
        });
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(s * 0.50, s * 0.44, s * 0.058, 0, Math.PI * 2); ctx.fill();
    },
};

function registerPOIImages(map: maplibregl.Map) {
    LAYER_SPECS.filter(sp => sp.kind === 'poi').forEach(sp => {
        const drawFn = POI_ICON_DRAWS[sp.srcId];
        if (drawFn) mkIcon(map, `poi-img-${sp.srcId}`, 28, sp.color, drawFn);
    });
    if (!map.hasImage('poi-pin')) {
        // Sharp SVG-style pin drawn on canvas
        const SZ = 40;
        const canvas = document.createElement('canvas');
        canvas.width = SZ; canvas.height = SZ;
        const ctx = canvas.getContext('2d')!;
        // Pin body: teardrop with sharp tip
        ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 6;
        ctx.fillStyle = '#ff44cc';
        ctx.beginPath();
        ctx.moveTo(SZ / 2, SZ * 0.98);
        ctx.bezierCurveTo(SZ * 0.20, SZ * 0.72, SZ * 0.05, SZ * 0.42, SZ * 0.05, SZ * 0.32);
        ctx.arc(SZ / 2, SZ * 0.32, SZ * 0.45, Math.PI, 0);
        ctx.bezierCurveTo(SZ * 0.95, SZ * 0.42, SZ * 0.80, SZ * 0.72, SZ / 2, SZ * 0.98);
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;
        // White border
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.8; ctx.stroke();
        // Inner white circle
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath(); ctx.arc(SZ / 2, SZ * 0.32, SZ * 0.15, 0, Math.PI * 2); ctx.fill();
        // Small inner dot
        ctx.fillStyle = '#ff44cc';
        ctx.beginPath(); ctx.arc(SZ / 2, SZ * 0.32, SZ * 0.06, 0, Math.PI * 2); ctx.fill();
        const img = ctx.getImageData(0, 0, SZ, SZ);
        map.addImage('poi-pin', { width: SZ, height: SZ, data: new Uint8Array(img.data.buffer) });
    }
}

function applyPoiLayer(map: maplibregl.Map, sp: LayerSpec) {
    const layerId = `lyr-${sp.srcId}`;
    const iconId = `lyr-${sp.srcId}-icon`;
    if (map.getLayer(layerId)) return;
    const imgName = `poi-img-${sp.srcId}`;
    const hasCustomIcon = POI_ICON_DRAWS[sp.srcId] && map.hasImage(imgName);
    if (hasCustomIcon) {
        map.addLayer({ id: layerId, type: 'symbol', source: sp.srcId, layout: { 'icon-image': imgName, 'icon-size': 0.85, 'icon-allow-overlap': true, 'icon-anchor': 'center' } });
    } else {
        const baseRadius = sp.radius ?? 5;
        map.addLayer({ id: layerId, type: 'circle', source: sp.srcId, paint: { 'circle-color': sp.color, 'circle-opacity': 0.90, 'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], baseRadius * 1.8, baseRadius] as maplibregl.ExpressionSpecification, 'circle-stroke-color': sp.strokeColor ?? '#000', 'circle-stroke-width': 1.2 } });
        if (!map.getLayer(iconId)) {
            map.addLayer({ id: iconId, type: 'symbol', source: sp.srcId, layout: { 'text-field': ({ 'src-ports': '⚓', 'src-anch': '⚑', 'src-radar': '◉', 'src-spm': '◎', 'src-plat': '▲', 'src-oiltm': '◆' } as Record<string, string>)[sp.srcId] || '●', 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-anchor': 'center', 'text-allow-overlap': true }, paint: { 'text-color': '#000', 'text-opacity': 0.75 } });
        }
    }
}

function allQueryLayerIds(): string[] {
    const ids: string[] = [];
    LAYER_SPECS.forEach(sp => {
        if (sp.kind === 'poi') { ids.push(`lyr-${sp.srcId}`); ids.push(`lyr-${sp.srcId}-icon`); }
        else { ids.push(`lyr-${sp.srcId}-hit`); ids.push(`lyr-${sp.srcId}-line`); }
    });
    return ids;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §10  CLICK POPUP ATTACHMENT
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

function attachClickPopups(map: maplibregl.Map, onFeatureClick?: (feature: SidebarFeature) => void) {
    const clickable = LAYER_SPECS.map(sp => {
        const kind: 'poi' | 'zone' = sp.kind === 'poi' ? 'poi' : 'zone';
        return sp.kind === 'poi'
            ? { id: `lyr-${sp.srcId}`, hitId: null, label: sp.label, srcId: sp.srcId, kind }
            : { id: `lyr-${sp.srcId}-line`, hitId: `lyr-${sp.srcId}-hit`, label: sp.label, srcId: sp.srcId, kind };
    });
    clickable.forEach(({ id, hitId, label, srcId, kind }) => {
        const clickHandler = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
            if (!e.features?.length) return;
            const f = e.features[0];
            const p = f.properties as Record<string, string>;
            const name = p['name'] || p['GEONAME'] || p['icao'] || label;

            // Create popup
            // new maplibregl.Popup({ className: 'tac-popup', maxWidth: '260px' })
            //     .setLngLat(e.lngLat).setHTML(buildPopupHTML(label, p, e.lngLat)).addTo(map);

            // Update sidebar with feature data
            if (onFeatureClick) {
                const sidebarFeature: SidebarFeature = {
                    type: kind,
                    label,
                    name,
                    properties: p,
                    lngLat: { lat: e.lngLat.lat, lng: e.lngLat.lng }
                };
                onFeatureClick(sidebarFeature);
            }
        };
        map.on('click', id, clickHandler);
        if (hitId) map.on('click', hitId, clickHandler);
    });
}

// ══════════════════════════════════════════════════════════════════════════════
//  §11  useStaticLayers
// ══════════════════════════════════════════════════════════════════════════════

type LoadStatus = 'idle' | 'loading' | 'ok' | 'error';
type LayerLoadState = Record<string, LoadStatus>;

const DEFAULT_VISIBLE = new Set(['src-eez', 'src-tw', 'src-cz']);

function useStaticLayers(map: maplibregl.Map | null, ready: boolean, visibleRef: React.MutableRefObject<Record<string, boolean>>, onFeatureClick?: (feature: SidebarFeature) => void) {
    const [loadState, setLoadState] = useState<LayerLoadState>(() =>
        Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, 'idle' as LoadStatus]))
    );
    const loaded = useRef<Set<string>>(new Set());
    const ran = useRef(false);
    const loadGenRef = useRef(0);

    useEffect(() => {
        if (!map || !ready) return;
        const sourcesCleared = !map.getSource(LAYER_SPECS[0]?.srcId);
        if (!sourcesCleared && ran.current) return;
        ran.current = true;
        loaded.current.clear();
        loadGenRef.current++;
        const myGen = loadGenRef.current;
        setLoadState(Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, 'idle' as LoadStatus])));

        const loadLayer = async (sp: LayerSpec) => {
            if (loaded.current.has(sp.srcId)) return;
            setLoadState(s => ({ ...s, [sp.srcId]: 'loading' }));
            try {
                const res = await fetch(`/maritime/${sp.file}`, { cache: 'force-cache' });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const fc: GeoJSON.FeatureCollection = await res.json();
                if (myGen !== loadGenRef.current) return;
                upsertGeoJSON(map, sp.srcId, fc);
                if (sp.kind === 'zone') {
                    if (sp.indiaOwned) applyZoneLayers(map, sp);
                    else applyZoneLayers(map, sp, buildForeignColorExpr(fc, INDIA_EXPR, sp.color));
                } else { applyPoiLayer(map, sp); }
                const userWantsVisible = visibleRef.current[sp.srcId] ?? DEFAULT_VISIBLE.has(sp.srcId);
                const vis = userWantsVisible ? 'visible' : 'none';
                const layerIds = sp.kind === 'zone'
                    ? [`lyr-${sp.srcId}-fill`, `lyr-${sp.srcId}-line`, `lyr-${sp.srcId}-hit`]
                    : [`lyr-${sp.srcId}`, `lyr-${sp.srcId}-icon`];
                layerIds.forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis); });
                attachClickPopups(map, onFeatureClick);
                loaded.current.add(sp.srcId);
                setLoadState(s => ({ ...s, [sp.srcId]: 'ok' }));
            } catch {
                if (myGen !== loadGenRef.current) return;
                upsertGeoJSON(map, sp.srcId, EMPTY_FC);
                if (sp.kind === 'zone') applyZoneLayers(map, sp);
                else applyPoiLayer(map, sp);
                setLoadState(s => ({ ...s, [sp.srcId]: 'error' }));
            }
        };
        const zones = LAYER_SPECS.filter(s => s.kind === 'zone');
        const pois = LAYER_SPECS.filter(s => s.kind === 'poi');
        Promise.all(zones.map(loadLayer)).then(() => { pois.forEach((sp, i) => setTimeout(() => loadLayer(sp), i * 120)); });
    }, [map, ready, visibleRef, onFeatureClick]);

    return loadState;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §12  useLayerVisibility
// ══════════════════════════════════════════════════════════════════════════════

function useLayerVisibility(map: maplibregl.Map | null) {
    const [visible, setVisible] = useState<Record<string, boolean>>(() =>
        Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, DEFAULT_VISIBLE.has(sp.srcId)]))
    );
    const visibleRef = useRef(visible);
    useEffect(() => { visibleRef.current = visible; }, [visible]);

    const toggle = useCallback((srcId: string) => {
        if (!map) return;
        setVisible(prev => {
            const next = !prev[srcId];
            const vis = next ? 'visible' : 'none';
            const sp = LAYER_SPECS.find(s => s.srcId === srcId);
            if (!sp) return prev;
            if (sp.kind === 'zone') {
                [`lyr-${srcId}-fill`, `lyr-${srcId}-fill-hov`, `lyr-${srcId}-line`, `lyr-${srcId}-hit`].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis); });
            } else if (sp.kind === 'poi') {
                [`lyr-${srcId}`, `lyr-${srcId}-icon`].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis); });
            }
            return { ...prev, [srcId]: next };
        });
    }, [map]);

    return { visible, visibleRef, toggle };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §13  HOVER TOOLTIP  (strict cursor – never overrides special cursor mode)
// ══════════════════════════════════════════════════════════════════════════════

function attachHoverTooltip(
    map: maplibregl.Map,
    tooltipEl: HTMLDivElement,
    getSpecialCursor: () => SpecialCursorMode,
    displayMode: DisplayMode   // ← New parameter
): () => void {

    let lastHovered = false;
    let hoveredFeatureId: number | string | undefined = undefined;
    let hoveredSourceId = '';

    const clearHoverState = () => {
        if (hoveredFeatureId !== undefined) {
            try {
                map.setFeatureState({ source: hoveredSourceId, id: hoveredFeatureId }, { hover: false });
            } catch { }
        }
        hoveredFeatureId = undefined;
        hoveredSourceId = '';
    };

    const onMove = (e: maplibregl.MapMouseEvent) => {
        const px = e.point;
        const standardLayerIds = allQueryLayerIds().filter(id => map.getLayer(id));
        // Add vessel layers to query
        const vesselLayers = ['lyr-ves-main', 'lyr-ves-dark'].filter(id => map.getLayer(id));
        const queryIds = [...standardLayerIds, ...vesselLayers];

        const features = map.queryRenderedFeatures(
            [[px.x - 4, px.y - 4], [px.x + 4, px.y + 4]],
            { layers: queryIds }
        );

        if (!features.length) {
            tooltipEl.style.display = 'none';
            if (lastHovered) {
                if (!getSpecialCursor()) map.getCanvas().style.cursor = '';
                lastHovered = false;
            }
            clearHoverState();
            return;
        }

        const f = features[0];
        const sp = LAYER_SPECS.find(s => s.srcId === f.source as string);
        const isVesselFeature = vesselLayers.includes(f.layer?.id || '');

        // ==================== DISPLAY MODE FILTER ====================
        let shouldAllowHover = true;

        if (!isVesselFeature && displayMode === 'only-india') {
            // Only allow hover if the feature belongs to India
            const isIndian = INDIA_EXPR.some?.((expr: any) => {
                // Simple check using the same logic as INDIA_EXPR
                const props = f.properties || {};
                const country = (props.country || props.TERRITORY1 || props.sovereign || '').toString().toLowerCase();
                return country.includes('india') ||
                    (props.ISO_Ter1 === 'IND') ||
                    (props.ADM0_A3?.toLowerCase() === 'ind');
            }) ?? false;

            shouldAllowHover = isIndian;
        }
        // For 'india-centric' and 'global' → allow all (vessels always shown)

        if (!shouldAllowHover) {
            tooltipEl.style.display = 'none';
            clearHoverState();
            return;
        }

        // ==================== Normal Hover Logic ====================
        if (!lastHovered) {
            if (!getSpecialCursor()) map.getCanvas().style.cursor = 'pointer';
            lastHovered = true;
        }

        // Update hover state (for glow / highlight effect)
        const newId = f.id;
        const newSrc = f.source as string;

        if (newId !== hoveredFeatureId || newSrc !== hoveredSourceId) {
            clearHoverState();
            if (newId !== undefined) {
                try {
                    map.setFeatureState({ source: newSrc, id: newId }, { hover: true });
                } catch { }
                hoveredFeatureId = newId as number | string;
                hoveredSourceId = newSrc;
            }
        }

        // Build tooltip content
        const p = (f.properties || {}) as Record<string, string>;

        if (isVesselFeature) {
            // ═══════════════════ VESSEL TOOLTIP ════════════════════════
            const source = p['source'] || 'UNKNOWN';
            const sourceIcon = source === 'RADAR' ? '⊙' : source === 'FUSED' ? '⊛' : '▲';
            const sourceColor = source === 'RADAR' ? '#ff8844' : source === 'FUSED' ? '#22ff88' : '#00ccff';
            const speed = parseFloat(p['speed'] || '0');
            const heading = parseFloat(p['heading'] || '0');
            const name = p['name'] || 'UNKNOWN VESSEL';
            const mmsi = p['id'] || '—';

            tooltipEl.innerHTML = `
                <div style="font-size:10px;letter-spacing:.15em;color:${sourceColor};text-transform:uppercase;margin-bottom:2px;font-weight:600">
                    ${sourceIcon} ${source}
                </div>
                <div style="color:#fff;font-size:12px;font-weight:700;margin-bottom:2px">${name}</div>
                <div style="color:#aaa;font-size:9px;margin-bottom:3px">ID: ${mmsi}</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:3px;font-size:9.5px">
                    <div style="color:#22ff88">⚡ ${speed.toFixed(1)} kn</div>
                    <div style="color:#22ff88">🧭 ${heading.toFixed(0)}°T</div>
                </div>
                <div style="color:#22ff88;font-size:9.5px">
                    ${Math.abs(e.lngLat.lat).toFixed(4)}°${e.lngLat.lat >= 0 ? 'N' : 'S'} 
                    &nbsp;·&nbsp; 
                    ${Math.abs(e.lngLat.lng).toFixed(4)}°${e.lngLat.lng >= 0 ? 'E' : 'W'}
                </div>`;
        } else {
            // ═══════════════════ STANDARD MAP FEATURE TOOLTIP ═════════════
            const name = p['name'] || p['GEONAME'] || p['icao'] || sp?.label || 'Unknown';
            const sub = p['TERRITORY1'] || p['country'] || p['sovereign'] || p['zone'] || '';
            const indiaTag = sub.toLowerCase().includes('india')
                ? `<span style="color:#ff9933;font-size:9px;margin-left:4px">▲ IND</span>`
                : '';

            tooltipEl.innerHTML = `
                <div style="font-size:9px;letter-spacing:.15em;color:#22ff88;text-transform:uppercase;margin-bottom:2px">
                    ${sp?.label || 'Zone'}${indiaTag}
                </div>
                <div style="color:#fff;font-size:12px;font-weight:700">${name}</div>
                ${sub ? `<div style="color:#888;font-size:10px;margin-top:1px">${sub}</div>` : ''}
                <div style="color:#22ff88;font-size:9.5px;margin-top:4px">
                    ${Math.abs(e.lngLat.lat).toFixed(4)}°${e.lngLat.lat >= 0 ? 'N' : 'S'} 
                    &nbsp;·&nbsp; 
                    ${Math.abs(e.lngLat.lng).toFixed(4)}°${e.lngLat.lng >= 0 ? 'E' : 'W'}
                </div>`;
        }

        // Position tooltip
        const container = map.getContainer();
        const W = container.clientWidth;
        const left = px.x + 18 > W - 180 ? px.x - 175 : px.x + 18;
        tooltipEl.style.left = `${left}px`;
        tooltipEl.style.top = `${px.y - 10}px`;
        tooltipEl.style.display = 'block';
    };

    const onLeave = () => {
        tooltipEl.style.display = 'none';
        if (!getSpecialCursor()) map.getCanvas().style.cursor = '';
        lastHovered = false;
        clearHoverState();
    };

    map.on('mousemove', onMove);
    map.on('mouseout', onLeave);

    return () => {
        map.off('mousemove', onMove);
        map.off('mouseout', onLeave);
        clearHoverState();
    };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §14  WGS-84 GEODESY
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
    return (toDeg(Math.atan2(Math.sin(dL) * Math.cos(toRad(lat2)), Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dL))) + 360) % 360;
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
    return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] }, properties: { rKm: rKm.toFixed(2), rNm: (rKm * 0.5399568).toFixed(2) } };
}
function toDMS(val: number, axis: 'lat' | 'lng'): string {
    const dir = axis === 'lat' ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    const abs = Math.abs(val); const d = Math.floor(abs);
    const mf = (abs - d) * 60; const m = Math.floor(mf);
    return `${d}° ${m}' ${((mf - m) * 60).toFixed(2)}" ${dir}`;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §15  DRAWING TOOLS
// ══════════════════════════════════════════════════════════════════════════════

const DRAW_SRC = 'src-draw-commit';
const DRAW_PREV = 'src-draw-preview';

function initDrawSources(map: maplibregl.Map) {
    if (map.getSource(DRAW_SRC)) return;
    [[DRAW_SRC, '#ffee44'], [DRAW_PREV, '#ffee44']].forEach(([src, col]) => {
        map.addSource(src, { type: 'geojson', data: EMPTY_FC });
        map.addLayer({ id: `${src}-fill`, type: 'fill', source: src, filter: ['==', '$type', 'Polygon'], paint: { 'fill-color': col, 'fill-opacity': src === DRAW_SRC ? 0.13 : 0.05 } });
        map.addLayer({ id: `${src}-line`, type: 'line', source: src, paint: { 'line-color': col, 'line-width': src === DRAW_SRC ? 1.8 : 1.2, 'line-opacity': src === DRAW_SRC ? 0.9 : 0.55, 'line-dasharray': src === DRAW_SRC ? [4, 2] : [2, 2] } });
    });
    map.addLayer({ id: `${DRAW_SRC}-vert`, type: 'circle', source: DRAW_SRC, filter: ['==', '$type', 'Point'], paint: { 'circle-color': '#ffee44', 'circle-radius': 4, 'circle-stroke-color': '#000', 'circle-stroke-width': 1 } });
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

    const featuresRef = useRef(state.features);
    featuresRef.current = state.features;

    const commit = useCallback((features: DrawnFeature[]) => {
        if (!map) return;
        const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: features.map(f => ({ ...f.geojson, properties: { ...(f.geojson.properties ?? {}), _id: f.id, _mode: f.mode } })) };
        (map.getSource(DRAW_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
    }, [map]);

    useEffect(() => {
        if (!map) return;
        const resync = () => {
            if (!map.getSource(DRAW_SRC)) initDrawSources(map);
            if (featuresRef.current.length > 0) {
                const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: featuresRef.current.map(f => ({ ...f.geojson, properties: { ...(f.geojson.properties ?? {}), _id: f.id, _mode: f.mode } })) };
                (map.getSource(DRAW_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
            }
        };
        map.on('styledata', resync);
        return () => { map.off('styledata', resync); };
    }, [map]);

    useEffect(() => {
        if (!map) return;
        const onClick = (e: maplibregl.MapMouseEvent) => {
            const st = stRef.current; if (st.mode === 'idle') return;
            const pt: [number, number] = [e.lngLat.lng, e.lngLat.lat];
            if (['ebl', 'vrm', 'brm'].includes(st.mode)) {
                if (!st.origin) { setState(s => ({ ...s, origin: pt })); return; }
                const b = bearing(st.origin, pt), d = distKm(st.origin, pt);
                const feats = [...st.features];
                if (st.mode === 'ebl' || st.mode === 'brm') feats.push({ id: crypto.randomUUID(), mode: st.mode, geojson: { type: 'Feature', geometry: { type: 'LineString', coordinates: [st.origin, destPt(st.origin, b, Math.max(d, 300))] }, properties: { bearing: b.toFixed(1), distKm: d.toFixed(1), type: st.mode.toUpperCase() } } });
                if (st.mode === 'vrm' || st.mode === 'brm') feats.push({ id: crypto.randomUUID(), mode: st.mode, geojson: circlePoly(st.origin, d) });
                setState(s => ({ ...s, pts: [], origin: null, features: feats })); commit(feats); return;
            }
            if (st.mode === 'circle') {
                if (!st.pts.length) { setState(s => ({ ...s, pts: [pt] })); return; }
                const feat: DrawnFeature = { id: crypto.randomUUID(), mode: 'circle', geojson: circlePoly(st.pts[0], distKm(st.pts[0], pt)) };
                const feats = [...st.features, feat];
                setState(s => ({ ...s, pts: [], features: feats })); commit(feats); return;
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
            setState(s => ({ ...s, pts: [], features: feats })); commit(feats);
            (map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC);
        };
        const onMove = (e: maplibregl.MapMouseEvent) => {
            const st = stRef.current; if (st.mode === 'idle') return;
            const cur: [number, number] = [e.lngLat.lng, e.lngLat.lat];
            const feats: GeoJSON.Feature[] = [];
            if (['ebl', 'vrm', 'brm'].includes(st.mode) && st.origin) {
                const b = bearing(st.origin, cur), d = distKm(st.origin, cur);
                if (st.mode !== 'vrm') feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [st.origin, destPt(st.origin, b, Math.max(d, 300))] }, properties: {} });
                if (st.mode !== 'ebl') feats.push(circlePoly(st.origin, d));
            } else if (st.mode === 'circle' && st.pts.length === 1) {
                feats.push(circlePoly(st.pts[0], distKm(st.pts[0], cur)));
            } else if (['polygon', 'line'].includes(st.mode) && st.pts.length >= 1) {
                const coords = [...st.pts, cur];
                feats.push({ type: 'Feature', geometry: st.mode === 'polygon' && coords.length >= 3 ? { type: 'Polygon', coordinates: [[...coords, coords[0]]] } : { type: 'LineString', coordinates: coords }, properties: {} });
            }
            (map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: feats });
        };
        map.on('click', onClick); map.on('dblclick', onDbl); map.on('mousemove', onMove);
        return () => { map.off('click', onClick); map.off('dblclick', onDbl); map.off('mousemove', onMove); };
    }, [map, commit]);

    return { state, setMode, clearAll };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §16  UNIFIED TOOLBAR  (all controls in one place)
// ══════════════════════════════════════════════════════════════════════════════

const DRAW_TOOLS: { mode: DrawMode; icon: string; tip: string }[] = [
    { mode: 'polygon', icon: '⬡', tip: 'Polygon / Geofence  (dbl-click to close)' },
    { mode: 'circle', icon: '◯', tip: 'Circle Zone  (click center, click edge)' },
    { mode: 'line', icon: '╱', tip: 'Line / Route  (dbl-click to finish)' },
    { mode: 'ebl', icon: '⊸', tip: 'Electronic Bearing Line' },
    { mode: 'vrm', icon: '⊙', tip: 'Variable Range Marker' },
    { mode: 'brm', icon: '⊕', tip: 'Bearing & Range Marker (EBL+VRM)' },
];

interface ToolbarProps {
    mode: DrawMode;
    onMode: (m: DrawMode) => void;
    onClear: () => void;
    showCrosshair: boolean;
    onCrosshairToggle: () => void;
    specialCursor: SpecialCursorMode;
    onSpecialCursor: (m: SpecialCursorMode) => void;
    nvg: boolean;
    onNvg: () => void;
    onPng: () => void;
    pinsCount: number;
    onClearPins: () => void;
}

function Toolbar({ mode, onMode, onClear, showCrosshair, onCrosshairToggle, specialCursor, onSpecialCursor, nvg, onNvg, onPng, pinsCount, onClearPins }: ToolbarProps) {
    const btnBase: React.CSSProperties = { cursor: 'pointer', width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 2, border: '1px solid transparent', background: 'transparent', transition: 'all 0.12s' };

    const drawBtn = (t: typeof DRAW_TOOLS[0]) => {
        const isActive = mode === t.mode;
        return (
            <button key={t.mode} title={t.tip} onClick={() => onMode(mode === t.mode ? 'idle' : t.mode)}
                style={{ ...btnBase, fontSize: 14, color: isActive ? '#22ff88' : '#456d5b', background: isActive ? 'rgba(34,255,136,0.15)' : 'transparent', border: isActive ? '1px solid rgba(34,255,136,0.5)' : '1px solid transparent', boxShadow: isActive ? '0 0 8px rgba(34,255,136,0.3)' : 'none' }}>
                {t.icon}
            </button>
        );
    };

    const divider = <div style={{ height: 1, background: 'rgba(34,255,136,0.08)', margin: '3px 2px' }} />;
    const sectionLabel = (txt: string) => (
        <div style={{ fontSize: 5.5, color: '#1a4030', textAlign: 'center', padding: '2px 2px 3px' }}>{txt}</div>
    );

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ right: '0px', bottom: '0' }}>
            <div style={{ ...HUDBOX, display: 'flex', flexDirection: 'row', gap: 1, padding: '6px 4px', boxShadow: '0 0 0 1px rgba(0,0,0,0.9), 0 8px 32px rgba(0,0,0,0.85), inset 0 0 12px rgba(34,255,136,0.04), 0 0 30px rgba(34,255,136,0.12)' }}>
                {sectionLabel('DRAW')}
                {DRAW_TOOLS.map(drawBtn)}

                {divider}
                {sectionLabel('TOOLS')}

                {/* COORD COPY */}
                <button title="Coord Copy – click map to copy lat/lng"
                    onClick={() => onSpecialCursor(specialCursor === 'coord-copy' ? null : 'coord-copy')}
                    style={{ ...btnBase, fontSize: 12, color: specialCursor === 'coord-copy' ? '#ffd700' : '#e0e0e0', background: specialCursor === 'coord-copy' ? 'rgba(255,215,0,0.25)' : 'transparent', border: specialCursor === 'coord-copy' ? '1px solid rgba(255,215,0,0.6)' : '1px solid rgba(255,255,255,0.15)', boxShadow: specialCursor === 'coord-copy' ? '0 0 10px rgba(255,215,0,0.4)' : 'none', transition: 'all 0.15s' }}>
                    ⊹
                </button>

                {/* LOCATION DROP */}
                <button title="Drop Pin – click to place a named marker"
                    onClick={() => onSpecialCursor(specialCursor === 'loc-drop' ? null : 'loc-drop')}
                    style={{ ...btnBase, fontSize: 12, color: specialCursor === 'loc-drop' ? '#ff44cc' : '#e0e0e0', background: specialCursor === 'loc-drop' ? 'rgba(255,68,204,0.25)' : 'transparent', border: specialCursor === 'loc-drop' ? '1px solid rgba(255,68,204,0.6)' : '1px solid rgba(255,255,255,0.15)', boxShadow: specialCursor === 'loc-drop' ? '0 0 10px rgba(255,68,204,0.4)' : 'none', transition: 'all 0.15s' }}>
                    ⊛
                </button>

                {divider}
                {sectionLabel('VIEW')}

                {/* CROSSHAIR */}
                <button title="Toggle center crosshair" onClick={onCrosshairToggle}
                    style={{ ...btnBase, fontSize: 12, color: showCrosshair ? '#22ff88' : '#e0e0e0', background: showCrosshair ? 'rgba(34,255,136,0.2)' : 'transparent', border: showCrosshair ? '1px solid rgba(34,255,136,0.5)' : '1px solid rgba(255,255,255,0.15)', transition: 'all 0.15s' }}>
                    ✛
                </button>

                {/* NVG */}
                <button title="Night Vision Goggles mode" onClick={onNvg}
                    style={{ ...btnBase, fontSize: 8, color: nvg ? '#22ff88' : '#e0e0e0', background: nvg ? 'rgba(34,255,136,0.2)' : 'transparent', border: nvg ? '1px solid rgba(34,255,136,0.5)' : '1px solid rgba(255,255,255,0.15)', transition: 'all 0.15s' }}>
                    NVG
                </button>

                {/* PNG EXPORT */}
                <button title="Export map as PNG screenshot" onClick={onPng}
                    style={{ ...btnBase, fontSize: 9, color: '#e0e0e0', background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', transition: 'all 0.15s' }}
                    onMouseEnter={e => { e.currentTarget.style.color = '#22ff88'; e.currentTarget.style.borderColor = 'rgba(34,255,136,0.4)'; }}
                    onMouseLeave={e => { e.currentTarget.style.color = '#e0e0e0'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.15)'; }}>
                    ⬇
                </button>

                {divider}

                {/* CLEAR DRAWINGS */}
                <button title="Clear all drawings" onClick={onClear}
                    style={{ ...btnBase, fontSize: 12, color: '#ff8888', background: 'transparent', border: '1px solid rgba(255,136,136,0.2)', transition: 'all 0.15s' }}
                    onMouseEnter={e => { e.currentTarget.style.color = '#ff4444'; e.currentTarget.style.borderColor = 'rgba(255,68,68,0.5)'; e.currentTarget.style.background = 'rgba(255,68,68,0.15)'; }}
                    onMouseLeave={e => { e.currentTarget.style.color = '#ff8888'; e.currentTarget.style.borderColor = 'rgba(255,136,136,0.2)'; e.currentTarget.style.background = 'transparent'; }}>
                    ✕
                </button>

                {/* CLEAR PINS */}
                {pinsCount > 0 && (
                    <button title={`Clear all ${pinsCount} dropped pins`} onClick={onClearPins}
                        style={{ ...btnBase, fontSize: 7, color: '#ff4444', border: '1px solid rgba(255,68,68,0.25)', background: 'transparent' }}>
                        ✕P
                    </button>
                )}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §17  THREE-WAY DISPLAY MODE
// ══════════════════════════════════════════════════════════════════════════════

interface DisplayModeOption { key: DisplayMode; short: string; col: string; tip: string; }
const DISPLAY_MODES: DisplayModeOption[] = [
    { key: 'only-india', short: 'India Only', col: '#ff9933', tip: 'Show only Indian maritime zones & infrastructure — foreign elements hidden' },
    { key: 'india-centric', short: 'India Centric', col: '#22ff88', tip: 'Indian zones/infrastructure prominent with higher visibility; foreign elements dimmed' },
    { key: 'global', short: 'Global', col: '#1AAFDC', tip: 'All zones and infrastructure at equal visibility — full global operational picture' },
];

// ══════════════════════════════════════════════════════════════════════════════
//  FIXED useDisplayMode – Only applies to currently VISIBLE layers
// ══════════════════════════════════════════════════════════════════════════════

function useDisplayMode(
    map: maplibregl.Map | null,
    ready: boolean,
    loadState: Record<string, LoadStatus>,
    visible: Record<string, boolean>   // ← New parameter
) {
    const [displayMode, setDisplayMode] = useState<DisplayMode>('india-centric');

    const applyMode = useCallback((mode: DisplayMode) => {
        if (!map || !ready) return;

        try {
            // Filter LAYER_SPECS to only those that are currently visible
            const visibleLayers = LAYER_SPECS.filter(sp => visible[sp.srcId] === true);

            visibleLayers.forEach((sp) => {
                // ====================== ZONE LAYERS ======================
                if (sp.kind === 'zone') {
                    const fillId = `lyr-${sp.srcId}-fill`;
                    const lineId = `lyr-${sp.srcId}-line`;

                    [fillId, lineId].forEach((layerId) => {
                        if (!map.getLayer(layerId)) return;

                        const isFill = layerId.endsWith('-fill');

                        map.setLayoutProperty(layerId, 'visibility', 'visible');

                        if (mode === 'only-india') {
                            if (isFill) {
                                map.setPaintProperty(layerId, 'fill-opacity',
                                    ['case', INDIA_EXPR, (sp.fillAlpha ?? 0.07), 0] as maplibregl.ExpressionSpecification
                                );
                            } else {
                                map.setPaintProperty(layerId, 'line-opacity',
                                    ['case', INDIA_EXPR, 0.95, 0] as maplibregl.ExpressionSpecification
                                );
                            }
                        }
                        else if (mode === 'india-centric') {
                            if (isFill) {
                                map.setPaintProperty(layerId, 'fill-opacity',
                                    ['case', INDIA_EXPR, (sp.fillAlpha ?? 0.07), (sp.fillAlpha ?? 0.07) * 0.28] as maplibregl.ExpressionSpecification
                                );
                            } else {
                                map.setPaintProperty(layerId, 'line-opacity',
                                    ['case', INDIA_EXPR, 0.95, 0.18] as maplibregl.ExpressionSpecification
                                );
                            }
                        }
                        else { // GLOBAL
                            if (isFill) {
                                map.setPaintProperty(layerId, 'fill-opacity', sp.fillAlpha ?? 0.06);
                            } else {
                                map.setPaintProperty(layerId, 'line-opacity', 0.65);
                            }
                        }
                    });
                }

                // ====================== POI LAYERS ======================
                else if (sp.kind === 'poi') {
                    const circleId = `lyr-${sp.srcId}`;
                    const iconId = `lyr-${sp.srcId}-icon`;

                    [circleId, iconId].forEach((layerId) => {
                        if (!map.getLayer(layerId)) return;

                        const isCircle = map.getLayer(layerId)?.type === 'circle';
                        const opacityProp = isCircle ? 'circle-opacity' : 'icon-opacity';

                        const isIndiaExpr: maplibregl.ExpressionSpecification = [
                            'any',
                            ['==', ['downcase', ['coalesce', ['get', 'country'], '']], 'india'],
                            ['==', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']], 'india'],
                            ['==', ['downcase', ['coalesce', ['get', 'sovereign'], '']], 'india']
                        ];

                        if (mode === 'only-india') {
                            map.setPaintProperty(layerId, opacityProp,
                                ['case', isIndiaExpr, 1.0, 0.0] as maplibregl.ExpressionSpecification
                            );
                        } else if (mode === 'india-centric') {
                            map.setPaintProperty(layerId, opacityProp,
                                ['case', isIndiaExpr, 1.0, 0.22] as maplibregl.ExpressionSpecification
                            );
                        } else {
                            map.setPaintProperty(layerId, opacityProp, 1.0);
                        }
                    });
                }
            });
        } catch (err) {
            console.warn('Error applying display mode:', err);
        }
    }, [map, ready, visible]);

    // Re-apply when display mode changes
    useEffect(() => {
        applyMode(displayMode);
    }, [displayMode, applyMode]);

    // Re-apply when visible layers change or when new layers finish loading
    useEffect(() => {
        if (ready && Object.values(loadState).some(s => s === 'ok')) {
            const timer = setTimeout(() => applyMode(displayMode), 80);
            return () => clearTimeout(timer);
        }
    }, [visible, loadState, ready, displayMode, applyMode]);

    // Also re-apply after style change completes
    useEffect(() => {
        if (ready) {
            const timer = setTimeout(() => applyMode(displayMode), 150);
            return () => clearTimeout(timer);
        }
    }, [ready, displayMode, applyMode]);

    return { displayMode, setDisplayMode };
}
function DisplayModeToggle({ mode, onChange }: { mode: DisplayMode; onChange: (m: DisplayMode) => void }) {
    const activeModeObj = DISPLAY_MODES.find(m2 => m2.key === mode);
    return (
        <div style={{ position: 'absolute', top: '5px', left: '50%', transform: 'translateX(-50%)', zIndex: 30, pointerEvents: 'auto' }}>
            <div style={{ ...HUDBOX, display: 'flex', padding: '3px', gap: 2, borderColor: `${activeModeObj?.col ?? '#22ff88'}33` }}>
                <div style={{ width: 2, borderRadius: 1, background: activeModeObj?.col ?? '#22ff88', alignSelf: 'stretch', flexShrink: 0 }} />
                {DISPLAY_MODES.map(m2 => {
                    const isActive = mode === m2.key;
                    return (
                        <button key={m2.key} title={m2.tip} onClick={() => onChange(m2.key)}
                            style={{ cursor: 'pointer', padding: '4px 11px', fontSize: 7.5, fontWeight: 700, color: isActive ? m2.col : '#888888', background: isActive ? `${m2.col}18` : 'transparent', border: `1px solid ${isActive ? m2.col + '55' : 'rgba(255,255,255,0.15)'}`, borderRadius: 2, transition: 'all 0.14s', display: 'flex', alignItems: 'center', gap: 5, boxShadow: isActive ? `0 0 10px ${m2.col}22` : 'none' }}>
                            <span style={{ width: 5, height: 5, borderRadius: 1, background: isActive ? m2.col : '#555555', boxShadow: isActive ? `0 0 5px ${m2.col}` : 'none' }} />
                            {m2.short}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §18  LEGEND PANEL
// ══════════════════════════════════════════════════════════════════════════════

function Dot({ s }: { s: LoadStatus }) {
    const c = s === 'ok' ? '#22ff88' : s === 'error' ? '#ff4444' : s === 'loading' ? '#ffaa00' : '#1a2e22';
    return <span className="inline-block shrink-0" style={{ width: 6, height: 6, borderRadius: 1, background: c, boxShadow: (s === 'ok' || s === 'loading') ? `0 0 5px ${c}88` : undefined }} />;
}

function ToggleSwitch({ on, onClick }: { on: boolean; onClick: () => void }) {
    return (
        <button onClick={onClick}
            style={{ cursor: 'pointer', width: 26, height: 13, borderRadius: 2, background: on ? 'rgba(34,255,136,0.22)' : 'rgba(10,20,15,0.8)', border: `1px solid ${on ? 'rgba(34,255,136,0.65)' : 'rgba(255,255,255,0.10)'}`, position: 'relative', flexShrink: 0, transition: 'all 0.15s', padding: 0, boxShadow: on ? '0 0 6px rgba(34,255,136,0.25)' : 'none' }}>
            <span style={{ position: 'absolute', top: 2, left: on ? 13 : 2, width: 7, height: 7, borderRadius: 1, background: on ? '#22ff88' : '#2a3530', transition: 'left 0.15s', boxShadow: on ? '0 0 5px #22ff88aa' : 'none', display: 'block' }} />
        </button>
    );
}

function Legend({ state, showControls, visible, onToggle, onTileToggle }: { state: LayerLoadState; showControls: boolean; visible: Record<string, boolean>; onToggle: (srcId: string) => void; onTileToggle: (srcId: string) => void }) {
    const [open, setOpen] = useState(true);
    const totalOk = Object.values(state).filter(v => v === 'ok').length;
    const totalLoading = Object.values(state).filter(v => v === 'loading').length;

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ top: '5px', right: showControls ? '52px' : '5px' }}>
            <div style={{ ...HUDBOX, minWidth: 210 }} className="font-mono">
                <div style={{ padding: '6px 10px 5px', borderBottom: '1px solid rgba(34,255,136,0.10)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(34,255,136,0.03)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ width: 3, height: 14, background: '#22ff88', borderRadius: 1 }} />
                        <span style={{ fontSize: 8.5, color: '#22ff88', fontWeight: 700 }}>Layer Control</span>
                        <span style={{ fontSize: 8, color: '#22ff88' }}>{totalOk}/{LAYER_SPECS.length}</span>
                        {totalLoading > 0 && <span style={{ color: '#ffaa00', fontSize: 9 }} className="animate-pulse">↻</span>}
                    </div>
                    <button onClick={() => setOpen(o => !o)} style={{ cursor: 'pointer', border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)', borderRadius: 2, padding: '0 4px', color: '#22ff88', fontSize: 10, lineHeight: '14px', fontWeight: 700 }}>{open ? '▲' : '▼'}</button>
                </div>
                {open && (
                    <div style={{ padding: '6px 10px 8px' }}>
                        <div style={{ fontSize: 7.5, color: '#22ff88', marginBottom: 5, paddingBottom: 3, borderBottom: '1px solid rgba(34,255,136,0.15)', fontWeight: 700 }}>━ Zones / Boundaries</div>
                        {LAYER_SPECS.filter(s => s.kind === 'zone' || s.kind === 'tile').map(sp => (
                            <div key={sp.srcId} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <svg width="22" height="8" style={{ flexShrink: 0, opacity: visible[sp.srcId] ? 1 : 0.25 }}>
                                    {sp.fill && <rect x="0" y="0" width="22" height="8" fill={sp.color} fillOpacity={(sp.fillAlpha ?? 0.05) * 3.5} />}
                                    <line x1="0" y1="4" x2="22" y2="4" stroke={sp.color} strokeWidth={Math.max(sp.lineWidth ?? 0.9, 1)} strokeDasharray={sp.dash?.join(' ') || '0'} />
                                </svg>
                                <span style={{ fontSize: 9, color: visible[sp.srcId] ? '#d4d4d4' : '#888888', flex: 1, letterSpacing: '.04em' }}>{sp.label}</span>
                                <Dot s={sp.kind === 'tile' ? 'ok' : state[sp.srcId] as LoadStatus} />
                                <ToggleSwitch on={visible[sp.srcId]} onClick={() => { if (sp.kind === 'tile') { onToggle(sp.srcId); onTileToggle(sp.srcId); } else onToggle(sp.srcId); }} />
                            </div>
                        ))}
                        {/* <div style={{ marginTop: 6, marginBottom: 4, paddingTop: 5, borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                            <div style={{ fontSize: 6, letterSpacing: '.22em', color: '#22ff88', textTransform: 'uppercase', marginBottom: 4, fontWeight: 700 }}>━ Overlays</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <svg width="22" height="8" style={{ flexShrink: 0 }}><rect x="0" y="1" width="22" height="6" fill="rgba(100,180,255,0.22)" stroke="rgba(100,180,255,0.5)" strokeWidth="0.5" /></svg>
                                <span style={{ fontSize: 7.5, color: '#d4d4d4', flex: 1 }}>OpenSeaMap</span>
                                <span style={{ width: 6, height: 6, borderRadius: 1, flexShrink: 0, background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                                <div style={{ width: 26 }} />
                            </div>
                        </div> */}
                        <div style={{ fontSize: 7.5, color: '#22ff88', marginBottom: 5, marginTop: 5, paddingTop: 4, paddingBottom: 4, borderBottom: '1px solid rgba(34,255,136,0.15)', borderTop: '1px solid rgba(34,255,136,0.15)', fontWeight: 700 }}>━ Infrastructure</div>
                        {LAYER_SPECS.filter(s => s.kind === 'poi').map(sp => (
                            <div key={sp.srcId} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <svg width="22" height="8" style={{ flexShrink: 0, opacity: visible[sp.srcId] ? 1 : 0.25 }}><circle cx="4" cy="4" r="3.5" fill={sp.color} /></svg>
                                <span style={{ fontSize: 9, color: visible[sp.srcId] ? '#d4d4d4' : '#888888', flex: 1, letterSpacing: '.04em' }}>{sp.label}</span>
                                <Dot s={state[sp.srcId] as LoadStatus} />
                                <ToggleSwitch on={visible[sp.srcId]} onClick={() => onToggle(sp.srcId)} />
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §20  CONTACT TRACKER
// ══════════════════════════════════════════════════════════════════════════════

const CONTACT_COLOR: Record<ContactType, string> = { FRIEND: '#00aaff', NEUTRAL: '#22ff88', UNKNOWN: '#ffd700', HOSTILE: '#ff2244' };
const CONTACT_SYMBOL: Record<ContactType, string> = { FRIEND: '◆', NEUTRAL: '●', UNKNOWN: '▲', HOSTILE: '✖' };
const CONTACT_SRC = 'src-contacts';

function useContacts(map: maplibregl.Map | null) {
    const [contacts, setContacts] = useState<Contact[]>([
        { id: '1', type: 'UNKNOWN', lat: 15.2, lng: 72.8, name: 'BRAVO-01', mmsi: '419012345', heading: 45, speed: 12, timestamp: Date.now() - 3600000 },
        { id: '2', type: 'HOSTILE', lat: 12.5, lng: 80.2, name: 'TANGO-01', heading: 270, speed: 18, timestamp: Date.now() - 1800000 },
        { id: '3', type: 'FRIEND', lat: 18.0, lng: 83.5, name: 'FOXTROT-02 / INS DELHI', heading: 90, speed: 14, timestamp: Date.now() - 900000 },
        { id: '4', type: 'NEUTRAL', lat: 9.5, lng: 76.2, name: 'KOCHI MV MERCHANT', mmsi: '356789012', heading: 135, speed: 8, timestamp: Date.now() - 7200000 },
    ]);
    const srcReady = useRef(false);

    useEffect(() => {
        if (!map) return;
        const syncToMap = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && !map.getSource(CONTACT_SRC)) srcReady.current = false;
            if (!srcReady.current) {
                map.addSource(CONTACT_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-contacts-circle', type: 'circle', source: CONTACT_SRC, paint: { 'circle-color': ['match', ['get', 'type'], 'FRIEND', '#00aaff', 'NEUTRAL', '#22ff88', 'UNKNOWN', '#ffd700', 'HOSTILE', '#ff2244', '#888'], 'circle-radius': 8, 'circle-stroke-width': 2, 'circle-stroke-color': ['match', ['get', 'type'], 'FRIEND', '#004488', 'NEUTRAL', '#008844', 'UNKNOWN', '#886600', 'HOSTILE', '#880011', '#000'], 'circle-opacity': 0.92 } });
                map.addLayer({ id: 'lyr-contacts-label', type: 'symbol', source: CONTACT_SRC, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 9, 'text-anchor': 'left', 'text-offset': [1.2, 0], 'text-optional': true }, paint: { 'text-color': '#ddd', 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
                map.addLayer({ id: 'lyr-contacts-head', type: 'symbol', source: CONTACT_SRC, layout: { 'icon-image': '', 'text-field': '▲', 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-rotate': ['get', 'heading'], 'text-rotation-alignment': 'map', 'text-allow-overlap': true, 'text-anchor': 'center' }, paint: { 'text-color': ['match', ['get', 'type'], 'FRIEND', '#00aaff', 'NEUTRAL', '#22ff88', 'UNKNOWN', '#ffd700', 'HOSTILE', '#ff2244', '#888'], 'text-opacity': 0.7 } });
                srcReady.current = true;
            }
            const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: contacts.map(c => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [c.lng, c.lat] }, properties: { ...c } })) };
            (map.getSource(CONTACT_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
        };
        if (map.isStyleLoaded()) syncToMap(); else map.once('styledata', syncToMap);
    }, [map, contacts]);

    const addContact = useCallback((c: Omit<Contact, 'id' | 'timestamp'>) => { setContacts(prev => [...prev, { ...c, id: crypto.randomUUID(), timestamp: Date.now() }]); }, []);
    const removeContact = useCallback((id: string) => { setContacts(prev => prev.filter(c => c.id !== id)); }, []);
    return { contacts, addContact, removeContact };
}

function ContactPanel({ contacts, onRemove, onAdd }: { contacts: Contact[]; onRemove: (id: string) => void; onAdd: (c: Omit<Contact, 'id' | 'timestamp'>) => void }) {
    const [open, setOpen] = useState(true);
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
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: '#00aaff', border: '1px solid rgba(0,170,255,0.3)' }} className='min-w-35 max-w-35' >
                ◆ Contacts ({contacts.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', right: 0, marginBottom: 4, width: 300, maxHeight: 340, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Contact Manager</div>
                    <div className="px-3 py-2">
                        {contacts.map(c => (
                            <div key={c.id} className="flex items-center gap-2 mb-1.5 pb-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                <span style={{ color: CONTACT_COLOR[c.type], fontSize: 12 }}>{CONTACT_SYMBOL[c.type]}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="text-white truncate" style={{ fontSize: 9 }}>{c.name}</div>
                                    <div className="text-zinc-500" style={{ fontSize: 7.5 }}>{c.lat.toFixed(3)}°N · {c.lng.toFixed(3)}°E{c.speed ? ` · ${c.speed}kn` : ''}{c.heading != null ? ` · HDG ${c.heading}°` : ''}</div>
                                </div>
                                <span style={{ color: CONTACT_COLOR[c.type], fontSize: 7, background: `${CONTACT_COLOR[c.type]}18`, border: `1px solid ${CONTACT_COLOR[c.type]}44`, borderRadius: 2, padding: '1px 3px' }}>{c.type}</span>
                                <button onClick={() => onRemove(c.id)} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10 }}>✕</button>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Add Contact</div>
                        <div className="flex gap-1 mb-1.5">
                            {(['FRIEND', 'NEUTRAL', 'UNKNOWN', 'HOSTILE'] as ContactType[]).map(t => (
                                <button key={t} onClick={() => setNewType(t)} style={{ cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2, fontFamily: '"Courier New",monospace', fontSize: 7, color: CONTACT_COLOR[t], background: newType === t ? `${CONTACT_COLOR[t]}18` : 'transparent', border: `1px solid ${newType === t ? CONTACT_COLOR[t] + '55' : 'rgba(255,255,255,0.07)'}` }}>{t[0]}</button>
                            ))}
                        </div>
                        <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Contact name / callsign" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <div className="flex gap-1 mb-1.5">
                            <input value={newLat} onChange={e => setNewLat(e.target.value)} placeholder="Lat" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                            <input value={newLng} onChange={e => setNewLng(e.target.value)} placeholder="Lng" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        </div>
                        <button onClick={submit} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(0,170,255,0.12)', border: '1px solid rgba(0,170,255,0.35)', borderRadius: 3, color: '#00aaff', fontSize: 8 }}>+ Plot Contact</button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §21  MISSION PLANNER
// ══════════════════════════════════════════════════════════════════════════════

const MISSION_SRC = 'src-mission';

function useMission(map: maplibregl.Map | null) {
    const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
    const srcReady = useRef(false);

    useEffect(() => {
        if (!map) return;
        const syncToMap = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && !map.getSource(MISSION_SRC)) srcReady.current = false;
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

function MissionPanel({ waypoints, onAdd, onRemove, onClear }: { waypoints: Waypoint[]; onAdd: (w: Omit<Waypoint, 'id'>) => void; onRemove: (id: string) => void; onClear: () => void }) {
    const [open, setOpen] = useState(true);
    const [name, setName] = useState('');
    const [lat, setLat] = useState('');
    const [lng, setLng] = useState('');
    const legs = useMemo(() => {
        const result: { from: string; to: string; bearing: number; distNm: number }[] = [];
        for (let i = 0; i < waypoints.length - 1; i++) {
            const a = waypoints[i], b = waypoints[i + 1];
            const dk = distKm([a.lng, a.lat], [b.lng, b.lat]);
            result.push({ from: `WP${i + 1}`, to: `WP${i + 2}`, bearing: bearing([a.lng, a.lat], [b.lng, b.lat]), distNm: dk * 0.5399568 });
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
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: '#ffee44', border: '1px solid rgba(255,238,68,0.3)' }} className='min-w-35 max-w-35'>
                ⊸ Mission ({waypoints.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 310, maxHeight: 380, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="flex justify-between items-center px-3 py-2 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span className="text-[7px] tracking-widest text-zinc-500 uppercase">Mission Planner</span>
                        {waypoints.length > 0 && <button onClick={onClear} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 8 }}>Clear All</button>}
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
                        <button onClick={submit} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(255,238,68,0.10)', border: '1px solid rgba(255,238,68,0.35)', borderRadius: 3, color: '#ffee44', fontSize: 8 }}>+ Add Waypoint</button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §22  INTEL PANEL
// ══════════════════════════════════════════════════════════════════════════════

const PRIO_COLOR: Record<IntelItem['priority'], string> = { LOW: '#22ff88', MEDIUM: '#ffd700', HIGH: '#ff8800', FLASH: '#ff2244' };
const DEMO_INTEL: IntelItem[] = [
    { id: '1', time: '19:42', priority: 'HIGH', category: 'SIGINT', text: 'Anomalous comms intercept bearing 142° Indian Ocean; non-standard maritime freq 156.3 MHz' },
    { id: '2', time: '19:38', priority: 'FLASH', category: 'AIS', text: 'MMSI 419087432 "MV SHADOW" dark contact – GPS spoofing signature confirmed' },
    { id: '3', time: '19:11', priority: 'MEDIUM', category: 'HUMINT', text: 'Source: fishing vessel crew reported unfamiliar fast-mover near Indira Point 04:00L' },
    { id: '4', time: '18:47', priority: 'LOW', category: 'OSINT', text: '3 vessels in EEZ with expired NOC – flagged for verification' },
];

function IntelPanel() {
    const [open, setOpen] = useState(true);
    const [items, setItems] = useState<IntelItem[]>(DEMO_INTEL);
    const [newPrio, setNewPrio] = useState<IntelItem['priority']>('MEDIUM');
    const [newCat, setNewCat] = useState('');
    const [newText, setNewText] = useState('');
    const addItem = () => {
        if (!newText) return;
        const now = new Date();
        setItems(prev => [{ id: crypto.randomUUID(), time: `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`, priority: newPrio, category: newCat || 'INTEL', text: newText }, ...prev]);
        setNewText(''); setNewCat('');
    };
    const flashCount = items.filter(i => i.priority === 'FLASH').length;
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: flashCount > 0 ? '#ff2244' : '#ff8800', border: `1px solid ${flashCount > 0 ? 'rgba(255,34,68,0.45)' : 'rgba(255,136,0,0.3)'}` }} className='min-w-35 max-w-35'>
                ⚡ Intel ({items.length}) {flashCount > 0 && <span style={{ color: '#ff2244', fontSize: 8, animation: 'pulse 1s infinite' }}>●</span>} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 340, maxHeight: 380, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Intelligence Feed</div>
                    <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                        {items.map(item => (
                            <div key={item.id} className="px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                                <span className="text-zinc-600 tabular-nums shrink-0">{item.time}</span>
                                <span style={{ color: PRIO_COLOR[item.priority], fontSize: 7, fontWeight: 700, marginTop: 1 }}>{item.priority}</span>
                                <div className="flex-1 min-w-0">
                                    <span style={{ color: '#555', fontSize: 7, letterSpacing: '.08em' }}>[{item.category}] </span>
                                    <span className="text-zinc-400 leading-snug" style={{ fontSize: 8 }}>{item.text}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-3 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Log Report</div>
                        <div className="flex gap-1 mb-1.5">
                            {(['LOW', 'MEDIUM', 'HIGH', 'FLASH'] as IntelItem['priority'][]).map(p => (
                                <button key={p} onClick={() => setNewPrio(p)} style={{ cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2, fontFamily: '"Courier New",monospace', fontSize: 6.5, color: PRIO_COLOR[p], background: newPrio === p ? `${PRIO_COLOR[p]}18` : 'transparent', border: `1px solid ${newPrio === p ? PRIO_COLOR[p] + '55' : 'rgba(255,255,255,0.07)'}` }}>{p}</button>
                            ))}
                        </div>
                        <input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="Category (SIGINT, AIS…)" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <textarea value={newText} onChange={e => setNewText(e.target.value)} placeholder="Intel text…" rows={2} style={{ width: '100%', marginBottom: 6, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'vertical' }} />
                        <button onClick={addItem} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(255,136,0,0.10)', border: '1px solid rgba(255,136,0,0.35)', borderRadius: 3, color: '#ff8800', fontSize: 8 }}>+ Log Report</button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §23  METOC PANEL
// ══════════════════════════════════════════════════════════════════════════════

const BEAUFORT: Record<number, string> = { 0: 'Calm', 1: 'Light air', 2: 'Light breeze', 3: 'Gentle', 4: 'Moderate', 5: 'Fresh', 6: 'Strong', 7: 'Near gale', 8: 'Gale', 9: 'Severe gale', 10: 'Storm', 11: 'Violent', 12: 'Hurricane' };

function MetocPanel() {
    const [open, setOpen] = useState(true);
    const [bf, setBf] = useState(4);
    const [vis, setVis] = useState(8);
    const [waveH, setWaveH] = useState(1.8);
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: '#44ffee', border: '1px solid rgba(68,255,238,0.3)' }} className='min-w-35 max-w-35'>
                ⛅ Metoc {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 240 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>METOC Status</div>
                    <div className="px-3 py-2 grid gap-1.5">
                        {[['BEAUFORT', `${bf} – ${BEAUFORT[bf]}`, '#44ffee'], ['WAVE HGT', `${waveH.toFixed(1)} m`, '#00aaff'], ['VISIBILITY', `${vis} nm`, vis < 3 ? '#ff4444' : '#22ff88']].map(([k, v, c]) => (
                            <div key={k} className="flex justify-between">
                                <span className="text-zinc-600 text-[7px] tracking-wider">{k}</span>
                                <span style={{ color: c, fontWeight: 700, fontSize: 9 }}>{v}</span>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Adjust</div>
                        {[['Beaufort', bf, 0, 12, 1, '#44ffee', setBf], ['Vis nm', vis, 0, 30, 1, '#22ff88', setVis], ['Wave m', waveH, 0, 15, 0.1, '#00aaff', setWaveH]].map(([label, val, min, max, step, col, setter]) => (
                            <label key={label as string} className="flex justify-between mb-1 text-zinc-500">
                                <input type="range" min={min as number} max={max as number} step={step as number} value={val as number} onChange={e => (setter as (v: number) => void)(+e.target.value)} style={{ width: 90, accentColor: col as string }} />
                            </label>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §24  SITREP PANEL
// ══════════════════════════════════════════════════════════════════════════════

function SitrepPanel({ contacts, waypoints, threatcon }: { contacts: Contact[]; waypoints: Waypoint[]; threatcon: ThreatCon }) {
    const [open, setOpen] = useState(true);
    const [copied, setCopied] = useState(false);
    const sitrep = useMemo(() => {
        const now = new Date();
        const utc = now.toISOString().slice(0, 19).replace('T', ' ') + 'Z';
        const hostile = contacts.filter(c => c.type === 'HOSTILE');
        const unknown = contacts.filter(c => c.type === 'UNKNOWN');
        const friend = contacts.filter(c => c.type === 'FRIEND');
        return `SITREP – INDIAN COAST GUARD COP\nDTG: ${utc}\nTHREATCON: ${threatcon}\n──────────────────────────────\nSITUATION:\n${friend.length} FRIENDLY assets tracked.\n${unknown.length} UNKNOWN contacts require ID.\n${hostile.length > 0 ? `${hostile.length} HOSTILE contacts – immediate action.` : 'No confirmed hostile contacts.'}\n\nFRIENDLY:\n${friend.length ? friend.map(c => `  - ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E`).join('\n') : '  None.'}\n\nUNKNOWN/HOSTILE:\n${[...unknown, ...hostile].length ? [...unknown, ...hostile].map(c => `  [${c.type}] ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E`).join('\n') : '  None.'}\n\nMISSION WAYPOINTS: ${waypoints.length}\n${waypoints.map((w, i) => `  WP${i + 1}: ${w.name}  ${w.lat.toFixed(4)}°N ${w.lng.toFixed(4)}°E`).join('\n') || '  No active mission.'}\n──────────────────────────────\nEND SITREP`;
    }, [contacts, waypoints, threatcon]);
    const copy = () => { navigator.clipboard.writeText(sitrep).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); };
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: '#bb44ff', border: '1px solid rgba(187,68,255,0.3)' }} className='min-w-35 max-w-35'>
                ≡ Sitrep {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', right: 0, marginBottom: 4, width: 360 }} className="font-mono text-[8.5px]">
                    <div className="flex justify-between items-center px-3 py-2 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span className="text-[7px] tracking-widest text-zinc-500 uppercase">Situation Report</span>
                        <button onClick={copy} style={{ cursor: 'pointer', padding: '2px 8px', background: copied ? 'rgba(34,255,136,0.12)' : 'rgba(187,68,255,0.10)', border: `1px solid ${copied ? 'rgba(34,255,136,0.4)' : 'rgba(187,68,255,0.35)'}`, borderRadius: 3, color: copied ? '#22ff88' : '#bb44ff', fontFamily: '"Courier New",monospace', fontSize: 8 }}>{copied ? 'COPIED ✓' : 'COPY'}</button>
                    </div>
                    <pre style={{ padding: '10px 12px', color: '#aaa', fontSize: 7.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowY: 'auto', maxHeight: 340 }}>{sitrep}</pre>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §25  RANGE RINGS
// ══════════════════════════════════════════════════════════════════════════════

const RINGS_SRC = 'src-range-rings';
interface RingConfig { enabled: boolean; center: [number, number] | null; intervalNm: number; count: number; locked: boolean; }

function useRangeRings(map: maplibregl.Map | null, mapCenter: { lat: number; lng: number }) {
    const [cfg, setCfg] = useState<RingConfig>({ enabled: false, center: null, intervalNm: 50, count: 4, locked: false });
    const srcReady = useRef(false);
    const effectiveCenter: [number, number] = cfg.center ?? [mapCenter.lng, mapCenter.lat];

    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && (!map.getSource(RINGS_SRC) || !map.getLayer('lyr-rings-line'))) srcReady.current = false;
            if (!srcReady.current) {
                map.addSource(RINGS_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-rings-fill', type: 'fill', source: RINGS_SRC, paint: { 'fill-color': '#22ff88', 'fill-opacity': 0.01 } });
                map.addLayer({ id: 'lyr-rings-line', type: 'line', source: RINGS_SRC, paint: { 'line-color': '#22ff88', 'line-width': 0.6, 'line-opacity': 0.35, 'line-dasharray': [6, 3] } });
                map.addLayer({ id: 'lyr-rings-label', type: 'symbol', source: RINGS_SRC, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-anchor': 'left', 'text-offset': [0.3, 0] }, paint: { 'text-color': '#22ff88', 'text-opacity': 0.55, 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
                srcReady.current = true;
            }
            const vis = cfg.enabled ? 'visible' : 'none';
            ['lyr-rings-fill', 'lyr-rings-line', 'lyr-rings-label'].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis); });
            if (!cfg.enabled) { (map.getSource(RINGS_SRC) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC); return; }
            const [lng, lat] = effectiveCenter;
            const features: GeoJSON.Feature[] = [];
            for (let i = 1; i <= cfg.count; i++) {
                const rNm = cfg.intervalNm * i, rKm = rNm * 1.852;
                const ring = circlePoly([lng, lat], rKm, 128) as GeoJSON.Feature<GeoJSON.Polygon>;
                ring.properties = { label: `${rNm}nm`, rNm, rKm };
                features.push(ring);
                const [lLng, lLat] = destPt([lng, lat], 0, rKm);
                features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lLng, lLat] }, properties: { label: `${rNm}nm` } });
            }
            (map.getSource(RINGS_SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, cfg, effectiveCenter, mapCenter]);

    return { cfg, setCfg, effectiveCenter };
}

function RangeRingsPanel({ cfg, setCfg, mapCenter }: { cfg: RingConfig; setCfg: React.Dispatch<React.SetStateAction<RingConfig>>; center: [number, number]; mapCenter: { lat: number; lng: number } }) {
    const [open, setOpen] = useState(true);
    const INTERVALS = [5, 10, 25, 50, 100, 200];
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: '#22ff88', border: '1px solid rgba(34,255,136,0.3)' }} className='min-w-35 max-w-35'>
                ⊙ Range Rings {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', right: 0, marginBottom: 4, width: 230 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Range Rings</div>
                    <div className="px-3 py-2 grid gap-2">
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Show rings</span>
                            <ToggleSwitch on={cfg.enabled} onClick={() => setCfg(c => ({ ...c, enabled: !c.enabled }))} />
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Center</span>
                            <span style={{ color: '#22ff88', fontSize: 8 }}>{cfg.locked && cfg.center ? `${cfg.center[1].toFixed(2)}°N ${cfg.center[0].toFixed(2)}°E` : `${mapCenter.lat.toFixed(2)}°N ${mapCenter.lng.toFixed(2)}°E`}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Lock center</span>
                            <ToggleSwitch on={cfg.locked} onClick={() => setCfg(c => ({ ...c, locked: !c.locked, center: !c.locked ? [mapCenter.lng, mapCenter.lat] : null }))} />
                        </div>
                        <div>
                            <div className="text-zinc-500 mb-1">Interval (nm)</div>
                            <div className="flex gap-1 flex-wrap">
                                {INTERVALS.map(iv => (<button key={iv} onClick={() => setCfg(c => ({ ...c, intervalNm: iv }))} style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, color: cfg.intervalNm === iv ? '#22ff88' : '#555', background: cfg.intervalNm === iv ? 'rgba(34,255,136,0.12)' : 'transparent', border: `1px solid ${cfg.intervalNm === iv ? 'rgba(34,255,136,0.5)' : 'rgba(255,255,255,0.07)'}` }}>{iv}</button>))}
                            </div>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-zinc-500">Ring count</span>
                            <div className="flex gap-1">
                                {[2, 3, 4, 5, 6].map(n => (<button key={n} onClick={() => setCfg(c => ({ ...c, count: n }))} style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, color: cfg.count === n ? '#22ff88' : '#555', background: cfg.count === n ? 'rgba(34,255,136,0.12)' : 'transparent', border: `1px solid ${cfg.count === n ? 'rgba(34,255,136,0.5)' : 'rgba(255,255,255,0.07)'}` }}>{n}</button>))}
                            </div>
                        </div>
                        <div className="text-zinc-600 text-[7px]">Max: {(cfg.intervalNm * cfg.count).toLocaleString()} nm · {(cfg.intervalNm * cfg.count * 1.852).toFixed(0)} km</div>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §26  QUICK NAV PANEL
// ══════════════════════════════════════════════════════════════════════════════

interface NavPreset { label: string; center: [number, number]; zoom: number; color: string; }
const NAV_PRESETS: NavPreset[] = [
    { label: 'IN-Mainland', center: [78.5, 20.0], zoom: 5.0, color: '#ff9933' },
    { label: 'Arabian Sea', center: [65.0, 17.0], zoom: 4.8, color: '#00c8ff' },
    { label: 'Bay of Bengal', center: [87.5, 13.0], zoom: 4.8, color: '#00c8ff' },
    { label: 'Lakshadweep', center: [72.6, 10.5], zoom: 8.0, color: '#22ff88' },
    { label: 'Andaman', center: [92.7, 11.5], zoom: 7.0, color: '#22ff88' },
    { label: 'Indian Ocean', center: [75.0, 10.0], zoom: 3.8, color: '#555' },
    { label: 'Strait Malacca', center: [103.5, 2.5], zoom: 7.5, color: '#ffd700' },
    { label: 'Gulf of Aden', center: [48.0, 12.0], zoom: 6.0, color: '#ff8800' },
];

function QuickNavPanel({ map }: { map: maplibregl.Map | null }) {
    const [open, setOpen] = useState(true);
    const [bookmarks, setBookmarks] = useState<MapBookmark[]>([]);
    const flyTo = (p: NavPreset) => { map?.flyTo({ center: p.center, zoom: p.zoom, duration: 1800 }); setOpen(false); };
    const addBookmark = () => {
        if (!map) return;
        const c = map.getCenter();
        setBookmarks(prev => [...prev, { id: crypto.randomUUID(), name: `BKM-${prev.length + 1} ${new Date().toISOString().slice(11, 16)}`, center: [c.lng, c.lat], zoom: map.getZoom(), timestamp: Date.now() }]);
    };
    return (
        <div className="absolute z-30 pointer-events-auto" style={{ top: '25px', left: '8px' }}>
            <div style={{ position: 'absolute', top: 74, left: 0 }}>
                <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 4, padding: '3px 8px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.12em', color: '#555', border: '1px solid rgba(255,255,255,0.08)' }}>
                    ↗ NAV {open ? '▲' : '▼'}
                </button>
                {open && (
                    <div style={{ ...HUDBOX, marginTop: 2, minWidth: 168 }} className="font-mono text-[7.5px]">
                        <div className="px-2 pt-2 pb-1 text-[6.5px] tracking-widest text-zinc-600 uppercase">Theatre Presets</div>
                        {NAV_PRESETS.map(p => (
                            <button key={p.label} onClick={() => flyTo(p)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '3px 8px', fontSize: 7.5, color: p.color, background: 'transparent', border: 'none', cursor: 'pointer' }}
                                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                ↗ {p.label}
                            </button>
                        ))}
                        <div className="px-2 pt-1.5 pb-1 border-t text-[6.5px] tracking-widest text-zinc-600 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Bookmarks</div>
                        {bookmarks.map(b => (
                            <div key={b.id} className="flex items-center">
                                <button onClick={() => { map?.flyTo({ center: b.center, zoom: b.zoom, duration: 1500 }); setOpen(false); }} style={{ flex: 1, textAlign: 'left', padding: '2px 8px', fontSize: 7.5, color: '#aaa', background: 'transparent', border: 'none', cursor: 'pointer' }}
                                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                    ✦ {b.name}
                                </button>
                                <button onClick={() => setBookmarks(p => p.filter(x => x.id !== b.id))} style={{ padding: '2px 6px', color: '#ff4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: 9 }}>✕</button>
                            </div>
                        ))}
                        <div className="px-2 pb-2 pt-1 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                            <button onClick={addBookmark} style={{ width: '100%', padding: '3px', fontSize: 7, color: '#555', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 3, cursor: 'pointer' }}>+ Bookmark Current View</button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §27  COORD DISPLAY
// ══════════════════════════════════════════════════════════════════════════════

type CoordFmt = 'DD' | 'DMS';

function CoordDisplay({ lat, lng }: { lat: number; lng: number }) {
    const [fmt, setFmt] = useState<CoordFmt>('DD');
    const dd = `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lng).toFixed(5)}°${lng >= 0 ? 'E' : 'W'}`;
    const dms = `${toDMS(lat, 'lat')}  ${toDMS(lng, 'lng')}`;
    return (
        <button onClick={() => setFmt(f => f === 'DD' ? 'DMS' : 'DD')} title="Switch format"
            style={{ cursor: 'pointer', background: 'none', border: 'none', padding: 0, textAlign: 'left', fontFamily: 'inherit' }}>
            <div style={{ color: '#ffffff', fontFamily: 'monospace', fontSize: 8.5 }}>{fmt === 'DD' ? dd : dms}</div>
            <div style={{ fontSize: 6.5, color: '#888888', marginTop: 1, fontFamily: 'monospace' }}>{fmt} · click to toggle</div>
        </button>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §28  MAP PNG EXPORT
// ══════════════════════════════════════════════════════════════════════════════

function exportMapPNG(map: maplibregl.Map) {
    map.once('render', () => {
        const canvas = map.getCanvas();
        canvas.toBlob(blob => {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = `COP_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`;
            a.click(); URL.revokeObjectURL(url);
        });
    });
    map.triggerRepaint();
}

// ══════════════════════════════════════════════════════════════════════════════
//  §29  NIGHT VISION MODE
// ══════════════════════════════════════════════════════════════════════════════

function useNightVision(map: maplibregl.Map | null) {
    const [nvg, setNvg] = useState(false);
    useEffect(() => {
        if (!map || !map.isStyleLoaded()) return;
        if (map.getLayer('osm-sea-lyr')) map.setPaintProperty('osm-sea-lyr', 'raster-opacity', nvg ? 0.22 : 0.68);
    }, [map, nvg]);
    return { nvg, setNvg };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §30  ROE ZONE OVERLAY
// ══════════════════════════════════════════════════════════════════════════════

type ROELevel = 'GREEN' | 'AMBER' | 'RED';
const ROE_COLOR: Record<ROELevel, string> = { GREEN: '#22ff88', AMBER: '#ffd700', RED: '#ff2244' };
interface ROEZone { id: string; name: string; level: ROELevel; feature: GeoJSON.Feature; }
const ROE_SRC = 'src-roe-zones';

function useROEZones(map: maplibregl.Map | null) {
    const [zones, setZones] = useState<ROEZone[]>([]);
    const srcReady = useRef(false);
    const zonesRef = useRef(zones); zonesRef.current = zones;

    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && !map.getSource(ROE_SRC)) srcReady.current = false;
            if (!srcReady.current) {
                map.addSource(ROE_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-roe-fill', type: 'fill', source: ROE_SRC, paint: { 'fill-color': ['match', ['get', 'level'], 'GREEN', '#22ff88', 'AMBER', '#ffd700', 'RED', '#ff2244', '#888'], 'fill-opacity': 0.07 } });
                map.addLayer({ id: 'lyr-roe-line', type: 'line', source: ROE_SRC, paint: { 'line-color': ['match', ['get', 'level'], 'GREEN', '#22ff88', 'AMBER', '#ffd700', 'RED', '#ff2244', '#888'], 'line-width': 1.2, 'line-opacity': 0.55, 'line-dasharray': [4, 2] } });
                map.addLayer({ id: 'lyr-roe-label', type: 'symbol', source: ROE_SRC, layout: { 'text-field': ['concat', ['get', 'name'], '\n', ['get', 'level']], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-anchor': 'center' }, paint: { 'text-color': ['match', ['get', 'level'], 'GREEN', '#22ff88', 'AMBER', '#ffd700', 'RED', '#ff2244', '#888'], 'text-halo-color': '#000', 'text-halo-width': 1.5, 'text-opacity': 0.75 } });
                srcReady.current = true;
            }
            const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: zonesRef.current.map(z => ({ ...z.feature, properties: { ...z.feature.properties, name: z.name, level: z.level, id: z.id } })) };
            (map.getSource(ROE_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
        map.on('styledata', sync);
        return () => { map.off('styledata', sync); };
    }, [map, zones]);

    const addZone = useCallback((z: Omit<ROEZone, 'id'>) => { setZones(prev => [...prev, { ...z, id: crypto.randomUUID() }]); }, []);
    const removeZone = useCallback((id: string) => setZones(prev => prev.filter(z => z.id !== id)), []);
    return { zones, addZone, removeZone };
}

function ROEPanel({ zones, onRemove }: { zones: ROEZone[]; onRemove: (id: string) => void }) {
    const [open, setOpen] = useState(true);
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: '#ffd700', border: '1px solid rgba(255,215,0,0.3)' }} className='min-w-35 max-w-35'>
                ⚠ ROE ({zones.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 240 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>ROE Zones</div>
                    {zones.length === 0 && <div className="px-3 py-3 text-zinc-600 text-[7.5px]">No ROE zones defined.<br />Draw a polygon and assign ROE level via right-click.</div>}
                    {zones.map(z => (
                        <div key={z.id} className="flex items-center px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <span style={{ width: 8, height: 8, borderRadius: 2, background: ROE_COLOR[z.level], marginRight: 6, flexShrink: 0 }} />
                            <div className="flex-1"><div className="text-white" style={{ fontSize: 8.5 }}>{z.name}</div><div style={{ color: ROE_COLOR[z.level], fontSize: 7 }}>{z.level}</div></div>
                            <button onClick={() => onRemove(z.id)} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10 }}>✕</button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §31  NAUTICAL OVERLAY PANEL
// ══════════════════════════════════════════════════════════════════════════════

interface NauticalOverlaySpec { id: string; label: string; desc: string; color: string; tileUrl: string; opacity: number; maxzoom?: number; }
const NAUTICAL_OVERLAYS: NauticalOverlaySpec[] = [
    { id: 'ocean-base', label: 'Nautical Chart View', desc: 'ESRI World Ocean Base – chart-style depth rendering', color: '#bb44ff', tileUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}', opacity: 0.82 },
    { id: 'tss', label: 'Traffic Sep. Scheme', desc: 'IMO shipping lanes & port approach channels', color: '#ffd700', tileUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', opacity: 0.75 },
];
const OSM_SEA_BASE_OPACITY = 0.68;

function useNauticalOverlays(map: maplibregl.Map | null) {
    const [active, setActive] = useState<Record<string, boolean>>(() => Object.fromEntries(NAUTICAL_OVERLAYS.map(o => [o.id, false])));
    const added = useRef<Set<string>>(new Set());

    const toggle = useCallback((id: string) => {
        if (!map) return;
        setActive(prev => {
            const next = { ...prev, [id]: !prev[id] };
            const spec = NAUTICAL_OVERLAYS.find(o => o.id === id);
            if (!spec) return next;
            const srcId = `nautical-src-${id}`, lyrId = `nautical-lyr-${id}`;
            if (!added.current.has(id)) {
                try {
                    if (!map.getSource(srcId)) map.addSource(srcId, { type: 'raster', tiles: [spec.tileUrl], tileSize: 256, maxzoom: spec.maxzoom ?? 18, attribution: '© Esri' });
                    if (!map.getLayer(lyrId)) map.addLayer({ id: lyrId, type: 'raster', source: srcId, paint: { 'raster-opacity': spec.opacity } });
                    added.current.add(id);
                } catch (err) { console.warn(`[nautical] failed:`, err); }
            } else {
                if (map.getLayer(lyrId)) map.setLayoutProperty(lyrId, 'visibility', next[id] ? 'visible' : 'none');
            }
            return spec.id === 'tss' ? prev : next;
        });
    }, [map]);

    return { active, toggle };
}

function NauticalOverlayPanel({ active, onToggle, style, setStyle }: { active: Record<string, boolean>; onToggle: (id: string) => void; style: string; setStyle: (s: string) => void }) {
    const [open, setOpen] = useState(true);
    const anyActive = true
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: anyActive ? '#00c8ff' : '#444', border: `1px solid ${anyActive ? 'rgba(0,200,255,0.45)' : 'rgba(255,255,255,0.1)'}` }} className='min-w-35 max-w-35'>
                ⚓ Charts {anyActive && <span style={{ color: '#00c8ff', fontSize: 7, marginLeft: 2 }}>●</span>} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 272 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Chart Overlays</div>
                    {STYLES.map(o => (
                        <div key={o.name} className="flex items-start gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <ToggleSwitch on={o.style === style} onClick={() => setStyle(o.style)} />
                            <div className="flex-1 min-w-0">
                                <div style={{ color: '#bbb', fontSize: 8.5, fontWeight: 700 }}>{o.label}</div>
                                <div style={{ color: '#444', fontSize: 7 }}>{o.name}</div>
                            </div>
                        </div>
                    ))}
                    {/* {NAUTICAL_OVERLAYS.filter(o => o.id !== 'tss').map(o => (
                        <div key={o.id} className="flex items-start gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <ToggleSwitch on={active[o.id]} onClick={() => onToggle(o.id)} />
                            <div className="flex-1 min-w-0">
                                <div style={{ color: active[o.id] ? o.color : '#666', fontSize: 8.5, fontWeight: 700 }}>{o.label}</div>
                                <div style={{ color: '#444', fontSize: 7, lineHeight: 1.4 }}>{o.desc}</div>
                            </div>
                        </div>
                    ))} */}
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §32  WEATHER OVERLAYS
// ══════════════════════════════════════════════════════════════════════════════

type WeatherLayerType = 'radar' | 'precipitation' | 'clouds' | 'wind' | 'sst';
const WEATHER_LAYERS: { id: WeatherLayerType; label: string; desc: string; color: string }[] = [
    { id: 'radar', label: 'Radar', desc: 'RainViewer precipitation radar', color: '#22ff88' },
    { id: 'precipitation', label: 'Precipitation', desc: 'Rain accumulation overlay', color: '#00aaff' },
    { id: 'clouds', label: 'Cloud Cover', desc: 'Satellite cloud coverage', color: '#aaaaaa' },
    { id: 'wind', label: 'Wind', desc: 'NOAA global wind pattern', color: '#44ffee' },
    { id: 'sst', label: 'SST', desc: 'MODIS Terra sea surface temperature', color: '#ff8800' },
];

function buildWeatherTileUrl(id: WeatherLayerType, radarFrames: string[]): string {
    switch (id) {
        case 'radar': return radarFrames.length ? `https://tilecache.rainviewer.com${radarFrames[radarFrames.length - 1]}/256/{z}/{x}/{y}/4/1_1.png` : '';
        case 'precipitation': return radarFrames.length ? `https://tilecache.rainviewer.com${radarFrames[0]}/256/{z}/{x}/{y}/4/1_1.png` : '';
        case 'clouds': return 'https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png';
        case 'wind': return 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png';
        case 'sst': return 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_L3_SST_MidIR_9km_Night_Daily/default/2024-01-01/GoogleMapsCompatible_Level7/{z}/{y}/{x}.jpg';
        default: return '';
    }
}
const WEATHER_OPACITY: Record<WeatherLayerType, number> = { radar: 0.70, precipitation: 0.60, clouds: 0.50, wind: 0.65, sst: 0.55 };

function useWeatherOverlays(map: maplibregl.Map | null) {
    const [active, setActive] = useState<Record<string, boolean>>(() => Object.fromEntries(WEATHER_LAYERS.map(l => [l.id, false])));
    const [radarFrames, setRadarFrames] = useState<string[]>([]);
    const added = useRef<Set<string>>(new Set());

    useEffect(() => {
        fetch('https://api.rainviewer.com/public/weather-maps.json')
            .then(r => r.json())
            .then(d => { const frames: string[] = (d?.radar?.past ?? []).map((f: { path: string }) => f.path).filter(Boolean); if (frames.length) setRadarFrames(frames); })
            .catch(() => { });
    }, []);

    const toggle = useCallback((id: WeatherLayerType) => {
        if (!map) return;
        const srcId = `weather-src-${id}`, lyrId = `weather-lyr-${id}`;
        setActive(prev => {
            const nextVal = !prev[id], next = { ...prev, [id]: nextVal };
            if (!added.current.has(id)) {
                const url = buildWeatherTileUrl(id, radarFrames);
                try {
                    map.addSource(srcId, { type: 'raster', tiles: [url || 'https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png'], tileSize: 256, maxzoom: 12 });
                    map.addLayer({ id: lyrId, type: 'raster', source: srcId, paint: { 'raster-opacity': WEATHER_OPACITY[id] } });
                } catch { }
                added.current.add(id);
            } else if (map.getLayer(lyrId)) {
                map.setLayoutProperty(lyrId, 'visibility', nextVal ? 'visible' : 'none');
            }
            return next;
        });
    }, [map, radarFrames]);

    return { active, toggle };
}

function WeatherOverlayPanel({ active, onToggle }: { active: Record<string, boolean>; onToggle: (id: WeatherLayerType) => void }) {
    const [open, setOpen] = useState(true);
    const anyActive = Object.values(active).some(Boolean);
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: anyActive ? '#22ff88' : '#444', border: `1px solid ${anyActive ? 'rgba(34,255,136,0.45)' : 'rgba(255,255,255,0.1)'}` }} className='min-w-35 max-w-35'>
                ☁ Weather {anyActive && <span style={{ color: '#22ff88', fontSize: 7, marginLeft: 2 }}>●</span>} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 250 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Weather Overlays</div>
                    {WEATHER_LAYERS.map(l => (
                        <div key={l.id} className="flex items-start gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <ToggleSwitch on={active[l.id]} onClick={() => onToggle(l.id as WeatherLayerType)} />
                            <div className="flex-1"><div style={{ color: active[l.id] ? l.color : '#666', fontSize: 8.5, fontWeight: 700 }}>{l.label}</div><div style={{ color: '#444', fontSize: 7 }}>{l.desc}</div></div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §33  GEOFENCE ZONE MANAGER
// ══════════════════════════════════════════════════════════════════════════════

type GeoZoneType = 'RESTRICTED' | 'EXCLUSION' | 'SAR' | 'TRAINING' | 'PATROL' | 'SURVEILLANCE' | 'EMCON' | 'SIGINT' | 'MINESWEEP' | 'ADIZ';
const GEOZONE_COLOR: Record<GeoZoneType, string> = { RESTRICTED: '#ff2244', EXCLUSION: '#ff6600', SAR: '#22ff88', TRAINING: '#00c8ff', PATROL: '#ffd700', SURVEILLANCE: '#bb44ff', EMCON: '#ff44cc', SIGINT: '#ff8800', MINESWEEP: '#44ffee', ADIZ: '#ff9933' };
const GEOZONE_ICON: Record<GeoZoneType, string> = { RESTRICTED: '⛔', EXCLUSION: '🚫', SAR: '⛑', TRAINING: '⊙', PATROL: '◈', SURVEILLANCE: '👁', EMCON: '📡', SIGINT: '⊕', MINESWEEP: '⚓', ADIZ: '✈' };
interface GeoZone { id: string; name: string; type: GeoZoneType; permanent: boolean; feature: GeoJSON.Feature; createdAt: number; notes: string; }
const GEOZONE_SRC = 'src-geozones';

function useGeoZones(map: maplibregl.Map | null) {
    const [zones, setZones] = useState<GeoZone[]>([]);
    const srcReady = useRef(false);
    const zonesRef = useRef(zones); zonesRef.current = zones;

    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && !map.getSource(GEOZONE_SRC)) srcReady.current = false;
            if (!srcReady.current) {
                map.addSource(GEOZONE_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
                map.addLayer({ id: 'lyr-geozones-fill', type: 'fill', source: GEOZONE_SRC, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.10 } });
                map.addLayer({ id: 'lyr-geozones-line', type: 'line', source: GEOZONE_SRC, paint: { 'line-color': ['get', 'color'], 'line-width': 1.4, 'line-opacity': 0.75, 'line-dasharray': [4, 2] } });
                map.addLayer({ id: 'lyr-geozones-label', type: 'symbol', source: GEOZONE_SRC, layout: { 'text-field': ['concat', ['get', 'icon'], ' ', ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 9, 'text-anchor': 'center' }, paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#000', 'text-halo-width': 1.5, 'text-opacity': 0.85 } });
                srcReady.current = true;
            }
            const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: zonesRef.current.map(z => ({ ...z.feature, properties: { ...z.feature.properties, name: z.name, type: z.type, id: z.id, color: GEOZONE_COLOR[z.type], icon: GEOZONE_ICON[z.type] } })) };
            (map.getSource(GEOZONE_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
        map.on('styledata', sync);
        return () => { map.off('styledata', sync); };
    }, [map]);

    const addZone = useCallback((z: Omit<GeoZone, 'id' | 'createdAt'>) => { setZones(prev => [...prev, { ...z, id: crypto.randomUUID(), createdAt: Date.now() }]); }, []);
    const removeZone = useCallback((id: string) => setZones(prev => prev.filter(z => z.id !== id)), []);
    return { zones, addZone, removeZone };
}

interface ZoneCtxMenuState { x: number; y: number; feature: GeoJSON.Feature; }

function ZoneContextMenu({ ctx, onCommit, onClose }: { ctx: ZoneCtxMenuState; onCommit: (z: Omit<GeoZone, 'id' | 'createdAt'>) => void; onClose: () => void }) {
    const [name, setName] = useState('');
    const [type, setType] = useState<GeoZoneType>('RESTRICTED');
    const [notes, setNotes] = useState('');
    const [permanent, setPermanent] = useState(false);
    const commit = () => { onCommit({ name: name || `${type}-${Date.now().toString(36).slice(-4).toUpperCase()}`, type, feature: ctx.feature, permanent, notes }); onClose(); };
    return (
        <div style={{ position: 'absolute', left: ctx.x, top: ctx.y, zIndex: 60, ...HUDBOX, width: 260, fontSize: 8.5, border: `1px solid ${GEOZONE_COLOR[type]}55` }} onContextMenu={e => e.preventDefault()}>
            <div style={{ padding: '6px 10px 4px', borderBottom: '1px solid rgba(255,255,255,0.08)', color: '#22ff88', fontSize: 7, letterSpacing: '.18em', textTransform: 'uppercase' }}>
                ⛶ ASSIGN ZONE TYPE
                <button onClick={onClose} style={{ float: 'right', background: 'none', border: 'none', color: '#555', cursor: 'pointer', fontSize: 10 }}>✕</button>
            </div>
            <div style={{ padding: '6px 10px', display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                {(Object.keys(GEOZONE_COLOR) as GeoZoneType[]).map(t => (
                    <button key={t} onClick={() => setType(t)} style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontSize: 6.5, color: GEOZONE_COLOR[t], background: type === t ? `${GEOZONE_COLOR[t]}22` : 'transparent', border: `1px solid ${type === t ? GEOZONE_COLOR[t] + '88' : 'rgba(255,255,255,0.07)'}` }}>{GEOZONE_ICON[t]} {t}</button>
                ))}
            </div>
            <div style={{ padding: '0 10px 6px' }}>
                <input value={name} onChange={e => setName(e.target.value)} placeholder="Zone name (auto if blank)" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', boxSizing: 'border-box' }} />
                <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes / ROE…" rows={2} style={{ width: '100%', marginBottom: 5, padding: '3px 6px', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'none', boxSizing: 'border-box' }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <ToggleSwitch on={permanent} onClick={() => setPermanent(p => !p)} />
                    <span style={{ color: '#555', fontSize: 7.5 }}>Flag as permanent</span>
                </div>
                <button onClick={commit} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: `${GEOZONE_COLOR[type]}22`, border: `1px solid ${GEOZONE_COLOR[type]}66`, borderRadius: 3, color: GEOZONE_COLOR[type], fontSize: 8 }}>✓ Commit {type} Zone</button>
            </div>
        </div>
    );
}

function GeoZonePanel({ zones, onAdd, onRemove, lastDrawnFeature }: { zones: GeoZone[]; onAdd: (z: Omit<GeoZone, 'id' | 'createdAt'>) => void; onRemove: (id: string) => void; lastDrawnFeature: GeoJSON.Feature | null }) {
    const [open, setOpen] = useState(true);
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
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: '#ff6600', border: '1px solid rgba(255,102,0,0.3)' }} className='min-w-35 max-w-35'>
                ⛶ Zones ({zones.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 290, maxHeight: 420, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Geofence Zones</div>
                    {zones.length === 0 && <div className="px-3 py-3 text-zinc-600 text-[7.5px]">No zones defined. Draw a shape then assign type below.</div>}
                    <div style={{ maxHeight: 160, overflowY: 'auto' }}>
                        {zones.map(z => (
                            <div key={z.id} className="flex items-center px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)', cursor: 'pointer' }}>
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
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Assign to Last Drawn Shape</div>
                        <div className="flex flex-wrap gap-1 mb-2">
                            {(Object.keys(GEOZONE_COLOR) as GeoZoneType[]).map(t => (
                                <button key={t} onClick={() => setType(t)} style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontSize: 6.5, color: GEOZONE_COLOR[t], background: type === t ? `${GEOZONE_COLOR[t]}18` : 'transparent', border: `1px solid ${type === t ? GEOZONE_COLOR[t] + '66' : 'rgba(255,255,255,0.07)'}` }}>{GEOZONE_ICON[t]} {t}</button>
                            ))}
                        </div>
                        <input value={name} onChange={e => setName(e.target.value)} placeholder="Zone name (auto if blank)" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes / ROE description…" rows={2} style={{ width: '100%', marginBottom: 6, padding: '3px 6px', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'none' }} />
                        <div className="flex items-center gap-2 mb-2">
                            <ToggleSwitch on={permanent} onClick={() => setPermanent(p => !p)} />
                            <span className="text-zinc-500 text-[7.5px]">Flag as permanent</span>
                        </div>
                        <button onClick={commit} disabled={!lastDrawnFeature} style={{ cursor: lastDrawnFeature ? 'pointer' : 'not-allowed', width: '100%', padding: '4px', background: lastDrawnFeature ? `${GEOZONE_COLOR[type]}18` : 'rgba(255,255,255,0.03)', border: `1px solid ${lastDrawnFeature ? GEOZONE_COLOR[type] + '55' : 'rgba(255,255,255,0.07)'}`, borderRadius: 3, color: lastDrawnFeature ? GEOZONE_COLOR[type] : '#444', fontSize: 8 }}>
                            {lastDrawnFeature ? `+ COMMIT ${type} ZONE` : 'DRAW A SHAPE FIRST'}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §34  RIGHT DETAIL SIDEBAR
// ══════════════════════════════════════════════════════════════════════════════

interface SidebarFeature { type: 'poi' | 'zone' | 'contact' | 'waypoint' | 'geozone' | 'drawn'; label: string; name: string; properties: Record<string, string>; lngLat?: { lat: number; lng: number }; }

function DetailSidebar({ feature, onClose }: { feature: SidebarFeature | null; onClose: () => void }) {
    if (!feature) return null;
    const p = feature.properties;
    const rows = Object.entries(p).filter(([k]) => !k.startsWith('_') && k !== 'color' && k !== 'icon');
    return (
        <div className="absolute right-0 top-0 bottom-0 z-40 pointer-events-auto" style={{ width: 280, background: 'rgba(4,10,8,0.97)', borderLeft: '1px solid rgba(34,255,136,0.18)', backdropFilter: 'blur(8px)', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '12px 14px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <div>
                    <div style={{ fontSize: 7, letterSpacing: '.2em', color: '#22ff88', textTransform: 'uppercase', marginBottom: 3 }}>{feature.label}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', lineHeight: 1.3 }}>{feature.name}</div>
                </div>
                <button onClick={onClose} style={{ cursor: 'pointer', color: '#555', background: 'none', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 3, padding: '2px 6px', fontSize: 11 }}>✕</button>
            </div>
            {feature.lngLat && (
                <div style={{ padding: '8px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(34,255,136,0.04)' }}>
                    <div style={{ fontSize: 7, letterSpacing: '.15em', color: '#22ff88', marginBottom: 2, textTransform: 'uppercase' }}>Position</div>
                    <div style={{ color: '#22ff88', fontSize: 9.5, fontWeight: 700 }}>{Math.abs(feature.lngLat.lat).toFixed(5)}°{feature.lngLat.lat >= 0 ? 'N' : 'S'} &nbsp;·&nbsp; {Math.abs(feature.lngLat.lng).toFixed(5)}°{feature.lngLat.lng >= 0 ? 'E' : 'W'}</div>
                    <div style={{ color: '#333', fontSize: 7.5, marginTop: 1 }}>WGS-84</div>
                </div>
            )}
            <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
                <div style={{ padding: '4px 14px 6px', fontSize: 7, letterSpacing: '.15em', color: '#444', textTransform: 'uppercase' }}>Properties</div>
                {rows.map(([k, v]) => v ? (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '4px 14px', borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                        <span style={{ fontSize: 7.5, color: '#555', textTransform: 'uppercase', letterSpacing: '.08em', flexShrink: 0, marginRight: 10 }}>{k.replace(/_/g, ' ')}</span>
                        <span style={{ fontSize: 8.5, color: '#bbb', textAlign: 'right', wordBreak: 'break-all' }}>{v}</span>
                    </div>
                ) : null)}
            </div>
            <div style={{ padding: '10px 14px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {feature.lngLat && (
                    <button onClick={() => navigator.clipboard.writeText(`${feature.lngLat!.lat.toFixed(6)},${feature.lngLat!.lng.toFixed(6)}`)} style={{ cursor: 'pointer', padding: '4px 8px', background: 'rgba(34,255,136,0.08)', border: '1px solid rgba(34,255,136,0.25)', borderRadius: 3, color: '#22ff88', fontSize: 8 }}>
                        📋 COPY COORDINATES
                    </button>
                )}
                <button onClick={onClose} style={{ cursor: 'pointer', padding: '4px 8px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 3, color: '#555', fontSize: 8 }}>Close Panel</button>
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §35  DROPPED PINS (HTML Marker with sharp SVG pin + name dialog)
// ══════════════════════════════════════════════════════════════════════════════

interface DroppedPin { id: string; lat: number; lng: number; label: string; time: string; }

/** Sharp SVG teardrop pin with label */
function pinHTML(label: string): string {
    return `<div style="display:flex;flex-direction:column;align-items:center;cursor:default;pointer-events:none;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.6))">
  <svg width="24" height="36" viewBox="0 0 24 36" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 0C5.373 0 0 5.373 0 12C0 20 12 36 12 36C12 36 24 20 24 12C24 5.373 18.627 0 12 0Z"
          fill="#ff44cc" stroke="rgba(255,255,255,0.85)" stroke-width="1.2"/>
    <circle cx="12" cy="11.5" r="4.5" fill="rgba(255,255,255,0.92)"/>
    <circle cx="12" cy="11.5" r="2" fill="#ff44cc"/>
  </svg>
  <div style="background:rgba(4,10,8,0.94);color:#ff44cc;font-family:'Courier New',monospace;font-size:8.5px;font-weight:700;padding:1px 6px;border:1px solid rgba(255,68,204,0.55);border-radius:2px;margin-top:2px;white-space:nowrap;letter-spacing:.06em;box-shadow:0 2px 8px rgba(0,0,0,0.5)">${label}</div>
</div>`;
}

function useDroppedPins(map: maplibregl.Map | null) {
    const [pins, setPins] = useState<DroppedPin[]>([]);
    const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());

    useEffect(() => {
        if (!map) return;
        pins.forEach(p => {
            if (markersRef.current.has(p.id)) return;
            const el = document.createElement('div');
            el.innerHTML = pinHTML(p.label);
            const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map);
            el.style.pointerEvents = 'auto';
            el.addEventListener('click', ev => { ev.stopPropagation(); navigator.clipboard.writeText(`${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`); });
            markersRef.current.set(p.id, marker);
        });
        const currentIds = new Set(pins.map(p => p.id));
        markersRef.current.forEach((marker, id) => { if (!currentIds.has(id)) { marker.remove(); markersRef.current.delete(id); } });
    }, [map, pins]);

    useEffect(() => { return () => { markersRef.current.forEach(m => m.remove()); markersRef.current.clear(); }; }, [map]);

    const addPin = useCallback((lat: number, lng: number, label?: string) => {
        setPins(prev => {
            const lbl = label || `P${prev.length + 1}`;
            return [...prev, { id: crypto.randomUUID(), lat, lng, label: lbl, time: new Date().toISOString().slice(11, 16) }];
        });
    }, []);

    const clearPins = useCallback(() => { markersRef.current.forEach(m => m.remove()); markersRef.current.clear(); setPins([]); }, []);
    return { pins, addPin, clearPins };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §36  PIN NAME DIALOG  (appears on drop to name the pin)
// ══════════════════════════════════════════════════════════════════════════════

interface PendingDrop { lat: number; lng: number; screenX: number; screenY: number; }

function PinNameDialog({ pending, onConfirm, onCancel }: { pending: PendingDrop; onConfirm: (label: string) => void; onCancel: () => void }) {
    const [name, setName] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => { setTimeout(() => inputRef.current?.focus(), 50); }, []);

    const confirm = () => { onConfirm(name.trim() || `P-${Date.now().toString(36).slice(-3).toUpperCase()}`); setName(''); };
    const handleKey = (e: React.KeyboardEvent) => { if (e.key === 'Enter') confirm(); if (e.key === 'Escape') onCancel(); };

    // Position dialog near drop point, but keep inside viewport
    const x = Math.min(pending.screenX + 12, window.innerWidth - 230);
    const y = Math.min(pending.screenY - 20, window.innerHeight - 160);

    return (
        <div style={{ position: 'absolute', left: x, top: y, zIndex: 70, ...HUDBOX, width: 218, border: '1px solid rgba(255,68,204,0.55)', boxShadow: '0 0 0 1px rgba(0,0,0,0.9), 0 8px 32px rgba(0,0,0,0.9), 0 0 20px rgba(255,68,204,0.15)' }}>
            <div style={{ padding: '7px 10px 5px', borderBottom: '1px solid rgba(255,68,204,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <svg width="14" height="20" viewBox="0 0 24 36" xmlns="http://www.w3.org/2000/svg"><path d="M12 0C5.373 0 0 5.373 0 12C0 20 12 36 12 36C12 36 24 20 24 12C24 5.373 18.627 0 12 0Z" fill="#ff44cc" stroke="rgba(255,255,255,0.7)" strokeWidth="1.5" /><circle cx="12" cy="11.5" r="4.5" fill="rgba(255,255,255,0.85)" /></svg>
                    <span style={{ fontSize: 7, letterSpacing: '.18em', color: '#ff44cc', textTransform: 'uppercase' }}>Name Pin</span>
                </div>
                <button onClick={onCancel} style={{ cursor: 'pointer', background: 'none', border: 'none', color: '#555', fontSize: 10 }}>✕</button>
            </div>
            <div style={{ padding: '8px 10px' }}>
                <div style={{ fontSize: 7, color: '#444', marginBottom: 5, letterSpacing: '.06em' }}>
                    {Math.abs(pending.lat).toFixed(4)}°{pending.lat >= 0 ? 'N' : 'S'} · {Math.abs(pending.lng).toFixed(4)}°{pending.lng >= 0 ? 'E' : 'W'}
                </div>
                <input ref={inputRef} value={name} onChange={e => setName(e.target.value)} onKeyDown={handleKey}
                    placeholder="Enter pin label (or press ↵)"
                    style={{ width: '100%', padding: '4px 7px', fontSize: 9, background: 'rgba(255,68,204,0.06)', border: '1px solid rgba(255,68,204,0.35)', borderRadius: 2, color: '#fff', outline: 'none', boxSizing: 'border-box', marginBottom: 6 }} />
                <div style={{ display: 'flex', gap: 4 }}>
                    <button onClick={confirm} style={{ flex: 1, cursor: 'pointer', padding: '4px', background: 'rgba(255,68,204,0.16)', border: '1px solid rgba(255,68,204,0.55)', borderRadius: 2, color: '#ff44cc', fontSize: 8, fontWeight: 700 }}>
                        ✓ DROP PIN
                    </button>
                    <button onClick={onCancel} style={{ cursor: 'pointer', padding: '4px 8px', background: 'transparent', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 2, color: '#555', fontSize: 8 }}>
                        ✕
                    </button>
                </div>
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §37  MILITARY FEATURES
// ══════════════════════════════════════════════════════════════════════════════

function useThreatVectors(map: maplibregl.Map | null, contacts: Contact[], enabled: boolean) {
    const srcReady = useRef(false); const SRC = 'src-threat-vectors';
    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (!srcReady.current) {
                map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
                map.addLayer({ id: 'lyr-threat-vec-line', type: 'line', source: SRC, paint: { 'line-color': '#ff2244', 'line-width': 1.2, 'line-opacity': 0.75, 'line-dasharray': [8, 4] } });
                map.addLayer({ id: 'lyr-threat-vec-tip', type: 'circle', source: SRC, filter: ['==', '$type', 'Point'], paint: { 'circle-color': '#ff2244', 'circle-radius': 3, 'circle-opacity': 0.8 } });
                srcReady.current = true;
            }
            const vis = enabled ? 'visible' : 'none';
            ['lyr-threat-vec-line', 'lyr-threat-vec-tip'].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis); });
            if (!enabled) { (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: [] }); return; }
            const hostile = contacts.filter(c => c.type === 'HOSTILE' && c.heading != null && c.speed != null);
            const features: GeoJSON.Feature[] = [];
            hostile.forEach(c => {
                const end = destPt([c.lng, c.lat], c.heading!, (c.speed ?? 0) * 1.852 * 2);
                features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[c.lng, c.lat], end] }, properties: { name: c.name } });
                features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: end }, properties: { name: c.name } });
            });
            (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, contacts, enabled]);
}

function useASWGrid(map: maplibregl.Map | null, enabled: boolean, center: [number, number]) {
    const srcReady = useRef(false); const SRC = 'src-asw-grid';
    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (!srcReady.current) {
                map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
                map.addLayer({ id: 'lyr-asw-grid-line', type: 'line', source: SRC, paint: { 'line-color': '#00c8ff', 'line-width': 0.6, 'line-opacity': 0.35, 'line-dasharray': [3, 3] } });
                map.addLayer({ id: 'lyr-asw-label', type: 'symbol', source: SRC, filter: ['==', ['get', 'type'], 'label'], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 7.5, 'text-anchor': 'center' }, paint: { 'text-color': '#00c8ff', 'text-opacity': 0.55, 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
                srcReady.current = true;
            }
            const vis = enabled ? 'visible' : 'none';
            ['lyr-asw-grid-line', 'lyr-asw-label'].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis); });
            if (!enabled) return;
            const [cLng, cLat] = center; const gridSize = 2.5;
            const features: GeoJSON.Feature[] = [];
            const labels = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'JULIET', 'KILO', 'LIMA', 'MIKE', 'NOVEMBER', 'OSCAR', 'PAPA'];
            let li = 0;
            for (let row = -2; row < 2; row++) for (let col = -2; col < 2; col++) {
                const x1 = cLng + col * gridSize, x2 = cLng + (col + 1) * gridSize, y1 = cLat + row * gridSize, y2 = cLat + (row + 1) * gridSize;
                features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]] }, properties: { type: 'sector', name: labels[li] } });
                features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [(x1 + x2) / 2, (y1 + y2) / 2] }, properties: { type: 'label', name: `ASW-${labels[li]}` } });
                li++;
            }
            (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, enabled, center]);
}

function useContactTrails(map: maplibregl.Map | null, contacts: Contact[], enabled: boolean) {
    const srcReady = useRef(false); const SRC = 'src-contact-trails';
    useEffect(() => {
        if (!map) return;
        const sync = () => {
            if (!map.isStyleLoaded()) return;
            if (!srcReady.current) {
                map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
                map.addLayer({ id: 'lyr-trail-line', type: 'line', source: SRC, paint: { 'line-color': ['match', ['get', 'type'], 'FRIEND', '#00aaff', 'NEUTRAL', '#22ff88', 'UNKNOWN', '#ffd700', 'HOSTILE', '#ff2244', '#888'], 'line-width': 1.0, 'line-opacity': 0.45, 'line-dasharray': [2, 2] } });
                srcReady.current = true;
            }
            const vis = enabled ? 'visible' : 'none';
            if (map.getLayer('lyr-trail-line')) map.setLayoutProperty('lyr-trail-line', 'visibility', vis);
            if (!enabled) { (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: [] }); return; }
            const features: GeoJSON.Feature[] = contacts.filter(c => c.heading != null).map(c => {
                const trail: [number, number][] = [[c.lng, c.lat]];
                const rec = (c.heading! + 180) % 360;
                for (let i = 1; i <= 5; i++) trail.push(destPt([c.lng, c.lat], rec, i * 12));
                return { type: 'Feature' as const, geometry: { type: 'LineString', coordinates: trail }, properties: { type: c.type, name: c.name } };
            });
            (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, contacts, enabled]);
}

function MilFeaturesPanel({ contacts, mapCenter, options, onToggle }: { contacts: Contact[]; mapCenter: [number, number]; options: Record<string, boolean>; onToggle: (k: string) => void }) {
    const [open, setOpen] = useState(true);
    const anyActive = Object.values(options).some(Boolean);
    const OPTS = [
        { id: 'threatVectors', label: 'Threat Vectors', color: '#ff2244', desc: '2hr projected path for HOSTILE contacts' },
        { id: 'aswGrid', label: 'ASW Patrol Grid', color: '#00c8ff', desc: 'Anti-submarine warfare sector overlay' },
        { id: 'contactTrails', label: 'Contact Trails', color: '#ffd700', desc: 'Motion history trails for tracked contacts' },
        { id: 'emconZones', label: 'EMCON Highlights', color: '#ff44cc', desc: 'Highlight emission control zones' },
        { id: 'adizBorder', label: 'ADIZ Boundary', color: '#ff9933', desc: 'Air Defense Identification Zone overlay' },
    ];
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, letterSpacing: '', color: anyActive ? '#ff2244' : '#444', border: `1px solid ${anyActive ? 'rgba(255,34,68,0.45)' : 'rgba(255,255,255,0.1)'}` }} className='min-w-35 max-w-35'>
                ⚔ Military {anyActive && <span style={{ color: '#ff2244', fontSize: 7, marginLeft: 2 }}>●</span>} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 265 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Military Features</div>
                    {OPTS.map(o => (
                        <div key={o.id} className="flex items-start gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <ToggleSwitch on={options[o.id] ?? false} onClick={() => onToggle(o.id)} />
                            <div className="flex-1">
                                <div style={{ color: options[o.id] ? o.color : '#666', fontSize: 8.5, fontWeight: 700 }}>{o.label}</div>
                                <div style={{ color: '#444', fontSize: 7 }}>{o.desc}</div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §38  MAP STYLES
// ══════════════════════════════════════════════════════════════════════════════

interface TacticalMaritimeMapStyles { name: string; style: string; label?: string; }
const STYLES: TacticalMaritimeMapStyles[] = [
    { name: 'darkmatter', style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json', label: 'Dark Matter' },
    { name: 'satellite', style: 'https://api.maptiler.com/maps/hybrid-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Satellite' },
    { name: 'streets', style: 'https://api.maptiler.com/maps/streets-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Streets' },
    { name: 'topo', style: 'https://api.maptiler.com/maps/topo-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Topographic' },
    { name: 'outdoor', style: 'https://api.maptiler.com/maps/outdoor-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Outdoor' },
    { name: 'backdrop', style: 'https://api.maptiler.com/maps/backdrop-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Backdrop' },
    { name: 'dataviz', style: 'https://api.maptiler.com/maps/dataviz-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Visual' },
    { name: 'hillside', style: 'https://api.maptiler.com/maps/landscape-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Hill' },
];

// ══════════════════════════════════════════════════════════════════════════════
//  §40  VESSEL TRACKING – TYPES & CONSTANTS
// ══════════════════════════════════════════════════════════════════════════════

type VesselSource = 'AIS' | 'RADAR' | 'FUSED';
type VesselCategory = 'CARGO' | 'TANKER' | 'FISHING' | 'MILITARY' | 'PLEASURE' | 'PASSENGER' | 'TUG' | 'UNKNOWN';

interface VesselHistoryPoint { lng: number; lat: number; ts: number; hdg?: number; spd?: number; }

interface TrackedVessel {
    id: string;
    source: VesselSource;
    category: VesselCategory;
    lat: number; lng: number;
    heading: number;           // degrees true
    speed: number;             // knots SOG
    course?: number;
    name: string;
    mmsi?: string; imo?: string; callSign?: string;
    shipType?: string; navStatus?: string;
    destination?: string; eta?: string;
    // Radar-specific
    radarStation?: string; radarBearing?: number; radarRange?: number;
    // Derived / analysis
    riskScore: number;         // 0–100
    anomalies: string[];
    detectedBehavior?: string; // loiter | zigzag | circle | drift | parallel | rendezvous
    history: VesselHistoryPoint[];   // ring-buffer, max HIST_LEN
    predictedPath: [number, number][];  // 8-step, 40 min ahead
    lastUpdate: number;
}

const HIST_LEN = 300;   // Full history from start (~5 min at 1Hz)
const STALE_MS = 5 * 60_000;
const PRED_STEPS = 12;   // Extended to ~10nm prediction
const PRED_MINS = 60;    // 60 minutes ahead (~10nm at 10kts)

/** Predict forward path from current position, heading, speed */
function predictVesselPath(lng: number, lat: number, hdg: number, kts: number): [number, number][] {
    const path: [number, number][] = [[lng, lat]];
    const stepKm = (kts * 1.852 / 60) * (PRED_MINS / PRED_STEPS);
    for (let i = 1; i <= PRED_STEPS; i++) {
        const prev = path[i - 1];
        path.push(destPt([prev[0], prev[1]], hdg, stepKm));
    }
    return path;
}

function shipTypeToCategory(typeCode?: number | string): VesselCategory {
    const n = typeof typeCode === 'string' ? parseInt(typeCode) : (typeCode ?? 0);
    if (n >= 70 && n < 80) return 'CARGO';
    if (n >= 80 && n < 90) return 'TANKER';
    if (n >= 30 && n < 40) return 'FISHING';
    if (n === 35 || n === 36 || n === 37) return 'MILITARY';
    if (n >= 60 && n < 70) return 'PASSENGER';
    if (n >= 20 && n < 30 || n === 37) return 'PLEASURE';
    if (n === 52) return 'TUG';
    return 'UNKNOWN';
}

const VESSEL_CATEGORY_COLOR: Record<VesselCategory | 'FUSED' | 'dark', string> = {
    CARGO: '#1A8FCC', TANKER: '#FF6633', FISHING: '#22CC66',
    MILITARY: '#FF2244', PLEASURE: '#AAAAAA', PASSENGER: '#CC44FF',
    TUG: '#FFAA00', UNKNOWN: '#888888', FUSED: '#22FF88', dark: '#FFAA00',
};

// ══════════════════════════════════════════════════════════════════════════════
//  §41  VESSEL ICON REGISTRY  (canvas-drawn, registered once per map)
// ══════════════════════════════════════════════════════════════════════════════


function registerVesselIcons(map: maplibregl.Map): void {
    // Generic arrow-head ship icon (pointing North = 0°, MapLibre rotates it)
    const drawArrow = (col: string, sz = 26, isMilitary = false) => {
        const c = document.createElement('canvas');
        c.width = sz; c.height = sz;
        const ctx = c.getContext('2d')!;
        const cx = sz / 2, cy = sz / 2, r = sz * 0.40;
        ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 5;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);                    // bow (tip, forward)
        ctx.lineTo(cx - r * 0.50, cy + r * 0.75); // port stern
        ctx.lineTo(cx, cy + r * 0.38);             // stern notch
        ctx.lineTo(cx + r * 0.50, cy + r * 0.75); // stbd stern
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 1.2; ctx.stroke();
        if (isMilitary) {
            // Extra cross mark for military
            ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 0.9;
            ctx.beginPath(); ctx.moveTo(cx - r * 0.28, cy); ctx.lineTo(cx + r * 0.28, cy); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.28); ctx.lineTo(cx, cy + r * 0.28); ctx.stroke();
        }
        return c;
    };

    const registerIcon = (name: string, sz: number, drawFn: (ctx: CanvasRenderingContext2D, sz: number) => void) => {
        if (map.hasImage(name)) return;
        const c = document.createElement('canvas'); c.width = sz; c.height = sz;
        const ctx = c.getContext('2d')!; drawFn(ctx, sz);
        const d = ctx.getImageData(0, 0, sz, sz);
        // FIX: Convert Uint8ClampedArray to Uint8Array
        map.addImage(name, { width: sz, height: sz, data: new Uint8Array(d.data.buffer) });
    };

    // AIS vessel icons per category
    const catEntries: [VesselCategory, string, boolean][] = [
        ['CARGO', VESSEL_CATEGORY_COLOR.CARGO, false],
        ['TANKER', VESSEL_CATEGORY_COLOR.TANKER, false],
        ['FISHING', VESSEL_CATEGORY_COLOR.FISHING, false],
        ['MILITARY', VESSEL_CATEGORY_COLOR.MILITARY, true],
        ['PLEASURE', VESSEL_CATEGORY_COLOR.PLEASURE, false],
        ['PASSENGER', VESSEL_CATEGORY_COLOR.PASSENGER, false],
        ['TUG', VESSEL_CATEGORY_COLOR.TUG, false],
        ['UNKNOWN', VESSEL_CATEGORY_COLOR.UNKNOWN, false],
    ];
    catEntries.forEach(([cat, col, isMil]) => {
        const name = `vessel-${cat.toLowerCase()}`;
        if (map.hasImage(name)) return;
        const c = drawArrow(col, 26, isMil);
        const d = c.getContext('2d')!.getImageData(0, 0, 26, 26);
        // FIX: Convert to Uint8Array
        map.addImage(name, { width: 26, height: 26, data: new Uint8Array(d.data.buffer) });
    });

    // Fused (AIS+Radar confirmed) – green glow variant
    if (!map.hasImage('vessel-fused')) {
        const c = drawArrow(VESSEL_CATEGORY_COLOR.FUSED, 26);
        const d = c.getContext('2d')!.getImageData(0, 0, 26, 26);
        // FIX: Convert to Uint8Array
        map.addImage('vessel-fused', { width: 26, height: 26, data: new Uint8Array(d.data.buffer) });
    }

    // Dark vessel – amber radar-ring icon (no heading – unknown)
    registerIcon('vessel-dark', 30, (ctx, sz) => {
        const cx = sz / 2, cy = sz / 2;
        // Outer dashed ring
        ctx.setLineDash([5, 3]); ctx.strokeStyle = '#FFAA00'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(cx, cy, sz * 0.44, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        // Middle ring
        ctx.strokeStyle = '#FFAA0077'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.arc(cx, cy, sz * 0.28, 0, Math.PI * 2); ctx.stroke();
        // Center fill
        ctx.fillStyle = '#FFAA0044';
        ctx.beginPath(); ctx.arc(cx, cy, sz * 0.28, 0, Math.PI * 2); ctx.fill();
        // Crosshair
        ctx.strokeStyle = '#FFAA00'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(cx - sz * 0.18, cy); ctx.lineTo(cx + sz * 0.18, cy); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, cy - sz * 0.18); ctx.lineTo(cx, cy + sz * 0.18); ctx.stroke();
        // Center dot
        ctx.fillStyle = '#FFAA00';
        ctx.beginPath(); ctx.arc(cx, cy, sz * 0.07, 0, Math.PI * 2); ctx.fill();
    });
}

// ══════════════════════════════════════════════════════════════════════════════
//  §42  SIMULATED COASTAL RADAR ENGINE  (v16: 100 vessels, water-only, patterns)
// ══════════════════════════════════════════════════════════════════════════════

// ── Cross-movement state tracking for IMBL crossing simulation ─────────────────
interface CrossMovementState {
  active: boolean;
  crossedVessels: string[]; // IDs of vessels that have crossed IMBL
  crossingTimestamps: Map<string, number>; // When each vessel crossed
}

const INITIAL_CROSS_STATE: CrossMovementState = {
  active: false,
  crossedVessels: [],
  crossingTimestamps: new Map(),
};

type MovementPattern = 'straight' | 'loiter' | 'zigzag' | 'circle' | 'drift' | 'parallel' | 'converge';

interface RadarSeedVessel {
    id: string; name: string; lng: number; lat: number;
    heading: number; speed: number; category: VesselCategory;
    hasAIS: boolean; mmsi?: string; imo?: string; callSign?: string;
    navStatus?: string; destination?: string;
    pattern?: MovementPattern;
    zigPhase?: number;        // zigzag: ticks until next turn
    circleRate?: number;      // circle: deg/tick turn rate
    pairId?: string;          // parallel/converge pair partner ID
    convergeTargetId?: string;
}

// ── Water zone bounding boxes [minLng, minLat, maxLng, maxLat] ───────────────
// Carefully placed to keep vessels OFF Indian mainland & landmasses
const WATER_ZONES: [number, number, number, number][] = [
    [55, 5, 67, 27],   // Arabian Sea (far west / deep)
    [55, -12, 105, 5],  // Southern Indian Ocean
    [67, 5, 73, 10],   // Near Lakshadweep / Maldives corridor
    [72, 5, 78, 8.5], // Sri Lanka west / Palk Strait south
    [80, 5, 97, 22],   // Bay of Bengal (full)
    [93, 6, 101, 16],   // Andaman Sea
    [98, 0, 106, 10],   // Malacca / Strait of Malacca approach
    [45, 8, 56, 18],   // Gulf of Aden / Red Sea approach
    [87.5, 20.5, 92.0, 22.5], // Sundarbans / Bay of Bengal near IMBL (open sea only)
];

// ── IMBL (India-Maritime Boundary Line) approximate longitude near Sundarbans ─
// The IMBL near Sundarbans runs roughly along 89.15°E longitude in this lat band
const IMBL_LNG_SUNDARBAN = 89.15;

// Sundarbans special vessel IDs
const SUNDARBAN_INDIA_IDS = ['SB_IN01','SB_IN02','SB_IN03','SB_IN04','SB_IN05','SB_IN06','SB_IN07','SB_IN08','SB_IN09','SB_IN10'];
const SUNDARBAN_BD_IDS    = ['SB_BD01','SB_BD02','SB_BD03','SB_BD04','SB_BD05','SB_BD06','SB_BD07','SB_BD08','SB_BD09','SB_BD10'];
// 4 BD vessels designated for cross-movement (will cross IMBL when triggered)
const CROSS_VESSEL_IDS    = ['SB_BD01','SB_BD02','SB_BD03','SB_BD04'];

/** True if [lng,lat] falls inside at least one WATER_ZONE */
function isInWater(lng: number, lat: number): boolean {
    return WATER_ZONES.some(([x0, y0, x1, y1]) =>
        lng >= x0 && lng <= x1 && lat >= y0 && lat <= y1
    );
}

/** Snap a point to the nearest water-safe position by bouncing bearing */
function safeDestPt(
    origLng: number, origLat: number,
    heading: number, distKm2: number
): { lng: number; lat: number; heading: number } {
    let [lng, lat] = destPt([origLng, origLat], heading, distKm2);
    if (isInWater(lng, lat)) return { lng, lat, heading };
    // Try reflected headings until one works
    for (const delta of [180, 90, 270, 45, 135, 225, 315]) {
        const newHdg = (heading + delta + 360) % 360;
        const [ln2, la2] = destPt([origLng, origLat], newHdg, distKm2);
        if (isInWater(ln2, la2)) return { lng: ln2, lat: la2, heading: newHdg };
    }
    // Stay in place, rotate 180
    return { lng: origLng, lat: origLat, heading: (heading + 180) % 360 };
}

// ── Programmatic seed: 100 vessels spread across Indian waters ───────────────
function buildSeedVessels(): RadarSeedVessel[] {
    const seeds: RadarSeedVessel[] = [
        // ─ NAMED NAMED vessels (from v15, water-corrected) ──────────────────
        { id: 'V01', name: 'MV CHENNAI EXPRESS', lng: 85.50, lat: 16.20, heading: 185, speed: 12.4, category: 'CARGO', hasAIS: true, mmsi: '419001001', imo: '9234501', callSign: 'VWCA', destination: 'INCHENNAI' },
        { id: 'V02', name: 'MT GUJARAT STAR', lng: 84.80, lat: 15.10, heading: 220, speed: 10.1, category: 'TANKER', hasAIS: true, mmsi: '419001002', imo: '9234502', callSign: 'VTGS', destination: 'INHAL' },
        { id: 'V03', name: 'FV ANDHRA FISHERIES-7', lng: 83.90, lat: 17.50, heading: 90, speed: 4.8, category: 'FISHING', hasAIS: true, mmsi: '419001003', destination: 'VIZAG' },
        { id: 'V04', name: 'INS VIKRANT', lng: 86.10, lat: 14.80, heading: 135, speed: 18.0, category: 'MILITARY', hasAIS: true, mmsi: '419000001', callSign: 'INS-VKT' },
        { id: 'V05', name: 'MV COROMANDEL SPIRIT', lng: 82.30, lat: 13.60, heading: 340, speed: 8.2, category: 'CARGO', hasAIS: true, mmsi: '419001005', imo: '9234505', destination: 'INVIS' },
        { id: 'V06', name: 'MV BAY HORIZON', lng: 88.20, lat: 12.40, heading: 270, speed: 13.5, category: 'CARGO', hasAIS: true, mmsi: '636018721', imo: '9187234', callSign: '3EXZ7', destination: 'INCCU' },
        { id: 'V07', name: 'MT MUMBAI ENERGY', lng: 67.20, lat: 19.80, heading: 275, speed: 14.2, category: 'TANKER', hasAIS: true, mmsi: '419002001', imo: '9345601', callSign: 'VTME', destination: 'AEMOH' },
        { id: 'V08', name: 'MV LAKSHADWEEP QUEEN', lng: 70.10, lat: 9.50, heading: 200, speed: 11.0, category: 'PASSENGER', hasAIS: true, mmsi: '419002002', destination: 'INKOK' },
        { id: 'V09', name: 'FV KERALA PRIDE-3', lng: 68.80, lat: 9.20, heading: 110, speed: 3.9, category: 'FISHING', hasAIS: true, mmsi: '419002003' },
        { id: 'V10', name: 'ICGS SAMUDRA PAHEREDAR', lng: 67.50, lat: 15.30, heading: 60, speed: 22.0, category: 'MILITARY', hasAIS: true, mmsi: '419000002', callSign: 'ICG-SP' },
        { id: 'V11', name: 'MT PEARL HORIZON', lng: 63.40, lat: 14.20, heading: 50, speed: 13.0, category: 'TANKER', hasAIS: true, mmsi: '477123456', imo: '9123456', callSign: 'VRPH5', destination: 'INMBR' },
        { id: 'V12', name: 'MV KOCHI TRADER', lng: 67.90, lat: 7.10, heading: 315, speed: 9.0, category: 'CARGO', hasAIS: true, mmsi: '419002005', destination: 'COCHIN' },
        { id: 'V13', name: 'TSV OCEAN RANGER', lng: 65.60, lat: 17.50, heading: 10, speed: 7.5, category: 'TUG', hasAIS: true, mmsi: '419002007' },
        // ─ DARK VESSELS (no AIS) ────────────────────────────────────────────
        { id: 'DK01', name: 'UNKNOWN-RADAR-7843', lng: 84.20, lat: 18.10, heading: 165, speed: 7.3, category: 'UNKNOWN', hasAIS: false },
        { id: 'DK02', name: 'UNKNOWN-RADAR-4421', lng: 82.70, lat: 12.90, heading: 45, speed: 11.2, category: 'UNKNOWN', hasAIS: false },
        { id: 'DK03', name: 'UNKNOWN-RADAR-6612', lng: 65.80, lat: 18.50, heading: 250, speed: 6.0, category: 'UNKNOWN', hasAIS: false },
        { id: 'DK04', name: 'UNKNOWN-RADAR-3390', lng: 69.20, lat: 8.80, heading: 355, speed: 8.8, category: 'UNKNOWN', hasAIS: false },
        { id: 'DK05', name: 'UNKNOWN-RADAR-8847', lng: 93.80, lat: 11.20, heading: 100, speed: 15.2, category: 'UNKNOWN', hasAIS: false },
        // ─ LOITERING vessels ────────────────────────────────────────────────
        { id: 'LT01', name: 'FV LOITER-ALPHA', lng: 67.50, lat: 12.50, heading: 30, speed: 1.8, category: 'FISHING', hasAIS: true, mmsi: '419003001', pattern: 'loiter' },
        { id: 'LT02', name: 'MV LOITER-BETA', lng: 86.50, lat: 18.50, heading: 90, speed: 1.5, category: 'CARGO', hasAIS: true, mmsi: '419003002', pattern: 'loiter' },
        { id: 'LT03', name: 'FV LOITER-GAMMA', lng: 93.50, lat: 13.50, heading: 180, speed: 1.2, category: 'FISHING', hasAIS: true, mmsi: '419003003', pattern: 'loiter' },
        // ─ ZIG-ZAG vessels ──────────────────────────────────────────────────
        { id: 'ZZ01', name: 'MV ZIGZAG-ONE', lng: 63.00, lat: 16.00, heading: 45, speed: 9.0, category: 'CARGO', hasAIS: true, mmsi: '419004001', pattern: 'zigzag', zigPhase: 0 },
        { id: 'ZZ02', name: 'MT ZIGZAG-TWO', lng: 81.00, lat: 10.00, heading: 315, speed: 8.5, category: 'TANKER', hasAIS: true, mmsi: '419004002', pattern: 'zigzag', zigPhase: 15 },
        // ─ CIRCLE vessels ───────────────────────────────────────────────────
        { id: 'CR01', name: 'ICGS CIRCLE-PATROL', lng: 70.00, lat: 20.00, heading: 0, speed: 12.0, category: 'MILITARY', hasAIS: true, mmsi: '419005001', pattern: 'circle', circleRate: 4 },
        { id: 'CR02', name: 'MV CIRCLE-SURVEY', lng: 90.00, lat: 14.00, heading: 90, speed: 7.0, category: 'CARGO', hasAIS: true, mmsi: '419005002', pattern: 'circle', circleRate: -3 },
        // ─ DRIFTING vessels ─────────────────────────────────────────────────
        { id: 'DR01', name: 'MV ADRIFT-HELENA', lng: 62.00, lat: 9.50, heading: 200, speed: 0.8, category: 'CARGO', hasAIS: true, mmsi: '419006001', pattern: 'drift' },
        { id: 'DR02', name: 'FV DRIFT-SEVEN', lng: 95.00, lat: 10.50, heading: 140, speed: 0.6, category: 'FISHING', hasAIS: true, mmsi: '419006002', pattern: 'drift' },
        { id: 'DR03', name: 'MV DRIFT-NIKO', lng: 75.00, lat: 6.00, heading: 260, speed: 0.9, category: 'CARGO', hasAIS: true, mmsi: '419006003', pattern: 'drift' },
        // ─ PARALLEL pair A ──────────────────────────────────────────────────
        { id: 'PA01', name: 'MT CONVOY-ALPHA-1', lng: 66.00, lat: 22.00, heading: 100, speed: 11.0, category: 'TANKER', hasAIS: true, mmsi: '419007001', pattern: 'parallel', pairId: 'PA02' },
        { id: 'PA02', name: 'MT CONVOY-ALPHA-2', lng: 66.00, lat: 21.80, heading: 100, speed: 11.0, category: 'TANKER', hasAIS: true, mmsi: '419007002', pattern: 'parallel', pairId: 'PA01' },
        // ─ PARALLEL pair B ──────────────────────────────────────────────────
        { id: 'PB01', name: 'MV CONVOY-BRAVO-1', lng: 85.00, lat: 20.00, heading: 220, speed: 10.5, category: 'CARGO', hasAIS: true, mmsi: '419007003', pattern: 'parallel', pairId: 'PB02' },
        { id: 'PB02', name: 'MV CONVOY-BRAVO-2', lng: 85.20, lat: 20.00, heading: 220, speed: 10.5, category: 'CARGO', hasAIS: true, mmsi: '419007004', pattern: 'parallel', pairId: 'PB01' },
        // ─ CONVERGE (meeting) pair ──────────────────────────────────────────
        { id: 'CV01', name: 'MT RENDEZVOUS-NORTH', lng: 75.00, lat: 18.00, heading: 180, speed: 10.0, category: 'TANKER', hasAIS: true, mmsi: '419008001', pattern: 'converge', convergeTargetId: 'CV02' },
        { id: 'CV02', name: 'MT RENDEZVOUS-SOUTH', lng: 75.00, lat: 13.00, heading: 0, speed: 10.0, category: 'TANKER', hasAIS: true, mmsi: '419008002', pattern: 'converge', convergeTargetId: 'CV01' },
        // ─ CONVERGE trio ────────────────────────────────────────────────────
        { id: 'CV03', name: 'MV MEETING-ONE', lng: 87.00, lat: 20.00, heading: 215, speed: 9.0, category: 'CARGO', hasAIS: true, mmsi: '419008003', pattern: 'converge', convergeTargetId: 'CV05' },
        { id: 'CV04', name: 'MV MEETING-TWO', lng: 91.00, lat: 20.00, heading: 240, speed: 9.0, category: 'CARGO', hasAIS: true, mmsi: '419008004', pattern: 'converge', convergeTargetId: 'CV05' },
        { id: 'CV05', name: 'MV MEETING-THREE', lng: 89.00, lat: 15.00, heading: 10, speed: 9.0, category: 'CARGO', hasAIS: true, mmsi: '419008005', pattern: 'converge', convergeTargetId: 'CV03' },
    ];

    // ─ SUNDARBANS – 10 Indian fishing vessels (west of IMBL ~89.15°E) ───────
    seeds.push(
        { id: 'SB_IN01', name: 'FV SUNDERBAN-IND-01', lng: 88.40, lat: 21.20, heading: 110, speed: 3.5, category: 'FISHING', hasAIS: true, mmsi: '419090001', pattern: 'loiter' },
        { id: 'SB_IN02', name: 'FV SUNDERBAN-IND-02', lng: 88.60, lat: 21.50, heading: 80,  speed: 4.1, category: 'FISHING', hasAIS: true, mmsi: '419090002', pattern: 'loiter' },
        { id: 'SB_IN03', name: 'FV SUNDERBAN-IND-03', lng: 88.20, lat: 21.80, heading: 195, speed: 3.2, category: 'FISHING', hasAIS: true, mmsi: '419090003', pattern: 'straight' },
        { id: 'SB_IN04', name: 'FV SUNDERBAN-IND-04', lng: 88.80, lat: 21.35, heading: 45,  speed: 3.8, category: 'FISHING', hasAIS: true, mmsi: '419090004', pattern: 'loiter' },
        { id: 'SB_IN05', name: 'FV SUNDERBAN-IND-05', lng: 88.50, lat: 21.60, heading: 270, speed: 4.5, category: 'FISHING', hasAIS: true, mmsi: '419090005', pattern: 'straight' },
        { id: 'SB_IN06', name: 'FV SUNDERBAN-IND-06', lng: 88.30, lat: 21.00, heading: 160, speed: 3.0, category: 'FISHING', hasAIS: true, mmsi: '419090006', pattern: 'loiter' },
        { id: 'SB_IN07', name: 'FV SUNDERBAN-IND-07', lng: 88.70, lat: 21.70, heading: 310, speed: 4.8, category: 'FISHING', hasAIS: true, mmsi: '419090007', pattern: 'straight' },
        { id: 'SB_IN08', name: 'FV SUNDERBAN-IND-08', lng: 88.90, lat: 21.15, heading: 220, speed: 3.6, category: 'FISHING', hasAIS: true, mmsi: '419090008', pattern: 'loiter' },
        { id: 'SB_IN09', name: 'FV SUNDERBAN-IND-09', lng: 88.45, lat: 21.90, heading: 90,  speed: 2.9, category: 'FISHING', hasAIS: true, mmsi: '419090009', pattern: 'zigzag' },
        { id: 'SB_IN10', name: 'FV SUNDERBAN-IND-10', lng: 88.75, lat: 22.00, heading: 140, speed: 4.2, category: 'FISHING', hasAIS: true, mmsi: '419090010', pattern: 'straight' },
    );
    // ─ SUNDARBANS – 10 Bangladeshi fishing vessels (east of IMBL ~89.15°E) ──
    seeds.push(
        { id: 'SB_BD01', name: 'FV SUNDERBAN-BGD-01', lng: 89.40, lat: 21.30, heading: 260, speed: 3.9, category: 'FISHING', hasAIS: true, mmsi: '470010001', pattern: 'straight' },
        { id: 'SB_BD02', name: 'FV SUNDERBAN-BGD-02', lng: 89.60, lat: 21.60, heading: 255, speed: 4.2, category: 'FISHING', hasAIS: true, mmsi: '470010002', pattern: 'straight' },
        { id: 'SB_BD03', name: 'FV SUNDERBAN-BGD-03', lng: 89.80, lat: 21.10, heading: 270, speed: 3.5, category: 'FISHING', hasAIS: true, mmsi: '470010003', pattern: 'straight' },
        { id: 'SB_BD04', name: 'FV SUNDERBAN-BGD-04', lng: 89.50, lat: 21.80, heading: 265, speed: 4.0, category: 'FISHING', hasAIS: true, mmsi: '470010004', pattern: 'straight' },
        { id: 'SB_BD05', name: 'FV SUNDERBAN-BGD-05', lng: 89.70, lat: 21.45, heading: 80,  speed: 3.3, category: 'FISHING', hasAIS: true, mmsi: '470010005', pattern: 'loiter' },
        { id: 'SB_BD06', name: 'FV SUNDERBAN-BGD-06', lng: 90.00, lat: 21.20, heading: 20,  speed: 2.8, category: 'FISHING', hasAIS: true, mmsi: '470010006', pattern: 'loiter' },
        { id: 'SB_BD07', name: 'FV SUNDERBAN-BGD-07', lng: 89.90, lat: 21.70, heading: 130, speed: 3.7, category: 'FISHING', hasAIS: true, mmsi: '470010007', pattern: 'straight' },
        { id: 'SB_BD08', name: 'FV SUNDERBAN-BGD-08', lng: 90.10, lat: 21.55, heading: 200, speed: 4.1, category: 'FISHING', hasAIS: true, mmsi: '470010008', pattern: 'loiter' },
        { id: 'SB_BD09', name: 'FV SUNDERBAN-BGD-09', lng: 89.65, lat: 22.10, heading: 340, speed: 3.0, category: 'FISHING', hasAIS: true, mmsi: '470010009', pattern: 'zigzag' },
        { id: 'SB_BD10', name: 'FV SUNDERBAN-BGD-10', lng: 90.20, lat: 22.00, heading: 180, speed: 3.4, category: 'FISHING', hasAIS: true, mmsi: '470010010', pattern: 'loiter' },
    );

    // ─ Auto-generate remaining vessels to reach 120 total (100 + 20 Sundarbans) ──
    const categories: VesselCategory[] = ['CARGO', 'TANKER', 'FISHING', 'PASSENGER', 'PLEASURE', 'TUG', 'UNKNOWN'];
    const zones = WATER_ZONES;
    const catPrefix: Record<string, string> = { CARGO: 'MV', TANKER: 'MT', FISHING: 'FV', PASSENGER: 'PS', PLEASURE: 'SY', TUG: 'TG', UNKNOWN: 'UK' };
    let idx = seeds.length;
    while (seeds.length < 120) {
        idx++;
        const zone = zones[idx % zones.length];
        const lng = zone[0] + Math.random() * (zone[2] - zone[0]);
        const lat = zone[1] + Math.random() * (zone[3] - zone[1]);
        const cat = categories[idx % categories.length];
        const hdg = Math.floor(Math.random() * 360);
        const spd = cat === 'FISHING' ? 2 + Math.random() * 6
            : cat === 'TUG' ? 3 + Math.random() * 7
                : cat === 'MILITARY' ? 14 + Math.random() * 10
                    : 7 + Math.random() * 12;
        const hasAIS = cat !== 'UNKNOWN' && Math.random() > 0.15;
        const id = `G${String(idx).padStart(3, '0')}`;
        seeds.push({
            id, name: `${catPrefix[cat] || 'MV'} AUTO-${idx}`,
            lng, lat, heading: hdg, speed: +spd.toFixed(1),
            category: cat, hasAIS,
            mmsi: hasAIS ? `4190${String(idx).padStart(5, '0')}` : undefined,
            pattern: Math.random() > 0.8 ? 'loiter' : Math.random() > 0.9 ? 'zigzag' : 'straight',
        });
    }
    return seeds;
}

const RADAR_SEED_VESSELS: RadarSeedVessel[] = buildSeedVessels();
const RADAR_SEED_BY_ID = new Map(RADAR_SEED_VESSELS.map(vessel => [vessel.id, vessel]));
const RADAR_STATION_LABEL = 'CRS-VIZ';

interface RadarState extends RadarSeedVessel {
    history: VesselHistoryPoint[];
    tickCount: number;
    // Extended pattern state
    patternLng?: number;  // loiter center
    patternLat?: number;
    zigDir?: number;      // 1 or -1
    zigTicks?: number;
}

function createRadarState(seed: RadarSeedVessel): RadarState {
    return {
        ...seed,
        history: [{ lng: seed.lng, lat: seed.lat, ts: Date.now(), hdg: seed.heading, spd: seed.speed }],
        tickCount: 0,
        patternLng: seed.lng, patternLat: seed.lat,
        zigDir: 1, zigTicks: 0,
    };
}

/** Behavior detection: analyze recent history to classify movement */
function detectBehavior(history: VesselHistoryPoint[], pattern?: MovementPattern): string | undefined {
    if (history.length < 6) return undefined;
    const recent = history.slice(-20);
    // Always tag the hard-coded patterns
    if (pattern === 'loiter') return 'LOITERING';
    if (pattern === 'zigzag') return 'ZIG-ZAG EVASION';
    if (pattern === 'circle') return 'CIRCULAR PATROL';
    if (pattern === 'drift') return 'DRIFTING';
    if (pattern === 'parallel') return 'PARALLEL TRANSIT';
    if (pattern === 'converge') return 'RENDEZVOUS';
    // Infer from dynamics
    const speeds = recent.map(p => p.spd ?? 0);
    const avgSpd = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    const headings = recent.map(p => p.hdg ?? 0);
    // Heading variance
    let hdgVariance = 0;
    for (let i = 1; i < headings.length; i++) {
        let d = Math.abs(headings[i] - headings[i - 1]);
        if (d > 180) d = 360 - d;
        hdgVariance += d;
    }
    const meanHdgChange = hdgVariance / (headings.length - 1);
    if (avgSpd < 1.5) return 'DRIFTING';
    if (avgSpd < 3.0 && meanHdgChange > 8) return 'LOITERING';
    if (meanHdgChange > 12 && meanHdgChange < 25) return 'ZIG-ZAG EVASION';
    if (meanHdgChange > 2.5 && meanHdgChange < 6) return 'CIRCULAR PATROL';
    return undefined;
}

function stepRadarVessels(states: RadarState[], dtSeconds: number, allStates: RadarState[], crossMoveState?: CrossMovementState): RadarState[] {
    return states.map(v => {
        let newHdg = v.heading;
        let newSpd = v.speed;
        const ticks = v.tickCount + 1;

        const isCrossingVessel = crossMoveState?.active && CROSS_VESSEL_IDS.includes(v.id);

        if (isCrossingVessel) {
            newHdg = 265;   // Westward / slightly northwest towards Indian waters
            newSpd = 1000.5;   // Increased speed for realistic crossing
        } 
        else {

        switch (v.pattern) {
            case 'loiter': {
                // Slow creep in expanding small circle
                newHdg = (v.heading + 12 + (Math.random() - 0.5) * 4) % 360;
                newSpd = 1.2 + Math.sin(ticks * 0.1) * 0.6;
                break;
            }
            case 'zigzag': {
                // Alternate large heading swings every ~20 ticks
                const period = 20;
                const phase = ticks % (period * 2);
                newHdg = phase < period
                    ? (v.zigPhase ?? 0) + 40
                    : (v.zigPhase ?? 0) - 40;
                newHdg = (newHdg + 360) % 360;
                newSpd = v.speed + (Math.random() - 0.5) * 0.3;
                break;
            }
            case 'circle': {
                const rate = v.circleRate ?? 4;
                newHdg = (v.heading + rate + 360) % 360;
                newSpd = v.speed + (Math.random() - 0.5) * 0.2;
                break;
            }
            case 'drift': {
                newHdg = (v.heading + (Math.random() - 0.5) * 20) % 360;
                newSpd = Math.max(0.3, Math.min(1.4, v.speed + (Math.random() - 0.5) * 0.4));
                break;
            }
            case 'parallel': {
                // Maintain heading + small formation noise
                newHdg = (v.heading + (Math.random() - 0.5) * 1.5 + 360) % 360;
                newSpd = v.speed + (Math.random() - 0.5) * 0.1;
                break;
            }
            case 'converge': {
                // Steer towards converge target
                const target = allStates.find(s => s.id === v.convergeTargetId);
                if (target) {
                    const brgToTarget = bearing([v.lng, v.lat], [target.lng, target.lat]);
                    const diff = ((brgToTarget - v.heading + 540) % 360) - 180;
                    newHdg = (v.heading + Math.sign(diff) * Math.min(5, Math.abs(diff)) + 360) % 360;
                    // If very close, start loitering
                    const dist = distKm([v.lng, v.lat], [target.lng, target.lat]);
                    if (dist < 0.5) { newSpd = 1.5; newHdg = (v.heading + 10) % 360; }
                } else {
                    newHdg = (v.heading + (Math.random() - 0.5) * 3 + 360) % 360;
                }
                newSpd = v.speed + (Math.random() - 0.5) * 0.3;
                break;
            }
            default: {
                // Straight with small random variation
                newHdg = (v.heading + (Math.random() - 0.5) * 3 + 360) % 360;
                newSpd = Math.max(1, Math.min(26, v.speed + (Math.random() - 0.5) * 0.5));
                break;
            }
        }
    }

        newSpd = Math.max(0.3, Math.min(26, newSpd));
        // 20x speedup for visible movement
        const distKm2 = (newSpd * 1.852 / 3600) * dtSeconds * 20;
        const safe = safeDestPt(v.lng, v.lat, newHdg, distKm2);
        newHdg = safe.heading;

        const newHist: VesselHistoryPoint[] = [
            ...v.history,
            { lng: safe.lng, lat: safe.lat, ts: Date.now(), hdg: newHdg, spd: newSpd }
        ];
        if (newHist.length > HIST_LEN) newHist.shift();

        return { ...v, lng: safe.lng, lat: safe.lat, heading: newHdg, speed: +newSpd.toFixed(2), history: newHist, tickCount: ticks };
    });
}

function radarStateToTrack(rs: RadarState): TrackedVessel {
    const isDark = !rs.hasAIS;
    const riskBase = isDark ? 72 : (rs.category === 'MILITARY' ? 8 : rs.category === 'UNKNOWN' ? 60 : 5);
    const behavior = detectBehavior(rs.history, rs.pattern);
    // Elevate risk for suspicious behaviors
    const riskBonus = behavior === 'DRIFTING' ? 10
        : behavior === 'ZIG-ZAG EVASION' ? 20
            : behavior === 'RENDEZVOUS' ? 30
                : behavior === 'LOITERING' ? 5
                    : 0;
    const anomalies: string[] = isDark ? ['NO AIS SIGNAL', 'NON-COOPERATIVE'] : [];
    if (behavior && !isDark) anomalies.push(behavior);
    return {
        id: rs.id,
        source: rs.hasAIS ? 'AIS' : 'RADAR',
        category: rs.category,
        lat: rs.lat, lng: rs.lng,
        heading: rs.heading, speed: rs.speed,
        name: rs.name,
        mmsi: rs.mmsi, imo: rs.imo, callSign: rs.callSign,
        navStatus: rs.navStatus, destination: rs.destination,
        radarStation: RADAR_STATION_LABEL,
        riskScore: Math.min(100, riskBase + riskBonus),
        anomalies,
        detectedBehavior: behavior,
        history: rs.history,
        predictedPath: predictVesselPath(rs.lng, rs.lat, rs.heading, rs.speed),
        lastUpdate: Date.now(),
    };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §43  AIS STREAM HOOK  (aisstream.io WebSocket)
// ══════════════════════════════════════════════════════════════════════════════

interface AISStaticCache { imo?: string; callSign?: string; destination?: string; shipType?: number; }

// AIS-specific update: returns a partial TrackedVessel to merge
function parseAISPositionReport(data: Record<string, unknown>): Partial<TrackedVessel> | null {
    try {
        const msg = (data.Message as Record<string, unknown>);
        const pos = msg.PositionReport as Record<string, number>;
        const meta = data.MetaData as Record<string, unknown>;
        if (!pos || pos.Latitude == null) return null;
        const mmsi = String(meta.MMSI);
        const hdg = pos.TrueHeading != null && pos.TrueHeading !== 511 ? pos.TrueHeading : pos.Cog ?? 0;
        return {
            id: mmsi, mmsi,
            lat: pos.Latitude, lng: pos.Longitude,
            heading: hdg, speed: pos.Sog ?? 0, course: pos.Cog,
            name: (meta.ShipName as string)?.trim() || `AIS-${mmsi.slice(-4)}`,
            navStatus: String(pos.NavigationalStatus ?? ''),
            source: 'AIS',
            category: shipTypeToCategory(meta.ShipType as number),
            lastUpdate: Date.now(),
        };
    } catch { return null; }
}

// ══════════════════════════════════════════════════════════════════════════════
//  §44  SENSOR FUSION + MAP LAYER ENGINE
// ══════════════════════════════════════════════════════════════════════════════

const SRC_VES_MAIN = 'src-vessels-main';   // AIS + fused vessels (arrows)
const SRC_VES_DARK = 'src-vessels-dark';   // Radar-only dark vessels (circles)
const SRC_VES_HIST = 'src-vessel-history'; // Past track lines
const SRC_VES_PRED = 'src-vessel-predict'; // Predicted track lines
const SRC_VES_LABEL = 'src-vessel-labels'; // Name labels source
const SRC_VES_TRACK = 'src-vessel-track';  // Active tracking crosshair

function initVesselLayers(map: maplibregl.Map): void {
    const ensureSrc = (id: string) => { if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }); };
    [SRC_VES_MAIN, SRC_VES_DARK, SRC_VES_HIST, SRC_VES_PRED, SRC_VES_LABEL, SRC_VES_TRACK].forEach(ensureSrc);

    // ── Predicted track (dotted line, 30min ahead) ───────────────────────────
    if (!map.getLayer('lyr-ves-pred')) {
        map.addLayer({ id: 'lyr-ves-pred', type: 'line', source: SRC_VES_PRED, paint: { 'line-color': ['get', 'color'], 'line-width': 1.8, 'line-opacity': 0.55, 'line-dasharray': [5, 4] } });
    }
    // ── History track (solid line, past positions) ────────────────────────────
    if (!map.getLayer('lyr-ves-hist')) {
        map.addLayer({ id: 'lyr-ves-hist', type: 'line', source: SRC_VES_HIST, paint: { 'line-color': ['get', 'color'], 'line-width': 2.0, 'line-opacity': 0.75 } });
    }
    // ── Dark vessel halos (radar-ring with reduced radius, stroke, and dashing) ────────
    if (!map.getLayer('lyr-ves-dark-halo')) {
        map.addLayer({ id: 'lyr-ves-dark-halo', type: 'circle', source: SRC_VES_DARK, paint: { 'circle-radius': 12, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#FFAA00', 'circle-stroke-width': 0.6, 'circle-stroke-opacity': 0.40 } as maplibregl.CircleLayerSpecification['paint'] });
    }
    // ── Dark vessel icon (with circle halo, uses category icon) ────────────────
    if (!map.getLayer('lyr-ves-dark')) {
        map.addLayer({ id: 'lyr-ves-dark', type: 'symbol', source: SRC_VES_DARK, layout: { 'icon-image': ['get', 'icon'], 'icon-size': 1.0, 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-anchor': 'center', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-anchor': 'left', 'text-offset': [1.6, 0], 'text-optional': true }, paint: { 'icon-opacity': 0.95, 'text-color': '#FFAA00', 'text-halo-color': '#000', 'text-halo-width': 1.5, 'text-opacity': 0.80 } });
    }
    // ── AIS / Fused vessel arrows (rotated by heading) ───────────────────────
    if (!map.getLayer('lyr-ves-main')) {
        map.addLayer({ id: 'lyr-ves-main', type: 'symbol', source: SRC_VES_MAIN, layout: { 'icon-image': ['get', 'icon'], 'icon-size': 1.0, 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-anchor': 'center' }, paint: { 'icon-opacity': 0.95 } });
    }
    // ── Vessel name labels ───────────────────────────────────────────────────
    if (!map.getLayer('lyr-ves-labels')) {
        map.addLayer({ id: 'lyr-ves-labels', type: 'symbol', source: SRC_VES_LABEL, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 9, 'text-anchor': 'left', 'text-offset': [1.4, 0], 'text-optional': true, 'text-allow-overlap': false }, paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#000', 'text-halo-width': 1.8, 'text-opacity': 0.90 } });
    }
    // ── Active tracking crosshair (small circle on tracked vessel) ─────────────
    if (!map.getLayer('lyr-ves-track')) {
        map.addLayer({ id: 'lyr-ves-track', type: 'circle', source: SRC_VES_TRACK, paint: { 'circle-radius': 16, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#22ff88', 'circle-stroke-width': 1.2, 'circle-stroke-opacity': 0.85 } as maplibregl.CircleLayerSpecification['paint'] });
    }
    if (!map.getLayer('lyr-ves-track-center')) {
        map.addLayer({ id: 'lyr-ves-track-center', type: 'circle', source: SRC_VES_TRACK, paint: { 'circle-radius': 2.5, 'circle-color': '#22ff88', 'circle-opacity': 0.95 } });
    }
}

/** Push updated vessel data to MapLibre – called inside RAF */
function flushVesselsToMap(map: maplibregl.Map, vessels: TrackedVessel[]): void {
    if (!map.isStyleLoaded()) return;
    const setData = (srcId: string, fc: GeoJSON.FeatureCollection) => {
        const src = map.getSource(srcId) as maplibregl.GeoJSONSource | undefined;
        if (!src) {
            console.warn(`[VESSEL] Source ${srcId} not ready, skipping update`);
            return;
        }
        src.setData(fc);
    };

    const mainFeats: GeoJSON.Feature[] = [];
    const darkFeats: GeoJSON.Feature[] = [];
    const histFeats: GeoJSON.Feature[] = [];
    const predFeats: GeoJSON.Feature[] = [];
    const labelFeats: GeoJSON.Feature[] = [];

    vessels.forEach(v => {
        const isDark = v.source === 'RADAR';
        const col = isDark ? VESSEL_CATEGORY_COLOR.dark : (v.source === 'FUSED' ? VESSEL_CATEGORY_COLOR.FUSED : VESSEL_CATEGORY_COLOR[v.category] ?? '#888');
        // Use category icon for all vessels (including dark/radar-only) – keeps consistency
        const iconName = v.source === 'FUSED' ? 'vessel-fused' : `vessel-${v.category.toLowerCase()}`;
        const props = { id: v.id, name: v.name, heading: v.heading, speed: v.speed, source: v.source, color: col, icon: iconName, riskScore: v.riskScore };

        const pt: GeoJSON.Feature = { type: 'Feature', geometry: { type: 'Point', coordinates: [v.lng, v.lat] }, properties: props };

        if (isDark) { darkFeats.push(pt); }
        else { mainFeats.push(pt); labelFeats.push(pt); }

        // History trail
        if (v.history.length >= 2) {
            histFeats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: v.history.map(h => [h.lng, h.lat]) }, properties: { id: v.id, color: col } });
        }
        // Predicted path
        if (v.predictedPath.length >= 2 && !isDark) {
            predFeats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: v.predictedPath }, properties: { id: v.id, color: col } });
        }
    });

    if (map.getSource(SRC_VES_MAIN)) setData(SRC_VES_MAIN, { type: 'FeatureCollection', features: mainFeats });
    if (map.getSource(SRC_VES_DARK)) setData(SRC_VES_DARK, { type: 'FeatureCollection', features: darkFeats });
    if (map.getSource(SRC_VES_HIST)) setData(SRC_VES_HIST, { type: 'FeatureCollection', features: histFeats });
    if (map.getSource(SRC_VES_PRED)) setData(SRC_VES_PRED, { type: 'FeatureCollection', features: predFeats });
    if (map.getSource(SRC_VES_LABEL)) setData(SRC_VES_LABEL, { type: 'FeatureCollection', features: labelFeats });
}

// ── Main hook ────────────────────────────────────────────────────────────────
function useVesselTracking(map: maplibregl.Map | null, ready: boolean, setThreats2: React.Dispatch<React.SetStateAction<Threat[]>> ) {
    // Internal vessel registry (no React state – direct mutation for perf)
    const vesselMap = useRef<Map<string, TrackedVessel>>(new Map());
    // Radar simulation state
    const radarRef = useRef<RadarState[]>(RADAR_SEED_VESSELS.map(createRadarState));
    // AIS static data cache (MMSI → supplemental info from ShipStaticData)
    const aisCache = useRef<Map<string, AISStaticCache>>(new Map());
    // RAF handle
    const rafHandle = useRef(0);
    // WebSocket
    const wsRef = useRef<WebSocket | null>(null);
    // React state for UI only (updated at 2Hz via interval)
    const [vesselList, setVesselList] = useState<TrackedVessel[]>([]);
    const [layersReady, setLayersReady] = useState(false);
    // Multi-tracking state (Set of vessel IDs)
    const trackedVesselIds = useRef<Set<string>>(new Set());
    const updateTrackedVessel = useCallback((id: string, enabled: boolean) => {
        if (enabled) {
            trackedVesselIds.current.add(id);
        } else {
            trackedVesselIds.current.delete(id);
        }
        if (!map || !layersReady) return;
        const trackedVessels = Array.from(trackedVesselIds.current)
            .map(vid => vesselMap.current.get(vid))
            .filter(v => v !== undefined) as TrackedVessel[];
        const src = map.getSource(SRC_VES_TRACK) as maplibregl.GeoJSONSource | undefined;
        if (!src) return;
        if (trackedVessels.length === 0) {
            src.setData({ type: 'FeatureCollection', features: [] });
            return;
        }
        src.setData({
            type: 'FeatureCollection',
            features: trackedVessels.map(v => ({
                type: 'Feature' as const,
                geometry: { type: 'Point' as const, coordinates: [v.lng, v.lat] },
                properties: {}
            }))
        });
    }, [map, layersReady]);

    const [crossMoveState, setCrossMoveState] = useState<CrossMovementState>(INITIAL_CROSS_STATE);

    const startCrossMovement = useCallback(() => {
        setCrossMoveState(prev => prev.active ? prev : {
            ...INITIAL_CROSS_STATE,
            active: true,
        });
    }, []);

    const resetCrossMovement = useCallback(() => {
        radarRef.current = radarRef.current.map(vessel => {
            if (!CROSS_VESSEL_IDS.includes(vessel.id)) return vessel;
            const seed = RADAR_SEED_BY_ID.get(vessel.id);
            return seed ? createRadarState(seed) : vessel;
        });

        radarRef.current.forEach(rs => {
            vesselMap.current.set(rs.id, radarStateToTrack(rs));
        });

        setCrossMoveState(INITIAL_CROSS_STATE);
        setThreats2(prev => prev.filter(t => t.type !== 'IMBL_CROSS'));
        if (map && layersReady && map.isStyleLoaded()) {
            flushVesselsToMap(map, Array.from(vesselMap.current.values()));
        }
    }, [layersReady, map, setThreats2]);

    const getVesselById = useCallback((id: string) => vesselMap.current.get(id), []);

    // ── Initialize map layers once map is ready ──────────────────────────────
    useEffect(() => {
        if (!map || !ready) return;
        const doInit = () => {
            try {
                registerVesselIcons(map);
            } catch (e) {
                console.error('[VESSEL] Failed to register icons:', e);
            }
            try {
                initVesselLayers(map);
            } catch (e) {
                console.error('[VESSEL] Failed to initialize layers:', e);
            }
            setLayersReady(true);
        };
        // Initialize immediately if style is loaded, otherwise wait for styledata
        if (map.isStyleLoaded()) {
            doInit();
        } else {
            map.once('styledata', doInit);
        }
        // Re-init layers after style changes
        map.on('styledata', doInit);
        return () => { map.off('styledata', doInit); };
    }, [map, ready]);

    // ── Schedule RAF map flush ───────────────────────────────────────────────
    const scheduleFlush = useCallback(() => {
        if (!map || !layersReady || rafHandle.current) return;  // FIX: Add layersReady check
        rafHandle.current = requestAnimationFrame(() => {
            rafHandle.current = 0;
            if (map.isStyleLoaded()) {
                flushVesselsToMap(map, Array.from(vesselMap.current.values()));
            }
        });
    }, [map, layersReady]);  // FIX: Add layersReady dependency

    // ── Bootstrap vessel data once layers are ready ──────────────────────────
    useEffect(() => {
        if (!layersReady) return;
        // Bootstrap radar vessels immediately
        radarRef.current.forEach(rs => vesselMap.current.set(rs.id, radarStateToTrack(rs)));
        scheduleFlush();
    }, [layersReady, scheduleFlush]);

    // ── Radar simulation tick (1000ms = 1 sec) ──────────────────────────────
    useEffect(() => {
        if (!ready || !layersReady) return;
        const TICK_MS = 1000;  // Tick every 1 second for smoother movement
        let lastTick = Date.now();
        const tick = () => {
            const now = Date.now();
            const dt = (now - lastTick) / 1000;
            lastTick = now;
            // Step physics
            radarRef.current = stepRadarVessels(radarRef.current, dt, radarRef.current, crossMoveState);
            // Merge radar tracks into vessel registry
            radarRef.current.forEach(rs => {
                vesselMap.current.set(rs.id, radarStateToTrack(rs));
            });
            scheduleFlush();
        };
        const iv = setInterval(tick, TICK_MS);
        return () => clearInterval(iv);
    }, [ready, scheduleFlush, layersReady, crossMoveState]);

    // ── AIS WebSocket ────────────────────────────────────────────────────────
    useEffect(() => {
        if (!layersReady) return;

        const API_KEY = (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_AISSTREAM_API_KEY) || '787b8cead5e5a27ef81e902d2a8d4f5d3d8afdb8';
        if (!API_KEY) {
            console.warn('[AIS] No API key configured – AIS stream disabled (radar data still working)');
            return;
        }

        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

        const connect = () => {
            console.log('[AIS] Connecting to AIS WebSocket stream...');
            if (wsRef.current) { wsRef.current.close(); wsRef.current = null; }

            const ws = new WebSocket('wss://stream.aisstream.io/v0/stream');
            wsRef.current = ws;

            // Connection timeout: if not connected after 5 seconds, retry
            connectTimeoutTimer = setTimeout(() => {
                if (ws.readyState === WebSocket.CONNECTING) {
                    console.warn('[AIS] Connection timeout, retrying...');
                    ws.close();
                    reconnectTimer = setTimeout(connect, 2000);
                }
            }, 5000);

            ws.onopen = () => {
                if (connectTimeoutTimer) clearTimeout(connectTimeoutTimer);
                console.log('[AIS] ✅ WebSocket connected successfully');
                const payload = {
                    Apikey: API_KEY,
                    BoundingBoxes: [[[30, -15], [111, 40]]],  // Indian Ocean: lng 40-100, lat 0-30
                    FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
                };
                console.log('[AIS] Subscribing with bounding box:', payload.BoundingBoxes);
                ws.send(JSON.stringify(payload));
            };

            ws.onmessage = (event) => {
                try {
                    console.log('[AIS] Received message:', event);
                    const data = JSON.parse(event.data) as Record<string, unknown>;
                    if (data.MessageType === 'PositionReport') {
                        const partial = parseAISPositionReport(data);
                        if (!partial || !partial.mmsi) return;
                        const mmsi = partial.mmsi;
                        const cached = aisCache.current.get(mmsi) ?? {};
                        // Check if this MMSI matches a simulated radar vessel (fusion!)
                        const radarMatch = radarRef.current.find(r => r.mmsi === mmsi);
                        const existing = vesselMap.current.get(mmsi) ?? vesselMap.current.get(radarMatch?.id ?? '');
                        const histPrev = existing?.history ?? [];
                        const newPt: VesselHistoryPoint = { lng: partial.lng!, lat: partial.lat!, ts: Date.now(), hdg: partial.heading, spd: partial.speed };
                        const newHist = [...histPrev, newPt].slice(-HIST_LEN);
                        const vessel: TrackedVessel = {
                            id: mmsi, source: radarMatch ? 'FUSED' : 'AIS',
                            category: partial.category ?? shipTypeToCategory(cached.shipType),
                            lat: partial.lat!, lng: partial.lng!,
                            heading: partial.heading ?? 0, speed: partial.speed ?? 0, course: partial.course,
                            name: partial.name ?? `AIS-${mmsi.slice(-4)}`,
                            mmsi, imo: cached.imo, callSign: cached.callSign,
                            destination: cached.destination ?? partial.destination,
                            navStatus: partial.navStatus,
                            riskScore: radarMatch ? 5 : (partial.category === 'MILITARY' ? 8 : 2),
                            anomalies: radarMatch ? ['AIS+RADAR CORRELATED'] : [],
                            history: newHist,
                            predictedPath: predictVesselPath(partial.lng!, partial.lat!, partial.heading ?? 0, partial.speed ?? 0),
                            lastUpdate: Date.now(),
                        };
                        vesselMap.current.set(mmsi, vessel);
                        // If fused with a radar seed, remove the duplicate radar entry
                        if (radarMatch && radarMatch.id !== mmsi) vesselMap.current.delete(radarMatch.id);
                        scheduleFlush();
                    } else if (data.MessageType === 'ShipStaticData') {
                        const meta = data.MetaData as Record<string, unknown>;
                        const msg = (data.Message as Record<string, unknown>).ShipStaticData as Record<string, unknown>;
                        const mmsi = String(meta.MMSI);
                        aisCache.current.set(mmsi, { imo: msg.ImoNumber ? String(msg.ImoNumber) : undefined, callSign: msg.CallSign as string, destination: msg.Destination as string, shipType: meta.ShipType as number });
                    }
                } catch (e) {
                    // console.error('[AIS] Error parsing message:', e);
                }
            };

            ws.onclose = () => {
                if (connectTimeoutTimer) clearTimeout(connectTimeoutTimer);
                console.warn('[AIS] ❌ WebSocket closed, reconnecting in 3s...');
                reconnectTimer = setTimeout(connect, 3000);
            };

            ws.onerror = (error) => {
                if (connectTimeoutTimer) clearTimeout(connectTimeoutTimer);
                console.error('[AIS] ❌ WebSocket error:', error);
                ws.close();
            };
        };
        connect();
        return () => {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            wsRef.current?.close(); wsRef.current = null;
        };
    }, [scheduleFlush, layersReady]);

    // ── Stale vessel cleanup (every 30s) ─────────────────────────────────────
    useEffect(() => {
        const iv = setInterval(() => {
            const now = Date.now();
            let changed = false;
            vesselMap.current.forEach((v, k) => {
                if (v.source === 'AIS' && now - v.lastUpdate > STALE_MS) {
                    vesselMap.current.delete(k); changed = true;
                }
            });
            if (changed) scheduleFlush();
        }, 30_000);
        return () => clearInterval(iv);
    }, [scheduleFlush]);

    // ── AIS map flush interval (1000ms) ──────────────────────────────────────
    useEffect(() => {
        const iv = setInterval(() => {
            scheduleFlush();
        }, 1000);
        return () => clearInterval(iv);
    }, [scheduleFlush]);

    // ── UI state sync (2 Hz) + multi-tracking update ──────────────────────────────
    useEffect(() => {
        const iv = setInterval(() => {
            setVesselList(Array.from(vesselMap.current.values()));
            if (trackedVesselIds.current.size > 0 && map && layersReady) {
                const trackedVessels = Array.from(trackedVesselIds.current)
                    .map(vid => vesselMap.current.get(vid))
                    .filter(v => v !== undefined) as TrackedVessel[];
                if (trackedVessels.length > 0) {
                    const src = map.getSource(SRC_VES_TRACK) as maplibregl.GeoJSONSource | undefined;
                    if (src) {
                        src.setData({
                            type: 'FeatureCollection',
                            features: trackedVessels.map(v => ({
                                type: 'Feature' as const,
                                geometry: { type: 'Point' as const, coordinates: [v.lng, v.lat] },
                                properties: {}
                            }))
                        });
                    }
                }
            }
        }, 500);
        return () => clearInterval(iv);
    }, [map, layersReady]);

    // ── Click handling on vessel layers ─────────────────────────────────────
    const attachVesselClickHandlers = useCallback((
        onVesselClick: (v: TrackedVessel) => void
    ) => {
        if (!map) return () => { };
        const handler = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
            const f = e.features?.[0]; if (!f) return;
            const props = f.properties as Record<string, string>;
            const vessel = vesselMap.current.get(props.id);
            if (vessel) { e.originalEvent.stopPropagation(); onVesselClick(vessel); }
        };
        ['lyr-ves-main', 'lyr-ves-dark'].forEach(lyr => map.on('click', lyr, handler));
        return () => { ['lyr-ves-main', 'lyr-ves-dark'].forEach(lyr => map.off('click', lyr, handler)); };
    }, [map]);

    // Simple reusable sound hook
const useAlertSound = (soundUrl: string) => {
    const audioRef = useRef<HTMLAudioElement | null>(null);

    useEffect(() => {
        audioRef.current = new Audio(soundUrl);
        audioRef.current.volume = 1.0;        // Adjust volume (0.0 - 1.0)
        // Optional: preload
        audioRef.current.load();
    }, [soundUrl]);

    const playAlert = useCallback(() => {
        if (audioRef.current) {
            audioRef.current.currentTime = 0;   // Restart sound every time
            audioRef.current.play().catch(err => {
                console.warn("Audio play failed (user interaction required?):", err);
            });
        }
    }, []);

    return playAlert;
};
const playIMBLAlert = useAlertSound('/sounds/imbl-alert.mpeg');
    // ── NEW: Detect IMBL crossings (added as a separate useEffect – does not touch any existing effects)
    useEffect(() => {
        if (!crossMoveState.active) return;
        
        const checkCrossings = () => {
            const newCrossed = [...crossMoveState.crossedVessels];
            const newTimestamps = new Map(crossMoveState.crossingTimestamps);
            
            Array.from(vesselMap.current.values()).forEach(v => {
                if (CROSS_VESSEL_IDS.includes(v.id) && 
                    v.lng < IMBL_LNG_SUNDARBAN && 
                    !crossMoveState.crossedVessels.includes(v.id)) {
                    
                    // Vessel has crossed IMBL!
                    newCrossed.push(v.id);
                    newTimestamps.set(v.id, Date.now());

                    playIMBLAlert()
                    
                    // Create threat alert
                    const threatData: Threat = {
                        id: `THREAT-CROSS-${v.id}-${Date.now()}`,
                        type: 'IMBL_CROSS',
                        severity: 'HIGH',
                        location: { lng: v.lng, lat: v.lat },
                        timestamp: Date.now(),
                        title: `IMBL CROSSING DETECTED`,
                        description: `${v.name} (${v.category}) has crossed into Indian waters`,
                        vesselId: v.id,
                        data: {
                            vesselName: v.name,
                            mmsi: v.mmsi,
                            category: v.category,
                            location: `${v.lat.toFixed(3)}°N ${v.lng.toFixed(3)}°E`,
                            crossingTime: new Date().toLocaleTimeString(),
                        }
                    };
                    setThreats2(prev => [...prev, threatData]);
                }
            });
            
            if (newCrossed.length > crossMoveState.crossedVessels.length) {
                setCrossMoveState(prev => ({
                    ...prev,
                    crossedVessels: newCrossed,
                    crossingTimestamps: newTimestamps
                }));
            }
        };
        
        const iv = setInterval(checkCrossings, 1000);
        return () => clearInterval(iv);
    }, [crossMoveState.active, crossMoveState.crossedVessels, crossMoveState.crossingTimestamps, setThreats2]);

    return {
        vesselList,
        attachVesselClickHandlers,
        layersReady,
        updateTrackedVessel,
        trackedVesselIds,
        crossMoveState,
        setCrossMoveState,
        startCrossMovement,
        resetCrossMovement,
        getVesselById,
    };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §45  VESSEL COP PANEL  (live vessel list + VOI + anomaly flags)
// ══════════════════════════════════════════════════════════════════════════════

function VesselCOPPanel({ vessels, onVesselClick, onTrack }: { vessels: TrackedVessel[]; onVesselClick?: (lng: number, lat: number) => void; onTrack?: (id: string, enabled: boolean) => void }) {
    const [open, setOpen] = useState(true);
    const [filter, setFilter] = useState<'ALL' | 'DARK' | 'HIGH-RISK' | 'MILITARY'>('ALL');
    const [trackedIds, setTrackedIds] = useState<Set<string>>(new Set());

    const filtered = useMemo(() => {
        let list = [...vessels];
        if (filter === 'DARK') list = list.filter(v => v.source === 'RADAR');
        if (filter === 'HIGH-RISK') list = list.filter(v => v.riskScore >= 60);
        if (filter === 'MILITARY') list = list.filter(v => v.category === 'MILITARY');
        return list.sort((a, b) => b.riskScore - a.riskScore);
    }, [vessels, filter]);

    const darkCount = useMemo(() => vessels.filter(v => v.source === 'RADAR').length, [vessels]);
    const riskyCount = useMemo(() => vessels.filter(v => v.riskScore >= 60).length, [vessels]);
    const fusedCount = useMemo(() => vessels.filter(v => v.source === 'FUSED').length, [vessels]);

    const riskColor = (s: number) => s >= 80 ? '#FF2244' : s >= 50 ? '#FFAA00' : '#22FF88';

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)}
                style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', cursor: 'pointer', fontSize: 11, color: darkCount > 0 ? '#FFAA00' : '#22FF88', border: `1px solid ${darkCount > 0 ? 'rgba(255,170,0,0.4)' : 'rgba(34,255,136,0.3)'}` }}
                className="min-w-35 max-w-35">
                ⬡ Vessels ({vessels.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 340, maxHeight: 500 }} className="font-mono text-[8.5px]">
                    {/* Header stats */}
                    <div style={{ padding: '8px 12px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 4 }}>
                        {[
                            ['TOTAL', String(vessels.length), '#22FF88'],
                            ['DARK', String(darkCount), '#FFAA00'],
                            ['HIGH-RISK', String(riskyCount), '#FF2244'],
                            ['FUSED', String(fusedCount), '#00CCFF'],
                        ].map(([lbl, val, col]) => (
                            <div key={lbl} style={{ textAlign: 'center', padding: '4px 2px', background: 'rgba(255,255,255,0.03)', borderRadius: 2 }}>
                                <div style={{ fontSize: 6.5, color: '#555', letterSpacing: '.12em', marginBottom: 2 }}>{lbl}</div>
                                <div style={{ fontSize: 13, fontWeight: 700, color: col, lineHeight: 1 }}>{val}</div>
                            </div>
                        ))}
                    </div>
                    {/* Filter bar */}
                    <div style={{ padding: '5px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', gap: 4 }}>
                        {(['ALL', 'DARK', 'HIGH-RISK', 'MILITARY'] as const).map(f => (
                            <button key={f} onClick={() => setFilter(f)} style={{ cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2, fontSize: 6, color: filter === f ? '#22FF88' : '#555', background: filter === f ? 'rgba(34,255,136,0.10)' : 'transparent', border: `1px solid ${filter === f ? 'rgba(34,255,136,0.4)' : 'rgba(255,255,255,0.07)'}` }}>{f}</button>
                        ))}
                    </div>
                    {/* Vessel list */}
                    <div style={{ maxHeight: 340, overflowY: 'auto' }}>
                        {filtered.length === 0 && <div style={{ padding: '12px', color: '#444', textAlign: 'center', fontSize: 8 }}>No vessels match filter</div>}
                        {filtered.map(v => {
                            const isDark = v.source === 'RADAR';
                            const col = isDark ? '#FFAA00' : (v.source === 'FUSED' ? '#22FF88' : VESSEL_CATEGORY_COLOR[v.category] ?? '#888');
                            const srcIcon = isDark ? '⊙' : v.source === 'FUSED' ? '⊛' : '▲';
                            const isTracked = trackedIds.has(v.id);
                            return (
                                <div key={v.id} style={{ display: 'flex', alignItems: 'center', padding: '5px 10px', borderBottom: '1px solid rgba(255,255,255,0.03)', cursor: 'pointer', background: isTracked ? 'rgba(34,255,136,0.08)' : 'transparent' }}
                                    onClick={() => onVesselClick?.(v.lng, v.lat)}
                                    onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = isTracked ? 'rgba(34,255,136,0.12)' : 'rgba(255,255,255,0.03)'; }}
                                    onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = isTracked ? 'rgba(34,255,136,0.08)' : 'transparent'; }}>
                                    <ToggleSwitch on={isTracked} onClick={() => { const newSet = new Set(trackedIds); const willTrack = !isTracked; if (willTrack) { newSet.add(v.id); } else { newSet.delete(v.id); } setTrackedIds(newSet); onTrack?.(v.id, willTrack); }} />
                                    {/* <span style={{ fontSize: 11, color: col, marginRight: 6, flexShrink: 0 }}>{srcIcon}</span> */}
                                    <div style={{ flex: 1, minWidth: 0, marginLeft: 6 }}>
                                        <div style={{ color: col, fontSize: 8.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.name}</div>
                                        <div style={{ color: '#555', fontSize: 7, marginTop: 1 }}>
                                            {v.mmsi ? `MMSI: ${v.mmsi}  ` : ''}{v.speed.toFixed(1)}kn  HDG:{v.heading.toFixed(0)}°  {v.source}
                                        </div>
                                        {v.anomalies.length > 0 && (
                                            <div style={{ marginTop: 2, display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                                                {v.anomalies.map((a, i) => <span key={i} style={{ fontSize: 6, color: '#FF8800', background: 'rgba(255,136,0,0.12)', padding: '1px 4px', borderRadius: 2, border: '1px solid rgba(255,136,0,0.3)' }}>{a}</span>)}
                                            </div>
                                        )}
                                    </div>
                                    <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 8 }}>
                                        <div style={{ fontSize: 11, fontWeight: 700, color: riskColor(v.riskScore) }}>{v.riskScore}</div>
                                        <div style={{ fontSize: 6, color: '#444', marginTop: 1 }}>RISK</div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    {/* Legend */}
                    <div style={{ padding: '6px 10px', borderTop: '1px solid rgba(255,255,255,0.05)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        {[['▲ AIS', '#1A8FCC'], ['⊙ RADAR', '#FFAA00'], ['⊛ FUSED', '#22FF88']].map(([lbl, col]) => (
                            <span key={lbl} style={{ fontSize: 6.5, color: col as string, display: 'flex', alignItems: 'center', gap: 3 }}>{lbl}</span>
                        ))}
                        <span style={{ fontSize: 6, color: '#444', marginLeft: 'auto' }}>RISK: 0–100</span>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  SIDEBAR PANEL WRAPPER (renders panel content in sidebar with proper styling)
// ══════════════════════════════════════════════════════════════════════════════

const SIDEBAR_PANEL_TITLES: Record<string, string> = {
    vessels: 'Vessels',
    charts: 'Charts',
    weather: 'Weather',
    zones: 'Zones',
    military: 'Military Features',
    contacts: 'Contacts',
    mission: 'Mission Planner',
    intel: 'Intel Feed',
    metoc: 'Metoc Status',
    sitrep: 'Sitrep',
    rings: 'Range Rings',
    roe: 'ROE Zones',
};

const SIDEBAR_PANEL_COLORS: Record<string, string> = {
    vessels: '#22FF88',
    charts: '#00c8ff',
    weather: '#22ff88',
    zones: '#ff6600',
    military: '#ff2244',
    contacts: '#00aaff',
    mission: '#ffee44',
    intel: '#ff8800',
    metoc: '#44ffee',
    sitrep: '#bb44ff',
    rings: '#22ff88',
    roe: '#ffd700',
};

function SidebarPanelWrapper({ children, panelKey, onClose }: { children: React.ReactNode; panelKey: string; onClose: () => void }) {
    const color = SIDEBAR_PANEL_COLORS[panelKey] || '#22ff88';
    return (
        <div className="sidebar-panel-wrap" style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'rgba(4,10,8,0.97)' }}>
            <style>{`
                .sidebar-panel-wrap .z-30 > button:first-child {
                    display: none !important;
                }
                .sidebar-panel-wrap .z-30 > div {
                    position: static !important;
                    bottom: auto !important;
                    left: auto !important;
                    right: auto !important;
                    width: 100% !important;
                    max-width: none !important;
                    margin: 0 !important;
                    border: none !important;
                    border-radius: 0 !important;
                    box-shadow: none !important;
                    background: transparent !important;
                }
                .sidebar-panel-wrap .z-30 {
                    position: static !important;
                }
            `}</style>
            <div style={{ padding: '10px 14px', borderBottom: `1px solid ${color}33`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: `${color}08`, flexShrink: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ width: 3, height: 16, background: color, borderRadius: 1 }} />
                    <span style={{ color, fontSize: 12, fontWeight: 700 }}>{SIDEBAR_PANEL_TITLES[panelKey] || panelKey}</span>
                </div>
                <button onClick={onClose} style={{ background: 'none', border: `1px solid ${color}44`, borderRadius: 2, color, cursor: 'pointer', padding: '2px 6px', fontSize: 10, lineHeight: '14px' }}>✕</button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '0' }}>
                {children}
            </div>
        </div>
    );
}

interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?: [number, number]; zoom?: number; showControls?: boolean; showGrid?: boolean;
}

function TacticalMaritimeMapInner({ center = [88.0, 20.5], zoom = 7.5, showControls = true, showGrid = true, className, ...props }: TacticalMaritimeMapProps) {
    const cntRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const hoverDivRef = useRef<HTMLDivElement>(null);

    const [ready, setReady] = useState(false);
    const [cursor, setCursor] = useState<{ lat: number; lng: number } | null>(null);
    const [threatcon, setThreatcon] = useState<ThreatCon>('LOW');
    const [style, setStyle] = useState(STYLES[0].style);
    const [showCrosshair, setShowCrosshair] = useState(true);
    const [selectedFeature, setSelectedFeature] = useState<SidebarFeature | null>(null);
    const [specialCursor, setSpecialCursor] = useState<SpecialCursorMode>(null);
    const [copyFlash, setCopyFlash] = useState(false);
    const [milOptions, setMilOptions] = useState<Record<string, boolean>>({ threatVectors: false, aswGrid: false, contactTrails: false, emconZones: false, adizBorder: false });
    const [zoneCtxMenu, setZoneCtxMenu] = useState<ZoneCtxMenuState | null>(null);

    // Sidebar panel context
    const { activePanel, setActivePanel } = useMapSidebar();
    const [sidebarPortalEl, setSidebarPortalEl] = useState<HTMLElement | null>(null);
    useEffect(() => {
        const el = document.getElementById('map-sidebar-content');
        if (el) setSidebarPortalEl(el);
    }, []);
    const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
    const drawFeaturesRef = useRef<DrawnFeature[]>([]);
    const isFirstStyle = useRef(true);
    const specialCursorRef = useRef(specialCursor);
    useEffect(() => { specialCursorRef.current = specialCursor; }, [specialCursor]);

    const { mapState, setMapState } = useMapGlobalState();

    const syncState = useCallback(() => {
        const m = mapRef.current; if (!m) return;
        const c = m.getCenter(); const b = m.getBounds();
        setMapState({ center: { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) }, bounds: { north: +b.getNorth().toFixed(6), south: +b.getSouth().toFixed(6), east: +b.getEast().toFixed(6), west: +b.getWest().toFixed(6) }, zoom: +m.getZoom().toFixed(2) });
    }, [setMapState]);

    const { nvg, setNvg } = useNightVision(ready ? mapRef.current : null);

    // Map initialization
    // ══════════════════════════════════════════════════════════════════════════════
    //  MAP INITIALIZATION + STYLE CHANGE (Clean & Reliable)
    // ══════════════════════════════════════════════════════════════════════════════

    useEffect(() => {
        if (!cntRef.current) return;

        // Clean up previous map if exists
        if (mapRef.current) {
            mapRef.current.remove();
            mapRef.current = null;
        }

        // Use stored map state for position when switching styles, initial props only on first load
        const useCenter: [number, number] = isFirstStyle.current ? center : [mapState.center.lng, mapState.center.lat];
        const useZoom = isFirstStyle.current ? zoom : mapState.zoom;
        isFirstStyle.current = false;

        const map = new maplibregl.Map({
            container: cntRef.current,
            style: style,
            center: useCenter,
            zoom: useZoom,
            attributionControl: false,
            pitch: 0,
        });

        mapRef.current = map;

        // Add standard controls
        if (showControls) {
            map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
        }
        map.addControl(new maplibregl.ScaleControl({ maxWidth: 160, unit: 'metric' }), 'bottom-left');
        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

        // Main initialization after style loads
        map.on('load', () => {
            // Re-add OpenSeaMap
            if (!map.getSource('osm-sea')) {
                map.addSource('osm-sea', {
                    type: 'raster',
                    tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
                    tileSize: 256,
                    maxzoom: 18,
                    attribution: '© OpenSeaMap'
                });
                map.addLayer({
                    id: 'osm-sea-lyr',
                    type: 'raster',
                    source: 'osm-sea',
                    paint: { 'raster-opacity': 0.68 }
                });
            }

            // Re-register custom icons and draw sources
            registerPOIImages(map);
            initDrawSources(map);

            map.resize();
            syncState();
            setReady(true);
        });

        // Update global state on move/zoom
        map.on('moveend', syncState);
        map.on('zoomend', syncState);

        // Cursor position – throttled via RAF (~60fps cap) for performance
        let cursorRaf = 0;
        map.on('mousemove', e => {
            if (cursorRaf) return;
            cursorRaf = requestAnimationFrame(() => {
                cursorRaf = 0;
                setCursor({ lat: +e.lngLat.lat.toFixed(5), lng: +e.lngLat.lng.toFixed(5) });
            });
        });

        // Cleanup on unmount or style change
        return () => {
            if (mapRef.current) {
                mapRef.current.remove();
                mapRef.current = null;
            }
            setReady(false);
        };

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [style]);   // ← Important: Re-run entire effect when style changes

    // Special cursor enforcement – strict crosshair, never interrupted
    useEffect(() => {
        if (!ready || !mapRef.current) return;
        const map = mapRef.current;
        if (specialCursor === null) { map.getCanvas().style.cursor = ''; return; }
        // Continuously enforce cursor via mousemove so hover tooltip can't override it
        const enforceCursor = () => { map.getCanvas().style.cursor = 'crosshair'; };
        map.getCanvas().style.cursor = 'crosshair';
        map.on('mousemove', enforceCursor);
        return () => { map.off('mousemove', enforceCursor); };
    }, [ready, specialCursor]);

    // Coord-copy click handler
    useEffect(() => {
        if (!ready || !mapRef.current || specialCursor !== 'coord-copy') return;
        const map = mapRef.current;
        const handleClick = (e: maplibregl.MapMouseEvent) => {
            const txt = `${e.lngLat.lat.toFixed(6)}, ${e.lngLat.lng.toFixed(6)}`;
            navigator.clipboard.writeText(txt).then(() => { setCopyFlash(true); setTimeout(() => setCopyFlash(false), 1500); });
        };
        map.on('click', handleClick);
        return () => { map.off('click', handleClick); };
    }, [ready, specialCursor]);

    const { visible, visibleRef, toggle } = useLayerVisibility(ready ? mapRef.current : null);
    const loadState = useStaticLayers(ready ? mapRef.current : null, ready, visibleRef, setSelectedFeature);
    const { contacts, addContact, removeContact } = useContacts(ready ? mapRef.current : null);
    const { waypoints, addWaypoint, removeWaypoint, clearMission } = useMission(ready ? mapRef.current : null);
    const { state: drawState, setMode, clearAll } = useDrawing(ready ? mapRef.current : null);
    const { cfg: ringCfg, setCfg: setRingCfg } = useRangeRings(ready ? mapRef.current : null, mapState.center);
    const { zones: roeZones, removeZone } = useROEZones(ready ? mapRef.current : null);

    // v7 new hooks
    const { active: nauticalActive, toggle: nauticalToggle } = useNauticalOverlays(ready ? mapRef.current : null);
    const { active: weatherActive, toggle: weatherToggle } = useWeatherOverlays(ready ? mapRef.current : null);
    const { zones: geoZones, addZone: addGeoZone, removeZone: removeGeoZone } = useGeoZones(ready ? mapRef.current : null);
    const { pins: droppedPins, addPin, clearPins } = useDroppedPins(ready ? mapRef.current : null);
    const { displayMode, setDisplayMode } = useDisplayMode(ready ? mapRef.current : null, ready, loadState, visible);

    useEffect(() => {
        if (!ready || !mapRef.current || !hoverDivRef.current) return;
        return attachHoverTooltip(mapRef.current, hoverDivRef.current, () => specialCursorRef.current, displayMode);
    }, [ready, specialCursor, displayMode]);

    // v7 military features
    useThreatVectors(ready ? mapRef.current : null, contacts, milOptions.threatVectors ?? false);
    useASWGrid(ready ? mapRef.current : null, milOptions.aswGrid ?? false, [mapState.center.lng, mapState.center.lat]);
    useContactTrails(ready ? mapRef.current : null, contacts, milOptions.contactTrails ?? false);

    // ── §45 Real-time vessel tracking (AIS + Radar) ─────────────────────────
    const [threats, setThreats] = useState<Array<{ id: string; name: string; behavior: string; riskScore: number; lat: number; lng: number }>>([])
    const [threats2, setThreats2] = useState<Array<Threat>>([])
    const {
        vesselList,
        attachVesselClickHandlers,
        layersReady,
        updateTrackedVessel,
        trackedVesselIds,
        crossMoveState,
        startCrossMovement,
        resetCrossMovement,
        getVesselById,
        setCrossMoveState
    } = useVesselTracking(ready ? mapRef.current : null, ready, setThreats2);
    const [showToolbar, setShowToolbar] = useState(true);
    // Track when each vessel's behavior was first detected (for 10s threshold)
    const behaviorFirstSeen = useRef<Record<string, number>>({});
    const crossedVesselDetails = useMemo(
        () => crossMoveState.crossedVessels
            .map(id => getVesselById(id))
            .filter(v => v !== undefined) as TrackedVessel[],
        [crossMoveState.crossedVessels, getVesselById]
    );
    const crossThreats = useMemo(
        () => threats2
            .filter(t => t.type === 'IMBL_CROSS')
            .sort((a, b) => b.timestamp - a.timestamp),
        [threats2]
    );

    // Attach vessel click → sidebar
    useEffect(() => {
        if (!ready || !mapRef.current) return;
        return attachVesselClickHandlers((v: TrackedVessel) => {
            setSelectedFeature({
                type: 'poi',
                label: v.source === 'RADAR' ? '⊙ RADAR CONTACT' : v.source === 'FUSED' ? '⊛ FUSED TRACK' : '▲ AIS VESSEL',
                name: v.name,
                properties: {
                    MMSI: v.mmsi ?? '—',
                    IMO: v.imo ?? '—',
                    CALL_SIGN: v.callSign ?? '—',
                    SOURCE: v.source,
                    CATEGORY: v.category,
                    SPEED: `${v.speed.toFixed(1)} kn`,
                    HEADING: `${v.heading.toFixed(0)}°T`,
                    NAV_STATUS: v.navStatus ?? '—',
                    DESTINATION: v.destination ?? '—',
                    RISK_SCORE: String(v.riskScore),
                    ANOMALIES: v.anomalies.join(', ') || 'None',
                    RADAR_STATION: v.radarStation ?? '—',
                    LAST_UPDATE: new Date(v.lastUpdate).toISOString().slice(11, 19) + 'Z',
                },
                lngLat: { lat: v.lat, lng: v.lng },
            });
        });
    }, [ready, attachVesselClickHandlers]);

    // ── Threat Detection: Analyze behaviors and update threat panel ──────────
    useEffect(() => {
        const now = Date.now();
        const THRESHOLD_MS = 10_000; // 10 seconds sustained behavior
        const activeIds = new Set<string>();

        const threatList = vesselList
            .filter(v => {
                if (!v.detectedBehavior || v.detectedBehavior === 'None' || v.detectedBehavior === undefined) {
                    // Clear first-seen timestamp when behavior stops
                    delete behaviorFirstSeen.current[v.id];
                    return false;
                }
                // Record the first time we saw this behavior
                if (!behaviorFirstSeen.current[v.id]) {
                    behaviorFirstSeen.current[v.id] = now;
                }
                activeIds.add(v.id);
                // Only include if behavior sustained for 10+ seconds
                return (now - behaviorFirstSeen.current[v.id]) >= THRESHOLD_MS;
            })
            .map(v => ({
                id: v.id,
                name: v.name,
                behavior: v.detectedBehavior || 'UNKNOWN',
                riskScore: v.riskScore,
                lat: v.lat,
                lng: v.lng
            }));

        // Clean up stale entries from behaviorFirstSeen
        for (const id of Object.keys(behaviorFirstSeen.current)) {
            if (!activeIds.has(id)) delete behaviorFirstSeen.current[id];
        }

        setThreats(threatList);
    }, [vesselList]);

    // Keep ref in sync for right-click handler
    useEffect(() => { drawFeaturesRef.current = drawState.features; }, [drawState.features]);

    // v8: Right-click on map → if drawn shapes exist, open zone assignment context menu
    useEffect(() => {
        if (!ready || !mapRef.current) return;
        const map = mapRef.current;
        const handleContextMenu = (e: maplibregl.MapMouseEvent) => {
            const feats = drawFeaturesRef.current;
            if (!feats.length) return;
            // Find closest drawn feature to click point
            const last = feats[feats.length - 1];
            const container = map.getContainer();
            const rect = container.getBoundingClientRect();
            // Position context menu relative to the map container, clamped to viewport
            const rawX = (e.originalEvent as MouseEvent).clientX - rect.left;
            const rawY = (e.originalEvent as MouseEvent).clientY - rect.top;
            const x = Math.min(rawX, rect.width - 270);
            const y = Math.min(rawY, rect.height - 360);
            setZoneCtxMenu({ x, y, feature: last.geojson });
        };
        map.on('contextmenu', handleContextMenu);
        return () => { map.off('contextmenu', handleContextMenu); };
    }, [ready]);

    // Location drop handler
    useEffect(() => {
        if (!ready || !mapRef.current || specialCursor !== 'loc-drop') return;
        const map = mapRef.current;
        const handleDrop = (e: maplibregl.MapMouseEvent) => {
            addPin(e.lngLat.lat, e.lngLat.lng);
        };
        map.on('click', handleDrop);
        return () => { map.off('click', handleDrop); };
    }, [ready, specialCursor, addPin]);

    // Get last drawn feature for geofence assignment
    const lastDrawnFeature = drawState.features.length > 0 ? drawState.features[drawState.features.length - 1].geojson : null;

    const scale = useMemo(() => {
        const r = Math.round(Math.pow(2, 20 - mapState.zoom) * 120_000);
        return `1:${r.toLocaleString()}`;
    }, [mapState.zoom]);

    const anyLoading = Object.values(loadState).some((v: any) => v === 'loading');

    const toggleMilOption = useCallback((k: string) => {
        setMilOptions(prev => ({ ...prev, [k]: !prev[k] }));
    }, []);

    return (
        <div className={cn('flex-1 relative overflow-hidden border rounded-md border-dashed border-emerald-900/50 bg-black', className)} {...props}>
            {/* CRT scanline overlay */}
            <div className="absolute inset-0 pointer-events-none z-10" style={{ background: 'repeating-linear-gradient(0deg,#00000008 0px,#00000008 2px,transparent 2px,transparent 4px)' }} />

            {/* Night Vision phosphor overlay */}
            {nvg && <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 11, background: 'rgba(0,40,0,0.45)', mixBlendMode: 'multiply' }} />}
            {nvg && <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 12, background: 'radial-gradient(ellipse at center, transparent 60%, rgba(0,0,0,0.6) 100%)' }} />}

            {/* Map container */}
            <div ref={cntRef} className="absolute inset-0 w-full h-full" />

            {/* Grid */}
            {ready && showGrid && mapRef.current && <GridCanvas map={mapRef.current} />}

            {/* Hover tooltip */}
            <div ref={hoverDivRef} style={{ display: 'none', position: 'absolute', pointerEvents: 'none', zIndex: 50, background: 'rgba(4,10,8,0.96)', border: '1px solid rgba(34,255,136,0.3)', borderRadius: 4, padding: '6px 10px', minWidth: 130, maxWidth: 220, boxShadow: '0 0 18px rgba(34,255,136,0.07)' }} />

            {/* Coord copy flash feedback */}
            {copyFlash && (
                <div className="absolute z-50 pointer-events-none" style={{ top: '50%', left: '50%', transform: 'translate(-50%,-50%)', background: 'rgba(34,255,136,0.18)', border: '1px solid rgba(34,255,136,0.6)', borderRadius: 6, padding: '10px 20px', fontSize: 10, color: '#22ff88' }}>
                    ✓ COORDINATES COPIED
                </div>
            )}

            {/* Global / India boundary toggle (top-center) – stub */}
            {ready && <DisplayModeToggle mode={displayMode} onChange={setDisplayMode} />}

            {/* ── TOP-LEFT: Map center + Quick Nav ─── */}
            <div className="absolute z-30 pointer-events-none" style={{ left: '5px', top: '5px' }}>
                <div style={{ ...HUDBOX, border: '1px solid rgba(34,255,136,0.22)' }} className="font-mono text-[10px] leading-relaxed px-3 py-2 pointer-events-auto">
                    <div style={{ fontSize: '7.5px', letterSpacing: '0.2em', color: '#22ff88', marginBottom: '4px', textTransform: 'uppercase', fontWeight: 700 }}>◎ Map Center</div>
                    <div style={{ color: '#22ff88' }}>LAT <span style={{ color: '#ffffff', fontFamily: 'monospace' }}>{Math.abs(mapState.center.lat).toFixed(5)}°{mapState.center.lat >= 0 ? 'N' : 'S'}</span></div>
                    <div style={{ color: '#22ff88' }}>LNG <span style={{ color: '#ffffff', fontFamily: 'monospace' }}>{Math.abs(mapState.center.lng).toFixed(5)}°{mapState.center.lng >= 0 ? 'E' : 'W'}</span></div>
                    <div style={{ fontSize: '7.5px', marginTop: '6px', fontFamily: 'monospace', color: '#22ff88' }}>Z {mapState.zoom.toFixed(1)} · {scale} · WGS-84</div>
                </div>
            </div>

            {/* Quick Nav */}
            {/* {ready && <QuickNavPanel map={ready ? mapRef.current : null} />} */}

            {/* ── BOTTOM-LEFT: Viewport + cursor ─── */}
            <div className="absolute z-30 pointer-events-none" style={{ bottom: '5px', left: '5px' }}>
                <div style={HUDBOX} className="font-mono text-[9px] leading-relaxed px-3 py-2">
                    <div style={{ fontSize: '7.5px', letterSpacing: '0.08em', color: '#00aaff', marginBottom: '4px', textTransform: 'uppercase', fontWeight: 700 }}>Viewport</div>
                    <div style={{ color: '#d4d4d4' }}>N <span style={{ color: '#ffffff', fontFamily: 'monospace' }}>{mapState.bounds.north.toFixed(3)}°</span>{'  '}S <span style={{ color: '#ffffff', fontFamily: 'monospace' }}>{mapState.bounds.south.toFixed(3)}°</span></div>
                    <div style={{ color: '#d4d4d4' }}>E <span style={{ color: '#ffffff', fontFamily: 'monospace' }}>{mapState.bounds.east.toFixed(3)}°</span>{'  '}W <span style={{ color: '#ffffff', fontFamily: 'monospace' }}>{mapState.bounds.west.toFixed(3)}°</span></div>
                    {cursor && (
                        <div className="mt-1.5 border-t pt-1.5 pointer-events-auto" style={{ borderColor: 'rgba(255,255,255,0.15)' }}>
                            <div style={{ fontSize: '7.5px', letterSpacing: '0.08em', color: '#00aaff', textTransform: 'uppercase', marginBottom: '4px', fontWeight: 700 }}>Cursor</div>
                            <CoordDisplay lat={cursor.lat} lng={cursor.lng} />
                        </div>
                    )}
                    {specialCursor && (
                        <div className="mt-1 pt-1 border-t" style={{ borderColor: 'rgba(255,215,0,0.15)' }}>
                            <div style={{ fontSize: 7, color: specialCursor === 'coord-copy' ? '#ffd700' : '#ff44cc', letterSpacing: '.1em' }}>
                                {specialCursor === 'coord-copy' ? '⊕ COORD COPY MODE – click map' : '📍 DROP MODE – click to place pin'}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ── LEGEND ─── */}
            <Legend state={loadState} showControls={showControls} visible={visible} onToggle={toggle} onTileToggle={nauticalToggle} />

            {/* ── DRAWING TOOLBAR (collapsible with toggle) ─── */}
            {ready && (
                <div style={{ position: 'absolute', zIndex: 30, right: '5px', bottom: '5px' }}>
                    {/* <button onClick={() => setShowToolbar(!showToolbar)} style={{ ...HUDBOX, padding: '4px 8px', marginBottom: '4px', fontSize: '11px', cursor: 'pointer', color: '#22ff88', border: '1px solid rgba(34,255,136,0.3)', width: '100%', textAlign: 'center', fontWeight: 700 }}>
                        {showToolbar ? '▼ TOOLS' : '▶ TOOLS'}
                    </button> */}
                    {showToolbar && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <Toolbar mode={drawState.mode} onMode={setMode} onClear={clearAll} showCrosshair={showCrosshair} onCrosshairToggle={() => setShowCrosshair(!showCrosshair)} specialCursor={specialCursor} onSpecialCursor={setSpecialCursor} nvg={nvg} onNvg={() => setNvg(!nvg)} onPng={() => ready && mapRef.current && exportMapPNG(mapRef.current)} pinsCount={droppedPins.length} onClearPins={clearPins} />
                        </div>
                    )}
                </div>
            )}

            {/* ── THREAT DETECTION PANEL (TOP CENTER) ─── */}
            <ThreatAlertBanner
                threats={threats}
                onClear={() => setThreats([])}
                onThreatClick={(lng, lat) => mapRef.current?.flyTo({ center: [lng, lat], zoom: 8, duration: 800 })}
            />

            {/* ── SIDEBAR PANEL CONTENT (rendered via portal into app sidebar) ─── */}
            {sidebarPortalEl && activePanel && createPortal(
                <SidebarPanelWrapper panelKey={activePanel} onClose={() => setActivePanel(null)}>
                    {activePanel === 'vessels' && layersReady && <VesselCOPPanel vessels={vesselList} onVesselClick={(lng, lat) => mapRef.current?.flyTo({ center: [lng, lat], zoom: mapRef.current.getZoom() + 1, duration: 800 })} onTrack={(id, enabled) => updateTrackedVessel(id, enabled)} />}
                    {activePanel === 'charts' && <NauticalOverlayPanel active={nauticalActive} onToggle={nauticalToggle} style={style} setStyle={setStyle} />}
                    {activePanel === 'weather' && <WeatherOverlayPanel active={weatherActive} onToggle={weatherToggle} />}
                    {activePanel === 'zones' && <GeoZonePanel zones={geoZones} onAdd={addGeoZone} onRemove={removeGeoZone} lastDrawnFeature={lastDrawnFeature} />}
                    {activePanel === 'military' && <MilFeaturesPanel contacts={contacts} mapCenter={[mapState.center.lng, mapState.center.lat]} options={milOptions} onToggle={toggleMilOption} />}
                    {activePanel === 'contacts' && <ContactPanel contacts={contacts} onRemove={removeContact} onAdd={addContact} />}
                    {activePanel === 'mission' && <MissionPanel waypoints={waypoints} onAdd={addWaypoint} onRemove={removeWaypoint} onClear={clearMission} />}
                    {activePanel === 'intel' && <IntelPanel />}
                    {activePanel === 'metoc' && <MetocPanel />}
                    {activePanel === 'sitrep' && <SitrepPanel contacts={contacts} waypoints={waypoints} threatcon={threatcon} />}
                    {activePanel === 'rings' && <RangeRingsPanel cfg={ringCfg} setCfg={setRingCfg} center={[mapState.center.lng, mapState.center.lat]} mapCenter={mapState.center} />}
                    {activePanel === 'roe' && <ROEPanel zones={roeZones} onRemove={removeZone} />}
                </SidebarPanelWrapper>,
                sidebarPortalEl
            )}

            {/* ── CROSSHAIR ─── */}
            {showCrosshair && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ zIndex: 25 }}>
                    <div className="relative" style={{ opacity: 0.45 }}>
                        <div className="absolute" style={{ top: '50%', left: '-28px', right: '-28px', height: '1px', background: 'rgba(255,255,255,0.7)', transform: 'translateY(-50%)' }} />
                        <div className="absolute" style={{ left: '50%', top: '-28px', bottom: '-28px', width: '1px', background: 'rgba(255,255,255,0.7)', transform: 'translateX(-50%)' }} />
                        <div style={{ width: '12px', height: '12px', border: '1px solid rgba(255,255,255,0.7)', borderRadius: '50%' }} />
                    </div>
                </div>
            )}

            {/* ── RIGHT DETAIL SIDEBAR ─── */}
            {selectedFeature && (
                <DetailSidebar feature={selectedFeature} onClose={() => setSelectedFeature(null)} />
            )}

            {/* ── v8: ZONE CONTEXT MENU (right-click on drawn shape) ─── */}
            {zoneCtxMenu && (
                <ZoneContextMenu
                    ctx={zoneCtxMenu}
                    onCommit={addGeoZone}
                    onClose={() => setZoneCtxMenu(null)}
                />
            )}

            {ready && (
                <div className="absolute z-30 pointer-events-auto" style={{ 
                    bottom: '120px', 
                    right: '5px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                }}>
                    {!crossMoveState.active && (
                        <button
                            onClick={startCrossMovement}
                            style={{
                                ...HUDBOX,
                                padding: '10px 14px',
                                cursor: 'pointer',
                                background: 'linear-gradient(135deg, rgba(255,68,136,0.15), rgba(255,102,0,0.15))',
                                border: '1px solid rgba(255,68,136,0.5)',
                                color: '#ff4488',
                                fontSize: '11px',
                                fontWeight: 700,
                                letterSpacing: '0.1em',
                                textTransform: 'uppercase',
                                minWidth: '160px',
                                textAlign: 'center',
                                transition: 'all 0.3s ease',
                            }}
                            onMouseEnter={e => {
                                (e.currentTarget as HTMLElement).style.background = 'linear-gradient(135deg, rgba(255,68,136,0.25), rgba(255,102,0,0.25))';
                                (e.currentTarget as HTMLElement).style.boxShadow = '0 0 16px rgba(255,68,136,0.4)';
                            }}
                            onMouseLeave={e => {
                                (e.currentTarget as HTMLElement).style.background = 'linear-gradient(135deg, rgba(255,68,136,0.15), rgba(255,102,0,0.15))';
                                (e.currentTarget as HTMLElement).style.boxShadow = '';
                            }}
                        >
                            ▶ START CROSS MOVEMENT
                        </button>
                    )}
                    
                    {crossMoveState.active && (
                        <div style={{
                            ...HUDBOX,
                            padding: '8px 12px',
                            border: '1px solid rgba(255,68,136,0.6)',
                            background: 'rgba(255,68,136,0.1)',
                            maxWidth: '280px'
                        }} className="font-mono text-[7.5px]">
                            <div style={{ 
                                color: '#ff4488', 
                                fontSize: '7.5px',
                                letterSpacing: '.1em',
                                marginBottom: '6px',
                                fontWeight: 700
                            }}>
                                ⚠ CROSS MOVEMENT ACTIVE
                            </div>
                            <div style={{ color: '#aaa', marginBottom: '6px', lineHeight: '1.3' }}>
                                {crossMoveState.crossedVessels.length} of 4 Bangladeshi vessels have crossed IMBL into Indian waters
                            </div>
                            {crossedVesselDetails.length > 0 && (
                                <div style={{ 
                                    borderTop: '1px solid rgba(255,68,136,0.2)',
                                    paddingTop: '6px'
                                }}>
                                    <div style={{ color: '#ff6699', fontSize: '7px', marginBottom: '4px' }}>
                                        CROSSED VESSELS:
                                    </div>
                                    {crossedVesselDetails.map(v => {
                                        return (
                                            <div key={v.id} style={{ 
                                                color: '#ff8800',
                                                fontSize: '7px',
                                                marginBottom: '2px'
                                            }}>
                                                • {v.name} | {v.mmsi ?? 'NO MMSI'} | {v.lat.toFixed(3)}N {v.lng.toFixed(3)}E
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {crossThreats.length > 0 && (
                                <div style={{
                                    borderTop: '1px solid rgba(255,68,136,0.2)',
                                    paddingTop: '6px',
                                    marginTop: '6px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    maxHeight: '180px',
                                    overflowY: 'auto'
                                }}>
                                    <div style={{ color: '#ff6699', fontSize: '7px', marginBottom: '2px' }}>
                                        THREAT PANEL:
                                    </div>
                                    {crossThreats.map(threat => (
                                        <div
                                            key={threat.id}
                                            style={{
                                                border: '1px solid rgba(255,136,0,0.28)',
                                                background: 'rgba(255,136,0,0.08)',
                                                padding: '5px 6px',
                                                borderRadius: '2px',
                                                lineHeight: '1.4'
                                            }}
                                        >
                                            <div style={{ color: '#ff9955', fontSize: '7px', fontWeight: 700 }}>
                                                {String(threat.data?.vesselName ?? threat.vesselId ?? 'UNKNOWN CONTACT')}
                                            </div>
                                            <div style={{ color: '#ddd', fontSize: '6.7px' }}>
                                                MMSI {String(threat.data?.mmsi ?? 'N/A')} | SPD {String(threat.data?.speed ?? 'N/A')} kn | HDG {String(threat.data?.heading ?? 'N/A')}°
                                            </div>
                                            <div style={{ color: '#aaa', fontSize: '6.5px' }}>
                                                {String(threat.data?.location ?? 'Location unavailable')} | {String(threat.data?.crossingTime ?? '')}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <button
                                onClick={resetCrossMovement}
                                style={{
                                    marginTop: '8px',
                                    width: '100%',
                                    padding: '4px',
                                    background: 'rgba(255,68,136,0.2)',
                                    border: '1px solid rgba(255,68,136,0.4)',
                                    color: '#ff4488',
                                    fontSize: '7px',
                                    cursor: 'pointer',
                                    borderRadius: '2px'
                                }}
                            >
                                RESET MOVEMENT
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* ── GLOBAL STYLES ─── */}
            <style>{`
                    .maplibregl-popup-content{background:transparent!important;padding:0!important;box-shadow:none!important;}
                    .maplibregl-popup-tip{display:none!important;}
                    .tac-popup-inner{font-family:'Courier New',Courier,monospace;background:rgba(4,10,8,0.97);padding:9px 13px;border:1px solid rgba(34,255,136,0.3);border-radius:4px;min-width:160px;box-shadow:0 0 22px rgba(34,255,136,0.09);}
                    .tac-popup-tag{color:#22ff88;font-size:7.5px;letter-spacing:.15em;text-transform:uppercase;margin-bottom:2px;}
                    .tac-popup-name{color:#fff;font-weight:700;font-size:11px;margin-bottom:2px;}
                    .tac-popup-sub{color:#555;font-size:9px;letter-spacing:.08em;}
                    .tac-p-extra{color:#888;font-size:8.5px;margin-top:3px;}
                    .tac-popup-coord{color:#22ff88;font-size:9px;margin-top:5px;}
                    .tac-popup-wgs{color:#222;font-size:7.5px;margin-top:1px;}
                    .maplibregl-ctrl-scale{background:rgba(4,10,8,0.85)!important;border-color:rgba(255,255,255,0.1)!important;color:#555!important;font-family:'Courier New',monospace!important;font-size:8.5px!important;}
                    .maplibregl-ctrl-attrib{background:rgba(4,10,8,0.75)!important;color:#333!important;font-size:7.5px!important;}
                    .maplibregl-ctrl-attrib a{color:#444!important;}
                    input[type=range]{height:4px;}
                    textarea,input{outline:none;}
                    .maplibregl-map{cursor:inherit!important;}
                `}</style>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §29  PUBLIC EXPORT  (self-wrapping provider)
// ══════════════════════════════════════════════════════════════════════════════

export default function TacticalMaritimeMap(props: TacticalMaritimeMapProps) {
    const ctx = useContext(MapStateContext);
    if (ctx) return <TacticalMaritimeMapInner {...props} />;
    return <MapStateProvider><TacticalMaritimeMapInner {...props} /></MapStateProvider>;
}



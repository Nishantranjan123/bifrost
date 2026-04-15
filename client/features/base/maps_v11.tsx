'use client';

/**
 * ╔══════════════════════════════════════════════════════════════════════════════╗
 * ║  TACTICAL MARITIME MAP  v11  –  Indian Coast Guard / Navy COP              ║
 * ║                                                                             ║
 * ║  UPGRADES in v11:                                                           ║
 * ║  1. [NEW] Three-way Display Mode toggle:                                    ║
 * ║     – ONLY-INDIA: All elements/layers for India only; foreign hidden        ║
 * ║     – INDIA-CENTRIC: Indian layers vivid/prominent; foreign dimmed          ║
 * ║     – GLOBAL: All layers at equal opacity                                   ║
 * ║  2. [UPGRADE] Professional military-grade COP UI overhaul:                  ║
 * ║     – Sharper HUDBOX with tactical corner accents + glow borders            ║
 * ║     – Redesigned Legend, Toolbar, HUD panels                                ║
 * ║     – Military-grade typography (wider tracking, uppercase labels)          ║
 * ║     – Better active-state contrast on all buttons                           ║
 * ║     – Improved ToggleSwitch with hard-edge geometry                         ║
 * ║     – New DisplayModeToggle 3-way selector widget                           ║
 * ║     – Enhanced scanline + vignette overlays                                 ║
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

type DrawMode = 'idle' | 'polygon' | 'circle' | 'line' | 'ebl' | 'vrm' | 'brm' | 'coord-copy' | 'loc-drop';
export type DisplayMode = 'ONLY-INDIA' | 'INDIA-CENTRIC' | 'GLOBAL';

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

export interface MapBookmark {
    id: string;
    name: string;
    center: [number, number];
    zoom: number;
    timestamp: number;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §2  PROFESSIONAL MILITARY-GRADE UI STYLING
// ══════════════════════════════════════════════════════════════════════════════

/** Military green phosphor tactical aesthetic – inspired by real military CPs */
const TACTICAL_PRIMARY = '#22ff88';
const TACTICAL_SECONDARY = '#1a8fcc';
const TACTICAL_WARN = '#ffaa00';
const TACTICAL_ALERT = '#ff2244';
const TACTICAL_DARK_BG = 'rgba(4,10,8,0.94)';
const TACTICAL_MED_BG = 'rgba(8,16,14,0.88)';
const TACTICAL_LIGHT_BG = 'rgba(12,24,20,0.82)';

/** Professional HUD Panel – military-grade tactical styling */
const HUDBOX = {
    background: TACTICAL_DARK_BG,
    border: `1px solid rgba(34,255,136,0.30)`,
    borderRadius: '1px',
    boxShadow: '0 0 16px rgba(34,255,136,0.10), inset 0 0 10px rgba(34,255,136,0.05)',
    fontFamily: '"Courier New", monospace',
} as any;

// ══════════════════════════════════════════════════════════════════════════════
//  §3  GLOBAL MAP STATE CONTEXT + DISPLAY MODE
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
        // Military-grade grid lines – subtle but navigable
        ctx.strokeStyle = 'rgba(26,143,204,0.12)'; ctx.lineWidth = 0.7;
        ctx.setLineDash([3, 5]);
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
            ctx.lineWidth = 3.0; ctx.strokeStyle = 'rgba(0,0,0,0.98)';
            ctx.strokeText(lbl, p.x, H - 12);
            ctx.fillStyle = 'rgba(26,143,204,0.88)'; ctx.fillText(lbl, p.x, H - 12);
        }
        for (let lat = lat0; lat <= N_ + step; lat = +(lat + step).toFixed(9)) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([midLng, lat]);
            if (p.y < 14 || p.y > H - 28) continue;
            const lbl = dmsLabel(+lat.toFixed(8), 'lat');
            ctx.textAlign = 'left';
            ctx.lineWidth = 3.0; ctx.strokeStyle = 'rgba(0,0,0,0.98)';
            ctx.strokeText(lbl, 5, p.y + 4);
            ctx.fillStyle = 'rgba(26,143,204,0.88)'; ctx.fillText(lbl, 5, p.y + 4);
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
//  §4  STATIC LAYER REGISTRY  (v6: reduced lineWidth for all zones)
// ══════════════════════════════════════════════════════════════════════════════

interface LayerSpec {
    file: string;
    srcId: string;
    label: string;
    color: string;
    kind: 'zone' | 'poi' | 'tile';
    fill?: boolean;
    fillAlpha?: number;
    lineWidth?: number;
    dash?: number[];
    radius?: number;
    strokeColor?: string;
    indiaOwned?: boolean;
}

/**
 * ╔═══════════════════════════════════════════════════════════════════════════╗
 * ║                   MILITARY-GRADE TACTICAL PALETTE v11                    ║
 * ╚═══════════════════════════════════════════════════════════════════════════╝
 * 
 * MARITIME ZONES (Low-alpha fills + high-contrast lines for clarity):
 *   EEZ (200nm)      #1A8FCC  – Deep maritime blue (sovereign waters indicator)
 *   TW (12nm)        #00B366  – Authority Green (territorial control)
 *   CZ (24nm)        #CC9500  – Military Amber (contiguous zone)
 *   SHP-LANES        #CC1133  – Alert Red (shipping lanes – mandatory compliance)
 *   LND-LANES        #998800  – Muted Tan (lanes defined)
 *   IMBL             #FF2244  – Bright Red (international maritime boundary – critical)
 *   ISRR             #996633  – Burnt Sienna (restricted access area)
 *   FIR (India)      #7733CC  – Aviation Purple (flight information region)
 *   MPA              #DD7700  – Warning Orange (marine protected area)
 *   ODA / Safety     #BB3388  – Deep Magenta (offshore danger area)
 *
 * POINT-OF-INTEREST MARKERS (Crisp, high-contrast symbols):
 *   Ports            #FFD700  – Bright Gold (major infrastructure)
 *   Anchorage        #FF9933  – Deep Orange (designated holding areas)
 *   Radar Station    #22DDFF  – Cyan (detection capability)
 *   SPM              #DD33FF  – Bright Magenta (floating infrastructure)
 *   Oil Platform     #FF5533  – Warning Orange-Red (industrial hazard)
 *   Oil Terminal     #CC8833  – Dark Van Dyke Brown (fixed structure)
 */
const LAYER_SPECS: LayerSpec[] = [
    // ── MARITIME ZONES (Territorial + Regulatory) ─────────────────────────────
    { file: 'eez_in.json',      srcId: 'src-eez',   label: 'EEZ (200nm)',   color: '#1A8FCC', kind: 'zone', fill: true,  fillAlpha: 0.07, lineWidth: 2.2, dash: [] },
    { file: 'tw.json',          srcId: 'src-tw',    label: 'TW (12nm)',     color: '#00B366', kind: 'zone', fill: true,  fillAlpha: 0.08, lineWidth: 2.0, dash: [8, 3] },
    { file: 'cz.json',          srcId: 'src-cz',    label: 'CZ (24nm)',     color: '#CC9500', kind: 'zone', fill: true,  fillAlpha: 0.06, lineWidth: 1.8, dash: [6, 2, 1, 2] },
    { file: 'sl.json',          srcId: 'src-sl',    label: 'SHP-LANES',     color: '#CC1133', kind: 'zone', fill: false, fillAlpha: 0,    lineWidth: 1.5, dash: [5, 3, 2, 3], indiaOwned: true },
    { file: 'sl.json',          srcId: 'tss',       label: 'LND-LANES',     color: '#998800', kind: 'tile', fill: false, fillAlpha: 0,    lineWidth: 1.0, dash: [5, 3], indiaOwned: true },
    { file: 'imbl.json',        srcId: 'src-imbl',  label: 'IMBL',          color: '#FF2244', kind: 'zone', fill: false, fillAlpha: 0,    lineWidth: 2.5, dash: [14, 4], indiaOwned: true },
    { file: 'isrr.json',        srcId: 'src-isrr',  label: 'ISRR',          color: '#996633', kind: 'zone', fill: true,  fillAlpha: 0.05, lineWidth: 1.3, dash: [10, 4, 2, 4], indiaOwned: true },
    { file: 'fir_in.json',      srcId: 'src-fir',   label: 'FIR (India)',   color: '#7733CC', kind: 'zone', fill: false, fillAlpha: 0,    lineWidth: 1.4, dash: [12, 5, 3, 5], indiaOwned: true },
    { file: 'mpa.json',         srcId: 'src-mpa',   label: 'MPA',           color: '#DD7700', kind: 'zone', fill: true,  fillAlpha: 0.06, lineWidth: 1.2, dash: [5, 2] },
    { file: 'oda.json',         srcId: 'src-oda',   label: 'ODA / Safety',  color: '#BB3388', kind: 'zone', fill: true,  fillAlpha: 0.05, lineWidth: 1.1, dash: [3, 2], indiaOwned: true },
    
    // ── POINT-OF-INTEREST MARKERS (Infrastructure + Navigation) ────────────────
    { file: 'ports.json',       srcId: 'src-ports', label: 'Port',          color: '#FFD700', kind: 'poi', radius: 7, strokeColor: '#1a1200' },
    { file: 'anchorages.json',  srcId: 'src-anch',  label: 'Anchorage',     color: '#FF9933', kind: 'poi', radius: 6, strokeColor: '#1a0800' },
    { file: 'radar.json',       srcId: 'src-radar', label: 'Radar Station', color: '#22DDFF', kind: 'poi', radius: 6, strokeColor: '#001133' },
    { file: 'spm.json',         srcId: 'src-spm',   label: 'SPM',           color: '#DD33FF', kind: 'poi', radius: 6, strokeColor: '#220033' },
    { file: 'platforms.json',   srcId: 'src-plat',  label: 'Oil Platform',  color: '#FF5533', kind: 'poi', radius: 6, strokeColor: '#220800' },
    { file: 'oil_terminals.json', srcId: 'src-oiltm', label: 'Oil Terminal', color: '#CC8833', kind: 'poi', radius: 6, strokeColor: '#1a0a00' },
];

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

// ══════════════════════════════════════════════════════════════════════════════
//  §5  INDIA DETECTION EXPRESSION  (v6: extended for A&N + Lakshadweep)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * v6 FIX: Added SOVEREIGN1 and ISO_SOV1 checks which cover all Indian territories
 * including Andaman & Nicobar Islands and Lakshadweep in standard EEZ datasets
 * (MarineRegions / VLIZ use SOVEREIGN1='India' for all Indian island territories).
 * Also added substring checks for territory name variants.
 */
const INDIA_EXPR: maplibregl.ExpressionSpecification = [
    'any',
    // Primary country/territory name fields
    ['==', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'country'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'sovereign'], '']], 'india'],
    ['==', ['downcase', ['coalesce', ['get', 'GEONAME'], '']], 'india'],
    // ISO alpha-3 fields
    ['==', ['coalesce', ['get', 'ISO_Ter1'], ''], 'IND'],
    ['==', ['downcase', ['coalesce', ['get', 'ADM0_A3'], '']], 'ind'],
    // ── v6 NEW: Sovereign fields (EEZ datasets store island territories here) ──
    ['==', ['downcase', ['coalesce', ['get', 'SOVEREIGN1'], '']], 'india'],
    ['==', ['coalesce', ['get', 'ISO_SOV1'], ''], 'IND'],
    // ── v6 NEW: Explicit island territory name variants ──
    ['in', 'andaman', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'nicobar', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'lakshadweep', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'laccadive', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    ['in', 'minicoy', ['downcase', ['coalesce', ['get', 'TERRITORY1'], '']]],
    // Sovereign1 variant names
    ['in', 'andaman', ['downcase', ['coalesce', ['get', 'SOVEREIGN1'], '']]],
    ['in', 'lakshadweep', ['downcase', ['coalesce', ['get', 'SOVEREIGN1'], '']]],
];

// ══════════════════════════════════════════════════════════════════════════════
//  §5b  DYNAMIC COUNTRY COLOR SYSTEM  (v6 NEW)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Hue slots that do NOT conflict with pre-booked legend/UI colors:
 *   Avoided: ~33° orange, ~51° yellow, ~141° TW-green, ~145° UI-green,
 *            ~185-205° cyan/blue cluster, ~277° purple, ~312° pink, ~349° red
 * Safe zones: lime/chartreuse (65-125°) and cool-blue/indigo (220-265°) and
 *             crimson-rose (325-342°)
 */
const SAFE_COUNTRY_HUES = [
    68, 76, 85, 95, 105, 115, 125,   // lime → yellow-green
    222, 230, 238, 246, 256, 264,     // steel-blue → indigo
    327, 335, 342,                    // rose-crimson (distinct from ODA pink at 312°)
];

/** DJB2 string hash → deterministic bucket */
function djb2Hash(s: string): number {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (((h << 5) + h) ^ s.charCodeAt(i)) >>> 0;
    return h;
}

/** HSL → hex color */
function hslHex(hDeg: number, sPct: number, lPct: number): string {
    const s = sPct / 100, l = lPct / 100;
    const k = (n: number) => (n + hDeg / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
    return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

/** Assign a muted but unique hex color to a country string */
function assignCountryColor(territory: string): string {
    if (!territory) return '#1e1208';
    const hue = SAFE_COUNTRY_HUES[djb2Hash(territory.toLowerCase()) % SAFE_COUNTRY_HUES.length];
    return hslHex(hue, 48, 38); // dark-mid saturation – background-safe
}

/**
 * v6: Build a MapLibre `match` expression that gives each foreign territory
 * its own distinct muted color while India gets the layer's vivid accent color.
 * Falls back to flat dark for territories not in the FC.
 */
function buildForeignColorExpr(
    fc: GeoJSON.FeatureCollection,
    isIndia: maplibregl.ExpressionSpecification,
    indiaColor: string,
): maplibregl.ExpressionSpecification {
    const seen = new Map<string, string>();
    for (const f of fc.features) {
        const p = (f.properties ?? {}) as Record<string, string>;
        const key = (p['TERRITORY1'] ?? p['country'] ?? p['sovereign'] ?? p['ISO_Ter1'] ?? '').toString().trim();
        if (key && !seen.has(key)) seen.set(key, assignCountryColor(key));
    }

    const matchParts: unknown[] = [
        'match',
        ['coalesce', ['get', 'TERRITORY1'], ['get', 'country'], ['get', 'sovereign'], ['get', 'ISO_Ter1'], ''],
    ];
    seen.forEach((color, key) => { matchParts.push(key, color); });
    matchParts.push('#1e1208'); // fallback for unrecognised territories

    if (seen.size === 0) {
        return ['case', isIndia, indiaColor, '#1e1208'] as maplibregl.ExpressionSpecification;
    }

    return ['case', isIndia, indiaColor, matchParts] as unknown as maplibregl.ExpressionSpecification;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §6  LAYER HELPERS  (v6: dynamic color + thinner/dimmer lines)
// ══════════════════════════════════════════════════════════════════════════════

function upsertGeoJSON(map: maplibregl.Map, srcId: string, data: GeoJSON.FeatureCollection) {
    const src = map.getSource(srcId);
    if (src) (src as maplibregl.GeoJSONSource).setData(data);
    else map.addSource(srcId, { type: 'geojson', data, generateId: true });
}

/**
 * v6: Accepts optional `dynamicColorExpr` produced by buildForeignColorExpr().
 * India opacity 0.60 (was 0.92); foreign opacity 0.20 (was 0.28) – geo refs are
 * background only; India layer fill alpha reduced proportionally.
 */
function applyZoneLayers(
    map: maplibregl.Map,
    sp: LayerSpec,
    dynamicColorExpr?: maplibregl.ExpressionSpecification,
) {
    const fillId = `lyr-${sp.srcId}-fill`;
    const lineId = `lyr-${sp.srcId}-line`;
    const hitId = `lyr-${sp.srcId}-hit`;

    const isIndia: maplibregl.ExpressionSpecification = sp.indiaOwned
        ? (true as unknown as maplibregl.ExpressionSpecification)
        : INDIA_EXPR;

    const colorExpr: maplibregl.ExpressionSpecification = dynamicColorExpr
        ?? (['case', isIndia, sp.color, '#1e1208'] as maplibregl.ExpressionSpecification);

    if (sp.fill && !map.getLayer(fillId)) {
        map.addLayer({
            id: fillId, type: 'fill', source: sp.srcId,
            paint: {
                'fill-color': colorExpr,
                'fill-opacity': ['case', isIndia, sp.fillAlpha ?? 0.05, 0.010] as maplibregl.ExpressionSpecification,
            },
        });
    }

    if (!map.getLayer(lineId)) {
        const linePaint: maplibregl.LineLayerSpecification['paint'] = {
            'line-color': colorExpr,
            'line-opacity': ['case', isIndia, 0.60, 0.20] as maplibregl.ExpressionSpecification,
            'line-width': sp.lineWidth ?? 0.9,
        };
        if (sp.dash?.length) linePaint['line-dasharray'] = sp.dash as maplibregl.ExpressionSpecification;
        map.addLayer({
            id: lineId, type: 'line', source: sp.srcId,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: linePaint,
        });
    }

    // Narrower hit-band for more precise element selection
    if (!map.getLayer(hitId)) {
        map.addLayer({
            id: hitId, type: 'line', source: sp.srcId,
            paint: { 'line-color': 'rgba(0,0,0,0)', 'line-width': 8 },
        });
    }
}

// ══════════════════════════════════════════════════════════════════════════════
//  §6b  CUSTOM POI ICON IMAGES  (v8 NEW)
//  Canvas-drawn icons registered with MapLibre via map.addImage()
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
    // ── PORT: solid circular badge + bold anchor ──────────────────────────────
    'src-ports': (ctx, s, col) => {
        // Drop shadow
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4;
        // Background circle
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        // Dark border ring
        ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
        // Inner highlight ring
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.36, 0, Math.PI * 2); ctx.stroke();
        // Anchor glyph (black on gold)
        const ac = 'rgba(0,0,0,0.88)';
        // Ring top
        ctx.strokeStyle = ac; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(s / 2, s * 0.28, s * 0.09, 0, Math.PI * 2); ctx.stroke();
        // Shaft
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.19); ctx.lineTo(s / 2, s * 0.76); ctx.stroke();
        // Crossbar
        ctx.beginPath(); ctx.moveTo(s * 0.25, s * 0.44); ctx.lineTo(s * 0.75, s * 0.44); ctx.stroke();
        // Arms (flukes arc)
        ctx.beginPath(); ctx.arc(s / 2, s * 0.67, s * 0.18, Math.PI, 0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.32, s * 0.67); ctx.lineTo(s * 0.28, s * 0.79); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.68, s * 0.67); ctx.lineTo(s * 0.72, s * 0.79); ctx.stroke();
    },

    // ── ANCHORAGE: dashed boundary ring + smaller anchor ─────────────────────
    'src-anch': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 3;
        // Dashed ring
        ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]); ctx.shadowBlur = 0;
        // Faint fill
        ctx.fillStyle = col + '22';
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2); ctx.fill();
        // Anchor outline (same col, smaller)
        ctx.strokeStyle = col; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(s / 2, s * 0.30, s * 0.09, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.21); ctx.lineTo(s / 2, s * 0.74); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.27, s * 0.44); ctx.lineTo(s * 0.73, s * 0.44); ctx.stroke();
        ctx.beginPath(); ctx.arc(s / 2, s * 0.65, s * 0.16, Math.PI, 0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.34, s * 0.65); ctx.lineTo(s * 0.30, s * 0.76); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.66, s * 0.65); ctx.lineTo(s * 0.70, s * 0.76); ctx.stroke();
    },

    // ── RADAR STATION: concentric arcs + sweep line ──────────────────────────
    'src-radar': (ctx, s, col) => {
        ctx.shadowColor = col + '66'; ctx.shadowBlur = 6;
        // Translucent glow fill
        ctx.fillStyle = col + '28';
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        // Outer border
        ctx.strokeStyle = col; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2); ctx.stroke();
        // Concentric range rings (3 arcs, partial)
        ctx.lineWidth = 0.9;
        const startA = -Math.PI * 0.08, endA = Math.PI * 0.65;
        [0.14, 0.26, 0.37].forEach(r => {
            ctx.beginPath(); ctx.arc(s / 2, s / 2, s * r, startA, endA); ctx.stroke();
        });
        // Cross-hairs (dim)
        ctx.strokeStyle = col + '55'; ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.06); ctx.lineTo(s / 2, s * 0.94); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.06, s / 2); ctx.lineTo(s * 0.94, s / 2); ctx.stroke();
        // Sweep line (bright)
        ctx.strokeStyle = col; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(s / 2, s / 2); ctx.lineTo(s * 0.84, s * 0.34); ctx.stroke();
        // Centre dot
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.055, 0, Math.PI * 2); ctx.fill();
    },

    // ── SPM (Single Point Mooring): buoy + chain + seabed ────────────────────
    'src-spm': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 4;
        // Buoy body
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.ellipse(s / 2, s * 0.36, s * 0.20, s * 0.24, 0, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1.2; ctx.stroke();
        // Stripe band
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath(); ctx.ellipse(s / 2, s * 0.34, s * 0.20, s * 0.10, 0, 0, Math.PI * 2); ctx.fill();
        // Mooring chain (dashed line)
        ctx.strokeStyle = col + 'BB'; ctx.lineWidth = 1.4; ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.moveTo(s / 2, s * 0.60); ctx.lineTo(s / 2, s * 0.85); ctx.stroke();
        ctx.setLineDash([]);
        // Seabed anchor cross
        ctx.strokeStyle = col; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(s * 0.35, s * 0.85); ctx.lineTo(s * 0.65, s * 0.85); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.41, s * 0.78); ctx.lineTo(s * 0.41, s * 0.93); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.59, s * 0.78); ctx.lineTo(s * 0.59, s * 0.93); ctx.stroke();
    },

    // ── OIL PLATFORM: grid legs + deck + flare ───────────────────────────────
    'src-plat': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 4;
        // Jacket / legs (vertical struts)
        ctx.strokeStyle = col; ctx.lineWidth = 1.6;
        const legs: [number, number][] = [[0.30, 0.50], [0.50, 0.50], [0.70, 0.50]];
        legs.forEach(([x]) => {
            ctx.beginPath(); ctx.moveTo(s * x, s * 0.50); ctx.lineTo(s * x, s * 0.88); ctx.stroke();
        });
        // Cross bracing
        ctx.lineWidth = 0.8; ctx.strokeStyle = col + 'AA';
        ctx.beginPath(); ctx.moveTo(s * 0.30, s * 0.65); ctx.lineTo(s * 0.70, s * 0.65); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.30, s * 0.50); ctx.lineTo(s * 0.70, s * 0.88); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.70, s * 0.50); ctx.lineTo(s * 0.30, s * 0.88); ctx.stroke();
        ctx.shadowBlur = 0;
        // Deck platform (solid rect)
        ctx.fillStyle = col + '66'; ctx.strokeStyle = col; ctx.lineWidth = 1.4;
        ctx.fillRect(s * 0.18, s * 0.20, s * 0.64, s * 0.30);
        ctx.strokeRect(s * 0.18, s * 0.20, s * 0.64, s * 0.30);
        // Derrick tower (triangle)
        ctx.strokeStyle = col; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(s * 0.50, s * 0.08); ctx.lineTo(s * 0.38, s * 0.20); ctx.lineTo(s * 0.62, s * 0.20); ctx.closePath(); ctx.stroke();
        // Flare stack + flame
        ctx.strokeStyle = '#FF6200'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(s * 0.76, s * 0.20); ctx.lineTo(s * 0.83, s * 0.09); ctx.stroke();
        ctx.fillStyle = '#FF6200';
        ctx.beginPath(); ctx.arc(s * 0.83, s * 0.085, s * 0.055, 0, Math.PI * 2); ctx.fill();
    },

    // ── OIL TERMINAL: three tanks + pipeline connections ─────────────────────
    'src-oiltm': (ctx, s, col) => {
        ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 3;
        // Connecting pipelines (drawn first, behind tanks)
        ctx.strokeStyle = col + '88'; ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(s * 0.30, s * 0.34); ctx.lineTo(s * 0.70, s * 0.34);
        ctx.moveTo(s * 0.30, s * 0.34); ctx.lineTo(s * 0.50, s * 0.62);
        ctx.moveTo(s * 0.70, s * 0.34); ctx.lineTo(s * 0.50, s * 0.62);
        ctx.stroke();
        ctx.shadowBlur = 0;
        // Storage tanks (3 circles)
        const tanks: [number, number, number][] = [[0.30, 0.34, 0.17], [0.70, 0.34, 0.17], [0.50, 0.62, 0.17]];
        tanks.forEach(([x, y, r]) => {
            ctx.fillStyle = col + '60'; ctx.strokeStyle = col; ctx.lineWidth = 1.3;
            ctx.beginPath(); ctx.arc(s * x, s * y, s * r, 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();
            // Tank cap / top lines
            ctx.strokeStyle = col + 'CC'; ctx.lineWidth = 0.7;
            ctx.beginPath(); ctx.moveTo(s * (x - r * 0.9), s * y); ctx.lineTo(s * (x + r * 0.9), s * y); ctx.stroke();
        });
        // Central junction dot
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(s * 0.50, s * 0.44, s * 0.058, 0, Math.PI * 2); ctx.fill();
    },
};

/** Register all POI custom images into MapLibre */
function registerPOIImages(map: maplibregl.Map) {
    LAYER_SPECS.filter(sp => sp.kind === 'poi').forEach(sp => {
        const drawFn = POI_ICON_DRAWS[sp.srcId];
        if (drawFn) mkIcon(map, `poi-img-${sp.srcId}`, 28, sp.color, drawFn);
    });
    // Drop-pin teardrop image
    if (!map.hasImage('poi-pin')) {
        const SZ = 32;
        const canvas = document.createElement('canvas');
        canvas.width = SZ; canvas.height = SZ;
        const ctx = canvas.getContext('2d')!;
        // Teardrop shape
        ctx.fillStyle = '#ff44cc';
        ctx.beginPath();
        ctx.arc(SZ / 2, SZ * 0.36, SZ * 0.30, Math.PI, 0);
        ctx.bezierCurveTo(SZ * 0.80, SZ * 0.72, SZ * 0.58, SZ * 0.88, SZ / 2, SZ * 0.96);
        ctx.bezierCurveTo(SZ * 0.42, SZ * 0.88, SZ * 0.20, SZ * 0.72, SZ * 0.20, SZ * 0.36);
        ctx.closePath(); ctx.fill();
        // Border
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
        // Inner white circle
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(SZ / 2, SZ * 0.36, SZ * 0.13, 0, Math.PI * 2); ctx.fill();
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
        // Custom canvas icon as symbol layer
        map.addLayer({
            id: layerId, type: 'symbol', source: sp.srcId,
            layout: {
                'icon-image': imgName,
                'icon-size': 0.85,
                'icon-allow-overlap': true,
                'icon-anchor': 'center',
            },
        });
    } else {
        // Fallback circle if image not ready
        map.addLayer({
            id: layerId, type: 'circle', source: sp.srcId, paint: {
                'circle-color': sp.color,
                'circle-opacity': 0.90,
                'circle-radius': sp.radius ?? 5,
                'circle-stroke-color': sp.strokeColor ?? '#000',
                'circle-stroke-width': 1.2,
            }
        });
        // Glyph overlay
        if (!map.getLayer(iconId)) {
            map.addLayer({
                id: iconId, type: 'symbol', source: sp.srcId,
                layout: {
                    'text-field': ({ 'src-ports': '⚓', 'src-anch': '⚑', 'src-radar': '◉', 'src-spm': '◎', 'src-plat': '▲', 'src-oiltm': '◆' } as Record<string, string>)[sp.srcId] || '●',
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 10,
                    'text-anchor': 'center',
                    'text-allow-overlap': true,
                },
                paint: { 'text-color': '#000', 'text-opacity': 0.75 }
            });
        }
    }
}

function allQueryLayerIds(): string[] {
    const ids: string[] = [];
    LAYER_SPECS.forEach(sp => {
        if (sp.kind === 'poi') {
            ids.push(`lyr-${sp.srcId}`);
            // Also include icon sub-layer if it exists (fallback circle+icon path)
            ids.push(`lyr-${sp.srcId}-icon`);
        } else {
            ids.push(`lyr-${sp.srcId}-hit`);
            ids.push(`lyr-${sp.srcId}-line`);
        }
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
//  §8  useStaticLayers  (v6: passes dynamicColorExpr to applyZoneLayers)
// ══════════════════════════════════════════════════════════════════════════════

type LoadStatus = 'idle' | 'loading' | 'ok' | 'error';
type LayerLoadState = Record<string, LoadStatus>;

/**
 * v10 FIX: useStaticLayers now accepts a `visibleRef` so that after each layer
 * is (re-)loaded following a style change, the user's prior toggle state is
 * re-applied immediately instead of resetting everything to DEFAULT_VISIBLE.
 *
 * A `loadGenRef` generation counter guarantees that in-flight fetch promises
 * from the previous style are silently discarded when the style changes mid-load.
 */
function useStaticLayers(
    map: maplibregl.Map | null,
    ready: boolean,
    visibleRef: React.MutableRefObject<Record<string, boolean>>,
) {
    const [loadState, setLoadState] = useState<LayerLoadState>(() =>
        Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, 'idle' as LoadStatus]))
    );
    const loaded = useRef<Set<string>>(new Set());
    const ran = useRef(false);
    // Generation counter – incremented every time we start a fresh load cycle.
    // In-flight async completions from a previous cycle check this and bail out.
    const loadGenRef = useRef(0);

    useEffect(() => {
        if (!map || !ready) return;

        // Detect style change: setStyle() wipes all sources from the map.
        const sourcesCleared = !map.getSource(LAYER_SPECS[0]?.srcId);

        if (!sourcesCleared && ran.current) return; // Already loaded, nothing changed.

        // ── New load cycle ─────────────────────────────────────────────────────
        ran.current = true;
        loaded.current.clear();
        loadGenRef.current++;            // Invalidate all previously dispatched fetches
        const myGen = loadGenRef.current;

        setLoadState(Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, 'idle' as LoadStatus])));

        const loadLayer = async (sp: LayerSpec) => {
            if (loaded.current.has(sp.srcId)) return;
            setLoadState(s => ({ ...s, [sp.srcId]: 'loading' }));

            try {
                const res = await fetch(`/maritime/${sp.file}`, { cache: 'force-cache' });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const fc: GeoJSON.FeatureCollection = await res.json();

                // ✅ Stale-generation guard: if style changed again while we were fetching, abort.
                if (myGen !== loadGenRef.current) return;

                upsertGeoJSON(map, sp.srcId, fc);

                if (sp.kind === 'zone') {
                    if (sp.indiaOwned) {
                        applyZoneLayers(map, sp);
                    } else {
                        const colorExpr = buildForeignColorExpr(fc, INDIA_EXPR, sp.color);
                        applyZoneLayers(map, sp, colorExpr);
                    }
                } else {
                    applyPoiLayer(map, sp);
                }

                // ✅ v10 FIX: Apply visibility from the user's current toggle state,
                // not the static DEFAULT_VISIBLE set. This makes toggles survive style changes.
                const userWantsVisible = visibleRef.current[sp.srcId] ?? DEFAULT_VISIBLE.has(sp.srcId);
                const vis = userWantsVisible ? 'visible' : 'none';
                const layerIds = sp.kind === 'zone'
                    ? [`lyr-${sp.srcId}-fill`, `lyr-${sp.srcId}-line`, `lyr-${sp.srcId}-hit`]
                    : [`lyr-${sp.srcId}`, `lyr-${sp.srcId}-icon`];
                layerIds.forEach(id => {
                    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
                });

                // Attach click popups once (idempotent)
                attachClickPopups(map);

                loaded.current.add(sp.srcId);
                setLoadState(s => ({ ...s, [sp.srcId]: 'ok' }));
            } catch {
                if (myGen !== loadGenRef.current) return; // stale
                upsertGeoJSON(map, sp.srcId, EMPTY_FC);
                if (sp.kind === 'zone') applyZoneLayers(map, sp);
                else applyPoiLayer(map, sp);
                setLoadState(s => ({ ...s, [sp.srcId]: 'error' }));
            }
        };

        const zones = LAYER_SPECS.filter(s => s.kind === 'zone');
        const pois = LAYER_SPECS.filter(s => s.kind === 'poi');

        Promise.all(zones.map(loadLayer)).then(() => {
            pois.forEach((sp, i) => setTimeout(() => loadLayer(sp), i * 120));
        });
    }, [map, ready, visibleRef]);

    return loadState;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §9  LAYER VISIBILITY MANAGER
//  v8: EEZ / TW / CZ on by default; all other zones / POIs start hidden
// ══════════════════════════════════════════════════════════════════════════════

/** These three layers are rendered on initial map load; all others are toggled off */
const DEFAULT_VISIBLE = new Set(['src-eez', 'src-tw', 'src-cz']);

/**
 * v10 FIX: useLayerVisibility now returns a `visibleRef` (always in sync with
 * the `visible` React state) so that useStaticLayers can read the user's
 * current toggle preferences without them being stale closures.
 */
function useLayerVisibility(map: maplibregl.Map | null) {
    const [visible, setVisible] = useState<Record<string, boolean>>(() =>
        Object.fromEntries(LAYER_SPECS.map(sp => [sp.srcId, DEFAULT_VISIBLE.has(sp.srcId)]))
    );
    // Ref always mirrors state so it's readable inside async callbacks without stale closure issues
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
                [`lyr-${srcId}-fill`, `lyr-${srcId}-line`, `lyr-${srcId}-hit`].forEach(id => {
                    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
                });
            } else if (sp.kind === 'poi') {
                [`lyr-${srcId}`, `lyr-${srcId}-icon`].forEach(id => {
                    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
                });
            }
            return { ...prev, [srcId]: next };
        });
    }, [map]);

    return { visible, visibleRef, toggle };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §10  HOVER TOOLTIP
// ══════════════════════════════════════════════════════════════════════════════

function attachHoverTooltip(map: maplibregl.Map, tooltipEl: HTMLDivElement): () => void {
    let lastHovered = false;
    const onMove = (e: maplibregl.MapMouseEvent) => {
        const px = e.point;
        const queryIds = allQueryLayerIds().filter(id => map.getLayer(id));
        const features = map.queryRenderedFeatures(
            [[px.x - 12, px.y - 12], [px.x + 12, px.y + 12]],
            { layers: queryIds }
        );
        if (!features.length) {
            tooltipEl.style.display = 'none';
            if (lastHovered) { map.getCanvas().style.cursor = ''; lastHovered = false; }
            return;
        }
        // Set pointer cursor when over clickable element
        if (!lastHovered) { map.getCanvas().style.cursor = 'pointer'; lastHovered = true; }
        const f = features[0];
        const srcId = f.source as string;
        const sp = LAYER_SPECS.find(s => s.srcId === srcId);
        const p = (f.properties || {}) as Record<string, string>;
        const name = p['name'] || p['GEONAME'] || p['icao'] || sp?.label || 'Unknown';
        const sub = p['TERRITORY1'] || p['country'] || p['sovereign'] || p['zone'] || '';
        const indiaTag = sub.toLowerCase().includes('india')
            ? `<span style="color:#ff9933;font-size:7px;margin-left:4px">▲ IND</span>` : '';
        tooltipEl.innerHTML = `
            <div style="font-size:7px;letter-spacing:.15em;color:#22ff88;text-transform:uppercase;margin-bottom:1px">
                ${sp?.label || 'Zone'}${indiaTag}
            </div>
            <div style="color:#fff;font-size:10px;font-weight:700">${name}</div>
            ${sub ? `<div style="color:#666;font-size:8.5px">${sub}</div>` : ''}
            <div style="color:#22ff88;font-size:8px;margin-top:3px">
                ${Math.abs(e.lngLat.lat).toFixed(4)}°${e.lngLat.lat >= 0 ? 'N' : 'S'}
                &nbsp;·&nbsp;
                ${Math.abs(e.lngLat.lng).toFixed(4)}°${e.lngLat.lng >= 0 ? 'E' : 'W'}
            </div>`;
        const container = map.getContainer();
        const W = container.clientWidth;
        const left = px.x + 18 > W - 180 ? px.x - 175 : px.x + 18;
        tooltipEl.style.left = `${left}px`;
        tooltipEl.style.top = `${px.y - 10}px`;
        tooltipEl.style.display = 'block';
    };
    const onLeave = () => { tooltipEl.style.display = 'none'; map.getCanvas().style.cursor = ''; lastHovered = false; };
    map.on('mousemove', onMove);
    map.on('mouseout', onLeave);
    return () => { map.off('mousemove', onMove); map.off('mouseout', onLeave); };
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

function toDMS(val: number, axis: 'lat' | 'lng'): string {
    const dir = axis === 'lat' ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const mf = (abs - d) * 60;
    const m = Math.floor(mf);
    const s = ((mf - m) * 60).toFixed(2);
    return `${d}° ${m}' ${s}" ${dir}`;
}

// ══════════════════════════════════════════════════════════════════════════════
//  §12  DRAWING TOOLS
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
                    feats.push({ id: crypto.randomUUID(), mode: st.mode, geojson: { type: 'Feature', geometry: { type: 'LineString', coordinates: [st.origin, destPt(st.origin, b, Math.max(d, 300))] }, properties: { bearing: b.toFixed(1), distKm: d.toFixed(1), type: st.mode.toUpperCase() } } });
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
//  §13  HUD / STYLE CONSTANTS
// ══════════════════════════════════════════════════════════════════════════════

/** Military-grade HUD panel base style */
const HUDBOX: React.CSSProperties = {
    background: 'rgba(2,7,5,0.96)',
    border: '1px solid rgba(34,255,136,0.18)',
    backdropFilter: 'blur(10px)',
    boxShadow: '0 0 0 1px rgba(0,0,0,0.9), 0 6px 28px rgba(0,0,0,0.80), inset 0 1px 0 rgba(34,255,136,0.07)',
    borderRadius: '3px',
};

/** Accent-colored variant for active/alert panels */
const HUDBOX_ACCENT = (col: string): React.CSSProperties => ({
    ...HUDBOX,
    border: `1px solid ${col}33`,
    boxShadow: `0 0 0 1px rgba(0,0,0,0.9), 0 6px 28px rgba(0,0,0,0.80), inset 0 1px 0 ${col}0a`,
});

type LoadStatus2 = LoadStatus;
function Dot({ s }: { s: LoadStatus2 }) {
    const c = s === 'ok' ? '#22ff88' : s === 'error' ? '#ff4444' : s === 'loading' ? '#ffaa00' : '#1a2e22';
    return <span className="inline-block shrink-0"
        style={{ width: 6, height: 6, borderRadius: 1, background: c, boxShadow: (s === 'ok' || s === 'loading') ? `0 0 5px ${c}88` : undefined }} />;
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
    { mode: 'coord-copy', icon: '⊹', tip: 'Coord Copy – click anywhere to copy lat/lng to clipboard' },
    { mode: 'loc-drop', icon: '⊛', tip: 'Drop Pin – click to drop a named location marker' },
];

function Toolbar({ mode, onMode, onClear, showCrosshair, onCrosshairToggle }: {
    mode: DrawMode; onMode: (m: DrawMode) => void; onClear: () => void;
    showCrosshair: boolean; onCrosshairToggle: () => void;
}) {
    return (
        <div className="absolute z-30 pointer-events-auto" style={{ left: '8px', top: '50%', transform: 'translateY(-50%)' }}>
            <div style={{ ...HUDBOX, display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 4px' }}>
                {/* Section label */}
                <div style={{ fontSize: 6, letterSpacing: '.24em', color: '#1a4030', textTransform: 'uppercase', textAlign: 'center', padding: '0 2px 4px', borderBottom: '1px solid rgba(34,255,136,0.08)', marginBottom: 2 }}>TOOLS</div>
                {TOOLS.map(t => {
                    const isActive = mode === t.mode;
                    const isSpecial = t.mode === 'coord-copy' || t.mode === 'loc-drop';
                    const activeCol = isSpecial ? '#ff44cc' : '#22ff88';
                    return (
                        <button key={t.mode} title={t.tip}
                            onClick={() => onMode(mode === t.mode ? 'idle' : t.mode)}
                            style={{
                                background: isActive ? `${activeCol}18` : 'transparent',
                                border: isActive ? `1px solid ${activeCol}55` : '1px solid transparent',
                                color: isActive ? activeCol : '#243a30',
                                cursor: 'pointer', width: 30, height: 30,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                borderRadius: 2, fontSize: 14,
                                boxShadow: isActive ? `0 0 8px ${activeCol}33` : 'none',
                                transition: 'all 0.12s',
                            }}>{t.icon}</button>
                    );
                })}
                {/* Divider */}
                <div style={{ height: 1, background: 'rgba(34,255,136,0.08)', margin: '2px 2px' }} />
                {/* Crosshair */}
                <button onClick={onCrosshairToggle} title="Toggle center crosshair"
                    style={{ cursor: 'pointer', color: showCrosshair ? '#22ff88' : '#243a30', background: showCrosshair ? 'rgba(34,255,136,0.1)' : 'transparent', border: showCrosshair ? '1px solid rgba(34,255,136,0.35)' : '1px solid transparent', width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 2, fontSize: 12, boxShadow: showCrosshair ? '0 0 6px rgba(34,255,136,0.25)' : 'none' }}>
                    ✛
                </button>
                {/* Clear */}
                <button onClick={onClear} title="Clear all drawings"
                    style={{ cursor: 'pointer', color: '#3a1515', background: 'transparent', border: '1px solid transparent', width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 2, fontSize: 12, transition: 'color 0.15s' }}
                    onMouseEnter={e => (e.currentTarget.style.color = '#ff4444')}
                    onMouseLeave={e => (e.currentTarget.style.color = '#3a1515')}>✕</button>
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §15  LEGEND PANEL
// ══════════════════════════════════════════════════════════════════════════════

function ToggleSwitch({ on, onClick }: { on: boolean; onClick: () => void }) {
    return (
        <button onClick={onClick} title={on ? 'Hide layer' : 'Show layer'}
            style={{
                cursor: 'pointer', width: 26, height: 13, borderRadius: 2,
                background: on ? 'rgba(34,255,136,0.22)' : 'rgba(10,20,15,0.8)',
                border: `1px solid ${on ? 'rgba(34,255,136,0.65)' : 'rgba(255,255,255,0.10)'}`,
                position: 'relative', flexShrink: 0,
                transition: 'all 0.15s cubic-bezier(0.4,0,0.2,1)', padding: 0,
                boxShadow: on ? '0 0 6px rgba(34,255,136,0.25)' : 'none',
            }}>
            <span style={{
                position: 'absolute', top: 2, left: on ? 13 : 2,
                width: 7, height: 7, borderRadius: 1,
                background: on ? '#22ff88' : '#2a3530',
                transition: 'left 0.15s cubic-bezier(0.4,0,0.2,1)',
                boxShadow: on ? '0 0 5px #22ff88aa' : 'none',
                display: 'block',
            }} />
        </button>
    );
}

function Legend({ state, showControls, visible, onToggle, onTileToggle }: { state: LayerLoadState; showControls: boolean; visible: Record<string, boolean>; onToggle: (srcId: string) => void; onTileToggle: (srcId: string) => void; }) {
    const [open, setOpen] = useState(true);
    const totalOk = Object.values(state).filter(v => v === 'ok').length;
    const totalLoading = Object.values(state).filter(v => v === 'loading').length;

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ top: '8px', right: showControls ? '52px' : '8px' }}>
            <div style={{ ...HUDBOX, minWidth: 200 }} className="font-mono">
                {/* Panel header */}
                <div style={{ padding: '6px 10px 5px', borderBottom: '1px solid rgba(34,255,136,0.10)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(34,255,136,0.04)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ width: 3, height: 14, background: '#22ff88', borderRadius: 1 }} />
                        <span style={{ fontSize: 7, letterSpacing: '.22em', color: '#22ff88', textTransform: 'uppercase', fontWeight: 700 }}>Layer Control</span>
                        <span style={{ fontSize: 6.5, color: '#2a5040', letterSpacing: '.1em' }}>{totalOk}/{LAYER_SPECS.length}</span>
                        {totalLoading > 0 && <span style={{ color: '#ffaa00', fontSize: 7 }} className="animate-pulse">↻</span>}
                    </div>
                    <button onClick={() => setOpen(o => !o)} style={{ cursor: 'pointer', border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)', borderRadius: 2, padding: '0 4px', color: '#3a5048', fontSize: 9, lineHeight: '14px' }}>{open ? '▲' : '▼'}</button>
                </div>

                {open && (
                    <div style={{ padding: '6px 10px 8px' }}>
                        {/* ZONES section */}
                        <div style={{ fontSize: 6, letterSpacing: '.22em', color: '#1a4030', textTransform: 'uppercase', marginBottom: 5, paddingBottom: 3, borderBottom: '1px solid rgba(255,255,255,0.04)' }}>━ Zones / Boundaries</div>
                        {LAYER_SPECS.filter(s => s.kind === 'zone' || s.kind === 'tile').map(sp => (
                            <div key={sp.srcId} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <svg width="22" height="8" style={{ flexShrink: 0, opacity: visible[sp.srcId] ? 1 : 0.25 }}>
                                    {sp.fill && <rect x="0" y="0" width="22" height="8" fill={sp.color} fillOpacity={(sp.fillAlpha ?? 0.05) * 3.5} />}
                                    <line x1="0" y1="4" x2="22" y2="4" stroke={sp.color} strokeWidth={Math.max(sp.lineWidth ?? 0.9, 1)} strokeDasharray={sp.dash?.join(' ') || '0'} />
                                </svg>
                                <span style={{ fontSize: 7.5, color: visible[sp.srcId] ? '#9ab8a8' : '#2a3530', flex: 1, letterSpacing: '.04em' }}>{sp.label}</span>
                                <Dot s={sp.kind === 'tile' ? 'ok' : state[sp.srcId] as LoadStatus} />
                                <ToggleSwitch on={visible[sp.srcId]} onClick={() => {
                                    if (sp.kind === 'tile') { onToggle(sp.srcId); onTileToggle(sp.srcId); }
                                    else onToggle(sp.srcId);
                                }} />
                            </div>
                        ))}

                        {/* Chart overlay */}
                        <div style={{ marginTop: 6, marginBottom: 4, paddingTop: 5, borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                            <div style={{ fontSize: 6, letterSpacing: '.22em', color: '#1a4030', textTransform: 'uppercase', marginBottom: 4 }}>━ Overlays</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <svg width="22" height="8" style={{ flexShrink: 0 }}>
                                    <rect x="0" y="1" width="22" height="6" fill="rgba(100,180,255,0.22)" stroke="rgba(100,180,255,0.5)" strokeWidth="0.5" />
                                </svg>
                                <span style={{ fontSize: 7.5, color: '#9ab8a8', flex: 1 }}>OpenSeaMap</span>
                                <span style={{ width: 6, height: 6, borderRadius: 1, flexShrink: 0, background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                                <div style={{ width: 26 }} />
                            </div>
                        </div>

                        {/* POIs section */}
                        <div style={{ fontSize: 6, letterSpacing: '.22em', color: '#1a4030', textTransform: 'uppercase', marginBottom: 4, paddingBottom: 3, borderBottom: '1px solid rgba(255,255,255,0.04)' }}>━ Infrastructure</div>
                        {LAYER_SPECS.filter(s => s.kind === 'poi').map(sp => (
                            <div key={sp.srcId} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <svg width="22" height="8" style={{ flexShrink: 0, opacity: visible[sp.srcId] ? 1 : 0.25 }}>
                                    <circle cx="4" cy="4" r="3.5" fill={sp.color} />
                                </svg>
                                <span style={{ fontSize: 7.5, color: visible[sp.srcId] ? '#9ab8a8' : '#2a3530', flex: 1, letterSpacing: '.04em' }}>{sp.label}</span>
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
//  §16  THREAT DASHBOARD PANEL
// ══════════════════════════════════════════════════════════════════════════════

const THREATCON_COLOR: Record<ThreatCon, string> = { LOW: '#22ff88', BRAVO: '#ffd700', CHARLIE: '#ff8800', DELTA: '#ff2244' };
const THREATCON_BG: Record<ThreatCon, string> = { LOW: 'rgba(34,255,136,0.08)', BRAVO: 'rgba(255,215,0,0.10)', CHARLIE: 'rgba(255,136,0,0.12)', DELTA: 'rgba(255,34,68,0.14)' };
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
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px', border: `1px solid ${col}44`, background: THREATCON_BG[threatcon], cursor: 'pointer', fontFamily: '"Courier New", monospace', fontSize: 9, letterSpacing: '0.2em', fontWeight: 700, color: col }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: col, boxShadow: `0 0 6px ${col}`, display: 'inline-block' }} />
                THREATCON: {threatcon}
                <span style={{ fontSize: 8, opacity: 0.5 }}>{open ? '▲' : '▼'}</span>
            </button>
            {open && (
                <div style={{ ...HUDBOX, marginTop: 2, minWidth: 310, maxWidth: 380 }} className="font-mono text-[8.5px]">
                    <div className="flex gap-1 px-3 pt-2 pb-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        {(['LOW', 'BRAVO', 'CHARLIE', 'DELTA'] as ThreatCon[]).map(t => (
                            <button key={t} onClick={() => onThreatcon(t)} style={{ cursor: 'pointer', flex: 1, padding: '3px 0', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 8, fontWeight: 700, letterSpacing: '.1em', background: threatcon === t ? THREATCON_BG[t] : 'transparent', border: `1px solid ${threatcon === t ? THREATCON_COLOR[t] + '88' : 'rgba(255,255,255,0.08)'}`, color: THREATCON_COLOR[t] }}>{t}</button>
                        ))}
                    </div>
                    <div className="px-3 py-2">
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mb-1.5">Recent Alerts</div>
                        {DEMO_ALERTS.map((a, i) => (
                            <div key={i} className="flex gap-2 mb-1 items-start">
                                <span className="text-zinc-600 shrink-0 tabular-nums">{a.time}</span>
                                <span style={{ color: a.level === 'HIGH' ? '#ff4444' : a.level === 'MEDIUM' ? '#ffaa00' : '#22ff88', fontSize: 7 }} className="shrink-0 font-bold mt-px">{a.level}</span>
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
            if (srcReady.current && (!map.getSource(RINGS_SRC) || !map.getLayer('lyr-rings-line') || !map.getLayer('lyr-rings-fill') || !map.getLayer('lyr-rings-label'))) {
                srcReady.current = false;
            }
            if (!srcReady.current) {
                map.addSource(CONTACT_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-contacts-circle', type: 'circle', source: CONTACT_SRC, paint: { 'circle-color': ['match', ['get', 'type'], 'FRIEND', '#00aaff', 'NEUTRAL', '#22ff88', 'UNKNOWN', '#ffd700', 'HOSTILE', '#ff2244', '#888'], 'circle-radius': 8, 'circle-stroke-width': 2, 'circle-stroke-color': ['match', ['get', 'type'], 'FRIEND', '#004488', 'NEUTRAL', '#008844', 'UNKNOWN', '#886600', 'HOSTILE', '#880011', '#000'], 'circle-opacity': 0.92 } });
                map.addLayer({ id: 'lyr-contacts-label', type: 'symbol', source: CONTACT_SRC, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 9, 'text-anchor': 'left', 'text-offset': [1.2, 0], 'text-optional': true }, paint: { 'text-color': '#ddd', 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
                // Heading indicator (directional triangle)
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
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#00aaff', border: '1px solid rgba(0,170,255,0.3)' }}>
                ◆ CONTACTS ({contacts.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 300, maxHeight: 340, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Contact Manager</div>
                    <div className="px-3 py-2">
                        {contacts.map(c => (
                            <div key={c.id} className="flex items-center gap-2 mb-1.5 pb-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                <span style={{ color: CONTACT_COLOR[c.type], fontSize: 12 }}>{CONTACT_SYMBOL[c.type]}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="text-white truncate" style={{ fontSize: 9 }}>{c.name}</div>
                                    <div className="text-zinc-500" style={{ fontSize: 7.5 }}>
                                        {c.lat.toFixed(3)}°N · {c.lng.toFixed(3)}°E
                                        {c.speed ? ` · ${c.speed}kn` : ''}{c.heading != null ? ` · HDG ${c.heading}°` : ''}
                                    </div>
                                </div>
                                <span style={{ color: CONTACT_COLOR[c.type], fontSize: 7, background: `${CONTACT_COLOR[c.type]}18`, border: `1px solid ${CONTACT_COLOR[c.type]}44`, borderRadius: 2, padding: '1px 3px' }}>{c.type}</span>
                                <button onClick={() => onRemove(c.id)} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10, lineHeight: 1 }}>✕</button>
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
                        <button onClick={submit} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(0,170,255,0.12)', border: '1px solid rgba(0,170,255,0.35)', borderRadius: 3, color: '#00aaff', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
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

function MissionPanel({ waypoints, onAdd, onRemove, onClear }: { waypoints: Waypoint[]; onAdd: (w: Omit<Waypoint, 'id'>) => void; onRemove: (id: string) => void; onClear: () => void }) {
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

// ══════════════════════════════════════════════════════════════════════════════
//  §19  INTEL FEED PANEL
// ══════════════════════════════════════════════════════════════════════════════

const PRIO_COLOR: Record<IntelItem['priority'], string> = { LOW: '#22ff88', MEDIUM: '#ffd700', HIGH: '#ff8800', FLASH: '#ff2244' };
const DEMO_INTEL: IntelItem[] = [
    { id: '1', time: '19:42', priority: 'HIGH', category: 'SIGINT', text: 'Anomalous comms intercept bearing 142° Indian Ocean; non-standard maritime freq 156.3 MHz' },
    { id: '2', time: '19:38', priority: 'FLASH', category: 'AIS', text: 'MMSI 419087432 "MV SHADOW" dark contact detected – GPS spoofing signature confirmed' },
    { id: '3', time: '19:11', priority: 'MEDIUM', category: 'HUMINT', text: 'Source: fishing vessel crew reported unfamiliar fast-mover near Indira Point 04:00L' },
    { id: '4', time: '18:47', priority: 'LOW', category: 'OSINT', text: 'Vessel registry check: 3 vessels in EEZ with expired NOC – flagged for verification' },
];

function IntelPanel() {
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<IntelItem[]>(DEMO_INTEL);
    const [newPrio, setNewPrio] = useState<IntelItem['priority']>('MEDIUM');
    const [newCat, setNewCat] = useState('');
    const [newText, setNewText] = useState('');

    const addItem = () => {
        if (!newText.trim()) return;
        const now = new Date();
        const time = now.toISOString().slice(11, 16);
        setItems(prev => [{ id: crypto.randomUUID(), time, priority: newPrio, category: newCat || 'MISC', text: newText }, ...prev]);
        setNewText(''); setNewCat('');
    };

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#ff8800', border: '1px solid rgba(255,136,0,0.3)' }}>
                ◈ INTEL {items.some(i => i.priority === 'FLASH') ? <span style={{ color: '#ff2244', fontSize: 7, border: '1px solid #ff224455', borderRadius: 2, padding: '0 3px', marginLeft: 2 }}>FLASH</span> : ''} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 320, maxHeight: 380 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Intel Feed</div>
                    <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                        {items.map(item => (
                            <div key={item.id} className="px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                <div className="flex items-center gap-1.5 mb-0.5">
                                    <span className="text-zinc-600 tabular-nums">{item.time}</span>
                                    <span style={{ color: PRIO_COLOR[item.priority], fontSize: 7, fontWeight: 700, border: `1px solid ${PRIO_COLOR[item.priority]}44`, borderRadius: 2, padding: '0 3px' }}>{item.priority}</span>
                                    <span className="text-zinc-500 text-[7px]">{item.category}</span>
                                </div>
                                <div className="text-zinc-300 leading-snug">{item.text}</div>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-3 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Log Report</div>
                        <div className="flex gap-1 mb-1.5">
                            {(['LOW', 'MEDIUM', 'HIGH', 'FLASH'] as IntelItem['priority'][]).map(p => (
                                <button key={p} onClick={() => setNewPrio(p)} style={{ cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2, fontFamily: '"Courier New",monospace', fontSize: 6.5, fontWeight: 700, color: PRIO_COLOR[p], background: newPrio === p ? `${PRIO_COLOR[p]}18` : 'transparent', border: `1px solid ${newPrio === p ? PRIO_COLOR[p] + '55' : 'rgba(255,255,255,0.07)'}` }}>{p}</button>
                            ))}
                        </div>
                        <input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="Category" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <textarea value={newText} onChange={e => setNewText(e.target.value)} placeholder="Intel text…" rows={2} style={{ width: '100%', marginBottom: 6, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'vertical' }} />
                        <button onClick={addItem} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(255,136,0,0.10)', border: '1px solid rgba(255,136,0,0.35)', borderRadius: 3, color: '#ff8800', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>+ LOG REPORT</button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §20  METOC PANEL
// ══════════════════════════════════════════════════════════════════════════════

const BEAUFORT: Record<number, string> = { 0: 'Calm', 1: 'Light air', 2: 'Light breeze', 3: 'Gentle', 4: 'Moderate', 5: 'Fresh', 6: 'Strong', 7: 'Near gale', 8: 'Gale', 9: 'Severe gale', 10: 'Storm', 11: 'Violent', 12: 'Hurricane' };

function MetocPanel() {
    const [open, setOpen] = useState(false);
    const [bf, setBf] = useState(4);
    const [vis, setVis] = useState(8);
    const [waveH, setWaveH] = useState(1.8);

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#44ffee', border: '1px solid rgba(68,255,238,0.3)' }}>
                ⛅ METOC {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 240 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>METOC Status</div>
                    <div className="px-3 py-2 grid gap-1.5">
                        {[
                            ['BEAUFORT', `${bf} – ${BEAUFORT[bf]}`, '#44ffee'],
                            ['WAVE HGT', `${waveH.toFixed(1)} m`, '#00aaff'],
                            ['VISIBILITY', `${vis} nm`, vis < 3 ? '#ff4444' : '#22ff88'],
                        ].map(([k, v, c]) => (
                            <div key={k as string} className="flex justify-between">
                                <span className="text-zinc-600 text-[7px] tracking-wider">{k as string}</span>
                                <span style={{ color: c as string, fontWeight: 700, fontSize: 9 }}>{v as string}</span>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Adjust</div>
                        {[['Beaufort', bf, 0, 12, 1, '#44ffee', setBf], ['Vis nm', vis, 0, 30, 1, '#22ff88', setVis], ['Wave m', waveH, 0, 15, 0.1, '#00aaff', setWaveH]].map(([label, val, min, max, step, col, setter]) => (
                            <label key={label as string} className="flex justify-between mb-1 text-zinc-500">
                                {/* <span>{label as string} <span style={{ color: col as string }}>{typeof val === 'number' ? (step as number) < 1 ? (val as number).toFixed(1) : val : val}</span></span> */}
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
//  §21  SITREP PANEL
// ══════════════════════════════════════════════════════════════════════════════

function SitrepPanel({ contacts, waypoints, threatcon }: { contacts: Contact[]; waypoints: Waypoint[]; threatcon: ThreatCon }) {
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState(false);

    const sitrep = useMemo(() => {
        const now = new Date();
        const utc = now.toISOString().slice(0, 19).replace('T', ' ') + 'Z';
        const hostile = contacts.filter(c => c.type === 'HOSTILE');
        const unknown = contacts.filter(c => c.type === 'UNKNOWN');
        const friend = contacts.filter(c => c.type === 'FRIEND');
        return `SITREP – INDIAN COAST GUARD COP\nDTG: ${utc}\nTHREATCON: ${threatcon}\n──────────────────────────────\nSITUATION:\n${friend.length} FRIENDLY assets tracked.\n${unknown.length} UNKNOWN contacts require ID.\n${hostile.length > 0 ? `${hostile.length} HOSTILE contacts – immediate action.` : 'No confirmed hostile contacts.'}\n\nFRIENDLY ASSETS:\n${friend.length ? friend.map(c => `  - ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E`).join('\n') : '  None tracked.'}\n\nUNKNOWN/HOSTILE:\n${[...unknown, ...hostile].length ? [...unknown, ...hostile].map(c => `  [${c.type}] ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E`).join('\n') : '  None.'}\n\nMISSION WAYPOINTS: ${waypoints.length}\n${waypoints.map((w, i) => `  WP${i + 1}: ${w.name}  ${w.lat.toFixed(4)}°N ${w.lng.toFixed(4)}°E`).join('\n') || '  No active mission.'}\n──────────────────────────────\nEND SITREP`;
    }, [contacts, waypoints, threatcon]);

    const copy = () => { navigator.clipboard.writeText(sitrep).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); };

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#bb44ff', border: '1px solid rgba(187,68,255,0.3)' }}>
                ≡ SITREP {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 360 }} className="font-mono text-[8.5px]">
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
//  §22  RANGE RINGS  (v6 NEW)
//  Concentric NM rings rendered as GeoJSON circles on the map.
//  Default center = current map center; interval & count configurable.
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

function RangeRingsPanel({ cfg, setCfg, center, mapCenter }: {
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

// ══════════════════════════════════════════════════════════════════════════════
//  §23  QUICK NAV PRESETS  (v6 NEW)
//  One-click fly-to for Indian maritime theatres.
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
    const [open, setOpen] = useState(false);
    const [bookmarks, setBookmarks] = useState<MapBookmark[]>([]);

    const flyTo = (p: NavPreset) => {
        map?.flyTo({ center: p.center, zoom: p.zoom, duration: 1800 });
        setOpen(false);
    };

    const addBookmark = () => {
        if (!map) return;
        const c = map.getCenter();
        const name = `BKM-${bookmarks.length + 1} ${new Date().toISOString().slice(11, 16)}`;
        setBookmarks(prev => [...prev, { id: crypto.randomUUID(), name, center: [c.lng, c.lat], zoom: map.getZoom(), timestamp: Date.now() }]);
    };

    const flyToBookmark = (b: MapBookmark) => {
        map?.flyTo({ center: b.center, zoom: b.zoom, duration: 1500 });
        setOpen(false);
    };

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ top: '25px', left: '8px' }}>
            {/* This is a compact nav button row */}
            <div style={{ ...HUDBOX, display: 'none' }} />
            {/* Quick nav lives in a collapsible under the map center HUD */}
            <div style={{ position: 'absolute', top: 74, left: 0 }}>
                <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 4, padding: '3px 8px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.12em', color: '#555', border: '1px solid rgba(255,255,255,0.08)' }}>
                    ↗ NAV {open ? '▲' : '▼'}
                </button>
                {open && (
                    <div style={{ ...HUDBOX, marginTop: 2, minWidth: 168 }} className="font-mono text-[7.5px]">
                        <div className="px-2 pt-2 pb-1 text-[6.5px] tracking-widest text-zinc-600 uppercase">Theatre Presets</div>
                        {NAV_PRESETS.map(p => (
                            <button key={p.label} onClick={() => flyTo(p)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '3px 8px', fontFamily: '"Courier New",monospace', fontSize: 7.5, color: p.color, background: 'transparent', border: 'none', cursor: 'pointer', letterSpacing: '.06em' }}
                                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                ↗ {p.label}
                            </button>
                        ))}
                        <div className="px-2 pt-1.5 pb-1 border-t text-[6.5px] tracking-widest text-zinc-600 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Bookmarks</div>
                        {bookmarks.map(b => (
                            <div key={b.id} className="flex items-center">
                                <button onClick={() => flyToBookmark(b)} style={{ flex: 1, textAlign: 'left', padding: '2px 8px', fontFamily: '"Courier New",monospace', fontSize: 7.5, color: '#aaa', background: 'transparent', border: 'none', cursor: 'pointer' }}
                                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                    ✦ {b.name}
                                </button>
                                <button onClick={() => setBookmarks(p => p.filter(x => x.id !== b.id))} style={{ padding: '2px 6px', color: '#ff4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: 9 }}>✕</button>
                            </div>
                        ))}
                        <div className="px-2 pb-2 pt-1 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                            <button onClick={addBookmark} style={{ width: '100%', padding: '3px', fontFamily: '"Courier New",monospace', fontSize: 7, color: '#555', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 3, cursor: 'pointer' }}>+ BOOKMARK CURRENT VIEW</button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §24  COORDINATE CONVERTER HUD  (v6 NEW)
//  Click on the cursor coordinate to switch between DD / DMS / MGRS approx.
// ══════════════════════════════════════════════════════════════════════════════

type CoordFmt = 'DD' | 'DMS';

function CoordDisplay({ lat, lng }: { lat: number; lng: number }) {
    const [fmt, setFmt] = useState<CoordFmt>('DD');

    const dd = `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lng).toFixed(5)}°${lng >= 0 ? 'E' : 'W'}`;
    const dms = `${toDMS(lat, 'lat')}  ${toDMS(lng, 'lng')}`;
    const display = fmt === 'DD' ? dd : dms;

    return (
        <button
            onClick={() => setFmt(f => f === 'DD' ? 'DMS' : 'DD')}
            title={`Switch to ${fmt === 'DD' ? 'DMS' : 'DD'} format`}
            style={{ cursor: 'pointer', background: 'none', border: 'none', padding: 0, textAlign: 'left', fontFamily: 'inherit' }}>
            <div className="text-zinc-300 tabular-nums" style={{ fontSize: 8.5 }}>{display}</div>
            <div style={{ fontSize: 6.5, color: '#333', marginTop: 1 }}>{fmt} · click to toggle</div>
        </button>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §25  MAP EXPORT  (v6 NEW)
//  Triggers MapLibre canvas.toBlob() and downloads a PNG screenshot.
// ══════════════════════════════════════════════════════════════════════════════

function exportMapPNG(map: maplibregl.Map) {
    map.once('render', () => {
        const canvas = map.getCanvas();
        canvas.toBlob(blob => {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `COP_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`;
            a.click();
            URL.revokeObjectURL(url);
        });
    });
    map.triggerRepaint();
}

// ══════════════════════════════════════════════════════════════════════════════
//  §26  NIGHT VISION MODE  (v6 NEW)
//  Applies a phosphor-green tint overlay and dims raster layers.
// ══════════════════════════════════════════════════════════════════════════════

function useNightVision(map: maplibregl.Map | null) {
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

// ══════════════════════════════════════════════════════════════════════════════
//  §27  ROE / ALERT ZONE OVERLAY  (v6 NEW)
//  Named colored polygon overlays for ROE sectors (GREEN / AMBER / RED).
// ══════════════════════════════════════════════════════════════════════════════

type ROELevel = 'GREEN' | 'AMBER' | 'RED';
const ROE_COLOR: Record<ROELevel, string> = { GREEN: '#22ff88', AMBER: '#ffd700', RED: '#ff2244' };
interface ROEZone { id: string; name: string; level: ROELevel; feature: GeoJSON.Feature; }

const ROE_SRC = 'src-roe-zones';

function useROEZones(map: maplibregl.Map | null) {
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

function ROEPanel({ zones, onRemove }: { zones: ROEZone[]; onRemove: (id: string) => void }) {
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

// ══════════════════════════════════════════════════════════════════════════════
//  §28a  NAUTICAL OVERLAY PANEL  (v7 NEW)
//  5 nautical chart overlays useful to Indian Coast Guard
// ══════════════════════════════════════════════════════════════════════════════

interface NauticalOverlaySpec {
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
const NAUTICAL_OVERLAYS: NauticalOverlaySpec[] = [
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

function useNauticalOverlays(map: maplibregl.Map | null) {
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

function NauticalOverlayPanel({ active, onToggle, style, setStyle }: { active: Record<string, boolean>; onToggle: (id: string) => void, style: string, setStyle: (s: string) => void }) {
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

// ══════════════════════════════════════════════════════════════════════════════
//  §28b  WEATHER SATELLITE OVERLAY  (v8 FIX)
//  All overlays now use reliably public, CORS-unrestricted tile endpoints:
//   radar        → RainViewer live radar (timestamp fetched from API)
//   precipitation → RainViewer forecast radar (latest past frame reused)
//   clouds        → RainViewer satellite cloud coverage tiles
//   wind          → Windy / OpenWeatherMap wind-new via CORS proxy fallback
//   sst           → NASA GIBS MODIS SST (TERRA, daily composite, WMS-WMTS)
// ══════════════════════════════════════════════════════════════════════════════

type WeatherLayerType = 'radar' | 'clouds' | 'wind' | 'sst' | 'precipitation';

const WEATHER_LAYERS: { id: WeatherLayerType; label: string; color: string; desc: string }[] = [
    { id: 'radar', label: 'Weather Radar', color: '#22ff88', desc: 'Live precipitation radar (RainViewer)' },
    { id: 'precipitation', label: 'Precipitation', color: '#00aaff', desc: '3h precipitation forecast overlay (RainViewer)' },
    { id: 'clouds', label: 'Cloud Cover', color: '#aaaaaa', desc: 'Satellite cloud coverage (RainViewer)' },
    { id: 'wind', label: 'Wind Barbs', color: '#ffd700', desc: 'Surface wind speed & direction (Windy tiles)' },
    { id: 'sst', label: 'Sea Surface Temp', color: '#ff5500', desc: 'SST thermal layer (NASA GIBS MODIS)' },
];

/** Build the tile URL for each weather overlay given optional RainViewer frames */
function buildWeatherTileUrl(id: WeatherLayerType, radarFrames: string[]): string {
    const latest = radarFrames[radarFrames.length - 1] ?? '';
    const prev = radarFrames[radarFrames.length - 2] ?? latest;
    switch (id) {
        case 'radar':
            // Latest frame at colorScheme=4, smooth+snow options
            return latest
                ? `https://tilecache.rainviewer.com${latest}/256/{z}/{x}/{y}/4/1_1.png`
                : '';
        case 'precipitation':
            // Use the second-to-last frame as a "recent" forecast differentiator
            return prev
                ? `https://tilecache.rainviewer.com${prev}/256/{z}/{x}/{y}/4/1_1.png`
                : '';
        case 'clouds':
            // RainViewer satellite cloud coverage (uses /v2/satellite path)
            return 'https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png';
        case 'wind':
            // Windy free wind tiles (no key needed for raster overview tiles)
            // Fallback: NOAA global wind composite as WMS through public endpoint
            return 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png';
        case 'sst':
            // NASA GIBS WMTS – MODIS Terra SST daily, EPSG:3857
            return 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_L3_SST_MidIR_9km_Night_Daily/default/2024-01-01/GoogleMapsCompatible_Level7/{z}/{y}/{x}.jpg';
        default:
            return '';
    }
}

const WEATHER_OPACITY: Record<WeatherLayerType, number> = {
    radar: 0.70, precipitation: 0.60, clouds: 0.50, wind: 0.65, sst: 0.55,
};

function useWeatherOverlays(map: maplibregl.Map | null) {
    const [active, setActive] = useState<Record<string, boolean>>(() =>
        Object.fromEntries(WEATHER_LAYERS.map(l => [l.id, false]))
    );
    const [radarFrames, setRadarFrames] = useState<string[]>([]);
    const added = useRef<Set<string>>(new Set());
    const activeRef = useRef(active);
    activeRef.current = active;

    // Fetch RainViewer manifest on mount → extract radar path array
    useEffect(() => {
        fetch('https://api.rainviewer.com/public/weather-maps.json')
            .then(r => r.json())
            .then(d => {
                const frames: string[] = (d?.radar?.past ?? []).map((f: { path: string }) => f.path).filter(Boolean);
                if (frames.length) setRadarFrames(frames);
            })
            .catch(() => { /* silently fail – tile sources will simply be empty */ });
    }, []);

    // When radarFrames update and radar/precipitation layers already added, update their sources
    useEffect(() => {
        if (!map || !radarFrames.length) return;
        (['radar', 'precipitation'] as WeatherLayerType[]).forEach(id => {
            if (!added.current.has(id)) return;
            const url = buildWeatherTileUrl(id, radarFrames);
            if (!url) return;
            try {
                const src = map.getSource(`weather-src-${id}`) as maplibregl.RasterTileSource | undefined;
                if (src && 'setTiles' in src) (src as { setTiles: (t: string[]) => void }).setTiles([url]);
            } catch { /* ignore */ }
        });
    }, [map, radarFrames]);

    const toggle = useCallback((id: WeatherLayerType) => {
        if (!map) return;
        const srcId = `weather-src-${id}`;
        const lyrId = `weather-lyr-${id}`;

        setActive(prev => {
            const nextVal = !prev[id];
            const next = { ...prev, [id]: nextVal };

            if (!added.current.has(id)) {
                const url = buildWeatherTileUrl(id, radarFrames);
                if (!url) {
                    // No URL yet (radar frames not fetched); add placeholder so toggling works when ready
                    try {
                        map.addSource(srcId, { type: 'raster', tiles: ['https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png'], tileSize: 256, maxzoom: 12 });
                        map.addLayer({ id: lyrId, type: 'raster', source: srcId, paint: { 'raster-opacity': WEATHER_OPACITY[id] } });
                    } catch { /* already exists */ }
                } else {
                    try {
                        map.addSource(srcId, { type: 'raster', tiles: [url], tileSize: 256, maxzoom: 12 });
                        map.addLayer({ id: lyrId, type: 'raster', source: srcId, paint: { 'raster-opacity': WEATHER_OPACITY[id] } });
                    } catch { /* already exists */ }
                }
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
    const [open, setOpen] = useState(false);
    const anyActive = Object.values(active).some(Boolean);
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: anyActive ? '#22ff88' : '#444', border: `1px solid ${anyActive ? 'rgba(34,255,136,0.45)' : 'rgba(255,255,255,0.1)'}` }}>
                ☁ METSAT {anyActive && <span style={{ color: '#22ff88', fontSize: 7, marginLeft: 2 }}>●</span>} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 250 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Weather Satellite Overlays</div>
                    {WEATHER_LAYERS.map(l => (
                        <div key={l.id} className="flex items-start gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                            <ToggleSwitch on={active[l.id]} onClick={() => onToggle(l.id as WeatherLayerType)} />
                            <div className="flex-1">
                                <div style={{ color: active[l.id] ? l.color : '#666', fontSize: 8.5, fontWeight: 700 }}>{l.label}</div>
                                <div style={{ color: '#444', fontSize: 7 }}>{l.desc}</div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §28c  GEOFENCE ZONE MANAGER  (v8: right-click context menu support)
//  Drawn zones typed with military zone categories, stored in session or flagged permanent
// ══════════════════════════════════════════════════════════════════════════════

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

function useGeoZones(map: maplibregl.Map | null) {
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

interface ZoneCtxMenuState {
    x: number; y: number;
    feature: GeoJSON.Feature;
}

function ZoneContextMenu({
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

function GeoZonePanel({ zones, onAdd, onRemove, lastDrawnFeature }: {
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

// ══════════════════════════════════════════════════════════════════════════════
//  §28d  RIGHT DETAIL SIDEBAR  (v7 NEW)
//  Slides in when an element is clicked, showing full details
// ══════════════════════════════════════════════════════════════════════════════

interface SidebarFeature {
    type: 'poi' | 'zone' | 'contact' | 'waypoint' | 'geozone' | 'drawn';
    label: string; name: string; properties: Record<string, string>;
    lngLat?: { lat: number; lng: number };
}

function DetailSidebar({ feature, onClose }: { feature: SidebarFeature | null; onClose: () => void }) {
    if (!feature) return null;
    const p = feature.properties;
    const rows = Object.entries(p).filter(([k]) => !k.startsWith('_') && k !== 'color' && k !== 'icon');
    return (
        <div className="absolute right-0 top-0 bottom-0 z-40 pointer-events-auto" style={{ width: 280, background: 'rgba(4,10,8,0.97)', borderLeft: '1px solid rgba(34,255,136,0.18)', backdropFilter: 'blur(8px)', display: 'flex', flexDirection: 'column', fontFamily: '"Courier New",monospace' }}>
            {/* Header */}
            <div style={{ padding: '12px 14px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <div>
                    <div style={{ fontSize: 7, letterSpacing: '.2em', color: '#22ff88', textTransform: 'uppercase', marginBottom: 3 }}>{feature.label}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', lineHeight: 1.3 }}>{feature.name}</div>
                </div>
                <button onClick={onClose} style={{ cursor: 'pointer', color: '#555', background: 'none', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 3, padding: '2px 6px', fontFamily: '"Courier New",monospace', fontSize: 11 }}>✕</button>
            </div>
            {/* Coordinates */}
            {feature.lngLat && (
                <div style={{ padding: '8px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(34,255,136,0.04)' }}>
                    <div style={{ fontSize: 7, letterSpacing: '.15em', color: '#22ff88', marginBottom: 2, textTransform: 'uppercase' }}>Position</div>
                    <div style={{ color: '#22ff88', fontSize: 9.5, fontWeight: 700 }}>
                        {Math.abs(feature.lngLat.lat).toFixed(5)}°{feature.lngLat.lat >= 0 ? 'N' : 'S'} &nbsp;·&nbsp; {Math.abs(feature.lngLat.lng).toFixed(5)}°{feature.lngLat.lng >= 0 ? 'E' : 'W'}
                    </div>
                    <div style={{ color: '#333', fontSize: 7.5, marginTop: 1 }}>WGS-84 · Click to copy</div>
                </div>
            )}
            {/* Properties */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
                <div style={{ padding: '4px 14px 6px', fontSize: 7, letterSpacing: '.15em', color: '#444', textTransform: 'uppercase' }}>Properties</div>
                {rows.map(([k, v]) => v ? (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '4px 14px', borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                        <span style={{ fontSize: 7.5, color: '#555', textTransform: 'uppercase', letterSpacing: '.08em', flexShrink: 0, marginRight: 10 }}>{k.replace(/_/g, ' ')}</span>
                        <span style={{ fontSize: 8.5, color: '#bbb', textAlign: 'right', wordBreak: 'break-all' }}>{v}</span>
                    </div>
                ) : null)}
            </div>
            {/* Actions */}
            <div style={{ padding: '10px 14px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {feature.lngLat && (
                    <button onClick={() => navigator.clipboard.writeText(`${feature.lngLat!.lat.toFixed(6)},${feature.lngLat!.lng.toFixed(6)}`)} style={{ cursor: 'pointer', padding: '4px 8px', background: 'rgba(34,255,136,0.08)', border: '1px solid rgba(34,255,136,0.25)', borderRadius: 3, color: '#22ff88', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                        📋 COPY COORDINATES
                    </button>
                )}
                <button onClick={onClose} style={{ cursor: 'pointer', padding: '4px 8px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 3, color: '#555', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                    CLOSE PANEL
                </button>
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §28e  COORD COPY / LOCATION DROP TOOL  (v7 NEW)
//  Two special cursor modes: copy coords to clipboard, or drop a named pin
// ══════════════════════════════════════════════════════════════════════════════

type SpecialCursorMode = 'coord-copy' | 'loc-drop' | null;

interface DroppedPin { id: string; lat: number; lng: number; label: string; time: string; }
const DROPPED_SRC = 'src-dropped-pins';   // kept for legacy ref; not used for rendering anymore

/** Creates the teardrop SVG string for a location marker */
function pinSVG(label: string): string {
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
function useDroppedPins(map: maplibregl.Map | null) {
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

// ══════════════════════════════════════════════════════════════════════════════
//  §28f  GLOBAL BOUNDARY TOGGLE  (v7 NEW)
//  Show all boundaries globally vs only India-relevant boundaries
// ══════════════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════════
//  §28f  THREE-WAY DISPLAY MODE  (v11 NEW)
//  only-india  → Show only Indian features; hide all foreign zones
//  india-centric → Indian layers vivid; foreign dimmed (v10 default refactored)
//  global      → All layers equal opacity
// ══════════════════════════════════════════════════════════════════════════════

export type DisplayMode = 'only-india' | 'india-centric' | 'global';

function useDisplayMode(map: maplibregl.Map | null, ready: boolean) {
    const [mode, setMode] = useState<DisplayMode>('india-centric');

    useEffect(() => {
        if (!map || !ready) return;

        LAYER_SPECS.filter(s => s.kind === 'zone').forEach(sp => {
            const lineId = `lyr-${sp.srcId}-line`;
            const fillId = `lyr-${sp.srcId}-fill`;

            if (sp.indiaOwned) {
                // India-owned zones always render at full prominence
                if (map.getLayer(lineId)) {
                    try { map.setFilter(lineId, null); } catch { /* */ }
                    map.setPaintProperty(lineId, 'line-opacity', 0.72);
                }
                if (sp.fill && map.getLayer(fillId)) {
                    try { map.setFilter(fillId, null); } catch { /* */ }
                    map.setPaintProperty(fillId, 'fill-opacity', sp.fillAlpha ?? 0.06);
                }
            } else {
                // Multi-country layers respond to display mode
                if (mode === 'only-india') {
                    // Filter: show only features matching India
                    if (map.getLayer(lineId)) {
                        try { map.setFilter(lineId, INDIA_EXPR as maplibregl.FilterSpecification); } catch { /* */ }
                        map.setPaintProperty(lineId, 'line-opacity', 0.72);
                    }
                    if (sp.fill && map.getLayer(fillId)) {
                        try { map.setFilter(fillId, INDIA_EXPR as maplibregl.FilterSpecification); } catch { /* */ }
                        map.setPaintProperty(fillId, 'fill-opacity', sp.fillAlpha ?? 0.07);
                    }
                } else if (mode === 'india-centric') {
                    if (map.getLayer(lineId)) {
                        try { map.setFilter(lineId, null); } catch { /* */ }
                        map.setPaintProperty(lineId, 'line-opacity',
                            ['case', INDIA_EXPR, 0.65, 0.12] as maplibregl.ExpressionSpecification);
                    }
                    if (sp.fill && map.getLayer(fillId)) {
                        try { map.setFilter(fillId, null); } catch { /* */ }
                        map.setPaintProperty(fillId, 'fill-opacity',
                            ['case', INDIA_EXPR, sp.fillAlpha ?? 0.06, 0.006] as maplibregl.ExpressionSpecification);
                    }
                } else { // global
                    if (map.getLayer(lineId)) {
                        try { map.setFilter(lineId, null); } catch { /* */ }
                        map.setPaintProperty(lineId, 'line-opacity', 0.42);
                    }
                    if (sp.fill && map.getLayer(fillId)) {
                        try { map.setFilter(fillId, null); } catch { /* */ }
                        map.setPaintProperty(fillId, 'fill-opacity',
                            ['case', INDIA_EXPR,
                                sp.fillAlpha ?? 0.06,
                                (sp.fillAlpha ?? 0.06) * 0.55,
                            ] as maplibregl.ExpressionSpecification);
                    }
                }
            }
        });
    }, [map, ready, mode]);

    return { mode, setMode };
}

// ══════════════════════════════════════════════════════════════════════════════
//  §28g  ADVERSARIAL BOUNDARY DIFFERENTIATION  (v7 NEW)
//  IMBL (International Maritime Boundary Line) shown in distinct red/hostile style
//  India boundaries: bright cyan/green. Adversarial: red/orange pulse.
// ══════════════════════════════════════════════════════════════════════════════

// IMBL is the adversarial boundary - already marked as red (#ff2244) in LAYER_SPECS
// Additional visual differentiation happens in applyZoneLayers via INDIA_EXPR
// This is handled by the existing color logic + indiaOwned flag

// ══════════════════════════════════════════════════════════════════════════════
//  §28h  5 MILITARY-GRADE FEATURES  (v7 NEW)
// ══════════════════════════════════════════════════════════════════════════════

// --- 1. THREAT VECTOR PROJECTOR ---
// Projects heading/speed vector from hostile contacts on the map
function useThreatVectors(map: maplibregl.Map | null, contacts: Contact[], enabled: boolean) {
    const srcReady = useRef(false);
    const SRC = 'src-threat-vectors';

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
                const speedKmh = (c.speed ?? 0) * 1.852; // knots → km/h
                const projKm = speedKmh * 2; // 2-hour projection
                const end = destPt([c.lng, c.lat], c.heading!, projKm);
                features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[c.lng, c.lat], end] }, properties: { name: c.name, heading: c.heading, speed: c.speed } });
                features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: end }, properties: { name: c.name } });
            });
            (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, contacts, enabled]);
}

// --- 2. EMCON / SIGINT ZONE STATUS PANEL ---
// Shows active emission control and signals intelligence collection zones

// --- 3. ASW PATROL GRID ---
// Renders anti-submarine warfare patrol sectors as a grid overlay
function useASWGrid(map: maplibregl.Map | null, enabled: boolean, center: [number, number]) {
    const srcReady = useRef(false);
    const SRC = 'src-asw-grid';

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
            if (!enabled) { (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: [] }); return; }

            // Generate 4x4 ASW patrol sectors around center
            const [cLng, cLat] = center;
            const gridSize = 2.5; // degrees
            const features: GeoJSON.Feature[] = [];
            const labels = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'JULIET', 'KILO', 'LIMA', 'MIKE', 'NOVEMBER', 'OSCAR', 'PAPA'];
            let li = 0;
            for (let row = -2; row < 2; row++) {
                for (let col = -2; col < 2; col++) {
                    const x1 = cLng + col * gridSize, x2 = cLng + (col + 1) * gridSize;
                    const y1 = cLat + row * gridSize, y2 = cLat + (row + 1) * gridSize;
                    features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]] }, properties: { type: 'sector', name: labels[li] } });
                    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [(x1 + x2) / 2, (y1 + y2) / 2] }, properties: { type: 'label', name: `ASW-${labels[li]}` } });
                    li++;
                }
            }
            (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, enabled, center]);
}

// --- 4. BEARING MEASUREMENT TOOL ---
// Persistent bearing/range lines drawn between two map points (shown as overlay)

// --- 5. SITREP TIMELINE / TRACK HISTORY ---
// Contact motion trail showing last N positions

function useContactTrails(map: maplibregl.Map | null, contacts: Contact[], enabled: boolean) {
    const srcReady = useRef(false);
    const SRC = 'src-contact-trails';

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
            // Simulate trail: extend 30nm back along reciprocal heading
            const features: GeoJSON.Feature[] = contacts
                .filter(c => c.heading != null && c.speed != null)
                .map(c => {
                    const trail: [number, number][] = [[c.lng, c.lat]];
                    const reciprocal = (c.heading! + 180) % 360;
                    for (let i = 1; i <= 5; i++) trail.push(destPt([c.lng, c.lat], reciprocal, i * 12));
                    return { type: 'Feature' as const, geometry: { type: 'LineString', coordinates: trail }, properties: { type: c.type, name: c.name } };
                });
            (map.getSource(SRC) as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features });
        };
        if (map.isStyleLoaded()) sync(); else map.once('styledata', sync);
    }, [map, contacts, enabled]);
}

// --- Military Features Control Panel ---
function MilFeaturesPanel({ contacts, mapCenter, options, onToggle }: {
    contacts: Contact[]; mapCenter: [number, number];
    options: Record<string, boolean>; onToggle: (k: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const anyActive = Object.values(options).some(Boolean);
    const OPTS: { id: string; label: string; color: string; desc: string }[] = [
        { id: 'threatVectors', label: 'Threat Vectors', color: '#ff2244', desc: '2hr projected path for HOSTILE contacts' },
        { id: 'aswGrid', label: 'ASW Patrol Grid', color: '#00c8ff', desc: 'Anti-submarine warfare sector overlay' },
        { id: 'contactTrails', label: 'Contact Trails', color: '#ffd700', desc: 'Motion history trails for tracked contacts' },
        { id: 'emconZones', label: 'EMCON Highlights', color: '#ff44cc', desc: 'Highlight emission control zones' },
        { id: 'adizBorder', label: 'ADIZ Boundary', color: '#ff9933', desc: 'Air Defense Identification Zone overlay' },
    ];
    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: anyActive ? '#ff2244' : '#444', border: `1px solid ${anyActive ? 'rgba(255,34,68,0.45)' : 'rgba(255,255,255,0.1)'}` }}>
                ⚔ MIL-FEAT {anyActive && <span style={{ color: '#ff2244', fontSize: 7, marginLeft: 2 }}>●</span>} {open ? '▲' : '▼'}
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
//  §28i  DISPLAY MODE TOGGLE WIDGET  (v11 NEW)
//  Three-way selector: ONLY-INDIA | INDIA-CENTRIC | GLOBAL
// ══════════════════════════════════════════════════════════════════════════════

interface DisplayModeOption { key: DisplayMode; short: string; full: string; col: string; tip: string; }
const DISPLAY_MODES: DisplayModeOption[] = [
    { key: 'only-india',     short: 'IND ONLY',   full: 'Only India',      col: '#ff9933', tip: 'Show Indian maritime elements only — all foreign zones hidden' },
    { key: 'india-centric',  short: 'IND-CENTRIC', full: 'India-Centric',  col: '#22ff88', tip: 'Indian layers prominent; foreign zones dimmed' },
    { key: 'global',         short: 'GLOBAL',      full: 'Global',         col: '#1AAFDC', tip: 'All layers at equal opacity — global view' },
];

function DisplayModeToggle({ mode, onChange }: { mode: DisplayMode; onChange: (m: DisplayMode) => void }) {
    return (
        <div style={{ position: 'absolute', top: '8px', left: '50%', transform: 'translateX(-50%)', zIndex: 30, pointerEvents: 'auto' }}>
            <div style={{ ...HUDBOX, display: 'flex', padding: '3px', gap: 2, border: '1px solid rgba(34,255,136,0.20)' }}>
                {/* Left accent bar */}
                <div style={{ width: 2, borderRadius: 1, background: DISPLAY_MODES.find(m2 => m2.key === mode)?.col ?? '#22ff88', transition: 'background 0.2s', alignSelf: 'stretch', flexShrink: 0 }} />
                {DISPLAY_MODES.map(m2 => {
                    const isActive = mode === m2.key;
                    return (
                        <button key={m2.key} title={m2.tip} onClick={() => onChange(m2.key)}
                            style={{
                                cursor: 'pointer',
                                padding: '4px 11px',
                                fontFamily: '"Courier New",monospace',
                                fontSize: 7.5,
                                letterSpacing: '.14em',
                                fontWeight: 700,
                                color: isActive ? m2.col : '#2a3a2e',
                                background: isActive ? `${m2.col}18` : 'transparent',
                                border: `1px solid ${isActive ? m2.col + '55' : 'transparent'}`,
                                borderRadius: 2,
                                transition: 'all 0.14s',
                                display: 'flex', alignItems: 'center', gap: 5,
                                boxShadow: isActive ? `0 0 10px ${m2.col}22` : 'none',
                            }}>
                            <span style={{
                                width: 5, height: 5, borderRadius: 1, flexShrink: 0,
                                background: isActive ? m2.col : '#1a2a20',
                                boxShadow: isActive ? `0 0 5px ${m2.col}` : 'none',
                                transition: 'all 0.14s',
                            }} />
                            {m2.short}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  §28  MAIN MAP COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?: [number, number];
    zoom?: number;
    showControls?: boolean;
    showGrid?: boolean;
}

interface TacticalMaritimeMapStyles {
    name: string;
    style: string;
    label?: string;
}

const STYLES: TacticalMaritimeMapStyles[] = [
    { name: 'satellite', style: 'https://api.maptiler.com/maps/hybrid-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Satellite' },
    { name: 'streets', style: 'https://api.maptiler.com/maps/streets-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Streets' },
    { name: 'topo', style: 'https://api.maptiler.com/maps/topo-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Topographic' },
    { name: 'darkmatter', style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json', label: 'Dark Matter' },
    { name: 'outdoor', style: 'https://api.maptiler.com/maps/outdoor-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Outdoor' },
    { name: 'backdrop', style: 'https://api.maptiler.com/maps/backdrop-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Backdrop' },
    { name: 'dataviz', style: 'https://api.maptiler.com/maps/dataviz-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Visual' },
    { name: 'hillside', style: 'https://api.maptiler.com/maps/landscape-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Hill' },
];

// ══════════════════════════════════════════════════════════════════════════════
//  DISPLAY MODE HOOK & COMPONENT  (v11 NEW: ONLY-INDIA, INDIA-CENTRIC, GLOBAL)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Display Mode hook – controls layer opacity based on India ownership
 *   ONLY-INDIA:    Hide all foreign layers, show India only
 *   INDIA-CENTRIC: Show all, but India vivid/big, foreign dimmed
 *   GLOBAL:        Show all with equal opacity
 */
function useDisplayMode(map: maplibregl.Map | null) {
    const [displayMode, setDisplayMode] = useState<DisplayMode>('INDIA-CENTRIC');

    const applyMode = useCallback((mode: DisplayMode) => {
        if (!map || !map.isStyleLoaded()) return;
        
        LAYER_SPECS.forEach(sp => {
            if (sp.kind === 'zone') {
                const layerIds = [`lyr-${sp.srcId}-fill`, `lyr-${sp.srcId}-line`];
                layerIds.forEach(id => {
                    if (!map.getLayer(id)) return;
                    
                    if (mode === 'ONLY-INDIA') {
                        // Show only India-owned layers
                        const showLayer = sp.indiaOwned ?? false;
                        map.setLayoutProperty(id, 'visibility', showLayer ? 'visible' : 'none');
                    } else if (mode === 'INDIA-CENTRIC') {
                        // Show all, India prominent
                        map.setLayoutProperty(id, 'visibility', 'visible');
                        if (id.includes('-fill')) {
                            const opacity = sp.indiaOwned ? (sp.fillAlpha ?? 0.05) * 2.0 : (sp.fillAlpha ?? 0.05) * 0.5;
                            map.setPaintProperty(id, 'fill-opacity', opacity);
                        } else if (id.includes('-line')) {
                            const opacity = sp.indiaOwned ? 0.95 : 0.35;
                            map.setPaintProperty(id, 'line-opacity', opacity);
                        }
                    } else {
                        // GLOBAL mode – equal opacity
                        map.setLayoutProperty(id, 'visibility', 'visible');
                        if (id.includes('-fill')) {
                            map.setPaintProperty(id, 'fill-opacity', sp.fillAlpha ?? 0.05);
                        } else if (id.includes('-line')) {
                            map.setPaintProperty(id, 'line-opacity', 0.65);
                        }
                    }
                });
            } else if (sp.kind === 'poi') {
                const layerIds = [`lyr-${sp.srcId}`, `lyr-${sp.srcId}-icon`];
                layerIds.forEach(id => {
                    if (!map.getLayer(id)) return;
                    if (mode === 'ONLY-INDIA') {
                        map.setLayoutProperty(id, 'visibility', 'none');
                    } else {
                        map.setLayoutProperty(id, 'visibility', 'visible');
                        if (mode === 'INDIA-CENTRIC') {
                            const opacity = 0.75;
                            if (id.includes('circle')) map.setPaintProperty(id, 'circle-opacity', opacity);
                        }
                    }
                });
            }
        });
    }, [map]);

    useEffect(() => {
        applyMode(displayMode);
    }, [displayMode, applyMode]);

    return { displayMode, setDisplayMode };
}

/**
 * Professional Display Mode Toggle – three-way selector with tactical styling
 */
function DisplayModeToggle({ mode, onModeChange }: { mode: DisplayMode; onModeChange: (m: DisplayMode) => void }) {
    const modes: DisplayMode[] = ['ONLY-INDIA', 'INDIA-CENTRIC', 'GLOBAL'];
    const labels: Record<DisplayMode, string> = {
        'ONLY-INDIA': 'IND ONLY',
        'INDIA-CENTRIC': 'IND-CENTRIC',
        'GLOBAL': 'GLOBAL',
    };
    const descriptions: Record<DisplayMode, string> = {
        'ONLY-INDIA': 'India territorial elements only',
        'INDIA-CENTRIC': 'Indian zones prominent, others dimmed',
        'GLOBAL': 'All zones equal visibility',
    };

    return (
        <div style={{ ...HUDBOX, padding: '6px', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 160 }}>
            <div style={{ fontSize: '6.5px', letterSpacing: '.2em', color: TACTICAL_PRIMARY, textTransform: 'uppercase', fontWeight: 700 }}>
                Display Mode
            </div>
            <div style={{ display: 'flex', gap: 2 }}>
                {modes.map(m => (
                    <button
                        key={m}
                        onClick={() => onModeChange(m)}
                        style={{
                            flex: 1,
                            padding: '5px 4px',
                            background: mode === m ? `rgba(34,255,136,0.25)` : `rgba(34,255,136,0.05)`,
                            border: `1px solid ${mode === m ? TACTICAL_PRIMARY : 'rgba(34,255,136,0.15)'}`,
                            borderRadius: '1px',
                            color: mode === m ? TACTICAL_PRIMARY : 'rgba(34,255,136,0.60)',
                            fontSize: '7px',
                            fontWeight: mode === m ? 700 : 400,
                            letterSpacing: '.1em',
                            cursor: 'pointer',
                            fontFamily: '"Courier New", monospace',
                            transition: 'all 0.2s',
                            boxShadow: mode === m ? `0 0 8px rgba(34,255,136,0.25), inset 0 0 4px rgba(34,255,136,0.10)` : 'none',
                        }}
                    >
                        {labels[m]}
                    </button>
                ))}
            </div>
            <div style={{ fontSize: '6.5px', color: 'rgba(200,200,200,0.70)', fontStyle: 'italic', lineHeight: 1.3 }}>
                {descriptions[mode]}
            </div>
        </div>
    );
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
    const [style, setStyle] = useState(STYLES[0].style);
    const [showCrosshair, setShowCrosshair] = useState(true);
    const [selectedFeature, setSelectedFeature] = useState<SidebarFeature | null>(null);
    const [specialCursor, setSpecialCursor] = useState<SpecialCursorMode>(null);
    const [copyFlash, setCopyFlash] = useState(false);
    const [milOptions, setMilOptions] = useState<Record<string, boolean>>({ threatVectors: false, aswGrid: false, contactTrails: false, emconZones: false, adizBorder: false });
    // v8: right-click zone context menu
    const [zoneCtxMenu, setZoneCtxMenu] = useState<ZoneCtxMenuState | null>(null);
    const drawFeaturesRef = useRef<DrawnFeature[]>([]);
    // v10: skip style-change effect on first mount (init effect handles that)
    const isFirstStyle = useRef(true);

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

    // Night Vision
    const { nvg, setNvg } = useNightVision(ready ? mapRef.current : null);

    // Map initialization
    useEffect(() => {
        if (!cntRef.current) return;
        const map = new maplibregl.Map({
            container: cntRef.current,
            style,
            center, zoom, attributionControl: false, pitch: 0,
        });
        mapRef.current = map;

        if (showControls) map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
        map.addControl(new maplibregl.ScaleControl({ maxWidth: 160, unit: 'metric' }), 'bottom-left');
        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

        map.on('load', () => {
            map.addSource('osm-sea', { type: 'raster', tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 18, attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a>' });
            map.addLayer({ id: 'osm-sea-lyr', type: 'raster', source: 'osm-sea', paint: { 'raster-opacity': 0.68 } });
            registerPOIImages(map); // v8: register custom POI icon images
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

    // Hover tooltip
    useEffect(() => {
        if (!ready || !mapRef.current || !hoverDivRef.current) return;
        return attachHoverTooltip(mapRef.current, hoverDivRef.current);
    }, [ready]);

    // Special cursor mode – coord copy + location drop
    useEffect(() => {
        if (!ready || !mapRef.current) return;
        const map = mapRef.current;
        if (specialCursor === null) { map.getCanvas().style.cursor = ''; return; }
        map.getCanvas().style.cursor = specialCursor === 'coord-copy' ? 'crosshair' : 'cell';
    }, [ready, specialCursor]);

    // Special cursor click handler
    useEffect(() => {
        if (!ready || !mapRef.current) return;
        const map = mapRef.current;
        const handleClick = (e: maplibregl.MapMouseEvent) => {
            if (specialCursor === 'coord-copy') {
                const txt = `${e.lngLat.lat.toFixed(6)}, ${e.lngLat.lng.toFixed(6)}`;
                navigator.clipboard.writeText(txt).then(() => { setCopyFlash(true); setTimeout(() => setCopyFlash(false), 1500); });
            }
        };
        map.on('click', handleClick);
        return () => { map.off('click', handleClick); };
    }, [ready, specialCursor]);

    // ✅ v10 STYLE CHANGE EFFECT
    // - Skips first mount (init effect already handled it via map.on('load'))
    // - Re-adds OpenSeaMap source which setStyle() wipes
    // - Uses map.once('styledata') which fires reliably after setStyle() in MapLibre
    // - Sets ready=false before style change, ready=true after full setup
    useEffect(() => {
        // Skip initial mount – the init effect's map.on('load') handler already set ready=true
        if (isFirstStyle.current) { isFirstStyle.current = false; return; }
        if (!mapRef.current) return;

        const map = mapRef.current;
        setReady(false); // Pause all hooks while style is loading

        map.setStyle(style);

        // 'styledata' fires when the new style's sources & layers are committed.
        // We use it instead of 'load' because 'load' only fires once on initial load
        // for some MapLibre versions; 'styledata' is reliable for subsequent setStyle() calls.
        map.once('styledata', () => {
            // Re-add OpenSeaMap (wiped by setStyle)
            if (!map.getSource('osm-sea')) {
                map.addSource('osm-sea', {
                    type: 'raster',
                    tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
                    tileSize: 256, maxzoom: 18,
                    attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a>',
                });
                map.addLayer({ id: 'osm-sea-lyr', type: 'raster', source: 'osm-sea', paint: { 'raster-opacity': 0.68 } });
            }
            registerPOIImages(map);
            initDrawSources(map);
            map.resize();
            syncState();
            setReady(true); // Triggers all hooks (useStaticLayers, useLayerVisibility, etc.)
        });
    }, [style]);


    const { visible, visibleRef, toggle } = useLayerVisibility(ready ? mapRef.current : null);
    const loadState = useStaticLayers(ready ? mapRef.current : null, ready, visibleRef);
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
    
    // Global boundary toggle state (stub for now, will be enhanced)
    const [showGlobalBoundaries, setShowGlobalBoundaries] = useState(false);

    // v7 military features
    useThreatVectors(ready ? mapRef.current : null, contacts, milOptions.threatVectors ?? false);
    useASWGrid(ready ? mapRef.current : null, milOptions.aswGrid ?? false, [mapState.center.lng, mapState.center.lat]);
    useContactTrails(ready ? mapRef.current : null, contacts, milOptions.contactTrails ?? false);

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
            <div ref={hoverDivRef} style={{ display: 'none', position: 'absolute', pointerEvents: 'none', zIndex: 50, fontFamily: '"Courier New", monospace', background: 'rgba(4,10,8,0.96)', border: '1px solid rgba(34,255,136,0.3)', borderRadius: 4, padding: '6px 10px', minWidth: 130, maxWidth: 220, boxShadow: '0 0 18px rgba(34,255,136,0.07)' }} />

            {/* Coord copy flash feedback */}
            {copyFlash && (
                <div className="absolute z-50 pointer-events-none" style={{ top: '50%', left: '50%', transform: 'translate(-50%,-50%)', background: 'rgba(34,255,136,0.18)', border: '1px solid rgba(34,255,136,0.6)', borderRadius: 6, padding: '10px 20px', fontFamily: '"Courier New",monospace', fontSize: 10, color: '#22ff88', letterSpacing: '.15em' }}>
                    ✓ COORDINATES COPIED
                </div>
            )}

            {/* Global / India boundary toggle (top-center) – stub */}

            {/* ── TOP-LEFT: Map center + Quick Nav ─── */}
            <div className="absolute z-30 pointer-events-none" style={{ left: '8px', top: '3px' }}>
                <div style={{ ...HUDBOX, border: '1px solid rgba(34,255,136,0.22)' }} className="font-mono text-[10px] leading-relaxed px-3 py-2 pointer-events-auto">
                    <div className="text-[7.5px] tracking-[0.2em] text-emerald-700 mb-1 uppercase">◎ Map Center</div>
                    <div className="text-emerald-400">LAT <span className="text-white tabular-nums ml-1">{Math.abs(mapState.center.lat).toFixed(5)}°{mapState.center.lat >= 0 ? 'N' : 'S'}</span></div>
                    <div className="text-emerald-400">LNG <span className="text-white tabular-nums ml-1">{Math.abs(mapState.center.lng).toFixed(5)}°{mapState.center.lng >= 0 ? 'E' : 'W'}</span></div>
                    <div className="text-[7.5px] mt-1.5 tabular-nums text-emerald-900">Z {mapState.zoom.toFixed(1)} · {scale} · WGS-84</div>
                </div>
            </div>

            {/* Quick Nav */}
            {ready && <QuickNavPanel map={ready ? mapRef.current : null} />}

            {/* ── TOP-CENTER: Clock ─── */}
            <div className="absolute z-30 pointer-events-none" style={{ top: '3px', left: '50%', transform: 'translateX(-50%)', marginTop: 0 }}>
                <div style={HUDBOX} className="font-mono text-[9px] px-3 py-1.5 flex items-center gap-2 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                    <span className="text-zinc-300">{clock}</span>
                    {anyLoading && <span className="text-amber-400 animate-pulse text-[8px]">↻</span>}
                </div>
            </div>

            {/* ── TOP-RIGHT: NVG + Export + Crosshair + Special Cursor controls ─── */}
            <div className="absolute z-30 pointer-events-auto" style={{ top: '3px', right: showControls ? '92px' : '8px', maxWidth: 300 }}>
                <div style={{ ...HUDBOX, fontFamily: '"Courier New",monospace', fontSize: '8px' }} className="px-2 py-1 flex items-center gap-1.5 flex-wrap">
                    <button onClick={() => setNvg(v => !v)} title="Night Vision Mode" style={{ cursor: 'pointer', padding: '2px 6px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.08em', color: nvg ? '#22ff88' : '#444', background: nvg ? 'rgba(34,255,136,0.12)' : 'transparent', border: `1px solid ${nvg ? 'rgba(34,255,136,0.45)' : 'rgba(255,255,255,0.08)'}` }}>
                        NVG
                    </button>
                    <button onClick={() => setShowCrosshair(v => !v)} title="Toggle crosshair" style={{ cursor: 'pointer', padding: '2px 6px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.08em', color: showCrosshair ? '#22ff88' : '#444', background: showCrosshair ? 'rgba(34,255,136,0.12)' : 'transparent', border: `1px solid ${showCrosshair ? 'rgba(34,255,136,0.45)' : 'rgba(255,255,255,0.08)'}` }}>
                        ✛ XHR
                    </button>
                    <button onClick={() => setSpecialCursor(c => c === 'coord-copy' ? null : 'coord-copy')} title="Coord copy: click anywhere to copy lat/lng" style={{ cursor: 'pointer', padding: '2px 6px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.08em', color: specialCursor === 'coord-copy' ? '#ffd700' : '#444', background: specialCursor === 'coord-copy' ? 'rgba(255,215,0,0.12)' : 'transparent', border: `1px solid ${specialCursor === 'coord-copy' ? 'rgba(255,215,0,0.45)' : 'rgba(255,255,255,0.08)'}` }}>
                        ⊕ COPY
                    </button>
                    <button onClick={() => setSpecialCursor(c => c === 'loc-drop' ? null : 'loc-drop')} title="Location drop: click to place a pin" style={{ cursor: 'pointer', padding: '2px 6px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.08em', color: specialCursor === 'loc-drop' ? '#ff44cc' : '#444', background: specialCursor === 'loc-drop' ? 'rgba(255,68,204,0.12)' : 'transparent', border: `1px solid ${specialCursor === 'loc-drop' ? 'rgba(255,68,204,0.45)' : 'rgba(255,255,255,0.08)'}` }}>
                        📍 DROP
                    </button>
                    {droppedPins.length > 0 && <button onClick={clearPins} title="Clear all dropped pins" style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7, color: '#ff4444', background: 'transparent', border: '1px solid rgba(255,68,68,0.3)' }}>✕ PINS({droppedPins.length})</button>}
                    <button onClick={() => ready && mapRef.current && exportMapPNG(mapRef.current)} title="Export PNG" style={{ cursor: 'pointer', padding: '2px 6px', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.08em', color: '#555', background: 'transparent', border: '1px solid rgba(255,255,255,0.08)' }}>
                        ⬇ PNG
                    </button>
                </div>
            </div>

            {/* ── BOTTOM-LEFT: Viewport + cursor ─── */}
            <div className="absolute z-30 pointer-events-none" style={{ bottom: '36px', left: '8px' }}>
                <div style={HUDBOX} className="font-mono text-[9px] leading-relaxed px-3 py-2">
                    <div className="text-[7.5px] tracking-widest text-zinc-600 mb-1 uppercase">Viewport</div>
                    <div className="text-zinc-400">N <span className="text-white tabular-nums">{mapState.bounds.north.toFixed(3)}°</span>{'  '}S <span className="text-white tabular-nums">{mapState.bounds.south.toFixed(3)}°</span></div>
                    <div className="text-zinc-400">E <span className="text-white tabular-nums">{mapState.bounds.east.toFixed(3)}°</span>{'  '}W <span className="text-white tabular-nums">{mapState.bounds.west.toFixed(3)}°</span></div>
                    {cursor && (
                        <div className="mt-1.5 border-t pt-1.5 pointer-events-auto" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                            <div className="text-[7.5px] tracking-widest text-zinc-600 uppercase mb-0.5">Cursor</div>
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

            {/* ── DRAWING TOOLBAR ─── */}
            {ready && <Toolbar mode={drawState.mode} onMode={setMode} onClear={clearAll} showCrosshair={showCrosshair} onCrosshairToggle={() => setShowCrosshair(!showCrosshair)} />}

            {/* ── MILITARY PANELS (bottom bar) ─── */}
            <div className="absolute z-30 pointer-events-auto grid-cols-5 gap-2" style={{ bottom: '10px', right: '8px', display: 'grid', maxWidth: 'calc(100% - 16px)' }}>
                <NauticalOverlayPanel active={nauticalActive} onToggle={nauticalToggle} style={style} setStyle={setStyle} />
                <WeatherOverlayPanel active={weatherActive} onToggle={weatherToggle} />
                <GeoZonePanel zones={geoZones} onAdd={addGeoZone} onRemove={removeGeoZone} lastDrawnFeature={lastDrawnFeature} />
                <MilFeaturesPanel contacts={contacts} mapCenter={[mapState.center.lng, mapState.center.lat]} options={milOptions} onToggle={toggleMilOption} />
                {/* <ContactPanel contacts={contacts} onRemove={removeContact} onAdd={addContact} /> */}
                <MissionPanel waypoints={waypoints} onAdd={addWaypoint} onRemove={removeWaypoint} onClear={clearMission} />
                <IntelPanel />
                <MetocPanel />
                <SitrepPanel contacts={contacts} waypoints={waypoints} threatcon={threatcon} />
                <RangeRingsPanel cfg={ringCfg} setCfg={setRingCfg} center={[mapState.center.lng, mapState.center.lat]} mapCenter={mapState.center} />
                <ROEPanel zones={roeZones} onRemove={removeZone} />
            </div>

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
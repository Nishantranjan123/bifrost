'use client';

import React, {
    useEffect, useRef, useState, useCallback,
    createContext, useContext, useMemo,
} from 'react';
import maplibregl from 'maplibre-gl';

import type { LineLayerSpecification } from '@maplibre/maplibre-gl-style-spec';
import 'maplibre-gl/dist/maplibre-gl.css';
import { cn } from '@/lib/utils';

import { join } from 'path';

// ══════════════════════════════════════════════════════════════════════════════
//  § 1  TYPES
// ══════════════════════════════════════════════════════════════════════════════

export interface MapBounds {
    north: number;
    south: number;
    east: number;
    west: number;
}

export interface MapGlobalState {
    /** Geographic center of the current viewport */
    center: { lat: number; lng: number };
    /**
     * Full bounds of the current viewport — use these to decide
     * which database records (ports, vessels, zones, etc.) to render.
     */
    bounds: MapBounds;
    zoom: number;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 2  GLOBAL MAP STATE  –  Context · Provider · Hook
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

/**
 * Wrap your app (or just this component's ancestor) in MapStateProvider
 * so sibling/parent components can read live map center + bounds.
 */
export function MapStateProvider({ children }: { children: React.ReactNode }) {
    const [mapState, setMapState] = useState<MapGlobalState>(DEFAULT_STATE);
    return (
        <MapStateContext.Provider value={{ mapState, setMapState }}>
            {children}
        </MapStateContext.Provider>
    );
}

/** Read live map state from anywhere inside <MapStateProvider>. */
export function useMapGlobalState(): MapStateCtxValue {
    const ctx = useContext(MapStateContext);
    if (!ctx) throw new Error('useMapGlobalState must be used inside <MapStateProvider>');
    return ctx;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 3  GRID UTILITIES
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Returns the grid interval in decimal degrees for the given zoom level.
 * Smaller zoom → coarser grid; higher zoom → finer grid.
 */
function gridStep(zoom: number): number {
    if (zoom < 2) return 30;
    if (zoom < 3) return 15;
    if (zoom < 4) return 10;
    if (zoom < 5) return 5;
    if (zoom < 6.5) return 2;
    if (zoom < 8) return 1;
    if (zoom < 10) return 0.5;
    if (zoom < 12) return 0.25;
    if (zoom < 14) return 0.1;
    if (zoom < 16) return 0.05;
    return 0.01;
}

/** Decimal degrees → DMS string with direction letter. */
function dmsLabel(val: number, axis: 'lat' | 'lng'): string {
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const mf = (abs - d) * 60;
    const m = Math.floor(mf);
    const s = Math.round((mf - m) * 60);
    const dir = axis === 'lat'
        ? (val >= 0 ? 'N' : 'S')
        : (val >= 0 ? 'E' : 'W');
    if (m === 0 && s === 0) return `${d}°${dir}`;
    if (s === 0) return `${d}°${m}'${dir}`;
    return `${d}°${m}'${s}"${dir}`;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 4  CANVAS GRID OVERLAY COMPONENT
//       – Redraws every map move/zoom via map.project() for pixel-perfect sync
// ══════════════════════════════════════════════════════════════════════════════

function GridCanvas({ map }: { map: maplibregl.Map }) {
    const cvs = useRef<HTMLCanvasElement>(null);

    const paint = useCallback(() => {
        const el = cvs.current;
        if (!el) return;
        const ctx = el.getContext('2d');
        if (!ctx) return;

        const W = el.width;
        const H = el.height;
        ctx.clearRect(0, 0, W, H);

        const zoom = map.getZoom();
        const step = gridStep(zoom);
        const b = map.getBounds();

        const west = b.getWest();
        const east = b.getEast();
        const south = Math.max(b.getSouth(), -85.05);
        const north = Math.min(b.getNorth(), 85.05);

        // Snap grid origin to the nearest multiple of `step`
        const lng0 = Math.floor(west / step) * step;
        const lat0 = Math.floor(south / step) * step;

        // ── 1. Grid lines ─────────────────────────────────────────
        ctx.save();
        ctx.strokeStyle = 'rgba(34,255,136,0.17)';
        ctx.lineWidth = 0.75;
        ctx.setLineDash([4, 3]);

        // Vertical lines  (constant longitude)
        let lineCount = 0;
        for (
            let lng = lng0;
            lng <= east + step && lineCount < 80;
            lng = +(lng + step).toFixed(9), lineCount++
        ) {
            const top = map.project([lng, north]);
            const bot = map.project([lng, south]);
            ctx.beginPath();
            ctx.moveTo(top.x, 0);
            ctx.lineTo(bot.x, H);
            ctx.stroke();
        }

        // Horizontal lines  (constant latitude)
        lineCount = 0;
        for (
            let lat = lat0;
            lat <= north + step && lineCount < 80;
            lat = +(lat + step).toFixed(9), lineCount++
        ) {
            if (lat < -85 || lat > 85) continue;
            const lft = map.project([west, lat]);
            const rgt = map.project([east, lat]);
            ctx.beginPath();
            ctx.moveTo(0, lft.y);
            ctx.lineTo(W, rgt.y);
            ctx.stroke();
        }
        ctx.restore();

        // ── 2. Coordinate labels ──────────────────────────────────
        ctx.setLineDash([]);
        ctx.font = '9.5px "Courier New", Courier, monospace';

        const midLat = (north + south) / 2;
        const midLng = (west + east) / 2;

        // Longitude labels — rendered along bottom of canvas
        for (
            let lng = lng0;
            lng <= east + step;
            lng = +(lng + step).toFixed(9)
        ) {
            const pt = map.project([lng, midLat]);
            if (pt.x < 42 || pt.x > W - 42) continue;
            const label = dmsLabel(+lng.toFixed(8), 'lng');
            ctx.textAlign = 'center';
            ctx.lineWidth = 2.8;
            ctx.strokeStyle = 'rgba(0,0,0,0.92)';
            ctx.strokeText(label, pt.x, H - 13);
            ctx.fillStyle = 'rgba(34,255,136,1)';
            ctx.fillText(label, pt.x, H - 13);
        }

        // Latitude labels — rendered along left edge of canvas
        for (
            let lat = lat0;
            lat <= north + step;
            lat = +(lat + step).toFixed(9)
        ) {
            if (lat < -85 || lat > 85) continue;
            const pt = map.project([midLng, lat]);
            if (pt.y < 14 || pt.y > H - 28) continue;
            const label = dmsLabel(+lat.toFixed(8), 'lat');
            ctx.textAlign = 'left';
            ctx.lineWidth = 2.8;
            ctx.strokeStyle = 'rgba(0,0,0,0.92)';
            ctx.strokeText(label, 5, pt.y + 4);
            ctx.fillStyle = 'rgba(34,255,136,1)';
            ctx.fillText(label, 5, pt.y + 4);
        }
    }, [map]);

    useEffect(() => {
        const el = cvs.current;
        if (!el) return;
        const cnt = map.getContainer();

        const sync = () => {
            el.width = cnt.clientWidth;
            el.height = cnt.clientHeight;
            paint();
        };

        sync();
        map.on('move', paint);
        map.on('zoom', paint);
        map.on('resize', sync);

        return () => {
            map.off('move', paint);
            map.off('zoom', paint);
            map.off('resize', sync);
        };
    }, [map, paint]);

    return (
        <canvas
            ref={cvs}
            className="absolute inset-0 pointer-events-none"
            style={{ zIndex: 20 }}
        />
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 5  MARITIME STATIC DATA  –  Approximate Indian FIR boundaries
//       Source: ICAO ANP / DGCA India (public domain, simplified)
// ══════════════════════════════════════════════════════════════════════════════

const INDIA_FIR_GEOJSON: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
        {
            type: 'Feature',
            properties: { name: 'Mumbai FIR (VABF)', icao: 'VABF' },
            geometry: {
                type: 'Polygon',
                coordinates: [[
                    [63.0, 8.0], [63.0, 12.0], [60.0, 22.0], [60.0, 28.0],
                    [68.0, 37.5], [76.0, 37.5], [80.0, 27.0], [80.0, 22.0],
                    [77.0, 13.0], [77.0, 8.0], [63.0, 8.0],
                ]],
            },
        },
        {
            type: 'Feature',
            properties: { name: 'Chennai FIR (VOMF)', icao: 'VOMF' },
            geometry: {
                type: 'Polygon',
                coordinates: [[
                    [77.0, 8.0], [77.0, 13.0], [80.0, 22.0], [80.0, 27.0],
                    [85.0, 22.0], [90.0, 10.0], [95.0, 5.0], [85.0, 1.0],
                    [77.0, 5.0], [77.0, 8.0],
                ]],
            },
        },
        {
            type: 'Feature',
            properties: { name: 'Kolkata FIR (VECF)', icao: 'VECF' },
            geometry: {
                type: 'Polygon',
                coordinates: [[
                    [80.0, 22.0], [80.0, 27.0], [85.0, 30.0], [90.0, 28.0],
                    [97.0, 28.0], [100.0, 20.0], [95.0, 5.0], [90.0, 10.0],
                    [85.0, 22.0], [80.0, 22.0],
                ]],
            },
        },
    ],
};

// ══════════════════════════════════════════════════════════════════════════════
//  § 6  DATA FETCHING  –  Marine Regions WFS + Overpass API
// ══════════════════════════════════════════════════════════════════════════════

const MR = 'https://geo.vliz.be/geoserver/MarineRegions/ows';
const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * Fetches a bounding-box–clipped GeoJSON layer from Marine Regions WFS.
 * Marine Regions (vliz.be) enables CORS on all WFS endpoints.
 */
export async function wfsFetch(
    typeName: string,
    b: MapBounds,
    maxFeatures = 80,
): Promise<GeoJSON.FeatureCollection> {
    const qs = new URLSearchParams({
        service: 'WFS',
        version: '1.0.0',
        request: 'GetFeature',
        typeName,
        outputFormat: 'application/json',
        BBOX: `${b.west},${b.south},${b.east},${b.north},EPSG:4326`,
        maxFeatures: String(maxFeatures),
    });
    const res = await fetch(`${MR}?${qs}`, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error(`WFS ${typeName}: ${res.status}`);
    const json = await res.json();
    // GeoServer might return an error object instead of FeatureCollection
    if (json.type !== 'FeatureCollection') throw new Error('Non-FC response');
    console.log(`WFS ${typeName} ${b.west},${b.south},${b.east},${b.north}: `, json);
    return json as GeoJSON.FeatureCollection;
}

/**
 * Posts an Overpass QL query and converts the OSM element response to GeoJSON Points.
 * Overpass API (overpass-api.de) has CORS enabled.
 */
async function overpassFetch(ql: string): Promise<GeoJSON.FeatureCollection> {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(ql)}`,
        signal: AbortSignal.timeout(18_000),
    });
    if (!res.ok) throw new Error(`Overpass: ${res.status}`);
    const json = await res.json();

    const features: GeoJSON.Feature[] = (json.elements ?? []).flatMap((el: any) => {
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        if (lat == null || lon == null) return [];
        return [{
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [lon, lat] },
            properties: { name: el.tags?.name ?? '', id: el.id, ...el.tags },
        }];
    });

    return { type: 'FeatureCollection', features };
}

const portQL = (b: MapBounds) =>
    `[out:json][timeout:22];
(
  node["harbour"="yes"](${b.south},${b.west},${b.north},${b.east});
  node["seamark:type"="harbour"](${b.south},${b.west},${b.north},${b.east});
  node["seamark:type"="port"](${b.south},${b.west},${b.north},${b.east});
  way["industrial"="port"](${b.south},${b.west},${b.north},${b.east});
  relation["industrial"="port"](${b.south},${b.west},${b.north},${b.east});
);
out center;`;

const anchorQL = (b: MapBounds) =>
    `[out:json][timeout:22];
(
  node["seamark:type"="anchorage"](${b.south},${b.west},${b.north},${b.east});
  node["seamark:type"="anchor_berth"](${b.south},${b.west},${b.north},${b.east});
  area["seamark:type"="anchorage"](${b.south},${b.west},${b.north},${b.east});
);
out center;`;

const radarQL = (b: MapBounds) =>
    `[out:json][timeout:22];
(
  node["man_made"="monitoring_station"](${b.south},${b.west},${b.north},${b.east});
  node["seamark:type"="radar_station"](${b.south},${b.west},${b.north},${b.east});
  node["radar"="yes"](${b.south},${b.west},${b.north},${b.east});
);
out center;`;

// ══════════════════════════════════════════════════════════════════════════════
//  § 7  MAPLIBRE LAYER MANAGER
// ══════════════════════════════════════════════════════════════════════════════

interface LineLayerDef {
    kind: 'line';
    srcId: string;
    lyrId: string;
    color: string;
    opacity: number;
    width: number;
    dash?: number[];
}

interface CircleLayerDef {
    kind: 'circle';
    srcId: string;
    lyrId: string;
    color: string;
    opacity: number;
    radius?: number;
    popupLabel?: string;
}

type LayerDef = LineLayerDef | CircleLayerDef;

const LAYERS: LayerDef[] = [
    // ── Maritime Zones (Marine Regions WFS) ──
    { kind: 'line', srcId: 'src-eez', lyrId: 'lyr-eez', color: '#00aaff', opacity: 0.80, width: 2.0, dash: [8, 4] },
    { kind: 'line', srcId: 'src-tw', lyrId: 'lyr-tw', color: '#22ff88', opacity: 0.85, width: 1.5, dash: [4, 2] },
    { kind: 'line', srcId: 'src-cz', lyrId: 'lyr-cz', color: '#ffaa00', opacity: 0.70, width: 1.3, dash: [6, 4, 2, 4] },
    { kind: 'line', srcId: 'src-imbl', lyrId: 'lyr-imbl', color: '#ff3366', opacity: 0.90, width: 2.2, dash: [10, 5] },
    // ── FIR (static embedded, ICAO) ──
    { kind: 'line', srcId: 'src-fir', lyrId: 'lyr-fir', color: '#cc44ff', opacity: 0.60, width: 1.5, dash: [12, 6, 3, 6] },
    // ── POIs (Overpass) ──
    { kind: 'circle', srcId: 'src-ports', lyrId: 'lyr-ports', color: '#ffdd44', opacity: 0.90, radius: 5, popupLabel: 'Port' },
    { kind: 'circle', srcId: 'src-anch', lyrId: 'lyr-anch', color: '#ff8844', opacity: 0.90, radius: 4, popupLabel: 'Anchorage' },
    { kind: 'circle', srcId: 'src-radar', lyrId: 'lyr-radar', color: '#44ffee', opacity: 0.90, radius: 4, popupLabel: 'Radar Stn' },
];

/** Upsert a GeoJSON source and add the corresponding layer (if new). */
function upsertSource(
    map: maplibregl.Map,
    srcId: string,
    data: GeoJSON.FeatureCollection,
) {
    if (map.getSource(srcId)) {
        (map.getSource(srcId) as maplibregl.GeoJSONSource).setData(data);
    } else {
        map.addSource(srcId, { type: 'geojson', data });
    }
}

function ensureLayer(map: maplibregl.Map, def: LayerDef) {
    if (map.getLayer(def.lyrId)) return;

    if (def.kind === 'line') {
        const paint: NonNullable<LineLayerSpecification['paint']> = {
            'line-color': def.color,
            'line-opacity': def.opacity,
            'line-width': def.width,
        };
        if (def.dash?.length) paint['line-dasharray'] = def.dash;
        map.addLayer({
            id: def.lyrId,
            type: 'line',
            source: def.srcId,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint,
        });
    } else {
        map.addLayer({
            id: def.lyrId,
            type: 'circle',
            source: def.srcId,
            paint: {
                'circle-color': def.color,
                'circle-opacity': def.opacity,
                'circle-radius': def.radius ?? 5,
                'circle-stroke-color': '#000000',
                'circle-stroke-width': 1.2,
            },
        });
    }
}

/** Attach click popup to POI layers. */
function attachPopups(map: maplibregl.Map) {
    const circleDefs = LAYERS.filter((d): d is CircleLayerDef => d.kind === 'circle');
    circleDefs.forEach((def) => {
        map.on('mouseenter', def.lyrId, () => {
            map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', def.lyrId, () => {
            map.getCanvas().style.cursor = '';
        });
        map.on('click', def.lyrId, (e) => {
            if (!e.features?.length) return;
            const props = e.features[0].properties as Record<string, string>;
            const name = props['name'] || def.popupLabel || 'Unknown';
            const type = props['seamark:type'] || props['industrial'] || def.popupLabel || '';
            new maplibregl.Popup({ className: 'tactical-popup' })
                .setLngLat(e.lngLat)
                .setHTML(`
          <div style="font-family:'Courier New',monospace;font-size:10px;color:#22ff88;background:#0a0a0a;padding:8px 10px;border:1px solid #22ff8844;min-width:120px;">
            <div style="color:#fff;font-weight:700;margin-bottom:4px;">${name}</div>
            <div style="color:#888;">${type.toUpperCase()}</div>
            <div style="color:#555;margin-top:4px;">
              ${e.lngLat.lat.toFixed(4)}°N · ${e.lngLat.lng.toFixed(4)}°E
            </div>
          </div>
        `)
                .addTo(map);
        });
    });
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 8  MARITIME LAYER MANAGER HOOK
//       – Fetches data for the current viewport, re-fetches when bounds shift
// ══════════════════════════════════════════════════════════════════════════════

interface LayerStatus {
    eez: 'idle' | 'loading' | 'ok' | 'error';
    tw: 'idle' | 'loading' | 'ok' | 'error';
    cz: 'idle' | 'loading' | 'ok' | 'error';
    imbl: 'idle' | 'loading' | 'ok' | 'error';
    ports: 'idle' | 'loading' | 'ok' | 'error';
    anch: 'idle' | 'loading' | 'ok' | 'error';
    radar: 'idle' | 'loading' | 'ok' | 'error';
}

const IDLE_STATUS: LayerStatus = {
    eez: 'idle', tw: 'idle', cz: 'idle', imbl: 'idle',
    ports: 'idle', anch: 'idle', radar: 'idle',
};

function useMaritimeLayers(map: maplibregl.Map | null, bounds: MapBounds) {
    const [status, setStatus] = useState<LayerStatus>(IDLE_STATUS);
    const prevBoundsRef = useRef<MapBounds | null>(null);
    const popupsAttached = useRef(false);

    const updateStatus = useCallback(
        (key: keyof LayerStatus, val: LayerStatus[keyof LayerStatus]) =>
            setStatus(s => ({ ...s, [key]: val })),
        [],
    );

    const fetchAll = useCallback(async (b: MapBounds) => {
        if (!map || !map.isStyleLoaded()) return;

        // ── Attach popups once after style load ──────────────────
        if (!popupsAttached.current) {
            attachPopups(map);
            popupsAttached.current = true;
        }

        // ── Seed FIR layer immediately (static data, no fetch needed) ──
        upsertSource(map, 'src-fir', INDIA_FIR_GEOJSON);
        ensureLayer(map, LAYERS[4]); // FIR def

        // ── Marine Regions WFS calls (all in parallel) ────────────
        const fetchWFS = async (
            key: keyof LayerStatus,
            typeName: string,
            defIdx: number,
            max: number,
        ) => {
            updateStatus(key, 'loading');
            try {
                const fc = await wfsFetch(typeName, b, max);
                if (!map.isStyleLoaded()) return;
                upsertSource(map, LAYERS[defIdx].srcId, fc);
                ensureLayer(map, LAYERS[defIdx]);
                updateStatus(key, 'ok');
            } catch {
                if (!map.isStyleLoaded()) return;
                upsertSource(map, LAYERS[defIdx].srcId, EMPTY_FC);
                ensureLayer(map, LAYERS[defIdx]);
                updateStatus(key, 'error');
            }
        };

        const fetchPOI = async (
            key: keyof LayerStatus,
            ql: string,
            defIdx: number,
        ) => {
            updateStatus(key, 'loading');
            try {
                const fc = await overpassFetch(ql);
                if (!map.isStyleLoaded()) return;
                upsertSource(map, LAYERS[defIdx].srcId, fc);
                ensureLayer(map, LAYERS[defIdx]);
                updateStatus(key, 'ok');
            } catch {
                if (!map.isStyleLoaded()) return;
                upsertSource(map, LAYERS[defIdx].srcId, EMPTY_FC);
                ensureLayer(map, LAYERS[defIdx]);
                updateStatus(key, 'error');
            }
        };

        // Layer index map matches LAYERS array order above
        await Promise.allSettled([
            fetchWFS('eez', 'MarineRegions:eez', 0, 60),
            fetchWFS('tw', 'MarineRegions:eez_12nm', 1, 60),
            fetchWFS('cz', 'MarineRegions:eez_24nm', 2, 60),
            fetchWFS('imbl', 'MarineRegions:worldmaritimeboundaries', 3, 120),
            fetchPOI('ports', portQL(b), 5),
            fetchPOI('anch', anchorQL(b), 6),
            fetchPOI('radar', radarQL(b), 7),
        ]);
    }, [map, updateStatus]);

    useEffect(() => {
        if (!map) return;

        const prev = prevBoundsRef.current;

        // Only refetch when the visible area has scrolled by >18 % of its span
        if (prev) {
            const latSpan = Math.abs(bounds.north - bounds.south);
            const lngSpan = Math.abs(bounds.east - bounds.west);
            const thr = 0.18;
            if (
                Math.abs(bounds.north - prev.north) < latSpan * thr &&
                Math.abs(bounds.south - prev.south) < latSpan * thr &&
                Math.abs(bounds.east - prev.east) < lngSpan * thr &&
                Math.abs(bounds.west - prev.west) < lngSpan * thr
            ) return;
        }

        prevBoundsRef.current = bounds;
        fetchAll(bounds);
    }, [map, bounds, fetchAll]);

    return status;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 9  HUD SUB-COMPONENTS
// ══════════════════════════════════════════════════════════════════════════════

interface StatusDotProps { status: LayerStatus[keyof LayerStatus]; }
function StatusDot({ status }: StatusDotProps) {
    const color = status === 'ok' ? '#22ff88'
        : status === 'error' ? '#ff4444'
            : status === 'loading' ? '#ffaa00'
                : '#444';
    return (
        <span
            className="inline-block w-1.5 h-1.5 rounded-full"
            style={{ background: color, boxShadow: status === 'ok' ? `0 0 4px ${color}` : undefined }}
        />
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 10  INNER MAP COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?: [number, number]; // [lng, lat]
    zoom?: number;
    showControls?: boolean;
    showGrid?: boolean;
}

function TacticalMaritimeMapInner({
    center = [88.0, 20.5],
    zoom = 7.5,
    showControls = true,
    showGrid = true,
    className,
    ...props
}: TacticalMaritimeMapProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const [ready, setReady] = useState(false);
    const [clock, setClock] = useState<string>('');

    const { mapState, setMapState } = useMapGlobalState();

    // ── Sync global state on every map moveend/zoomend ────────
    const syncState = useCallback(() => {
        const m = mapRef.current;
        if (!m) return;
        const c = m.getCenter();
        const b = m.getBounds();
        setMapState({
            center: {
                lat: +c.lat.toFixed(6),
                lng: +c.lng.toFixed(6),
            },
            bounds: {
                north: +b.getNorth().toFixed(6),
                south: +b.getSouth().toFixed(6),
                east: +b.getEast().toFixed(6),
                west: +b.getWest().toFixed(6),
            },
            zoom: +m.getZoom().toFixed(2),
        });
    }, [setMapState]);

    // ── Map initialisation ────────────────────────────────────
    useEffect(() => {
        if (!containerRef.current) return;

        const map = new maplibregl.Map({
            container: containerRef.current,
            style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
            center,
            zoom,
            attributionControl: false,
            pitch: 0,
        });
        mapRef.current = map;

        if (showControls) {
            map.addControl(
                new maplibregl.NavigationControl({ showCompass: true }),
                'top-right',
            );
        }
        map.addControl(
            new maplibregl.ScaleControl({ maxWidth: 160, unit: 'metric' }),
            'bottom-left',
        );
        map.addControl(
            new maplibregl.AttributionControl({ compact: true }),
            'bottom-right',
        );

        map.on('load', () => {
            // ── OpenSeaMap overlay — real nautical data ─────────────
            // Includes: Traffic Separation Schemes, buoys, lights, wrecks,
            // anchorage areas, cables, depth contours, and more.
            map.addSource('openseamap', {
                type: 'raster',
                tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
                tileSize: 256,
                maxzoom: 18,
                attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a> contributors',
            });
            map.addLayer({
                id: 'openseamap-layer',
                type: 'raster',
                source: 'openseamap',
                paint: { 'raster-opacity': 0.70 },
            });

            map.resize();
            syncState();
            setReady(true);
        });

        map.on('moveend', syncState);
        map.on('zoomend', syncState);

        // Live clock
        const tick = () => {
            const now = new Date();
            const utc = now.toISOString().slice(11, 19);
            const ist = new Date(now.getTime() + 5.5 * 3600_000)
                .toISOString().slice(11, 19);
            setClock(`UTC ${utc}  |  IST ${ist}`);
        };
        tick();
        const timer = setInterval(tick, 1_000);

        return () => {
            clearInterval(timer);
            map.remove();
            mapRef.current = null;
            setReady(false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── Maritime layers hook ─────────────────────────────────
    const layerStatus = useMaritimeLayers(
        ready ? mapRef.current : null,
        mapState.bounds,
    );

    // ── Derived scale string ────────────────────────────────
    const scaleLabel = useMemo(() => {
        const r = Math.round(Math.pow(2, 20 - mapState.zoom) * 120_000);
        return `1:${r.toLocaleString()}`;
    }, [mapState.zoom]);

    const anyLoading = Object.values(layerStatus).some(v => v === 'loading');

    // ── RENDER ───────────────────────────────────────────────
    return (
        <div
            className={cn(
                'flex-1 relative overflow-hidden border rounded-md',
                'border-dashed border-emerald-900/60 bg-black',
                className,
            )}
            {...props}
        >
            {/* CRT scanline texture */}
            <div
                className="absolute inset-0 pointer-events-none z-10"
                style={{
                    background: 'repeating-linear-gradient(0deg,#00000009 0px,#00000009 2px,transparent 2px,transparent 4px)',
                }}
            />

            {/* Base map container */}
            <div ref={containerRef} className="absolute inset-0 w-full h-full" />

            {/* Grid overlay */}
            {ready && showGrid && mapRef.current && (
                <GridCanvas map={mapRef.current} />
            )}

            {/* ── HUD: top-left — map center & zoom ─────────────── */}
            <div className="absolute top-3 left-3 z-30 pointer-events-none">
                <div
                    className="font-mono text-[10px] leading-relaxed px-3 py-2 rounded"
                    style={{
                        background: 'rgba(4,10,8,0.82)',
                        border: '1px solid rgba(34,255,136,0.30)',
                        backdropFilter: 'blur(4px)',
                        boxShadow: '0 0 12px rgba(34,255,136,0.08)',
                    }}
                >
                    <div className="text-[8px] tracking-[0.2em] text-emerald-600 mb-1.5 uppercase">
                        ◎ Map Center
                    </div>
                    <div className="text-emerald-400">
                        LAT{' '}
                        <span className="text-white tabular-nums ml-1">
                            {Math.abs(mapState.center.lat).toFixed(4)}°
                            {mapState.center.lat >= 0 ? 'N' : 'S'}
                        </span>
                    </div>
                    <div className="text-emerald-400">
                        LNG{' '}
                        <span className="text-white tabular-nums ml-1">
                            {Math.abs(mapState.center.lng).toFixed(4)}°
                            {mapState.center.lng >= 0 ? 'E' : 'W'}
                        </span>
                    </div>
                    <div
                        className="text-[8px] mt-1.5 tabular-nums"
                        style={{ color: 'rgba(34,255,136,0.45)' }}
                    >
                        ZOOM {mapState.zoom.toFixed(1)}  ·  SCALE {scaleLabel}
                    </div>
                </div>
            </div>

            {/* ── HUD: top-center — clock + data status ─────────── */}
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
                <div
                    className="font-mono text-[9px] px-4 py-1.5 rounded flex items-center gap-3 whitespace-nowrap"
                    style={{
                        background: 'rgba(4,10,8,0.82)',
                        border: '1px solid rgba(255,255,255,0.08)',
                        backdropFilter: 'blur(4px)',
                    }}
                >
                    <span
                        className="w-1.5 h-1.5 rounded-full animate-pulse"
                        style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }}
                    />
                    <span className="text-zinc-300">{clock}</span>
                    {anyLoading && (
                        <span className="text-amber-400 animate-pulse">⟳ FETCHING DATA</span>
                    )}
                </div>
            </div>

            {/* ── HUD: bottom-left — viewport bounds ────────────── */}
            <div className="absolute z-30 pointer-events-none"
                style={{ bottom: '36px', left: '8px' }}>
                <div
                    className="font-mono text-[9px] leading-relaxed px-3 py-2 rounded"
                    style={{
                        background: 'rgba(4,10,8,0.82)',
                        border: '1px solid rgba(255,255,255,0.08)',
                        backdropFilter: 'blur(4px)',
                    }}
                >
                    <div className="text-[8px] tracking-[0.18em] text-zinc-400 mb-1.5 uppercase">
                        Viewport Bounds
                    </div>
                    <div className="text-zinc-400">
                        N{' '}<span className="text-white tabular-nums">{mapState.bounds.north.toFixed(3)}°</span>
                        {'  '}S{' '}<span className="text-white tabular-nums">{mapState.bounds.south.toFixed(3)}°</span>
                    </div>
                    <div className="text-zinc-400">
                        E{' '}<span className="text-white tabular-nums">{mapState.bounds.east.toFixed(3)}°</span>
                        {'  '}W{' '}<span className="text-white tabular-nums">{mapState.bounds.west.toFixed(3)}°</span>
                    </div>
                </div>
            </div>

            {/* ── HUD: right panel — legend + layer status ───────── */}
            <div
                className="absolute top-3 z-30 pointer-events-none"
                style={{ right: showControls ? '52px' : '8px' }}
            >
                <div
                    className="font-mono text-[8.5px] leading-relaxed px-3 py-2 rounded"
                    style={{
                        background: 'rgba(4,10,8,0.82)',
                        border: '1px solid rgba(255,255,255,0.08)',
                        backdropFilter: 'blur(4px)',
                        minWidth: '155px',
                    }}
                >
                    <div className="text-[8px] tracking-[0.18em] text-zinc-400 mb-2 uppercase">
                        Layer Legend
                    </div>

                    {/* Line layers */}
                    {[
                        { color: '#00aaff', lbl: 'EEZ  (200 nm)', dash: '8 4', statusKey: 'eez' as const },
                        { color: '#22ff88', lbl: 'TW   (12 nm)', dash: '4 2', statusKey: 'tw' as const },
                        { color: '#ffaa00', lbl: 'CZ   (24 nm)', dash: '6 4', statusKey: 'cz' as const },
                        { color: '#ff3366', lbl: 'IMBL', dash: '10 5', statusKey: 'imbl' as const },
                        { color: '#cc44ff', lbl: 'FIR  (India)', dash: '12 6 3 6', statusKey: null },
                    ].map(({ color, lbl, dash, statusKey }) => (
                        <div key={lbl} className="flex items-center gap-2 mb-1">
                            <svg width="24" height="9" className="shrink-0">
                                <line x1="0" y1="4.5" x2="24" y2="4.5"
                                    stroke={color} strokeWidth="1.5"
                                    strokeDasharray={dash} />
                            </svg>
                            <span className="text-zinc-300 flex-1">{lbl}</span>
                            {statusKey && <StatusDot status={layerStatus[statusKey]} />}
                        </div>
                    ))}

                    <div className="my-1.5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />

                    {/* OpenSeaMap (tiles) */}
                    <div className="flex items-center gap-2 mb-1">
                        <svg width="24" height="9" className="shrink-0">
                            <rect x="0" y="2" width="24" height="5" fill="rgba(100,180,255,0.3)"
                                stroke="rgba(100,180,255,0.6)" strokeWidth="0.5" />
                        </svg>
                        <span className="text-zinc-300 flex-1">OpenSeaMap</span>
                        <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }}
                        />
                    </div>

                    {/* POI layers */}
                    {[
                        { color: '#ffdd44', lbl: 'Port', statusKey: 'ports' as const },
                        { color: '#ff8844', lbl: 'Anchorage', statusKey: 'anch' as const },
                        { color: '#44ffee', lbl: 'Radar Stn', statusKey: 'radar' as const },
                    ].map(({ color, lbl, statusKey }) => (
                        <div key={lbl} className="flex items-center gap-2 mb-1">
                            <svg width="24" height="9" className="shrink-0">
                                <circle cx="4.5" cy="4.5" r="3.5" fill={color} />
                            </svg>
                            <span className="text-zinc-300 flex-1">{lbl}</span>
                            <StatusDot status={layerStatus[statusKey]} />
                        </div>
                    ))}

                    <div className="mt-2 text-zinc-600 text-[7.5px] leading-snug">
                        <div>Marine Regions WFS · Overpass API</div>
                        <div>OpenSeaMap Tiles · ICAO FIR Data</div>
                    </div>
                </div>
            </div>

            {/* ── Crosshair ──────────────────────────────────────── */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-25">
                <div className="relative opacity-50">
                    {/* Horizontal arm */}
                    <div
                        className="absolute"
                        style={{
                            top: '50%', left: '-24px', right: '-24px', height: '1px',
                            background: 'rgba(255,255,255,0.5)', transform: 'translateY(-50%)'
                        }}
                    />
                    {/* Vertical arm */}
                    <div
                        className="absolute"
                        style={{
                            left: '50%', top: '-24px', bottom: '-24px', width: '1px',
                            background: 'rgba(255,255,255,0.5)', transform: 'translateX(-50%)'
                        }}
                    />
                    {/* Centre ring */}
                    <div
                        style={{
                            width: '14px', height: '14px',
                            border: '1px solid rgba(255,255,255,0.55)',
                            borderRadius: '50%',
                        }}
                    />
                </div>
            </div>

            {/* Popup styles injected via global style tag */}
            <style>{`
        .maplibregl-popup-content {
          background: transparent !important;
          padding: 0 !important;
          box-shadow: none !important;
        }
        .maplibregl-popup-tip {
          border-top-color: rgba(34,255,136,0.3) !important;
        }
        .maplibregl-ctrl-scale {
          background: rgba(4,10,8,0.82) !important;
          border-color: rgba(255,255,255,0.12) !important;
          color: #888 !important;
          font-family: 'Courier New', monospace !important;
          font-size: 9px !important;
        }
        .maplibregl-ctrl-attrib {
          background: rgba(4,10,8,0.7) !important;
          color: #444 !important;
          font-size: 8px !important;
        }
        .maplibregl-ctrl-attrib a { color: #666 !important; }
      `}</style>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 11  PUBLIC EXPORT
//        Self-contained: provides its own MapStateProvider if no parent one exists.
//        If you want to read mapState externally, wrap the tree in <MapStateProvider>
//        and consume it with useMapGlobalState() from a sibling.
// ══════════════════════════════════════════════════════════════════════════════

export default function TacticalMaritimeMap(props: TacticalMaritimeMapProps) {
    const parentCtx = useContext(MapStateContext);
    if (parentCtx) {
        // Already inside a MapStateProvider — use it directly
        return <TacticalMaritimeMapInner {...props} />;
    }
    // Self-wrapping fallback
    return (
        <MapStateProvider>
            <TacticalMaritimeMapInner {...props} />
        </MapStateProvider>
    );
}

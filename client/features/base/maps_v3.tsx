'use client';

/**
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║  TACTICAL MARITIME MAP  v3  –  Indian Coast Guard COP                  ║
 * ║  © Maritime Operations Division                                         ║
 * ║                                                                         ║
 * ║  INSTRUCTIONS FOR STATIC FILES                                          ║
 * ║  Place these files inside your Next.js `/public/maritime/` directory:  ║
 * ║    • cz_indian_ocean.json  (Contiguous Zone – uploaded by user)        ║
 * ║    • tw_indian_ocean.json  (Territorial Waters – uploaded by user)     ║
 * ║                                                                         ║
 * ║  npm install maplibre-gl  (already present)                            ║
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

type DrawMode = 'idle' | 'polygon' | 'circle' | 'line' | 'curve' | 'ebl' | 'vrm' | 'brm';

interface DrawnFeature {
    id: string;
    mode: DrawMode;
    geojson: GeoJSON.Feature;
    label?: string;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 2  GLOBAL MAP STATE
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
    if (!ctx) throw new Error('useMapGlobalState must be used inside <MapStateProvider>');
    return ctx;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 3  GRID CANVAS
// ══════════════════════════════════════════════════════════════════════════════

function gridStep(zoom: number): number {
    if (zoom < 2)    return 30;
    if (zoom < 3)    return 15;
    if (zoom < 4)    return 10;
    if (zoom < 5)    return 5;
    if (zoom < 6.5)  return 2;
    if (zoom < 8)    return 1;
    if (zoom < 10)   return 0.5;
    if (zoom < 12)   return 0.25;
    if (zoom < 14)   return 0.1;
    if (zoom < 16)   return 0.05;
    return 0.01;
}

function dmsLabel(val: number, axis: 'lat' | 'lng'): string {
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const mf = (abs - d) * 60;
    const m = Math.floor(mf);
    const s = Math.round((mf - m) * 60);
    const dir = axis === 'lat' ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    if (m === 0 && s === 0) return `${d}°${dir}`;
    if (s === 0)             return `${d}°${m}'${dir}`;
    return `${d}°${m}'${s}"${dir}`;
}

function GridCanvas({ map }: { map: maplibregl.Map }) {
    const cvs = useRef<HTMLCanvasElement>(null);

    const paint = useCallback(() => {
        const el = cvs.current;
        if (!el) return;
        const ctx = el.getContext('2d');
        if (!ctx) return;
        const W = el.width; const H = el.height;
        ctx.clearRect(0, 0, W, H);

        const zoom = map.getZoom();
        const step = gridStep(zoom);
        const b = map.getBounds();
        const west = b.getWest(); const east = b.getEast();
        const south = Math.max(b.getSouth(), -85.05);
        const north = Math.min(b.getNorth(), 85.05);
        const lng0 = Math.floor(west  / step) * step;
        const lat0 = Math.floor(south / step) * step;

        ctx.save();
        ctx.strokeStyle = 'rgba(34,255,136,0.14)';
        ctx.lineWidth = 0.7;
        ctx.setLineDash([4, 3]);

        let cnt = 0;
        for (let lng = lng0; lng <= east + step && cnt < 80; lng = +(lng + step).toFixed(9), cnt++) {
            const top = map.project([lng, north]); const bot = map.project([lng, south]);
            ctx.beginPath(); ctx.moveTo(top.x, 0); ctx.lineTo(bot.x, H); ctx.stroke();
        }
        cnt = 0;
        for (let lat = lat0; lat <= north + step && cnt < 80; lat = +(lat + step).toFixed(9), cnt++) {
            if (lat < -85 || lat > 85) continue;
            const lft = map.project([west, lat]); const rgt = map.project([east, lat]);
            ctx.beginPath(); ctx.moveTo(0, lft.y); ctx.lineTo(W, rgt.y); ctx.stroke();
        }
        ctx.restore();

        ctx.setLineDash([]);
        ctx.font = '9px "Courier New", monospace';
        const midLat = (north + south) / 2; const midLng = (west + east) / 2;

        for (let lng = lng0; lng <= east + step; lng = +(lng + step).toFixed(9)) {
            const pt = map.project([lng, midLat]);
            if (pt.x < 48 || pt.x > W - 48) continue;
            const label = dmsLabel(+lng.toFixed(8), 'lng');
            ctx.textAlign = 'center';
            ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(0,0,0,0.95)';
            ctx.strokeText(label, pt.x, H - 12);
            ctx.fillStyle = 'rgba(34,255,136,0.9)'; ctx.fillText(label, pt.x, H - 12);
        }
        for (let lat = lat0; lat <= north + step; lat = +(lat + step).toFixed(9)) {
            if (lat < -85 || lat > 85) continue;
            const pt = map.project([midLng, lat]);
            if (pt.y < 14 || pt.y > H - 28) continue;
            const label = dmsLabel(+lat.toFixed(8), 'lat');
            ctx.textAlign = 'left';
            ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(0,0,0,0.95)';
            ctx.strokeText(label, 5, pt.y + 4);
            ctx.fillStyle = 'rgba(34,255,136,0.9)'; ctx.fillText(label, 5, pt.y + 4);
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
//  § 4  INDEXEDDB HYBRID CACHE
//       TTL: zone boundaries = 30 days, POIs = 7 days, dynamic = 24 h
// ══════════════════════════════════════════════════════════════════════════════

const DB_NAME = 'maritime-cache-v3';
const DB_VER  = 1;
const TTL = {
    ZONE:     30 * 24 * 3600_000,  // 30 days  – EEZ, IMBL, FIR
    POI:       7 * 24 * 3600_000,  // 7 days   – ports, anchorages, radar
    DYNAMIC:   1 * 24 * 3600_000,  // 24 hrs   – SPM, platforms, MPAs
};

let _db: IDBDatabase | null = null;

async function openDB(): Promise<IDBDatabase> {
    if (_db) return _db;
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = (e) => {
            const db = (e.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains('layers'))
                db.createObjectStore('layers', { keyPath: 'key' });
        };
        req.onsuccess = () => { _db = req.result; resolve(_db); };
        req.onerror   = () => reject(req.error);
    });
}

async function cacheGet(key: string): Promise<GeoJSON.FeatureCollection | null> {
    try {
        const db = await openDB();
        return new Promise((resolve) => {
            const tx  = db.transaction('layers', 'readonly');
            const req = tx.objectStore('layers').get(key);
            req.onsuccess = () => {
                const e = req.result;
                if (!e || Date.now() - e.ts > e.ttl) return resolve(null);
                resolve(e.data);
            };
            req.onerror = () => resolve(null);
        });
    } catch { return null; }
}

async function cacheSet(key: string, data: GeoJSON.FeatureCollection, ttlMs: number): Promise<void> {
    try {
        const db = await openDB();
        await new Promise<void>((resolve) => {
            const tx = db.transaction('layers', 'readwrite');
            tx.objectStore('layers').put({ key, data, ts: Date.now(), ttl: ttlMs });
            tx.oncomplete = () => resolve();
            tx.onerror    = () => resolve();
        });
    } catch { /* swallow */ }
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 5  STATIC MARITIME DATA
// ══════════════════════════════════════════════════════════════════════════════

/**
 * India FIR boundaries (ICAO Doc 7754, simplified public domain).
 * Mumbai VABF · Chennai VOMF · Kolkata VECF
 */
const INDIA_FIR_GEOJSON: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
        {
            type: 'Feature',
            properties: { name: 'Mumbai FIR', icao: 'VABF', zone: 'FIR' },
            geometry: { type: 'Polygon', coordinates: [[
                [63.0,8.0],[63.0,12.0],[60.0,22.0],[60.0,28.0],[68.0,37.5],
                [76.0,37.5],[80.0,27.0],[80.0,22.0],[77.0,13.0],[77.0,8.0],[63.0,8.0],
            ]]},
        },
        {
            type: 'Feature',
            properties: { name: 'Chennai FIR', icao: 'VOMF', zone: 'FIR' },
            geometry: { type: 'Polygon', coordinates: [[
                [77.0,8.0],[77.0,13.0],[80.0,22.0],[80.0,27.0],[85.0,22.0],
                [90.0,10.0],[95.0,5.0],[85.0,1.0],[77.0,5.0],[77.0,8.0],
            ]]},
        },
        {
            type: 'Feature',
            properties: { name: 'Kolkata FIR', icao: 'VECF', zone: 'FIR' },
            geometry: { type: 'Polygon', coordinates: [[
                [80.0,22.0],[80.0,27.0],[85.0,30.0],[90.0,28.0],[97.0,28.0],
                [100.0,20.0],[95.0,5.0],[90.0,10.0],[85.0,22.0],[80.0,22.0],
            ]]},
        },
    ],
};

/**
 * Indian Search and Rescue Region (ISRR)
 * Source: MRCC India / IMO SAR Convention (approximate, public domain)
 * Divided into West SRR (Arabian Sea), East SRR (Bay of Bengal), A&N SRR
 */
const INDIA_ISRR_GEOJSON: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
        {
            type: 'Feature',
            properties: { name: 'ISRR West – Arabian Sea', zone: 'ISRR', mrcc: 'Mumbai MRCC' },
            geometry: { type: 'Polygon', coordinates: [[
                [45.0,0.0],[45.0,10.0],[55.0,22.0],[60.0,28.0],[68.0,28.0],
                [72.0,22.0],[77.0,13.0],[77.0,8.0],[65.0,0.0],[45.0,0.0],
            ]]},
        },
        {
            type: 'Feature',
            properties: { name: 'ISRR East – Bay of Bengal', zone: 'ISRR', mrcc: 'Chennai MRCC' },
            geometry: { type: 'Polygon', coordinates: [[
                [77.0,8.0],[77.0,13.0],[80.0,22.0],[85.0,22.0],[90.0,10.0],
                [92.0,5.0],[85.0,1.0],[77.0,5.0],[77.0,8.0],
            ]]},
        },
        {
            type: 'Feature',
            properties: { name: 'ISRR Andaman & Nicobar', zone: 'ISRR', mrcc: 'Port Blair MRCC' },
            geometry: { type: 'Polygon', coordinates: [[
                [90.0,10.0],[92.0,5.0],[99.0,1.0],[100.0,8.0],[98.0,14.0],
                [95.0,16.0],[92.0,16.0],[90.0,10.0],
            ]]},
        },
    ],
};

// ══════════════════════════════════════════════════════════════════════════════
//  § 6  HYBRID DATA FETCHING
// ══════════════════════════════════════════════════════════════════════════════

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

// Primary bbox covering all Indian Ocean maritime interests
const PRIMARY_BBOX = { west: 44.0, south: -15.0, east: 131.0, north: 32.0 };

function boundsInPrimary(b: MapBounds): boolean {
    return (
        b.west  >= PRIMARY_BBOX.west  - 5 && b.east  <= PRIMARY_BBOX.east  + 5 &&
        b.south >= PRIMARY_BBOX.south - 5 && b.north <= PRIMARY_BBOX.north + 5
    );
}

/** Fetch a GeoJSON file from /public/maritime/ — the static hybrid route. */
async function fetchStaticFile(filename: string): Promise<GeoJSON.FeatureCollection | null> {
    try {
        const res = await fetch(`/maritime/${filename}`, { signal: AbortSignal.timeout(8_000) });
        if (!res.ok) return null;
        return await res.json() as GeoJSON.FeatureCollection;
    } catch { return null; }
}

/** Marine Regions WFS — bbox-clipped, with exponential-backoff on 429. */
async function wfsFetch(
    typeName: string, b: MapBounds, maxFeatures = 80, attempt = 0,
): Promise<GeoJSON.FeatureCollection> {
    const qs = new URLSearchParams({
        service: 'WFS', version: '1.0.0', request: 'GetFeature', typeName,
        outputFormat: 'application/json',
        BBOX: `${b.west},${b.south},${b.east},${b.north},EPSG:4326`,
        maxFeatures: String(maxFeatures),
    });
    const res = await fetch(
        `https://geo.vliz.be/geoserver/MarineRegions/ows?${qs}`,
        { signal: AbortSignal.timeout(15_000) },
    );
    if (res.status === 429 && attempt < 3) {
        await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
        return wfsFetch(typeName, b, maxFeatures, attempt + 1);
    }
    if (!res.ok) throw new Error(`WFS ${typeName}: ${res.status}`);
    const json = await res.json();
    if (json.type !== 'FeatureCollection') throw new Error('Non-FC');
    return json as GeoJSON.FeatureCollection;
}

/** Overpass QL — with backoff on 429. */
async function overpassFetch(ql: string, attempt = 0): Promise<GeoJSON.FeatureCollection> {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(ql)}`,
        signal: AbortSignal.timeout(22_000),
    });
    if (res.status === 429 && attempt < 3) {
        await new Promise(r => setTimeout(r, 3000 * (attempt + 1)));
        return overpassFetch(ql, attempt + 1);
    }
    if (!res.ok) throw new Error(`Overpass: ${res.status}`);
    const json = await res.json();
    const features: GeoJSON.Feature[] = (json.elements ?? []).flatMap((el: any) => {
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        if (lat == null || lon == null) return [];
        return [{ type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [lon, lat] },
            properties: { name: el.tags?.name ?? '', id: el.id, ...el.tags },
        }];
    });
    return { type: 'FeatureCollection', features };
}

/* Overpass queries */
const poiQL = (b: MapBounds, tags: string[]) =>
    `[out:json][timeout:25];(${tags.map(t =>
        `node${t}(${b.south},${b.west},${b.north},${b.east});` +
        `way${t}(${b.south},${b.west},${b.north},${b.east});`
    ).join('')});out center;`;

const overpassQueries = {
    ports:     (b: MapBounds) => poiQL(b, ['["harbour"="yes"]','["seamark:type"="harbour"]','["seamark:type"="port"]','["industrial"="port"]']),
    anch:      (b: MapBounds) => poiQL(b, ['["seamark:type"="anchorage"]','["seamark:type"="anchor_berth"]']),
    radar:     (b: MapBounds) => poiQL(b, ['["seamark:type"="radar_station"]','["radar"="yes"]','["man_made"="monitoring_station"]["monitoring:weather"!="yes"]']),
    spm:       (b: MapBounds) => poiQL(b, ['["seamark:type"="mooring"]["mooring:category"="single_point"]','["pipeline:type"="spm"]']),
    platform:  (b: MapBounds) => poiQL(b, ['["man_made"="offshore_platform"]','["industrial"="oil_field"]["place"="locality"]']),
    oilterm:   (b: MapBounds) => poiQL(b, ['["industrial"="oil_terminal"]','["man_made"="petroleum_well"]','["amenity"="fuel"]["water"="yes"]']),
};

/**
 * Hybrid fetch: static file → IndexedDB cache → live API
 * Returns cached data immediately and fetches fresh data in background when stale.
 */
async function hybridFetch(opts: {
    cacheKey:   string;
    ttl:        number;
    staticFile?: string;                          // filename in /public/maritime/
    fetchFn:    () => Promise<GeoJSON.FeatureCollection>;
}): Promise<GeoJSON.FeatureCollection> {

    // 1) IndexedDB cache hit (fast path)
    const cached = await cacheGet(opts.cacheKey);
    if (cached) return cached;

    // 2) Static file (for primary bbox zones)
    if (opts.staticFile) {
        const staticData = await fetchStaticFile(opts.staticFile);
        if (staticData) {
            cacheSet(opts.cacheKey, staticData, opts.ttl); // populate cache
            return staticData;
        }
    }

    // 3) Live fetch → cache result
    const data = await opts.fetchFn();
    cacheSet(opts.cacheKey, data, opts.ttl);
    return data;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 7  LAYER REGISTRY
//       Every layer has a line + optional fill.
//       Colors are chosen for maximum discriminability on dark background.
// ══════════════════════════════════════════════════════════════════════════════

interface ZoneDef {
    id:        string;      // source / layer base id
    label:     string;
    color:     string;
    fill:      boolean;
    fillAlpha: number;
    lineWidth: number;
    dash:      number[];
    static?:   boolean;     // data is static (embedded in code)
}

interface PoiDef {
    id:       string;
    label:    string;
    color:    string;
    radius:   number;
    shape:    'circle' | 'square' | 'triangle';
}

const ZONE_DEFS: ZoneDef[] = [
    // ── Maritime Zones ──────────────────────────────────────────────────────
    {
        id: 'eez',  label: 'EEZ (200nm)',    color: '#00c8ff',
        fill: true, fillAlpha: 0.07, lineWidth: 2.5, dash: [],
    },
    {
        id: 'tw',   label: 'TW (12nm)',      color: '#00ff66',
        fill: true, fillAlpha: 0.10, lineWidth: 2.0, dash: [6, 2],
    },
    {
        id: 'cz',   label: 'CZ (24nm)',      color: '#ffd700',
        fill: true, fillAlpha: 0.07, lineWidth: 1.8, dash: [4, 3, 1, 3],
    },
    {
        id: 'imbl', label: 'IMBL',           color: '#ff2244',
        fill: true, fillAlpha: 0.06, lineWidth: 2.5, dash: [12, 4],
    },
    {
        id: 'isrr', label: 'ISRR',           color: '#00eeff',
        fill: true, fillAlpha: 0.05, lineWidth: 1.6, dash: [8, 4, 2, 4],
        static: true,
    },
    {
        id: 'fir',  label: 'FIR (India)',    color: '#bb44ff',
        fill: false, fillAlpha: 0, lineWidth: 1.4, dash: [14, 5, 3, 5],
        static: true,
    },
    {
        id: 'mpa',  label: 'MPA',            color: '#ff8800',
        fill: true, fillAlpha: 0.08, lineWidth: 1.5, dash: [4, 2],
    },
    {
        id: 'oda',  label: 'ODA / Safety',   color: '#ff44cc',
        fill: true, fillAlpha: 0.06, lineWidth: 1.3, dash: [2, 2],
    },
];

const POI_DEFS: PoiDef[] = [
    { id: 'ports',    label: 'Port',           color: '#ffee44', radius: 6, shape: 'circle'   },
    { id: 'anch',     label: 'Anchorage',      color: '#ff8844', radius: 5, shape: 'circle'   },
    { id: 'radar',    label: 'Radar Station',  color: '#44ffee', radius: 5, shape: 'circle'   },
    { id: 'spm',      label: 'SPM',            color: '#ff44aa', radius: 5, shape: 'square'   },
    { id: 'platform', label: 'Oil Platform',   color: '#ff5500', radius: 5, shape: 'circle'   },
    { id: 'oilterm',  label: 'Oil Terminal',   color: '#ff9922', radius: 5, shape: 'triangle' },
];

// ══════════════════════════════════════════════════════════════════════════════
//  § 8  LAYER MANAGER
// ══════════════════════════════════════════════════════════════════════════════

function upsertGeoJSONSource(map: maplibregl.Map, id: string, data: GeoJSON.FeatureCollection) {
    const src = map.getSource(id);
    if (src) (src as maplibregl.GeoJSONSource).setData(data);
    else map.addSource(id, { type: 'geojson', data });
}

function ensureZoneLayers(map: maplibregl.Map, def: ZoneDef) {
    const fillId = `lyr-${def.id}-fill`;
    const lineId = `lyr-${def.id}-line`;
    const srcId  = `src-${def.id}`;

    if (def.fill && !map.getLayer(fillId)) {
        map.addLayer({ id: fillId, type: 'fill', source: srcId, paint: {
            'fill-color':   def.color,
            'fill-opacity': def.fillAlpha,
        }});
    }
    if (!map.getLayer(lineId)) {
        const paint: any = {
            'line-color':   def.color,
            'line-opacity': 0.92,
            'line-width':   def.lineWidth,
        };
        if (def.dash.length) paint['line-dasharray'] = def.dash;
        map.addLayer({ id: lineId, type: 'line', source: srcId,
            layout: { 'line-join': 'round', 'line-cap': 'round' }, paint,
        });
    }
}

function ensurePoiLayer(map: maplibregl.Map, def: PoiDef) {
    const layerId = `lyr-${def.id}`;
    const srcId   = `src-${def.id}`;
    if (map.getLayer(layerId)) return;
    map.addLayer({ id: layerId, type: 'circle', source: srcId, paint: {
        'circle-color':        def.color,
        'circle-opacity':      0.90,
        'circle-radius':       def.radius,
        'circle-stroke-color': 'rgba(0,0,0,0.7)',
        'circle-stroke-width': 1.2,
    }});
}

function attachAllPopups(map: maplibregl.Map) {
    const allPopupLayers = [
        ...POI_DEFS.map(d => ({ id: `lyr-${d.id}`, label: d.label })),
        ...ZONE_DEFS.map(d => ({ id: `lyr-${d.id}-line`, label: d.label })),
    ];
    allPopupLayers.forEach(({ id, label }) => {
        map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
        map.on('click', id, (e) => {
            if (!e.features?.length) return;
            const p = e.features[0].properties as Record<string, string>;
            const name = p['name'] || p['GEONAME'] || p['icao'] || p['mrcc'] || label;
            const sub  = p['TERRITORY1'] || p['zone'] || p['seamark:type'] || '';
            new maplibregl.Popup({ className: 'tac-popup', maxWidth: '220px' })
                .setLngLat(e.lngLat)
                .setHTML(`<div class="tac-popup-inner">
                    <div class="tac-popup-title">${name}</div>
                    <div class="tac-popup-sub">${sub.toUpperCase()}</div>
                    <div class="tac-popup-coord">
                        ${e.lngLat.lat.toFixed(5)}°N &nbsp;·&nbsp; ${e.lngLat.lng.toFixed(5)}°E
                    </div>
                    <div class="tac-popup-wgs">WGS-84</div>
                </div>`)
                .addTo(map);
        });
    });
}

type LayerKey = 'eez'|'tw'|'cz'|'imbl'|'isrr'|'fir'|'mpa'|'oda'|
                'ports'|'anch'|'radar'|'spm'|'platform'|'oilterm';
type Status   = 'idle'|'loading'|'ok'|'error';
type LayerStatus = Record<LayerKey, Status>;

const IDLE_STATUS = Object.fromEntries(
    [...ZONE_DEFS,...POI_DEFS].map(d => [d.id, 'idle'])
) as LayerStatus;

/**
 * Debounce helper — resolves the last call after `ms` milliseconds of silence.
 */
function useDebounce<T>(value: T, ms: number): T {
    const [dv, setDv] = useState(value);
    useEffect(() => { const t = setTimeout(() => setDv(value), ms); return () => clearTimeout(t); }, [value, ms]);
    return dv;
}

function useMaritimeLayers(map: maplibregl.Map | null, bounds: MapBounds) {
    const [status, setStatus] = useState<LayerStatus>(IDLE_STATUS);
    const popupsAttached = useRef(false);

    // Debounce bounds by 900 ms so we don't spam APIs while the user pans
    const stableBounds = useDebounce(bounds, 900);

    const upd = useCallback(
        (k: LayerKey, v: Status) => setStatus(s => ({ ...s, [k]: v })), [],
    );

    useEffect(() => {
        if (!map || !map.isStyleLoaded()) return;

        if (!popupsAttached.current) {
            attachAllPopups(map);
            popupsAttached.current = true;
        }

        // Bbox key for cache (rounded to 1° resolution to maximise cache hits)
        const bk = (b: MapBounds) =>
            `${Math.floor(b.west)},${Math.floor(b.south)},${Math.ceil(b.east)},${Math.ceil(b.north)}`;
        const bKey = bk(stableBounds);
        const inPrimary = boundsInPrimary(stableBounds);

        const loadZone = async (def: ZoneDef) => {
            upd(def.id as LayerKey, 'loading');
            try {
                let fc: GeoJSON.FeatureCollection;

                if (def.static) {
                    // Embedded static data — no network needed
                    fc = def.id === 'fir'  ? INDIA_FIR_GEOJSON :
                         def.id === 'isrr' ? INDIA_ISRR_GEOJSON : EMPTY_FC;
                } else {
                    const staticFile = inPrimary
                        ? (def.id === 'tw'  ? 'tw_indian_ocean.json'  :
                           def.id === 'cz'  ? 'cz_indian_ocean.json'  :
                           undefined)
                        : undefined;

                    const typeMap: Record<string, string> = {
                        eez:  'MarineRegions:eez',
                        tw:   'MarineRegions:eez_12nm',
                        cz:   'MarineRegions:eez_24nm',
                        imbl: 'MarineRegions:worldmaritimeboundaries',
                        mpa:  'MarineRegions:mpas',
                        oda:  'MarineRegions:ices_rectangles',   // closest proxy for ODA
                    };

                    fc = await hybridFetch({
                        cacheKey:   `zone-${def.id}-${bKey}`,
                        ttl:        TTL.ZONE,
                        staticFile,
                        fetchFn:    () => wfsFetch(
                            typeMap[def.id] ?? 'MarineRegions:eez',
                            stableBounds, 100,
                        ),
                    });
                }

                if (!map.isStyleLoaded()) return;
                upsertGeoJSONSource(map, `src-${def.id}`, fc);
                ensureZoneLayers(map, def);
                upd(def.id as LayerKey, 'ok');
            } catch {
                if (!map.isStyleLoaded()) return;
                upsertGeoJSONSource(map, `src-${def.id}`, EMPTY_FC);
                ensureZoneLayers(map, def);
                upd(def.id as LayerKey, 'error');
            }
        };

        const loadPoi = async (def: PoiDef) => {
            const qFn = overpassQueries[def.id as keyof typeof overpassQueries];
            if (!qFn) return;
            upd(def.id as LayerKey, 'loading');
            try {
                const fc = await hybridFetch({
                    cacheKey: `poi-${def.id}-${bKey}`,
                    ttl:      def.id === 'spm' || def.id === 'platform' ? TTL.DYNAMIC : TTL.POI,
                    fetchFn:  () => overpassFetch(qFn(stableBounds)),
                });
                if (!map.isStyleLoaded()) return;
                upsertGeoJSONSource(map, `src-${def.id}`, fc);
                ensurePoiLayer(map, def);
                upd(def.id as LayerKey, 'ok');
            } catch {
                if (!map.isStyleLoaded()) return;
                upsertGeoJSONSource(map, `src-${def.id}`, EMPTY_FC);
                ensurePoiLayer(map, def);
                upd(def.id as LayerKey, 'error');
            }
        };

        // Load zones + static zones first (fast), then POIs
        ZONE_DEFS.forEach(d => loadZone(d));

        // Stagger POI fetches so we don't hit Overpass with 6 simultaneous requests
        POI_DEFS.forEach((d, i) =>
            setTimeout(() => loadPoi(d), i * 350)
        );

    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map, stableBounds]);

    return status;
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 9  GEODESY HELPERS  (WGS-84 — no external library needed)
// ══════════════════════════════════════════════════════════════════════════════

const R_KM = 6371.0088;

function toRad(d: number) { return d * Math.PI / 180; }
function toDeg(r: number) { return r * 180 / Math.PI; }

/** Great-circle distance in km between two [lng,lat] points. */
function distanceKm([lng1, lat1]: number[], [lng2, lat2]: number[]): number {
    const dLat = toRad(lat2 - lat1); const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng/2)**2;
    return 2 * R_KM * Math.asin(Math.sqrt(a));
}

/** True bearing (0-360°) from A to B. */
function bearingTo([lng1, lat1]: number[], [lng2, lat2]: number[]): number {
    const dLng = toRad(lng2 - lng1);
    const y = Math.sin(dLng) * Math.cos(toRad(lat2));
    const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2))
              - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Destination point given start, bearing (deg), distance (km). */
function destPoint([lng1, lat1]: number[], bearingDeg: number, distKm: number): [number, number] {
    const d = distKm / R_KM;
    const brng = toRad(bearingDeg);
    const lat2 = Math.asin(
        Math.sin(toRad(lat1)) * Math.cos(d) +
        Math.cos(toRad(lat1)) * Math.sin(d) * Math.cos(brng)
    );
    const lng2 = toRad(lng1) + Math.atan2(
        Math.sin(brng) * Math.sin(d) * Math.cos(toRad(lat1)),
        Math.cos(d) - Math.sin(toRad(lat1)) * Math.sin(lat2)
    );
    return [toDeg(lng2), toDeg(lat2)];
}

/** Build a circle as a GeoJSON polygon (n=64 sides). */
function circlePolygon(center: [number,number], radiusKm: number, n = 64): GeoJSON.Feature {
    const coords: [number,number][] = [];
    for (let i = 0; i <= n; i++) coords.push(destPoint(center, (i * 360) / n, radiusKm));
    return {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { radiusKm: radiusKm.toFixed(2), radiusNm: (radiusKm * 0.539957).toFixed(2) },
    };
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 10  DRAWING TOOLS — GeoFence System + EBL / VRM / BRM
// ══════════════════════════════════════════════════════════════════════════════

const DRAW_SRC  = 'src-drawing';
const DRAW_PREV = 'src-draw-preview';   // live preview while drawing

function initDrawSources(map: maplibregl.Map) {
    if (!map.getSource(DRAW_SRC)) {
        map.addSource(DRAW_SRC, { type: 'geojson', data: EMPTY_FC });
        // Fill for closed shapes
        map.addLayer({ id: 'lyr-draw-fill', type: 'fill', source: DRAW_SRC, paint: {
            'fill-color':   '#ffee44', 'fill-opacity': 0.12,
        }, filter: ['==', '$type', 'Polygon'] });
        // Line for all shapes
        map.addLayer({ id: 'lyr-draw-line', type: 'line', source: DRAW_SRC, paint: {
            'line-color': '#ffee44', 'line-width': 1.8,
            'line-dasharray': [4, 2],
        }});
        // Vertices
        map.addLayer({ id: 'lyr-draw-vert', type: 'circle', source: DRAW_SRC,
            filter: ['==', '$type', 'Point'], paint: {
            'circle-color': '#ffee44', 'circle-radius': 4,
            'circle-stroke-color': '#000', 'circle-stroke-width': 1,
        }});
    }

    if (!map.getSource(DRAW_PREV)) {
        map.addSource(DRAW_PREV, { type: 'geojson', data: EMPTY_FC });
        map.addLayer({ id: 'lyr-draw-prev-fill', type: 'fill', source: DRAW_PREV, paint: {
            'fill-color': '#ffee44', 'fill-opacity': 0.06,
        }, filter: ['==', '$type', 'Polygon'] });
        map.addLayer({ id: 'lyr-draw-prev-line', type: 'line', source: DRAW_PREV, paint: {
            'line-color': '#ffee44', 'line-width': 1.2, 'line-opacity': 0.6,
            'line-dasharray': [2, 2],
        }});
    }
}

interface DrawState {
    mode:     DrawMode;
    pts:      [number,number][];    // collected click points
    features: DrawnFeature[];
    eblOrigin: [number,number] | null;
}

function useDrawingTools(map: maplibregl.Map | null) {
    const [state, setState] = useState<DrawState>({
        mode: 'idle', pts: [], features: [], eblOrigin: null,
    });
    const stateRef = useRef(state);
    stateRef.current = state;

    const setMode = useCallback((mode: DrawMode) => {
        setState(s => ({ ...s, mode, pts: [], eblOrigin: null }));
        if (map) {
            map.getCanvas().style.cursor = mode === 'idle' ? '' : 'crosshair';
            // clear preview
            const prev = map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource | undefined;
            if (prev) prev.setData(EMPTY_FC);
        }
    }, [map]);

    const clearAll = useCallback(() => {
        setState(s => ({ ...s, pts: [], features: [], eblOrigin: null, mode: 'idle' }));
        if (map) {
            const src = map.getSource(DRAW_SRC) as maplibregl.GeoJSONSource | undefined;
            if (src) src.setData(EMPTY_FC);
            const prev = map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource | undefined;
            if (prev) prev.setData(EMPTY_FC);
            map.getCanvas().style.cursor = '';
        }
    }, [map]);

    const commitFeatures = useCallback((features: DrawnFeature[]) => {
        if (!map) return;
        const fc: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: features.map(f => ({
                ...f.geojson,
                properties: { ...(f.geojson.properties ?? {}), _drawId: f.id, _mode: f.mode },
            })),
        };
        (map.getSource(DRAW_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
    }, [map]);

    useEffect(() => {
        if (!map) return;

        const handleClick = (e: maplibregl.MapMouseEvent) => {
            const st = stateRef.current;
            if (st.mode === 'idle') return;
            const lng = e.lngLat.lng; const lat = e.lngLat.lat;
            const pt: [number,number] = [lng, lat];

            if (st.mode === 'ebl' || st.mode === 'vrm' || st.mode === 'brm') {
                if (!st.eblOrigin) {
                    setState(s => ({ ...s, eblOrigin: pt }));
                } else {
                    // Second click — commit
                    const bearing = bearingTo(st.eblOrigin, pt);
                    const dist    = distanceKm(st.eblOrigin, pt);
                    const feats: DrawnFeature[] = [...st.features];

                    if (st.mode === 'ebl' || st.mode === 'brm') {
                        const end = destPoint(st.eblOrigin, bearing, Math.max(dist, 200));
                        feats.push({ id: crypto.randomUUID(), mode: st.mode,
                            geojson: { type: 'Feature',
                                geometry: { type: 'LineString', coordinates: [st.eblOrigin, end] },
                                properties: { bearing: bearing.toFixed(1), type: 'EBL' },
                            }
                        });
                    }
                    if (st.mode === 'vrm' || st.mode === 'brm') {
                        feats.push({ id: crypto.randomUUID(), mode: st.mode,
                            geojson: circlePolygon(st.eblOrigin, dist),
                        });
                    }

                    setState(s => ({ ...s, pts: [], eblOrigin: null, features: feats }));
                    commitFeatures(feats);
                }
                return;
            }

            if (st.mode === 'circle') {
                if (st.pts.length === 0) {
                    setState(s => ({ ...s, pts: [pt] }));
                } else {
                    const radiusKm = distanceKm(st.pts[0], pt);
                    const feat: DrawnFeature = {
                        id: crypto.randomUUID(), mode: 'circle',
                        geojson: circlePolygon(st.pts[0], radiusKm),
                    };
                    const feats = [...st.features, feat];
                    setState(s => ({ ...s, pts: [], features: feats }));
                    commitFeatures(feats);
                }
                return;
            }

            // polygon / line / curve: accumulate points
            setState(s => ({ ...s, pts: [...s.pts, pt] }));
        };

        const handleDblClick = (e: maplibregl.MapMouseEvent) => {
            e.preventDefault(); // prevent zoom
            const st = stateRef.current;
            if (!['polygon','line','curve'].includes(st.mode)) return;
            const pts = st.pts;
            if (pts.length < 2) return;

            let geom: GeoJSON.Geometry;
            if (st.mode === 'polygon' && pts.length >= 3) {
                geom = { type: 'Polygon', coordinates: [[...pts, pts[0]]] };
            } else {
                geom = { type: 'LineString', coordinates: pts };
            }

            const feat: DrawnFeature = {
                id: crypto.randomUUID(), mode: st.mode,
                geojson: { type: 'Feature', geometry: geom, properties: {} },
            };
            const feats = [...st.features, feat];
            setState(s => ({ ...s, pts: [], features: feats }));
            commitFeatures(feats);

            const prev = map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource | undefined;
            if (prev) prev.setData(EMPTY_FC);
        };

        const handleMouseMove = (e: maplibregl.MapMouseEvent) => {
            const st = stateRef.current;
            if (st.mode === 'idle') return;
            const cursor: [number,number] = [e.lngLat.lng, e.lngLat.lat];
            const prev = map.getSource(DRAW_PREV) as maplibregl.GeoJSONSource | undefined;
            if (!prev) return;

            const feats: GeoJSON.Feature[] = [];

            if ((st.mode === 'ebl' || st.mode === 'vrm' || st.mode === 'brm') && st.eblOrigin) {
                const bearing = bearingTo(st.eblOrigin, cursor);
                const dist    = distanceKm(st.eblOrigin, cursor);
                if (st.mode === 'ebl' || st.mode === 'brm') {
                    const end = destPoint(st.eblOrigin, bearing, Math.max(dist, 200));
                    feats.push({ type:'Feature', geometry:{type:'LineString', coordinates:[st.eblOrigin,end]}, properties:{} });
                }
                if (st.mode === 'vrm' || st.mode === 'brm') {
                    feats.push(circlePolygon(st.eblOrigin, dist));
                }
            } else if (st.mode === 'circle' && st.pts.length === 1) {
                feats.push(circlePolygon(st.pts[0], distanceKm(st.pts[0], cursor)));
            } else if (['polygon','line','curve'].includes(st.mode) && st.pts.length >= 1) {
                const coords = [...st.pts, cursor];
                if (st.mode === 'polygon' && coords.length >= 3) {
                    feats.push({ type:'Feature', geometry:{type:'Polygon', coordinates:[[...coords, coords[0]]]}, properties:{} });
                } else {
                    feats.push({ type:'Feature', geometry:{type:'LineString', coordinates:coords}, properties:{} });
                }
            }

            prev.setData({ type:'FeatureCollection', features: feats });
        };

        map.on('click', handleClick);
        map.on('dblclick', handleDblClick);
        map.on('mousemove', handleMouseMove);

        return () => {
            map.off('click', handleClick);
            map.off('dblclick', handleDblClick);
            map.off('mousemove', handleMouseMove);
        };
    }, [map, commitFeatures]);

    return { state, setMode, clearAll };
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 11  HUD COMPONENTS
// ══════════════════════════════════════════════════════════════════════════════

function StatusDot({ status }: { status: Status }) {
    const color = status === 'ok'      ? '#22ff88'
                : status === 'error'   ? '#ff4444'
                : status === 'loading' ? '#ffaa00'
                : '#333';
    const glow = status === 'ok' || status === 'loading';
    return (
        <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: color, boxShadow: glow ? `0 0 5px ${color}` : undefined }} />
    );
}

const HUD_BOX = {
    background:     'rgba(4,10,8,0.85)',
    border:         '1px solid rgba(255,255,255,0.08)',
    backdropFilter: 'blur(6px)',
    boxShadow:      '0 2px 16px rgba(0,0,0,0.5)',
} as React.CSSProperties;

// ══════════════════════════════════════════════════════════════════════════════
//  § 12  DRAW TOOLBAR COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

type ToolDef = { mode: DrawMode; icon: string; label: string };
const DRAW_TOOLS: ToolDef[] = [
    { mode: 'polygon', icon: '⬡', label: 'Polygon / Geofence' },
    { mode: 'circle',  icon: '◯', label: 'Circle Zone' },
    { mode: 'line',    icon: '╱', label: 'Line' },
    { mode: 'curve',   icon: '⌒', label: 'Curve / Route' },
    { mode: 'ebl',     icon: '⊸', label: 'Electronic Bearing Line' },
    { mode: 'vrm',     icon: '⊙', label: 'Variable Range Marker' },
    { mode: 'brm',     icon: '⊕', label: 'Bearing & Range Marker' },
];

interface DrawToolbarProps {
    currentMode: DrawMode;
    onSetMode:   (m: DrawMode) => void;
    onClear:     () => void;
}

function DrawToolbar({ currentMode, onSetMode, onClear }: DrawToolbarProps) {
    return (
        <div className="absolute z-30 flex flex-col gap-0.5"
             style={{ left: '8px', top: '50%', transform: 'translateY(-50%)' }}>
            <div style={{ ...HUD_BOX, borderRadius: '6px', padding: '4px' }}
                 className="flex flex-col gap-0.5">
                <div className="font-mono text-[7px] tracking-widest text-zinc-500 px-1 py-0.5 uppercase">Tools</div>
                {DRAW_TOOLS.map(t => (
                    <button
                        key={t.mode}
                        title={t.label}
                        onClick={() => onSetMode(currentMode === t.mode ? 'idle' : t.mode)}
                        className="font-mono text-base w-8 h-8 flex items-center justify-center rounded transition-all duration-150"
                        style={{
                            background: currentMode === t.mode ? 'rgba(255,238,68,0.2)' : 'transparent',
                            border: currentMode === t.mode ? '1px solid rgba(255,238,68,0.6)' : '1px solid transparent',
                            color: currentMode === t.mode ? '#ffee44' : '#555',
                            cursor: 'pointer',
                        }}
                    >{t.icon}</button>
                ))}
                <div className="mt-1 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />
                <button
                    onClick={onClear}
                    title="Clear all drawings"
                    className="font-mono text-xs w-8 h-8 flex items-center justify-center rounded text-red-600 hover:text-red-400 transition-colors"
                    style={{ cursor: 'pointer', border: '1px solid transparent' }}
                >✕</button>
            </div>
            {currentMode !== 'idle' && (
                <div style={{ ...HUD_BOX, borderRadius: '6px', padding: '6px 8px' }}
                     className="font-mono text-[8px] text-amber-400 max-w-[90px] leading-snug text-center">
                    {currentMode === 'polygon' || currentMode === 'line' || currentMode === 'curve'
                        ? 'Click to add pts\nDbl-click to close'
                        : currentMode === 'circle'
                        ? 'Click center\nthen edge'
                        : 'Click origin\nthen cursor'}
                </div>
            )}
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 13  LAYER LEGEND PANEL
// ══════════════════════════════════════════════════════════════════════════════

function LegendPanel({ status, showControls }: { status: LayerStatus; showControls: boolean }) {
    const [collapsed, setCollapsed] = useState(false);
    return (
        <div className="absolute top-3 z-30" style={{ right: showControls ? '52px' : '8px' }}>
            <div style={{ ...HUD_BOX, borderRadius: '6px', minWidth: '170px' }}
                 className="font-mono text-[8.5px] leading-relaxed px-3 py-2">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-[8px] tracking-[0.18em] text-zinc-500 uppercase">Layer Legend</span>
                    <button onClick={() => setCollapsed(c => !c)}
                        className="text-zinc-600 hover:text-zinc-300 text-[10px] leading-none ml-2"
                        style={{ cursor:'pointer', border:'none', background:'transparent' }}>
                        {collapsed ? '▼' : '▲'}
                    </button>
                </div>
                {!collapsed && <>
                    {ZONE_DEFS.map(d => (
                        <div key={d.id} className="flex items-center gap-2 mb-[3px]">
                            <svg width="26" height="9" className="shrink-0">
                                <line x1="0" y1="4.5" x2="26" y2="4.5"
                                    stroke={d.color} strokeWidth={d.id==='eez'||d.id==='imbl' ? 2 : 1.5}
                                    strokeDasharray={d.dash.join(' ') || '0'} />
                                {d.fill && (
                                    <rect x="0" y="0" width="26" height="9"
                                        fill={d.color} fillOpacity={d.fillAlpha * 2.5} />
                                )}
                            </svg>
                            <span className="text-zinc-300 flex-1">{d.label}</span>
                            <StatusDot status={status[d.id as LayerKey]} />
                        </div>
                    ))}
                    <div className="my-1.5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />
                    {/* OpenSeaMap */}
                    <div className="flex items-center gap-2 mb-[3px]">
                        <svg width="26" height="9" className="shrink-0">
                            <rect x="0" y="1" width="26" height="7"
                                fill="rgba(100,180,255,0.25)" stroke="rgba(100,180,255,0.55)" strokeWidth="0.5" />
                        </svg>
                        <span className="text-zinc-300 flex-1">OpenSeaMap</span>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ background:'#22ff88', boxShadow:'0 0 4px #22ff88' }} />
                    </div>
                    {POI_DEFS.map(d => (
                        <div key={d.id} className="flex items-center gap-2 mb-[3px]">
                            <svg width="26" height="9" className="shrink-0">
                                <circle cx="5" cy="4.5" r="3.5" fill={d.color} />
                            </svg>
                            <span className="text-zinc-300 flex-1">{d.label}</span>
                            <StatusDot status={status[d.id as LayerKey]} />
                        </div>
                    ))}
                    <div className="mt-2 text-zinc-600 text-[7px] leading-snug border-t pt-1"
                        style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        Marine Regions WFS · Overpass API<br/>
                        OpenSeaMap · ICAO FIR · MRCC ISRR<br/>
                        IndexedDB Hybrid Cache Active
                    </div>
                </>}
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 14  INNER MAP COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?:       [number, number];
    zoom?:         number;
    showControls?: boolean;
    showGrid?:     boolean;
}

function TacticalMaritimeMapInner({
    center = [88.0, 20.5], zoom = 7.5,
    showControls = true, showGrid = true,
    className, ...props
}: TacticalMaritimeMapProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const mapRef       = useRef<maplibregl.Map | null>(null);
    const [ready, setReady]   = useState(false);
    const [clock, setClock]   = useState('');
    const [cursorPos, setCursorPos] = useState<{ lat: number; lng: number } | null>(null);

    const { mapState, setMapState } = useMapGlobalState();

    const syncState = useCallback(() => {
        const m = mapRef.current; if (!m) return;
        const c = m.getCenter(); const b = m.getBounds();
        setMapState({
            center: { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) },
            bounds: { north: +b.getNorth().toFixed(6), south: +b.getSouth().toFixed(6),
                      east:  +b.getEast().toFixed(6),  west:  +b.getWest().toFixed(6) },
            zoom: +m.getZoom().toFixed(2),
        });
    }, [setMapState]);

    useEffect(() => {
        if (!containerRef.current) return;

        const map = new maplibregl.Map({
            container: containerRef.current,
            style:     'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
            center, zoom,
            attributionControl: false,
            pitch: 0,
        });
        mapRef.current = map;

        if (showControls) {
            map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
        }
        map.addControl(new maplibregl.ScaleControl({ maxWidth: 160, unit: 'metric' }), 'bottom-left');
        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

        map.on('load', () => {
            // OpenSeaMap nautical overlay (TSS, buoys, lights, wrecks, depth contours)
            map.addSource('openseamap', {
                type: 'raster',
                tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
                tileSize: 256, maxzoom: 18,
                attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a>',
            });
            map.addLayer({ id:'osm-seamark', type:'raster', source:'openseamap',
                paint: { 'raster-opacity': 0.68 },
            });

            initDrawSources(map);
            map.resize();
            syncState();
            setReady(true);
        });

        map.on('moveend', syncState);
        map.on('zoomend', syncState);
        map.on('mousemove', (e) => {
            setCursorPos({ lat: +e.lngLat.lat.toFixed(5), lng: +e.lngLat.lng.toFixed(5) });
        });

        const tick = () => {
            const now = new Date();
            const utc = now.toISOString().slice(11, 19);
            const ist = new Date(now.getTime() + 5.5*3600_000).toISOString().slice(11, 19);
            setClock(`UTC ${utc}  ·  IST ${ist}`);
        };
        tick(); const timer = setInterval(tick, 1_000);

        return () => {
            clearInterval(timer);
            map.remove();
            mapRef.current = null;
            setReady(false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const layerStatus = useMaritimeLayers(ready ? mapRef.current : null, mapState.bounds);

    const { state: drawState, setMode, clearAll } = useDrawingTools(
        ready ? mapRef.current : null
    );

    const scaleLabel = useMemo(() => {
        const r = Math.round(Math.pow(2, 20 - mapState.zoom) * 120_000);
        return `1:${r.toLocaleString()}`;
    }, [mapState.zoom]);

    const anyLoading = Object.values(layerStatus).some(v => v === 'loading');

    return (
        <div
            className={cn(
                'flex-1 relative overflow-hidden border rounded-md',
                'border-dashed border-emerald-900/50 bg-black',
                className,
            )}
            {...props}
        >
            {/* CRT scanline overlay */}
            <div className="absolute inset-0 pointer-events-none z-10"
                style={{ background:'repeating-linear-gradient(0deg,#00000008 0px,#00000008 2px,transparent 2px,transparent 4px)' }} />

            {/* Base map */}
            <div ref={containerRef} className="absolute inset-0 w-full h-full" />

            {/* Grid */}
            {ready && showGrid && mapRef.current && <GridCanvas map={mapRef.current} />}

            {/* ── TOP-LEFT: Map center ──────────────────────────────────── */}
            <div className="absolute top-3 left-12 z-30 pointer-events-none">
                <div style={{ ...HUD_BOX, borderRadius:'6px', border:'1px solid rgba(34,255,136,0.25)' }}
                     className="font-mono text-[10px] leading-relaxed px-3 py-2">
                    <div className="text-[7.5px] tracking-[0.2em] text-emerald-700 mb-1 uppercase">◎ Map Center</div>
                    <div className="text-emerald-400">LAT <span className="text-white tabular-nums ml-1">
                        {Math.abs(mapState.center.lat).toFixed(5)}°{mapState.center.lat>=0?'N':'S'}
                    </span></div>
                    <div className="text-emerald-400">LNG <span className="text-white tabular-nums ml-1">
                        {Math.abs(mapState.center.lng).toFixed(5)}°{mapState.center.lng>=0?'E':'W'}
                    </span></div>
                    <div className="text-[7.5px] mt-1.5 tabular-nums text-emerald-800">
                        Z {mapState.zoom.toFixed(1)} · {scaleLabel} · WGS-84
                    </div>
                </div>
            </div>

            {/* ── TOP-CENTER: Clock + status ────────────────────────────── */}
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
                <div style={{ ...HUD_BOX, borderRadius:'6px' }}
                     className="font-mono text-[9px] px-4 py-1.5 flex items-center gap-3 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse"
                        style={{ background:'#22ff88', boxShadow:'0 0 4px #22ff88' }} />
                    <span className="text-zinc-300">{clock}</span>
                    {anyLoading && <span className="text-amber-400 animate-pulse">⟳ FETCHING</span>}
                </div>
            </div>

            {/* ── BOTTOM-LEFT: Viewport bounds + cursor pos ─────────────── */}
            <div className="absolute z-30 pointer-events-none" style={{ bottom:'36px', left:'48px' }}>
                <div style={{ ...HUD_BOX, borderRadius:'6px' }}
                     className="font-mono text-[9px] leading-relaxed px-3 py-2">
                    <div className="text-[7.5px] tracking-widest text-zinc-600 mb-1 uppercase">Viewport</div>
                    <div className="text-zinc-400">
                        N <span className="text-white tabular-nums">{mapState.bounds.north.toFixed(3)}°</span>
                        {'  '}S <span className="text-white tabular-nums">{mapState.bounds.south.toFixed(3)}°</span>
                    </div>
                    <div className="text-zinc-400">
                        E <span className="text-white tabular-nums">{mapState.bounds.east.toFixed(3)}°</span>
                        {'  '}W <span className="text-white tabular-nums">{mapState.bounds.west.toFixed(3)}°</span>
                    </div>
                    {cursorPos && (
                        <div className="mt-1 border-t pt-1" style={{ borderColor:'rgba(255,255,255,0.06)' }}>
                            <div className="text-[7.5px] tracking-widest text-zinc-600 uppercase mb-0.5">Cursor</div>
                            <div className="text-zinc-400">
                                {Math.abs(cursorPos.lat).toFixed(5)}°{cursorPos.lat>=0?'N':'S'}
                                {'  '}
                                {Math.abs(cursorPos.lng).toFixed(5)}°{cursorPos.lng>=0?'E':'W'}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ── LEGEND PANEL ──────────────────────────────────────────── */}
            <LegendPanel status={layerStatus} showControls={showControls} />

            {/* ── DRAWING TOOLBAR ───────────────────────────────────────── */}
            {ready && <DrawToolbar currentMode={drawState.mode} onSetMode={setMode} onClear={clearAll} />}

            {/* ── CROSSHAIR ─────────────────────────────────────────────── */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none"
                 style={{ zIndex: 25 }}>
                <div className="relative opacity-45">
                    <div className="absolute" style={{ top:'50%', left:'-28px', right:'-28px', height:'1px',
                        background:'rgba(255,255,255,0.5)', transform:'translateY(-50%)' }} />
                    <div className="absolute" style={{ left:'50%', top:'-28px', bottom:'-28px', width:'1px',
                        background:'rgba(255,255,255,0.5)', transform:'translateX(-50%)' }} />
                    <div style={{ width:'12px', height:'12px',
                        border:'1px solid rgba(255,255,255,0.5)', borderRadius:'50%' }} />
                </div>
            </div>

            {/* ── GLOBAL STYLES ─────────────────────────────────────────── */}
            <style>{`
                .maplibregl-popup-content { background:transparent!important;padding:0!important;box-shadow:none!important; }
                .maplibregl-popup-tip { display:none!important; }
                .tac-popup-inner {
                    font-family:'Courier New',Courier,monospace;
                    font-size:10px; color:#22ff88;
                    background:rgba(4,10,8,0.95);
                    padding:8px 12px;
                    border:1px solid rgba(34,255,136,0.35);
                    border-radius:4px;
                    min-width:140px;
                    box-shadow:0 0 20px rgba(34,255,136,0.1);
                }
                .tac-popup-title { color:#fff; font-weight:700; margin-bottom:3px; font-size:11px; }
                .tac-popup-sub   { color:#555; font-size:9px; letter-spacing:0.1em; }
                .tac-popup-coord { color:#22ff88; margin-top:5px; font-size:9px; }
                .tac-popup-wgs   { color:#334; font-size:7.5px; margin-top:2px; }
                .maplibregl-ctrl-scale {
                    background:rgba(4,10,8,0.85)!important;
                    border-color:rgba(255,255,255,0.12)!important;
                    color:#555!important;
                    font-family:'Courier New',monospace!important;
                    font-size:8.5px!important;
                }
                .maplibregl-ctrl-attrib {
                    background:rgba(4,10,8,0.75)!important;
                    color:#333!important; font-size:7.5px!important;
                }
                .maplibregl-ctrl-attrib a { color:#444!important; }
            `}</style>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
//  § 15  PUBLIC EXPORT  (self-wrapping)
// ══════════════════════════════════════════════════════════════════════════════

export default function TacticalMaritimeMap(props: TacticalMaritimeMapProps) {
    const parentCtx = useContext(MapStateContext);
    if (parentCtx) return <TacticalMaritimeMapInner {...props} />;
    return (
        <MapStateProvider>
            <TacticalMaritimeMapInner {...props} />
        </MapStateProvider>
    );
}
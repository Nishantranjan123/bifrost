// ══════════════════════════════════════════════════════════════════════════════
//  §1  TYPES
// ══════════════════════════════════════════════════════════════════════════════

export interface MapBounds { north: number; south: number; east: number; west: number; }
export interface MapGlobalState {
    center: { lat: number; lng: number };
    bounds: MapBounds;
    zoom: number;
}

export type DrawMode = 'idle' | 'polygon' | 'circle' | 'line' | 'ebl' | 'vrm' | 'brm' | 'coord-copy' | 'loc-drop';
export interface DrawnFeature {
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

export interface LayerSpec {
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

export type DrawFn = (ctx: CanvasRenderingContext2D, sz: number, col: string) => void;

export type LoadStatus = 'idle' | 'loading' | 'ok' | 'error';
export type LayerLoadState = Record<string, LoadStatus>;

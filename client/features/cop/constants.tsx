import { DrawFn, LayerSpec } from "./types";

export const LAYER_SPECS: LayerSpec[] = [
    // ── Maritime zones ───────────────────────────────────────────────────────
    { file: 'eez_in.json', srcId: 'src-eez', label: 'EEZ (200nm)', color: '#1AAFDC', kind: 'zone', fill: true, fillAlpha: 0.06, lineWidth: 2.5, dash: [] },
    { file: 'tw.json', srcId: 'src-tw', label: 'TW (12nm)', color: '#00C44A', kind: 'zone', fill: true, fillAlpha: 0.08, lineWidth: 1.5, dash: [6, 2] },
    { file: 'cz.json', srcId: 'src-cz', label: 'CZ (24nm)', color: '#D4A500', kind: 'zone', fill: true, fillAlpha: 0.05, lineWidth: 1.7, dash: [4, 2, 1, 2] },
    { file: 'sl.json', srcId: 'src-sl', label: 'SHP-LANES', color: '#CC2233', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 1.25, dash: [4, 2, 1, 2], indiaOwned: true },
    { file: 'sl.json', srcId: 'tss', label: 'LND-LANES', color: '#C8A800', kind: 'tile', fill: false, fillAlpha: 0, lineWidth: 0.9, dash: [4, 2, 1, 2], indiaOwned: true },
    { file: 'imbl.json', srcId: 'src-imbl', label: 'IMBL', color: '#FF3355', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 2, dash: [12, 3] },
    { file: 'isrr.json', srcId: 'src-isrr', label: 'ISRR', color: '#B06010', kind: 'zone', fill: true, fillAlpha: 0.04, lineWidth: 1.2, dash: [8, 3, 2, 3], indiaOwned: true },
    { file: 'fir_in.json', srcId: 'src-fir', label: 'FIR (India)', color: '#9933CC', kind: 'zone', fill: false, fillAlpha: 0, lineWidth: 1.2, dash: [14, 4, 2, 4], indiaOwned: true },
    { file: 'mpa.json', srcId: 'src-mpa', label: 'MPA', color: '#E07020', kind: 'zone', fill: true, fillAlpha: 0.07, lineWidth: 0.9, dash: [4, 2] },
    { file: 'oda.json', srcId: 'src-oda', label: 'ODA / Safety', color: '#C0359A', kind: 'zone', fill: true, fillAlpha: 0.05, lineWidth: 0.8, dash: [2, 2], indiaOwned: true },
    // ── Point-of-interest markers ─────────────────────────────────────────────
    { file: 'ports.json', srcId: 'src-ports', label: 'Port', color: '#F0D060', kind: 'poi', radius: 7, strokeColor: '#1a1000' },
    { file: 'anchorages.json', srcId: 'src-anch', label: 'Anchorage', color: '#D06820', kind: 'poi', radius: 6, strokeColor: '#0a0400' },
    { file: 'radar.json', srcId: 'src-radar', label: 'Radar Station', color: '#20C8D0', kind: 'poi', radius: 6, strokeColor: '#001a1a' },
    { file: 'spm.json', srcId: 'src-spm', label: 'SPM', color: '#D040A0', kind: 'poi', radius: 6, strokeColor: '#1a0010' },
    { file: 'platforms.json', srcId: 'src-plat', label: 'Oil Platform', color: '#E04800', kind: 'poi', radius: 6, strokeColor: '#1a0600' },
    { file: 'oil_terminals.json', srcId: 'src-oiltm', label: 'Oil Terminal', color: '#C07820', kind: 'poi', radius: 6, strokeColor: '#0a0500' },
];

export const INDIA_EXPR: maplibregl.ExpressionSpecification = [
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

export const POI_ICON_DRAWS: Record<string, DrawFn> = {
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

export const DEFAULT_VISIBLE = new Set(['src-eez', 'src-tw', 'src-cz']);

export const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export const HUDBOX: React.CSSProperties = {
    background: 'rgba(4,10,8,0.90)',
    border: '1px solid rgba(255,255,255,0.08)',
    backdropFilter: 'blur(6px)',
    boxShadow: '0 2px 18px rgba(0,0,0,0.60)',
    borderRadius: '5px',
};

export const RINGS_SRC = 'src-range-rings';

export const MISSION_SRC = 'src-mission';

export interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?: [number, number];
    zoom?: number;
    showControls?: boolean;
    showGrid?: boolean;
}

export interface TacticalMaritimeMapStyles {
    name: string;
    style: string;
    label?: string;
}

export const STYLES: TacticalMaritimeMapStyles[] = [
    { name: 'satellite', style: 'https://api.maptiler.com/maps/hybrid-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Satellite' },
    { name: 'streets', style: 'https://api.maptiler.com/maps/streets-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Streets' },
    { name: 'topo', style: 'https://api.maptiler.com/maps/topo-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Topographic' },
    { name: 'darkmatter', style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json', label: 'Dark Matter' },
    { name: 'outdoor', style: 'https://api.maptiler.com/maps/outdoor-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Outdoor' },
    { name: 'backdrop', style: 'https://api.maptiler.com/maps/backdrop-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Backdrop' },
    { name: 'dataviz', style: 'https://api.maptiler.com/maps/dataviz-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Visual' },
    { name: 'hillside', style: 'https://api.maptiler.com/maps/landscape-v4/style.json?key=kb2TePs5N8FkjUpg9FPM', label: 'Hill' },
];
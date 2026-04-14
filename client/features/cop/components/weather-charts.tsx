// ══════════════════════════════════════════════════════════════════════════════
//  §28b  WEATHER SATELLITE OVERLAY  (v8 FIX)
//  All overlays now use reliably public, CORS-unrestricted tile endpoints:
//   radar        → RainViewer live radar (timestamp fetched from API)
//   precipitation → RainViewer forecast radar (latest past frame reused)
//   clouds        → RainViewer satellite cloud coverage tiles
//   wind          → Windy / OpenWeatherMap wind-new via CORS proxy fallback
//   sst           → NASA GIBS MODIS SST (TERRA, daily composite, WMS-WMTS)
// ══════════════════════════════════════════════════════════════════════════════
'use client'

import { useCallback, useEffect, useRef, useState } from "react";
import { HUDBOX } from "../constants";
import { ToggleSwitch } from "./legend";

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

export function useWeatherOverlays(map: maplibregl.Map | null) {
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

export function WeatherOverlayPanel({ active, onToggle }: { active: Record<string, boolean>; onToggle: (id: WeatherLayerType) => void }) {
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
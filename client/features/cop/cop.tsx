'use client'

import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { HUDBOX, STYLES, TacticalMaritimeMapProps } from "./constants";
import { MapStateContext, MapStateProvider, useMapGlobalState } from "./contexts/GlobalMapState.context";
import { GeoZonePanel, useGeoZones, ZoneContextMenu, ZoneCtxMenuState } from "./components/panels/geozone";
import { DetailSidebar, SidebarFeature } from "./components/right-sidebar";
import { ROEPanel, useROEZones } from "./components/panels/roe";
import { NauticalOverlayPanel, useNauticalOverlays } from "./components/nautical-overlay";
import { useWeatherOverlays, WeatherOverlayPanel } from "./components/weather-charts";
import { MilFeaturesPanel, useASWGrid, useContactTrails, useThreatVectors } from "./components/military-features";
import { MissionPanel, useMission } from "./components/panels/mission";
import { IntelPanel } from "./components/panels/intel";
import { MetocPanel } from "./components/panels/metoc";
import { SitrepPanel } from "./components/panels/sitrep";
import { RangeRingsPanel, useRangeRings } from "./components/panels/range-rings";
import { Toolbar } from "./components/toolbar";
import { Legend } from "./components/legend";
import { CoordDisplay } from "./components/coordinate-hud";
import { QuickNavPanel } from "./components/quick-nav";
import { GlobalBoundaryToggle, useGlobalBoundaryToggle } from "./components/display-toggle";
import { GridCanvas } from "./components/GridCanvas";
import { cn } from "@/lib/utils";
import { SpecialCursorMode, useDroppedPins } from "./components/coord-drop-tool";
import { initDrawSources, useDrawing } from "./components/drawing";
import { useContacts } from "./components/panels/contact";
import { useLayerVisibility, useStaticLayers } from "./components/Layers";
import { registerPOIImages } from "./components/PoiIcons";
import { attachHoverTooltip } from "./components/tooltip";
import { useNightVision } from "./components/night-vision";
import { DrawnFeature, ThreatCon } from "./types";
import { exportMapPNG } from './components/map-export';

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
            // map.addSource('osm-sea', { type: 'raster', tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 18, attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a>' });
            // map.addLayer({ id: 'osm-sea-lyr', type: 'raster', source: 'osm-sea', paint: { 'raster-opacity': 0.68 } });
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
            // if (!map.getSource('osm-sea')) {
            //     map.addSource('osm-sea', {
            //         type: 'raster',
            //         tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
            //         tileSize: 256, maxzoom: 18,
            //         attribution: '© <a href="https://www.openseamap.org" target="_blank">OpenSeaMap</a>',
            //     });
            //     map.addLayer({ id: 'osm-sea-lyr', type: 'raster', source: 'osm-sea', paint: { 'raster-opacity': 0.68 } });
            // }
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
    const { showAll: showGlobalBoundaries, setShowAll: setShowGlobalBoundaries } = useGlobalBoundaryToggle(ready ? mapRef.current : null, ready);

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

    const anyLoading = Object.values(loadState).some(v => v === 'loading');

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

            {/* Global / India boundary toggle (top-center) */}
            {ready && <GlobalBoundaryToggle showAll={showGlobalBoundaries} onToggle={() => setShowGlobalBoundaries(v => !v)} />}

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
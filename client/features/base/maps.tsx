'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { cn } from '@/lib/utils';

interface TacticalMaritimeMapProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> {
    center?: [number, number];
    zoom?: number;
    showControls?: boolean;
    showGrid?: boolean;
}

export default function TacticalMaritimeMap({
    center = [88.0, 20.5],
    zoom = 7.5,
    showControls = true,
    showGrid = true,
    className,
    ...props
}: TacticalMaritimeMapProps) {
    const mapContainer = useRef<HTMLDivElement>(null);
    const mapInstance = useRef<maplibregl.Map | null>(null);

    // Dynamic HUD States
    const [crosshairPosition, setCrosshairPosition] = useState<{ lat: number; lng: number; name?: string }>({
        lat: 20.5,
        lng: 88.0,
    });

    const [scaleInfo, setScaleInfo] = useState<{ ratio: string; zoom: number }>({
        ratio: '1:1,500,000',
        zoom: 7.5,
    });

    const addLocationGrid = (map: maplibregl.Map) => {
        const gridSourceId = 'latlon-grid';
        const gridLayerId = 'latlon-grid-lines';

        // Safety check + remove previous grid if exists (prevents duplicates on hot reload)
        if (map.getSource(gridSourceId)) {
            if (map.getLayer(gridLayerId)) map.removeLayer(gridLayerId);
            map.removeSource(gridSourceId);
        }

        const step = 1; // Change to 0.5 or 0.25 for denser grid

        const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];

        // Vertical lines (Longitude)
        for (let lng = -180; lng <= 180; lng += step) {
            features.push({
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: [[lng, -85], [lng, 85]]
                },
                properties: { type: 'longitude', value: lng }
            });
        }

        // Horizontal lines (Latitude)
        for (let lat = -80; lat <= 80; lat += step) {
            features.push({
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: [[-180, lat], [180, lat]]
                },
                properties: { type: 'latitude', value: lat }
            });
        }

        map.addSource(gridSourceId, {
            type: 'geojson',
            data: {
                type: 'FeatureCollection',
                features
            }
        });

        map.addLayer({
            id: gridLayerId,
            type: 'line',
            source: gridSourceId,
            layout: {
                'line-join': 'round',
                'line-cap': 'round'
            },
            paint: {
                'line-color': '#22ff88',     // Tactical green color
                'line-opacity': 0.28,
                'line-width': 1.0,
                'line-dasharray': [3, 2]     // Subtle dashed line
            }
        });
    };

    // Memoized update function to prevent unnecessary re-renders
    const updateCrosshairInfo = useCallback(() => {
        if (!mapInstance.current) return;

        const mapCenter = mapInstance.current.getCenter();
        const currentZoom = mapInstance.current.getZoom();

        setCrosshairPosition({
            lat: parseFloat(mapCenter.lat.toFixed(4)),
            lng: parseFloat(mapCenter.lng.toFixed(4)),
        });

        // Better dynamic scale calculation
        const scaleRatio = Math.round(Math.pow(2, 20 - currentZoom) * 120000);
        setScaleInfo({
            ratio: `1:${scaleRatio.toLocaleString()}`,
            zoom: parseFloat(currentZoom.toFixed(1)),
        });
    }, []);

    useEffect(() => {
        if (!mapContainer.current) return;

        const styleUrl = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

        mapInstance.current = new maplibregl.Map({
            container: mapContainer.current,
            style: styleUrl,
            center: center,
            zoom: zoom,
            attributionControl: false,
            pitch: 0,
        });

        if (showControls) {
            mapInstance.current.addControl(
                new maplibregl.NavigationControl({ showCompass: true }),
                'top-right'
            );
        }

        // Built-in Scale Control (shows real km/miles at bottom)
        mapInstance.current.addControl(
            new maplibregl.ScaleControl({
                maxWidth: 180,
                unit: 'metric'
            }),
            'bottom-left'
        );

        // Load handler - important for initial resize and update
        mapInstance.current.on('load', () => {
            setTimeout(() => {
                mapInstance.current?.resize();
                updateCrosshairInfo();
            }, 150);

            if (showGrid) {
                // addLocationGrid(mapInstance.current);
            }
        });

        // Update HUD when user moves the map
        mapInstance.current.on('moveend', updateCrosshairInfo);
        mapInstance.current.on('zoomend', updateCrosshairInfo);

        // Cleanup
        return () => {
            if (mapInstance.current) {
                mapInstance.current.remove();
                mapInstance.current = null;
            }
        };
    }, []);

    return (
        <div
            className={cn(
                'flex-1 relative overflow-hidden border rounded-md border-dashed border-muted-foreground bg-black',
                className
            )}
            {...props}
        >
            {/* Tactical scanline overlay */}
            <div className="absolute inset-0 pointer-events-none z-10 bg-[repeating-linear-gradient(0deg,#00000008_0px,#00000008_3px,transparent_3px,transparent_6px)]" />

            {/* Map Container - Fixed */}
            <div ref={mapContainer} className="absolute inset-0 w-full h-full" />

            {/* <div className="absolute top-4 left-4 z-30 font-mono text-xs bg-black/70 backdrop-blur-md border border-emerald-500/40 px-4 py-3 rounded text-emerald-400 leading-tight shadow-xl">
        <div className="text-emerald-300 mb-1 font-semibold">CROSSHAIR TARGET</div>
        <div>LAT: <span className="text-white tabular-nums">{crosshairPosition.lat}</span></div>
        <div>LNG: <span className="text-white tabular-nums">{crosshairPosition.lng}</span></div>
        <div className="text-[10px] text-emerald-500/70 mt-2">
          BAY OF BENGAL • INDIAN EEZ
        </div>
      </div>

      <div className="absolute top-4 right-4 z-30 font-mono text-xs bg-black/70 backdrop-blur-md border border-zinc-700 px-4 py-3 rounded text-zinc-300 flex flex-col gap-1 items-end shadow-xl">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
          LIVE FEED • SATCOM ACTIVE
        </div>
        <div>UTC: <span className="tabular-nums">{new Date().toISOString().slice(11, 19)}</span></div>
        <div>VESSELS IN SECTOR: <span className="text-emerald-400">28</span></div>
        <div>EEZ INTEGRITY: <span className="text-amber-400">MONITORED</span></div>
      </div>

      <div className="absolute bottom-4 left-4 z-30 font-mono text-[10px] bg-black/70 backdrop-blur-md border border-zinc-700 px-3 py-2 rounded text-zinc-400 shadow-xl">
        SCALE: {scaleInfo.ratio} • ZOOM: {scaleInfo.zoom} • AIS: ACTIVE • DEPTH: OFF
      </div>

      <div className="absolute bottom-4 right-4 z-30 font-mono text-xs bg-black/70 backdrop-blur-md border border-zinc-700 px-4 py-2 rounded text-zinc-300 text-right shadow-xl">
        ACCURACY: ±15m<br />
        OPERATOR: CG-OPS • 12 APR 2026
      </div>

      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none opacity-60">
        <div className="w-8 h-8 border border-white/50 rounded-full" />
        <div className="absolute top-1/2 left-1/2 w-12 h-[1px] bg-white/40 -translate-x-1/2" />
        <div className="absolute top-1/2 left-1/2 h-12 w-[1px] bg-white/40 -translate-y-1/2" />
      </div> */}
        </div>
    );
}
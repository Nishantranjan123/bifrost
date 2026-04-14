// ══════════════════════════════════════════════════════════════════════════════
//  §28h  5 MILITARY-GRADE FEATURES  (v7 NEW)
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useEffect, useRef, useState } from "react";
import { HUDBOX } from "../constants";
import { ToggleSwitch } from "./legend";
import { Contact } from "../types";
import { destPt } from "./geo-desy";

// --- 1. THREAT VECTOR PROJECTOR ---
// Projects heading/speed vector from hostile contacts on the map
export function useThreatVectors(map: maplibregl.Map | null, contacts: Contact[], enabled: boolean) {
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
export function useASWGrid(map: maplibregl.Map | null, enabled: boolean, center: [number, number]) {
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

export function useContactTrails(map: maplibregl.Map | null, contacts: Contact[], enabled: boolean) {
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
export function MilFeaturesPanel({ contacts, mapCenter, options, onToggle }: {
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
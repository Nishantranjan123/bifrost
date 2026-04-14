'use client'

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_VISIBLE, EMPTY_FC, INDIA_EXPR, LAYER_SPECS } from "../constants";
import { LayerLoadState, LayerSpec, LoadStatus } from "../types";
import { applyZoneLayers, upsertGeoJSON } from "./LayersHelpers";
import { buildForeignColorExpr } from "./DynamicCountryColor";
import { applyPoiLayer } from "./PoiIcons";
import { attachClickPopups } from "./Popups";

/**
 * v10 FIX: useStaticLayers now accepts a `visibleRef` so that after each layer
 * is (re-)loaded following a style change, the user's prior toggle state is
 * re-applied immediately instead of resetting everything to DEFAULT_VISIBLE.
 *
 * A `loadGenRef` generation counter guarantees that in-flight fetch promises
 * from the previous style are silently discarded when the style changes mid-load.
 */
export function useStaticLayers(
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

/**
 * v10 FIX: useLayerVisibility now returns a `visibleRef` (always in sync with
 * the `visible` React state) so that useStaticLayers can read the user's
 * current toggle preferences without them being stale closures.
 */
export function useLayerVisibility(map: maplibregl.Map | null) {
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
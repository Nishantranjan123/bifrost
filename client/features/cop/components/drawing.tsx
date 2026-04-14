// ══════════════════════════════════════════════════════════════════════════════
//  §12  DRAWING TOOLS
// ══════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_FC } from "../constants";
import { DrawMode, DrawnFeature } from "../types";
import { bearing, circlePoly, destPt, distKm } from "./geo-desy";

const DRAW_SRC = 'src-draw-commit';
const DRAW_PREV = 'src-draw-preview';

export function initDrawSources(map: maplibregl.Map) {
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

export function useDrawing(map: maplibregl.Map | null) {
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
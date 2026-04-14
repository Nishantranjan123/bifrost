// ══════════════════════════════════════════════════════════════════════════════
//  §6  LAYER HELPERS  (v6: dynamic color + thinner/dimmer lines)
// ══════════════════════════════════════════════════════════════════════════════

import { INDIA_EXPR } from "../constants";
import { LayerSpec, LoadStatus } from "../types";

export function upsertGeoJSON(map: maplibregl.Map, srcId: string, data: GeoJSON.FeatureCollection) {
    const src = map.getSource(srcId);
    if (src) (src as maplibregl.GeoJSONSource).setData(data);
    else map.addSource(srcId, { type: 'geojson', data, generateId: true });
}

/**
 * v6: Accepts optional `dynamicColorExpr` produced by buildForeignColorExpr().
 * India opacity 0.60 (was 0.92); foreign opacity 0.20 (was 0.28) – geo refs are
 * background only; India layer fill alpha reduced proportionally.
 */
export function applyZoneLayers(
    map: maplibregl.Map,
    sp: LayerSpec,
    dynamicColorExpr?: maplibregl.ExpressionSpecification,
) {
    const fillId = `lyr-${sp.srcId}-fill`;
    const lineId = `lyr-${sp.srcId}-line`;
    const hitId = `lyr-${sp.srcId}-hit`;

    const isIndia: maplibregl.ExpressionSpecification = sp.indiaOwned
        ? (true as unknown as maplibregl.ExpressionSpecification)
        : INDIA_EXPR;

    const colorExpr: maplibregl.ExpressionSpecification = dynamicColorExpr
        ?? (['case', isIndia, sp.color, '#1e1208'] as maplibregl.ExpressionSpecification);

    if (sp.fill && !map.getLayer(fillId)) {
        map.addLayer({
            id: fillId, type: 'fill', source: sp.srcId,
            paint: {
                'fill-color': colorExpr,
                'fill-opacity': ['case', isIndia, sp.fillAlpha ?? 0.05, 0.010] as maplibregl.ExpressionSpecification,
            },
        });
    }

    if (!map.getLayer(lineId)) {
        const linePaint: maplibregl.LineLayerSpecification['paint'] = {
            'line-color': colorExpr,
            'line-opacity': ['case', isIndia, 0.60, 0.20] as maplibregl.ExpressionSpecification,
            'line-width': sp.lineWidth ?? 0.9,
        };
        if (sp.dash?.length) linePaint['line-dasharray'] = sp.dash as maplibregl.ExpressionSpecification;
        map.addLayer({
            id: lineId, type: 'line', source: sp.srcId,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: linePaint,
        });
    }

    // Narrower hit-band for more precise element selection
    if (!map.getLayer(hitId)) {
        map.addLayer({
            id: hitId, type: 'line', source: sp.srcId,
            paint: { 'line-color': 'rgba(0,0,0,0)', 'line-width': 8 },
        });
    }
}

export function Dot({ s }: { s: LoadStatus }) {
    const c = s === 'ok' ? '#22ff88' : s === 'error' ? '#ff4444' : s === 'loading' ? '#ffaa00' : '#333';
    return <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
        style={{ background: c, boxShadow: s === 'ok' || s === 'loading' ? `0 0 5px ${c}` : undefined }} />;
}
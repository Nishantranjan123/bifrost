// ══════════════════════════════════════════════════════════════════════════════
//  §28i  GLOBAL / INDIA-ONLY BOUNDARY TOGGLE WIDGET  (v7 NEW)
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useEffect, useState } from "react";
import { HUDBOX, INDIA_EXPR, LAYER_SPECS } from "../constants";


export function useGlobalBoundaryToggle(map: maplibregl.Map | null, ready: boolean) {
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        if (!map || !ready) return;
        // When showAll = false (India only): lower opacity on non-India zones
        // When showAll = true: full opacity everywhere
        const opacity = showAll ? 0.50 : 0.20;
        LAYER_SPECS.filter(s => s.kind === 'zone' && !s.indiaOwned).forEach(sp => {
            const lineId = `lyr-${sp.srcId}-line`;
            const fillId = `lyr-${sp.srcId}-fill`;
            if (map.getLayer(lineId)) {
                map.setPaintProperty(lineId, 'line-opacity',
                    showAll
                        ? ['case', INDIA_EXPR, 0.60, 0.40] as maplibregl.ExpressionSpecification
                        : ['case', INDIA_EXPR, 0.60, 0.12] as maplibregl.ExpressionSpecification
                );
            }
            if (map.getLayer(fillId)) {
                map.setPaintProperty(fillId, 'fill-opacity',
                    showAll
                        ? ['case', INDIA_EXPR, 0.06, 0.025] as maplibregl.ExpressionSpecification
                        : ['case', INDIA_EXPR, 0.06, 0.005] as maplibregl.ExpressionSpecification
                );
            }
        });
    }, [map, ready, showAll]);

    return { showAll, setShowAll };
}

export function GlobalBoundaryToggle({ showAll, onToggle }: { showAll: boolean; onToggle: () => void }) {
    return (
        <div className="absolute z-30 pointer-events-auto" style={{ top: '3px', left: '50%', transform: 'translateX(-50%)' }}>
            <button onClick={onToggle} title={showAll ? 'Showing ALL maritime boundaries – click for India-only' : 'Showing India-focused boundaries – click for global'} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 6, padding: '3px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.12em', color: showAll ? '#00c8ff' : '#ff9933', border: `1px solid ${showAll ? 'rgba(0,200,255,0.35)' : 'rgba(255,153,51,0.35)'}` }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: showAll ? '#00c8ff' : '#ff9933', display: 'inline-block' }} />
                {showAll ? 'GLOBAL ZONES' : 'IND-CENTRIC'}
            </button>
        </div>
    );
}
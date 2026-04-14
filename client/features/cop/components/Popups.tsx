// ══════════════════════════════════════════════════════════════════════════════
//  §7  CLICK POPUP ATTACHMENT
// ══════════════════════════════════════════════════════════════════════════════

import { LAYER_SPECS } from "../constants";
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

export function buildPopupHTML(label: string, p: Record<string, string>, lngLat: maplibregl.LngLat) {
    const name = p['name'] || p['GEONAME'] || p['icao'] || label;
    const sub = p['TERRITORY1'] || p['country'] || p['sovereign'] || p['zone'] || p['operator'] || '';
    const extra = p['locode'] ? `<div class="tac-p-extra">UN/LOCODE: ${p['locode']}</div>`
        : p['capacity'] ? `<div class="tac-p-extra">CAP: ${p['capacity']}</div>`
            : p['operator'] ? `<div class="tac-p-extra">OP: ${p['operator']}</div>` : '';
    const indiaFlag = sub.toLowerCase().includes('india') ? ' <span style="color:#ff9933">▲IND</span>' : '';
    return `<div class="tac-popup-inner">
        <div class="tac-popup-tag">${label}${indiaFlag}</div>
        <div class="tac-popup-name">${name}</div>
        ${sub ? `<div class="tac-popup-sub">${sub}</div>` : ''}
        ${extra}
        <div class="tac-popup-coord">
            ${Math.abs(lngLat.lat).toFixed(5)}°${lngLat.lat >= 0 ? 'N' : 'S'}
            &nbsp;·&nbsp;
            ${Math.abs(lngLat.lng).toFixed(5)}°${lngLat.lng >= 0 ? 'E' : 'W'}
        </div>
        <div class="tac-popup-wgs">WGS-84</div>
    </div>`;
}

export function attachClickPopups(map: maplibregl.Map) {
    const clickable = LAYER_SPECS.map(sp =>
        sp.kind === 'poi'
            ? { id: `lyr-${sp.srcId}`, hitId: null, label: sp.label }
            : { id: `lyr-${sp.srcId}-line`, hitId: `lyr-${sp.srcId}-hit`, label: sp.label }
    );

    clickable.forEach(({ id, hitId, label }) => {
        const clickHandler = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
            if (!e.features?.length) return;
            const p = e.features[0].properties as Record<string, string>;
            new maplibregl.Popup({ className: 'tac-popup', maxWidth: '260px' })
                .setLngLat(e.lngLat)
                .setHTML(buildPopupHTML(label, p, e.lngLat))
                .addTo(map);
        };
        map.on('click', id, clickHandler);
        if (hitId) map.on('click', hitId, clickHandler);
    });
}